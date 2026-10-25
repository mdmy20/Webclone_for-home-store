"""
mdymusic — Artist Detail Route (`GET /api/music/artists/{id}`)
"""

from fastapi import APIRouter, Depends, HTTPException, Request
from ...core.security import check_rate_limit, validate_provider_id
from ...schemas.music import NormalizedArtist
from ...services.ytmusic_service import YTMusicService, get_ytmusic_service

router = APIRouter(tags=["artists"])


@router.get("/artists/{channel_id}", response_model=NormalizedArtist)
def get_artist_metadata(
    channel_id: str,
    request: Request,
    svc: YTMusicService = Depends(get_ytmusic_service),
) -> NormalizedArtist:
    check_rate_limit(request)
    clean_id = validate_provider_id(channel_id, "artist_channel_id")
    try:
        return svc.get_artist(clean_id)
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail={"error": "ytmusic_artist_error", "message": str(exc), "provider": "ytmusicapi"},
        ) from exc
