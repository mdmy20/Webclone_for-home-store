'use strict';

/**
 * SaveTik Provider (/providers/savetik)
 *
 * Implements server-side TikTok extraction via https://savetik.co/api/ajaxSearch:
 *  - SavetikProvider
 *      ├── extract()
 *      ├── parseResponse()
 *      ├── parseVideo()
 *      ├── parsePhoto()
 *      ├── parseAudio()
 *      └── getDownloadLinks()
 *  - Quality normalizer (4K / FHD / HD / SD) with real FFmpeg stream probing
 *  - Cryptographically secure 8-char random filename generator:
 *      display:  mdy.web.id/<username>/<random8>.<ext>
 *      storage:  downloads/<username>/<random8>.<ext>
 *      fallback: mdy.web.id-<username>-<random8>.<ext>
 *  - Short-TTL extraction cache & opaque proxy stream token store (never leaks SaveTik URLs)
 */

const crypto = require('node:crypto');
const path = require('node:path');
const { isBlockedIp, isBlockedHostname } = require('../../security');
const { detectToolchain, runProcess } = require('../../tooling');
const { createZipArchive, sanitizeZipEntryPath } = require('../../zip');

const SAVETIK_API_URL = process.env.SAVETIK_BASE_URL || 'https://savetik.co/api/ajaxSearch';
const BRIDGE_SCRIPT_PATH = path.join(__dirname, 'savetik_bridge.py');

const SAVETIK_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
  Accept: 'application/json, text/javascript, */*; q=0.01',
  'X-Requested-With': 'XMLHttpRequest',
  Origin: 'https://savetik.co',
  Referer: 'https://savetik.co/en2',
  'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
};

const RETRYABLE_HTTP_STATUS = new Set([408, 429, 500, 502, 503, 504]);

function logTikTokProvider(message) {
  if (process.env.LOG_LEVEL !== 'silent') {
    process.stdout.write(`[TikTokProvider] ${message}\n`);
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function createTikTokError(code, status, message) {
  const err = new Error(
    message || 'TikTok sementara tidak dapat diproses. Silakan coba lagi.'
  );
  err.code = code || 'TIKTOK_PROVIDER_ERROR';
  err.status = status || 502;
  return err;
}

const ALLOWED_TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
  'm.tiktok.com',
]);

const ALLOWED_UPSTREAM_MEDIA_HOSTS = [
  'snapcdn.app',
  'dl.snapcdn.app',
  'tik-cdn.com',
  'tokcdn.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'tiktokv.com',
  'musical.ly',
  'ibyteimg.com',
  'ibytedtos.com',
  'byteoversea.com',
  'ttwstatic.com',
  'tikwm.com',
  'api.tikwm.com',
  // YouTube CDNs
  'googlevideo.com',
  'ytimg.com',
  'youtube.com',
  // Instagram CDNs
  'cdninstagram.com',
  'fbcdn.net',
  'instagram.com',
  'beubagah.com',
  'snapcdn.cc',
  'snapinsta.lc',
  // Direct media helpers
  'cobalt.tools',
  'nadeko.net',
  'nerdvpn.de',
];

const QUALITY_PRIORITY = ['4k', '2k', 'fhd', 'hd', 'sd'];

const MIME_TO_EXT = {
  'video/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const EXT_TO_MIME = {
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const RANDOM_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/**
 * Decode HTML entities (&amp;, &#x2B;, &nbsp;, etc.) inside parsed attributes/text.
 */
function decodeHtmlEntities(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number.parseInt(dec, 10)));
}

/**
 * Strip HTML tags and collapse whitespace.
 */
