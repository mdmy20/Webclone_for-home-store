"""
mdymusic — Normalized Music Provider Pydantic Schemas (Section B8)
"""

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class ArtistRef(BaseModel):
    id: Optional[str] = None
    name: str


class AlbumRef(BaseModel):
    id: Optional[str] = None
    title: str


class PlaybackCapability(BaseModel):
    mode: str = Field(default="youtube_iframe", description="youtube_iframe | direct_audio | unavailable")
    supports_direct_stream: bool = False
    supports_web_audio_eq: bool = False
    supports_lossless: bool = False
    youtube_video_id: Optional[str] = None
    embed_url: Optional[str] = None
    external_url: Optional[str] = None
    note: str = "Streamed via Official YouTube IFrame Player API; ytmusicapi supplies metadata only."


class NormalizedTrack(BaseModel):
    id: str
    provider: str = "ytmusicapi"
    provider_id: str
    youtube_video_id: Optional[str] = None
    title: str
    artist: str
    artists: List[ArtistRef] = Field(default_factory=list)
    album: Optional[AlbumRef] = None
    album_title: str = "YouTube Music"
    album_id: Optional[str] = None
    artwork_url: str
    duration_seconds: int = 0
    duration_text: str = "0:00"
    content_type: str = "official_audio"
    content_type_label: str = "YouTube Music Audio"
    is_explicit: bool = False
    is_available: bool = True
    unavailable_reason: Optional[str] = None
    original_url: str
    badge_label: str = "YT MUSIC · AUDIO"
    playback: PlaybackCapability


class NormalizedAlbum(BaseModel):
    id: str
    provider: str = "ytmusicapi"
    provider_id: str
    title: str
    artist: str
    artists: List[ArtistRef] = Field(default_factory=list)
    year: Optional[str] = None
    artwork_url: str
    description: str = ""
    track_count: int = 0
    duration_text: str = ""
    original_url: str
    tracks: List[NormalizedTrack] = Field(default_factory=list)


class NormalizedArtist(BaseModel):
    id: str
    provider: str = "ytmusicapi"
    provider_id: str
    name: str
    description: str = ""
    subscribers: str = ""
    views: str = ""
    artwork_url: str
    original_url: str
    top_songs: List[NormalizedTrack] = Field(default_factory=list)
    albums: List[Dict[str, Any]] = Field(default_factory=list)
    related_artists: List[Dict[str, Any]] = Field(default_factory=list)


class NormalizedPlaylist(BaseModel):
    id: str
    provider: str = "ytmusicapi"
    provider_id: str
    title: str
    author: str = "YouTube Music"
    description: str = ""
    artwork_url: str
    track_count: int = 0
    duration_text: str = ""
    original_url: str
    tracks: List[NormalizedTrack] = Field(default_factory=list)


class LyricsResponse(BaseModel):
    id: str
    provider: str = "ytmusicapi"
    has_lyrics: bool = False
    lyrics_text: str = ""
    lines: List[Dict[str, Any]] = Field(default_factory=list)
    source: str = "YouTube Music"
    note: str = ""


class SearchResponse(BaseModel):
    query: str
    filter: Optional[str] = None
    provider: str = "ytmusicapi"
    live_upstream: bool = True
    tracks: List[NormalizedTrack] = Field(default_factory=list)
    albums: List[Dict[str, Any]] = Field(default_factory=list)
    artists: List[Dict[str, Any]] = Field(default_factory=list)
    playlists: List[Dict[str, Any]] = Field(default_factory=list)
    total_results: int = 0
