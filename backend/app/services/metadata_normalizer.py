"""
mdymusic — Metadata Normalizer for ytmusicapi Responses (Section B8)
Converts raw ytmusicapi dictionaries into stable NormalizedTrack, NormalizedAlbum,
NormalizedArtist, NormalizedPlaylist, and LyricsResponse objects.
"""

import re
from typing import Any, Dict, List, Optional
from ..schemas.music import (
    AlbumRef,
    ArtistRef,
    LyricsResponse,
    NormalizedAlbum,
    NormalizedArtist,
    NormalizedPlaylist,
    NormalizedTrack,
    PlaybackCapability,
)

FALLBACK_ARTWORK = (
    "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=800&q=80"
)


def upgrade_thumbnail_url(url: str) -> str:
    """Upgrades small googleusercontent (=w60-h60 / =w120-h120) thumbnails to high-res 544x544."""
    if not url or not isinstance(url, str):
        return FALLBACK_ARTWORK
    if "googleusercontent.com" in url or "ggpht.com" in url:
        return re.sub(r"=w\d+-h\d+", "=w544-h544", url)
    return url


def extract_best_thumbnail(item: Dict[str, Any], video_id: Optional[str] = None) -> str:
    if not isinstance(item, dict):
        return FALLBACK_ARTWORK
    thumbs = item.get("thumbnails") or item.get("thumbnail")
    if isinstance(thumbs, dict):
        thumbs = thumbs.get("thumbnails") or []
    if isinstance(thumbs, list) and thumbs:
        valid = [t for t in thumbs if isinstance(t, dict) and t.get("url")]
        if valid:
            best = max(valid, key=lambda t: int(t.get("width") or 0))
            return upgrade_thumbnail_url(str(best["url"]))
    if video_id:
        return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
    return FALLBACK_ARTWORK


def parse_duration_seconds(raw_seconds: Any, raw_text: Any) -> int:
    if isinstance(raw_seconds, (int, float)) and raw_seconds > 0:
        return int(raw_seconds)
    if isinstance(raw_seconds, str) and raw_seconds.isdigit():
        return int(raw_seconds)
    if isinstance(raw_text, str) and ":" in raw_text:
        parts = [p.strip() for p in raw_text.split(":")]
        try:
            nums = [int(p) for p in parts]
            if len(nums) == 2:
                return nums[0] * 60 + nums[1]
            if len(nums) == 3:
                return nums[0] * 3600 + nums[1] * 60 + nums[2]
        except ValueError:
            pass
    return 0


def format_duration_text(seconds: int, raw_text: Any = None) -> str:
    if seconds > 0:
        m, s = divmod(seconds, 60)
        h, m = divmod(m, 60)
        if h > 0:
            return f"{h}:{m:02d}:{s:02d}"
        return f"{m}:{s:02d}"
    if isinstance(raw_text, str) and raw_text.strip():
        return raw_text.strip()
    return "0:00"


def classify_content_type(item: Dict[str, Any]) -> tuple[str, str, str]:
    """
    Distinguishes official audio (ATV), music videos (OMV), live performances,
    remixes, and user videos based on reliable ytmusicapi metadata.
    """
    video_type = str(item.get("videoType") or "").upper()
    result_type = str(item.get("resultType") or "").lower()
    title_lower = str(item.get("title") or "").lower()

    if "remix" in title_lower:
        return ("remix", "Remix Stream", "YT MUSIC · REMIX")
    if "live" in title_lower and ("session" in title_lower or "performance" in title_lower or "live at" in title_lower):
        return ("live_performance", "Live Performance", "YT MUSIC · LIVE")
    if video_type == "MUSIC_VIDEO_TYPE_ATV" or result_type == "song":
        return ("official_audio", "YouTube Music Audio", "YT MUSIC · AUDIO")
    if video_type in ("MUSIC_VIDEO_TYPE_OMV", "MUSIC_VIDEO_TYPE_UGC") or result_type == "video":
        return ("music_video", "Music Video", "YOUTUBE · VIDEO")
    return ("official_audio", "YouTube Music Stream", "YT MUSIC · STREAM")


def normalize_artists_list(raw_artists: Any) -> List[ArtistRef]:
    if not isinstance(raw_artists, list):
        return []
    result: List[ArtistRef] = []
    for a in raw_artists:
        if isinstance(a, dict) and a.get("name"):
            result.append(
                ArtistRef(
                    id=str(a.get("id") or a.get("browseId") or "") or None,
                    name=str(a["name"]).strip(),
                )
            )
        elif isinstance(a, str) and a.strip():
            result.append(ArtistRef(id=None, name=a.strip()))
    return result


