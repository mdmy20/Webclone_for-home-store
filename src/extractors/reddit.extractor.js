'use strict';

/**
 * Reddit Platform Extractor (RedditExtractor)
 *
 * Implements:
 *  - detect(url)
 *  - resolve(url)
 *  - extract(url)
 *  - getMediaInfo(result)
 *  - getAvailableFormats(result)
 *  - download(item, options)
 *  - handleError(error)
 *
 * Supports:
 *  - v.redd.it hosted videos with DASH/HLS stream auto-merge (FFmpeg muxed MP4 +faststart).
 *  - Multiple video qualities (1080p, 720p, 480p, 360p, 240p, 220p).
 *  - Audio synchronization and graceful fallback for silent videos.
 *  - i.redd.it and preview.redd.it photos and multi-image galleries (ZIP packaging).
 *  - redd.it shortlinks and standard reddit.com post permalinks.
 */

const { BaseExtractor, USER_AGENT } = require('./base.extractor');
const logger = require('../logger');
const { AppError } = require('../errors');
const { detectToolchain, runProcess } = require('../tooling');

class RedditExtractor extends BaseExtractor {
  constructor() {
    super({
      platformId: 'reddit',
      platformName: 'Reddit',
      domains: [
        'reddit.com',
        'www.reddit.com',
        'old.reddit.com',
        'sh.reddit.com',
        'redd.it',
        'v.redd.it',
        'i.redd.it',
      ],
    });
  }

  detect(rawUrl) {
    if (!super.detect(rawUrl)) return false;
    const str = String(rawUrl || '');
    return (
      /\/comments\/[a-zA-Z0-9_-]+/i.test(str) ||
      /\/gallery\/[a-zA-Z0-9_-]+/i.test(str) ||
      /redd\.it\/[a-zA-Z0-9_-]+/i.test(str) ||
      /v\.redd\.it\/[a-zA-Z0-9_-]+/i.test(str) ||
      /i\.redd\.it\/[a-zA-Z0-9_.-]+/i.test(str)
    );
  }

  getPostId(rawUrl) {
    const str = String(rawUrl || '');
    const m1 = str.match(/\/comments\/([a-zA-Z0-9]+)/i);
    if (m1) return m1[1];
    const m2 = str.match(/\/gallery\/([a-zA-Z0-9]+)/i);
    if (m2) return m2[1];
    const m3 = str.match(/redd\.it\/([a-zA-Z0-9]+)/i);
    if (m3 && !['v', 'i'].includes(m3[1].toLowerCase())) return m3[1];
    return null;
  }

  getVRedditId(rawUrl) {
    const str = String(rawUrl || '');
    const m = str.match(/v\.redd\.it\/([a-zA-Z0-9_-]+)/i);
    return m ? m[1] : null;
  }

  getIRedditUrl(rawUrl) {
    const str = String(rawUrl || '');
    const m = str.match(/https?:\/\/i\.redd\.it\/[a-zA-Z0-9_.-]+/i);
    return m ? m[0] : null;
  }

