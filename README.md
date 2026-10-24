# AUREON — Beyond Listening.

**AUREON** is a premium music platform built around the feeling of listening—combining lossless-capable playback, honest signal-path transparency, editorial music discovery, and a responsive interface across desktop and mobile.

---

## Core Design & Product Highlights (`DESIGN.md` v1.0)

1. **Dual Art-Directed Themes (Section 3 & 12)**
   - **Dark Theme — "Obsidian"**: `#0B0C0E` canvas, `#121417` / `#191C20` / `#23272C` tactile surfaces, `#F4F1EA` text, and `#D7BE8A` champagne-gold accent.
   - **Light Theme — "Porcelain"**: `#F6F4EF` warm porcelain canvas, `#FFFFFF` / `#EEECE6` / `#E4E0D7` surfaces, `#191A1B` text, and `#927744` bronze-gold accent.
   - Pre-paint theme bootstrap prevents theme flash on initial load and supports **Dark**, **Light**, and **System** preferences.

2. **Honest Lossless & Signal-Path Transparency (Section 9)**
   - Quality badges (**Hi-Res Lossless**, **Lossless**, **High Quality**, **Standard**, **Source quality unknown**) reflect verified source provenance and active delivery settings.
   - Clicking any quality badge opens the **Audio Signal Path** inspector showing:
     1. **Source Asset & Provenance** (e.g., `WAV PCM • 24-bit / 48.0 kHz` vs `320 kbps AAC` vs `Archival Transfer`).
     2. **Stream & Decode Engine** (`HTMLMediaElement Direct Passthrough` vs active gain processing when Volume Normalization is enabled).
     3. **Output & OS Mixer Disclosure** (displays detected hardware `AudioContext.sampleRate` and discloses OS mixer resampling behavior).
   - **Real Playable Audio + Local File Auditing**: Includes an in-memory uncompressed PCM `.wav` master synthesizer for immediate playback of every catalog movement, plus a **Load Local File (`.flac`, `.wav`, `.mp3`, `.m4a`, `.ogg`)** importer to audit and play local audio files.

3. **Responsive Desktop & First-Class Mobile Shell (Section 5 & 8)**
   - **Desktop**: Collapsible Left Navigation Rail (`240px` ↔ `72px`), Fluid Listening Room (`max-width: 1600px`), Toggleable Right Context Panel (`Queue`, `Signal Path`, `Liner Notes`), and Persistent Bottom Mini-Player (`84px`).
   - **Mobile (`320px–1023px`)**: Single-column layout with zero horizontal overflow at `320px`, persistent mini-player anchored above a 5-destination bottom navigation bar (`Home`, `Discover`, `Search`, `Library`, `Profile`) with `48px+` touch targets and `env(safe-area-inset-bottom)`.
   - **Full Player**: 3-column desktop / full-screen mobile sheet with artwork canvas, transport controls, scrubber, quality badge, and synchronized **Lyrics & Score**, **Session Credits**, and **Up Next** queue.

---

## Project Structure

- `index.html` — Semantic application shell, pre-paint theme bootstrap, Left Rail, Main Stage, Right Context Panel, Persistent Mini-Player, Full Player Sheet, and Audio Signal Path modal.
- `styles.css` — Token-driven CSS (`Obsidian` dark & `Porcelain` light themes, `Manrope` + `Inter` + `tabular-nums`, motion tokens, and `320px` to `1600px+` responsive rules).
- `app.js` — Curated catalog with verified provenance, uncompressed PCM `.wav` audio engine, Media Session integration, hash router (`#/home`, `#/discover`, `#/search`, `#/library`, `#/album/:id`, `#/artist/:id`, `#/playlist/:id`, `#/queue`, `#/settings`, `#/profile`), and interactive signal-path inspector.
- `DESIGN.md` — Full AUREON Design System & Product Blueprint specification.