def normalize_track(
    item: Dict[str, Any],
    fallback_album: Optional[AlbumRef] = None,
    fallback_artwork: Optional[str] = None,
) -> Optional[NormalizedTrack]:
    if not isinstance(item, dict):
        return None

    video_id = str(item.get("videoId") or "").strip()
    title = str(item.get("title") or "").strip()

    # Handle get_song() nested videoDetails shape
    if not video_id and isinstance(item.get("videoDetails"), dict):
        vd = item["videoDetails"]
        video_id = str(vd.get("videoId") or "").strip()
        title = title or str(vd.get("title") or "").strip()
        if not item.get("artists") and vd.get("author"):
            item = {
                **item,
                "artists": [{"name": vd.get("author"), "id": vd.get("channelId")}],
                "duration_seconds": int(vd.get("lengthSeconds") or 0),
                "thumbnails": (vd.get("thumbnail") or {}).get("thumbnails") or [],
                "videoType": vd.get("musicVideoType") or "MUSIC_VIDEO_TYPE_ATV",
                "isAvailable": vd.get("isPlayable", True),
            }

    if not video_id or not title:
        return None

    artists = normalize_artists_list(item.get("artists") or item.get("author"))
    artist_str = ", ".join(a.name for a in artists) if artists else "YouTube Music Artist"

    raw_album = item.get("album")
    album_ref: Optional[AlbumRef] = None
    if isinstance(raw_album, dict) and raw_album.get("name"):
        album_ref = AlbumRef(
            id=str(raw_album.get("id") or raw_album.get("browseId") or "") or None,
            title=str(raw_album["name"]).strip(),
        )
    elif isinstance(raw_album, str) and raw_album.strip():
        album_ref = AlbumRef(id=None, title=raw_album.strip())
    elif fallback_album:
        album_ref = fallback_album

    duration_sec = parse_duration_seconds(
        item.get("duration_seconds") or item.get("lengthSeconds") or item.get("length"),
        item.get("duration"),
    )
    duration_txt = format_duration_text(duration_sec, item.get("duration"))
    artwork = extract_best_thumbnail(item, video_id)
    if artwork == FALLBACK_ARTWORK and fallback_artwork:
        artwork = fallback_artwork

    content_type, content_label, badge_label = classify_content_type(item)
    is_available = bool(item.get("isAvailable", True))
    unavailable_reason = None if is_available else "Track is currently unavailable on YouTube Music in this region."

    playback = PlaybackCapability(
        mode="youtube_iframe" if is_available else "unavailable",
        supports_direct_stream=False,
        supports_web_audio_eq=False,
        supports_lossless=False,
        youtube_video_id=video_id,
        embed_url=f"https://www.youtube.com/embed/{video_id}" if is_available else None,
        external_url=f"https://music.youtube.com/watch?v={video_id}",
    )

    return NormalizedTrack(
        id=f"ytm-{video_id}",
        provider="ytmusicapi",
        provider_id=video_id,
        youtube_video_id=video_id,
        title=title,
        artist=artist_str,
        artists=artists,
        album=album_ref,
        album_title=album_ref.title if album_ref else "YouTube Music Single",
        album_id=album_ref.id if album_ref else None,
        artwork_url=artwork,
        duration_seconds=duration_sec,
        duration_text=duration_txt,
        content_type=content_type,
        content_type_label=content_label,
        is_explicit=bool(item.get("isExplicit", False)),
        is_available=is_available,
        unavailable_reason=unavailable_reason,
        original_url=f"https://music.youtube.com/watch?v={video_id}",
        badge_label=badge_label if is_available else "UNAVAILABLE",
        playback=playback,
    )


def deduplicate_tracks(tracks: List[NormalizedTrack]) -> List[NormalizedTrack]:
    seen = set()
    unique: List[NormalizedTrack] = []
    for t in tracks:
        key = (t.provider, t.provider_id)
        if key not in seen:
            seen.add(key)
            unique.append(t)
    return unique


def normalize_album_detail(browse_id: str, raw: Dict[str, Any]) -> NormalizedAlbum:
    title = str(raw.get("title") or "YouTube Music Album").strip()
    artists = normalize_artists_list(raw.get("artists"))
    artist_str = ", ".join(a.name for a in artists) if artists else "Various Artists"
    artwork = extract_best_thumbnail(raw)
    album_ref = AlbumRef(id=browse_id, title=title)

    tracks: List[NormalizedTrack] = []
    for raw_t in raw.get("tracks") or []:
        norm = normalize_track(raw_t, fallback_album=album_ref, fallback_artwork=artwork)
        if norm:
            tracks.append(norm)

    tracks = deduplicate_tracks(tracks)
    return NormalizedAlbum(
        id=f"ytmalb-{browse_id}",
        provider="ytmusicapi",
        provider_id=browse_id,
        title=title,
        artist=artist_str,
        artists=artists,
        year=str(raw.get("year") or "") or None,
        artwork_url=artwork,
        description=str(raw.get("description") or "").strip(),
        track_count=int(raw.get("trackCount") or len(tracks)),
        duration_text=str(raw.get("duration") or ""),
        original_url=f"https://music.youtube.com/browse/{browse_id}",
        tracks=tracks,
    )