  async resolve(rawUrl) {
    if (!rawUrl) return '';
    let target = rawUrl.trim();
    if (!/^https?:\/\//i.test(target)) target = `https://${target}`;

    // Resolve redd.it shortlink
    if (/redd\.it\/[a-zA-Z0-9]+/i.test(target) && !/v\.redd\.it|i\.redd\.it/i.test(target)) {
      try {
        const res = await fetch(target, {
          method: 'HEAD',
          redirect: 'manual',
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(6000),
        });
        const loc = res.headers.get('location');
        if (loc) {
          target = loc.startsWith('http') ? loc : `https://www.reddit.com${loc}`;
        }
      } catch (_) {
        const postId = this.getPostId(target);
        if (postId) target = `https://www.reddit.com/comments/${postId}`;
      }
    }

    return target;
  }

  async extract(rawUrl) {
    const resolvedUrl = await this.resolve(rawUrl);

    // Strategy 1: Direct v.redd.it URL
    const vRedditId = this.getVRedditId(resolvedUrl);
    if (vRedditId) {
      try {
        const directResult = await this._extractFromVReddit(vRedditId, resolvedUrl);
        if (directResult) return directResult;
      } catch (err) {
        logger.debug('reddit_vreddit_direct_failed', { vRedditId, error: err.message });
      }
    }

    // Strategy 2: Direct i.redd.it image URL
    const iRedditUrl = this.getIRedditUrl(resolvedUrl);
    if (iRedditUrl && !vRedditId && !this.getPostId(resolvedUrl)) {
      return this._buildDirectImageResult(iRedditUrl, resolvedUrl);
    }

    // Strategy 3: Post permalink via RapidSave upstream bridge (handles DASH streams, audio muxing, galleries)
    let postData = null;
    try {
      postData = await this._extractFromPostBridge(resolvedUrl);
    } catch (err) {
      logger.debug('reddit_bridge_failed', { url: resolvedUrl, error: err.message });
    }

    // Strategy 4: yt-dlp fallback
    if (!postData) {
      try {
        postData = await this._extractViaYtDlp(resolvedUrl);
      } catch (err) {
        logger.debug('reddit_ytdlp_failed', { url: resolvedUrl, error: err.message });
      }
    }

    if (!postData) {
      throw new AppError(
        'MEDIA_NOT_FOUND',
        'Could not locate playable media in this Reddit link. The post may be deleted, text-only, or private.'
      );
    }

    return postData;
  }

  /**
   * Extract directly from v.redd.it media ID by parsing DASHPlaylist.mpd.
   */
  async _extractFromVReddit(mediaId, sourceUrl, postMeta = {}) {
    const mpdUrl = `https://v.redd.it/${mediaId}/DASHPlaylist.mpd`;
    let mpdRes;
    try {
      mpdRes = await fetch(mpdUrl, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(8000),
      });
    } catch (err) {
      logger.debug('vreddit_mpd_fetch_failed', { mediaId, error: err.message });
      return null;
    }

    if (!mpdRes.ok) return null;
    const xml = await mpdRes.text();
    const parsed = this._parseDashPlaylist(xml, mediaId);

    if (!parsed || parsed.videos.length === 0) return null;

    const username = postMeta.author ? `@${postMeta.author}` : (postMeta.subreddit ? `r/${postMeta.subreddit}` : 'r/reddit');
    const title = postMeta.title || `Reddit Video (${mediaId})`;
    const thumbnail = postMeta.thumbnail || `https://v.redd.it/${mediaId}/DASH_600_K`;

    const qualities = [];
    const downloads = {};
    const videos = [];
    const items = [];

    parsed.videos.forEach((v, idx) => {
      let qLabel = '360p';
      if (v.height >= 1080) qLabel = '1080p';
      else if (v.height >= 720) qLabel = '720p';
      else if (v.height >= 480) qLabel = '480p';
      else if (v.height >= 360) qLabel = '360p';
      else if (v.height >= 240) qLabel = '240p';
      else qLabel = `${v.height}p`;

      let token;
      if (parsed.audioUrl) {
        // Post has audio: register auto-merging stream
        token = this.registry.registerStream({
          username,
          mediaKind: 'video',
          quality: qLabel,
          targetFormat: 'mp4',
          prepareFn: async () => {
            return await this.mergeSeparateStreams(v.url, parsed.audioUrl, `reddit_${mediaId}`);
          },
        });
      } else {
        // Silent video: register direct video stream
        token = this.registry.registerStream({
          targetUrl: v.url,
          username,
          mediaKind: 'video',
          quality: qLabel,
          targetFormat: 'mp4',
        });
      }

      const proxyUrl = `/api/download/stream/${token}`;

      qualities.push({
        id: `q_${qLabel}`,
        quality: qLabel,
        label: `${qLabel.toUpperCase()} ${v.height >= 720 ? 'HD' : 'SD'}`,
        resolution: `${v.height}p`,
        available: true,
        url: proxyUrl,
        type: 'video',
      });

      if (idx === 0) {
        downloads.hd = proxyUrl;
        downloads.mp4 = proxyUrl;
        downloads.best = proxyUrl;
        videos.push(proxyUrl);
      } else if (idx === parsed.videos.length - 1) {
        downloads.normal = proxyUrl;
      }
    });

    items.push({
      id: `vreddit_${mediaId}`,
      index: 0,
      type: 'video',
      url: parsed.videos[0].url,
      downloadUrl: downloads.hd,
      thumbnail,
    });

    return {
      success: true,
      platform: 'reddit',
      provider: 'reddit',
      username,
      title,
      type: 'video',
      thumbnail,
      defaultQuality: qualities[0]?.quality || '720p',
      qualities,
      downloads,
      images: [],
      videos,
      items,
      slides: items.map((it, idx) => ({
        index: idx + 1,
        type: 'video',
        isLivePhoto: false,
        photoUrl: it.downloadUrl,
        motionUrl: null,
        thumbnailUrl: it.thumbnail,
      })),
      sourceUrl,
    };
  }

