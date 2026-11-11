'use strict';

/**
 * Modular Source Detection & Adapter Architecture
 *
 * Implements:
 *  - SourceAdapterInterface (detect, analyze, getFormats, createDownloadJob)
 *  - TikTokAdapter
 *  - YouTubeAdapter
 *  - InstagramAdapter
 *  - ThreadsAdapter
 *  - XAdapter
 *  - FacebookAdapter
 *  - RedditAdapter
 *  - GenericAdapter ("Other")
 *  - SourceDetector & registry
 */

const path = require('node:path');
const config = require('../config');
const logger = require('../logger');
const { AppError } = require('../errors');
const { validateAndNormalizeUrl } = require('../security');
const { detectToolchain, runProcess } = require('../tooling');

const STANDARD_QUALITY_TIERS = [
  { id: '2160', height: 2160, label: '2160P', badge: '4K', displayLabel: '2160P 4K' },
  { id: '1440', height: 1440, label: '1440P', badge: '2K', displayLabel: '1440P 2K' },
  { id: '1080', height: 1080, label: '1080P', badge: 'FHD', displayLabel: '1080P FHD' },
  { id: '720', height: 720, label: '720P', badge: 'HD', displayLabel: '720P HD' },
  { id: '480', height: 480, label: '480P', badge: 'SD', displayLabel: '480P' },
  { id: '360', height: 360, label: '360P', badge: 'SD', displayLabel: '360P' },
];

const CORE_DISPLAY_TIERS = new Set([720, 1080, 1440, 2160]);

/**
 * Map a raw video height to its canonical quality tier height.
 * Never maps a lower resolution up to a higher tier (e.g. 1080p is never mapped to 1440p or 2160p).
 */
function bucketHeightToTier(rawHeight, rawWidth = 0) {
  const h = Number(rawHeight) || 0;
  const w = Number(rawWidth) || 0;
  if (h <= 0 && w <= 0) return null;

  // Support both landscape (e.g. 1920x1080) and vertical short-form video (e.g. 1080x1920)
  const shortSide = h > 0 && w > 0 ? Math.min(h, w) : h;
  const longSide = h > 0 && w > 0 ? Math.max(h, w) : h;

  if (shortSide >= 2160 || (longSide >= 3840 && shortSide >= 1600)) return 2160;
  if (shortSide >= 1440 || (longSide >= 2560 && shortSide >= 1080)) return 1440;
  if (shortSide >= 1080 || (longSide >= 1920 && shortSide >= 800)) return 1080;
  if (shortSide >= 720 || (longSide >= 1280 && shortSide >= 540)) return 720;
  if (shortSide >= 480) return 480;
  if (shortSide >= 240) return 360;
  return 360;
}

/**
 * Classify yt-dlp stderr output into a structured AppError.
 */
function classifyExtractorError(stderrText, sourceId) {
  const text = String(stderrText || '').toLowerCase();

  if (
    text.includes('drm') ||
    text.includes('widevine') ||
    text.includes('playready') ||
    text.includes('fairplay') ||
    text.includes('encrypted media')
  ) {
    return new AppError('DRM_PROTECTED');
  }

  if (
    text.includes('private video') ||
    text.includes('this video is private') ||
    text.includes('private account') ||
    text.includes('status code 403') ||
    text.includes('only available to') ||
    text.includes('friends-only') ||
    text.includes('subscribers-only') ||
    text.includes('members-only')
  ) {
    return new AppError('MEDIA_PRIVATE');
  }

  if (
    text.includes('sign in to confirm') ||
    text.includes('login required') ||
    text.includes('authentication') ||
    text.includes('cookies') ||
    text.includes('age-restricted') ||
    text.includes('requires payment') ||
    text.includes('paywall')
  ) {
    return new AppError('AUTH_REQUIRED');
  }

  if (
    text.includes('rate-limit') ||
    text.includes('too many requests') ||
    text.includes('http error 429')
  ) {
    return new AppError('UPSTREAM_RATE_LIMITED');
  }

  if (
    text.includes('unsupported url') ||
    text.includes('no suitable extractor')
  ) {
    return new AppError('SOURCE_UNSUPPORTED');
  }

  if (
    text.includes('video unavailable') ||
    text.includes('http error 404') ||
    text.includes('not found') ||
    text.includes('has been removed') ||
    text.includes('does not exist')
  ) {
    return new AppError('MEDIA_NOT_FOUND');
  }

  if (text.includes('timed out') || text.includes('timeout')) {
    return new AppError('TIMEOUT');
  }

  if (sourceId === 'threads') {
    return new AppError(
      'SOURCE_UNSUPPORTED',
      'This Threads post cannot be extracted publicly without authentication.'
    );
  }

  return new AppError('MEDIA_NOT_FOUND');
}

