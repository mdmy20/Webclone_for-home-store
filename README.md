# Tiksavegram — Production Media Downloader

**Tiksavegram** is a full-stack media analysis and download web application built with a modular source adapter architecture, asynchronous FFmpeg & `yt-dlp` worker pipeline, SQLite WAL persistence, temporary tokenized file delivery, automatic expiration cleanup, and SSRF/rate-limit security controls.

---

## Architecture Overview

1. **Frontend (`public/`)**
   - Minimal dark SaaS interface (`Home`, `History`, `Settings`).
   - Progressive disclosure workflow: URL input → real-time metadata & stream inspection → dynamic Format (`MP4`, `WEBM`, `MP3`) and Quality (`AUTO`, `720P`, `1080P`, `1440P`, `2160P 4K`) selection → live job progress → tokenized file download with expiration countdown.
   - Unavailable qualities (such as `4K — Not available` when the source only provides up to 720p/1080p) are explicitly disabled and never upscaled.

2. **API Server (`src/server.js`)**
   - `POST /api/v1/analyze` — Validates URL, enforces SSRF protections, detects source adapter, inspects streams, and caches metadata.
   - `POST /api/v1/jobs` — Validates requested quality/container against real source capabilities and queues an asynchronous processing job.
   - `GET /api/v1/jobs/:id` — Returns real-time job state (`QUEUED`, `ANALYZING`, `DOWNLOADING`, `PROCESSING`, `MERGING`, `FINALIZING`, `READY`, `FAILED`, `EXPIRED`) and download token.
   - `DELETE /api/v1/jobs/:id` — Cancels an active job or deletes a finished job's temporary files.
   - `GET /api/v1/download/:token` — Streams the verified output file with `Content-Disposition`, `Content-Length`, and HTTP `Range` support.
   - `GET /api/v1/health` — Reports database, storage, and media toolchain (`ffmpeg` + `yt-dlp`) readiness.
   - `GET /api/v1/sources` — Lists registered source adapters and supported quality/format tiers.

3. **Modular Source Adapters (`src/adapters/index.js`)**
   - `TikTokAdapter` (`tiktok`)
   - `YouTubeAdapter` (`youtube`)
   - `InstagramAdapter` (`instagram`)
   - `ThreadsAdapter` (`threads`)
   - `XAdapter` (`x`)
   - `FacebookAdapter` (`facebook`)
   - `RedditAdapter` (`reddit`)
   - `GenericAdapter` (`other`)

4. **Media Worker & Cleanup Worker (`src/worker.js`, `src/cleanup.js`)**
   - Executes `yt-dlp` and `ffmpeg` via `child_process.spawn` with `shell: false` (argument arrays only).
   - Verifies output container magic bytes and stream dimensions via `probeMediaFile`.
   - Periodically expires finished downloads, removes partial/failed job directories, and purges stale metadata.

---

## Quick Start

```bash
# 1. Copy environment configuration
cp .env.example .env

# 2. Run linter & build readiness check
npm run lint
npm run build

# 3. Run the end-to-end automated test suite (Tests 1–8)
npm test

# 4. Start the production server
npm start
```
