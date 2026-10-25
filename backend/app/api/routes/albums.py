"""
mdymusic — Album Detail Route (`GET /api/music/albums/{id}`)
"""

from fastapi import APIRouter, Depends, HTTPException, Request
from ...core.security import check_rate_limit, validate_provider_id
from ...schemas.music import NormalizedAlbum
from ...services.ytmusic_service import YTMusicService, get_ytmusic_service

router = APIRouter(tags=["albums"])


@router.get("/albums/{browse_id}", response_model=NormalizedAlbum)
def get_album_metadata(
    browse_id: str,
    request: Request,
    svc: YTMusicService = Depends(get_ytmusic_service),
) -> NormalizedAlbum:
    check_rate_limit(request)
    clean_id = validate_provider_id(browse_id, "album_browse_id")
    try:
        return svc.get_album(clean_id)
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail={"error": "ytmusic_album_error", "message": str(exc), "provider": "ytmusicapi"},
        ) from exc
