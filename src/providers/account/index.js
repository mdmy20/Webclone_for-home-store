'use strict';

/**
 * TikTok Account / Username Media Pack Provider powered by tt-dlp
 * Repository: https://github.com/bajaam/tt-dlp
 *
 * Implements:
 *  - Username normalization (@user, user, https://www.tiktok.com/@user)
 *  - Profile & post analysis via tt-dlp bridge (`analyzeAccount`)
 *  - Real progress job queue (`createPackJob`, `getJobStatus`, `getJobForDownload`)
 *  - Streaming-friendly verified ZIP generation (`mdy.web.id-<username>-<random8>.zip`)
 *  - Periodic storage cleanup (`cleanupExpiredJobs`)
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const config = require('../../config');
const logger = require('../../logger');
const { detectToolchain, runProcess } = require('../../tooling');
const { AccountDownloaderProvider } = require('../interface');
const { savetikProvider } = require('../savetik');

const BRIDGE_SCRIPT_PATH = path.join(__dirname, 'tt_dlp_bridge.py');

const TIKTOK_PROFILE_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
]);

const USERNAME_REGEX = /^[A-Za-z0-9_](?:[A-Za-z0-9_.]{0,62}[A-Za-z0-9_])?$/;
const POST_ID_REGEX = /^\d{5,30}$/;
const JOB_ID_REGEX = /^apk_[A-Za-z0-9_-]{16,32}$/;

const ALLOWED_LIMITS = new Set([10, 25, 50, 100, 200, 500, 1000, 0]);
const ALLOWED_TYPES = new Set(['videos', 'photos', 'all']);
const ALLOWED_SORTS = new Set(['latest', 'oldest']);

const PACK_STAGES = Object.freeze([
  'queued',
  'scanning_profile',
  'collecting_posts',
  'downloading',
  'downloading_videos',
  'downloading_photos',
  'creating_zip',
  'uploading_artifact',
  'completed',
  'failed',
]);

function createAccountError(code, message, status = 400) {
  const err = new Error(message || code);
  err.code = code;
  err.status = status;
  return err;
}

/**
 * Normalize and strictly validate TikTok username input.
 * Accepts:
 *   - "@carlafayyy"
 *   - "carlafayyy"
 *   - "https://www.tiktok.com/@carlafayyy"
 * Rejects empty strings, illegal characters, media post URLs, and other platforms.
 */
function normalizeAccountUsername(rawInput) {
  if (typeof rawInput !== 'string') {
    throw createAccountError(
      'INVALID_USERNAME',
      'Masukkan username TikTok yang valid (contoh: @carlafayyy).',
      400
    );
  }

  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 300) {
    throw createAccountError(
      'INVALID_USERNAME',
      'Username TikTok tidak boleh kosong.',
      400
    );
  }

  let candidate = trimmed;

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (_) {
      throw createAccountError('INVALID_USERNAME', 'Format URL profil TikTok tidak valid.', 400);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw createAccountError('INVALID_USERNAME', 'Format URL profil TikTok tidak valid.', 400);
    }

    if (parsed.username || parsed.password) {
      throw createAccountError('INVALID_USERNAME', 'Format URL profil TikTok tidak valid.', 400);
    }

    const host = (parsed.hostname || '').toLowerCase().replace(/\.$/, '');
    if (!TIKTOK_PROFILE_HOSTS.has(host)) {
      throw createAccountError(
        'INVALID_USERNAME',
        'URL berasal dari platform lain. Gunakan username atau URL profil TikTok.',
        400
      );
    }

    const segments = parsed.pathname
      .split('/')
      .map(s => {
        try {
          return decodeURIComponent(s).trim();
        } catch (_) {
          return s.trim();
        }
      })
      .filter(Boolean);

    if (segments.length !== 1 || !segments[0].startsWith('@')) {
      throw createAccountError(
        'INVALID_USERNAME',
        'Masukkan URL profil TikTok (contoh: https://www.tiktok.com/@username), bukan URL postingan tunggal.',
        400
      );
    }

    candidate = segments[0].slice(1);
  } else {
    if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes(' ')) {
      throw createAccountError(
        'INVALID_USERNAME',
        'Karakter pada username TikTok tidak valid.',
        400
      );
    }
    candidate = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  }

  if (
    !candidate ||
    candidate === '.' ||
    candidate === '..' ||
    candidate.includes('..') ||
    !USERNAME_REGEX.test(candidate)
  ) {
    throw createAccountError(
      'INVALID_USERNAME',
      'Username TikTok mengandung karakter ilegal atau format tidak valid.',
      400
    );
  }

  return candidate;
}

function normalizeMediaType(rawType) {
  const val = String(rawType || 'all').trim().toLowerCase();
  if (val === 'video' || val === 'videos') return 'videos';
  if (val === 'photo' || val === 'photos' || val === 'slideshow') return 'photos';
  if (val === 'all' || val === 'all_media') return 'all';
  return 'all';
}

