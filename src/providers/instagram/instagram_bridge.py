#!/usr/bin/env python3
"""
Tiksavegram Instagram Multi-Engine Provider Bridge
Executes strictly on the backend via safe subprocess argv (no shell interpolation).

Implements sequential analyze + fallback:
  1. yt-dlp
  2. gallery-dl
  3. Instaloader
  4. OmniDL-compatible adapter
  5. Alternative free sources / APIs

Strict logging on every attempt:
  "Trying yt-dlp..."
  "Trying gallery-dl..."
  "Trying Instaloader..."
  "Trying alternative source..."
  "Source found"

Supports:
  - /p/, /reel/, /reels/
  - Single photo, single video, carousel/mixed media
  - Original quality extraction
  - Account / Pack for @username (Flat ZIP: 001.mp4, 002-01.jpg, NO profile.json)
"""

from __future__ import annotations

import json
import os
import re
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

# Ensure UTF-8 stdout/stderr
for _stream in (sys.stdout, sys.stderr):
    _reconf = getattr(_stream, "reconfigure", None)
    if _reconf:
        _reconf(encoding="utf-8", errors="replace")

try:
    from yt_dlp import YoutubeDL
    from yt_dlp.extractor.instagram import InstagramIE
    from yt_dlp.utils import traverse_obj

    class CustomInstagramIE(InstagramIE):
        def _extract_product_media(self, product_media):
            res = super()._extract_product_media(product_media)
            if not res.get("formats"):
                candidates = traverse_obj(product_media, ("image_versions2", "candidates", lambda _, v: v.get("url")))
                if candidates:
                    best_img = candidates[0]
                    res["formats"] = [{
                        "url": best_img["url"],
                        "format_id": "photo_original",
                        "width": best_img.get("width"),
                        "height": best_img.get("height"),
                        "ext": "jpg",
                        "vcodec": "none",
                        "acodec": "none",
                        "protocol": "https",
                    }]
                    res["is_photo"] = True
            return res
except Exception:
    CustomInstagramIE = None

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

def log_engine(msg: str) -> None:
    with _STDOUT_LOCK:
        sys.stderr.write(f"[InstagramProvider] {msg}\n")
        sys.stderr.flush()

def clean_env() -> dict:
    env = dict(os.environ)
    env.pop("PYTHONHOME", None)
    return env

def extract_shortcode(url: str) -> str | None:
    m = re.search(r"instagram\.com/(?:p|reel|reels|tv)/([A-Za-z0-9_-]+)", url)
    return m.group(1) if m else None

def extract_username(url_or_user: str) -> str:
    cleaned = url_or_user.strip()
    m = re.search(r"instagram\.com/([A-Za-z0-9_.]+)", cleaned)
    if m:
        u = m.group(1)
        if u not in {"p", "reel", "reels", "tv", "stories", "explore"}:
            return u.lstrip("@")
    return cleaned.lstrip("@").split("/")[0].split("?")[0]

def select_best_media(entry_data: dict) -> dict | None:
    formats = entry_data.get("formats") or []
    # 1. Search for video formats
    video_formats = [
        f for f in formats
        if f.get("url") and (
            (f.get("vcodec") and f.get("vcodec") != "none") or
            f.get("ext") in ("mp4", "webm", "m4v") or
            ".mp4" in f.get("url", "")
        )
    ]
    if video_formats:
        best_vid = sorted(
            video_formats,
            key=lambda f: (f.get("height") or 0, f.get("tbr") or 0, f.get("filesize") or 0),
            reverse=True
        )[0]
        return {
            "url": best_vid["url"],
            "type": "video",
            "ext": "mp4",
            "width": best_vid.get("width") or entry_data.get("width"),
            "height": best_vid.get("height") or entry_data.get("height"),
        }

    # 2. Check direct video_url
    if entry_data.get("video_url"):
        return {
            "url": entry_data["video_url"],
            "type": "video",
            "ext": "mp4",
            "width": entry_data.get("width"),
            "height": entry_data.get("height"),
        }

    # 3. Search for photo formats
    photo_formats = [
        f for f in formats
        if f.get("url") and f.get("ext") in ("jpg", "jpeg", "png", "webp")
    ]
    if photo_formats:
        best_img = sorted(
            photo_formats,
            key=lambda f: (f.get("height") or 0, f.get("width") or 0),
            reverse=True
        )[0]
        return {
            "url": best_img["url"],
            "type": "photo",
            "ext": best_img.get("ext") or "jpg",
            "width": best_img.get("width") or entry_data.get("width"),
            "height": best_img.get("height") or entry_data.get("height"),
        }

    # 4. Fallback to entry_data url or display_url
    fallback_url = entry_data.get("url") or entry_data.get("display_url")
    if fallback_url:
        is_vid = bool(
            entry_data.get("is_video") or
            entry_data.get("ext") in ("mp4", "webm") or
            ".mp4" in fallback_url
        )
        return {
            "url": fallback_url,
            "type": "video" if is_vid else "photo",
            "ext": "mp4" if is_vid else "jpg",
            "width": entry_data.get("width"),
            "height": entry_data.get("height"),
        }
    return None

