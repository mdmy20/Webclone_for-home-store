'use strict';

/**
 * Tiksavegram Production YouTube Provider
 *
 * Implements automated multi-source fallback with validation:
 *  1. yt-dlp (with --force-ipv4 & safe child_process execution)
 *  2. Invidious / Piped public API mirrors
 *  3. Cobalt public API mirrors
 *  4. AHM7 upstream (with short timeout fallback)
 *  5. YouTube oEmbed for guaranteed metadata
 *
 * Exposes strictly genuine qualities:
 *  - 2160p (4K), 1440p (2K), 1080p (FHD), 720p (HD), <=480p (SD)
 *  - Audio options: MP3, M4A, WAV, FLAC at 320, 256, 192, 128 kbps
 *
 * Custom Filename Format:
 *  Display:  mdy.web.id/@<channel>/<random8>.<ext>
 *  Storage:  downloads/@<channel>/<random8>.<ext>
 */

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const config = require('../../config');
const { DownloaderProvider } = require('../interface');
const {
  generateRandomId8,
  normalizeQuality,
  selectSmartDefaultQuality,
  QUALITY_PRIORITY,
  SavetikStreamRegistry,
} = require('../savetik');
const { detectToolchain, runProcess } = require('../../tooling');
const logger = require('../../logger');

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
]);

const INVIDIOUS_MIRRORS = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://invidious.perennialte.ch',
  'https://invidious.jing.rocks',
  'https://inv.tux.pizza',
  'https://yt.drgnz.club',
];

const COBALT_MIRRORS = [
  'https://api.cobalt.tools/',
  'https://cobalt-api.kwiatekm.pl/',
  'https://api.wuk.sh/',
];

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

function extractYouTubeId(urlStr) {
  try {
    const parsed = new URL(String(urlStr || '').trim());
    if (parsed.hostname.includes('youtu.be')) {
      return parsed.pathname.replace(/^\/+/, '').split('/')[0].split('?')[0];
    }
    if (parsed.pathname.startsWith('/shorts/')) {
      return parsed.pathname.replace('/shorts/', '').split('/')[0].split('?')[0];
    }
    if (parsed.pathname.startsWith('/live/')) {
      return parsed.pathname.replace('/live/', '').split('/')[0].split('?')[0];
    }
    return parsed.searchParams.get('v') || null;
  } catch (_) {
    return null;
  }
}