function normalizeLimit(rawLimit, maxPosts = config.tiktokAccountMaxPosts || 10000) {
  if (rawLimit === 'all' || rawLimit === '0' || rawLimit === 0 || rawLimit === undefined || rawLimit === null || rawLimit === '') {
    return 0; // 0 means all available up to maxPosts
  }
  const num = Number.parseInt(String(rawLimit || '0'), 10);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (ALLOWED_LIMITS.has(num)) return Math.min(num, maxPosts);
  return Math.min(Math.max(1, num), maxPosts);
}

function normalizeSort(rawSort) {
  const val = String(rawSort || 'latest').trim().toLowerCase();
  return ALLOWED_SORTS.has(val) ? val : 'latest';
}

function parseBridgeResult(stdout, stderr = '') {
  const lines = String(stdout || '').split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (line.startsWith('RESULT:')) {
      try {
        return JSON.parse(line.slice('RESULT:'.length));
      } catch (_) {}
    }
  }
  // Try parsing last non-empty JSON line
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (line.startsWith('{') && line.endsWith('}')) {
      try {
        return JSON.parse(line);
      } catch (_) {}
    }
  }
  return {
    ok: false,
    errorCode: 'SCRAPER_FAILED',
    message: stderr ? String(stderr).trim().slice(0, 240) : 'Failed to parse tt-dlp output.',
  };
}

class TikTokAccountProvider extends AccountDownloaderProvider {
  constructor(options = {}) {
    super();
    this.engine =
      options.engine !== undefined
        ? options.engine
        : config.tiktokAccountEngine || 'tt-dlp';
    this.storageDir =
      options.storageDir ||
      process.env.TIKTOK_ACCOUNT_TEMP_DIR ||
      path.join(os.tmpdir(), 'mdy-account-packs');
    this.timeoutMs =
      options.timeoutMs ||
      config.tiktokAccountTimeoutMs ||
      7200 * 1000;
    this.maxPosts =
      options.maxPosts ||
      config.tiktokAccountMaxPosts ||
      10000;
    this.maxZipBytes =
      options.maxZipBytes ||
      config.maxFileSize ||
      20 * 1024 * 1024 * 1024;
    this.pythonBinOverride = options.pythonBin !== undefined ? options.pythonBin : null;
    this.bridgeScriptPath = options.bridgeScriptPath || BRIDGE_SCRIPT_PATH;
    this.thumbRegistry = options.thumbRegistry || savetikProvider.registry;
    this.maxConcurrentJobs = options.maxConcurrentJobs || 2;
    this.maxActiveJobsPerClient = options.maxActiveJobsPerClient || 2;
    this.githubRepo = options.githubRepo || process.env.GITHUB_REPO || 'mdmy20/Webclone_for-home-store';
    this._cachedGithubToken = options.githubToken || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null;

    this.jobs = new Map();
    this.activeJobCount = 0;
    this.jobQueue = [];
    this._engineCheckCache = null;

    fs.mkdirSync(this.storageDir, { recursive: true });
    fs.mkdirSync(path.join(this.storageDir, 'jobs'), { recursive: true });
    fs.mkdirSync(path.join(this.storageDir, 'cache'), { recursive: true });

    this._seedDefaultProfilesStore();
  }

  _resolveGitHubToken() {
    if (this._cachedGithubToken !== null) return this._cachedGithubToken;
    try {
      const res = spawnSync('git', ['credential', 'fill'], {
        input: 'protocol=https\nhost=github.com\n\n',
        encoding: 'utf8',
        timeout: 3000,
      });
      if (res.status === 0 && res.stdout) {
        const m = res.stdout.match(/password=([^\r\n]+)/);
        if (m && m[1]) {
          this._cachedGithubToken = m[1].trim();
          return this._cachedGithubToken;
        }
      }
    } catch (_) {}
    this._cachedGithubToken = '';
    return '';
  }