# ==============================================================================
# ENGINE 1: yt-dlp
# ==============================================================================
def try_yt_dlp(url: str, timeout: int = 15) -> dict | None:
    log_engine("Trying yt-dlp...")
    # 1. Native CustomInstagramIE (handles mixed carousels and photos)
    if CustomInstagramIE:
        try:
            ydl_opts = {
                "quiet": True,
                "no_warnings": True,
                "force_ipv4": True,
                "socket_timeout": 8,
            }
            with YoutubeDL(ydl_opts) as ydl:
                ie = CustomInstagramIE(ydl)
                data = ie._real_extract(url)
                if data:
                    uploader = data.get("channel") or data.get("uploader") or data.get("uploader_id") or "instagram_user"
                    title = data.get("title") or f"Instagram Post by @{uploader}"
                    thumbnail = data.get("thumbnail") or None
                    items = []
                    if data.get("_type") == "playlist":
                        for idx, entry in enumerate(data.get("entries") or []):
                            if not entry:
                                continue
                            media = select_best_media(entry)
                            if media:
                                items.append({
                                    "id": str(entry.get("id") or f"{data.get('id', 'item')}_{idx+1}"),
                                    "type": media["type"],
                                    "url": media["url"],
                                    "thumbnail": entry.get("thumbnail") or thumbnail or media["url"],
                                    "width": media["width"],
                                    "height": media["height"],
                                })
                    else:
                        media = select_best_media(data)
                        if media:
                            items.append({
                                "id": str(data.get("id") or "item_1"),
                                "type": media["type"],
                                "url": media["url"],
                                "thumbnail": thumbnail or media["url"],
                                "width": media["width"],
                                "height": media["height"],
                            })

                    if items:
                        log_engine("Source found (via yt-dlp native)")
                        return {
                            "engine": "yt-dlp",
                            "username": f"@{uploader.lstrip('@')}",
                            "title": title[:100],
                            "thumbnail": thumbnail or items[0].get("thumbnail"),
                            "type": "carousel" if len(items) > 1 else items[0]["type"],
                            "items": items,
                        }
        except Exception as exc:
            log_engine(f"yt-dlp native attempt failed: {exc}")

    # 2. Subprocess fallback with --ignore-errors
    cmd = [
        sys.executable,
        "-m",
        "yt_dlp",
        "--force-ipv4",
        "--ignore-errors",
        "--dump-single-json",
        "--no-warnings",
        "--socket-timeout",
        "8",
        "--",
        url,
    ]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            env=clean_env(),
        )
        if proc.stdout.strip():
            lines = [l.strip() for l in proc.stdout.strip().splitlines() if l.strip().startswith("{")]
            if lines:
                data = json.loads(lines[-1])
                items = []
                uploader = data.get("uploader") or data.get("uploader_id") or "instagram_user"
                title = data.get("title") or data.get("description") or f"Instagram Post by @{uploader}"
                thumbnail = data.get("thumbnail") or None

                if "_type" in data and data["_type"] == "playlist" and "entries" in data:
                    for idx, entry in enumerate(data.get("entries") or []):
                        if not entry:
                            continue
                        m_url = entry.get("url") or (entry.get("formats") and entry["formats"][-1].get("url"))
                        if m_url:
                            is_vid = bool(entry.get("vcodec") and entry["vcodec"] != "none")
                            items.append({
                                "id": f"{data.get('id', 'post')}_{idx+1}",
                                "type": "video" if is_vid else "photo",
                                "url": m_url,
                                "thumbnail": entry.get("thumbnail") or thumbnail,
                                "width": entry.get("width"),
                                "height": entry.get("height"),
                            })
                else:
                    m_url = data.get("url") or (data.get("formats") and data["formats"][-1].get("url"))
                    if m_url:
                        is_vid = bool(data.get("vcodec") and data["vcodec"] != "none")
                        items.append({
                            "id": data.get("id", "post_1"),
                            "type": "video" if is_vid else "photo",
                            "url": m_url,
                            "thumbnail": thumbnail,
                            "width": data.get("width"),
                            "height": data.get("height"),
                        })

                if items:
                    log_engine("Source found (via yt-dlp)")
                    return {
                        "engine": "yt-dlp",
                        "username": f"@{uploader.lstrip('@')}",
                        "title": title[:100],
                        "thumbnail": thumbnail or items[0].get("thumbnail"),
                        "type": "carousel" if len(items) > 1 else items[0]["type"],
                        "items": items,
                    }
    except Exception as exc:
        log_engine(f"yt-dlp subprocess attempt failed: {exc}")
    return None

