'use strict';

/**
 * Snapchat Platform Extractor (SnapchatExtractor)
 *
 * Implements:
 *  - detect(url)
 *  - resolve(url)
 *  - extract(url)
 *  - getMediaInfo(result)
 *  - getAvailableFormats(result)
 *  - download(item, options)
 *  - handleError(error)
 */

const { BaseExtractor, USER_AGENT } = require('./base.extractor');
const logger = require('../logger');
const { AppError } = require('../errors');
const { detectToolchain, runProcess } = require('../tooling');

class SnapchatExtractor extends BaseExtractor {
  constructor() {
    super({
      platformId: 'snapchat',
      platformName: 'Snapchat',
      domains: ['snapchat.com', 'story.snapchat.com'],
    });
  }

  detect(rawUrl) {
    if (!super.detect(rawUrl)) return false;
    const str = String(rawUrl || '');
    if (str.includes('story.snapchat.com')) return true;
    return (
      /\/spotlight\/[a-zA-Z0-9_-]+/i.test(str) ||
      /\/add\/[a-zA-Z0-9._-]+/i.test(str) ||
      /\/story\/[a-zA-Z0-9_-]+/i.test(str) ||
      /\/s\/[a-zA-Z0-9._-]+/i.test(str) ||
      /\/p\/[a-zA-Z0-9_-]+/i.test(str) ||
      /\/t\/[a-zA-Z0-9_-]+/i.test(str)
    );
  }

  async resolve(rawUrl) {
    if (!rawUrl) return '';
    let target = rawUrl.trim();
    if (!/^https?:\/\//i.test(target)) target = `https://${target}`;
    return target;
  }

  async extract(rawUrl) {
    const resolvedUrl = await this.resolve(rawUrl);

    let result = null;

    // Strategy 1: yt-dlp native SnapchatSpotlight extractor
    try {
      result = await this._extractViaYtDlp(resolvedUrl);
    } catch (err) {
      logger.debug('snapchat_ytdlp_failed', { url: resolvedUrl, error: err.message });
    }

    // Strategy 2: Direct __NEXT_DATA__ / HTML parsing fallback
    if (!result) {
      try {
        result = await this._extractFromHtml(resolvedUrl);
      } catch (err) {
        logger.debug('snapchat_html_failed', { url: resolvedUrl, error: err.message });
      }
    }

    if (!result) {
      throw new AppError(
        'MEDIA_NOT_FOUND',
        'Could not locate public media in this Snapchat link. The Spotlight or Story may be expired, private, or deleted.'
      );
    }

    return result;
  }

  async _extractViaYtDlp(resolvedUrl) {
    const tools = detectToolchain();
    if (!tools.ytDlp) return null;

    const res = await runProcess(tools.ytDlp.cmd, [
      ...tools.ytDlp.baseArgs,
      '--force-ipv4',
      '--dump-single-json',
      '--no-playlist',
      '--no-warnings',
      '--',
      resolvedUrl,
    ], { timeoutMs: 25_000 });

    if (res.code !== 0 || !res.stdout.trim()) return null;

    let info;
    try {
      const lines = res.stdout.trim().split(/\r?\n/);
      info = JSON.parse(lines[lines.length - 1]);
    } catch (_) {
      return null;
    }

    if (!info) return null;

    const username = info.uploader ? `@${info.uploader}` : '@snapchat';
    const title = (info.title || info.description || 'Snapchat Spotlight Video').replace(/\n+/g, ' ').slice(0, 140);
    const thumbnail = info.thumbnail || null;

    const formats = Array.isArray(info.formats) ? info.formats : [];
    const mp4Formats = formats
      .filter(f => f.ext === 'mp4' && f.url && f.vcodec !== 'none')
      .sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0));

    const qualities = [];
    const downloads = {};
    const videos = [];

    mp4Formats.forEach(f => {
      const height = f.height || 720;
      const qLabel = height >= 1080 ? '1080p' : height >= 720 ? '720p' : height >= 480 ? '480p' : '360p';
      if (!qualities.some(q => q.resolution === `${height}p`)) {
        const token = this.registry.registerStream({
          targetUrl: f.url,
          username,
          mediaKind: 'video',
          quality: qLabel,
          targetFormat: 'mp4',
        });
        const proxyUrl = `/api/download/stream/${token}`;
        qualities.push({
          id: `q_${height}p`,
          quality: qLabel,
          label: `${qLabel.toUpperCase()} (${height}p)`,
          resolution: `${height}p`,
          available: true,
          url: proxyUrl,
          type: 'video',
        });
        videos.push(proxyUrl);
      }
    });

