'use strict';

/**
 * Threads.com / Threads.net Platform Extractor (ThreadsExtractor)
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

class ThreadsExtractor extends BaseExtractor {
  constructor() {
    super({
      platformId: 'threads',
      platformName: 'Threads',
      domains: ['threads.com', 'threads.net'],
    });
  }

  detect(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    const str = rawUrl.trim();
    if (!str.includes('threads.com') && !str.includes('threads.net')) return false;
    return (
      /\/(?:post|t|share)\/[a-zA-Z0-9_-]+/i.test(str) ||
      /@[\w.]+\/post\/[a-zA-Z0-9_-]+/i.test(str)
    );
  }

  async resolve(rawUrl) {
    if (!rawUrl) return '';
    let target = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(target)) target = `https://${target}`;

    // If shared URL with /share/, resolve HTTP 301/302 redirect to canonical post
    if (target.includes('/share/')) {
      try {
        const headRes = await fetch(target, {
          method: 'GET',
          redirect: 'manual',
          headers: {
            'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
            Accept: 'text/html,*/*',
          },
          signal: AbortSignal.timeout(10_000),
        });
        const loc = headRes.headers.get('location');
        if (loc) {
          target = loc;
        }
      } catch (err) {
        logger.debug('threads_share_redirect_failed', { url: target, error: err.message });
      }
    }

    try {
      const parsed = new URL(target);
      // Canonicalize to threads.net
      if (parsed.hostname.includes('threads.com')) {
        parsed.hostname = 'www.threads.net';
      }
      return parsed.toString();
    } catch (_) {
      return target;
    }
  }

  getShortcode(url) {
    const m = String(url || '').match(/\/(?:post|t)\/([a-zA-Z0-9_-]+)/i);
    return m ? m[1] : null;
  }

  async extract(rawUrl) {
    const canonicalUrl = await this.resolve(rawUrl);

    let result = null;

    // Strategy 1: Direct HTML & Embedded JSON/Metadata extraction
    try {
      result = await this._extractFromHtml(canonicalUrl);
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      logger.debug('threads_html_extraction_failed', { url: canonicalUrl, error: err.message });
    }

    // Strategy 2: yt-dlp fallback
    if (!result) {
      try {
        result = await this._extractViaYtDlp(canonicalUrl);
      } catch (err) {
        logger.debug('threads_ytdlp_failed', { url: canonicalUrl, error: err.message });
      }
    }

    if (!result) {
      throw new AppError(
        'MEDIA_NOT_FOUND',
        'Could not locate public media in this Threads post. The account or post may be private, age-restricted, or contains only text.'
      );
    }

    return result;
  }

  async _extractFromHtml(canonicalUrl) {
    const shortcode = this.getShortcode(canonicalUrl);

    const res = await fetch(canonicalUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-Fetch-Mode': 'navigate',
      },
      signal: AbortSignal.timeout(15_000),
      redirect: 'follow',
    });

    if (!res.ok) {
      if (res.status === 404) {
        throw new AppError('MEDIA_NOT_FOUND', 'This Threads post was deleted or does not exist.');
      }
      if (res.status === 403 || res.status === 401) {
        throw new AppError('MEDIA_PRIVATE', 'This Threads post is private or requires login.');
      }
      throw new AppError('SOURCE_UNAVAILABLE', `Threads server returned HTTP status ${res.status}.`);
    }

    const html = await res.text();

    // Check for age restriction, region block, or login wall
    if (html.includes('BarcelonaGeoBlockedErrorRoot') || html.includes("This content isn't available to everyone")) {
      throw new AppError(
        'MEDIA_RESTRICTED',
        'This Threads post is unavailable (it may be age-restricted, region-blocked, or private).'
      );
    }

    // 1. Primary: Extract embedded Relay / ScheduledServerJS JSON payloads
    let parsedPost = null;
    const mediaPool = [];
    const scriptRegex = /<script[^>]*>([\s\S]*?)<\/script>/gi;
    let match;

    while ((match = scriptRegex.exec(html)) !== null) {
      const s = match[1].trim();
      if (!s.startsWith('{"require":')) continue;
      try {
        const json = JSON.parse(s);
        const search = (obj) => {
          if (!obj || typeof obj !== 'object') return;
          if (obj.code && (obj.video_versions || obj.image_versions2 || obj.carousel_media)) {
            mediaPool.push(obj);
            if (shortcode && obj.code === shortcode) {
              parsedPost = obj;
            }
          }
          if (obj.media && obj.media.code) {
            mediaPool.push(obj.media);
            if (shortcode && obj.media.code === shortcode) {
              parsedPost = obj.media;
            }
          }
          for (const k of Object.keys(obj)) {
            search(obj[k]);
          }
        };
        search(json);
      } catch (_) {}
    }

    if (!parsedPost && mediaPool.length > 0) {
      parsedPost = mediaPool[0];
    }

    // Handle quoted / shared posts (e.g. quote posts where media is attached in quoted_attachment_post)
    if (parsedPost) {
      if (!parsedPost.video_versions?.length && !parsedPost.carousel_media?.length && !parsedPost.image_versions2?.candidates?.length) {
        const quoted = parsedPost.text_post_app_info?.share_info?.quoted_attachment_post ||
                       parsedPost.text_post_app_info?.share_info?.quoted_post;
        if (quoted && (quoted.video_versions?.length || quoted.carousel_media?.length || quoted.image_versions2?.candidates?.length)) {
          parsedPost = quoted;
        }
      }
    }

    if (!parsedPost && mediaPool.length > 0) {
      parsedPost = mediaPool.find(p => p.video_versions?.length || p.carousel_media?.length || p.image_versions2?.candidates?.length);
    }

    if (parsedPost && (parsedPost.video_versions?.length || parsedPost.carousel_media?.length || parsedPost.image_versions2?.candidates?.length)) {
      return this._formatPostData(parsedPost, canonicalUrl, html);
    }

    // 2. Secondary: Fallback to OpenGraph / JSON-LD / regex extraction
    return this._extractFromHtmlFallback(html, canonicalUrl);
  }

  _formatPostData(post, canonicalUrl, html) {
    let username = post.user?.username ? `@${post.user.username}` : '@threads';
    if (username === '@threads') {
      const uMatch = canonicalUrl.match(/@([a-zA-Z0-9._]+)/);
      if (uMatch) username = `@${uMatch[1]}`;
    }

    let title = post.caption?.text || 'Threads Post';
    title = title.replace(/\n+/g, ' ').trim().slice(0, 140);

    const items = [];
    const qualities = [];
    const downloads = {};
    const images = [];
    const videos = [];

    // Carousel Media (multiple photos/videos)
    if (Array.isArray(post.carousel_media) && post.carousel_media.length > 0) {
      post.carousel_media.forEach((cItem, idx) => {
        if (Array.isArray(cItem.video_versions) && cItem.video_versions.length > 0) {
          const sortedVids = [...cItem.video_versions].sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
          const bestVid = sortedVids[0];
          const token = this.registry.registerStream({
            targetUrl: bestVid.url,
            username,
            mediaKind: 'video',
            quality: 'hd',
            targetFormat: 'mp4',
          });
          const proxyUrl = `/api/download/stream/${token}`;
          videos.push(proxyUrl);
          const thumb = cItem.image_versions2?.candidates?.[0]?.url || null;
          items.push({
            id: `video_${idx + 1}`,
            index: idx,
            type: 'video',
            url: bestVid.url,
            downloadUrl: proxyUrl,
            thumbnail: thumb,
            width: bestVid.width,
            height: bestVid.height,
          });
        } else if (Array.isArray(cItem.image_versions2?.candidates) && cItem.image_versions2.candidates.length > 0) {
          const bestImg = cItem.image_versions2.candidates[0];
          const token = this.registry.registerStream({
            targetUrl: bestImg.url,
            username,
            mediaKind: 'photo',
            quality: 'original',
            targetFormat: 'jpg',
          });
          const proxyUrl = `/api/download/stream/${token}`;
          images.push(proxyUrl);
          items.push({
            id: `photo_${idx + 1}`,
            index: idx,
            type: 'photo',
            url: bestImg.url,
            downloadUrl: proxyUrl,
            thumbnail: bestImg.url,
            width: bestImg.width,
            height: bestImg.height,
          });
        }
      });
    } else if (Array.isArray(post.video_versions) && post.video_versions.length > 0) {
      // Single Video post
      const sortedVids = [...post.video_versions].sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
      const bestVid = sortedVids[0];
      const thumb = post.image_versions2?.candidates?.[0]?.url || null;

      sortedVids.forEach(v => {
        const height = v.height || 720;
        const qLabel = height >= 1080 ? '1080p' : height >= 720 ? '720p' : height >= 480 ? '480p' : '360p';
        if (!qualities.some(q => q.resolution === `${height}p`)) {
          const token = this.registry.registerStream({
            targetUrl: v.url,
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

      const primaryToken = this.registry.registerStream({
        targetUrl: bestVid.url,
        username,
        mediaKind: 'video',
        quality: qualities[0]?.quality || 'hd',
        targetFormat: 'mp4',
      });
      const primaryProxy = `/api/download/stream/${primaryToken}`;

      downloads.hd = primaryProxy;
      downloads.mp4 = primaryProxy;
      downloads.best = primaryProxy;

      items.push({
        id: 'video_1',
        index: 0,
        type: 'video',
        url: bestVid.url,
        downloadUrl: primaryProxy,
        thumbnail: thumb,
        width: bestVid.width,
        height: bestVid.height,
      });
    } else if (Array.isArray(post.image_versions2?.candidates) && post.image_versions2.candidates.length > 0) {
      // Single Photo post
      const bestImg = post.image_versions2.candidates[0];
      const token = this.registry.registerStream({
        targetUrl: bestImg.url,
        username,
        mediaKind: 'photo',
        quality: 'original',
        targetFormat: 'jpg',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      downloads.hd = proxyUrl;
      downloads.photo = proxyUrl;
      items.push({
        id: 'photo_1',
        index: 0,
        type: 'photo',
        url: bestImg.url,
        downloadUrl: proxyUrl,
        thumbnail: bestImg.url,
        width: bestImg.width,
        height: bestImg.height,
      });
    }

    if (items.length === 0) {
      return null;
    }

    let mediaType = 'video';
    if (videos.length > 0 && images.length === 0) {
      mediaType = 'video';
    } else if (images.length > 1 && videos.length === 0) {
      mediaType = 'carousel';
      downloads.zip = '/api/download/zip';
    } else if (images.length === 1 && videos.length === 0) {
      mediaType = 'photo';
    } else if (items.length > 1) {
      mediaType = 'carousel';
      downloads.zip = '/api/download/zip';
    }

    const slides = items.map((it, idx) => ({
      index: idx + 1,
      type: it.type,
      isLivePhoto: false,
      photoUrl: it.downloadUrl,
      motionUrl: null,
      thumbnailUrl: it.thumbnail || it.downloadUrl,
    }));

    return {
      success: true,
      platform: 'threads',
      provider: 'threads',
      username,
      title,
      type: mediaType,
      thumbnail: items[0]?.thumbnail || null,
      defaultQuality: videos.length > 0 ? (qualities[0]?.quality || 'hd') : 'photo',
      qualities,
      downloads,
      images,
      videos,
      items,
      slides,
      sourceUrl: canonicalUrl,
    };
  }

  _extractFromHtmlFallback(html, canonicalUrl) {

    // Extract title & username
    let username = '@threads';
    const userMatch =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<title>([^<]+)<\/title>/i);
    if (userMatch && userMatch[1]) {
      const uText = userMatch[1].trim();
      const atM = uText.match(/@([a-zA-Z0-9._]+)/i) || uText.match(/^([a-zA-Z0-9._]+)\s+on\s+Threads/i);
      if (atM) username = `@${atM[1]}`;
    }

    let title = 'Threads Post';
    const descMatch =
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
    if (descMatch && descMatch[1]) {
      title = descMatch[1].replace(/<[^>]+>/g, '').trim().slice(0, 140);
    }

    // Extract videos & images from OpenGraph and embedded JSON
    const videos = [];
    const images = [];

    // OpenGraph Video
    const ogVideoMatches = html.matchAll(/<meta[^>]+property=["'](?:og:video|og:video:secure_url)["'][^>]+content=["']([^"']+)["']/gi);
    for (const m of ogVideoMatches) {
      const u = m[1].replace(/&amp;/g, '&');
      if (!videos.includes(u)) videos.push(u);
    }

    // OpenGraph Images
    const ogImageMatches = html.matchAll(/<meta[^>]+property=["'](?:og:image|og:image:secure_url)["'][^>]+content=["']([^"']+)["']/gi);
    for (const m of ogImageMatches) {
      const u = m[1].replace(/&amp;/g, '&');
      if (!images.includes(u)) images.push(u);
    }

    // JSON-LD or Embedded script tag extraction
    const jsonLdMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
    for (const m of jsonLdMatches) {
      try {
        const j = JSON.parse(m[1]);
        if (j.contentUrl && !videos.includes(j.contentUrl)) videos.push(j.contentUrl);
        if (j.thumbnailUrl && !images.includes(j.thumbnailUrl)) images.push(j.thumbnailUrl);
      } catch (_) {}
    }

    // Deep regex for video_versions or display_url in embedded scripts
    const embeddedVideoMatches = html.matchAll(/"video_versions":\s*\[\s*\{[^}]*?"url":\s*"([^"]+)"/gi);
    for (const m of embeddedVideoMatches) {
      const u = m[1].replace(/\\u0026/g, '&').replace(/\\\//g, '/');
      if (!videos.includes(u)) videos.push(u);
    }

    const embeddedImageMatches = html.matchAll(/"image_versions2":\s*\{[^}]*?"candidates":\s*\[\s*\{[^}]*?"url":\s*"([^"]+)"/gi);
    for (const m of embeddedImageMatches) {
      const u = m[1].replace(/\\u0026/g, '&').replace(/\\\//g, '/');
      if (!images.includes(u)) images.push(u);
    }

    const items = [];
    const qualities = [];
    const downloads = {};
    const registeredImages = [];
    const registeredVideos = [];

    // Process videos first
    videos.forEach((vidUrl, idx) => {
      const token = this.registry.registerStream({
        targetUrl: vidUrl,
        username,
        mediaKind: 'video',
        quality: 'hd',
        targetFormat: 'mp4',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      registeredVideos.push(proxyUrl);
      qualities.push({
        id: `q_video_${idx + 1}`,
        quality: 'hd',
        label: `HD MP4 (Video ${idx + 1})`,
        resolution: '720p',
        available: true,
        url: proxyUrl,
        type: 'video',
      });

      items.push({
        id: `video_${idx + 1}`,
        index: idx,
        type: 'video',
        url: vidUrl,
        downloadUrl: proxyUrl,
        thumbnail: images[0] || null,
      });
    });

    // Process images
    images.forEach((imgUrl, idx) => {
      const token = this.registry.registerStream({
        targetUrl: imgUrl,
        username,
        mediaKind: 'photo',
        quality: 'original',
        targetFormat: 'jpg',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      registeredImages.push(proxyUrl);

      // If no videos, treat images as primary carousel items
      if (videos.length === 0) {
        items.push({
          id: `photo_${idx + 1}`,
          index: idx,
          type: 'photo',
          url: imgUrl,
          downloadUrl: proxyUrl,
          thumbnail: imgUrl,
        });
      }
    });

    if (items.length === 0 && images.length === 0 && videos.length === 0) {
      return null;
    }

    let resolvedType = 'video';
    if (registeredVideos.length > 0) {
      downloads.hd = registeredVideos[0];
      downloads.mp4 = registeredVideos[0];
      downloads.best = registeredVideos[0];
      if (registeredVideos.length > 1 || registeredImages.length > 0) {
        resolvedType = 'carousel';
        downloads.zip = '/api/download/zip';
      }
    } else if (registeredImages.length > 0) {
      downloads.hd = registeredImages[0];
      downloads.photo = registeredImages[0];
      if (registeredImages.length > 1) {
        resolvedType = 'carousel';
        downloads.zip = '/api/download/zip';
      } else {
        resolvedType = 'photo';
      }
    }

    const slides = items.map((it, idx) => ({
      index: idx + 1,
      type: it.type,
      isLivePhoto: false,
      photoUrl: it.downloadUrl,
      motionUrl: null,
      thumbnailUrl: it.thumbnail || it.downloadUrl,
    }));

    return {
      success: true,
      platform: 'threads',
      provider: 'threads',
      username,
      title,
      type: resolvedType,
      thumbnail: images[0] || null,
      defaultQuality: registeredVideos.length > 0 ? 'hd' : 'photo',
      qualities,
      downloads,
      images: registeredImages,
      videos: registeredVideos,
      items,
      slides,
      sourceUrl: canonicalUrl,
    };
  }

  async _extractViaYtDlp(canonicalUrl) {
    const tools = detectToolchain();
    if (!tools.ytDlp) return null;

    const res = await runProcess(tools.ytDlp.cmd, [
      ...tools.ytDlp.baseArgs,
      '--force-ipv4',
      '--dump-single-json',
      '--no-playlist',
      '--no-warnings',
      '--',
      canonicalUrl,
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

    const username = info.uploader ? `@${info.uploader}` : '@threads';
    const title = (info.title || info.description || 'Threads Media').replace(/\n+/g, ' ').slice(0, 140);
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
        label: 'HD Video',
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
      platform: 'threads',
      provider: 'threads',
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
      sourceUrl: canonicalUrl,
    };
  }
}

module.exports = { ThreadsExtractor };