/**
 * Build the normalized format & quality plan from discovered streams.
 */
function buildFormatPlan(rawStreams, extractionMode = 'ytdlp') {
  const tierMap = new Map(); // height -> { height, maxFilesize, streams: [...] }
  let hasAudioSource = false;
  let hasVideoSource = false;

  for (const s of rawStreams) {
    const vcodec = s.vcodec && s.vcodec !== 'none' ? String(s.vcodec) : null;
    const acodec = s.acodec && s.acodec !== 'none' ? String(s.acodec) : null;

    if (acodec) hasAudioSource = true;
    if (vcodec) {
      hasVideoSource = true;
      const tierHeight = bucketHeightToTier(s.height, s.width);
      if (tierHeight) {
        const existing = tierMap.get(tierHeight) || {
          height: tierHeight,
          width: s.width || null,
          filesize: null,
          directUrl: null,
          ext: s.ext || 'mp4',
          hasAudio: false,
        };
        const sizeCandidate = Number(s.filesize || s.filesize_approx || 0) || null;
        if (sizeCandidate && (!existing.filesize || sizeCandidate > existing.filesize)) {
          existing.filesize = sizeCandidate;
        }
        if (s.directUrl && !existing.directUrl) {
          existing.directUrl = s.directUrl;
        }
        if (acodec) existing.hasAudio = true;
        tierMap.set(tierHeight, existing);
      }
    }
  }

  // If video is detected but height metadata wasn't explicitly reported by extractor,
  // allow AUTO (and mark specific resolution tiers unavailable unless known).
  const availableHeights = [...tierMap.keys()].sort((a, b) => b - a);
  const maxAvailableHeight = availableHeights.length > 0 ? availableHeights[0] : null;

  const qualities = [
    {
      id: 'auto',
      height: maxAvailableHeight,
      label: 'AUTO',
      badge: maxAvailableHeight ? `${maxAvailableHeight}P` : 'BEST',
      displayLabel: 'AUTO',
      available: hasVideoSource || hasAudioSource,
      reason: null,
      estimatedSize: maxAvailableHeight && tierMap.get(maxAvailableHeight)
        ? tierMap.get(maxAvailableHeight).filesize
        : null,
    },
  ];

  for (const tier of STANDARD_QUALITY_TIERS) {
    const found = tierMap.get(tier.height);
    const isCore = CORE_DISPLAY_TIERS.has(tier.height);
    if (!found && !isCore) {
      // Only include 480P / 360P when actually present on the source
      continue;
    }
    const available = Boolean(found);
    qualities.push({
      id: tier.id,
      height: tier.height,
      label: tier.label,
      badge: tier.badge,
      displayLabel: available
        ? tier.displayLabel
        : tier.height === 2160
          ? '4K — Not available'
          : `${tier.label} — Not available`,
      available,
      reason: available
        ? null
        : tier.height === 2160
          ? '4K — Not available from this source'
          : `${tier.label} is not provided by the source`,
      estimatedSize: found ? found.filesize : null,
      directUrl: found ? found.directUrl : null,
    });
  }

  const formats = [
    {
      id: 'mp4',
      label: 'MP4',
      type: 'video',
      mime: 'video/mp4',
      available: hasVideoSource,
    },
    {
      id: 'webm',
      label: 'WEBM',
      type: 'video',
      mime: 'video/webm',
      available: hasVideoSource,
    },
    {
      id: 'mp3',
      label: 'MP3',
      type: 'audio',
      mime: 'audio/mpeg',
      available: hasAudioSource || hasVideoSource,
    },
  ];

  return {
    extractionMode,
    hasVideo: hasVideoSource,
    hasAudio: hasAudioSource,
    maxHeight: maxAvailableHeight,
    availableHeights,
    qualities,
    formats,
  };
}

/**
 * Safe HTTP fetch with manual redirect resolution so every hop is SSRF-validated.
 */