    if (qualities.length === 0 && info.url) {
      const token = this.registry.registerStream({
        targetUrl: info.url,
        username,
        mediaKind: 'video',
        quality: 'hd',
        targetFormat: 'mp4',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      qualities.push({
        id: 'q_hd',
        quality: 'hd',
        label: 'HD Spotlight Video',
        resolution: '720p',
        available: true,
        url: proxyUrl,
        type: 'video',
      });
      videos.push(proxyUrl);
    }

    if (qualities.length > 0) {
      downloads.hd = qualities[0].url;
      downloads.mp4 = qualities[0].url;
      downloads.best = qualities[0].url;
    }

    return {
      success: true,
      platform: 'snapchat',
      provider: 'snapchat',
      username,
      title,
      type: 'video',
      thumbnail,
      defaultQuality: 'hd',
      qualities,
      downloads,
      images: [],
      videos,
      items: [
        {
          id: 'video_1',
          index: 0,
          type: 'video',
          url: info.url || mp4Formats[0]?.url,
          downloadUrl: downloads.hd,
          thumbnail,
        },
      ],
      slides: [
        {
          index: 1,
          type: 'video',
          isLivePhoto: false,
          photoUrl: downloads.hd,
          thumbnailUrl: thumbnail,
        },
      ],
      sourceUrl: resolvedUrl,
    };
  }

  async _extractFromHtml(resolvedUrl) {
    const res = await fetch(resolvedUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(12_000),
      redirect: 'follow',
    });

    if (!res.ok) {
      if (res.status === 404) {
        throw new AppError('MEDIA_NOT_FOUND', 'Snapchat story or spotlight video has expired or does not exist.');
      }
      return null;
    }

    const html = await res.text();

    // Check OpenGraph
    const ogVideo = html.match(/<meta[^>]+property=["'](?:og:video|og:video:secure_url)["'][^>]+content=["']([^"']+)["']/i);
    const ogImage = html.match(/<meta[^>]+property=["'](?:og:image|og:image:secure_url)["'][^>]+content=["']([^"']+)["']/i);
    const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);

    let mediaUrl = ogVideo ? ogVideo[1].replace(/&amp;/g, '&') : null;
    let photoUrl = ogImage ? ogImage[1].replace(/&amp;/g, '&') : null;
    let title = ogTitle ? ogTitle[1].replace(/<[^>]+>/g, '').trim().slice(0, 140) : 'Snapchat Media';

    // Parse __NEXT_DATA__ if available
    const nextDataMatch = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
    let username = '@snapchat';
    if (nextDataMatch) {
      try {
        const nextJson = JSON.parse(nextDataMatch[1]);
        const pageProps = nextJson.props?.pageProps;
        const spotlight = pageProps?.spotlightMedia || pageProps?.curatedHighlights?.spotlightMedia;
        if (spotlight) {
          if (spotlight.mediaUrl && !mediaUrl) mediaUrl = spotlight.mediaUrl;
          if (spotlight.thumbnailUrl && !photoUrl) photoUrl = spotlight.thumbnailUrl;
          if (spotlight.creator?.username) username = `@${spotlight.creator.username}`;
          if (spotlight.storyTitle && title === 'Snapchat Media') title = spotlight.storyTitle;
        }
      } catch (_) {}
    }

    if (!mediaUrl && !photoUrl) return null;

    const isVideo = Boolean(mediaUrl);
    const token = this.registry.registerStream({
      targetUrl: mediaUrl || photoUrl,
      username,
      mediaKind: isVideo ? 'video' : 'photo',
      quality: 'hd',
      targetFormat: isVideo ? 'mp4' : 'jpg',
    });
    const proxyUrl = `/api/download/stream/${token}`;

    const qualities = [];
    const downloads = {};

    if (isVideo) {
      qualities.push({
        id: 'q_hd',
        quality: 'hd',
        label: 'HD Spotlight MP4',
        resolution: '720p',
        available: true,
        url: proxyUrl,
        type: 'video',
      });
      downloads.hd = proxyUrl;
      downloads.mp4 = proxyUrl;
      downloads.best = proxyUrl;
    } else {
      downloads.hd = proxyUrl;
      downloads.photo = proxyUrl;
    }

    return {
      success: true,
      platform: 'snapchat',
      provider: 'snapchat',
      username,
      title,
      type: isVideo ? 'video' : 'photo',
      thumbnail: photoUrl,
      defaultQuality: isVideo ? 'hd' : 'photo',
      qualities,
      downloads,
      images: isVideo ? [] : [proxyUrl],
      videos: isVideo ? [proxyUrl] : [],
      items: [
        {
          id: 'item_1',
          index: 0,
          type: isVideo ? 'video' : 'photo',
          url: mediaUrl || photoUrl,
          downloadUrl: proxyUrl,
          thumbnail: photoUrl,
        },
      ],
      slides: [
        {
          index: 1,
          type: isVideo ? 'video' : 'photo',
          isLivePhoto: false,
          photoUrl: proxyUrl,
          thumbnailUrl: photoUrl,
        },
      ],
      sourceUrl: resolvedUrl,
    };
  }
}

module.exports = { SnapchatExtractor };
