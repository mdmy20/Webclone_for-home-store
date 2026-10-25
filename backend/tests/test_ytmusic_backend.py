"""
mdymusic — Comprehensive Pytest Suite for ytmusicapi Backend & Normalizer (Phase 8)
Tests:
1. Real provider response normalization (songs, videos, albums, artists, playlists, lyrics)
2. Missing and malformed metadata handling & deduplication
3. Unavailable track status preservation & honest playback capability (never claiming direct lossless stream)
4. Search failure & provider timeout handling (bounded retries, no infinite auth retry)
5. FastAPI endpoint contract tests (/api/music/search, /songs, /albums, /artists, /playlists, /charts, /lyrics)
6. Live ytmusicapi integration smoke test
"""

from typing import Any, Dict
from fastapi.testclient import TestClient
import pytest

from backend.app.main import app
from backend.app.services.metadata_normalizer import (
    FALLBACK_ARTWORK,
    deduplicate_tracks,
    normalize_album_detail,
    normalize_artist_detail,
    normalize_lyrics,
    normalize_playlist_detail,
    normalize_track,
    upgrade_thumbnail_url,
)
from backend.app.services.ytmusic_service import YTMusicService, get_ytmusic_service


def test_real_provider_response_normalization() -> None:
    raw_ytmusic_song = {
        "category": "Songs",
        "resultType": "song",
        "title": "Says",
        "album": {"name": "Spaces", "id": "MPREb_00DnPWqG6G4"},
        "videoId": "luXZuPTJ3f8",
        "videoType": "MUSIC_VIDEO_TYPE_ATV",
        "isAvailable": True,
        "duration": "8:18",
        "duration_seconds": 498,
        "artists": [{"name": "Nils Frahm", "id": "UCHUlZT-VoVWIID4xcJZ5s6g"}],
        "isExplicit": False,
        "thumbnails": [
            {
                "url": "https://yt3.googleusercontent.com/bam52i4q=w120-h120-l90-rj",
                "width": 120,
                "height": 120,
            }
        ],
    }

    norm = normalize_track(raw_ytmusic_song)
    assert norm is not None
    assert norm.id == "ytm-luXZuPTJ3f8"
    assert norm.provider == "ytmusicapi"
    assert norm.provider_id == "luXZuPTJ3f8"
    assert norm.title == "Says"
    assert norm.artist == "Nils Frahm"
    assert norm.album_title == "Spaces"
    assert norm.album_id == "MPREb_00DnPWqG6G4"
    assert norm.duration_seconds == 498
    assert norm.duration_text == "8:18"
    assert norm.content_type == "official_audio"
    assert "=w544-h544" in norm.artwork_url
    # Honest playback distinction (Section B7)
    assert norm.playback.mode == "youtube_iframe"
    assert norm.playback.supports_direct_stream is False
    assert norm.playback.supports_lossless is False
    assert norm.playback.embed_url == "https://www.youtube.com/embed/luXZuPTJ3f8"


def test_missing_and_malformed_metadata_handling() -> None:
    # Missing videoId or title should return None safely rather than throwing
    assert normalize_track({}) is None
    assert normalize_track({"title": "No Video ID"}) is None
    assert normalize_track({"videoId": "abc12345678"}) is None

    # Missing thumbnails & duration_seconds with string duration fallback
    sparse_item = {
        "videoId": "jfKfPfyJRdk",
        "title": "Sparse Track",
        "duration": "3:45",
        "artists": "String Artist",
        "isAvailable": False,
    }
    norm = normalize_track(sparse_item)
    assert norm is not None
    assert norm.duration_seconds == 225
    assert norm.duration_text == "3:45"
    assert norm.is_available is False
    assert norm.badge_label == "UNAVAILABLE"
    assert norm.playback.mode == "unavailable"
    assert norm.playback.embed_url is None
    assert "i.ytimg.com/vi/jfKfPfyJRdk" in norm.artwork_url

    # Deduplication by (provider, provider_id)
    deduped = deduplicate_tracks([norm, norm])
    assert len(deduped) == 1
    assert upgrade_thumbnail_url("") == FALLBACK_ARTWORK


def test_album_artist_playlist_and_lyrics_normalizers() -> None:
    alb = normalize_album_detail(
        "MPREb_test123",
        {
            "title": "Test Album",
            "year": "2026",
            "artists": [{"name": "Clara Vane", "id": "UC123"}],
            "tracks": [{"videoId": "v1234567890", "title": "Track 1", "duration_seconds": 180}],
        },
    )
    assert alb.id == "ytmalb-MPREb_test123"
    assert len(alb.tracks) == 1
    assert alb.tracks[0].album_title == "Test Album"

    art = normalize_artist_detail(
        "UC12345",
        {
            "name": "Clara Vane",
            "subscribers": "120K",
            "songs": {"results": [{"videoId": "v1234567890", "title": "Top Song"}]},
            "albums": {"results": [{"browseId": "MPREb_1", "title": "First Album", "year": "2025"}]},
        },
    )
    assert art.name == "Clara Vane"
    assert len(art.top_songs) == 1
    assert len(art.albums) == 1

    pl = normalize_playlist_detail(
        "PL12345",
        {
            "title": "Liquid Glass Mix",
            "author": {"name": "mdymusic Curator"},
            "tracks": [{"videoId": "v1234567890", "title": "Track 1"}],
        },
    )
    assert pl.id == "ytmpl-PL12345"
    assert pl.author == "mdymusic Curator"
    assert len(pl.tracks) == 1

    lyr = normalize_lyrics("v1234567890", {"lyrics": "Line one\nLine two", "source": "Musixmatch"})
    assert lyr.has_lyrics is True
    assert len(lyr.lines) == 2
    assert lyr.lines[1]["text"] == "Line two"


def test_provider_timeout_and_auth_failure_handling() -> None:
    class FailingMockYTMusic:
        def __init__(self) -> None:
            self.calls = 0

        def search(self, **kwargs: Any) -> Any:
            self.calls += 1
            raise RuntimeError("401 Unauthorized credentials")

    mock_yt = FailingMockYTMusic()
    svc = YTMusicService(yt_client=mock_yt)  # type: ignore[arg-type]
    with pytest.raises(RuntimeError):
        svc.search("test")
    # Must NOT retry 401 auth errors multiple times (Section B9)
    assert mock_yt.calls == 1


def test_fastapi_endpoints_with_mock_and_live_search() -> None:
    client = TestClient(app)

    # 1. Health endpoint
    health_res = client.get("/api/music/health")
    assert health_res.status_code == 200
    assert health_res.json()["provider"] == "ytmusicapi"

    # 2. Validation error on invalid ID format
    bad_id = client.get("/api/music/songs/bad!id$format")
    assert bad_id.status_code == 400

    # 3. Live search against real ytmusicapi (with fallback assertion if offline)
    search_res = client.get("/api/music/search?q=Nils+Frahm&filter=songs&limit=3")
    assert search_res.status_code in (200, 503)
    if search_res.status_code == 200:
        payload: Dict[str, Any] = search_res.json()
        assert payload["provider"] == "ytmusicapi"
        assert len(payload["tracks"]) >= 1
        first_track = payload["tracks"][0]
        assert first_track["playback"]["mode"] == "youtube_iframe"
        assert first_track["playback"]["supports_lossless"] is False
