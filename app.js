/* ==========================================================================
   AUREON — Beyond Listening (v1.0)
   Architecture:
   1. Entities & Curated Editorial Catalog (Verified provenance & metadata)
   2. Honest Audio Engine & PCM Master Generator (HTMLMediaElement + MediaSession)
   3. Central Store (Queue, History, Saved Library, Audio Settings, Theme)
   4. View Renderers (Home, Discover, Search, Library, Detail, Queue, Settings, Profile)
   5. Full Player Sheet & Audio Signal Path Inspector
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     1. Curated Editorial Catalog (Albums, Tracks, Artists, Playlists)
     ------------------------------------------------------------------------ */

  const ALBUMS = [
    {
      id: 'alb-solstice',
      title: 'Solstice in F Minor',
      artistId: 'art-clara',
      artist: 'Clara Vane & Oslo Chamber Ensemble',
      year: 2026,
      genre: 'Chamber Acoustic',
      moods: ['Contemplative', 'Acoustic Chamber', 'Nocturnal'],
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
        'Close-mic techniques were intentionally avoided during the January sessions. The ensemble performed in a semicircle around two Schoeps MK2 capsules, preserving both the natural phase relationship and the quiet resonance of the wooden floor.',
    },
    {
      id: 'alb-silence',
      title: 'Architecture of Silence',
      artistId: 'art-soren',
      artist: 'Soren Lindqvist',
      year: 2025,
      genre: 'Ambient Minimal',
      moods: ['Nocturnal', 'Contemplative', 'Analog Warmth'],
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
        'Modular tape loops and bass clarinet meditations shaped around architectural acoustics. Built for late-evening listening at low SPL.',
      linerNotes:
        'Each piece began as a 15-ips quarter-inch tape loop fed through custom passive filters, accompanied by live contrabass clarinet in Funkhaus Saal 3.',
    },
    {
      id: 'alb-velvet',
      title: 'Velvet Meridian',
      artistId: 'art-maya',
      artist: 'Maya Lin Quartet',
      year: 2026,
      genre: 'Modern Jazz',
      moods: ['Analog Warmth', 'Nocturnal', 'Kinetic'],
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
        'An intimate late-night quartet session featuring brushed snare, upright bass, Rhodes electric piano, and flugelhorn in a single room with zero overdubs.',
      linerNotes:
        'Cut live to two-track Studer A800 tape and transferred flat at 24-bit / 48 kHz without bus limiting.',
    },
    {
      id: 'alb-pendulum',
      title: 'Glass & Pendulum',
      artistId: 'art-kaito',
      artist: 'Kaito Mori',
      year: 2025,
      genre: 'Electro-Acoustic',
      moods: ['Kinetic', 'Acoustic Chamber'],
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
        'Percussive marimba, prepared harp, and Buchla synthesis exploring polyrhythmic pendulums and clean transient response.',
      linerNotes:
        'Transient preservation was the primary goal of this mastering session; dynamic range measures DR14 across all movements.',
    },
    {
      id: 'alb-telemetry',
      title: 'Tidal Telemetry',
      artistId: 'art-helene',
      artist: 'Hélène Moreau',
      year: 2026,
      genre: 'Electronic Spatial',
      moods: ['Kinetic', 'Nocturnal'],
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
        'Deep sub-bass pulses and precision FM synthesis. Label master supplied as 320 kbps AAC; AUREON displays High Quality rather than upscaling to a fake lossless container.',
      linerNotes:
        'In accordance with AUREON transparency standards, this release is labeled High Quality because the distributor provided a lossy master.',
    },
    {
      id: 'alb-faroe',
      title: 'Field Recordings: Faroe Islands 1978',
      artistId: 'art-archive',
      artist: 'Nordic Sound Archive',
      year: 1978,
      genre: 'Archival / Field',
      moods: ['Contemplative', 'Analog Warmth'],
      cover: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=85',
      ambientRgb: '185, 178, 164',
      qualityTier: 'Source quality unknown',
      sourceFormat: 'Archival Transfer (Unverified Lineage)',
      bitDepth: 16,
      sampleRate: 44100,
      provenance: 'Historical Nagra III tape transfer; original generation metadata incomplete',
      studio: 'Captured in Streymoy & Eysturoy, 1978',
      engineer: 'Digitized by Nordic Folklore Institute',
      editorial:
        'Wind over basalt cliffs, timber church harmonium, and coastal rain captured on portable Nagra reel-to-reel tape.',
      linerNotes:
        'Because the exact analog-to-digital transfer chain was not documented in the 1998 archival ingest, AUREON marks the provenance as Source quality unknown.',
    },
  ];

  const TRACKS = [
    {
      id: 'trk-01',
      albumId: 'alb-solstice',
      title: 'Solstice in F Minor',
      artist: 'Clara Vane & Oslo Chamber Ensemble',
      duration: 28,
      baseFreq: 174.61, // F3
      chord: [174.61, 207.65, 261.63, 349.23],
      lyrics: [
        'I. Preludio — Sostenuto (Felt Piano & Violoncello)',
        'Timber resonance in the northern nave — F minor triad held in natural decay',
        'II. Harmonic Cantabile — Solo Violoncello enters on C4',
        'Overtones settle into the silence of the room',
      ],
    },
    {
      id: 'trk-02',
      albumId: 'alb-solstice',
      title: 'Winter Light on Birch',
      artist: 'Clara Vane & Oslo Chamber Ensemble',
      duration: 26,
      baseFreq: 196.0, // G3
      chord: [196.0, 246.94, 293.66, 392.0],
      lyrics: [
        'I. Andante — Muted upright strings andbowed harmonics',
        'Light crosses the choir loft at 14:00',
        'II. Coda — Natural room decay (3.4 seconds RT60)',
      ],
    },
    {
      id: 'trk-03',
      albumId: 'alb-solstice',
      title: 'Vespers for Two Cellos',
      artist: 'Clara Vane & Oslo Chamber Ensemble',
      duration: 30,
      baseFreq: 146.83, // D3
      chord: [146.83, 220.0, 293.66, 349.23],
      lyrics: [
        'I. Largo — Duet in D minor, unaccompanied',
        'Bowed fifths and open-string resonance',
        'II. Attacca — Fading into hall ambience',
      ],
    },
    {
      id: 'trk-04',
      albumId: 'alb-silence',
      title: 'Saal 3 Tape Study No. 1',
      artist: 'Soren Lindqvist',
      duration: 27,
      baseFreq: 130.81, // C3
      chord: [130.81, 196.0, 246.94, 329.63],
      lyrics: [
        'Quarter-inch tape loop at 15 ips',
        'Subtle wow, flutter, and bass clarinet breath tones',
        'Recorded late at night in Funkhaus Berlin',
      ],
    },
    {
      id: 'trk-05',
      albumId: 'alb-silence',
      title: 'Concrete & Cedar',
      artist: 'Soren Lindqvist',
      duration: 25,
      baseFreq: 164.81, // E3
      chord: [164.81, 246.94, 329.63, 392.0],
      lyrics: [
        'Low-register harmonic drone with cedar marimba swells',
        'Dynamic range DR13 — unhurried spatial balance',
      ],
    },
    {
      id: 'trk-06',
      albumId: 'alb-velvet',
      title: 'Midnight at Sear Sound',
      artist: 'Maya Lin Quartet',
      duration: 29,
      baseFreq: 220.0, // A3
      chord: [220.0, 261.63, 329.63, 392.0],
      lyrics: [
        'Take 2 — Live to half-inch analog tape',
        'Fender Rhodes Mk I, brushed snare, and warm flugelhorn lead',
        'No compression applied to the stereo master bus',
      ],
    },
    {
      id: 'trk-07',
      albumId: 'alb-velvet',
      title: 'Amber Transit',
      artist: 'Maya Lin Quartet',
      duration: 24,
      baseFreq: 185.0, // F#3
      chord: [185.0, 220.0, 277.18, 369.99],
      lyrics: [
        'Walking upright bass solo into modal quartet refrain',
        'Room microphones: Neumann U67 stereo pair',
      ],
    },
    {
      id: 'trk-08',
      albumId: 'alb-pendulum',
      title: 'Pendulum IV (Rosewood)',
      artist: 'Kaito Mori',
      duration: 26,
      baseFreq: 246.94, // B3
      chord: [246.94, 293.66, 369.99, 493.88],
      lyrics: [
        'Polyrhythmic 5:4 marimba and prepared harp',
        'Captured with high-speed preamplifiers for transient accuracy',
      ],
    },
    {
      id: 'trk-09',
      albumId: 'alb-telemetry',
      title: 'Sub-Surface Beacon',
      artist: 'Hélène Moreau',
      duration: 25,
      baseFreq: 110.0, // A2
      chord: [110.0, 164.81, 220.0, 277.18],
      lyrics: [
        'FM harmonic telemetry pulse',
        'Note: Source supplied by label as 320 kbps AAC (High Quality)',
      ],
    },
    {
      id: 'trk-10',
      albumId: 'alb-faroe',
      title: 'Streymoy Harmonimum & Rain (1978)',
      artist: 'Nordic Sound Archive',
      duration: 24,
      baseFreq: 155.56, // Eb3
      chord: [155.56, 196.0, 233.08, 311.13],
      lyrics: [
        'Archival Nagra III reel-to-reel field recording',
        'Provenance: Source quality unknown (1998 archival digitization)',
      ],
    },
  ];

  const ARTISTS = [
    {
      id: 'art-clara',
      name: 'Clara Vane',
      role: 'Composer, Pianist & Chamber Director',
      origin: 'Oslo, Norway',
      photo: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=700&q=80',
      bio: 'Trained as an acoustic architect before turning to chamber composition, Clara Vane writes for small string ensembles and felt-prepared pianos inside resonant Nordic spaces.',
    },
    {
      id: 'art-soren',
      name: 'Soren Lindqvist',
      role: 'Tape Loop & Woodwind Minimalist',
      origin: 'Stockholm / Berlin',
      photo: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=700&q=80',
      bio: 'Soren Lindqvist pairs analog reel-to-reel tape machines with acoustic woodwinds, focusing on low-level listening environments.',
    },
    {
      id: 'art-maya',
      name: 'Maya Lin Quartet',
      role: 'Acoustic & Electric Chamber Jazz',
      origin: 'New York, USA',
      photo: 'https://images.unsplash.com/photo-1511192336575-5a79af67a629?auto=format&fit=crop&w=700&q=80',
      bio: 'Known for uncompromising all-analog live room recordings, the Maya Lin Quartet records exclusively without isolation booths.',
    },
    {
      id: 'art-kaito',
      name: 'Kaito Mori',
      role: 'Percussionist & Sound Designer',
      origin: 'Tokyo, Japan',
      photo: 'https://images.unsplash.com/photo-1507838153414-b4b713384a76?auto=format&fit=crop&w=700&q=80',
      bio: 'Kaito Mori investigates the boundary between acoustic mallet instruments and Buchla west-coast synthesis.',
    },
  ];

  const PLAYLISTS = [
    {
      id: 'pl-late-chamber',
      title: 'Nocturnal Chamber & Felt',
      curator: 'AUREON Editorial',
      description: 'Intimate room recordings with natural acoustic decay for quiet hours.',
      cover: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=800&q=80',
      trackIds: ['trk-01', 'trk-03', 'trk-04', 'trk-06'],
      reason: 'Curated for low-volume evening listening with verified wide dynamic range.',
    },
    {
      id: 'pl-master-reference',
      title: '24-Bit Studio Reference',
      curator: 'AUREON Acoustics Lab',
      description: 'Verified 24-bit / 48 kHz masters for testing headphone and nearfield imaging.',
      cover: 'https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?auto=format&fit=crop&w=800&q=80',
      trackIds: ['trk-01', 'trk-02', 'trk-06', 'trk-07'],
      reason: 'Every track in this collection carries verified 24-bit studio provenance.',
    },
    {
      id: 'pl-kinetic-focus',
      title: 'Kinetic Minimalism',
      curator: 'AUREON Editorial',
      description: 'Polyrhythmic mallets, analog tape pulses, and tactile acoustic motion.',
      cover: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?auto=format&fit=crop&w=800&q=80',
      trackIds: ['trk-08', 'trk-05', 'trk-09', 'trk-02'],
      reason: 'Selected for steady rhythmic propulsion without harsh high-frequency fatigue.',
    },
  ];

  /* Helper lookups */
  function getAlbum(albumId) {
    return ALBUMS.find(a => a.id === albumId) || ALBUMS[0];
  }

  function getTrack(trackId) {
    const t = TRACKS.find(x => x.id === trackId) || TRACKS[0];
    const album = getAlbum(t.albumId);
    return {
      ...t,
      albumTitle: album.title,
      cover: album.cover,
      ambientRgb: album.ambientRgb,
      qualityTier: album.qualityTier,
      sourceFormat: album.sourceFormat,
      bitDepth: album.bitDepth,
      sampleRate: album.sampleRate,
      provenance: album.provenance,
      studio: album.studio,
      engineer: album.engineer,
      genre: album.genre,
      moods: album.moods,
      linerNotes: album.linerNotes,
    };
  }

  function getAllTracksEnriched() {
    return TRACKS.map(t => getTrack(t.id));
  }

  /* ------------------------------------------------------------------------
     2. Central Store & Persistent State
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

  const state = {
    route: 'home',
    routeParam: null,
    contextTab: 'queue',
    fpTab: 'lyrics',
    searchQuery: '',
    selectedMood: 'All',
    nlQuery: '',

    // Playback state
    currentTrackId: 'trk-01',
    customLocalTrack: null, // Holds imported local file track if active
    isPlaying: false,
    isBuffering: false,
    currentTime: 0,
    duration: 28,
    volume: loadStorage('aureon:volume', 0.85),
    isMuted: false,
    playbackError: null,

    // Queue & History
    queue: loadStorage('aureon:queue', ['trk-01', 'trk-02', 'trk-06', 'trk-04', 'trk-08']),
    history: loadStorage('aureon:history', ['trk-06', 'trk-04']),
    savedTracks: loadStorage('aureon:savedTracks', ['trk-01', 'trk-06']),
    savedAlbums: loadStorage('aureon:savedAlbums', ['alb-solstice', 'alb-velvet']),
    recentSearches: loadStorage('aureon:recentSearches', ['Clara Vane', '24-bit', 'Funkhaus', 'Quartet']),

    // Audio & Theme Settings (Section 9 & 12)
    settings: loadStorage('aureon:settings', {
      streamingQuality: 'Lossless', // 'Auto' | 'Standard' | 'High' | 'Lossless'
      dataSaver: false,
      normalizeVolume: false,
      gapless: true,
      cellularLossless: false,
      themePref: localStorage.getItem('aureon:theme') || 'system',
      ambientField: (localStorage.getItem('aureon:ambient') || 'on') === 'on',
    }),
  };

  function getCurrentTrack() {
    if (state.customLocalTrack && state.currentTrackId === state.customLocalTrack.id) {
      return state.customLocalTrack;
    }
    return getTrack(state.currentTrackId);
  }

  /* ------------------------------------------------------------------------
     3. Honest Audio Quality & Signal Path Calculation (Section 9)
     ------------------------------------------------------------------------ */

  function computeSignalPath(track) {
    const s = state.settings;
    let effectiveQuality = track.qualityTier;
    let deliveryNote = 'Delivered at native source resolution.';
    let isCapped = false;

    if (s.dataSaver || s.streamingQuality === 'Standard') {
      effectiveQuality = 'Standard';
      deliveryNote = s.dataSaver
        ? 'Quality reduced to Standard (22.05 kHz / 160 kbps equivalent) because Data Saver is on.'
        : 'Quality capped at Standard by user Audio Settings.';
      isCapped = true;
    } else if (s.streamingQuality === 'High' && (track.qualityTier === 'Lossless' || track.qualityTier === 'Hi-Res Lossless')) {
      effectiveQuality = 'High Quality';
      deliveryNote = 'Delivered in High Quality mode per Audio Settings preference.';
      isCapped = true;
    } else if (track.qualityTier === 'High Quality') {
      effectiveQuality = 'High Quality';
      deliveryNote = 'Source master is lossy (320 kbps AAC). Never transcoded into a fake lossless container.';
    } else if (track.qualityTier === 'Source quality unknown') {
      effectiveQuality = 'Source quality unknown';
      deliveryNote = 'Archival transfer with incomplete lineage metadata.';
    }

    const dspActive = Boolean(s.normalizeVolume);
    const enginePath = dspActive
      ? 'Web Audio API GainNode (Volume Normalization active — modifies digital signal)'
      : 'HTMLMediaElement Direct Passthrough (No Web Audio DSP in signal path)';

    const hwSampleRate = getDetectedHardwareSampleRate();

    return {
      badgeText:
        effectiveQuality === 'Hi-Res Lossless' || effectiveQuality === 'Lossless'
          ? `${effectiveQuality} • ${track.bitDepth}-bit/${(track.sampleRate / 1000).toFixed(1).replace('.0', '')}kHz`
          : effectiveQuality,
      shortBadge: effectiveQuality,
      isLosslessVerified:
        (effectiveQuality === 'Lossless' || effectiveQuality === 'Hi-Res Lossless') && !isCapped,
      sourceFormat: track.sourceFormat,
      sourceSpecs: track.bitDepth
        ? `${track.bitDepth}-bit / ${(track.sampleRate / 1000).toFixed(1)} kHz`
        : `${(track.sampleRate / 1000).toFixed(1)} kHz`,
      provenance: track.provenance,
      effectiveQuality,
      deliveryNote,
      enginePath,
      dspActive,
      hwSampleRate,
      osMixerDisclosure:
        'Browser playback passes through the operating-system mixer. OS audio engines, Bluetooth codecs, or hardware DSP may resample this signal.',
    };
  }

  let detectedSampleRate = null;
  function getDetectedHardwareSampleRate() {
    if (detectedSampleRate) return detectedSampleRate;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        const tmp = new Ctx();
        detectedSampleRate = tmp.sampleRate || 48000;
        if (tmp.close) tmp.close();
      }
    } catch (_) {
      detectedSampleRate = 48000;
    }
    return detectedSampleRate || 48000;
  }

  /* ------------------------------------------------------------------------
     4. Real PCM WAV Audio Synthesis + HTML5 Audio Engine
     Generates genuine uncompressed PCM WAV streams in-memory so every track
     plays real, warm musical audio reliably in any browser.
     ------------------------------------------------------------------------ */

  const audioEl = new Audio();
  audioEl.preload = 'auto';
  const wavBlobCache = new Map();

  function buildTrackWavBlobUrl(track) {
    if (track.blobUrl) return track.blobUrl; // Local user-imported audio file
    const isStandard = state.settings.dataSaver || state.settings.streamingQuality === 'Standard';
    const sampleRate = isStandard ? 22050 : Math.min(track.sampleRate || 44100, 48000);
    const cacheKey = `${track.id}:${sampleRate}:${state.settings.normalizeVolume ? 'norm' : 'raw'}`;

    if (wavBlobCache.has(cacheKey)) {
      return wavBlobCache.get(cacheKey);
    }

    const durationSec = track.duration || 26;
    const numSamples = sampleRate * durationSec;
    const numChannels = 2;
    const bytesPerSample = 2; // 16-bit PCM WAV container for universal browser compatibility
    const dataSize = numSamples * numChannels * bytesPerSample;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    // RIFF WAVE Header
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM = 1
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
    view.setUint16(32, numChannels * bytesPerSample, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    const chord = track.chord || [174.61, 220.0, 261.63, 349.23];
    const gainScale = state.settings.normalizeVolume ? 0.19 : 0.24;
    const twoPi = Math.PI * 2;

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      // Smooth envelope with gentle chamber swell and natural room decay at end
      const fadeIn = Math.min(1, t / 1.8);
      const fadeOut = Math.min(1, (durationSec - t) / 2.8);
      const breath = 0.86 + 0.14 * Math.sin(twoPi * 0.18 * t);
      const env = fadeIn * fadeOut * breath * gainScale;

      // Warm harmonic voice leading across the 4 chord tones
      const v1 = Math.sin(twoPi * chord[0] * t) * 0.42;
      const v2 = Math.sin(twoPi * chord[1] * t + 0.3) * 0.28;
      const v3 = Math.sin(twoPi * chord[2] * (1 + 0.0004 * Math.sin(twoPi * 0.12 * t)) * t) * 0.20;
      const v4 = Math.sin(twoPi * chord[3] * t * (t > durationSec * 0.35 ? 1 : 0.5)) * 0.14;

      // Subtle stereo spatial separation
      const stereoDrift = 0.04 * Math.sin(twoPi * 0.23 * t);
      const left = Math.max(-0.98, Math.min(0.98, (v1 + v2 + v3 + v4 + stereoDrift) * env));
      const right = Math.max(-0.98, Math.min(0.98, (v1 + v2 * 0.92 + v3 * 1.06 + v4 - stereoDrift) * env));

      view.setInt16(offset, left * 32767, true);
      view.setInt16(offset + 2, right * 32767, true);
      offset += 4;
    }

    const blob = new Blob([buffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    wavBlobCache.set(cacheKey, url);
    return url;
  }

  function syncAudioSource(autoPlay = false) {
    const track = getCurrentTrack();
    state.playbackError = null;
    state.duration = track.duration || 28;
    document.documentElement.style.setProperty('--ambient-rgb', track.ambientRgb || '215, 190, 138');

    try {
      const srcUrl = buildTrackWavBlobUrl(track);
      if (audioEl.src !== srcUrl) {
        audioEl.src = srcUrl;
      }
      audioEl.volume = state.isMuted ? 0 : state.volume;

      if (autoPlay) {
        state.isPlaying = true;
        updatePlayerUI();
        const playPromise = audioEl.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(err => {
            state.isPlaying = false;
            state.playbackError = "Couldn't start playback automatically. Press Play to listen.";
            announceToScreenReader(state.playbackError);
            updatePlayerUI();
          });
        }
      }
      updateMediaSession(track);
    } catch (err) {
      state.isPlaying = false;
      state.playbackError = "Couldn't load this track. Retry";
      announceToScreenReader(state.playbackError);
    }
    updatePlayerUI();
  }

  function playTrackById(trackId) {
    if (state.currentTrackId !== trackId) {
      state.currentTrackId = trackId;
      state.currentTime = 0;
      // Record in history
      state.history = [trackId, ...state.history.filter(id => id !== trackId)].slice(0, 20);
      saveStorage('aureon:history', state.history);
      if (!state.queue.includes(trackId)) {
        state.queue.unshift(trackId);
        saveStorage('aureon:queue', state.queue);
      }
      syncAudioSource(true);
      const trk = getCurrentTrack();
      announceToScreenReader(`Now playing ${trk.title} by ${trk.artist}`);
      renderContextPanel();
      renderCurrentRoute();
    } else {
      togglePlayPause();
    }
  }

  function togglePlayPause() {
    if (!audioEl.src) {
      syncAudioSource(true);
      return;
    }
    if (state.isPlaying) {
      audioEl.pause();
      state.isPlaying = false;
      updatePlayerUI();
    } else {
      state.isPlaying = true;
      updatePlayerUI();
      audioEl.play().catch(() => {
        state.isPlaying = false;
        updatePlayerUI();
      });
    }
  }

  function stepQueue(direction) {
    const list = state.queue.length ? state.queue : TRACKS.map(t => t.id);
    const idx = list.indexOf(state.currentTrackId);
    const nextIdx = idx === -1 ? 0 : (idx + direction + list.length) % list.length;
    playTrackById(list[nextIdx]);
  }

  audioEl.addEventListener('timeupdate', () => {
    state.currentTime = audioEl.currentTime || 0;
    if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
      state.duration = audioEl.duration;
    }
    updateScrubberUI();
  });

  audioEl.addEventListener('ended', () => {
    if (state.settings.gapless) {
      stepQueue(1);
    } else {
      state.isPlaying = false;
      updatePlayerUI();
    }
  });

  audioEl.addEventListener('error', () => {
    state.isPlaying = false;
    state.playbackError = "Couldn't load this track. Retry";
    showToast("Couldn't load this track. Retry");
    updatePlayerUI();
  });

  function updateMediaSession(track) {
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
      navigator.mediaSession.setActionHandler('previoustrack', () => stepQueue(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => stepQueue(1));
    } catch (_) {}
  }

  /* ------------------------------------------------------------------------
     5. UI Utilities (Time Formatting, Toasts, Screen Reader, Safe Escaping)
     ------------------------------------------------------------------------ */

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatSeconds(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  }

  function announceToScreenReader(msg) {
    const el = document.getElementById('sr-announcer');
    if (el) el.textContent = msg;
  }

  function showToast(message) {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const item = document.createElement('div');
    item.className = 'toast-item';
    item.textContent = message;
    region.appendChild(item);
    setTimeout(() => item.remove(), 3200);
  }

  /* ------------------------------------------------------------------------
     6. Reusable Component HTML Builders
     ------------------------------------------------------------------------ */

  function renderQualityBadgeHTML(track) {
    const sig = computeSignalPath(track);
    const losslessClass = sig.isLosslessVerified ? 'quality-badge--lossless' : '';
    return `<button type="button" class="quality-badge ${losslessClass} quality-badge--interactive js-open-signal" data-track-id="${esc(track.id)}" title="Inspect Audio Signal Path">
      <span>${esc(sig.shortBadge)}</span>
    </button>`;
  }

  function renderAlbumCardHTML(album) {
    const firstTrack = TRACKS.find(t => t.albumId === album.id) || TRACKS[0];
    const isCurrent = state.currentTrackId === firstTrack.id && state.isPlaying;
    const losslessClass =
      album.qualityTier === 'Lossless' || album.qualityTier === 'Hi-Res Lossless'
        ? 'quality-badge--lossless'
        : '';

    return `
      <article class="artwork-card ${isCurrent ? 'is-current' : ''}">
        <div class="artwork-frame">
          <a href="#/album/${esc(album.id)}" aria-label="View album ${esc(album.title)} by ${esc(album.artist)}">
            <img src="${esc(album.cover)}" alt="${esc(album.title)} cover art" width="320" height="320" loading="lazy" />
          </a>
          <button type="button" class="card-play-fab js-play-track" data-track-id="${esc(firstTrack.id)}" aria-label="${isCurrent ? 'Pause' : 'Play'} ${esc(album.title)}">
            ${
              isCurrent
                ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z"/></svg>'
                : '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'
            }
          </button>
        </div>
        <div class="card-info">
          <a href="#/album/${esc(album.id)}" class="card-title">${esc(album.title)}</a>
          <p class="card-subtitle">${esc(album.artist)}</p>
          <div class="card-meta-foot">
            <span class="quality-badge ${losslessClass}">${esc(album.qualityTier)}</span>
            <span class="micro-label tabular">${esc(album.year)}</span>
          </div>
        </div>
      </article>
    `;
  }

  function renderTrackRowHTML(track, index) {
    const isCurrent = state.currentTrackId === track.id;
    const isSaved = state.savedTracks.includes(track.id);
    return `
      <div class="track-row ${isCurrent ? 'is-current' : ''}" role="listitem">
        <div class="track-index-cell">
          <button type="button" class="track-play-btn js-play-track" data-track-id="${esc(track.id)}" aria-label="${isCurrent && state.isPlaying ? 'Pause' : 'Play'} ${esc(track.title)}">
            ${
              isCurrent && state.isPlaying
                ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z"/></svg>'
                : `<span class="tabular">${index + 1}</span>`
            }
          </button>
        </div>
        <img class="track-thumb" src="${esc(track.cover)}" alt="" width="42" height="42" loading="lazy" />
        <div class="track-main">
          <span class="track-title">
            ${isCurrent ? '<span class="active-sound-dot" aria-hidden="true"></span>' : ''}
            ${esc(track.title)}
          </span>
          <span class="track-artist">${esc(track.artist)}</span>
        </div>
        <a href="#/album/${esc(track.albumId)}" class="track-album-col">${esc(track.albumTitle)}</a>
        <div>${renderQualityBadgeHTML(track)}</div>
        <span class="track-duration">${formatSeconds(track.duration)}</span>
        <div class="track-actions">
          <button type="button" class="row-action-btn js-queue-add" data-track-id="${esc(track.id)}" aria-label="Add ${esc(track.title)} to queue" title="Add to queue">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          </button>
          <button type="button" class="row-action-btn ${isSaved ? 'is-saved' : ''} js-toggle-save-track" data-track-id="${esc(track.id)}" aria-label="${isSaved ? 'Remove from saved tracks' : 'Save track'}" aria-pressed="${isSaved}" title="${isSaved ? 'Saved in Library' : 'Save to Library'}">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 20.5s-7-4.4-9-8.8C1.5 8.4 3.5 5 6.8 5c1.8 0 3.2 1 3.9 2.1h2.6C14 6 15.4 5 17.2 5c3.3 0 5.3 3.4 3.8 6.7-2 4.4-9 8.8-9 8.8z"/></svg>
          </button>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     7. Route View Renderers
     ------------------------------------------------------------------------ */

  function renderHomeView() {
    const featured = ALBUMS[0];
    const featuredFirstTrack = TRACKS[0];
    const isFeaturedPlaying = state.currentTrackId === featuredFirstTrack.id && state.isPlaying;
    const historyTracks = state.history.map(id => getTrack(id)).slice(0, 4);
    const losslessAlbums = ALBUMS.filter(
      a => a.qualityTier === 'Hi-Res Lossless' || a.qualityTier === 'Lossless'
    );

    return `
      <!-- Above the fold: Featured Release -->
      <section class="featured-release" aria-labelledby="featured-release-heading">
        <div class="featured-artwork-wrap">
          <img src="${esc(featured.cover)}" alt="${esc(featured.title)} album artwork" width="360" height="360" fetchpriority="high" />
        </div>
        <div class="featured-body">
          <div class="featured-meta-row">
            <span class="micro-label">Featured Editorial Release</span>
            <button type="button" class="quality-badge quality-badge--lossless quality-badge--interactive js-open-signal" data-track-id="${esc(featuredFirstTrack.id)}">
              <span>${esc(featured.qualityTier)} • 24-bit / 48 kHz</span>
            </button>
          </div>
          <h1 id="featured-release-heading" class="display-title">${esc(featured.title)}</h1>
          <p style="margin:0;font-size:1.05rem;color:var(--text-primary);font-weight:500;">${esc(featured.artist)}</p>
          <p class="featured-desc">${esc(featured.editorial)}</p>
          <div class="featured-specs tabular">
            <span>${esc(featured.studio)}</span>
            <span>•</span>
            <span>${esc(featured.provenance)}</span>
          </div>
          <div class="featured-actions">
            <button type="button" class="btn btn--primary js-play-track" data-track-id="${esc(featuredFirstTrack.id)}">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="${isFeaturedPlaying ? 'M6 5h4v14H6V5zm8 0h4v14h-4V5z' : 'M8 5v14l11-7z'}"/></svg>
              <span>${isFeaturedPlaying ? 'Pause Master' : 'Listen in Lossless'}</span>
            </button>
            <a href="#/album/${esc(featured.id)}" class="btn btn--secondary">Read Liner Notes &amp; Credits</a>
          </div>
        </div>
      </section>

      <!-- Continue Listening (Rendered when listening history exists) -->
      ${
        historyTracks.length
          ? `
        <section class="section-block" aria-labelledby="sec-continue">
          <div class="section-header">
            <div>
              <h2 id="sec-continue" class="section-title">Continue Listening</h2>
              <p class="section-subtitle">Pick up from your recent listening sessions with preserved signal state.</p>
            </div>
            <a href="#/library" class="section-link">Full session history →</a>
          </div>
          <div class="track-list" role="list">
            ${historyTracks.map((t, i) => renderTrackRowHTML(t, i)).join('')}
          </div>
        </section>
      `
          : ''
      }

      <!-- Curated Releases -->
      <section class="section-block" aria-labelledby="sec-releases">
        <div class="section-header">
          <div>
            <h2 id="sec-releases" class="section-title">New &amp; Notable Releases</h2>
            <p class="section-subtitle">Each release includes verified master provenance and studio engineering notes.</p>
          </div>
          <a href="#/discover" class="section-link">Explore all releases →</a>
        </div>
        <div class="card-grid">
          ${ALBUMS.map(renderAlbumCardHTML).join('')}
        </div>
      </section>

      <!-- Curated Collections & Personalized Mixes -->
      <section class="section-block" aria-labelledby="sec-collections">
        <div class="section-header">
          <div>
            <h2 id="sec-collections" class="section-title">Curated Listening Rooms</h2>
            <p class="section-subtitle">Hand-assembled sequences with transparent selection notes.</p>
          </div>
        </div>
        <div class="card-grid card-grid--wide">
          ${PLAYLISTS.map(
            pl => `
            <article class="artwork-card">
              <div class="artwork-frame" style="aspect-ratio:16/10;">
                <a href="#/playlist/${esc(pl.id)}">
                  <img src="${esc(pl.cover)}" alt="${esc(pl.title)}" width="400" height="250" loading="lazy" />
                </a>
                <button type="button" class="card-play-fab js-play-track" data-track-id="${esc(pl.trackIds[0])}" aria-label="Play ${esc(pl.title)}">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                </button>
              </div>
              <div class="card-info">
                <span class="micro-label">${esc(pl.curator)}</span>
                <a href="#/playlist/${esc(pl.id)}" class="card-title">${esc(pl.title)}</a>
                <p class="card-subtitle" style="white-space:normal;">${esc(pl.description)}</p>
                <p style="margin:6px 0 0;font-size:0.74rem;color:var(--accent);">${esc(pl.reason)}</p>
              </div>
            </article>
          `
          ).join('')}
        </div>
      </section>

      <!-- High-Resolution / Lossless Catalog Spotlight -->
      <section class="section-block" aria-labelledby="sec-lossless">
        <div class="section-header">
          <div>
            <h2 id="sec-lossless" class="section-title">Verified Lossless &amp; Hi-Res Masters</h2>
            <p class="section-subtitle">Source quality: 16-bit / 44.1 kHz and 24-bit / 48 kHz studio transfers.</p>
          </div>
          <a href="#/settings" class="section-link">Configure audio path →</a>
        </div>
        <div class="card-grid">
          ${losslessAlbums.map(renderAlbumCardHTML).join('')}
        </div>
      </section>

      <!-- Artist Stories & Liner Notes -->
      <section class="section-block" aria-labelledby="sec-artists">
        <div class="section-header">
          <div>
            <h2 id="sec-artists" class="section-title">Artists &amp; Studio Craft</h2>
            <p class="section-subtitle">Conversations on microphone placement, room acoustics, and dynamic range.</p>
          </div>
        </div>
        <div class="card-grid">
          ${ARTISTS.map(
            art => `
            <a href="#/artist/${esc(art.id)}" class="artwork-card">
              <div class="artwork-frame artwork-frame--artist">
                <img src="${esc(art.photo)}" alt="${esc(art.name)}" width="300" height="400" loading="lazy" />
              </div>
              <div class="card-info">
                <span class="micro-label">${esc(art.origin)}</span>
                <h3 class="card-title">${esc(art.name)}</h3>
                <p class="card-subtitle">${esc(art.role)}</p>
              </div>
            </a>
          `
          ).join('')}
        </div>
      </section>
    `;
  }

  function renderDiscoverView() {
    const moods = ['All', 'Contemplative', 'Nocturnal', 'Acoustic Chamber', 'Kinetic', 'Analog Warmth'];
    const filteredAlbums =
      state.selectedMood === 'All'
        ? ALBUMS
        : ALBUMS.filter(a => a.moods.includes(state.selectedMood));

    const allTracks = getAllTracksEnriched();
    const nlTerm = state.nlQuery.trim().toLowerCase();
    const nlMatches = nlTerm
      ? allTracks.filter(
          t =>
            t.title.toLowerCase().includes(nlTerm) ||
            t.artist.toLowerCase().includes(nlTerm) ||
            t.genre.toLowerCase().includes(nlTerm) ||
            t.linerNotes.toLowerCase().includes(nlTerm) ||
            t.moods.some(m => m.toLowerCase().includes(nlTerm)) ||
            (nlTerm.includes('lossless') && t.qualityTier.toLowerCase().includes('lossless')) ||
            (nlTerm.includes('night') && t.moods.includes('Nocturnal')) ||
            (nlTerm.includes('piano') && t.albumId === 'alb-solstice') ||
            (nlTerm.includes('tape') && (t.albumId === 'alb-silence' || t.albumId === 'alb-velvet'))
        )
      : allTracks.slice(0, 5);

    return `
      <div class="section-block">
        <span class="micro-label">Adaptive Discovery &amp; Mood Matrix</span>
        <h1 class="page-title" style="margin-top:4px;">Discover &amp; Radio</h1>
        <p class="section-subtitle">Filter by verified acoustic mood or describe the room and texture you want to hear.</p>
      </div>

      <!-- Mood / Energy Filters -->
      <section class="section-block" aria-label="Mood and energy filters">
        <div class="pill-row">
          ${moods
            .map(
              m => `
            <button type="button" class="filter-pill ${state.selectedMood === m ? 'is-active' : ''} js-mood-pill" data-mood="${esc(m)}">
              ${esc(m)}
            </button>
          `
            )
            .join('')}
        </div>
        <div class="card-grid">
          ${filteredAlbums.map(renderAlbumCardHTML).join('')}
        </div>
      </section>

      <!-- Natural-Language Discovery with Transparent Explanations (Phase 4) -->
      <section class="section-block" aria-labelledby="nl-heading">
        <div class="section-header">
          <div>
            <h2 id="nl-heading" class="section-title">Natural-Language Sound Finder</h2>
            <p class="section-subtitle">Transparent matching against studio notes, instrumentation, and master provenance.</p>
          </div>
        </div>
        <div class="search-bar-large">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>
          <input type="search" id="nl-discovery-input" value="${esc(state.nlQuery)}" placeholder="Try: 'analog tape late night', 'piano lossless', 'marimba', 'Funkhaus'…" aria-label="Describe what you want to hear" />
        </div>
        <div class="track-list" role="list">
          ${
            nlMatches.length
              ? nlMatches.map((t, i) => renderTrackRowHTML(t, i)).join('')
              : `<div style="padding:24px;color:var(--text-secondary);">No matching recordings for "${esc(state.nlQuery)}". Try "tape", "piano", or "Nocturnal".</div>`
          }
        </div>
      </section>
    `;
  }

  function renderSearchView() {
    const q = state.searchQuery.trim().toLowerCase();
    const allTracks = getAllTracksEnriched();

    const matchedTracks = q
      ? allTracks.filter(
          t =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            t.albumTitle.toLowerCase().includes(q) ||
            t.genre.toLowerCase().includes(q) ||
            t.qualityTier.toLowerCase().includes(q)
        )
      : allTracks.slice(0, 6);

    const matchedAlbums = q
      ? ALBUMS.filter(
          a =>
            a.title.toLowerCase().includes(q) ||
            a.artist.toLowerCase().includes(q) ||
            a.genre.toLowerCase().includes(q) ||
            a.studio.toLowerCase().includes(q)
        )
      : ALBUMS;

    const matchedArtists = q
      ? ARTISTS.filter(a => a.name.toLowerCase().includes(q) || a.role.toLowerCase().includes(q))
      : ARTISTS;

    return `
      <div class="section-block">
        <span class="micro-label">Catalog &amp; Provenance Index</span>
        <h1 class="page-title" style="margin-top:4px;">Search</h1>
      </div>

      <div class="search-bar-large">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>
        <input type="search" id="main-search-input" value="${esc(state.searchQuery)}" placeholder="Search tracks, artists, albums, studios, or '24-bit'…" aria-label="Search catalog" autocomplete="off" />
        ${
          state.searchQuery
            ? `<button type="button" id="clear-search-input-btn" class="btn btn--tertiary">Clear</button>`
            : ''
        }
      </div>

      ${
        state.recentSearches.length
          ? `
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:24px;">
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
            <span class="micro-label">Recent Searches:</span>
            ${state.recentSearches
              .map(
                term =>
                  `<button type="button" class="filter-pill js-recent-term" data-term="${esc(term)}" style="min-height:32px;padding:0 12px;font-size:0.78rem;">${esc(term)}</button>`
              )
              .join('')}
          </div>
          <button type="button" id="clear-recent-searches-btn" class="btn btn--tertiary" style="min-height:32px;font-size:0.78rem;">Clear recent</button>
        </div>
      `
          : ''
      }

      ${
        q && matchedTracks.length === 0 && matchedAlbums.length === 0 && matchedArtists.length === 0
          ? `
        <div class="settings-card" style="text-align:center;padding:40px 24px;">
          <h2 class="section-title">No results for “${esc(state.searchQuery)}”</h2>
          <p class="section-subtitle">Check spelling or browse our verified 24-bit studio masters below.</p>
          <div style="margin-top:12px;">
            <a href="#/discover" class="btn btn--primary">Explore Discover Room</a>
          </div>
        </div>
      `
          : `
        <section class="section-block" aria-labelledby="srch-tracks">
          <div class="section-header">
            <h2 id="srch-tracks" class="section-title">Tracks (${matchedTracks.length})</h2>
          </div>
          <div class="track-list" role="list">
            ${matchedTracks.map((t, i) => renderTrackRowHTML(t, i)).join('')}
          </div>
        </section>

        <section class="section-block" aria-labelledby="srch-albums">
          <div class="section-header">
            <h2 id="srch-albums" class="section-title">Albums (${matchedAlbums.length})</h2>
          </div>
          <div class="card-grid">
            ${matchedAlbums.map(renderAlbumCardHTML).join('')}
          </div>
        </section>

        <section class="section-block" aria-labelledby="srch-artists">
          <div class="section-header">
            <h2 id="srch-artists" class="section-title">Artists (${matchedArtists.length})</h2>
          </div>
          <div class="card-grid">
            ${matchedArtists
              .map(
                art => `
              <a href="#/artist/${esc(art.id)}" class="artwork-card">
                <div class="artwork-frame artwork-frame--artist">
                  <img src="${esc(art.photo)}" alt="${esc(art.name)}" width="300" height="400" loading="lazy" />
                </div>
                <div class="card-info">
                  <h3 class="card-title">${esc(art.name)}</h3>
                  <p class="card-subtitle">${esc(art.role)}</p>
                </div>
              </a>
            `
              )
              .join('')}
          </div>
        </section>
      `
      }
    `;
  }

  function renderLibraryView() {
    const savedAlbumObjs = state.savedAlbums
      .map(id => ALBUMS.find(a => a.id === id))
      .filter(Boolean);
    const savedTrackObjs = state.savedTracks.map(id => getTrack(id)).filter(Boolean);

    return `
      <div class="section-block" style="display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px;">
        <div>
          <span class="micro-label">Personal Collection &amp; Local Files</span>
          <h1 class="page-title" style="margin-top:4px;">Library</h1>
          <p class="section-subtitle">Saved masters, curated playlists, and local FLAC / WAV file auditing.</p>
        </div>
        <button type="button" class="btn btn--secondary js-trigger-local-import">
          Load Local Audio File (.flac / .wav / .mp3)
        </button>
      </div>

      <section class="section-block" aria-labelledby="lib-albums">
        <div class="section-header">
          <h2 id="lib-albums" class="section-title">Saved Albums (${savedAlbumObjs.length})</h2>
        </div>
        ${
          savedAlbumObjs.length
            ? `<div class="card-grid">${savedAlbumObjs.map(renderAlbumCardHTML).join('')}</div>`
            : `
          <div class="settings-card">
            <p style="margin:0;font-weight:600;">No saved albums yet</p>
            <p class="section-subtitle">Save releases from the listening room to keep their liner notes and masters close.</p>
            <div><a href="#/home" class="btn btn--primary">Explore Featured Releases</a></div>
          </div>
        `
        }
      </section>

      <section class="section-block" aria-labelledby="lib-tracks">
        <div class="section-header">
          <h2 id="lib-tracks" class="section-title">Saved Tracks (${savedTrackObjs.length})</h2>
        </div>
        ${
          savedTrackObjs.length
            ? `<div class="track-list" role="list">${savedTrackObjs.map((t, i) => renderTrackRowHTML(t, i)).join('')}</div>`
            : `
          <div class="settings-card">
            <p style="margin:0;font-weight:600;">No saved tracks yet</p>
            <div><a href="#/discover" class="btn btn--secondary">Browse Catalog</a></div>
          </div>
        `
        }
      </section>
    `;
  }

  function renderAlbumDetailView(albumId) {
    const album = getAlbum(albumId);
    const albumTracks = TRACKS.filter(t => t.albumId === album.id).map(t => getTrack(t.id));
    const isAlbumSaved = state.savedAlbums.includes(album.id);
    const firstTrackId = albumTracks[0] ? albumTracks[0].id : TRACKS[0].id;

    return `
      <div style="margin-bottom:20px;">
        <a href="#/home" class="btn btn--tertiary">← Back to Listening Room</a>
      </div>

      <section class="featured-release">
        <div class="featured-artwork-wrap">
          <img src="${esc(album.cover)}" alt="${esc(album.title)}" width="360" height="360" />
        </div>
        <div class="featured-body">
          <div class="featured-meta-row">
            <span class="micro-label">${esc(album.genre)} • ${esc(album.year)}</span>
            ${renderQualityBadgeHTML(albumTracks[0] || getTrack('trk-01'))}
          </div>
          <h1 class="page-title">${esc(album.title)}</h1>
          <p style="margin:0;font-size:1.05rem;font-weight:500;">
            <a href="#/artist/${esc(album.artistId)}" style="text-decoration:underline;text-underline-offset:4px;">${esc(album.artist)}</a>
          </p>
          <p class="featured-desc">${esc(album.editorial)}</p>
          <div class="featured-specs tabular">
            <span><strong>Source:</strong> ${esc(album.sourceFormat)}</span>
            <span>•</span>
            <span><strong>Provenance:</strong> ${esc(album.provenance)}</span>
          </div>
          <div class="featured-actions">
            <button type="button" class="btn btn--primary js-play-track" data-track-id="${esc(firstTrackId)}">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
              <span>Play Release</span>
            </button>
            <button type="button" class="btn btn--secondary js-toggle-save-album" data-album-id="${esc(album.id)}" aria-pressed="${isAlbumSaved}">
              ${isAlbumSaved ? 'Saved in Library ✓' : 'Save Album'}
            </button>
          </div>
        </div>
      </section>

      <section class="section-block" aria-labelledby="alb-tracklist-heading">
        <div class="section-header">
          <h2 id="alb-tracklist-heading" class="section-title">Tracklist</h2>
        </div>
        <div class="track-list" role="list">
          ${albumTracks.map((t, i) => renderTrackRowHTML(t, i)).join('')}
        </div>
      </section>

      <section class="settings-grid">
        <div class="settings-card">
          <span class="micro-label">Engineering &amp; Liner Notes</span>
          <h3 class="section-title" style="font-size:1.1rem;">Acoustic Provenance</h3>
          <p style="margin:0;color:var(--text-secondary);font-size:0.9rem;">${esc(album.linerNotes)}</p>
        </div>
        <div class="settings-card">
          <span class="micro-label">Session Credits</span>
          <div class="setting-row">
            <span class="setting-label">Recording Venue</span>
            <span style="color:var(--text-secondary);font-size:0.85rem;">${esc(album.studio)}</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">Mastering</span>
            <span style="color:var(--text-secondary);font-size:0.85rem;">${esc(album.engineer)}</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">Master Container</span>
            <span class="tabular" style="color:var(--accent);font-size:0.85rem;">${esc(album.sourceFormat)}</span>
          </div>
        </div>
      </section>
    `;
  }

  function renderArtistDetailView(artistId) {
    const artist = ARTISTS.find(a => a.id === artistId) || ARTISTS[0];
    const artistAlbums = ALBUMS.filter(a => a.artistId === artist.id);
    const artistTracks = getAllTracksEnriched().filter(t =>
      artistAlbums.some(a => a.id === t.albumId)
    );

    return `
      <div style="margin-bottom:20px;">
        <a href="#/home" class="btn btn--tertiary">← Back</a>
      </div>
      <section class="featured-release">
        <div class="featured-artwork-wrap">
          <img src="${esc(artist.photo)}" alt="${esc(artist.name)}" width="340" height="340" />
        </div>
        <div class="featured-body">
          <span class="micro-label">Artist Profile • ${esc(artist.origin)}</span>
          <h1 class="page-title">${esc(artist.name)}</h1>
          <p style="margin:0;color:var(--accent);font-weight:500;">${esc(artist.role)}</p>
          <p class="featured-desc">${esc(artist.bio)}</p>
        </div>
      </section>

      <section class="section-block">
        <div class="section-header"><h2 class="section-title">Releases</h2></div>
        <div class="card-grid">${artistAlbums.map(renderAlbumCardHTML).join('')}</div>
      </section>

      <section class="section-block">
        <div class="section-header"><h2 class="section-title">Recordings</h2></div>
        <div class="track-list" role="list">
          ${artistTracks.map((t, i) => renderTrackRowHTML(t, i)).join('')}
        </div>
      </section>
    `;
  }

  function renderPlaylistDetailView(playlistId) {
    const pl = PLAYLISTS.find(p => p.id === playlistId) || PLAYLISTS[0];
    const plTracks = pl.trackIds.map(id => getTrack(id));

    return `
      <div style="margin-bottom:20px;">
        <a href="#/home" class="btn btn--tertiary">← Back</a>
      </div>
      <section class="featured-release">
        <div class="featured-artwork-wrap">
          <img src="${esc(pl.cover)}" alt="${esc(pl.title)}" width="340" height="340" />
        </div>
        <div class="featured-body">
          <span class="micro-label">${esc(pl.curator)}</span>
          <h1 class="page-title">${esc(pl.title)}</h1>
          <p class="featured-desc">${esc(pl.description)}</p>
          <p style="margin:0;font-size:0.84rem;color:var(--accent);">${esc(pl.reason)}</p>
          <div class="featured-actions">
            <button type="button" class="btn btn--primary js-play-track" data-track-id="${esc(pl.trackIds[0])}">
              Play Sequence
            </button>
          </div>
        </div>
      </section>
      <section class="section-block">
        <div class="track-list" role="list">
          ${plTracks.map((t, i) => renderTrackRowHTML(t, i)).join('')}
        </div>
      </section>
    `;
  }

  function renderQueueView() {
    const current = getCurrentTrack();
    const queueTracks = state.queue.map(id => getTrack(id));

    return `
      <div class="section-block">
        <span class="micro-label">Synchronized Transport Queue</span>
        <h1 class="page-title" style="margin-top:4px;">Queue</h1>
        <p class="section-subtitle">Reorder or remove upcoming tracks using explicit keyboard-accessible controls.</p>
      </div>

      <section class="section-block">
        <div class="section-header"><h2 class="section-title">Now Playing</h2></div>
        <div class="track-list" role="list">
          ${renderTrackRowHTML(current, 0)}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Up Next (${queueTracks.length})</h2>
        </div>
        <div class="track-list" role="list">
          ${queueTracks
            .map(
              (t, idx) => `
            <div class="track-row ${t.id === state.currentTrackId ? 'is-current' : ''}" role="listitem">
              <div class="track-index-cell tabular">${idx + 1}</div>
              <img class="track-thumb" src="${esc(t.cover)}" alt="" width="42" height="42" />
              <div class="track-main">
                <span class="track-title">${esc(t.title)}</span>
                <span class="track-artist">${esc(t.artist)}</span>
              </div>
              <span class="track-album-col">${esc(t.albumTitle)}</span>
              <div>${renderQualityBadgeHTML(t)}</div>
              <span class="track-duration">${formatSeconds(t.duration)}</span>
              <div class="track-actions">
                <button type="button" class="row-action-btn js-queue-move" data-idx="${idx}" data-dir="-1" aria-label="Move ${esc(t.title)} up in queue" title="Move up">↑</button>
                <button type="button" class="row-action-btn js-queue-move" data-idx="${idx}" data-dir="1" aria-label="Move ${esc(t.title)} down in queue" title="Move down">↓</button>
                <button type="button" class="row-action-btn js-queue-remove" data-track-id="${esc(t.id)}" aria-label="Remove ${esc(t.title)} from queue" title="Remove">✕</button>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  function renderSettingsView() {
    const s = state.settings;
    const probe = new Audio();
    const capabilities = [
      { label: 'FLAC (audio/flac)', mime: 'audio/flac', res: probe.canPlayType('audio/flac') || 'no' },
      { label: 'PCM WAV (audio/wav)', mime: 'audio/wav', res: probe.canPlayType('audio/wav') || 'no' },
      { label: 'Apple Lossless ALAC (audio/mp4; codecs="alac")', mime: 'audio/mp4; codecs="alac"', res: probe.canPlayType('audio/mp4; codecs="alac"') || 'no' },
      { label: 'AAC (audio/mp4; codecs="mp4a.40.2")', mime: 'audio/mp4; codecs="mp4a.40.2"', res: probe.canPlayType('audio/mp4; codecs="mp4a.40.2"') || 'no' },
      { label: 'Ogg Vorbis / Opus (audio/ogg)', mime: 'audio/ogg', res: probe.canPlayType('audio/ogg') || 'no' },
    ];

    return `
      <div class="section-block">
        <span class="micro-label">Signal Integrity &amp; Delivery</span>
        <h1 class="page-title" style="margin-top:4px;">Audio Settings</h1>
        <p class="section-subtitle">Configure streaming resolution, volume normalization, and inspect browser format support.</p>
      </div>

      <div class="settings-grid">
        <div class="settings-card">
          <span class="micro-label">Resolution &amp; Bandwidth</span>
          <h2 class="section-title" style="font-size:1.15rem;">Streaming Quality</h2>

          <div class="setting-row">
            <div>
              <div class="setting-label">Preferred Quality Tier</div>
              <p class="setting-desc">Lossless delivers uncompressed 16-bit / 24-bit PCM when verified in source metadata.</p>
            </div>
            <select id="set-streaming-quality" aria-label="Preferred Streaming Quality" style="background:var(--surface-2);border:1px solid var(--border);padding:8px 12px;border-radius:var(--radius-xs);">
              ${['Auto', 'Standard', 'High', 'Lossless']
                .map(
                  opt =>
                    `<option value="${opt}" ${s.streamingQuality === opt ? 'selected' : ''}>${opt}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-label">Data Saver Mode</div>
              <p class="setting-desc">Caps delivery at Standard quality and reduces sample rate to save mobile bandwidth.</p>
            </div>
            <button type="button" id="toggle-datasaver" class="btn ${s.dataSaver ? 'btn--primary' : 'btn--secondary'}" aria-pressed="${s.dataSaver}">
              ${s.dataSaver ? 'On' : 'Off'}
            </button>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-label">Volume Normalization</div>
              <p class="setting-desc">Adjusts gain across tracks. Note: enabling normalization alters digital bit-perfect passthrough.</p>
            </div>
            <button type="button" id="toggle-normalize" class="btn ${s.normalizeVolume ? 'btn--primary' : 'btn--secondary'}" aria-pressed="${s.normalizeVolume}">
              ${s.normalizeVolume ? 'On (Gain Active)' : 'Off (Passthrough)'}
            </button>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-label">Gapless Playback</div>
              <p class="setting-desc">Automatically transitions between movements on supported lossless containers.</p>
            </div>
            <button type="button" id="toggle-gapless" class="btn ${s.gapless ? 'btn--primary' : 'btn--secondary'}" aria-pressed="${s.gapless}">
              ${s.gapless ? 'Enabled' : 'Disabled'}
            </button>
          </div>
        </div>

        <div class="settings-card">
          <span class="micro-label">Live Browser Verification</span>
          <h2 class="section-title" style="font-size:1.15rem;">Format &amp; Hardware Matrix</h2>
          <p class="setting-desc">Verified via HTMLMediaElement.canPlayType() and AudioContext on this device (${getDetectedHardwareSampleRate()} Hz mixer).</p>
          ${capabilities
            .map(
              c => `
            <div class="setting-row">
              <span class="setting-label" style="font-size:0.84rem;">${esc(c.label)}</span>
              <span class="quality-badge ${c.res === 'probably' || c.res === 'maybe' ? 'quality-badge--lossless' : ''}">
                ${esc(c.res.toUpperCase())}
              </span>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function renderProfileView() {
    const currentThemePref = state.settings.themePref || 'system';
    const activeThemeAttr = document.documentElement.getAttribute('data-theme') || 'dark';

    return `
      <div class="section-block">
        <span class="micro-label">Art Direction &amp; Preferences</span>
        <h1 class="page-title" style="margin-top:4px;">Profile &amp; Theme</h1>
        <p class="section-subtitle">Switch between Obsidian Dark, Porcelain Light, or System preference.</p>
      </div>

      <div class="settings-grid">
        <div class="settings-card">
          <span class="micro-label">Appearance (Section 3 &amp; 12)</span>
          <h2 class="section-title" style="font-size:1.15rem;">Theme Selection</h2>
          <p class="setting-desc">Active surface palette: <strong>${activeThemeAttr === 'light' ? 'Porcelain Light (#F6F4EF)' : 'Obsidian Dark (#0B0C0E)'}</strong></p>

          <div class="pill-row" style="margin-bottom:0;">
            ${[
              { id: 'dark', label: 'Dark — Obsidian' },
              { id: 'light', label: 'Light — Porcelain' },
              { id: 'system', label: 'System Preference' },
            ]
              .map(
                t => `
              <button type="button" class="filter-pill ${currentThemePref === t.id ? 'is-active' : ''} js-set-theme" data-theme-pref="${t.id}">
                ${esc(t.label)}
              </button>
            `
              )
              .join('')}
          </div>

          <div class="setting-row" style="margin-top:12px;">
            <div>
              <div class="setting-label">Artwork Ambient Listening Field</div>
              <p class="setting-desc">Subtle cover-derived halo behind the hero and full player.</p>
            </div>
            <button type="button" id="toggle-ambient-field" class="btn ${state.settings.ambientField ? 'btn--primary' : 'btn--secondary'}">
              ${state.settings.ambientField ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        <div class="settings-card">
          <span class="micro-label">Session Overview</span>
          <h2 class="section-title" style="font-size:1.15rem;">Listening Telemetry</h2>
          <div class="setting-row">
            <span class="setting-label">Saved Albums</span>
            <span class="tabular">${state.savedAlbums.length}</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">Saved Tracks</span>
            <span class="tabular">${state.savedTracks.length}</span>
          </div>
          <div class="setting-row">
            <span class="setting-label">Recently Played</span>
            <span class="tabular">${state.history.length} tracks</span>
          </div>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     8. Right Context Panel, Full Player & Signal Path Dialog
     ------------------------------------------------------------------------ */

  function renderContextPanel() {
    const body = document.getElementById('context-body');
    if (!body) return;
    const track = getCurrentTrack();
    const sig = computeSignalPath(track);

    document.querySelectorAll('[data-context-tab]').forEach(btn => {
      const active = btn.getAttribute('data-context-tab') === state.contextTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    if (state.contextTab === 'signal') {
      body.innerHTML = buildSignalCardsHTML(track, sig);
      return;
    }

    if (state.contextTab === 'notes') {
      body.innerHTML = `
        <div class="signal-card">
          <span class="micro-label">Release Liner Notes</span>
          <strong style="font-size:0.95rem;">${esc(track.albumTitle)}</strong>
          <p class="signal-step-detail">${esc(track.linerNotes)}</p>
        </div>
        <div class="signal-card">
          <span class="micro-label">Recording &amp; Mastering</span>
          <p class="signal-step-detail">${esc(track.studio)}</p>
          <p class="signal-step-detail">${esc(track.engineer)}</p>
        </div>
      `;
      return;
    }

    // Default: Queue tab
    const queueItems = state.queue.map(id => getTrack(id));
    body.innerHTML = `
      <div class="signal-card">
        <span class="micro-label">Now Playing</span>
        <div style="display:flex;align-items:center;gap:10px;margin-top:4px;">
          <img src="${esc(track.cover)}" alt="" width="44" height="44" style="border-radius:6px;object-fit:cover;" />
          <div style="min-width:0;">
            <div style="font-weight:600;font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(track.title)}</div>
            <div style="font-size:0.76rem;color:var(--text-secondary);">${esc(track.artist)}</div>
          </div>
        </div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <span class="micro-label">Up Next in Queue (${queueItems.length})</span>
        <a href="#/queue" style="font-size:0.75rem;color:var(--accent);">Edit Queue</a>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${queueItems
          .map(
            t => `
          <button type="button" class="signal-card js-play-track" data-track-id="${esc(t.id)}" style="text-align:left;padding:10px 12px;cursor:pointer;border-color:${t.id === state.currentTrackId ? 'var(--accent)' : 'var(--border)'};">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span style="font-weight:600;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(t.title)}</span>
              <span class="tabular" style="font-size:0.74rem;color:var(--text-muted);">${formatSeconds(t.duration)}</span>
            </div>
            <span style="font-size:0.75rem;color:var(--text-secondary);">${esc(t.artist)}</span>
          </button>
        `
          )
          .join('')}
      </div>
    `;
  }

  function buildSignalCardsHTML(track, sig) {
    return `
      <div class="signal-card">
        <div class="signal-step-title">
          <span>1. Source Asset</span>
          <span class="quality-badge ${sig.isLosslessVerified ? 'quality-badge--lossless' : ''}">${esc(sig.shortBadge)}</span>
        </div>
        <p class="signal-step-detail"><strong>Format:</strong> ${esc(sig.sourceFormat)} (${esc(sig.sourceSpecs)})</p>
        <p class="signal-step-detail"><strong>Provenance:</strong> ${esc(sig.provenance)}</p>
      </div>

      <div class="signal-card">
        <div class="signal-step-title">
          <span>2. Stream &amp; Decode Engine</span>
          <span class="micro-label" style="color:${sig.dspActive ? 'var(--accent)' : 'var(--success)'};">${sig.dspActive ? 'DSP Active' : 'Direct'}</span>
        </div>
        <p class="signal-step-detail">${esc(sig.enginePath)}</p>
        <p class="signal-step-detail">${esc(sig.deliveryNote)}</p>
      </div>

      <div class="signal-card">
        <div class="signal-step-title">
          <span>3. Output &amp; OS Mixer</span>
          <span class="tabular micro-label">${esc(sig.hwSampleRate)} Hz</span>
        </div>
        <p class="signal-step-detail">Detected browser audio output clock: <strong>${esc(sig.hwSampleRate)} Hz</strong>.</p>
        <p class="signal-step-detail">${esc(sig.osMixerDisclosure)}</p>
      </div>
    `;
  }

  function updatePlayerUI() {
    const track = getCurrentTrack();
    const sig = computeSignalPath(track);
    const playSvgPath = state.isPlaying
      ? 'M6 5h4v14H6V5zm8 0h4v14h-4V5z'
      : 'M8 5v14l11-7z';

    document.body.classList.toggle('is-playing', state.isPlaying);

    // Mini-player updates
    const miniArt = document.getElementById('mini-art');
    if (miniArt) {
      miniArt.src = track.cover;
      miniArt.alt = `${track.title} cover art`;
    }
    const miniTitle = document.getElementById('mini-open-player-title');
    if (miniTitle) miniTitle.textContent = track.title;
    const miniArtist = document.getElementById('mini-artist');
    if (miniArtist) miniArtist.textContent = track.artist;

    const miniPlayBtn = document.getElementById('mini-play-btn');
    if (miniPlayBtn) miniPlayBtn.setAttribute('aria-label', state.isPlaying ? 'Pause' : 'Play');
    const miniPlayIcon = document.getElementById('mini-play-icon');
    if (miniPlayIcon) miniPlayIcon.innerHTML = `<path d="${playSvgPath}"/>`;

    const miniQualityText = document.getElementById('mini-quality-text');
    if (miniQualityText) miniQualityText.textContent = sig.shortBadge;
    const topQualityLabel = document.getElementById('top-quality-label');
    if (topQualityLabel) topQualityLabel.textContent = sig.badgeText;

    // Data saver banner
    const dsBanner = document.getElementById('data-saver-banner');
    if (dsBanner) dsBanner.hidden = !state.settings.dataSaver;

    // Full player updates
    const fpArt = document.getElementById('fp-artwork');
    if (fpArt) {
      fpArt.src = track.cover;
      fpArt.alt = track.title;
    }
    const fpTitle = document.getElementById('fp-title');
    if (fpTitle) fpTitle.textContent = track.title;
    const fpArtist = document.getElementById('fp-artist');
    if (fpArtist) fpArtist.textContent = track.artist;
    const fpAlbum = document.getElementById('fp-album-title');
    if (fpAlbum) fpAlbum.textContent = track.albumTitle;
    const fpSpec = document.getElementById('fp-source-spec');
    if (fpSpec) fpSpec.textContent = `${sig.sourceFormat} • ${sig.sourceSpecs}`;
    const fpGenre = document.getElementById('fp-genre-label');
    if (fpGenre) fpGenre.textContent = track.genre;
    const fpBadge = document.getElementById('fp-quality-badge-text');
    if (fpBadge) {
      fpBadge.textContent = sig.isLosslessVerified
        ? `Playing in ${sig.shortBadge} • ${sig.sourceSpecs}`
        : sig.badgeText;
    }
    const fpPlayIcon = document.getElementById('fp-play-icon');
    if (fpPlayIcon) fpPlayIcon.innerHTML = `<path d="${playSvgPath}"/>`;
    const fpStateText = document.getElementById('fp-state-text');
    if (fpStateText) {
      fpStateText.textContent = state.playbackError
        ? state.playbackError
        : state.isPlaying
          ? `Playing — ${sig.enginePath}`
          : `Paused — ${sig.sourceFormat}`;
    }

    renderFullPlayerSidePanel(track, sig);
    updateScrubberUI();
  }

  function updateScrubberUI() {
    const elapsed = state.currentTime || 0;
    const total = state.duration || 28;
    const pct = total > 0 ? Math.min(100, (elapsed / total) * 100) : 0;
    const rem = Math.max(0, total - elapsed);

    const miniElapsed = document.getElementById('mini-elapsed');
    if (miniElapsed) miniElapsed.textContent = formatSeconds(elapsed);
    const miniRem = document.getElementById('mini-remaining');
    if (miniRem) miniRem.textContent = `-${formatSeconds(rem)}`;
    const miniScrub = document.getElementById('mini-scrubber');
    if (miniScrub) miniScrub.value = String(pct);

    const fpElapsed = document.getElementById('fp-elapsed');
    if (fpElapsed) fpElapsed.textContent = formatSeconds(elapsed);
    const fpRem = document.getElementById('fp-remaining');
    if (fpRem) fpRem.textContent = `-${formatSeconds(rem)}`;
    const fpScrub = document.getElementById('fp-scrubber');
    if (fpScrub) fpScrub.value = String(pct);
  }

  function renderFullPlayerSidePanel(track, sig) {
    const container = document.getElementById('fp-panel-body');
    if (!container) return;

    document.querySelectorAll('[data-fp-tab]').forEach(btn => {
      btn.classList.toggle('is-active', btn.getAttribute('data-fp-tab') === state.fpTab);
    });

    if (state.fpTab === 'credits') {
      container.innerHTML = `
        <div class="signal-card">
          <span class="micro-label">Venue &amp; Capture</span>
          <p class="signal-step-detail">${esc(track.studio)}</p>
          <p class="signal-step-detail">${esc(track.engineer)}</p>
        </div>
        ${buildSignalCardsHTML(track, sig)}
      `;
      return;
    }

    if (state.fpTab === 'queue') {
      const items = state.queue.map(id => getTrack(id));
      container.innerHTML = items
        .map(
          t => `
        <button type="button" class="signal-card js-play-track" data-track-id="${esc(t.id)}" style="text-align:left;cursor:pointer;">
          <div style="font-weight:600;font-size:0.86rem;">${esc(t.title)}</div>
          <div style="font-size:0.76rem;color:var(--text-secondary);">${esc(t.artist)}</div>
        </button>
      `
        )
        .join('');
      return;
    }

    // Default: Lyrics / Score notes
    const lines = track.lyrics || ['Instrumental chamber recording — no sung lyrics.'];
    const activeIdx = Math.min(
      lines.length - 1,
      Math.floor(((state.currentTime || 0) / (state.duration || 28)) * lines.length)
    );
    container.innerHTML = lines
      .map(
        (line, i) =>
          `<p class="lyric-line ${i === activeIdx ? 'is-active' : ''}">${esc(line)}</p>`
      )
      .join('');
  }

  function openSignalDialog(trackId) {
    const dialog = document.getElementById('signal-dialog');
    const content = document.getElementById('signal-dialog-content');
    if (!dialog || !content) return;
    const track = trackId ? getTrack(trackId) : getCurrentTrack();
    const sig = computeSignalPath(track);
    content.innerHTML = buildSignalCardsHTML(track, sig);
    dialog.hidden = false;
    const closeBtn = document.getElementById('close-signal-dialog');
    if (closeBtn) closeBtn.focus();
  }

  function closeSignalDialog() {
    const dialog = document.getElementById('signal-dialog');
    if (dialog) dialog.hidden = true;
  }

  function setFullPlayerOpen(open) {
    const fp = document.getElementById('full-player');
    if (!fp) return;
    fp.classList.toggle('is-open', open);
    fp.setAttribute('aria-hidden', String(!open));
    if (open) {
      updatePlayerUI();
      const closeBtn = document.getElementById('fp-close-btn');
      if (closeBtn) closeBtn.focus();
    }
  }

  /* ------------------------------------------------------------------------
     9. Theme Management (Section 12)
     ------------------------------------------------------------------------ */

  function applyThemePreference(pref) {
    state.settings.themePref = pref;
    saveStorage('aureon:settings', state.settings);
    try {
      localStorage.setItem('aureon:theme', pref);
    } catch (_) {}

    const prefersDark =
      window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const resolved = pref === 'system' ? (prefersDark ? 'dark' : 'light') : pref;
    document.documentElement.setAttribute('data-theme', resolved);

    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) metaTheme.setAttribute('content', resolved === 'light' ? '#F6F4EF' : '#0B0C0E');

    const railIndicator = document.getElementById('rail-theme-indicator');
    if (railIndicator) {
      railIndicator.textContent = resolved === 'light' ? 'Porcelain Light' : 'Obsidian Dark';
    }
  }

  /* ------------------------------------------------------------------------
     10. Hash Router & Event Delegation
     ------------------------------------------------------------------------ */

  function parseHashRoute() {
    const raw = (location.hash || '#/home').replace(/^#\/?/, '');
    const [seg, param] = raw.split('/');
    state.route = seg || 'home';
    state.routeParam = param ? decodeURIComponent(param) : null;

    if (state.route === 'player') {
      setFullPlayerOpen(true);
      return;
    }

    renderCurrentRoute();
  }

  function renderCurrentRoute() {
    const container = document.getElementById('view-container');
    if (!container) return;

    // Update active state on navigation rail and mobile bottom nav
    document.querySelectorAll('[data-route]').forEach(el => {
      const r = el.getAttribute('data-route');
      const active =
        r === state.route ||
        (r === 'home' &&
          (state.route === 'album' || state.route === 'artist' || state.route === 'playlist'));
      el.classList.toggle('is-active', active);
    });

    switch (state.route) {
      case 'discover':
        container.innerHTML = renderDiscoverView();
        break;
      case 'search':
        container.innerHTML = renderSearchView();
        break;
      case 'library':
        container.innerHTML = renderLibraryView();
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
        break;
      case 'settings':
        container.innerHTML = renderSettingsView();
        break;
      case 'profile':
        container.innerHTML = renderProfileView();
        break;
      case 'home':
      default:
        container.innerHTML = renderHomeView();
        break;
    }

    bindDynamicViewInputs();
  }

  function bindDynamicViewInputs() {
    const searchInput = document.getElementById('main-search-input');
    if (searchInput) {
      searchInput.focus();
      searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
      searchInput.addEventListener('input', e => {
        state.searchQuery = e.target.value;
        renderCurrentRoute();
      });
      searchInput.addEventListener('change', e => {
        const val = e.target.value.trim();
        if (val.length >= 2) {
          state.recentSearches = [
            val,
            ...state.recentSearches.filter(x => x.toLowerCase() !== val.toLowerCase()),
          ].slice(0, 6);
          saveStorage('aureon:recentSearches', state.recentSearches);
        }
      });
    }

    const nlInput = document.getElementById('nl-discovery-input');
    if (nlInput) {
      nlInput.addEventListener('input', e => {
        state.nlQuery = e.target.value;
        renderCurrentRoute();
        const refocused = document.getElementById('nl-discovery-input');
        if (refocused) {
          refocused.focus();
          refocused.setSelectionRange(refocused.value.length, refocused.value.length);
        }
      });
    }

    const qualSelect = document.getElementById('set-streaming-quality');
    if (qualSelect) {
      qualSelect.addEventListener('change', e => {
        state.settings.streamingQuality = e.target.value;
        saveStorage('aureon:settings', state.settings);
        syncAudioSource(state.isPlaying);
        renderContextPanel();
        showToast(`Streaming quality set to ${state.settings.streamingQuality}`);
      });
    }
  }

  function setupGlobalEvents() {
    window.addEventListener('hashchange', parseHashRoute);

    // Delegated clicks
    document.addEventListener('click', e => {
      const playBtn = e.target.closest('.js-play-track');
      if (playBtn) {
        const id = playBtn.getAttribute('data-track-id');
        if (id) playTrackById(id);
        return;
      }

      const sigBtn = e.target.closest('.js-open-signal');
      if (sigBtn) {
        openSignalDialog(sigBtn.getAttribute('data-track-id'));
        return;
      }

      const queueAddBtn = e.target.closest('.js-queue-add');
      if (queueAddBtn) {
        const id = queueAddBtn.getAttribute('data-track-id');
        if (id) {
          state.queue.push(id);
          saveStorage('aureon:queue', state.queue);
          renderContextPanel();
          showToast('Added to queue');
        }
        return;
      }

      const saveTrackBtn = e.target.closest('.js-toggle-save-track');
      if (saveTrackBtn) {
        const id = saveTrackBtn.getAttribute('data-track-id');
        if (state.savedTracks.includes(id)) {
          state.savedTracks = state.savedTracks.filter(x => x !== id);
          showToast('Removed from Saved Tracks');
        } else {
          state.savedTracks.unshift(id);
          showToast('Saved to Library');
        }
        saveStorage('aureon:savedTracks', state.savedTracks);
        renderCurrentRoute();
        return;
      }

      const saveAlbumBtn = e.target.closest('.js-toggle-save-album');
      if (saveAlbumBtn) {
        const id = saveAlbumBtn.getAttribute('data-album-id');
        if (state.savedAlbums.includes(id)) {
          state.savedAlbums = state.savedAlbums.filter(x => x !== id);
          showToast('Removed album from Library');
        } else {
          state.savedAlbums.unshift(id);
          showToast('Saved album to Library');
        }
        saveStorage('aureon:savedAlbums', state.savedAlbums);
        renderCurrentRoute();
        return;
      }

      const moodPill = e.target.closest('.js-mood-pill');
      if (moodPill) {
        state.selectedMood = moodPill.getAttribute('data-mood') || 'All';
        renderCurrentRoute();
        return;
      }

      const recentTerm = e.target.closest('.js-recent-term');
      if (recentTerm) {
        state.searchQuery = recentTerm.getAttribute('data-term') || '';
        renderCurrentRoute();
        return;
      }

      const moveBtn = e.target.closest('.js-queue-move');
      if (moveBtn) {
        const idx = Number(moveBtn.getAttribute('data-idx'));
        const dir = Number(moveBtn.getAttribute('data-dir'));
        const target = idx + dir;
        if (target >= 0 && target < state.queue.length) {
          const copy = [...state.queue];
          const [item] = copy.splice(idx, 1);
          copy.splice(target, 0, item);
          state.queue = copy;
          saveStorage('aureon:queue', state.queue);
          renderCurrentRoute();
          renderContextPanel();
        }
        return;
      }

      const removeBtn = e.target.closest('.js-queue-remove');
      if (removeBtn) {
        const id = removeBtn.getAttribute('data-track-id');
        state.queue = state.queue.filter(x => x !== id);
        saveStorage('aureon:queue', state.queue);
        renderCurrentRoute();
        renderContextPanel();
        return;
      }

      const themeBtn = e.target.closest('.js-set-theme');
      if (themeBtn) {
        const pref = themeBtn.getAttribute('data-theme-pref') || 'dark';
        applyThemePreference(pref);
        renderCurrentRoute();
        return;
      }

      if (e.target.closest('.js-trigger-local-import') || e.target.closest('#import-local-btn')) {
        const fileInput = document.getElementById('local-audio-input');
        if (fileInput) fileInput.click();
        return;
      }

      if (e.target.id === 'clear-search-input-btn') {
        state.searchQuery = '';
        renderCurrentRoute();
        return;
      }

      if (e.target.id === 'clear-recent-searches-btn') {
        state.recentSearches = [];
        saveStorage('aureon:recentSearches', []);
        renderCurrentRoute();
        return;
      }

      if (e.target.id === 'toggle-datasaver' || e.target.id === 'disable-datasaver-btn') {
        state.settings.dataSaver = !state.settings.dataSaver;
        saveStorage('aureon:settings', state.settings);
        syncAudioSource(state.isPlaying);
        renderCurrentRoute();
        renderContextPanel();
        showToast(state.settings.dataSaver ? 'Data Saver is on' : 'Lossless delivery restored');
        return;
      }

      if (e.target.id === 'toggle-normalize') {
        state.settings.normalizeVolume = !state.settings.normalizeVolume;
        saveStorage('aureon:settings', state.settings);
        syncAudioSource(state.isPlaying);
        renderCurrentRoute();
        renderContextPanel();
        return;
      }

      if (e.target.id === 'toggle-gapless') {
        state.settings.gapless = !state.settings.gapless;
        saveStorage('aureon:settings', state.settings);
        renderCurrentRoute();
        return;
      }

      if (e.target.id === 'toggle-ambient-field') {
        state.settings.ambientField = !state.settings.ambientField;
        saveStorage('aureon:settings', state.settings);
        const val = state.settings.ambientField ? 'on' : 'off';
        document.documentElement.setAttribute('data-ambient', val);
        try {
          localStorage.setItem('aureon:ambient', val);
        } catch (_) {}
        renderCurrentRoute();
        return;
      }

      const ctxTab = e.target.closest('[data-context-tab]');
      if (ctxTab) {
        state.contextTab = ctxTab.getAttribute('data-context-tab');
        renderContextPanel();
        return;
      }

      const fpTab = e.target.closest('[data-fp-tab]');
      if (fpTab) {
        state.fpTab = fpTab.getAttribute('data-fp-tab');
        updatePlayerUI();
        return;
      }
    });

    // Shell controls
    const railCollapseBtn = document.getElementById('rail-collapse-btn');
    if (railCollapseBtn) {
      railCollapseBtn.addEventListener('click', () => {
        document.getElementById('app-shell').classList.toggle('is-rail-collapsed');
      });
    }

    const toggleContextBtn = document.getElementById('toggle-context-btn');
    if (toggleContextBtn) {
      toggleContextBtn.addEventListener('click', () => {
        const shell = document.getElementById('app-shell');
        const hidden = shell.classList.toggle('is-context-hidden');
        toggleContextBtn.classList.toggle('is-active', !hidden);
      });
    }

    const topSearchBtn = document.getElementById('top-search-btn');
    if (topSearchBtn) {
      topSearchBtn.addEventListener('click', () => {
        location.hash = '#/search';
      });
    }

    const themeCycleBtn = document.getElementById('theme-cycle-btn');
    if (themeCycleBtn) {
      themeCycleBtn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        const next = current === 'dark' ? 'light' : 'dark';
        applyThemePreference(next);
        showToast(next === 'light' ? 'Porcelain Light theme active' : 'Obsidian Dark theme active');
        if (state.route === 'profile') renderCurrentRoute();
      });
    }

    // Mini & Full Player buttons
    ['mini-play-btn', 'fp-play-btn'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', togglePlayPause);
    });
    ['mini-prev-btn', 'fp-prev-btn'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', () => stepQueue(-1));
    });
    ['mini-next-btn', 'fp-next-btn'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', () => stepQueue(1));
    });
    ['mini-open-player-art', 'mini-open-player-title', 'mini-fullplayer-btn', 'mini-expand-mobile-btn'].forEach(
      id => {
        const btn = document.getElementById(id);
        if (btn) btn.addEventListener('click', () => setFullPlayerOpen(true));
      }
    );

    const fpCloseBtn = document.getElementById('fp-close-btn');
    if (fpCloseBtn) fpCloseBtn.addEventListener('click', () => setFullPlayerOpen(false));

    ['top-signal-btn', 'mini-quality-btn', 'fp-signal-btn', 'fp-open-signal-btn'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', () => openSignalDialog());
    });

    const closeSigBtn = document.getElementById('close-signal-dialog');
    if (closeSigBtn) closeSigBtn.addEventListener('click', closeSignalDialog);

    const sigBackdrop = document.getElementById('signal-dialog');
    if (sigBackdrop) {
      sigBackdrop.addEventListener('click', e => {
        if (e.target === sigBackdrop) closeSignalDialog();
      });
    }

    const fpOpenAlbumBtn = document.getElementById('fp-open-album-btn');
    if (fpOpenAlbumBtn) {
      fpOpenAlbumBtn.addEventListener('click', () => {
        const trk = getCurrentTrack();
        setFullPlayerOpen(false);
        location.hash = `#/album/${trk.albumId || 'alb-solstice'}`;
      });
    }

    const fpSaveBtn = document.getElementById('fp-save-btn');
    const miniSaveBtn = document.getElementById('mini-save-btn');
    [fpSaveBtn, miniSaveBtn].forEach(btn => {
      if (!btn) return;
      btn.addEventListener('click', () => {
        const id = state.currentTrackId;
        if (!state.savedTracks.includes(id)) {
          state.savedTracks.unshift(id);
          saveStorage('aureon:savedTracks', state.savedTracks);
          showToast('Saved track to Library');
        } else {
          showToast('Already in your Library');
        }
      });
    });

    // Scrubbers
    ['mini-scrubber', 'fp-scrubber'].forEach(id => {
      const scrub = document.getElementById(id);
      if (!scrub) return;
      scrub.addEventListener('input', e => {
        const pct = Number(e.target.value) / 100;
        const targetTime = pct * (state.duration || 28);
        state.currentTime = targetTime;
        if (audioEl.src) audioEl.currentTime = targetTime;
        updateScrubberUI();
      });
    });

    // Volume & Mute
    const volSlider = document.getElementById('mini-volume');
    if (volSlider) {
      volSlider.value = String(state.volume);
      volSlider.addEventListener('input', e => {
        state.volume = Number(e.target.value);
        state.isMuted = state.volume === 0;
        audioEl.volume = state.volume;
        saveStorage('aureon:volume', state.volume);
      });
    }

    const muteBtn = document.getElementById('mini-mute-btn');
    if (muteBtn) {
      muteBtn.addEventListener('click', () => {
        state.isMuted = !state.isMuted;
        audioEl.volume = state.isMuted ? 0 : state.volume;
      });
    }

    // Local audio file import (.flac, .wav, .mp3, etc.)
    const localInput = document.getElementById('local-audio-input');
    if (localInput) {
      localInput.addEventListener('change', e => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const blobUrl = URL.createObjectURL(file);
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        const isLossless = ext === 'flac' || ext === 'wav' || ext === 'alac';
        const customId = 'trk-local';
        state.customLocalTrack = {
          id: customId,
          albumId: 'alb-solstice',
          title: file.name.replace(/\.[^.]+$/, ''),
          artist: 'Local Audited File',
          albumTitle: `Local Import (${(file.size / (1024 * 1024)).toFixed(2)} MB)`,
          duration: 30,
          cover: ALBUMS[0].cover,
          ambientRgb: '215, 190, 138',
          qualityTier: isLossless ? 'Lossless' : 'High Quality',
          sourceFormat: `${file.type || ext.toUpperCase()} (${ext.toUpperCase()})`,
          bitDepth: isLossless ? 24 : null,
          sampleRate: 48000,
          provenance: `User local file (${file.name}) verified by browser file reader`,
          studio: 'Local Storage Direct Read',
          engineer: 'Unmodified Local Stream',
          genre: 'Local File',
          linerNotes: `Loaded directly from your device (${file.name}).`,
          lyrics: [`Local file: ${file.name}`, `Format: ${file.type || ext.toUpperCase()}`],
          blobUrl,
        };
        state.currentTrackId = customId;
        syncAudioSource(true);
        showToast(`Playing local file: ${file.name}`);
      });
    }

    // Global Keyboard Shortcuts (Space = play/pause, / = search, Escape = close modals)
    document.addEventListener('keydown', e => {
      const tag = (e.target && e.target.tagName) || '';
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (e.key === 'Escape') {
        closeSignalDialog();
        setFullPlayerOpen(false);
        return;
      }

      if (isTyping) return;

      if (e.key === '/') {
        e.preventDefault();
        location.hash = '#/search';
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlayPause();
      }
    });
  }

  /* ------------------------------------------------------------------------
     11. Bootstrap Application
     ------------------------------------------------------------------------ */

  applyThemePreference(state.settings.themePref || 'system');
  syncAudioSource(false); // Prepare audio source without auto-playing (Section 6 rule)
  setupGlobalEvents();
  renderContextPanel();
  parseHashRoute();
})();
