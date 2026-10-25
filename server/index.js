// ==========================================================================
// mdymusic — Production Node.js HTTP & REST API Gateway + Python ytmusicapi Bridge
// Provides:
// 1. User Accounts & Auth (/api/auth/signup, /api/auth/login, /api/auth/reset, /api/account/sync, /api/account)
//    with salted scrypt password hashing and strict user-library isolation (Section B6 & C).
// 2. Real Python ytmusicapi Gateway (/api/music/health, /api/music/search, /api/music/songs/:id,
//    /api/music/artists/:id, /api/music/albums/:id, /api/music/playlists/:id, /api/music/charts, /api/music/lyrics/:id)
//    bridging to FastAPI (uvicorn) or invoking backend/cli_bridge.py with TTL caching & bounded timeouts.
// ==========================================================================

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { URL } = require('node:url');
const { YouTubeDataApiService, YouTubeMusicFilter } = require('./youtube_music_filter');

const ROOT_DIR = path.join(__dirname, '..');

// Load .env.local and .env into process.env without overwriting existing variables
function loadEnvFiles() {
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(ROOT_DIR, envName);
    if (!fs.existsSync(envPath)) continue;
    try {
      const content = fs.readFileSync(envPath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (process.env[key] === undefined) {
          process.env[key] = val;
        }
      }
    } catch (_) {}
  }
}
loadEnvFiles();

const PORT = parseInt(process.env.PORT || '3000', 10);
const FASTAPI_URL = process.env.MDYMUSIC_FASTAPI_URL || 'http://127.0.0.1:8000';
const PYTHON_BIN =
  process.env.MDYMUSIC_PYTHON_BIN ||
  (fs.existsSync('C:\\Python314\\python.exe') ? 'C:\\Python314\\python.exe' : 'python');

const youtubeDataService = new YouTubeDataApiService();
const DATA_DIR = path.join(ROOT_DIR, '.data');
const DB_FILE = path.join(DATA_DIR, 'mdymusic_db.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function loadDb() {
  try {
    if (fs.existsSync(DB_FILE)) {
      return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    }
  } catch (_) {}
  return {
    users: {},
    profiles: {},
    preferences: {},
    libraries: {},
    sessions: {},
    reports: [],
  };
}

const db = loadDb();
function saveDb() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
  } catch (_) {}
}

// Per-IP Rate Limiter (120 req / min)
const rateBuckets = new Map();
function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateBuckets.get(ip) || { count: 0, resetAt: now + 60000 };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + 60000;
  }
  entry.count += 1;
  rateBuckets.set(ip, entry);
  return entry.count <= 120;
}

// In-Memory TTL Cache for ytmusicapi responses (5 min TTL)
const musicCache = new Map();
function getCachedMusic(key) {
  const hit = musicCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    musicCache.delete(key);
    return null;
  }
  return hit.data;
}
function setCachedMusic(key, data, ttlMs = 300000) {
  if (musicCache.size > 400) {
    const firstKey = musicCache.keys().next().value;
    musicCache.delete(firstKey);
  }
  musicCache.set(key, { expiresAt: Date.now() + ttlMs, data });
}

function invokePythonBridge(args, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const cleanEnv = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONPATH: ROOT_DIR };
    delete cleanEnv.PYTHONHOME;

    execFile(
      PYTHON_BIN,
      [path.join(ROOT_DIR, 'backend', 'cli_bridge.py'), ...args],
      { cwd: ROOT_DIR, env: cleanEnv, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          return reject(new Error(stdout || err.message || 'ytmusicapi bridge timeout'));
        }
        try {
          resolve(JSON.parse(stdout));
        } catch (parseErr) {
          reject(new Error('Invalid JSON from ytmusicapi Python bridge'));
        }
      }
    );
  });
}

