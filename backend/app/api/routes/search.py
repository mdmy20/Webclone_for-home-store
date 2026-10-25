"""
mdymusic — Search & Lyrics Routes (`GET /api/music/search`, `GET /api/music/lyrics/{id}`)
"""

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from ...core.security import check_rate_limit, validate_provider_id, validate_search_query
from ...schemas.music import LyricsResponse, SearchResponse
from ...services.ytmusic_service import YTMusicService, get_ytmusic_service

router = APIRouter(tags=["search"])


@router.get("/search", response_model=SearchResponse)
def search_music(
    request: Request,
    q: str = Query(..., description="Search query for YouTube Music"),
    filter: Optional[str] = Query(None, description="songs | videos | albums | artists | playlists"),
    limit: int = Query(16, ge=1, le=40),
    svc: YTMusicService = Depends(get_ytmusic_service),
) -> SearchResponse:
    check_rate_limit(request)
    cleaned_q = validate_search_query(q)
    try:
        return svc.search(query=cleaned_q, filter_type=filter, limit=limit)
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "error": "ytmusic_provider_unavailable",
                "message": str(exc),
                "provider": "ytmusicapi",
            },
        ) from exc


@router.get("/lyrics/{identifier}", response_model=LyricsResponse)
def get_song_lyrics(
    identifier: str,
    request: Request,
    svc: YTMusicService = Depends(get_ytmusic_service),
) -> LyricsResponse:
    check_rate_limit(request)
    clean_id = validate_provider_id(identifier, "lyrics_or_video_id")
    try:
        return svc.get_lyrics(clean_id)
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "error": "ytmusic_lyrics_error",
                "message": str(exc),
                "provider": "ytmusicapi",
            },
        ) from exc