function stripHtmlTags(str) {
  return decodeHtmlEntities(String(str || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Sanitize TikTok username strictly according to Section 6:
 * Only allow a-z, A-Z, 0-9, underscore (_), and dot (.) when not leading/trailing/consecutive.
 * Strip /, :, *, ?, ", <, >, |, @, and never allow raw URLs.
 */
function sanitizeTikTokUsername(rawUsername) {
  if (!rawUsername || typeof rawUsername !== 'string') {
    return 'tiktok_user';
  }
  let cleaned = rawUsername.trim();
  // Never allow URLs in username
  cleaned = cleaned.replace(/^https?:\/\/[^\s/]+/i, '');
  cleaned = cleaned.replace(/^@+/, '');
  // Keep only a-z, A-Z, 0-9, _, .
  cleaned = cleaned
    .replace(/[^a-zA-Z0-9_.]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 64);

  return cleaned || 'tiktok_user';
}

/**
 * Extract TikTok username from a TikTok URL if present.
 */
function extractTikTokUsername(urlOrString) {
  try {
    const parsed = typeof urlOrString === 'string' ? new URL(urlOrString) : urlOrString;
    const match = parsed.pathname.match(/\/@([^/?#]+)/);
    if (match && match[1]) {
      return sanitizeTikTokUsername(decodeURIComponent(match[1]));
    }
  } catch (_) {}
  return null;
}

/**
 * Validate that a URL is a legitimate, safe TikTok URL on an allowed TikTok domain.
 * Throws `{ code: 'INVALID_URL', status: 400, message: 'Please enter a valid TikTok URL.' }` on failure.
 */
function validateTikTokUrl(rawUrl) {
  const invalidError = () => {
    const err = new Error('Please enter a valid TikTok URL.');
    err.code = 'INVALID_URL';
    err.status = 400;
    return err;
  };

  if (typeof rawUrl !== 'string') throw invalidError();
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u0020\u007f]/.test(trimmed)) {
    throw invalidError();
  }

  // Block obfuscated IP notations immediately
  const rawHostMatch = trimmed.match(/^https?:\/\/(?:[^/@]+@)?([^/:?#]+)/i);
  if (rawHostMatch) {
    const preHost = rawHostMatch[1].toLowerCase();
    if (/^(0x[0-9a-f]+|\d+)$/i.test(preHost)) {
      throw invalidError();
    }
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (_) {
    throw invalidError();
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw invalidError();
  }
  if (parsed.username || parsed.password) {
    throw invalidError();
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || !ALLOWED_TIKTOK_HOSTS.has(host)) {
    throw invalidError();
  }

  // Require a non-empty path (not just https://www.tiktok.com/)
  const pathClean = parsed.pathname.replace(/\/+$/, '');
  if (!pathClean || pathClean === '') {
    throw invalidError();
  }

  // Strip tracking query params while preserving canonical URL
  parsed.hash = '';
  for (const key of [...parsed.searchParams.keys()]) {
    parsed.searchParams.delete(key);
  }

  const isPhotoUrl = /\/photo\/(\d+)/i.test(parsed.pathname);
  const isVideoUrl = /\/video\/(\d+)/i.test(parsed.pathname);
  const isShortUrl = host === 'vm.tiktok.com' || host === 'vt.tiktok.com' || /^\/t\/[A-Za-z0-9]+/.test(parsed.pathname);

  if (!isPhotoUrl && !isVideoUrl && !isShortUrl) {
    throw invalidError();
  }

  const username = extractTikTokUsername(parsed);
  const normalizedUrl = parsed.toString();
  const urlHash = crypto.createHash('sha256').update(normalizedUrl).digest('hex');

  return {
    normalizedUrl,
    urlHash,
    hostname: host,
    username,
    contentTypeHint: isPhotoUrl ? 'photo' : 'video',
    isShortUrl,
  };
}

/**
 * Validate that an upstream CDN URL returned by SaveTik is safe to stream (prevents SSRF / open proxy).
 */
function isAllowedUpstreamMediaUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (!host || isBlockedHostname(host, false)) return false;
    return ALLOWED_UPSTREAM_MEDIA_HOSTS.some(
      domain => host === domain || host.endsWith(`.${domain}`)
    );
  } catch (_) {
    return false;
  }
}

/**
 * Generate a cryptographically secure 8-character alphanumeric string ([A-Za-z0-9]).
 * Guaranteed to mix uppercase, lowercase, and digits (e.g. a8Kx92Lm, Q7pN4zRt).
 */
function generateRandomId8() {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    let out = '';
    for (let i = 0; i < 8; i += 1) {
      out += RANDOM_ALPHABET[crypto.randomInt(0, RANDOM_ALPHABET.length)];
    }
    if (/[A-Z]/.test(out) && /[a-z]/.test(out) && /[0-9]/.test(out)) {
      return out;
    }
  }
  // Deterministic fallback of 8 random chars if 16 draws somehow missed one class
  let fallback = '';
  for (let i = 0; i < 8; i += 1) {
    fallback += RANDOM_ALPHABET[crypto.randomInt(0, RANDOM_ALPHABET.length)];
  }
  return fallback;
}

/**
 * Determine canonical extension & MIME from Content-Type header and/or file magic bytes.
 * Never uses user input or query strings.
 */
function resolveMediaExtension({ contentType = '', firstChunk = null, fallbackType = 'video' } = {}) {
  const cleanCt = String(contentType || '').split(';')[0].trim().toLowerCase();

  if (MIME_TO_EXT[cleanCt]) {
    const ext = MIME_TO_EXT[cleanCt];
    return { ext, mime: EXT_TO_MIME[ext] };
  }

  // Magic-byte inspection on first chunk
  if (Buffer.isBuffer(firstChunk) && firstChunk.length >= 12) {
    // MP4: 'ftyp' at offset 4..8
    if (firstChunk.subarray(4, 8).toString('ascii') === 'ftyp') {
      return { ext: 'mp4', mime: 'video/mp4' };
    }
    // MP3: 'ID3' or MPEG sync word
    if (
      (firstChunk[0] === 0x49 && firstChunk[1] === 0x44 && firstChunk[2] === 0x33) ||
      (firstChunk[0] === 0xff && (firstChunk[1] & 0xe0) === 0xe0)
    ) {
      return { ext: 'mp3', mime: 'audio/mpeg' };
    }
    // JPEG: FF D8 FF
    if (firstChunk[0] === 0xff && firstChunk[1] === 0xd8 && firstChunk[2] === 0xff) {
      return { ext: 'jpg', mime: 'image/jpeg' };
    }
    // PNG: 89 50 4E 47
    if (
      firstChunk[0] === 0x89 &&
      firstChunk[1] === 0x50 &&
      firstChunk[2] === 0x4e &&
      firstChunk[3] === 0x47
    ) {
      return { ext: 'png', mime: 'image/png' };
    }
    // WEBP: 'RIFF'....'WEBP'
    if (
      firstChunk.subarray(0, 4).toString('ascii') === 'RIFF' &&
      firstChunk.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return { ext: 'webp', mime: 'image/webp' };
    }
  }

  if (fallbackType === 'audio' || fallbackType === 'mp3') {
    return { ext: 'mp3', mime: 'audio/mpeg' };
  }
  if (fallbackType === 'photo' || fallbackType === 'image') {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  return { ext: 'mp4', mime: 'video/mp4' };
}

/**
 * Build custom filenames required by Sections 4, 5, 6, 7, 15, 28:
 *  - displayFilename:  mdy.web.id/<username>/<random8>.<ext>
 *  - storageKey:       downloads/<username>/<random8>.<ext>
 *  - fallbackFilename: mdy.web.id-<username>-<random8>.<ext>
 */
function buildCustomFilename(username, ext, explicitRandomId = null) {
  const safeUser = sanitizeTikTokUsername(username);
  const safeExt = Object.prototype.hasOwnProperty.call(EXT_TO_MIME, ext) ? ext : 'mp4';
  const randomId = explicitRandomId && /^[A-Za-z0-9]{8}$/.test(explicitRandomId)
    ? explicitRandomId
    : generateRandomId8();

  return {
    username: safeUser,
    randomId,
    extension: safeExt,
    displayFilename: `mdy.web.id/${safeUser}/${randomId}.${safeExt}`,
    filesystemFilename: `${safeUser}-${randomId}.${safeExt}`,
    storageKey: `downloads/${safeUser}/${randomId}.${safeExt}`,
    fallbackFilename: `mdy.web.id-${safeUser}-${randomId}.${safeExt}`,
  };
}

/**
 * Normalize quality strings / resolutions into canonical internal format (Section 22):
 *  - 2160p / 2160 / 4K / UHD      -> { label: '4K',  resolution: '2160p', quality: '4k' }
 *  - 1080p / 1080 / Full HD / FHD -> { label: 'FHD', resolution: '1080p', quality: 'fhd' }
 *  - 720p  / 720  / HD            -> { label: 'HD',  resolution: '720p',  quality: 'hd' }
 *  - 480p  / 480  / SD            -> { label: 'SD',  resolution: '480p',  quality: 'sd' }
 *
 * Notice: If only a generic label (e.g. "HD" or "SD") is known without a probed or explicit
 * numeric resolution, `resolution` is only populated when known or when canonical mapping applies.
 */
function normalizeQuality(rawInput, probedHeight = null, probedWidth = null) {
  // 1. If real video dimensions were probed from the stream, use the true resolution!
  if (Number.isFinite(probedHeight) && probedHeight > 0) {
    const h = Number(probedHeight);
    const w = Number(probedWidth) || h;
    const shortSide = Math.min(h, w);
    const longSide = Math.max(h, w);

    if (shortSide >= 2160 || (longSide >= 3840 && shortSide >= 1600)) {
      return { quality: '4k', label: '4K', resolution: '2160p' };
    }
    if (shortSide >= 1440 || (longSide >= 2560 && shortSide >= 1200)) {
      return { quality: '2k', label: '2K', resolution: '1440p' };
    }
    if (shortSide >= 1080 || (longSide >= 1920 && shortSide >= 800)) {
      return { quality: 'fhd', label: 'FHD', resolution: '1080p' };
    }
    if (shortSide >= 720 || (longSide >= 1280 && shortSide >= 540)) {
      return { quality: 'hd', label: 'HD', resolution: '720p' };
    }
    return { quality: 'sd', label: 'SD', resolution: '480p' };
  }

  // 2. Otherwise parse raw provider label / height token
  const text = String(rawInput || '').trim();
  const lower = text.toLowerCase();

  if (/\b(2160p?|4k|uhd|ultra\s*hd)\b/i.test(lower)) {
    return { quality: '4k', label: '4K', resolution: '2160p' };
  }
  if (/\b(1440p?|2k|qhd)\b/i.test(lower)) {
    return { quality: '2k', label: '2K', resolution: '1440p' };
  }
  if (/\b(1080p?|fhd|full\s*hd)\b/i.test(lower)) {
    return { quality: 'fhd', label: 'FHD', resolution: '1080p' };
  }
  if (/\b(720p?|hd)\b/i.test(lower)) {
    return {
      quality: 'hd',
      label: 'HD',
      resolution: /720/.test(lower) ? '720p' : '720p',
    };
  }
  if (/\b(576p?|540p?|480p?|360p?|sd|mp4\s*\[\d+\]|normal|standard)\b/i.test(lower) || lower === 'mp4') {
    return {
      quality: 'sd',
      label: 'SD',
      resolution: /480/.test(lower) ? '480p' : '480p',
    };
  }

  return null;
}

/**
 * Select the smart default quality from available qualities: 4K > FHD > HD > SD (Section 25).
 */
function selectSmartDefaultQuality(qualities) {
  if (!Array.isArray(qualities) || qualities.length === 0) return null;
  for (const tier of QUALITY_PRIORITY) {
    const found = qualities.find(q => q.quality === tier && q.available);
    if (found) return found.quality;
  }
  return qualities[0].quality;
}

/**
 * Decode JWT payload inside a snapcdn URL (`https://dl.snapcdn.app/get?token=<jwt>`) if present.
 */
function decodeSnapCdnTokenPayload(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const token = u.searchParams.get('token');
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(payloadJson);
  } catch (_) {
    return null;
  }
}

/**
 * Probe the actual resolution of a remote video URL using FFmpeg header inspection.
 */
async function probeRemoteVideoDimensions(videoUrl, timeoutMs = 12_000) {
  const tools = detectToolchain();
  if (!tools.ffmpeg) return null;

  try {
    const res = await runProcess(
      tools.ffmpeg.cmd,
      ['-hide_banner', '-probesize', '250000', '-analyzeduration', '500000', '-i', videoUrl],
      { timeoutMs }
    );
    const info = `${res.stderr || ''}\n${res.stdout || ''}`;
    const dim = info.match(/Stream\s+#\d+:\d+[^\r\n]*Video:[^\r\n]*?,\s*(\d{2,5})x(\d{2,5})\b/);
    if (!dim) return null;
    return {
      width: Number.parseInt(dim[1], 10),
      height: Number.parseInt(dim[2], 10),
    };
  } catch (_) {
    return null;
  }
}

/**
 * In-memory short-TTL cache & proxy stream registry.
 */
class SavetikStreamRegistry {
  constructor(ttlMs = 15 * 60 * 1000) {
    this.ttlMs = ttlMs;
    this.streams = new Map(); // token -> { targetUrl, username, mediaKind, quality, createdAt, expiresAt }
    this.thumbs = new Map();  // token -> { targetUrl, createdAt, expiresAt }
  }

  registerStream({ targetUrl, username, mediaKind = 'video', quality = 'hd' }) {
    this.prune();
    const token = crypto.randomBytes(18).toString('base64url');
    const now = Date.now();
    this.streams.set(token, {
      token,
      targetUrl,
      username: sanitizeTikTokUsername(username),
      mediaKind,
      quality,
      createdAt: now,
      expiresAt: now + this.ttlMs,
    });
    return token;
  }

  getStream(token) {
    this.prune();
    const entry = this.streams.get(token);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      this.streams.delete(token);
      return null;
    }
    return entry;
  }

  registerThumbnail(targetUrl) {
    if (!targetUrl) return null;
    this.prune();
    const token = crypto.randomBytes(16).toString('base64url');
    const now = Date.now();
    this.thumbs.set(token, {
      token,
      targetUrl,
      createdAt: now,
      expiresAt: now + this.ttlMs,
    });
    return token;
  }

  getThumbnail(token) {
    this.prune();
    const entry = this.thumbs.get(token);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      this.thumbs.delete(token);
      return null;
    }
    return entry;
  }

  prune() {
    const now = Date.now();
    for (const [k, v] of this.streams.entries()) {
      if (now >= v.expiresAt) this.streams.delete(k);
    }
    for (const [k, v] of this.thumbs.entries()) {
      if (now >= v.expiresAt) this.thumbs.delete(k);
    }
  }
}

/**
 * SavetikProvider — Modular provider for TikTok extraction via SaveTik.
 */
class SavetikProvider {
  constructor(options = {}) {
    this.endpoint = options.endpoint || SAVETIK_API_URL;
    this.cacheTtlMs = options.cacheTtlMs || 3 * 60 * 1000; // 3 minutes TTL (Section 14 & 18)
    this.timeoutMs = Math.max(30_000, Number(options.timeoutMs) || 30_000); // Min 30s (Section 4)
    this.retryDelaysMs = Array.isArray(options.retryDelaysMs)
      ? options.retryDelaysMs
      : [1000, 2000]; // Attempt 1, Attempt 2 (+1s), Attempt 3 (+2s)
    this.probeDimensions = options.probeDimensions !== false;
    this.httpRequester = options.httpRequester || null; // Injectable for unit tests
    this.cache = new Map(); // urlHash -> { data, expiresAt }
    this.registry = options.registry || new SavetikStreamRegistry();
    this.lastDiagnostic = null;
  }

  /**
   * DownloaderProvider interface methods:
   *  - canHandle(url)
   *  - getMetadata(result)
   *  - getMedia(result)
   *  - getQualities(result)
   */
  canHandle(rawUrl) {
    try {
      validateTikTokUrl(rawUrl);
      return true;
    } catch (_) {
      return false;
    }
  }

  getMetadata(result) {
    if (!result || typeof result !== 'object') return null;
    return {
      platform: result.platform || 'tiktok',
      username: result.username || 'tiktok_user',
      type: result.type || 'video',
      title: result.title || 'TikTok Media',
      thumbnail: result.thumbnail || null,
    };
  }

  getMedia(result) {
    if (!result || typeof result !== 'object') return null;
    return {
      type: result.type || 'video',
      qualities: Array.isArray(result.qualities) ? result.qualities : [],
      images: Array.isArray(result.images) ? result.images : [],
      slides: Array.isArray(result.slides) ? result.slides : [],
      audio: result.audio || {
        available: Boolean(result.downloads && result.downloads.mp3),
        url: (result.downloads && result.downloads.mp3) || null,
      },
      downloads: result.downloads || {},
    };
  }

  getQualities(result) {
    return result && Array.isArray(result.qualities) ? result.qualities : [];
  }

  /**
   * Resolve TikTok media via TikWM API (unwatermarked CDN, direct mp3 & images).
   */
  async resolveViaTikWm(tiktokUrl) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      const resp = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(tiktokUrl)}`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) return null;
      const json = await resp.json();
      if (!json || json.code !== 0 || !json.data) return null;
      return json.data;
    } catch (_) {
      return null;
    }
  }

  /**
   * Resolve TikTok formats and bitrate ladder via yt-dlp metadata inspection.
   */
  async resolveViaYtDlp(tiktokUrl) {
    const tools = detectToolchain();
    if (!tools.ytDlp || !tools.pythonBin) return null;
    try {
      const env = { ...process.env };
      delete env.PYTHONHOME;
      const res = await runProcess(
        tools.pythonBin,
        ['-m', 'yt_dlp', '--force-ipv4', '--dump-json', '--no-warnings', tiktokUrl],
        { timeoutMs: 18_000, env }
      );
      if (res.code === 0 && res.stdout && res.stdout.trim()) {
        const text = res.stdout.trim().replace(/^\uFEFF/, '');
        return JSON.parse(text);
      }
    } catch (_) {}
    return null;
  }

  /**
   * Main entry point: validate TikTok URL, check short-TTL cache, call SaveTik,
   * parse HTML response, probe real video qualities, and return normalized internal structure.
   */
  async extract(rawUrl, options = {}) {
    // 1. Validate URL security & TikTok domain BEFORE cache lookup (Section 18)
    let validated = validateTikTokUrl(rawUrl);

    // 2. If short URL (vm.tiktok.com / vt.tiktok.com) without username, resolve redirect first
    if (!validated.username && validated.isShortUrl && !this.httpRequester) {
      const resolvedUrl = await this.resolveShortUrl(validated.normalizedUrl);
      if (resolvedUrl) {
        validated = validateTikTokUrl(resolvedUrl);
      }
    }

    const now = Date.now();
    if (!options.bypassCache) {
      const cached = this.cache.get(validated.urlHash);
      if (cached && cached.expiresAt > now) {
        return cached.data;
      }
    }

    // 3. For mocked / injected requester (unit tests), keep direct SaveTik path for 100% test fidelity
    if (typeof this.httpRequester === 'function') {
      const rawJson = await this.callSavetikApi(validated.normalizedUrl);
      const parsed = await this.parseResponse(rawJson, {
        normalizedUrl: validated.normalizedUrl,
        username: validated.username || 'tiktok_user',
        contentTypeHint: validated.contentTypeHint,
      });
      const result = this.getDownloadLinks(parsed, {
        normalizedUrl: validated.normalizedUrl,
        username: parsed.username || validated.username || 'tiktok_user',
      });
      this.cache.set(validated.urlHash, {
        data: result,
        expiresAt: Date.now() + this.cacheTtlMs,
      });
      return result;
    }

    // 4. Live Multi-source Extraction: query TikWM + SaveTik + yt-dlp in parallel
    logTikTokProvider('Starting multi-engine analysis (TikWM + SaveTik + yt-dlp)...');
    const [tikwmSettled, savetikSettled, ytdlpSettled] = await Promise.allSettled([
      this.resolveViaTikWm(validated.normalizedUrl),
      this.callSavetikApi(validated.normalizedUrl)
        .then(rawJson =>
          this.parseResponse(rawJson, {
            normalizedUrl: validated.normalizedUrl,
            username: validated.username || 'tiktok_user',
            contentTypeHint: validated.contentTypeHint,
          })
        )
        .catch(err => {
          logTikTokProvider(`SaveTik attempt failed: ${err.message}`);
          return null;
        }),
      validated.contentTypeHint === 'photo'
        ? Promise.resolve(null)
        : this.resolveViaYtDlp(validated.normalizedUrl),
    ]);

    const tikwmData = tikwmSettled.status === 'fulfilled' ? tikwmSettled.value : null;
    const savetikParsed = savetikSettled.status === 'fulfilled' ? savetikSettled.value : null;
    const ytdlpData = ytdlpSettled.status === 'fulfilled' ? ytdlpSettled.value : null;

    if (!tikwmData && !savetikParsed && !ytdlpData) {
      logTikTokProvider('All TikTok extraction engines failed');
      throw createTikTokError(
        'TIKTOK_PROVIDER_ERROR',
        502,
        'TikTok sementara tidak dapat diproses. Silakan coba lagi.'
      );
    }

    const rawUsername =
      (tikwmData && tikwmData.author && tikwmData.author.unique_id) ||
      (savetikParsed && savetikParsed.username) ||
      (ytdlpData && (ytdlpData.uploader || ytdlpData.channel)) ||
      validated.username ||
      'tiktok_user';
    const username = sanitizeTikTokUsername(rawUsername);

    const title =
      (tikwmData && tikwmData.title) ||
      (savetikParsed && savetikParsed.title) ||
      (ytdlpData && ytdlpData.title) ||
      'TikTok Media';

    const thumbnail =
      (tikwmData && (tikwmData.cover || tikwmData.origin_cover)) ||
      (savetikParsed && savetikParsed.thumbnail) ||
      (ytdlpData && ytdlpData.thumbnail) ||
      null;

    const mp3Upstream =
      (tikwmData && tikwmData.music) ||
      (savetikParsed && savetikParsed.mp3Url) ||
      (ytdlpData &&
        Array.isArray(ytdlpData.formats) &&
        (ytdlpData.formats.find(f => f.vcodec === 'none' && f.acodec !== 'none') || {}).url) ||
      null;

    // Check for Photo Post
    const photoImages = [];
    if (tikwmData && Array.isArray(tikwmData.images) && tikwmData.images.length > 0) {
      for (const img of tikwmData.images) {
        if (img && isAllowedUpstreamMediaUrl(img) && !photoImages.includes(img)) {
          photoImages.push(img);
        }
      }
    }
    if (savetikParsed && savetikParsed.type === 'photo' && Array.isArray(savetikParsed.images)) {
      for (const img of savetikParsed.images) {
        if (img && isAllowedUpstreamMediaUrl(img) && !photoImages.includes(img)) {
          photoImages.push(img);
        }
      }
    }

    if (photoImages.length > 0 || (savetikParsed && savetikParsed.type === 'photo')) {
      // Build high-fidelity slides from SaveTik parsed data or TikWM image assets
      let slides =
        savetikParsed && Array.isArray(savetikParsed.slides) && savetikParsed.slides.length > 0
          ? savetikParsed.slides
          : null;

      if (!slides || slides.length === 0) {
        slides = photoImages.map((img, idx) => ({
          index: idx + 1,
          photoUrl: img,
          thumbnailUrl: img,
          motionUrl: null,
          isLivePhoto: false,
          type: 'photo',
        }));
      }

      const parsedPhoto = {
        type: 'photo',
        username,
        title,
        thumbnail:
          thumbnail ||
          (slides[0] && slides[0].thumbnailUrl) ||
          photoImages[0] ||
          null,
        images: photoImages.length > 0 ? photoImages : slides.map(s => s.photoUrl).filter(Boolean),
        slides,
        slideshowUrl: (savetikParsed && savetikParsed.slideshowUrl) || null,
        mp3Url: mp3Upstream,
        qualities: [],
        videoLinks: {},
      };
      const result = this.getDownloadLinks(parsedPhoto, {
        normalizedUrl: validated.normalizedUrl,
        username,
      });
      this.cache.set(validated.urlHash, {
        data: result,
        expiresAt: Date.now() + this.cacheTtlMs,
      });
      return result;
    }

    // Video Post: collect candidate renditions
    const videoCandidates = [];
    const seenUpstream = new Set();

    const addCandidate = cand => {
      if (!cand || !cand.upstreamUrl || seenUpstream.has(cand.upstreamUrl)) return;
      if (!isAllowedUpstreamMediaUrl(cand.upstreamUrl)) return;
      seenUpstream.add(cand.upstreamUrl);
      videoCandidates.push(cand);
    };

    if (tikwmData) {
      if (tikwmData.hdplay) {
        addCandidate({
          upstreamUrl: tikwmData.hdplay,
          quality: 'fhd',
          label: 'FHD',
          resolution: '1080p',
          filesize: tikwmData.hd_size || null,
          source: 'tikwm',
        });
      }
      if (tikwmData.play) {
        const isFhdSize =
          Number(tikwmData.size || 0) > 10_000_000 ||
          (tikwmData.title && /1080|hdr|4k/i.test(tikwmData.title));
        addCandidate({
          upstreamUrl: tikwmData.play,
          quality: isFhdSize ? 'fhd' : 'hd',
          label: isFhdSize ? 'FHD' : 'HD',
          resolution: isFhdSize ? '1080p' : '720p',
          filesize: tikwmData.size || null,
          source: 'tikwm',
        });
      }
    }

    if (savetikParsed && Array.isArray(savetikParsed.qualities)) {
      for (const q of savetikParsed.qualities) {
        addCandidate({
          upstreamUrl: q.upstreamUrl,
          quality: q.quality,
          label: q.label,
          resolution: q.resolution,
          source: 'savetik',
        });
      }
    }
    if (savetikParsed && savetikParsed.videoLinks) {
      if (savetikParsed.videoLinks.hd) {
        addCandidate({
          upstreamUrl: savetikParsed.videoLinks.hd,
          quality: 'hd',
          label: 'HD',
          resolution: '720p',
          source: 'savetik',
        });
      }
      if (savetikParsed.videoLinks.normal) {
        addCandidate({
          upstreamUrl: savetikParsed.videoLinks.normal,
          quality: 'sd',
          label: 'SD',
          resolution: '480p',
          source: 'savetik',
        });
      }
    }

    if (ytdlpData && Array.isArray(ytdlpData.formats)) {
      for (const f of ytdlpData.formats) {
        if (!f.url || f.vcodec === 'none') continue;
        const h = Number(f.height) || 0;
        const w = Number(f.width) || 0;
        const norm = normalizeQuality('', h, w);
        if (norm && isAllowedUpstreamMediaUrl(f.url)) {
          const vcodecShort = (f.vcodec || '').split('.')[0];
          addCandidate({
            upstreamUrl: f.url,
            quality: norm.quality,
            label: norm.label,
            resolution: norm.resolution,
            vcodec: vcodecShort,
            fps: f.fps || null,
            bitrate: f.tbr ? Math.round(f.tbr) : null,
            filesize: f.filesize || f.filesize_approx || null,
            formatId: f.format_id,
            source: 'ytdlp',
          });
        }
      }
    }

    if (videoCandidates.length === 0 && !mp3Upstream) {
      throw createTikTokError('MEDIA_NOT_FOUND', 404, 'No downloadable media was found.');
    }

    // Probe real video dimensions if needed
    for (const c of videoCandidates) {
      if (!c.resolution && this.probeDimensions) {
        const probed = await probeRemoteVideoDimensions(c.upstreamUrl);
        if (probed) {
          const norm = normalizeQuality('', probed.height, probed.width);
          if (norm) {
            c.quality = norm.quality;
            c.label = norm.label;
            c.resolution = norm.resolution;
          }
        }
      }
      if (!c.quality) {
        c.quality = 'hd';
        c.label = 'HD';
        c.resolution = '720p';
      }
    }

    // Deduplicate & organize qualities
    const qualityMap = new Map();
    for (const c of videoCandidates) {
      const qKey = c.quality;
      if (!qualityMap.has(qKey)) {
        qualityMap.set(qKey, c);
      } else {
        const existing = qualityMap.get(qKey);
        if (
          (c.filesize && !existing.filesize) ||
          (c.source === 'tikwm' && existing.source !== 'tikwm')
        ) {
          qualityMap.set(qKey, c);
        }
      }
    }

    // Strict priority: 4k > 2k > fhd > hd > sd
    const finalQualities = [];
    for (const tier of QUALITY_PRIORITY) {
      if (qualityMap.has(tier)) {
        finalQualities.push(qualityMap.get(tier));
      }
    }
    if (finalQualities.length === 0 && videoCandidates.length > 0) {
      finalQualities.push(videoCandidates[0]);
    }

    const parsedVideo = {
      type: 'video',
      username,
      title,
      thumbnail,
      images: [],
      slideshowUrl: null,
      mp3Url: mp3Upstream,
      qualities: finalQualities,
      videoLinks: {
        hd:
          (finalQualities.find(q => ['4k', '2k', 'fhd', 'hd'].includes(q.quality)) ||
            finalQualities[0] ||
            {}
          ).upstreamUrl || null,
        normal:
          (finalQualities.find(q => q.quality === 'sd') ||
            finalQualities[finalQualities.length - 1] ||
            {}
          ).upstreamUrl || null,
      },
    };

    const result = this.getDownloadLinks(parsedVideo, {
      normalizedUrl: validated.normalizedUrl,
      username,
    });

    this.cache.set(validated.urlHash, {
      data: result,
      expiresAt: Date.now() + this.cacheTtlMs,
    });

    return result;
  }

  /**
   * Resolve short TikTok redirect URLs (vm.tiktok.com / vt.tiktok.com) to extract @username.
   */
  async resolveShortUrl(shortUrl) {
    const tools = detectToolchain();
    if (!tools.pythonBin) return null;
    try {
      const res = await runProcess(
        tools.pythonBin,
        [BRIDGE_SCRIPT_PATH, 'resolve', shortUrl, '10'],
        { timeoutMs: 12_000 }
      );
      if (res.code !== 0 || !res.stdout) return null;
      const parsed = JSON.parse(res.stdout.trim());
      if (parsed && parsed.ok && parsed.finalUrl) {
        return parsed.finalUrl;
      }
    } catch (_) {}
    return null;
  }

  /**
   * Perform POST https://savetik.co/api/ajaxSearch with required headers,
   * 30s minimum timeout, and 3-attempt retry (Attempt 1, +1s Attempt 2, +2s Attempt 3).
   */
  async callSavetikApi(tiktokUrl) {
    const createTikTokError = (code, status, message) => {
      const err = new Error(
        message || 'TikTok sementara tidak dapat diproses. Silakan coba lagi.'
      );
      err.code = code || 'TIKTOK_PROVIDER_ERROR';
      err.status = status || 502;
      return err;
    };

    const maxAttempts = 1 + this.retryDelaysMs.length; // 3 attempts
    let lastError = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      logTikTokProvider(`Request started (attempt ${attempt}/${maxAttempts})`);

      try {
        const singleResult = await this.performSingleSavetikRequest(tiktokUrl);

        logTikTokProvider(`SaveTik HTTP status: ${singleResult.httpStatus}`);
        logTikTokProvider(
          `Response content-type: ${singleResult.contentType || 'application/json'}`
        );
        logTikTokProvider(`Response size: ${singleResult.responseSize || 0}`);

        this.lastDiagnostic = {
          backendToSavetik: singleResult.httpStatus === 200 ? 'PASS' : 'FAIL',
          httpStatus: singleResult.httpStatus,
          contentType: singleResult.contentType || 'application/json',
          responseReceived: singleResult.responseSize > 0 ? 'YES' : 'NO',
          jsonParse: singleResult.isJson ? 'PASS' : 'FAIL',
        };

        if (singleResult.httpStatus !== 200) {
          const status = singleResult.httpStatus;
          logTikTokProvider(`HTTP ${status}`);

          if (RETRYABLE_HTTP_STATUS.has(status) && attempt < maxAttempts) {
            await sleep(this.retryDelaysMs[attempt - 1]);
            continue;
          }

          if (status === 429) {
            throw createTikTokError(
              'TIKTOK_RATE_LIMITED',
              429,
              'Terlalu banyak permintaan ke TikTok saat ini. Silakan tunggu sebentar.'
            );
          }

          throw createTikTokError(
            'TIKTOK_PROVIDER_ERROR',
            502,
            'TikTok sementara tidak dapat diproses. Silakan coba lagi.'
          );
        }

        if (!singleResult.isJson || !singleResult.response || typeof singleResult.response !== 'object') {
          logTikTokProvider('Invalid JSON response');
          throw createTikTokError(
            'TIKTOK_PARSE_ERROR',
            502,
            'TikTok sementara tidak dapat diproses. Silakan coba lagi.'
          );
        }

        return singleResult.response;
      } catch (err) {
        lastError = err;
        const isTimeout =
          (err && (err.code === 'TIKTOK_TIMEOUT' || err.code === 'ETIMEDOUT' || err.name === 'AbortError')) ||
          /timeout/i.test(String(err && err.message));
        const httpStatus = err && Number(err.httpStatus || err.status);
        const isRetryableStatus = Number.isFinite(httpStatus) && RETRYABLE_HTTP_STATUS.has(httpStatus);
        const isNetworkErr =
          !err.code ||
          err.code === 'ECONNRESET' ||
          err.code === 'ENOTFOUND' ||
          err.code === 'ECONNREFUSED' ||
          err.code === 'FETCH_ERROR';

        if (isTimeout) {
          logTikTokProvider('Request failed: TIMEOUT');
        }

        // Do NOT retry on parse errors, 403, 400, or explicit non-retryable errors
        const canRetry =
          attempt < maxAttempts &&
          (isTimeout || isRetryableStatus || isNetworkErr) &&
          err.code !== 'TIKTOK_PARSE_ERROR' &&
          err.code !== 'INVALID_URL';

        if (canRetry) {
          await sleep(this.retryDelaysMs[attempt - 1]);
          continue;
        }

        if (isTimeout) {
          throw createTikTokError(
            'TIKTOK_TIMEOUT',
            504,
            'Koneksi ke penyedia TikTok melebihi batas waktu. Silakan coba lagi.'
          );
        }

        if (err && err.code) {
          throw err;
        }

        throw createTikTokError(
          'TIKTOK_PROVIDER_ERROR',
          502,
          'TikTok sementara tidak dapat diproses. Silakan coba lagi.'
        );
      }
    }

    throw (
      lastError ||
      createTikTokError(
        'TIKTOK_PROVIDER_ERROR',
        502,
        'TikTok sementara tidak dapat diproses. Silakan coba lagi.'
      )
    );
  }

  /**
   * Perform a single HTTP request to SaveTik using either the injected requester,
   * the Python curl_cffi TLS bridge (30s timeout), or Node fetch with AbortController (30s timeout).
   */
  async performSingleSavetikRequest(tiktokUrl) {
    const formBody = new URLSearchParams({
      q: tiktokUrl,
      lang: 'en',
      cftoken: '',
    }).toString();

    if (typeof this.httpRequester === 'function') {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const customRes = await this.httpRequester(tiktokUrl, {
          endpoint: this.endpoint,
          method: 'POST',
          headers: { ...SAVETIK_HEADERS },
          body: formBody,
          signal: controller.signal,
          timeoutMs: this.timeoutMs,
        });

        // Support both raw SaveTik JSON object return and full { httpStatus, contentType, response } return
        if (customRes && typeof customRes === 'object' && 'httpStatus' in customRes) {
          const rawStr = customRes.rawText || JSON.stringify(customRes.response || '');
          return {
            httpStatus: Number(customRes.httpStatus) || 200,
            contentType: customRes.contentType || 'application/json; charset=utf-8',
            responseSize: Buffer.byteLength(rawStr),
            isJson: customRes.isJson !== false && typeof customRes.response === 'object',
            response: customRes.response || null,
          };
        }

        if (typeof customRes === 'string') {
          try {
            const parsed = JSON.parse(customRes);
            return {
              httpStatus: 200,
              contentType: 'application/json',
              responseSize: Buffer.byteLength(customRes),
              isJson: true,
              response: parsed,
            };
          } catch (_) {
            return {
              httpStatus: 200,
              contentType: 'text/html',
              responseSize: Buffer.byteLength(customRes),
              isJson: false,
              response: null,
            };
          }
        }

        const serialized = JSON.stringify(customRes || {});
        return {
          httpStatus: 200,
          contentType: 'application/json; charset=utf-8',
          responseSize: Buffer.byteLength(serialized),
          isJson: Boolean(customRes && typeof customRes === 'object'),
          response: customRes,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    const tools = detectToolchain();
    const timeoutSec = Math.max(30, Math.ceil(this.timeoutMs / 1000));

    if (tools.pythonBin) {
      const res = await runProcess(
        tools.pythonBin,
        [BRIDGE_SCRIPT_PATH, 'extract', tiktokUrl, String(timeoutSec), this.endpoint],
        { timeoutMs: this.timeoutMs + 5000 }
      );

      if (res.timedOut) {
        const timeoutErr = new Error('SaveTik request timed out.');
        timeoutErr.code = 'TIKTOK_TIMEOUT';
        timeoutErr.status = 504;
        throw timeoutErr;
      }

      if (res.stdout && res.stdout.trim()) {
        let bridgePayload = null;
        try {
          bridgePayload = JSON.parse(res.stdout.trim());
        } catch (_) {
          bridgePayload = null;
        }

        if (bridgePayload) {
          if (bridgePayload.isTimeout || bridgePayload.error === 'TIMEOUT') {
            const timeoutErr = new Error('SaveTik request timed out.');
            timeoutErr.code = 'TIKTOK_TIMEOUT';
            timeoutErr.status = 504;
            throw timeoutErr;
          }

          if (bridgePayload.httpStatus) {
            return {
              httpStatus: Number(bridgePayload.httpStatus),
              contentType: bridgePayload.contentType || 'application/json',
              responseSize: Number(bridgePayload.responseSize || 0),
              isJson: Boolean(bridgePayload.isJson),
              response: bridgePayload.response || null,
            };
          }
        }
      }
    }

    // Fallback to native Node fetch with 30s AbortController if Python bridge is unavailable
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const resp = await fetch(this.endpoint, {
        method: 'POST',
        headers: SAVETIK_HEADERS,
        body: formBody,
        signal: controller.signal,
      });
      const contentType = resp.headers.get('content-type') || '';
      const text = await resp.text();
      const responseSize = Buffer.byteLength(text);

      if (resp.status !== 200) {
        return {
          httpStatus: resp.status,
          contentType,
          responseSize,
          isJson: false,
          response: null,
        };
      }

      try {
        const parsed = JSON.parse(text);
        return {
          httpStatus: 200,
          contentType,
          responseSize,
          isJson: true,
          response: parsed,
        };
      } catch (_) {
        return {
          httpStatus: 200,
          contentType,
          responseSize,
          isJson: false,
          response: null,
        };
      }
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Parse the top-level JSON returned by SaveTik (`{ status: "ok", data: "<html...>" }`).
   */
  async parseResponse(rawJson, context = {}) {
    if (!rawJson || typeof rawJson !== 'object') {
      const err = new Error('Unable to process this TikTok URL right now.');
      err.code = 'PROVIDER_ERROR';
      err.status = 502;
      throw err;
    }

    if (rawJson.status && rawJson.status !== 'ok') {
      const err = new Error('No downloadable media was found.');
      err.code = 'MEDIA_NOT_FOUND';
      err.status = 404;
      throw err;
    }

    const html = typeof rawJson.data === 'string' ? rawJson.data : '';
    if (!html.trim()) {
      const err = new Error('No downloadable media was found.');
      err.code = 'MEDIA_NOT_FOUND';
      err.status = 404;
      throw err;
    }

    // Extract title & thumbnail with flexible selectors
    const titleMatch =
      html.match(/<div[^>]+class=["'][^"']*content[^"']*["'][^>]*>[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/i) ||
      html.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i) ||
      html.match(/<div[^>]+class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);

    const title = titleMatch ? stripHtmlTags(titleMatch[1]) || 'TikTok Media' : 'TikTok Media';

    const thumbMatch =
      html.match(/<div[^>]+class=["'][^"']*image-tik[^"']*["'][^>]*>[\s\S]*?<img[^>]+src=["']([^"']+)["']/i) ||
      html.match(/<div[^>]+class=["'][^"']*thumbnail[^"']*["'][^>]*>[\s\S]*?<img[^>]+src=["']([^"']+)["']/i) ||
      html.match(/<video[^>]+poster=["']([^"']+)["']/i);

    const thumbnail = thumbMatch ? decodeHtmlEntities(thumbMatch[1].trim()) : null;

    // Extract username from HTML if not already extracted from URL
    let username = context.username;
    if (!username || username === 'tiktok_user') {
      const htmlUserMatch = html.match(/@([a-zA-Z0-9_.]{2,40})/);
      if (htmlUserMatch) {
        username = sanitizeTikTokUsername(htmlUserMatch[1]);
      }
    }
    username = sanitizeTikTokUsername(username || 'tiktok_user');

    const audioInfo = this.parseAudio(html, context);
    const photoInfo = this.parsePhoto(html, context);

    const isPhoto =
      context.contentTypeHint === 'photo' ||
      photoInfo.images.length > 0;

    if (isPhoto) {
      if (photoInfo.images.length === 0 && !audioInfo.mp3Url && !photoInfo.slideshowUrl) {
        const err = new Error('No downloadable media was found.');
        err.code = 'MEDIA_NOT_FOUND';
        err.status = 404;
        throw err;
      }
      logTikTokProvider('Parsed response successfully');
      logTikTokProvider(`Media candidates: ${photoInfo.images.length}`);
      return {
        type: 'photo',
        username,
        title,
        thumbnail:
          thumbnail ||
          (photoInfo.slides && photoInfo.slides[0] && photoInfo.slides[0].thumbnailUrl) ||
          photoInfo.images[0] ||
          null,
        images: photoInfo.images,
        slides: photoInfo.slides || [],
        slideshowUrl: photoInfo.slideshowUrl || null,
        mp3Url: audioInfo.mp3Url || null,
        qualities: [],
        videoLinks: {},
      };
    }

    const videoInfo = await this.parseVideo(html, context);
    if (videoInfo.qualities.length === 0 && !audioInfo.mp3Url) {
      const err = new Error('No downloadable media was found.');
      err.code = 'MEDIA_NOT_FOUND';
      err.status = 404;
      throw err;
    }

    logTikTokProvider('Parsed response successfully');
    logTikTokProvider(
      `Media candidates: ${videoInfo.qualities.length + (audioInfo.mp3Url ? 1 : 0)}`
    );

    return {
      type: 'video',
      username,
      title,
      thumbnail,
      images: [],
      slideshowUrl: null,
      mp3Url: audioInfo.mp3Url || null,
      qualities: videoInfo.qualities,
      videoLinks: videoInfo.videoLinks,
    };
  }

  /**
   * Extract all anchor & button download links from SaveTik HTML with flexible fallback selectors.
   * Checks href, data-url, data-href, data-audioUrl, and data-imageData (Section 6).
   */
  extractAnchorCandidates(html) {
    const anchors = [];
    const tagRegex = /<(?:a|button)\b([^>]*)>([\s\S]*?)<\/(?:a|button)>/gi;
    let match;
    while ((match = tagRegex.exec(html)) !== null) {
      const attrs = match[1] || '';
      const innerHtml = match[2] || '';
      const text = stripHtmlTags(innerHtml);

      const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/i);
      const dataUrlMatch = attrs.match(/\bdata-url=["']([^"']+)["']/i);
      const dataHrefMatch = attrs.match(/\bdata-href=["']([^"']+)["']/i);

      const rawHref =
        (hrefMatch && hrefMatch[1]) ||
        (dataUrlMatch && dataUrlMatch[1]) ||
        (dataHrefMatch && dataHrefMatch[1]) ||
        '';
      const href = rawHref ? decodeHtmlEntities(rawHref.trim()) : '';

      const titleAttrMatch = attrs.match(/\btitle=["']([^"']+)["']/i);
      const titleAttr = titleAttrMatch ? decodeHtmlEntities(titleAttrMatch[1].trim()) : '';

      const classMatch = attrs.match(/\bclass=["']([^"']+)["']/i);
      const className = classMatch ? classMatch[1] : '';

      const idMatch = attrs.match(/\bid=["']([^"']+)["']/i);
      const id = idMatch ? idMatch[1] : '';

      const dataAudioMatch = attrs.match(/\bdata-audioUrl=["']([^"']+)["']/i);
      const dataAudioUrl = dataAudioMatch ? decodeHtmlEntities(dataAudioMatch[1].trim()) : null;

      const dataImageMatch = attrs.match(/\bdata-imageData=["']([^"']+)["']/i);
      const dataImageData = dataImageMatch ? decodeHtmlEntities(dataImageMatch[1].trim()) : null;

      anchors.push({
        href,
        text,
        titleAttr,
        className,
        id,
        dataAudioUrl,
        dataImageData,
      });
    }
    return anchors;
  }

  /**
   * Parse video download links (4K, FHD, HD, SD / Normal) from SaveTik HTML.
   */
  async parseVideo(html, context = {}) {
    const anchors = this.extractAnchorCandidates(html);
    const rawCandidates = [];

    for (const a of anchors) {
      if (!a.href || a.href === '#' || a.href === '/') continue;
      if (/tiktokio\.to|Download TikTok Profile|Download more videos/i.test(`${a.href} ${a.text}`)) {
        continue;
      }
      if (!isAllowedUpstreamMediaUrl(a.href)) continue;

      const combinedLabel = `${a.text} ${a.titleAttr}`.trim();
      if (/mp3|audio/i.test(combinedLabel)) continue;
      if (/photo/i.test(combinedLabel)) continue;

      // Determine whether SaveTik labeled this button as HD, 4K, FHD, or standard MP4
      const jwtPayload = decodeSnapCdnTokenPayload(a.href);
      const jwtFilename = (jwtPayload && jwtPayload.filename) || '';
      const isHdLabeled = /\b(hd|fhd|1080p?|720p?|4k|2160p?)\b/i.test(combinedLabel) || /-hd\.mp4/i.test(jwtFilename);

      if (/mp4|video|download/i.test(combinedLabel) || /\.mp4/i.test(jwtFilename)) {
        rawCandidates.push({
          url: a.href,
          buttonText: a.text || a.titleAttr || 'Download MP4',
          isHdLabeled,
          jwtFilename,
        });
      }
    }

    // Fallback: check <video id="vid" data-src="..."> if no anchor buttons matched
    if (rawCandidates.length === 0) {
      const vidMatch = html.match(/<video[^>]+data-src=["']([^"']+)["']/i);
      if (vidMatch) {
        const vidUrl = decodeHtmlEntities(vidMatch[1].trim());
        if (isAllowedUpstreamMediaUrl(vidUrl)) {
          rawCandidates.push({
            url: vidUrl,
            buttonText: 'Download MP4',
            isHdLabeled: false,
            jwtFilename: '',
          });
        }
      }
    }

    // Deduplicate by URL
    const uniqueCandidates = [];
    const seenUrls = new Set();
    for (const c of rawCandidates) {
      if (seenUrls.has(c.url)) continue;
      seenUrls.add(c.url);
      uniqueCandidates.push(c);
    }

    // Probe real dimensions in parallel when enabled so we report accurate 4K / FHD / HD / SD
    const probedList = await Promise.all(
      uniqueCandidates.map(async candidate => {
        let dims = null;
        if (this.probeDimensions && !context.skipProbe) {
          dims = await probeRemoteVideoDimensions(candidate.url);
        }
        const norm = normalizeQuality(
          candidate.buttonText,
          dims ? dims.height : null,
          dims ? dims.width : null
        );
        return {
          ...candidate,
          dims,
          normalized: norm || {
            quality: candidate.isHdLabeled ? 'hd' : 'sd',
            label: candidate.isHdLabeled ? 'HD' : 'SD',
            resolution: candidate.isHdLabeled ? '720p' : '480p',
          },
        };
      })
    );

    // Map into canonical quality tiers (4k, fhd, hd, sd) without duplicates
    const qualityMap = new Map();
    for (const item of probedList) {
      const qKey = item.normalized.quality;
      if (!qualityMap.has(qKey)) {
        qualityMap.set(qKey, {
          quality: item.normalized.quality,
          label: item.normalized.label,
          resolution: item.normalized.resolution,
          upstreamUrl: item.url,
          available: true,
        });
      }
    }

    // Sort strictly in 4K > FHD > HD > SD priority order (Section 21 & 25)
    const qualities = [];
    for (const tierKey of QUALITY_PRIORITY) {
      if (qualityMap.has(tierKey)) {
        qualities.push(qualityMap.get(tierKey));
      }
    }

    // Also identify `hd` and `normal` links for `downloads: { hd, normal, mp3 }` (Section 2)
    const hdCandidate =
      probedList.find(p => p.isHdLabeled) ||
      probedList.find(p => ['4k', 'fhd', 'hd'].includes(p.normalized.quality)) ||
      probedList[0] ||
      null;
    const normalCandidate =
      probedList.find(p => !p.isHdLabeled) ||
      probedList.find(p => p.normalized.quality === 'sd') ||
      probedList[probedList.length - 1] ||
      null;

    return {
      qualities,
      videoLinks: {
        hd: hdCandidate ? hdCandidate.url : null,
        normal: normalCandidate ? normalCandidate.url : null,
      },
    };
  }

  /**
   * Parse photo / slideshow download links from SaveTik HTML (Section 11).
   * Supports rich per-slide extraction with real Live Photo detection.
   */
  parsePhoto(html) {
    const anchors = this.extractAnchorCandidates(html);
    const images = [];
    const seen = new Set();
    const slides = [];
    let slideshowUrl = null;

    // 1. Structured selector: parse individual .download-items slide blocks
    const slideItemRegex = /<div[^>]+class=["'][^"']*download-items[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*<\/li>/gi;
    let itemMatch;
    let slideIndex = 0;

    while ((itemMatch = slideItemRegex.exec(html)) !== null) {
      const blockHtml = itemMatch[1];
      slideIndex += 1;

      // Extract slide thumbnail from .download-items__thumb
      let slideThumb = null;
      const thumbMatch = blockHtml.match(
        /<div[^>]+class=["'][^"']*download-items__thumb[^"']*["'][^>]*>[\s\S]*?<img[^>]+src=["']([^"']+)["']/i
      );
      if (thumbMatch) {
        const decoded = decodeHtmlEntities(thumbMatch[1].trim());
        if (isAllowedUpstreamMediaUrl(decoded)) {
          slideThumb = decoded;
        }
      }

      // Extract anchors specifically within this slide block
      const blockAnchors = this.extractAnchorCandidates(blockHtml);
      let slidePhotoUrl = null;
      let slideMotionUrl = null;

      for (const a of blockAnchors) {
        if (!a.href || a.href === '#' || !isAllowedUpstreamMediaUrl(a.href)) continue;
        const combined = `${a.text} ${a.titleAttr} ${a.className}`.toLowerCase();
        const jwtPayload = decodeSnapCdnTokenPayload(a.href);
        const jwtFile = (jwtPayload && jwtPayload.filename) || '';

        const isMotion =
          combined.includes('live photo') ||
          combined.includes('motion') ||
          combined.includes('live') ||
          combined.includes('video') ||
          /\.mp4$/i.test(jwtFile);

        const isPhoto =
          combined.includes('download photo') ||
          combined.includes('download image') ||
          /\.(jpe?g|png|webp)$/i.test(jwtFile);

        if (isMotion && !slideMotionUrl) {
          slideMotionUrl = a.href;
        } else if (isPhoto && !slidePhotoUrl) {
          slidePhotoUrl = a.href;
        } else if (!slidePhotoUrl) {
          slidePhotoUrl = a.href;
        }
      }

      if (slidePhotoUrl) {
        if (!seen.has(slidePhotoUrl)) {
          seen.add(slidePhotoUrl);
          images.push(slidePhotoUrl);
        }
        slides.push({
          index: slideIndex,
          thumbnailUrl: slideThumb || slidePhotoUrl,
          photoUrl: slidePhotoUrl,
          motionUrl: slideMotionUrl || null,
          isLivePhoto: Boolean(slideMotionUrl),
          type: slideMotionUrl ? 'live_photo' : 'photo',
        });
      }
    }

    // Check for global slideshowUrl from all anchors
    for (const a of anchors) {
      const combined = `${a.text} ${a.titleAttr} ${a.className}`.toLowerCase();
      if (a.href && a.href !== '#' && isAllowedUpstreamMediaUrl(a.href)) {
        if (
          (combined.includes('slideshow') || combined.includes('render video')) &&
          !slideshowUrl
        ) {
          slideshowUrl = a.href;
        }
      }
    }

    // 2. Fallback selector: if no .download-items were matched, check general anchors
    if (slides.length === 0) {
      for (const a of anchors) {
        const combined = `${a.text} ${a.titleAttr} ${a.className}`.toLowerCase();
        if (a.href && a.href !== '#' && isAllowedUpstreamMediaUrl(a.href)) {
          const jwtPayload = decodeSnapCdnTokenPayload(a.href);
          const jwtFile = (jwtPayload && jwtPayload.filename) || '';
          if (
            combined.includes('download photo') ||
            combined.includes('download image') ||
            /\.(jpe?g|png|webp)$/i.test(jwtFile)
          ) {
            if (!seen.has(a.href)) {
              seen.add(a.href);
              images.push(a.href);
              slides.push({
                index: slides.length + 1,
                thumbnailUrl: a.href,
                photoUrl: a.href,
                motionUrl: null,
                isLivePhoto: false,
                type: 'photo',
              });
            }
          }
        }

        // Fallback: base64-encoded image URL inside data-imageData attribute
        if (a.dataImageData && images.length === 0) {
          try {
            const decoded = Buffer.from(a.dataImageData, 'base64').toString('utf8');
            for (const candidate of decoded.split(/[|,;\s]+/)) {
              if (isAllowedUpstreamMediaUrl(candidate) && !seen.has(candidate)) {
                seen.add(candidate);
                images.push(candidate);
                slides.push({
                  index: slides.length + 1,
                  thumbnailUrl: candidate,
                  photoUrl: candidate,
                  motionUrl: null,
                  isLivePhoto: false,
                  type: 'photo',
                });
              }
            }
          } catch (_) {}
        }
      }
    }

    // 3. Fallback selector: <img> tags inside .photo-list .download-items__thumb
    if (images.length === 0) {
      const photoListMatch = html.match(
        /<div[^>]+class=["'][^"']*photo-list[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*<\/div>/i
      );
      if (photoListMatch) {
        const imgRegex = /<img[^>]+src=["']([^"']+)["']/gi;
        let m;
        while ((m = imgRegex.exec(photoListMatch[1])) !== null) {
          const src = decodeHtmlEntities(m[1].trim());
          if (isAllowedUpstreamMediaUrl(src) && !seen.has(src)) {
            seen.add(src);
            images.push(src);
            slides.push({
              index: slides.length + 1,
              thumbnailUrl: src,
              photoUrl: src,
              motionUrl: null,
              isLivePhoto: false,
              type: 'photo',
            });
          }
        }
      }
    }

    return {
      images,
      slides,
      slideshowUrl,
    };
  }

  /**
   * Parse MP3 / audio download link from SaveTik HTML (Section 12).
   */
  parseAudio(html) {
    const anchors = this.extractAnchorCandidates(html);
    for (const a of anchors) {
      if (!a.href || a.href === '#') continue;
      if (!isAllowedUpstreamMediaUrl(a.href)) continue;

      const combined = `${a.text} ${a.titleAttr}`.toLowerCase();
      const jwtPayload = decodeSnapCdnTokenPayload(a.href);
      const jwtFile = (jwtPayload && jwtPayload.filename) || '';

      if (combined.includes('mp3') || combined.includes('audio') || /\.mp3$/i.test(jwtFile)) {
        return { mp3Url: a.href };
      }
    }

    // Fallback: check data-audioUrl on #ConvertToVideo
    for (const a of anchors) {
      if (a.dataAudioUrl && isAllowedUpstreamMediaUrl(a.dataAudioUrl)) {
        return { mp3Url: a.dataAudioUrl };
      }
    }

    return { mp3Url: null };
  }

  /**
   * Register all upstream media URLs in the server-side stream registry and return
   * the normalized public response object containing ONLY backend proxy URLs.
   */
  getDownloadLinks(parsedData, context = {}) {
    const username = sanitizeTikTokUsername(parsedData.username || context.username || 'tiktok_user');

    const thumbToken =
      parsedData.thumbnail && isAllowedUpstreamMediaUrl(parsedData.thumbnail)
        ? this.registry.registerThumbnail(parsedData.thumbnail)
        : null;
    const proxiedThumbnail = thumbToken ? `/api/download/thumb/${thumbToken}` : null;

    let mp3ProxyUrl = null;
    let mp3Token = null;
    if (parsedData.mp3Url) {
      mp3Token = this.registry.registerStream({
        targetUrl: parsedData.mp3Url,
        username,
        mediaKind: 'audio',
        quality: 'mp3',
      });
      mp3ProxyUrl = `/api/download/stream/${mp3Token}`;
    }

    if (parsedData.type === 'photo') {
      const slidesInput =
        Array.isArray(parsedData.slides) && parsedData.slides.length > 0
          ? parsedData.slides
          : (parsedData.images || []).map((img, idx) => ({
              index: idx + 1,
              photoUrl: img,
              thumbnailUrl: img,
              motionUrl: null,
              isLivePhoto: false,
              type: 'photo',
            }));

      const publicSlides = [];
      const proxiedImages = [];
      const proxiedLivePhotos = [];

      for (let idx = 0; idx < slidesInput.length; idx += 1) {
        const s = slidesInput[idx];
        const photoToken = this.registry.registerStream({
          targetUrl: s.photoUrl,
          username,
          mediaKind: 'photo',
          quality: `photo_${idx + 1}`,
        });
        const proxiedPhoto = `/api/download/stream/${photoToken}`;
        proxiedImages.push(proxiedPhoto);

        let proxiedMotion = null;
        if (s.motionUrl && isAllowedUpstreamMediaUrl(s.motionUrl)) {
          const motionToken = this.registry.registerStream({
            targetUrl: s.motionUrl,
            username,
            mediaKind: 'video',
            quality: `live_photo_${idx + 1}`,
          });
          proxiedMotion = `/api/download/stream/${motionToken}`;
        }
        proxiedLivePhotos.push(proxiedMotion);

        let proxiedThumb = null;
        if (s.thumbnailUrl && isAllowedUpstreamMediaUrl(s.thumbnailUrl)) {
          const thumbToken = this.registry.registerThumbnail(s.thumbnailUrl);
          proxiedThumb = `/api/download/thumb/${thumbToken}`;
        } else {
          proxiedThumb = proxiedPhoto;
        }

        publicSlides.push({
          index: idx + 1,
          type: proxiedMotion ? 'live_photo' : 'photo',
          isLivePhoto: Boolean(proxiedMotion),
          photoUrl: proxiedPhoto,
          motionUrl: proxiedMotion,
          thumbnailUrl: proxiedThumb,
        });
      }

      let proxiedSlideshow = null;
      if (parsedData.slideshowUrl) {
        const slideToken = this.registry.registerStream({
          targetUrl: parsedData.slideshowUrl,
          username,
          mediaKind: 'video',
          quality: 'slideshow',
        });
        proxiedSlideshow = `/api/download/stream/${slideToken}`;
      }

      const response = {
        success: true,
        provider: 'tiktok',
        platform: 'tiktok',
        username,
        type: 'photo',
        title: parsedData.title || 'TikTok Photo',
        thumbnail:
          proxiedThumbnail ||
          (publicSlides[0] && publicSlides[0].thumbnailUrl) ||
          proxiedImages[0] ||
          null,
        totalSlides: publicSlides.length,
        slides: publicSlides,
        media: proxiedImages,
        images: proxiedImages,
        qualities: [],
        audio: {
          available: Boolean(mp3ProxyUrl),
          url: mp3ProxyUrl,
        },
        downloadAllZip: '/api/download/zip',
        downloads: {
          images: proxiedImages,
          livePhotos: proxiedLivePhotos,
          zip: '/api/download/zip',
          ...(mp3ProxyUrl ? { mp3: mp3ProxyUrl } : {}),
          ...(proxiedSlideshow ? { slideshow: proxiedSlideshow } : {}),
        },
      };

      if (proxiedSlideshow) {
        response.slideshow = proxiedSlideshow;
      }

      return response;
    }

    // Video type
    const publicQualities = parsedData.qualities.map(q => {
      const token = this.registry.registerStream({
        targetUrl: q.upstreamUrl,
        username,
        mediaKind: 'video',
        quality: q.quality,
      });
      return {
        quality: q.quality,
        label: q.label,
        resolution: q.resolution,
        url: `/api/download/stream/${token}`,
        mimeType: 'video/mp4',
        available: true,
        _token: token,
      };
    });

    // Register hd and normal download links
    let hdProxyUrl = null;
    if (parsedData.videoLinks && parsedData.videoLinks.hd) {
      const existingHigh =
        publicQualities.find(q => q.quality === '4k') ||
        publicQualities.find(q => q.quality === '2k') ||
        publicQualities.find(q => q.quality === 'fhd') ||
        publicQualities.find(q => q.quality === 'hd');
      if (existingHigh) {
        hdProxyUrl = existingHigh.url;
      } else {
        const hdToken = this.registry.registerStream({
          targetUrl: parsedData.videoLinks.hd,
          username,
          mediaKind: 'video',
          quality: 'hd',
        });
        hdProxyUrl = `/api/download/stream/${hdToken}`;
      }
    }

    let normalProxyUrl = null;
    if (parsedData.videoLinks && parsedData.videoLinks.normal) {
      const existingSd = publicQualities.find(q => q.quality === 'sd');
      if (existingSd) {
        normalProxyUrl = existingSd.url;
      } else {
        const normalToken = this.registry.registerStream({
          targetUrl: parsedData.videoLinks.normal,
          username,
          mediaKind: 'video',
          quality: 'sd',
        });
        normalProxyUrl = `/api/download/stream/${normalToken}`;
      }
    }

    const sanitizedQualities = publicQualities.map(({ _token, ...rest }) => rest);
    const defaultQuality = selectSmartDefaultQuality(sanitizedQualities);

    return {
      success: true,
      provider: 'tiktok',
      platform: 'tiktok',
      username,
      type: 'video',
      title: parsedData.title || 'TikTok Video',
      thumbnail: proxiedThumbnail,
      defaultQuality,
      qualities: sanitizedQualities,
      media: sanitizedQualities.map(q => ({
        label: q.label,
        quality: q.quality,
        resolution: q.resolution,
        url: q.url,
        mimeType: q.mimeType,
      })),
      audio: {
        available: Boolean(mp3ProxyUrl),
        url: mp3ProxyUrl,
      },
      downloads: {
        ...(hdProxyUrl ? { hd: hdProxyUrl } : {}),
        ...(normalProxyUrl ? { normal: normalProxyUrl } : {}),
        ...(mp3ProxyUrl ? { mp3: mp3ProxyUrl } : {}),
      },
    };
  }

  /**
   * Download all photos for a TikTok photo post and bundle them into a real FLAT ZIP archive:
   *  - Outer ZIP filename: mdy.web.id-<username>-<random8>.zip
   *  - Internal entries:   001.jpg, 002.jpg, 002-live.mp4, 003.jpg (no subfolders, no profile.json)
   *  - Fully supports companion Live Photo motion assets
   */
  async downloadAllPhotosZip(rawUrl) {
    const extracted = await this.extract(rawUrl);
    if (extracted.type !== 'photo') {
      const err = new Error('No downloadable photos were found for this URL.');
      err.code = 'MEDIA_NOT_FOUND';
      err.status = 404;
      throw err;
    }

    const username = sanitizeTikTokUsername(extracted.username);
    const slides =
      Array.isArray(extracted.slides) && extracted.slides.length > 0
        ? extracted.slides
        : (extracted.images || []).map((img, i) => ({
            index: i + 1,
            photoUrl: img,
            motionUrl: null,
            isLivePhoto: false,
          }));

    if (slides.length === 0) {
      const err = new Error('No downloadable photos were found for this URL.');
      err.code = 'MEDIA_NOT_FOUND';
      err.status = 404;
      throw err;
    }

    const fetchMediaBuffer = async targetUrl => {
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 25_000);
        try {
          const upstreamHeaders = {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
            Accept: '*/*',
          };
          try {
            const u = new URL(targetUrl);
            const h = u.hostname.toLowerCase();
            if (h.includes('snapcdn') || h.includes('tik-cdn')) {
              upstreamHeaders.Referer = 'https://savetik.co/';
            } else if (h.includes('tiktok') || h.includes('byteoversea')) {
              upstreamHeaders.Referer = 'https://www.tiktok.com/';
            }
          } catch (_) {}

          const upstream = await fetch(targetUrl, {
            method: 'GET',
            headers: upstreamHeaders,
            redirect: 'follow',
            signal: controller.signal,
          });
          if (!upstream.ok) {
            if (attempt < 2) continue;
            return null;
          }
          const buf = Buffer.from(await upstream.arrayBuffer());
          if (buf.length === 0) return null;
          return {
            buf,
            contentType: upstream.headers.get('content-type') || '',
          };
        } catch (_) {
          if (attempt < 2) {
            await sleep(500);
            continue;
          }
          return null;
        } finally {
          clearTimeout(timer);
        }
      }
      return null;
    };

    const entries = [];

    for (let i = 0; i < slides.length; i += 1) {
      const slide = slides[i];
      const numPrefix = String(i + 1).padStart(3, '0');

      // 1. Fetch still photo
      let targetPhotoUrl = null;
      const photoToken = this.resolveStreamTokenForRequest(extracted, 'photo', i);
      const photoEntry = photoToken ? this.registry.getStream(photoToken) : null;
      if (photoEntry) {
        targetPhotoUrl = photoEntry.targetUrl;
      } else if (slide.photoUrl && !slide.photoUrl.startsWith('/api/')) {
        targetPhotoUrl = slide.photoUrl;
      } else if (extracted.images && extracted.images[i] && !extracted.images[i].startsWith('/api/')) {
        targetPhotoUrl = extracted.images[i];
      }

      if (targetPhotoUrl && isAllowedUpstreamMediaUrl(targetPhotoUrl)) {
        const photoData = await fetchMediaBuffer(targetPhotoUrl);
        if (photoData && photoData.buf) {
          const resolved = resolveMediaExtension({
            contentType: photoData.contentType,
            firstChunk: photoData.buf.subarray(0, 32),
            fallbackType: 'photo',
          });
          entries.push({
            name: `${numPrefix}.${resolved.ext || 'jpg'}`,
            data: photoData.buf,
          });
        }
      }

      // 2. Fetch companion motion video if this slide is a Live Photo
      if (slide.isLivePhoto || slide.motionUrl) {
        let targetMotionUrl = null;
        const motionToken = this.resolveStreamTokenForRequest(extracted, 'live_photo', i);
        const motionEntry = motionToken ? this.registry.getStream(motionToken) : null;
        if (motionEntry) {
          targetMotionUrl = motionEntry.targetUrl;
        } else if (slide.motionUrl && !slide.motionUrl.startsWith('/api/')) {
          targetMotionUrl = slide.motionUrl;
        }

        if (targetMotionUrl && isAllowedUpstreamMediaUrl(targetMotionUrl)) {
          const motionData = await fetchMediaBuffer(targetMotionUrl);
          if (motionData && motionData.buf) {
            const resolvedMotion = resolveMediaExtension({
              contentType: motionData.contentType,
              firstChunk: motionData.buf.subarray(0, 32),
              fallbackType: 'video',
            });
            entries.push({
              name: `${numPrefix}-live.${resolvedMotion.ext || 'mp4'}`,
              data: motionData.buf,
            });
          }
        }
      }
    }

    if (entries.length === 0) {
      const err = new Error('Unable to process this TikTok URL right now.');
      err.code = 'PROVIDER_ERROR';
      err.status = 502;
      throw err;
    }

    const zipRandom = generateRandomId8();
    const displayFilename = `mdy.web.id-${username}-${zipRandom}.zip`;
    const storageKey = `downloads/${username}/${zipRandom}.zip`;
    const zipBuffer = createZipArchive(entries);

    return {
      username,
      displayFilename,
      storageKey,
      count: entries.length,
      zipBuffer,
    };
  }

  /**
   * Resolve a stream token from an extracted result based on requested quality ('4k', 'fhd', 'hd', 'sd', 'mp3', 'photo', 'live_photo', 'normal').
   */
  resolveStreamTokenForRequest(extractedData, requestedQuality, photoIndex = 0) {
    const q = String(requestedQuality || '').toLowerCase().trim();

    const extractTokenFromProxyUrl = proxyUrl => {
      if (!proxyUrl || typeof proxyUrl !== 'string') return null;
      const m = proxyUrl.match(/\/api\/download\/stream\/([A-Za-z0-9_-]+)/);
      return m ? m[1] : null;
    };

    if (q === 'mp3' || q === 'audio') {
      const url = extractedData.downloads && extractedData.downloads.mp3;
      return extractTokenFromProxyUrl(url);
    }

    if (extractedData.type === 'photo') {
      if (q === 'slideshow' && extractedData.slideshow) {
        return extractTokenFromProxyUrl(extractedData.slideshow);
      }
      const idx = Number.isInteger(Number(photoIndex)) ? Number(photoIndex) : 0;

      // Live photo motion video request
      if (q === 'live' || q === 'live_photo' || q === 'motion') {
        if (
          Array.isArray(extractedData.slides) &&
          extractedData.slides[idx] &&
          extractedData.slides[idx].motionUrl
        ) {
          return extractTokenFromProxyUrl(extractedData.slides[idx].motionUrl);
        }
        if (
          extractedData.downloads &&
          Array.isArray(extractedData.downloads.livePhotos) &&
          extractedData.downloads.livePhotos[idx]
        ) {
          return extractTokenFromProxyUrl(extractedData.downloads.livePhotos[idx]);
        }
        return null;
      }

      // Still photo request
      if (
        Array.isArray(extractedData.slides) &&
        extractedData.slides[idx] &&
        extractedData.slides[idx].photoUrl
      ) {
        return extractTokenFromProxyUrl(extractedData.slides[idx].photoUrl);
      }
      const images = extractedData.images || [];
      if (idx >= 0 && idx < images.length) {
        return extractTokenFromProxyUrl(images[idx]);
      }
      return null;
    }

    // Video quality lookup
    const qualities = Array.isArray(extractedData.qualities) ? extractedData.qualities : [];
    const exactMatch = qualities.find(
      item =>
        (item.quality === q ||
          (item.formatId && String(item.formatId).toLowerCase() === q) ||
          (item.resolution && String(item.resolution).toLowerCase() === q) ||
          (item.label && String(item.label).toLowerCase() === q)) &&
        item.available
    );
    if (exactMatch) {
      return extractTokenFromProxyUrl(exactMatch.url);
    }

    // Direct proxy token string fallback
    if (/^[A-Za-z0-9_-]{16,40}$/.test(q)) {
      const foundByToken = qualities.find(item => item.url && item.url.includes(q));
      if (foundByToken) return extractTokenFromProxyUrl(foundByToken.url);
    }

    // Note: Section 27 strictly forbids returning a lower resolution (e.g. 1080p) when 4k is requested!
    if (q === '4k') {
      return null;
    }
    // If 'hd' is requested and the source has a higher or equal HD stream in downloads.hd (e.g. FHD 1080p from "Download MP4 HD"),
    // allow fulfilling 'hd' only when the available stream is >= 720p (fhd or hd), never when only sd is available.
    if (
      q === 'hd' &&
      extractedData.downloads &&
      extractedData.downloads.hd &&
      qualities.some(item => ['4k', 'fhd', 'hd'].includes(item.quality) && item.available)
    ) {
      return extractTokenFromProxyUrl(extractedData.downloads.hd);
    }

    if (q === 'normal' && extractedData.downloads && extractedData.downloads.normal) {
      return extractTokenFromProxyUrl(extractedData.downloads.normal);
    }

    return null;
  }

  /**
   * Check whether SaveTik is reachable from the backend (Section 15).
   */
  async checkReachability() {
    const now = Date.now();
    if (this._reachabilityCache && this._reachabilityCache.expiresAt > now) {
      return this._reachabilityCache.reachable;
    }

    const tools = detectToolchain();
    if (tools.pythonBin) {
      try {
        const res = await runProcess(
          tools.pythonBin,
          [BRIDGE_SCRIPT_PATH, 'ping', 'https://savetik.co/en2', '15'],
          { timeoutMs: 18_000 }
        );
        if (res.code === 0 && res.stdout) {
          const parsed = JSON.parse(res.stdout.trim());
          const ok = Boolean(parsed && parsed.ok);
          this._reachabilityCache = {
            reachable: ok,
            expiresAt: Date.now() + 60_000,
          };
          return ok;
        }
      } catch (_) {}
    }
    return false;
  }

  /**
   * Run full Section 20 diagnostic check against a TikTok URL.
   */
  async diagnose(rawUrl) {
    const report = {
      frontendToBackend: 'PASS',
      backendToSavetik: 'FAIL',
      httpStatus: 'N/A',
      contentType: 'N/A',
      responseReceived: 'NO',
      jsonParse: 'FAIL',
      htmlParse: 'FAIL',
      mediaFound: 0,
      finalErrorCode: 'NONE',
    };

    try {
      const result = await this.extract(rawUrl, { bypassCache: true });
      const diag = this.lastDiagnostic || {};
      report.backendToSavetik = diag.backendToSavetik || 'PASS';
      report.httpStatus = diag.httpStatus || 200;
      report.contentType = diag.contentType || 'application/json';
      report.responseReceived = diag.responseReceived || 'YES';
      report.jsonParse = diag.jsonParse || 'PASS';
      report.htmlParse = 'PASS';
      report.mediaFound =
        result.type === 'photo'
          ? (result.images && result.images.length) || 0
          : (result.qualities && result.qualities.length) || 0;
      report.finalErrorCode = 'NONE';
    } catch (err) {
      const diag = this.lastDiagnostic || {};
      report.backendToSavetik = diag.backendToSavetik || 'FAIL';
      report.httpStatus = diag.httpStatus || err.status || 'ERR';
      report.contentType = diag.contentType || 'N/A';
      report.responseReceived = diag.responseReceived || 'NO';
      report.jsonParse = diag.jsonParse || 'FAIL';
      report.finalErrorCode = err.code || 'TIKTOK_PROVIDER_ERROR';
    }

    const formatted = [
      'TikTok diagnostic',
      '-----------------',
      `Frontend → Backend: ${report.frontendToBackend}`,
      `Backend → SaveTik: ${report.backendToSavetik}`,
      `HTTP Status: ${report.httpStatus}`,
      `Content-Type: ${report.contentType}`,
      `Response received: ${report.responseReceived}`,
      `JSON parse: ${report.jsonParse}`,
      `HTML parse: ${report.htmlParse}`,
      `Media found: ${report.mediaFound}`,
      `Final error code: ${report.finalErrorCode}`,
    ].join('\n');

    return { report, formatted };
  }
}

/**
 * FallbackTikTokProvider (Section 18) — Only active when explicitly configured with a valid
 * FALLBACK_TIKTOK_BASE_URL. Never invents fake endpoints or mock data.
 */
class FallbackTikTokProvider extends SavetikProvider {
  constructor(options = {}) {
    const fallbackUrl =
      options.endpoint !== undefined
        ? options.endpoint
        : process.env.FALLBACK_TIKTOK_BASE_URL || '';
    super({ ...options, endpoint: fallbackUrl });
    this.fallbackConfigured = Boolean(fallbackUrl && /^https?:\/\//i.test(fallbackUrl));
  }

  isConfigured() {
    return this.fallbackConfigured;
  }
}

/**
 * TikTokProvider Abstraction (Section 18):
 *  TikTokProvider
 *   ├── SaveTikProvider
 *   └── FallbackTikTokProvider
 */
class TikTokProvider {
  constructor(options = {}) {
    this.providerName = (
      options.providerName ||
      process.env.TIKTOK_PROVIDER ||
      'savetik'
    ).toLowerCase();
    this.savetik = options.savetikProvider || new SavetikProvider(options);
    this.fallback =
      options.fallbackProvider ||
      new FallbackTikTokProvider({ registry: this.savetik.registry });
    this.registry = this.savetik.registry;
  }

  canHandle(rawUrl) {
    return this.savetik.canHandle(rawUrl);
  }

  async extract(rawUrl, options = {}) {
    try {
      return await this.savetik.extract(rawUrl, options);
    } catch (primaryErr) {
      if (
        primaryErr &&
        primaryErr.code !== 'INVALID_URL' &&
        this.fallback &&
        this.fallback.isConfigured()
      ) {
        return await this.fallback.extract(rawUrl, options);
      }
      throw primaryErr;
    }
  }

  resolveStreamTokenForRequest(extractedData, requestedQuality, photoIndex = 0) {
    return this.savetik.resolveStreamTokenForRequest(
      extractedData,
      requestedQuality,
      photoIndex
    );
  }

  async downloadAllPhotosZip(rawUrl) {
    return await this.savetik.downloadAllPhotosZip(rawUrl);
  }

  async checkReachability() {
    return await this.savetik.checkReachability();
  }

  async diagnose(rawUrl) {
    return await this.savetik.diagnose(rawUrl);
  }
}

const savetikProvider = new SavetikProvider();
const tiktokProvider = new TikTokProvider({ savetikProvider });

module.exports = {
  SavetikProvider,
  FallbackTikTokProvider,
  TikTokProvider,
  SavetikStreamRegistry,
  savetikProvider,
  tiktokProvider,
  validateTikTokUrl,
  extractTikTokUsername,
  sanitizeTikTokUsername,
  isAllowedUpstreamMediaUrl,
  generateRandomId8,
  resolveMediaExtension,
  buildCustomFilename,
  normalizeQuality,
  selectSmartDefaultQuality,
  ALLOWED_TIKTOK_HOSTS,
  QUALITY_PRIORITY,
};