def normalize_artist_detail(channel_id: str, raw: Dict[str, Any]) -> NormalizedArtist:
    name = str(raw.get("name") or "YouTube Music Artist").strip()
    artwork = extract_best_thumbnail(raw)
    songs_block = (raw.get("songs") or {}).get("results") or []
    top_songs: List[NormalizedTrack] = []
    for s in songs_block:
        norm = normalize_track(s, fallback_artwork=artwork)
        if norm:
            top_songs.append(norm)

    albums_block = (raw.get("albums") or {}).get("results") or []
    albums_out = []
    for alb in albums_block:
        if isinstance(alb, dict) and alb.get("browseId"):
            albums_out.append(
                {
                    "id": f"ytmalb-{alb['browseId']}",
                    "provider_id": str(alb["browseId"]),
                    "title": str(alb.get("title") or "Album"),
                    "year": str(alb.get("year") or ""),
                    "artwork_url": extract_best_thumbnail(alb),
                }
            )

    related_block = (raw.get("related") or {}).get("results") or []
    related_out = []
    for rel in related_block:
        if isinstance(rel, dict) and rel.get("browseId"):
            related_out.append(
                {
                    "id": str(rel["browseId"]),
                    "name": str(rel.get("title") or "Artist"),
                    "subscribers": str(rel.get("subscribers") or ""),
                    "artwork_url": extract_best_thumbnail(rel),
                }
            )

    return NormalizedArtist(
        id=channel_id,
        provider="ytmusicapi",
        provider_id=channel_id,
        name=name,
        description=str(raw.get("description") or "").strip(),
        subscribers=str(raw.get("subscribers") or ""),
        views=str(raw.get("views") or ""),
        artwork_url=artwork,
        original_url=f"https://music.youtube.com/channel/{channel_id}",
        top_songs=deduplicate_tracks(top_songs),
        albums=albums_out,
        related_artists=related_out,
    )


def normalize_playlist_detail(playlist_id: str, raw: Dict[str, Any]) -> NormalizedPlaylist:
    title = str(raw.get("title") or "YouTube Music Playlist").strip()
    author_raw = raw.get("author")
    if isinstance(author_raw, dict):
        author = str(author_raw.get("name") or "YouTube Music")
    elif isinstance(author_raw, list) and author_raw:
        author = ", ".join(str(a.get("name") or "") for a in author_raw if isinstance(a, dict))
    else:
        author = str(author_raw or "YouTube Music")

    artwork = extract_best_thumbnail(raw)
    tracks: List[NormalizedTrack] = []
    for raw_t in raw.get("tracks") or []:
        norm = normalize_track(raw_t, fallback_artwork=artwork)
        if norm:
            tracks.append(norm)

    tracks = deduplicate_tracks(tracks)
    return NormalizedPlaylist(
        id=f"ytmpl-{playlist_id}",
        provider="ytmusicapi",
        provider_id=playlist_id,
        title=title,
        author=author,
        description=str(raw.get("description") or "").strip(),
        artwork_url=artwork,
        track_count=int(raw.get("trackCount") or len(tracks)),
        duration_text=str(raw.get("duration") or ""),
        original_url=f"https://music.youtube.com/playlist?list={playlist_id}",
        tracks=tracks,
    )


def normalize_lyrics(identifier: str, raw: Any) -> LyricsResponse:
    if not raw:
        return LyricsResponse(
            id=identifier,
            has_lyrics=False,
            lyrics_text="",
            lines=[],
            note="Lyrics are not available from YouTube Music for this recording.",
        )

    lyrics_str = ""
    source_str = "YouTube Music"
    lines_out: List[Dict[str, Any]] = []

    if isinstance(raw, dict):
        lyrics_str = str(raw.get("lyrics") or "")
        source_str = str(raw.get("source") or "YouTube Music")
    else:
        lyrics_str = str(getattr(raw, "lyrics", "") or "")
        source_str = str(getattr(raw, "source", "YouTube Music") or "YouTube Music")

    if isinstance(lyrics_str, str) and lyrics_str.strip():
        raw_lines = [ln.strip() for ln in lyrics_str.splitlines() if ln.strip()]
        for idx, text in enumerate(raw_lines):
            lines_out.append({"time": idx * 6, "text": text})

    return LyricsResponse(
        id=identifier,
        has_lyrics=bool(lines_out),
        lyrics_text=lyrics_str,
        lines=lines_out,
        source=source_str,
    )
