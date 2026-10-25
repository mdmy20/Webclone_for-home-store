"""
mdymusic — Charts & Trending Route (`GET /api/music/charts`)
"""

from typing import Any, Dict
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from ...core.security import check_rate_limit
from ...services.ytmusic_service import YTMusicService, get_ytmusic_service

router = APIRouter(tags=["charts"])


@router.get("/charts")
def get_music_charts(
    request: Request,
    country: str = Query("ZZ", min_length=2, max_length=2, description="ISO 2-letter country code or ZZ for global"),
    svc: YTMusicService = Depends(get_ytmusic_service),
) -> Dict[str, Any]:
    check_rate_limit(request)
    try:
        return svc.get_charts(country=country)
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail={"error": "ytmusic_charts_error", "message": str(exc), "provider": "ytmusicapi"},
        ) from exc