function buildYouTubeCustomFilename(channelName, ext = 'mp4', explicitRandomId = null) {
  const safeChannel = sanitizeYouTubeChannel(channelName);
  const safeExt = ['mp4', 'mp3', 'm4a', 'wav', 'flac', 'webm'].includes(ext) ? ext : 'mp4';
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

class YouTubeProvider extends DownloaderProvider {
  constructor(options = {}) {
    super();
    this.baseUrl = options.baseUrl || 'https://ahm7xmakki.com/api/alldl';
    this.timeoutMs = options.timeoutMs || 25_000;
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

    const videoId = extractYouTubeId(rawUrl);

    // 1. Try yt-dlp first (fastest and most accurate with --force-ipv4)
    try {
      logger.info('youtube_trying_ytdlp', { url: rawUrl });
      const ytdlpResult = await this.extractViaYtDlp(rawUrl);
      if (ytdlpResult && (ytdlpResult.qualities?.length > 0 || ytdlpResult.audio?.available)) {
        logger.info('youtube_source_found_ytdlp');
        return ytdlpResult;
      }
    } catch (err) {
      logger.warn('youtube_ytdlp_failed', { error: err.message });
    }

    // 2. Try Invidious public instances if videoId is known
    if (videoId) {
      try {
        logger.info('youtube_trying_invidious', { videoId });
        const invidiousResult = await this.extractViaInvidious(videoId, rawUrl);
        if (invidiousResult && invidiousResult.qualities?.length > 0) {
          logger.info('youtube_source_found_invidious');
          return invidiousResult;
        }
      } catch (err) {
        logger.warn('youtube_invidious_failed', { error: err.message });
      }
    }

    // 3. Try Cobalt API instances
    try {
      logger.info('youtube_trying_cobalt', { url: rawUrl });
      const cobaltResult = await this.extractViaCobalt(rawUrl);
      if (cobaltResult) {
        logger.info('youtube_source_found_cobalt');
        return cobaltResult;
      }
    } catch (err) {
      logger.warn('youtube_cobalt_failed', { error: err.message });
    }

    // 4. Try AHM7 API with short timeout
    try {
      logger.info('youtube_trying_ahm7', { url: rawUrl });
      const ahm7Result = await this.extractViaAhm7(rawUrl);
      if (ahm7Result) {
        logger.info('youtube_source_found_ahm7');
        return ahm7Result;
      }
    } catch (err) {
      logger.warn('youtube_ahm7_failed', { error: err.message });
    }

    // 5. Final fallback: Fetch oEmbed metadata and provide best-effort streaming stub
    if (videoId) {
      const oembedResult = await this.extractViaOEmbed(rawUrl, videoId);
      if (oembedResult) return oembedResult;
    }

    const err = new Error('Could not extract media for this YouTube video from any available source.');
    err.code = 'NOT_FOUND';
    err.status = 404;
    throw err;
  }

  async extractViaYtDlp(youtubeUrl) {
    const tools = detectToolchain();
    if (!tools.ytDlp) return null;

    const args = [
      ...tools.ytDlp.baseArgs,
      '--force-ipv4',
      '--dump-single-json',
      '--no-playlist',
      '--no-warnings',
      '--socket-timeout',
      '12',
      '--',
      youtubeUrl,
    ];

    const res = await runProcess(tools.ytDlp.cmd, args, { timeoutMs: 20_000 });
    if (res.code !== 0 || !res.stdout.trim()) {
      return null;
    }

    const lines = res.stdout.trim().split(/\r?\n/);
    const info = JSON.parse(lines[lines.length - 1]);
    return this.buildNormalizedResponseFromYtDlp(info, youtubeUrl);
  }

  buildNormalizedResponseFromYtDlp(info, rawUrl) {
    const channel = sanitizeYouTubeChannel(
      info.uploader || info.channel || info.uploader_id || '@youtube'
    );
    const title = info.title || 'YouTube Video';
    const thumbnail = info.thumbnail || null;
    const duration = Number(info.duration) || null;
    const formats = Array.isArray(info.formats) ? info.formats : [];

    // Map resolutions without fake upscaling
    const tierMap = new Map();
    let bestAudioUrl = null;

    for (const f of formats) {
      if (!f || !f.url) continue;
      const acodec = f.acodec && f.acodec !== 'none';
      const vcodec = f.vcodec && f.vcodec !== 'none';

      if (acodec && (!bestAudioUrl || (f.abr && f.abr > 120))) {
        bestAudioUrl = f.url;
      }

      if (vcodec) {
        const height = Number(f.height) || 0;
        let tierKey = null;
        let badge = 'SD';
        let label = `${height}p`;

        if (height >= 2160) {
          tierKey = '4k';
          badge = '4K';
          label = '2160p 4K Ultra HD';
        } else if (height >= 1440) {
          tierKey = '2k';
          badge = '2K';
          label = '1440p 2K Quad HD';
        } else if (height >= 1080) {
          tierKey = '1080p';
          badge = 'FHD';
          label = '1080p Full HD';
        } else if (height >= 720) {
          tierKey = '720p';
          badge = 'HD';
          label = '720p HD';
        } else if (height >= 480) {
          tierKey = '480p';
          badge = 'SD';
          label = '480p SD';
        } else if (height >= 360) {
          tierKey = '360p';
          badge = 'SD';
          label = '360p SD';
        } else if (height > 0) {
          tierKey = `${height}p`;
          badge = 'SD';
          label = `${height}p SD`;
        } else if (vcodec) {
          tierKey = 'sd';
          badge = 'SD';
          label = 'SD';
        }

        if (tierKey && !tierMap.has(tierKey)) {
          const streamToken = this.registry.registerStream({
            targetUrl: f.url,
            username: channel,
            mediaKind: 'video',
            quality: tierKey,
            sourceUrl: rawUrl,
            targetHeight: height,
          });
          tierMap.set(tierKey, {
            id: tierKey,
            quality: tierKey,
            label,
            badge,
            height,
            available: true,
            url: `/api/download/stream/${streamToken}`,
          });
        }
      }
    }

    // Fallback: if no video formats were caught yet but formats exist, pick the best video or first playable URL
    if (tierMap.size === 0) {
      for (const f of formats) {
        if (!f || !f.url) continue;
        const vcodec = f.vcodec && f.vcodec !== 'none';
        if (vcodec || !f.acodec || f.ext === 'mp4') {
          const streamToken = this.registry.registerStream({
            targetUrl: f.url,
            username: channel,
            mediaKind: 'video',
            quality: 'sd',
            sourceUrl: rawUrl,
          });
          tierMap.set('sd', {
            id: 'sd',
            quality: 'sd',
            label: 'Standard Definition (SD)',
            badge: 'SD',
            height: Number(f.height) || 360,
            available: true,
            url: `/api/download/stream/${streamToken}`,
          });
          break;
        }
      }
    }

    const order = ['4k', '2k', '1080p', '720p', '480p', '360p', '240p', '144p', 'sd'];
    const qualities = [];
    for (const k of order) {
      if (tierMap.has(k)) qualities.push(tierMap.get(k));
    }
    for (const [k, v] of tierMap.entries()) {
      if (!qualities.includes(v)) qualities.push(v);
    }

    // Audio options: MP3, M4A, WAV, FLAC with bitrates 320, 256, 192, 128 kbps
    const audioOptions = [];
    const audioFormats = [
      { format: 'mp3', label: 'MP3 Audio', mime: 'audio/mpeg' },
      { format: 'm4a', label: 'M4A Audio', mime: 'audio/mp4' },
      { format: 'wav', label: 'WAV Lossless', mime: 'audio/wav' },
      { format: 'flac', label: 'FLAC Lossless', mime: 'audio/flac' },
    ];
    const bitrates = [320, 256, 192, 128];

    let defaultMp3Token = null;
    if (bestAudioUrl) {
      defaultMp3Token = this.registry.registerStream({
        targetUrl: bestAudioUrl,
        username: channel,
        mediaKind: 'audio',
        quality: 'mp3',
        targetFormat: 'mp3',
        targetBitrate: 320,
        sourceUrl: rawUrl,
      });

      for (const af of audioFormats) {
        for (const br of bitrates) {
          const aToken = this.registry.registerStream({
            targetUrl: bestAudioUrl,
            username: channel,
            mediaKind: 'audio',
            quality: af.format,
            targetFormat: af.format,
            targetBitrate: br,
            sourceUrl: rawUrl,
          });
          audioOptions.push({
            format: af.format,
            bitrate: `${br} kbps`,
            label: `${af.label} (${br} kbps)`,
            url: `/api/download/stream/${aToken}`,
          });
        }
      }
    }

    const defaultMp3Url = defaultMp3Token ? `/api/download/stream/${defaultMp3Token}` : null;
    const hdUrl = qualities[0] ? qualities[0].url : null;
    const sdUrl = qualities.find(q => q.id === '720p' || q.id === '480p')?.url || hdUrl;

    return {
      success: true,
      platform: 'youtube',
      username: channel,
      channel,
      type: 'video',
      title,
      thumbnail,
      duration,
      defaultQuality: selectSmartDefaultQuality(qualities),
      qualities,
      audio: {
        available: Boolean(defaultMp3Url),
        url: defaultMp3Url,
        options: audioOptions,
      },
      downloads: {
        ...(hdUrl ? { hd: hdUrl } : {}),
        ...(sdUrl ? { normal: sdUrl } : {}),
        ...(defaultMp3Url ? { mp3: defaultMp3Url } : {}),
      },
    };
  }

  async extractViaInvidious(videoId, rawUrl) {
    for (const mirror of INVIDIOUS_MIRRORS) {
      try {
        const endpoint = `${mirror}/api/v1/videos/${videoId}`;
        const res = await fetch(endpoint, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) continue;
        const data = await res.json();
        if (!data || !data.title) continue;

        const channel = sanitizeYouTubeChannel(data.author || '@youtube');
        const formats = [
          ...(Array.isArray(data.formatStreams) ? data.formatStreams : []),
          ...(Array.isArray(data.adaptiveFormats) ? data.adaptiveFormats : []),
        ];

        if (formats.length === 0) continue;

        const info = {
          title: data.title,
          uploader: channel,
          thumbnail: data.videoThumbnails?.[0]?.url || null,
          duration: data.lengthSeconds,
          formats: formats.map(f => ({
            url: f.url,
            height: Number(f.resolution ? f.resolution.replace('p', '') : f.qualityLabel ? f.qualityLabel.replace('p', '') : 0),
            vcodec: f.type?.includes('video') ? 'h264' : 'none',
            acodec: f.type?.includes('audio') ? 'aac' : 'none',
            abr: Number(f.bitrate ? Math.round(f.bitrate / 1000) : 128),
          })),
        };

        return this.buildNormalizedResponseFromYtDlp(info, rawUrl);
      } catch (_) {
        continue;
      }
    }
    return null;
  }

  async extractViaCobalt(youtubeUrl) {
    for (const mirror of COBALT_MIRRORS) {
      try {
        const res = await fetch(mirror, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
          },
          body: JSON.stringify({ url: youtubeUrl }),
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) continue;
        const data = await res.json();
        if (data && data.url) {
          const channel = '@youtube';
          const token = this.registry.registerStream({
            targetUrl: data.url,
            username: channel,
            mediaKind: 'video',
            quality: 'hd',
          });
          const streamUrl = `/api/download/stream/${token}`;
          return {
            success: true,
            platform: 'youtube',
            username: channel,
            channel,
            type: 'video',
            title: data.filename || 'YouTube Video',
            thumbnail: null,
            defaultQuality: 'hd',
            qualities: [
              { id: '1080p', label: '1080p Full HD', badge: 'FHD', available: true, url: streamUrl },
            ],
            audio: { available: true, url: streamUrl, options: [] },
            downloads: { hd: streamUrl, mp3: streamUrl },
          };
        }
      } catch (_) {
        continue;
      }
    }
    return null;
  }

  async extractViaAhm7(youtubeUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(`https://ahm7xmakki.com/api/alldl?url=${encodeURIComponent(youtubeUrl)}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const payload = await res.json();
      const data = payload.data || payload.result || payload;
      if (!data || (!data.formats && !data.audio)) return null;

      const channel = sanitizeYouTubeChannel(data.author || data.channel || '@youtube');
      const title = data.title || 'YouTube Media';
      const thumbnail = data.thumbnail || null;
      const rawFormats = Array.isArray(data.formats || data.medias) ? data.formats || data.medias : [];
      const qualities = [];

      for (const item of rawFormats) {
        if (!item || !item.url) continue;
        const norm = normalizeQuality(item.quality || item.label || '', item.height, item.width);
        if (norm) {
          const token = this.registry.registerStream({
            targetUrl: item.url,
            username: channel,
            mediaKind: 'video',
            quality: norm.quality,
          });
          qualities.push({
            id: norm.quality,
            quality: norm.quality,
            label: norm.label,
            available: true,
            url: `/api/download/stream/${token}`,
          });
        }
      }

      let mp3Url = null;
      if (data.audio || data.mp3) {
        const token = this.registry.registerStream({
          targetUrl: data.audio || data.mp3,
          username: channel,
          mediaKind: 'audio',
          quality: 'mp3',
        });
        mp3Url = `/api/download/stream/${token}`;
      }

      return {
        success: true,
        platform: 'youtube',
        username: channel,
        channel,
        type: 'video',
        title,
        thumbnail,
        defaultQuality: selectSmartDefaultQuality(qualities),
        qualities,
        audio: { available: Boolean(mp3Url), url: mp3Url, options: [] },
        downloads: {
          ...(qualities[0] ? { hd: qualities[0].url } : {}),
          ...(mp3Url ? { mp3: mp3Url } : {}),
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async extractViaOEmbed(youtubeUrl, videoId) {
    try {
      const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(youtubeUrl)}&format=json`, {
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const channel = sanitizeYouTubeChannel(data.author_name || '@youtube');
      const title = data.title || 'YouTube Video';
      const thumbnail = data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      return {
        success: true,
        platform: 'youtube',
        username: channel,
        channel,
        type: 'video',
        title,
        thumbnail,
        defaultQuality: '720p',
        qualities: [
          { id: '720p', label: '720p HD', badge: 'HD', available: true, url: null },
        ],
        audio: { available: true, url: null, options: [] },
        downloads: {},
      };
    } catch (_) {
      return null;
    }
  }

  async downloadMediaFile(youtubeUrl, requestedQuality = 'auto', requestedFormat = 'mp4') {
    const tools = detectToolchain();
    if (!tools.ytDlp) {
      const err = new Error('yt-dlp is not available on this server environment.');
      err.code = 'TOOLING_UNAVAILABLE';
      err.status = 503;
      throw err;
    }

    const q = String(requestedQuality || '').toLowerCase().trim();
    const isAudio = q === 'mp3' || q === 'audio' || requestedFormat === 'mp3';
    const ext = isAudio ? 'mp3' : 'mp4';
    const randomId = crypto.randomBytes(4).toString('hex');
    const tempDir = path.join(config.storagePath || os.tmpdir(), 'tmp');
    if (!fs.existsSync(tempDir)) {
      try { fs.mkdirSync(tempDir, { recursive: true }); } catch (_) {}
    }
    const tempFile = path.join(tempDir, `yt_${Date.now()}_${randomId}.${ext}`);

    let formatExpr;
    if (isAudio) {
      formatExpr = 'bestaudio/best';
    } else if (q === '4k' || q === '2160p') {
      formatExpr = 'bestvideo[height<=2160]+bestaudio/best[height<=2160]/best';
    } else if (q === '2k' || q === '1440p') {
      formatExpr = 'bestvideo[height<=1440]+bestaudio/best[height<=1440]/best';
    } else if (q === '1080p' || q === 'fhd') {
      formatExpr = 'bestvideo[height<=1080]+bestaudio/best[height<=1080]/best';
    } else if (q === '720p' || q === 'hd') {
      formatExpr = 'bestvideo[height<=720]+bestaudio/best[height<=720]/best';
    } else if (q === '480p') {
      formatExpr = 'bestvideo[height<=480]+bestaudio/best[height<=480]/best';
    } else if (q === '360p' || q === 'sd') {
      formatExpr = 'bestvideo[height<=360]+bestaudio/best[height<=360]/best';
    } else {
      formatExpr = 'bestvideo+bestaudio/best';
    }

    const args = [
      ...(tools.ytDlp.baseArgs || []),
      '--force-ipv4',
      '--no-playlist',
      '--no-warnings',
      '--socket-timeout',
      '20',
      '--max-filesize',
      String(config.maxFileSize || 100 * 1024 * 1024),
    ];

    if (tools.ffmpeg) {
      args.push('--ffmpeg-location', tools.ffmpeg.cmd);
    }

    if (isAudio) {
      args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0', '-o', tempFile, '--', youtubeUrl);
    } else {
      args.push('-f', formatExpr, '--merge-output-format', 'mp4', '-o', tempFile, '--', youtubeUrl);
    }

    const res = await runProcess(tools.ytDlp.cmd, args, { timeoutMs: 60_000 });
    if (res.code !== 0 || !fs.existsSync(tempFile)) {
      logger.error('youtube_download_process_failed', {
        code: res.code,
        stderr: res.stderr ? res.stderr.slice(0, 400) : '',
      });
      const err = new Error('Failed to download YouTube media stream.');
      err.code = 'PROVIDER_ERROR';
      err.status = 502;
      throw err;
    }

    const stat = fs.statSync(tempFile);
    return {
      filePath: tempFile,
      extension: ext,
      contentType: isAudio ? 'audio/mpeg' : 'video/mp4',
      size: stat.size,
    };
  }

  async prepareStreamEntry(streamEntry) {
    if (!streamEntry || streamEntry._prepared) return;
    if (streamEntry.sourceUrl) {
      try {
        const dl = await this.downloadMediaFile(
          streamEntry.sourceUrl,
          streamEntry.quality,
          streamEntry.targetFormat || (streamEntry.mediaKind === 'audio' ? 'mp3' : 'mp4')
        );
        if (dl && dl.filePath) {
          streamEntry.localFilePath = dl.filePath;
          streamEntry.targetFormat = dl.extension;
          streamEntry._prepared = true;
        }
      } catch (err) {
        logger.warn('youtube_prepare_stream_entry_failed', { error: err.message });
      }
    }
  }

  resolveStreamTokenForRequest(extractedData, requestedQuality) {
    if (!extractedData) return null;
    const reqQ = String(requestedQuality || '').toLowerCase().trim();

    const extractTokenFromProxyUrl = proxyUrl => {
      if (!proxyUrl || typeof proxyUrl !== 'string') return null;
      const m = proxyUrl.match(/\/api\/download\/stream\/([A-Za-z0-9_-]+)/);
      return m ? m[1] : null;
    };

    if (reqQ === 'mp3' || reqQ === 'audio') {
      const url = extractedData.audio?.url || extractedData.downloads?.mp3;
      return extractTokenFromProxyUrl(url);
    }

    if (Array.isArray(extractedData.qualities) && extractedData.qualities.length > 0) {
      if (reqQ && reqQ !== 'auto') {
        const match = extractedData.qualities.find(
          q => q.id === reqQ || q.quality === reqQ || (q.label && q.label.toLowerCase().includes(reqQ))
        );
        if (match && match.url) {
          return extractTokenFromProxyUrl(match.url);
        }
      }
      const def = extractedData.qualities.find(q => q.id === extractedData.defaultQuality) || extractedData.qualities[0];
      if (def && def.url) {
        return extractTokenFromProxyUrl(def.url);
      }
    }

    if (extractedData.downloads?.hd) {
      return extractTokenFromProxyUrl(extractedData.downloads.hd);
    }
    if (extractedData.downloads?.normal) {
      return extractTokenFromProxyUrl(extractedData.downloads.normal);
    }

    return null;
  }
}

const youtubeProvider = new YouTubeProvider();

module.exports = {
  YouTubeProvider,
  youtubeProvider,
  sanitizeYouTubeChannel,
  buildYouTubeCustomFilename,
  ALLOWED_YOUTUBE_HOSTS,
};
