-- Tiksavegram initial schema (metadata only — media files are never stored in the database)

CREATE TABLE IF NOT EXISTS media_metadata (
  id               TEXT PRIMARY KEY,           -- temporary media id returned to clients
  url_hash         TEXT NOT NULL,              -- sha256 of normalized URL (cache key)
  normalized_url   TEXT NOT NULL,              -- server-side only, never returned to clients
  source           TEXT NOT NULL,              -- adapter id (youtube, tiktok, ..., other)
  extractor        TEXT,
  title            TEXT,
  author           TEXT,
  thumbnail_url    TEXT,                       -- upstream thumbnail URL (served via proxy)
  duration         INTEGER,
  media_type       TEXT NOT NULL,              -- video | audio
  plan_json        TEXT NOT NULL,              -- normalized format plan (qualities x containers)
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_url_hash ON media_metadata (url_hash, expires_at);
CREATE INDEX IF NOT EXISTS idx_media_expires ON media_metadata (expires_at);

CREATE TABLE IF NOT EXISTS download_jobs (
  id               TEXT PRIMARY KEY,
  media_id         TEXT NOT NULL,
  client_hash      TEXT NOT NULL,              -- hashed client identifier (abuse prevention)
  source           TEXT NOT NULL,
  normalized_url   TEXT NOT NULL,
  title            TEXT,
  requested_quality TEXT NOT NULL,             -- 'auto' or tier height as text
  resolved_quality INTEGER,                    -- concrete tier height (null for audio)
  container        TEXT NOT NULL,              -- mp4 | webm | mp3
  selector_json    TEXT NOT NULL,              -- worker processing instructions
  status           TEXT NOT NULL,              -- QUEUED ANALYZING DOWNLOADING PROCESSING MERGING FINALIZING READY FAILED EXPIRED CANCELLED
  stage_detail     TEXT,
  progress         REAL,                       -- 0..100 when measurable, NULL when indeterminate
  bytes_downloaded INTEGER,
  bytes_total      INTEGER,
  error_code       TEXT,
  error_message    TEXT,
  worker_id        TEXT,
  attempts         INTEGER NOT NULL DEFAULT 0,
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  output_path      TEXT,                       -- server-side only
  output_filename  TEXT,
  output_size      INTEGER,
  output_width     INTEGER,
  output_height    INTEGER,
  output_mime      TEXT,
  download_token   TEXT UNIQUE,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  started_at       INTEGER,
  heartbeat_at     INTEGER,
  finished_at      INTEGER,
  expires_at       INTEGER,
  FOREIGN KEY (media_id) REFERENCES media_metadata(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_jobs_status_created ON download_jobs (status, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_client_status ON download_jobs (client_hash, status);
CREATE INDEX IF NOT EXISTS idx_jobs_expires ON download_jobs (expires_at);
