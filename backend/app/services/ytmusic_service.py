"""
mdymusic — Real ytmusicapi Integration Service (Section B1–B9)
Uses the installed `ytmusicapi` Python library (`from ytmusicapi import YTMusic`)
with bounded timeouts, TTL caching, transient retry logic, and strict auth isolation.
"""

import logging
import os
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
import requests
import ytmusicapi
from ytmusicapi import YTMusic

from ..core.config import get_settings
from ..schemas.music import (
    LyricsResponse,
    NormalizedAlbum,
    NormalizedArtist,
    NormalizedPlaylist,
    NormalizedTrack,
    SearchResponse,
)
from .metadata_normalizer import (
    deduplicate_tracks,
    extract_best_thumbnail,
    normalize_album_detail,
    normalize_artist_detail,
    normalize_lyrics,
    normalize_playlist_detail,
    normalize_track,
)
from .music_provider import MusicProviderService

logger = logging.getLogger("mdymusic.ytmusic")

VALID_SEARCH_FILTERS = {
    "songs",
    "videos",
    "albums",
    "artists",
    "playlists",
    "community_playlists",
    "featured_playlists",
}


class TimeoutRequestsSession(requests.Session):
    """Enforces a strict default timeout on all outbound ytmusicapi HTTP requests."""

    def __init__(self, timeout_seconds: float = 8.0):
        super().__init__()
        self._default_timeout = timeout_seconds

    def request(self, method: str, url: str, **kwargs: Any) -> requests.Response:
        if "timeout" not in kwargs or kwargs["timeout"] is None:
            kwargs["timeout"] = self._default_timeout
        return super().request(method, url, **kwargs)


