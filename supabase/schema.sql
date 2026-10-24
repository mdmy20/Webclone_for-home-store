-- ==========================================================================
-- AUREON — Next-Generation Music Platform
-- PostgreSQL & Supabase Schema with Row Level Security (RLS)
-- External tracks are keyed by (provider, provider_track_id), NEVER by title.
-- ==========================================================================

create extension if not exists "pgcrypto";

-- 1. profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (char_length(username) between 3 and 32),
  display_name text not null default '',
  avatar_url text not null default '',
  bio text not null default '',
  is_public boolean not null default true,
  share_activity boolean not null default true,
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. user_preferences
create table if not exists public.user_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  favorite_genres text[] not null default '{}',
  favorite_Moods text[] not null default '{}',
  preferred_quality text not null default 'Lossless' check (preferred_quality in ('Auto', 'Standard', 'High', 'Lossless')),
  data_saver boolean not null default false,
  normalize_volume boolean not null default false,
  crossfade_seconds integer not null default 0 check (crossfade_seconds between 0 and 12),
  eq_preset text not null default 'flat',
  eq_gains jsonb not null default '[0,0,0,0,0]'::jsonb,
  theme text not null default 'system' check (theme in ('dark', 'light', 'system')),
  saved_queue jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3. artists (External provider ID + internal UUID)
create table if not exists public.artists (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('aureon_lossless', 'youtube_music')),
  provider_artist_id text not null,
  name text not null,
  role text default '',
  origin text default '',
  avatar_url text default '',
  bio text default '',
  created_at timestamptz not null default now(),
  unique (provider, provider_artist_id)
);

-- 4. albums
create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('aureon_lossless', 'youtube_music')),
  provider_album_id text not null,
  artist_id uuid references public.artists(id) on delete set null,
  title text not null,
  artist_name text not null,
  release_year integer,
  genre text default '',
  cover_url text default '',
  quality_tier text not null default 'Standard',
  source_format text default '',
  sample_rate integer,
  bit_depth integer,
  provenance text default '',
  created_at timestamptz not null default now(),
  unique (provider, provider_album_id)
);

-- 5. tracks (Keyed by provider + provider_track_id, never by title)
create table if not exists public.tracks (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('aureon_lossless', 'youtube_music')),
  provider_track_id text not null,
  album_id uuid references public.albums(id) on delete set null,
  artist_id uuid references public.artists(id) on delete set null,
  title text not null,
  artist_name text not null,
  album_title text default '',
  duration_seconds integer not null default 0,
  cover_url text default '',
  genre text default '',
  moods text[] not null default '{}',
  quality_tier text not null default 'Standard',
  source_format text not null default 'Standard Stream',
  sample_rate integer,
  bit_depth integer,
  youtube_video_id text,
  embeddable boolean not null default true,
  created_at timestamptz not null default now(),
  unique (provider, provider_track_id)
);

-- 6. playlists
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '',
  visibility text not null default 'public' check (visibility in ('public', 'unlisted', 'private')),
  is_collaborative boolean not null default false,
  cover_url text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. playlist_tracks
create table if not exists public.playlist_tracks (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  track_id uuid not null references public.tracks(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null,
  position integer not null default 0,
  added_at timestamptz not null default now(),
  unique (playlist_id, track_id)
);

-- 8. liked_tracks
create table if not exists public.liked_tracks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  track_id uuid not null references public.tracks(id) on delete cascade,
  liked_at timestamptz not null default now(),
  primary key (user_id, track_id)
);

-- 9. listening_history
create table if not exists public.listening_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  track_id uuid not null references public.tracks(id) on delete cascade,
  played_seconds integer not null default 0,
  source_provider text not null,
  played_at timestamptz not null default now()
);

-- 10. followed_artists
create table if not exists public.followed_artists (
  user_id uuid not null references public.profiles(id) on delete cascade,
  artist_id uuid not null references public.artists(id) on delete cascade,
  followed_at timestamptz not null default now(),
  primary key (user_id, artist_id)
);

-- ==========================================================================
-- Row Level Security (RLS) Policies
-- ==========================================================================

alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_tracks enable row level security;
alter table public.liked_tracks enable row level security;
alter table public.listening_history enable row level security;
alter table public.followed_artists enable row level security;

create policy "Public profiles are viewable by everyone"
  on public.profiles for select
  using (is_public = true or auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id);

create policy "Users manage own preferences"
  on public.user_preferences for all
  using (auth.uid() = user_id);

create policy "Playlists viewable if public, unlisted, or owner"
  on public.playlists for select
  using (visibility in ('public', 'unlisted') or auth.uid() = owner_id);

create policy "Users manage own playlists"
  on public.playlists for all
  using (auth.uid() = owner_id);

create policy "Collaborative or owner playlist track insertions"
  on public.playlist_tracks for insert
  with check (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_id
      and (p.owner_id = auth.uid() or p.is_collaborative = true)
    )
  );

create policy "Users manage own liked tracks"
  on public.liked_tracks for all
  using (auth.uid() = user_id);

create policy "Users manage own listening history"
  on public.listening_history for all
  using (auth.uid() = user_id);

create policy "Users manage own followed artists"
  on public.followed_artists for all
  using (auth.uid() = user_id);
