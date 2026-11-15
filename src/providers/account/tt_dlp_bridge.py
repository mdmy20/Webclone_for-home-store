#!/usr/bin/env python3
"""
MDY TikTok Account Media Pack Bridge powered by tt-dlp (https://github.com/bajaam/tt-dlp).

Executes strictly on the backend via safe subprocess argv (no shell interpolation).
Supports:
  - check:         Verify Python >= 3.10 and tt-dlp installation/version.
  - analyze:       Scan public TikTok profile metadata and posts (videos & photo carousels).
  - download_pack: Download selected/all posts concurrently (max 4 workers) into a temporary
                   directory, build a verified Flat ZIP (001.mp4, 002-01.jpg, 002-02.jpg - zero folders, no profile.json),
                   and immediately delete all raw files.
"""

from __future__ import annotations

import json
import os
import random
import secrets
import shutil
import string
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

# Ensure UTF-8 stdout/stderr on Windows and Linux
for _stream in (sys.stdout, sys.stderr):
    _reconf = getattr(_stream, "reconfigure", None)
    if _reconf:
        _reconf(encoding="utf-8", errors="replace")

# Ensure vendor/tt-dlp/src is on sys.path as fallback if not installed globally
_REPO_ROOT = Path(__file__).resolve().parents[3]
_VENDOR_TT_DLP_SRC = _REPO_ROOT / "vendor" / "tt-dlp" / "src"
if _VENDOR_TT_DLP_SRC.is_dir() and str(_VENDOR_TT_DLP_SRC) not in sys.path:
    sys.path.insert(0, str(_VENDOR_TT_DLP_SRC))

try:
    import tt_dlp
    from tt_dlp.client import ROOT, USER_AGENT, TikTokClient
    from tt_dlp.errors import TikTokError
    from tt_dlp.models import MediaItem, ProfileIdentity, Settings, TargetKind
    from tt_dlp.state import ProfileStore
    from tt_dlp.targets import parse_target, validate_post_id, validate_username
except Exception as _import_exc:
    tt_dlp = None
    _TT_DLP_IMPORT_ERROR = str(_import_exc)
else:
    _TT_DLP_IMPORT_ERROR = ""

RANDOM_ALPHABET = string.ascii_letters + string.digits
_STDOUT_LOCK = threading.Lock()


def random_id8() -> str:
    return "".join(secrets.choice(RANDOM_ALPHABET) for _ in range(8))


