'use strict';

/**
 * X.com / Twitter Platform Extractor (XExtractor)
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

class XExtractor extends BaseExtractor {
  constructor() {
    super({
      platformId: 'x',
      platformName: 'X (Twitter)',
      domains: [
        'x.com',
        'twitter.com',
        'mobile.twitter.com',
        'fxtwitter.com',
        'vxtwitter.com',
        'fixupx.com',
      ],
    });
  }

  detect(rawUrl) {
    if (!super.detect(rawUrl)) return false;
    return /(?:status|statuses)\/(\d+)/i.test(String(rawUrl || ''));
  }

  getTweetId(rawUrl) {
    const m = String(rawUrl || '').match(/(?:status|statuses)\/(\d+)/i);
    return m ? m[1] : null;
  }

  async resolve(rawUrl) {
    const tweetId = this.getTweetId(rawUrl);
    if (!tweetId) {
      throw new AppError('INVALID_URL', 'Invalid X/Twitter post link. Missing status ID.');
    }
    return `https://x.com/i/status/${tweetId}`;
  }

  async extract(rawUrl) {
    const tweetId = this.getTweetId(rawUrl);
    if (!tweetId) {
      throw new AppError('INVALID_URL', 'Invalid X/Twitter post link. Missing status ID.');
    }

    let tweetData = null;

    // Strategy 1: FxTwitter API (supports sensitive & public tweets, all video qualities, multiple photos)
    try {
      const fxUrl = `https://api.fxtwitter.com/status/${tweetId}`;
      const fRes = await fetch(fxUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });

      if (fRes.ok) {
        const json = await fRes.json();
        if (json && json.code === 200 && json.tweet) {
          tweetData = this._parseFxTweet(json.tweet, tweetId, rawUrl);
        }
      }
    } catch (err) {
      logger.debug('twitter_fxtwitter_failed', { tweetId, error: err.message });
    }

    // Strategy 2: Official Twitter public syndication API (fast, unauthenticated)
    if (!tweetData) {
      try {
        const synUrl = `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=x`;
        const sRes = await fetch(synUrl, {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(8000),
        });

        if (sRes.ok) {
          const json = await sRes.json();
          if (json && !json.__typename?.includes('Tombstone') && (json.text || json.user || json.photos || json.video)) {
            tweetData = this._parseSyndicationTweet(json, tweetId, rawUrl);
          }
        }
      } catch (err) {
        logger.debug('twitter_syndication_failed', { tweetId, error: err.message });
      }
    }

    // Strategy 3: VxTwitter API fallback
    if (!tweetData) {
      try {
        const vxUrl = `https://api.vxtwitter.com/Twitter/status/${tweetId}`;
        const vRes = await fetch(vxUrl, {
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });

        if (vRes.ok) {
          const json = await vRes.json();
          if (json && json.hasMedia) {
            tweetData = this._parseVxTweet(json, tweetId, rawUrl);
          }
        }
      } catch (err) {
        logger.debug('twitter_vxtwitter_failed', { tweetId, error: err.message });
      }
    }

    // Strategy 4: yt-dlp metadata analysis
    if (!tweetData) {
      try {
        tweetData = await this._extractViaYtDlp(rawUrl, tweetId);
      } catch (err) {
        logger.debug('twitter_ytdlp_failed', { tweetId, error: err.message });
      }
    }

    if (!tweetData) {
      throw new AppError(
        'MEDIA_NOT_FOUND',
        'Could not find any public video or image media in this X/Twitter post.'
      );
    }

    return tweetData;
  }

  _parseFxTweet(tweet, tweetId, originalUrl) {
    const username = tweet.author?.screen_name ? `@${tweet.author.screen_name}` : '@x';
    const title = (tweet.text || 'X Post').replace(/\n+/g, ' ').slice(0, 140);
    const thumbnail =
      tweet.media?.videos?.[0]?.thumbnail_url ||
      tweet.media?.photos?.[0]?.url ||
      tweet.author?.avatar_url ||
      null;

    const items = [];
    const qualities = [];
    const downloads = {};
    const images = [];
    const videos = [];

    const mediaList = Array.isArray(tweet.media?.all) && tweet.media.all.length > 0
      ? tweet.media.all
      : [...(tweet.media?.photos || []), ...(tweet.media?.videos || [])];

    mediaList.forEach((m, idx) => {
      const isVid = m.type === 'video' || m.type === 'gif' || (m.url && m.url.includes('.mp4')) || Array.isArray(m.formats);

      if (isVid) {
        let mp4Formats = (m.formats || [])
          .filter(f => f.container === 'mp4' || (f.url && f.url.includes('.mp4')))
          .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

        if (mp4Formats.length === 0 && m.url && m.url.includes('.mp4')) {
          mp4Formats = [{ url: m.url, bitrate: 2000000 }];
        }

        const bestUrl = mp4Formats[0]?.url || m.url;

        mp4Formats.forEach(f => {
          let height = 720;
          const hm = f.url.match(/\/(\d+)x(\d+)\//);
          if (hm) {
            height = parseInt(hm[2], 10);
          } else if (f.bitrate) {
            const br = Number(f.bitrate);
            if (br > 2_000_000) height = 1080;
            else if (br > 1_000_000) height = 720;
            else if (br > 500_000) height = 480;
            else height = 360;
          }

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

        const primaryToken = this.registry.registerStream({
          targetUrl: bestUrl,
          username,
          mediaKind: 'video',
          quality: qualities[0]?.quality || 'hd',
          targetFormat: 'mp4',
        });
        const primaryProxy = `/api/download/stream/${primaryToken}`;

        if (!downloads.hd) {
          downloads.hd = primaryProxy;
          downloads.mp4 = primaryProxy;
          downloads.best = primaryProxy;
        }

        items.push({
          id: `video_${idx + 1}`,
          index: idx,
          type: 'video',
          url: bestUrl,
          downloadUrl: primaryProxy,
          thumbnail: m.thumbnail_url || thumbnail,
          width: m.width,
          height: m.height,
        });
      } else {
        const highResUrl = m.url ? `${m.url.split('?')[0]}?name=orig` : m.url;
        const token = this.registry.registerStream({
          targetUrl: highResUrl,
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
          url: highResUrl,
          downloadUrl: proxyUrl,
          thumbnail: m.url,
          width: m.width,
          height: m.height,
        });
      }
    });

    if (items.length === 0) return null;

    let mediaType = 'video';
    if (videos.length > 0 && images.length === 0) {
      mediaType = 'video';
    } else if (images.length > 1 && videos.length === 0) {
      mediaType = 'carousel';
      downloads.zip = '/api/download/zip';
    } else if (images.length === 1 && videos.length === 0) {
      mediaType = 'photo';
      downloads.hd = images[0];
      downloads.normal = images[0];
      downloads.photo = images[0];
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
      platform: 'x',
      provider: 'x',
      username,
      title,
      type: mediaType,
      thumbnail,
      defaultQuality: videos.length > 0 ? (qualities[0]?.quality || 'hd') : 'photo',
      qualities,
      downloads,
      images,
      videos,
      items,
      slides,
      sourceUrl: originalUrl,
    };
  }

  _parseSyndicationTweet(tweet, tweetId, originalUrl) {
    const username = tweet.user ? `@${tweet.user.screen_name}` : '@x';
    const title = (tweet.text || 'X Post').replace(/\n+/g, ' ').slice(0, 140);
    const thumbnail =
      tweet.video?.poster ||
      tweet.photos?.[0]?.url ||
      tweet.user?.profile_image_url_https ||
      null;

    const items = [];
    const qualities = [];
    const downloads = {};
    const images = [];
    const videos = [];

    // Parse photos
    if (Array.isArray(tweet.photos) && tweet.photos.length > 0) {
      tweet.photos.forEach((p, idx) => {
        const highResUrl = p.url ? `${p.url.split('?')[0]}?name=orig` : p.url;
        const token = this.registry.registerStream({
          targetUrl: highResUrl,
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
          url: highResUrl,
          downloadUrl: proxyUrl,
          thumbnail: p.url,
          width: p.width,
          height: p.height,
        });
      });
    }

    // Parse video / animated GIF
    if (tweet.video && Array.isArray(tweet.video.variants)) {
      const mp4s = tweet.video.variants
        .filter(v => v.type === 'video/mp4' || (v.content_type && v.content_type.includes('mp4')) || (v.url && v.url.includes('.mp4')))
        .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

      if (mp4s.length > 0) {
        mp4s.forEach((v, idx) => {
          let height = 720;
          const hm = v.url.match(/\/(\d+)x(\d+)\//);
          if (hm) {
            height = parseInt(hm[2], 10);
          } else if (v.bitrate) {
            const br = Number(v.bitrate);
            if (br > 2_000_000) height = 1080;
            else if (br > 1_000_000) height = 720;
            else if (br > 500_000) height = 480;
            else height = 360;
          }

          const qLabel = height >= 1080 ? '1080p' : height >= 720 ? '720p' : height >= 480 ? '480p' : '360p';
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
            label: `${qLabel.toUpperCase()} HD`,
            resolution: `${height}p`,
            available: true,
            url: proxyUrl,
            type: 'video',
          });

          if (idx === 0) {
            downloads.hd = proxyUrl;
            downloads.mp4 = proxyUrl;
            downloads.best = proxyUrl;
            videos.push(proxyUrl);
          } else if (idx === mp4s.length - 1) {
            downloads.normal = proxyUrl;
          }
        });

        // Add to items
        items.push({
          id: 'video_1',
          index: 0,
          type: 'video',
          url: mp4s[0].url,
          downloadUrl: downloads.hd,
          thumbnail: tweet.video.poster || thumbnail,
        });
      }
    }

    if (items.length === 0) return null;

    let mediaType = 'video';
    if (videos.length > 0 && images.length === 0) {
      mediaType = 'video';
    } else if (images.length > 1) {
      mediaType = 'carousel';
      downloads.zip = '/api/download/zip';
    } else if (images.length === 1 && videos.length === 0) {
      mediaType = 'photo';
      downloads.hd = images[0];
      downloads.normal = images[0];
      downloads.photo = images[0];
    } else if (images.length > 0 && videos.length > 0) {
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
      platform: 'x',
      provider: 'x',
      username,
      title,
      type: mediaType,
      thumbnail,
      defaultQuality: videos.length > 0 ? (qualities[0] ? qualities[0].quality : 'hd') : 'photo',
      qualities,
      downloads,
      images,
      videos,
      items,
      slides,
      sourceUrl: originalUrl,
    };
  }

  _parseVxTweet(vx, tweetId, originalUrl) {
    const username = vx.user_screen_name ? `@${vx.user_screen_name}` : '@x';
    const title = (vx.text || 'X Post').replace(/\n+/g, ' ').slice(0, 140);
    const thumbnail = vx.mediaURLs?.[0] || vx.user_profile_image_url || null;

    const items = [];
    const qualities = [];
    const downloads = {};
    const images = [];
    const videos = [];

    const mediaList = Array.isArray(vx.media_extended) && vx.media_extended.length > 0
      ? vx.media_extended
      : (vx.mediaURLs || []).map(u => ({ url: u, type: u.includes('.mp4') ? 'video' : 'image' }));

    mediaList.forEach((m, idx) => {
      const isVid = m.type === 'video' || m.type === 'gif' || String(m.url).includes('.mp4');
      const token = this.registry.registerStream({
        targetUrl: m.url,
        username,
        mediaKind: isVid ? 'video' : 'photo',
        quality: isVid ? 'hd' : 'original',
        targetFormat: isVid ? 'mp4' : 'jpg',
      });
      const proxyUrl = `/api/download/stream/${token}`;

      if (isVid) {
        videos.push(proxyUrl);
        qualities.push({
          id: `video_${idx + 1}`,
          quality: 'hd',
          label: 'HD MP4',
          resolution: '720p',
          available: true,
          url: proxyUrl,
          type: 'video',
        });
        if (!downloads.hd) {
          downloads.hd = proxyUrl;
          downloads.mp4 = proxyUrl;
          downloads.best = proxyUrl;
        }
      } else {
        images.push(proxyUrl);
      }

      items.push({
        id: `item_${idx + 1}`,
        index: idx,
        type: isVid ? 'video' : 'photo',
        url: m.url,
        downloadUrl: proxyUrl,
        thumbnail: m.thumbnail_url || m.url,
        width: m.size?.width,
        height: m.size?.height,
      });
    });

    if (items.length === 0) return null;

    let mediaType = videos.length > 0 ? (images.length > 0 || videos.length > 1 ? 'carousel' : 'video') : (images.length > 1 ? 'carousel' : 'photo');
    if (items.length > 1) downloads.zip = '/api/download/zip';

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
      platform: 'x',
      provider: 'x',
      username,
      title,
      type: mediaType,
      thumbnail,
      defaultQuality: videos.length > 0 ? 'hd' : 'photo',
      qualities,
      downloads,
      images,
      videos,
      items,
      slides,
      sourceUrl: originalUrl,
    };
  }

  async _extractViaYtDlp(rawUrl, tweetId) {
    const tools = detectToolchain();
    if (!tools.ytDlp) return null;

    const res = await runProcess(tools.ytDlp.cmd, [
      ...tools.ytDlp.baseArgs,
      '--force-ipv4',
      '--dump-single-json',
      '--no-playlist',
      '--no-warnings',
      '--',
      rawUrl,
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
    const username = info.uploader ? `@${info.uploader}` : '@x';
    const title = (info.title || info.description || 'X Video').replace(/\n+/g, ' ').slice(0, 140);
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
      if (qualities.length > 1) {
        downloads.normal = qualities[qualities.length - 1].url;
      }
    }

    return {
      success: true,
      platform: 'x',
      provider: 'x',
      username,
      title,
      type: 'video',
      thumbnail,
      defaultQuality: qualities[0] ? qualities[0].quality : 'hd',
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
      sourceUrl: rawUrl,
    };
  }
}

module.exports = { XExtractor };
