"""
mdymusic — Playlist Detail Route (`GET /api/music/playlists/{id}`)
"""

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from ...core.security import check_rate_limit, validate_provider_id
from ...schemas.music import NormalizedPlaylist
from ...services.ytmusic_service import YTMusicService, get_ytmusic_service

router = APIRouter(tags=["playlists"])


@router.get("/playlists/{playlist_id}", response_model=NormalizedPlaylist)
def get_playlist_metadata(
    playlist_id: str,
    request: Request,
    limit: int = Query(40, ge=1, le=100),
    svc: YTMusicService = Depends(get_ytmusic_service),
) -> NormalizedPlaylist:
    check_rate_limit(request)
    clean_id = validate_provider_id(playlist_id, "playlist_id")
    try:
        return svc.get_playlist(clean_id, limit=limit)
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail={"error": "ytmusic_playlist_error", "message": str(exc), "provider": "ytmusicapi"},
        ) from exc