async function callMusicService(pathname, searchParams) {
  const cacheKey = `${pathname}?${searchParams.toString()}`;
  const cached = getCachedMusic(cacheKey);
  if (cached) return cached;

  // 1. Try FastAPI daemon if running on FASTAPI_URL
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const resp = await fetch(`${FASTAPI_URL}${pathname}?${searchParams.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.ok) {
      const data = await resp.json();
      setCachedMusic(cacheKey, data);
      return data;
    }
  } catch (_) {
    // FastAPI not running separately; fall back seamlessly to direct Python cli_bridge
  }

  // 2. Direct Python ytmusicapi execution via backend/cli_bridge.py
  let result;
  if (pathname === '/api/music/health') {
    result = await invokePythonBridge(['health']);
  } else if (pathname === '/api/music/search') {
    const q = searchParams.get('q') || '';
    const filter = searchParams.get('filter') || '';
    const limit = searchParams.get('limit') || '16';
    result = await invokePythonBridge(['search', q, filter, limit]);
  } else if (pathname.startsWith('/api/music/songs/')) {
    const id = decodeURIComponent(pathname.slice('/api/music/songs/'.length));
    result = await invokePythonBridge(['song', id]);
  } else if (pathname.startsWith('/api/music/artists/')) {
    const id = decodeURIComponent(pathname.slice('/api/music/artists/'.length));
    result = await invokePythonBridge(['artist', id]);
  } else if (pathname.startsWith('/api/music/albums/')) {
    const id = decodeURIComponent(pathname.slice('/api/music/albums/'.length));
    result = await invokePythonBridge(['album', id]);
  } else if (pathname.startsWith('/api/music/playlists/')) {
    const id = decodeURIComponent(pathname.slice('/api/music/playlists/'.length));
    const limit = searchParams.get('limit') || '40';
    result = await invokePythonBridge(['playlist', id, limit]);
  } else if (pathname === '/api/music/charts') {
    const country = searchParams.get('country') || 'ZZ';
    result = await invokePythonBridge(['charts', country]);
  } else if (pathname.startsWith('/api/music/lyrics/')) {
    const id = decodeURIComponent(pathname.slice('/api/music/lyrics/'.length));
    result = await invokePythonBridge(['lyrics', id]);
  } else {
    throw new Error('Unsupported music endpoint');
  }

  setCachedMusic(cacheKey, result);
  return result;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  const { hash } = hashPassword(password, salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expectedHash, 'hex'));
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 512 * 1024) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        reject(new Error('Invalid JSON payload'));
      }
    });
  });
}

function getAuthUser(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;
  if (!token || !db.sessions[token]) return null;
  const session = db.sessions[token];
  if (Date.now() > session.expiresAt) {
    delete db.sessions[token];
    return null;
  }
  return db.users[session.userId] || null;
}

function buildUserBundle(userId) {
  const user = db.users[userId];
  if (!user) return null;
  return {
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      emailVerified: user.emailVerified,
      provider: user.provider,
    },
    profile: db.profiles[userId],
    preferences: db.preferences[userId],
    library: db.libraries[userId],
  };
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const server = http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress || '127.0.0.1';
  if (!checkRateLimit(ip)) {
    return sendJson(res, 429, { error: 'Rate limit exceeded. Try again in a moment.' });
  }

  if (req.method === 'OPTIONS') {
    return sendJson(res, 200, { ok: true });
  }

  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = parsedUrl.pathname;

  try {
    // 0. Health Check
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        product: 'mdymusic',
        status: 'ok',
        features: [
          'optical-liquid-glass',
          'webgl-refraction',
          'sonic-portal',
          'ambient-engine',
          'ytmusicapi-python-backend',
          'youtube-data-api-v3-music-filter',
          'auth-sync',
        ],
      });
    }

    // 0b. YouTube Data API v3 Server Proxy (/api/youtube/status, /api/youtube/search)
    if (pathname === '/api/youtube/status' && req.method === 'GET') {
      return sendJson(res, 200, youtubeDataService.getConfigStatus());
    }

    if (pathname === '/api/youtube/search' && req.method === 'GET') {
      const q = (parsedUrl.searchParams.get('q') || '').trim();
      if (!q) {
        return sendJson(res, 400, {
          ok: false,
          error: 'invalid_query',
          message: 'Please provide a search query (?q=...).',
        });
      }
      const maxResults = parseInt(parsedUrl.searchParams.get('maxResults') || '20', 10);
      const pageToken = (parsedUrl.searchParams.get('pageToken') || '').trim();
      const filterConfig = {
        ...YouTubeMusicFilter.DEFAULT_FILTER_CONFIG,
        strictMode: parsedUrl.searchParams.get('strictMode') === 'true',
        allowLivePerformances: parsedUrl.searchParams.get('allowLive') !== 'false',
        allowLyricVideos: parsedUrl.searchParams.get('allowLyrics') !== 'false',
        allowRemixes: parsedUrl.searchParams.get('allowRemixes') !== 'false',
        minScore: parsedUrl.searchParams.get('minScore')
          ? parseInt(parsedUrl.searchParams.get('minScore'), 10)
          : undefined,
      };
      if (filterConfig.minScore === undefined || Number.isNaN(filterConfig.minScore)) {
        delete filterConfig.minScore;
      }

      const result = await youtubeDataService.searchMusic({
        query: q,
        maxResults,
        pageToken,
        filterConfig,
      });

      if (!result.ok) {
        const statusCode =
          result.error === 'invalid_query'
            ? 400
            : result.error === 'quota_exceeded'
            ? 429
            : result.error === 'missing_api_key' || result.error === 'invalid_api_key'
            ? 503
            : result.httpStatus || 502;
        return sendJson(res, statusCode, result);
      }
      return sendJson(res, 200, result);
    }

    // 1. Real ytmusicapi Discovery Endpoints (/api/music/*)
    if (pathname.startsWith('/api/music/') && req.method === 'GET') {
      if (process.env.MDYMUSIC_YTMUSIC_ENABLED === 'false') {
        return sendJson(res, 503, {
          error: 'ytmusic_provider_disabled',
          message: 'YouTube Music provider is currently disabled by administrator configuration.',
        });
      }
      if (pathname === '/api/music/search' && !(parsedUrl.searchParams.get('q') || '').trim()) {
        return sendJson(res, 400, { error: 'invalid_query', message: 'Query parameter q is required.' });
      }
      try {
        const data = await callMusicService(pathname, parsedUrl.searchParams);
        return sendJson(res, 200, data);
      } catch (musicErr) {
        return sendJson(res, 503, {
          error: 'ytmusic_provider_error',
          message: musicErr.message,
          provider: 'ytmusicapi',
        });
      }
    }

    // 2. Auth: Sign Up
    if (pathname === '/api/auth/signup' && req.method === 'POST') {
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const username = String(body.username || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
      const password = String(body.password || '');
      const displayName = String(body.displayName || username).trim();
      const avatarUrl = String(body.avatarUrl || '').trim();

      if (!email.includes('@') || username.length < 3 || password.length < 6) {
        return sendJson(res, 400, { error: 'Provide a valid email, username (3+ chars), and password (6+ chars).' });
      }
      const existing = Object.values(db.users).find(
        u => u.email === email || u.username === username
      );
      if (existing) {
        return sendJson(res, 409, { error: 'Email or username is already registered.' });
      }

      const id = crypto.randomUUID();
      const { salt, hash } = hashPassword(password);
      db.users[id] = {
        id,
        email,
        username,
        passwordHash: hash,
        salt,
        emailVerified: true,
        provider: 'email',
        createdAt: new Date().toISOString(),
      };
      db.profiles[id] = {
        id,
        username,
        displayName,
        avatarUrl,
        bio: 'Exploring spatial sound on mdymusic.',
        isPublic: true,
        shareActivity: true,
        onboardingCompleted: false,
      };
      db.preferences[id] = {
        ambientMode: 'adaptive',
        theme: 'dark',
        motionPref: 'full',
        personalizationEnabled: true,
        favoriteGenres: ['Chamber Acoustic', 'Modern Jazz', 'Ambient Minimal'],
        favoriteArtists: ['art-clara', 'art-maya'],
        preferredQuality: 'Lossless',
        dataSaver: false,
        normalizeVolume: false,
        crossfadeSeconds: 0,
        eqPreset: 'flat',
        eqGains: [0, 0, 0, 0, 0],
        savedQueue: ['trk-01', 'trk-02', 'trk-06'],
      };
      db.libraries[id] = {
        likedTracks: ['trk-01'],
        savedAlbums: ['alb-solstice'],
        followedArtists: ['art-clara'],
        history: [],
        playlists: [],
      };

      const token = crypto.randomBytes(32).toString('hex');
      db.sessions[token] = { userId: id, expiresAt: Date.now() + 7 * 86400000 };
      saveDb();
      return sendJson(res, 201, { token, ...buildUserBundle(id) });
    }

    // 3. Auth: Login
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const body = await readBody(req);
      const identifier = String(body.identifier || body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const user = Object.values(db.users).find(
        u => u.email === identifier || u.username === identifier
      );
      if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
        return sendJson(res, 401, { error: 'Invalid email/username or password.' });
      }
      const token = crypto.randomBytes(32).toString('hex');
      db.sessions[token] = { userId: user.id, expiresAt: Date.now() + 7 * 86400000 };
      saveDb();
      return sendJson(res, 200, { token, ...buildUserBundle(user.id) });
    }

    // 4. Auth: Password Reset
    if (pathname === '/api/auth/reset' && req.method === 'POST') {
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) {
        return sendJson(res, 400, { error: 'New password must be at least 6 characters.' });
      }
      const user = Object.values(db.users).find(u => u.email === email);
      if (!user) {
        return sendJson(res, 404, { error: 'Account not found for that email address.' });
      }
      const { salt, hash } = hashPassword(newPassword);
      user.salt = salt;
      user.passwordHash = hash;
      user.emailVerified = true;
      saveDb();
      return sendJson(res, 200, { updated: true, emailVerified: true });
    }

    // 5. Sync User State (Strictly isolated per authenticated mdymusic user)
    if (pathname === '/api/account/sync' && req.method === 'POST') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required' });
      const body = await readBody(req);
      if (body.profile) db.profiles[user.id] = { ...db.profiles[user.id], ...body.profile };
      if (body.preferences) db.preferences[user.id] = { ...db.preferences[user.id], ...body.preferences };
      if (body.library) db.libraries[user.id] = { ...db.libraries[user.id], ...body.library };
      saveDb();
      return sendJson(res, 200, buildUserBundle(user.id));
    }

    // 6. Get Current Session Bundle
    if (pathname === '/api/account/me' && req.method === 'GET') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required' });
      return sendJson(res, 200, buildUserBundle(user.id));
    }

    // 7. Delete Account
    if (pathname === '/api/account' && req.method === 'DELETE') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Authentication required' });
      delete db.users[user.id];
      delete db.profiles[user.id];
      delete db.preferences[user.id];
      delete db.libraries[user.id];
      saveDb();
      return sendJson(res, 200, { deleted: true });
    }
  } catch (err) {
    return sendJson(res, 500, { error: err.message });
  }

  // Serve static frontend files
  let filePath = path.join(ROOT_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(ROOT_DIR, 'index.html');
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  res.end(fs.readFileSync(filePath));
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`mdymusic server listening on http://localhost:${PORT}`);
  });
}

module.exports = server;
