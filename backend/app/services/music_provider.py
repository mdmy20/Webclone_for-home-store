"""
mdymusic — Abstract Music Provider Contract (Section B2 & B7)
Separates metadata discovery from playback capability.
"""

from abc import ABC, abstractmethod
from typing import Any, Dict, Optional
from ..schemas.music import (
    LyricsResponse,
    NormalizedAlbum,
    NormalizedArtist,
    NormalizedPlaylist,
    SearchResponse,
)


class MusicProviderService(ABC):
    @abstractmethod
    def health_status(self) -> Dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def search(self, query: str, filter_type: Optional[str] = None, limit: int = 16) -> SearchResponse:
        raise NotImplementedError

    @abstractmethod
    def get_song(self, video_id: str) -> Dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def get_artist(self, channel_id: str) -> NormalizedArtist:
        raise NotImplementedError

    @abstractmethod
    def get_album(self, browse_id: str) -> NormalizedAlbum:
        raise NotImplementedError

    @abstractmethod
    def get_playlist(self, playlist_id: str, limit: int = 40) -> NormalizedPlaylist:
        raise NotImplementedError

    @abstractmethod
    def get_charts(self, country: str = "US") -> Dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def get_lyrics(self, video_or_browse_id: str) -> LyricsResponse:
        raise NotImplementedError
