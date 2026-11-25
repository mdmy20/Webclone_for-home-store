'use strict';

/**
 * Tiksavegram HTTP API & Static Application Server.
 *
 * Implements the versioned REST API (/api/v1/*):
 *  - POST   /api/v1/analyze
 *  - POST   /api/v1/jobs
 *  - GET    /api/v1/jobs/:id
 *  - DELETE /api/v1/jobs/:id
 *  - GET    /api/v1/download/:token
 *  - GET    /api/v1/thumbnail/:mediaId
 *  - GET    /api/v1/health
 *  - GET    /api/v1/sources
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const config = require('./config');
const logger = require('./logger');
const { getDb } = require('./db');
const { AppError, ERROR_CATALOG, toAppError } = require('./errors');
const {
  validateAndNormalizeUrl,
  sanitizeFilename,
  getClientIp,
  hashClientIp,
  RateLimiter,
} = require('./security');
const { detectToolchain } = require('./tooling');
const { sourceDetector } = require('./adapters');
const { MediaWorker } = require('./worker');
const { CleanupWorker } = require('./cleanup');
const {
  savetikProvider: defaultSavetikProvider,
  isAllowedUpstreamMediaUrl,
  resolveMediaExtension,
  buildCustomFilename,
} = require('./providers/savetik');
const { accountProvider: defaultAccountProvider } = require('./providers/account');
const { igAccountPackProvider: defaultIgAccountProvider } = require('./providers/instagram/account_pack');
const { instagramProvider: defaultInstagramProvider } = require('./providers/instagram');
const { youtubeProvider: defaultYoutubeProvider } = require('./providers/youtube');
const { fetchMediaService } = require('./providers/fetch_media');
const { isPeachrUrl, analyzePeachr, logFetch } = require('./providers/peachrProvider');
const { analyzeUniversalFetch, resolveFreshEpornerCdnUrl } = require('./providers/universalFetchProvider');
const { AHM7Provider } = require('./providers/ahm7');
const { sharedStreamRegistry, getExtractorForUrl } = require('./extractors');
const { Readable } = require('node:stream');
const studioHandlers = require('./media-studio/api-handlers');
const editorGateway = require('./video_editor_gateway');
const aiClipHandlers = require('./ai-clip-studio/api-handlers');
const terapikpakProvider = require('./providers/terapikpakProvider');

const PUBLIC_DIR = path.join(config.rootDir, 'public');

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'sha256-vSL5BD8aA0e9PWaTp33VGgYMHjLy5UqiBXu3u/XpMzY=' 'sha256-kbAVBeic5+Ena6NKsX+OacFgRaKqwnxp9kbvXpYC1hY=' https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.google.com https://*.doubleclick.net https://*.googleadservices.com https://*.gstatic.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https://*.googlesyndication.com https://*.google.com https://*.doubleclick.net https://*.googleadservices.com https://www.googleapis.com https://oauth2.googleapis.com https://login.microsoftonline.com https://graph.microsoft.com https: http://localhost:* http://127.0.0.1:*",
      "frame-src https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com",
      "media-src 'self' blob:",
      "font-src 'self' data: https://fonts.gstatic.com",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  );
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

function readJsonBody(req, maxBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];

    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new AppError('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new AppError('BAD_REQUEST', 'Request body must be a JSON object.'));
          return;
        }
        resolve(parsed);
      } catch (_) {
        reject(new AppError('BAD_REQUEST', 'Malformed JSON request body.'));
      }
    });

    req.on('error', err => reject(err));
  });
}

function formatMediaResponse(row) {
  const plan = typeof row.plan_json === 'string' ? JSON.parse(row.plan_json) : row.plan_json;
  const adapter = sourceDetector.getAdapterById(row.source);
  return {
    mediaId: row.id,
    source: {
      id: adapter.id,
      name: adapter.name,
    },
    title: row.title || 'Untitled Media',
    author: row.author || adapter.name,
    duration: row.duration,
    thumbnailUrl: row.thumbnail_url ? `/api/v1/thumbnail/${row.id}` : null,
    mediaType: row.media_type,
    maxHeight: plan.maxHeight,
    qualities: plan.qualities.map(q => ({
      id: q.id,
      height: q.height,
      label: q.label,
      badge: q.badge,
      displayLabel: q.displayLabel,
      available: q.available,
      reason: q.reason || null,
      estimatedSize: q.estimatedSize || null,
    })),
    formats: plan.formats.map(f => ({
      id: f.id,
      label: f.label,
      type: f.type,
      mime: f.mime,
      available: f.available,
    })),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

function formatJobResponse(job) {
  const adapter = sourceDetector.getAdapterById(job.source);
  const qualityLabel =
    job.container === 'mp3'
      ? 'AUDIO'
      : job.resolved_quality
        ? `${job.resolved_quality}P`
        : job.output_height
          ? `${job.output_height}P`
          : 'AUTO';

  const base = {
    jobId: job.id,
    mediaId: job.media_id,
    source: {
      id: adapter.id,
      name: adapter.name,
    },
    title: job.title || 'Media Download',
    status: job.status,
    stageDetail: job.stage_detail || null,
    progress: job.progress === null || job.progress === undefined ? null : Number(job.progress),
    requestedQuality: job.requested_quality,
    resolvedQuality: job.resolved_quality,
    qualityLabel,
    format: String(job.container || 'mp4').toUpperCase(),
    container: job.container,
    createdAt: job.created_at,
    updatedAt: job.updated_at,
    startedAt: job.started_at,
    finishedAt: job.finished_at,
    expiresAt: job.expires_at,
    error: job.error_code
      ? {
          code: job.error_code,
          message: job.error_message || 'The media could not be processed.',
        }
      : null,
    download: null,
  };

  if (job.status === 'READY' && job.download_token) {
    base.download = {
      token: job.download_token,
      url: `/api/v1/download/${job.download_token}`,
      filename: job.output_filename || sanitizeFilename(job.title || 'media', job.container),
      format: String(job.container || 'mp4').toUpperCase(),
      container: job.container,
      quality: qualityLabel,
      width: job.output_width || null,
      height: job.output_height || null,
      size: job.output_size || 0,
      mime: job.output_mime || 'application/octet-stream',
      expiresAt: job.expires_at,
    };
  }

  return base;
}

function classifyUrlPlatform(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return 'other';
  const trimmed = rawUrl.trim();
  if (/^@[A-Za-z0-9_.-]+$/.test(trimmed)) return 'tiktok';

  let hostname = '';
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    hostname = new URL(withProto).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch (_) {
    return 'other';
  }

  if (
    hostname === 'tiktok.com' ||
    hostname.endsWith('.tiktok.com') ||
    hostname === 'vm.tiktok.com' ||
    hostname === 'vt.tiktok.com' ||
    hostname === 'm.tiktok.com'
  ) {
    return 'tiktok';
  }

  if (
    hostname === 'instagram.com' ||
    hostname.endsWith('.instagram.com') ||
    hostname === 'instagr.am' ||
    hostname.endsWith('.instagr.am') ||
    hostname === 'ddinstagram.com' ||
    hostname.endsWith('.ddinstagram.com')
  ) {
    return 'instagram';
  }

  if (
    hostname === 'threads.net' ||
    hostname.endsWith('.threads.net') ||
    hostname === 'threads.com' ||
    hostname.endsWith('.threads.com')
  ) {
    return 'threads';
  }

  if (
    hostname === 'snapchat.com' ||
    hostname.endsWith('.snapchat.com') ||
    hostname === 'story.snapchat.com'
  ) {
    return 'snapchat';
  }

  if (
    hostname === 'youtube.com' ||
    hostname.endsWith('.youtube.com') ||
    hostname === 'youtu.be' ||
    hostname === 'music.youtube.com' ||
    hostname === 'm.youtube.com' ||
    hostname === 'youtube-nocookie.com'
  ) {
    return 'youtube';
  }

  if (
    hostname === 'twitter.com' ||
    hostname === 'x.com' ||
    hostname.endsWith('.twitter.com') ||
    hostname.endsWith('.x.com') ||
    hostname === 'fxtwitter.com' ||
    hostname === 'vxtwitter.com' ||
    hostname === 'fixupx.com'
  ) {
    return 'x';
  }
  if (
    hostname === 'reddit.com' ||
    hostname === 'redd.it' ||
    hostname === 'v.redd.it' ||
    hostname.endsWith('.reddit.com')
  ) {
    return 'reddit';
  }
  if (hostname === 'facebook.com' || hostname === 'fb.watch' || hostname.endsWith('.facebook.com')) {
    return 'facebook';
  }

  return 'other';
}

function createAppServer(options = {}) {
  const startWorkers = options.startWorkers !== false;
  const rateLimiter = new RateLimiter(options.rateLimitWindowMs || config.rateLimitWindowMs);
  const mediaWorker = new MediaWorker(options.workerOptions || {});
  const cleanupWorker = new CleanupWorker(options.cleanupOptions || {});
  const activeSavetikProvider = options.savetikProvider || defaultSavetikProvider;
  const activeAccountProvider = options.accountProvider || defaultAccountProvider;
  const activeIgAccountProvider = options.igAccountProvider || defaultIgAccountProvider;
  const activeInstagramProvider = options.instagramProvider || defaultInstagramProvider;
  activeInstagramProvider.registry = activeSavetikProvider.registry;
  const activeYoutubeProvider = options.youtubeProvider || defaultYoutubeProvider;
  activeYoutubeProvider.registry = activeSavetikProvider.registry;
  const activeAhm7Provider =
    options.ahm7Provider || new AHM7Provider({ registry: activeSavetikProvider.registry });

  if (startWorkers) {
    mediaWorker.start();
    cleanupWorker.start();
  }

  function logSavetikEvent({ username = 'unknown', type = 'video', quality = 'hd', status = 'success' }) {
    const block = [
      '[DOWNLOAD]',
      'platform=tiktok',
      `username=${username}`,
      `type=${type}`,
      `quality=${quality}`,
      'provider=savetik',
      `status=${status}`,
    ].join('\n');
    if (process.env.LOG_LEVEL !== 'silent') {
      process.stdout.write(`${block}\n`);
    }
    logger.info('savetik_download', {
      platform: 'tiktok',
      username,
      type,
      quality,
      provider: 'savetik',
      status,
    });
  }



  function toSavetikAppError(err) {
    if (err instanceof AppError) return err;
    if (err && err.code) {
      if (err.code === 'INVALID_URL') {
        return new AppError('INVALID_URL', err.message || 'Please enter a valid TikTok URL.');
      }
      if (err.code === 'TIKTOK_NO_MEDIA') {
        return new AppError(
          'TIKTOK_NO_MEDIA',
          err.message || 'Media TikTok tidak ditemukan atau akun bersifat privat.'
        );
      }
      if (err.code === 'MEDIA_NOT_FOUND') {
        return new AppError('MEDIA_NOT_FOUND', err.message || 'No downloadable media was found.');
      }
      if (err.code === 'QUALITY_UNAVAILABLE') {
        return new AppError(
          'QUALITY_UNAVAILABLE',
          err.message || 'The selected quality is no longer available.'
        );
      }
      if (err.code === 'TIKTOK_TIMEOUT') {
        return new AppError(
          'TIKTOK_TIMEOUT',
          err.message || 'Koneksi ke penyedia TikTok melebihi batas waktu. Silakan coba lagi.'
        );
      }
      if (err.code === 'TIKTOK_RATE_LIMITED') {
        return new AppError(
          'TIKTOK_RATE_LIMITED',
          err.message || 'Terlalu banyak permintaan ke TikTok saat ini. Silakan tunggu sebentar.'
        );
      }
      if (err.code === 'TIKTOK_PARSE_ERROR') {
        return new AppError(
          'TIKTOK_PARSE_ERROR',
          err.message || 'Gagal membaca respons media TikTok. Silakan coba lagi.'
        );
      }
      if (err.code === 'TIKTOK_PROVIDER_ERROR') {
        return new AppError(
          'PROVIDER_ERROR',
          'Unable to process this TikTok URL right now.'
        );
      }
      if (err.code === 'PROVIDER_ERROR') {
        return new AppError(
          'PROVIDER_ERROR',
          err.message || 'Unable to process this TikTok URL right now.'
        );
      }
    }
    return new AppError(
      'PROVIDER_ERROR',
      'Unable to process this TikTok URL right now.'
    );
  }

  /**
   * Stream media from SaveTik upstream CDN through the backend download proxy with
   * custom filename `mdy.web.id/<username>/<random8>.<extension>` and chunked streaming.
   */
  async function streamSavetikProxyMedia(req, res, streamEntry) {
    if (streamEntry && streamEntry.localFilePath && fs.existsSync(streamEntry.localFilePath)) {
      const stat = fs.statSync(streamEntry.localFilePath);
      const totalBytes = stat.size;
      const fileInfo = buildCustomFilename(streamEntry.username || '@youtube', streamEntry.targetFormat || 'mp4');
      const mimeType = streamEntry.mediaKind === 'audio' ? 'audio/mpeg' : 'video/mp4';

      res.statusCode = 200;
      res.setHeader('Content-Type', mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${fileInfo.displayFilename}"`
      );
      res.setHeader('X-Display-Filename', fileInfo.displayFilename);
      res.setHeader('X-Filesystem-Filename', fileInfo.filesystemFilename || fileInfo.fallbackFilename);
      res.setHeader('X-Fallback-Filename', fileInfo.fallbackFilename);
      res.setHeader('X-Storage-Key', fileInfo.storageKey);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Length', String(totalBytes));

      const fileStream = fs.createReadStream(streamEntry.localFilePath);
      fileStream.pipe(res);
      const cleanup = () => {
        try {
          if (fs.existsSync(streamEntry.localFilePath)) {
            fs.unlinkSync(streamEntry.localFilePath);
          }
        } catch (_) {}
      };
      res.on('finish', cleanup);
      res.on('close', cleanup);
      return;
    }

    if (!streamEntry || !isAllowedUpstreamMediaUrl(streamEntry.targetUrl)) {
      throw new AppError('PROVIDER_ERROR', 'Unable to process this TikTok URL right now.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60_000);

    try {
      const upstreamHeaders = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*',
      };
      try {
        const u = new URL(streamEntry.targetUrl);
        const h = u.hostname.toLowerCase();
        if (h.includes('tiktok') || h.includes('byteoversea') || h.includes('ibytedtos')) {
          upstreamHeaders.Referer = 'https://www.tiktok.com/';
        } else if (h.includes('snapcdn') || h.includes('tik-cdn')) {
          upstreamHeaders.Referer = 'https://savetik.co/';
        } else if (h.includes('beubagah') || h.includes('snapinsta') || h.includes('snapcdn.cc')) {
          upstreamHeaders.Referer = 'https://snapinsta.lc/';
        } else if (h.includes('instagram') || h.includes('cdninstagram') || h.includes('fbcdn')) {
          upstreamHeaders.Referer = 'https://www.instagram.com/';
        } else if (h.includes('twitter') || h.includes('twimg') || h.includes('x.com')) {
          upstreamHeaders.Referer = 'https://x.com/';
        } else if (h.includes('reddit') || h.includes('redd.it')) {
          upstreamHeaders.Referer = 'https://www.reddit.com/';
        } else if (h.includes('snapchat')) {
          upstreamHeaders.Referer = 'https://www.snapchat.com/';
        } else if (h.includes('threads')) {
          upstreamHeaders.Referer = 'https://www.threads.net/';
        }
      } catch (_) {}

      if (req.headers.range && /^bytes=\d*-\d*$/.test(req.headers.range)) {
        upstreamHeaders.Range = req.headers.range;
      }

      const upstream = await fetch(streamEntry.targetUrl, {
        method: 'GET',
        headers: upstreamHeaders,
        redirect: 'follow',
        signal: controller.signal,
      });

      if (!upstream.ok || !upstream.body) {
        logSavetikEvent({
          username: streamEntry.username,
          type: streamEntry.mediaKind,
          quality: streamEntry.quality,
          status: 'error',
        });
        throw new AppError('PROVIDER_ERROR', 'Unable to process this TikTok URL right now.');
      }

      const totalBytes = Number(upstream.headers.get('content-length') || 0) || null;
      if (totalBytes && totalBytes > config.maxFileSize) {
        try {
          await upstream.body.cancel();
        } catch (_) {}
        throw new AppError('FILE_TOO_LARGE');
      }

      const nodeStream = Readable.fromWeb(upstream.body);
      const iterator = nodeStream[Symbol.asyncIterator]();

      // Peek at the first chunk so we can verify magic bytes & MIME type before sending headers
      const firstStep = await iterator.next();
      const firstChunk = firstStep.done ? Buffer.alloc(0) : Buffer.from(firstStep.value);

      const resolved = resolveMediaExtension({
        contentType: upstream.headers.get('content-type') || '',
        firstChunk,
        fallbackType: streamEntry.mediaKind,
      });

      const fileInfo = buildCustomFilename(streamEntry.username, resolved.ext);

      res.statusCode = upstream.status === 206 ? 206 : 200;
      res.setHeader('Content-Type', resolved.mime);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${fileInfo.displayFilename}"`
      );
      res.setHeader('X-Display-Filename', fileInfo.displayFilename);
      res.setHeader('X-Filesystem-Filename', fileInfo.filesystemFilename || fileInfo.fallbackFilename);
      res.setHeader('X-Fallback-Filename', fileInfo.fallbackFilename);
      res.setHeader('X-Storage-Key', fileInfo.storageKey);
      res.setHeader('Cache-Control', 'private, no-store');

      if (totalBytes) {
        res.setHeader('Content-Length', String(totalBytes));
      }
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) {
        res.setHeader('Content-Range', contentRange);
      }

      if (req.method === 'HEAD') {
        try {
          await upstream.body.cancel();
        } catch (_) {}
        res.end();
        return;
      }

      let bytesSent = 0;
      if (firstChunk.length > 0) {
        bytesSent += firstChunk.length;
        if (!res.write(firstChunk)) {
          await new Promise(resolve => res.once('drain', resolve));
        }
      }

      while (true) {
        const step = await iterator.next();
        if (step.done) break;
        const chunk = Buffer.from(step.value);
        bytesSent += chunk.length;
        if (bytesSent > config.maxFileSize) {
          res.destroy();
          return;
        }
        if (!res.write(chunk)) {
          await new Promise(resolve => res.once('drain', resolve));
        }
      }

      res.end();
      logSavetikEvent({
        username: fileInfo.username,
        type: streamEntry.mediaKind,
        quality: streamEntry.quality,
        status: 'success',
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('PROVIDER_ERROR', 'Unable to process this TikTok URL right now.');
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Handle POST /api/download:
   *  - Without `quality`: extracts TikTok media via SaveTik and returns normalized JSON
   *    (platform, username, type, title, thumbnail, qualities, downloads, images).
   *  - With `quality` ('4k', 'fhd', 'hd', 'sd', 'mp3', 'photo'): validates availability and
   *    streams the media directly with Content-Disposition `mdy.web.id/<username>/<random8>.<ext>`.
   */
  async function handleSavetikDownloadApi(req, res, clientHash) {
    const rl = rateLimiter.check(`analyze:${clientHash}`, config.rateLimitAnalyze);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      throw new AppError('RATE_LIMITED');
    }

    const body = await readJsonBody(req);
    const rawUrl = body.url;

    const platform = classifyUrlPlatform(rawUrl);

    if (platform === 'instagram') {
      let extracted;
      try {
        extracted = await activeInstagramProvider.extract(rawUrl);
      } catch (err) {
        throw toAppError(err);
      }

      const requestedQuality =
        body.quality !== undefined && body.quality !== null ? String(body.quality).trim() : '';

      if (!requestedQuality) {
        return sendJson(res, 200, extracted);
      }

      if (requestedQuality.toLowerCase() === 'zip') {
        const zipResult = await activeInstagramProvider.downloadAllMediaZip(rawUrl);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${zipResult.displayFilename}"`);
        res.setHeader('X-Display-Filename', zipResult.displayFilename);
        res.setHeader('X-Storage-Key', zipResult.storageKey);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Length', String(zipResult.zipBuffer.length));
        return res.end(zipResult.zipBuffer);
      }

      const streamToken = activeInstagramProvider.resolveStreamTokenForRequest(
        extracted,
        requestedQuality,
        body.index
      );

      if (!streamToken) {
        throw new AppError('QUALITY_UNAVAILABLE', 'The selected quality is no longer available.');
      }

      const streamEntry = activeInstagramProvider.registry.getStream(streamToken);
      if (!streamEntry) {
        throw new AppError('QUALITY_UNAVAILABLE', 'The selected quality is no longer available.');
      }

      if (typeof activeInstagramProvider.prepareStreamEntry === 'function') {
        await activeInstagramProvider.prepareStreamEntry(streamEntry);
      }

      return await streamSavetikProxyMedia(req, res, streamEntry);
    }
 
    const customExtractor = getExtractorForUrl(rawUrl);
    if (customExtractor) {
      let extracted;
      try {
        extracted = await customExtractor.extract(rawUrl);
      } catch (err) {
        throw customExtractor.handleError(err);
      }

      const requestedQuality =
        body.quality !== undefined && body.quality !== null ? String(body.quality).trim() : '';

      if (!requestedQuality) {
        return sendJson(res, 200, extracted);
      }

      if (requestedQuality.toLowerCase() === 'zip') {
        const zipResult = await customExtractor.createPhotosZip(extracted.images || [], extracted.username);
        const displayFilename = zipResult.filename;
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${displayFilename}"`);
        res.setHeader('X-Display-Filename', displayFilename);
        res.setHeader('X-Storage-Key', `downloads/${extracted.username || 'user'}/${displayFilename}`);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Length', String(zipResult.zipBuffer.length));
        return res.end(zipResult.zipBuffer);
      }

      const streamToken = customExtractor.resolveStreamTokenForRequest(
        extracted,
        requestedQuality,
        body.index
      );

      if (!streamToken) {
        throw new AppError('QUALITY_UNAVAILABLE', 'The selected quality is no longer available.');
      }

      const streamEntry = customExtractor.registry.getStream(streamToken);
      if (!streamEntry) {
        throw new AppError('QUALITY_UNAVAILABLE', 'The selected quality is no longer available.');
      }

      if (typeof streamEntry.prepareFn === 'function' && !streamEntry.localFilePath) {
        streamEntry.localFilePath = await streamEntry.prepareFn(streamEntry);
      }

      return await streamSavetikProxyMedia(req, res, streamEntry);
    }

    if (platform !== 'tiktok' && platform !== 'instagram') {
      throw new AppError('INVALID_URL', 'Please enter a valid TikTok URL.');
    }

    let extracted;
    try {
      extracted = await activeSavetikProvider.extract(rawUrl);
    } catch (err) {
      const appErr = toSavetikAppError(err);
      logSavetikEvent({
        username: 'unknown',
        type: 'unknown',
        quality: body.quality || 'auto',
        status: 'error',
      });
      throw appErr;
    }

    const requestedQuality =
      body.quality !== undefined && body.quality !== null ? String(body.quality).trim() : '';

    if (!requestedQuality) {
      logSavetikEvent({
        username: extracted.username,
        type: extracted.type,
        quality: extracted.defaultQuality || (extracted.type === 'photo' ? 'photo' : 'hd'),
        status: 'success',
      });
      return sendJson(res, 200, extracted);
    }

    if (requestedQuality.toLowerCase() === 'zip') {
      return await handleSavetikPhotoZipDownload(res, rawUrl);
    }

    const streamToken = activeSavetikProvider.resolveStreamTokenForRequest(
      extracted,
      requestedQuality,
      body.index
    );

    if (!streamToken) {
      throw new AppError('QUALITY_UNAVAILABLE', 'The selected quality is no longer available.');
    }

    const streamEntry = activeSavetikProvider.registry.getStream(streamToken);
    if (!streamEntry) {
      throw new AppError('QUALITY_UNAVAILABLE', 'The selected quality is no longer available.');
    }

    if (body.mode === 'json') {
      return sendJson(res, 200, {
        success: true,
        platform: 'tiktok',
        username: extracted.username,
        type: extracted.type,
        quality: requestedQuality.toLowerCase(),
        url: `/api/download/stream/${streamToken}`,
      });
    }

    return await streamSavetikProxyMedia(req, res, streamEntry);
  }

  async function handleSavetikPhotoZipDownload(res, rawUrl) {
    const ext = getExtractorForUrl(rawUrl);
    if (ext) {
      try {
        const extracted = await ext.extract(rawUrl);
        const photoUrls = (extracted.items || [])
          .filter(it => it.type === 'photo')
          .map(it => it.url || it.downloadUrl);
        if (photoUrls.length === 0 && Array.isArray(extracted.images)) {
          photoUrls.push(...extracted.images);
        }
        const zipRes = await ext.createPhotosZip(photoUrls, extracted.username);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${zipRes.filename}"`
        );
        res.setHeader('X-Display-Filename', zipRes.filename);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Length', String(zipRes.zipBuffer.length));
        return res.end(zipRes.zipBuffer);
      } catch (err) {
        throw ext.handleError(err);
      }
    }

    let zipResult;
    try {
      zipResult = await activeSavetikProvider.downloadAllPhotosZip(rawUrl);
    } catch (err) {
      throw toSavetikAppError(err);
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${zipResult.displayFilename}"`
    );
    res.setHeader('X-Display-Filename', zipResult.displayFilename);
    res.setHeader('X-Storage-Key', zipResult.storageKey);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', String(zipResult.zipBuffer.length));
    res.end(zipResult.zipBuffer);

    logSavetikEvent({
      username: zipResult.username,
      type: 'photo',
      quality: 'zip',
      status: 'success',
    });
  }

  function toAccountPackAppError(err) {
    if (err instanceof AppError) return err;
    if (err && err.code && ERROR_CATALOG[err.code]) {
      return new AppError(err.code, err.message);
    }
    return toAppError(err);
  }

  async function handleAccountAnalyze(req, res, clientHash) {
    const rl = rateLimiter.check(`analyze:${clientHash}`, config.rateLimitAnalyze);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      throw new AppError('RATE_LIMITED');
    }

    const body = await readJsonBody(req);
    const username = body.username || '';

    try {
      const result = await activeAccountProvider.analyzeAccount(username, {
        mediaType: body.mediaType || body.type || 'all',
        limit: body.limit !== undefined ? body.limit : 0,
        sort: body.sort || 'latest',
      });
      return sendJson(res, 200, result);
    } catch (err) {
      throw toAccountPackAppError(err);
    }
  }

  async function handleAccountPackCreate(req, res, clientHash) {
    const rl = rateLimiter.check(`jobs:${clientHash}`, config.rateLimitJobs);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      throw new AppError('RATE_LIMITED');
    }

    const body = await readJsonBody(req);
    try {
      const created = await activeAccountProvider.createPackJob({
        username: body.username || '',
        mediaType: body.mediaType || body.type || 'all',
        limit: body.limit !== undefined ? body.limit : 0,
        sort: body.sort || 'latest',
        selectedPostIds: Array.isArray(body.selectedPostIds) ? body.selectedPostIds : [],
        clientHash,
      });
      return sendJson(res, 202, created);
    } catch (err) {
      throw toAccountPackAppError(err);
    }
  }

  async function handleAccountPackStatus(req, res, jobId, clientHash) {
    try {
      const status = activeAccountProvider.getJobStatus(jobId, clientHash);
      return sendJson(res, 200, status);
    } catch (err) {
      throw toAccountPackAppError(err);
    }
  }

  async function handleAccountPackDownload(req, res, jobId, clientHash) {
    let dlInfo;
    try {
      dlInfo = activeAccountProvider.getJobForDownload(jobId, clientHash);
    } catch (err) {
      throw toAccountPackAppError(err);
    }

    const stat = fs.statSync(dlInfo.zipPath);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${dlInfo.zipFilename}"`);
    res.setHeader('X-Display-Filename', dlInfo.zipFilename);
    res.setHeader('X-Downloaded-Files', String(dlInfo.downloadedFiles || 0));
    res.setHeader('X-Failed-Files', String(dlInfo.failedFiles || 0));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', String(stat.size));

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(dlInfo.zipPath);
    res.on('finish', () => {
      if (typeof activeAccountProvider.completeAndCleanupJob === 'function') {
        activeAccountProvider.completeAndCleanupJob(jobId).catch(() => {});
      }
    });
    stream.on('error', () => {
      if (!res.headersSent) {
        sendJson(res, 500, new AppError('INTERNAL_ERROR').toJSON());
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  }

  function toIgAccountPackAppError(err) {
    if (err instanceof AppError) return err;
    if (err && err.code) {
      if (ERROR_CATALOG[err.code]) {
        return new AppError(err.code, err.message);
      }
      const mapped = new AppError('PROVIDER_ERROR', err.message || 'Gagal memproses akun Instagram.');
      mapped.code = err.code;
      if (Number.isInteger(err.status)) mapped.status = err.status;
      return mapped;
    }
    return toAppError(err);
  }

  async function handleIgAccountAnalyze(req, res, clientHash) {
    const rl = rateLimiter.check(`analyze:${clientHash}`, config.rateLimitAnalyze);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      throw new AppError('RATE_LIMITED');
    }

    const body = await readJsonBody(req);
    const username = body.username || '';

    try {
      const result = await activeIgAccountProvider.analyzeAccount(username, {
        mediaType: body.mediaType || body.type || 'all',
        limit: body.limit !== undefined ? body.limit : 0,
        sort: body.sort || 'latest',
      });
      return sendJson(res, 200, result);
    } catch (err) {
      throw toIgAccountPackAppError(err);
    }
  }

  async function handleIgAccountPackCreate(req, res, clientHash) {
    const rl = rateLimiter.check(`jobs:${clientHash}`, config.rateLimitJobs);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      throw new AppError('RATE_LIMITED');
    }

    const body = await readJsonBody(req);
    try {
      const created = await activeIgAccountProvider.createPackJob({
        username: body.username || '',
        mediaType: body.mediaType || body.type || 'all',
        limit: body.limit !== undefined ? body.limit : 0,
        sort: body.sort || 'latest',
        selectedPostIds: Array.isArray(body.selectedPostIds) ? body.selectedPostIds : [],
        clientHash,
      });
      return sendJson(res, 202, created);
    } catch (err) {
      throw toIgAccountPackAppError(err);
    }
  }

  async function handleIgAccountPackStatus(req, res, jobId, clientHash) {
    try {
      const status = activeIgAccountProvider.getJobStatus(jobId, clientHash);
      return sendJson(res, 200, status);
    } catch (err) {
      throw toIgAccountPackAppError(err);
    }
  }

  async function handleIgAccountPackDownload(req, res, jobId, clientHash) {
    let dlInfo;
    try {
      dlInfo = activeIgAccountProvider.getJobForDownload(jobId, clientHash);
    } catch (err) {
      throw toIgAccountPackAppError(err);
    }

    const stat = fs.statSync(dlInfo.zipPath);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${dlInfo.zipFilename}"`);
    res.setHeader('X-Display-Filename', dlInfo.zipFilename);
    res.setHeader('X-Downloaded-Files', String(dlInfo.downloadedFiles || 0));
    res.setHeader('X-Failed-Files', String(dlInfo.failedFiles || 0));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', String(stat.size));

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(dlInfo.zipPath);
    res.on('finish', () => {
      if (typeof activeIgAccountProvider.completeAndCleanupJob === 'function') {
        activeIgAccountProvider.completeAndCleanupJob(jobId).catch(() => {});
      }
    });
    stream.on('error', () => {
      if (!res.headersSent) {
        sendJson(res, 500, new AppError('INTERNAL_ERROR').toJSON());
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  }

  async function handleSavetikStreamToken(req, res, token) {
    const streamEntry =
      activeSavetikProvider.registry.getStream(token) ||
      (activeIgAccountProvider && activeIgAccountProvider.registry && activeIgAccountProvider.registry.getStream(token)) ||
      (activeInstagramProvider && activeInstagramProvider.registry.getStream(token)) ||
      (activeYoutubeProvider && activeYoutubeProvider.registry.getStream(token)) ||
      sharedStreamRegistry.getStream(token);
    if (!streamEntry) {
      throw new AppError('QUALITY_UNAVAILABLE', 'The selected quality is no longer available.');
    }
    if (activeInstagramProvider && typeof activeInstagramProvider.prepareStreamEntry === 'function') {
      await activeInstagramProvider.prepareStreamEntry(streamEntry);
    }
    if (activeYoutubeProvider && typeof activeYoutubeProvider.prepareStreamEntry === 'function') {
      await activeYoutubeProvider.prepareStreamEntry(streamEntry);
    }
    if (typeof streamEntry.prepareFn === 'function' && !streamEntry.localFilePath) {
      streamEntry.localFilePath = await streamEntry.prepareFn();
    }
    return await streamSavetikProxyMedia(req, res, streamEntry);
  }

  async function handleSavetikThumbnailToken(req, res, token) {
    const thumbEntry =
      activeSavetikProvider.registry.getThumbnail(token) ||
      (activeIgAccountProvider && activeIgAccountProvider.registry && activeIgAccountProvider.registry.getThumbnail(token)) ||
      (activeInstagramProvider && activeInstagramProvider.registry.getThumbnail(token)) ||
      sharedStreamRegistry.getThumbnail(token);
    if (!thumbEntry || !isAllowedUpstreamMediaUrl(thumbEntry.targetUrl)) {
      throw new AppError('NOT_FOUND');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const headers = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      };
      try {
        const upHost = new URL(thumbEntry.targetUrl).hostname.toLowerCase();
        if (upHost.includes('beubagah') || upHost.includes('snapinsta') || upHost.includes('snapcdn')) {
          headers.Referer = 'https://snapinsta.lc/';
        } else if (upHost.includes('instagram') || upHost.includes('cdninstagram') || upHost.includes('fbcdn')) {
          headers.Referer = 'https://www.instagram.com/';
        }
      } catch (_) {}
      const upstream = await fetch(thumbEntry.targetUrl, {
        headers,
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!upstream.ok) {
        throw new AppError('NOT_FOUND');
      }
      const ct = (upstream.headers.get('content-type') || 'image/webp').toLowerCase();
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length > config.maxThumbnailBytes) {
        throw new AppError('FILE_TOO_LARGE');
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', ct.startsWith('image/') ? ct : 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('Content-Length', String(buf.length));
      res.end(buf);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('NOT_FOUND');
    } finally {
      clearTimeout(timer);
    }
  }

  async function handleAnalyze(req, res, clientHash, requestId, preParsedBody = null) {
    const rl = rateLimiter.check(`analyze:${clientHash}`, config.rateLimitAnalyze);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      throw new AppError('RATE_LIMITED');
    }

    const body = preParsedBody || (await readJsonBody(req));
    const rawUrl = body.url;

    const validated = await validateAndNormalizeUrl(rawUrl);
    const db = getDb();
    const now = Date.now();

    // Check metadata cache first
    const cached = db
      .prepare(
        `SELECT * FROM media_metadata
         WHERE url_hash = ? AND expires_at > ?
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(validated.urlHash, now);

    if (cached) {
      logger.info('analyze_cache_hit', {
        requestId,
        source: cached.source,
        mediaId: cached.id,
        url: logger.redactUrl(validated.normalizedUrl),
      });
      return sendJson(res, 200, {
        success: true,
        data: formatMediaResponse(cached),
      });
    }

    const adapter = sourceDetector.detect(validated);
    const startTime = Date.now();
    const analysis = await adapter.analyze(validated.normalizedUrl);

    const mediaId = `med_${crypto.randomBytes(12).toString('hex')}`;
    const expiresAt = Date.now() + config.metadataCacheTtlMs;

    db.prepare(
      `INSERT INTO media_metadata (
        id, url_hash, normalized_url, source, extractor, title, author,
        thumbnail_url, duration, media_type, plan_json, created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      mediaId,
      validated.urlHash,
      validated.normalizedUrl,
      analysis.source,
      analysis.extractor || adapter.id,
      analysis.title,
      analysis.author,
      analysis.thumbnailUrl,
      analysis.duration,
      analysis.mediaType,
      JSON.stringify(analysis.plan),
      Date.now(),
      expiresAt
    );

    const saved = db.prepare('SELECT * FROM media_metadata WHERE id = ?').get(mediaId);
    logger.info('analyze_completed', {
      requestId,
      source: analysis.source,
      mediaId,
      durationMs: Date.now() - startTime,
      maxHeight: analysis.plan.maxHeight,
      url: logger.redactUrl(validated.normalizedUrl),
    });

    return sendJson(res, 200, {
      success: true,
      data: formatMediaResponse(saved),
    });
  }

  async function handleCreateJob(req, res, clientHash, requestId) {
    const rl = rateLimiter.check(`jobs:${clientHash}`, config.rateLimitJobs);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      throw new AppError('RATE_LIMITED');
    }

    const db = getDb();
    const activeCountRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM download_jobs
         WHERE client_hash = ?
           AND status IN ('QUEUED', 'ANALYZING', 'DOWNLOADING', 'PROCESSING', 'MERGING', 'FINALIZING')`
      )
      .get(clientHash);

    if (activeCountRow && activeCountRow.cnt >= config.maxActiveJobsPerClient) {
      throw new AppError('TOO_MANY_ACTIVE_JOBS');
    }

    const body = await readJsonBody(req);
    const mediaId = typeof body.mediaId === 'string' ? body.mediaId.trim() : '';
    const requestedQuality = body.quality !== undefined ? String(body.quality) : 'auto';
    const requestedFormat = body.format !== undefined ? String(body.format) : 'mp4';

    if (!mediaId || !/^med_[a-f0-9]{16,40}$/.test(mediaId)) {
      throw new AppError('BAD_REQUEST', 'A valid mediaId is required.');
    }

    const mediaRow = db.prepare('SELECT * FROM media_metadata WHERE id = ?').get(mediaId);
    if (!mediaRow) {
      throw new AppError('MEDIA_EXPIRED');
    }

    if (Date.now() > mediaRow.expires_at + config.mediaRecordTtlMs) {
      throw new AppError('MEDIA_EXPIRED');
    }

    const adapter = sourceDetector.getAdapterById(mediaRow.source);
    const jobSpec = adapter.createDownloadJob(
      { plan: mediaRow.plan_json },
      { quality: requestedQuality, format: requestedFormat }
    );

    const jobId = `job_${crypto.randomBytes(12).toString('hex')}`;
    const now = Date.now();

    db.prepare(
      `INSERT INTO download_jobs (
        id, media_id, client_hash, source, normalized_url, title,
        requested_quality, resolved_quality, container, selector_json,
        status, stage_detail, progress, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED', 'Queued for processing...', 0, ?, ?)`
    ).run(
      jobId,
      mediaRow.id,
      clientHash,
      mediaRow.source,
      mediaRow.normalized_url,
      mediaRow.title,
      jobSpec.requestedQuality,
      jobSpec.resolvedQuality,
      jobSpec.container,
      JSON.stringify(jobSpec.selector),
      now,
      now
    );

    mediaWorker.nudge();

    const createdJob = db.prepare('SELECT * FROM download_jobs WHERE id = ?').get(jobId);
    logger.info('job_created', {
      requestId,
      jobId,
      mediaId: mediaRow.id,
      source: mediaRow.source,
      requestedQuality: jobSpec.requestedQuality,
      resolvedQuality: jobSpec.resolvedQuality,
      container: jobSpec.container,
    });

    return sendJson(res, 202, {
      success: true,
      data: formatJobResponse(createdJob),
    });
  }

  async function handleGetJob(req, res, jobId) {
    if (!/^job_[a-f0-9]{16,40}$/.test(jobId)) {
      throw new AppError('JOB_NOT_FOUND');
    }

    const db = getDb();
    let job = db.prepare('SELECT * FROM download_jobs WHERE id = ?').get(jobId);
    if (!job) {
      throw new AppError('JOB_NOT_FOUND');
    }

    // Expire on read if past expiration timestamp
    if (job.status === 'READY' && job.expires_at && Date.now() >= job.expires_at) {
      cleanupWorker.removeJobFiles(job.id, job.output_path);
      db.prepare(
        `UPDATE download_jobs
         SET status = 'EXPIRED',
             stage_detail = 'Download link expired',
             output_path = NULL,
             updated_at = ?
         WHERE id = ?`
      ).run(Date.now(), job.id);
      job = db.prepare('SELECT * FROM download_jobs WHERE id = ?').get(jobId);
    }

    return sendJson(res, 200, {
      success: true,
      data: formatJobResponse(job),
    });
  }

  async function handleDeleteJob(req, res, jobId) {
    if (!/^job_[a-f0-9]{16,40}$/.test(jobId)) {
      throw new AppError('JOB_NOT_FOUND');
    }

    const db = getDb();
    const job = db.prepare('SELECT * FROM download_jobs WHERE id = ?').get(jobId);
    if (!job) {
      throw new AppError('JOB_NOT_FOUND');
    }

    const now = Date.now();
    if (['QUEUED', 'ANALYZING', 'DOWNLOADING', 'PROCESSING', 'MERGING', 'FINALIZING'].includes(job.status)) {
      db.prepare(
        `UPDATE download_jobs
         SET cancel_requested = 1,
             status = CASE WHEN status = 'QUEUED' THEN 'CANCELLED' ELSE status END,
             stage_detail = 'Cancelled by user',
             updated_at = ?
         WHERE id = ?`
      ).run(now, jobId);
    } else {
      cleanupWorker.removeJobFiles(job.id, job.output_path);
      db.prepare(
        `UPDATE download_jobs
         SET status = 'CANCELLED',
             stage_detail = 'Removed',
             output_path = NULL,
             updated_at = ?
         WHERE id = ?`
      ).run(now, jobId);
    }

    const updated = db.prepare('SELECT * FROM download_jobs WHERE id = ?').get(jobId);
    return sendJson(res, 200, {
      success: true,
      data: formatJobResponse(updated),
    });
  }

  async function handleDownload(req, res, token) {
    if (!token || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
      throw new AppError('DOWNLOAD_EXPIRED');
    }

    const db = getDb();
    const job = db
      .prepare('SELECT * FROM download_jobs WHERE download_token = ?')
      .get(token);

    if (!job) {
      throw new AppError('DOWNLOAD_EXPIRED');
    }

    const now = Date.now();
    if (job.status === 'EXPIRED' || (job.expires_at && now >= job.expires_at)) {
      cleanupWorker.removeJobFiles(job.id, job.output_path);
      if (job.status !== 'EXPIRED') {
        db.prepare(
          `UPDATE download_jobs
           SET status = 'EXPIRED',
               stage_detail = 'Download link expired',
               output_path = NULL,
               updated_at = ?
           WHERE id = ?`
        ).run(now, job.id);
      }
      throw new AppError('DOWNLOAD_EXPIRED');
    }

    if (job.status !== 'READY' || !job.output_path) {
      throw new AppError('DOWNLOAD_NOT_READY');
    }

    // Verify file path stays strictly within config.jobsDir
    const resolvedOutput = path.resolve(job.output_path);
    const resolvedJobsDir = path.resolve(config.jobsDir);
    if (!resolvedOutput.startsWith(resolvedJobsDir + path.sep) || !fs.existsSync(resolvedOutput)) {
      throw new AppError('DOWNLOAD_EXPIRED');
    }

    const stat = fs.statSync(resolvedOutput);
    if (!stat.isFile() || stat.size <= 0) {
      throw new AppError('DOWNLOAD_EXPIRED');
    }

    const safeName = sanitizeFilename(job.title || 'tiksavegram-media', job.container);
    const asciiFallback = safeName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
    const encodedUtf8 = encodeURIComponent(safeName);

    res.setHeader('Content-Type', job.output_mime || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`
    );
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, no-store');

    const rangeHeader = req.headers.range;
    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const [startStr, endStr] = rangeHeader.replace(/^bytes=/, '').split('-');
      let start = startStr ? Number.parseInt(startStr, 10) : 0;
      let end = endStr ? Number.parseInt(endStr, 10) : stat.size - 1;
      if (!startStr && endStr) {
        start = Math.max(0, stat.size - Number.parseInt(endStr, 10));
        end = stat.size - 1;
      }
      if (start < 0 || start >= stat.size || end < start) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${stat.size}`);
        res.end();
        return;
      }
      end = Math.min(end, stat.size - 1);
      const chunkSize = end - start + 1;

      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Content-Length', String(chunkSize));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(resolvedOutput, { start, end }).pipe(res);
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Length', String(stat.size));
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(resolvedOutput).pipe(res);
  }

  async function handleThumbnail(req, res, mediaId) {
    if (!/^med_[a-f0-9]{16,40}$/.test(mediaId)) {
      throw new AppError('NOT_FOUND');
    }
    const db = getDb();
    const row = db
      .prepare('SELECT thumbnail_url FROM media_metadata WHERE id = ?')
      .get(mediaId);

    if (!row || !row.thumbnail_url) {
      throw new AppError('NOT_FOUND');
    }

    const validated = await validateAndNormalizeUrl(row.thumbnail_url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const upstream = await fetch(validated.normalizedUrl, {
        headers: { 'User-Agent': 'Tiksavegram/1.0' },
        redirect: 'manual',
        signal: controller.signal,
      });
      if (!upstream.ok) {
        throw new AppError('NOT_FOUND');
      }
      const ct = (upstream.headers.get('content-type') || 'image/jpeg').toLowerCase();
      if (!ct.startsWith('image/')) {
        throw new AppError('NOT_FOUND');
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length > config.maxThumbnailBytes) {
        throw new AppError('FILE_TOO_LARGE');
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.setHeader('Content-Length', String(buf.length));
      res.end(buf);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('NOT_FOUND');
    } finally {
      clearTimeout(timer);
    }
  }

  function handleHealth(req, res) {
    const db = getDb();
    const dbCheck = db.prepare('SELECT 1 AS ok').get();
    const tools = detectToolchain();
    const jobCounts = db
      .prepare('SELECT status, COUNT(*) AS count FROM download_jobs GROUP BY status')
      .all();

    const stats = {};
    for (const row of jobCounts) {
      stats[row.status] = row.count;
    }

    return sendJson(res, 200, {
      success: true,
      data: {
        status: dbCheck && tools.ready ? 'healthy' : 'degraded',
        service: 'tiksavegram',
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        database: Boolean(dbCheck && dbCheck.ok === 1),
        storageWritable: fs.existsSync(config.jobsDir),
        toolchain: {
          ffmpeg: Boolean(tools.ffmpeg),
          ytDlp: Boolean(tools.ytDlp),
        },
        jobs: stats,
      },
    });
  }

  function handleSources(req, res) {
    return sendJson(res, 200, {
      success: true,
      data: {
        sources: sourceDetector.listSupportedSources(),
        qualities: [
          { id: 'auto', label: 'AUTO', description: 'Best available quality from the source' },
          { id: '720', label: '720P', badge: 'HD' },
          { id: '1080', label: '1080P', badge: 'FHD' },
          { id: '1440', label: '1440P', badge: '2K' },
          { id: '2160', label: '2160P', badge: '4K' },
        ],
        formats: [
          { id: 'mp4', label: 'MP4', type: 'video' },
          { id: 'webm', label: 'WEBM', type: 'video' },
          { id: 'mp3', label: 'MP3', type: 'audio' },
        ],
      },
    });
  }

  function serveStaticFile(req, res, pathname) {
    const isSpaRoute = !pathname.startsWith('/api/') && (
      pathname === '/' ||
      !path.extname(pathname) ||
      pathname.startsWith('/video') ||
      pathname.startsWith('/audio') ||
      pathname.startsWith('/image') ||
      pathname.startsWith('/media-tools') ||
      pathname.startsWith('/pdf') ||
      pathname.startsWith('/file-tools') ||
      pathname.startsWith('/workspace') ||
      pathname.startsWith('/terapikpak-downloader') ||
      pathname.startsWith('/fetch-media') ||
      pathname.startsWith('/downloader') ||
      pathname.startsWith('/downloads') ||
      pathname.startsWith('/history') ||
      pathname.startsWith('/settings')
    );
    const relativeTarget = isSpaRoute ? '/index.html' : pathname;
    const safePath = path.normalize(relativeTarget).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.resolve(PUBLIC_DIR, `.${safePath}`);

    if (!fullPath.startsWith(path.resolve(PUBLIC_DIR))) {
      throw new AppError('NOT_FOUND');
    }

    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      throw new AppError('NOT_FOUND');
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
    const content = fs.readFileSync(fullPath);

    res.statusCode = 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', ext === '.html' ? 'no-cache' : 'public, max-age=300');
    res.setHeader('Content-Length', String(content.length));
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(content);
  }

  const server = http.createServer(async (req, res) => {
    const startTime = Date.now();
    const requestId = `req_${crypto.randomBytes(6).toString('hex')}`;
    setSecurityHeaders(res);
    res.setHeader('X-Request-Id', requestId);

    const clientIp = getClientIp(req);
    const clientHash = hashClientIp(clientIp);

    let pathname = '/';
    let parsedUrl = null;
    try {
      parsedUrl = new URL(req.url || '/', 'http://tiksavegram.local');
      pathname = parsedUrl.pathname;
    } catch (_) {
      const err = new AppError('BAD_REQUEST');
      sendJson(res, err.status, err.toJSON());
      return;
    }

    try {
      // General per-IP rate limit
      const generalRl = rateLimiter.check(`general:${clientHash}`, config.rateLimitGeneral);
      if (!generalRl.allowed) {
        res.setHeader('Retry-After', String(generalRl.retryAfterSec));
        throw new AppError('RATE_LIMITED');
      }

      if (pathname === '/api/download' || pathname === '/api/v1/tiktok/download') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await handleSavetikDownloadApi(req, res, clientHash);
      }

      if (pathname === '/api/download/zip') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        const body = await readJsonBody(req);
        return await handleSavetikPhotoZipDownload(res, body.url);
      }

      // Downloader Fetch & Universal Sniffer API
      if (pathname === '/api/v1/fetch/analyze' || pathname === '/api/fetch-media/scan') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        const rl = rateLimiter.check(`fetch_media:${clientHash}`, { max: 20, windowMs: 60_000 });
        if (!rl.allowed) {
          res.setHeader('Retry-After', String(rl.retryAfterSec));
          throw new AppError('RATE_LIMITED');
        }
        const body = await readJsonBody(req);
        const targetUrl = String(body.url || '').trim();
        if (!targetUrl) throw new AppError('INVALID_URL', 'Media URL is required.');

        logFetch('info', 'Analyzing target media URL', { url: targetUrl });

        try {
          const fetchRes = await analyzeUniversalFetch(targetUrl);
          return sendJson(res, 200, fetchRes);
        } catch (fetchErr) {
          logFetch('warn', 'Universal passive fetch failed, trying browser sniffer fallback', { error: fetchErr.message });
          if (fetchMediaService.isAvailable()) {
            const scanRes = await fetchMediaService.scanUrl(targetUrl);
            return sendJson(res, 200, {
              success: true,
              status: 'success',
              ...scanRes,
              data: scanRes,
            });
          }
          throw new AppError(fetchErr.code || 'NO_MEDIA_FOUND', fetchErr.message);
        }
      }

      if (pathname === '/api/v1/fetch/download' || pathname === '/api/fetch-media/download') {
        let mediaUrl = '';
        let refererUrl = '';
        let targetFilename = '';
        let targetFormat = '';

        if (req.method === 'POST') {
          const body = await readJsonBody(req);
          mediaUrl = body.url;
          refererUrl = body.referer;
          targetFilename = body.filename;
          targetFormat = body.format || '';
        } else if (req.method === 'GET' || req.method === 'HEAD') {
          mediaUrl = parsedUrl.searchParams.get('url');
          refererUrl = parsedUrl.searchParams.get('referer');
          targetFilename = parsedUrl.searchParams.get('filename');
          targetFormat = parsedUrl.searchParams.get('format') || '';
        } else {
          throw new AppError('METHOD_NOT_ALLOWED');
        }

        if (!mediaUrl) {
          throw new AppError('INVALID_URL', 'Media URL is required.');
        }

        const originalRefererParam = refererUrl || '';
        const isEporner = mediaUrl.includes('eporner.com') || originalRefererParam.includes('eporner.com');
        if (isEporner) {
          refererUrl = 'https://www.eporner.com/';
        } else if (mediaUrl.includes('filecoster.com') || (refererUrl && refererUrl.includes('filecoster.com'))) {
          refererUrl = 'https://filecoster.com/';
        } else if (mediaUrl.includes('overfetch.video') || mediaUrl.includes('jwplyr.com')) {
          refererUrl = 'https://jwplyr.com/';
        } else if (mediaUrl.includes('peachr.tv')) {
          refererUrl = 'https://peachr.tv/';
        } else if (mediaUrl.includes('redgifs.com')) {
          refererUrl = 'https://www.redgifs.com/';
        } else if (mediaUrl.includes('eporner.com')) {
          refererUrl = 'https://www.eporner.com/';
        } else if (mediaUrl.includes('pimpbunny.com')) {
          refererUrl = 'https://pimpbunny.com/';
        } else if (mediaUrl.includes('tiktok.com') || mediaUrl.includes('tiktokcdn.com') || mediaUrl.includes('tikwm.com')) {
          refererUrl = 'https://www.tiktok.com/';
        } else if (mediaUrl.includes('instagram.com') || mediaUrl.includes('cdninstagram.com')) {
          refererUrl = 'https://www.instagram.com/';
        } else if (mediaUrl.includes('twitter.com') || mediaUrl.includes('twimg.com')) {
          refererUrl = 'https://twitter.com/';
        } else if (mediaUrl.includes('reddit.com') || mediaUrl.includes('redd.it')) {
          refererUrl = 'https://www.reddit.com/';
        } else if (mediaUrl.includes('pinterest.com') || mediaUrl.includes('pinimg.com')) {
          refererUrl = 'https://www.pinterest.com/';
        } else if (mediaUrl.includes('vimeo.com') || mediaUrl.includes('vimeocdn.com')) {
          refererUrl = 'https://vimeo.com/';
        } else if (mediaUrl.includes('dailymotion.com')) {
          refererUrl = 'https://www.dailymotion.com/';
        } else if (mediaUrl.includes('streamable.com')) {
          refererUrl = 'https://streamable.com/';
        } else if (mediaUrl.includes('thxhub.com') || mediaUrl.includes('obchat.co') || mediaUrl.includes('tvthai.co')) {
          refererUrl = 'https://thxhub.com/';
        } else if (mediaUrl.includes('goostream.net') || mediaUrl.includes('xtreamwatch') || originalRefererParam.includes('xtreamwatch') || originalRefererParam.includes('pinayflix')) {
          refererUrl = 'https://xtreamwatch.top/';
        } else if (mediaUrl.includes('okcdn.ru') || mediaUrl.includes('vk.com') || mediaUrl.includes('vk.ru') || mediaUrl.includes('vkvideo.ru')) {
          refererUrl = 'https://vk.com/';
        } else if (mediaUrl.includes('camwhores.tv') || mediaUrl.includes('woopeedoopcmwhrs.xyz')) {
          refererUrl = 'https://www.camwhores.tv/';
        } else if (mediaUrl.includes('upnerd.net')) {
          refererUrl = 'https://player.upnerd.net/';
        } else if (mediaUrl.includes('cdndlap.com') || originalRefererParam.includes('cdndlap.com') || originalRefererParam.includes('inwporn.co')) {
          refererUrl = 'https://player.cdndlap.com/';
        } else if (mediaUrl.includes('lumierecore.com') || mediaUrl.includes('nexorvantasa.com')) {
          refererUrl = 'https://lumierecore.com/';
        } else if (mediaUrl.includes('cyberlumina.com') || originalRefererParam.includes('olf-thai.net')) {
          refererUrl = originalRefererParam || 'https://cyberlumina.com/';
        } else if (mediaUrl.includes('terabox') || mediaUrl.includes('1024tera') || mediaUrl.includes('freeterabox') || originalRefererParam.includes('1024tera') || originalRefererParam.includes('terabox')) {
          refererUrl = originalRefererParam || 'https://www.1024tera.com/';
        } else if (mediaUrl.includes('tnmr.org') || mediaUrl.includes('luluvdo.com') || mediaUrl.includes('lulustream.com') || originalRefererParam.includes('pinaycute.tv')) {
          refererUrl = originalRefererParam || 'https://luluvdo.com/';
        } else if (mediaUrl.includes('kantotin.cam')) {
          refererUrl = 'https://kantotin.cam/';
        } else if (mediaUrl.includes('naiwrap.com') || mediaUrl.includes('server-cdn-streaming.com') || originalRefererParam.includes('naiwrap.com')) {
          refererUrl = 'https://naiwrap.com/';
        } else if (mediaUrl.includes('ckthislk78.online')) {
          refererUrl = 'https://cyberlumina.com/';
        } else if (mediaUrl.includes('abplayer.xyz')) {
          refererUrl = 'https://abplayer.xyz/';
        } else if (mediaUrl.includes('cacheatdrive.cc')) {
          refererUrl = 'https://pinayflix.lu/';
        } else if (mediaUrl.includes('simpbun.com') || mediaUrl.includes('erocdn.co') || originalRefererParam.includes('simpbun.com')) {
          refererUrl = 'https://simpbun.com/';
        } else if (mediaUrl.includes('notfans.com') || originalRefererParam.includes('notfans.com')) {
          refererUrl = 'https://notfans.com/';
        } else if (mediaUrl.includes('mypikpak.com') || mediaUrl.includes('mypikpak.net') || originalRefererParam.includes('mypikpak')) {
          refererUrl = '';
        } else if (mediaUrl.includes('canarycdn.lol')) {
          refererUrl = '';
        } else if (!refererUrl) {
          try {
            const mHost = new URL(mediaUrl).hostname;
            refererUrl = `https://${mHost}/`;
          } catch (_) {}
        }

        logFetch('info', 'Download stream requested', { url: mediaUrl, filename: targetFilename, format: targetFormat });

        const reqFmtLower = String(targetFormat || '').toLowerCase().trim();
        if (isEporner && !mediaUrl.includes('.m3u8') && (!reqFmtLower || reqFmtLower === 'mp4')) {
          const dlHeaders = {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            Referer: refererUrl,
            Accept: '*/*',
          };
          if (req.headers.range) {
            dlHeaders['Range'] = req.headers.range;
          }
          let upstreamRes = await fetch(mediaUrl, { headers: dlHeaders });
          if (!upstreamRes.ok && upstreamRes.status !== 206) {
            const freshUrl = await resolveFreshEpornerCdnUrl(mediaUrl, originalRefererParam);
            if (freshUrl && freshUrl !== mediaUrl) {
              upstreamRes = await fetch(freshUrl, { headers: dlHeaders });
            }
          }
          if (!upstreamRes.ok && upstreamRes.status !== 206) {
            throw new AppError('UPSTREAM_ERROR', `Eporner CDN returned HTTP ${upstreamRes.status}`);
          }
          res.statusCode = upstreamRes.status;
          res.setHeader('Content-Type', upstreamRes.headers.get('content-type') || 'video/mp4');
          const safeName = fetchMediaService.clampFilename(targetFilename || 'eporner_video.mp4', 'mp4').replace(/["/\\?%*:|<>]/g, '');
          const asciiName = safeName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
          res.setHeader('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
          res.setHeader('X-Display-Filename', asciiName);
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Cache-Control', 'private, no-store');
          if (upstreamRes.headers.has('content-length')) {
            res.setHeader('Content-Length', upstreamRes.headers.get('content-length'));
          }
          if (upstreamRes.headers.has('content-range')) {
            res.setHeader('Content-Range', upstreamRes.headers.get('content-range'));
          }
          if (req.method === 'HEAD') return res.end();
          return Readable.fromWeb(upstreamRes.body).pipe(res);
        }

        const dlResult = await fetchMediaService.downloadMediaStream(mediaUrl, refererUrl, targetFilename, targetFormat);
        res.statusCode = 200;
        res.setHeader('Content-Type', dlResult.contentType || 'video/mp4');
        const safeName = (dlResult.filename || 'media.mp4').replace(/"/g, '');
        const asciiName = safeName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
        res.setHeader('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
        res.setHeader('X-Display-Filename', asciiName);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Length', String(dlResult.buffer.length));
        if (req.method === 'HEAD') return res.end();
        return res.end(dlResult.buffer);
      }

      if (pathname === '/api/v1/fetch/stream' || pathname === '/api/v1/fetch/thumb') {
        const mediaUrl = parsedUrl ? parsedUrl.searchParams.get('url') : '';
        if (!mediaUrl) throw new AppError('INVALID_URL', 'Media URL is required.');

        let refererUrl = parsedUrl ? parsedUrl.searchParams.get('referer') : '';
        const originalRefererParam = refererUrl || '';
        const isEporner = mediaUrl.includes('eporner.com') || originalRefererParam.includes('eporner.com');
        if (isEporner) {
          refererUrl = 'https://www.eporner.com/';
        } else if (mediaUrl.includes('filecoster.com') || (refererUrl && refererUrl.includes('filecoster.com'))) {
          refererUrl = 'https://filecoster.com/';
        } else if (mediaUrl.includes('overfetch.video') || mediaUrl.includes('jwplyr.com')) {
          refererUrl = 'https://jwplyr.com/';
        } else if (mediaUrl.includes('peachr.tv')) {
          refererUrl = 'https://peachr.tv/';
        } else if (mediaUrl.includes('redgifs.com')) {
          refererUrl = 'https://www.redgifs.com/';
        } else if (mediaUrl.includes('eporner.com')) {
          refererUrl = 'https://www.eporner.com/';
        } else if (mediaUrl.includes('pimpbunny.com')) {
          refererUrl = 'https://pimpbunny.com/';
        } else if (mediaUrl.includes('tiktok.com') || mediaUrl.includes('tiktokcdn.com') || mediaUrl.includes('tikwm.com')) {
          refererUrl = 'https://www.tiktok.com/';
        } else if (mediaUrl.includes('instagram.com') || mediaUrl.includes('cdninstagram.com')) {
          refererUrl = 'https://www.instagram.com/';
        } else if (mediaUrl.includes('twitter.com') || mediaUrl.includes('twimg.com')) {
          refererUrl = 'https://twitter.com/';
        } else if (mediaUrl.includes('reddit.com') || mediaUrl.includes('redd.it')) {
          refererUrl = 'https://www.reddit.com/';
        } else if (mediaUrl.includes('pinterest.com') || mediaUrl.includes('pinimg.com')) {
          refererUrl = 'https://www.pinterest.com/';
        } else if (mediaUrl.includes('vimeo.com') || mediaUrl.includes('vimeocdn.com')) {
          refererUrl = 'https://vimeo.com/';
        } else if (mediaUrl.includes('dailymotion.com')) {
          refererUrl = 'https://www.dailymotion.com/';
        } else if (mediaUrl.includes('streamable.com')) {
          refererUrl = 'https://streamable.com/';
        } else if (mediaUrl.includes('thxhub.com') || mediaUrl.includes('obchat.co') || mediaUrl.includes('tvthai.co')) {
          refererUrl = 'https://thxhub.com/';
        } else if (mediaUrl.includes('goostream.net') || mediaUrl.includes('xtreamwatch') || originalRefererParam.includes('xtreamwatch') || originalRefererParam.includes('pinayflix')) {
          refererUrl = 'https://xtreamwatch.top/';
        } else if (mediaUrl.includes('okcdn.ru') || mediaUrl.includes('vk.com') || mediaUrl.includes('vk.ru') || mediaUrl.includes('vkvideo.ru')) {
          refererUrl = 'https://vk.com/';
        } else if (mediaUrl.includes('camwhores.tv') || mediaUrl.includes('woopeedoopcmwhrs.xyz')) {
          refererUrl = 'https://www.camwhores.tv/';
        } else if (mediaUrl.includes('upnerd.net')) {
          refererUrl = 'https://player.upnerd.net/';
        } else if (mediaUrl.includes('cdndlap.com') || originalRefererParam.includes('cdndlap.com') || originalRefererParam.includes('inwporn.co')) {
          refererUrl = 'https://player.cdndlap.com/';
        } else if (mediaUrl.includes('lumierecore.com') || mediaUrl.includes('nexorvantasa.com')) {
          refererUrl = 'https://lumierecore.com/';
        } else if (mediaUrl.includes('cyberlumina.com') || originalRefererParam.includes('olf-thai.net')) {
          refererUrl = originalRefererParam || 'https://cyberlumina.com/';
        } else if (mediaUrl.includes('terabox') || mediaUrl.includes('1024tera') || mediaUrl.includes('freeterabox') || originalRefererParam.includes('1024tera') || originalRefererParam.includes('terabox')) {
          refererUrl = originalRefererParam || 'https://www.1024tera.com/';
        } else if (mediaUrl.includes('tnmr.org') || mediaUrl.includes('luluvdo.com') || mediaUrl.includes('lulustream.com') || originalRefererParam.includes('pinaycute.tv')) {
          refererUrl = originalRefererParam || 'https://luluvdo.com/';
        } else if (mediaUrl.includes('kantotin.cam')) {
          refererUrl = 'https://kantotin.cam/';
        } else if (mediaUrl.includes('naiwrap.com') || mediaUrl.includes('server-cdn-streaming.com') || originalRefererParam.includes('naiwrap.com')) {
          refererUrl = 'https://naiwrap.com/';
        } else if (mediaUrl.includes('ckthislk78.online')) {
          refererUrl = 'https://cyberlumina.com/';
        } else if (mediaUrl.includes('abplayer.xyz')) {
          refererUrl = 'https://abplayer.xyz/';
        } else if (mediaUrl.includes('cacheatdrive.cc')) {
          refererUrl = 'https://pinayflix.lu/';
        } else if (mediaUrl.includes('simpbun.com') || mediaUrl.includes('erocdn.co') || originalRefererParam.includes('simpbun.com')) {
          refererUrl = 'https://simpbun.com/';
        } else if (mediaUrl.includes('notfans.com') || originalRefererParam.includes('notfans.com')) {
          refererUrl = 'https://notfans.com/';
        } else if (mediaUrl.includes('mypikpak.com') || mediaUrl.includes('mypikpak.net') || originalRefererParam.includes('mypikpak')) {
          refererUrl = '';
        } else if (mediaUrl.includes('canarycdn.lol')) {
          refererUrl = '';
        } else if (!refererUrl) {
          try {
            const mHost = new URL(mediaUrl).hostname;
            refererUrl = `https://${mHost}/`;
          } catch (_) {}
        }

        const isThumb = pathname.includes('/thumb');
        const headers = {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        };
        if (refererUrl) {
          headers['Referer'] = refererUrl;
        }
        if (req.headers.range) {
          headers['Range'] = req.headers.range;
        }

        let upstreamRes = await fetch(mediaUrl, { headers });
        if (!upstreamRes.ok && upstreamRes.status !== 206 && isEporner && !isThumb) {
          const freshUrl = await resolveFreshEpornerCdnUrl(mediaUrl, originalRefererParam);
          if (freshUrl && freshUrl !== mediaUrl) {
            upstreamRes = await fetch(freshUrl, { headers });
          }
        }
        if (!upstreamRes.ok && upstreamRes.status !== 206) {
          throw new AppError('UPSTREAM_ERROR', `Upstream returned ${upstreamRes.status}`);
        }

        res.statusCode = upstreamRes.status;
        const ct = upstreamRes.headers.get('content-type') || (isThumb ? 'image/jpeg' : 'video/mp4');
        res.setHeader('Content-Type', ct);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        if (upstreamRes.headers.has('content-length')) {
          res.setHeader('Content-Length', upstreamRes.headers.get('content-length'));
        }
        if (upstreamRes.headers.has('content-range')) {
          res.setHeader('Content-Range', upstreamRes.headers.get('content-range'));
        }

        if (req.method === 'HEAD') return res.end();

        return Readable.fromWeb(upstreamRes.body).pipe(res);
      }

      // TerapikPak Downloader (PikPak & TeraBox)
      if (pathname === '/api/v1/terapikpak/browse') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        const rl = rateLimiter.check(`terapikpak:${clientHash}`, { max: 40, windowMs: 60_000 });
        if (!rl.allowed) {
          res.setHeader('Retry-After', String(rl.retryAfterSec));
          throw new AppError('RATE_LIMITED');
        }
        const body = await readJsonBody(req);
        const rawUrl = String(body.url || '').trim();
        const provider = String(body.provider || '').toLowerCase();
        const folderId = String(body.folderId || body.parentId || '').trim();
        const dir = String(body.dir || '').trim();
        const page = Number(body.page) || 1;
        const pageToken = String(body.pageToken || '').trim();
        const pwd = String(body.pwd || body.passCode || '').trim();

        if (provider === 'pikpak' || (!provider && terapikpakProvider.isPikPakUrl(rawUrl))) {
          const result = await terapikpakProvider.browsePikPak({
            url: rawUrl,
            shareId: body.shareId,
            parentId: folderId,
            pageToken,
            pwd,
          });
          return sendJson(res, 200, result);
        } else if (provider === 'terabox' || (!provider && terapikpakProvider.isTeraBoxUrl(rawUrl))) {
          const result = await terapikpakProvider.browseTeraBox({
            url: rawUrl,
            surl: body.surl,
            dir,
            page,
            pwd,
          });
          return sendJson(res, 200, result);
        } else {
          throw new AppError('INVALID_URL', 'Please provide a valid PikPak or TeraBox link.');
        }
      }

      if (pathname === '/api/v1/terapikpak/file') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        const body = await readJsonBody(req);
        const { provider, shareId, fileId, passCodeToken } = body;
        if (provider === 'pikpak') {
          const result = await terapikpakProvider.getPikPakFileInfo({ shareId, fileId, passCodeToken });
          return sendJson(res, 200, result);
        }
        throw new AppError('INVALID_INPUT', 'Provider must be pikpak');
      }

      if (pathname === '/api/v1/terapikpak/stream' || pathname === '/api/v1/terapikpak/download') {
        let mediaUrl = '';
        let targetFilename = '';
        let targetFormat = '';
        if (req.method === 'POST') {
          const body = await readJsonBody(req);
          mediaUrl = body.url;
          targetFilename = body.filename;
          targetFormat = body.format || '';
        } else if (req.method === 'GET' || req.method === 'HEAD') {
          mediaUrl = parsedUrl ? parsedUrl.searchParams.get('url') : '';
          targetFilename = (parsedUrl ? parsedUrl.searchParams.get('filename') : '') || 'download';
          targetFormat = (parsedUrl ? parsedUrl.searchParams.get('format') : '') || '';
        } else {
          throw new AppError('METHOD_NOT_ALLOWED');
        }

        if (!mediaUrl) throw new AppError('INVALID_URL', 'Media URL is required.');

        const isDownload = pathname.includes('/download');
        const lowerMedia = String(mediaUrl).toLowerCase();
        const lowerFile = String(targetFilename).toLowerCase();
        const reqFmtLower = String(targetFormat || '').toLowerCase().trim();
        const isTeraboxMedia = lowerMedia.includes('1024tera') || lowerMedia.includes('terabox') || lowerMedia.includes('freeterabox');
        const isHlsOrConvertible =
          lowerMedia.includes('.m3u8') ||
          lowerMedia.includes('type=m3u8') ||
          lowerMedia.includes('/share/streaming') ||
          /\.(mkv|webm|ts|avi|flv)$/i.test(lowerMedia.split('?')[0]) ||
          /\.(mkv|webm|ts|avi|flv)$/i.test(lowerFile);
        const isVideoTarget = !lowerFile.includes('.') || /\.(mp4|m4v|mov|mkv|webm|ts|avi|flv)$/i.test(lowerFile);

        const refererForTp = isTeraboxMedia ? 'https://www.1024tera.com/' : '';

        // Convert HLS / container videos to genuine iOS Photos compatible MP4/MOV/M4V on download
        if (
          isDownload &&
          (isHlsOrConvertible ||
            (isTeraboxMedia && /\.(mp4|m4v|mov)$/i.test(lowerFile)) ||
            (['mp4', 'mov', 'm4v'].includes(reqFmtLower) && isVideoTarget))
        ) {
          const dlResult = await fetchMediaService.downloadMediaStream(mediaUrl, refererForTp, targetFilename || 'terapikpak.mp4', targetFormat);
          res.statusCode = 200;
          res.setHeader('Content-Type', dlResult.contentType || 'video/mp4');
          const safeName = (dlResult.filename || 'download.mp4').replace(/"/g, '');
          const asciiName = safeName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
          res.setHeader('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
          res.setHeader('X-Display-Filename', asciiName);
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('Content-Length', String(dlResult.buffer.length));
          if (req.method === 'HEAD') return res.end();
          return res.end(dlResult.buffer);
        }

        const upstreamHeaders = {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        };
        if (refererForTp) upstreamHeaders['Referer'] = refererForTp;
        if (req.headers.range) {
          upstreamHeaders['Range'] = req.headers.range;
        }

        const upstreamRes = await fetch(mediaUrl, { headers: upstreamHeaders });
        res.statusCode = upstreamRes.status;
        const contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';
        res.setHeader('Content-Type', contentType);
        const contentLength = upstreamRes.headers.get('content-length');
        if (contentLength) res.setHeader('Content-Length', contentLength);
        const contentRange = upstreamRes.headers.get('content-range');
        if (contentRange) res.setHeader('Content-Range', contentRange);
        const acceptRanges = upstreamRes.headers.get('accept-ranges');
        if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

        if (isDownload) {
          const safeName = fetchMediaService.clampFilename(targetFilename || 'download', lowerFile.includes('.') ? lowerFile.split('.').pop() : '').replace(/"/g, '');
          const asciiName = safeName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
          res.setHeader('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
          res.setHeader('X-Display-Filename', asciiName);
        }

        if (req.method === 'HEAD') return res.end();
        return Readable.fromWeb(upstreamRes.body).pipe(res);
      }

      if (pathname === '/api/account-pack/analyze' || pathname === '/api/account/analyze') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await handleAccountAnalyze(req, res, clientHash);
      }

      if (pathname === '/api/account-pack/create' || pathname === '/api/pack') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await handleAccountPackCreate(req, res, clientHash);
      }

      const accountPackStatusMatch = pathname.match(/^\/api\/account-pack\/([^/]+)\/status$/);
      if (accountPackStatusMatch) {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        const jobId = decodeURIComponent(accountPackStatusMatch[1]);
        return await handleAccountPackStatus(req, res, jobId, clientHash);
      }

      const accountPackDownloadMatch = pathname.match(/^\/api\/account-pack\/([^/]+)\/download$/);
      if (accountPackDownloadMatch) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          throw new AppError('METHOD_NOT_ALLOWED');
        }
        const jobId = decodeURIComponent(accountPackDownloadMatch[1]);
        return await handleAccountPackDownload(req, res, jobId, clientHash);
      }

      if (pathname === '/api/ig-account-pack/analyze') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await handleIgAccountAnalyze(req, res, clientHash);
      }

      if (pathname === '/api/ig-account-pack/create') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await handleIgAccountPackCreate(req, res, clientHash);
      }

      const igAccountPackStatusMatch = pathname.match(/^\/api\/ig-account-pack\/([^/]+)\/status$/);
      if (igAccountPackStatusMatch) {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        const jobId = decodeURIComponent(igAccountPackStatusMatch[1]);
        return await handleIgAccountPackStatus(req, res, jobId, clientHash);
      }

      const igAccountPackDownloadMatch = pathname.match(/^\/api\/ig-account-pack\/([^/]+)\/download$/);
      if (igAccountPackDownloadMatch) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          throw new AppError('METHOD_NOT_ALLOWED');
        }
        const jobId = decodeURIComponent(igAccountPackDownloadMatch[1]);
        return await handleIgAccountPackDownload(req, res, jobId, clientHash);
      }

      const savetikStreamMatch = pathname.match(/^\/api\/download\/stream\/([^/]+)$/);
      if (savetikStreamMatch) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          throw new AppError('METHOD_NOT_ALLOWED');
        }
        const token = decodeURIComponent(savetikStreamMatch[1]);
        return await handleSavetikStreamToken(req, res, token);
      }

      const savetikThumbMatch = pathname.match(/^\/api\/download\/thumb\/([^/]+)$/);
      if (savetikThumbMatch) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          throw new AppError('METHOD_NOT_ALLOWED');
        }
        const token = decodeURIComponent(savetikThumbMatch[1]);
        return await handleSavetikThumbnailToken(req, res, token);
      }

      if (pathname === '/api/health/providers') {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        if (config.env === 'production') {
          const diagToken = process.env.DIAGNOSTICS_TOKEN || '';
          const reqToken = req.headers['x-diagnostics-token'] || '';
          if (!diagToken || reqToken !== diagToken) {
            throw new AppError('AUTH_REQUIRED', 'Diagnostics endpoint is restricted in production.');
          }
        }
        const reachable =
          typeof activeSavetikProvider.checkReachability === 'function'
            ? await activeSavetikProvider.checkReachability()
            : true;
        let accountPackConfigured = false;
        let accountEngineInfo = null;
        try {
          if (activeAccountProvider && typeof activeAccountProvider.checkEngine === 'function') {
            accountEngineInfo = await activeAccountProvider.checkEngine();
            accountPackConfigured = true;
          }
        } catch (_) {
          accountPackConfigured = false;
        }
        return sendJson(res, 200, {
          tiktok: {
            provider: 'savetik',
            configured: true,
            reachable,
          },
          tiktokAccountPack: {
            provider: 'tt-dlp',
            configured: accountPackConfigured,
            pythonVersion: accountEngineInfo ? accountEngineInfo.pythonVersion : null,
            ttDlpVersion: accountEngineInfo ? accountEngineInfo.ttDlpVersion : null,
          },
          instagramAccountPack: {
            provider: 'snapinsta-viewer',
            configured: Boolean(activeIgAccountProvider),
          },
          youtube: {
            provider: 'ahm7',
            configured: Boolean(activeAhm7Provider && activeAhm7Provider.baseUrl),
          },
        });
      }

      if (pathname === '/api/v1/health') {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        return handleHealth(req, res);
      }

      if (pathname === '/api/v1/sources') {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        return handleSources(req, res);
      }

      if (pathname === '/api/analyze') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        const body = await readJsonBody(req);
        const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
        if (!rawUrl) {
          throw new AppError('INVALID_URL', 'Please enter a valid media URL.');
        }

        const platform = classifyUrlPlatform(rawUrl);

        // 1. TikTok -> TikTok / SaveTik Provider
        if (platform === 'tiktok') {
          try {
            const extracted = await activeSavetikProvider.extract(rawUrl);
            logSavetikEvent({
              username: extracted.username,
              type: extracted.type,
              quality: extracted.defaultQuality || (extracted.type === 'photo' ? 'photo' : 'hd'),
              status: 'success',
            });
            return sendJson(res, 200, extracted);
          } catch (err) {
            logSavetikEvent({
              username: 'unknown',
              type: 'unknown',
              quality: 'auto',
              status: 'error',
            });
            throw toSavetikAppError(err);
          }
        }

        // 2. Instagram -> Dedicated Instagram Provider (Multi-engine with MP4 support)
        if (platform === 'instagram') {
          try {
            const extracted = await activeInstagramProvider.extract(rawUrl);
            return sendJson(res, 200, extracted);
          } catch (err) {
            throw toAppError(err);
          }
        }

        // 3. Custom Extractors (X, Threads, Snapchat, Reddit)
        const customExtractor = getExtractorForUrl(rawUrl);
        if (customExtractor) {
          try {
            const extracted = await customExtractor.extract(rawUrl);
            return sendJson(res, 200, extracted);
          } catch (err) {
            throw customExtractor.handleError(err);
          }
        }

        // 4. YouTube & other platforms -> Dedicated YouTube/Multi-source Analyzer
        req._parsedBody = body;
        try {
          return await handleAnalyze(req, res, clientHash, requestId, body);
        } catch (analyzeErr) {
          if (analyzeErr && (analyzeErr.code === 'SOURCE_UNSUPPORTED' || analyzeErr.code === 'MEDIA_NOT_FOUND')) {
            try {
              const fetchRes = await analyzeUniversalFetch(rawUrl);
              return sendJson(res, 200, fetchRes);
            } catch (_) {}
          }
          throw analyzeErr;
        }
      }

      if (pathname === '/api/v1/analyze') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await handleAnalyze(req, res, clientHash, requestId);
      }

      if (pathname === '/api/v1/jobs') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await handleCreateJob(req, res, clientHash, requestId);
      }

      const jobMatch = pathname.match(/^\/api\/v1\/jobs\/([^/]+)$/);
      if (jobMatch) {
        const jobId = decodeURIComponent(jobMatch[1]);
        if (req.method === 'GET') {
          return await handleGetJob(req, res, jobId);
        }
        if (req.method === 'DELETE') {
          return await handleDeleteJob(req, res, jobId);
        }
        throw new AppError('METHOD_NOT_ALLOWED');
      }

      const dlMatch = pathname.match(/^\/api\/v1\/download\/([^/]+)$/);
      if (dlMatch) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          throw new AppError('METHOD_NOT_ALLOWED');
        }
        const token = decodeURIComponent(dlMatch[1]);
        return await handleDownload(req, res, token);
      }

      const thumbMatch = pathname.match(/^\/api\/v1\/thumbnail\/([^/]+)$/);
      if (thumbMatch) {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        const mediaId = decodeURIComponent(thumbMatch[1]);
        return await handleThumbnail(req, res, mediaId);
      }

      // ==========================================
      // MDY Media Studio & Workspace API
      // ==========================================

      if (pathname === '/api/studio/upload') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await studioHandlers.handleStudioUpload(req, res, clientHash);
      }

      if (pathname === '/api/studio/process') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await studioHandlers.handleStudioProcess(req, res, clientHash, readJsonBody);
      }

      const studioJobMatch = pathname.match(/^\/api\/studio\/job\/([^/]+)$/);
      if (studioJobMatch) {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        return studioHandlers.handleStudioJobStatus(req, res, decodeURIComponent(studioJobMatch[1]));
      }

      const studioDownloadMatch = pathname.match(/^\/api\/studio\/download\/([^/]+)$/);
      if (studioDownloadMatch) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new AppError('METHOD_NOT_ALLOWED');
        return studioHandlers.handleStudioDownload(req, res, decodeURIComponent(studioDownloadMatch[1]));
      }

      const studioFileMatch = pathname.match(/^\/api\/studio\/file\/([^/]+)$/);
      if (studioFileMatch) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new AppError('METHOD_NOT_ALLOWED');
        return studioHandlers.handleStudioFileStream(req, res, decodeURIComponent(studioFileMatch[1]), clientHash);
      }

      const studioCancelMatch = pathname.match(/^\/api\/studio\/cancel\/([^/]+)$/);
      if (studioCancelMatch) {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return studioHandlers.handleStudioCancel(req, res, decodeURIComponent(studioCancelMatch[1]));
      }

      if (pathname === '/api/studio/workspace') {
        if (req.method === 'GET') {
          return studioHandlers.handleStudioWorkspaceList(req, res, clientHash);
        }
        if (req.method === 'DELETE') {
          return studioHandlers.handleStudioWorkspaceClear(req, res, clientHash);
        }
        throw new AppError('METHOD_NOT_ALLOWED');
      }

      if (pathname === '/api/studio/workspace/add') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await studioHandlers.handleStudioWorkspaceAdd(req, res, clientHash, readJsonBody);
      }

      const studioWsFileMatch = pathname.match(/^\/api\/studio\/workspace\/([^/]+)$/);
      if (studioWsFileMatch) {
        if (req.method === 'DELETE') {
          return studioHandlers.handleStudioWorkspaceDelete(req, res, decodeURIComponent(studioWsFileMatch[1]), clientHash);
        }
        throw new AppError('METHOD_NOT_ALLOWED');
      }

      if (pathname === '/api/v1/editor/oauth/config') {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        return editorGateway.handleOAuthPublicConfig(req, res, sendJson);
      }

      if (pathname === '/api/v1/editor/ftp') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await editorGateway.handleFtpGateway(req, res, readJsonBody, sendJson);
      }

      // ==========================================
      // MDY AI Clip Studio — BYOK AI & Clip Render API
      // ==========================================
      if (pathname === '/api/v1/ai/providers') {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        return aiClipHandlers.handleListProviders(req, res, sendJson);
      }

      if (pathname === '/api/v1/ai/test') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await aiClipHandlers.handleAiTest(req, res, clientHash, readJsonBody, sendJson);
      }

      if (pathname === '/api/v1/ai/complete') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await aiClipHandlers.handleAiComplete(req, res, clientHash, readJsonBody, sendJson);
      }

      if (pathname === '/api/v1/ai/transcribe') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await aiClipHandlers.handleAiTranscribe(req, res, clientHash, sendJson);
      }

      if (pathname === '/api/v1/clips/render') {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return await aiClipHandlers.handleStartClipRender(req, res, clientHash, sendJson);
      }

      if (pathname === '/api/v1/clips/renders') {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        return aiClipHandlers.handleListClipRenders(req, res, clientHash, sendJson);
      }

      const clipRenderDlMatch = pathname.match(/^\/api\/v1\/clips\/render\/([^/]+)\/download$/);
      if (clipRenderDlMatch) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new AppError('METHOD_NOT_ALLOWED');
        return aiClipHandlers.handleDownloadClipRender(req, res, decodeURIComponent(clipRenderDlMatch[1]));
      }

      const clipRenderCancelMatch = pathname.match(/^\/api\/v1\/clips\/render\/([^/]+)\/cancel$/);
      if (clipRenderCancelMatch) {
        if (req.method !== 'POST') throw new AppError('METHOD_NOT_ALLOWED');
        return aiClipHandlers.handleCancelClipRender(req, res, decodeURIComponent(clipRenderCancelMatch[1]), sendJson);
      }

      const clipRenderGetMatch = pathname.match(/^\/api\/v1\/clips\/render\/([^/]+)$/);
      if (clipRenderGetMatch) {
        if (req.method !== 'GET') throw new AppError('METHOD_NOT_ALLOWED');
        return aiClipHandlers.handleGetClipRender(req, res, decodeURIComponent(clipRenderGetMatch[1]), sendJson);
      }

      if (pathname.startsWith('/api/')) {
        throw new AppError('NOT_FOUND');
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        throw new AppError('METHOD_NOT_ALLOWED');
      }

      return serveStaticFile(req, res, pathname);
    } catch (err) {
      const appErr = toAppError(err);
      logger.warn('http_request_error', {
        requestId,
        method: req.method,
        pathname,
        errorCode: appErr.code,
        httpStatus: appErr.status,
        durationMs: Date.now() - startTime,
      });
      if (!res.headersSent) {
        sendJson(res, appErr.status, appErr.toJSON());
      } else {
        res.end();
      }
    }
  });

  let accountCleanupTimer = null;
  if (
    startWorkers &&
    ((activeAccountProvider && typeof activeAccountProvider.cleanupExpiredJobs === 'function') ||
      (activeIgAccountProvider && typeof activeIgAccountProvider.cleanupExpiredJobs === 'function'))
  ) {
    accountCleanupTimer = setInterval(() => {
      try {
        if (activeAccountProvider && typeof activeAccountProvider.cleanupExpiredJobs === 'function') {
          activeAccountProvider.cleanupExpiredJobs();
        }
        if (activeIgAccountProvider && typeof activeIgAccountProvider.cleanupExpiredJobs === 'function') {
          activeIgAccountProvider.cleanupExpiredJobs();
        }
      } catch (_) {}
    }, config.cleanupIntervalMs);
    if (typeof accountCleanupTimer.unref === 'function') {
      accountCleanupTimer.unref();
    }
  }

  async function close() {
    if (accountCleanupTimer) {
      clearInterval(accountCleanupTimer);
      accountCleanupTimer = null;
    }
    cleanupWorker.stop();
    await mediaWorker.stop();
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    await new Promise(resolve => server.close(() => resolve()));
  }

  return {
    server,
    mediaWorker,
    cleanupWorker,
    rateLimiter,
    savetikProvider: activeSavetikProvider,
    accountProvider: activeAccountProvider,
    igAccountProvider: activeIgAccountProvider,
    ahm7Provider: activeAhm7Provider,
    close,
  };
}

if (require.main === module) {
  const app = createAppServer({ startWorkers: true });
  process.stdout.write('TikTok Provider: SaveTik configured\n');
  process.stdout.write('TikTok Account Pack Provider: TT-DLP configured\n');
  process.stdout.write('YouTube Provider: AHM7 configured\n');
  app.server.listen(config.port, config.host, () => {
    logger.info('tiksavegram_server_listening', {
      host: config.host,
      port: config.port,
      env: config.env,
    });
  });

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createAppServer, classifyUrlPlatform };
