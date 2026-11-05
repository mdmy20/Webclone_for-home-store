-- Media Studio & Workspace Schema (metadata only, files are in temporary storage)

CREATE TABLE IF NOT EXISTS media_studio_jobs (
  id                  TEXT PRIMARY KEY,           -- e.g. job_vcomp_abc123
  category            TEXT NOT NULL,              -- video | audio | image | media_tools | pdf | file_tools
  tool                TEXT NOT NULL,              -- specific tool id
  client_hash         TEXT NOT NULL,
  status              TEXT NOT NULL,              -- queued | uploading | processing | completed | failed | expired | cancelled
  progress            REAL NOT NULL DEFAULT 0,    -- 0..100
  stage_detail        TEXT,
  input_filename      TEXT,
  input_path          TEXT,
  input_size          INTEGER,
  input_mime          TEXT,
  options_json        TEXT,                       -- tool parameters
  output_filename     TEXT,
  output_path         TEXT,
  output_size         INTEGER,
  output_mime         TEXT,
  output_metadata_json TEXT,
  error_message       TEXT,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  finished_at         INTEGER,
  expires_at          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_studio_jobs_status ON media_studio_jobs (status, created_at);
CREATE INDEX IF NOT EXISTS idx_studio_jobs_client ON media_studio_jobs (client_hash, status);
CREATE INDEX IF NOT EXISTS idx_studio_jobs_expires ON media_studio_jobs (expires_at);

CREATE TABLE IF NOT EXISTS workspace_files (
  id                  TEXT PRIMARY KEY,           -- e.g. ws_abc123
  client_hash         TEXT NOT NULL,
  filename            TEXT NOT NULL,
  category            TEXT NOT NULL,              -- video | audio | image | media_tools | pdf | file_tools | download
  source_origin       TEXT NOT NULL,              -- 'upload' | 'download' | 'processed'
  source_job_id       TEXT,
  file_path           TEXT NOT NULL,
  file_size           INTEGER NOT NULL,
  mime_type           TEXT NOT NULL,
  metadata_json       TEXT,                       -- duration, dimensions, codecs, etc.
  created_at          INTEGER NOT NULL,
  expires_at          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workspace_client ON workspace_files (client_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workspace_expires ON workspace_files (expires_at);
