"""
mdymusic — FastAPI Backend Application Entrypoint (Section B2–B4)
Exposes:
- GET /api/music/health
- GET /api/music/search?q=...
- GET /api/music/songs/{id}
- GET /api/music/artists/{id}
- GET /api/music/albums/{id}
- GET /api/music/playlists/{id}
- GET /api/music/charts
- GET /api/music/lyrics/{id}
"""

from typing import Any, Dict
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api.routes import albums, artists, charts, playlists, search, songs
from .core.config import get_settings
from .services.ytmusic_service import YTMusicService, get_ytmusic_service

settings = get_settings()

app = FastAPI(
    title="mdymusic — ytmusicapi Discovery Backend",
    version=settings.version,
    description="Python backend service integrating sigma67/ytmusicapi for mdymusic discovery and metadata normalization.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/api/music/health")
def music_provider_health(svc: YTMusicService = Depends(get_ytmusic_service)) -> Dict[str, Any]:
    return svc.health_status()


app.include_router(search.router, prefix="/api/music")
app.include_router(songs.router, prefix="/api/music")
app.include_router(artists.router, prefix="/api/music")
app.include_router(albums.router, prefix="/api/music")
app.include_router(playlists.router, prefix="/api/music")
app.include_router(charts.router, prefix="/api/music")