  /**
   * Parse DASH XML manifest to discover video qualities and audio track.
   */
  _parseDashPlaylist(xml, mediaId) {
    if (!xml || typeof xml !== 'string') return null;

    const videos = [];
    const repRegex = /<Representation\b([^>]*)>([\s\S]*?)<\/Representation>/gi;
    let match;

    while ((match = repRegex.exec(xml)) !== null) {
      const attrs = match[1];
      const body = match[2];

      const mimeMatch = attrs.match(/mimeType="([^"]+)"/i);
      const isVideo = mimeMatch ? mimeMatch[1].startsWith('video') : true;

      const heightMatch = attrs.match(/height="(\d+)"/i);
      const widthMatch = attrs.match(/width="(\d+)"/i);
      const baseMatch = body.match(/<BaseURL>([^<]+)<\/BaseURL>/i);

      if (isVideo && heightMatch && baseMatch) {
        const height = parseInt(heightMatch[1], 10);
        const width = widthMatch ? parseInt(widthMatch[1], 10) : 0;
        const relativeUrl = baseMatch[1].trim();
        const fullUrl = relativeUrl.startsWith('http') ? relativeUrl : `https://v.redd.it/${mediaId}/${relativeUrl}`;

        videos.push({
          height,
          width,
          url: fullUrl,
        });
      }
    }

    // Sort descending by height
    videos.sort((a, b) => b.height - a.height);

    // Audio stream discovery
    let audioUrl = null;
    const audioSetMatch = xml.match(/<AdaptationSet\b[^>]*contentType="audio"[\s\S]*?<\/AdaptationSet>/i);
    if (audioSetMatch) {
      const audioBases = [...audioSetMatch[0].matchAll(/<BaseURL>([^<]+)<\/BaseURL>/gi)].map(m => m[1].trim());
      if (audioBases.length > 0) {
        const bestAudio = audioBases.find(b => b.includes('128')) || audioBases[0];
        audioUrl = bestAudio.startsWith('http') ? bestAudio : `https://v.redd.it/${mediaId}/${bestAudio}`;
      }
    }

