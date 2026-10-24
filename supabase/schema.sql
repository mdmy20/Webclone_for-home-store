-- ==========================================================================
-- mdymusic — PostgreSQL / Supabase Production Schema & Row Level Security
-- Supports:
-- - User Accounts & Profiles (unique username, avatar, bio, public/private)
-- - User Preferences (Ambient Mode profile, theme, motion, audio quality, EQ, queue snapshot)
-- - Multi-Provider Tracks (mdymusic lossless & YouTube / YouTube Music external IDs)
-- - Synchronized Library (Liked Songs, Saved Albums, Followed Artists, History, Playlists)
-- ==========================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL CHECK (char_length(username) >= 3 AND char_length(username) <= 32),
  display_name TEXT NOT NULL,
  avatar_url TEXT DEFAULT '',
  bio TEXT DEFAULT '',
  is_public BOOLEAN NOT NULL DEFAULT true,
  share_activity BOOLEAN NOT NULL DEFAULT true,
  onboarding_completed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. User Preferences (Includes Ambient Mode, Motion & Personalization Consent)
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  ambient_mode TEXT NOT NULL DEFAULT 'adaptive'
    CHECK (ambient_mode IN ('adaptive', 'aurora', 'obsidian', 'prismatic', 'ethereal', 'monochrome', 'artist-signature')),
  theme TEXT NOT NULL DEFAULT 'dark'
    CHECK (theme IN ('dark', 'light', 'system')),
  motion_pref TEXT NOT NULL DEFAULT 'full'
    CHECK (motion_pref IN ('full', 'reduced')),
  personalization_enabled BOOLEAN NOT NULL DEFAULT true,
  favorite_genres TEXT[] NOT NULL DEFAULT '{}',
  favorite_artists TEXT[] NOT NULL DEFAULT '{}',
  preferred_quality TEXT NOT NULL DEFAULT 'Lossless',
  data_saver BOOLEAN NOT NULL DEFAULT false,
  normalize_volume BOOLEAN NOT NULL DEFAULT false,
  crossfade_seconds INTEGER NOT NULL DEFAULT 0 CHECK (crossfade_seconds BETWEEN 0 AND 12),
  eq_preset TEXT NOT NULL DEFAULT 'flat',
  eq_gains NUMERIC[] NOT NULL DEFAULT '{0,0,0,0,0}',
  saved_queue JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Artists
CREATE TABLE IF NOT EXISTS public.artists (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'mdymusic',
  external_artist_id TEXT NOT NULL,
  name TEXT NOT NULL,
  genre TEXT DEFAULT '',
  origin TEXT DEFAULT '',
  bio TEXT DEFAULT '',
  photo_url TEXT DEFAULT '',
  signature_palette JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, external_artist_id)
);

-- 4. Albums
CREATE TABLE IF NOT EXISTS public.albums (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'mdymusic',
  external_album_id TEXT NOT NULL,
  artist_id TEXT REFERENCES public.artists(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  release_year INTEGER,
  cover_url TEXT DEFAULT '',
  badge_label TEXT DEFAULT '',
  editorial_note TEXT DEFAULT '',
  ambient_palette JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, external_album_id)
);

-- 5. Tracks (Keyed by provider + provider_track_id, preserving unavailable status)
CREATE TABLE IF NOT EXISTS public.tracks (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('mdymusic', 'youtube', 'youtube_music', 'local')),
  provider_track_id TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'official_audio'
    CHECK (content_type IN ('studio_master', 'official_audio', 'music_video', 'live_performance', 'remix', 'video')),
  title TEXT NOT NULL,
  artist_name TEXT NOT NULL,
  artist_id TEXT,
  album_title TEXT DEFAULT '',
  album_id TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  cover_url TEXT DEFAULT '',
  codec TEXT DEFAULT '',
  sample_rate INTEGER,
  bit_depth INTEGER,
  is_available BOOLEAN NOT NULL DEFAULT true,
  unavailable_reason TEXT DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_track_id)
);

-- 6. Playlists
CREATE TABLE IF NOT EXISTS public.playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  cover_url TEXT DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'unlisted', 'private')),
  is_collaborative BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Playlist Tracks
CREATE TABLE IF NOT EXISTS public.playlist_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  playlist_id UUID NOT NULL REFERENCES public.playlists(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  added_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  position INTEGER NOT NULL DEFAULT 0,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (playlist_id, track_id)
);

-- 8. Liked Tracks
CREATE TABLE IF NOT EXISTS public.liked_tracks (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  liked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, track_id)
);

-- 9. Listening History
CREATE TABLE IF NOT EXISTS public.listening_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  played_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completedRatio NUMERIC DEFAULT 1.0
);

-- 10. Followed Artists
CREATE TABLE IF NOT EXISTS public.followed_artists (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  artist_id TEXT NOT NULL REFERENCES public.artists(id) ON DELETE CASCADE,
  followed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, artist_id)
);

-- Enable Row Level Security
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlist_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.liked_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listening_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.followed_artists ENABLE ROW LEVEL SECURITY;

-- RLS Policies
CREATE POLICY "Public profiles are viewable by everyone"
  ON public.profiles FOR SELECT
  USING (is_public = true OR auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id);

CREATE POLICY "Users manage own preferences"
  ON public.user_preferences FOR ALL
  USING (auth.uid() = user_id);

CREATE POLICY "Playlists viewable if public/unlisted or owner"
  ON public.playlists FOR SELECT
  USING (visibility IN ('public', 'unlisted') OR auth.uid() = owner_id);

CREATE POLICY "Users manage own playlists"
  ON public.playlists FOR ALL
  USING (auth.uid() = owner_id);

CREATE POLICY "Users manage own liked tracks"
  ON public.liked_tracks FOR ALL
  USING (auth.uid() = user_id);

CREATE POLICY "Users manage own listening history"
  ON public.listening_history FOR ALL
  USING (auth.uid() = user_id);

CREATE POLICY "Users manage own followed artists"
  ON public.followed_artists FOR ALL
  USING (auth.uid() = user_id);