async function safeFetchWithRedirects(rawUrl, options = {}, maxRedirects = 5) {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validated = await validateAndNormalizeUrl(currentUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 15_000);
    try {
      const response = await fetch(validated.normalizedUrl, {
        method: options.method || 'GET',
        headers: {
          'User-Agent': 'Tiksavegram/1.0 (+https://tiksavegram.app)',
          Accept: 'text/html,application/xhtml+xml,video/*,audio/*;q=0.9,*/*;q=0.8',
          ...(options.headers || {}),
        },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new AppError('MEDIA_NOT_FOUND');
        }
        currentUrl = new URL(location, validated.normalizedUrl).toString();
        continue;
      }

      return { response, finalUrl: validated.normalizedUrl };
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new AppError('INVALID_URL', 'Too many redirects.');
}

/**
 * Probe a direct HTTP media URL via FFmpeg to get real stream resolution, duration, and codecs.
 */
async function probeRemoteMediaUrl(mediaUrl, contentLength = null) {
  const tools = detectToolchain();
  if (!tools.ffmpeg) {
    throw new AppError('TOOLING_UNAVAILABLE');
  }

  const res = await runProcess(
    tools.ffmpeg.cmd,
    ['-hide_banner', '-reconnect', '1', '-i', mediaUrl],
    { timeoutMs: 20_000 }
  );

  const info = `${res.stderr || ''}\n${res.stdout || ''}`;

  let duration = null;
  const durMatch = info.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (durMatch) {
    duration = Math.round(
      Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
    );
  }

  let width = null;
  let height = null;
  let vcodec = null;
  const videoMatch = info.match(/Stream\s+#\d+:\d+[^\r\n]*Video:\s*([a-zA-Z0-9_]+)[^\r\n]*/);
  if (videoMatch) {
    vcodec = videoMatch[1].toLowerCase();
    const dim = videoMatch[0].match(/,\s*(\d{2,5})x(\d{2,5})(?:[\s,[]|$)/);
    if (dim) {
      width = Number.parseInt(dim[1], 10);
      height = Number.parseInt(dim[2], 10);
    }
  }

  let acodec = null;
  const audioMatch = info.match(/Stream\s+#\d+:\d+[^\r\n]*Audio:\s*([a-zA-Z0-9_]+)[^\r\n]*/);
  if (audioMatch) {
    acodec = audioMatch[1].toLowerCase();
  }

  if (!vcodec && !acodec) {
    return null;
  }

  return {
    width,
    height,
    vcodec,
    acodec,
    duration,
    filesize: contentLength,
    directUrl: mediaUrl,
  };
}

/**
 * Inspect direct media URLs or HTML pages with embedded <video>/<source> or OpenGraph video tags.
 */
async function inspectDirectOrHtmlMedia(normalizedUrl, sourceId) {
  let headOrGet;
  try {
    headOrGet = await safeFetchWithRedirects(normalizedUrl, {
      method: 'GET',
      headers: { Range: 'bytes=0-65535' },
      timeoutMs: 12_000,
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    return null;
  }

  const { response, finalUrl } = headOrGet;
  if (response.status === 401 || response.status === 403) {
    try { await response.body?.cancel(); } catch (_) {}
    throw new AppError('MEDIA_PRIVATE');
  }
  if (response.status === 451) {
    try { await response.body?.cancel(); } catch (_) {}
    throw new AppError('DRM_PROTECTED');
  }
  if (response.status === 404) {
    try { await response.body?.cancel(); } catch (_) {}
    throw new AppError('MEDIA_NOT_FOUND');
  }
  if (response.status === 429) {
    try { await response.body?.cancel(); } catch (_) {}
    throw new AppError('UPSTREAM_RATE_LIMITED');
  }
  if (!response.ok && response.status !== 206) {
    try { await response.body?.cancel(); } catch (_) {}
    return null;
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const contentRange = response.headers.get('content-range') || '';
  let totalBytes = Number(response.headers.get('content-length') || 0) || null;
  const rangeTotalMatch = contentRange.match(/\/(\d+)$/);
  if (rangeTotalMatch) {
    totalBytes = Number(rangeTotalMatch[1]);
  }

  if (totalBytes && totalBytes > config.maxFileSize) {
    try { await response.body?.cancel(); } catch (_) {}
    throw new AppError('FILE_TOO_LARGE');
  }

  const parsedUrl = new URL(finalUrl);
  const extMatch = parsedUrl.pathname.match(/\.(mp4|webm|mp3|m4a|mov)$/i);

  // Case 1: Direct video or audio file response
  if (
    contentType.startsWith('video/') ||
    contentType.startsWith('audio/') ||
    (extMatch && !contentType.includes('text/html'))
  ) {
    try { await response.body?.cancel(); } catch (_) {}
    const probed = await probeRemoteMediaUrl(finalUrl, totalBytes);
    if (!probed) {
      throw new AppError('MEDIA_NOT_FOUND');
    }
    if (probed.duration && probed.duration > config.maxDurationSeconds) {
      throw new AppError('MEDIA_TOO_LONG');
    }
    const rawName = path.basename(parsedUrl.pathname, path.extname(parsedUrl.pathname)) || 'Direct Media';
    const cleanTitle = decodeURIComponent(rawName).replace(/[-_]+/g, ' ').trim() || 'Direct Media';
    const plan = buildFormatPlan([probed], 'direct');

    return {
      source: sourceId,
      extractor: 'direct',
      title: cleanTitle,
      author: parsedUrl.hostname,
      thumbnailUrl: null,
      duration: probed.duration,
      mediaType: probed.vcodec ? 'video' : 'audio',
      plan,
    };
  }

  // Case 2: HTML document — check for DRM markers, private markers, or embedded <video>/<source>/OG tags
  if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
    const html = await response.text();

    if (/data-drm=["']true["']|widevine|fairplay|playready/i.test(html)) {
      throw new AppError('DRM_PROTECTED');
    }
    if (/data-private=["']true["']|meta\s+name=["']media-access["']\s+content=["']private["']/i.test(html)) {
      throw new AppError('MEDIA_PRIVATE');
    }

    const titleMatch =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const authorMatch =
      html.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i);
    const thumbMatch =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);

    // Collect candidate media URLs from <video src>, <source src>, and og:video
    const candidateUrls = new Set();
    const sourceRegex = /<(?:video|source)\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi;
    let match;
    while ((match = sourceRegex.exec(html)) !== null) {
      candidateUrls.add(match[1]);
    }
    const ogVideoRegex = /<meta[^>]+property=["']og:video(?::url|:secure_url)?["'][^>]+content=["']([^"']+)["']/gi;
    while ((match = ogVideoRegex.exec(html)) !== null) {
      candidateUrls.add(match[1]);
    }

    if (candidateUrls.size === 0) {
      return null;
    }

    const streams = [];
    let maxDuration = null;
    for (const rawCandidate of candidateUrls) {
      let resolvedUrl;
      try {
        resolvedUrl = new URL(rawCandidate, finalUrl).toString();
        const checked = await validateAndNormalizeUrl(resolvedUrl);
        resolvedUrl = checked.normalizedUrl;
      } catch (_) {
        continue;
      }

      const probed = await probeRemoteMediaUrl(resolvedUrl, null);
      if (probed) {
        streams.push(probed);
        if (probed.duration && (!maxDuration || probed.duration > maxDuration)) {
          maxDuration = probed.duration;
        }
      }
    }

    if (streams.length === 0) {
      return null;
    }

    if (maxDuration && maxDuration > config.maxDurationSeconds) {
      throw new AppError('MEDIA_TOO_LONG');
    }

    const resolvedThumb = thumbMatch
      ? (() => {
          try {
            return new URL(thumbMatch[1], finalUrl).toString();
          } catch (_) {
            return null;
          }
        })()
      : null;

    const plan = buildFormatPlan(streams, 'direct');
    return {
      source: sourceId,
      extractor: 'html5-media',
      title: (titleMatch && titleMatch[1].trim()) || 'Media Video',
      author: (authorMatch && authorMatch[1].trim()) || parsedUrl.hostname,
      thumbnailUrl: resolvedThumb,
      duration: maxDuration,
      mediaType: plan.hasVideo ? 'video' : 'audio',
      plan,
    };
  }

  try { await response.body?.cancel(); } catch (_) {}
  return null;
}

/**
 * Base class for all source adapters.
 */
class SourceAdapterInterface {
  constructor({ id, name, domains, supportsPublicExtraction = true }) {
    this.id = id;
    this.name = name;
    this.domains = domains || [];
    this.supportsPublicExtraction = supportsPublicExtraction;
  }

  /**
   * Determine if this adapter handles the given URL.
   */
  detect(urlObjOrString) {
    const hostname =
      typeof urlObjOrString === 'string'
        ? new URL(urlObjOrString).hostname.toLowerCase()
        : String(urlObjOrString.hostname || '').toLowerCase();

    return this.domains.some(domain => hostname === domain || hostname.endsWith(`.${domain}`));
  }

  /**
   * Analyze a normalized URL and return normalized metadata + available formats.
   */
  async analyze(normalizedUrl) {
    // First, try direct/HTML5 inspection for fast resolution of direct media or self-hosted pages
    // (or when source is GenericAdapter / local fixture server).
    if (this.id === 'other' || config.allowPrivateNetworkForTests) {
      const directResult = await inspectDirectOrHtmlMedia(normalizedUrl, this.id);
      if (directResult) {
        return directResult;
      }
    }

    // Next, invoke yt-dlp metadata analysis
    const tools = detectToolchain();
    if (!tools.ytDlp) {
      throw new AppError('TOOLING_UNAVAILABLE');
    }

    const args = [
      ...tools.ytDlp.baseArgs,
      '--force-ipv4',
      '--dump-single-json',
      '--no-playlist',
      '--no-warnings',
      '--no-progress',
      '--socket-timeout',
      '20',
      '--',
      normalizedUrl,
    ];

    const res = await runProcess(tools.ytDlp.cmd, args, {
      timeoutMs: config.analyzeTimeoutMs,
    });

    if (res.timedOut) {
      throw new AppError('TIMEOUT');
    }

    if (res.code !== 0 || !res.stdout.trim()) {
      throw classifyExtractorError(res.stderr || res.stdout, this.id);
    }

    let info;
    try {
      const lines = res.stdout.trim().split(/\r?\n/);
      info = JSON.parse(lines[lines.length - 1]);
    } catch (_) {
      throw new AppError('PROCESSING_FAILED', 'Failed to parse media metadata from source.');
    }

    if (info._type === 'playlist' && (!Array.isArray(info.entries) || info.entries.length !== 1)) {
      throw new AppError('PLAYLIST_UNSUPPORTED');
    }
    if (info._type === 'playlist' && Array.isArray(info.entries) && info.entries[0]) {
      info = info.entries[0];
    }

    if (info.drm || info.has_drm) {
      throw new AppError('DRM_PROTECTED');
    }

    if (info.is_live || info.live_status === 'is_live' || info.live_status === 'is_upcoming') {
      throw new AppError('LIVE_UNSUPPORTED');
    }

    if (
      info.availability &&
      ['private', 'premium_only', 'subscriber_only', 'needs_auth'].includes(info.availability)
    ) {
      throw new AppError(
        info.availability === 'private' ? 'MEDIA_PRIVATE' : 'AUTH_REQUIRED'
      );
    }

    const duration = Number.isFinite(Number(info.duration)) ? Math.round(Number(info.duration)) : null;
    if (duration && duration > config.maxDurationSeconds) {
      throw new AppError('MEDIA_TOO_LONG');
    }

    const rawFormats = Array.isArray(info.formats) && info.formats.length > 0
      ? info.formats
      : info.url
        ? [
            {
              url: info.url,
              width: info.width || null,
              height: info.height || null,
              vcodec: info.vcodec || 'h264',
              acodec: info.acodec || 'aac',
              ext: info.ext || 'mp4',
              filesize: info.filesize || info.filesize_approx || null,
            },
          ]
        : [];

    if (rawFormats.length === 0) {
      throw new AppError('MEDIA_NOT_FOUND');
    }

    const normalizedStreams = rawFormats
      .filter(f => f && !f.drm && f.protocol !== 'mhtml')
      .map(f => ({
        formatId: f.format_id,
        ext: f.ext || 'mp4',
        width: Number(f.width) || null,
        height: Number(f.height) || null,
        vcodec: f.vcodec || (f.height ? 'h264' : 'none'),
        acodec: f.acodec || 'none',
        filesize: Number(f.filesize || f.filesize_approx || 0) || null,
        directUrl: null,
      }));

    const plan = buildFormatPlan(normalizedStreams, 'ytdlp');
    if (!plan.hasVideo && !plan.hasAudio) {
      throw new AppError('MEDIA_NOT_FOUND');
    }

    return {
      source: this.id,
      extractor: info.extractor_key || info.extractor || this.id,
      title: String(info.title || info.fulltitle || `${this.name} Media`).trim(),
      author: String(info.uploader || info.channel || info.creator || info.uploader_id || this.name).trim(),
      thumbnailUrl: info.thumbnail || null,
      duration,
      mediaType: plan.hasVideo ? 'video' : 'audio',
      plan,
    };
  }

  /**
   * Return normalized quality & format options for a media record.
   */
  getFormats(media) {
    const plan = typeof media.plan === 'string' ? JSON.parse(media.plan) : media.plan;
    return {
      qualities: plan.qualities,
      formats: plan.formats,
      maxHeight: plan.maxHeight,
      hasVideo: plan.hasVideo,
      hasAudio: plan.hasAudio,
    };
  }

  /**
   * Validate a user's requested quality & container against the media's real capabilities
   * and construct the job selector payload for the MediaWorker.
   * Never allows upscaling or unavailable qualities.
   */
  createDownloadJob(media, requestedOptions = {}) {
    const plan = typeof media.plan === 'string' ? JSON.parse(media.plan) : media.plan;
    const requestedQuality = String(requestedOptions.quality || 'auto').toLowerCase().trim();
    const requestedContainer = String(requestedOptions.format || 'mp4').toLowerCase().trim();

    const formatEntry = plan.formats.find(f => f.id === requestedContainer);
    if (!formatEntry || !formatEntry.available) {
      throw new AppError('FORMAT_UNAVAILABLE');
    }

    // Audio-only output (MP3)
    if (requestedContainer === 'mp3') {
      const autoQuality = plan.qualities.find(q => q.id === 'auto') || plan.qualities[0];
      const directSource =
        (autoQuality && autoQuality.directUrl) ||
        (plan.qualities.find(q => q.available && q.directUrl) || {}).directUrl ||
        null;

      return {
        requestedQuality: 'auto',
        resolvedQuality: null,
        container: 'mp3',
        selector: {
          extractionMode: plan.extractionMode,
          mode: 'audio',
          targetHeight: null,
          container: 'mp3',
          directUrl: directSource,
        },
      };
    }

    // Video output (MP4 / WEBM)
    const qualityEntry = plan.qualities.find(q => q.id === requestedQuality);
    if (!qualityEntry) {
      throw new AppError('QUALITY_UNAVAILABLE');
    }
    if (!qualityEntry.available) {
      throw new AppError(
        'QUALITY_UNAVAILABLE',
        qualityEntry.reason || 'The selected quality is not provided by the source.'
      );
    }

    const resolvedHeight =
      requestedQuality === 'auto'
        ? plan.maxHeight || null
        : Number.parseInt(qualityEntry.id, 10) || qualityEntry.height;

    const concreteTier =
      plan.qualities.find(q => q.available && q.height === resolvedHeight && q.id !== 'auto') ||
      qualityEntry;

    if (concreteTier.estimatedSize && concreteTier.estimatedSize > config.maxFileSize) {
      throw new AppError('FILE_TOO_LARGE');
    }

    return {
      requestedQuality,
      resolvedQuality: resolvedHeight,
      container: requestedContainer,
      selector: {
        extractionMode: plan.extractionMode,
        mode: 'video',
        targetHeight: resolvedHeight,
        container: requestedContainer,
        directUrl: concreteTier.directUrl || null,
      },
    };
  }
}

class TikTokAdapter extends SourceAdapterInterface {
  constructor() {
    super({
      id: 'tiktok',
      name: 'TikTok',
      domains: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com', 'm.tiktok.com'],
    });
  }

  async analyze(normalizedUrl) {
    // TIKTOK = HANYA savetikProvider (NO yt-dlp, NO argon2, NO instagram logic)
    const { savetikProvider } = require('../providers/savetik');
    const result = await savetikProvider.extract(normalizedUrl);
    if (!result) {
      throw new AppError('MEDIA_NOT_FOUND', 'Could not resolve TikTok media.');
    }

    const streams = [];
    if (result.downloads) {
      if (result.downloads.hd) {
        streams.push({
          formatId: 'hd',
          ext: 'mp4',
          width: 1080,
          height: 1920,
          vcodec: 'h264',
          acodec: 'aac',
          filesize: null,
          directUrl: result.downloads.hd,
        });
      }
      if (result.downloads.video || result.downloads.normal) {
        streams.push({
          formatId: 'video',
          ext: 'mp4',
          width: 720,
          height: 1280,
          vcodec: 'h264',
          acodec: 'aac',
          filesize: null,
          directUrl: result.downloads.video || result.downloads.normal,
        });
      }
      if (result.downloads.audio) {
        streams.push({
          formatId: 'audio',
          ext: 'mp3',
          width: null,
          height: null,
          vcodec: null,
          acodec: 'mp3',
          filesize: null,
          directUrl: result.downloads.audio,
        });
      }
    }

    if (streams.length === 0 && Array.isArray(result.items) && result.items.length > 0) {
      result.items.forEach((it, idx) => {
        streams.push({
          formatId: `item_${idx + 1}`,
          ext: it.type === 'photo' ? 'jpg' : 'mp4',
          width: it.width || 1080,
          height: it.height || 1920,
          vcodec: it.type === 'photo' ? 'none' : 'h264',
          acodec: it.type === 'photo' ? 'none' : 'aac',
          filesize: null,
          directUrl: it.url,
        });
      });
    }

    const plan = buildFormatPlan(streams, 'direct');
    return {
      source: this.id,
      extractor: 'savetik',
      title: result.title || 'TikTok Media',
      author: result.author || result.username || '@tiktok',
      thumbnailUrl: result.thumbnail || null,
      duration: null,
      mediaType: result.type || (streams.some(s => s.vcodec && s.vcodec !== 'none') ? 'video' : 'photo'),
      plan,
    };
  }
}

class YouTubeAdapter extends SourceAdapterInterface {
  constructor() {
    super({
      id: 'youtube',
      name: 'YouTube',
      domains: ['youtube.com', 'youtu.be', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'],
    });
  }

  async analyze(normalizedUrl) {
    try {
      return await super.analyze(normalizedUrl);
    } catch (err) {
      try {
        const { youtubeProvider } = require('../providers/youtube');
        const ytData = await youtubeProvider.extract(normalizedUrl);
        if (ytData && (ytData.qualities?.length > 0 || ytData.audio?.available)) {
          const streams = (ytData.qualities || []).map(q => ({
            formatId: q.id,
            ext: 'mp4',
            width: null,
            height: Number.parseInt(q.id, 10) || q.height || 720,
            vcodec: 'h264',
            acodec: 'aac',
            filesize: q.filesize || null,
            directUrl: q.url || null,
          }));
          const plan = buildFormatPlan(streams, streams.some(s => s.directUrl) ? 'direct' : 'ytdlp');
          return {
            source: this.id,
            extractor: 'youtube-multisource',
            title: ytData.title || 'YouTube Video',
            author: ytData.channel || 'YouTube',
            thumbnailUrl: ytData.thumbnail || null,
            duration: ytData.duration || null,
            mediaType: 'video',
            plan,
          };
        }
      } catch (_) {}
      throw err;
    }
  }
}

class InstagramAdapter extends SourceAdapterInterface {
  constructor() {
    super({
      id: 'instagram',
      name: 'Instagram',
      domains: ['instagram.com', 'instagr.am', 'ddinstagram.com'],
    });
  }

  async analyze(normalizedUrl) {
    try {
      const { instagramProvider } = require('../providers/instagram');
      const igData = await instagramProvider.extract(normalizedUrl);
      const items = Array.isArray(igData.items) ? igData.items : [];
      if (items.length > 0) {
        const streams = items.map((it, idx) => ({
          formatId: it.id || `item_${idx + 1}`,
          ext: it.type === 'photo' ? 'jpg' : 'mp4',
          width: it.width || (it.type === 'video' ? 720 : 1080),
          height: it.height || (it.type === 'video' ? 960 : 1080),
          vcodec: it.type === 'photo' ? 'none' : 'h264',
          acodec: it.type === 'photo' ? 'none' : 'aac',
          filesize: null,
          directUrl: it.downloadUrl,
        }));
        const plan = buildFormatPlan(streams, 'direct');
        return {
          source: this.id,
          extractor: 'instagram-direct',
          title: igData.title || 'Instagram Post',
          author: igData.username || 'Instagram',
          thumbnailUrl: igData.thumbnail || null,
          duration: null,
          mediaType: items.some(it => it.type === 'video') ? 'video' : 'photo',
          plan,
        };
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
    }
    throw new AppError('MEDIA_NOT_FOUND', 'Instagram media not found or account is private.');
  }
}

class ThreadsAdapter extends SourceAdapterInterface {
  constructor() {
    super({
      id: 'threads',
      name: 'Threads',
      domains: ['threads.net', 'threads.com'],
    });
  }

  async analyze(normalizedUrl) {
    try {
      const { instagramProvider } = require('../providers/instagram');
      const igData = await instagramProvider.extract(normalizedUrl);
      const items = Array.isArray(igData.items) ? igData.items : [];
      if (items.length > 0) {
        const streams = items.map((it, idx) => ({
          formatId: it.id || `item_${idx + 1}`,
          ext: it.type === 'photo' ? 'jpg' : 'mp4',
          width: it.width || 720,
          height: it.height || 960,
          vcodec: it.type === 'photo' ? 'none' : 'h264',
          acodec: it.type === 'photo' ? 'none' : 'aac',
          filesize: null,
          directUrl: it.downloadUrl,
        }));
        const plan = buildFormatPlan(streams, 'direct');
        return {
          source: this.id,
          extractor: 'threads-direct',
          title: igData.title || 'Threads Post',
          author: igData.username || 'Threads',
          thumbnailUrl: igData.thumbnail || null,
          duration: null,
          mediaType: items.some(it => it.type === 'video') ? 'video' : 'photo',
          plan,
        };
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
    }
    throw new AppError('SOURCE_UNSUPPORTED', 'This Threads URL cannot be extracted publicly without authentication.');
  }
}

class XAdapter extends SourceAdapterInterface {
  constructor() {
    super({
      id: 'x',
      name: 'X',
      domains: ['x.com', 'twitter.com', 'mobile.twitter.com', 'fxtwitter.com', 'vxtwitter.com'],
    });
  }
}

class FacebookAdapter extends SourceAdapterInterface {
  constructor() {
    super({
      id: 'facebook',
      name: 'Facebook',
      domains: ['facebook.com', 'fb.watch', 'fb.com', 'm.facebook.com', 'web.facebook.com'],
    });
  }
}

class RedditAdapter extends SourceAdapterInterface {
  constructor() {
    super({
      id: 'reddit',
      name: 'Reddit',
      domains: ['reddit.com', 'redd.it', 'v.redd.it', 'old.reddit.com'],
    });
  }
}

class SnapchatAdapter extends SourceAdapterInterface {
  constructor() {
    super({
      id: 'snapchat',
      name: 'Snapchat',
      domains: ['snapchat.com', 'story.snapchat.com'],
    });
  }
}

class GenericAdapter extends SourceAdapterInterface {
  constructor() {
    super({
      id: 'other',
      name: 'Other',
      domains: [],
    });
  }

  detect() {
    return true;
  }

  async analyze(normalizedUrl) {
    const directResult = await inspectDirectOrHtmlMedia(normalizedUrl, this.id);
    if (directResult) {
      return directResult;
    }

    try {
      return await super.analyze(normalizedUrl);
    } catch (err) {
      if (err instanceof AppError && err.code === 'MEDIA_NOT_FOUND') {
        throw new AppError('SOURCE_UNSUPPORTED');
      }
      throw err;
    }
  }
}

const PRIMARY_ADAPTERS = [
  new TikTokAdapter(),
  new YouTubeAdapter(),
  new InstagramAdapter(),
  new ThreadsAdapter(),
  new XAdapter(),
  new SnapchatAdapter(),
  new FacebookAdapter(),
  new RedditAdapter(),
];

const FALLBACK_ADAPTER = new GenericAdapter();

class SourceDetector {
  constructor(adapters = PRIMARY_ADAPTERS, fallback = FALLBACK_ADAPTER) {
    this.adapters = adapters;
    this.fallback = fallback;
  }

  detect(urlObjOrString) {
    for (const adapter of this.adapters) {
      if (adapter.detect(urlObjOrString)) {
        return adapter;
      }
    }
    return this.fallback;
  }

  getAdapterById(id) {
    return this.adapters.find(a => a.id === id) || this.fallback;
  }

  listSupportedSources() {
    return [
      ...this.adapters.map(a => ({
        id: a.id,
        name: a.name,
        domains: a.domains,
        category: 'primary',
      })),
      {
        id: this.fallback.id,
        name: this.fallback.name,
        domains: ['*'],
        category: 'generic',
      },
    ];
  }
}

const sourceDetector = new SourceDetector();

module.exports = {
  SourceAdapterInterface,
  TikTokAdapter,
  YouTubeAdapter,
  InstagramAdapter,
  ThreadsAdapter,
  XAdapter,
  SnapchatAdapter,
  FacebookAdapter,
  RedditAdapter,
  GenericAdapter,
  SourceDetector,
  sourceDetector,
  buildFormatPlan,
  bucketHeightToTier,
};

const { getWorkerForSource, isYtDlpAllowed } = require('./router');
module.exports.getWorkerForSource = getWorkerForSource;
module.exports.isYtDlpAllowed = isYtDlpAllowed;
