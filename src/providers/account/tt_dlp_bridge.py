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
        Subclass of tt_dlp.client.TikTokClient with responsive retry timing for web API requests.
        """

        def _retry_delay(self, attempt: int) -> float:
            return min(0.8 * attempt, 3.0) + random.uniform(0.05, 0.35)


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
        "stats": {
            "views": _stat_int("playCount"),
            "likes": _stat_int("diggCount"),
            "comments": _stat_int("commentCount"),
            "shares": _stat_int("shareCount"),
        },
    }


def resolve_profile_and_posts(
    raw_username: str,
    *,
    media_type: str = "all",
    limit: int = 25,
    sort: str = "latest",
    storage_dir: Path,
    max_posts: int = 100,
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
    elif not (cached_identity and cached_identity.sec_uid) and oembed.get("exists") is not True:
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

    # Resolve sec_uid from a recent post embed if not yet known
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
    effective_max = max(1, min(int(max_posts or 100), 5000))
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

    if identity.sec_uid:
        cursor = int(time.time()) * 1000
        oldest_cursor = 1_472_706_000_000
        empty_pages = 0
        page_num = 0
        max_pages = max(8, (effective_max // 12) + 6)

        while cursor >= oldest_cursor and page_num < max_pages:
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
            except TikTokError:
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

            empty_pages = empty_pages + 1 if new_count == 0 else 0

            # Stop early if sort == "latest" and limit > 0 and we already collected enough matching posts
            matching_so_far = [e for e in ordered_entries if _matches_type(e)]
            if sort_order == "latest" and limit > 0 and len(matching_so_far) >= requested_limit:
                break
            if len(ordered_entries) >= effective_max:
                break
            if not data.get("hasMorePrevious") or empty_pages >= 3:
                break

            next_cursor = min(timestamps) * 1000 if timestamps else 0
            if not next_cursor or next_cursor >= cursor:
                next_cursor = cursor - 7 * 86_400_000
            cursor = next_cursor

    # Fallback to creator embed videoList if item_list returned nothing
    if not ordered_entries and recent_list:
        for raw_item in recent_list:
            if not isinstance(raw_item, dict):
                continue
            pid = str(raw_item.get("id") or "")
            if not pid or pid in seen_ids:
                continue
            try:
                embed_item = client.media_from_embed(pid)
                entry = {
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
                }
                seen_ids.add(pid)
                ordered_entries.append(entry)
            except TikTokError:
                continue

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

    filtered_entries = [e for e in ordered_entries if _matches_type(e)][:requested_limit]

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
            "allFetched": bool(not data.get("hasMorePrevious")),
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
        sorted_urls.sort(key=lambda u: 0 if (".jpeg" in u.lower() or ".jpg" in u.lower()) else 1)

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
) -> tuple[bool, Path | None, int, str]:
    """
    Download a TikTok video using multi-engine fallbacks:
      1. Direct tt-dlp stream candidates.
      2. TikWM API stream (hdplay/play).
      3. yt-dlp native extraction.
    Returns (success, final_path, size_bytes, error_msg).
    """
    # 1. Try candidate URLs from tt-dlp
    if video_urls:
        ok, final_path, fsize, _ = download_single_stream(
            client,
            video_urls,
            destination,
            referer=referer,
            expected_kind="video",
        )
        if ok and final_path and final_path.is_file() and fsize > 1024:
            return True, final_path, fsize, ""

    # 2. Multi-engine Fallback A: TikWM
    if post_id:
        tikwm_data = fetch_tikwm_post_metadata(post_id, username)
        if tikwm_data:
            # Check if this post is actually a photo carousel
            if not tikwm_data.get("play") and tikwm_data.get("images"):
                return False, None, 0, "PHOTO_DISCOVERED"

            play_path = (
                tikwm_data.get("hdplay")
                or tikwm_data.get("play")
                or tikwm_data.get("wmplay")
            )
            if play_path:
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
                    with urllib.request.urlopen(dl_req, timeout=25) as resp:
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
                            return True, final_target, total_bytes, ""
                except Exception:
                    try:
                        temp_path.unlink()
                    except FileNotFoundError:
                        pass

    # 3. Multi-engine Fallback B: yt-dlp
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
            # Find produced media file
            for cand in destination.parent.glob(f"{destination.stem}.*"):
                if cand.suffix.lower() in (".mp4", ".webm", ".mkv") and cand.stat().st_size > 1024:
                    with open(cand, "rb") as cf:
                        head = cf.read(16 * 1024)
                    valid, real_ext, _ = detect_media_magic(head, "video/mp4")
                    if valid:
                        return True, cand, cand.stat().st_size, ""
        except Exception:
            pass

    return False, None, 0, "All video download engines exhausted"


def download_photo_slide_with_fallbacks(
    client: TikTokClient,
    candidate_urls: list[str],
    destination: Path,
    *,
    post_id: str,
    username: str,
    slide_idx: int,
    referer: str,
) -> tuple[bool, Path | None, int, str]:
    """
    Download a single photo slide with candidate URLs, falling back to TikWM.
    """
    if candidate_urls:
        ok, final_path, fsize, _ = download_single_stream(
            client,
            candidate_urls,
            destination,
            referer=referer,
            expected_kind="photo",
        )
        if ok and final_path and final_path.is_file() and fsize > 100:
            return True, final_path, fsize, ""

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
                            return True, final_target, total_bytes, ""
                except Exception:
                    try:
                        temp_path.unlink()
                    except FileNotFoundError:
                        pass

    return False, None, 0, "Photo slide download failed"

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
    max_posts = int(cfg.get("maxPosts") or 5000)
    max_zip_bytes = int(cfg.get("maxZipBytes") or (2 * 1024 * 1024 * 1024))
    concurrency = max(1, min(5, int(cfg.get("concurrency") or 4)))

    emit_progress({
        "status": "scanning_profile",
        "totalPosts": 0,
        "processedPosts": 0,
        "downloadedFiles": 0,
        "failedFiles": 0,
        "progress": 5,
        "stageText": "Mengambil postingan...",
    })

    t_scan_start = time.perf_counter()
    # Reuse fresh (< 30 min) analysis cache so media metadata is never scraped twice
    clean_uname = username.lstrip("@").split("/")[-1].strip().lower()
    cache_file = storage_dir / "cache" / f"{clean_uname}.json"
    resolved = None
    if cache_file.is_file():
        try:
            cached_data = json.loads(cache_file.read_text(encoding="utf-8"))
            if time.time() - int(cached_data.get("cachedAt") or 0) < 1800:
                entries = list(cached_data.get("entries") or [])
                is_all_requested = (limit <= 0)
                cache_has_all = bool(cached_data.get("allFetched"))
                cache_sufficient = (not is_all_requested and len(entries) >= limit) or (is_all_requested and cache_has_all)
                if entries and cache_sufficient:
                    if sort == "oldest":
                        entries.sort(key=lambda e: (e.get("createdAt") or 0, e.get("id") or ""))
                    else:
                        entries.sort(key=lambda e: (e.get("createdAt") or 0, e.get("id") or ""), reverse=True)

                    def _mtype(e: dict) -> bool:
                        if media_type in ("videos", "video"):
                            return e.get("type") == "video"
                        if media_type in ("photos", "photo"):
                            return e.get("type") == "photo"
                        return True

                    filtered = [e for e in entries if _mtype(e)]
                    if limit > 0:
                        filtered = filtered[: min(limit, max_posts)]
                    else:
                        filtered = filtered[:max_posts]

                    if not selected_ids or any(e.get("id") in selected_ids for e in entries):
                        resolved = {
                            "ok": True,
                            "username": cached_data["profile"]["username"],
                            "profile": cached_data["profile"],
                            "posts": filtered,
                            "allEntries": entries,
                        }
        except Exception:
            resolved = None

    if resolved is None:
        def _stage_cb(stage_name: str):
            emit_progress({
                "status": stage_name,
                "totalPosts": 0,
                "processedPosts": 0,
                "downloadedFiles": 0,
                "failedFiles": 0,
                "progress": 8 if stage_name == "scanning_profile" else 12,
                "stageText": "Mengambil postingan...",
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
            "allEntries": res["posts"],
        }

    t_scan = round(time.perf_counter() - t_scan_start, 2)
    canonical_username = resolved["username"]
    profile_data = resolved["profile"]
    target_posts = list(resolved["posts"])

    if selected_ids:
        selected_set = set(selected_ids)
        pool = resolved.get("allEntries") or target_posts
        pool_by_id = {str(p.get("id")): p for p in pool if p.get("id")}
        
        final_targets = []
        missing_ids = []
        for pid in selected_ids[:max_posts]:
            if pid in pool_by_id:
                final_targets.append(pool_by_id[pid])
            else:
                missing_ids.append(pid)

        if missing_ids:
            settings = Settings(
                output=storage_dir,
                cookies=None,
                profile_store=storage_dir / "profiles.json",
                limit=0,
                sleep=0.05,
                overwrite=True,
                dry_run=False,
                stories=False,
                identify=False,
            )
            tmp_client = FastTikTokClient(settings)
            for pid in missing_ids:
                try:
                    m = tmp_client.media_from_embed(validate_post_id(pid))
                    final_targets.append({
                        "id": m.post_id,
                        "postId": m.post_id,
                        "type": "photo" if m.is_photo else "video",
                        "mediaType": "photo" if m.is_photo else "video",
                        "caption": m.description,
                        "createdAt": int(time.time()),
                        "duration": 0,
                        "imageCount": int(m.image_count or len(m.image_urls) or 1) if m.is_photo else 0,
                        "thumbnailUrl": "",
                        "videoUrls": list(m.video_urls),
                        "imageUrls": [list(g) for g in m.image_urls],
                    })
                except Exception:
                    tikwm_data = fetch_tikwm_post_metadata(pid, canonical_username)
                    if tikwm_data:
                        is_photo = bool(not tikwm_data.get("play") and tikwm_data.get("images"))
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
                            "videoUrls": [tikwm_data.get("hdplay") or tikwm_data.get("play")] if not is_photo else [],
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

    if not target_posts:
        return {
            "ok": False,
            "errorCode": "NO_PUBLIC_POSTS",
            "message": "Tidak ada postingan yang cocok untuk diunduh.",
        }

    total_posts = len(target_posts)
    emit_progress({
        "status": "downloading",
        "totalPosts": total_posts,
        "processedPosts": 0,
        "downloadedFiles": 0,
        "failedFiles": 0,
        "progress": 15,
        "stageText": f"Mengunduh media 0 / {total_posts}...",
    })

    # Raw downloads go to OS temp folder and are deleted immediately upon entering the ZIP
    temp_raw_root = Path(tempfile.mkdtemp(prefix=f"mdy_raw_{canonical_username}_"))
    job_dir.mkdir(parents=True, exist_ok=True)
    referer = f"{ROOT}/@{canonical_username}"

    def _download_post_worker(seq_idx: int, post: dict) -> dict:
        worker_settings = Settings(
            output=temp_raw_root,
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
        post_id = str(post.get("id") or "")
        post_type = str(post.get("type") or "video")
        prefix = f"{seq_idx:03d}"

        if post_type != "photo":
            video_urls = list(post.get("videoUrls") or [])
            dest_base = temp_raw_root / f"{prefix}.mp4"
            ok = False
            final_path = None
            fsize = 0
            err_msg = ""

            # Attempt 1: Try cached video URLs if available
            if video_urls:
                ok, final_path, fsize, err_msg = download_video_stream_with_fallbacks(
                    worker_client,
                    video_urls,
                    dest_base,
                    post_id=post_id,
                    username=canonical_username,
                    referer=referer,
                )

            # Attempt 2: If failed, refresh fresh video URLs via embed API (guarantees fresh unexpired CDN token)
            if not ok and post_id:
                try:
                    refreshed = worker_client.media_from_embed(post_id)
                    if refreshed.is_photo:
                        return _download_post_worker(seq_idx, {
                            **post,
                            "type": "photo",
                            "imageUrls": [list(g) for g in refreshed.image_urls],
                            "imageCount": refreshed.image_count,
                        })
                    if refreshed.video_urls:
                        ok, final_path, fsize, err_msg = download_video_stream_with_fallbacks(
                            worker_client,
                            list(refreshed.video_urls),
                            dest_base,
                            post_id=post_id,
                            username=canonical_username,
                            referer=referer,
                        )
                except Exception:
                    pass

            # Attempt 3: TikWM multi-engine fallback
            if not ok and post_id:
                tikwm_data = fetch_tikwm_post_metadata(post_id, canonical_username)
                if tikwm_data:
                    if not tikwm_data.get("play") and tikwm_data.get("images"):
                        return _download_post_worker(seq_idx, {
                            **post,
                            "type": "photo",
                            "imageUrls": [[img] for img in tikwm_data["images"] if img],
                            "imageCount": len(tikwm_data.get("images") or []),
                        })
                    tik_vids = [
                        tikwm_data.get("hdplay"),
                        tikwm_data.get("play"),
                        tikwm_data.get("wmplay"),
                    ]
                    tik_vids = [v for v in tik_vids if v]
                    if tik_vids:
                        ok, final_path, fsize, err_msg = download_video_stream_with_fallbacks(
                            worker_client,
                            tik_vids,
                            dest_base,
                            post_id=post_id,
                            username=canonical_username,
                            referer=referer,
                        )

            # Attempt 4: yt-dlp native extraction fallback
            if not ok and post_id:
                ok, final_path, fsize, err_msg = download_video_stream_with_fallbacks(
                    worker_client,
                    [],
                    dest_base,
                    post_id=post_id,
                    username=canonical_username,
                    referer=referer,
                )

            if not ok and err_msg == "PHOTO_DISCOVERED":
                return _download_post_worker(seq_idx, {
                    **post,
                    "type": "photo",
                })

            if ok and final_path:
                arcname = f"{prefix}{final_path.suffix}"
                return {
                    "idx": seq_idx,
                    "postId": post_id,
                    "type": "video",
                    "caption": post.get("caption") or "",
                    "createdAt": post.get("createdAt") or 0,
                    "files": [(arcname, final_path, fsize)],
                    "failed": 0,
                }
            return {
                "idx": seq_idx,
                "postId": post_id,
                "type": "video",
                "caption": post.get("caption") or "",
                "createdAt": post.get("createdAt") or 0,
                "files": [],
                "failed": 1,
            }

        # Photo / slideshow post -> Flat root naming: 002-01.jpg, 002-02.jpg
        image_groups = [list(g) for g in (post.get("imageUrls") or []) if g]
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
        for slide_idx in range(1, total_slides + 1):
            urls = image_groups[slide_idx - 1] if slide_idx <= len(image_groups) else []
            slide_dest = temp_raw_root / f"{prefix}-{slide_idx:02d}.jpg"
            ok, final_path, fsize, _err = download_photo_slide_with_fallbacks(
                worker_client,
                urls,
                slide_dest,
                post_id=post_id,
                username=canonical_username,
                slide_idx=slide_idx - 1,
                referer=referer,
            )
            if ok and final_path:
                arcname = f"{prefix}-{slide_idx:02d}{final_path.suffix}"
                saved_files.append((arcname, final_path, fsize))
            else:
                failed_slides += 1

        return {
            "idx": seq_idx,
            "postId": post_id,
            "type": "photo",
            "caption": post.get("caption") or "",
            "createdAt": post.get("createdAt") or 0,
            "files": saved_files,
            "failed": failed_slides,
        }

    t_dl_start = time.perf_counter()
    processed_posts = 0
    downloaded_files = 0
    failed_files = 0
    videos_downloaded = 0
    photos_downloaded = 0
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
                except Exception:
                    res_item = {
                        "idx": seq_idx,
                        "postId": str(target_posts[seq_idx - 1].get("id") or ""),
                        "type": target_posts[seq_idx - 1].get("type") or "video",
                        "caption": "",
                        "createdAt": 0,
                        "files": [],
                        "failed": 1,
                    }

                results_by_idx[seq_idx] = res_item
                processed_posts += 1
                files_list = res_item["files"]
                downloaded_files += len(files_list)
                failed_files += res_item["failed"]
                if res_item["type"] == "video" and files_list:
                    videos_downloaded += 1
                elif res_item["type"] == "photo":
                    photos_downloaded += len(files_list)

                for _arc, _fpath, fsz in files_list:
                    total_media_bytes += fsz

                pct = min(88, 15 + int(round((processed_posts / max(1, total_posts)) * 73)))
                status_key = "downloading_photos" if res_item["type"] == "photo" else "downloading_videos"
                emit_progress({
                    "status": status_key,
                    "totalPosts": total_posts,
                    "processedPosts": processed_posts,
                    "downloadedFiles": downloaded_files,
                    "failedFiles": failed_files,
                    "progress": pct,
                    "stageText": f"Mengunduh media {processed_posts} / {total_posts}...",
                })

                if total_media_bytes > max_zip_bytes:
                    shutil.rmtree(temp_raw_root, ignore_errors=True)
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

        manifest_items = []
        zip_entries = []

        with zipfile.ZipFile(
            zip_temp_path,
            mode="w",
            compression=zipfile.ZIP_STORED,
            allowZip64=True,
        ) as zf:
            for seq_idx in sorted(results_by_idx.keys()):
                r_item = results_by_idx[seq_idx]
                if not r_item["files"]:
                    continue
                arc_names = []
                post_bytes = 0
                for arcname, fpath, fsz in r_item["files"]:
                    if fpath.exists() and fpath.stat().st_size > 0:
                        zinfo = zipfile.ZipInfo.from_file(fpath, arcname=arcname)
                        zinfo.compress_type = zipfile.ZIP_STORED
                        with fpath.open("rb") as src_f, zf.open(zinfo, mode="w") as dst_f:
                            shutil.copyfileobj(src_f, dst_f, length=256 * 1024)
                        arc_names.append(arcname)
                        zip_entries.append(arcname)
                        post_bytes += fsz
                    # Delete raw media file immediately after adding to ZIP
                    try:
                        fpath.unlink()
                    except OSError:
                        pass

                if arc_names:
                    manifest_items.append({
                        "index": f"{seq_idx:03d}",
                        "postId": r_item["postId"],
                        "type": r_item["type"],
                        "caption": r_item["caption"],
                        "createdAt": r_item["createdAt"],
                        "files": arc_names,
                        "sizeBytes": post_bytes,
                    })

        os.replace(zip_temp_path, zip_path)

        # Verify Flat ZIP integrity before marking completed (NO profile.json allowed)
        if not zipfile.is_zipfile(zip_path):
            raise RuntimeError("Generated file is not a valid ZIP archive.")
        with zipfile.ZipFile(zip_path, mode="r") as verify_zf:
            corrupt_member = verify_zf.testzip()
            if corrupt_member is not None:
                raise RuntimeError(f"Corrupt ZIP entry detected: {corrupt_member}")
            names = verify_zf.namelist()
            if "profile.json" in names:
                raise RuntimeError("profile.json must not be present in ZIP archive.")
            if len(names) < 1:
                raise RuntimeError("ZIP archive is missing expected media entries.")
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
        # Guarantee raw media folder is 100% wiped
        shutil.rmtree(temp_raw_root, ignore_errors=True)

    t_zip = round(time.perf_counter() - t_zip_start, 2)
    t_total = round(time.perf_counter() - t_start, 2)
    zip_size = zip_path.stat().st_size

    emit_progress({
        "status": "uploading_artifact",
        "totalPosts": total_posts,
        "processedPosts": processed_posts,
        "downloadedFiles": downloaded_files,
        "failedFiles": failed_files,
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
        "downloadedFiles": downloaded_files,
        "failedFiles": failed_files,
        "videosDownloaded": videos_downloaded,
        "photosDownloaded": photos_downloaded,
        "totalMediaBytes": total_media_bytes,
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
            limit = 25
        sort = sys.argv[5]
        storage_dir = Path(sys.argv[6]).resolve()
        max_posts = int(sys.argv[7]) if len(sys.argv) > 7 else 100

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
