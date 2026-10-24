# mdymusic — Liquid Glass · Sonic Portal · Ambient Intelligence

**mdymusic** is a next-generation music streaming and discovery platform combining a **Grand Liquid Glass** optical material system, continuous **Sonic Portal** spatial transitions, a persistent **Living Ambient Color Engine**, complete user authentication with cloud-synchronized libraries, and dual-provider playback (**mdymusic 24-Bit Studio Vault** + **Official YouTube & YouTube Music IFrame Integration**).

---

## Core Architecture & Features

### 1. Brand Identity (`mdymusic`)
- Branded **`mdymusic`** (strictly lowercase) across application titles, wordmarks, navigation labels, Open Graph metadata, browser tab titles, PWA `manifest.webmanifest`, service worker, server API, and PostgreSQL schema.

### 2. Grand Liquid Glass Material System (`styles.css` & `index.html`)
- **Crystal Glass (`.glass-crystal`)**: Transparent, lightly reflective optical surface for navigation rails, top bars, and compact pills.
- **Liquid Glass (`.glass-liquid`)**: Layered reflections, pointer-reactive light sheen (`--pointer-x`, `--pointer-y`), luminous borders, dimensional shadows, and SVG refraction filter (`#mdy-liquid-refraction`).
- **Obsidian Glass (`.glass-obsidian`)**: Smoked high-contrast surface for track tables, context panels, and dialogs.
- **Aurora Glass (`.glass-aurora`)**: Illuminated from within by the active track's extracted ambient palette for hero showcases and the immersive Full Player.
- **Portal Glass (`.glass-portal`)**: Spatial ring and shuttle surface with SVG optical distortion (`#mdy-portal-refraction`) reserved for Sonic Portal transitions.

### 3. Ambient Mode — The Living Color Engine (`AmbientPaletteService`)
- Extracts dominant, secondary, highlight, and shadow colors from active track artwork via a 32×32 HTML5 `<canvas>` sampler with WCAG luminance clamping and curated harmonic fallbacks.
- Supports **7 Ambient Profiles** switchable in real time without interrupting playback:
  `adaptive`, `aurora`, `obsidian`, `prismatic`, `ethereal`, `monochrome`, and `artist-signature`.
- Multi-layered independent drift with automatic slowdown during user inactivity (`body.is-idle`) and full respect for `prefers-reduced-motion`.

### 4. Sonic Portal — Signature Transition Architecture (`SonicPortalController`)
- **Home → Album**: Captures clicked album artwork coordinates, retreats surrounding content into 3D Z-depth, and morphs a `.glass-portal` shuttle continuously into the destination Album Hero cover.
- **Album → Full Player & Mini Player ↔ Full Player**: Physically morphs the compact Mini Player or Album cover into the Full Player and reverses cleanly on collapse or `Escape`.
- **Interrupted-Transition Recovery**: Safely cancels in-flight animations on rapid clicks or browser Back/Forward (`popstate`) without interrupting audio playback.

### 5. Authentication & Synchronized Music Library (`LibraryService` & `server/index.js`)
- Email + salted `scrypt` / `SHA-256` password registration, login, logout, password reset, email verification, and account deletion (`/api/auth/signup`, `/api/auth/login`, `/api/auth/reset`, `/api/account/sync`, `/api/account`).
- Guest Mode with seamless local persistence and one-click account upgrade.
- Preserves unavailable tracks (`trk-unavailable-vault`) in user libraries and playlists with a clear status explanation rather than silently deleting them.

### 6. YouTube & YouTube Music Integration & Boundaries (`YouTubeProvider` & `YouTubeMusicProvider`)
- Provider abstractions: `MusicProvider`, `MdyStudioProvider`, `YouTubeProvider`, `YouTubeMusicProvider`, `PlaybackProvider`, `MusicMetadataService`, `SearchService`, `LibraryService`, `PlaylistService`, and `AmbientPaletteService`.
- Plays YouTube and YouTube Music content via the **Official YouTube IFrame Player API** (`YT.Player`) with compact/video toggle, debounced search, content-type filters (`Official Audio`, `Music Videos`, `Live Performances`, `Remixes`), and URL/VideoID import.
- **Documented Boundaries**: Never extracts raw protected streams, never claims YouTube streams are lossless FLAC, and clearly scopes Web Audio BiquadFilter EQ and crossfade to direct PCM/studio sources.
