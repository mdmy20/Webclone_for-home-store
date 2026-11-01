'use strict';

/**
 * Tiksavegram configuration.
 * Loads `.env` / `.env.local` (without overriding real environment variables)
 * and exposes a frozen, validated configuration object.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');

function loadEnvFiles() {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(ROOT_DIR, name);
    if (!fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}

loadEnvFiles();

function int(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) throw new Error(`Invalid integer for ${name}: ${raw}`);
  return n;
}

function bool(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return /^(1|true|yes|on)$/i.test(raw);
}

function str(name, fallback) {
  const raw = process.env[name];
  return raw === undefined || raw === '' ? fallback : raw;
}

function resolvePath(p) {
  return path.isAbsolute(p) ? p : path.join(ROOT_DIR, p);
}

const storagePath = resolvePath(str('STORAGE_PATH', './storage'));

const config = {
  rootDir: ROOT_DIR,
  env: str('NODE_ENV', 'development'),
  host: str('HOST', '0.0.0.0'),
  port: int('PORT', 8080),
  publicBaseUrl: str('PUBLIC_BASE_URL', ''),
  trustProxy: bool('TRUST_PROXY', false),

  databasePath: resolvePath(str('DATABASE_URL', './storage/tiksavegram.db').replace(/^sqlite:(\/\/)?/, '')),
  storagePath,
  jobsDir: path.join(storagePath, 'jobs'),
  thumbsDir: path.join(storagePath, 'thumbs'),

  // Limits
  maxFileSize: int('MAX_FILE_SIZE', 2 * 1024 * 1024 * 1024), // bytes (2 GiB)
  maxDurationSeconds: int('MAX_MEDIA_DURATION', 3 * 60 * 60), // 3 hours
  jobTimeoutMs: int('JOB_TIMEOUT', 30 * 60) * 1000, // seconds -> ms
  analyzeTimeoutMs: int('ANALYZE_TIMEOUT', 45) * 1000,
  fileExpirationMs: int('FILE_EXPIRATION', 60 * 60) * 1000, // seconds -> ms
  metadataCacheTtlMs: int('METADATA_CACHE_TTL', 10 * 60) * 1000,
  mediaRecordTtlMs: int('MEDIA_RECORD_TTL', 6 * 60 * 60) * 1000,
  maxThumbnailBytes: int('MAX_THUMBNAIL_BYTES', 5 * 1024 * 1024),

  // Rate limiting (per client IP, per window)
  rateLimitWindowMs: int('RATE_LIMIT_WINDOW', 60) * 1000,
  rateLimitAnalyze: int('RATE_LIMIT_ANALYZE', 20),
  rateLimitJobs: int('RATE_LIMIT_JOBS', 10),
  rateLimitGeneral: int('RATE_LIMIT_GENERAL', 240),
  maxActiveJobsPerClient: int('MAX_ACTIVE_JOBS_PER_CLIENT', 3),

  // Worker
  workerConcurrency: int('WORKER_CONCURRENCY', 2),
  workerPollMs: int('WORKER_POLL_INTERVAL', 1000),
  heartbeatMs: int('WORKER_HEARTBEAT_INTERVAL', 5000),
  cleanupIntervalMs: int('CLEANUP_INTERVAL', 60) * 1000,

  // External tools (never exposed to clients)
  ytDlpPath: str('YTDLP_PATH', ''),
  pythonPath: str('PYTHON_PATH', ''),
  ffmpegPath: str('FFMPEG_PATH', ''),
  ffprobePath: str('FFPROBE_PATH', ''),
  ytDlpJsRuntime: str('YTDLP_JS_RUNTIME', 'node'),

  // TikTok Account Media Pack (tt-dlp)
  tiktokAccountEngine: str('TIKTOK_ACCOUNT_ENGINE', 'tt-dlp'),
  tiktokAccountTimeoutSec: int('TIKTOK_ACCOUNT_TIMEOUT', 7200),
  tiktokAccountTimeoutMs: int('TIKTOK_ACCOUNT_TIMEOUT', 7200) * 1000,
  tiktokAccountMaxPosts: int('TIKTOK_ACCOUNT_MAX_POSTS', 10000),
  tiktokAccountStorageDir: resolvePath(str('TIKTOK_ACCOUNT_STORAGE', './storage/account-packs')),

  // Security
  // Only for automated tests that serve fixtures from 127.0.0.1. NEVER enable in production.
  allowPrivateNetworkForTests: bool('TSG_TEST_ALLOW_PRIVATE_NETWORK', false),

  logLevel: str('LOG_LEVEL', 'info'),
};

if (config.allowPrivateNetworkForTests && config.env === 'production') {
  throw new Error('TSG_TEST_ALLOW_PRIVATE_NETWORK must never be enabled in production.');
}

for (const dir of [
  config.storagePath,
  config.jobsDir,
  config.thumbsDir,
  config.tiktokAccountStorageDir,
  path.dirname(config.databasePath),
]) {
  fs.mkdirSync(dir, { recursive: true });
}

module.exports = Object.freeze(config);