    return { videos, audioUrl };
  }

  /**
   * Strategy 3: Post extraction using public RapidSave info bridge.
   */
  async _extractFromPostBridge(sourceUrl) {
    const infoUrl = `https://rapidsave.com/info?url=${encodeURIComponent(sourceUrl)}`;
    const res = await fetch(infoUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) return null;
    const html = await res.text();

    if (html.includes('Please provide a valid reddit post url') || html.includes('No media found')) {
      return null;
    }

    // Extract title
    let title = 'Reddit Post';
    const tm = html.match(/<h2[^>]*class="[^"]*text-truncate[^"]*"[^>]*>([\s\S]*?)<\/h2>/i);
    if (tm) {
      title = tm[1].replace(/<[^>]+>/g, '').trim() || title;
    }

    // Extract subreddit / author
    let username = 'r/reddit';
    const subMatch = html.match(/<td>Subreddit:<\/td>\s*<td>([^<]+)<\/td>/i);
    if (subMatch) {
      username = `r/${subMatch[1].trim()}`;
    }

    // Extract thumbnail
    let thumbnail = null;
    const thMatch = html.match(/<img[^>]*alt="thumbnail"[^>]*src="([^"]+)"/i);
    if (thMatch && !thMatch[1].includes('thumbnail.png')) {
      thumbnail = thMatch[1];
    }

    // Check for video download button
    const dlMatch = html.match(/href="([^"]*download\.php\?[^"]*)"/i);
    if (dlMatch) {
      const rawDownloadHref = dlMatch[1].replace(/&amp;/g, '&');
      let videoUrl = null;
      let audioUrl = null;

      try {
        const u = new URL(rawDownloadHref.startsWith('http') ? rawDownloadHref : `https://rapidsave.com${rawDownloadHref}`);
        videoUrl = u.searchParams.get('video_url');
        const rawAudio = u.searchParams.get('audio_url');
        audioUrl = (rawAudio && rawAudio !== 'false') ? rawAudio : null;
      } catch (_) {}

      if (videoUrl) {
        const vRedditId = this.getVRedditId(videoUrl);
        if (vRedditId) {
          // If we have a v.redd.it ID, use our high fidelity DASH extractor to unlock all 1080p/720p/480p variants
          const vres = await this._extractFromVReddit(vRedditId, sourceUrl, {
            title,
            subreddit: subMatch ? subMatch[1].trim() : null,
            thumbnail,
          });
          if (vres) return vres;
        }

        // Single video fallback
        const qualities = [];
        const downloads = {};
        const qLabel = '720p';

        let token;
        if (audioUrl) {
          token = this.registry.registerStream({
            username,
            mediaKind: 'video',
            quality: qLabel,
            targetFormat: 'mp4',
            prepareFn: async () => {
              return await this.mergeSeparateStreams(videoUrl, audioUrl, 'reddit_bridge');
            },
          });
        } else {
          token = this.registry.registerStream({
            targetUrl: videoUrl,
            username,
            mediaKind: 'video',
            quality: qLabel,
            targetFormat: 'mp4',
          });
        }

        const proxyUrl = `/api/download/stream/${token}`;
        qualities.push({
          id: 'q_720p',
          quality: '720p',
          label: '720P HD',
          resolution: '720p',
          available: true,
          url: proxyUrl,
          type: 'video',
        });

        downloads.hd = proxyUrl;
        downloads.mp4 = proxyUrl;
        downloads.best = proxyUrl;

        return {
          success: true,
          platform: 'reddit',
          provider: 'reddit',
          username,
          title,
          type: 'video',
          thumbnail,
          defaultQuality: '720p',
          qualities,
          downloads,
          images: [],
          videos: [proxyUrl],
          items: [{
            id: 'reddit_video_1',
            index: 0,
            type: 'video',
            url: videoUrl,
            downloadUrl: proxyUrl,
            thumbnail,
          }],
          slides: [{
            index: 1,
            type: 'video',
            isLivePhoto: false,
            photoUrl: proxyUrl,
            motionUrl: null,
            thumbnailUrl: thumbnail,
          }],
          sourceUrl,
        };
      }
    }

    // Check for image download button (i.redd.it)
    const imgMatch = html.match(/href="([^"]*(?:i\.redd\.it|preview\.redd\.it)[^"]*)"\s+class="downloadbutton"/i) ||
                     html.match(/href="([^"]*(?:i\.redd\.it|preview\.redd\.it)[^"]*)"/i);
    if (imgMatch) {
      const imgUrl = imgMatch[1].replace(/&amp;/g, '&');
      return this._buildDirectImageResult(imgUrl, sourceUrl, { title, username, thumbnail });
    }

    return null;
  }

  /**
   * Strategy 4: yt-dlp fallback.
   */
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

    const username = info.uploader ? `@${info.uploader}` : 'r/reddit';
    const title = info.title || 'Reddit Media';
    const thumbnail = info.thumbnail || null;

    // Direct video formats
    if (info.url || (Array.isArray(info.formats) && info.formats.length > 0)) {
      const directUrl = info.url || info.formats[info.formats.length - 1].url;
      const token = this.registry.registerStream({
        targetUrl: directUrl,
        username,
        mediaKind: 'video',
        quality: 'hd',
        targetFormat: 'mp4',
      });
      const proxyUrl = `/api/download/stream/${token}`;

      return {
        success: true,
        platform: 'reddit',
        provider: 'reddit',
        username,
        title,
        type: 'video',
        thumbnail,
        defaultQuality: '720p',
        qualities: [{
          id: 'q_hd',
          quality: '720p',
          label: '720P HD',
          resolution: '720p',
          available: true,
          url: proxyUrl,
          type: 'video',
        }],
        downloads: {
          hd: proxyUrl,
          mp4: proxyUrl,
          best: proxyUrl,
        },
        images: [],
        videos: [proxyUrl],
        items: [{
          id: 'reddit_ytdlp_1',
          index: 0,
          type: 'video',
          url: directUrl,
          downloadUrl: proxyUrl,
          thumbnail,
        }],
        slides: [{
          index: 1,
          type: 'video',
          isLivePhoto: false,
          photoUrl: proxyUrl,
          motionUrl: null,
          thumbnailUrl: thumbnail,
        }],
        sourceUrl: resolvedUrl,
      };
    }

    return null;
  }

  /**
   * Helper to format direct i.redd.it photo results.
   */
  _buildDirectImageResult(imageUrl, sourceUrl, meta = {}) {
    const username = meta.username || 'r/reddit';
    const title = meta.title || 'Reddit Photo';

    let ext = 'jpg';
    if (imageUrl.includes('.png')) ext = 'png';
    else if (imageUrl.includes('.webp')) ext = 'webp';
    else if (imageUrl.includes('.gif')) ext = 'gif';

    const token = this.registry.registerStream({
      targetUrl: imageUrl,
      username,
      mediaKind: 'photo',
      quality: 'original',
      targetFormat: ext,
    });
    const proxyUrl = `/api/download/stream/${token}`;

    const items = [{
      id: 'reddit_photo_1',
      index: 0,
      type: 'photo',
      url: imageUrl,
      downloadUrl: proxyUrl,
      thumbnail: meta.thumbnail || imageUrl,
    }];

    return {
      success: true,
      platform: 'reddit',
      provider: 'reddit',
      username,
      title,
      type: 'photo',
      thumbnail: meta.thumbnail || imageUrl,
      defaultQuality: 'original',
      qualities: [{
        id: 'q_orig',
        quality: 'original',
        label: 'Original Resolution',
        resolution: 'Original',
        available: true,
        url: proxyUrl,
        type: 'photo',
      }],
      downloads: {
        hd: proxyUrl,
        normal: proxyUrl,
        photo: proxyUrl,
      },
      images: [proxyUrl],
      videos: [],
      items,
      slides: [{
        index: 1,
        type: 'photo',
        isLivePhoto: false,
        photoUrl: proxyUrl,
        motionUrl: null,
        thumbnailUrl: meta.thumbnail || imageUrl,
      }],
      sourceUrl,
    };
  }
}

module.exports = {
  RedditExtractor,
};
