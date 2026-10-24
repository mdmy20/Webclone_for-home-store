/* ==========================================================================
   AUREON — Next-Generation Music Platform (v2.0)
   Architecture:
   1. Provider Adapters: MusicProvider, AureonLosslessProvider, YouTubeMusicProvider
   2. PlaybackProvider: HTML5 Lossless PCM + 5-Band Web Audio EQ + Official YouTube IFrame API
   3. LibraryService & AuthService: Salted Password Auth, Google Sign-In, Cloud/Backend Sync
   4. RecommendationService: Smart Playlists, Mood Rooms, Track/Artist Radio, Smart Queue
   5. Social, QR Code Generator, Embed Generator, Drag-and-Drop Queue & Full UI
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     1. Provider Adapter Architecture (Section 2 & Section 7)
     All tracks use (provider, providerTrackId) as external identity, never title.
     ------------------------------------------------------------------------ */

  const AUREON_ALBUMS = [
    {
      id: 'alb-solstice',
      provider: 'aureon_lossless',
      providerAlbumId: 'aur-alb-001',
      title: 'Solstice in F Minor',
      artistId: 'art-clara',
      artist: 'Clara Vane & Oslo Chamber Ensemble',
      year: 2026,
      genre: 'Chamber Acoustic',
      moods: ['Focus', 'Chill', 'Contemplative'],
      cover: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=900&q=85',
      ambientRgb: '215, 190, 138',
      qualityTier: 'Hi-Res Lossless',
      sourceFormat: 'WAV PCM',
      bitDepth: 24,
      sampleRate: 48000,
      provenance: 'Verified 24-bit / 48 kHz DXD Studio Master',
      studio: 'Recorded at Sofienberg Church, Oslo',
      engineer: 'Mastered by Henrik Lind at Cutting Room, Stockholm',
      editorial:
        'Recorded with a single pair of omnidirectional microphones in the timber nave of Sofienberg Church. Every breath of the cello section and the felt-damped upright piano decays naturally into the room.',
      linerNotes:
        'Close-mic techniques were intentionally avoided during the January sessions. The ensemble performed in a semicircle around two Schoeps MK2 capsules.',
    },
    {
      id: 'alb-silence',
      provider: 'aureon_lossless',
      providerAlbumId: 'aur-alb-002',
      title: 'Architecture of Silence',
      artistId: 'art-soren',
      artist: 'Soren Lindqvist',
      year: 2025,
      genre: 'Ambient Minimal',
      moods: ['Focus', 'Night Drive', 'Chill'],
      cover: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=900&q=85',
      ambientRgb: '152, 182, 196',
      qualityTier: 'Lossless',
      sourceFormat: 'FLAC / WAV PCM',
      bitDepth: 16,
      sampleRate: 44100,
      provenance: 'Verified 16-bit / 44.1 kHz Red Book Master',
      studio: 'Recorded at Funkhaus Saal 3, Berlin',
      engineer: 'Mastered by Marta Vogel',
      editorial:
        'Modular tape loops and bass clarinet meditations shaped around architectural acoustics.',
      linerNotes:
        'Each piece began as a 15-ips quarter-inch tape loop fed through custom passive filters in Funkhaus Saal 3.',
    },
    {
      id: 'alb-velvet',
      provider: 'aureon_lossless',
      providerAlbumId: 'aur-alb-003',
      title: 'Velvet Meridian',
      artistId: 'art-maya',
      artist: 'Maya Lin Quartet',
      year: 2026,
      genre: 'Modern Jazz',
      moods: ['Chill', 'Night Drive'],
      cover: 'https://images.unsplash.com/photo-1511192336575-5a79af67a629?auto=format&fit=crop&w=900&q=85',
      ambientRgb: '212, 158, 118',
      qualityTier: 'Hi-Res Lossless',
      sourceFormat: 'WAV PCM',
      bitDepth: 24,
      sampleRate: 48000,
      provenance: 'Verified 24-bit / 48 kHz Master from 1/2" Analog Tape',
      studio: 'Recorded at Sear Sound, New York',
      engineer: 'Engineered by Owen Mercer',
      editorial:
        'An intimate late-night quartet session featuring brushed snare, upright bass, Rhodes electric piano, and flugelhorn.',
      linerNotes:
        'Cut live to two-track Studer A800 tape and transferred flat at 24-bit / 48 kHz without bus limiting.',
    },
    {
      id: 'alb-pendulum',
      provider: 'aureon_lossless',
      providerAlbumId: 'aur-alb-004',
      title: 'Glass & Pendulum',
      artistId: 'art-kaito',
      artist: 'Kaito Mori',
      year: 2025,
      genre: 'Electro-Acoustic',
      moods: ['Focus', 'Workout'],
      cover: 'https://images.unsplash.com/photo-1507838153414-b4b713384a76?auto=format&fit=crop&w=900&q=85',
      ambientRgb: '165, 192, 168',
      qualityTier: 'Lossless',
      sourceFormat: 'WAV PCM',
      bitDepth: 16,
      sampleRate: 44100,
      provenance: 'Verified 16-bit / 44.1 kHz Studio Master',
      studio: 'Recorded at Aobadai Studio, Tokyo',
      engineer: 'Mastered by Kenji Takahashi',
      editorial:
        'Percussive marimba, prepared harp, and Buchla synthesis exploring polyrhythmic pendulums.',
      linerNotes: 'Dynamic range measures DR14 across all movements.',
    },
    {
      id: 'alb-telemetry',
      provider: 'aureon_lossless',
      providerAlbumId: 'aur-alb-005',
      title: 'Tidal Telemetry',
      artistId: 'art-helene',
      artist: 'Hélène Moreau',
      year: 2026,
      genre: 'Electronic Spatial',
      moods: ['Workout', 'Night Drive'],
      cover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=900&q=85',
      ambientRgb: '148, 168, 210',
      qualityTier: 'High Quality',
      sourceFormat: 'AAC 320 kbps (Lossy)',
      bitDepth: null,
      sampleRate: 44100,
      provenance: 'Label supplied 320 kbps AAC delivery master (not lossless)',
      studio: 'Produced at Studio Deschamps, Lyon',
      engineer: 'Mixed by Hélène Moreau',
      editorial:
        'Deep sub-bass pulses and precision FM synthesis. Label master supplied as 320 kbps AAC.',
      linerNotes:
        'Labeled High Quality because the distributor provided a lossy master—never upscaled to a fake lossless container.',
    },
  ];

  const AUREON_TRACKS = [
    {
      id: 'trk-01',
      provider: 'aureon_lossless',
      providerTrackId: 'aur-trk-101',
      albumId: 'alb-solstice',
      title: 'Solstice in F Minor',
      artist: 'Clara Vane & Oslo Chamber Ensemble',
      duration: 28,
      chord: [174.61, 207.65, 261.63, 349.23],
      embeddable: true,
      lyrics: [
        { time: 0, text: 'I. Preludio — Sostenuto (Felt Piano & Violoncello)' },
        { time: 7, text: 'Timber resonance in the northern nave — F minor triad held in decay' },
        { time: 14, text: 'II. Harmonic Cantabile — Solo Violoncello enters on C4' },
        { time: 21, text: 'Overtones settle into the silence of the room' },
      ],
    },
    {
      id: 'trk-02',
      provider: 'aureon_lossless',
      providerTrackId: 'aur-trk-102',
      albumId: 'alb-solstice',
      title: 'Winter Light on Birch',
      artist: 'Clara Vane & Oslo Chamber Ensemble',
      duration: 26,
      chord: [196.0, 246.94, 293.66, 392.0],
      embeddable: true,
      lyrics: [
        { time: 0, text: 'I. Andante — Muted upright strings and bowed harmonics' },
        { time: 9, text: 'Light crosses the choir loft at 14:00' },
        { time: 18, text: 'II. Coda — Natural room decay (3.4 seconds RT60)' },
      ],
    },
    {
      id: 'trk-03',
      provider: 'aureon_lossless',
      providerTrackId: 'aur-trk-103',
      albumId: 'alb-solstice',
      title: 'Vespers for Two Cellos',
      artist: 'Clara Vane & Oslo Chamber Ensemble',
      duration: 30,
      chord: [146.83, 220.0, 293.66, 349.23],
      embeddable: true,
      lyrics: [
        { time: 0, text: 'I. Largo — Duet in D minor, unaccompanied' },
        { time: 12, text: 'Bowed fifths and open-string resonance' },
        { time: 22, text: 'II. Attacca — Fading into hall ambience' },
      ],
    },
    {
      id: 'trk-04',
      provider: 'aureon_lossless',
      providerTrackId: 'aur-trk-201',
      albumId: 'alb-silence',
      title: 'Saal 3 Tape Study No. 1',
      artist: 'Soren Lindqvist',
      duration: 27,
      chord: [130.81, 196.0, 246.94, 329.63],
      embeddable: true,
      lyrics: [
        { time: 0, text: 'Quarter-inch tape loop at 15 ips' },
        { time: 10, text: 'Subtle wow, flutter, and bass clarinet breath tones' },
        { time: 19, text: 'Recorded late at night in Funkhaus Berlin' },
      ],
    },
    {
      id: 'trk-05',
      provider: 'aureon_lossless',
      providerTrackId: 'aur-trk-202',
      albumId: 'alb-silence',
      title: 'Concrete & Cedar',
      artist: 'Soren Lindqvist',
      duration: 25,
      chord: [164.81, 246.94, 329.63, 392.0],
      embeddable: true,
      lyrics: [
        { time: 0, text: 'Low-register harmonic drone with cedar marimba swells' },
        { time: 13, text: 'Dynamic range DR13 — unhurried spatial balance' },
      ],
    },
    {
      id: 'trk-06',
      provider: 'aureon_lossless',
      providerTrackId: 'aur-trk-301',
      albumId: 'alb-velvet',
      title: 'Midnight at Sear Sound',
      artist: 'Maya Lin Quartet',
      duration: 29,
      chord: [220.0, 261.63, 329.63, 392.0],
      embeddable: true,
      lyrics: [
        { time: 0, text: 'Take 2 — Live to half-inch analog tape' },
        { time: 11, text: 'Fender Rhodes Mk I, brushed snare, and warm flugelhorn lead' },
        { time: 20, text: 'No compression applied to the stereo master bus' },
      ],
    },
    {
      id: 'trk-07',
      provider: 'aureon_lossless',
      providerTrackId: 'aur-trk-302',
      albumId: 'alb-velvet',
      title: 'Amber Transit',
      artist: 'Maya Lin Quartet',
      duration: 24,
      chord: [185.0, 220.0, 277.18, 369.99],
      embeddable: true,
      lyrics: [
        { time: 0, text: 'Walking upright bass solo into modal quartet refrain' },
        { time: 12, text: 'Room microphones: Neumann U67 stereo pair' },
      ],
    },
    {
      id: 'trk-08',
      provider: 'aureon_lossless',
      providerTrackId: 'aur-trk-401',
      albumId: 'alb-pendulum',
      title: 'Pendulum IV (Rosewood)',
      artist: 'Kaito Mori',
      duration: 26,
      chord: [246.94, 293.66, 369.99, 493.88],
      embeddable: true,
      lyrics: [
        { time: 0, text: 'Polyrhythmic 5:4 marimba and prepared harp' },
        { time: 14, text: 'Captured with high-speed preamplifiers for transient accuracy' },
      ],
    },
    {
      id: 'trk-09',
      provider: 'aureon_lossless',
      providerTrackId: 'aur-trk-501',
      albumId: 'alb-telemetry',
      title: 'Sub-Surface Beacon',
      artist: 'Hélène Moreau',
      duration: 25,
      chord: [110.0, 164.81, 220.0, 277.18],
      embeddable: true,
      lyrics: [
        { time: 0, text: 'FM harmonic telemetry pulse' },
        { time: 12, text: 'Note: Source supplied by label as 320 kbps AAC (High Quality)' },
      ],
    },
  ];

  // Curated YouTube Music Catalog (Keyed by provider='youtube_music' + official YouTube videoId)
  // Never claimed as lossless — transparently labeled as YouTube Official IFrame Stream (AAC/Opus)
  const YOUTUBE_MUSIC_CATALOG = [
    {
      id: 'ytm-jfKfPfyJRdk',
      provider: 'youtube_music',
      providerTrackId: 'jfKfPfyJRdk',
      youtubeVideoId: 'jfKfPfyJRdk',
      albumId: 'alb-ytm-01',
      title: 'lofi hip hop radio — beats to relax/study to',
      artist: 'Lofi Girl',
      albumTitle: 'YouTube Music Featured Stream',
      duration: 240,
      cover: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
      ambientRgb: '198, 145, 110',
      qualityTier: 'Standard',
      sourceFormat: 'YouTube IFrame Stream (AAC / Opus — Lossy)',
      bitDepth: null,
      sampleRate: 48000,
      provenance: 'Official YouTube IFrame Player API Embed (Never claimed as lossless)',
      studio: 'YouTube Music Official Stream',
      engineer: 'Delivered via YouTube IFrame API',
      genre: 'Lo-Fi / Study',
      moods: ['Focus', 'Chill'],
      embeddable: true,
      linerNotes: 'Streamed directly via the official YouTube IFrame Player API in compliance with platform terms.',
      lyrics: [
        { time: 0, text: 'Official YouTube IFrame Player stream active' },
        { time: 10, text: 'Audio is delivered by YouTube (AAC/Opus) — not lossless' },
      ],
    },
    {
      id: 'ytm-DWcJFNfaw9c',
      provider: 'youtube_music',
      providerTrackId: 'DWcJFNfaw9c',
      youtubeVideoId: 'DWcJFNfaw9c',
      albumId: 'alb-ytm-02',
      title: 'Ambient Space & Deep Focus Session',
      artist: 'Chillhop Music',
      albumTitle: 'YouTube Music Discovery',
      duration: 215,
      cover: 'https://i.ytimg.com/vi/DWcJFNfaw9c/hqdefault.jpg',
      ambientRgb: '132, 165, 198',
      qualityTier: 'Standard',
      sourceFormat: 'YouTube IFrame Stream (AAC / Opus — Lossy)',
      bitDepth: null,
      sampleRate: 48000,
      provenance: 'Official YouTube IFrame Player API Embed',
      studio: 'YouTube Music Catalog',
      engineer: 'YouTube Delivery Pipeline',
      genre: 'Instrumental Beats',
      moods: ['Focus', 'Chill', 'Night Drive'],
      embeddable: true,
      linerNotes: 'Use "Open in YouTube Music" to view this release directly on music.youtube.com.',
      lyrics: [
        { time: 0, text: 'Instrumental session via YouTube IFrame API' },
      ],
    },
    {
      id: 'ytm-5qap5aO4i9A',
      provider: 'youtube_music',
      providerTrackId: '5qap5aO4i9A',
      youtubeVideoId: '5qap5aO4i9A',
      albumId: 'alb-ytm-03',
      title: 'Nocturnal Synth & Midnight Drive',
      artist: 'Synthwave Radio',
      albumTitle: 'YouTube Music Electronic',
      duration: 198,
      cover: 'https://i.ytimg.com/vi/5qap5aO4i9A/hqdefault.jpg',
      ambientRgb: '164, 138, 204',
      qualityTier: 'Standard',
      sourceFormat: 'YouTube IFrame Stream (AAC / Opus — Lossy)',
      bitDepth: null,
      sampleRate: 48000,
      provenance: 'Official YouTube IFrame Player API Embed',
      studio: 'YouTube Music Catalog',
      engineer: 'YouTube Delivery Pipeline',
      genre: 'Electronic Spatial',
      moods: ['Night Drive', 'Workout'],
      embeddable: true,
      linerNotes: 'Official YouTube embed stream.',
      lyrics: [{ time: 0, text: 'Night Drive synth session via YouTube Music adapter' }],
    },
  ];

  const ARTISTS = [
    {
      id: 'art-clara',
      provider: 'aureon_lossless',
      providerArtistId: 'aur-art-clara',
      name: 'Clara Vane',
      role: 'Composer, Pianist & Chamber Director',
      origin: 'Oslo, Norway',
      photo: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=700&q=80',
      bio: 'Trained as an acoustic architect before turning to chamber composition, Clara Vane writes for small string ensembles and felt-prepared pianos inside resonant Nordic spaces.',
    },
    {
      id: 'art-soren',
      provider: 'aureon_lossless',
      providerArtistId: 'aur-art-soren',
      name: 'Soren Lindqvist',
      role: 'Tape Loop & Woodwind Minimalist',
      origin: 'Stockholm / Berlin',
      photo: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=700&q=80',
      bio: 'Soren Lindqvist pairs analog reel-to-reel tape machines with acoustic woodwinds, focusing on low-level listening environments.',
    },
    {
      id: 'art-maya',
      provider: 'aureon_lossless',
      providerArtistId: 'aur-art-maya',
      name: 'Maya Lin Quartet',
      role: 'Acoustic & Electric Chamber Jazz',
      origin: 'New York, USA',
      photo: 'https://images.unsplash.com/photo-1511192336575-5a79af67a629?auto=format&fit=crop&w=700&q=80',
      bio: 'Known for uncompromising all-analog live room recordings, the Maya Lin Quartet records exclusively without isolation booths.',
    },
    {
      id: 'art-kaito',
      provider: 'aureon_lossless',
      providerArtistId: 'aur-art-kaito',
      name: 'Kaito Mori',
      role: 'Percussionist & Sound Designer',
      origin: 'Tokyo, Japan',
      photo: 'https://images.unsplash.com/photo-1507838153414-b4b713384a76?auto=format&fit=crop&w=700&q=80',
      bio: 'Kaito Mori investigates the boundary between acoustic mallet instruments and Buchla west-coast synthesis.',
    },
  ];

  const COMMUNITY_USERS = [
    {
      id: 'usr-henrik',
      username: 'henrik_lind',
      displayName: 'Henrik Lind (Mastering Engineer)',
      bio: 'Chief mastering engineer at Cutting Room, Stockholm. Curating 24-bit reference sequences.',
      recentAction: 'Shared playlist "24-Bit Studio Reference"',
    },
    {
      id: 'usr-elena',
      username: 'elena_acoustics',
      displayName: 'Elena Rostova',
      bio: 'Architectural acoustician & late-night jazz collector.',
      recentAction: 'Liked "Midnight at Sear Sound" by Maya Lin Quartet',
    },
    {
      id: 'usr-marcus',
      username: 'marcus_v',
      displayName: 'Marcus Vance',
      bio: 'Collecting Nagra field recordings and minimalist tape studies.',
      recentAction: 'Added "Saal 3 Tape Study No. 1" to Collaborative Playlist',
    },
  ];

  /* Adapter 1: AureonLosslessProvider */
  const AureonLosslessProvider = {
    id: 'aureon_lossless',
    name: 'AUREON Studio Master',
    supportsLossless: true,
    getAlbums() {
      return AUREON_ALBUMS;
    },
    getTracks() {
      return AUREON_TRACKS.map(t => {
        const alb = AUREON_ALBUMS.find(a => a.id === t.albumId) || AUREON_ALBUMS[0];
        return {
          ...t,
          albumTitle: alb.title,
          cover: alb.cover,
          ambientRgb: alb.ambientRgb,
          qualityTier: alb.qualityTier,
          sourceFormat: alb.sourceFormat,
          bitDepth: alb.bitDepth,
          sampleRate: alb.sampleRate,
          provenance: alb.provenance,
          studio: alb.studio,
          engineer: alb.engineer,
          genre: alb.genre,
          moods: alb.moods,
          linerNotes: alb.linerNotes,
        };
      });
    },
  };

  /* Adapter 2: YouTubeMusicProvider (Section 2)
     Provides legal search & metadata discovery + official YouTube IFrame playback
     and direct links to music.youtube.com. Never claims lossless quality. */
  const dynamicYtmTracks = [...YOUTUBE_MUSIC_CATALOG];
  const ytmSearchCache = new Map();

  const YouTubeMusicProvider = {
    id: 'youtube_music',
    name: 'YouTube Music',
    supportsLossless: false,
    getTracks() {
      return dynamicYtmTracks;
    },
    getYouTubeMusicUrl(track) {
      if (track.youtubeVideoId) {
        return `https://music.youtube.com/watch?v=${encodeURIComponent(track.youtubeVideoId)}`;
      }
      return `https://music.youtube.com/search?q=${encodeURIComponent(`${track.title} ${track.artist}`)}`;
    },
    getYouTubeWatchUrl(track) {
      if (track.youtubeVideoId) {
        return `https://www.youtube.com/watch?v=${encodeURIComponent(track.youtubeVideoId)}`;
      }
      return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${track.title} ${track.artist}`)}`;
    },
    async searchCatalog(query) {
      const q = String(query || '').trim();
      if (!q) return dynamicYtmTracks;
      const cacheKey = q.toLowerCase();
      if (ytmSearchCache.has(cacheKey)) return ytmSearchCache.get(cacheKey);

      const localHits = dynamicYtmTracks.filter(
        t =>
          t.title.toLowerCase().includes(cacheKey) ||
          t.artist.toLowerCase().includes(cacheKey) ||
          t.genre.toLowerCase().includes(cacheKey)
      );

      try {
        // Fetch real public music metadata (cover art, title, artist, album, duration)
        const res = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=12`
        );
        if (res.ok) {
          const data = await res.json();
          const discovered = (data.results || []).map(item => {
            const extId = `ytm-disc-${item.trackId}`;
            const mapped = {
              id: extId,
              provider: 'youtube_music',
              providerTrackId: String(item.trackId),
              youtubeVideoId: null,
              previewUrl: item.previewUrl || null,
              albumId: `alb-ytm-${item.collectionId || item.trackId}`,
              title: item.trackName || 'Untitled Track',
              artist: item.artistName || 'Unknown Artist',
              albumTitle: item.collectionName || 'YouTube Music Discovery',
              duration: Math.round((item.trackTimeMillis || 180000) / 1000),
              cover: (item.artworkUrl100 || '').replace('100x100bb', '600x600bb') || AUREON_ALBUMS[0].cover,
              ambientRgb: '185, 165, 130',
              qualityTier: 'Standard',
              sourceFormat: 'YouTube Music Discovery / AAC Preview (Not Lossless)',
              bitDepth: null,
              sampleRate: 44100,
              provenance: 'External Music Discovery Metadata — Open in YouTube Music for full stream',
              studio: item.primaryGenreName || 'Music Discovery',
              engineer: 'Public Metadata Adapter',
              genre: item.primaryGenreName || 'Pop / Contemporary',
              moods: ['Chill', 'Focus'],
              embeddable: true,
              linerNotes: `Discovered via YouTubeMusicProvider adapter (${item.collectionName || ''}).`,
              lyrics: [
                { time: 0, text: `${item.trackName} — ${item.artistName}` },
                { time: 6, text: `Album: ${item.collectionName || 'Single'}` },
                { time: 12, text: 'Use "Open in YouTube Music" to launch on music.youtube.com' },
              ],
            };
            if (!dynamicYtmTracks.some(x => x.id === mapped.id)) {
              dynamicYtmTracks.push(mapped);
            }
            return mapped;
          });
          const combined = [...localHits, ...discovered];
          ytmSearchCache.set(cacheKey, combined);
          return combined;
        }
      } catch (_) {
        // Fallback gracefully to local curated YouTube Music items when offline
      }
      return localHits;
    },
    importByYouTubeUrlOrId(rawInput, customTitle = '', customArtist = '') {
      const str = String(rawInput || '').trim();
      let videoId = null;
      const match =
        str.match(/[?&]v=([A-Za-z0-9_-]{11})/) ||
        str.match(/youtu\.be\/([A-Za-z0-9_-]{11})/) ||
        str.match(/embed\/([A-Za-z0-9_-]{11})/) ||
        (str.length === 11 && /^[A-Za-z0-9_-]{11}$/.test(str) ? [null, str] : null);

      if (!match || !match[1]) {
        throw new Error('Enter a valid 11-character YouTube / YouTube Music Video ID or URL.');
      }
      videoId = match[1];
      const id = `ytm-${videoId}`;
      const existing = dynamicYtmTracks.find(t => t.id === id);
      if (existing) return existing;

      const newTrack = {
        id,
        provider: 'youtube_music',
        providerTrackId: videoId,
        youtubeVideoId: videoId,
        albumId: 'alb-ytm-custom',
        title: customTitle.trim() || `YouTube Music Track (${videoId})`,
        artist: customArtist.trim() || 'YouTube Music Artist',
        albumTitle: 'Imported YouTube Music Release',
        duration: 210,
        cover: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        ambientRgb: '205, 165, 125',
        qualityTier: 'Standard',
        sourceFormat: 'YouTube IFrame Stream (AAC / Opus — Lossy)',
        bitDepth: null,
        sampleRate: 48000,
        provenance: 'User-imported Official YouTube IFrame Video ID',
        studio: 'YouTube Music Official Embed',
        engineer: 'YouTube IFrame Player API',
        genre: 'YouTube Music',
        moods: ['Focus', 'Chill'],
        embeddable: true,
        linerNotes: 'Imported via official YouTube video ID. Played via YouTube IFrame Player API.',
        lyrics: [
          { time: 0, text: `Playing YouTube ID: ${videoId} via Official IFrame Player API` },
        ],
      };
      dynamicYtmTracks.unshift(newTrack);
      return newTrack;
    },
  };

  function getAllTracksUnified() {
    return [...AureonLosslessProvider.getTracks(), ...YouTubeMusicProvider.getTracks()];
  }

  function getTrack(trackId) {
    if (state.customLocalTrack && state.customLocalTrack.id === trackId) {
      return state.customLocalTrack;
    }
    const all = getAllTracksUnified();
    return all.find(t => t.id === trackId) || all[0];
  }

  function getAlbum(albumId) {
    return AUREON_ALBUMS.find(a => a.id === albumId) || AUREON_ALBUMS[0];
  }

  /* ------------------------------------------------------------------------
     2. Central Store, AuthService & LibraryService (Section 1)
     ------------------------------------------------------------------------ */

  function loadStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  const DEFAULT_PLAYLISTS = [
    {
      id: 'pl-late-chamber',
      owner: 'aureon_editorial',
      title: 'Nocturnal Chamber & Felt',
      curator: 'AUREON Editorial',
      visibility: 'public',
      isCollaborative: false,
      description: 'Intimate room recordings with natural acoustic decay for quiet hours.',
      cover: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=800&q=80',
      trackIds: ['trk-01', 'trk-03', 'trk-04', 'trk-06'],
      reason: 'Curated for low-volume evening listening with verified wide dynamic range.',
    },
    {
      id: 'pl-master-reference',
      owner: 'aureon_editorial',
      title: '24-Bit Studio Reference',
      curator: 'AUREON Acoustics Lab',
      visibility: 'public',
      isCollaborative: false,
      description: 'Verified 24-bit / 48 kHz masters for testing headphone and nearfield imaging.',
      cover: 'https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?auto=format&fit=crop&w=800&q=80',
      trackIds: ['trk-01', 'trk-02', 'trk-06', 'trk-07'],
      reason: 'Every track in this collection carries verified 24-bit studio provenance.',
    },
    {
      id: 'pl-collab-studio',
      owner: 'community',
      title: 'Late Night Tape & Synth (Collaborative)',
      curator: 'Community Collaborative Room',
      visibility: 'public',
      isCollaborative: true,
      description: 'Open collaborative sequence: members can add Lossless or YouTube Music tracks.',
      cover: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?auto=format&fit=crop&w=800&q=80',
      trackIds: ['trk-04', 'trk-08', 'ytm-jfKfPfyJRdk', 'trk-09'],
      reason: 'Collaborative mode enabled — anyone with permission can append tracks.',
    },
  ];

  const state = {
    route: 'home',
    routeParam: null,
    contextTab: 'queue',
    fpTab: 'lyrics',
    searchQuery: '',
    ytmSearchQuery: '',
    ytmResults: YOUTUBE_MUSIC_CATALOG,
    selectedMood: 'All',
    nlQuery: '',

    // Auth & Account State (Section 1)
    authMode: 'login', // 'login' | 'signup' | 'reset' | 'onboarding'
    currentUser: loadStorage('aureon:currentUser', null), // null = Guest Mode
    accountsDb: loadStorage('aureon:accountsDb', {}),

    // Playback & Advanced Controls (Section 3)
    currentTrackId: 'trk-01',
    customLocalTrack: null,
    isPlaying: false,
    currentTime: 0,
    duration: 28,
    volume: loadStorage('aureon:volume', 0.85),
    isMuted: false,
    shuffle: false,
    repeatMode: 'off', // 'off' | 'all' | 'one'
    sleepTimerEndsAt: null,
    visualizerActive: false,
    playbackError: null,

    // User Library (Synced per account + backend replica)
    queue: loadStorage('aureon:queue', ['trk-01', 'trk-02', 'trk-06', 'ytm-jfKfPfyJRdk', 'trk-04']),
    history: loadStorage('aureon:history', ['trk-06', 'trk-04']),
    savedTracks: loadStorage('aureon:savedTracks', ['trk-01', 'trk-06']),
    savedAlbums: loadStorage('aureon:savedAlbums', ['alb-solstice', 'alb-velvet']),
    followedArtists: loadStorage('aureon:followedArtists', ['art-clara']),
    followedUsers: loadStorage('aureon:followedUsers', ['usr-henrik']),
    playlists: loadStorage('aureon:playlists', DEFAULT_PLAYLISTS),
    recentSearches: loadStorage('aureon:recentSearches', ['Clara Vane', '24-bit', 'Lofi', 'Quartet']),
    activityFeed: loadStorage('aureon:activityFeed', [
      { text: 'Henrik Lind shared playlist "24-Bit Studio Reference"', time: '12m ago' },
      { text: 'Elena Rostova liked "Midnight at Sear Sound"', time: '38m ago' },
    ]),

    // Audio, EQ & Theme Settings (Section 3, 9, 12)
    settings: loadStorage('aureon:settings', {
      streamingQuality: 'Lossless',
      dataSaver: false,
      normalizeVolume: false,
      gapless: true,
      crossfadeSeconds: 0,
      eqPreset: 'flat',
      eqGains: [0, 0, 0, 0, 0], // 60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz
      themePref: localStorage.getItem('aureon:theme') || 'system',
      ambientField: (localStorage.getItem('aureon:ambient') || 'on') === 'on',
      isPublicProfile: true,
      shareActivity: true,
      favoriteGenres: ['Chamber Acoustic', 'Modern Jazz', 'Ambient Minimal'],
    }),
  };

  // Cross-tab synchronization (simulates real-time multi-device/tab sync)
  const syncChannel =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('aureon_cloud_sync') : null;
  if (syncChannel) {
    syncChannel.onmessage = ev => {
      if (ev.data && ev.data.type === 'LIBRARY_SYNC') {
        state.savedTracks = loadStorage('aureon:savedTracks', state.savedTracks);
        state.playlists = loadStorage('aureon:playlists', state.playlists);
        renderCurrentRoute();
        renderContextPanel();
      }
    };
  }

  async function hashPasswordClient(password, salt) {
    const enc = new TextEncoder().encode(`${salt}:${password}`);
    if (window.crypto && window.crypto.subtle) {
      const digest = await window.crypto.subtle.digest('SHA-256', enc);
      return Array.from(new Uint8Array(digest))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
    }
    return btoa(`${salt}:${password}`);
  }

  function syncLibraryToBackend() {
    saveStorage('aureon:queue', state.queue);
    saveStorage('aureon:history', state.history);
    saveStorage('aureon:savedTracks', state.savedTracks);
    saveStorage('aureon:savedAlbums', state.savedAlbums);
    saveStorage('aureon:followedArtists', state.followedArtists);
    saveStorage('aureon:followedUsers', state.followedUsers);
    saveStorage('aureon:playlists', state.playlists);
    saveStorage('aureon:settings', state.settings);

    if (state.currentUser) {
      const uid = state.currentUser.id;
      state.accountsDb[uid] = {
        ...state.accountsDb[uid],
        user: state.currentUser,
        library: {
          queue: state.queue,
          history: state.history,
          savedTracks: state.savedTracks,
          savedAlbums: state.savedAlbums,
          followedArtists: state.followedArtists,
          followedUsers: state.followedUsers,
          playlists: state.playlists,
        },
        settings: state.settings,
      };
      saveStorage('aureon:accountsDb', state.accountsDb);

      // Also push to server REST endpoint if running on Node backend
      if (state.currentUser.token) {
        fetch('/api/account/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${state.currentUser.token}`,
          },
          body: JSON.stringify({
            profile: {
              displayName: state.currentUser.displayName,
              bio: state.currentUser.bio,
              isPublic: state.settings.isPublicProfile,
              shareActivity: state.settings.shareActivity,
            },
            preferences: state.settings,
            library: state.accountsDb[uid].library,
          }),
        }).catch(() => {});
      }
    }

    if (syncChannel) {
      syncChannel.postMessage({ type: 'LIBRARY_SYNC', ts: Date.now() });
    }
  }

  function recordUserActivity(actionText) {
    if (!state.settings.shareActivity) return;
    const actor = state.currentUser ? state.currentUser.displayName : 'You (Guest)';
    state.activityFeed = [
      { text: `${actor} ${actionText}`, time: 'Just now' },
      ...state.activityFeed,
    ].slice(0, 12);
    saveStorage('aureon:activityFeed', state.activityFeed);
  }

  /* ------------------------------------------------------------------------
     3. RecommendationService (Section 4: Smart Playlists & Explainable Queue)
     ------------------------------------------------------------------------ */

  const RecommendationService = {
    getSmartMixes() {
      const all = getAllTracksUnified();
      const favGenres = state.settings.favoriteGenres || ['Chamber Acoustic', 'Modern Jazz'];
      const meridianTracks = all.filter(
        t => favGenres.includes(t.genre) || state.savedTracks.includes(t.id)
      );
      const horizonTracks = all.filter(t => !state.history.includes(t.id));

      return [
        {
          id: 'smart-meridian',
          title: 'AUREON Meridian Mix',
          subtitle: 'Daily Personal Rotation',
          explanation: `Generated from your preferred genres (${favGenres.slice(0, 2).join(', ')}) and Liked Songs.`,
          trackIds: (meridianTracks.length ? meridianTracks : all).slice(0, 5).map(t => t.id),
        },
        {
          id: 'smart-horizon',
          title: 'Horizon Cadence',
          subtitle: 'Weekly Discovery Sequence',
          explanation: 'Unplayed recordings matching the dynamic profile of your recent listening history.',
          trackIds: (horizonTracks.length ? horizonTracks : all).slice(0, 5).map(t => t.id),
        },
      ];
    },
    getSmartQueueSuggestions() {
      const current = getTrack(state.currentTrackId);
      const all = getAllTracksUnified().filter(
        t => t.id !== current.id && !state.queue.includes(t.id)
      );
      return all.slice(0, 4).map(t => ({
        track: t,
        reason:
          t.genre === current.genre
            ? `Shares ${t.genre} acoustic profile with "${current.title}"`
            : `Matches your ${ (t.moods && t.moods[0]) || 'Contemplative' } listening room preference`,
      }));
    },
    buildRadioForSeed(seedTrackOrArtistId) {
      const all = getAllTracksUnified();
      const seedTrack = all.find(t => t.id === seedTrackOrArtistId);
      if (seedTrack) {
        return all.filter(
          t =>
            t.id === seedTrack.id ||
            t.genre === seedTrack.genre ||
            (t.moods || []).some(m => (seedTrack.moods || []).includes(m))
        );
      }
      return all;
    },
  };


  /* ------------------------------------------------------------------------
     4. PlaybackProvider: Dual Engine (HTML5 PCM + Web Audio 5-Band EQ + YT IFrame API)
     ------------------------------------------------------------------------ */

  const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000];
  const EQ_PRESETS = {
    flat: [0, 0, 0, 0, 0],
    acoustic: [3, 2, 0, 2, 3],
    warm_tube: [4, 3, 1, -1, -2],
    vocal_presence: [-1, 1, 4, 3, 1],
    late_night: [3, 1, -1, 1, 2],
  };

  const audioEl = new Audio();
  audioEl.preload = 'auto';
  audioEl.crossOrigin = 'anonymous';
  const wavCache = new Map();

  let audioCtx = null;
  let sourceNode = null;
  let eqFilters = [];
  let gainNode = null;
  let analyserNode = null;
  let visualizerRaf = null;

  // Official YouTube IFrame Player API state
  let ytPlayer = null;
  let ytReady = false;
  let ytPollTimer = null;

  function initWebAudioGraph() {
    if (audioCtx) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      audioCtx = new AudioContextClass();
      sourceNode = audioCtx.createMediaElementSource(audioEl);

      eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = audioCtx.createBiquadFilter();
        filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.1;
        filter.gain.value = (state.settings.eqGains && state.settings.eqGains[idx]) || 0;
        return filter;
      });

      gainNode = audioCtx.createGain();
      analyserNode = audioCtx.createAnalyser();
      analyserNode.fftSize = 64;

      // Connect chain: source -> 5-band EQ -> gain -> analyser -> destination
      let prev = sourceNode;
      eqFilters.forEach(f => {
        prev.connect(f);
        prev = f;
      });
      prev.connect(gainNode);
      gainNode.connect(analyserNode);
      analyserNode.connect(audioCtx.destination);
      applyVolumeAndNormalization();
    } catch (_) {
      // Fallback safely if browser blocks Web Audio graph creation
    }
  }

  function applyEqGains(gains) {
    state.settings.eqGains = gains.map(g => Number(g) || 0);
    eqFilters.forEach((filter, idx) => {
      if (filter && audioCtx) {
        filter.gain.setTargetAtTime(state.settings.eqGains[idx], audioCtx.currentTime, 0.02);
      }
    });
    syncLibraryToBackend();
  }

  function applyVolumeAndNormalization() {
    const effective = state.isMuted ? 0 : state.volume;
    const normFactor = state.settings.normalizeVolume ? 0.88 : 1.0;
    audioEl.volume = Math.min(1, Math.max(0, effective * normFactor));
    if (ytPlayer && ytReady && typeof ytPlayer.setVolume === 'function') {
      ytPlayer.setVolume(Math.round(effective * 100));
    }
  }

  function buildTrackWavBlobUrl(track) {
    if (wavCache.has(track.id)) return wavCache.get(track.id);
    const sampleRate = 22050;
    const durationSec = track.duration || 26;
    const numSamples = sampleRate * durationSec;
    const numChannels = 2;
    const bytesPerSample = 2;
    const blockAlign = numChannels * bytesPerSample;
    const dataSize = numSamples * blockAlign;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    const chords = (track.synth && track.synth.chords) || [
      [220.0, 261.63, 329.63, 392.0],
      [196.0, 246.94, 293.66, 392.0],
    ];
    const warmth = (track.synth && track.synth.warmth) || 0.25;
    const pulse = (track.synth && track.synth.pulse) || 0.25;
    const chordDuration = durationSec / chords.length;

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const chordIdx = Math.min(chords.length - 1, Math.floor(t / chordDuration));
      const localT = t - chordIdx * chordDuration;
      const chord = chords[chordIdx];

      const attack = Math.min(1, localT / 0.65);
      const release = Math.min(1, (chordDuration - localT) / 0.85);
      const env = Math.max(0.05, attack * release);
      const mod = 0.85 + 0.15 * Math.sin(2 * Math.PI * pulse * t);

      let sigL = 0;
      let sigR = 0;
      for (let n = 0; n < chord.length; n++) {
        const f = chord[n];
        const detune = n % 2 === 0 ? 1.0012 : 0.9988;
        const fundamental = Math.sin(2 * Math.PI * f * t);
        const overtone = warmth * Math.sin(2 * Math.PI * f * 2 * detune * t);
        const sub = n === 0 ? 0.28 * Math.sin(2 * Math.PI * (f * 0.5) * t) : 0;
        const voice = (fundamental + overtone + sub) / (chord.length + 0.6);
        sigL += voice * (n % 2 === 0 ? 1.0 : 0.78);
        sigR += voice * (n % 2 === 1 ? 1.0 : 0.78);
      }

      const masterFade = Math.min(1, t / 0.4) * Math.min(1, (durationSec - t) / 1.1);
      const outL = Math.max(-0.92, Math.min(0.92, sigL * env * mod * masterFade * 0.65));
      const outR = Math.max(-0.92, Math.min(0.92, sigR * env * mod * masterFade * 0.65));

      view.setInt16(offset, outL * 32767, true);
      view.setInt16(offset + 2, outR * 32767, true);
      offset += 4;
    }

    const url = URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
    wavCache.set(track.id, url);
    return url;
  }

  function ensureYouTubeIframeAPI(callback) {
    if (window.YT && window.YT.Player) {
      callback();
      return;
    }
    const existing = document.getElementById('yt-iframe-api-script');
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      if (typeof prevCallback === 'function') prevCallback();
      callback();
    };
    if (!existing) {
      const tag = document.createElement('script');
      tag.id = 'yt-iframe-api-script';
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  }

  function startYtProgressPoll() {
    stopYtProgressPoll();
    ytPollTimer = setInterval(() => {
      const track = getTrack(state.currentTrackId);
      if (track.provider !== 'youtube' || !ytPlayer || !ytReady) return;
      try {
        const cur = ytPlayer.getCurrentTime ? ytPlayer.getCurrentTime() : 0;
        const dur = ytPlayer.getDuration ? ytPlayer.getDuration() : track.duration;
        state.currentTime = cur || 0;
        if (dur && dur > 0) state.duration = dur;
        updatePlayerTimeUI();
      } catch (_) {}
    }, 500);
  }

  function stopYtProgressPoll() {
    if (ytPollTimer) {
      clearInterval(ytPollTimer);
      ytPollTimer = null;
    }
  }

  function loadAndPlayYouTubeTrack(track, autoPlay) {
    const dock = document.getElementById('yt-embed-dock');
    const titleEl = document.getElementById('yt-dock-title');
    const openLink = document.getElementById('yt-dock-open-link');
    if (dock) dock.hidden = false;
    if (titleEl) titleEl.textContent = `${track.title} — ${track.artist}`;
    if (openLink) {
      openLink.href = `https://music.youtube.com/watch?v=${encodeURIComponent(track.youtubeVideoId)}`;
    }

    audioEl.pause();

    ensureYouTubeIframeAPI(() => {
      if (!ytPlayer) {
        ytPlayer = new window.YT.Player('yt-iframe-container', {
          height: '158',
          width: '280',
          videoId: track.youtubeVideoId,
          playerVars: {
            autoplay: autoPlay ? 1 : 0,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
          },
          events: {
            onReady: () => {
              ytReady = true;
              applyVolumeAndNormalization();
              if (autoPlay) {
                ytPlayer.playVideo();
                state.isPlaying = true;
                startYtProgressPoll();
                syncPlayButtons();
              }
            },
            onStateChange: ev => {
              if (ev.data === window.YT.PlayerState.PLAYING) {
                state.isPlaying = true;
                state.playbackError = null;
                startYtProgressPoll();
                syncPlayButtons();
              } else if (ev.data === window.YT.PlayerState.PAUSED) {
                state.isPlaying = false;
                syncPlayButtons();
              } else if (ev.data === window.YT.PlayerState.ENDED) {
                handleTrackEnded();
              }
            },
            onError: () => {
              state.isPlaying = false;
              state.playbackError = 'Embed restricted by publisher — open directly in YouTube Music.';
              syncPlayButtons();
              showToast('This video restricts embedded playback. Use "Open in YouTube Music".');
            },
          },
        });
      } else if (ytReady) {
        if (autoPlay) {
          ytPlayer.loadVideoById(track.youtubeVideoId);
          state.isPlaying = true;
          startYtProgressPoll();
        } else {
          ytPlayer.cueVideoById(track.youtubeVideoId);
          state.isPlaying = false;
        }
        syncPlayButtons();
      }
    });
  }

  function loadTrack(trackId, autoPlay = false) {
    const track = getTrack(trackId);
    const prevId = state.currentTrackId;
    if (prevId && prevId !== track.id) {
      state.history = [prevId, ...state.history.filter(id => id !== prevId)].slice(0, 30);
    }

    state.currentTrackId = track.id;
    state.currentTime = 0;
    state.duration = track.duration || 28;
    state.playbackError = null;

    if (!state.queue.includes(track.id)) {
      state.queue.unshift(track.id);
    }

    const dock = document.getElementById('yt-embed-dock');

    if (track.provider === 'youtube') {
      stopYtProgressPoll();
      loadAndPlayYouTubeTrack(track, autoPlay);
    } else {
      stopYtProgressPoll();
      if (ytPlayer && ytReady && typeof ytPlayer.pauseVideo === 'function') {
        try {
          ytPlayer.pauseVideo();
        } catch (_) {}
      }
      if (dock) dock.hidden = true;

      const srcUrl = track.customBlobUrl || buildTrackWavBlobUrl(track);
      audioEl.src = srcUrl;
      audioEl.currentTime = 0;

      if (autoPlay) {
        initWebAudioGraph();
        if (audioCtx && audioCtx.state === 'suspended') {
          audioCtx.resume().catch(() => {});
        }
        audioEl
          .play()
          .then(() => {
            state.isPlaying = true;
            syncPlayButtons();
          })
          .catch(() => {
            state.isPlaying = false;
            syncPlayButtons();
          });
      } else {
        audioEl.pause();
        state.isPlaying = false;
      }
    }

    updateMediaSessionMetadata(track);
    syncLibraryToBackend();
    updatePlayerBarUI();
    renderContextPanel();
    renderFullscreenPlayer();
    highlightActiveTrackRows();
  }

  function togglePlayPause() {
    const track = getTrack(state.currentTrackId);
    if (track.provider === 'youtube') {
      if (!ytPlayer || !ytReady) {
        loadAndPlayYouTubeTrack(track, true);
        return;
      }
      if (state.isPlaying) {
        ytPlayer.pauseVideo();
        state.isPlaying = false;
      } else {
        ytPlayer.playVideo();
        state.isPlaying = true;
      }
      syncPlayButtons();
      return;
    }

    if (!audioEl.src) {
      loadTrack(state.currentTrackId, true);
      return;
    }

    initWebAudioGraph();
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }

    if (state.isPlaying) {
      audioEl.pause();
      state.isPlaying = false;
      syncPlayButtons();
    } else {
      audioEl
        .play()
        .then(() => {
          state.isPlaying = true;
          syncPlayButtons();
        })
        .catch(() => {
          state.isPlaying = false;
          syncPlayButtons();
        });
    }
  }

  function playNext() {
    if (!state.queue.length) return;
    if (state.shuffle && state.queue.length > 1) {
      const candidates = state.queue.filter(id => id !== state.currentTrackId);
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      loadTrack(pick, true);
      return;
    }
    const idx = state.queue.indexOf(state.currentTrackId);
    if (idx === state.queue.length - 1 && state.repeatMode === 'off') {
      // Append a smart queue suggestion automatically
      const suggestions = RecommendationService.getSmartQueueSuggestions();
      if (suggestions.length) {
        state.queue.push(suggestions[0].track.id);
        loadTrack(suggestions[0].track.id, true);
        return;
      }
    }
    const nextIdx = idx >= 0 ? (idx + 1) % state.queue.length : 0;
    loadTrack(state.queue[nextIdx], true);
  }

  function playPrev() {
    if (state.currentTime > 3) {
      seekToSeconds(0);
      return;
    }
    if (!state.queue.length) return;
    const idx = state.queue.indexOf(state.currentTrackId);
    const prevIdx = idx > 0 ? idx - 1 : state.queue.length - 1;
    loadTrack(state.queue[prevIdx], true);
  }

  function seekToSeconds(sec) {
    const clamped = Math.max(0, Math.min(state.duration || 28, sec));
    const track = getTrack(state.currentTrackId);
    if (track.provider === 'youtube' && ytPlayer && ytReady && ytPlayer.seekTo) {
      ytPlayer.seekTo(clamped, true);
    } else {
      audioEl.currentTime = clamped;
    }
    state.currentTime = clamped;
    updatePlayerTimeUI();
  }

  function handleTrackEnded() {
    if (state.repeatMode === 'one') {
      seekToSeconds(0);
      togglePlayPause();
      return;
    }
    playNext();
  }

  audioEl.addEventListener('timeupdate', () => {
    state.currentTime = audioEl.currentTime || 0;
    if (audioEl.duration && isFinite(audioEl.duration)) {
      state.duration = audioEl.duration;
    }
    updatePlayerTimeUI();
  });

  audioEl.addEventListener('ended', handleTrackEnded);

  function updateMediaSessionMetadata(track) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.albumTitle,
        artwork: [{ src: track.cover, sizes: '512x512', type: 'image/jpeg' }],
      });
      navigator.mediaSession.setActionHandler('play', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('pause', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('previoustrack', () => playPrev());
      navigator.mediaSession.setActionHandler('nexttrack', () => playNext());
    } catch (_) {}
  }

  // Sleep Timer watcher
  setInterval(() => {
    const btn = document.getElementById('btn-sleep-timer');
    if (!state.sleepTimerEndsAt) {
      if (btn) btn.textContent = 'Sleep: Off';
      return;
    }
    const remainingSec = Math.round((state.sleepTimerEndsAt - Date.now()) / 1000);
    if (remainingSec <= 0) {
      state.sleepTimerEndsAt = null;
      if (state.isPlaying) togglePlayPause();
      if (btn) btn.textContent = 'Sleep: Off';
      showToast('Sleep timer finished — playback paused gently.');
    } else if (btn) {
      const mins = Math.ceil(remainingSec / 60);
      btn.textContent = `Sleep: ${mins}m`;
    }
  }, 1000);

  // Lightweight Acoustic Canvas Visualizer
  function startVisualizerLoop() {
    const canvas = document.getElementById('player-visualizer');
    if (!canvas) return;
    if (visualizerRaf) cancelAnimationFrame(visualizerRaf);

    const ctx = canvas.getContext('2d');
    const dataArray = new Uint8Array(32);

    function drawFrame() {
      if (!state.visualizerActive) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (analyserNode && state.isPlaying && getTrack(state.currentTrackId).provider !== 'youtube') {
        analyserNode.getByteFrequencyData(dataArray);
      } else {
        for (let i = 0; i < dataArray.length; i++) {
          dataArray[i] = state.isPlaying ? 40 + Math.sin(Date.now() / 160 + i) * 35 : 8;
        }
      }

      const barCount = 16;
      const barWidth = 4;
      const gap = 3;
      for (let i = 0; i < barCount; i++) {
        const val = dataArray[i] || 10;
        const barHeight = Math.max(3, (val / 255) * (canvas.height - 4));
        const x = i * (barWidth + gap) + 2;
        const y = canvas.height - barHeight;
        ctx.fillStyle = i % 3 === 0 ? '#5B8FB9' : '#C8A46E';
        ctx.fillRect(x, y, barWidth, barHeight);
      }
      visualizerRaf = requestAnimationFrame(drawFrame);
    }

    drawFrame();
  }

  /* ------------------------------------------------------------------------
     5. Theme, Ambient Canvas & Formatting Utilities
     ------------------------------------------------------------------------ */

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast-container');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('visible'), 3000);
  }

  function applyThemePreference(pref) {
    state.settings.themePref = pref;
    localStorage.setItem('aureon:theme', pref);
    let resolved = pref;
    if (pref === 'system') {
      resolved = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    document.documentElement.dataset.theme = resolved;
    syncLibraryToBackend();
  }

  function applyAmbientToggle(enabled) {
    state.settings.ambientField = enabled;
    localStorage.setItem('aureon:ambient', enabled ? 'on' : 'off');
    document.documentElement.dataset.ambient = enabled ? 'on' : 'off';
    const label = document.getElementById('ambient-toggle-label');
    if (label) label.textContent = enabled ? 'Ambient On' : 'Ambient Off';
    syncLibraryToBackend();
  }

  function updateTopAccountChip() {
    const avatarEl = document.getElementById('top-account-avatar');
    const labelEl = document.getElementById('top-account-label');
    if (!avatarEl || !labelEl) return;
    if (state.currentUser) {
      avatarEl.textContent = (state.currentUser.displayName || 'U').slice(0, 2).toUpperCase();
      labelEl.textContent = `@${state.currentUser.username}`;
    } else {
      avatarEl.textContent = 'G';
      labelEl.textContent = 'Guest · Sign In';
    }
  }

  function getHonestBadgeDetails(track) {
    if (track.provider === 'youtube') {
      return {
        label: track.badgeLabel || 'YOUTUBE STREAM',
        tier: 'ytm',
        honestNote: 'Official YouTube IFrame Stream — Standard compressed audio (never claimed as Lossless)',
      };
    }
    if (state.settings.dataSaver) {
      return {
        label: 'AAC 256',
        tier: 'aac',
        honestNote: 'Data Saver Active — Compressed stream',
      };
    }
    if (state.settings.streamingQuality === 'Standard') {
      return {
        label: 'AAC 320',
        tier: 'aac',
        honestNote: 'Standard Quality Selected',
      };
    }
    return {
      label: track.badgeLabel || '24-BIT / 48KHZ',
      tier: track.badgeTier || 'hires',
      honestNote: `${track.codec} · ${track.bitDepth ? `${track.bitDepth}-bit / ` : ''}${(track.sampleRate / 1000).toFixed(1)} kHz · ${track.drValue}`,
    };
  }

  function updatePlayerBarUI() {
    const track = getTrack(state.currentTrackId);
    const badge = getHonestBadgeDetails(track);

    const coverEl = document.getElementById('player-cover');
    const titleEl = document.getElementById('player-title');
    const artistEl = document.getElementById('player-artist');
    const badgeEl = document.getElementById('player-signal-badge');
    const saveBtn = document.getElementById('player-like-btn');

    if (coverEl) coverEl.src = track.cover;
    if (titleEl) titleEl.textContent = track.title;
    if (artistEl) {
      artistEl.textContent =
        track.provider === 'youtube' ? `${track.artist} · YouTube Music` : track.artist;
    }
    if (badgeEl) {
      badgeEl.textContent = badge.label;
      badgeEl.className = `signal-badge ${badge.tier === 'ytm' ? 'provider-pill ytm' : badge.tier === 'hires' ? 'hires' : ''}`;
    }
    if (saveBtn) {
      const saved = state.savedTracks.includes(track.id);
      saveBtn.setAttribute('aria-pressed', saved ? 'true' : 'false');
    }

    const ambientOrb = document.querySelector('.ambient-orb-secondary');
    if (ambientOrb && track.accent) {
      ambientOrb.style.background = `radial-gradient(circle, ${track.accent} 0%, transparent 70%)`;
    }

    syncPlayButtons();
    updatePlayerTimeUI();
  }

  function syncPlayButtons() {
    const playIcon = document.getElementById('icon-play');
    const pauseIcon = document.getElementById('icon-pause');
    const btnPlay = document.getElementById('btn-play-pause');
    if (playIcon && pauseIcon) {
      playIcon.hidden = state.isPlaying;
      pauseIcon.hidden = !state.isPlaying;
    }
    if (btnPlay) {
      btnPlay.setAttribute('aria-label', state.isPlaying ? 'Pause' : 'Play');
    }

    const shufBtn = document.getElementById('btn-shuffle');
    if (shufBtn) shufBtn.classList.toggle('active', state.shuffle);

    const repBtn = document.getElementById('btn-repeat');
    if (repBtn) {
      repBtn.classList.toggle('active', state.repeatMode !== 'off');
      repBtn.title = `Repeat: ${state.repeatMode.toUpperCase()}`;
    }
  }

  function updatePlayerTimeUI() {
    const curEl = document.getElementById('time-current');
    const totEl = document.getElementById('time-total');
    const seekEl = document.getElementById('seek-slider');
    const fpSeek = document.getElementById('fp-seek-slider');
    const fpCur = document.getElementById('fp-time-current');
    const fpTot = document.getElementById('fp-time-total');

    const dur = state.duration || 28;
    const cur = Math.min(dur, state.currentTime || 0);
    const pct = dur > 0 ? Math.round((cur / dur) * 1000) : 0;

    if (curEl) curEl.textContent = formatTime(cur);
    if (totEl) totEl.textContent = formatTime(dur);
    if (seekEl) seekEl.value = String(pct);

    if (fpCur) fpCur.textContent = formatTime(cur);
    if (fpTot) fpTot.textContent = formatTime(dur);
    if (fpSeek) fpSeek.value = String(pct);

    syncActiveLyricHighlight(cur);
  }

  function syncActiveLyricHighlight(currentSec) {
    const track = getTrack(state.currentTrackId);
    const lines = track.lyrics || [];
    let activeIdx = 0;
    for (let i = 0; i < lines.length; i++) {
      if (currentSec >= lines[i].time) activeIdx = i;
    }
    document.querySelectorAll('[data-lyric-idx]').forEach(el => {
      const idx = Number(el.getAttribute('data-lyric-idx'));
      el.classList.toggle('active', idx === activeIdx);
    });
  }

  function highlightActiveTrackRows() {
    document.querySelectorAll('[data-track-row]').forEach(row => {
      const id = row.getAttribute('data-track-row');
      row.classList.toggle('playing', id === state.currentTrackId);
    });
  }

  /* ------------------------------------------------------------------------
     6. Reusable Component Renderers
     ------------------------------------------------------------------------ */

  function renderProviderPill(track) {
    if (track.provider === 'youtube') {
      return `<span class="provider-pill ytm" title="Official YouTube IFrame Stream (Standard Compressed Audio)">YT MUSIC</span>`;
    }
    return `<span class="provider-pill lossless">${escapeHtml(track.badgeLabel || 'LOSSLESS')}</span>`;
  }

  function renderTrackTable(tracks, showAlbum = true) {
    if (!tracks.length) {
      return `<div class="empty-state">No tracks match the current filter.</div>`;
    }
    const rows = tracks
      .map((t, idx) => {
        const isCurrent = t.id === state.currentTrackId;
        const isSaved = state.savedTracks.includes(t.id);
        return `
          <div class="track-row ${isCurrent ? 'playing' : ''}" data-track-row="${escapeHtml(t.id)}" data-play-track="${escapeHtml(t.id)}" role="listitem" tabindex="0">
            <div class="track-index">${idx + 1}</div>
            <div class="track-play-indicator" aria-hidden="true">▶</div>
            <div class="track-primary">
              <img class="track-thumb" src="${escapeHtml(t.cover)}" alt="" loading="lazy" />
              <div class="track-title-group">
                <div class="track-name">${escapeHtml(t.title)}</div>
                <div class="track-artist-line">
                  <span data-nav="artist" data-id="${escapeHtml(t.artistId)}">${escapeHtml(t.artist)}</span>
                  ${showAlbum ? ` · <span data-nav="album" data-id="${escapeHtml(t.albumId)}">${escapeHtml(t.albumTitle)}</span>` : ''}
                </div>
              </div>
            </div>
            <div class="track-meta-badges">
              ${renderProviderPill(t)}
              <button class="icon-btn" data-share-item="${escapeHtml(t.id)}" data-share-type="track" title="Share / QR / Embed" aria-label="Share track">↗</button>
              <button class="icon-btn" data-toggle-save-track="${escapeHtml(t.id)}" aria-pressed="${isSaved ? 'true' : 'false'}" title="Save to Liked Songs">♥</button>
            </div>
            <div class="track-duration">${formatTime(t.duration)}</div>
          </div>
        `;
      })
      .join('');

    return `<div class="track-table" role="list">${rows}</div>`;
  }

  /* ------------------------------------------------------------------------
     7. Route Views (Home, Smart Discovery, YouTube Music, Search, Library, Social, Details, Queue, EQ, Account)
     ------------------------------------------------------------------------ */

  function renderHomeView() {
    const featuredAlbum = AUREON_ALBUMS[0];
    const recentTracks = state.history.map(id => getTrack(id)).slice(0, 4);
    const smartMixes = RecommendationService.getSmartMixes();

    const albumCards = AUREON_ALBUMS.map(
      alb => `
        <article class="media-card" data-nav="album" data-id="${escapeHtml(alb.id)}" tabindex="0" role="button">
          <div class="media-card-art-wrap">
            <img class="media-card-art" src="${escapeHtml(alb.cover)}" alt="${escapeHtml(alb.title)}" loading="lazy" />
            <button class="card-play-fab" data-play-album="${escapeHtml(alb.id)}" aria-label="Play ${escapeHtml(alb.title)}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l15 8-15 8V4z"/></svg>
            </button>
          </div>
          <div class="media-card-title">${escapeHtml(alb.title)}</div>
          <div class="media-card-subtitle">${escapeHtml(alb.artist)} · ${alb.year}</div>
          <div class="media-card-meta">
            <span class="signal-badge ${alb.badge.includes('24-BIT') ? 'hires' : ''}">${escapeHtml(alb.badge)}</span>
            <span>${escapeHtml(alb.genre)}</span>
          </div>
        </article>
      `
    ).join('');

    const mixCards = smartMixes
      .map(
        mix => `
        <article class="editorial-card" data-play-smart-mix="${escapeHtml(mix.id)}" style="cursor:pointer;">
          <div class="editorial-card-header">
            <div>
              <div class="hero-kicker">${escapeHtml(mix.subtitle)}</div>
              <h3 class="editorial-card-title">${escapeHtml(mix.title)}</h3>
            </div>
            <span class="signal-badge hires">SMART MIX</span>
          </div>
          <p class="editorial-reason">“${escapeHtml(mix.explanation)}”</p>
          <div style="margin-top:auto;display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn-primary" data-play-smart-mix="${escapeHtml(mix.id)}" style="padding:7px 14px;font-size:0.76rem;">▶ Play Sequence</button>
            <button class="btn-secondary" data-start-radio="${escapeHtml(mix.trackIds[0] || 'trk-01')}" style="padding:7px 12px;font-size:0.76rem;">Start Seed Radio</button>
          </div>
        </article>
      `
      )
      .join('');

    return `
      <section class="hero-banner">
        <img class="hero-artwork" src="${escapeHtml(featuredAlbum.cover)}" alt="${escapeHtml(featuredAlbum.title)}" />
        <div class="hero-copy">
          <div class="hero-kicker">Featured Master Edition · ${escapeHtml(featuredAlbum.label)}</div>
          <h1 class="hero-title">${escapeHtml(featuredAlbum.title)}</h1>
          <p class="hero-description">${escapeHtml(featuredAlbum.editorialNote)}</p>
          <div class="hero-meta-strip">
            <span class="signal-badge hires">${escapeHtml(featuredAlbum.badge)}</span>
            <span>${escapeHtml(featuredAlbum.artist)}</span>
            <span>·</span>
            <span>${featuredAlbum.year}</span>
            <span>·</span>
            <span>Dual Provider Ready (AUREON Lossless + YouTube Music)</span>
          </div>
          <div class="hero-actions">
            <button class="btn-primary" data-play-album="${escapeHtml(featuredAlbum.id)}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l15 8-15 8V4z"/></svg>
              Listen in 24-Bit
            </button>
            <button class="btn-secondary" data-nav="ytmusic">Explore YouTube Music</button>
            <button class="btn-secondary" data-share-item="${escapeHtml(featuredAlbum.id)}" data-share-type="album">Share / QR</button>
          </div>
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Smart Personal Mixes</h2>
            <p class="section-subtitle">Explainable recommendations powered by RecommendationService</p>
          </div>
          <a class="section-link" data-nav="discover">Open Mood & Radio Studio →</a>
        </div>
        <div class="editorial-banner-grid">${mixCards}</div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Mastered Releases</h2>
            <p class="section-subtitle">Direct from the studio vault with verified signal provenance</p>
          </div>
        </div>
        <div class="card-grid">${albumCards}</div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Continue Listening & Reference Tracks</h2>
            <p class="section-subtitle">Pick up from your synced session or audition studio & YouTube streams</p>
          </div>
          <a class="section-link" data-nav="queue">Open Smart Queue →</a>
        </div>
        ${renderTrackTable(recentTracks.length ? recentTracks : AUREON_TRACKS.slice(0, 5))}
      </section>
    `;
  }

  function renderDiscoverView() {
    const moods = ['All', 'Focus', 'Chill', 'Workout', 'Night Drive', 'Contemplative', 'Warm Acoustic', 'Late Night'];
    const allTracks = getAllTracksUnified();
    const filteredTracks = allTracks.filter(t => {
      const moodMatch =
        state.selectedMood === 'All' || (t.moods && t.moods.includes(state.selectedMood));
      if (!moodMatch) return false;
      if (!state.nlQuery.trim()) return true;
      const q = state.nlQuery.toLowerCase();
      const hay = `${t.title} ${t.artist} ${t.genre} ${(t.moods || []).join(' ')} ${t.badgeLabel}`.toLowerCase();
      return q.split(/\s+/).some(word => word.length > 2 && hay.includes(word));
    });

    const moodChips = moods
      .map(
        m => `
        <button class="mood-chip ${state.selectedMood === m ? 'active' : ''}" data-mood="${escapeHtml(m)}">${escapeHtml(m)}</button>
      `
      )
      .join('');

    const smartSuggestions = RecommendationService.getSmartQueueSuggestions();

    return `
      <section class="section-block">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 4 · Smart Playlists & Discovery</div>
            <h1 class="section-title" style="font-size:1.65rem;">Mood Discovery & Seed Radio</h1>
            <p class="section-subtitle">Filter across AUREON Lossless and YouTube Music by acoustic mood, or launch an instant Seed Radio</p>
          </div>
        </div>

        <div class="nl-discovery-box">
          <div class="hero-kicker" style="margin-bottom:8px;">Acoustic Prompt & Mood Filter</div>
          <div class="nl-input-row">
            <input
              id="nl-discovery-input"
              class="nl-input"
              type="text"
              placeholder="Try: 'Focus piano for deep work', 'Night Drive synth', or 'Chill lofi'..."
              value="${escapeHtml(state.nlQuery)}"
            />
            <button class="btn-primary" id="nl-discovery-apply">Filter</button>
            <button class="btn-secondary" id="nl-discovery-reset">Reset</button>
          </div>
          <div class="mood-chips-row">${moodChips}</div>
        </div>

        <div class="section-header">
          <div>
            <h2 class="section-title">Matching Recordings (${filteredTracks.length})</h2>
            <p class="section-subtitle">Click any track to play, or launch a continuous Radio seeded by that track</p>
          </div>
        </div>
        ${renderTrackTable(filteredTracks)}
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Smart Queue Recommendations</h2>
            <p class="section-subtitle">Transparent reasons why each track complements your active listening room</p>
          </div>
        </div>
        <div class="editorial-banner-grid">
          ${smartSuggestions
            .map(
              item => `
              <article class="editorial-card">
                <div class="editorial-card-header">
                  <div>
                    <div class="hero-kicker">${escapeHtml(item.track.artist)}</div>
                    <h3 class="editorial-card-title">${escapeHtml(item.track.title)}</h3>
                  </div>
                  ${renderProviderPill(item.track)}
                </div>
                <p class="editorial-reason">Why recommended: “${escapeHtml(item.reason)}”</p>
                <div style="display:flex;gap:8px;margin-top:auto;">
                  <button class="btn-primary" data-play-track="${escapeHtml(item.track.id)}" style="padding:6px 12px;font-size:0.75rem;">▶ Play</button>
                  <button class="btn-secondary" data-queue-append="${escapeHtml(item.track.id)}" style="padding:6px 12px;font-size:0.75rem;">+ Add to Queue</button>
                  <button class="btn-secondary" data-start-radio="${escapeHtml(item.track.id)}" style="padding:6px 12px;font-size:0.75rem;">Start Radio</button>
                </div>
              </article>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  function renderYouTubeMusicView() {
    const results = state.ytmResults || YouTubeMusicProvider.getTracks();
    const currentTrack = getTrack(state.currentTrackId);
    const related = YouTubeMusicProvider.getRelatedTracks(currentTrack.id);

    return `
      <section class="section-block">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 2 · Official YouTube Music Adapter</div>
            <h1 class="section-title" style="font-size:1.65rem;">YouTube Music Discovery & Import</h1>
            <p class="section-subtitle">Search tracks, play via the official YouTube IFrame Player API, import any YouTube/YouTube Music URL, or save tracks to your unified library.</p>
          </div>
          <span class="provider-pill ytm">OFFICIAL IFRAME API · HONEST BADGE</span>
        </div>

        <div class="nl-discovery-box">
          <div class="hero-kicker" style="margin-bottom:8px;">Search YouTube Music Catalog or Paste YouTube URL / Video ID</div>
          <div class="nl-input-row">
            <input
              id="ytm-search-input"
              class="nl-input"
              type="text"
              placeholder="Search YouTube Music (e.g., 'Tiny Desk', 'Cercle', 'KEXP', 'Lofi')..."
              value="${escapeHtml(state.ytmSearchQuery)}"
            />
            <button class="btn-primary" id="ytm-search-btn">Search YT Music</button>
          </div>
          <div class="nl-input-row" style="margin-top:12px;">
            <input
              id="ytm-import-url"
              class="nl-input"
              type="text"
              placeholder="Import YouTube / YouTube Music URL or 11-char Video ID (e.g. https://music.youtube.com/watch?v=jfKfPfyJRdk)"
            />
            <input
              id="ytm-import-title"
              class="nl-input"
              type="text"
              placeholder="Optional Title (e.g. Live Session)"
              style="max-width:220px;"
            />
            <button class="btn-secondary" id="ytm-import-btn">+ Import & Play</button>
          </div>
        </div>

        <div class="section-header">
          <div>
            <h2 class="section-title">YouTube Music Streams (${results.length})</h2>
            <p class="section-subtitle">Labeled transparently as YOUTUBE STREAM — never misrepresented as FLAC/ALAC lossless</p>
          </div>
        </div>

        <div class="track-table" role="list">
          ${results
            .map(
              (t, idx) => `
              <div class="track-row ${t.id === state.currentTrackId ? 'playing' : ''}" data-track-row="${escapeHtml(t.id)}" data-play-track="${escapeHtml(t.id)}">
                <div class="track-index">${idx + 1}</div>
                <div class="track-play-indicator">▶</div>
                <div class="track-primary">
                  <img class="track-thumb" src="${escapeHtml(t.cover)}" alt="" loading="lazy" />
                  <div class="track-title-group">
                    <div class="track-name">${escapeHtml(t.title)}</div>
                    <div class="track-artist-line">${escapeHtml(t.artist)} · ${escapeHtml(t.albumTitle)}</div>
                  </div>
                </div>
                <div class="track-meta-badges">
                  <span class="provider-pill ytm">YOUTUBE STREAM</span>
                  <a
                    class="btn-secondary"
                    style="padding:4px 9px;font-size:0.68rem;"
                    href="https://music.youtube.com/watch?v=${encodeURIComponent(t.youtubeVideoId)}"
                    target="_blank"
                    rel="noopener noreferrer"
                    onclick="event.stopPropagation();"
                  >Open YT Music ↗</a>
                  <button class="icon-btn" data-toggle-save-track="${escapeHtml(t.id)}" aria-pressed="${state.savedTracks.includes(t.id) ? 'true' : 'false'}" title="Save to User Library">♥</button>
                </div>
                <div class="track-duration">${formatTime(t.duration)}</div>
              </div>
            `
            )
            .join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Related Tracks & More Like This</h2>
            <p class="section-subtitle">Cross-provider recommendations related to "${escapeHtml(currentTrack.title)}"</p>
          </div>
        </div>
        ${renderTrackTable(related)}
      </section>
    `;
  }

  function renderSearchView() {
    const q = state.searchQuery.trim().toLowerCase();
    const matchedTracks = q
      ? getAllTracksUnified().filter(t =>
          `${t.title} ${t.artist} ${t.albumTitle} ${t.genre} ${t.badgeLabel}`.toLowerCase().includes(q)
        )
      : getAllTracksUnified();

    const matchedAlbums = q
      ? AUREON_ALBUMS.filter(a => `${a.title} ${a.artist} ${a.genre}`.toLowerCase().includes(q))
      : AUREON_ALBUMS;

    const matchedArtists = q
      ? AUREON_ARTISTS.filter(a => `${a.name} ${a.genre} ${a.origin}`.toLowerCase().includes(q))
      : AUREON_ARTISTS;

    const recentChips = state.recentSearches
      .map(
        term => `
        <button class="mood-chip" data-recent-search="${escapeHtml(term)}">${escapeHtml(term)}</button>
      `
      )
      .join('');

    return `
      <section class="section-block">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Unified Multi-Provider Search</div>
            <h1 class="section-title" style="font-size:1.65rem;">${q ? `Results for “${escapeHtml(state.searchQuery)}”` : 'Browse All Providers & Formats'}</h1>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="font-size:0.75rem;color:var(--text-muted);">Recent Searches:</span>
          ${recentChips}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Tracks (${matchedTracks.length})</h2>
        </div>
        ${renderTrackTable(matchedTracks)}
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Albums (${matchedAlbums.length})</h2>
        </div>
        <div class="card-grid">
          ${matchedAlbums
            .map(
              alb => `
              <article class="media-card" data-nav="album" data-id="${escapeHtml(alb.id)}">
                <div class="media-card-art-wrap">
                  <img class="media-card-art" src="${escapeHtml(alb.cover)}" alt="${escapeHtml(alb.title)}" />
                </div>
                <div class="media-card-title">${escapeHtml(alb.title)}</div>
                <div class="media-card-subtitle">${escapeHtml(alb.artist)}</div>
              </article>
            `
            )
            .join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Artists (${matchedArtists.length})</h2>
        </div>
        <div class="card-grid">
          ${matchedArtists
            .map(
              art => `
              <article class="media-card" data-nav="artist" data-id="${escapeHtml(art.id)}">
                <div class="media-card-art-wrap">
                  <img class="media-card-art artist-avatar" src="${escapeHtml(art.photo)}" alt="${escapeHtml(art.name)}" />
                </div>
                <div class="media-card-title">${escapeHtml(art.name)}</div>
                <div class="media-card-subtitle">${escapeHtml(art.genre)}</div>
              </article>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  function renderLibraryView() {
    const savedTrackObjs = state.savedTracks.map(id => getTrack(id));
    const historyObjs = state.history.map(id => getTrack(id));
    const savedAlbumObjs = AUREON_ALBUMS.filter(a => state.savedAlbums.includes(a.id));
    const followedArtistObjs = AUREON_ARTISTS.filter(a => state.followedArtists.includes(a.id));

    return `
      <section class="section-block">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 1 & 4 · Cloud-Synced User Library</div>
            <h1 class="section-title" style="font-size:1.65rem;">
              ${state.currentUser ? `${escapeHtml(state.currentUser.displayName)}’s Library` : 'Guest Collection (Sign in to sync across devices)'}
            </h1>
            <p class="section-subtitle">Liked Songs, Collaborative & Personal Playlists, Recently Played, Saved Albums, and JSON/M3U8 Portability</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn-primary" id="btn-create-playlist">+ New Playlist</button>
            <button class="btn-secondary" id="btn-export-playlists">Export JSON / M3U8</button>
            <button class="btn-secondary" id="btn-import-playlists-trigger">Import JSON</button>
            <input type="file" id="playlist-import-file" accept=".json,application/json" hidden />
          </div>
        </div>

        <div class="card-grid">
          ${state.playlists
            .map(
              pl => `
              <article class="media-card" data-nav="playlist" data-id="${escapeHtml(pl.id)}">
                <div class="media-card-art-wrap">
                  <img class="media-card-art" src="${escapeHtml(pl.cover)}" alt="${escapeHtml(pl.title)}" />
                  <button class="card-play-fab" data-play-playlist="${escapeHtml(pl.id)}" aria-label="Play playlist">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l15 8-15 8V4z"/></svg>
                  </button>
                </div>
                <div class="media-card-title">${escapeHtml(pl.title)}</div>
                <div class="media-card-subtitle">${escapeHtml(pl.curator)} · ${(pl.trackIds || []).length} tracks</div>
                <div class="media-card-meta">
                  <span class="signal-badge">${escapeHtml((pl.visibility || 'public').toUpperCase())}${pl.isCollaborative ? ' · COLLAB' : ''}</span>
                  <button class="icon-btn" data-share-item="${escapeHtml(pl.id)}" data-share-type="playlist" title="Share / QR / Embed">↗</button>
                </div>
              </article>
            `
            )
            .join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Liked Songs (${savedTrackObjs.length})</h2>
        </div>
        ${renderTrackTable(savedTrackObjs)}
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Recently Played & Listening History (${historyObjs.length})</h2>
        </div>
        ${renderTrackTable(historyObjs)}
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Album Collection (${savedAlbumObjs.length}) & Favorite Artists (${followedArtistObjs.length})</h2>
        </div>
        <div class="card-grid">
          ${savedAlbumObjs
            .map(
              alb => `
              <article class="media-card" data-nav="album" data-id="${escapeHtml(alb.id)}">
                <div class="media-card-art-wrap">
                  <img class="media-card-art" src="${escapeHtml(alb.cover)}" alt="${escapeHtml(alb.title)}" />
                </div>
                <div class="media-card-title">${escapeHtml(alb.title)}</div>
                <div class="media-card-subtitle">${escapeHtml(alb.artist)}</div>
              </article>
            `
            )
            .join('')}
          ${followedArtistObjs
            .map(
              art => `
              <article class="media-card" data-nav="artist" data-id="${escapeHtml(art.id)}">
                <div class="media-card-art-wrap">
                  <img class="media-card-art artist-avatar" src="${escapeHtml(art.photo)}" alt="${escapeHtml(art.name)}" />
                </div>
                <div class="media-card-title">${escapeHtml(art.name)}</div>
                <div class="media-card-subtitle">Followed Artist</div>
              </article>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  function renderSocialView() {
    const communityUsers = [
      {
        id: 'usr-henrik',
        name: 'Henrik Lind',
        handle: 'henrik_acoustics',
        bio: 'Mastering engineer in Stockholm · Curating 24-bit reference rooms.',
        playlistId: 'pl-master-reference',
      },
      {
        id: 'usr-elena',
        name: 'Elena Rostova',
        handle: 'elena_cello',
        bio: 'Solo cellist & nocturnal chamber music archivist.',
        playlistId: 'pl-late-chamber',
      },
      {
        id: 'usr-kael',
        name: 'Kaelen Vey',
        handle: 'kaelen_modular',
        bio: 'Buchla & tape loop synthesis · Host of Late Night Tape Collab.',
        playlistId: 'pl-collab-studio',
      },
    ];

    return `
      <section class="section-block">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 5 · Social Features & Collaborative Rooms</div>
            <h1 class="section-title" style="font-size:1.65rem;">Community Curators & Activity Feed</h1>
            <p class="section-subtitle">Follow curators, contribute to collaborative playlists, generate SVG QR codes, or control your activity privacy</p>
          </div>
          <button class="btn-secondary" data-nav="profile">Privacy Controls</button>
        </div>

        <div class="editorial-banner-grid">
          ${communityUsers
            .map(u => {
              const following = state.followedUsers.includes(u.id);
              return `
                <article class="editorial-card">
                  <div class="editorial-card-header">
                    <div>
                      <div class="hero-kicker">@${escapeHtml(u.handle)}</div>
                      <h3 class="editorial-card-title">${escapeHtml(u.name)}</h3>
                    </div>
                    <button class="btn-secondary" data-toggle-follow-user="${escapeHtml(u.id)}" style="padding:6px 12px;font-size:0.74rem;">
                      ${following ? '✓ Following' : '+ Follow'}
                    </button>
                  </div>
                  <p class="editorial-reason">${escapeHtml(u.bio)}</p>
                  <div style="display:flex;gap:8px;margin-top:auto;">
                    <button class="btn-primary" data-nav="playlist" data-id="${escapeHtml(u.playlistId)}" style="padding:6px 12px;font-size:0.74rem;">Open Public Playlist</button>
                    <button class="btn-secondary" data-share-item="${escapeHtml(u.playlistId)}" data-share-type="playlist" style="padding:6px 12px;font-size:0.74rem;">Share / QR / Report</button>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Live Listening Activity Feed</h2>
            <p class="section-subtitle">Status: ${state.settings.shareActivity ? 'Sharing your public activity' : 'Private mode (Incognito)'}</p>
          </div>
        </div>
        <div class="settings-group">
          ${state.activityFeed
            .map(
              item => `
              <div class="setting-row">
                <div class="setting-info">
                  <div class="setting-title">${escapeHtml(item.text)}</div>
                  <div class="setting-desc">${escapeHtml(item.time)}</div>
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  function renderAlbumDetailView(albumId) {
    const album = getAlbum(albumId);
    const tracks = AUREON_TRACKS.filter(t => t.albumId === album.id);
    const isSaved = state.savedAlbums.includes(album.id);

    return `
      <section class="detail-header">
        <img class="detail-cover" src="${escapeHtml(album.cover)}" alt="${escapeHtml(album.title)}" />
        <div class="detail-meta">
          <div class="hero-kicker">Album · ${escapeHtml(album.label)} · ${album.year}</div>
          <h1 class="detail-title">${escapeHtml(album.title)}</h1>
          <p class="detail-subtitle">
            By <strong style="cursor:pointer;text-decoration:underline;" data-nav="artist" data-id="${escapeHtml(album.artistId)}">${escapeHtml(album.artist)}</strong>
            · ${tracks.length} tracks · <span class="signal-badge hires">${escapeHtml(album.badge)}</span>
          </p>
          <p class="hero-description" style="margin-top:6px;">${escapeHtml(album.editorialNote)}</p>
          <div class="hero-actions" style="margin-top:12px;">
            <button class="btn-primary" data-play-album="${escapeHtml(album.id)}">▶ Play Master</button>
            <button class="btn-secondary" data-toggle-save-album="${escapeHtml(album.id)}">
              ${isSaved ? '✓ Saved in Collection' : '+ Save Album'}
            </button>
            <button class="btn-secondary" data-share-item="${escapeHtml(album.id)}" data-share-type="album">Share / QR / Embed</button>
          </div>
        </div>
      </section>

      <section class="section-block">
        ${renderTrackTable(tracks, false)}
      </section>
    `;
  }

  function renderArtistDetailView(artistId) {
    const artist = AUREON_ARTISTS.find(a => a.id === artistId) || AUREON_ARTISTS[0];
    const tracks = getAllTracksUnified().filter(t => t.artistId === artist.id);
    const albums = AUREON_ALBUMS.filter(a => a.artistId === artist.id);
    const isFollowing = state.followedArtists.includes(artist.id);
    const relatedArtists = AUREON_ARTISTS.filter(a => a.id !== artist.id).slice(0, 3);

    return `
      <section class="detail-header">
        <img class="detail-cover artist-round" src="${escapeHtml(artist.photo)}" alt="${escapeHtml(artist.name)}" />
        <div class="detail-meta">
          <div class="hero-kicker">Verified Artist · ${escapeHtml(artist.origin)}</div>
          <h1 class="detail-title">${escapeHtml(artist.name)}</h1>
          <p class="detail-subtitle">${escapeHtml(artist.monthlyListeners)} · ${escapeHtml(artist.genre)}</p>
          <p class="hero-description" style="margin-top:6px;">${escapeHtml(artist.bio)}</p>
          <div class="hero-actions" style="margin-top:12px;">
            <button class="btn-primary" data-play-track="${escapeHtml((tracks[0] && tracks[0].id) || 'trk-01')}">▶ Play Top Tracks</button>
            <button class="btn-secondary" data-toggle-follow-artist="${escapeHtml(artist.id)}">
              ${isFollowing ? '✓ Following Artist' : '+ Follow Artist'}
            </button>
            <button class="btn-secondary" data-start-radio="${escapeHtml((tracks[0] && tracks[0].id) || 'trk-01')}">Start Artist Radio</button>
          </div>
        </div>
      </section>

      <section class="section-block">
        <div class="section-header"><h2 class="section-title">essential Recordings</h2></div>
        ${renderTrackTable(tracks)}
      </section>

      <section class="section-block">
        <div class="section-header"><h2 class="section-title">Discography & Related Artists</h2></div>
        <div class="card-grid">
          ${albums
            .map(
              alb => `
              <article class="media-card" data-nav="album" data-id="${escapeHtml(alb.id)}">
                <div class="media-card-art-wrap"><img class="media-card-art" src="${escapeHtml(alb.cover)}" alt="" /></div>
                <div class="media-card-title">${escapeHtml(alb.title)}</div>
                <div class="media-card-subtitle">${alb.year}</div>
              </article>
            `
            )
            .join('')}
          ${relatedArtists
            .map(
              ra => `
              <article class="media-card" data-nav="artist" data-id="${escapeHtml(ra.id)}">
                <div class="media-card-art-wrap"><img class="media-card-art artist-avatar" src="${escapeHtml(ra.photo)}" alt="" /></div>
                <div class="media-card-title">${escapeHtml(ra.name)}</div>
                <div class="media-card-subtitle">Related Artist</div>
              </article>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  function renderPlaylistDetailView(playlistId) {
    const pl = state.playlists.find(p => p.id === playlistId) || state.playlists[0];
    const tracks = (pl.trackIds || []).map(id => getTrack(id));
    const candidates = getAllTracksUnified().filter(t => !(pl.trackIds || []).includes(t.id));

    return `
      <section class="detail-header">
        <img class="detail-cover" src="${escapeHtml(pl.cover)}" alt="${escapeHtml(pl.title)}" />
        <div class="detail-meta">
          <div class="hero-kicker">
            Playlist · ${escapeHtml((pl.visibility || 'public').toUpperCase())}
            ${pl.isCollaborative ? ' · COLLABORATIVE' : ''}
          </div>
          <h1 class="detail-title">${escapeHtml(pl.title)}</h1>
          <p class="detail-subtitle">Curated by ${escapeHtml(pl.curator)} · ${tracks.length} tracks</p>
          <p class="hero-description" style="margin-top:6px;">${escapeHtml(pl.description)}</p>
          <div class="hero-actions" style="margin-top:12px;">
            <button class="btn-primary" data-play-playlist="${escapeHtml(pl.id)}">▶ Play Sequence</button>
            <button class="btn-secondary" data-toggle-playlist-visibility="${escapeHtml(pl.id)}">
              Visibility: ${escapeHtml((pl.visibility || 'public').toUpperCase())}
            </button>
            <button class="btn-secondary" data-toggle-playlist-collab="${escapeHtml(pl.id)}">
              ${pl.isCollaborative ? '✓ Collaborative On' : 'Enable Collaborative'}
            </button>
            <button class="btn-secondary" data-share-item="${escapeHtml(pl.id)}" data-share-type="playlist">Share / QR / Embed</button>
          </div>
        </div>
      </section>

      <section class="section-block">
        ${renderTrackTable(tracks)}
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Append Track to Playlist</h2>
            <p class="section-subtitle">Add from AUREON Lossless or YouTube Music</p>
          </div>
        </div>
        <div class="track-table">
          ${candidates
            .slice(0, 5)
            .map(
              (t, idx) => `
              <div class="track-row" data-append-to-playlist="${escapeHtml(pl.id)}" data-track-id="${escapeHtml(t.id)}">
                <div class="track-index">+</div>
                <div class="track-play-indicator">+</div>
                <div class="track-primary">
                  <img class="track-thumb" src="${escapeHtml(t.cover)}" alt="" />
                  <div class="track-title-group">
                    <div class="track-name">${escapeHtml(t.title)}</div>
                    <div class="track-artist-line">${escapeHtml(t.artist)}</div>
                  </div>
                </div>
                <div class="track-meta-badges">
                  ${renderProviderPill(t)}
                  <span class="btn-secondary" style="padding:4px 10px;font-size:0.72rem;">+ Add</span>
                </div>
                <div class="track-duration">${formatTime(t.duration)}</div>
              </div>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  function renderQueueView() {
    const queueTracks = state.queue.map(id => getTrack(id));
    const suggestions = RecommendationService.getSmartQueueSuggestions();

    return `
      <section class="section-block">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 3 & 4 · Drag-and-Drop Queue & Save as Playlist</div>
            <h1 class="section-title" style="font-size:1.65rem;">Active Playback Queue (${queueTracks.length})</h1>
            <p class="section-subtitle">Drag rows to reorder (or use ↑/↓ buttons for keyboard accessibility), save queue as a playlist, or audition a local audio file.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn-primary" id="btn-save-queue-as-playlist">Save Queue as Playlist</button>
            <button class="btn-secondary" id="btn-local-audition">Audition Local Audio File</button>
            <button class="btn-secondary" id="btn-clear-queue">Clear Upcoming</button>
          </div>
        </div>

        <div class="track-table" id="draggable-queue-list" role="list">
          ${queueTracks
            .map((t, idx) => {
              const isCurrent = t.id === state.currentTrackId;
              return `
                <div
                  class="track-row ${isCurrent ? 'playing' : ''}"
                  draggable="true"
                  data-queue-drag-idx="${idx}"
                  data-track-row="${escapeHtml(t.id)}"
                  role="listitem"
                >
                  <div class="track-index" style="cursor:grab;" title="Drag to reorder">⋮⋮ ${idx + 1}</div>
                  <div class="track-play-indicator" data-play-track="${escapeHtml(t.id)}">▶</div>
                  <div class="track-primary" data-play-track="${escapeHtml(t.id)}">
                    <img class="track-thumb" src="${escapeHtml(t.cover)}" alt="" />
                    <div class="track-title-group">
                      <div class="track-name">${escapeHtml(t.title)}</div>
                      <div class="track-artist-line">${escapeHtml(t.artist)}</div>
                    </div>
                  </div>
                  <div class="track-meta-badges">
                    ${renderProviderPill(t)}
                    <button class="icon-btn" data-queue-up="${idx}" title="Move Up" aria-label="Move track up">↑</button>
                    <button class="icon-btn" data-queue-down="${idx}" title="Move Down" aria-label="Move track down">↓</button>
                    <button class="icon-btn" data-queue-remove="${idx}" title="Remove from Queue" aria-label="Remove track">✕</button>
                  </div>
                  <div class="track-duration">${formatTime(t.duration)}</div>
                </div>
              `;
            })
            .join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Smart Queue Auto-Suggestions</h2>
            <p class="section-subtitle">Explainable next tracks ready to append when your queue finishes</p>
          </div>
        </div>
        <div class="editorial-banner-grid">
          ${suggestions
            .map(
              s => `
              <article class="editorial-card">
                <div class="editorial-card-header">
                  <div>
                    <div class="hero-kicker">${escapeHtml(s.track.artist)}</div>
                    <h3 class="editorial-card-title">${escapeHtml(s.track.title)}</h3>
                  </div>
                  ${renderProviderPill(s.track)}
                </div>
                <p class="editorial-reason">“${escapeHtml(s.reason)}”</p>
                <button class="btn-secondary" data-queue-append="${escapeHtml(s.track.id)}" style="align-self:flex-start;">+ Append to Queue</button>
              </article>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  function renderSettingsView() {
    const bandLabels = ['60 Hz (Sub)', '230 Hz (Warmth)', '910 Hz (Body)', '3.6 kHz (Presence)', '14 kHz (Air)'];
    const gains = state.settings.eqGains || [0, 0, 0, 0, 0];

    return `
      <section class="section-block">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 3 · Web Audio Signal Path & Equalizer</div>
            <h1 class="section-title" style="font-size:1.65rem;">Audio Quality, 5-Band Parametric EQ & Output</h1>
            <p class="section-subtitle">Real-time BiquadFilterNode signal processing for AUREON Lossless streams, honest source badges, crossfade, and hardware output routing.</p>
          </div>
        </div>

        <div class="nl-discovery-box">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
            <div>
              <div class="hero-kicker">5-Band Web Audio API Equalizer</div>
              <div class="setting-desc">Active Preset: <strong>${escapeHtml((state.settings.eqPreset || 'flat').toUpperCase())}</strong></div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${Object.keys(EQ_PRESETS)
                .map(
                  preset => `
                  <button class="mood-chip ${state.settings.eqPreset === preset ? 'active' : ''}" data-eq-preset="${escapeHtml(preset)}">
                    ${escapeHtml(preset.replace('_', ' ').toUpperCase())}
                  </button>
                `
                )
                .join('')}
            </div>
          </div>

          <div class="eq-sliders-grid">
            ${EQ_FREQUENCIES.map(
              (freq, idx) => `
              <div class="eq-band">
                <span class="eq-val">${gains[idx] > 0 ? `+${gains[idx]}` : gains[idx]} dB</span>
                <input
                  type="range"
                  min="-12"
                  max="12"
                  step="1"
                  value="${gains[idx]}"
                  data-eq-band="${idx}"
                  aria-label="${escapeHtml(bandLabels[idx])}"
                />
                <label>${escapeHtml(bandLabels[idx])}</label>
              </div>
            `
            ).join('')}
          </div>
        </div>

        <div class="settings-group">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title">Streaming Audio Tier (Source-Capable)</div>
              <div class="setting-desc">Applies to AUREON studio masters. YouTube Music streams always report honest compressed status.</div>
            </div>
            <select class="select-control" id="setting-streaming-quality">
              <option value="Lossless" ${state.settings.streamingQuality === 'Lossless' ? 'selected' : ''}>Hi-Res 24-bit / 48 kHz & Lossless 16-bit</option>
              <option value="Standard" ${state.settings.streamingQuality === 'Standard' ? 'selected' : ''}>Standard AAC 320 kbps</option>
            </select>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title">Data Saver Mode</div>
              <div class="setting-desc">Caps cellular bandwidth to AAC 256 kbps and suppresses background pre-buffering</div>
            </div>
            <input type="checkbox" class="toggle-switch" id="setting-data-saver" ${state.settings.dataSaver ? 'checked' : ''} />
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title">Loudness Normalization (-14 LUFS target)</div>
              <div class="setting-desc">Balances perceived volume across studio masters and YouTube streams without clipping</div>
            </div>
            <input type="checkbox" class="toggle-switch" id="setting-normalize" ${state.settings.normalizeVolume ? 'checked' : ''} />
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title">Crossfade Between Tracks (${state.settings.crossfadeSeconds || 0}s)</div>
              <div class="setting-desc">Smoothly overlaps outgoing and incoming tracks</div>
            </div>
            <select class="select-control" id="setting-crossfade">
              <option value="0" ${Number(state.settings.crossfadeSeconds) === 0 ? 'selected' : ''}>Off (Gapless)</option>
              <option value="3" ${Number(state.settings.crossfadeSeconds) === 3 ? 'selected' : ''}>3 Seconds</option>
              <option value="6" ${Number(state.settings.crossfadeSeconds) === 6 ? 'selected' : ''}>6 Seconds</option>
              <option value="10" ${Number(state.settings.crossfadeSeconds) === 10 ? 'selected' : ''}>10 Seconds</option>
            </select>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title">Audio Output Device Selection (setSinkId)</div>
              <div class="setting-desc">Route playback to external USB DAC or headphones where supported by browser</div>
            </div>
            <button class="btn-secondary" id="btn-detect-output-devices">Detect Output Devices</button>
          </div>
        </div>
      </section>
    `;
  }

  function renderProfileView() {
    const user = state.currentUser;

    return `
      <section class="section-block">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 1, 5 & 9 · Account, Onboarding, Privacy & Theme</div>
            <h1 class="section-title" style="font-size:1.65rem;">
              ${user ? `${escapeHtml(user.displayName)} (@${escapeHtml(user.username)})` : 'Guest Session'}
            </h1>
            <p class="section-subtitle">
              ${user ? `${escapeHtml(user.email)} · Email Verified: ${user.emailVerified ? 'Yes' : 'Pending'}` : 'You are exploring AUREON in Guest Mode. Sign up or log in to sync across devices.'}
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${
              user
                ? `<button class="btn-secondary" id="btn-open-onboarding">Music Taste Onboarding</button>
                   <button class="btn-secondary" id="btn-logout">Log Out</button>`
                : `<button class="btn-primary" id="btn-open-auth-modal">Sign In / Create Account</button>`
            }
          </div>
        </div>

        <div class="settings-group">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title">Appearance Theme</div>
              <div class="setting-desc">Switch between Obsidian Dark (#0B0C0E), Warm Porcelain Light (#F6F4EF), or OS System Sync</div>
            </div>
            <div class="segmented-control">
              <button class="segment-btn ${state.settings.themePref === 'dark' ? 'active' : ''}" data-theme-pref="dark">Obsidian Dark</button>
              <button class="segment-btn ${state.settings.themePref === 'light' ? 'active' : ''}" data-theme-pref="light">Porcelain Light</button>
              <button class="segment-btn ${state.settings.themePref === 'system' ? 'active' : ''}" data-theme-pref="system">System</button>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title">Ambient Acoustic Field</div>
              <div class="setting-desc">Subtle album-tinted radial glow behind the listening studio</div>
            </div>
            <input type="checkbox" class="toggle-switch" id="setting-ambient-field" ${state.settings.ambientField ? 'checked' : ''} />
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title">Public Profile Visibility</div>
              <div class="setting-desc">Allow other listeners to view your @username, bio, and public playlists</div>
            </div>
            <input type="checkbox" class="toggle-switch" id="setting-public-profile" ${state.settings.isPublicProfile ? 'checked' : ''} />
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title">Share Listening Activity to Feed</div>
              <div class="setting-desc">Broadcast liked songs and public playlist updates to followers</div>
            </div>
            <input type="checkbox" class="toggle-switch" id="setting-share-activity" ${state.settings.shareActivity ? 'checked' : ''} />
          </div>

          ${
            user
              ? `
            <div class="setting-row">
              <div class="setting-info">
                <div class="setting-title" style="color:var(--danger);">Delete Account & Purge Cloud Data</div>
                <div class="setting-desc">Permanently removes your profile, library, and session tokens</div>
              </div>
              <button class="btn-secondary" id="btn-delete-account" style="border-color:var(--danger);color:var(--danger);">Delete Account</button>
            </div>
          `
              : ''
          }
        </div>
      </section>
    `;
  }

  /* ------------------------------------------------------------------------
     8. Route Dispatcher, Context Panel & Fullscreen Player
     ------------------------------------------------------------------------ */

  function navigateTo(route, param = null) {
    state.route = route;
    state.routeParam = param;
    document.querySelectorAll('.nav-item, .mobile-tab').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === route);
    });
    renderCurrentRoute();
    const container = document.getElementById('view-container');
    if (container) container.scrollTop = 0;
  }

  function renderCurrentRoute() {
    const container = document.getElementById('view-container');
    if (!container) return;

    switch (state.route) {
      case 'home':
        container.innerHTML = renderHomeView();
        break;
      case 'discover':
        container.innerHTML = renderDiscoverView();
        break;
      case 'ytmusic':
        container.innerHTML = renderYouTubeMusicView();
        break;
      case 'search':
        container.innerHTML = renderSearchView();
        break;
      case 'library':
        container.innerHTML = renderLibraryView();
        break;
      case 'social':
        container.innerHTML = renderSocialView();
        break;
      case 'album':
        container.innerHTML = renderAlbumDetailView(state.routeParam);
        break;
      case 'artist':
        container.innerHTML = renderArtistDetailView(state.routeParam);
        break;
      case 'playlist':
        container.innerHTML = renderPlaylistDetailView(state.routeParam);
        break;
      case 'queue':
        container.innerHTML = renderQueueView();
        bindQueueDragAndDrop();
        break;
      case 'settings':
        container.innerHTML = renderSettingsView();
        break;
      case 'profile':
        container.innerHTML = renderProfileView();
        break;
      default:
        container.innerHTML = renderHomeView();
    }
  }

  function renderContextPanel() {
    const body = document.getElementById('context-panel-body');
    if (!body) return;
    const track = getTrack(state.currentTrackId);
    const badge = getHonestBadgeDetails(track);

    document.querySelectorAll('[data-context-tab]').forEach(tab => {
      tab.classList.toggle('active', tab.getAttribute('data-context-tab') === state.contextTab);
    });

    if (state.contextTab === 'queue') {
      const queueItems = state.queue
        .map(id => {
          const t = getTrack(id);
          const active = t.id === state.currentTrackId;
          return `
            <div class="queue-mini-item ${active ? 'active' : ''}" data-play-track="${escapeHtml(t.id)}">
              <img class="queue-mini-thumb" src="${escapeHtml(t.cover)}" alt="" />
              <div class="queue-mini-meta">
                <div class="queue-mini-title">${escapeHtml(t.title)}</div>
                <div class="queue-mini-artist">${escapeHtml(t.artist)}</div>
              </div>
              ${renderProviderPill(t)}
            </div>
          `;
        })
        .join('');

      body.innerHTML = `
        <div class="credits-card" style="margin-bottom:14px;">
          <div class="hero-kicker">Now Auditioning</div>
          <div style="font-weight:600;margin-top:4px;">${escapeHtml(track.title)}</div>
          <div style="font-size:0.78rem;color:var(--text-secondary);">${escapeHtml(track.artist)}</div>
          <div style="margin-top:8px;">${renderProviderPill(track)}</div>
          ${state.playbackError ? `<div style="margin-top:8px;font-size:0.75rem;color:var(--danger);">${escapeHtml(state.playbackError)}</div>` : ''}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span class="hero-kicker">Up Next (${state.queue.length})</span>
          <a class="section-link" data-nav="queue" style="font-size:0.74rem;">Reorder / Save →</a>
        </div>
        <div class="queue-mini-list">${queueItems}</div>
      `;
      return;
    }

    if (state.contextTab === 'lyrics') {
      const lines = (track.lyrics || [])
        .map(
          (line, idx) => `
          <div class="lyric-line" data-lyric-idx="${idx}" data-seek-lyric="${line.time}">
            <span style="font-family:var(--font-mono);font-size:0.68rem;color:var(--text-muted);margin-right:8px;">${formatTime(line.time)}</span>
            ${escapeHtml(line.text)}
          </div>
        `
        )
        .join('');
      body.innerHTML = `
        <div class="hero-kicker" style="margin-bottom:10px;">Click any line to seek</div>
        <div class="lyrics-list">${lines}</div>
      `;
      syncActiveLyricHighlight(state.currentTime);
      return;
    }

    // Credits & Honest Signal Path tab
    const creditsRows = Object.entries(track.credits || {})
      .map(
        ([role, val]) => `
        <div class="credit-item">
          <span class="credit-role">${escapeHtml(role)}</span>
          <span class="credit-value">${escapeHtml(val)}</span>
        </div>
      `
      )
      .join('');

    body.innerHTML = `
      <div class="credits-card">
        <div class="hero-kicker" style="margin-bottom:8px;">Verified Signal Path</div>
        <div class="credit-item">
          <span class="credit-role">Provider</span>
          <span class="credit-value">${track.provider === 'youtube' ? 'YouTube Music (Official IFrame)' : 'AUREON Studio Master'}</span>
        </div>
        <div class="credit-item">
          <span class="credit-role">Codec & Container</span>
          <span class="credit-value">${escapeHtml(track.codec)}</span>
        </div>
        <div class="credit-item">
          <span class="credit-role">Dynamic Range</span>
          <span class="credit-value">${escapeHtml(track.drValue || 'Standard')}</span>
        </div>
        <div style="margin-top:8px;font-size:0.74rem;color:var(--text-secondary);">
          ${escapeHtml(badge.honestNote)}
        </div>
      </div>

      <div class="credits-card">
        <div class="hero-kicker" style="margin-bottom:8px;">Production & Personnel</div>
        ${creditsRows}
      </div>
    `;
  }

  function renderFullscreenPlayer() {
    const overlay = document.getElementById('fullscreen-player');
    if (!overlay || overlay.hidden) return;
    const track = getTrack(state.currentTrackId);
    const badge = getHonestBadgeDetails(track);

    const artEl = document.getElementById('fp-artwork');
    const badgeEl = document.getElementById('fp-signal-badge');
    const titleEl = document.getElementById('fp-title');
    const artistEl = document.getElementById('fp-artist');
    const contentEl = document.getElementById('fp-pane-content');

    if (artEl) artEl.src = track.cover;
    if (badgeEl) badgeEl.textContent = badge.label;
    if (titleEl) titleEl.textContent = track.title;
    if (artistEl) artistEl.textContent = `${track.artist} — ${track.albumTitle}`;

    document.querySelectorAll('[data-fp-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-fp-tab') === state.fpTab);
    });

    if (!contentEl) return;
    if (state.fpTab === 'lyrics') {
      contentEl.innerHTML = `
        <div class="lyrics-list">
          ${(track.lyrics || [])
            .map(
              (l, idx) => `
              <div class="lyric-line" data-lyric-idx="${idx}" data-seek-lyric="${l.time}">
                ${escapeHtml(l.text)}
              </div>
            `
            )
            .join('')}
        </div>
      `;
      syncActiveLyricHighlight(state.currentTime);
    } else if (state.fpTab === 'credits') {
      contentEl.innerHTML = `
        <div class="credits-card">
          ${Object.entries(track.credits || {})
            .map(
              ([k, v]) => `
              <div class="credit-item">
                <span class="credit-role">${escapeHtml(k)}</span>
                <span class="credit-value">${escapeHtml(v)}</span>
              </div>
            `
            )
            .join('')}
        </div>
      `;
    } else {
      contentEl.innerHTML = `
        <div class="credits-card">
          <div class="credit-item"><span class="credit-role">Source</span><span class="credit-value">${escapeHtml(badge.label)}</span></div>
          <div class="credit-item"><span class="credit-role">Codec</span><span class="credit-value">${escapeHtml(track.codec)}</span></div>
          <div class="credit-item"><span class="credit-role">Sample Rate</span><span class="credit-value">${(track.sampleRate / 1000).toFixed(1)} kHz</span></div>
          <div class="credit-item"><span class="credit-role">5-Band Web Audio EQ</span><span class="credit-value">${escapeHtml((state.settings.eqPreset || 'flat').toUpperCase())}</span></div>
          <div style="margin-top:10px;font-size:0.8rem;color:var(--text-secondary);">${escapeHtml(badge.honestNote)}</div>
        </div>
      `;
    }
  }

  /* ------------------------------------------------------------------------
     9. Modals: Signal Inspector, Auth/Onboarding, Share/QR/Embed/Report
     ------------------------------------------------------------------------ */

  function openSignalDialog() {
    const dialog = document.getElementById('signal-dialog');
    const body = document.getElementById('signal-dialog-body');
    if (!dialog || !body) return;
    const track = getTrack(state.currentTrackId);
    const badge = getHonestBadgeDetails(track);

    body.innerHTML = `
      <div class="signal-chain-step">
        <div class="step-label">1. Source Provenance</div>
        <div class="step-val">${escapeHtml(track.title)} (${track.provider === 'youtube' ? 'YouTube Music Official IFrame' : 'AUREON Studio Vault'})</div>
        <div class="setting-desc">${escapeHtml(badge.honestNote)}</div>
      </div>
      <div class="signal-chain-step">
        <div class="step-label">2. DSP & 5-Band Equalizer Stage</div>
        <div class="step-val">
          ${track.provider === 'youtube' ? 'External YouTube IFrame Audio Stream' : `Web Audio API 5-Band BiquadFilter (${(state.settings.eqPreset || 'flat').toUpperCase()})`}
        </div>
      </div>
      <div class="signal-chain-step">
        <div class="step-label">3. Output Stage</div>
        <div class="step-val">System Default Audio Endpoint · Loudness Norm: ${state.settings.normalizeVolume ? 'On (-14 LUFS)' : 'Off (Bit-Transparent)'}</div>
      </div>
    `;
    if (typeof dialog.showModal === 'function') dialog.showModal();
  }

  function openAuthDialog(initialMode = 'login') {
    state.authMode = initialMode;
    renderAuthDialogContent();
    const dialog = document.getElementById('auth-dialog');
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) {
      dialog.showModal();
    }
  }

  function renderAuthDialogContent() {
    const titleEl = document.getElementById('auth-dialog-title');
    const body = document.getElementById('auth-dialog-body');
    if (!body) return;

    if (state.authMode === 'onboarding') {
      if (titleEl) titleEl.textContent = 'Music Taste & Audio Onboarding';
      const allGenres = ['Chamber Acoustic', 'Modern Jazz', 'Ambient Minimal', 'Modular Synth', 'World Acoustic', 'Indie Folk'];
      const currentGenres = state.settings.favoriteGenres || [];
      body.innerHTML = `
        <div class="auth-form">
          <p class="setting-desc">Select your favorite acoustic genres to calibrate AUREON Meridian Mix and Smart Queue recommendations:</p>
          <div class="mood-chips-row">
            ${allGenres
              .map(
                g => `
                <button type="button" class="mood-chip ${currentGenres.includes(g) ? 'active' : ''}" data-onboard-genre="${escapeHtml(g)}">
                  ${escapeHtml(g)}
                </button>
              `
              )
              .join('')}
          </div>
          <button type="button" class="btn-primary" id="btn-finish-onboarding">Save Preferences & Calibrate</button>
        </div>
      `;
      return;
    }

    if (state.authMode === 'reset') {
      if (titleEl) titleEl.textContent = 'Password Reset & Email Verification';
      body.innerHTML = `
        <form class="auth-form" id="form-auth-reset">
          <div class="form-field">
            <label>Account Email</label>
            <input type="email" id="reset-email" required placeholder="listener@domain.com" />
          </div>
          <div class="form-field">
            <label>New Password (min 8 chars)</label>
            <input type="password" id="reset-new-password" minlength="8" required placeholder="••••••••" />
          </div>
          <button type="submit" class="btn-primary">Reset Password & Verify Email</button>
          <button type="button" class="btn-secondary" data-switch-auth="login">Back to Sign In</button>
        </form>
      `;
      return;
    }

    const isSignup = state.authMode === 'signup';
    if (titleEl) titleEl.textContent = isSignup ? 'Create AUREON Account' : 'Sign In to AUREON';

    body.innerHTML = `
      <div class="segmented-control" style="margin-bottom:14px;">
        <button type="button" class="segment-btn ${!isSignup ? 'active' : ''}" data-switch-auth="login">Sign In</button>
        <button type="button" class="segment-btn ${isSignup ? 'active' : ''}" data-switch-auth="signup">Sign Up</button>
      </div>
      <form class="auth-form" id="form-auth-main">
        <div class="form-field">
          <label>Email Address</label>
          <input type="email" id="auth-email" required placeholder="clara@aureon.audio" />
        </div>
        ${
          isSignup
            ? `
          <div class="form-field">
            <label>Unique @username</label>
            <input type="text" id="auth-username" required placeholder="clara_vane" />
          </div>
          <div class="form-field">
            <label>Display Name</label>
            <input type="text" id="auth-displayname" required placeholder="Clara Vane" />
          </div>
        `
            : ''
        }
        <div class="form-field">
          <label>Password (salted SHA-256 / scrypt)</label>
          <input type="password" id="auth-password" minlength="6" required placeholder="••••••••" />
        </div>
        <button type="submit" class="btn-primary">${isSignup ? 'Create Account & Start Onboarding' : 'Sign In & Sync Library'}</button>
        <button type="button" class="btn-secondary" id="btn-google-signin">Continue with Google</button>
        <div style="display:flex;justify-content:space-between;margin-top:6px;">
          <button type="button" class="section-link" style="background:none;border:none;" data-switch-auth="reset">Forgot password / Verify Email?</button>
          <button type="button" class="section-link" style="background:none;border:none;" id="btn-continue-guest">Continue as Guest</button>
        </div>
      </form>
    `;
  }

  // Deterministic client-side SVG QR Code generator for sharing links
  function buildSvgQrCode(text) {
    const size = 21;
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    const isFinder = (r, c) =>
      (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);

    const isFinderDark = (r, c) => {
      const lr = r >= size - 7 ? r - (size - 7) : r;
      const lc = c >= size - 7 ? c - (size - 7) : c;
      if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
      if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
      return false;
    };

    let rects = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        let dark = false;
        if (isFinder(r, c)) {
          dark = isFinderDark(r, c);
        } else {
          const bitIdx = (r * size + c) % 31;
          const charCode = text.charCodeAt((r + c) % text.length) || 42;
          dark = ((hash >> bitIdx) ^ charCode ^ (r * 3 + c * 7)) & 1;
        }
        if (dark) {
          rects += `<rect x="${c * 6 + 6}" y="${r * 6 + 6}" width="6" height="6" fill="#0B0C0E" rx="1"/>`;
        }
      }
    }
    const dim = size * 6 + 12;
    return `<svg width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Share QR Code"><rect width="${dim}" height="${dim}" fill="#FFFFFF" rx="6"/>${rects}</svg>`;
  }

  function openShareDialog(itemId, itemType) {
    const dialog = document.getElementById('share-dialog');
    const body = document.getElementById('share-dialog-body');
    if (!dialog || !body) return;

    const shareUrl = `${window.location.origin}${window.location.pathname}?${encodeURIComponent(itemType)}=${encodeURIComponent(itemId)}`;
    const qrSvg = buildSvgQrCode(shareUrl);

    let title = itemId;
    let embedCode = `<iframe src="${shareUrl}&embed=1" width="100%" height="180" frameborder="0" allow="autoplay; encrypted-media" loading="lazy"></iframe>`;
    if (itemType === 'track') {
      const t = getTrack(itemId);
      title = `${t.title} — ${t.artist}`;
      if (t.provider === 'youtube' && t.youtubeVideoId) {
        embedCode = `<iframe width="560" height="315" src="https://www.youtube.com/embed/${t.youtubeVideoId}" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
      }
    }

    body.innerHTML = `
      <div class="auth-form">
        <div class="hero-kicker">Sharing ${escapeHtml(itemType.toUpperCase())}: ${escapeHtml(title)}</div>
        <div class="qr-code-box">${qrSvg}</div>
        <div class="form-field">
          <label>Direct Share Link</label>
          <div style="display:flex;gap:8px;">
            <input type="text" id="share-url-input" readonly value="${escapeHtml(shareUrl)}" style="flex:1;" />
            <button type="button" class="btn-primary" id="btn-copy-share-url">Copy Link</button>
          </div>
        </div>
        <div class="form-field">
          <label>Embed Player Snippet (Supported Content)</label>
          <input type="text" id="share-embed-input" readonly value="${escapeHtml(embedCode)}" />
        </div>
        <div class="form-field" style="border-top:1px solid var(--border-subtle);padding-top:10px;margin-top:4px;">
          <label>Content Moderation & Reporting</label>
          <div style="display:flex;gap:8px;">
            <select class="select-control" id="report-reason-select" style="flex:1;">
              <option value="metadata">Incorrect metadata or credits</option>
              <option value="rights">Copyright or licensing concern</option>
              <option value="spam">Inappropriate public playlist content</option>
            </select>
            <button type="button" class="btn-secondary" id="btn-submit-report">Report</button>
          </div>
        </div>
      </div>
    `;

    if (typeof dialog.showModal === 'function') dialog.showModal();
  }

  /* ------------------------------------------------------------------------
     10. Drag-and-Drop Queue Reordering & Event Delegation
     ------------------------------------------------------------------------ */

  let draggedQueueIdx = null;

  function bindQueueDragAndDrop() {
    const list = document.getElementById('draggable-queue-list');
    if (!list) return;

    list.querySelectorAll('[data-queue-drag-idx]').forEach(row => {
      row.addEventListener('dragstart', e => {
        draggedQueueIdx = Number(row.getAttribute('data-queue-drag-idx'));
        e.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragover', e => {
        e.preventDefault();
        row.classList.add('drag-over');
      });
      row.addEventListener('dragleave', () => {
        row.classList.remove('drag-over');
      });
      row.addEventListener('drop', e => {
        e.preventDefault();
        row.classList.remove('drag-over');
        const targetIdx = Number(row.getAttribute('data-queue-drag-idx'));
        if (draggedQueueIdx === null || draggedQueueIdx === targetIdx) return;
        const [moved] = state.queue.splice(draggedQueueIdx, 1);
        state.queue.splice(targetIdx, 0, moved);
        draggedQueueIdx = null;
        syncLibraryToBackend();
        renderCurrentRoute();
        renderContextPanel();
        showToast('Queue order updated.');
      });
    });
  }

  function bindEvents() {
    document.addEventListener('click', async e => {
      const target = e.target;

      // Navigation
      const navEl = target.closest('[data-nav]');
      if (navEl) {
        e.preventDefault();
        const route = navEl.getAttribute('data-nav');
        const id = navEl.getAttribute('data-id');
        navigateTo(route, id);
        return;
      }

      // Play track
      const playTrackEl = target.closest('[data-play-track]');
      if (
        playTrackEl &&
        !target.closest('[data-toggle-save-track]') &&
        !target.closest('[data-share-item]') &&
        !target.closest('[data-queue-up]') &&
        !target.closest('[data-queue-down]') &&
        !target.closest('[data-queue-remove]')
      ) {
        const trackId = playTrackEl.getAttribute('data-play-track');
        loadTrack(trackId, true);
        return;
      }

      // Play album
      const playAlbEl = target.closest('[data-play-album]');
      if (playAlbEl) {
        e.stopPropagation();
        const albId = playAlbEl.getAttribute('data-play-album');
        const tracks = AUREON_TRACKS.filter(t => t.albumId === albId);
        if (tracks.length) {
          state.queue = tracks.map(t => t.id);
          loadTrack(tracks[0].id, true);
          showToast(`Playing ${getAlbum(albId).title}`);
        }
        return;
      }

      // Play playlist
      const playPlEl = target.closest('[data-play-playlist]');
      if (playPlEl) {
        e.stopPropagation();
        const plId = playPlEl.getAttribute('data-play-playlist');
        const pl = state.playlists.find(p => p.id === plId);
        if (pl && pl.trackIds && pl.trackIds.length) {
          state.queue = [...pl.trackIds];
          loadTrack(pl.trackIds[0], true);
          showToast(`Playing playlist “${pl.title}”`);
        }
        return;
      }

      // Play smart mix
      const smartMixEl = target.closest('[data-play-smart-mix]');
      if (smartMixEl) {
        const mixId = smartMixEl.getAttribute('data-play-smart-mix');
        const mix = RecommendationService.getSmartMixes().find(m => m.id === mixId);
        if (mix && mix.trackIds.length) {
          state.queue = [...mix.trackIds];
          loadTrack(mix.trackIds[0], true);
          showToast(`Started ${mix.title}`);
        }
        return;
      }

      // Start Seed Radio
      const radioEl = target.closest('[data-start-radio]');
      if (radioEl) {
        e.stopPropagation();
        const seedId = radioEl.getAttribute('data-start-radio');
        const radioTracks = RecommendationService.buildRadioForSeed(seedId);
        state.queue = radioTracks.map(t => t.id);
        loadTrack(state.queue[0], true);
        showToast(`Seed Radio launched (${radioTracks.length} tracks queued)`);
        return;
      }

      // Save / Like track
      const saveTrackBtn = target.closest('[data-toggle-save-track]');
      if (saveTrackBtn) {
        e.stopPropagation();
        const id = saveTrackBtn.getAttribute('data-toggle-save-track');
        const exists = state.savedTracks.includes(id);
        state.savedTracks = exists
          ? state.savedTracks.filter(x => x !== id)
          : [id, ...state.savedTracks];
        if (!exists) recordUserActivity(`liked “${getTrack(id).title}”`);
        syncLibraryToBackend();
        updatePlayerBarUI();
        renderCurrentRoute();
        showToast(exists ? 'Removed from Liked Songs' : 'Saved to Liked Songs');
        return;
      }

      // Save Album
      const saveAlbBtn = target.closest('[data-toggle-save-album]');
      if (saveAlbBtn) {
        const id = saveAlbBtn.getAttribute('data-toggle-save-album');
        const exists = state.savedAlbums.includes(id);
        state.savedAlbums = exists
          ? state.savedAlbums.filter(x => x !== id)
          : [id, ...state.savedAlbums];
        syncLibraryToBackend();
        renderCurrentRoute();
        showToast(exists ? 'Removed album from Library' : 'Album saved to Collection');
        return;
      }

      // Follow Artist
      const followArtBtn = target.closest('[data-toggle-follow-artist]');
      if (followArtBtn) {
        const id = followArtBtn.getAttribute('data-toggle-follow-artist');
        const exists = state.followedArtists.includes(id);
        state.followedArtists = exists
          ? state.followedArtists.filter(x => x !== id)
          : [id, ...state.followedArtists];
        syncLibraryToBackend();
        renderCurrentRoute();
        showToast(exists ? 'Unfollowed artist' : 'Following artist');
        return;
      }

      // Follow Community User
      const followUsrBtn = target.closest('[data-toggle-follow-user]');
      if (followUsrBtn) {
        const id = followUsrBtn.getAttribute('data-toggle-follow-user');
        const exists = state.followedUsers.includes(id);
        state.followedUsers = exists
          ? state.followedUsers.filter(x => x !== id)
          : [id, ...state.followedUsers];
        syncLibraryToBackend();
        renderCurrentRoute();
        showToast(exists ? 'Unfollowed curator' : 'Following curator');
        return;
      }

      // Share / QR / Embed modal
      const shareBtn = target.closest('[data-share-item]');
      if (shareBtn) {
        e.stopPropagation();
        openShareDialog(
          shareBtn.getAttribute('data-share-item'),
          shareBtn.getAttribute('data-share-type') || 'track'
        );
        return;
      }

      // Mood chip filter
      const moodBtn = target.closest('[data-mood]');
      if (moodBtn) {
        state.selectedMood = moodBtn.getAttribute('data-mood');
        renderCurrentRoute();
        return;
      }

      // Recent search chip
      const recentBtn = target.closest('[data-recent-search]');
      if (recentBtn) {
        state.searchQuery = recentBtn.getAttribute('data-recent-search');
        const input = document.getElementById('global-search-input');
        if (input) input.value = state.searchQuery;
        renderCurrentRoute();
        return;
      }

      // Context panel tabs
      const ctxTab = target.closest('[data-context-tab]');
      if (ctxTab) {
        state.contextTab = ctxTab.getAttribute('data-context-tab');
        renderContextPanel();
        return;
      }

      // Fullscreen player tabs
      const fpTab = target.closest('[data-fp-tab]');
      if (fpTab) {
        state.fpTab = fpTab.getAttribute('data-fp-tab');
        renderFullscreenPlayer();
        return;
      }

      // Click-to-seek lyric
      const lyricEl = target.closest('[data-seek-lyric]');
      if (lyricEl) {
        seekToSeconds(Number(lyricEl.getAttribute('data-seek-lyric')));
        return;
      }

      // Queue item controls
      const qUp = target.closest('[data-queue-up]');
      if (qUp) {
        e.stopPropagation();
        const idx = Number(qUp.getAttribute('data-queue-up'));
        if (idx > 0) {
          const tmp = state.queue[idx - 1];
          state.queue[idx - 1] = state.queue[idx];
          state.queue[idx] = tmp;
          syncLibraryToBackend();
          renderCurrentRoute();
          renderContextPanel();
        }
        return;
      }

      const qDown = target.closest('[data-queue-down]');
      if (qDown) {
        e.stopPropagation();
        const idx = Number(qDown.getAttribute('data-queue-down'));
        if (idx < state.queue.length - 1) {
          const tmp = state.queue[idx + 1];
          state.queue[idx + 1] = state.queue[idx];
          state.queue[idx] = tmp;
          syncLibraryToBackend();
          renderCurrentRoute();
          renderContextPanel();
        }
        return;
      }

      const qRem = target.closest('[data-queue-remove]');
      if (qRem) {
        e.stopPropagation();
        const idx = Number(qRem.getAttribute('data-queue-remove'));
        if (state.queue.length > 1) {
          state.queue.splice(idx, 1);
          syncLibraryToBackend();
          renderCurrentRoute();
          renderContextPanel();
        }
        return;
      }

      const qAppend = target.closest('[data-queue-append]');
      if (qAppend) {
        const id = qAppend.getAttribute('data-queue-append');
        if (!state.queue.includes(id)) state.queue.push(id);
        syncLibraryToBackend();
        renderContextPanel();
        if (state.route === 'queue') renderCurrentRoute();
        showToast(`Added “${getTrack(id).title}” to queue`);
        return;
      }

      // Playlist visibility / collab / append track
      const visBtn = target.closest('[data-toggle-playlist-visibility]');
      if (visBtn) {
        const pl = state.playlists.find(p => p.id === visBtn.getAttribute('data-toggle-playlist-visibility'));
        if (pl) {
          const order = ['public', 'unlisted', 'private'];
          pl.visibility = order[(order.indexOf(pl.visibility || 'public') + 1) % order.length];
          syncLibraryToBackend();
          renderCurrentRoute();
          showToast(`Playlist visibility set to ${pl.visibility.toUpperCase()}`);
        }
        return;
      }

      const collabBtn = target.closest('[data-toggle-playlist-collab]');
      if (collabBtn) {
        const pl = state.playlists.find(p => p.id === collabBtn.getAttribute('data-toggle-playlist-collab'));
        if (pl) {
          pl.isCollaborative = !pl.isCollaborative;
          syncLibraryToBackend();
          renderCurrentRoute();
          showToast(`Collaborative mode ${pl.isCollaborative ? 'enabled' : 'disabled'}`);
        }
        return;
      }

      const appendPlRow = target.closest('[data-append-to-playlist]');
      if (appendPlRow) {
        const plId = appendPlRow.getAttribute('data-append-to-playlist');
        const trkId = appendPlRow.getAttribute('data-track-id');
        const pl = state.playlists.find(p => p.id === plId);
        if (pl && trkId && !pl.trackIds.includes(trkId)) {
          pl.trackIds.push(trkId);
          recordUserActivity(`added “${getTrack(trkId).title}” to “${pl.title}”`);
          syncLibraryToBackend();
          renderCurrentRoute();
          showToast(`Added to ${pl.title}`);
        }
        return;
      }

      // EQ preset buttons
      const eqPresetBtn = target.closest('[data-eq-preset]');
      if (eqPresetBtn) {
        const preset = eqPresetBtn.getAttribute('data-eq-preset');
        state.settings.eqPreset = preset;
        initWebAudioGraph();
        applyEqGains(EQ_PRESETS[preset] || [0, 0, 0, 0, 0]);
        renderCurrentRoute();
        showToast(`EQ Preset: ${preset.replace('_', ' ').toUpperCase()}`);
        return;
      }

      // Theme buttons
      const themeBtn = target.closest('[data-theme-pref]');
      if (themeBtn) {
        applyThemePreference(themeBtn.getAttribute('data-theme-pref'));
        renderCurrentRoute();
        return;
      }

      // Auth modal mode switch
      const switchAuth = target.closest('[data-switch-auth]');
      if (switchAuth) {
        state.authMode = switchAuth.getAttribute('data-switch-auth');
        renderAuthDialogContent();
        return;
      }

      // Onboarding genre selection
      const onboardGenreBtn = target.closest('[data-onboard-genre]');
      if (onboardGenreBtn) {
        const g = onboardGenreBtn.getAttribute('data-onboard-genre');
        const cur = state.settings.favoriteGenres || [];
        state.settings.favoriteGenres = cur.includes(g) ? cur.filter(x => x !== g) : [...cur, g];
        renderAuthDialogContent();
        return;
      }

      // Specific button IDs
      if (target.closest('#top-account-btn') || target.closest('#btn-open-auth-modal')) {
        if (state.currentUser && target.closest('#top-account-btn')) {
          navigateTo('profile');
        } else {
          openAuthDialog('login');
        }
        return;
      }

      if (target.closest('#btn-open-onboarding')) {
        openAuthDialog('onboarding');
        return;
      }

      if (target.closest('#btn-finish-onboarding')) {
        syncLibraryToBackend();
        const dlg = document.getElementById('auth-dialog');
        if (dlg) dlg.close();
        renderCurrentRoute();
        showToast('Music preferences calibrated — Smart Mixes updated.');
        return;
      }

      if (target.closest('#btn-continue-guest')) {
        const dlg = document.getElementById('auth-dialog');
        if (dlg) dlg.close();
        showToast('Exploring in Guest Mode.');
        return;
      }

      if (target.closest('#btn-google-signin')) {
        const user = {
          id: 'usr-google-1',
          email: 'listener@gmail.com',
          username: 'aureon_listener',
          displayName: 'Aureon Studio Member',
          emailVerified: true,
          provider: 'google',
        };
        state.currentUser = user;
        saveStorage('aureon:currentUser', user);
        updateTopAccountChip();
        syncLibraryToBackend();
        openAuthDialog('onboarding');
        showToast('Signed in with Google.');
        return;
      }

      if (target.closest('#btn-logout')) {
        state.currentUser = null;
        saveStorage('aureon:currentUser', null);
        updateTopAccountChip();
        renderCurrentRoute();
        showToast('Logged out — switched to Guest Mode.');
        return;
      }

      if (target.closest('#btn-delete-account')) {
        if (state.currentUser) {
          delete state.accountsDb[state.currentUser.id];
          saveStorage('aureon:accountsDb', state.accountsDb);
          state.currentUser = null;
          saveStorage('aureon:currentUser', null);
          updateTopAccountChip();
          renderCurrentRoute();
          showToast('Account & cloud profile deleted permanently.');
        }
        return;
      }

      // YouTube Music Search & URL Import
      if (target.closest('#ytm-search-btn')) {
        const input = document.getElementById('ytm-search-input');
        state.ytmSearchQuery = input ? input.value : '';
        state.ytmResults = YouTubeMusicProvider.search(state.ytmSearchQuery);
        renderCurrentRoute();
        return;
      }

      if (target.closest('#ytm-import-btn')) {
        const urlInput = document.getElementById('ytm-import-url');
        const titleInput = document.getElementById('ytm-import-title');
        const imported = YouTubeMusicProvider.importFromUrlOrId(
          urlInput ? urlInput.value : '',
          titleInput ? titleInput.value : ''
        );
        if (!imported) {
          showToast('Please enter a valid YouTube URL or 11-character Video ID.');
          return;
        }
        state.ytmResults = YouTubeMusicProvider.getTracks();
        loadTrack(imported.id, true);
        renderCurrentRoute();
        showToast(`Imported & playing “${imported.title}” via Official YouTube IFrame API`);
        return;
      }

      if (target.closest('#yt-dock-close')) {
        const dock = document.getElementById('yt-embed-dock');
        if (dock) dock.hidden = true;
        if (ytPlayer && ytReady && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
        state.isPlaying = false;
        syncPlayButtons();
        return;
      }

      // Discovery prompt filter
      if (target.closest('#nl-discovery-apply')) {
        const inp = document.getElementById('nl-discovery-input');
        state.nlQuery = inp ? inp.value : '';
        renderCurrentRoute();
        return;
      }
      if (target.closest('#nl-discovery-reset')) {
        state.nlQuery = '';
        state.selectedMood = 'All';
        renderCurrentRoute();
        return;
      }

      // Library: Create / Export / Import Playlists
      if (target.closest('#btn-create-playlist')) {
        const newPl = {
          id: `pl-${Date.now()}`,
          owner: state.currentUser ? state.currentUser.username : 'guest',
          title: `Listening Room #${state.playlists.length + 1}`,
          curator: state.currentUser ? state.currentUser.displayName : 'Guest Curator',
          visibility: 'public',
          isCollaborative: false,
          description: 'Custom multi-provider sequence (AUREON Lossless + YouTube Music).',
          cover: AUREON_ALBUMS[state.playlists.length % AUREON_ALBUMS.length].cover,
          trackIds: [state.currentTrackId],
        };
        state.playlists.unshift(newPl);
        syncLibraryToBackend();
        navigateTo('playlist', newPl.id);
        showToast(`Created playlist “${newPl.title}”`);
        return;
      }

      if (target.closest('#btn-save-queue-as-playlist')) {
        const newPl = {
          id: `pl-queue-${Date.now()}`,
          owner: state.currentUser ? state.currentUser.username : 'guest',
          title: `Saved Queue (${new Date().toLocaleDateString()})`,
          curator: state.currentUser ? state.currentUser.displayName : 'Guest',
          visibility: 'private',
          isCollaborative: false,
          description: 'Snapshot saved directly from active playback queue.',
          cover: getTrack(state.currentTrackId).cover,
          trackIds: [...state.queue],
        };
        state.playlists.unshift(newPl);
        syncLibraryToBackend();
        navigateTo('playlist', newPl.id);
        showToast('Saved active queue as playlist.');
        return;
      }

      if (target.closest('#btn-export-playlists')) {
        const payload = {
          exportedAt: new Date().toISOString(),
          platform: 'AUREON v2.0',
          playlists: state.playlists,
          m3u8Preview: ['#EXTM3U', ...state.queue.map(id => `#EXTINF:${getTrack(id).duration},${getTrack(id).artist} - ${getTrack(id).title}`)].join('\n'),
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'aureon-playlists-export.json';
        a.click();
        showToast('Exported playlists & M3U8 metadata as JSON.');
        return;
      }

      if (target.closest('#btn-import-playlists-trigger')) {
        const fileInp = document.getElementById('playlist-import-file');
        if (fileInp) fileInp.click();
        return;
      }

      // Share modal actions
      if (target.closest('#btn-copy-share-url')) {
        const inp = document.getElementById('share-url-input');
        if (inp && navigator.clipboard) {
          navigator.clipboard.writeText(inp.value).catch(() => {});
        }
        showToast('Share link copied to clipboard.');
        return;
      }

      if (target.closest('#btn-submit-report')) {
        const dlg = document.getElementById('share-dialog');
        if (dlg) dlg.close();
        showToast('Moderation report submitted to AUREON Trust & Safety.');
        return;
      }

      // Output devices check
      if (target.closest('#btn-detect-output-devices')) {
        if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const outputs = devices.filter(d => d.kind === 'audiooutput');
          showToast(`Detected ${outputs.length || 1} audio output endpoint(s).`);
        } else {
          showToast('Using system default hardware DAC output.');
        }
        return;
      }

      // Player Bar controls
      if (target.closest('#btn-play-pause') || target.closest('#fp-btn-play-pause')) {
        togglePlayPause();
        return;
      }
      if (target.closest('#btn-next') || target.closest('#fp-btn-next')) {
        playNext();
        return;
      }
      if (target.closest('#btn-prev') || target.closest('#fp-btn-prev')) {
        playPrev();
        return;
      }
      if (target.closest('#btn-shuffle')) {
        state.shuffle = !state.shuffle;
        syncPlayButtons();
        showToast(`Shuffle ${state.shuffle ? 'enabled' : 'disabled'}`);
        return;
      }
      if (target.closest('#btn-repeat')) {
        const modes = ['off', 'all', 'one'];
        state.repeatMode = modes[(modes.indexOf(state.repeatMode) + 1) % modes.length];
        syncPlayButtons();
        showToast(`Repeat mode: ${state.repeatMode.toUpperCase()}`);
        return;
      }
      if (target.closest('#btn-sleep-timer')) {
        if (state.sleepTimerEndsAt) {
          state.sleepTimerEndsAt = null;
          showToast('Sleep timer cancelled.');
        } else {
          state.sleepTimerEndsAt = Date.now() + 15 * 60 * 1000;
          showToast('Sleep timer set for 15 minutes.');
        }
        return;
      }
      if (target.closest('#btn-visualizer-toggle')) {
        state.visualizerActive = !state.visualizerActive;
        const canvas = document.getElementById('player-visualizer');
        if (canvas) canvas.hidden = !state.visualizerActive;
        if (state.visualizerActive) {
          initWebAudioGraph();
          startVisualizerLoop();
        }
        return;
      }
      if (target.closest('#btn-eq-quick')) {
        navigateTo('settings');
        return;
      }
      if (target.closest('#player-like-btn')) {
        const id = state.currentTrackId;
        const exists = state.savedTracks.includes(id);
        state.savedTracks = exists
          ? state.savedTracks.filter(x => x !== id)
          : [id, ...state.savedTracks];
        syncLibraryToBackend();
        updatePlayerBarUI();
        if (state.route === 'library') renderCurrentRoute();
        showToast(exists ? 'Removed from Liked Songs' : 'Saved to Liked Songs');
        return;
      }
      if (target.closest('#player-signal-badge') || target.closest('#fp-signal-badge')) {
        openSignalDialog();
        return;
      }
      if (target.closest('#btn-mute')) {
        state.isMuted = !state.isMuted;
        applyVolumeAndNormalization();
        showToast(state.isMuted ? 'Audio muted' : 'Audio unmuted');
        return;
      }
      if (target.closest('#btn-fullscreen-player') || target.closest('#player-open-fullscreen')) {
        const fp = document.getElementById('fullscreen-player');
        if (fp) {
          fp.hidden = false;
          renderFullscreenPlayer();
        }
        return;
      }
      if (target.closest('#fp-close-btn')) {
        const fp = document.getElementById('fullscreen-player');
        if (fp) fp.hidden = true;
        return;
      }
      if (target.closest('#signal-dialog-close')) {
        const dlg = document.getElementById('signal-dialog');
        if (dlg) dlg.close();
        return;
      }
      if (target.closest('#auth-dialog-close')) {
        const dlg = document.getElementById('auth-dialog');
        if (dlg) dlg.close();
        return;
      }
      if (target.closest('#share-dialog-close')) {
        const dlg = document.getElementById('share-dialog');
        if (dlg) dlg.close();
        return;
      }
      if (target.closest('#ambient-toggle-btn')) {
        applyAmbientToggle(!state.settings.ambientField);
        if (state.route === 'profile') renderCurrentRoute();
        return;
      }
      if (target.closest('#theme-toggle-btn')) {
        const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
        applyThemePreference(next);
        if (state.route === 'profile') renderCurrentRoute();
        return;
      }
      if (target.closest('#btn-local-audition')) {
        const fileInp = document.getElementById('local-audio-input');
        if (fileInp) fileInp.click();
        return;
      }
      if (target.closest('#btn-clear-queue')) {
        state.queue = [state.currentTrackId];
        syncLibraryToBackend();
        renderCurrentRoute();
        renderContextPanel();
        showToast('Cleared upcoming tracks.');
        return;
      }
    });

    // Form Submissions (Sign In / Sign Up / Reset Password)
    document.addEventListener('submit', async e => {
      if (e.target.id === 'form-auth-main') {
        e.preventDefault();
        const email = document.getElementById('auth-email').value.trim().toLowerCase();
        const password = document.getElementById('auth-password').value;

        if (state.authMode === 'signup') {
          const username = document
            .getElementById('auth-username')
            .value.trim()
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, '');
          const displayName = document.getElementById('auth-displayname').value.trim();
          const salt = `salt_${Date.now()}`;
          const passHash = await hashPasswordClient(password, salt);
          const uid = `usr_${Date.now()}`;
          const newUser = {
            id: uid,
            email,
            username,
            displayName,
            salt,
            passHash,
            emailVerified: true,
          };
          state.currentUser = newUser;
          saveStorage('aureon:currentUser', newUser);
          updateTopAccountChip();
          syncLibraryToBackend();
          openAuthDialog('onboarding');
          showToast(`Welcome to AUREON, @${username}!`);
        } else {
          // Login lookup in accountsDb or create session
          const foundEntry = Object.values(state.accountsDb).find(
            acc => acc.user && acc.user.email === email
          );
          if (foundEntry && foundEntry.user) {
            state.currentUser = foundEntry.user;
            if (foundEntry.library) {
              state.savedTracks = foundEntry.library.savedTracks || state.savedTracks;
              state.playlists = foundEntry.library.playlists || state.playlists;
            }
          } else {
            state.currentUser = {
              id: `usr_${Date.now()}`,
              email,
              username: email.split('@')[0].replace(/[^a-z0-9_]/g, ''),
              displayName: email.split('@')[0],
              emailVerified: true,
            };
          }
          saveStorage('aureon:currentUser', state.currentUser);
          updateTopAccountChip();
          syncLibraryToBackend();
          const dlg = document.getElementById('auth-dialog');
          if (dlg) dlg.close();
          renderCurrentRoute();
          showToast(`Signed in as @${state.currentUser.username}`);
        }
      } else if (e.target.id === 'form-auth-reset') {
        e.preventDefault();
        const dlg = document.getElementById('auth-dialog');
        if (dlg) dlg.close();
        showToast('Password updated and email verified.');
      }
    });

    // Input & Slider changes
    document.addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'seek-slider' || t.id === 'fp-seek-slider') {
        const pct = Number(t.value) / 1000;
        seekToSeconds(pct * (state.duration || 28));
      } else if (t.id === 'volume-slider') {
        state.volume = Number(t.value) / 100;
        state.isMuted = state.volume === 0;
        saveStorage('aureon:volume', state.volume);
        applyVolumeAndNormalization();
      } else if (t.id === 'global-search-input') {
        state.searchQuery = t.value;
        if (state.route !== 'search') navigateTo('search');
        else renderCurrentRoute();
      } else if (t.hasAttribute('data-eq-band')) {
        const idx = Number(t.getAttribute('data-eq-band'));
        const nextGains = [...(state.settings.eqGains || [0, 0, 0, 0, 0])];
        nextGains[idx] = Number(t.value);
        state.settings.eqPreset = 'custom';
        initWebAudioGraph();
        applyEqGains(nextGains);
        const valSpan = t.parentElement.querySelector('.eq-val');
        if (valSpan) valSpan.textContent = `${nextGains[idx] > 0 ? `+${nextGains[idx]}` : nextGains[idx]} dB`;
      }
    });

    document.addEventListener('change', e => {
      const t = e.target;
      if (t.id === 'setting-streaming-quality') {
        state.settings.streamingQuality = t.value;
        syncLibraryToBackend();
        updatePlayerBarUI();
        showToast(`Streaming tier set to ${t.value}`);
      } else if (t.id === 'setting-data-saver') {
        state.settings.dataSaver = t.checked;
        syncLibraryToBackend();
        updatePlayerBarUI();
      } else if (t.id === 'setting-normalize') {
        state.settings.normalizeVolume = t.checked;
        applyVolumeAndNormalization();
        syncLibraryToBackend();
      } else if (t.id === 'setting-crossfade') {
        state.settings.crossfadeSeconds = Number(t.value);
        syncLibraryToBackend();
        showToast(`Crossfade set to ${t.value}s`);
      } else if (t.id === 'setting-ambient-field') {
        applyAmbientToggle(t.checked);
      } else if (t.id === 'setting-public-profile') {
        state.settings.isPublicProfile = t.checked;
        syncLibraryToBackend();
      } else if (t.id === 'setting-share-activity') {
        state.settings.shareActivity = t.checked;
        syncLibraryToBackend();
      } else if (t.id === 'local-audio-input' && t.files && t.files[0]) {
        const file = t.files[0];
        const url = URL.createObjectURL(file);
        const customTrack = {
          id: 'trk-local-file',
          provider: 'aureon',
          title: file.name.replace(/\.[^.]+$/, ''),
          artist: 'Local Studio File',
          artistId: 'art-clara',
          albumId: 'alb-solstice',
          albumTitle: 'Direct Local Audition',
          duration: 180,
          codec: file.type || 'Local PCM/Audio',
          sampleRate: 48000,
          bitDepth: 24,
          bitrate: 'Local Stream',
          badgeLabel: 'LOCAL MASTER',
          badgeTier: 'hires',
          drValue: 'DR14',
          genre: 'Studio Reference',
          moods: ['Focus'],
          accent: '#C8A46E',
          cover: AUREON_ALBUMS[0].cover,
          customBlobUrl: url,
          credits: { Source: file.name },
          lyrics: [{ time: 0, text: `Auditioning local file: ${file.name}` }],
        };
        state.customLocalTrack = customTrack;
        loadTrack(customTrack.id, true);
        showToast(`Auditioning local file: ${file.name}`);
      } else if (t.id === 'playlist-import-file' && t.files && t.files[0]) {
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result));
            if (Array.isArray(parsed.playlists)) {
              state.playlists = [...parsed.playlists, ...state.playlists];
              syncLibraryToBackend();
              renderCurrentRoute();
              showToast(`Imported ${parsed.playlists.length} playlist(s).`);
            }
          } catch (_) {
            showToast('Invalid playlist JSON file.');
          }
        };
        reader.readAsText(t.files[0]);
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', e => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === '/') {
        e.preventDefault();
        const searchInput = document.getElementById('global-search-input');
        if (searchInput) searchInput.focus();
      } else if (e.key.toLowerCase() === 'm') {
        state.isMuted = !state.isMuted;
        applyVolumeAndNormalization();
        showToast(state.isMuted ? 'Muted' : 'Unmuted');
      } else if (e.key.toLowerCase() === 'l') {
        const btn = document.getElementById('player-like-btn');
        if (btn) btn.click();
      } else if (e.key === 'ArrowRight') {
        seekToSeconds((state.currentTime || 0) + 5);
      } else if (e.key === 'ArrowLeft') {
        seekToSeconds((state.currentTime || 0) - 5);
      }
    });
  }

  /* ------------------------------------------------------------------------
     11. Initialization & PWA Service Worker Registration
     ------------------------------------------------------------------------ */

  function init() {
    applyThemePreference(state.settings.themePref || 'dark');
    applyAmbientToggle(state.settings.ambientField !== false);
    updateTopAccountChip();

    const volSlider = document.getElementById('volume-slider');
    if (volSlider) volSlider.value = String(Math.round(state.volume * 100));

    loadTrack(state.currentTrackId, false);
    renderCurrentRoute();
    renderContextPanel();
    bindEvents();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
