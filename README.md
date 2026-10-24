# AUREON v2.0 — Next-Generation Music & High-Resolution Audio Platform

**AUREON — Beyond Listening** is a flagship music streaming, discovery, and audiophile listening platform engineered with tactile minimalism, honest audio provenance, and a dual-provider adapter architecture (**AUREON 24-Bit Studio Masters** + **Official YouTube Music Integration**).

---

## Core Architecture & Features

### 1. Authentication, User Accounts & Cloud Library (`AuthService` & `LibraryService`)
- **Account Management**: Email + salted password (`scrypt` / `SHA-256`) Sign Up, Login, Logout, Google Sign-In flow, Password Reset, and Email Verification.
- **Profile & Onboarding**: Unique `@username`, display name, bio, public/private profile toggle, and interactive **Music Taste Onboarding** to calibrate personal mixes.
- **Guest Mode & Multi-Tab/Backend Sync**: Full Guest Mode support; authenticated accounts sync Liked Songs, Personal/Public/Unlisted/Collaborative Playlists, Recently Played, Listening History, Saved Albums, Followed Artists, and Audio/Theme Preferences via `/api/account/sync`, multi-account storage, and `BroadcastChannel`.

### 2. YouTube Music Integration (`YouTubeMusicProvider` & `PlaybackProvider`)
- **Adapter Pattern**: Clean separation between `AureonLosslessProvider`, `YouTubeMusicProvider`, `PlaybackProvider`, `LibraryService`, and `RecommendationService`.
- **Official YouTube IFrame Player API**: Streams YouTube Music tracks and imported YouTube URLs/IDs via the official `YT.Player` embed dock without unauthorized stream scraping.
- **Honest Audio Provenance**: YouTube Music streams are transparently badged as `YOUTUBE STREAM` (Standard Compressed Audio) and are **never** falsely labeled as FLAC/ALAC lossless.

### 3. Advanced Music Player & 5-Band Web Audio API Equalizer
- **Full Transport Controls**: Play/Pause, Next/Previous, real-time seek bar, volume/mute, Shuffle, Repeat (`off | all | one`), Sleep Timer, and Crossfade (`0s / 3s / 6s / 10s`).
- **5-Band Web Audio API Parametric EQ**: Live `BiquadFilterNode` chain (`60 Hz`, `230 Hz`, `910 Hz`, `3.6 kHz`, `14 kHz`) with presets (`Flat`, `Acoustic`, `Warm Tube`, `Vocal Presence`, `Late Night`) and custom dB sliders.
- **Acoustic Canvas Visualizer & Lyrics**: Lightweight `AnalyserNode` frequency bar visualizer, click-to-seek synchronized lyrics, Loudness Normalization (`-14 LUFS`), and hardware output endpoint detection (`enumerateDevices` / `setSinkId`).

### 4. Smart Playlists, Discovery & Social Features
- **Explainable Recommendations**: Auto-generated **AUREON Meridian Mix** and **Horizon Cadence**, Mood Discovery (`Focus`, `Chill`, `Workout`, `Night Drive`, `Contemplative`), Track/Artist Seed Radio, and Smart Queue suggestions with transparent explanations.
- **Collaborative Playlists & Portability**: Public/Unlisted/Private/Collaborative playlists, Drag-and-Drop Queue reordering, and JSON / M3U8 playlist export & import.
- **Social & Sharing**: Follow curators and artists, live activity feed with privacy controls, client-side **SVG QR Code generator**, embeddable `<iframe>` snippet generator, and content moderation reporting.

---

## Project Structure

- [`index.html`](./index.html) — App shell, navigation rail, top bar, persistent player bar, official YouTube IFrame dock, fullscreen room, and modals.
- [`styles.css`](./styles.css) — Design tokens (`Obsidian` `#0B0C0E` dark theme & `Warm Porcelain` `#F6F4EF` light theme), responsive layout, EQ & visualizer styles.
- [`app.js`](./app.js) — Multi-provider adapters, Web Audio API 5-band EQ + PCM engine, YouTube IFrame controller, router, and UI state.
- [`server/index.js`](./server/index.js) — Node.js HTTP server & REST API (`/api/auth/signup`, `/api/auth/login`, `/api/account/sync`, `/api/account`) with salted `crypto.scryptSync` password hashing and per-IP rate limiting.
- [`supabase/schema.sql`](./supabase/schema.sql) — Complete PostgreSQL / Supabase DDL & Row Level Security (RLS) policies for all 10 tables (`profiles`, `user_preferences`, `tracks`, `artists`, `albums`, `playlists`, `playlist_tracks`, `liked_tracks`, `listening_history`, `followed_artists`).
- [`manifest.webmanifest`](./manifest.webmanifest) & [`sw.js`](./sw.js) — Installable PWA configuration and static-shell service worker.
