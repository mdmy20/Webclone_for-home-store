"""
mdymusic — Song Metadata & Watch Playlist Route (`GET /api/music/songs/{id}`)
"""

from typing import Any, Dict
from fastapi import APIRouter, Depends, HTTPException, Request
from ...core.security import check_rate_limit, validate_provider_id
from ...services.ytmusic_service import YTMusicService, get_ytmusic_service

router = APIRouter(tags=["songs"])


@router.get("/songs/{video_id}")
def get_song_metadata(
    video_id: str,
    request: Request,
    svc: YTMusicService = Depends(get_ytmusic_service),
) -> Dict[str, Any]:
    check_rate_limit(request)
    clean_id = validate_provider_id(video_id, "video_id")
    try:
        result = svc.get_song(clean_id)
        if not result.get("track"):
            raise HTTPException(
                status_code=404,
                detail={"error": "song_not_found", "message": f"Song {clean_id} not found."},
            )
        return result
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail={"error": "ytmusic_song_error", "message": str(exc), "provider": "ytmusicapi"},
        ) from exc