def emit_progress(payload: dict) -> None:
    with _STDOUT_LOCK:
        sys.stdout.write("PROGRESS:" + json.dumps(payload, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def emit_result(payload: dict) -> None:
    with _STDOUT_LOCK:
        sys.stdout.write("RESULT:" + json.dumps(payload, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def detect_media_magic(first_bytes: bytes, content_type: str = "") -> tuple[bool, str, str]:
    """
    Inspect magic bytes & Content-Type to verify genuine media and determine real extension + MIME.
    Returns (is_valid, extension, mime_type).
    Rejects empty files, HTML error pages, JSON payloads, and plain text.
    """
    if not first_bytes or len(first_bytes) < 12:
        return (False, "", "")

    ct = (content_type or "").split(";")[0].strip().lower()
    stripped = first_bytes.lstrip().lower()
    if (
        ct.startswith("text/")
        or ct in {"application/json", "application/javascript", "application/xml"}
        or stripped.startswith((b"<!doctype html", b"<html", b"<?xml", b"{", b"["))
    ):
        return (False, "", "")

    # MP4 / ISO Base Media File Format: bytes 4..8 == b'ftyp'
    if len(first_bytes) >= 12 and first_bytes[4:8] == b"ftyp":
        return (True, "mp4", "video/mp4")

    # WebM / Matroska: 0x1A 0x45 0xDF 0xA3
    if first_bytes[:4] == b"\x1a\x45\xdf\xa3":
        return (True, "webm", "video/webm")

    # JPEG: FF D8 FF
    if first_bytes[:3] == b"\xff\xd8\xff":
        return (True, "jpg", "image/jpeg")

    # PNG: 89 50 4E 47 0D 0A 1A 0A
    if first_bytes[:8] == b"\x89PNG\r\n\x1a\n":
        return (True, "png", "image/png")

    # WebP: RIFF....WEBP
    if len(first_bytes) >= 12 and first_bytes[:4] == b"RIFF" and first_bytes[8:12] == b"WEBP":
        return (True, "webp", "image/webp")

    # GIF: GIF87a / GIF89a
    if first_bytes[:6] in (b"GIF87a", b"GIF89a"):
        return (True, "gif", "image/gif")

    return (False, "", "")


def validate_media_file(path: Path, expected_kind: str) -> tuple[bool, str]:
    """
    Validate that downloaded media file is genuine, non-corrupted, non-empty, and playable.
    Returns (is_valid, error_reason).
    """
    if not path.is_file():
        return False, "File not found on disk"
    sz = path.stat().st_size
    if sz <= 0:
        return False, "Downloaded file is empty (0 bytes)"

    if expected_kind == "video":
        if sz < 8192:
            return False, f"Video file too small ({sz} bytes, expected > 8KB)"
        try:
            with open(path, "rb") as f:
                head = f.read(65536)
                valid, ext, _mime = detect_media_magic(head, "video/mp4")
                if not valid or ext not in ("mp4", "webm"):
                    return False, f"Invalid video container or magic bytes: {ext}"
                if ext == "mp4":
                    if len(head) < 12 or head[4:8] != b"ftyp":
                        return False, "Invalid MP4 ftyp atom"
                    f.seek(max(0, sz - 65536))
                    tail = f.read(65536)
                    if b"mdat" not in head and b"mdat" not in tail and b"moov" not in head and b"moov" not in tail:
                        f.seek(0)
                        whole_sample = f.read(min(sz, 524288))
                        if b"mdat" not in whole_sample and b"moov" not in whole_sample:
                            return False, "Corrupt MP4 container (missing mdat/moov atoms)"
        except Exception as exc:
            return False, f"File read error during video validation: {exc}"
        return True, ""

    elif expected_kind in ("photo", "carousel", "image"):
        if sz < 400:
            return False, f"Image file too small ({sz} bytes, expected > 400B)"
        try:
            with open(path, "rb") as f:
                head = f.read(4096)
                valid, ext, _mime = detect_media_magic(head, "image/jpeg")
                if not valid or ext not in ("jpg", "png", "webp", "gif"):
                    return False, f"Invalid image signature: {ext}"
                if ext == "jpg" and head[:3] != b"\xff\xd8\xff":
                    return False, "Invalid JPEG SOI marker"
                if ext == "png" and head[:8] != b"\x89PNG\r\n\x1a\n":
                    return False, "Invalid PNG magic header"
        except Exception as exc:
            return False, f"File read error during image validation: {exc}"
        return True, ""

    return False, f"Unknown expected_kind: {expected_kind}"


def classify_post(entry: dict) -> str:
    """
    Classify post into VIDEO, PHOTO, CAROUSEL, or MIXED.
    """
    media_type = str(entry.get("type") or entry.get("mediaType") or "").lower()
    image_count = int(entry.get("imageCount") or len(entry.get("imageUrls") or []) or 0)
    has_videos = bool(entry.get("videoUrls") or media_type == "video")
    has_images = bool(image_count > 0 or entry.get("imageUrls") or media_type == "photo")

    if has_videos and has_images and media_type not in ("video", "photo"):
        return "MIXED"
    if media_type == "photo" or (has_images and not has_videos):
        return "CAROUSEL" if image_count > 1 else "PHOTO"
    return "VIDEO"


def check_oembed_profile(username: str, timeout: float = 8.0) -> dict:
    """
    Fast pre-check using TikTok's public oEmbed endpoint for profiles.
    Returns:
      {"exists": True, "author_name": "..."}
      {"exists": False} on HTTP 400/404
      {"exists": None} on network/transient error
    """
    url = f"https://www.tiktok.com/oembed?url=https://www.tiktok.com/@{urllib.parse.quote(username)}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json, text/plain, */*",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", "replace")
            data = json.loads(raw)
            if isinstance(data, dict) and data.get("author_name") is not None:
                return {
                    "exists": True,
                    "author_name": str(data.get("author_name") or username),
                    "title": str(data.get("title") or ""),
                }
            return {"exists": True, "author_name": username}
    except urllib.error.HTTPError as exc:
        try:
            exc.close()
        except Exception:
            pass
        if exc.code in (400, 404):
            return {"exists": False}
        return {"exists": None, "http_code": exc.code}
    except Exception:
        return {"exists": None}


if tt_dlp is not None:

    class FastTikTokClient(TikTokClient):
        """
        Subclass of tt_dlp.client.TikTokClient with responsive retry timing and
        fast-fail on terminal CDN error codes (403, 404, 410) to avoid slow retry loops.
        """

        def _retry_delay(self, attempt: int) -> float:
            return min(0.5 * attempt, 1.5) + random.uniform(0.05, 0.2)

        def request(
            self,
            url: str,
            *,
            headers: dict[str, str] | None = None,
            attempts: int = 2,
            anonymous: bool = False,
        ):
            opener = self.anonymous_opener if anonymous else self.opener
            last_error = "unknown network error"
            for attempt in range(1, attempts + 1):
                try:
                    request_headers = dict(self.default_headers)
                    if headers:
                        request_headers.update(headers)
                    response = opener.open(
                        urllib.request.Request(url, headers=request_headers), timeout=25
                    )
                    if response.getcode() == 200:
                        return response
                    last_error = f"HTTP {response.getcode()} for {response.geturl()}"
                    response.close()
                except urllib.error.HTTPError as exc:
                    last_error = f"HTTP {exc.code} for {exc.geturl()}"
                    try:
                        exc.close()
                    except (OSError, ValueError):
                        pass
                    # Fast-fail terminal HTTP error codes on signed CDN addresses
                    if exc.code in (403, 404, 410):
                        raise TikTokError(str(last_error))
                except (urllib.error.URLError, TimeoutError, OSError) as exc:
                    last_error = str(exc)

                if attempt < attempts:
                    delay = self._retry_delay(attempt)
                    time.sleep(delay)
            raise TikTokError(str(last_error))


def extract_best_thumbnail(raw_item: dict, normalized_item: MediaItem) -> str:
    video = raw_item.get("video")
    if isinstance(video, dict):
        for key in ("cover", "originCover", "dynamicCover", "coverUrl", "originCoverUrl"):
            val = video.get(key)
            if isinstance(val, str) and val.startswith("http"):
                return val
            if isinstance(val, dict):
                urls = TikTokClient._address_urls(val)
                if urls:
                    return urls[0]
    for key in ("coverUrl", "originCoverUrl", "dynamicCoverUrl"):
        val = raw_item.get(key)
        if isinstance(val, str) and val.startswith("http"):
            return val
    image_post = (
        raw_item.get("imagePost")
        or raw_item.get("imagePostInfo")
        or raw_item.get("image_post_info")
    )
    if isinstance(image_post, dict):
        cover = image_post.get("cover") or image_post.get("imagePostCover")
        if isinstance(cover, dict):
            img_url = cover.get("imageURL") or cover.get("imageUrl") or cover
            urls = TikTokClient._address_urls(img_url)
            if urls:
                return urls[0]
    if normalized_item.image_urls and normalized_item.image_urls[0]:
        return normalized_item.image_urls[0][0]
    return ""


def extract_avatar_url(user_info: dict, author_info: dict) -> str:
    for src in (author_info, user_info):
        if not isinstance(src, dict):
            continue
        for key in (
            "avatarLarger",
            "avatarMedium",
            "avatarThumb",
            "avatarThumbUrl",
            "avatar_larger",
            "avatar_medium",
            "avatar_thumb",
        ):
            val = src.get(key)
            if isinstance(val, str) and val.startswith("http"):
                return val
            if isinstance(val, dict):
                urls = TikTokClient._address_urls(val)
                if urls:
                    return urls[0]
    return ""


def normalize_raw_post_entry(
    client: TikTokClient,
    raw_item: dict,
    *,
    fallback_author: ProfileIdentity | None = None,
) -> dict | None:
    try:
        item = client.normalize_item(raw_item, author=fallback_author)
    except TikTokError:
        return None

    video = raw_item.get("video") if isinstance(raw_item.get("video"), dict) else {}
    stats = (
        raw_item.get("stats")
        if isinstance(raw_item.get("stats"), dict)
        else (raw_item.get("statsV2") if isinstance(raw_item.get("statsV2"), dict) else {})
    )

    try:
        create_time = int(raw_item.get("createTime") or 0)
    except (TypeError, ValueError):
        create_time = 0

    try:
        duration = int(video.get("duration") or 0)
    except (TypeError, ValueError):
        duration = 0

    def _stat_int(k1: str, k2: str = "") -> int:
        val = stats.get(k1) if k1 in stats else (stats.get(k2) if k2 else 0)
        if val is None and k1 in raw_item:
            val = raw_item.get(k1)
        try:
            return int(val or 0)
        except (TypeError, ValueError):
            return 0

    thumb = extract_best_thumbnail(raw_item, item)

    image_post = (
        raw_item.get("imagePost")
        or raw_item.get("imagePostInfo")
        or raw_item.get("image_post_info")
    )
    live_photo_urls: list[list[str]] = []
    if isinstance(image_post, dict):
        images_list = image_post.get("images") or []
        for img_entry in images_list:
            m_urls: list[str] = []
            if isinstance(img_entry, dict):
                m_vid = (
                    img_entry.get("video")
                    or img_entry.get("livePhoto")
                    or img_entry.get("motionVideo")
                    or img_entry.get("companionVideo")
                    or img_entry.get("motion_video")
                )
                if isinstance(m_vid, dict):
                    m_urls = list(
                        TikTokClient._address_urls(m_vid)
                        or TikTokClient._address_urls(m_vid.get("playAddr") or m_vid.get("play_addr") or {})
                    )
                elif isinstance(m_vid, str) and m_vid.startswith("http"):
                    m_urls = [m_vid]
            live_photo_urls.append(m_urls)

    return {
        "id": item.post_id,
        "postId": item.post_id,
        "type": "photo" if item.is_photo else "video",
        "mediaType": "photo" if item.is_photo else "video",
        "caption": item.description,
        "createdAt": create_time,
        "duration": duration if not item.is_photo else 0,
        "imageCount": int(item.image_count or len(item.image_urls) or 1) if item.is_photo else 0,
        "thumbnailUrl": thumb,
        "videoUrls": list(item.video_urls),
        "imageUrls": [list(group) for group in item.image_urls],
        "livePhotoUrls": live_photo_urls,
        "stats": {
            "views": _stat_int("playCount"),
            "likes": _stat_int("diggCount"),
            "comments": _stat_int("commentCount"),
            "shares": _stat_int("shareCount"),
        },
    }


def normalize_ytdlp_post_entry(item: dict, canonical_username: str) -> dict:
    pid = str(item.get("id") or "")
    url = item.get("webpage_url") or item.get("url") or f"https://www.tiktok.com/@{canonical_username}/video/{pid}"
    title = str(item.get("title") or item.get("description") or "").strip()
    create_time = int(item.get("timestamp") or 0)
    duration = int(item.get("duration") or 0)
    thumbnails = item.get("thumbnails") or []
    is_photo = False
    thumb_url = ""
    for th in thumbnails:
        u = th.get("url") or ""
        if "photomode" in u.lower() or "photomode" in str(th.get("id") or "").lower():
            is_photo = True
        if not thumb_url and u:
            thumb_url = u
    if duration == 0:
        is_photo = True

    return {
        "id": pid,
        "postId": pid,
        "url": url,
        "type": "photo" if is_photo else "video",
        "mediaType": "photo" if is_photo else "video",
        "caption": title,
        "createdAt": create_time,
        "duration": duration if not is_photo else 0,
        "imageCount": 1 if is_photo else 0,
        "thumbnailUrl": thumb_url,
        "videoUrls": [],
        "imageUrls": [],
        "stats": {
            "views": int(item.get("view_count") or 0),
            "likes": int(item.get("like_count") or 0),
            "comments": int(item.get("comment_count") or 0),
            "shares": int(item.get("repost_count") or 0),
        },
    }


def resolve_sec_uid_via_ytdlp(username: str) -> tuple[str, str, str]:
    """
    Fast probe to resolve sec_uid (channel_id), uploader, and channel name via yt-dlp.
    Bypasses TikTok embed 503 overload-protect block.
    Returns (sec_uid, uploader, channel_name).
    """
    env = dict(os.environ)
    env.pop("PYTHONHOME", None)
    cmd = [
        sys.executable, "-m", "yt_dlp",
        "--flat-playlist",
        "--playlist-items", "1",
        "--dump-json",
        "--no-warnings",
        f"https://www.tiktok.com/@{username}",
    ]
    try:
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=15, env=env)
        for line in (proc.stdout or "").splitlines():
            line = line.strip()
            if line.startswith("{") and line.endswith("}"):
                data = json.loads(line)
                sec_uid = str(data.get("channel_id") or "")
                uploader = str(data.get("uploader") or username)
                channel_name = str(data.get("channel") or "")
                if sec_uid:
                    return sec_uid, uploader, channel_name
    except Exception:
        pass
    return "", username, ""


def discover_posts_via_ytdlp(target: str, canonical_username: str, seen_ids: set[str]) -> list[dict]:
    """
    Exhaustive profile post discovery using yt-dlp flat-playlist streaming.
    Target can be 'tiktokuser:<sec_uid>' or 'https://www.tiktok.com/@username'.
    Traverses TikTok feed until exhausted, completely bypassing embed/item_list blocks.
    """
    env = dict(os.environ)
    env.pop("PYTHONHOME", None)
    cmd = [
        sys.executable, "-m", "yt_dlp",
        "--flat-playlist",
        "--dump-json",
        "--no-warnings",
        target,
    ]
    new_entries = []
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", env=env)
        for line in proc.stdout:
            line = line.strip()
            if not line or not line.startswith("{") or not line.endswith("}"):
                continue
            try:
                item = json.loads(line)
            except Exception:
                continue
            pid = str(item.get("id") or "")
            if not pid or pid in seen_ids:
                continue
            seen_ids.add(pid)
            entry = normalize_ytdlp_post_entry(item, canonical_username)
            new_entries.append(entry)
        proc.wait()
    except Exception as exc:
        sys.stderr.write(f"yt-dlp discovery error: {exc}\n")
    return new_entries


def atomic_write_manifest(manifest_path: Path, manifest_data: dict) -> None:
    """
    Atomically write manifest.json via temporary file + fsync + os.replace.
    Ensures crash-resilience with zero chance of partially written or corrupted JSON.
    """
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    temp_file = manifest_path.with_name(f"{manifest_path.name}.tmp.{secrets.token_hex(4)}")
    try:
        content = json.dumps(manifest_data, indent=2, ensure_ascii=False)
        with open(temp_file, "w", encoding="utf-8") as f:
            f.write(content)
            f.flush()
            try:
                os.fsync(f.fileno())
            except (OSError, AttributeError):
                pass
        os.replace(temp_file, manifest_path)
    except Exception:
        try:
            if temp_file.exists():
                temp_file.unlink()
        except OSError:
            pass
        raise


def merge_post_entries(base_entries: list[dict], incoming_entries: list[dict]) -> list[dict]:
    """
    Merge incoming entries into base entries without losing any discovered posts.
    Primary identity: postId / id.
    When a post is discovered by multiple providers, fields are enriched and merged:
      - Preserve non-empty caption
      - Union videoUrls
      - Union imageUrls
      - Union livePhotoUrls
      - Take highest views/likes/comments/shares
      - Keep earliest valid createdAt and longest duration
    New items are appended, preserving chronological/discovery order.
    """
    by_id: dict[str, dict] = {}
    ordered_ids: list[str] = []

    for entry in base_entries:
        pid = str(entry.get("id") or entry.get("postId") or "").strip()
        if not pid:
            continue
        if pid not in by_id:
            by_id[pid] = dict(entry)
            ordered_ids.append(pid)

    for incoming in incoming_entries:
        pid = str(incoming.get("id") or incoming.get("postId") or "").strip()
        if not pid:
            continue
        if pid not in by_id:
            by_id[pid] = dict(incoming)
            ordered_ids.append(pid)
        else:
            existing = by_id[pid]
            if not existing.get("caption") and incoming.get("caption"):
                existing["caption"] = incoming["caption"]
            if not existing.get("thumbnailUrl") and incoming.get("thumbnailUrl"):
                existing["thumbnailUrl"] = incoming["thumbnailUrl"]
            if not existing.get("createdAt") and incoming.get("createdAt"):
                existing["createdAt"] = incoming["createdAt"]
            if not existing.get("duration") and incoming.get("duration"):
                existing["duration"] = incoming["duration"]

            # Merge videoUrls
            e_vids = list(existing.get("videoUrls") or [])
            for u in incoming.get("videoUrls") or []:
                if u and u not in e_vids:
                    e_vids.append(u)
            existing["videoUrls"] = e_vids

            # Merge imageUrls
            e_imgs = [list(g) for g in (existing.get("imageUrls") or [])]
            i_imgs = [list(g) for g in (incoming.get("imageUrls") or [])]
            if len(i_imgs) > len(e_imgs):
                existing["imageUrls"] = i_imgs
                existing["imageCount"] = max(existing.get("imageCount", 0), len(i_imgs))
            elif i_imgs:
                for idx_g, group in enumerate(i_imgs):
                    if idx_g < len(e_imgs):
                        for u in group:
                            if u and u not in e_imgs[idx_g]:
                                e_imgs[idx_g].append(u)
                existing["imageUrls"] = e_imgs

            # Merge livePhotoUrls
            e_live = [list(g) for g in (existing.get("livePhotoUrls") or [])]
            i_live = [list(g) for g in (incoming.get("livePhotoUrls") or [])]
            if len(i_live) > len(e_live):
                existing["livePhotoUrls"] = i_live
            elif i_live:
                for idx_g, group in enumerate(i_live):
                    if idx_g < len(e_live):
                        for u in group:
                            if u and u not in e_live[idx_g]:
                                e_live[idx_g].append(u)
                existing["livePhotoUrls"] = e_live

            # Merge stats
            e_stats = dict(existing.get("stats") or {})
            i_stats = dict(incoming.get("stats") or {})
            for k in ("views", "likes", "comments", "shares"):
                e_stats[k] = max(int(e_stats.get(k) or 0), int(i_stats.get(k) or 0))
            existing["stats"] = e_stats

    return [by_id[pid] for pid in ordered_ids]


class TiktokApiDiscoveryProvider:
    """
    Adapter for sangzun-han/Tiktok-Api (https://github.com/sangzun-han/Tiktok-Api).
    Functions as a dedicated discovery fallback:
      username -> /tiktok/user/detail -> secUid -> /tiktok/user/posts -> cursor -> hasMore -> next cursor
    Strictly distinguishes hasMore=False (actual feed end) from transient upstream errors
    (HTTP 429, 403, 500, 502, 503, timeout, network failure), which trigger backoff retries.
    """

    def __init__(self, base_url: str | None = None, timeout: float = 15.0):
        self.base_url = (base_url or os.environ.get("TIKTOK_API_BASE_URL", "")).rstrip("/")
        self.timeout = timeout

    def resolve_sec_uid(self, username: str) -> str:
        if not self.base_url:
            return ""
        url = f"{self.base_url}/tiktok/user/detail?username={urllib.parse.quote(username)}"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                user_info = data.get("userInfo") or data.get("user") or data.get("data") or {}
                if isinstance(user_info, dict):
                    user_obj = user_info.get("user") if isinstance(user_info.get("user"), dict) else user_info
                    sec_uid = str(user_obj.get("secUid") or user_obj.get("sec_uid") or "")
                    if sec_uid:
                        return sec_uid
        except Exception:
            pass
        return ""

    def fetch_user_posts_page(self, sec_uid: str, cursor: int | str = 0, count: int = 35) -> dict:
        if not self.base_url:
            return {"ok": False, "itemList": [], "hasMore": False, "isTransientError": False, "error": "No base_url"}

        url = f"{self.base_url}/tiktok/user/posts?secUid={urllib.parse.quote(str(sec_uid))}&cursor={cursor}&count={count}"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})

        last_error = ""
        for attempt in range(1, 4):
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                    data = payload.get("data") if isinstance(payload.get("data"), dict) else payload
                    item_list = data.get("itemList") or data.get("items") or data.get("list") or []
                    next_cursor = data.get("cursor") or data.get("nextCursor") or data.get("maxCursor") or 0
                    has_more = bool(data.get("hasMore") or data.get("has_more"))
                    return {
                        "ok": True,
                        "itemList": item_list if isinstance(item_list, list) else [],
                        "cursor": next_cursor,
                        "hasMore": has_more,
                        "isTransientError": False,
                        "error": "",
                    }
            except urllib.error.HTTPError as exc:
                code = exc.code
                last_error = f"HTTP {code}"
                if code in (429, 403, 500, 502, 503, 504):
                    time.sleep(1.0 * attempt)
                    continue
                return {"ok": False, "itemList": [], "hasMore": False, "isTransientError": False, "error": last_error}
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                last_error = str(exc)
                time.sleep(1.0 * attempt)
                continue

        return {
            "ok": False,
            "itemList": [],
            "hasMore": False,
            "isTransientError": True,
            "error": last_error or "Network/timeout failure",
        }

    def discover_posts(self, username: str, sec_uid: str = "", max_posts: int = 10000) -> tuple[list[dict], bool]:
        if not sec_uid:
            sec_uid = self.resolve_sec_uid(username)
        if not sec_uid:
            return [], False

        entries: list[dict] = []
        seen_ids: set[str] = set()
        cursor = 0
        page = 0
        pagination_exhausted = False

        while page < 500 and len(entries) < max_posts:
            page += 1
            res = self.fetch_user_posts_page(sec_uid, cursor=cursor, count=35)
            if not res["ok"]:
                break

            items = res.get("itemList") or []
            new_in_page = 0
            for itm in items:
                if not isinstance(itm, dict):
                    continue
                pid = str(itm.get("id") or itm.get("item_id") or itm.get("aweme_id") or "")
                if not pid or pid in seen_ids:
                    continue
                seen_ids.add(pid)
                new_in_page += 1

                desc = str(itm.get("desc") or itm.get("title") or "")
                create_time = int(itm.get("createTime") or itm.get("create_time") or 0)
                video_obj = itm.get("video") if isinstance(itm.get("video"), dict) else {}
                duration = int(video_obj.get("duration") or 0)

                img_post = itm.get("imagePostInfo") or itm.get("image_post_info")
                is_photo = bool(img_post or not duration)
                img_urls = []
                live_urls = []
                if isinstance(img_post, dict):
                    for img in img_post.get("images") or []:
                        if isinstance(img, dict):
                            u_list = (img.get("displayImage") or {}).get("urlList") or img.get("imageURL", {}).get("urlList") or []
                            if u_list:
                                img_urls.append(list(u_list))
                            m_vid = img.get("video") or img.get("livePhoto")
                            m_urls = (m_vid.get("playAddr") or {}).get("urlList") if isinstance(m_vid, dict) else []
                            live_urls.append(list(m_urls) if m_urls else [])

                v_urls = []
                if not is_photo and video_obj:
                    v_play = video_obj.get("playAddr") or video_obj.get("downloadAddr") or {}
                    if isinstance(v_play, dict):
                        v_urls = list(v_play.get("urlList") or [])
                    elif isinstance(v_play, str):
                        v_urls = [v_play]

                thumb = ""
                if video_obj:
                    cov = video_obj.get("cover") or video_obj.get("originCover") or {}
                    if isinstance(cov, dict):
                        thumb = (cov.get("urlList") or [""])[0]
                    elif isinstance(cov, str):
                        thumb = cov

                stats = itm.get("stats") or itm.get("statsV2") or {}
                entries.append({
                    "id": pid,
                    "postId": pid,
                    "type": "photo" if is_photo else "video",
                    "mediaType": "photo" if is_photo else "video",
                    "url": f"https://www.tiktok.com/@{username}/video/{pid}",
                    "caption": desc,
                    "createdAt": create_time,
                    "duration": duration,
                    "imageCount": len(img_urls) if is_photo else 0,
                    "thumbnailUrl": thumb,
                    "videoUrls": v_urls,
                    "imageUrls": img_urls,
                    "livePhotoUrls": live_urls,
                    "stats": {
                        "views": int(stats.get("playCount") or 0),
                        "likes": int(stats.get("diggCount") or 0),
                        "comments": int(stats.get("commentCount") or 0),
                        "shares": int(stats.get("shareCount") or 0),
                    },
                })

            if not res.get("hasMore") or new_in_page == 0:
                pagination_exhausted = True
                break

            cursor = res.get("cursor") or (cursor + 35)

        return entries, pagination_exhausted


def resolve_profile_and_posts(
    raw_username: str,
    *,
    media_type: str = "all",
    limit: int = 0,
    sort: str = "latest",
    storage_dir: Path,
    max_posts: int = 10000,
    on_stage=None,
) -> dict:
    """
    Core tt-dlp profile + posts resolution.
    Returns structured dict with {"ok": True, "profile": ..., "posts": ..., "summary": ...}
    or {"ok": False, "errorCode": ..., "message": ...}.
    """
    if tt_dlp is None:
        return {
            "ok": False,
            "errorCode": "TT_DLP_NOT_INSTALLED",
            "message": f"tt-dlp is not installed: {_TT_DLP_IMPORT_ERROR}",
        }

    try:
        target = parse_target(raw_username)
        if target.kind is not TargetKind.USERNAME or target.post_id:
            return {
                "ok": False,
                "errorCode": "INVALID_USERNAME",
                "message": "Please provide a valid TikTok @username or profile URL.",
            }
        username = validate_username(target.username)
    except TikTokError as exc:
        return {
            "ok": False,
            "errorCode": "INVALID_USERNAME",
            "message": str(exc),
        }

    storage_dir.mkdir(parents=True, exist_ok=True)
    profile_store_path = storage_dir / "profiles.json"

    settings = Settings(
        output=storage_dir,
        cookies=None,
        profile_store=profile_store_path,
        limit=limit if limit > 0 else 0,
        sleep=0.2,
        overwrite=True,
        dry_run=False,
        stories=False,
        identify=False,
    )
    client = FastTikTokClient(settings)
    profile_store = ProfileStore(profile_store_path)

    if callable(on_stage):
        on_stage("scanning_profile")

    # 1. Fast oEmbed check to immediately catch non-existent accounts
    oembed = check_oembed_profile(username)
    if oembed.get("exists") is False:
        return {
            "ok": False,
            "errorCode": "ACCOUNT_NOT_FOUND",
            "message": f"Akun TikTok @{username} tidak ditemukan.",
        }

    cached_identity = profile_store.find(target)
    creator = {}
    creator_error = None
    if not (cached_identity and cached_identity.sec_uid):
        for attempt in range(5):
            try:
                creator = client.creator_data(username)
                break
            except TikTokError as exc:
                creator_error = exc
                err_text = str(exc)
                if "HTTP 404" in err_text:
                    return {
                        "ok": False,
                        "errorCode": "ACCOUNT_NOT_FOUND",
                        "message": f"Akun TikTok @{username} tidak ditemukan.",
                    }
                time.sleep(0.5 * (attempt + 1))

    user_info = creator.get("userInfo") if isinstance(creator, dict) else None
    if isinstance(user_info, dict):
        code = user_info.get("code")
        if code in (10202, 10221, 10222, 404) or (
            code not in (None, 0, 200) and not user_info.get("uniqueId")
        ):
            return {
                "ok": False,
                "errorCode": "ACCOUNT_NOT_FOUND",
                "message": f"Akun TikTok @{username} tidak ditemukan.",
            }
        if bool(user_info.get("privateAccount")):
            return {
                "ok": False,
                "errorCode": "ACCOUNT_PRIVATE",
                "message": f"Akun TikTok @{username} bersifat privat.",
            }
    elif not (cached_identity and cached_identity.sec_uid):
        sec_probe, uploader_probe, ch_probe = resolve_sec_uid_via_ytdlp(username)
        if sec_probe:
            cached_identity = ProfileIdentity(
                username=uploader_probe or username,
                sec_uid=sec_probe,
            )
            try:
                profile_store.update(cached_identity, requested_alias=username)
            except Exception:
                pass
        elif oembed.get("exists") is not True:
            return {
                "ok": False,
                "errorCode": "SCRAPER_FAILED",
                "message": str(creator_error or f"Gagal mengambil profil @{username}."),
            }

    identity = cached_identity or ProfileIdentity(username=username)
    if isinstance(user_info, dict):
        cid = client.identity_from_creator(creator)
        if cid:
            identity = ProfileIdentity(
                username=cid.username or identity.username or username,
                user_id=cid.user_id or identity.user_id,
                sec_uid=cid.sec_uid or identity.sec_uid,
                directory=identity.directory,
                aliases=identity.aliases,
            )

    recent_list = creator.get("videoList") if isinstance(creator, dict) else []
    if not isinstance(recent_list, list):
        recent_list = []

    # Resolve sec_uid from yt-dlp probe or recent post embed if not yet known
    if not identity.sec_uid:
        sec_probe, uploader_probe, ch_probe = resolve_sec_uid_via_ytdlp(username)
        if sec_probe:
            identity = ProfileIdentity(
                username=uploader_probe or identity.username or username,
                user_id=identity.user_id,
                sec_uid=sec_probe,
                directory=identity.directory,
                aliases=identity.aliases,
            )
            try:
                profile_store.update(identity, requested_alias=username)
            except Exception:
                pass

    if not identity.sec_uid and recent_list:
        for recent_raw in recent_list[:4]:
            if not isinstance(recent_raw, dict):
                continue
            seed_id = str(recent_raw.get("id") or "")
            if not seed_id:
                continue
            try:
                seed_item = client.media_from_embed(seed_id)
                if seed_item and seed_item.author and seed_item.author.sec_uid:
                    identity = ProfileIdentity(
                        username=seed_item.author.username or identity.username or username,
                        user_id=seed_item.author.user_id or identity.user_id,
                        sec_uid=seed_item.author.sec_uid,
                        directory=identity.directory,
                        aliases=identity.aliases,
                    )
                    break
            except TikTokError:
                continue

    if (identity.user_id or identity.sec_uid) and identity.username:
        try:
            identity = profile_store.update(identity, requested_alias=username)
        except TikTokError:
            pass

    if callable(on_stage):
        on_stage("collecting_posts")

    profile_url = f"{ROOT}/@{identity.username or username}"
    effective_max = max(1, min(int(max_posts or 10000), 20000))
    requested_limit = effective_max if (limit is None or int(limit) <= 0) else min(int(limit), effective_max)
    media_filter = str(media_type or "all").lower().strip()
    if media_filter not in ("all", "videos", "photos", "video", "photo"):
        media_filter = "all"
    sort_order = str(sort or "latest").lower().strip()
    if sort_order not in ("latest", "oldest"):
        sort_order = "latest"

    def _matches_type(entry: dict) -> bool:
        if media_filter in ("videos", "video"):
            return entry["type"] == "video"
        if media_filter in ("photos", "photo"):
            return entry["type"] == "photo"
        return True

    raw_posts_by_id: dict[str, dict] = {}
    ordered_entries: list[dict] = []
    seen_ids: set[str] = set()
    author_detail: dict = {}
    author_stats_detail: dict = {}
    pagination_exhausted = False

    print(f"Scanning profile: @{identity.username or username}")
    sys.stdout.flush()

    if identity.sec_uid:
        cursor = int(time.time()) * 1000
        oldest_cursor = 1_472_706_000_000
        empty_pages = 0
        page_num = 0
        max_pages = 500  # Up to 15,000 posts
        seen_cursors = set()

        while cursor >= oldest_cursor and cursor not in seen_cursors and page_num < max_pages:
            seen_cursors.add(cursor)
            page_num += 1
            params = client._profile_params(identity.sec_uid, cursor)
            try:
                data = client._request_json_api(
                    "/api/creator/item_list/",
                    params,
                    profile_url=profile_url,
                    label="TikTok profile API",
                    retry_empty=True,
                )
            except TikTokError as exc:
                sys.stderr.write(f"Page {page_num} API error: {exc}\n")
                break

            raw_items = data.get("itemList") or []
            if not isinstance(raw_items, list):
                break

            new_count = 0
            timestamps: list[int] = []
            for raw_item in raw_items:
                if not isinstance(raw_item, dict):
                    continue
                if not author_detail and isinstance(raw_item.get("author"), dict):
                    author_detail = raw_item["author"]
                if not author_stats_detail and isinstance(raw_item.get("authorStats"), dict):
                    author_stats_detail = raw_item["authorStats"]
                if bool(raw_item.get("AuthorPrivate") or (raw_item.get("author") or {}).get("privateAccount")):
                    return {
                        "ok": False,
                        "errorCode": "ACCOUNT_PRIVATE",
                        "message": f"Akun TikTok @{username} bersifat privat.",
                    }

                entry = normalize_raw_post_entry(client, raw_item, fallback_author=identity)
                if not entry:
                    continue
                pid = entry["id"]
                if pid not in seen_ids:
                    seen_ids.add(pid)
                    raw_posts_by_id[pid] = raw_item
                    ordered_entries.append(entry)
                    new_count += 1
                if entry["createdAt"] > 0:
                    timestamps.append(entry["createdAt"])

            print(f"Page {page_num}: {len(raw_items)} posts")
            sys.stdout.flush()

            empty_pages = empty_pages + 1 if new_count == 0 else 0

            # Stop early only if user explicitly requested a finite limit > 0 AND sort == "latest"
            matching_so_far = [e for e in ordered_entries if _matches_type(e)]
            if sort_order == "latest" and limit > 0 and len(matching_so_far) >= requested_limit:
                break
            if len(ordered_entries) >= effective_max:
                break

            has_more = bool(data.get("hasMorePrevious") or data.get("hasMore"))
            if not has_more or empty_pages >= 3:
                pagination_exhausted = True
                break

            next_cursor = min(timestamps) * 1000 if timestamps else 0
            if not next_cursor or next_cursor >= cursor:
                next_cursor = cursor - 7 * 86_400_000
            cursor = next_cursor

    # Fallback 1: TiktokApiDiscoveryProvider (sangzun-han/Tiktok-Api)
    if not ordered_entries or not pagination_exhausted:
        api_provider = TiktokApiDiscoveryProvider()
        if api_provider.base_url:
            api_posts, api_exhausted = api_provider.discover_posts(
                identity.username or username,
                sec_uid=identity.sec_uid,
                max_posts=requested_limit,
            )
            if api_posts:
                ordered_entries = merge_post_entries(ordered_entries, api_posts)
                if api_exhausted:
                    pagination_exhausted = True

    # Fallback 2: yt-dlp flat-playlist streaming
    if not ordered_entries or not pagination_exhausted:
        yt_target = f"tiktokuser:{identity.sec_uid}" if identity.sec_uid else f"https://www.tiktok.com/@{identity.username or username}"
        extra_entries = discover_posts_via_ytdlp(yt_target, canonical_username=identity.username or username, seen_ids=set())
        if extra_entries:
            ordered_entries = merge_post_entries(ordered_entries, extra_entries)
            pagination_exhausted = True

    # Fallback 3: Creator embed videoList if still nothing
    if not ordered_entries and recent_list:
        embed_entries = []
        for raw_item in recent_list:
            if not isinstance(raw_item, dict):
                continue
            pid = str(raw_item.get("id") or "")
            if not pid:
                continue
            try:
                embed_item = client.media_from_embed(pid)
                embed_entries.append({
                    "id": embed_item.post_id,
                    "postId": embed_item.post_id,
                    "type": "photo" if embed_item.is_photo else "video",
                    "mediaType": "photo" if embed_item.is_photo else "video",
                    "caption": embed_item.description,
                    "createdAt": int(raw_item.get("createTime") or 0),
                    "duration": 0,
                    "imageCount": int(embed_item.image_count or len(embed_item.image_urls) or 1) if embed_item.is_photo else 0,
                    "thumbnailUrl": extract_best_thumbnail(raw_item, embed_item),
                    "videoUrls": list(embed_item.video_urls),
                    "imageUrls": [list(g) for g in embed_item.image_urls],
                    "stats": {
                        "views": int(raw_item.get("playCount") or 0),
                        "likes": 0,
                        "comments": 0,
                        "shares": 0,
                    },
                })
            except TikTokError:
                continue
        if embed_entries:
            ordered_entries = merge_post_entries(ordered_entries, embed_entries)

    yes_no = "YES" if pagination_exhausted else "NO"
    print(f"Unique posts discovered: {len(seen_ids)}")
    print(f"Pagination exhausted: {yes_no}")
    sys.stdout.flush()

    if not ordered_entries:
        return {
            "ok": False,
            "errorCode": "NO_PUBLIC_POSTS",
            "message": f"Akun TikTok @{username} tidak memiliki postingan publik.",
        }

    # Sort posts
    if sort_order == "oldest":
        ordered_entries.sort(key=lambda e: (e["createdAt"] or 0, e["id"]))
    else:
        ordered_entries.sort(key=lambda e: (e["createdAt"] or 0, e["id"]), reverse=True)

    if limit > 0:
        filtered_entries = [e for e in ordered_entries if _matches_type(e)][:limit]
    else:
        filtered_entries = [e for e in ordered_entries if _matches_type(e)]

    uinfo = user_info if isinstance(user_info, dict) else {}
    followers = (
        author_stats_detail.get("followerCount")
        if "followerCount" in author_stats_detail
        else uinfo.get("followerCount")
    )
    following = (
        author_stats_detail.get("followingCount")
        if "followingCount" in author_stats_detail
        else uinfo.get("followingCount")
    )
    hearts = (
        author_stats_detail.get("heartCount")
        if "heartCount" in author_stats_detail
        else uinfo.get("heartCount")
    )
    total_account_videos = (
        author_stats_detail.get("videoCount")
        if "videoCount" in author_stats_detail
        else None
    )

    display_name = (
        str(
            author_detail.get("nickname")
            or uinfo.get("nickname")
            or oembed.get("author_name")
            or identity.username
            or username
        ).strip()
    )
    avatar_url = extract_avatar_url(uinfo, author_detail)

    profile_data = {
        "username": identity.username or username,
        "displayName": display_name,
        "nickname": display_name,
        "avatarUrl": avatar_url,
        "followers": int(followers) if followers is not None else None,
        "following": int(following) if following is not None else None,
        "likes": int(hearts) if hearts is not None else None,
        "accountVideoCount": int(total_account_videos) if total_account_videos is not None else None,
        "verified": bool(author_detail.get("verified") or uinfo.get("verified")),
        "privateAccount": False,
        "signature": str(author_detail.get("signature") or uinfo.get("signature") or ""),
        "userId": identity.user_id,
        "secUid": identity.sec_uid,
        "stableTarget": identity.stable_target,
    }

    videos_count = sum(1 for e in filtered_entries if e["type"] == "video")
    photos_count = sum(1 for e in filtered_entries if e["type"] == "photo")

    discovered_videos = sum(1 for e in ordered_entries if e["type"] == "video")
    discovered_photos = sum(1 for e in ordered_entries if e["type"] == "photo")

    summary = {
        "total": len(filtered_entries),
        "videos": videos_count,
        "photos": photos_count,
        "discoveredTotal": len(ordered_entries),
        "discoveredVideos": discovered_videos,
        "discoveredPhotos": discovered_photos,
    }

    # Cache post metadata on disk so download_pack can reuse fresh URLs immediately (single pass!)
    cache_dir = storage_dir / "cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_file = cache_dir / f"{(identity.username or username).lower()}.json"
    try:
        cache_payload = {
            "cachedAt": int(time.time()),
            "allFetched": pagination_exhausted,
            "paginationExhausted": pagination_exhausted,
            "profile": profile_data,
            "entries": ordered_entries,
        }
        cache_file.write_text(json.dumps(cache_payload, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass

    return {
        "ok": True,
        "username": identity.username or username,
        "profile": profile_data,
        "posts": filtered_entries,
        "summary": summary,
    }


def download_single_stream(
    client: TikTokClient,
    urls: list[str] | tuple[str, ...],
    destination: Path,
    *,
    referer: str,
    expected_kind: str,
) -> tuple[bool, Path | None, int, str]:
    """
    Download one media stream (video or single carousel photo) from candidate URLs.
    Verifies magic bytes & non-empty payload, writes atomically via .part file,
    and renames with the true file extension.
    Returns (success, final_path, size_bytes, error_msg).
    """
    sorted_urls = list(urls)
    if expected_kind == "photo":
        sorted_urls.sort(key=lambda u: 0 if (".jpeg" in str(u).lower() or ".jpg" in str(u).lower()) else 1)
    elif expected_kind == "video":
        def _vid_priority(u: str) -> int:
            u_str = str(u).lower()
            if "/aweme/v1/play/" in u_str or "play/?" in u_str:
                return 0  # Dynamic play redirect - highest success rate & fresh CDN signature
            if "tiktokcdn.com" in u_str:
                return 1
            if "tiktokv.com" in u_str:
                return 2
            if "bytevc1" in u_str:
                return 3
            if "v16-webapp-prime" in u_str or "v19-webapp-prime" in u_str:
                return 6  # Frequently expired tokens / 403, try last
            return 4
        sorted_urls.sort(key=_vid_priority)

    last_err = "No candidate URLs"
    temp_path = destination.with_name(destination.name + ".part")

    for url in sorted_urls:
        if not url or not str(url).startswith("http"):
            continue
        try:
            with client.request(url, headers={"Referer": referer}, attempts=2) as response:
                content_type = response.headers.get_content_type().lower()
                first_chunk = response.read(16 * 1024)
                valid, real_ext, _mime = detect_media_magic(first_chunk, content_type)
                if not valid:
                    last_err = f"Invalid media content-type or magic bytes ({content_type})"
                    continue
                if expected_kind == "video" and real_ext not in ("mp4", "webm"):
                    last_err = f"Expected video container, got {real_ext}"
                    continue
                if expected_kind == "photo" and real_ext not in ("jpg", "png", "webp", "gif"):
                    last_err = f"Expected image format, got {real_ext}"
                    continue

                destination.parent.mkdir(parents=True, exist_ok=True)
                total_written = 0
                with temp_path.open("wb") as out_f:
                    out_f.write(first_chunk)
                    total_written += len(first_chunk)
                    while True:
                        chunk = response.read(256 * 1024)
                        if not chunk:
                            break
                        out_f.write(chunk)
                        total_written += len(chunk)

                if total_written <= 0:
                    last_err = "Empty file downloaded"
                    try:
                        temp_path.unlink()
                    except FileNotFoundError:
                        pass
                    continue

                final_path = destination.with_suffix("." + real_ext)
                os.replace(temp_path, final_path)
                return (True, final_path, total_written, "")
        except Exception as exc:
            last_err = str(exc)
            try:
                temp_path.unlink()
            except FileNotFoundError:
                pass

    return (False, None, 0, last_err)



_TIKWM_CACHE: dict[str, dict] = {}
_TIKWM_LOCK = threading.Lock()


def fetch_tikwm_post_metadata(post_id: str, username: str) -> dict:
    """
    Fetch TikTok post metadata and direct stream URLs from TikWM API.
    Caches results per post_id so multiple slide requests do not re-query.
    """
    with _TIKWM_LOCK:
        if post_id in _TIKWM_CACHE:
            return _TIKWM_CACHE[post_id]

    target_url = f"https://www.tiktok.com/@{username}/video/{post_id}" if username else post_id
    try:
        data_bytes = urllib.parse.urlencode({
            "url": target_url,
            "count": 12,
            "cursor": 0,
            "web": 1,
            "hd": 1,
        }).encode("utf-8")
        req = urllib.request.Request(
            "https://www.tikwm.com/api/",
            data=data_bytes,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
                "Referer": "https://www.tikwm.com/",
            },
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw_body = resp.read().decode("utf-8")
            payload = json.loads(raw_body)
            if payload.get("code") == 0 and isinstance(payload.get("data"), dict):
                data = payload["data"]
                with _TIKWM_LOCK:
                    _TIKWM_CACHE[post_id] = data
                return data
    except Exception:
        pass
    return {}


def download_video_stream_with_fallbacks(
    client: TikTokClient,
    video_urls: list[str] | tuple[str, ...],
    destination: Path,
    *,
    post_id: str,
    username: str,
    referer: str,
) -> tuple[bool, Path | None, int, str, int]:
    """
    Download a TikTok video using multi-engine fallbacks:
      1. Direct tt-dlp stream candidates.
      2. TikWM API stream (hdplay/play).
      3. Refresh embed via client.
      4. yt-dlp native extraction.
    Validates integrity with validate_media_file().
    Returns (success, final_path, size_bytes, error_msg, retries).
    """
    retries = 0
    specific_error = ""

    # 1. Try candidate URLs from tt-dlp
    if video_urls:
        ok, final_path, fsize, err_str = download_single_stream(
            client,
            video_urls,
            destination,
            referer=referer,
            expected_kind="video",
        )
        if ok and final_path and final_path.is_file():
            is_valid, val_err = validate_media_file(final_path, "video")
            if is_valid:
                return True, final_path, fsize, "", retries
            specific_error = "INVALID_MEDIA"
            try:
                final_path.unlink()
            except OSError:
                pass
            retries += 1
        elif not ok:
            err_lower = str(err_str).lower()
            if "403" in err_lower or "forbidden" in err_lower:
                specific_error = "CDN_FORBIDDEN"
            elif "429" in err_lower or "rate" in err_lower:
                specific_error = "PROVIDER_RATE_LIMITED"
            elif "404" in err_lower:
                specific_error = "MEDIA_NOT_FOUND"
            elif "timeout" in err_lower or "timed out" in err_lower:
                specific_error = "RESOLVER_TIMEOUT"
            elif "magic" in err_lower or "container" in err_lower:
                specific_error = "INVALID_MEDIA"
            retries += 1

    # 2. Multi-engine Fallback A: TikWM
    if post_id:
        tikwm_data = fetch_tikwm_post_metadata(post_id, username)
        if tikwm_data:
            if not tikwm_data.get("play") and tikwm_data.get("images"):
                return False, None, 0, "PHOTO_DISCOVERED", retries

            play_candidates = [
                tikwm_data.get("hdplay"),
                tikwm_data.get("play"),
                tikwm_data.get("wmplay"),
            ]
            play_candidates = [p for p in play_candidates if p]
            for play_path in play_candidates:
                full_url = f"https://www.tikwm.com{play_path}" if play_path.startswith("/") else play_path
                temp_path = destination.with_name(destination.name + ".part")
                try:
                    dl_req = urllib.request.Request(
                        full_url,
                        headers={
                            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
                            "Referer": "https://www.tikwm.com/",
                        },
                    )
                    with urllib.request.urlopen(dl_req, timeout=20) as resp:
                        head = resp.read(16 * 1024)
                        valid, real_ext, _ = detect_media_magic(head, resp.headers.get_content_type() or "")
                        if valid and real_ext in ("mp4", "webm"):
                            destination.parent.mkdir(parents=True, exist_ok=True)
                            with temp_path.open("wb") as out_f:
                                out_f.write(head)
                                total_bytes = len(head)
                                while True:
                                    chunk = resp.read(256 * 1024)
                                    if not chunk:
                                        break
                                    out_f.write(chunk)
                                    total_bytes += len(chunk)
                            final_target = destination.with_suffix(f".{real_ext}")
                            if final_target.exists():
                                try:
                                    final_target.unlink()
                                except OSError:
                                    pass
                            os.replace(temp_path, final_target)
                            is_valid, _ = validate_media_file(final_target, "video")
                            if is_valid:
                                return True, final_target, total_bytes, "", retries
                            specific_error = "INVALID_MEDIA"
                            try:
                                final_target.unlink()
                            except OSError:
                                pass
                            retries += 1
                except urllib.error.HTTPError as h_err:
                    retries += 1
                    if h_err.code == 429:
                        specific_error = "PROVIDER_RATE_LIMITED"
                    elif h_err.code == 403:
                        specific_error = "CDN_FORBIDDEN"
                    try:
                        temp_path.unlink()
                    except FileNotFoundError:
                        pass
                except Exception:
                    retries += 1
                    try:
                        temp_path.unlink()
                    except FileNotFoundError:
                        pass

    # 3. Multi-engine Fallback B: Refresh embed via client
    if post_id:
        try:
            embed_item = client.media_from_embed(post_id)
            if embed_item.is_photo:
                return False, None, 0, "PHOTO_DISCOVERED", retries
            if embed_item.video_urls:
                ok, final_path, fsize, _ = download_single_stream(
                    client,
                    list(embed_item.video_urls),
                    destination,
                    referer=referer,
                    expected_kind="video",
                )
                if ok and final_path and final_path.is_file():
                    is_valid, _ = validate_media_file(final_path, "video")
                    if is_valid:
                        return True, final_path, fsize, "", retries
                    specific_error = "INVALID_MEDIA"
                    try:
                        final_path.unlink()
                    except OSError:
                        pass
                    retries += 1
                elif not ok:
                    retries += 1
        except Exception:
            retries += 1

    # 4. Multi-engine Fallback C: yt-dlp
    if post_id:
        target_url = f"https://www.tiktok.com/@{username}/video/{post_id}" if username else f"https://www.tiktok.com/video/{post_id}"
        out_tmpl = str(destination.with_suffix(".%(ext)s"))
        env = dict(os.environ)
        env.pop("PYTHONHOME", None)
        try:
            cmd = [
                sys.executable, "-m", "yt_dlp",
                "--force-ipv4",
                "-f", "b/best",
                "--no-playlist",
                "--no-warnings",
                "--retries", "2",
                "--socket-timeout", "15",
                "-o", out_tmpl,
                "--", target_url,
            ]
            proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=25, env=env)
            for cand in destination.parent.glob(f"{destination.stem}.*"):
                if cand.suffix.lower() in (".mp4", ".webm", ".mkv") and cand.stat().st_size > 1024:
                    is_valid, _ = validate_media_file(cand, "video")
                    if is_valid:
                        return True, cand, cand.stat().st_size, "", retries
                    specific_error = "INVALID_MEDIA"
                    try:
                        cand.unlink()
                    except OSError:
                        pass
                    retries += 1
        except Exception:
            retries += 1

    final_err = specific_error or "All video download engines exhausted"
    return False, None, 0, final_err, retries


def download_photo_slide_with_fallbacks(
    client: TikTokClient,
    candidate_urls: list[str],
    destination: Path,
    *,
    post_id: str,
    username: str,
    slide_idx: int,
    referer: str,
) -> tuple[bool, Path | None, int, str, int]:
    """
    Download a single photo slide with candidate URLs, falling back to TikWM.
    Validates integrity with validate_media_file().
    Returns (success, final_path, size_bytes, error_msg, retries).
    """
    retries = 0
    if candidate_urls:
        ok, final_path, fsize, _ = download_single_stream(
            client,
            candidate_urls,
            destination,
            referer=referer,
            expected_kind="photo",
        )
        if ok and final_path and final_path.is_file():
            is_valid, _ = validate_media_file(final_path, "photo")
            if is_valid:
                return True, final_path, fsize, "", retries
            try:
                final_path.unlink()
            except OSError:
                pass
            retries += 1
        elif not ok:
            retries += 1

    # Fallback to TikWM images
    if post_id:
        tikwm_data = fetch_tikwm_post_metadata(post_id, username)
        images = tikwm_data.get("images") or []
        if isinstance(images, list) and slide_idx < len(images):
            img_url = images[slide_idx]
            if img_url and str(img_url).startswith("http"):
                temp_path = destination.with_name(destination.name + ".part")
                try:
                    dl_req = urllib.request.Request(
                        img_url,
                        headers={
                            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
                            "Referer": "https://www.tiktok.com/",
                        },
                    )
                    with urllib.request.urlopen(dl_req, timeout=20) as resp:
                        head = resp.read(16 * 1024)
                        valid, real_ext, _ = detect_media_magic(head, resp.headers.get_content_type() or "")
                        if valid and real_ext in ("jpg", "png", "webp", "gif"):
                            destination.parent.mkdir(parents=True, exist_ok=True)
                            with temp_path.open("wb") as out_f:
                                out_f.write(head)
                                total_bytes = len(head)
                                while True:
                                    chunk = resp.read(256 * 1024)
                                    if not chunk:
                                        break
                                    out_f.write(chunk)
                                    total_bytes += len(chunk)
                            final_target = destination.with_suffix(f".{real_ext}")
                            if final_target.exists():
                                try:
                                    final_target.unlink()
                                except OSError:
                                    pass
                            os.replace(temp_path, final_target)
                            is_valid, _ = validate_media_file(final_target, "photo")
                            if is_valid:
                                return True, final_target, total_bytes, "", retries
                            try:
                                final_target.unlink()
                            except OSError:
                                pass
                            retries += 1
                except Exception:
                    retries += 1
                    try:
                        temp_path.unlink()
                    except FileNotFoundError:
                        pass

    return False, None, 0, "Photo slide download failed", retries


def download_live_motion_with_fallbacks(
    client: TikTokClient,
    candidate_urls: list[str],
    destination: Path,
    *,
    post_id: str,
    username: str,
    slide_idx: int,
    referer: str,
) -> tuple[bool, Path | None, int, str, int]:
    """
    Download companion Live Photo motion video (.mp4) for a given slide.
    Validates integrity with validate_media_file(..., "video").
    Returns (success, final_path, size_bytes, error_msg, retries).
    """
    retries = 0
    if candidate_urls:
        ok, final_path, fsize, _ = download_single_stream(
            client,
            candidate_urls,
            destination,
            referer=referer,
            expected_kind="video",
        )
        if ok and final_path and final_path.is_file():
            is_valid, _ = validate_media_file(final_path, "video")
            if is_valid:
                return True, final_path, fsize, "", retries
            try:
                final_path.unlink()
            except OSError:
                pass
            retries += 1
        elif not ok:
            retries += 1

    return False, None, 0, "No motion video available for this slide", retries


def run_download_pack(config_path: Path) -> dict:
    t_start = time.perf_counter()
    try:
        cfg = json.loads(config_path.read_text(encoding="utf-8"))
    except Exception as exc:
        return {
            "ok": False,
            "errorCode": "SCRAPER_FAILED",
            "message": f"Invalid job config: {exc}",
        }

    username = str(cfg.get("username") or "").strip()
    media_type = str(cfg.get("mediaType") or "all").strip().lower()
    limit = int(cfg.get("limit") if cfg.get("limit") is not None else 25)
    sort = str(cfg.get("sort") or "latest").strip().lower()
    selected_ids = [str(x).strip() for x in (cfg.get("selectedPostIds") or []) if str(x).strip()]
    storage_dir = Path(cfg.get("storageDir") or (Path(tempfile.gettempdir()) / "mdy-account-packs")).resolve()
    job_dir = Path(cfg.get("jobDir") or (storage_dir / "jobs" / random_id8())).resolve()
    max_posts = int(cfg.get("maxPosts") or 10000)
    max_zip_bytes = int(cfg.get("maxZipBytes") or (20 * 1024 * 1024 * 1024))
    concurrency = max(1, min(6, int(cfg.get("concurrency") or 4)))

    emit_progress({
        "status": "scanning_profile",
        "totalPosts": 0,
        "processedPosts": 0,
        "completedPosts": 0,
        "failedPosts": 0,
        "retryingCount": 0,
        "discoveredPosts": 0,
        "discoveredVideos": 0,
        "discoveredPhotos": 0,
        "discoveredCarousels": 0,
        "downloadedFiles": 0,
        "failedFiles": 0,
        "progress": 5,
        "stageText": "Scanning profile...",
    })

    t_scan_start = time.perf_counter()
    clean_uname = username.lstrip("@").split("/")[-1].strip().lower()
    cache_file = storage_dir / "cache" / f"{clean_uname}.json"

    cached_entries = []
    cached_profile = {}
    if cache_file.is_file():
        try:
            cached_data = json.loads(cache_file.read_text(encoding="utf-8"))
            if time.time() - int(cached_data.get("cachedAt") or 0) < 14400:
                cached_entries = list(cached_data.get("entries") or [])
                cached_profile = cached_data.get("profile") or {}
        except Exception:
            cached_entries = []

    cached_by_id = {str(p.get("id")): p for p in cached_entries if p.get("id")}

    resolved = None
    if selected_ids and all(pid in cached_by_id for pid in selected_ids):
        canonical_username = (cached_profile.get("username") or username).lstrip("@")
        target_posts = [cached_by_id[pid] for pid in selected_ids[:max_posts]]
        resolved = {
            "ok": True,
            "username": canonical_username,
            "profile": cached_profile,
            "posts": target_posts,
            "allEntries": cached_entries,
        }
    elif cached_entries and not selected_ids:
        def _mtype(e: dict) -> bool:
            if media_type in ("videos", "video"):
                return e.get("type") == "video"
            if media_type in ("photos", "photo"):
                return e.get("type") == "photo"
            return True

        filtered = [e for e in cached_entries if _mtype(e)]
        if limit > 0 and len(filtered) >= limit:
            canonical_username = (cached_profile.get("username") or username).lstrip("@")
            target_posts = filtered[:min(limit, max_posts)]
            resolved = {
                "ok": True,
                "username": canonical_username,
                "profile": cached_profile,
                "posts": target_posts,
                "allEntries": cached_entries,
            }
        elif limit <= 0 and cached_data.get("allFetched") and cached_data.get("paginationExhausted") and len(filtered) > 50:
            canonical_username = (cached_profile.get("username") or username).lstrip("@")
            resolved = {
                "ok": True,
                "username": canonical_username,
                "profile": cached_profile,
                "posts": filtered[:max_posts],
                "allEntries": cached_entries,
            }

    if resolved is None:
        def _stage_cb(stage_name: str):
            emit_progress({
                "status": stage_name,
                "totalPosts": 0,
                "processedPosts": 0,
                "completedPosts": 0,
                "failedPosts": 0,
                "retryingCount": 0,
                "discoveredPosts": 0,
                "discoveredVideos": 0,
                "discoveredPhotos": 0,
                "discoveredCarousels": 0,
                "downloadedFiles": 0,
                "failedFiles": 0,
                "progress": 8 if stage_name == "scanning_profile" else 12,
                "stageText": "Scanning profile...",
            })

        res = resolve_profile_and_posts(
            username,
            media_type=media_type,
            limit=limit,
            sort=sort,
            storage_dir=storage_dir,
            max_posts=max_posts,
            on_stage=_stage_cb,
        )
        if not res.get("ok"):
            return res
        resolved = {
            "ok": True,
            "username": res["username"],
            "profile": res["profile"],
            "posts": res["posts"],
            "allEntries": res.get("allEntries") or res["posts"],
        }

    t_scan = round(time.perf_counter() - t_scan_start, 2)
    canonical_username = resolved["username"]
    profile_data = resolved["profile"]

    if selected_ids:
        pool = resolved.get("allEntries") or resolved.get("posts") or []
        combined_pool = {str(p.get("id")): p for p in cached_entries if p.get("id")}
        for p in pool:
            if p.get("id"):
                combined_pool[str(p.get("id"))] = p

        final_targets = []
        missing_ids = []
        for pid in selected_ids[:max_posts]:
            if pid in combined_pool:
                final_targets.append(combined_pool[pid])
            else:
                missing_ids.append(pid)

        if missing_ids:
            for pid in missing_ids:
                tikwm_data = fetch_tikwm_post_metadata(pid, canonical_username)
                if tikwm_data:
                    is_photo = bool(not tikwm_data.get("play") and tikwm_data.get("images"))
                    vids = [tikwm_data.get("hdplay"), tikwm_data.get("play"), tikwm_data.get("wmplay")]
                    vids = [f"https://www.tikwm.com{v}" if v.startswith("/") else v for v in vids if v]
                    final_targets.append({
                        "id": pid,
                        "postId": pid,
                        "type": "photo" if is_photo else "video",
                        "mediaType": "photo" if is_photo else "video",
                        "caption": tikwm_data.get("title") or "",
                        "createdAt": int(tikwm_data.get("create_time") or time.time()),
                        "duration": int(tikwm_data.get("duration") or 0),
                        "imageCount": len(tikwm_data.get("images") or []) if is_photo else 0,
                        "thumbnailUrl": tikwm_data.get("cover") or "",
                        "videoUrls": vids if not is_photo else [],
                        "imageUrls": [[img] for img in tikwm_data.get("images") or []] if is_photo else [],
                    })
                else:
                    final_targets.append({
                        "id": pid,
                        "postId": pid,
                        "type": "video",
                        "mediaType": "video",
                        "caption": "",
                        "createdAt": int(time.time()),
                        "duration": 0,
                        "imageCount": 0,
                        "thumbnailUrl": "",
                        "videoUrls": [],
                        "imageUrls": [],
                    })
        target_posts = final_targets
    else:
        target_posts = list(resolved["posts"])

    if not target_posts:
        return {
            "ok": False,
            "errorCode": "NO_PUBLIC_POSTS",
            "message": "Tidak ada postingan yang cocok untuk diunduh.",
        }

    total_posts = len(target_posts)
    discovered_videos = sum(1 for p in target_posts if classify_post(p) == "VIDEO")
    discovered_photos = sum(1 for p in target_posts if classify_post(p) == "PHOTO")
    discovered_carousels = sum(1 for p in target_posts if classify_post(p) in ("CAROUSEL", "MIXED"))

    emit_progress({
        "status": "downloading",
        "totalPosts": total_posts,
        "processedPosts": 0,
        "completedPosts": 0,
        "failedPosts": 0,
        "retryingCount": 0,
        "discoveredPosts": total_posts,
        "discoveredVideos": discovered_videos,
        "discoveredPhotos": discovered_photos,
        "discoveredCarousels": discovered_carousels,
        "downloadedFiles": 0,
        "failedFiles": 0,
        "progress": 15,
        "stageText": f"Downloading: 0/{total_posts} | Completed: 0 | Failed: 0 | Retrying: 0",
    })

    media_dir = job_dir / "media"
    downloads_dir = job_dir / "downloads"
    manifest_file = job_dir / "manifest.json"
    media_dir.mkdir(parents=True, exist_ok=True)
    downloads_dir.mkdir(parents=True, exist_ok=True)
    job_dir.mkdir(parents=True, exist_ok=True)
    referer = f"{ROOT}/@{canonical_username}"

    # Load existing checkpoint if present (failure recovery)
    checkpoint_results_by_id: dict[str, dict] = {}
    if manifest_file.is_file():
        try:
            prev_mf_data = json.loads(manifest_file.read_text(encoding="utf-8"))
            for itm in prev_mf_data.get("items", []):
                pid = str(itm.get("postId") or "")
                if pid and itm.get("downloadStatus") == "SUCCESS":
                    verified_files = []
                    all_files_ok = True
                    for fname in itm.get("files", []):
                        fpath = media_dir / fname
                        if fpath.is_file() and fpath.stat().st_size > 0:
                            kind = "video" if fname.endswith((".mp4", ".webm")) else "photo"
                            ok_v, _ = validate_media_file(fpath, kind)
                            if ok_v:
                                verified_files.append((fname, fpath, fpath.stat().st_size))
                            else:
                                all_files_ok = False
                                break
                        else:
                            all_files_ok = False
                            break
                    if all_files_ok and verified_files:
                        checkpoint_results_by_id[pid] = {
                            "postId": pid,
                            "postUrl": itm.get("postUrl") or "",
                            "postType": itm.get("postType") or "VIDEO",
                            "mediaCount": len(verified_files),
                            "downloadStatus": "SUCCESS",
                            "retryCount": int(itm.get("retryCount") or 0),
                            "errorReason": "",
                            "caption": itm.get("caption") or "",
                            "createdAt": itm.get("createdAt") or 0,
                            "files": verified_files,
                            "failed": 0,
                        }
        except Exception:
            checkpoint_results_by_id = {}

    manifest_save_lock = threading.Lock()

    def _persist_manifest_checkpoint(current_results: dict[int, dict], total_target: int):
        with manifest_save_lock:
            manifest_items_list = []
            for seq_idx, post in enumerate(target_posts, start=1):
                pid = str(post.get("id") or post.get("postId") or "")
                post_url = post.get("url") or f"https://www.tiktok.com/@{canonical_username}/video/{pid}"
                classified_type = classify_post(post)
                if seq_idx in current_results:
                    r = current_results[seq_idx]
                    manifest_items_list.append({
                        "index": f"{seq_idx:03d}",
                        "postId": r["postId"],
                        "postUrl": r["postUrl"],
                        "postType": r["postType"],
                        "mediaCount": len(r["files"]),
                        "downloadStatus": r["downloadStatus"],
                        "retryCount": r.get("retryCount", 0),
                        "errorReason": r.get("errorReason", ""),
                        "files": [arc for arc, _, _ in r["files"]],
                        "sizeBytes": sum(fsz for _, _, fsz in r["files"]),
                    })
                elif pid in checkpoint_results_by_id:
                    cp = checkpoint_results_by_id[pid]
                    manifest_items_list.append({
                        "index": f"{seq_idx:03d}",
                        "postId": pid,
                        "postUrl": post_url,
                        "postType": classified_type,
                        "mediaCount": len(cp["files"]),
                        "downloadStatus": "SUCCESS",
                        "retryCount": cp.get("retryCount", 0),
                        "errorReason": "",
                        "files": [arc for arc, _, _ in cp["files"]],
                        "sizeBytes": sum(fsz for _, _, fsz in cp["files"]),
                    })
                else:
                    manifest_items_list.append({
                        "index": f"{seq_idx:03d}",
                        "postId": pid,
                        "postUrl": post_url,
                        "postType": classified_type,
                        "mediaCount": 0,
                        "downloadStatus": "QUEUED",
                        "retryCount": 0,
                        "errorReason": "",
                        "files": [],
                        "sizeBytes": 0,
                    })

            payload = {
                "jobId": str(cfg.get("jobId") or job_dir.name),
                "username": canonical_username,
                "totalPosts": total_target,
                "completed": sum(1 for itm in manifest_items_list if itm["downloadStatus"] == "SUCCESS"),
                "failed": sum(1 for itm in manifest_items_list if itm["downloadStatus"] == "FAILED_AFTER_RETRIES"),
                "items": manifest_items_list,
                "updatedAt": int(time.time()),
            }
            atomic_write_manifest(manifest_file, payload)

    # Establish complete manifest as source of truth BEFORE downloading begins
    _persist_manifest_checkpoint({}, total_posts)

    def _download_post_worker(seq_idx: int, post: dict) -> dict:
        post_id = str(post.get("id") or "")
        prefix = f"{seq_idx:03d}"

        # Resume from checkpoint if already completed and files exist
        if post_id in checkpoint_results_by_id:
            cached_res = dict(checkpoint_results_by_id[post_id])
            cached_res["idx"] = seq_idx
            return cached_res

        worker_settings = Settings(
            output=media_dir,
            cookies=None,
            profile_store=storage_dir / "profiles.json",
            limit=0,
            sleep=0.1,
            overwrite=True,
            dry_run=False,
            stories=False,
            identify=False,
        )
        worker_client = FastTikTokClient(worker_settings)
        post_url = post.get("url") or f"https://www.tiktok.com/@{canonical_username}/video/{post_id}"
        classified_type = classify_post(post)
        total_retries = 0

        if classified_type == "VIDEO":
            video_urls = list(post.get("videoUrls") or [])
            dest_base = media_dir / f"{post_id}.mp4"

            ok, final_path, fsize, err_msg, retries = download_video_stream_with_fallbacks(
                worker_client,
                video_urls,
                dest_base,
                post_id=post_id,
                username=canonical_username,
                referer=referer,
            )
            total_retries += retries

            if not ok and err_msg == "PHOTO_DISCOVERED":
                return _download_post_worker(seq_idx, {
                    **post,
                    "type": "photo",
                })

            if ok and final_path:
                arcname = f"{post_id}{final_path.suffix}"
                return {
                    "idx": seq_idx,
                    "postId": post_id,
                    "postUrl": post_url,
                    "postType": "VIDEO",
                    "mediaCount": 1,
                    "downloadStatus": "SUCCESS",
                    "retryCount": total_retries,
                    "errorReason": "",
                    "caption": post.get("caption") or "",
                    "createdAt": post.get("createdAt") or 0,
                    "files": [(arcname, final_path, fsize)],
                    "failed": 0,
                }
            return {
                "idx": seq_idx,
                "postId": post_id,
                "postUrl": post_url,
                "postType": "VIDEO",
                "mediaCount": 0,
                "downloadStatus": "FAILED_AFTER_RETRIES",
                "retryCount": total_retries,
                "errorReason": err_msg or "Video download failed after retries",
                "caption": post.get("caption") or "",
                "createdAt": post.get("createdAt") or 0,
                "files": [],
                "failed": 1,
            }

        # Photo post -> Distinguish Single Photo vs Photo Slideshow
        image_groups = [list(g) for g in (post.get("imageUrls") or []) if g]
        live_groups = [list(g) for g in (post.get("livePhotoUrls") or []) if g]
        expected_count = max(len(image_groups), int(post.get("imageCount") or 1), 1)
        if len(image_groups) < expected_count and post_id:
            try:
                refreshed = worker_client.media_from_embed(post_id)
                if refreshed.image_urls:
                    image_groups = [list(g) for g in refreshed.image_urls if g]
            except Exception:
                pass

        if not image_groups and post_id:
            tikwm_data = fetch_tikwm_post_metadata(post_id, canonical_username)
            if tikwm_data.get("images"):
                image_groups = [[u] for u in tikwm_data["images"] if u]

        saved_files = []
        failed_slides = 0
        total_slides = max(len(image_groups), 1)
        is_single_photo = total_slides <= 1
        classified_type = "SINGLE PHOTO" if is_single_photo else "SLIDESHOW"
        slide_err = ""

        for slide_idx in range(1, total_slides + 1):
            urls = image_groups[slide_idx - 1] if slide_idx <= len(image_groups) else []
            slide_dest = media_dir / (f"{post_id}.jpg" if is_single_photo else f"{post_id}_{slide_idx:02d}.jpg")
            ok, final_path, fsize, s_err, retries = download_photo_slide_with_fallbacks(
                worker_client,
                urls,
                slide_dest,
                post_id=post_id,
                username=canonical_username,
                slide_idx=slide_idx - 1,
                referer=referer,
            )
            total_retries += retries
            if ok and final_path:
                if is_single_photo:
                    arcname = f"{post_id}{final_path.suffix}"
                else:
                    arcname = f"{post_id}_{slide_idx:02d}{final_path.suffix}"
                saved_files.append((arcname, final_path, fsize))
            else:
                failed_slides += 1
                if not slide_err:
                    slide_err = s_err

            # Companion Live Photo motion video if available
            live_urls = live_groups[slide_idx - 1] if slide_idx <= len(live_groups) else []
            if live_urls:
                live_dest = media_dir / (f"{post_id}-live.mp4" if is_single_photo else f"{post_id}_{slide_idx:02d}-live.mp4")
                ok_l, final_l, fsize_l, _, retries_l = download_live_motion_with_fallbacks(
                    worker_client,
                    live_urls,
                    live_dest,
                    post_id=post_id,
                    username=canonical_username,
                    slide_idx=slide_idx - 1,
                    referer=referer,
                )
                total_retries += retries_l
                if ok_l and final_l:
                    if is_single_photo:
                        arcname_l = f"{post_id}-live{final_l.suffix}"
                    else:
                        arcname_l = f"{post_id}_{slide_idx:02d}-live{final_l.suffix}"
                    saved_files.append((arcname_l, final_l, fsize_l))

        status = "SUCCESS" if len(saved_files) > 0 else "FAILED_AFTER_RETRIES"
        err_reason = "" if status == "SUCCESS" and failed_slides == 0 else (slide_err or f"{failed_slides} slide(s) failed")

        return {
            "idx": seq_idx,
            "postId": post_id,
            "postUrl": post_url,
            "postType": classified_type,
            "mediaCount": len(saved_files),
            "downloadStatus": status,
            "retryCount": total_retries,
            "errorReason": err_reason,
            "caption": post.get("caption") or "",
            "createdAt": post.get("createdAt") or 0,
            "files": saved_files,
            "failed": failed_slides,
        }

    t_dl_start = time.perf_counter()
    processed_posts = 0
    completed_posts = 0
    failed_posts = 0
    retrying_count = 0
    downloaded_files = 0
    failed_files = 0
    videos_downloaded = 0
    photos_downloaded = 0
    single_photos_downloaded = 0
    slideshow_posts = 0
    slideshow_images_downloaded = 0
    total_media_bytes = 0
    results_by_idx: dict[int, dict] = {}

    try:
        with ThreadPoolExecutor(max_workers=concurrency) as executor:
            future_map = {
                executor.submit(_download_post_worker, seq_idx, post): seq_idx
                for seq_idx, post in enumerate(target_posts, start=1)
            }
            for fut in as_completed(future_map):
                seq_idx = future_map[fut]
                try:
                    res_item = fut.result()
                except Exception as exc:
                    target_p = target_posts[seq_idx - 1]
                    res_item = {
                        "idx": seq_idx,
                        "postId": str(target_p.get("id") or ""),
                        "postUrl": target_p.get("url") or f"https://www.tiktok.com/@{canonical_username}/video/{target_p.get('id')}",
                        "postType": classify_post(target_p),
                        "mediaCount": 0,
                        "downloadStatus": "FAILED_AFTER_RETRIES",
                        "retryCount": 1,
                        "errorReason": str(exc),
                        "caption": "",
                        "createdAt": 0,
                        "files": [],
                        "failed": 1,
                    }

                results_by_idx[seq_idx] = res_item
                _persist_manifest_checkpoint(results_by_idx, total_posts)

                processed_posts += 1
                if res_item["downloadStatus"] == "SUCCESS":
                    completed_posts += 1
                else:
                    failed_posts += 1
                retrying_count += res_item.get("retryCount", 0)

                files_list = res_item["files"]
                downloaded_files += len(files_list)
                failed_files += res_item["failed"]
                if res_item["postType"] == "VIDEO" and files_list:
                    videos_downloaded += 1
                elif res_item["postType"] == "SINGLE PHOTO" and files_list:
                    single_photos_downloaded += 1
                    photos_downloaded += 1
                else:
                    slideshow_posts += 1
                    slideshow_images_downloaded += len(files_list)
                    photos_downloaded += len(files_list)

                for _arc, _fpath, fsz in files_list:
                    total_media_bytes += fsz

                pct = min(88, 15 + int(round((processed_posts / max(1, total_posts)) * 73)))
                status_key = "downloading_photos" if res_item["postType"] != "VIDEO" else "downloading_videos"
                emit_progress({
                    "status": status_key,
                    "totalPosts": total_posts,
                    "processedPosts": processed_posts,
                    "completedPosts": completed_posts,
                    "failedPosts": failed_posts,
                    "retryingCount": retrying_count,
                    "discoveredPosts": total_posts,
                    "discoveredVideos": discovered_videos,
                    "discoveredPhotos": discovered_photos,
                    "discoveredCarousels": discovered_carousels,
                    "downloadedFiles": downloaded_files,
                    "failedFiles": failed_files,
                    "progress": pct,
                    "stageText": f"Downloading: {processed_posts}/{total_posts} | Completed: {completed_posts} | Failed: {failed_posts} | Retrying: {retrying_count}",
                })

                if total_media_bytes > max_zip_bytes:
                    shutil.rmtree(media_dir, ignore_errors=True)
                    shutil.rmtree(downloads_dir, ignore_errors=True)
                    return {
                        "ok": False,
                        "errorCode": "STORAGE_LIMIT_EXCEEDED",
                        "message": "Total media size exceeded maximum allowed pack limit.",
                    }

        t_download = round(time.perf_counter() - t_dl_start, 2)

        if downloaded_files <= 0:
            return {
                "ok": False,
                "errorCode": "MEDIA_DOWNLOAD_FAILED",
                "message": "Gagal mengunduh media dari postingan yang dipilih.",
            }

        emit_progress({
            "status": "creating_zip",
            "totalPosts": total_posts,
            "processedPosts": processed_posts,
            "completedPosts": completed_posts,
            "failedPosts": failed_posts,
            "retryingCount": retrying_count,
            "discoveredPosts": total_posts,
            "discoveredVideos": discovered_videos,
            "discoveredPhotos": discovered_photos,
            "discoveredCarousels": discovered_carousels,
            "downloadedFiles": downloaded_files,
            "failedFiles": failed_files,
            "progress": 92,
            "stageText": "Membuat ZIP...",
        })

        t_zip_start = time.perf_counter()
        zip_random = random_id8()
        zip_filename = f"mdy.web.id-{canonical_username}-{zip_random}.zip"
        zip_path = job_dir / zip_filename
        zip_temp_path = job_dir / (zip_filename + ".part")
        output_zip_alias = job_dir / "output.zip"

        manifest_items = []
        zip_entries = []
        used_arcnames = set()

        with zipfile.ZipFile(
            zip_temp_path,
            mode="w",
            compression=zipfile.ZIP_STORED,
            allowZip64=True,
        ) as zf:
            for seq_idx in sorted(results_by_idx.keys()):
                r_item = results_by_idx[seq_idx]
                arc_names = []
                post_bytes = 0
                for arcname, fpath, fsz in r_item["files"]:
                    if fpath.exists() and fpath.stat().st_size > 0:
                        safe_arc = arcname.rsplit("/", 1)[-1]
                        if safe_arc in used_arcnames:
                            stem, dot, ext = safe_arc.rpartition(".")
                            dup_i = 1
                            while True:
                                cand = f"{stem}_dup{dup_i}.{ext}" if dot else f"{safe_arc}_dup{dup_i}"
                                if cand not in used_arcnames:
                                    safe_arc = cand
                                    break
                                dup_i += 1
                        used_arcnames.add(safe_arc)
                        zinfo = zipfile.ZipInfo.from_file(fpath, arcname=safe_arc)
                        zinfo.compress_type = zipfile.ZIP_STORED
                        with fpath.open("rb") as src_f, zf.open(zinfo, mode="w") as dst_f:
                            shutil.copyfileobj(src_f, dst_f, length=256 * 1024)
                        arc_names.append(safe_arc)
                        zip_entries.append(safe_arc)
                        post_bytes += fsz
                    try:
                        fpath.unlink()
                    except OSError:
                        pass

                manifest_items.append({
                    "index": f"{seq_idx:03d}",
                    "postId": r_item["postId"],
                    "postUrl": r_item["postUrl"],
                    "postType": r_item["postType"],
                    "mediaCount": len(arc_names),
                    "downloadStatus": r_item["downloadStatus"],
                    "retryCount": r_item["retryCount"],
                    "errorReason": r_item["errorReason"],
                    "filename": ", ".join(arc_names) if arc_names else r_item["postId"],
                    "files": arc_names,
                    "sizeBytes": post_bytes,
                })

        os.replace(zip_temp_path, zip_path)

        # Create output.zip alias in job_dir as well
        try:
            if output_zip_alias.exists() or output_zip_alias.is_symlink():
                output_zip_alias.unlink()
            if hasattr(os, "link"):
                try:
                    os.link(zip_path, output_zip_alias)
                except OSError:
                    shutil.copy2(zip_path, output_zip_alias)
            else:
                shutil.copy2(zip_path, output_zip_alias)
        except Exception:
            pass

        # Verify Flat ZIP integrity before marking completed (NO profile.json, NO folders)
        if not zipfile.is_zipfile(zip_path):
            raise RuntimeError("Generated file is not a valid ZIP archive.")
        with zipfile.ZipFile(zip_path, mode="r") as verify_zf:
            corrupt_member = verify_zf.testzip()
            if corrupt_member is not None:
                raise RuntimeError(f"Corrupt ZIP entry detected: {corrupt_member}")
            names = verify_zf.namelist()
            if "profile.json" in names:
                raise RuntimeError("profile.json must not be present in ZIP archive.")
            if any("/" in n for n in names):
                raise RuntimeError("ZIP archive must use a flat root structure without folders.")
            if len(names) < 1:
                raise RuntimeError("ZIP archive is missing expected media entries.")

        # Complete cleanup of temporary media and downloads directories
        shutil.rmtree(media_dir, ignore_errors=True)
        shutil.rmtree(downloads_dir, ignore_errors=True)
    except Exception as exc:
        try:
            if "zip_temp_path" in locals() and zip_temp_path.exists():
                zip_temp_path.unlink()
        except OSError:
            pass
        return {
            "ok": False,
            "errorCode": "ZIP_CREATION_FAILED",
            "message": f"Gagal membuat atau memverifikasi file ZIP: {exc}",
        }
    finally:
        shutil.rmtree(media_dir, ignore_errors=True)
        shutil.rmtree(downloads_dir, ignore_errors=True)

    t_zip = round(time.perf_counter() - t_zip_start, 2)
    t_total = round(time.perf_counter() - t_start, 2)
    zip_size = zip_path.stat().st_size

    manifest_summary = {
        "discoveredTotal": total_posts,
        "discoveredVideos": discovered_videos,
        "discoveredPhotos": discovered_photos,
        "discoveredCarousels": discovered_carousels,
        "completed": completed_posts,
        "failed": failed_posts,
        "totalRetries": retrying_count,
        "zipMediaCount": len(zip_entries),
        "singlePhotosDownloaded": single_photos_downloaded,
        "slideshowPosts": slideshow_posts,
        "slideshowImagesDownloaded": slideshow_images_downloaded,
        "videosDownloaded": videos_downloaded,
        "totalMediaFiles": downloaded_files,
        "items": manifest_items,
    }

    emit_progress({
        "status": "uploading_artifact",
        "totalPosts": total_posts,
        "processedPosts": processed_posts,
        "completedPosts": completed_posts,
        "failedPosts": failed_posts,
        "retryingCount": retrying_count,
        "discoveredPosts": total_posts,
        "discoveredVideos": discovered_videos,
        "discoveredPhotos": discovered_photos,
        "discoveredCarousels": discovered_carousels,
        "downloadedFiles": downloaded_files,
        "failedFiles": failed_files,
        "singlePhotosDownloaded": single_photos_downloaded,
        "slideshowPosts": slideshow_posts,
        "slideshowImagesDownloaded": slideshow_images_downloaded,
        "videosDownloaded": videos_downloaded,
        "totalMediaFiles": downloaded_files,
        "progress": 97,
        "stageText": "Menyiapkan download...",
    })

    return {
        "ok": True,
        "status": "completed",
        "username": canonical_username,
        "zipPath": str(zip_path),
        "zipFilename": zip_filename,
        "zipSize": zip_size,
        "zipEntries": zip_entries,
        "totalPosts": total_posts,
        "processedPosts": processed_posts,
        "completedPosts": completed_posts,
        "failedPosts": failed_posts,
        "retryingCount": retrying_count,
        "discoveredVideos": discovered_videos,
        "discoveredPhotos": discovered_photos,
        "discoveredCarousels": discovered_carousels,
        "downloadedFiles": downloaded_files,
        "failedFiles": failed_files,
        "videosDownloaded": videos_downloaded,
        "photosDownloaded": photos_downloaded,
        "singlePhotosDownloaded": single_photos_downloaded,
        "slideshowPosts": slideshow_posts,
        "slideshowImagesDownloaded": slideshow_images_downloaded,
        "totalMediaFiles": downloaded_files,
        "totalMediaBytes": total_media_bytes,
        "manifest": manifest_summary,
        "timing": {
            "scan": t_scan,
            "download": t_download,
            "zip": t_zip,
            "artifact": 0.0,
            "total": t_total,
        },
    }


def main() -> int:
    if len(sys.argv) < 2:
        emit_result({"ok": False, "errorCode": "SCRAPER_FAILED", "message": "Missing bridge mode"})
        return 1

    mode = sys.argv[1].strip().lower()

    if mode == "check":
        if sys.version_info < (3, 10):
            emit_result({
                "ok": False,
                "errorCode": "PYTHON_NOT_FOUND",
                "message": f"Python 3.10+ required, found {sys.version.split()[0]}",
            })
            return 1
        if tt_dlp is None:
            emit_result({
                "ok": False,
                "errorCode": "TT_DLP_NOT_INSTALLED",
                "message": f"tt-dlp is not installed: {_TT_DLP_IMPORT_ERROR}",
            })
            return 1
        emit_result({
            "ok": True,
            "pythonVersion": sys.version.split()[0],
            "ttDlpVersion": getattr(tt_dlp, "__version__", "1.4.0"),
        })
        return 0

    if mode == "analyze":
        if len(sys.argv) < 7:
            emit_result({"ok": False, "errorCode": "SCRAPER_FAILED", "message": "Missing analyze arguments"})
            return 1
        username = sys.argv[2]
        media_type = sys.argv[3]
        try:
            limit = int(sys.argv[4])
        except ValueError:
            limit = 0
        sort = sys.argv[5]
        storage_dir = Path(sys.argv[6]).resolve()
        max_posts = int(sys.argv[7]) if len(sys.argv) > 7 else 10000

        res = resolve_profile_and_posts(
            username,
            media_type=media_type,
            limit=limit,
            sort=sort,
            storage_dir=storage_dir,
            max_posts=max_posts,
        )
        emit_result(res)
        return 0 if res.get("ok") else 1

    if mode == "download_pack":
        if len(sys.argv) < 3:
            emit_result({"ok": False, "errorCode": "SCRAPER_FAILED", "message": "Missing job config path"})
            return 1
        config_path = Path(sys.argv[2]).resolve()
        res = run_download_pack(config_path)
        emit_result(res)
        return 0 if res.get("ok") else 1

    emit_result({"ok": False, "errorCode": "SCRAPER_FAILED", "message": f"Unknown mode: {mode}"})
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
