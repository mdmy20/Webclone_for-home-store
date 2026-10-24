# AUREON --- Design System & Product Blueprint

**Product concept:** Beyond Listening  
**Document:** `design.md`  
**Version:** 1.0  
**Status:** Design direction / implementation specification

---

## 1. Product vision

AUREON is a premium music platform built around the feeling of listening---not around an endless grid of content. It combines lossless-capable playback, editorial music discovery, cinematic but restrained motion, and a responsive interface that feels deliberate on desktop and excellent on phones.

The visual direction should feel **quietly luxurious, tactile, spatial, and technically precise**. Avoid generic "Spotify clone" patterns, neon gamer gradients, excessive glassmorphism, and animation that exists only to show off.

**Design ambition:** make the product feel ahead of its time through coherent details and strong interaction design, not through heavy effects or unsupported claims.

### Product principles

1. **Sound first:** playback controls and track identity remain easy to reach.
2. **Luxury through restraint:** use negative space, typography, material-like surfaces, and purposeful contrast.
3. **Fast by default:** no mandatory video backgrounds, oversized JavaScript bundles, or heavy animation libraries for basic interactions.
4. **Mobile is a first-class layout:** touch targets, thumb reach, safe areas, and persistent playback are designed intentionally.
5. **Honest audio quality:** show the quality of the actual source and output path; never imply lossless playback if the source or device path is lossy.
6. **Accessible motion:** respect reduced-motion preferences and never make animation necessary to understand the interface.
7. **Light and dark are complete themes:** both receive deliberate art direction rather than simply inverting colors.

---

## 2. Brand identity

### Name and tagline

- **Working name:** AUREON
- **Tagline:** Beyond Listening.
- **Brand character:** confident, intimate, cultured, modern, precise.
- **Voice:** concise and editorial; no hype-filled copy or fake technical promises.

### Visual signature

A thin, orbit-like ring or concentric sound-field mark. It should work as a one-color glyph, tiny favicon, loading indicator, and animated playback state. Do not make the logo dependent on gradients.

### Art direction

- Album artwork is the main source of expressive color.
- The interface itself stays neutral, with a restrained champagne accent.
- Use large editorial typography for featured releases, compact typography for metadata, and generous spacing around high-value content.
- Prefer real album art and artist photography over decorative stock imagery.

---

## 3. Color system

### Dark theme --- "Obsidian"

| Token | Value | Use |
| :--- | :--- | :--- |
| `--bg` | `#0B0C0E` | Main canvas |
| `--surface-1` | `#121417` | Cards and panels |
| `--surface-2` | `#191C20` | Raised controls |
| `--surface-3` | `#23272C` | Hover and selected surfaces |
| `--text-primary` | `#F4F1EA` | Main text |
| `--text-secondary` | `#AAA9A3` | Secondary text |
| `--text-muted` | `#777A7E` | Tertiary metadata |
| `--accent` | `#D7BE8A` | Champagne-gold accent |
| `--accent-strong` | `#E8D3A7` | Hover / emphasis |
| `--border` | `rgba(255,255,255,.09)` | Subtle borders |
| `--success` | `#8DBCA0` | Positive status |
| `--danger` | `#D98787` | Errors / destructive actions |

### Light theme --- "Porcelain"

| Token | Value | Use |
| :--- | :--- | :--- |
| `--bg` | `#F6F4EF` | Main canvas |
| `--surface-1` | `#FFFFFF` | Cards and panels |
| `--surface-2` | `#EEECE6` | Raised controls |
| `--surface-3` | `#E4E0D7` | Hover and selected surfaces |
| `--text-primary` | `#191A1B` | Main text |
| `--text-secondary` | `#62635F` | Secondary text |
| `--text-muted` | `#85857F` | Tertiary metadata |
| `--accent` | `#927744` | Champagne-gold accent |
| `--accent-strong` | `#745A2D` | Hover / emphasis |
| `--border` | `rgba(25,26,27,.10)` | Subtle borders |
| `--success` | `#347A53` | Positive status |
| `--danger` | `#B74343` | Errors / destructive actions |

---

## 4. Typography

- **Display:** `Manrope` or modern grotesk, weight 500--650.
- **Body/UI:** `Inter` or system UI, weight 400--600.
- **Numeric metadata:** tabular numerals for durations, bitrates, and timestamps.

---

## 5. Layout and responsive behavior

- **Small mobile:** 320--374 px
- **Mobile:** 375--767 px
- **Tablet:** 768--1023 px
- **Desktop:** 1024--1439 px
- **Wide:** 1440 px and above

### Navigation model

1. Home
2. Discover
3. Search
4. Library
5. Artist / Album / Playlist detail
6. Full player
7. Queue
8. Audio settings
9. Profile / Preferences
