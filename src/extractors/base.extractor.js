'use strict';

/**
 * Base Platform Extractor Interface & Common Tooling
 *
 * Implements standard interface required by specification:
 *  - detect(url)
 *  - resolve(url)
 *  - extract(url)
 *  - getMediaInfo(result)
 *  - getAvailableFormats(result)
 *  - download(item, options)
 *  - handleError(error)
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const config = require('../config');
const logger = require('../logger');
const { AppError } = require('../errors');
const { detectToolchain, cleanEnv } = require('../tooling');
const { createZipArchive } = require('../zip');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

class ExtractorStreamRegistry {
  constructor(ttlMs = 20 * 60 * 1000) {
    this.ttlMs = ttlMs;
    this.streams = new Map();
  }

  prune() {
    const now = Date.now();
    for (const [token, entry] of this.streams.entries()) {
      if (entry.expiresAt <= now) {
        if (entry.localFilePath && fs.existsSync(entry.localFilePath)) {
          try {
            fs.unlinkSync(entry.localFilePath);
          } catch (_) {}
        }
        this.streams.delete(token);
      }
    }
  }

  registerStream({
    targetUrl = null,
    localFilePath = null,
    username = '@user',
    mediaKind = 'video',
    quality = 'hd',
    targetFormat = 'mp4',
    prepareFn = null,
  }) {
    this.prune();
    const token = crypto.randomBytes(18).toString('base64url');
    const now = Date.now();
    const entry = {
      token,
      targetUrl,
      localFilePath,
      username: username ? String(username).replace(/^@+/, '') : 'user',
      mediaKind: mediaKind === 'photo' ? 'photo' : mediaKind === 'audio' ? 'audio' : 'video',
      quality: String(quality || 'hd').toLowerCase(),
      targetFormat: String(targetFormat || 'mp4').toLowerCase().replace(/^\./, ''),
      prepareFn,
      createdAt: now,
      expiresAt: now + this.ttlMs,
    };
    this.streams.set(token, entry);
    return token;
  }

  getStream(token) {
    if (!token) return null;
    const entry = this.streams.get(token);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.streams.delete(token);
      return null;
    }
    return entry;
  }
}

const sharedStreamRegistry = new ExtractorStreamRegistry();

class BaseExtractor {
  constructor({ platformId, platformName, domains = [] }) {
    this.platformId = platformId;
    this.platformName = platformName;
    this.domains = domains;
    this.registry = sharedStreamRegistry;
  }

  /**
   * Determine if this adapter handles the given URL.
   * @param {string} rawUrl
   * @returns {boolean}
   */
  detect(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    try {
      const withProto = /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`;
      const parsed = new URL(withProto);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
      return this.domains.some(d => host === d || host.endsWith(`.${d}`));
    } catch (_) {
      return false;
    }
  }

  /**
   * Resolve canonical URL or expand redirects.
   * @param {string} rawUrl
   * @returns {Promise<string>}
   */
  async resolve(rawUrl) {
    if (!rawUrl) return '';
    const trimmed = rawUrl.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  }

  /**
   * Main media extraction method.
   * Must return standard MDY multi-media payload.
   * @param {string} rawUrl
   * @returns {Promise<object>}
   */
  async extract(_rawUrl) {
    throw new Error(`extract() must be implemented by ${this.constructor.name}`);
  }

  /**
   * Get formatted media metadata info.
   */
  getMediaInfo(result) {
    if (!result) return null;
    return {
      platform: result.platform || this.platformId,
      username: result.username || `@${this.platformId}`,
      title: result.title || `${this.platformName} Media`,
      type: result.type || 'video',
      thumbnail: result.thumbnail || null,
      duration: result.duration || null,
    };
  }

  /**
   * Get available qualities and download formats.
   */
  getAvailableFormats(result) {
    if (!result) return { qualities: [], downloads: {} };
    return {
      type: result.type || 'video',
      qualities: Array.isArray(result.qualities) ? result.qualities : [],
      downloads: result.downloads || {},
      images: Array.isArray(result.images) ? result.images : [],
      videos: Array.isArray(result.videos) ? result.videos : [],
    };
  }

  /**
   * Resolve a registered stream token for a given requested quality or item index.
   * @param {object} extractedData
   * @param {string} [requestedQuality]
   * @param {number|string} [itemIndex]
   * @returns {string|null}
   */
  resolveStreamTokenForRequest(extractedData, requestedQuality, itemIndex = null) {
    if (!extractedData) return null;
    const reqQ = String(requestedQuality || '').toLowerCase().trim();
    const hasExplicitIdx =
      itemIndex !== undefined &&
      itemIndex !== null &&
      itemIndex !== '' &&
      !Number.isNaN(Number.parseInt(itemIndex, 10)) &&
      Number.parseInt(itemIndex, 10) >= 0;
    const idx = hasExplicitIdx ? Number.parseInt(itemIndex, 10) : -1;

    // 1. If explicit item index is provided and items array exists:
    if (Array.isArray(extractedData.items) && hasExplicitIdx && idx >= 0 && idx < extractedData.items.length) {
      const item = extractedData.items[idx];
      const match = String(item.downloadUrl || item.url || '').match(/\/api\/download\/stream\/([A-Za-z0-9_-]+)/);
      if (match) return match[1];
    }

    // 2. If qualities match reqQ:
    if (Array.isArray(extractedData.qualities) && reqQ) {
      const qMatch = extractedData.qualities.find(
        q => String(q.quality || '').toLowerCase() === reqQ ||
             String(q.id || '').toLowerCase() === reqQ ||
             String(q.resolution || '').toLowerCase() === reqQ
      );
      if (qMatch && qMatch.url) {
        const m = String(qMatch.url).match(/\/api\/download\/stream\/([A-Za-z0-9_-]+)/);
        if (m) return m[1];
      }
    }

    // 3. If downloads map has matching key (e.g. hd, normal, best, mp4):
    if (extractedData.downloads && reqQ && extractedData.downloads[reqQ]) {
      const m = String(extractedData.downloads[reqQ]).match(/\/api\/download\/stream\/([A-Za-z0-9_-]+)/);
      if (m) return m[1];
    }

    // 4. Default priority in downloads map: hd > best > mp4 > normal:
    if (extractedData.downloads) {
      const candidate = extractedData.downloads.hd || extractedData.downloads.best || extractedData.downloads.mp4 || extractedData.downloads.normal;
      if (candidate) {
        const m = String(candidate).match(/\/api\/download\/stream\/([A-Za-z0-9_-]+)/);
        if (m) return m[1];
      }
    }

    // 5. Items fallback:
    if (Array.isArray(extractedData.items) && extractedData.items.length > 0) {
      const item = extractedData.items[0];
      const m = String(item.downloadUrl || item.url || '').match(/\/api\/download\/stream\/([A-Za-z0-9_-]+)/);
      if (m) return m[1];
    }

    return null;
  }

  /**
   * Download item or prepare download stream.
   */
  async download(item, options = {}) {
    if (!item) throw new AppError('BAD_REQUEST', 'Item is required for download.');
    return {
      status: 'success',
      url: item.downloadUrl || item.url,
      format: options.format || 'mp4',
    };
  }

  /**
   * Standard error classifier.
   */
  handleError(err) {
    if (err instanceof AppError) return err;
    const msg = String(err?.message || '').toLowerCase();

    if (msg.includes('private') || msg.includes('login required') || msg.includes('authentication')) {
      return new AppError('MEDIA_PRIVATE', 'This content is private or requires authentication to access.');
    }
    if (msg.includes('expired') || msg.includes('not found') || msg.includes('404') || msg.includes('deleted')) {
      return new AppError('MEDIA_NOT_FOUND', 'The requested media was not found or has expired/been deleted.');
    }
    if (msg.includes('rate limit') || msg.includes('too many requests') || msg.includes('429')) {
      return new AppError('RATE_LIMITED', 'Upstream rate limit reached. Please try again shortly.');
    }
    if (msg.includes('timeout') || msg.includes('timed out')) {
      return new AppError('TIMEOUT', 'Connection to the media server timed out. Please try again.');
    }

    return new AppError('PROCESSING_FAILED', err?.message || 'Media extraction failed.');
  }

  /**
   * Merge separate video and audio streams using native FFmpeg.
   * Returns path to merged MP4 file.
   */
  async mergeSeparateStreams(videoUrl, audioUrl, prefix = 'merged') {
    const tools = detectToolchain();
    if (!tools.ffmpeg) {
      throw new AppError('PROCESSING_FAILED', 'FFmpeg is required for merging audio and video streams.');
    }

    const storageBase = config.storagePath || path.join(process.cwd(), 'storage');
    const tempDir = path.join(storageBase, 'temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const rand = crypto.randomBytes(8).toString('hex');
    const outPath = path.join(tempDir, `${prefix}_${rand}.mp4`);

    const args = [
      '-y',
      '-user_agent', USER_AGENT,
      '-i', videoUrl,
      '-user_agent', USER_AGENT,
      '-i', audioUrl,
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-movflags', '+faststart',
      outPath,
    ];

    return new Promise((resolve, reject) => {
      const proc = spawn(tools.ffmpeg.cmd, args, {
        shell: false,
        windowsHide: true,
        env: cleanEnv(),
      });

      let stderr = '';
      proc.stderr.on('data', d => {
        stderr += d.toString();
      });

      const timer = setTimeout(() => {
        proc.kill('SIGKILL');
        reject(new AppError('TIMEOUT', 'FFmpeg stream merge timed out.'));
      }, 60_000);

      proc.on('close', code => {
        clearTimeout(timer);
        if (code === 0 && fs.existsSync(outPath) && fs.statSync(outPath).size > 0) {
          resolve(outPath);
        } else {
          try {
            if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
          } catch (_) {}
          logger.warn('ffmpeg_merge_failed', { code, stderr: stderr.slice(-300) });
          reject(new AppError('PROCESSING_FAILED', 'Failed to merge video and audio streams.'));
        }
      });

      proc.on('error', err => {
        clearTimeout(timer);
        reject(new AppError('PROCESSING_FAILED', `FFmpeg error: ${err.message}`));
      });
    });
  }

  /**
   * Download photos and build a clean flat ZIP archive.
   */
  async createPhotosZip(photoUrls, username = 'user') {
    if (!Array.isArray(photoUrls) || photoUrls.length === 0) {
      throw new AppError('MEDIA_NOT_FOUND', 'No photos available to package into ZIP.');
    }

    const cleanUser = String(username || 'user').replace(/^@+/, '').replace(/[^a-zA-Z0-9_.-]/g, '_');
    const entries = [];

    for (let i = 0; i < photoUrls.length; i++) {
      const pUrl = photoUrls[i];
      try {
        const res = await fetch(pUrl, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length === 0) continue;

        let ext = 'jpg';
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('png')) ext = 'png';
        else if (ct.includes('webp')) ext = 'webp';
        else if (ct.includes('gif')) ext = 'gif';
        else if (pUrl.includes('.png')) ext = 'png';
        else if (pUrl.includes('.webp')) ext = 'webp';

        const filename = `${String(i + 1).padStart(3, '0')}.${ext}`;
        entries.push({ filename, data: buf });
      } catch (err) {
        logger.warn('zip_photo_fetch_failed', { index: i, error: err.message });
      }
    }

    if (entries.length === 0) {
      throw new AppError('SOURCE_UNAVAILABLE', 'Could not retrieve images for ZIP packaging.');
    }

    const zipBuffer = createZipArchive(entries);
    const rand8 = crypto.randomBytes(4).toString('hex');
    const zipFilename = `mdy.web.id-${cleanUser}-${rand8}.zip`;

    return {
      zipBuffer,
      filename: zipFilename,
      count: entries.length,
    };
  }
}

module.exports = {
  BaseExtractor,
  ExtractorStreamRegistry,
  sharedStreamRegistry,
  USER_AGENT,
};