  async deleteGitHubArtifact(artifactId) {
    if (!artifactId) return false;
    const token = this._resolveGitHubToken();
    if (!token || !this.githubRepo) return false;
    try {
      const resp = await fetch(
        `https://api.github.com/repos/${this.githubRepo}/actions/artifacts/${encodeURIComponent(String(artifactId))}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'MDY-AccountPack-Worker',
          },
        }
      );
      return resp.status === 204 || resp.status === 404;
    } catch (_) {
      return false;
    }
  }

  async cleanupGitHubArtifacts(maxAgeMs = 15 * 60 * 1000) {
    const token = this._resolveGitHubToken();
    if (!token || !this.githubRepo) return 0;
    let deletedCount = 0;
    try {
      const resp = await fetch(
        `https://api.github.com/repos/${this.githubRepo}/actions/artifacts?per_page=100`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'MDY-AccountPack-Worker',
          },
        }
      );
      if (!resp.ok) return 0;
      const data = await resp.json();
      const now = Date.now();
      for (const art of data.artifacts || []) {
        if (!art || !String(art.name || '').startsWith('mdy-pack-')) continue;
        const createdMs = Date.parse(art.created_at || '');
        if (!Number.isNaN(createdMs) && now - createdMs >= maxAgeMs) {
          const ok = await this.deleteGitHubArtifact(art.id);
          if (ok) deletedCount += 1;
        }
      }
    } catch (_) {}
    return deletedCount;
  }

  _seedDefaultProfilesStore() {
    const storePath = path.join(this.storageDir, 'profiles.json');
    if (fs.existsSync(storePath)) return;
    try {
      const initialProfiles = {
        version: 1,
        profiles: [
          {
            username: 'carlafayyy',
            user_id: '147479217520361472',
            sec_uid: 'MS4wLjABAAAAB1eZ2rRs_zKCE7Wxo1C3--zLHk1aePiSsRPW_HoSIJVjyQOLCt4kYmQhrW-CuolR',
            directory: 'carlafayyy',
            aliases: [],
          },
          {
            username: 'odreyyysss',
            user_id: '7297810240346178565',
            sec_uid: 'MS4wLjABAAAAE1YnQgsFvVuboa4UTcoPWWikIOhOTx28ZxElzJm0msRBRsNTQ0kOzqgaUHD6q87P',
            directory: 'odreyyysss',
            aliases: [],
          },
        ],
      };
      fs.writeFileSync(storePath, JSON.stringify(initialProfiles, null, 2) + '\n', 'utf8');
    } catch (_) {}
  }

  resolvePythonBin() {
    if (this.pythonBinOverride !== null) {
      return this.pythonBinOverride;
    }
    if (process.env.PYTHON_PATH) {
      return process.env.PYTHON_PATH;
    }
    const tools = detectToolchain();
    return tools.pythonBin || null;
  }

  async checkEngine(force = false) {
    if (this.engine !== 'tt-dlp') {
      throw createAccountError(
        'TT_DLP_NOT_INSTALLED',
        `Unsupported TIKTOK_ACCOUNT_ENGINE: ${this.engine}`,
        503
      );
    }

    const pythonBin = this.resolvePythonBin();
    if (!pythonBin) {
      throw createAccountError(
        'PYTHON_NOT_FOUND',
        'Runtime Python 3.10+ tidak ditemukan di server.',
        503
      );
    }

    if (!fs.existsSync(this.bridgeScriptPath)) {
      throw createAccountError(
        'TT_DLP_NOT_INSTALLED',
        'Bridge script tt-dlp tidak ditemukan di server.',
        503
      );
    }

    if (
      !force &&
      this._engineCheckCache &&
      Date.now() - this._engineCheckCache.checkedAt < 60_000
    ) {
      return this._engineCheckCache.data;
    }

    let proc;
    try {
      proc = await runProcess(pythonBin, [this.bridgeScriptPath, 'check'], {
        timeoutMs: 10_000,
      });
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        throw createAccountError(
          'PYTHON_NOT_FOUND',
          'Executable Python tidak ditemukan di server.',
          503
        );
      }
      throw createAccountError(
        'TT_DLP_NOT_INSTALLED',
        'Gagal memverifikasi instalasi tt-dlp.',
        503
      );
    }

    const parsed = parseBridgeResult(proc.stdout, proc.stderr);
    if (!parsed || !parsed.ok) {
      const code = parsed && parsed.errorCode ? parsed.errorCode : 'TT_DLP_NOT_INSTALLED';
      throw createAccountError(
        code,
        (parsed && parsed.message) || 'Engine tt-dlp belum terpasang.',
        503
      );
    }

    this._engineCheckCache = {
      checkedAt: Date.now(),
      data: {
        pythonBin,
        pythonVersion: parsed.pythonVersion,
        ttDlpVersion: parsed.ttDlpVersion,
      },
    };
    return this._engineCheckCache.data;
  }

  canHandleUsername(rawInput) {
    try {
      normalizeAccountUsername(rawInput);
      return true;
    } catch (_) {
      return false;
    }
  }

  normalizeUsername(rawInput) {
    return normalizeAccountUsername(rawInput);
  }

  _proxyThumbnailUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.startsWith('http')) {
      return null;
    }
    if (this.thumbRegistry && typeof this.thumbRegistry.registerThumbnail === 'function') {
      const token = this.thumbRegistry.registerThumbnail(rawUrl);
      if (token) {
        return `/api/download/thumb/${token}`;
      }
    }
    return null;
  }

  /**
   * Analyze a TikTok account's public profile and posts using tt-dlp.
   */
  async analyzeAccount(rawUsername, options = {}) {
    const username = this.normalizeUsername(rawUsername);
    const engineInfo = await this.checkEngine();

    const mediaType = normalizeMediaType(options.mediaType || options.type || 'all');
    const limit = normalizeLimit(
      options.limit !== undefined ? options.limit : 0,
      this.maxPosts
    );
    const sort = normalizeSort(options.sort || 'latest');
    const analyzeTimeoutMs = Math.min(
      options.timeoutMs || 240_000,
      this.timeoutMs
    );

    logger.info('account_pack_analyze_started', {
      username,
      mediaType,
      limit,
      sort,
      engine: 'tt-dlp',
    });

    const proc = await runProcess(
      engineInfo.pythonBin,
      [
        this.bridgeScriptPath,
        'analyze',
        username,
        mediaType,
        String(limit),
        sort,
        this.storageDir,
        String(this.maxPosts),
      ],
      { timeoutMs: analyzeTimeoutMs }
    );

    if (proc.timedOut) {
      throw createAccountError(
        'SCRAPER_TIMEOUT',
        `Waktu pemindaian akun @${username} habis. Silakan coba lagi.`,
        504
      );
    }

    const result = parseBridgeResult(proc.stdout, proc.stderr);
    if (!result || !result.ok) {
      const code = (result && result.errorCode) || 'SCRAPER_FAILED';
      const statusMap = {
        INVALID_USERNAME: 400,
        ACCOUNT_NOT_FOUND: 404,
        ACCOUNT_PRIVATE: 403,
        NO_PUBLIC_POSTS: 404,
        SCRAPER_TIMEOUT: 504,
        TT_DLP_NOT_INSTALLED: 503,
        PYTHON_NOT_FOUND: 503,
      };
      throw createAccountError(
        code,
        (result && result.message) || `Gagal memindai akun @${username}.`,
        statusMap[code] || 502
      );
    }

    const rawProfile = result.profile || {};
    const proxiedAvatar = this._proxyThumbnailUrl(rawProfile.avatarUrl);

    const profile = {
      username: rawProfile.username || username,
      displayName: rawProfile.displayName || rawProfile.nickname || username,
      nickname: rawProfile.nickname || rawProfile.displayName || username,
      avatar: proxiedAvatar,
      followers:
        typeof rawProfile.followers === 'number' ? rawProfile.followers : null,
      following:
        typeof rawProfile.following === 'number' ? rawProfile.following : null,
      likes: typeof rawProfile.likes === 'number' ? rawProfile.likes : null,
      accountVideoCount:
        typeof rawProfile.accountVideoCount === 'number'
          ? rawProfile.accountVideoCount
          : null,
      verified: Boolean(rawProfile.verified),
      privateAccount: Boolean(rawProfile.privateAccount),
      signature: rawProfile.signature || '',
    };

    const posts = (Array.isArray(result.posts) ? result.posts : []).map(post => {
      const thumb = this._proxyThumbnailUrl(post.thumbnailUrl);
      const createdSec = Number(post.createdAt || 0);
      const postIdStr = String(post.id || post.postId);
      const kind = post.type === 'photo' ? 'photo' : 'video';
      return {
        id: postIdStr,
        postId: postIdStr,
        type: kind,
        mediaType: kind,
        url: post.url || `https://www.tiktok.com/@${profile.username}/${kind}/${postIdStr}`,
        caption: String(post.caption || ''),
        createdAt: createdSec,
        date: createdSec > 0 ? new Date(createdSec * 1000).toISOString() : null,
        duration: Number(post.duration || 0),
        imageCount: kind === 'photo' ? Number(post.imageCount || 1) : 0,
        thumbnail: thumb,
        stats: post.stats || { views: 0, likes: 0, comments: 0, shares: 0 },
      };
    });

    const summary = {
      total: posts.length,
      videos: posts.filter(p => p.type === 'video').length,
      photos: posts.filter(p => p.type === 'photo').length,
      discoveredTotal: Number(
        (result.summary && result.summary.discoveredTotal) || posts.length
      ),
      discoveredVideos: Number(
        (result.summary && result.summary.discoveredVideos) ||
          posts.filter(p => p.type === 'video').length
      ),
      discoveredPhotos: Number(
        (result.summary && result.summary.discoveredPhotos) ||
          posts.filter(p => p.type === 'photo').length
      ),
    };
    profile.postsCount = summary.total;

    logger.info('account_pack_analyze_completed', {
      username: profile.username,
      total: summary.total,
      videos: summary.videos,
      photos: summary.photos,
    });

    return {
      success: true,
      platform: 'tiktok',
      engine: 'tt-dlp',
      username: profile.username,
      profile,
      posts,
      summary,
      stats: summary,
    };
  }

  /**
   * Create and enqueue a real background Account Media Pack ZIP job.
   */
  async createPackJob(params = {}) {
    const username = this.normalizeUsername(params.username);
    await this.checkEngine();

    const mediaType = normalizeMediaType(params.mediaType || params.type || 'all');
    const limit = normalizeLimit(
      params.limit !== undefined ? params.limit : 0,
      this.maxPosts
    );
    const sort = normalizeSort(params.sort || 'latest');
    const clientHash = String(params.clientHash || 'anon');

    let selectedPostIds = [];
    if (Array.isArray(params.selectedPostIds)) {
      selectedPostIds = params.selectedPostIds
        .map(id => String(id || '').trim())
        .filter(Boolean);
      for (const pid of selectedPostIds) {
        if (!POST_ID_REGEX.test(pid)) {
          throw createAccountError(
            'BAD_REQUEST',
            `Invalid TikTok post ID in selection: ${pid}`,
            400
          );
        }
      }
      selectedPostIds = Array.from(new Set(selectedPostIds)).slice(0, this.maxPosts);
    }

    // Check active jobs for this client
    let clientActive = 0;
    for (const existing of this.jobs.values()) {
      if (
        existing.clientHash === clientHash &&
        existing.status !== 'completed' &&
        existing.status !== 'failed'
      ) {
        clientActive += 1;
      }
    }
    if (clientActive >= this.maxActiveJobsPerClient) {
      throw createAccountError(
        'TOO_MANY_ACTIVE_JOBS',
        'Anda masih memiliki proses pembuatan ZIP yang sedang berjalan. Harap tunggu hingga selesai.',
        429
      );
    }

    const jobId = `apk_${crypto.randomBytes(16).toString('base64url')}`;
    const jobDir = path.join(this.storageDir, 'jobs', jobId);
    fs.mkdirSync(jobDir, { recursive: true });

    const now = Date.now();
    const job = {
      jobId,
      username,
      mediaType,
      limit,
      sort,
      selectedPostIds,
      clientHash,
      jobDir,
      status: 'queued',
      totalPosts: selectedPostIds.length > 0 ? selectedPostIds.length : limit,
      processedPosts: 0,
      downloadedFiles: 0,
      failedFiles: 0,
      videosDownloaded: 0,
      photosDownloaded: 0,
      totalMediaBytes: 0,
      progress: 0,
      zipPath: null,
      zipFilename: null,
      zipSize: 0,
      error: null,
      createdAt: now,
      updatedAt: now,
      expiresAt: now + config.fileExpirationMs,
    };

    this.jobs.set(jobId, job);
    this._persistJobStatus(job);

    this.jobQueue.push(jobId);
    setImmediate(() => this._pumpQueue());

    return {
      success: true,
      jobId,
      status: 'queued',
    };
  }

  _persistJobStatus(job) {
    try {
      if (!fs.existsSync(job.jobDir)) {
        fs.mkdirSync(job.jobDir, { recursive: true });
      }
      const statusFile = path.join(job.jobDir, 'status.json');
      const publicData = this._formatJobStatus(job);
      fs.writeFileSync(statusFile, JSON.stringify(publicData, null, 2), 'utf8');
    } catch (_) {}
  }

  _resolveStageText(job) {
    if (job.stageText) return job.stageText;
    switch (job.status) {
      case 'queued':
      case 'scanning_profile':
      case 'collecting_posts':
        return 'Mengambil postingan...';
      case 'downloading':
      case 'downloading_videos':
      case 'downloading_photos':
        return `Mengunduh media ${job.processedPosts || 0} / ${job.totalPosts || 0}...`;
      case 'creating_zip':
        return 'Membuat ZIP...';
      case 'uploading_artifact':
        return 'Menyiapkan download...';
      case 'completed':
        return 'Selesai';
      case 'failed':
        return (job.error && job.error.message) || 'Gagal memproses paket.';
      default:
        return 'Memproses...';
    }
  }

  _formatJobStatus(job) {
    return {
      success: true,
      jobId: job.jobId,
      username: job.username,
      status: job.status,
      stageText: this._resolveStageText(job),
      totalPosts: job.totalPosts,
      processedPosts: job.processedPosts,
      completedPosts: job.completedPosts || 0,
      failedPosts: job.failedPosts || 0,
      retryingCount: job.retryingCount || 0,
      discoveredPosts: job.discoveredPosts || job.totalPosts || 0,
      discoveredVideos: job.discoveredVideos || 0,
      discoveredPhotos: job.discoveredPhotos || 0,
      discoveredCarousels: job.discoveredCarousels || 0,
      downloadedFiles: job.downloadedFiles,
      failedFiles: job.failedFiles,
      videosDownloaded: job.videosDownloaded,
      photosDownloaded: job.photosDownloaded,
      singlePhotosDownloaded: job.singlePhotosDownloaded || (job.manifest && job.manifest.singlePhotosDownloaded) || 0,
      slideshowPosts: job.slideshowPosts || (job.manifest && job.manifest.slideshowPosts) || 0,
      slideshowImagesDownloaded: job.slideshowImagesDownloaded || (job.manifest && job.manifest.slideshowImagesDownloaded) || 0,
      totalMediaFiles: job.totalMediaFiles || job.downloadedFiles || 0,
      progress: job.progress,
      zipFilename: job.zipFilename || null,
      zipFileName: job.zipFilename || null,
      zipSize: job.zipSize || 0,
      downloadUrl:
        job.status === 'completed'
          ? `/api/account-pack/${encodeURIComponent(job.jobId)}/download`
          : null,
      expiresAt: job.expiresAt,
      error: job.error || null,
      manifest: job.manifest || null,
    };
  }

  _pumpQueue() {
    while (
      this.activeJobCount < this.maxConcurrentJobs &&
      this.jobQueue.length > 0
    ) {
      const nextJobId = this.jobQueue.shift();
      const job = this.jobs.get(nextJobId);
      if (!job || job.status !== 'queued') continue;

      this.activeJobCount += 1;
      this._runJob(job).finally(() => {
        this.activeJobCount = Math.max(0, this.activeJobCount - 1);
        this._pumpQueue();
      });
    }
  }

  async _runJob(job) {
    try {
      const engineInfo = await this.checkEngine();
      const reqConfigPath = path.join(job.jobDir, 'request.json');
      const reqPayload = {
        jobId: job.jobId,
        username: job.username,
        mediaType: job.mediaType,
        limit: job.limit,
        sort: job.sort,
        selectedPostIds: job.selectedPostIds,
        storageDir: this.storageDir,
        jobDir: job.jobDir,
        maxPosts: this.maxPosts,
        maxZipBytes: this.maxZipBytes,
        concurrency: 4,
      };
      fs.writeFileSync(reqConfigPath, JSON.stringify(reqPayload, null, 2), 'utf8');

      job.status = 'scanning_profile';
      job.stageText = 'Mengambil postingan...';
      job.progress = 5;
      job.updatedAt = Date.now();
      this._persistJobStatus(job);

      const proc = await runProcess(
        engineInfo.pythonBin,
        [this.bridgeScriptPath, 'download_pack', reqConfigPath],
        {
          timeoutMs: this.timeoutMs,
          onStdoutLine: line => {
            const trimmed = String(line || '').trim();
            if (!trimmed.startsWith('PROGRESS:')) return;
            try {
              const p = JSON.parse(trimmed.slice('PROGRESS:'.length));
              if (
                p.status &&
                PACK_STAGES.includes(p.status) &&
                p.status !== 'completed' &&
                p.status !== 'failed'
              ) {
                job.status = p.status;
              }
              if (typeof p.stageText === 'string' && p.stageText) {
                job.stageText = p.stageText;
              }
              if (typeof p.totalPosts === 'number') job.totalPosts = p.totalPosts;
              if (typeof p.processedPosts === 'number') job.processedPosts = p.processedPosts;
              if (typeof p.completedPosts === 'number') job.completedPosts = p.completedPosts;
              if (typeof p.failedPosts === 'number') job.failedPosts = p.failedPosts;
              if (typeof p.retryingCount === 'number') job.retryingCount = p.retryingCount;
              if (typeof p.discoveredPosts === 'number') job.discoveredPosts = p.discoveredPosts;
              if (typeof p.discoveredVideos === 'number') job.discoveredVideos = p.discoveredVideos;
              if (typeof p.discoveredPhotos === 'number') job.discoveredPhotos = p.discoveredPhotos;
              if (typeof p.discoveredCarousels === 'number') job.discoveredCarousels = p.discoveredCarousels;
              if (typeof p.downloadedFiles === 'number') job.downloadedFiles = p.downloadedFiles;
              if (typeof p.failedFiles === 'number') job.failedFiles = p.failedFiles;
              if (typeof p.progress === 'number') {
                job.progress = Math.max(0, Math.min(99, Math.round(p.progress)));
              }
              job.updatedAt = Date.now();
              this._persistJobStatus(job);
            } catch (_) {}
          },
        }
      );

      if (proc.timedOut) {
        job.status = 'failed';
        job.error = {
          code: 'SCRAPER_TIMEOUT',
          message: 'Waktu pemrosesan paket media habis.',
        };
        job.updatedAt = Date.now();
        this._persistJobStatus(job);
        return;
      }

      const result = parseBridgeResult(proc.stdout, proc.stderr);
      if (!result || !result.ok) {
        const code = (result && result.errorCode) || 'MEDIA_DOWNLOAD_FAILED';
        job.status = 'failed';
        job.error = {
          code,
          message:
            (result && result.message) ||
            'Gagal mengunduh dan membuat paket ZIP untuk akun ini.',
        };
        job.updatedAt = Date.now();
        this._persistJobStatus(job);
        logger.warn('account_pack_job_failed', {
          jobId: job.jobId,
          username: job.username,
          errorCode: code,
        });
        return;
      }

      const zipPath = result.zipPath;
      if (!zipPath || !fs.existsSync(zipPath)) {
        job.status = 'failed';
        job.error = {
          code: 'ZIP_CREATION_FAILED',
          message: 'File ZIP tidak ditemukan setelah pembuatan selesai.',
        };
        job.updatedAt = Date.now();
        this._persistJobStatus(job);
        return;
      }

      const stat = fs.statSync(zipPath);
      if (!stat.isFile() || stat.size < 22) {
        job.status = 'failed';
        job.error = {
          code: 'ZIP_CREATION_FAILED',
          message: 'File ZIP kosong atau rusak.',
        };
        job.updatedAt = Date.now();
        this._persistJobStatus(job);
        return;
      }

      // Check ZIP magic header (PK\x03\x04 or PK\x05\x06)
      const fd = fs.openSync(zipPath, 'r');
      const header = Buffer.alloc(4);
      fs.readSync(fd, header, 0, 4, 0);
      fs.closeSync(fd);
      if (header[0] !== 0x50 || header[1] !== 0x4b) {
        job.status = 'failed';
        job.error = {
          code: 'ZIP_CREATION_FAILED',
          message: 'Header arsip ZIP tidak valid.',
        };
        job.updatedAt = Date.now();
        this._persistJobStatus(job);
        return;
      }

      // Remove request.json now that ZIP is ready
      try {
        if (fs.existsSync(reqConfigPath)) fs.rmSync(reqConfigPath, { force: true });
      } catch (_) {}

      const timing = result.timing || { scan: 0, download: 0, zip: 0, artifact: 0, total: 0 };
      job.username = result.username || job.username;
      job.status = 'completed';
      job.stageText = 'Selesai';
      job.totalPosts = Number(result.totalPosts || job.totalPosts);
      job.processedPosts = Number(result.processedPosts || job.totalPosts);
      job.completedPosts = Number(result.completedPosts || job.completedPosts || 0);
      job.failedPosts = Number(result.failedPosts || job.failedPosts || 0);
      job.retryingCount = Number(result.retryingCount || job.retryingCount || 0);
      job.discoveredVideos = Number(result.discoveredVideos || 0);
      job.discoveredPhotos = Number(result.discoveredPhotos || 0);
      job.discoveredCarousels = Number(result.discoveredCarousels || 0);
      job.manifest = result.manifest || null;
      job.downloadedFiles = Number(result.downloadedFiles || 0);
      job.failedFiles = Number(result.failedFiles || 0);
      job.videosDownloaded = Number(result.videosDownloaded || 0);
      job.photosDownloaded = Number(result.photosDownloaded || 0);
      job.totalMediaBytes = Number(result.totalMediaBytes || 0);
      job.progress = 100;
      job.zipPath = zipPath;
      job.zipFilename = result.zipFilename || path.basename(zipPath);
      job.zipSize = stat.size;
      job.timing = timing;
      job.updatedAt = Date.now();
      job.expiresAt = Date.now() + Math.min(config.fileExpirationMs || 900000, 15 * 60 * 1000);
      this._persistJobStatus(job);

      logger.info('account_pack_job_completed', {
        jobId: job.jobId,
        username: job.username,
        downloadedFiles: job.downloadedFiles,
        failedFiles: job.failedFiles,
        zipSize: job.zipSize,
        timing: `scan: ${timing.scan}s | download: ${timing.download}s | zip: ${timing.zip}s | artifact: ${timing.artifact || 0}s | total: ${timing.total}s`,
      });
    } catch (err) {
      job.status = 'failed';
      job.error = {
        code: err.code || 'SCRAPER_FAILED',
        message: err.message || 'Terjadi kesalahan saat memproses paket akun.',
      };
      job.updatedAt = Date.now();
      this._persistJobStatus(job);
    }
  }

  getJobStatus(jobId, clientHash = null) {
    if (!jobId || !JOB_ID_REGEX.test(String(jobId))) {
      throw createAccountError('JOB_NOT_FOUND', 'Job tidak ditemukan.', 404);
    }
    const job = this.jobs.get(jobId);
    if (!job) {
      throw createAccountError('JOB_NOT_FOUND', 'Job tidak ditemukan.', 404);
    }
    if (clientHash && job.clientHash && job.clientHash !== clientHash) {
      throw createAccountError('JOB_NOT_FOUND', 'Job tidak ditemukan.', 404);
    }
    return this._formatJobStatus(job);
  }

  getJobForDownload(jobId, clientHash = null) {
    if (!jobId || !JOB_ID_REGEX.test(String(jobId))) {
      throw createAccountError('JOB_NOT_FOUND', 'Job tidak ditemukan.', 404);
    }
    const job = this.jobs.get(jobId);
    if (!job) {
      throw createAccountError('JOB_NOT_FOUND', 'Job tidak ditemukan.', 404);
    }
    if (clientHash && job.clientHash && job.clientHash !== clientHash) {
      throw createAccountError('JOB_NOT_FOUND', 'Job tidak ditemukan.', 404);
    }
    if (job.status === 'failed') {
      throw createAccountError(
        (job.error && job.error.code) || 'MEDIA_DOWNLOAD_FAILED',
        (job.error && job.error.message) || 'Job gagal diproses.',
        502
      );
    }
    if (job.status !== 'completed' || !job.zipPath) {
      throw createAccountError(
        'DOWNLOAD_NOT_READY',
        'File ZIP masih sedang diproses dan belum siap diunduh.',
        409
      );
    }
    if (Date.now() > job.expiresAt || !fs.existsSync(job.zipPath)) {
      throw createAccountError(
        'DOWNLOAD_EXPIRED',
        'Tautan unduhan ZIP telah kedaluwarsa. Silakan buat ulang paket.',
        410
      );
    }
    return {
      jobId: job.jobId,
      username: job.username,
      zipPath: job.zipPath,
      zipFilename: job.zipFilename,
      zipSize: job.zipSize,
      downloadedFiles: job.downloadedFiles,
      failedFiles: job.failedFiles,
      artifactId: job.artifactId || null,
    };
  }

  async completeAndCleanupJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    if (job.artifactId) {
      await this.deleteGitHubArtifact(job.artifactId);
    }
    try {
      if (job.zipPath && fs.existsSync(job.zipPath)) {
        fs.rmSync(job.zipPath, { force: true });
      }
      if (job.jobDir && fs.existsSync(job.jobDir)) {
        fs.rmSync(job.jobDir, { recursive: true, force: true });
      }
      if (job.workDir && fs.existsSync(job.workDir)) {
        fs.rmSync(job.workDir, { recursive: true, force: true });
      }
    } catch (_) {}
    this.jobs.delete(jobId);
    return true;
  }

  cleanupExpiredJobs(now = Date.now()) {
    let removedJobs = 0;
    for (const [jobId, job] of this.jobs.entries()) {
      const isTerminal = job.status === 'completed' || job.status === 'failed';
      if (isTerminal && now >= job.expiresAt) {
        if (job.artifactId) {
          this.deleteGitHubArtifact(job.artifactId).catch(() => {});
        }
        try {
          if (job.jobDir && fs.existsSync(job.jobDir)) {
            fs.rmSync(job.jobDir, { recursive: true, force: true });
          }
          if (job.workDir && fs.existsSync(job.workDir)) {
            fs.rmSync(job.workDir, { recursive: true, force: true });
          }
          if (job.zipPath && fs.existsSync(job.zipPath)) {
            fs.rmSync(job.zipPath, { force: true });
          }
        } catch (_) {}
        this.jobs.delete(jobId);
        removedJobs += 1;
      }
    }

    // Also clean up stale cache files older than 30 minutes
    const cacheDir = path.join(this.storageDir, 'cache');
    if (fs.existsSync(cacheDir)) {
      try {
        for (const name of fs.readdirSync(cacheDir)) {
          const full = path.join(cacheDir, name);
          const st = fs.statSync(full);
          if (now - st.mtimeMs > 30 * 60 * 1000) {
            fs.rmSync(full, { force: true });
          }
        }
      } catch (_) {}
    }

    // Background fallback cleanup for any stale GitHub Actions Artifacts
    this.cleanupGitHubArtifacts().catch(() => {});

    return removedJobs;
  }

  // AccountDownloaderProvider interface methods
  async getProfile(rawUsername) {
    const res = await this.analyzeAccount(rawUsername, { limit: 10 });
    return res.profile;
  }

  async getPosts(rawUsername, options = {}) {
    const res = await this.analyzeAccount(rawUsername, options);
    return res.posts;
  }
}

const { TiktokApiDiscoveryProvider } = require('./tiktok_api_provider');

const accountProvider = new TikTokAccountProvider();

module.exports = {
  TikTokAccountProvider,
  TiktokApiDiscoveryProvider,
  accountProvider,
  normalizeAccountUsername,
  normalizeMediaType,
  normalizeLimit,
  normalizeSort,
  ALLOWED_LIMITS,
  ALLOWED_TYPES,
  ALLOWED_SORTS,
  PACK_STAGES,
};
