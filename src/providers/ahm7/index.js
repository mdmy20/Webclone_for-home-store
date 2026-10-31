'use strict';

/**
 * YouTube Provider — AHM7Provider (with automatic yt-dlp fallback)
 *
 * Primary endpoint (when reachable):
 *  GET ${AHM7_BASE_URL}?url=${encodeURIComponent(youtubeUrl)}
 *  Default AHM7_BASE_URL: https://ahm7xmakki.com/api/alldl
 *
 * Custom filename format for YouTube:
 *  Display:  mdy.web.id/@<channelname>/<random8>.<ext>
 *  Storage:  downloads/@<channelname>/<random8>.<ext>
 *  Fallback: mdy.web.id-@<channelname>-<random8>.<ext>
 */

const { DownloaderProvider } = require('../interface');
const {
  generateRandomId8,
  normalizeQuality,
  selectSmartDefaultQuality,
  QUALITY_PRIORITY,
  SavetikStreamRegistry,
} = require('../savetik');
const { runYtDlpJson } = require('../../tooling');

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

function sanitizeYouTubeChannel(rawChannel) {
  if (!rawChannel || typeof rawChannel !== 'string') {
    return '@youtube';
  }
  let cleaned = rawChannel.trim().replace(/^@+/, '');
  cleaned = cleaned
    .replace(/[^a-zA-Z0-9_.-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 48);
  return `@${cleaned || 'youtube'}`;
}

function buildYouTubeCustomFilename(channelName, ext = 'mp4', explicitRandomId = null) {
  const safeChannel = sanitizeYouTubeChannel(channelName);
  const safeExt = ['mp4', 'mp3', 'webm'].includes(ext) ? ext : 'mp4';
  const randomId =
    explicitRandomId && /^[A-Za-z0-9]{8}$/.test(explicitRandomId)
      ? explicitRandomId
      : generateRandomId8();

  return {
    channel: safeChannel,
    randomId,
    extension: safeExt,
    displayFilename: `mdy.web.id/${safeChannel}/${randomId}.${safeExt}`,
    storageKey: `downloads/${safeChannel}/${randomId}.${safeExt}`,
    fallbackFilename: `mdy.web.id-${safeChannel}-${randomId}.${safeExt}`,
  };
}

class AHM7Provider extends DownloaderProvider {
  constructor(options = {}) {
    super();
    this.baseUrl =
      options.baseUrl || process.env.AHM7_BASE_URL || 'https://ahm7xmakki.com/api/alldl';
    this.timeoutMs = options.timeoutMs || 6000;
    this.httpRequester = options.httpRequester || null;
    this.registry = options.registry || new SavetikStreamRegistry();
  }

  canHandle(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || '').trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
      return ALLOWED_YOUTUBE_HOSTS.has(host);
    } catch (_) {
      return false;
    }
  }

  async extract(rawUrl) {
    if (!this.canHandle(rawUrl)) {
      const err = new Error('Please enter a valid YouTube URL.');
      err.code = 'INVALID_URL';
      err.status = 400;
      throw err;
    }

    // 1. Try AHM7 API first
    try {
      const ahm7Result = await this.extractViaAhm7(rawUrl);
      if (ahm7Result) return ahm7Result;
    } catch (_) {
      // Fall back to yt-dlp if AHM7 times out or is unreachable
    }

    // 2. Fallback to yt-dlp metadata inspection
    return await this.extractViaYtDlp(rawUrl);
  }

  async extractViaAhm7(youtubeUrl) {
    let payload;
    if (typeof this.httpRequester === 'function') {
      payload = await this.httpRequester(youtubeUrl, { baseUrl: this.baseUrl });
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const endpoint = `${this.baseUrl}?url=${encodeURIComponent(youtubeUrl)}`;
        const res = await fetch(endpoint, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
          },
          signal: controller.signal,
        });
        if (!res.ok) return null;
        payload = await res.json();
      } finally {
        clearTimeout(timer);
      }
    }

    if (!payload || typeof payload !== 'object') return null;
    const data = payload.data || payload.result || payload;
    const channel = sanitizeYouTubeChannel(
      data.author || data.channel || data.uploader || '@youtube'
    );
    const title = data.title || 'YouTube Media';
    const thumbnail = data.thumbnail || null;

    const rawFormats = Array.isArray(data.formats || data.medias || data.videos)
      ? data.formats || data.medias || data.videos
      : [];

    const qualityMap = new Map();
    let mp3Url = data.audio || data.mp3 || null;

    for (const item of rawFormats) {
      if (!item || !item.url) continue;
      const mimeOrExt = `${item.ext || ''} ${item.mimeType || ''} ${item.type || ''}`.toLowerCase();
      if (mimeOrExt.includes('audio') || mimeOrExt.includes('mp3') || mimeOrExt.includes('m4a')) {
        if (!mp3Url) mp3Url = item.url;
        continue;
      }
      const norm = normalizeQuality(
        item.quality || item.label || item.resolution || '',
        Number(item.height) || null,
        Number(item.width) || null
      );
      if (norm && !qualityMap.has(norm.quality)) {
        const token = this.registry.registerStream({
          targetUrl: item.url,
          username: channel,
          mediaKind: 'video',
          quality: norm.quality,
        });
        qualityMap.set(norm.quality, {
          quality: norm.quality,
          label: norm.label,
          resolution: norm.resolution,
          url: `/api/download/stream/${token}`,
          available: true,
        });
      }
    }

    const qualities = [];
    for (const tier of QUALITY_PRIORITY) {
      if (qualityMap.has(tier)) qualities.push(qualityMap.get(tier));
    }

    let mp3ProxyUrl = null;
    if (mp3Url) {
      const mp3Token = this.registry.registerStream({
        targetUrl: mp3Url,
        username: channel,
        mediaKind: 'audio',
        quality: 'mp3',
      });
      mp3ProxyUrl = `/api/download/stream/${mp3Token}`;
    }

    if (qualities.length === 0 && !mp3ProxyUrl) return null;

    return {
      success: true,
      platform: 'youtube',
      channel,
      username: channel,
      type: 'video',
      title,
      thumbnail,
      defaultQuality: selectSmartDefaultQuality(qualities),
      qualities,
      audio: {
        available: Boolean(mp3ProxyUrl),
        url: mp3ProxyUrl,
      },
      downloads: {
        ...(qualities[0] ? { hd: qualities[0].url } : {}),
        ...(mp3ProxyUrl ? { mp3: mp3ProxyUrl } : {}),
      },
    };
  }

  async extractViaYtDlp(youtubeUrl) {
    const info = await runYtDlpJson(youtubeUrl, { timeoutMs: 25_000 });
    const channel = sanitizeYouTubeChannel(
      info.uploader_id || info.channel || info.uploader || '@youtube'
    );
    const formats = Array.isArray(info.formats) ? info.formats : [];
    const qualityMap = new Map();

    for (const f of formats) {
      if (!f || !f.url || !f.vcodec || f.vcodec === 'none') continue;
      const norm = normalizeQuality(f.format_note || '', Number(f.height) || null, Number(f.width) || null);
      if (norm && !qualityMap.has(norm.quality)) {
        qualityMap.set(norm.quality, {
          quality: norm.quality,
          label: norm.label,
          resolution: norm.resolution,
          available: true,
        });
      }
    }

    const qualities = [];
    for (const tier of QUALITY_PRIORITY) {
      if (qualityMap.has(tier)) qualities.push(qualityMap.get(tier));
    }

    return {
      success: true,
      platform: 'youtube',
      channel,
      username: channel,
      type: 'video',
      title: info.title || 'YouTube Video',
      thumbnail: info.thumbnail || null,
      defaultQuality: selectSmartDefaultQuality(qualities),
      qualities,
      audio: {
        available: true,
        url: null,
      },
    };
  }
}

module.exports = {
  AHM7Provider,
  sanitizeYouTubeChannel,
  buildYouTubeCustomFilename,
  ALLOWED_YOUTUBE_HOSTS,
};