class YTMusicService(MusicProviderService):
    def __init__(self, yt_client: Optional[YTMusic] = None) -> None:
        self.settings = get_settings()
        self._yt: Optional[YTMusic] = yt_client
        self._cache: Dict[str, Tuple[float, Any]] = {}
        self._auth_mode: str = "unauthenticated"

    def _get_client(self) -> YTMusic:
        if not self.settings.ytmusic_enabled:
            raise RuntimeError("ytmusicapi provider is disabled via MDYMUSIC_YTMUSIC_ENABLED=false")

        if self._yt is not None:
            return self._yt

        session = TimeoutRequestsSession(timeout_seconds=self.settings.request_timeout_seconds)
        auth_path = self.settings.ytmusic_auth_file
        if auth_path and os.path.isfile(auth_path):
            self._yt = YTMusic(
                auth=auth_path,
                requests_session=session,
                language=self.settings.ytmusic_language,
            )
            self._auth_mode = "server_configured_headers"
        else:
            self._yt = YTMusic(
                requests_session=session,
                language=self.settings.ytmusic_language,
            )
            self._auth_mode = "unauthenticated"
        return self._yt

    def _cache_get(self, key: str) -> Optional[Any]:
        entry = self._cache.get(key)
        if not entry:
            return None
        expires_at, val = entry
        if time.time() > expires_at:
            self._cache.pop(key, None)
            return None
        return val

    def _cache_set(self, key: str, value: Any) -> None:
        if len(self._cache) > 512:
            oldest_key = next(iter(self._cache))
            self._cache.pop(oldest_key, None)
        self._cache[key] = (time.time() + self.settings.cache_ttl_seconds, value)

    def _call_with_bounded_retry(self, op_name: str, fn: Callable[[], Any]) -> Any:
        attempts = max(1, self.settings.max_retries + 1)
        last_exc: Optional[Exception] = None
        for attempt in range(1, attempts + 1):
            try:
                return fn()
            except Exception as exc:
                last_exc = exc
                msg = str(exc).lower()
                # Never retry authentication or 401/403 errors indefinitely (Section B9)
                if "401" in msg or "403" in msg or "unauthorized" in msg or "auth" in msg:
                    logger.warning("ytmusicapi %s auth error (not retrying): %s", op_name, type(exc).__name__)
                    break
                if attempt < attempts:
                    time.sleep(0.25 * attempt)
        raise RuntimeError(f"ytmusicapi {op_name} failed: {last_exc}") from last_exc

    def health_status(self) -> Dict[str, Any]:
        return {
            "provider": "ytmusicapi",
            "version": getattr(ytmusicapi, "__version__", "unknown"),
            "enabled": self.settings.ytmusic_enabled,
            "auth_mode": self._auth_mode,
            "cache_entries": len(self._cache),
            "playback_policy": "Metadata via ytmusicapi; playback via Official YouTube IFrame Player API.",
        }

    def search(
        self,
        query: str,
        filter_type: Optional[str] = None,
        limit: int = 16,
    ) -> SearchResponse:
        bounded_limit = max(1, min(40, int(limit or 16)))
        yt_filter = filter_type if filter_type in VALID_SEARCH_FILTERS else None
        cache_key = f"search:{query.lower()}:{yt_filter}:{bounded_limit}"
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        yt = self._get_client()
        raw_results: List[Dict[str, Any]] = self._call_with_bounded_retry(
            "search",
            lambda: yt.search(query=query, filter=yt_filter, limit=bounded_limit),
        )

        tracks: List[NormalizedTrack] = []
        albums: List[Dict[str, Any]] = []
        artists: List[Dict[str, Any]] = []
        playlists: List[Dict[str, Any]] = []

        for item in raw_results or []:
            if not isinstance(item, dict):
                continue
            r_type = str(item.get("resultType") or "").lower()
            if r_type in ("song", "video") or item.get("videoId"):
                norm_t = normalize_track(item)
                if norm_t:
                    tracks.append(norm_t)
            elif r_type == "album" and item.get("browseId"):
                artist_list = item.get("artists") or []
                artist_name = (
                    ", ".join(a.get("name", "") for a in artist_list if isinstance(a, dict))
                    or "YouTube Music Artist"
                )
                albums.append(
                    {
                        "id": f"ytmalb-{item['browseId']}",
                        "provider": "ytmusicapi",
                        "provider_id": str(item["browseId"]),
                        "title": str(item.get("title") or "Album"),
                        "artist": artist_name,
                        "year": str(item.get("year") or ""),
                        "artwork_url": extract_best_thumbnail(item),
                    }
                )
            elif r_type == "artist" and item.get("browseId"):
                artists.append(
                    {
                        "id": str(item["browseId"]),
                        "provider": "ytmusicapi",
                        "provider_id": str(item["browseId"]),
                        "name": str(item.get("artist") or item.get("title") or "Artist"),
                        "subscribers": str(item.get("subscribers") or ""),
                        "artwork_url": extract_best_thumbnail(item),
                    }
                )
            elif "playlist" in r_type and item.get("browseId"):
                raw_pid = str(item["browseId"])
                clean_pid = raw_pid[2:] if raw_pid.startswith("VL") else raw_pid
                playlists.append(
                    {
                        "id": f"ytmpl-{clean_pid}",
                        "provider": "ytmusicapi",
                        "provider_id": clean_pid,
                        "title": str(item.get("title") or "Playlist"),
                        "author": str(item.get("author") or "YouTube Music"),
                        "item_count": str(item.get("itemCount") or ""),
                        "artwork_url": extract_best_thumbnail(item),
                    }
                )

        tracks = deduplicate_tracks(tracks)
        response = SearchResponse(
            query=query,
            filter=yt_filter,
            provider="ytmusicapi",
            live_upstream=True,
            tracks=tracks,
            albums=albums,
            artists=artists,
            playlists=playlists,
            total_results=len(tracks) + len(albums) + len(artists) + len(playlists),
        )
        self._cache_set(cache_key, response)
        return response

    def get_song(self, video_id: str) -> Dict[str, Any]:
        cache_key = f"song:{video_id}"
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        yt = self._get_client()
        raw_song = self._call_with_bounded_retry("get_song", lambda: yt.get_song(videoId=video_id))
        track = normalize_track(raw_song)

        related_tracks: List[NormalizedTrack] = []
        lyrics_browse_id: Optional[str] = None
        try:
            watch = self._call_with_bounded_retry(
                "get_watch_playlist",
                lambda: yt.get_watch_playlist(videoId=video_id, limit=8),
            )
            lyrics_browse_id = watch.get("lyrics") if isinstance(watch, dict) else None
            for wt in (watch.get("tracks") or []) if isinstance(watch, dict) else []:
                norm_wt = normalize_track(wt)
                if norm_wt and norm_wt.provider_id != video_id:
                    related_tracks.append(norm_wt)
                elif norm_wt and norm_wt.provider_id == video_id and track is None:
                    track = norm_wt
        except Exception:
            pass

        result = {
            "provider": "ytmusicapi",
            "track": track.model_dump() if track else None,
            "related_tracks": [t.model_dump() for t in deduplicate_tracks(related_tracks)[:6]],
            "lyrics_browse_id": lyrics_browse_id,
        }
        self._cache_set(cache_key, result)
        return result

    def get_artist(self, channel_id: str) -> NormalizedArtist:
        cache_key = f"artist:{channel_id}"
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        yt = self._get_client()
        raw = self._call_with_bounded_retry("get_artist", lambda: yt.get_artist(channelId=channel_id))
        normalized = normalize_artist_detail(channel_id, raw)
        self._cache_set(cache_key, normalized)
        return normalized

    def get_album(self, browse_id: str) -> NormalizedAlbum:
        clean_id = browse_id.replace("ytmalb-", "")
        cache_key = f"album:{clean_id}"
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        yt = self._get_client()
        raw = self._call_with_bounded_retry("get_album", lambda: yt.get_album(browseId=clean_id))
        normalized = normalize_album_detail(clean_id, raw)
        self._cache_set(cache_key, normalized)
        return normalized

    def get_playlist(self, playlist_id: str, limit: int = 40) -> NormalizedPlaylist:
        clean_id = playlist_id.replace("ytmpl-", "")
        if clean_id.startswith("VL"):
            clean_id = clean_id[2:]
        bounded_limit = max(1, min(100, int(limit or 40)))
        cache_key = f"playlist:{clean_id}:{bounded_limit}"
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        yt = self._get_client()
        raw = self._call_with_bounded_retry(
            "get_playlist",
            lambda: yt.get_playlist(playlistId=clean_id, limit=bounded_limit),
        )
        normalized = normalize_playlist_detail(clean_id, raw)
        self._cache_set(cache_key, normalized)
        return normalized

    def get_charts(self, country: str = "ZZ") -> Dict[str, Any]:
        clean_country = (country or "ZZ").strip().upper()[:2] or "ZZ"
        cache_key = f"charts:{clean_country}"
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        yt = self._get_client()
        raw = self._call_with_bounded_retry("get_charts", lambda: yt.get_charts(country=clean_country))
        videos_items = []
        if isinstance(raw, dict):
            videos_block = raw.get("videos") or raw.get("songs") or {}
            if isinstance(videos_block, dict):
                videos_items = videos_block.get("items") or []
            elif isinstance(videos_block, list):
                for section in videos_block:
                    if isinstance(section, dict) and section.get("items"):
                        videos_items.extend(section["items"])

        chart_tracks: List[NormalizedTrack] = []
        for item in videos_items:
            norm = normalize_track(item)
            if norm:
                chart_tracks.append(norm)

        artists_items = []
        if isinstance(raw, dict):
            art_block = raw.get("artists") or {}
            raw_arts = art_block.get("items") if isinstance(art_block, dict) else []
            for a in raw_arts or []:
                if isinstance(a, dict) and a.get("browseId"):
                    artists_items.append(
                        {
                            "id": str(a["browseId"]),
                            "name": str(a.get("title") or "Artist"),
                            "subscribers": str(a.get("subscribers") or ""),
                            "artwork_url": extract_best_thumbnail(a),
                        }
                    )

        result = {
            "country": clean_country,
            "provider": "ytmusicapi",
            "tracks": [t.model_dump() for t in deduplicate_tracks(chart_tracks)[:20]],
            "artists": artists_items[:12],
        }
        self._cache_set(cache_key, result)
        return result

    def get_lyrics(self, video_or_browse_id: str) -> LyricsResponse:
        cache_key = f"lyrics:{video_or_browse_id}"
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        yt = self._get_client()
        browse_id = video_or_browse_id
        # If passed a 11-character YouTube videoId, resolve its lyrics browseId via get_watch_playlist
        if not browse_id.startswith("MPLYt"):
            watch = self._call_with_bounded_retry(
                "get_watch_playlist_for_lyrics",
                lambda: yt.get_watch_playlist(videoId=video_or_browse_id, limit=2),
            )
            browse_id = (watch.get("lyrics") if isinstance(watch, dict) else None) or ""

        if not browse_id:
            resp = normalize_lyrics(video_or_browse_id, None)
            self._cache_set(cache_key, resp)
            return resp

        raw_lyrics = self._call_with_bounded_retry("get_lyrics", lambda: yt.get_lyrics(browseId=browse_id))
        resp = normalize_lyrics(video_or_browse_id, raw_lyrics)
        self._cache_set(cache_key, resp)
        return resp


_singleton_service: Optional[YTMusicService] = None


def get_ytmusic_service() -> YTMusicService:
    global _singleton_service
    if _singleton_service is None:
        _singleton_service = YTMusicService()
    return _singleton_service