# ==============================================================================
# ENGINE 2: gallery-dl
# ==============================================================================
def try_gallery_dl(url: str, timeout: int = 15) -> dict | None:
    log_engine("Trying gallery-dl...")
    cmd = [
        sys.executable,
        "-m",
        "gallery_dl",
        "-4",
        "-j",
        "--simulate",
        url,
    ]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            env=clean_env(),
        )
        if proc.returncode == 0 and proc.stdout.strip():
            raw_lines = proc.stdout.strip().splitlines()
            items = []
            uploader = "instagram_user"
            title = "Instagram Media"
            thumbnail = None

            for line in raw_lines:
                try:
                    entry = json.loads(line)
                    # gallery-dl JSON tuples are typically [category_code, data_dict]
                    d = entry[1] if isinstance(entry, list) and len(entry) >= 2 and isinstance(entry[1], dict) else (entry if isinstance(entry, dict) else None)
                    if d:
                        uploader = d.get("username") or d.get("user", {}).get("username") or uploader
                        title = d.get("description") or title
                        m_url = d.get("url") or d.get("video_url") or d.get("display_url")
                        if m_url:
                            is_vid = bool(d.get("video_url") or d.get("extension") in {"mp4", "m4v", "webm"})
                            thumb = d.get("display_url") or d.get("thumbnail")
                            if not thumbnail and thumb:
                                thumbnail = thumb
                            items.append({
                                "id": str(d.get("media_id") or d.get("post_id") or len(items) + 1),
                                "type": "video" if is_vid else "photo",
                                "url": m_url,
                                "thumbnail": thumb,
                                "width": d.get("width"),
                                "height": d.get("height"),
                            })
                except Exception:
                    continue

            if items:
                log_engine("Source found (via gallery-dl)")
                return {
                    "engine": "gallery-dl",
                    "username": f"@{uploader.lstrip('@')}",
                    "title": title[:100],
                    "thumbnail": thumbnail or items[0].get("thumbnail"),
                    "type": "carousel" if len(items) > 1 else items[0]["type"],
                    "items": items,
                }
    except Exception as exc:
        log_engine(f"gallery-dl attempt failed: {exc}")
    return None

# ==============================================================================
# ENGINE 3: Instaloader
# ==============================================================================
def try_instaloader(url: str, timeout: int = 15) -> dict | None:
    log_engine("Trying Instaloader...")
    shortcode = extract_shortcode(url)
    if not shortcode:
        return None

    code = f"""import json, sys
import instaloader

L = instaloader.Instaloader(
    download_pictures=False,
    download_videos=False,
    download_video_thumbnails=False,
    download_geotags=False,
    download_comments=False,
    save_metadata=False,
    compress_json=False,
)
try:
    post = instaloader.Post.from_shortcode(L.context, {json.dumps(shortcode)})
    items = []
    if post.typename == 'GraphSidecar':
        for idx, node in enumerate(post.get_sidecar_nodes()):
            items.append({{
                'id': f"{shortcode}_{{idx+1}}",
                'type': 'video' if node.is_video else 'photo',
                'url': node.video_url if node.is_video else node.display_url,
                'thumbnail': node.display_url,
            }})
    elif post.is_video:
        items.append({{
            'id': {json.dumps(shortcode)},
            'type': 'video',
            'url': post.video_url,
            'thumbnail': post.url,
        }})
    else:
        items.append({{
            'id': {json.dumps(shortcode)},
            'type': 'photo',
            'url': post.url,
            'thumbnail': post.url,
        }})

    uname = getattr(post, 'owner_username', '') or 'instagram_user'
    cap = getattr(post, 'caption', '') or ''
    out = {{
        'engine': 'instaloader',
        'username': '@' + uname,
        'title': (cap or ('Instagram Post by @' + uname))[:100],
        'thumbnail': post.url,
        'type': 'carousel' if len(items) > 1 else items[0]['type'],
        'items': items,
    }}
    sys.stdout.write(json.dumps(out))
except Exception as e:
    sys.stderr.write(str(e))
    sys.exit(1)
"""
    cmd = [sys.executable, "-c", code]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            env=clean_env(),
        )
        if proc.returncode == 0 and proc.stdout.strip():
            data = json.loads(proc.stdout.strip())
            if data and data.get("items"):
                log_engine("Source found (via Instaloader)")
                return data
    except Exception as exc:
        log_engine(f"Instaloader attempt failed: {exc}")
    return None
