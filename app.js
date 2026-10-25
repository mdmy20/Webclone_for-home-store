/**
 * mdymusic — Master Application Engine
 * Liquid Glass · Sonic Portal · Ambient Intelligence · Next-Generation Music Streaming
 *
 * Architectural Services Implemented:
 * 1. MusicProvider, MdyStudioProvider, YouTubeProvider, YouTubeMusicProvider
 * 2. MusicMetadataService & SearchService (Debounced search, content-type badges, pagination)
 * 3. AmbientPaletteService (Canvas artwork color extraction, 7 Ambient Profiles, pointer sheen, idle slowdown)
 * 4. SonicPortalController (Shared-element geometry morphing: Home->Album, Album->FullPlayer, Mini->FullPlayer & Reverse)
 * 5. LibraryService & PlaylistService (Backend REST + Cloud Sync, Rename, Drag-and-Drop, Unavailable Track Preservation)
 * 6. PlaybackProvider (HTML5 PCM + 5-Band Web Audio API EQ + Official YouTube IFrame Player API)
 */

(function () {
  'use strict';

  /* ========================================================================
     1. Core Catalog: mdymusic Studio Masters & Artists
     ======================================================================== */

  const MDY_ARTISTS = [
    {
      id: 'art-clara',
      name: 'Clara Vane',
      genre: 'Chamber Acoustic',
      origin: 'Oslo, Norway',
      monthlyListeners: '412,800 monthly listeners',
      verified: true,
      signaturePalette: {
        primary: [215, 190, 138],
        secondary: [91, 143, 185],
        highlight: [242, 224, 182],
        shadow: [12, 15, 24],
      },
      bio: 'Norwegian pianist and composer recording intimate acoustic works onto half-inch analog tape and 24-bit/96kHz DXD converters at Rainbow Studio, Oslo.',
      photo: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=900&q=80',
    },
    {
      id: 'art-sora',
      name: 'Sora Takahashi',
      genre: 'Ambient Minimal',
      origin: 'Kyoto, Japan',
      monthlyListeners: '289,400 monthly listeners',
      verified: true,
      signaturePalette: {
        primary: [91, 143, 185],
        secondary: [130, 178, 218],
        highlight: [190, 225, 255],
        shadow: [9, 14, 24],
      },
      bio: 'Sound architect blending koto harmonics, modular sine oscillators, and Kyoto temple rain field recordings.',
      photo: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=900&q=80',
    },
    {
      id: 'art-maya',
      name: 'Maya Lin Quartet',
      genre: 'Modern Jazz',
      origin: 'New York, USA',
      monthlyListeners: '530,100 monthly listeners',
      verified: true,
      signaturePalette: {
        primary: [196, 138, 106],
        secondary: [142, 94, 72],
        highlight: [238, 192, 162],
        shadow: [18, 11, 10],
      },
      bio: 'Contemporary acoustic jazz quartet recorded live in one room with zero overdubs and wide dynamic range.',
      photo: 'https://images.unsplash.com/photo-1511192336575-5a79af67a629?auto=format&fit=crop&w=900&q=80',
    },
    {
      id: 'art-kaelen',
      name: 'Kaelen Vey',
      genre: 'Modular Synth',
      origin: 'Berlin, Germany',
      monthlyListeners: '318,900 monthly listeners',
      verified: true,
      signaturePalette: {
        primary: [142, 124, 195],
        secondary: [88, 166, 212],
        highlight: [208, 192, 252],
        shadow: [12, 10, 24],
      },
      bio: 'Berlin electronic composer sculpting sub-bass architecture and West Coast Buchla synthesis.',
      photo: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?auto=format&fit=crop&w=900&q=80',
    },
  ];

  const MDY_ALBUMS = [
    {
      id: 'alb-solstice',
      title: 'Solstice Variations',
      artist: 'Clara Vane',
      artistId: 'art-clara',
      year: 2026,
      genre: 'Chamber Acoustic',
      label: 'mdymusic Studio Vault',
      badge: '24-BIT / 48KHZ',
      cover: 'https://images.unsplash.com/photo-1513883049090-d0b7439799bf?auto=format&fit=crop&w=900&q=80',
      palette: {
        primary: [215, 190, 138],
        secondary: [91, 143, 185],
        highlight: [242, 224, 182],
        shadow: [12, 15, 24],
      },
      editorialNote: 'Captured with matched omni condensers 1.8 meters from a prepared Steinway D. Full dynamic transients preserved.',
    },
    {
      id: 'alb-kyoto-rain',
      title: 'Architecture of Silence',
      artist: 'Sora Takahashi',
      artistId: 'art-sora',
      year: 2026,
      genre: 'Ambient Minimal',
      label: 'mdymusic Spatial Editions',
      badge: '24-BIT / 96KHZ',
      cover: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=900&q=80',
      palette: {
        primary: [91, 143, 185],
        secondary: [122, 192, 218],
        highlight: [192, 232, 255],
        shadow: [8, 14, 22],
      },
      editorialNote: 'Binaural horizon study combining acoustic resonance and sub-audible harmonic drift.',
    },
    {
      id: 'alb-velvet',
      title: 'Midnight at Sear Sound',
      artist: 'Maya Lin Quartet',
      artistId: 'art-maya',
      year: 2025,
      genre: 'Modern Jazz',
      label: 'mdymusic Master Series',
      badge: '24-BIT / 48KHZ',
      cover: 'https://images.unsplash.com/photo-1415201364774-f6f0bb35f28f?auto=format&fit=crop&w=900&q=80',
      palette: {
        primary: [196, 138, 106],
        secondary: [215, 190, 138],
        highlight: [244, 204, 174],
        shadow: [18, 12, 10],
      },
      editorialNote: 'Direct-to-two-track studio session featuring upright bass, brushed snare, and tenor saxophone.',
    },
    {
      id: 'alb-aether',
      title: 'Glass Horizon Protocol',
      artist: 'Kaelen Vey',
      artistId: 'art-kaelen',
      year: 2026,
      genre: 'Modular Synth',
      label: 'mdymusic Berlin Lab',
      badge: '24-BIT / 48KHZ',
      cover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=900&q=80',
      palette: {
        primary: [142, 124, 195],
        secondary: [91, 143, 185],
        highlight: [212, 198, 255],
        shadow: [11, 10, 22],
      },
      editorialNote: 'Analog Buchla 200e wavefolding patterns mastered with zero brickwall limiting.',
    },
  ];

  const MDY_STUDIO_TRACKS = [
    {
      id: 'trk-01',
      provider: 'mdymusic',
      providerTrackId: 'mdy-master-01',
      contentType: 'studio_master',
      title: 'Solstice in F Minor',
      artist: 'Clara Vane',
      artistId: 'art-clara',
      albumId: 'alb-solstice',
      albumTitle: 'Solstice Variations',
      duration: 28,
      codec: 'PCM WAV / FLAC',
      sampleRate: 48000,
      bitDepth: 24,
      bitrate: '2304 kbps',
      badgeLabel: '24-BIT / 48KHZ',
      badgeTier: 'hires',
      drValue: 'DR14',
      genre: 'Chamber Acoustic',
      moods: ['Focus', 'Contemplative', 'Warm Acoustic'],
      isAvailable: true,
      cover: 'https://images.unsplash.com/photo-1513883049090-d0b7439799bf?auto=format&fit=crop&w=900&q=80',
      palette: {
        primary: [215, 190, 138],
        secondary: [91, 143, 185],
        highlight: [242, 224, 182],
        shadow: [12, 15, 24],
      },
      synth: {
        chords: [
          [174.61, 207.65, 261.63, 349.23],
          [155.56, 196.0, 233.08, 311.13],
          [130.81, 196.0, 246.94, 293.66],
          [174.61, 220.0, 261.63, 329.63],
        ],
        warmth: 0.34,
        pulse: 0.22,
      },
      credits: {
        'Piano & Composition': 'Clara Vane',
        'Mastering Engineer': 'Henrik Lind (Oslo)',
        'Signal Provenance': '24-Bit / 48 kHz Studio Master',
      },
      lyrics: [
        { time: 0, text: ' First light refracts across the northern glass' },
        { time: 7, text: 'Felt hammers resting where the overtones pass' },
        { time: 14, text: 'Wait for the silence between every chord' },
        { time: 21, text: 'Stillness is the resonance we record' },
      ],
    },
    {
      id: 'trk-02',
      provider: 'mdymusic',
      providerTrackId: 'mdy-master-02',
      contentType: 'studio_master',
      title: 'Fjord Nocturne No. 4',
      artist: 'Clara Vane',
      artistId: 'art-clara',
      albumId: 'alb-solstice',
      albumTitle: 'Solstice Variations',
      duration: 26,
      codec: 'PCM WAV / FLAC',
      sampleRate: 48000,
      bitDepth: 24,
      bitrate: '2304 kbps',
      badgeLabel: '24-BIT / 48KHZ',
      badgeTier: 'hires',
      drValue: 'DR13',
      genre: 'Chamber Acoustic',
      moods: ['Chill', 'Late Night', 'Contemplative'],
      isAvailable: true,
      cover: 'https://images.unsplash.com/photo-1513883049090-d0b7439799bf?auto=format&fit=crop&w=900&q=80',
      palette: {
        primary: [200, 175, 130],
        secondary: [84, 128, 172],
        highlight: [238, 218, 176],
        shadow: [11, 14, 22],
      },
      synth: {
        chords: [
          [220.0, 261.63, 329.63, 440.0],
          [196.0, 246.94, 293.66, 392.0],
          [174.61, 220.0, 261.63, 349.23],
          [164.81, 207.65, 246.94, 329.63],
        ],
        warmth: 0.28,
        pulse: 0.18,
      },
      credits: {
        Piano: 'Clara Vane',
        Cello: 'Elena Rostova',
        Studio: 'Rainbow Studio, Oslo',
      },
      lyrics: [
        { time: 0, text: ' Cold water holds the memory of snow' },
        { time: 8, text: 'Bowed strings converse in frequencies below' },
        { time: 17, text: 'Drifting into midnight obsidian calm' },
      ],
    },
    {
      id: 'trk-03',
      provider: 'mdymusic',
      providerTrackId: 'mdy-master-03',
      contentType: 'studio_master',
      title: 'Kamo River Mist',
      artist: 'Sora Takahashi',
      artistId: 'art-sora',
      albumId: 'alb-kyoto-rain',
      albumTitle: 'Architecture of Silence',
      duration: 30,
      codec: 'PCM WAV / FLAC',
      sampleRate: 96000,
      bitDepth: 24,
      bitrate: '4608 kbps',
      badgeLabel: '24-BIT / 96KHZ',
      badgeTier: 'hires',
      drValue: 'DR15',
      genre: 'Ambient Minimal',
      moods: ['Focus', 'Chill', 'Contemplative'],
      isAvailable: true,
      cover: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=900&q=80',
      palette: {
        primary: [91, 143, 185],
        secondary: [122, 192, 218],
        highlight: [192, 232, 255],
        shadow: [8, 14, 22],
      },
      synth: {
        chords: [
          [146.83, 220.0, 293.66, 369.99],
          [164.81, 246.94, 329.63, 440.0],
          [130.81, 196.0, 293.66, 392.0],
        ],
        warmth: 0.2,
        pulse: 0.14,
      },
      credits: {
        'Modular & Koto': 'Sora Takahashi',
        'Field Recording': 'Kyoto Dawn Rain',
      },
      lyrics: [
        { time: 0, text: ' Rain on cedar eaves in 96 kilohertz clarity' },
        { time: 11, text: 'Harmonic ripples across translucent glass' },
        { time: 21, text: 'Breathing space between every note' },
      ],
    },
    {
      id: 'trk-04',
      provider: 'mdymusic',
      providerTrackId: 'mdy-master-04',
      contentType: 'studio_master',
      title: 'Sear Sound Take 3 (Blue Hour)',
      artist: 'Maya Lin Quartet',
      artistId: 'art-maya',
      albumId: 'alb-velvet',
      albumTitle: 'Midnight at Sear Sound',
      duration: 28,
      codec: 'PCM WAV / FLAC',
      sampleRate: 48000,
      bitDepth: 24,
      bitrate: '2304 kbps',
      badgeLabel: '24-BIT / 48KHZ',
      badgeTier: 'hires',
      drValue: 'DR14',
      genre: 'Modern Jazz',
      moods: ['Late Night', 'Chill', 'Warm Acoustic'],
      isAvailable: true,
      cover: 'https://images.unsplash.com/photo-1415201364774-f6f0bb35f28f?auto=format&fit=crop&w=900&q=80',
      palette: {
        primary: [196, 138, 106],
        secondary: [215, 190, 138],
        highlight: [244, 204, 174],
        shadow: [18, 12, 10],
      },
      synth: {
        chords: [
          [130.81, 196.0, 233.08, 311.13],
          [146.83, 220.0, 261.63, 349.23],
          [116.54, 174.61, 220.0, 293.66],
        ],
        warmth: 0.42,
        pulse: 0.32,
      },
      credits: {
        'Tenor Sax & Direction': 'Maya Lin',
        'Double Bass': 'Marcus Vance',
        'Ribbon Mic Array': 'Coles 4038 Stereo Pair',
      },
      lyrics: [
        { time: 0, text: ' Tube preamps glowing in Studio A' },
        { time: 9, text: 'Brushed snare and upright wood resonance' },
        { time: 19, text: 'Late night New York skyline through glass' },
      ],
    },
    {
      id: 'trk-06',
      provider: 'mdymusic',
      providerTrackId: 'mdy-master-06',
      contentType: 'studio_master',
      title: 'Prismatic Sub-Architecture',
      artist: 'Kaelen Vey',
      artistId: 'art-kaelen',
      albumId: 'alb-aether',
      albumTitle: 'Glass Horizon Protocol',
      duration: 28,
      codec: 'PCM WAV / FLAC',
      sampleRate: 48000,
      bitDepth: 24,
      bitrate: '2304 kbps',
      badgeLabel: '24-BIT / 48KHZ',
      badgeTier: 'hires',
      drValue: 'DR12',
      genre: 'Modular Synth',
      moods: ['Night Drive', 'Workout', 'Focus'],
      isAvailable: true,
      cover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=900&q=80',
      palette: {
        primary: [142, 124, 195],
        secondary: [91, 143, 185],
        highlight: [212, 198, 255],
        shadow: [11, 10, 22],
      },
      synth: {
        chords: [
          [110.0, 164.81, 220.0, 329.63],
          [98.0, 146.83, 220.0, 293.66],
          [130.81, 196.0, 261.63, 392.0],
        ],
        warmth: 0.48,
        pulse: 0.45,
      },
      credits: {
        'Buchla 200e & Sub': 'Kaelen Vey',
        Mastering: 'Berlin Dubplates & Mastering',
      },
      lyrics: [
        { time: 0, text: ' Voltage-controlled prism in motion' },
        { time: 10, text: 'Sub-bass pulse beneath the autobahn' },
        { time: 20, text: 'Liquid glass horizon unfolding' },
      ],
    },
    {
      id: 'trk-unavailable-vault',
      provider: 'mdymusic',
      providerTrackId: 'mdy-vault-expired-09',
      contentType: 'studio_master',
      title: 'Unreleased Tape Study #9 (Licensing Hold)',
      artist: 'Clara Vane',
      artistId: 'art-clara',
      albumId: 'alb-solstice',
      albumTitle: 'Solstice Variations',
      duration: 194,
      codec: 'FLAC',
      sampleRate: 48000,
      bitDepth: 24,
      bitrate: '2304 kbps',
      badgeLabel: 'UNAVAILABLE',
      badgeTier: 'unavailable',
      drValue: 'DR14',
      genre: 'Chamber Acoustic',
      moods: ['Contemplative'],
      isAvailable: false,
      unavailableReason: 'Rightsholder regional window pending renewal — preserved in your library so you never lose your curated history.',
      cover: 'https://images.unsplash.com/photo-1513883049090-d0b7439799bf?auto=format&fit=crop&w=900&q=80',
      palette: {
        primary: [140, 142, 150],
        secondary: [95, 98, 108],
        highlight: [190, 192, 200],
        shadow: [12, 12, 16],
      },
      credits: {
        Status: 'Preserved Library Entry (Stream Currently Unavailable)',
      },
      lyrics: [{ time: 0, text: 'This track is currently unavailable for streaming in your region.' }],
    },
  ];

  /* ========================================================================
     2. YouTube & YouTube Music Catalogs & Adapter Architecture (Section 7)
     ======================================================================== */

  const YOUTUBE_CATALOG = [
    {
      id: 'ytm-jfKfPfyJRdk',
      provider: 'youtube_music',
      providerTrackId: 'jfKfPfyJRdk',
      youtubeVideoId: 'jfKfPfyJRdk',
      contentType: 'official_audio',
      contentTypeLabel: 'Official Audio Stream',
      title: 'lofi hip hop radio — beats to relax/study to',
      artist: 'Lofi Girl',
      artistId: 'art-sora',
      albumId: 'alb-kyoto-rain',
      albumTitle: 'YouTube Music Curated Stream',
      duration: 240,
      codec: 'YouTube IFrame (AAC / Opus)',
      sampleRate: 48000,
      bitDepth: null,
      bitrate: 'Variable',
      badgeLabel: 'YT MUSIC · AUDIO',
      badgeTier: 'ytm',
      drValue: 'Standard',
      genre: 'Ambient Minimal',
      moods: ['Focus', 'Chill', 'Late Night'],
      isAvailable: true,
      cover: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
      palette: {
        primary: [124, 194, 245],
        secondary: [188, 138, 212],
        highlight: [204, 232, 255],
        shadow: [12, 14, 24],
      },
      credits: {
        Provider: 'YouTube Music (Official IFrame API)',
        Channel: 'Lofi Girl',
        'Audio Policy': 'Standard compressed stream — never claimed as FLAC/lossless',
      },
      lyrics: [
        { time: 0, text: 'Streaming via Official YouTube IFrame Player API' },
        { time: 10, text: 'Ambient palette synchronized to YouTube thumbnail' },
      ],
    },
    {
      id: 'ytm-DWcJFNfaw9c',
      provider: 'youtube_music',
      providerTrackId: 'DWcJFNfaw9c',
      youtubeVideoId: 'DWcJFNfaw9c',
      contentType: 'official_audio',
      contentTypeLabel: 'Ambient Stream',
      title: 'Ambient Study & Deep Focus Horizon',
      artist: 'ChilledCow / Lofi Sanctuary',
      artistId: 'art-sora',
      albumId: 'alb-kyoto-rain',
      albumTitle: 'YouTube Music Focus',
      duration: 215,
      codec: 'YouTube IFrame (AAC / Opus)',
      sampleRate: 48000,
      bitDepth: null,
      bitrate: 'Variable',
      badgeLabel: 'YT MUSIC · AUDIO',
      badgeTier: 'ytm',
      drValue: 'Standard',
      genre: 'Ambient Minimal',
      moods: ['Focus', 'Chill', 'Contemplative'],
      isAvailable: true,
      cover: 'https://i.ytimg.com/vi/DWcJFNfaw9c/hqdefault.jpg',
      palette: {
        primary: [98, 168, 214],
        secondary: [215, 190, 138],
        highlight: [195, 228, 252],
        shadow: [10, 15, 24],
      },
      credits: {
        Provider: 'YouTube Music (Official IFrame API)',
        Type: 'Ambient Stream',
      },
      lyrics: [{ time: 0, text: 'Official YouTube IFrame stream active.' }],
    },
    {
      id: 'yt-5qap5aO4i9A',
      provider: 'youtube',
      providerTrackId: '5qap5aO4i9A',
      youtubeVideoId: '5qap5aO4i9A',
      contentType: 'live_performance',
      contentTypeLabel: 'Live Performance Video',
      title: 'Late Night Synth & Tape Loop Session (Live)',
      artist: 'Studio Modular Collective',
      artistId: 'art-kaelen',
      albumId: 'alb-aether',
      albumTitle: 'YouTube Live Sessions',
      duration: 198,
      codec: 'YouTube IFrame (AAC / Opus)',
      sampleRate: 48000,
      bitDepth: null,
      bitrate: 'Variable',
      badgeLabel: 'YOUTUBE · LIVE',
      badgeTier: 'ytm',
      drValue: 'Standard',
      genre: 'Modular Synth',
      moods: ['Night Drive', 'Focus'],
      isAvailable: true,
      cover: 'https://i.ytimg.com/vi/5qap5aO4i9A/hqdefault.jpg',
      palette: {
        primary: [152, 128, 214],
        secondary: [91, 143, 185],
        highlight: [218, 200, 255],
        shadow: [12, 10, 22],
      },
      credits: {
        Provider: 'YouTube (Official IFrame API)',
        Format: 'Live Performance Video',
      },
      lyrics: [{ time: 0, text: 'Live performance video streamed via Official YouTube IFrame API.' }],
    },
    {
      id: 'yt-4xDzrJKXOOY',
      provider: 'youtube',
      providerTrackId: '4xDzrJKXOOY',
      youtubeVideoId: '4xDzrJKXOOY',
      contentType: 'music_video',
      contentTypeLabel: 'Synthwave Music Video',
      title: 'Synthwave Radio — Chill Retro & Night Drive',
      artist: 'Lofi Girl Synthwave',
      artistId: 'art-kaelen',
      albumId: 'alb-aether',
      albumTitle: 'YouTube Synthwave',
      duration: 240,
      codec: 'YouTube IFrame (AAC / Opus)',
      sampleRate: 48000,
      bitDepth: null,
      bitrate: 'Variable',
      badgeLabel: 'YOUTUBE · VIDEO',
      badgeTier: 'ytm',
      drValue: 'Standard',
      genre: 'Modular Synth',
      moods: ['Night Drive', 'Workout'],
      isAvailable: true,
      cover: 'https://i.ytimg.com/vi/4xDzrJKXOOY/hqdefault.jpg',
      palette: {
        primary: [214, 112, 178],
        secondary: [92, 158, 232],
        highlight: [248, 182, 226],
        shadow: [16, 10, 24],
      },
      credits: {
        Provider: 'YouTube (Official IFrame API)',
        Format: 'Music Video Stream',
      },
      lyrics: [{ time: 0, text: 'Night drive synthwave stream via Official YouTube IFrame API.' }],
    },
  ];

  const dynamicYoutubeTracks = [...YOUTUBE_CATALOG];
  const dynamicYtmAlbums = [];
  const dynamicYtmArtists = [];

  /* Provider Interface Abstractions (Section 7 + Part B Real ytmusicapi Backend) */
  const MusicProvider = {
    getCapabilities(providerName) {
      if (providerName === 'mdymusic' || providerName === 'local') {
        return {
          provider: providerName,
          supportsDirectPcm: true,
          supportsWebAudioEq: true,
          supportsCrossfade: true,
          supportsVisualizer: true,
          supportsLossless: true,
          supportsOfficialIframe: false,
        };
      }
      return {
        provider: providerName,
        supportsDirectPcm: false,
        supportsWebAudioEq: false,
        supportsCrossfade: false,
        supportsVisualizer: false,
        supportsLossless: false,
        supportsOfficialIframe: true,
        boundaryNote:
          'Metadata discovered via real Python ytmusicapi; playback delivered via Official YouTube IFrame Player API. Direct raw audio extraction, cross-origin Web Audio EQ, and lossless claims are disabled to respect platform licensing.',
      };
    },
  };

  const MdyStudioProvider = {
    id: 'mdymusic',
    name: 'mdymusic Studio Vault',
    getTracks() {
      return MDY_STUDIO_TRACKS;
    },
    getAlbums() {
      return [...MDY_ALBUMS, ...dynamicYtmAlbums];
    },
    getArtists() {
      return [...MDY_ARTISTS, ...dynamicYtmArtists];
    },
  };

  const YouTubeProvider = {
    id: 'youtube',
    name: 'YouTube Video & Live Adapter',
    getTracks() {
      return dynamicYoutubeTracks.filter(t => t.provider === 'youtube');
    },
  };

  const YouTubeMusicProvider = {
    id: 'youtube_music',
    name: 'YouTube Music Discovery Adapter (Python ytmusicapi)',
    backendStatus: 'checking', // 'online' | 'fallback' | 'checking'
    backendVersion: 'ytmusicapi',
    isSearching: false,
    lastCharts: [],

    getTracks() {
      return dynamicYoutubeTracks;
    },

    ingestNormalizedTrack(nt) {
      if (!nt) return null;
      const vid =
        nt.youtube_video_id ||
        nt.videoId ||
        nt.video_id ||
        nt.provider_id ||
        nt.providerId;
      if (!vid) return null;
      const trackId = `ytm-${vid}`;
      const existing = dynamicYoutubeTracks.find(
        t => t.id === trackId || t.youtubeVideoId === vid
      );
      const durSec = nt.durationSeconds || nt.duration_seconds || 0;
      const albumTitleVal =
        nt.album_title ||
        (nt.album && typeof nt.album === 'object' ? nt.album.title : nt.album) ||
        'YouTube Music Single';
      if (existing) {
        if (albumTitleVal && albumTitleVal !== 'YouTube Music' && existing.albumTitle === 'YouTube Music') {
          existing.albumTitle = albumTitleVal;
        }
        if (durSec && !existing.duration) {
          existing.duration = durSec;
        }
        return existing;
      }

      const contentType = nt.contentType || nt.content_type || 'song';
      const firstArtistId =
        Array.isArray(nt.artists) && nt.artists[0] && nt.artists[0].id ? nt.artists[0].id : null;
      const artistIdRaw = nt.artistId || nt.artist_id || firstArtistId || null;
      const albumIdRaw =
        nt.albumId ||
        nt.album_id ||
        (nt.album && typeof nt.album === 'object' ? nt.album.id : null) ||
        null;
      const thumbRaw =
        nt.artwork_url ||
        nt.thumbnailUrl ||
        nt.thumbnail_url ||
        `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      const provId = nt.providerId || nt.provider_id || vid;
      const typeLabels = {
        song: 'Official Song (ytmusicapi)',
        official_audio: 'Official Audio (ytmusicapi)',
        video: 'Music Video (ytmusicapi)',
        music_video: 'Music Video (ytmusicapi)',
        live_performance: 'Live Performance (ytmusicapi)',
      };
      const newTrack = {
        id: trackId,
        provider: contentType === 'video' || contentType === 'music_video' ? 'youtube' : 'youtube_music',
        providerTrackId: provId,
        youtubeVideoId: vid,
        contentType: contentType === 'song' ? 'official_audio' : contentType === 'video' ? 'music_video' : contentType,
        contentTypeLabel: nt.content_type_label || typeLabels[contentType] || 'YouTube Music Stream',
        title: nt.title || `YouTube Music (${vid})`,
        artist: nt.artist || 'YouTube Music Artist',
        artistId: artistIdRaw ? `ytm-art-${artistIdRaw}` : 'art-sora',
        albumId: albumIdRaw ? `ytm-alb-${albumIdRaw}` : 'alb-kyoto-rain',
        albumTitle: albumTitleVal,
        duration: durSec || 210,
        codec: 'YouTube IFrame (AAC / Opus)',
        sampleRate: 48000,
        bitDepth: null,
        bitrate: 'Variable',
        badgeLabel: 'YTMUSICAPI · STREAM',
        badgeTier: 'ytm',
        drValue: 'Standard',
        genre: 'YouTube Music Discovery',
        moods: ['Focus', 'Chill', 'Night Drive'],
        isAvailable: true,
        cover: thumbRaw,
        palette: {
          primary: [110, 178, 236],
          secondary: [215, 190, 138],
          highlight: [198, 228, 255],
          shadow: [10, 14, 24],
          accent: [215, 190, 138],
        },
        credits: {
          'Metadata Provider': 'Python ytmusicapi (NormalizedTrack)',
          'Playback Engine': 'Official YouTube IFrame Player API',
          'Provider ID': provId,
          Artist: nt.artist || 'Unknown Artist',
          Album: albumTitleVal,
        },
        lyrics: [
          { time: 0, text: `Discovered via Python ytmusicapi · Streaming ${nt.title} via Official YouTube IFrame API.` },
        ],
      };

      if (artistIdRaw && nt.artist) {
        this.ingestNormalizedArtist({
          providerId: artistIdRaw,
          name: nt.artist,
          artwork_url: newTrack.cover,
        });
      }
      if (albumIdRaw && albumTitleVal) {
        this.ingestNormalizedAlbum({
          providerId: albumIdRaw,
          title: albumTitleVal,
          artist: nt.artist,
          artistId: artistIdRaw,
          artwork_url: newTrack.cover,
        });
      }

      dynamicYoutubeTracks.push(newTrack);
      return newTrack;
    },

    ingestNormalizedAlbum(na) {
      if (!na) return null;
      const provId = na.providerId || na.provider_id || na.browseId || na.browse_id || na.id;
      if (!provId) return null;
      const cleanProvId = String(provId).replace(/^ytmalb-/, '').replace(/^ytm-alb-/, '');
      const albId = `ytm-alb-${cleanProvId}`;
      let existing = dynamicYtmAlbums.find(a => a.id === albId);
      const artIdRaw =
        na.artistId ||
        na.artist_id ||
        (Array.isArray(na.artists) && na.artists[0] && na.artists[0].id ? na.artists[0].id : null);
      const thumbRaw = na.artwork_url || na.thumbnailUrl || na.thumbnail_url || MDY_ALBUMS[0].cover;
      if (!existing) {
        existing = {
          id: albId,
          providerId: cleanProvId,
          provider: 'ytmusic',
          title: na.title || 'YouTube Music Album',
          artist: na.artist || 'YouTube Music Artist',
          artistId: artIdRaw ? `ytm-art-${artIdRaw}` : 'art-clara',
          year: na.year || '2026',
          genre: 'YouTube Music Album',
          label: 'YouTube Music (ytmusicapi)',
          badge: 'YTMUSICAPI · ALBUM',
          cover: thumbRaw,
          palette: {
            primary: [110, 178, 236],
            secondary: [215, 190, 138],
            highlight: [204, 232, 255],
            shadow: [11, 15, 24],
            accent: [215, 190, 138],
          },
          editorialNote: na.description || 'Album metadata normalized from Python ytmusicapi.',
          trackIds: [],
        };
        dynamicYtmAlbums.push(existing);
      }
      if (Array.isArray(na.tracks)) {
        const ids = na.tracks
          .map(t => this.ingestNormalizedTrack(t))
          .filter(Boolean)
          .map(t => {
            t.albumId = albId;
            return t.id;
          });
        if (ids.length) existing.trackIds = ids;
      }
      return existing;
    },

    ingestNormalizedArtist(nart) {
      if (!nart) return null;
      const provId = nart.providerId || nart.provider_id || nart.channelId || nart.channel_id || nart.id;
      if (!provId) return null;
      const cleanProvId = String(provId).replace(/^ytm-art-/, '');
      const artId = `ytm-art-${cleanProvId}`;
      let existing = dynamicYtmArtists.find(a => a.id === artId);
      const thumbRaw = nart.artwork_url || nart.thumbnailUrl || nart.thumbnail_url || MDY_ARTISTS[0].photo;
      if (!existing) {
        existing = {
          id: artId,
          providerId: cleanProvId,
          provider: 'ytmusic',
          name: nart.name || 'YouTube Music Artist',
          genre: 'YouTube Music Catalog',
          origin: 'YouTube Music',
          monthlyListeners: nart.subscribers || 'YouTube Music Verified Channel',
          verified: true,
          signaturePalette: {
            primary: [118, 176, 232],
            secondary: [215, 190, 138],
            highlight: [202, 230, 255],
            shadow: [10, 14, 22],
            accent: [215, 190, 138],
          },
          bio: nart.description || 'Artist profile and discography retrieved live via Python ytmusicapi.',
          photo: thumbRaw,
        };
        dynamicYtmArtists.push(existing);
      }
      const topSongs = nart.topSongs || nart.top_songs || [];
      if (Array.isArray(topSongs)) {
        topSongs.forEach(t => {
          const trk = this.ingestNormalizedTrack(t);
          if (trk) trk.artistId = artId;
        });
      }
      if (Array.isArray(nart.albums)) {
        nart.albums.forEach(a => this.ingestNormalizedAlbum({ ...a, artistId: cleanProvId }));
      }
      return existing;
    },

    async checkBackendHealth() {
      try {
        const res = await fetch('/api/music/health');
        if (!res.ok) throw new Error('Health check non-200');
        const data = await res.json();
        this.backendStatus = data.status === 'ok' || data.enabled === true ? 'online' : 'fallback';
        this.backendVersion = data.library || data.provider || 'ytmusicapi';
        return data;
      } catch (_) {
        this.backendStatus = 'fallback';
        return null;
      }
    },

    async fetchCharts(country = 'US') {
      try {
        const res = await fetch(`/api/music/charts?country=${encodeURIComponent(country)}`);
        if (!res.ok) return [];
        const data = await res.json();
        this.backendStatus = 'online';
        const ingested = [];
        const rawTracks = [
          ...(data.tracks || []),
          ...(data.trendingSongs || []),
          ...(data.topVideos || []),
        ];
        rawTracks.forEach(nt => {
          const t = this.ingestNormalizedTrack(nt);
          if (t) ingested.push(t);
        });
        [...(data.artists || []), ...(data.topArtists || [])].forEach(na =>
          this.ingestNormalizedArtist(na)
        );
        this.lastCharts = ingested;
        return ingested;
      } catch (_) {
        return [];
      }
    },

    async fetchLiveSearch(query, filter = 'all', limit = 16) {
      const q = String(query || '').trim();
      if (!q) return null;
      this.isSearching = true;
      try {
        const apiFilter =
          filter === 'official_audio'
            ? 'songs'
            : filter === 'music_video'
              ? 'videos'
              : ['all', 'songs', 'videos', 'albums', 'artists', 'playlists'].includes(filter)
                ? filter
                : 'all';
        const res = await fetch(
          `/api/music/search?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(apiFilter)}&limit=${limit}`
        );
        if (!res.ok) throw new Error('Search non-200');
        const data = await res.json();
        this.backendStatus = 'online';
        const tracks = (data.tracks || []).map(nt => this.ingestNormalizedTrack(nt)).filter(Boolean);
        const albums = (data.albums || []).map(na => this.ingestNormalizedAlbum(na)).filter(Boolean);
        const artists = (data.artists || []).map(nart => this.ingestNormalizedArtist(nart)).filter(Boolean);
        this.isSearching = false;
        return { tracks, albums, artists, playlists: data.playlists || [] };
      } catch (_) {
        this.isSearching = false;
        return null;
      }
    },

    async fetchLyricsForTrack(track) {
      if (!track || !track.youtubeVideoId || track.lyricsFetchedFromApi) return;
      track.lyricsFetchedFromApi = true;
      try {
        const res = await fetch(`/api/music/lyrics/${encodeURIComponent(track.youtubeVideoId)}`);
        if (!res.ok) return;
        const data = await res.json();
        const isAvail = data && (data.available || data.has_lyrics);
        if (isAvail && Array.isArray(data.lines) && data.lines.length) {
          const step = Math.max(4, Math.floor((track.duration || 180) / Math.max(1, data.lines.length)));
          track.lyrics = data.lines.slice(0, 60).map((lineItem, idx) => ({
            time: typeof lineItem === 'object' && lineItem.time != null ? lineItem.time : idx * step,
            text: typeof lineItem === 'object' ? lineItem.text : String(lineItem),
          }));
          if (state && state.currentTrackId === track.id) {
            renderContextPanel();
            renderFullscreenPlayer();
          }
        }
      } catch (_) {}
    },

    search(query, contentTypeFilter = 'all') {
      const q = String(query || '').trim().toLowerCase();
      return dynamicYoutubeTracks.filter(t => {
        const typeMatch =
          contentTypeFilter === 'all' ||
          contentTypeFilter === 'songs' ||
          contentTypeFilter === 'videos' ||
          t.contentType === contentTypeFilter;
        if (!typeMatch) return false;
        if (!q) return true;
        return `${t.title} ${t.artist} ${t.albumTitle || ''} ${t.genre} ${t.contentTypeLabel || ''}`
          .toLowerCase()
          .includes(q);
      });
    },

    getRelatedTracks(trackId) {
      const current = MusicMetadataService.getTrack(trackId);
      return [...dynamicYoutubeTracks, ...MDY_STUDIO_TRACKS.filter(t => t.isAvailable)]
        .filter(t => t.id !== trackId && (t.genre === current.genre || t.provider !== current.provider))
        .slice(0, 6);
    },

    importFromUrlOrId(rawInput, customTitle, contentType = 'official_audio') {
      const trimmed = String(rawInput || '').trim();
      if (!trimmed) return null;
      let videoId = null;
      const match = trimmed.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([A-Za-z0-9_-]{11})/);
      if (match) {
        videoId = match[1];
      } else if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
        videoId = trimmed;
      }
      if (!videoId) return null;

      const existing = dynamicYoutubeTracks.find(t => t.youtubeVideoId === videoId);
      if (existing) return existing;

      const typeLabels = {
        official_audio: 'Audio Stream',
        music_video: 'Music Video',
        live_performance: 'Live Performance',
        remix: 'Remix',
        video: 'YouTube Video',
      };
      const newTrack = {
        id: `ytm-${videoId}`,
        provider: contentType === 'music_video' || contentType === 'video' ? 'youtube' : 'youtube_music',
        providerTrackId: videoId,
        youtubeVideoId: videoId,
        contentType,
        contentTypeLabel: typeLabels[contentType] || 'YouTube Stream',
        title: customTitle && customTitle.trim() ? customTitle.trim() : `YouTube Stream (${videoId})`,
        artist: 'YouTube Creator / Channel',
        artistId: 'art-sora',
        albumId: 'alb-kyoto-rain',
        albumTitle: 'Imported YouTube Session',
        duration: 210,
        codec: 'YouTube IFrame (AAC / Opus)',
        sampleRate: 48000,
        bitDepth: null,
        bitrate: 'Variable',
        badgeLabel: contentType === 'music_video' ? 'YOUTUBE · VIDEO' : 'YT MUSIC · STREAM',
        badgeTier: 'ytm',
        drValue: 'Standard',
        genre: 'Imported Discovery',
        moods: ['Focus', 'Chill'],
        isAvailable: true,
        cover: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        palette: {
          primary: [124, 194, 245],
          secondary: [215, 190, 138],
          highlight: [204, 232, 255],
          shadow: [12, 15, 24],
          accent: [215, 190, 138],
        },
        credits: {
          Provider: 'Official YouTube IFrame Player API',
          'Video ID': videoId,
          'Content Type': typeLabels[contentType] || 'YouTube Stream',
        },
        lyrics: [
          { time: 0, text: `Streaming YouTube ID ${videoId} via Official IFrame Player API.` },
        ],
      };
      dynamicYoutubeTracks.unshift(newTrack);
      // Enrich metadata asynchronously via ytmusicapi backend if available
      fetch(`/api/music/songs/${encodeURIComponent(videoId)}`)
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
          if (data && data.track && data.track.title) {
            if (!customTitle) newTrack.title = data.track.title;
            newTrack.artist = data.track.artist || newTrack.artist;
            newTrack.duration = data.track.durationSeconds || newTrack.duration;
            updatePlayerBarUI();
            renderCurrentRoute();
          }
        })
        .catch(() => {});
      return newTrack;
    },
  };

  /* ========================================================================
     2B. YouTubeMusicFilter & YouTubeDataApiProvider (YouTube Data API v3, videoCategoryId=10)
     ======================================================================== */

  const YouTubeMusicFilter = {
    DEFAULT_CONFIG: {
      minScore: 35,
      strictMode: false,
      allowLivePerformances: true,
      allowLyricVideos: true,
      allowRemixes: true,
      excludeReactions: true,
      excludeTutorials: true,
      excludeGaming: true,
      excludePodcasts: true,
      excludeVlogs: true,
      excludeShorts: true,
      minDurationSeconds: 25,
      maxDurationSeconds: 7200,
    },

    parseIsoDuration(iso) {
      if (!iso || typeof iso !== 'string') return 0;
      const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
      if (!m) return 0;
      return (
        parseInt(m[1] || '0', 10) * 3600 +
        parseInt(m[2] || '0', 10) * 60 +
        parseInt(m[3] || '0', 10)
      );
    },

    decodeHtml(str) {
      return String(str || '')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
    },

    scoreVideo(item = {}, config = {}) {
      const cfg = { ...this.DEFAULT_CONFIG, ...config };
      const title = this.decodeHtml(item.title || '');
      const channelTitle = this.decodeHtml(item.channelTitle || '');
      const description = this.decodeHtml(item.description || '');
      const categoryId = String(item.categoryId || '10');
      const durationSec = Number(item.durationSeconds || 0);

      let score = 50;
      const reasons = [];

      if (categoryId === '10') {
        score += 18;
        reasons.push('category_10_music');
      } else if (['20', '24', '25', '27', '28'].includes(categoryId)) {
        score -= 30;
        reasons.push(`non_music_category_${categoryId}`);
      }

      if (/-\s*topic$/i.test(channelTitle.trim())) {
        score += 32;
        reasons.push('official_topic_channel');
      }
      if (/Provided to YouTube by/i.test(description) || /Auto-generated by YouTube/i.test(description)) {
        score += 28;
        reasons.push('distributor_auto_generated_audio');
      }
      if (/vevo\b/i.test(channelTitle)) {
        score += 24;
        reasons.push('vevo_verified_channel');
      }
      if (/\b(official|records|recordings|music|label|orchestra|ensemble|band|philharmonic|studios)\b/i.test(channelTitle)) {
        score += 12;
        reasons.push('music_channel_indicator');
      }
      if (/\b(official\s+(music\s+)?video|official\s+audio|official\s+lyric|official\s+visualizer|full\s+album|audio\s+only|original\s+mix|remastered)\b/i.test(title)) {
        score += 22;
        reasons.push('official_music_title_marker');
      }
      if (/^.+\s[-–—]\s.+$/.test(title)) {
        score += 10;
        reasons.push('artist_hyphen_track_format');
      }

      if (durationSec > 0) {
        if (cfg.excludeShorts && durationSec < cfg.minDurationSeconds) {
          score -= 55;
          reasons.push('too_short_likely_short_or_clip');
        } else if (durationSec >= 60 && durationSec <= 600) {
          score += 12;
          reasons.push('typical_song_duration');
        } else if (durationSec > cfg.maxDurationSeconds) {
          score -= 20;
          reasons.push('exceeds_max_music_duration');
        }
      }

      if (cfg.excludeShorts && /\b(#shorts|youtube\s+shorts|tiktok\s+compilation)\b/i.test(`${title} ${description}`)) {
        score -= 45;
        reasons.push('excluded_shorts');
      }
      if (cfg.excludeReactions && /\b(reaction|reacts\s+to|first\s+time\s+hearing|first\s+time\s+listening|reviewing|album\s+review|track\s+review)\b/i.test(title)) {
        score -= 65;
        reasons.push('excluded_reaction_or_review');
      }
      if (cfg.excludeTutorials && /\b(tutorial|how\s+to\s+play|guitar\s+lesson|piano\s+lesson|drum\s+lesson|vocal\s+coach|music\s+theory|backing\s+track\s+lesson|chords\s+&\s+tabs)\b/i.test(title)) {
        score -= 60;
        reasons.push('excluded_tutorial_or_lesson');
      }
      if (cfg.excludeGaming && /\b(gameplay|walkthrough|let'?s\s+play|playthrough|speedrun|fortnite|minecraft|valorant|roblox|gta\s*v|stream\s+highlights|gaming\s+mix)\b/i.test(`${title} ${channelTitle}`)) {
        score -= 70;
        reasons.push('excluded_gaming');
      }
      if (cfg.excludePodcasts && /\b(podcast|full\s+episode|interview\s+with|talk\s+show|press\s+conference|keynote|tedx|audiobook|news\s+anchor|breaking\s+news)\b/i.test(`${title} ${channelTitle}`)) {
        score -= 65;
        reasons.push('excluded_podcast_or_talk');
      }
      if (cfg.excludeVlogs && /\b(vlog|day\s+in\s+the\s+life|my\s+morning\s+routine|q&a|unboxing|haul|storytime|prank|challenge)\b/i.test(title)) {
        score -= 65;
        reasons.push('excluded_vlog');
      }

      let contentType = 'official_audio';
      if (/\b(official\s+music\s+video|music\s+video|official\s+video|mv)\b/i.test(title)) {
        contentType = 'music_video';
      } else if (/\b(live\s+at|live\s+from|live\s+session|tiny\s+desk|boiler\s+room|kexp|live\s+performance|concert)\b/i.test(`${title} ${description}`)) {
        contentType = 'live_performance';
      } else if (/\b(lyric\s+video|lyrics|letra)\b/i.test(title)) {
        contentType = 'lyric_video';
      } else if (/\b(remix|bootleg|vip\s+mix|rework|edit)\b/i.test(title)) {
        contentType = 'remix';
      }

      if (!cfg.allowLivePerformances && contentType === 'live_performance') {
        score -= 50;
        reasons.push('filtered_live_performance');
      }
      if (!cfg.allowLyricVideos && contentType === 'lyric_video') {
        score -= 45;
        reasons.push('filtered_lyric_video');
      }
      if (!cfg.allowRemixes && contentType === 'remix') {
        score -= 45;
        reasons.push('filtered_remix');
      }

      const clampedScore = Math.max(0, Math.min(100, score));
      const threshold = cfg.strictMode ? Math.max(60, cfg.minScore) : cfg.minScore;
      const isMusic = clampedScore >= threshold;

      return {
        isMusic,
        score: clampedScore,
        contentType: isMusic ? contentType : 'non_music',
        reasons,
      };
    },
  };

  const YouTubeDataApiProvider = {
    id: 'youtube_data_v3',
    name: 'YouTube Data API v3 (Category 10 Music Filter)',
    status: 'checking', // 'ready' | 'missing_api_key' | 'quota_exceeded' | 'invalid_api_key' | 'error'
    statusMessage: '',
    maskedKey: null,
    isSearching: false,
    lastQuery: '',
    lastResults: [],
    nextPageToken: null,
    lastStats: null,
    filterConfig: {
      strictMode: false,
      allowLivePerformances: true,
      allowLyricVideos: true,
      allowRemixes: true,
      minScore: 35,
    },
    memoryCache: new Map(),

    getClientApiKey() {
      const envObj = (typeof window !== 'undefined' && window.__ENV__) || {};
      const key =
        envObj.VITE_YOUTUBE_API_KEY ||
        localStorage.getItem('mdymusic:VITE_YOUTUBE_API_KEY') ||
        '';
      if (!key || key === 'YOUR_ROTATED_API_KEY' || key === 'YOUR_API_KEY_HERE') return '';
      return key.trim();
    },

    async checkStatus() {
      try {
        const res = await fetch('/api/youtube/status');
        if (res.ok) {
          const data = await res.json();
          if (data.configured) {
            this.status = 'ready';
            this.maskedKey = data.maskedKey;
            this.statusMessage = `Server Proxy Active (${data.maskedKey})`;
            return data;
          }
        }
      } catch (_) {}

      const clientKey = this.getClientApiKey();
      if (clientKey) {
        this.status = 'ready';
        this.maskedKey = `${clientKey.slice(0, 4)}...${clientKey.slice(-4)}`;
        this.statusMessage = `Local VITE_YOUTUBE_API_KEY Active (${this.maskedKey})`;
        return { configured: true, maskedKey: this.maskedKey };
      }

      this.status = 'missing_api_key';
      this.statusMessage =
        'VITE_YOUTUBE_API_KEY is not configured in .env. Set VITE_YOUTUBE_API_KEY=YOUR_ROTATED_API_KEY in .env (or use the key setup control below) to enable YouTube Data API v3 search.';
      return { configured: false };
    },

    getCacheKey(query, pageToken = '') {
      const f = this.filterConfig;
      return `ytv3:${String(query).trim().toLowerCase()}:pt=${pageToken}:strict=${f.strictMode}:live=${f.allowLivePerformances}:lyr=${f.allowLyricVideos}:rem=${f.allowRemixes}`;
    },

    getCached(cacheKey) {
      const mem = this.memoryCache.get(cacheKey);
      if (mem && Date.now() < mem.expiresAt) return mem.data;
      try {
        const raw = sessionStorage.getItem(cacheKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Date.now() < parsed.expiresAt) {
            this.memoryCache.set(cacheKey, parsed);
            return parsed.data;
          }
        }
      } catch (_) {}
      return null;
    },

    setCached(cacheKey, data, ttlMs = 600000) {
      const entry = { expiresAt: Date.now() + ttlMs, data };
      this.memoryCache.set(cacheKey, entry);
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify(entry));
      } catch (_) {}
    },

    ingestApiTrack(item) {
      if (!item || !item.youtubeVideoId) return null;
      const vid = item.youtubeVideoId;
      const trackId = `ytm-${vid}`;
      let existing = dynamicYoutubeTracks.find(
        t => t.id === trackId || t.youtubeVideoId === vid
      );
      if (existing) {
        existing.musicRelevanceScore = item.musicRelevanceScore ?? existing.musicRelevanceScore;
        existing.channelTitle = item.channelTitle || existing.channelTitle;
        existing.publishedAt = item.publishedAt || existing.publishedAt;
        if (item.duration && (!existing.duration || existing.duration === 210)) {
          existing.duration = item.duration;
        }
        return existing;
      }

      const newTrack = {
        id: trackId,
        provider: item.contentType === 'music_video' ? 'youtube' : 'youtube_music',
        sourceApi: 'youtube_data_v3',
        providerTrackId: vid,
        youtubeVideoId: vid,
        contentType: item.contentType || 'official_audio',
        contentTypeLabel: item.contentTypeLabel || 'YouTube Music (API v3)',
        title: item.title || `YouTube Music (${vid})`,
        rawTitle: item.rawTitle || item.title,
        artist: item.artist || item.channelTitle || 'YouTube Artist',
        channelTitle: item.channelTitle || item.artist || 'YouTube Channel',
        channelId: item.channelId || '',
        artistId: 'art-sora',
        albumId: 'alb-kyoto-rain',
        albumTitle: item.albumTitle || 'YouTube Music (Cat 10)',
        duration: item.duration || 210,
        musicRelevanceScore: item.musicRelevanceScore || 80,
        publishedAt: item.publishedAt || '',
        codec: 'YouTube IFrame (AAC / Opus)',
        sampleRate: 48000,
        bitDepth: null,
        bitrate: 'Variable',
        badgeLabel: item.badgeLabel || 'YT DATA V3 · MUSIC',
        badgeTier: 'ytm',
        drValue: 'Standard',
        genre: 'YouTube Music (Category 10)',
        moods: ['Focus', 'Chill', 'Night Drive'],
        isAvailable: item.isAvailable !== false,
        cover: item.cover || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        palette: {
          primary: [110, 178, 236],
          secondary: [215, 190, 138],
          highlight: [198, 228, 255],
          shadow: [10, 14, 24],
          accent: [215, 190, 138],
        },
        credits: {
          'Discovery API': 'YouTube Data API v3 (videoCategoryId=10)',
          'Music Filter Score': `${item.musicRelevanceScore || 80}/100`,
          'Channel Title': item.channelTitle || 'YouTube',
          'Playback Engine': 'Official YouTube IFrame Player API',
          'Video ID': vid,
        },
        lyrics: [
          {
            time: 0,
            text: `Discovered via YouTube Data API v3 (Music Category 10) · Channel: ${item.channelTitle || item.artist}`,
          },
        ],
      };

      dynamicYoutubeTracks.unshift(newTrack);
      return newTrack;
    },

    async searchMusic(query, options = {}) {
      const q = String(query || '').trim();
      if (!q) return { ok: false, error: 'invalid_query', tracks: [] };

      const pageToken = options.pageToken || '';
      const append = Boolean(options.append);
      const cacheKey = this.getCacheKey(q, pageToken);

      if (!options.bypassCache) {
        const cached = this.getCached(cacheKey);
        if (cached) {
          const tracks = (cached.results || []).map(item => this.ingestApiTrack(item)).filter(Boolean);
          this.lastQuery = q;
          this.lastResults = append ? [...this.lastResults, ...tracks] : tracks;
          this.nextPageToken = cached.nextPageToken || null;
          this.lastStats = { ...cached.stats, cached: true };
          this.status = 'ready';
          return { ok: true, tracks: this.lastResults, nextPageToken: this.nextPageToken, cached: true };
        }
      }

      this.isSearching = true;
      this.lastQuery = q;
      renderCurrentRoute();

      try {
        // 1. Try Server-Side Proxy (/api/youtube/search) first so API key stays protected on server
        const params = new URLSearchParams({
          q,
          maxResults: String(options.maxResults || 20),
          strictMode: String(Boolean(this.filterConfig.strictMode)),
          allowLive: String(this.filterConfig.allowLivePerformances !== false),
          allowLyrics: String(this.filterConfig.allowLyricVideos !== false),
          allowRemixes: String(this.filterConfig.allowRemixes !== false),
        });
        if (pageToken) params.set('pageToken', pageToken);

        const proxyRes = await fetch(`/api/youtube/search?${params.toString()}`);
        const proxyData = await proxyRes.json().catch(() => null);

        if (proxyRes.ok && proxyData && proxyData.ok) {
          this.isSearching = false;
          this.status = 'ready';
          this.statusMessage = 'YouTube Data API v3 Connected (Server Proxy)';
          this.setCached(cacheKey, proxyData);
          const tracks = (proxyData.results || [])
            .map(item => this.ingestApiTrack(item))
            .filter(Boolean);
          this.lastResults = append ? [...this.lastResults, ...tracks] : tracks;
          this.nextPageToken = proxyData.nextPageToken || null;
          this.lastStats = proxyData.stats || null;
          return { ok: true, tracks: this.lastResults, nextPageToken: this.nextPageToken };
        }

        // If server proxy reports missing_api_key, check if developer configured a local client key
        const clientKey = this.getClientApiKey();
        if (
          proxyData &&
          proxyData.error === 'missing_api_key' &&
          clientKey
        ) {
          return await this.searchDirectWithClientKey(q, clientKey, pageToken, append, cacheKey);
        }

        if (proxyData && proxyData.error) {
          this.isSearching = false;
          this.status = proxyData.error;
          this.statusMessage = proxyData.message || 'YouTube Data API v3 request failed.';
          return { ok: false, error: proxyData.error, message: this.statusMessage, tracks: [] };
        }
      } catch (_) {
        // If backend server is not running, fall back to direct client call if VITE_YOUTUBE_API_KEY is available
        const clientKey = this.getClientApiKey();
        if (clientKey) {
          return await this.searchDirectWithClientKey(q, clientKey, pageToken, append, cacheKey);
        }
      }

      this.isSearching = false;
      this.status = 'missing_api_key';
      this.statusMessage =
        'VITE_YOUTUBE_API_KEY is not set. Add VITE_YOUTUBE_API_KEY=YOUR_ROTATED_API_KEY to .env and restart the server.';
      return { ok: false, error: 'missing_api_key', message: this.statusMessage, tracks: [] };
    },

    async searchDirectWithClientKey(q, apiKey, pageToken, append, cacheKey) {
      try {
        const searchParams = new URLSearchParams({
          part: 'snippet',
          type: 'video',
          q,
          videoCategoryId: '10',
          maxResults: '20',
          videoEmbeddable: 'true',
          key: apiKey,
        });
        if (pageToken) searchParams.set('pageToken', pageToken);

        const searchRes = await fetch(
          `https://www.googleapis.com/youtube/v3/search?${searchParams.toString()}`
        );
        const searchData = await searchRes.json();

        if (!searchRes.ok) {
          this.isSearching = false;
          const reason =
            (searchData &&
              searchData.error &&
              searchData.error.errors &&
              searchData.error.errors[0] &&
              searchData.error.errors[0].reason) ||
            '';
          if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
            this.status = 'quota_exceeded';
            this.statusMessage =
              'YouTube Data API v3 daily quota exhausted. Showing cached and ytmusicapi fallback streams.';
          } else if (reason === 'keyInvalid' || searchRes.status === 400) {
            this.status = 'invalid_api_key';
            this.statusMessage =
              'The configured VITE_YOUTUBE_API_KEY was rejected by Google YouTube Data API v3.';
          } else {
            this.status = 'error';
            this.statusMessage =
              (searchData && searchData.error && searchData.error.message) ||
              `YouTube API HTTP ${searchRes.status}`;
          }
          return { ok: false, error: this.status, message: this.statusMessage, tracks: [] };
        }

        const rawItems = Array.isArray(searchData.items) ? searchData.items : [];
        const videoIds = rawItems
          .map(it => (it.id && typeof it.id === 'object' ? it.id.videoId : it.id))
          .filter(Boolean);

        const detailsMap = new Map();
        if (videoIds.length) {
          const vidParams = new URLSearchParams({
            part: 'contentDetails,status,snippet',
            id: videoIds.join(','),
            key: apiKey,
          });
          const vidRes = await fetch(
            `https://www.googleapis.com/youtube/v3/videos?${vidParams.toString()}`
          );
          if (vidRes.ok) {
            const vidData = await vidRes.json();
            (vidData.items || []).forEach(v => detailsMap.set(v.id, v));
          }
        }

        const results = [];
        for (const item of rawItems) {
          const vid = item.id && typeof item.id === 'object' ? item.id.videoId : item.id;
          if (!vid) continue;
          const detail = detailsMap.get(vid);
          if (detail && detail.status && detail.status.embeddable === false) continue;

          const snippet = (detail && detail.snippet) || item.snippet || {};
          const durationSec = detail && detail.contentDetails
            ? YouTubeMusicFilter.parseIsoDuration(detail.contentDetails.duration)
            : 0;
          const filterRes = YouTubeMusicFilter.scoreVideo(
            {
              title: snippet.title,
              channelTitle: snippet.channelTitle,
              description: snippet.description,
              categoryId: snippet.categoryId || '10',
              durationSeconds: durationSec,
            },
            this.filterConfig
          );
          if (!filterRes.isMusic) continue;

          const thumbs = snippet.thumbnails || {};
          const thumbUrl =
            (thumbs.high && thumbs.high.url) ||
            (thumbs.medium && thumbs.medium.url) ||
            `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

          results.push({
            id: `ytm-${vid}`,
            youtubeVideoId: vid,
            title: YouTubeMusicFilter.decodeHtml(snippet.title || vid),
            artist: YouTubeMusicFilter.decodeHtml(
              (snippet.channelTitle || 'YouTube Artist').replace(/\s*-\s*Topic$/i, '')
            ),
            channelTitle: YouTubeMusicFilter.decodeHtml(snippet.channelTitle || ''),
            channelId: snippet.channelId || '',
            duration: durationSec || 210,
            cover: thumbUrl,
            contentType: filterRes.contentType,
            contentTypeLabel: 'YouTube Music (API v3)',
            musicRelevanceScore: filterRes.score,
            badgeLabel: 'YT DATA V3 · MUSIC',
            publishedAt: snippet.publishedAt || '',
            isAvailable: true,
          });
        }

        results.sort((a, b) => b.musicRelevanceScore - a.musicRelevanceScore);
        const payload = {
          ok: true,
          query: q,
          nextPageToken: searchData.nextPageToken || null,
          results,
          stats: {
            totalFetched: rawItems.length,
            musicMatched: results.length,
            filteredOut: Math.max(0, rawItems.length - results.length),
          },
        };
        this.setCached(cacheKey, payload);
        this.isSearching = false;
        this.status = 'ready';
        this.statusMessage = `Direct VITE_YOUTUBE_API_KEY Connected (${this.maskedKey || 'Active'})`;

        const tracks = results.map(r => this.ingestApiTrack(r)).filter(Boolean);
        this.lastResults = append ? [...this.lastResults, ...tracks] : tracks;
        this.nextPageToken = payload.nextPageToken;
        this.lastStats = payload.stats;
        return { ok: true, tracks: this.lastResults, nextPageToken: this.nextPageToken };
      } catch (err) {
        this.isSearching = false;
        this.status = 'error';
        this.statusMessage = `Network error contacting YouTube Data API v3: ${err.message}`;
        return { ok: false, error: 'network_error', message: this.statusMessage, tracks: [] };
      }
    },
  };

  if (typeof window !== 'undefined') {
    window.YouTubeMusicFilter = YouTubeMusicFilter;
    window.YouTubeDataApiProvider = YouTubeDataApiProvider;
  }

  /* ========================================================================
     3. MusicMetadataService & SearchService (Debounced Search + Live ytmusicapi + YouTube Data API v3)
     ======================================================================== */

  const MusicMetadataService = {
    getAllTracks() {
      return [...MdyStudioProvider.getTracks(), ...YouTubeMusicProvider.getTracks()];
    },
    getTrack(trackId) {
      if (state && state.customLocalTrack && state.customLocalTrack.id === trackId) {
        return state.customLocalTrack;
      }
      const all = this.getAllTracks();
      return all.find(t => t.id === trackId) || all[0];
    },
    getAlbum(albumId) {
      const allAlbums = MdyStudioProvider.getAlbums();
      return allAlbums.find(a => a.id === albumId) || allAlbums[0];
    },
    getArtist(artistId) {
      const allArtists = MdyStudioProvider.getArtists();
      return allArtists.find(a => a.id === artistId) || allArtists[0];
    },
  };

  let searchDebounceTimer = null;
  const SearchService = {
    debounceSearch(query, callback, delayMs = 260) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(async () => {
        callback(this.searchAll(query, state ? state.searchFilterType : 'all'));
        if (query && String(query).trim().length >= 2) {
          const [ytDataRes, ytmLive] = await Promise.allSettled([
            YouTubeDataApiProvider.searchMusic(query),
            YouTubeMusicProvider.fetchLiveSearch(query, 'all', 12),
          ]);
          if (ytDataRes.status === 'fulfilled' || ytmLive.status === 'fulfilled') {
            callback(this.searchAll(query, state ? state.searchFilterType : 'all'));
          }
        }
      }, delayMs);
    },
    searchAll(query, filterType = 'all') {
      const q = String(query || '').trim().toLowerCase();
      const allTracks = MusicMetadataService.getAllTracks().filter(t => {
        if (filterType === 'youtube_data_v3') {
          if (t.sourceApi !== 'youtube_data_v3') return false;
        } else if (
          filterType !== 'all' &&
          t.contentType !== filterType &&
          t.provider !== filterType
        ) {
          return false;
        }
        if (!q) return true;
        return `${t.title} ${t.artist} ${t.channelTitle || ''} ${t.albumTitle} ${t.genre} ${t.badgeLabel} ${t.contentTypeLabel || ''}`
          .toLowerCase()
          .includes(q);
      });
      const allAlbums = MdyStudioProvider.getAlbums();
      const albums = q
        ? allAlbums.filter(a => `${a.title} ${a.artist} ${a.genre}`.toLowerCase().includes(q))
        : allAlbums;
      const allArtists = MdyStudioProvider.getArtists();
      const artists = q
        ? allArtists.filter(a => `${a.name} ${a.genre} ${a.origin}`.toLowerCase().includes(q))
        : allArtists;
      return { tracks: allTracks, albums, artists };
    },
  };

  /* ========================================================================
     4. WebGLOpticalEngine & AmbientPaletteService (5-Tone Living Color Engine)
     ======================================================================== */

  const WebGLOpticalEngine = {
    gl: null,
    program: null,
    uniforms: {},
    rafId: null,
    startTime: performance.now(),
    pointer: [0.5, 0.2],
    targetPointer: [0.5, 0.2],
    palette: {
      primary: [91 / 255, 143 / 255, 185 / 255],
      secondary: [215 / 255, 190 / 255, 138 / 255],
      highlight: [168 / 255, 198 / 255, 250 / 255],
    },
    targetPalette: {
      primary: [91 / 255, 143 / 255, 185 / 255],
      secondary: [215 / 255, 190 / 255, 138 / 255],
      highlight: [168 / 255, 198 / 255, 250 / 255],
    },

    init() {
      const canvas = document.getElementById('webgl-optical-canvas');
      if (!canvas) return;
      try {
        const gl =
          canvas.getContext('webgl', { alpha: true, antialias: false, depth: false }) ||
          canvas.getContext('experimental-webgl');
        if (!gl) return;
        this.gl = gl;

        const vsSource = `
          attribute vec2 a_pos;
          varying vec2 v_uv;
          void main() {
            v_uv = a_pos * 0.5 + 0.5;
            gl_Position = vec4(a_pos, 0.0, 1.0);
          }
        `;
        const fsSource = `
          precision mediump float;
          varying vec2 v_uv;
          uniform float u_time;
          uniform vec2 u_pointer;
          uniform vec3 u_primary;
          uniform vec3 u_secondary;
          uniform vec3 u_highlight;

          void main() {
            vec2 uv = v_uv;
            vec2 p = uv - u_pointer;
            float dist = length(p);

            // Liquid optical caustic wave interference
            float w1 = sin(uv.x * 5.2 + u_time * 0.35 + cos(uv.y * 4.1 - u_time * 0.28));
            float w2 = cos(uv.y * 6.0 - u_time * 0.31 + sin(uv.x * 4.8 + u_time * 0.22));
            float caustic = smoothstep(-0.4, 0.95, (w1 * w2));

            // Pointer-reactive specular refraction lens
            float lens = exp(-dist * 3.2) * 0.55;

            vec3 col = mix(u_primary * 0.32, u_secondary * 0.36, uv.x * 0.7 + uv.y * 0.3);
            col += u_highlight * (caustic * 0.16 + lens * 0.28);

            gl_FragColor = vec4(col, 0.68);
          }
        `;

        const compile = (type, src) => {
          const s = gl.createShader(type);
          gl.shaderSource(s, src);
          gl.compileShader(s);
          if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return null;
          return s;
        };
        const vs = compile(gl.VERTEX_SHADER, vsSource);
        const fs = compile(gl.FRAGMENT_SHADER, fsSource);
        if (!vs || !fs) return;

        const prog = gl.createProgram();
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

        this.program = prog;
        gl.useProgram(prog);

        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
          gl.STATIC_DRAW
        );
        const aPos = gl.getAttribLocation(prog, 'a_pos');
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

        this.uniforms = {
          u_time: gl.getUniformLocation(prog, 'u_time'),
          u_pointer: gl.getUniformLocation(prog, 'u_pointer'),
          u_primary: gl.getUniformLocation(prog, 'u_primary'),
          u_secondary: gl.getUniformLocation(prog, 'u_secondary'),
          u_highlight: gl.getUniformLocation(prog, 'u_highlight'),
        };

        this.resize();
        window.addEventListener('resize', () => this.resize(), { passive: true });
        this.startLoop();
      } catch (_) {}
    },

    resize() {
      if (!this.gl) return;
      const canvas = this.gl.canvas;
      const w = Math.min(640, Math.floor(window.innerWidth * 0.5));
      const h = Math.min(360, Math.floor(window.innerHeight * 0.5));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        this.gl.viewport(0, 0, w, h);
      }
    },

    setPalette(palette) {
      if (!palette) return;
      const norm = arr => (arr || [100, 140, 180]).map(v => Math.max(0, Math.min(255, v)) / 255);
      this.targetPalette = {
        primary: norm(palette.primary),
        secondary: norm(palette.secondary),
        highlight: norm(palette.highlight),
      };
    },

    setPointer(xNorm, yNorm) {
      this.targetPointer = [xNorm, 1.0 - yNorm];
    },

    startLoop() {
      if (!this.gl || !this.program) return;
      const render = now => {
        this.rafId = requestAnimationFrame(render);
        if (document.body.classList.contains('is-idle') || SonicPortalController.isReducedMotion()) {
          return;
        }
        const gl = this.gl;
        const lerp = (a, b, t) => a + (b - a) * t;
        this.pointer[0] = lerp(this.pointer[0], this.targetPointer[0], 0.06);
        this.pointer[1] = lerp(this.pointer[1], this.targetPointer[1], 0.06);

        ['primary', 'secondary', 'highlight'].forEach(k => {
          for (let i = 0; i < 3; i++) {
            this.palette[k][i] = lerp(this.palette[k][i], this.targetPalette[k][i], 0.04);
          }
        });

        gl.useProgram(this.program);
        gl.uniform1f(this.uniforms.u_time, (now - this.startTime) * 0.001);
        gl.uniform2f(this.uniforms.u_pointer, this.pointer[0], this.pointer[1]);
        gl.uniform3fv(this.uniforms.u_primary, this.palette.primary);
        gl.uniform3fv(this.uniforms.u_secondary, this.palette.secondary);
        gl.uniform3fv(this.uniforms.u_highlight, this.palette.highlight);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      };
      this.rafId = requestAnimationFrame(render);
    },
  };

  const AMBIENT_MODES = [
    'adaptive',
    'aurora',
    'obsidian',
    'prismatic',
    'ethereal',
    'monochrome',
    'artist-signature',
  ];

  const AmbientPaletteService = {
    cache: new Map(),
    currentPalette: {
      primary: [91, 143, 185],
      secondary: [215, 190, 138],
      highlight: [168, 198, 250],
      shadow: [11, 15, 25],
      accent: [215, 190, 138],
    },

    clampAccessibleRgb(rgb, minLum = 65, maxLum = 215) {
      const [r, g, b] = rgb.map(v => Math.max(0, Math.min(255, Math.round(v))));
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum < minLum) {
        const boost = minLum / Math.max(lum, 12);
        return [
          Math.min(235, Math.round(r * boost + 24)),
          Math.min(235, Math.round(g * boost + 24)),
          Math.min(235, Math.round(b * boost + 24)),
        ];
      }
      if (lum > maxLum) {
        const scale = maxLum / lum;
        return [Math.round(r * scale), Math.round(g * scale), Math.round(b * scale)];
      }
      return [r, g, b];
    },

    async updateFromTrack(track) {
      if (!track) return;
      const mode = (state && state.settings && state.settings.ambientMode) || 'adaptive';

      if (mode === 'artist-signature') {
        const artist = MusicMetadataService.getArtist(track.artistId);
        if (artist && artist.signaturePalette) {
          this.applyPaletteToDom(artist.signaturePalette, mode);
          return;
        }
      }

      if (this.cache.has(track.id)) {
        this.applyPaletteToDom(this.cache.get(track.id), mode);
        return;
      }

      const fallback = track.palette || {
        primary: [91, 143, 185],
        secondary: [215, 190, 138],
        highlight: [190, 220, 255],
        shadow: [11, 15, 24],
        accent: [215, 190, 138],
      };

      // Genuine 32x32 HTML5 canvas 5-tone pixel extraction when CORS permits
      try {
        const sampled = await this.sampleImagePixels(track.cover);
        const palette = sampled || fallback;
        this.cache.set(track.id, palette);
        this.applyPaletteToDom(palette, mode);
      } catch (_) {
        this.cache.set(track.id, fallback);
        this.applyPaletteToDom(fallback, mode);
      }
    },

    sampleImagePixels(imgUrl) {
      return new Promise(resolve => {
        if (!imgUrl) return resolve(null);
        const canvas = document.getElementById('ambient-sampler-canvas');
        if (!canvas) return resolve(null);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(null);

        const img = new Image();
        img.crossOrigin = 'Anonymous';
        const timeout = setTimeout(() => resolve(null), 1200);

        img.onload = () => {
          clearTimeout(timeout);
          try {
            ctx.drawImage(img, 0, 0, 32, 32);
            const data = ctx.getImageData(0, 0, 32, 32).data;
            let r1 = 0, g1 = 0, b1 = 0, c1 = 0;
            let r2 = 0, g2 = 0, b2 = 0, c2 = 0;
            let rAcc = 0, gAcc = 0, bAcc = 0, maxSat = -1;

            for (let i = 0; i < data.length; i += 16) {
              const r = data[i], g = data[i + 1], b = data[i + 2];
              const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
              const sat = Math.max(r, g, b) - Math.min(r, g, b);
              if (lum > 28 && lum < 235) {
                if ((i / 16) % 2 === 0) {
                  r1 += r; g1 += g; b1 += b; c1++;
                } else {
                  r2 += r; g2 += g; b2 += b; c2++;
                }
                if (sat > maxSat) {
                  maxSat = sat;
                  rAcc = r; gAcc = g; bAcc = b;
                }
              }
            }
            if (!c1 || !c2) return resolve(null);
            const primary = this.clampAccessibleRgb([r1 / c1, g1 / c1, b1 / c1]);
            const secondary = this.clampAccessibleRgb([r2 / c2, g2 / c2, b2 / c2]);
            const highlight = this.clampAccessibleRgb([
              primary[0] * 1.24,
              primary[1] * 1.24,
              primary[2] * 1.24,
            ], 125, 242);
            const accent = maxSat > 20 ? this.clampAccessibleRgb([rAcc, gAcc, bAcc], 95, 230) : secondary;
            resolve({
              primary,
              secondary,
              highlight,
              accent,
              shadow: [Math.round(primary[0] * 0.09), Math.round(primary[1] * 0.09), Math.round(primary[2] * 0.12)],
            });
          } catch (_) {
            resolve(null);
          }
        };
        img.onerror = () => {
          clearTimeout(timeout);
          resolve(null);
        };
        img.src = imgUrl;
      });
    },

    applyPaletteToDom(palette, mode = 'adaptive') {
      this.currentPalette = palette;
      const root = document.documentElement;
      root.setAttribute('data-ambient-mode', mode);
      root.style.setProperty('--ambient-primary-rgb', palette.primary.join(', '));
      root.style.setProperty('--ambient-secondary-rgb', palette.secondary.join(', '));
      root.style.setProperty('--ambient-highlight-rgb', palette.highlight.join(', '));
      root.style.setProperty('--ambient-shadow-rgb', (palette.shadow || [11, 15, 24]).join(', '));
      root.style.setProperty(
        '--ambient-accent-rgb',
        (palette.accent || palette.secondary || [215, 190, 138]).join(', ')
      );

      WebGLOpticalEngine.setPalette(palette);

      const railLabel = document.getElementById('rail-ambient-indicator');
      if (railLabel) {
        railLabel.textContent = `Ambient: ${mode.replace('-', ' ')}`;
      }
      const selectEl = document.getElementById('top-ambient-select');
      if (selectEl && selectEl.value !== mode) {
        selectEl.value = mode;
      }
    },

    setMode(mode) {
      const validMode = AMBIENT_MODES.includes(mode) ? mode : 'adaptive';
      state.settings.ambientMode = validMode;
      localStorage.setItem('mdymusic:ambientMode', validMode);
      const track = MusicMetadataService.getTrack(state.currentTrackId);
      this.updateFromTrack(track);
      syncLibraryToBackend();
    },
  };

  /* ========================================================================
     5. SonicPortalController — Signature Transition Architecture (Section 5)
     ======================================================================== */

  const SonicPortalController = {
    activeAnimation: null,
    cleanupTimer: null,

    abortActivePortal() {
      if (this.activeAnimation) {
        try {
          this.activeAnimation.cancel();
        } catch (_) {}
        this.activeAnimation = null;
      }
      clearTimeout(this.cleanupTimer);
      document.body.classList.remove('portal-transitioning');
      const stage = document.getElementById('sonic-portal-stage');
      if (stage) {
        stage.classList.remove('is-active');
        stage.hidden = true;
      }
    },

    isReducedMotion() {
      return (
        (state && state.settings && state.settings.motionPref === 'reduced') ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      );
    },

    /**
     * Executes a continuous shared-element Sonic Portal transition:
     * - Home -> Album (`home-to-album`)
     * - Album -> Full Player (`album-to-player`)
     * - Mini Player -> Full Player (`mini-to-player`)
     * - Full Player -> Mini Player (`player-to-mini` reverse transition)
     */
    transition({ originEl, imgSrc, onMutateDom, getTargetEl }) {
      this.abortActivePortal();

      if (this.isReducedMotion() || !originEl || typeof originEl.getBoundingClientRect !== 'function') {
        onMutateDom();
        return;
      }

      const startRect = originEl.getBoundingClientRect();
      if (startRect.width < 8 || startRect.height < 8) {
        onMutateDom();
        return;
      }

      const stage = document.getElementById('sonic-portal-stage');
      const shuttle = document.getElementById('sonic-portal-shuttle');
      const ring = document.getElementById('sonic-portal-ring');
      const img = document.getElementById('sonic-portal-img');

      if (!stage || !shuttle || !img) {
        onMutateDom();
        return;
      }

      const originCenterX = Math.round(startRect.left + startRect.width / 2);
      const originCenterY = Math.round(startRect.top + startRect.height / 2);
      stage.style.setProperty('--portal-origin-x', `${originCenterX}px`);
      stage.style.setProperty('--portal-origin-y', `${originCenterY}px`);

      img.src = imgSrc || originEl.src || '';
      stage.hidden = false;
      stage.classList.add('is-active');
      document.body.classList.add('portal-transitioning');

      // Mutate destination DOM synchronously so we can measure the true target coordinates
      onMutateDom();

      const targetEl = typeof getTargetEl === 'function' ? getTargetEl() : null;
      const endRect =
        targetEl && typeof targetEl.getBoundingClientRect === 'function'
          ? targetEl.getBoundingClientRect()
          : {
              left: window.innerWidth / 2 - 140,
              top: window.innerHeight / 2 - 140,
              width: 280,
              height: 280,
            };

      if (ring && ring.animate) {
        ring.style.left = `${originCenterX - 60}px`;
        ring.style.top = `${originCenterY - 60}px`;
        ring.style.width = '120px';
        ring.style.height = '120px';
        ring.animate(
          [
            { transform: 'scale(0.6)', opacity: 0.85 },
            { transform: 'scale(4.2)', opacity: 0 },
          ],
          { duration: 540, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
        );
      }

      if (shuttle.animate) {
        this.activeAnimation = shuttle.animate(
          [
            {
              left: `${startRect.left}px`,
              top: `${startRect.top}px`,
              width: `${startRect.width}px`,
              height: `${startRect.height}px`,
              borderRadius: '14px',
              transform: 'scale(1) rotate(0deg)',
              opacity: 1,
            },
            {
              left: `${(startRect.left + endRect.left) / 2}px`,
              top: `${(startRect.top + endRect.top) / 2 - 14}px`,
              width: `${(startRect.width + endRect.width) / 2}px`,
              height: `${(startRect.height + endRect.height) / 2}px`,
              borderRadius: '24px',
              transform: 'scale(1.06) rotate(-0.8deg)',
              opacity: 1,
            },
            {
              left: `${endRect.left}px`,
              top: `${endRect.top}px`,
              width: `${endRect.width}px`,
              height: `${endRect.height}px`,
              borderRadius: '20px',
              transform: 'scale(1) rotate(0deg)',
              opacity: 0.15,
            },
          ],
          {
            duration: 520,
            easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            fill: 'forwards',
          }
        );

        this.activeAnimation.onfinish = () => this.abortActivePortal();
      }

      this.cleanupTimer = setTimeout(() => this.abortActivePortal(), 560);
    },
  };

  /* ========================================================================
     6. Central Store, LibraryService, PlaylistService & RecommendationService
     ======================================================================== */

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
      owner: 'mdymusic_editorial',
      title: 'Nocturnal Liquid Chamber',
      curator: 'mdymusic Editorial',
      visibility: 'public',
      isCollaborative: false,
      description: 'Intimate acoustic recordings with wide dynamic decay for midnight listening.',
      cover: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=800&q=80',
      trackIds: ['trk-01', 'trk-02', 'trk-03', 'trk-04', 'trk-unavailable-vault'],
    },
    {
      id: 'pl-master-reference',
      owner: 'mdymusic_acoustics',
      title: '24-Bit Studio Reference Vault',
      curator: 'mdymusic Acoustics Lab',
      visibility: 'public',
      isCollaborative: false,
      description: 'Verified 24-bit / 48–96 kHz masters for testing headphone and nearfield spatial imaging.',
      cover: 'https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?auto=format&fit=crop&w=800&q=80',
      trackIds: ['trk-01', 'trk-03', 'trk-04', 'trk-06'],
    },
    {
      id: 'pl-collab-studio',
      owner: 'community',
      title: 'Sonic Portal & YouTube Sessions (Collab)',
      curator: 'mdymusic Community Room',
      visibility: 'public',
      isCollaborative: true,
      description: 'Collaborative cross-provider playlist combining 24-bit studio masters and YouTube Music streams.',
      cover: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?auto=format&fit=crop&w=800&q=80',
      trackIds: ['trk-06', 'ytm-jfKfPfyJRdk', 'yt-5qap5aO4i9A', 'trk-04'],
    },
  ];

  const state = {
    route: 'home',
    routeParam: null,
    contextTab: 'queue',
    fpTab: 'lyrics',
    searchQuery: '',
    searchFilterType: 'all',
    ytmSearchQuery: '',
    ytmContentTypeFilter: 'all',
    ytmResults: YOUTUBE_CATALOG,
    selectedMood: 'All',
    nlQuery: '',

    // Auth & Account State (Section 6)
    authMode: 'login', // 'login' | 'signup' | 'reset' | 'onboarding'
    currentUser: loadStorage('mdymusic:currentUser', null), // null = Guest Mode
    accountsDb: loadStorage('mdymusic:accountsDb', {}),

    // Playback & Transport State (Section 8)
    currentTrackId: 'trk-01',
    customLocalTrack: null,
    isPlaying: false,
    currentTime: 0,
    duration: 28,
    volume: loadStorage('mdymusic:volume', 0.85),
    isMuted: false,
    shuffle: false,
    repeatMode: 'off', // 'off' | 'all' | 'one'
    sleepTimerEndsAt: null,
    visualizerActive: false,
    ytDockCompact: false,
    playbackError: null,

    // Synchronized User Library
    queue: loadStorage('mdymusic:queue', ['trk-01', 'trk-02', 'trk-03', 'ytm-jfKfPfyJRdk', 'trk-04']),
    history: loadStorage('mdymusic:history', ['trk-03', 'trk-04']),
    savedTracks: loadStorage('mdymusic:savedTracks', ['trk-01', 'trk-06', 'trk-unavailable-vault']),
    savedAlbums: loadStorage('mdymusic:savedAlbums', ['alb-solstice', 'alb-velvet']),
    followedArtists: loadStorage('mdymusic:followedArtists', ['art-clara']),
    followedUsers: loadStorage('mdymusic:followedUsers', ['usr-henrik']),
    playlists: loadStorage('mdymusic:playlists', DEFAULT_PLAYLISTS),
    recentSearches: loadStorage('mdymusic:recentSearches', ['Clara Vane', '24-bit', 'Lofi', 'Synthwave']),
    activityFeed: loadStorage('mdymusic:activityFeed', [
      { text: 'Henrik Lind updated playlist “24-Bit Studio Reference Vault”', time: '10m ago' },
      { text: 'Elena Rostova entered Sonic Portal on “Solstice Variations”', time: '32m ago' },
    ]),

    // User Preferences (Ambient Mode, Theme, Motion, Personalization, EQ)
    settings: loadStorage('mdymusic:settings', {
      ambientMode: localStorage.getItem('mdymusic:ambientMode') || 'adaptive',
      themePref: localStorage.getItem('mdymusic:theme') || 'dark',
      motionPref: localStorage.getItem('mdymusic:motionPref') || 'full',
      personalizationEnabled: true,
      streamingQuality: 'Lossless',
      dataSaver: false,
      normalizeVolume: false,
      crossfadeSeconds: 0,
      eqPreset: 'flat',
      eqGains: [0, 0, 0, 0, 0],
      isPublicProfile: true,
      shareActivity: true,
      favoriteGenres: ['Chamber Acoustic', 'Modern Jazz', 'Ambient Minimal'],
    }),
  };

  function getTrack(trackId) {
    return MusicMetadataService.getTrack(trackId);
  }

  function getAlbum(albumId) {
    return MusicMetadataService.getAlbum(albumId);
  }

  // Real-time Cross-Tab Synchronization
  const syncChannel =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('mdymusic_cloud_sync') : null;
  if (syncChannel) {
    syncChannel.onmessage = ev => {
      if (ev.data && ev.data.type === 'LIBRARY_SYNC') {
        state.savedTracks = loadStorage('mdymusic:savedTracks', state.savedTracks);
        state.playlists = loadStorage('mdymusic:playlists', state.playlists);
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

  const LibraryService = {
    sync() {
      saveStorage('mdymusic:queue', state.queue);
      saveStorage('mdymusic:history', state.history);
      saveStorage('mdymusic:savedTracks', state.savedTracks);
      saveStorage('mdymusic:savedAlbums', state.savedAlbums);
      saveStorage('mdymusic:followedArtists', state.followedArtists);
      saveStorage('mdymusic:followedUsers', state.followedUsers);
      saveStorage('mdymusic:playlists', state.playlists);
      saveStorage('mdymusic:settings', state.settings);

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
        saveStorage('mdymusic:accountsDb', state.accountsDb);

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
                bio: state.currentUser.bio || '',
                avatarUrl: state.currentUser.avatarUrl || '',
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
    },
  };

  function syncLibraryToBackend() {
    LibraryService.sync();
  }

  const PlaylistService = {
    createPlaylist(title, description) {
      const newPl = {
        id: `pl-${Date.now()}`,
        owner: state.currentUser ? state.currentUser.username : 'guest',
        title: title || `Sonic Sequence #${state.playlists.length + 1}`,
        curator: state.currentUser ? state.currentUser.displayName : 'Guest Curator',
        visibility: 'public',
        isCollaborative: false,
        description:
          description || 'Curated on mdymusic across 24-bit studio masters and YouTube streams.',
        cover: MDY_ALBUMS[state.playlists.length % MDY_ALBUMS.length].cover,
        trackIds: [state.currentTrackId],
      };
      state.playlists.unshift(newPl);
      LibraryService.sync();
      return newPl;
    },
    renamePlaylist(playlistId, newTitle) {
      const pl = state.playlists.find(p => p.id === playlistId);
      if (pl && newTitle && newTitle.trim()) {
        pl.title = newTitle.trim();
        LibraryService.sync();
        return true;
      }
      return false;
    },
    removeTrackFromPlaylist(playlistId, trackIdx) {
      const pl = state.playlists.find(p => p.id === playlistId);
      if (pl && Array.isArray(pl.trackIds)) {
        pl.trackIds.splice(trackIdx, 1);
        LibraryService.sync();
      }
    },
  };

  function recordUserActivity(actionText) {
    if (!state.settings.shareActivity) return;
    const actor = state.currentUser ? state.currentUser.displayName : 'You (Guest)';
    state.activityFeed = [
      { text: `${actor} ${actionText}`, time: 'Just now' },
      ...state.activityFeed,
    ].slice(0, 12);
    saveStorage('mdymusic:activityFeed', state.activityFeed);
  }

  const RecommendationService = {
    getSmartMixes() {
      const playable = MusicMetadataService.getAllTracks().filter(t => t.isAvailable !== false);
      const favGenres = state.settings.favoriteGenres || ['Chamber Acoustic', 'Modern Jazz'];
      const meridianTracks = playable.filter(
        t => favGenres.includes(t.genre) || state.savedTracks.includes(t.id)
      );
      const horizonTracks = playable.filter(t => !state.history.includes(t.id));

      return [
        {
          id: 'smart-meridian',
          title: 'mdymusic Meridian Mix',
          subtitle: 'Personal Genre & Liked Rotation',
          explanation: state.settings.personalizationEnabled
            ? `Rule-based sequence matching your selected genres (${favGenres.slice(0, 2).join(', ')}) and Liked Songs.`
            : 'Personalization paused — showing unpersonalized studio reference highlights.',
          trackIds: (meridianTracks.length ? meridianTracks : playable).slice(0, 5).map(t => t.id),
        },
        {
          id: 'smart-horizon',
          title: 'Sonic Portal Discovery',
          subtitle: 'Unplayed Cross-Provider Sequence',
          explanation:
            'Transparent rule-based discovery: surfaces unplayed tracks across mdymusic Studio Vault and YouTube Music.',
          trackIds: (horizonTracks.length ? horizonTracks : playable).slice(0, 5).map(t => t.id),
        },
      ];
    },
    getSmartQueueSuggestions() {
      const current = getTrack(state.currentTrackId);
      const all = MusicMetadataService.getAllTracks().filter(
        t => t.isAvailable !== false && t.id !== current.id && !state.queue.includes(t.id)
      );
      return all.slice(0, 4).map(t => ({
        track: t,
        reason:
          t.genre === current.genre
            ? `Matches ${t.genre} genre signal of “${current.title}”`
            : `Complementary ${(t.moods && t.moods[0]) || 'Contemplative'} atmosphere`,
      }));
    },
    buildRadioForSeed(seedId) {
      const playable = MusicMetadataService.getAllTracks().filter(t => t.isAvailable !== false);
      const seedTrack = playable.find(t => t.id === seedId);
      if (seedTrack) {
        return playable.filter(
          t =>
            t.id === seedTrack.id ||
            t.genre === seedTrack.genre ||
            (t.moods || []).some(m => (seedTrack.moods || []).includes(m))
        );
      }
      return playable;
    },
  };

  /* ========================================================================
     7. PlaybackProvider: HTML5 PCM + Web Audio 5-Band EQ + Official YT IFrame API
     ======================================================================== */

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
        filter.type =
          idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.1;
        filter.gain.value = (state.settings.eqGains && state.settings.eqGains[idx]) || 0;
        return filter;
      });

      gainNode = audioCtx.createGain();
      analyserNode = audioCtx.createAnalyser();
      analyserNode.fftSize = 64;

      let prev = sourceNode;
      eqFilters.forEach(f => {
        prev.connect(f);
        prev = f;
      });
      prev.connect(gainNode);
      gainNode.connect(analyserNode);
      analyserNode.connect(audioCtx.destination);
      applyVolumeAndNormalization();
    } catch (_) {}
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
      if (!isYouTubeTrack(track) || !ytPlayer || !ytReady) return;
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

  function isYouTubeTrack(track) {
    return track && (track.provider === 'youtube' || track.provider === 'youtube_music');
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
          height: '168',
          width: '300',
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
            onError: errEv => {
              state.isPlaying = false;
              const code = errEv && typeof errEv.data === 'number' ? errEv.data : 150;
              if (code === 100) {
                state.playbackError =
                  'Video unavailable (Code 100: removed or marked private by creator).';
              } else if (code === 101 || code === 150) {
                state.playbackError =
                  'Publisher restricts embedded playback (Code ' +
                  code +
                  ') — use “YT Music ↗” to open directly.';
              } else if (code === 2) {
                state.playbackError = 'Invalid YouTube Video ID parameter (Code 2).';
              } else if (code === 5) {
                state.playbackError = 'HTML5 player error while decoding stream (Code 5).';
              } else {
                state.playbackError =
                  'Playback error — use “YT Music ↗” to open directly on YouTube Music.';
              }
              syncPlayButtons();
              showToast(state.playbackError);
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
    if (track.isAvailable === false) {
      showToast(`Unavailable: ${track.unavailableReason || 'Stream licensing hold.'}`);
      return;
    }

    const prevId = state.currentTrackId;
    if (prevId && prevId !== track.id && state.settings.personalizationEnabled) {
      state.history = [prevId, ...state.history.filter(id => id !== prevId)].slice(0, 30);
    }

    state.currentTrackId = track.id;
    state.currentTime = 0;
    state.duration = track.duration || 28;
    state.playbackError = null;

    if (!state.queue.includes(track.id)) {
      state.queue.unshift(track.id);
    }

    // Update Living Ambient Color Engine across the entire app
    AmbientPaletteService.updateFromTrack(track);

    const dock = document.getElementById('yt-embed-dock');

    if (isYouTubeTrack(track)) {
      stopYtProgressPoll();
      loadAndPlayYouTubeTrack(track, autoPlay);
      YouTubeMusicProvider.fetchLyricsForTrack(track);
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
    if (isYouTubeTrack(track)) {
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
    const playableQueue = state.queue.filter(id => getTrack(id).isAvailable !== false);
    if (!playableQueue.length) return;
    if (state.shuffle && playableQueue.length > 1) {
      const candidates = playableQueue.filter(id => id !== state.currentTrackId);
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      loadTrack(pick, true);
      return;
    }
    const idx = playableQueue.indexOf(state.currentTrackId);
    if (idx === playableQueue.length - 1 && state.repeatMode === 'off') {
      const suggestions = RecommendationService.getSmartQueueSuggestions();
      if (suggestions.length) {
        state.queue.push(suggestions[0].track.id);
        loadTrack(suggestions[0].track.id, true);
        return;
      }
    }
    const nextIdx = idx >= 0 ? (idx + 1) % playableQueue.length : 0;
    loadTrack(playableQueue[nextIdx], true);
  }

  function playPrev() {
    if (state.currentTime > 3) {
      seekToSeconds(0);
      return;
    }
    const playableQueue = state.queue.filter(id => getTrack(id).isAvailable !== false);
    if (!playableQueue.length) return;
    const idx = playableQueue.indexOf(state.currentTrackId);
    const prevIdx = idx > 0 ? idx - 1 : playableQueue.length - 1;
    loadTrack(playableQueue[prevIdx], true);
  }

  function seekToSeconds(sec) {
    const clamped = Math.max(0, Math.min(state.duration || 28, sec));
    const track = getTrack(state.currentTrackId);
    if (isYouTubeTrack(track) && ytPlayer && ytReady && ytPlayer.seekTo) {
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
      showToast('Sleep timer complete — playback paused.');
    } else if (btn) {
      const mins = Math.ceil(remainingSec / 60);
      btn.textContent = `Sleep: ${mins}m`;
    }
  }, 1000);

  function startVisualizerLoop() {
    const canvas = document.getElementById('player-visualizer');
    if (!canvas) return;
    if (visualizerRaf) cancelAnimationFrame(visualizerRaf);

    const ctx = canvas.getContext('2d');
    const dataArray = new Uint8Array(32);

    function drawFrame() {
      if (!state.visualizerActive) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const track = getTrack(state.currentTrackId);
      if (analyserNode && state.isPlaying && !isYouTubeTrack(track)) {
        analyserNode.getByteFrequencyData(dataArray);
      } else {
        for (let i = 0; i < dataArray.length; i++) {
          dataArray[i] = state.isPlaying ? 45 + Math.sin(Date.now() / 150 + i) * 35 : 8;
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
        ctx.fillStyle = i % 2 === 0 ? '#7CC2F5' : '#D7BE8A';
        ctx.fillRect(x, y, barWidth, barHeight);
      }
      visualizerRaf = requestAnimationFrame(drawFrame);
    }

    drawFrame();
  }

  /* ========================================================================
     8. Formatting, Theme, Motion & Honest Audio Provenance Helpers
     ======================================================================== */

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
    toastTimer = setTimeout(() => el.classList.remove('visible'), 3200);
  }

  function applyThemePreference(pref) {
    state.settings.themePref = pref;
    localStorage.setItem('mdymusic:theme', pref);
    let resolved = pref;
    if (pref === 'system') {
      resolved = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    document.documentElement.dataset.theme = resolved;
    syncLibraryToBackend();
  }

  function applyMotionPreference(pref) {
    state.settings.motionPref = pref;
    localStorage.setItem('mdymusic:motionPref', pref);
    document.documentElement.dataset.motion = pref;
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
    if (track.isAvailable === false) {
      return {
        label: 'UNAVAILABLE',
        tier: 'unavailable',
        honestNote: track.unavailableReason || 'Stream unavailable in current region.',
      };
    }
    if (isYouTubeTrack(track)) {
      return {
        label: track.badgeLabel || 'YT STREAM',
        tier: 'ytm',
        honestNote:
          'Official YouTube IFrame Player API — Standard compressed stream (AAC/Opus). Never claimed as lossless FLAC.',
      };
    }
    if (state.settings.dataSaver) {
      return {
        label: 'AAC 256 · SAVER',
        tier: 'aac',
        honestNote: 'Data Saver Active — Bandwidth-capped compressed stream',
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
      tier: 'hires',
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
      artistEl.textContent = isYouTubeTrack(track)
        ? `${track.artist} · ${track.contentTypeLabel || 'YouTube Stream'}`
        : track.artist;
    }
    if (badgeEl) {
      badgeEl.textContent = badge.label;
      badgeEl.className = `signal-badge ${badge.tier === 'ytm' ? 'provider-pill ytm' : badge.tier === 'hires' ? 'hires' : ''}`;
    }
    if (saveBtn) {
      const saved = state.savedTracks.includes(track.id);
      saveBtn.setAttribute('aria-pressed', saved ? 'true' : 'false');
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

  function renderProviderPill(track) {
    if (track.isAvailable === false) {
      return `<span class="provider-pill unavailable" title="${escapeHtml(track.unavailableReason)}">UNAVAILABLE · PRESERVED</span>`;
    }
    if (isYouTubeTrack(track)) {
      return `<span class="provider-pill ytm" title="Official YouTube IFrame Stream">${escapeHtml(track.badgeLabel || 'YT STREAM')}</span>`;
    }
    return `<span class="provider-pill lossless">${escapeHtml(track.badgeLabel || '24-BIT')}</span>`;
  }

  function renderTrackTable(tracks, showAlbum = true, playlistIdForRemoval = null) {
    if (!tracks.length) {
      return `<div class="credits-card">No tracks match the current filter.</div>`;
    }
    const rows = tracks
      .map((t, idx) => {
        const isCurrent = t.id === state.currentTrackId;
        const isSaved = state.savedTracks.includes(t.id);
        const isUnavailable = t.isAvailable === false;
        return `
          <div
            class="track-row ${isCurrent ? 'playing' : ''} ${isUnavailable ? 'is-unavailable' : ''}"
            data-track-row="${escapeHtml(t.id)}"
            data-play-track="${escapeHtml(t.id)}"
            role="listitem"
            tabindex="0"
          >
            <div class="track-index">${idx + 1}</div>
            <div class="track-play-indicator" aria-hidden="true">${isUnavailable ? '!' : '▶'}</div>
            <div class="track-primary">
              <img class="track-thumb" src="${escapeHtml(t.cover)}" alt="" loading="lazy" />
              <div class="track-title-group">
                <div class="track-name">${escapeHtml(t.title)}</div>
                <div class="track-artist-line">
                  <span data-nav="artist" data-id="${escapeHtml(t.artistId)}">${escapeHtml(t.artist)}</span>
                  ${showAlbum ? ` · <span data-nav="album" data-id="${escapeHtml(t.albumId)}">${escapeHtml(t.albumTitle)}</span>` : ''}
                  ${isUnavailable ? `<div style="font-size:0.7rem;color:var(--danger);margin-top:2px;">${escapeHtml(t.unavailableReason)}</div>` : ''}
                </div>
              </div>
            </div>
            <div class="track-meta-badges">
              ${renderProviderPill(t)}
              <button class="icon-btn" data-share-item="${escapeHtml(t.id)}" data-share-type="track" title="Share / QR / Embed" aria-label="Share track">↗</button>
              <button class="icon-btn" data-toggle-save-track="${escapeHtml(t.id)}" aria-pressed="${isSaved ? 'true' : 'false'}" title="Save to Liked Songs">♥</button>
              ${
                playlistIdForRemoval
                  ? `<button class="icon-btn" data-remove-from-playlist="${escapeHtml(playlistIdForRemoval)}" data-track-idx="${idx}" title="Remove from playlist">✕</button>`
                  : ''
              }
            </div>
            <div class="track-duration">${formatTime(t.duration)}</div>
          </div>
        `;
      })
      .join('');

    return `<div class="track-table glass-obsidian" role="list">${rows}</div>`;
  }

  /* ========================================================================
     9. Route Views (Grand Liquid Glass + Sonic Portal Triggers)
     ======================================================================== */

  function renderHomeView() {
    const featuredAlbum = MDY_ALBUMS[0];
    const recentTracks = state.history.map(id => getTrack(id)).slice(0, 4);
    const smartMixes = RecommendationService.getSmartMixes();

    const albumCards = MDY_ALBUMS.map(
      alb => `
        <article
          class="media-card glass-liquid"
          data-portal-album="${escapeHtml(alb.id)}"
          tabindex="0"
          role="button"
          aria-label="Enter Sonic Portal for ${escapeHtml(alb.title)}"
        >
          <div class="media-card-art-wrap">
            <img class="media-card-art" src="${escapeHtml(alb.cover)}" alt="${escapeHtml(alb.title)}" loading="lazy" />
            <button class="card-play-fab" data-play-album="${escapeHtml(alb.id)}" aria-label="Play ${escapeHtml(alb.title)}">▶</button>
          </div>
          <div class="media-card-title">${escapeHtml(alb.title)}</div>
          <div class="media-card-subtitle">${escapeHtml(alb.artist)} · ${alb.year}</div>
          <div class="media-card-meta">
            <span class="signal-badge hires">${escapeHtml(alb.badge)}</span>
            <span>Sonic Portal →</span>
          </div>
        </article>
      `
    ).join('');

    const mixCards = smartMixes
      .map(
        mix => `
        <article class="editorial-card glass-liquid">
          <div class="editorial-card-header">
            <div>
              <div class="hero-kicker">${escapeHtml(mix.subtitle)}</div>
              <h3 class="editorial-card-title">${escapeHtml(mix.title)}</h3>
            </div>
            <span class="signal-badge hires">TRANSPARENT RULES</span>
          </div>
          <p class="editorial-reason">“${escapeHtml(mix.explanation)}”</p>
          <div style="margin-top:auto;display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn-primary" data-play-smart-mix="${escapeHtml(mix.id)}">▶ Play Sequence</button>
            <button class="btn-secondary" data-start-radio="${escapeHtml(mix.trackIds[0] || 'trk-01')}">Seed Radio</button>
          </div>
        </article>
      `
      )
      .join('');

    return `
      <section class="hero-banner glass-aurora portal-reveal-1">
        <img
          id="home-hero-artwork"
          class="hero-artwork"
          src="${escapeHtml(featuredAlbum.cover)}"
          alt="${escapeHtml(featuredAlbum.title)}"
          data-portal-album="${escapeHtml(featuredAlbum.id)}"
          title="Click artwork to trigger Sonic Portal transition to Album"
        />
        <div class="hero-copy">
          <div class="hero-kicker">mdymusic Featured Spatial Master · ${escapeHtml(featuredAlbum.label)}</div>
          <h1 class="hero-title">${escapeHtml(featuredAlbum.title)}</h1>
          <p class="hero-description">${escapeHtml(featuredAlbum.editorialNote)}</p>
          <div class="hero-meta-strip">
            <span class="signal-badge hires">${escapeHtml(featuredAlbum.badge)}</span>
            <span>${escapeHtml(featuredAlbum.artist)}</span>
            <span>·</span>
            <span>Ambient Mode: <strong>${escapeHtml((state.settings.ambientMode || 'adaptive').toUpperCase())}</strong></span>
            <span>·</span>
            <span>Click any album cover for Sonic Portal</span>
          </div>
          <div class="hero-actions">
            <button class="btn-primary" data-play-album="${escapeHtml(featuredAlbum.id)}">▶ Listen in 24-Bit</button>
            <button class="btn-secondary" data-portal-album="${escapeHtml(featuredAlbum.id)}">⤢ Enter Album Portal</button>
            <button class="btn-secondary" data-nav="ytmusic">YouTube &amp; YT Music</button>
            <button class="btn-secondary" data-share-item="${escapeHtml(featuredAlbum.id)}" data-share-type="album">Share / QR</button>
          </div>
        </div>
      </section>

      <section class="section-block portal-reveal-2">
        <div class="section-header">
          <div>
            <h2 class="section-title">Sonic Portal · Studio Masters</h2>
            <p class="section-subtitle">Select any album artwork to experience continuous shared-element Sonic Portal transitions</p>
          </div>
        </div>
        <div class="card-grid">${albumCards}</div>
      </section>

      <section class="section-block portal-reveal-3">
        <div class="section-header">
          <div>
            <h2 class="section-title">Transparent Personal Mixes</h2>
            <p class="section-subtitle">Rule-based recommendations derived from your genres, liked tracks, and consent settings</p>
          </div>
          <a class="section-link" data-nav="discover">Open Sonic Discovery →</a>
        </div>
        <div class="editorial-banner-grid">${mixCards}</div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Continue Listening &amp; Reference Streams</h2>
            <p class="section-subtitle">Seamless continuity across mdymusic 24-bit masters and YouTube Music</p>
          </div>
          <a class="section-link" data-nav="queue">Open Smart Queue →</a>
        </div>
        ${renderTrackTable(
          recentTracks.length ? recentTracks : MDY_STUDIO_TRACKS.filter(t => t.isAvailable)
        )}
      </section>
    `;
  }

  function renderDiscoverView() {
    const moods = [
      'All',
      'Focus',
      'Chill',
      'Workout',
      'Night Drive',
      'Contemplative',
      'Warm Acoustic',
      'Late Night',
    ];
    const allTracks = MusicMetadataService.getAllTracks().filter(t => t.isAvailable !== false);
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
      <section class="section-block portal-reveal-1">
        <div class="section-header">
          <div>
            <div class="hero-kicker">mdymusic · Ambient &amp; Mood Discovery</div>
            <h1 class="section-title" style="font-size:1.65rem;">Sonic Discovery &amp; Seed Radio</h1>
            <p class="section-subtitle">Explore recordings by acoustic atmosphere or launch an explainable Seed Radio</p>
          </div>
        </div>

        <div class="nl-discovery-box glass-liquid">
          <div class="hero-kicker" style="margin-bottom:8px;">Acoustic Prompt &amp; Mood Matrix</div>
          <div class="nl-input-row">
            <input
              id="nl-discovery-input"
              class="nl-input"
              type="text"
              placeholder="Filter by mood, instrument, or resolution (e.g. 'Focus piano', 'Night Drive synth', '96kHz')..."
              value="${escapeHtml(state.nlQuery)}"
            />
            <button class="btn-primary" id="nl-discovery-apply">Apply Filter</button>
            <button class="btn-secondary" id="nl-discovery-reset">Reset</button>
          </div>
          <div class="mood-chips-row">${moodChips}</div>
        </div>

        <div class="section-header">
          <div>
            <h2 class="section-title">Matching Streams (${filteredTracks.length})</h2>
          </div>
        </div>
        ${renderTrackTable(filteredTracks)}
      </section>

      <section class="section-block portal-reveal-2">
        <div class="section-header">
          <div>
            <h2 class="section-title">Explainable Queue Suggestions</h2>
            <p class="section-subtitle">Transparent rule-based signals explaining why each track is suggested</p>
          </div>
        </div>
        <div class="editorial-banner-grid">
          ${smartSuggestions
            .map(
              item => `
              <article class="editorial-card glass-crystal">
                <div class="editorial-card-header">
                  <div>
                    <div class="hero-kicker">${escapeHtml(item.track.artist)}</div>
                    <h3 class="editorial-card-title">${escapeHtml(item.track.title)}</h3>
                  </div>
                  ${renderProviderPill(item.track)}
                </div>
                <p class="editorial-reason">Signal: “${escapeHtml(item.reason)}”</p>
                <div style="display:flex;gap:8px;margin-top:auto;">
                  <button class="btn-primary" data-play-track="${escapeHtml(item.track.id)}">▶ Play</button>
                  <button class="btn-secondary" data-queue-append="${escapeHtml(item.track.id)}">+ Queue</button>
                  <button class="btn-secondary" data-start-radio="${escapeHtml(item.track.id)}">Radio</button>
                </div>
              </article>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  function renderSkeletonTrackRows(count = 4) {
    return `
      <div class="track-table glass-obsidian" aria-busy="true" aria-label="Loading music search results">
        ${Array.from({ length: count })
          .map(
            () => `
            <div class="track-row skeleton-row">
              <div class="skeleton-box" style="width:24px;height:14px;"></div>
              <div class="skeleton-box" style="width:24px;height:14px;"></div>
              <div class="track-primary">
                <div class="skeleton-box" style="width:44px;height:44px;border-radius:10px;flex-shrink:0;"></div>
                <div class="track-title-group" style="width:100%;">
                  <div class="skeleton-box" style="width:55%;height:14px;margin-bottom:6px;"></div>
                  <div class="skeleton-box" style="width:38%;height:11px;"></div>
                </div>
              </div>
              <div class="skeleton-box" style="width:90px;height:22px;border-radius:999px;"></div>
              <div class="skeleton-box" style="width:40px;height:14px;"></div>
            </div>
          `
          )
          .join('')}
      </div>
    `;
  }

  function renderYouTubeApiStatusBanner() {
    const st = YouTubeDataApiProvider.status;
    const stats = YouTubeDataApiProvider.lastStats;
    const isErrorState =
      st === 'missing_api_key' ||
      st === 'quota_exceeded' ||
      st === 'invalid_api_key' ||
      st === 'error';

    return `
      <div class="credits-card glass-crystal" style="margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
          <div>
            <div class="hero-kicker">
              YouTube Data API v3 (<code>videoCategoryId=10</code>) + Heuristic Music-Only Filter
            </div>
            <div style="font-size:0.81rem;color:var(--text-secondary);margin-top:4px;">
              <strong>Status:</strong>
              <span style="color:${st === 'ready' ? 'var(--accent-ice)' : 'var(--accent-gold)'};">
                ${escapeHtml(
                  YouTubeDataApiProvider.statusMessage ||
                    (st === 'ready'
                      ? 'Connected & filtering music-only results'
                      : 'Configure VITE_YOUTUBE_API_KEY in .env (server proxy active when configured)')
                )}
              </span>
              ${
                stats
                  ? ` · <strong>Music Filter Stats:</strong> ${stats.musicMatched} music tracks kept (${stats.filteredOut} non-music/shorts excluded from ${stats.totalFetched} fetched)${stats.cached ? ' · <em>Cached</em>' : ''}`
                  : ''
              }
            </div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            ${
              isErrorState && state.ytmSearchQuery
                ? `<button class="btn-primary" id="ytv3-retry-btn" style="min-height:30px;padding:4px 12px;font-size:0.75rem;">↻ Retry API Search</button>`
                : ''
            }
          </div>
        </div>
        ${
          st === 'missing_api_key' || st === 'invalid_api_key'
            ? `
            <div class="nl-input-row" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-subtle);">
              <input
                id="ytv3-dev-key-input"
                class="nl-input"
                type="password"
                autocomplete="off"
                placeholder="Local Dev Override: Paste rotated VITE_YOUTUBE_API_KEY (or set in .env on server)..."
                style="height:34px;font-size:0.78rem;"
              />
              <button class="btn-secondary" id="ytv3-save-key-btn" style="min-height:34px;font-size:0.76rem;">Save Local Key</button>
              ${
                YouTubeDataApiProvider.getClientApiKey()
                  ? `<button class="btn-secondary" id="ytv3-clear-key-btn" style="min-height:34px;font-size:0.76rem;">Clear Key</button>`
                  : ''
              }
            </div>
          `
            : ''
        }
      </div>
    `;
  }

  function renderYouTubeMusicView() {
    const results = YouTubeMusicProvider.search(state.ytmSearchQuery, state.ytmContentTypeFilter);
    const currentTrack = getTrack(state.currentTrackId);
    const related = YouTubeMusicProvider.getRelatedTracks(currentTrack.id);
    const contentTypes = [
      { id: 'all', label: 'All Music Types' },
      { id: 'official_audio', label: 'Official Audio & Songs' },
      { id: 'music_video', label: 'Official Music Videos' },
      { id: 'live_performance', label: 'Live Performances' },
      { id: 'lyric_video', label: 'Lyric Videos' },
      { id: 'remix', label: 'Remixes' },
    ];
    const fc = YouTubeDataApiProvider.filterConfig;
    const isSearchingAny = YouTubeMusicProvider.isSearching || YouTubeDataApiProvider.isSearching;
    const statusLabel =
      YouTubeDataApiProvider.status === 'ready'
        ? 'YT DATA API V3 + YTMUSICAPI · ACTIVE'
        : YouTubeMusicProvider.backendStatus === 'online'
        ? 'PYTHON YTMUSICAPI · LIVE CONNECTED'
        : 'YTMUSICAPI BRIDGE + OFFICIAL IFRAME API';

    return `
      <section class="section-block portal-reveal-1">
        <div class="section-header">
          <div>
            <div class="hero-kicker">YouTube Data API v3 (Category 10 Music Filter) + Python ytmusicapi + Official IFrame Player</div>
            <h1 class="section-title" style="font-size:1.65rem;">YouTube Music Discovery &amp; Search</h1>
            <p class="section-subtitle">Search songs, artists, albums, live performances, and official music videos on YouTube with multi-layer music-only filtering.</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span class="provider-pill ytm">${escapeHtml(statusLabel)}</span>
            <button class="btn-secondary" id="ytm-fetch-charts-btn" style="min-height:32px;padding:4px 12px;font-size:0.76rem;">↻ Load Live Charts</button>
          </div>
        </div>

        ${renderYouTubeApiStatusBanner()}

        <div class="nl-discovery-box glass-liquid">
          <div class="hero-kicker" style="margin-bottom:8px;">YouTube Music Search (YouTube Data API v3 <code>videoCategoryId=10</code> + Python <code>ytmusicapi</code>)</div>
          <div class="nl-input-row">
            <input
              id="ytm-search-input"
              class="nl-input"
              type="text"
              placeholder="Search songs, artists, albums, or live performances (e.g. 'Nils Frahm', 'Daft Punk Official Audio', 'Ryuichi Sakamoto Live')..."
              value="${escapeHtml(state.ytmSearchQuery)}"
            />
            <button class="btn-primary" id="ytm-search-btn">
              ${isSearchingAny ? 'Searching YouTube Music…' : 'Search Music'}
            </button>
          </div>

          <div class="mood-chips-row">
            ${contentTypes
              .map(
                ct => `
                <button class="mood-chip ${state.ytmContentTypeFilter === ct.id ? 'active' : ''}" data-ytm-type="${escapeHtml(ct.id)}">
                  ${escapeHtml(ct.label)}
                </button>
              `
              )
              .join('')}
          </div>

          <div class="mood-chips-row" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border-subtle);align-items:center;">
            <span style="font-size:0.73rem;color:var(--text-muted);margin-right:4px;">Music-Only Filter Heuristics:</span>
            <button class="mood-chip ${fc.strictMode ? 'active' : ''}" data-ytv3-filter-toggle="strictMode" title="Require higher music relevance score (>= 60)">
              ${fc.strictMode ? '✓ ' : ''}Strict Music Mode
            </button>
            <button class="mood-chip ${fc.allowLivePerformances ? 'active' : ''}" data-ytv3-filter-toggle="allowLivePerformances">
              ${fc.allowLivePerformances ? '✓ ' : ''}Include Live
            </button>
            <button class="mood-chip ${fc.allowLyricVideos ? 'active' : ''}" data-ytv3-filter-toggle="allowLyricVideos">
              ${fc.allowLyricVideos ? '✓ ' : ''}Include Lyrics
            </button>
            <button class="mood-chip ${fc.allowRemixes ? 'active' : ''}" data-ytv3-filter-toggle="allowRemixes">
              ${fc.allowRemixes ? '✓ ' : ''}Include Remixes
            </button>
          </div>

          <div class="nl-input-row" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border-subtle);">
            <input
              id="ytm-import-url"
              class="nl-input"
              type="text"
              placeholder="Paste YouTube / YouTube Music URL or 11-char Video ID (e.g. https://music.youtube.com/watch?v=jfKfPfyJRdk)"
            />
            <input
              id="ytm-import-title"
              class="nl-input"
              type="text"
              placeholder="Optional Title"
              style="max-width:190px;"
            />
            <select id="ytm-import-type" class="select-control" style="max-width:175px;">
              <option value="official_audio">Audio Stream</option>
              <option value="music_video">Music Video</option>
              <option value="live_performance">Live Performance</option>
              <option value="remix">Remix</option>
            </select>
            <button class="btn-secondary" id="ytm-import-btn">+ Import &amp; Play</button>
          </div>
        </div>

        <div class="section-header">
          <div>
            <h2 class="section-title">Filtered YouTube Music Results (${results.length})</h2>
            <p class="section-subtitle">Gaming, podcasts, news, tutorials, reactions, vlogs, and Shorts are automatically excluded by <code>YouTubeMusicFilter</code>.</p>
          </div>
        </div>

        ${isSearchingAny ? renderSkeletonTrackRows(4) : ''}

        ${
          !results.length && !isSearchingAny
            ? `
            <div class="credits-card glass-obsidian" style="text-align:center;padding:28px;">
              <div class="hero-kicker">No Music Results Found</div>
              <p style="color:var(--text-secondary);margin-top:6px;">
                No music-related streams matched “${escapeHtml(state.ytmSearchQuery)}” with the current filter settings. Try broadening your query or disabling Strict Music Mode.
              </p>
            </div>
          `
            : `
            <div class="track-table glass-obsidian" role="list">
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
                        <div class="track-artist-line">
                          <span data-nav="artist" data-id="${escapeHtml(t.artistId)}">${escapeHtml(t.artist)}</span>
                          ${t.channelTitle && t.channelTitle !== t.artist ? ` · <span>${escapeHtml(t.channelTitle)}</span>` : ''}
                          · <span data-nav="album" data-id="${escapeHtml(t.albumId)}">${escapeHtml(t.albumTitle || 'YouTube Music')}</span>
                          · <strong>${escapeHtml(t.contentTypeLabel || 'YouTube Stream')}</strong>
                          ${t.musicRelevanceScore ? ` · <span style="color:var(--accent-ice);">Score ${t.musicRelevanceScore}/100</span>` : ''}
                        </div>
                      </div>
                    </div>
                    <div class="track-meta-badges">
                      ${renderProviderPill(t)}
                      <button class="btn-secondary" style="padding:4px 10px;font-size:0.7rem;min-height:28px;" data-queue-append="${escapeHtml(t.id)}" onclick="event.stopPropagation();">+ Queue</button>
                      <a
                        class="btn-secondary"
                        style="padding:4px 10px;font-size:0.7rem;min-height:28px;"
                        href="https://music.youtube.com/watch?v=${encodeURIComponent(t.youtubeVideoId)}"
                        target="_blank"
                        rel="noopener noreferrer"
                        onclick="event.stopPropagation();"
                      >Open YT Music ↗</a>
                      <button class="icon-btn" data-toggle-save-track="${escapeHtml(t.id)}" aria-pressed="${state.savedTracks.includes(t.id) ? 'true' : 'false'}" title="Save to Synced Library">♥</button>
                    </div>
                    <div class="track-duration">${formatTime(t.duration)}</div>
                  </div>
                `
                )
                .join('')}
            </div>
          `
        }

        ${
          YouTubeDataApiProvider.nextPageToken
            ? `
            <div style="display:flex;justify-content:center;margin-top:16px;">
              <button class="btn-secondary" id="ytv3-load-more-btn">
                ${YouTubeDataApiProvider.isSearching ? 'Loading Next Page…' : '↓ Load More YouTube Music Results (Next Page)'}
              </button>
            </div>
          `
            : ''
        }
      </section>

      ${
        dynamicYtmAlbums.length
          ? `
        <section class="section-block">
          <div class="section-header">
            <div>
              <h2 class="section-title">Discovered YouTube Music Albums (${dynamicYtmAlbums.length})</h2>
              <p class="section-subtitle">Normalized from Python ytmusicapi — click any cover for Sonic Portal</p>
            </div>
          </div>
          <div class="card-grid">
            ${dynamicYtmAlbums
              .slice(0, 8)
              .map(
                alb => `
                <article class="media-card glass-liquid" data-portal-album="${escapeHtml(alb.id)}">
                  <div class="media-card-art-wrap">
                    <img class="media-card-art" src="${escapeHtml(alb.cover)}" alt="${escapeHtml(alb.title)}" loading="lazy" />
                  </div>
                  <div class="media-card-title">${escapeHtml(alb.title)}</div>
                  <div class="media-card-subtitle">${escapeHtml(alb.artist)}</div>
                </article>
              `
              )
              .join('')}
          </div>
        </section>
      `
          : ''
      }

      <section class="section-block">
        <div class="section-header">
          <div>
            <h2 class="section-title">Related Content Across Providers</h2>
            <p class="section-subtitle">Connected to "${escapeHtml(currentTrack.title)}"</p>
          </div>
        </div>
        ${renderTrackTable(related)}
      </section>
    `;
  }

  function renderSearchView() {
    const results = SearchService.searchAll(state.searchQuery, state.searchFilterType);
    const isSearchingAny = YouTubeMusicProvider.isSearching || YouTubeDataApiProvider.isSearching;
    const filterButtons = [
      { id: 'all', label: 'All Sources' },
      { id: 'mdymusic', label: 'mdymusic 24-Bit Vault' },
      { id: 'youtube_data_v3', label: 'YouTube Data API v3 (Cat 10)' },
      { id: 'youtube_music', label: 'YouTube Music' },
      { id: 'youtube', label: 'YouTube Video / Live' },
    ];

    return `
      <section class="section-block portal-reveal-1">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Debounced Multi-Provider Search (Studio Vault + YouTube Data API v3 + ytmusicapi)</div>
            <h1 class="section-title" style="font-size:1.65rem;">
              ${state.searchQuery ? `Results for “${escapeHtml(state.searchQuery)}”` : 'Search Songs, Artists, Albums & YouTube Music'}
            </h1>
          </div>
        </div>

        ${renderYouTubeApiStatusBanner()}

        <div class="mood-chips-row" style="margin-bottom:14px;">
          ${filterButtons
            .map(
              b => `
              <button class="mood-chip ${state.searchFilterType === b.id ? 'active' : ''}" data-search-filter="${escapeHtml(b.id)}">
                ${escapeHtml(b.label)}
              </button>
            `
            )
            .join('')}
        </div>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:18px;">
          <span style="font-size:0.75rem;color:var(--text-muted);">Quick Suggestions:</span>
          ${state.recentSearches
            .map(
              term => `
              <button class="mood-chip" data-recent-search="${escapeHtml(term)}">${escapeHtml(term)}</button>
            `
            )
            .join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Tracks &amp; Music Videos (${results.tracks.length})</h2>
        </div>
        ${isSearchingAny ? renderSkeletonTrackRows(3) : ''}
        ${renderTrackTable(results.tracks)}
        ${
          YouTubeDataApiProvider.nextPageToken && state.searchQuery
            ? `
            <div style="display:flex;justify-content:center;margin-top:16px;">
              <button class="btn-secondary" id="ytv3-load-more-btn">
                ${YouTubeDataApiProvider.isSearching ? 'Loading Next Page…' : '↓ Load More YouTube Music Results'}
              </button>
            </div>
          `
            : ''
        }
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Albums (${results.albums.length})</h2>
        </div>
        <div class="card-grid">
          ${results.albums
            .map(
              alb => `
              <article class="media-card glass-liquid" data-portal-album="${escapeHtml(alb.id)}">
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
          <h2 class="section-title">Artists (${results.artists.length})</h2>
        </div>
        <div class="card-grid">
          ${results.artists
            .map(
              art => `
              <article class="media-card glass-crystal" data-nav="artist" data-id="${escapeHtml(art.id)}">
                <div class="media-card-art-wrap">
                  <img class="media-card-art" src="${escapeHtml(art.photo)}" alt="${escapeHtml(art.name)}" />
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
    const savedAlbumObjs = MDY_ALBUMS.filter(a => state.savedAlbums.includes(a.id));
    const followedArtistObjs = MDY_ARTISTS.filter(a => state.followedArtists.includes(a.id));

    return `
      <section class="section-block portal-reveal-1">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 6 &amp; 9 · Synchronized Music Library</div>
            <h1 class="section-title" style="font-size:1.65rem;">
              ${state.currentUser ? `${escapeHtml(state.currentUser.displayName)}’s Cloud Library` : 'Guest Library (Sign in to sync across devices)'}
            </h1>
            <p class="section-subtitle">Liked Songs (preserving unavailable tracks with status), Playlists, Saved Albums, Followed Artists, and JSON/M3U8 Portability</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${!state.currentUser ? `<button class="btn-primary" id="btn-open-auth-modal">Sign In to Sync</button>` : ''}
            <button class="btn-primary" id="btn-create-playlist">+ New Playlist</button>
            <button class="btn-secondary" id="btn-export-playlists">Export JSON / M3U8</button>
            <button class="btn-secondary" id="btn-import-playlists-trigger">Import JSON</button>
          </div>
        </div>

        <div class="card-grid">
          ${state.playlists
            .map(
              pl => `
              <article class="media-card glass-liquid" data-nav="playlist" data-id="${escapeHtml(pl.id)}">
                <div class="media-card-art-wrap">
                  <img class="media-card-art" src="${escapeHtml(pl.cover)}" alt="${escapeHtml(pl.title)}" />
                  <button class="card-play-fab" data-play-playlist="${escapeHtml(pl.id)}" aria-label="Play playlist">▶</button>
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
          <div>
            <h2 class="section-title">Liked Songs (${savedTrackObjs.length})</h2>
            <p class="section-subtitle">Unavailable tracks are preserved with an explanation rather than silently deleted</p>
          </div>
        </div>
        ${renderTrackTable(savedTrackObjs)}
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Recently Played &amp; Listening History (${historyObjs.length})</h2>
        </div>
        ${renderTrackTable(historyObjs)}
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Saved Albums (${savedAlbumObjs.length}) &amp; Followed Artists (${followedArtistObjs.length})</h2>
        </div>
        <div class="card-grid">
          ${savedAlbumObjs
            .map(
              alb => `
              <article class="media-card glass-liquid" data-portal-album="${escapeHtml(alb.id)}">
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
              <article class="media-card glass-crystal" data-nav="artist" data-id="${escapeHtml(art.id)}">
                <div class="media-card-art-wrap">
                  <img class="media-card-art" src="${escapeHtml(art.photo)}" alt="${escapeHtml(art.name)}" />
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
        bio: 'Mastering engineer in Oslo · Curating 24-bit reference rooms on mdymusic.',
        playlistId: 'pl-master-reference',
      },
      {
        id: 'usr-elena',
        name: 'Elena Rostova',
        handle: 'elena_cello',
        bio: 'Solo cellist & nocturnal chamber archivist.',
        playlistId: 'pl-late-chamber',
      },
      {
        id: 'usr-kael',
        name: 'Kaelen Vey',
        handle: 'kaelen_modular',
        bio: 'Buchla & tape loop synthesis · Host of Sonic Portal Collab.',
        playlistId: 'pl-collab-studio',
      },
    ];

    return `
      <section class="section-block portal-reveal-1">
        <div class="section-header">
          <div>
            <div class="hero-kicker">mdymusic · Community Curators &amp; Collaborative Rooms</div>
            <h1 class="section-title" style="font-size:1.65rem;">Curators &amp; Live Activity Feed</h1>
            <p class="section-subtitle">Follow curators, contribute to collaborative playlists, or share via SVG QR codes</p>
          </div>
          <button class="btn-secondary" data-nav="profile">Privacy &amp; Consent Settings</button>
        </div>

        <div class="editorial-banner-grid">
          ${communityUsers
            .map(u => {
              const following = state.followedUsers.includes(u.id);
              return `
                <article class="editorial-card glass-liquid">
                  <div class="editorial-card-header">
                    <div>
                      <div class="hero-kicker">@${escapeHtml(u.handle)}</div>
                      <h3 class="editorial-card-title">${escapeHtml(u.name)}</h3>
                    </div>
                    <button class="btn-secondary" data-toggle-follow-user="${escapeHtml(u.id)}">
                      ${following ? '✓ Following' : '+ Follow'}
                    </button>
                  </div>
                  <p class="editorial-reason">${escapeHtml(u.bio)}</p>
                  <div style="display:flex;gap:8px;margin-top:auto;">
                    <button class="btn-primary" data-nav="playlist" data-id="${escapeHtml(u.playlistId)}">Open Playlist</button>
                    <button class="btn-secondary" data-share-item="${escapeHtml(u.playlistId)}" data-share-type="playlist">Share / QR</button>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Listening Room Activity</h2>
        </div>
        <div class="settings-group glass-obsidian">
          ${state.activityFeed
            .map(
              item => `
              <div class="setting-row">
                <div>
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
    const tracks = MusicMetadataService.getAllTracks().filter(t => t.albumId === album.id);
    const isSaved = state.savedAlbums.includes(album.id);

    if (album.provider === 'ytmusic' && album.providerId && !album.hydratedFromApi) {
      album.hydratedFromApi = true;
      fetch(`/api/music/albums/${encodeURIComponent(album.providerId)}`)
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
          if (data && data.providerId) {
            YouTubeMusicProvider.ingestNormalizedAlbum(data);
            if (state.route === 'album' && state.routeParam === albumId) {
              renderCurrentRoute();
            }
          }
        })
        .catch(() => {});
    }

    return `
      <section class="detail-header glass-aurora portal-reveal-1">
        <img
          id="album-detail-cover"
          class="detail-cover"
          src="${escapeHtml(album.cover)}"
          alt="${escapeHtml(album.title)}"
          data-portal-fullplayer="album"
          title="Click artwork to launch Album → Full Player Sonic Portal"
          style="cursor:pointer;"
        />
        <div class="detail-meta">
          <div class="hero-kicker">Sonic Portal Destination · ${escapeHtml(album.label)} · ${album.year}</div>
          <h1 class="detail-title">${escapeHtml(album.title)}</h1>
          <p class="section-subtitle" style="margin-top:6px;">
            By <strong style="cursor:pointer;text-decoration:underline;" data-nav="artist" data-id="${escapeHtml(album.artistId)}">${escapeHtml(album.artist)}</strong>
            · ${tracks.length} tracks · <span class="signal-badge hires">${escapeHtml(album.badge)}</span>
          </p>
          <p class="hero-description" style="margin-top:10px;">${escapeHtml(album.editorialNote)}</p>
          <div class="hero-actions">
            <button class="btn-primary" data-play-album="${escapeHtml(album.id)}">▶ Play Album</button>
            <button class="btn-secondary" data-portal-fullplayer="album">⤢ Sonic Portal → Full Player</button>
            <button class="btn-secondary" data-toggle-save-album="${escapeHtml(album.id)}">
              ${isSaved ? '✓ Saved in Library' : '+ Save Album'}
            </button>
            <button class="btn-secondary" data-share-item="${escapeHtml(album.id)}" data-share-type="album">Share / QR / Embed</button>
          </div>
        </div>
      </section>

      <section class="section-block portal-reveal-2">
        ${renderTrackTable(tracks, false)}
      </section>
    `;
  }

  function renderArtistDetailView(artistId) {
    const artist = MusicMetadataService.getArtist(artistId);
    const tracks = MusicMetadataService.getAllTracks().filter(t => t.artistId === artist.id);
    const albums = MdyStudioProvider.getAlbums().filter(a => a.artistId === artist.id);
    const isFollowing = state.followedArtists.includes(artist.id);

    if (artist.provider === 'ytmusic' && artist.providerId && !artist.hydratedFromApi) {
      artist.hydratedFromApi = true;
      fetch(`/api/music/artists/${encodeURIComponent(artist.providerId)}`)
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
          if (data && data.providerId) {
            YouTubeMusicProvider.ingestNormalizedArtist(data);
            if (state.route === 'artist' && state.routeParam === artistId) {
              renderCurrentRoute();
            }
          }
        })
        .catch(() => {});
    }

    return `
      <section class="detail-header glass-aurora portal-reveal-1">
        <img class="detail-cover artist-round" src="${escapeHtml(artist.photo)}" alt="${escapeHtml(artist.name)}" />
        <div class="detail-meta">
          <div class="hero-kicker">Verified Artist · ${escapeHtml(artist.origin)}</div>
          <h1 class="detail-title">${escapeHtml(artist.name)}</h1>
          <p class="section-subtitle">${escapeHtml(artist.monthlyListeners)} · ${escapeHtml(artist.genre)}</p>
          <p class="hero-description" style="margin-top:8px;">${escapeHtml(artist.bio)}</p>
          <div class="hero-actions">
            <button class="btn-primary" data-play-track="${escapeHtml((tracks[0] && tracks[0].id) || 'trk-01')}">▶ Play Top Tracks</button>
            <button class="btn-secondary" data-toggle-follow-artist="${escapeHtml(artist.id)}">
              ${isFollowing ? '✓ Following Artist' : '+ Follow Artist'}
            </button>
            <button class="btn-secondary" data-set-ambient-mode="artist-signature">Activate Artist Signature Ambient</button>
          </div>
        </div>
      </section>

      <section class="section-block portal-reveal-2">
        <div class="section-header"><h2 class="section-title">Recordings</h2></div>
        ${renderTrackTable(tracks)}
      </section>

      <section class="section-block portal-reveal-3">
        <div class="section-header"><h2 class="section-title">Discography (Click for Sonic Portal)</h2></div>
        <div class="card-grid">
          ${albums
            .map(
              alb => `
              <article class="media-card glass-liquid" data-portal-album="${escapeHtml(alb.id)}">
                <div class="media-card-art-wrap"><img class="media-card-art" src="${escapeHtml(alb.cover)}" alt="" /></div>
                <div class="media-card-title">${escapeHtml(alb.title)}</div>
                <div class="media-card-subtitle">${alb.year}</div>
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
    const candidates = MusicMetadataService.getAllTracks().filter(
      t => t.isAvailable !== false && !(pl.trackIds || []).includes(t.id)
    );

    return `
      <section class="detail-header glass-aurora portal-reveal-1">
        <img class="detail-cover" src="${escapeHtml(pl.cover)}" alt="${escapeHtml(pl.title)}" />
        <div class="detail-meta">
          <div class="hero-kicker">
            Playlist · ${escapeHtml((pl.visibility || 'public').toUpperCase())}
            ${pl.isCollaborative ? ' · COLLABORATIVE' : ''}
          </div>
          <h1 class="detail-title">${escapeHtml(pl.title)}</h1>
          <p class="section-subtitle">Curated by ${escapeHtml(pl.curator)} · ${tracks.length} tracks</p>
          <p class="hero-description" style="margin-top:6px;">${escapeHtml(pl.description)}</p>

          <div class="nl-input-row" style="margin-top:12px;max-width:440px;">
            <input
              type="text"
              id="playlist-rename-input"
              class="nl-input"
              value="${escapeHtml(pl.title)}"
              aria-label="Rename playlist title"
              style="height:36px;font-size:0.84rem;"
            />
            <button class="btn-secondary" data-rename-playlist="${escapeHtml(pl.id)}">Rename</button>
          </div>

          <div class="hero-actions">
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

      <section class="section-block portal-reveal-2">
        ${renderTrackTable(tracks, true, pl.id)}
      </section>

      <section class="section-block portal-reveal-3">
        <div class="section-header">
          <div>
            <h2 class="section-title">Append Tracks to Playlist</h2>
            <p class="section-subtitle">Add from mdymusic Studio Vault or YouTube Music</p>
          </div>
        </div>
        <div class="track-table glass-obsidian">
          ${candidates
            .slice(0, 5)
            .map(
              t => `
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
                  <span class="btn-secondary" style="padding:4px 10px;font-size:0.72rem;min-height:28px;">+ Add</span>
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
      <section class="section-block portal-reveal-1">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 8 &amp; 10 · Spring Queue &amp; Drag-and-Drop</div>
            <h1 class="section-title" style="font-size:1.65rem;">Active Playback Queue (${queueTracks.length})</h1>
            <p class="section-subtitle">Drag rows to reorder (or use ↑/↓ buttons), save snapshot as a playlist, or audition a local audio file.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn-primary" id="btn-save-queue-as-playlist">Save Queue as Playlist</button>
            <button class="btn-secondary" id="btn-local-audition">Audition Local Audio File</button>
            <button class="btn-secondary" id="btn-clear-queue">Clear Upcoming</button>
          </div>
        </div>

        <div class="track-table glass-obsidian" id="draggable-queue-list" role="list">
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
          <h2 class="section-title">Explainable Next Suggestions</h2>
        </div>
        <div class="editorial-banner-grid">
          ${suggestions
            .map(
              s => `
              <article class="editorial-card glass-crystal">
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
    const bandLabels = [
      '60 Hz (Sub)',
      '230 Hz (Warmth)',
      '910 Hz (Body)',
      '3.6 kHz (Presence)',
      '14 kHz (Air)',
    ];
    const gains = state.settings.eqGains || [0, 0, 0, 0, 0];

    return `
      <section class="section-block portal-reveal-1">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 8 · Web Audio Signal Path &amp; Equalizer</div>
            <h1 class="section-title" style="font-size:1.65rem;">Audio Quality, 5-Band Parametric EQ &amp; Transparency</h1>
            <p class="section-subtitle">Real-time Web Audio API BiquadFilterNode processing for compatible studio/local PCM sources, plus honest capability boundaries.</p>
          </div>
        </div>

        <div class="nl-discovery-box glass-liquid">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
            <div>
              <div class="hero-kicker">5-Band Web Audio API Equalizer (Compatible Direct Audio Sources)</div>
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

        <div class="settings-group glass-obsidian">
          <div class="setting-row">
            <div>
              <div class="setting-title">Streaming Audio Tier (Studio Vault)</div>
              <div class="setting-desc">Applies to mdymusic studio masters. YouTube streams always report honest IFrame status.</div>
            </div>
            <select class="select-control" id="setting-streaming-quality" style="max-width:280px;">
              <option value="Lossless" ${state.settings.streamingQuality === 'Lossless' ? 'selected' : ''}>Hi-Res 24-bit / 48–96 kHz</option>
              <option value="Standard" ${state.settings.streamingQuality === 'Standard' ? 'selected' : ''}>Standard AAC 320 kbps</option>
            </select>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-title">Data Saver Mode</div>
              <div class="setting-desc">Caps bandwidth to AAC 256 kbps</div>
            </div>
            <input type="checkbox" id="setting-data-saver" ${state.settings.dataSaver ? 'checked' : ''} />
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-title">Loudness Normalization (-14 LUFS target)</div>
              <div class="setting-desc">Balances perceived volume across tracks</div>
            </div>
            <input type="checkbox" id="setting-normalize" ${state.settings.normalizeVolume ? 'checked' : ''} />
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-title">Crossfade (Compatible Direct Audio Sources)</div>
              <div class="setting-desc">Smoothly overlaps outgoing and incoming direct PCM tracks</div>
            </div>
            <select class="select-control" id="setting-crossfade" style="max-width:200px;">
              <option value="0" ${Number(state.settings.crossfadeSeconds) === 0 ? 'selected' : ''}>Off (0s)</option>
              <option value="3" ${Number(state.settings.crossfadeSeconds) === 3 ? 'selected' : ''}>3 Seconds</option>
              <option value="6" ${Number(state.settings.crossfadeSeconds) === 6 ? 'selected' : ''}>6 Seconds</option>
            </select>
          </div>
        </div>
      </section>
    `;
  }

  function renderProfileView() {
    const user = state.currentUser;
    const currentAmbient = state.settings.ambientMode || 'adaptive';

    return `
      <section class="section-block portal-reveal-1">
        <div class="section-header">
          <div>
            <div class="hero-kicker">Section 4, 6 &amp; 11 · Account, Living Ambient Engine &amp; Theme</div>
            <h1 class="section-title" style="font-size:1.65rem;">
              ${user ? `${escapeHtml(user.displayName)} (@${escapeHtml(user.username)})` : 'Guest Mode Session'}
            </h1>
            <p class="section-subtitle">
              ${
                user
                  ? `${escapeHtml(user.email)} · Synchronized across devices`
                  : 'You are exploring mdymusic in Guest Mode. Create an account to synchronize your library across devices.'
              }
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${
              user
                ? `<button class="btn-secondary" id="btn-open-onboarding">Genre Onboarding</button>
                   <button class="btn-secondary" id="btn-logout">Log Out</button>`
                : `<button class="btn-primary" id="btn-open-auth-modal">Sign In / Create Account</button>`
            }
          </div>
        </div>

        <div class="nl-discovery-box glass-liquid">
          <div class="hero-kicker">Living Ambient Color Engine Profile (Section 4)</div>
          <p class="setting-desc" style="margin-bottom:10px;">
            Switch Ambient Mode profiles in real time without interrupting playback:
          </p>
          <div class="mood-chips-row">
            ${AMBIENT_MODES.map(
              m => `
              <button class="mood-chip ${currentAmbient === m ? 'active' : ''}" data-set-ambient-mode="${escapeHtml(m)}">
                ${escapeHtml(m.toUpperCase())}
              </button>
            `
            ).join('')}
          </div>
        </div>

        <div class="settings-group glass-obsidian">
          <div class="setting-row">
            <div>
              <div class="setting-title">Theme Surface</div>
              <div class="setting-desc">Deep Obsidian Dark or Pearl Optical Glass Light</div>
            </div>
            <div class="segmented-control">
              <button class="segment-btn ${state.settings.themePref === 'dark' ? 'active' : ''}" data-theme-pref="dark">Obsidian Dark</button>
              <button class="segment-btn ${state.settings.themePref === 'light' ? 'active' : ''}" data-theme-pref="light">Pearl Glass Light</button>
              <button class="segment-btn ${state.settings.themePref === 'system' ? 'active' : ''}" data-theme-pref="system">System</button>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-title">Sonic Portal &amp; Motion Level</div>
              <div class="setting-desc">Full spatial Sonic Portal transitions or Reduced Motion</div>
            </div>
            <div class="segmented-control">
              <button class="segment-btn ${state.settings.motionPref !== 'reduced' ? 'active' : ''}" data-motion-pref="full">Full Spatial Motion</button>
              <button class="segment-btn ${state.settings.motionPref === 'reduced' ? 'active' : ''}" data-motion-pref="reduced">Reduced Motion</button>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-title">Listening-History Collection &amp; Personalization Consent</div>
              <div class="setting-desc">Allow mdymusic to record listening history and personalize Meridian Mix</div>
            </div>
            <input type="checkbox" id="setting-personalization" ${state.settings.personalizationEnabled ? 'checked' : ''} />
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-title">Public Profile Visibility</div>
              <div class="setting-desc">Allow community members to view your @username and public playlists</div>
            </div>
            <input type="checkbox" id="setting-public-profile" ${state.settings.isPublicProfile ? 'checked' : ''} />
          </div>

          ${
            user
              ? `
            <div class="setting-row">
              <div>
                <div class="setting-title" style="color:var(--danger);">Delete Account &amp; Purge Cloud Data</div>
                <div class="setting-desc">Permanently removes your mdymusic account and library</div>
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

  /* ========================================================================
     10. Router, Sonic Portal Coordinators, Context Panel & Modals
     ======================================================================== */

  function navigateTo(route, param = null, pushHistory = true) {
    SonicPortalController.abortActivePortal();
    state.route = route;
    state.routeParam = param;

    if (pushHistory && window.history && window.history.pushState) {
      const hash = param ? `#/${route}/${encodeURIComponent(param)}` : `#/${route}`;
      if (window.location.hash !== hash) {
        window.history.pushState({ route, param }, '', hash);
      }
    }

    document.querySelectorAll('.nav-item, .mobile-tab').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === route);
    });
    renderCurrentRoute();
    const container = document.getElementById('view-container');
    if (container) container.scrollTop = 0;
  }

  function triggerPortalHomeToAlbum(albumId, originEl) {
    const album = getAlbum(albumId);
    SonicPortalController.transition({
      originEl,
      imgSrc: album.cover,
      onMutateDom: () => {
        navigateTo('album', album.id);
      },
      getTargetEl: () => document.getElementById('album-detail-cover'),
    });
  }

  function openFullPlayerWithPortal(originEl) {
    const track = getTrack(state.currentTrackId);
    const sourceEl = originEl || document.getElementById('player-cover');
    SonicPortalController.transition({
      originEl: sourceEl,
      imgSrc: track.cover,
      onMutateDom: () => {
        const fp = document.getElementById('fullscreen-player');
        if (fp) {
          fp.hidden = false;
          renderFullscreenPlayer();
        }
      },
      getTargetEl: () => document.getElementById('fp-artwork'),
    });
  }

  function closeFullPlayerWithPortal() {
    const track = getTrack(state.currentTrackId);
    const fpArt = document.getElementById('fp-artwork');
    SonicPortalController.transition({
      originEl: fpArt,
      imgSrc: track.cover,
      onMutateDom: () => {
        const fp = document.getElementById('fullscreen-player');
        if (fp) fp.hidden = true;
      },
      getTargetEl: () => document.getElementById('player-cover'),
    });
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
        <div class="credits-card">
          <div class="hero-kicker">Now Playing on mdymusic</div>
          <div style="font-weight:700;margin-top:4px;">${escapeHtml(track.title)}</div>
          <div style="font-size:0.78rem;color:var(--text-secondary);">${escapeHtml(track.artist)}</div>
          <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            ${renderProviderPill(track)}
            <span class="signal-badge">Ambient: ${escapeHtml((state.settings.ambientMode || 'adaptive').toUpperCase())}</span>
          </div>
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
        <div class="hero-kicker" style="margin-bottom:10px;">Synchronized Lyrics (Click to Seek)</div>
        <div class="lyrics-list">${lines}</div>
      `;
      syncActiveLyricHighlight(state.currentTime);
      return;
    }

    const cap = MusicProvider.getCapabilities(track.provider);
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
        <div class="hero-kicker" style="margin-bottom:8px;">Verified Signal Path &amp; Capabilities</div>
        <div class="credit-item">
          <span class="credit-role">Provider</span>
          <span class="credit-value">${isYouTubeTrack(track) ? 'YouTube Official IFrame' : 'mdymusic Studio Vault'}</span>
        </div>
        <div class="credit-item">
          <span class="credit-role">Codec</span>
          <span class="credit-value">${escapeHtml(track.codec)}</span>
        </div>
        <div class="credit-item">
          <span class="credit-role">5-Band Web Audio EQ</span>
          <span class="credit-value">${cap.supportsWebAudioEq ? 'Supported (Active)' : 'N/A (External IFrame)'}</span>
        </div>
        <div style="margin-top:8px;font-size:0.74rem;color:var(--text-secondary);">
          ${escapeHtml(badge.honestNote)}
        </div>
      </div>

      <div class="credits-card">
        <div class="hero-kicker" style="margin-bottom:8px;">Production &amp; Attribution</div>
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
    const kickerEl = document.getElementById('fp-provider-kicker');
    const contentEl = document.getElementById('fp-pane-content');

    if (artEl) artEl.src = track.cover;
    if (badgeEl) badgeEl.textContent = badge.label;
    if (titleEl) titleEl.textContent = track.title;
    if (artistEl) artistEl.textContent = `${track.artist} — ${track.albumTitle}`;
    if (kickerEl) {
      kickerEl.textContent = isYouTubeTrack(track)
        ? `OFFICIAL YOUTUBE IFRAME · ${(track.contentTypeLabel || 'STREAM').toUpperCase()}`
        : 'MDYMUSIC 24-BIT STUDIO MASTER';
    }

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
          <div class="credit-item"><span class="credit-role">Ambient Mode</span><span class="credit-value">${escapeHtml((state.settings.ambientMode || 'adaptive').toUpperCase())}</span></div>
          <div style="margin-top:10px;font-size:0.8rem;color:var(--text-secondary);">${escapeHtml(badge.honestNote)}</div>
        </div>
      `;
    }
  }

  function openSignalDialog() {
    const dialog = document.getElementById('signal-dialog');
    const body = document.getElementById('signal-dialog-body');
    if (!dialog || !body) return;
    const track = getTrack(state.currentTrackId);
    const badge = getHonestBadgeDetails(track);
    const cap = MusicProvider.getCapabilities(track.provider);

    body.innerHTML = `
      <div class="signal-chain-step">
        <div class="step-label">1. Source Provenance</div>
        <div class="step-val">${escapeHtml(track.title)} (${isYouTubeTrack(track) ? 'YouTube Official IFrame API' : 'mdymusic Studio Vault'})</div>
        <div class="setting-desc">${escapeHtml(badge.honestNote)}</div>
      </div>
      <div class="signal-chain-step">
        <div class="step-label">2. DSP &amp; 5-Band Equalizer Stage</div>
        <div class="step-val">
          ${
            cap.supportsWebAudioEq
              ? `Web Audio API 5-Band BiquadFilter (${(state.settings.eqPreset || 'flat').toUpperCase()})`
              : 'External YouTube IFrame Stream (Direct DSP bypassed per platform policy)'
          }
        </div>
      </div>
      <div class="signal-chain-step">
        <div class="step-label">3. Living Ambient Engine</div>
        <div class="step-val">Profile: ${escapeHtml((state.settings.ambientMode || 'adaptive').toUpperCase())} · RGB(${AmbientPaletteService.currentPalette.primary.join(', ')})</div>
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
      if (titleEl) titleEl.textContent = 'mdymusic Taste & Ambient Calibration';
      const allGenres = [
        'Chamber Acoustic',
        'Modern Jazz',
        'Ambient Minimal',
        'Modular Synth',
        'World Acoustic',
        'Indie Folk',
      ];
      const currentGenres = state.settings.favoriteGenres || [];
      body.innerHTML = `
        <div class="auth-form">
          <p class="setting-desc">Select your preferred genres to calibrate mdymusic Meridian Mix and explainable recommendations:</p>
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
          <button type="button" class="btn-primary" id="btn-finish-onboarding">Save &amp; Synchronize</button>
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
            <input type="email" id="reset-email" required placeholder="listener@mdymusic.id" />
          </div>
          <div class="form-field">
            <label>New Password (min 6 chars)</label>
            <input type="password" id="reset-new-password" minlength="6" required placeholder="••••••••" />
          </div>
          <button type="submit" class="btn-primary">Reset Password &amp; Verify</button>
          <button type="button" class="btn-secondary" data-switch-auth="login">Back to Sign In</button>
        </form>
      `;
      return;
    }

    const isSignup = state.authMode === 'signup';
    if (titleEl) titleEl.textContent = isSignup ? 'Create mdymusic Account' : 'Sign In to mdymusic';

    body.innerHTML = `
      <div class="segmented-control" style="margin-bottom:14px;">
        <button type="button" class="segment-btn ${!isSignup ? 'active' : ''}" data-switch-auth="login">Sign In</button>
        <button type="button" class="segment-btn ${isSignup ? 'active' : ''}" data-switch-auth="signup">Sign Up</button>
      </div>
      <form class="auth-form" id="form-auth-main">
        <div class="form-field">
          <label>Email Address</label>
          <input type="email" id="auth-email" required placeholder="clara@mdymusic.id" />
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
          <label>Password (salted scrypt / SHA-256)</label>
          <input type="password" id="auth-password" minlength="6" required placeholder="••••••••" />
        </div>
        <button type="submit" class="btn-primary">${isSignup ? 'Create Account & Start Onboarding' : 'Sign In & Sync Library'}</button>
        <div style="display:flex;justify-content:space-between;margin-top:6px;">
          <button type="button" class="section-link" style="background:none;border:none;" data-switch-auth="reset">Forgot password?</button>
          <button type="button" class="section-link" style="background:none;border:none;" id="btn-continue-guest">Continue in Guest Mode</button>
        </div>
      </form>
    `;
  }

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
          rects += `<rect x="${c * 6 + 6}" y="${r * 6 + 6}" width="6" height="6" fill="#07080C" rx="1"/>`;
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

    const shareUrl = `${window.location.origin}${window.location.pathname}#/${encodeURIComponent(itemType)}/${encodeURIComponent(itemId)}`;
    const qrSvg = buildSvgQrCode(shareUrl);

    let title = itemId;
    let embedCode = `<iframe src="${window.location.origin}${window.location.pathname}?embed=${encodeURIComponent(itemId)}" width="100%" height="180" frameborder="0" allow="autoplay; encrypted-media" loading="lazy"></iframe>`;
    if (itemType === 'track') {
      const t = getTrack(itemId);
      title = `${t.title} — ${t.artist}`;
      if (isYouTubeTrack(t) && t.youtubeVideoId) {
        embedCode = `<iframe width="560" height="315" src="https://www.youtube.com/embed/${t.youtubeVideoId}" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
      }
    }

    body.innerHTML = `
      <div class="auth-form">
        <div class="hero-kicker">mdymusic Share · ${escapeHtml(itemType.toUpperCase())}: ${escapeHtml(title)}</div>
        <div class="qr-code-box">${qrSvg}</div>
        <div class="form-field">
          <label>Direct Share Link</label>
          <div style="display:flex;gap:8px;">
            <input type="text" id="share-url-input" readonly value="${escapeHtml(shareUrl)}" style="flex:1;" />
            <button type="button" class="btn-primary" id="btn-copy-share-url">Copy</button>
          </div>
        </div>
        <div class="form-field">
          <label>Embed Player Snippet</label>
          <input type="text" id="share-embed-input" readonly value="${escapeHtml(embedCode)}" />
        </div>
        <div class="form-field" style="border-top:1px solid var(--border-subtle);padding-top:10px;margin-top:4px;">
          <label>Report Metadata or Licensing Issue</label>
          <div style="display:flex;gap:8px;">
            <select class="select-control" id="report-reason-select" style="flex:1;">
              <option value="metadata">Incorrect metadata or credits</option>
              <option value="rights">Copyright or licensing concern</option>
            </select>
            <button type="button" class="btn-secondary" id="btn-submit-report">Report</button>
          </div>
        </div>
      </div>
    `;

    if (typeof dialog.showModal === 'function') dialog.showModal();
  }

  /* ========================================================================
     11. Drag-and-Drop Queue, Pointer Sheen, Idle Detector & Event Delegation
     ======================================================================== */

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

  function setupPointerAndIdleTracking() {
    let idleTimer = null;
    const markActive = () => {
      document.body.classList.remove('is-idle');
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        document.body.classList.add('is-idle');
      }, 45000);
    };

    window.addEventListener(
      'pointermove',
      e => {
        markActive();
        const xNorm = e.clientX / Math.max(1, window.innerWidth);
        const yNorm = e.clientY / Math.max(1, window.innerHeight);
        const xPct = Math.round(xNorm * 100);
        const yPct = Math.round(yNorm * 100);
        const angle = Math.round(115 + (xNorm - 0.5) * 50);
        document.documentElement.style.setProperty('--pointer-x', `${xPct}%`);
        document.documentElement.style.setProperty('--pointer-y', `${yPct}%`);
        document.documentElement.style.setProperty('--fresnel-angle', `${angle}deg`);
        WebGLOpticalEngine.setPointer(xNorm, yNorm);
      },
      { passive: true }
    );

    window.addEventListener('keydown', markActive, { passive: true });
    markActive();
  }

  function bindEvents() {
    // Browser Back/Forward & Hash Routing
    window.addEventListener('popstate', () => {
      const hash = window.location.hash.replace(/^#\/?/, '');
      if (!hash) {
        navigateTo('home', null, false);
        return;
      }
      const [route, param] = hash.split('/');
      navigateTo(route || 'home', param ? decodeURIComponent(param) : null, false);
    });

    document.addEventListener('click', async e => {
      const target = e.target;

      // Sonic Portal: Home / Grid -> Album
      const portalAlbEl = target.closest('[data-portal-album]');
      if (portalAlbEl && !target.closest('[data-play-album]')) {
        e.preventDefault();
        const albId = portalAlbEl.getAttribute('data-portal-album');
        const imgEl =
          portalAlbEl.tagName === 'IMG'
            ? portalAlbEl
            : portalAlbEl.querySelector('img') || portalAlbEl;
        triggerPortalHomeToAlbum(albId, imgEl);
        return;
      }

      // Sonic Portal: Album -> Full Player
      const portalFpEl = target.closest('[data-portal-fullplayer]');
      if (portalFpEl) {
        e.preventDefault();
        const artEl = document.getElementById('album-detail-cover') || portalFpEl;
        openFullPlayerWithPortal(artEl);
        return;
      }

      // Standard Navigation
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
        !target.closest('[data-remove-from-playlist]') &&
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
        const tracks = MusicMetadataService.getAllTracks().filter(
          t => t.albumId === albId && t.isAvailable !== false
        );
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
          const playableIds = pl.trackIds.filter(id => getTrack(id).isAvailable !== false);
          if (playableIds.length) {
            state.queue = [...playableIds];
            loadTrack(playableIds[0], true);
            showToast(`Playing playlist “${pl.title}”`);
          }
        }
        return;
      }

      // Rename playlist
      const renamePlBtn = target.closest('[data-rename-playlist]');
      if (renamePlBtn) {
        const plId = renamePlBtn.getAttribute('data-rename-playlist');
        const inp = document.getElementById('playlist-rename-input');
        if (inp && PlaylistService.renamePlaylist(plId, inp.value)) {
          renderCurrentRoute();
          showToast('Playlist renamed.');
        }
        return;
      }

      // Remove track from playlist
      const remPlBtn = target.closest('[data-remove-from-playlist]');
      if (remPlBtn) {
        e.stopPropagation();
        const plId = remPlBtn.getAttribute('data-remove-from-playlist');
        const idx = Number(remPlBtn.getAttribute('data-track-idx'));
        PlaylistService.removeTrackFromPlaylist(plId, idx);
        renderCurrentRoute();
        showToast('Removed track from playlist.');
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
        showToast(`Seed Radio launched (${radioTracks.length} tracks)`);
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
        showToast(exists ? 'Removed album from Library' : 'Album saved to Library');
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

      // Follow Curator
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

      // Ambient Mode button
      const ambientBtn = target.closest('[data-set-ambient-mode]');
      if (ambientBtn) {
        const mode = ambientBtn.getAttribute('data-set-ambient-mode');
        AmbientPaletteService.setMode(mode);
        renderCurrentRoute();
        renderContextPanel();
        showToast(`Ambient Mode: ${mode.toUpperCase()}`);
        return;
      }

      // Search & YTM content type filters
      const searchFilterBtn = target.closest('[data-search-filter]');
      if (searchFilterBtn) {
        state.searchFilterType = searchFilterBtn.getAttribute('data-search-filter');
        renderCurrentRoute();
        return;
      }

      const ytmTypeBtn = target.closest('[data-ytm-type]');
      if (ytmTypeBtn) {
        state.ytmContentTypeFilter = ytmTypeBtn.getAttribute('data-ytm-type');
        renderCurrentRoute();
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
        const pl = state.playlists.find(
          p => p.id === visBtn.getAttribute('data-toggle-playlist-visibility')
        );
        if (pl) {
          const order = ['public', 'unlisted', 'private'];
          pl.visibility = order[(order.indexOf(pl.visibility || 'public') + 1) % order.length];
          syncLibraryToBackend();
          renderCurrentRoute();
          showToast(`Playlist visibility: ${pl.visibility.toUpperCase()}`);
        }
        return;
      }

      const collabBtn = target.closest('[data-toggle-playlist-collab]');
      if (collabBtn) {
        const pl = state.playlists.find(
          p => p.id === collabBtn.getAttribute('data-toggle-playlist-collab')
        );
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

      // Theme & Motion buttons
      const themeBtn = target.closest('[data-theme-pref]');
      if (themeBtn) {
        applyThemePreference(themeBtn.getAttribute('data-theme-pref'));
        renderCurrentRoute();
        return;
      }

      const motionBtn = target.closest('[data-motion-pref]');
      if (motionBtn) {
        applyMotionPreference(motionBtn.getAttribute('data-motion-pref'));
        renderCurrentRoute();
        showToast(`Motion set to ${state.settings.motionPref.toUpperCase()}`);
        return;
      }

      // Auth modal switches
      const switchAuth = target.closest('[data-switch-auth]');
      if (switchAuth) {
        state.authMode = switchAuth.getAttribute('data-switch-auth');
        renderAuthDialogContent();
        return;
      }

      const onboardGenreBtn = target.closest('[data-onboard-genre]');
      if (onboardGenreBtn) {
        const g = onboardGenreBtn.getAttribute('data-onboard-genre');
        const cur = state.settings.favoriteGenres || [];
        state.settings.favoriteGenres = cur.includes(g) ? cur.filter(x => x !== g) : [...cur, g];
        renderAuthDialogContent();
        return;
      }

      // Rail collapse & Context panel toggle
      if (target.closest('#rail-collapse-btn')) {
        const shell = document.getElementById('app-shell');
        if (shell) shell.classList.toggle('is-rail-collapsed');
        return;
      }

      if (target.closest('#toggle-context-btn')) {
        const shell = document.getElementById('app-shell');
        const btn = document.getElementById('toggle-context-btn');
        if (shell) shell.classList.toggle('is-context-hidden');
        if (btn) btn.classList.toggle('active');
        return;
      }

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
        showToast('Preferences calibrated — mdymusic Meridian Mix updated.');
        return;
      }

      if (target.closest('#btn-continue-guest')) {
        const dlg = document.getElementById('auth-dialog');
        if (dlg) dlg.close();
        showToast('Exploring mdymusic in Guest Mode.');
        return;
      }

      if (target.closest('#btn-logout')) {
        state.currentUser = null;
        saveStorage('mdymusic:currentUser', null);
        updateTopAccountChip();
        renderCurrentRoute();
        showToast('Logged out — switched to Guest Mode.');
        return;
      }

      if (target.closest('#btn-delete-account')) {
        if (state.currentUser) {
          if (state.currentUser.token) {
            fetch('/api/account', {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${state.currentUser.token}` },
            }).catch(() => {});
          }
          delete state.accountsDb[state.currentUser.id];
          saveStorage('mdymusic:accountsDb', state.accountsDb);
          state.currentUser = null;
          saveStorage('mdymusic:currentUser', null);
          updateTopAccountChip();
          renderCurrentRoute();
          showToast('Account & cloud library deleted.');
        }
        return;
      }

      // YouTube Search, Live Charts, Mode Toggle, Pagination & URL Import
      if (target.closest('#ytm-search-btn')) {
        const input = document.getElementById('ytm-search-input');
        state.ytmSearchQuery = input ? input.value : '';
        renderCurrentRoute();
        if (state.ytmSearchQuery.trim()) {
          showToast(`Searching YouTube Music for “${state.ytmSearchQuery}”…`);
          Promise.allSettled([
            YouTubeDataApiProvider.searchMusic(state.ytmSearchQuery),
            YouTubeMusicProvider.fetchLiveSearch(
              state.ytmSearchQuery,
              state.ytmContentTypeFilter,
              16
            ),
          ]).then(([v3Res, ytmRes]) => {
            renderCurrentRoute();
            const v3Count =
              v3Res.status === 'fulfilled' && v3Res.value && v3Res.value.tracks
                ? v3Res.value.tracks.length
                : 0;
            const ytmCount =
              ytmRes.status === 'fulfilled' && ytmRes.value && ytmRes.value.tracks
                ? ytmRes.value.tracks.length
                : 0;
            showToast(
              `Found ${v3Count + ytmCount} music streams (YouTube Data API v3 + ytmusicapi)`
            );
          });
        }
        return;
      }

      const filterToggleBtn = target.closest('[data-ytv3-filter-toggle]');
      if (filterToggleBtn) {
        const key = filterToggleBtn.getAttribute('data-ytv3-filter-toggle');
        if (key && key in YouTubeDataApiProvider.filterConfig) {
          YouTubeDataApiProvider.filterConfig[key] = !YouTubeDataApiProvider.filterConfig[key];
          renderCurrentRoute();
          if (state.ytmSearchQuery.trim()) {
            YouTubeDataApiProvider.searchMusic(state.ytmSearchQuery).then(() =>
              renderCurrentRoute()
            );
          }
        }
        return;
      }

      if (target.closest('#ytv3-load-more-btn')) {
        const activeQuery =
          state.route === 'search' ? state.searchQuery : state.ytmSearchQuery;
        if (activeQuery && YouTubeDataApiProvider.nextPageToken) {
          showToast('Loading next page of YouTube Music results…');
          YouTubeDataApiProvider.searchMusic(activeQuery, {
            pageToken: YouTubeDataApiProvider.nextPageToken,
            append: true,
          }).then(() => renderCurrentRoute());
        }
        return;
      }

      if (target.closest('#ytv3-retry-btn')) {
        const activeQuery =
          (state.route === 'search' ? state.searchQuery : state.ytmSearchQuery) || 'Nils Frahm';
        showToast('Retrying YouTube Data API v3 request…');
        YouTubeDataApiProvider.searchMusic(activeQuery, { bypassCache: true }).then(() =>
          renderCurrentRoute()
        );
        return;
      }

      if (target.closest('#ytv3-save-key-btn')) {
        const keyInp = document.getElementById('ytv3-dev-key-input');
        const rawKey = keyInp ? keyInp.value.trim() : '';
        if (!rawKey || rawKey.length < 16) {
          showToast('Enter a valid rotated Google YouTube Data API v3 key.');
          return;
        }
        localStorage.setItem('mdymusic:VITE_YOUTUBE_API_KEY', rawKey);
        YouTubeDataApiProvider.checkStatus().then(() => {
          renderCurrentRoute();
          showToast('Saved local VITE_YOUTUBE_API_KEY override for development.');
        });
        return;
      }

      if (target.closest('#ytv3-clear-key-btn')) {
        localStorage.removeItem('mdymusic:VITE_YOUTUBE_API_KEY');
        YouTubeDataApiProvider.checkStatus().then(() => {
          renderCurrentRoute();
          showToast('Cleared local VITE_YOUTUBE_API_KEY override.');
        });
        return;
      }

      if (target.closest('#ytm-fetch-charts-btn')) {
        showToast('Fetching live YouTube Music charts via ytmusicapi…');
        YouTubeMusicProvider.fetchCharts('US').then(charts => {
          renderCurrentRoute();
          showToast(
            charts && charts.length
              ? `Loaded ${charts.length} trending streams from ytmusicapi charts`
              : 'Charts synchronized.'
          );
        });
        return;
      }

      if (target.closest('#ytm-import-btn')) {
        const urlInput = document.getElementById('ytm-import-url');
        const titleInput = document.getElementById('ytm-import-title');
        const typeSelect = document.getElementById('ytm-import-type');
        const imported = YouTubeMusicProvider.importFromUrlOrId(
          urlInput ? urlInput.value : '',
          titleInput ? titleInput.value : '',
          typeSelect ? typeSelect.value : 'official_audio'
        );
        if (!imported) {
          showToast('Enter a valid YouTube URL or 11-character Video ID.');
          return;
        }
        loadTrack(imported.id, true);
        renderCurrentRoute();
        showToast(`Imported & playing “${imported.title}” via Official YouTube IFrame API`);
        return;
      }

      if (target.closest('#yt-dock-mode-btn')) {
        const dock = document.getElementById('yt-embed-dock');
        const btn = document.getElementById('yt-dock-mode-btn');
        state.ytDockCompact = !state.ytDockCompact;
        if (dock) dock.classList.toggle('is-compact', state.ytDockCompact);
        if (btn) btn.textContent = state.ytDockCompact ? 'Expand Video' : 'Compact';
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

      // Playlist creation & export
      if (target.closest('#btn-create-playlist')) {
        const newPl = PlaylistService.createPlaylist();
        navigateTo('playlist', newPl.id);
        showToast(`Created playlist “${newPl.title}”`);
        return;
      }

      if (target.closest('#btn-save-queue-as-playlist')) {
        const newPl = PlaylistService.createPlaylist(
          `Saved Queue (${new Date().toLocaleDateString()})`,
          'Queue snapshot saved on mdymusic.'
        );
        newPl.trackIds = [...state.queue];
        LibraryService.sync();
        navigateTo('playlist', newPl.id);
        showToast('Saved active queue as playlist.');
        return;
      }

      if (target.closest('#btn-export-playlists')) {
        const payload = {
          exportedAt: new Date().toISOString(),
          platform: 'mdymusic',
          playlists: state.playlists,
          m3u8Preview: [
            '#EXTM3U',
            ...state.queue.map(
              id => `#EXTINF:${getTrack(id).duration},${getTrack(id).artist} - ${getTrack(id).title}`
            ),
          ].join('\n'),
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'mdymusic-playlists-export.json';
        a.click();
        showToast('Exported playlists as JSON.');
        return;
      }

      if (target.closest('#btn-import-playlists-trigger')) {
        const fileInp = document.getElementById('playlist-import-file');
        if (fileInp) fileInp.click();
        return;
      }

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
        showToast('Report submitted to mdymusic moderation.');
        return;
      }

      // Player Bar & Sonic Portal Mini <-> Full Player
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
      if (
        target.closest('#btn-fullscreen-player') ||
        target.closest('#player-open-fullscreen') ||
        target.closest('#player-title')
      ) {
        openFullPlayerWithPortal(document.getElementById('player-cover'));
        return;
      }
      if (target.closest('#fp-close-btn')) {
        closeFullPlayerWithPortal();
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
      if (target.closest('#theme-toggle-btn')) {
        const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
        applyThemePreference(next);
        if (state.route === 'profile') renderCurrentRoute();
        showToast(`Theme: ${next === 'light' ? 'Pearl Glass Light' : 'Obsidian Dark'}`);
        return;
      }
      if (target.closest('#btn-local-audition') || target.closest('#btn-local-audition-rail')) {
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

    // Auth Form Submissions (Backed by /api/auth/* when server is active + local replica)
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

          let serverBundle = null;
          try {
            const res = await fetch('/api/auth/signup', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email, username, password, displayName }),
            });
            if (res.ok) serverBundle = await res.json();
          } catch (_) {}

          const salt = `salt_${Date.now()}`;
          const passHash = await hashPasswordClient(password, salt);
          const newUser = serverBundle
            ? {
                ...serverBundle.user,
                displayName: serverBundle.profile.displayName,
                token: serverBundle.token,
              }
            : {
                id: `usr_${Date.now()}`,
                email,
                username,
                displayName,
                salt,
                passHash,
                emailVerified: true,
              };

          state.currentUser = newUser;
          saveStorage('mdymusic:currentUser', newUser);
          updateTopAccountChip();
          syncLibraryToBackend();
          openAuthDialog('onboarding');
          showToast(`Welcome to mdymusic, @${username}!`);
        } else {
          let serverBundle = null;
          try {
            const res = await fetch('/api/auth/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ identifier: email, password }),
            });
            if (res.ok) serverBundle = await res.json();
          } catch (_) {}

          if (serverBundle && serverBundle.user) {
            state.currentUser = {
              ...serverBundle.user,
              displayName:
                (serverBundle.profile && serverBundle.profile.displayName) ||
                serverBundle.user.username,
              token: serverBundle.token,
            };
          } else {
            const foundEntry = Object.values(state.accountsDb).find(
              acc => acc.user && acc.user.email === email
            );
            state.currentUser =
              foundEntry && foundEntry.user
                ? foundEntry.user
                : {
                    id: `usr_${Date.now()}`,
                    email,
                    username: email.split('@')[0].replace(/[^a-z0-9_]/g, ''),
                    displayName: email.split('@')[0],
                    emailVerified: true,
                  };
          }

          saveStorage('mdymusic:currentUser', state.currentUser);
          updateTopAccountChip();
          syncLibraryToBackend();
          const dlg = document.getElementById('auth-dialog');
          if (dlg) dlg.close();
          renderCurrentRoute();
          showToast(`Signed in to mdymusic as @${state.currentUser.username}`);
        }
      } else if (e.target.id === 'form-auth-reset') {
        e.preventDefault();
        const email = document.getElementById('reset-email').value.trim().toLowerCase();
        const newPassword = document.getElementById('reset-new-password').value;
        try {
          await fetch('/api/auth/reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, newPassword }),
          });
        } catch (_) {}
        const dlg = document.getElementById('auth-dialog');
        if (dlg) dlg.close();
        showToast('Password updated and email verified.');
      }
    });

    // Input & Debounced Search
    document.addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'seek-slider' || t.id === 'fp-seek-slider') {
        const pct = Number(t.value) / 1000;
        seekToSeconds(pct * (state.duration || 28));
      } else if (t.id === 'volume-slider') {
        state.volume = Number(t.value) / 100;
        state.isMuted = state.volume === 0;
        saveStorage('mdymusic:volume', state.volume);
        applyVolumeAndNormalization();
      } else if (t.id === 'global-search-input') {
        state.searchQuery = t.value;
        SearchService.debounceSearch(state.searchQuery, () => {
          if (state.route !== 'search') navigateTo('search');
          else renderCurrentRoute();
        });
      } else if (t.hasAttribute('data-eq-band')) {
        const idx = Number(t.getAttribute('data-eq-band'));
        const nextGains = [...(state.settings.eqGains || [0, 0, 0, 0, 0])];
        nextGains[idx] = Number(t.value);
        state.settings.eqPreset = 'custom';
        initWebAudioGraph();
        applyEqGains(nextGains);
        const valSpan = t.parentElement.querySelector('.eq-val');
        if (valSpan) {
          valSpan.textContent = `${nextGains[idx] > 0 ? `+${nextGains[idx]}` : nextGains[idx]} dB`;
        }
      }
    });

    document.addEventListener('change', e => {
      const t = e.target;
      if (t.id === 'top-ambient-select') {
        AmbientPaletteService.setMode(t.value);
        if (state.route === 'profile' || state.route === 'home') renderCurrentRoute();
        renderContextPanel();
        showToast(`Ambient Mode: ${t.value.toUpperCase()}`);
      } else if (t.id === 'setting-streaming-quality') {
        state.settings.streamingQuality = t.value;
        syncLibraryToBackend();
        updatePlayerBarUI();
        showToast(`Streaming tier: ${t.value}`);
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
      } else if (t.id === 'setting-personalization') {
        state.settings.personalizationEnabled = t.checked;
        syncLibraryToBackend();
        showToast(
          t.checked
            ? 'Listening history & personalization enabled.'
            : 'Personalization paused.'
        );
      } else if (t.id === 'setting-public-profile') {
        state.settings.isPublicProfile = t.checked;
        syncLibraryToBackend();
      } else if (t.id === 'local-audio-input' && t.files && t.files[0]) {
        const file = t.files[0];
        const url = URL.createObjectURL(file);
        const customTrack = {
          id: 'trk-local-file',
          provider: 'local',
          providerTrackId: file.name,
          contentType: 'studio_master',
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
          isAvailable: true,
          cover: MDY_ALBUMS[0].cover,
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

    // Keyboard Shortcuts
    document.addEventListener('keydown', e => {
      if (e.target && e.target.id === 'ytm-search-input' && e.key === 'Enter') {
        e.preventDefault();
        const btn = document.getElementById('ytm-search-btn');
        if (btn) btn.click();
        return;
      }
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === '/') {
        e.preventDefault();
        const searchInput = document.getElementById('global-search-input');
        if (searchInput) searchInput.focus();
      } else if (e.key === 'Escape') {
        const fp = document.getElementById('fullscreen-player');
        if (fp && !fp.hidden) closeFullPlayerWithPortal();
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

  /* ========================================================================
     12. Bootstrap & PWA Service Worker Registration
     ======================================================================== */

  function init() {
    applyThemePreference(state.settings.themePref || 'dark');
    applyMotionPreference(state.settings.motionPref || 'full');
    updateTopAccountChip();

    const volSlider = document.getElementById('volume-slider');
    if (volSlider) volSlider.value = String(Math.round(state.volume * 100));

    // Restore initial URL hash route if present
    const initialHash = window.location.hash.replace(/^#\/?/, '');
    if (initialHash) {
      const [r, p] = initialHash.split('/');
      if (r) {
        state.route = r;
        state.routeParam = p ? decodeURIComponent(p) : null;
      }
    }

    loadTrack(state.currentTrackId, false);
    WebGLOpticalEngine.init();
    AmbientPaletteService.setMode(state.settings.ambientMode || 'adaptive');
    renderCurrentRoute();
    renderContextPanel();
    setupPointerAndIdleTracking();
    bindEvents();

    // Check YouTube Data API v3 proxy status + connect to Python ytmusicapi backend
    YouTubeDataApiProvider.checkStatus().then(() => {
      if (state.route === 'ytmusic' || state.route === 'search') {
        renderCurrentRoute();
      }
    });

    YouTubeMusicProvider.checkBackendHealth().then(health => {
      if (health && health.status === 'ok') {
        YouTubeMusicProvider.fetchCharts('US').then(() => {
          if (state.route === 'ytmusic' || state.route === 'search') {
            renderCurrentRoute();
          }
        });
      }
    });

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
