# mdymusic

**True 10-Layer Optical Liquid Glass · Sonic Portal · WebGL Caustics & 5-Tone Ambient Engine · Real Python `ytmusicapi` Discovery Backend**

`mdymusic` (strictly lowercase) is a production-ready music streaming and discovery platform engineered around a 10-layer physical optical glass material system, shared-element Sonic Portal transitions, a real-time WebGL + 5-tone Ambient Color Engine, and a dual-runtime backend combining a Python **FastAPI + [`sigma67/ytmusicapi`](https://github.com/sigma67/ytmusicapi)** discovery service with a unified Node.js gateway.

---

## 1. Visual Material Architecture (Part A — True Liquid Glass Redesign)

### 10-Layer Optical Glass Composition
Every glass surface in `styles.css` is composed from 10 distinct physical optical layers rather than generic `backdrop-filter` rectangles:
1. **Base transparency**: Balanced translucency preserving WCAG AA typography contrast.
2. **Background-dependent transmission**: Multi-stop `backdrop-filter: blur(...) saturate(...) contrast(...) brightness(...)`.
3. **Specular reflection**: Pointer-reactive radial highlight (`--pointer-x`, `--pointer-y`).
4. **Upper edge highlight**: Crisp `inset 0 1px 0 0` top/left specular rim.
5. **Lower edge catch-light**: Grounding `inset 0 -1px 0 0` contour reflection.
6. **Fresnel-like contour emphasis**: Sculpted `::before` border mask (`mask-composite: exclude`) with dynamic `--fresnel-angle`.
7. **Internal diffusion**: Soft ambient color bloom inside the slab.
8. **Dual contact + depth shadows**: Tight contact shadow paired with soft ambient depth shadow (`--elevation-1-shadow` through `--elevation-4-shadow`).
9. **Bounded optical refraction**: Selective SVG displacement (`#mdy-liquid-refraction` and `#mdy-portal-refraction`) applied exclusively to `.glass-refraction-lens` background layers inside `.glass-refractive-hero` containers so **text and controls are never distorted**.
10. **Procedural micro-grain (`::after`)**: Subtle SVG fractal noise finish that prevents plastic flatness.

### 6 Centralized Glass Materials
- **`Crystal` (`.glass-crystal`)**: Clear, crisp optical glass for cards, search controls, and lightweight panels.
- **`Obsidian` (`.glass-obsidian`)**: Deep smoked optical glass for navigation rails, context drawers, track tables, and dense metadata.
- **`Liquid` (`.glass-liquid`)**: Refractive, softly curved, pointer-reactive optical slab for featured panels and interactive cards.
- **`Aurora` (`.glass-aurora`)**: Infused with the 5-tone living ambient palette extracted from the active album cover.
- **`Portal` (`.glass-portal`)**: High-drama optical material with deeper refraction and luminous edges for Sonic Portal transitions and Full Player mode.
- **`Pearl` (`.glass-pearl` & `[data-theme="light"]`)**: Warm ivory/silver translucent optical glass with dark ink typography.

### Selective WebGL Caustics & 5-Tone Ambient Engine
- **`WebGLOpticalEngine` (`#webgl-optical-canvas`)**: Real-time GLSL fragment shader rendering liquid optical caustics and pointer-reactive refraction lenses, smoothly interpolating the 5-tone artwork palette (`primary`, `secondary`, `highlight`, `shadow`, `accent`). Automatically pauses when idle (`body.is-idle`) or when `prefers-reduced-motion` is enabled.
- **7 Ambient Profiles**: `Adaptive`, `Aurora`, `Obsidian`, `Prismatic`, `Ethereal`, `Monochrome`, and `Artist Signature`.

---

## 2. Python `ytmusicapi` Backend Architecture (Part B)

`mdymusic` integrates the real [`sigma67/ytmusicapi`](https://github.com/sigma67/ytmusicapi) Python library on the server side (`backend/`) and bridges it into the main application gateway (`server/index.js`).

### Directory Structure
```text
backend/
  app/
    main.py                     # FastAPI application entrypoint
    api/
      routes/
        search.py               # GET /api/music/search
        songs.py                # GET /api/music/songs/{video_id} & /api/music/lyrics/{video_id}
        artists.py              # GET /api/music/artists/{channel_id}
        albums.py               # GET /api/music/albums/{browse_id}
        playlists.py            # GET /api/music/playlists/{playlist_id}
        charts.py               # GET /api/music/charts
    services/
      ytmusic_service.py        # Real ytmusicapi.YTMusic wrapper + TTL cache + rate limiter
      metadata_normalizer.py    # Normalizes raw ytmusicapi payloads into mdymusic schemas
      music_provider.py         # Provider interface abstraction
    schemas/
      music.py                  # Pydantic v2 models (NormalizedTrack, NormalizedAlbum, etc.)
    core/
      config.py                 # Environment configuration (language, location, TTL, auth)
      security.py               # Input sanitization + sliding-window rate limiter
  cli_bridge.py                 # Direct Python CLI bridge for zero-config Node.js invocation
  requirements.txt              # Python dependencies (ytmusicapi, fastapi, uvicorn, pydantic, pytest)
  tests/
    test_ytmusic_backend.py     # Pytest suite verifying normalizer, security, and live ytmusicapi endpoints
server/
  index.js                      # Unified Node.js static + Auth/Library + /api/music/* gateway
```

### API Endpoints
- `GET /api/youtube/status` — Returns YouTube Data API v3 configuration status (with masked key preview) without exposing secrets.
- `GET /api/youtube/search?q=<query>&pageToken=<token>&maxResults=20&strictMode=<bool>&allowLive=<bool>&allowLyrics=<bool>&allowRemixes=<bool>` — Queries `https://www.googleapis.com/youtube/v3/search` (`part=snippet`, `type=video`, `videoCategoryId=10`, `videoEmbeddable=true`, `maxResults=20`), enriches video metadata via `https://www.googleapis.com/youtube/v3/videos` (`part=contentDetails,status,snippet`), and filters/ranks results through `YouTubeMusicFilter` (`server/youtube_music_filter.js`).
- `GET /api/music/health` — Returns `ytmusicapi` service health, language/location configuration, and auth mode.
- `GET /api/music/search?q=<query>&filter=<all|songs|videos|albums|artists|playlists>&limit=<1..50>` — Live `YTMusic.search()` normalized into `tracks`, `albums`, `artists`, and `playlists`.
- `GET /api/music/songs/{video_id}` — Song details (`YTMusic.get_song`) + related/watch tracks (`YTMusic.get_watch_playlist`).
- `GET /api/music/artists/{channel_id}` — Artist profile, top songs, albums, and singles (`YTMusic.get_artist`).
- `GET /api/music/albums/{browse_id}` — Album metadata and full tracklist (`YTMusic.get_album`).
- `GET /api/music/playlists/{playlist_id}` — Playlist metadata and tracks (`YTMusic.get_playlist`).
- `GET /api/music/charts?country=US` — Trending songs, top videos, and top artists (`YTMusic.get_charts`).
- `GET /api/music/lyrics/{video_id}` — Resolves `lyrics` browseId via `YTMusic.get_watch_playlist()` and fetches synchronized/line lyrics via `YTMusic.get_lyrics()`.

---

## 3. Environment Variables & YouTube Data API v3 Configuration

Copy `.env.example` to `.env` in the repository root and set your rotated Google YouTube Data API v3 key:

```bash
cp .env.example .env
```

```dotenv
VITE_YOUTUBE_API_KEY=YOUR_ROTATED_API_KEY
YOUTUBE_API_KEY=YOUR_ROTATED_API_KEY
```

- **Security**: `.env` and `.env.local` are ignored by Git (`.gitignore`). In production, `server/index.js` proxies requests via `/api/youtube/search` so the API key stays on the server and is never exposed in client bundles or network logs.

| Variable | Default | Description |
| :--- | :--- | :--- |
| `VITE_YOUTUBE_API_KEY` | *(required for YT Data API v3)* | Google YouTube Data API v3 key used by the server proxy (`/api/youtube/search`) or local dev override. |
| `YOUTUBE_API_KEY` | *(optional alias)* | Server-side alias for `VITE_YOUTUBE_API_KEY`. |
| `PORT` | `3000` | Port for the unified Node.js web + API server (`server/index.js`). |
| `YTMUSIC_LANGUAGE` | `en` | Language code passed to `YTMusic(language=...)`. |
| `YTMUSIC_LOCATION` | `US` | Country/region code passed to `YTMusic(location=...)` and `get_charts()`. |
| `YTMUSIC_CACHE_TTL_SECONDS` | `600` | In-memory TTL cache duration (in seconds) for upstream `ytmusicapi` responses. |
| `YTMUSIC_RATE_LIMIT_PER_MIN` | `90` | Per-IP sliding-window rate limit for `/api/music/*` endpoints. |
| `YTMUSIC_AUTH_JSON` | *(empty)* | Optional path to a server-side `ytmusicapi` browser/OAuth headers JSON file. **Never exposed to the frontend.** |
| `YTMUSIC_BACKEND_URL` | `http://127.0.0.1:8000` | Optional URL of a standalone FastAPI instance. If not running, `server/index.js` automatically invokes `backend/cli_bridge.py` directly. |
| `PYTHON_BIN` | `C:\Python314\python.exe` / `python3` | Python interpreter used by the Node.js gateway when bridging to `ytmusicapi`. |

---

## 4. Running Locally & Testing

### 1. Install Python Backend Dependencies
```bash
pip install -r backend/requirements.txt
```

### 2. Run the Unified Application Server (Frontend + Auth + YouTube Data API v3 Proxy + `ytmusicapi` Bridge)
```bash
node server/index.js
```
Open `http://127.0.0.1:3000` in your browser. `server/index.js` serves the `mdymusic` frontend, `/api/youtube/*`, `/api/auth/*`, `/api/account/*`, and `/api/music/*`.

### 3. (Optional) Run the Standalone FastAPI `ytmusicapi` Server
```bash
uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 4. Run Automated Tests
```bash
node --test server/tests/test_youtube_music_api.js
pytest backend/tests/test_ytmusic_backend.py
```

---

## 5. Authentication Separation & Known `ytmusicapi` Limitations

1. **Unauthenticated Mode by Default**: `ytmusicapi` runs in public unauthenticated mode (`YTMusic(language="en", location="US")`) out of the box for searching songs, videos, albums, artists, playlists, charts, and lyrics.
2. **Account Isolation**: `mdymusic` user accounts (`/api/auth/signup`, `/api/auth/login`, `/api/account/sync`) are first-party platform accounts. They are completely separate from YouTube Music accounts, and `YTMUSIC_AUTH_JSON` credentials are never sent to the browser.
3. **Honest Playback Distinction**: `ytmusicapi` is a metadata discovery client — it does **not** provide raw audio streams or lossless FLAC files. Playback of YouTube Music tracks in `mdymusic` uses the official **YouTube IFrame Player API**, while direct 24-bit PCM synthesis and 5-band Web Audio API `BiquadFilterNode` processing are used for `mdymusic` Studio Masters and local audio files.