# ==============================================================================
# ENGINE 4: OmniDL-compatible adapter
# ==============================================================================
def try_omnidl_adapter(url: str, timeout: int = 12) -> dict | None:
    log_engine("Trying OmniDL-compatible adapter...")
    # OmniDL standard parser via public bridge or embed inspection
    shortcode = extract_shortcode(url)
    if not shortcode:
        return None

    # Try embed page / public media endpoint
    embed_url = f"https://www.instagram.com/p/{shortcode}/embed/captioned/"
    req = urllib.request.Request(
        embed_url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            html = resp.read().decode("utf-8", "replace")
            # Look for display_url / video_url embedded in JSON script or img/video tags
            items = []
            uploader_match = re.search(r'class="UsernameText"[^>]*>([^<]+)<', html) or re.search(r'"author":\{"@type":"Person","name":"([^"]+)"', html)
            uploader = uploader_match.group(1).strip() if uploader_match else "instagram_user"

            # Check for video url
            vid_match = re.search(r'class="EmbeddedVideo"[^>]*src="([^"]+)"', html) or re.search(r'"video_url":"([^"]+)"', html)
            if vid_match:
                v_url = vid_match.group(1).replace("\\u0026", "&").replace("&amp;", "&")
                items.append({
                    "id": shortcode,
                    "type": "video",
                    "url": v_url,
                    "thumbnail": None,
                })

            # Check for photo url
            img_match = re.search(r'class="EmbeddedMediaImage"[^>]*src="([^"]+)"', html) or re.search(r'"display_url":"([^"]+)"', html)
            if img_match and not items:
                i_url = img_match.group(1).replace("\\u0026", "&").replace("&amp;", "&")
                items.append({
                    "id": shortcode,
                    "type": "photo",
                    "url": i_url,
                    "thumbnail": i_url,
                })

            if items:
                log_engine("Source found (via OmniDL-compatible adapter)")
                return {
                    "engine": "omnidl-adapter",
                    "username": f"@{uploader.lstrip('@')}",
                    "title": f"Instagram Post by @{uploader}",
                    "thumbnail": items[0].get("thumbnail") or items[0]["url"],
                    "type": items[0]["type"],
                    "items": items,
                }
    except Exception as exc:
        log_engine(f"OmniDL adapter attempt failed: {exc}")
    return None

# ==============================================================================
# ENGINE 5: Alternative Free Source / API Fallback
# ==============================================================================
def try_alternative_source(url: str, timeout: int = 10) -> dict | None:
    log_engine("Trying alternative source...")
    shortcode = extract_shortcode(url)

    # 1. Try public Cobalt instances with fallback
    cobalt_mirrors = [
        "https://api.cobalt.tools/",
        "https://cobalt-api.kwiatekm.pl/",
        "https://api.wuk.sh/",
    ]
    for mirror in cobalt_mirrors:
        try:
            req_data = json.dumps({"url": url}).encode("utf-8")
            req = urllib.request.Request(
                mirror,
                data=req_data,
                headers={
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                },
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                if data.get("status") == "stream" and data.get("url"):
                    log_engine("Source found (via alternative Cobalt stream)")
                    return {
                        "engine": "cobalt",
                        "username": "@instagram",
                        "title": data.get("filename") or "Instagram Media",
                        "thumbnail": None,
                        "type": "video",
                        "items": [{
                            "id": shortcode or random_id8(),
                            "type": "video",
                            "url": data["url"],
                            "thumbnail": None,
                        }],
                    }
                elif data.get("status") == "picker" and data.get("picker"):
                    items = []
                    for idx, p in enumerate(data["picker"]):
                        items.append({
                            "id": f"{shortcode or 'post'}_{idx+1}",
                            "type": p.get("type", "photo"),
                            "url": p.get("url"),
                            "thumbnail": p.get("thumb"),
                        })
                    if items:
                        log_engine("Source found (via alternative Cobalt picker)")
                        return {
                            "engine": "cobalt",
                            "username": "@instagram",
                            "title": "Instagram Carousel",
                            "thumbnail": items[0]["thumbnail"],
                            "type": "carousel" if len(items) > 1 else items[0]["type"],
                            "items": items,
                        }
        except Exception:
            continue

    # 2. Try oEmbed info fallback
    try:
        oembed_url = f"https://www.instagram.com/oembed/?url={urllib.parse.quote(url)}"
        req = urllib.request.Request(
            oembed_url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data and data.get("thumbnail_url"):
                log_engine("Source found (via alternative oEmbed)")
                uploader = data.get("author_name") or "instagram_user"
                return {
                    "engine": "oembed",
                    "username": f"@{uploader.lstrip('@')}",
                    "title": (data.get("title") or f"Instagram Post by @{uploader}")[:100],
                    "thumbnail": data["thumbnail_url"],
                    "type": "photo",
                    "items": [{
                        "id": shortcode or random_id8(),
                        "type": "photo",
                        "url": data["thumbnail_url"],
                        "thumbnail": data["thumbnail_url"],
                    }],
                }
    except Exception as exc:
        log_engine(f"Alternative oEmbed failed: {exc}")

    return None

# ==============================================================================
# MAIN ANALYZE FLOW (Sequential Fallback)
# ==============================================================================
def analyze_post(url: str) -> dict:
    # 1. yt-dlp
    res = try_yt_dlp(url)
    if res and res.get("items"):
        return res

    # 2. gallery-dl
    res = try_gallery_dl(url)
    if res and res.get("items"):
        return res

    # 3. Instaloader
    res = try_instaloader(url)
    if res and res.get("items"):
        return res

    # 4. OmniDL-compatible adapter
    res = try_omnidl_adapter(url)
    if res and res.get("items"):
        return res

    # 5. Alternative source/API
    res = try_alternative_source(url)
    if res and res.get("items"):
        return res

    raise RuntimeError(
        "Could not extract Instagram media from any engine. "
        "The content may be private, age-restricted, or removed."
    )

# ==============================================================================
# ACCOUNT / PACK ANALYZE & DOWNLOAD
# Instaloader -> gallery-dl -> engine lain -> free API fallback
# ==============================================================================
def analyze_account(username: str, max_posts: int = 50) -> dict:
    uname = username.lstrip("@").strip()
    log_engine(f"Analyzing Instagram account @{uname} (max: {max_posts})...")

    # 1. Try Instaloader for profile and post metadata
    log_engine("Trying Instaloader for account metadata...")
    code = f"""
import json, sys
import instaloader

L = instaloader.Instaloader(
    download_pictures=False,
    download_videos=False,
    download_video_thumbnails=False,
    download_geotags=False,
    download_comments=False,
    save_metadata=False,
)
try:
    profile = instaloader.Profile.from_username(L.context, '{uname}')
    posts = []
    count = 0
    for p in profile.get_posts():
        if count >= {max_posts}:
            break
        items = []
        if p.typename == 'GraphSidecar':
            for idx, node in enumerate(p.get_sidecar_nodes()):
                items.append({{
                    'type': 'video' if node.is_video else 'photo',
                    'url': node.video_url if node.is_video else node.display_url,
                }})
        elif p.is_video:
            items.append({{'type': 'video', 'url': p.video_url}})
        else:
            items.append({{'type': 'photo', 'url': p.url}})

        posts.append({{
            'id': p.shortcode,
            'caption': (p.caption or '')[:120],
            'createdAt': int(p.date_utc.timestamp()) if p.date_utc else 0,
            'type': 'carousel' if len(items) > 1 else items[0]['type'],
            'thumbnail': p.url,
            'media': items,
        }})
        count += 1

    out = {{
        'username': f'@{profile.username}',
        'displayName': profile.full_name or profile.username,
        'avatarUrl': profile.profile_pic_url,
        'bio': profile.biography or '',
        'followersCount': profile.followers,
        'followingCount': profile.followees,
        'postsCount': profile.mediacount,
        'posts': posts,
    }}
    sys.stdout.write(json.dumps(out))
except Exception as e:
    sys.stderr.write(str(e))
    sys.exit(1)
"""
    try:
        proc = subprocess.run(
            [sys.executable, "-c", code],
            capture_output=True,
            text=True,
            timeout=25,
            env=clean_env(),
        )
        if proc.returncode == 0 and proc.stdout.strip():
            data = json.loads(proc.stdout.strip())
            log_engine("Source found for account (via Instaloader)")
            return data
    except Exception as exc:
        log_engine(f"Instaloader account analyze failed: {exc}")

    # 2. Fallback to gallery-dl profile scan
    log_engine("Trying gallery-dl for account metadata...")
    try:
        proc = subprocess.run(
            [sys.executable, "-m", "gallery_dl", "-4", "-j", "--simulate", f"https://www.instagram.com/{uname}/"],
            capture_output=True,
            text=True,
            timeout=20,
            env=clean_env(),
        )
        if proc.returncode == 0 and proc.stdout.strip():
            raw_lines = proc.stdout.strip().splitlines()
            posts = []
            for line in raw_lines:
                if len(posts) >= max_posts:
                    break
                try:
                    entry = json.loads(line)
                    d = entry[1] if isinstance(entry, list) and len(entry) >= 2 and isinstance(entry[1], dict) else None
                    if d and (d.get("url") or d.get("display_url")):
                        is_vid = bool(d.get("video_url") or d.get("extension") in {"mp4", "m4v"})
                        m_url = d.get("video_url") or d.get("url") or d.get("display_url")
                        posts.append({
                            "id": str(d.get("post_id") or len(posts) + 1),
                            "caption": (d.get("description") or "")[:120],
                            "createdAt": int(d.get("date") or time.time()),
                            "type": "video" if is_vid else "photo",
                            "thumbnail": d.get("display_url") or m_url,
                            "media": [{"type": "video" if is_vid else "photo", "url": m_url}],
                        })
                except Exception:
                    continue

            if posts:
                log_engine("Source found for account (via gallery-dl)")
                return {
                    "username": f"@{uname}",
                    "displayName": uname,
                    "avatarUrl": "",
                    "bio": "",
                    "followersCount": 0,
                    "followingCount": 0,
                    "postsCount": len(posts),
                    "posts": posts,
                }
    except Exception as exc:
        log_engine(f"gallery-dl account analyze failed: {exc}")

    raise RuntimeError(f"Could not scan public profile @{uname}. Account may be private or protected.")

# ==============================================================================
# DOWNLOAD FLAT ZIP (NO post-xxx/ folders, NO profile.json)
# 001.mp4, 002-01.jpg, 002-02.jpg, 003.mp4
# ==============================================================================
def download_media_file(url: str, dest_path: Path, timeout: float = 30.0) -> bool:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Referer": "https://www.instagram.com/",
        },
    )
    temp_dest = dest_path.with_suffix(dest_path.suffix + ".part")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            with open(temp_dest, "wb") as f:
                shutil.copyfileobj(resp, f)
        temp_dest.replace(dest_path)
        return True
    except Exception as exc:
        log_engine(f"Failed to download {url[:60]}: {exc}")
        if temp_dest.exists():
            try:
                temp_dest.unlink()
            except OSError:
                pass
        return False

def build_flat_instagram_pack(username: str, posts_data: list[dict], out_zip_path: Path) -> dict:
    uname = username.lstrip("@")
    tmp_dir = Path(tempfile.mkdtemp(prefix=f"ig_pack_{uname}_"))
    zip_entries = []

    try:
        emit_progress({"status": "downloading", "percent": 5, "message": "Starting media downloads..."})

        # Plan flat filenames:
        # Single video: 001.mp4
        # Single photo: 002.jpg
        # Carousel: 003-01.jpg, 003-02.jpg, 003-03.mp4
        download_queue = []
        for post_idx, post in enumerate(posts_data, start=1):
            media_list = post.get("media") or []
            is_carousel = len(media_list) > 1
            for item_idx, item in enumerate(media_list, start=1):
                m_type = item.get("type", "photo")
                ext = "mp4" if m_type == "video" else "jpg"
                if is_carousel:
                    filename = f"{post_idx:03d}-{item_idx:02d}.{ext}"
                else:
                    filename = f"{post_idx:03d}.{ext}"
                dest = tmp_dir / filename
                download_queue.append((item.get("url"), dest, filename))

        total_files = len(download_queue)
        completed = 0

        # Concurrent downloads (concurrency 3-5)
        with ThreadPoolExecutor(max_workers=4) as executor:
            futures = {
                executor.submit(download_media_file, url, dest): (dest, fname)
                for url, dest, fname in download_queue
                if url
            }
            for fut in as_completed(futures):
                dest, fname = futures[fut]
                ok = False
                try:
                    ok = fut.result()
                except Exception:
                    ok = False
                completed += 1
                pct = 5 + int((completed / max(total_files, 1)) * 85)
                emit_progress({"status": "downloading", "percent": pct, "message": f"Downloaded {completed}/{total_files} files"})
                if ok and dest.exists() and dest.stat().st_size > 0:
                    zip_entries.append((dest, fname))

        emit_progress({"status": "packing", "percent": 92, "message": "Creating Flat ZIP archive..."})

        # Build Flat ZIP — STRICTLY NO profile.json, NO post-xxx folders
        tmp_zip = out_zip_path.with_suffix(".tmp.zip")
        with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for file_path, arc_name in zip_entries:
                zf.write(file_path, arcname=arc_name)

        tmp_zip.replace(out_zip_path)

        # Integrity verification
        with zipfile.ZipFile(out_zip_path, "r") as zf:
            corrupt = zf.testzip()
            if corrupt is not None:
                raise RuntimeError(f"Corrupt ZIP entry detected: {corrupt}")
            names = zf.namelist()
            if "profile.json" in names:
                raise RuntimeError("profile.json must NEVER be included in ZIP")
            for n in names:
                if "/" in n or "\\" in n:
                    raise RuntimeError(f"Flat ZIP violation: found folder in {n}")

        emit_progress({"status": "completed", "percent": 100, "message": "ZIP ready for download"})
        return {
            "success": True,
            "zipPath": str(out_zip_path),
            "totalFiles": len(zip_entries),
            "sizeBytes": out_zip_path.stat().st_size,
        }
    finally:
        # Immediate cleanup of temporary media
        shutil.rmtree(tmp_dir, ignore_errors=True)

# ==============================================================================
# CLI HANDLER
# ==============================================================================
def main():
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: instagram_bridge.py <analyze|analyze_account|pack> [args...]\n")
        sys.exit(1)

    action = sys.argv[1].lower()

    if action == "analyze":
        if len(sys.argv) < 3:
            sys.stderr.write("Usage: instagram_bridge.py analyze <url>\n")
            sys.exit(1)
        url = sys.argv[2]
        try:
            result = analyze_post(url)
            emit_result({"success": True, "data": result})
        except Exception as exc:
            emit_result({"success": False, "error": str(exc)})
            sys.exit(1)

    elif action == "analyze_account":
        if len(sys.argv) < 3:
            sys.stderr.write("Usage: instagram_bridge.py analyze_account <username> [max_posts]\n")
            sys.exit(1)
        username = sys.argv[2]
        max_posts = int(sys.argv[3]) if len(sys.argv) > 3 else 50
        try:
            result = analyze_account(username, max_posts=max_posts)
            emit_result({"success": True, "data": result})
        except Exception as exc:
            emit_result({"success": False, "error": str(exc)})
            sys.exit(1)

    elif action == "pack":
        if len(sys.argv) < 4:
            sys.stderr.write("Usage: instagram_bridge.py pack <username> <out_zip_path> [posts_json_file]\n")
            sys.exit(1)
        username = sys.argv[2]
        out_zip_path = Path(sys.argv[3])
        posts_json_file = sys.argv[4] if len(sys.argv) > 4 else None

        if posts_json_file and Path(posts_json_file).exists():
            with open(posts_json_file, "r", encoding="utf-8") as f:
                posts_data = json.load(f)
        else:
            acc = analyze_account(username, max_posts=50)
            posts_data = acc.get("posts", [])

        try:
            result = build_flat_instagram_pack(username, posts_data, out_zip_path)
            emit_result(result)
        except Exception as exc:
            emit_result({"success": False, "error": str(exc)})
            sys.exit(1)

    else:
        sys.stderr.write(f"Unknown action: {action}\n")
        sys.exit(1)

if __name__ == "__main__":
    main()
