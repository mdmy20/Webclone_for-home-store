'use strict';

const fs = require('node:fs');
const path = require('node:path');

const config = require('../config');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function logFetch(level, msg, data = {}) {
  try {
    const rootDir = (config && config.rootDir) || path.resolve(__dirname, '..', '..');
    const logDir = path.join(rootDir, 'storage', 'logs');
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    const logPath = path.join(logDir, 'fetch.log');
    const line = `[${new Date().toISOString()}] [${level.toUpperCase()}] ${msg} ${
      Object.keys(data).length ? JSON.stringify(data) : ''
    }\n`;
    fs.appendFileSync(logPath, line, 'utf8');
  } catch (_) {}
}

function isPeachrUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    return /(^|\.)peachr\.tv$/i.test(u.hostname);
  } catch (_) {
    return false;
  }
}

async function analyzePeachr(rawUrl) {
  logFetch('info', 'Starting Peachr analysis', { url: rawUrl });
  const u = new URL(rawUrl.trim());
  let targetId = '';
  let htmlTitle = '';
  let htmlAuthor = '';
  let htmlDuration = '';
  let htmlPoster = '';

  // Case 1: Shortlink /s/<id> or Watch page /watch/<id>
  const res = await fetch(u.toString(), {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Referer': 'https://peachr.tv/',
      'Cookie': 'over18=1; peachr-lite=0'
    }
  });

  if (!res.ok) {
    logFetch('error', 'Peachr webpage request failed', { status: res.status });
    throw new Error(`Peachr returned HTTP status ${res.status}`);
  }

  const html = await res.text();

  // Extract og:image and exact-case RedGifs ID
  const imgMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);
  let redgifsId = null;
  if (imgMatch) {
    const rawImg = imgMatch[1].trim();
    htmlPoster = decodeURIComponent(rawImg);
    const rgMatch = htmlPoster.match(/media\.redgifs\.com\/([a-zA-Z0-9]+)-(?:poster|mobile|thumb)/i) ||
                    htmlPoster.match(/media\.redgifs\.com\/([a-zA-Z0-9]+)\.(?:jpg|png|webp)/i);
    if (rgMatch) {
      redgifsId = rgMatch[1];
      targetId = redgifsId; // Exact PascalCase ID preserves API lookup!
    }
  }

  // Fallback targetId from og:url
  if (!targetId) {
    const ogUrlMatch = html.match(/<meta\s+property=["']og:url["']\s+content=["'](.*?)["']/i);
    if (ogUrlMatch) {
      const parts = ogUrlMatch[1].split('/watch/');
      if (parts.length > 1) {
        targetId = parts[1].replace(/[^a-zA-Z0-9_-]/g, '');
      }
    }
  }

  // Fallback targetId from URL path
  if (!targetId) {
    const matchWatch = u.pathname.match(/\/watch\/([a-zA-Z0-9_-]+)/);
    if (matchWatch) targetId = matchWatch[1];
  }

  if (!targetId) {
    const sMatch = u.pathname.match(/\/s\/([a-zA-Z0-9_-]+)/);
    if (sMatch) targetId = sMatch[1];
  }

  // Extract meta description: Watch "Big Tits, Boobs, Tits" (by jennycosplay · 0:30 · Big Tits, Boobs, Tits)
  const descMatch = html.match(/<meta\s+name=["']description["']\s+content=["'](.*?)["']/i);
  if (descMatch) {
    const desc = descMatch[1].replace(/&quot;/g, '"');
    const titleMatch = desc.match(/Watch\s+"([^"]+)"/i);
    if (titleMatch) htmlTitle = titleMatch[1].trim();

    const authorMatch = desc.match(/\(by\s+([^·\s]+)\s*·\s*([^·]+)/i);
    if (authorMatch) {
      htmlAuthor = authorMatch[1].trim();
      htmlDuration = authorMatch[2].trim();
    }
  }

  // Extract title tag fallback
  if (!htmlTitle) {
    const tm = html.match(/<title>(.*?)<\/title>/i);
    if (tm) {
      htmlTitle = tm[1].replace(/\s*porn video\s*\|\s*Peachr/i, '').replace(/\s*\|\s*Peachr/i, '').trim();
    }
  }

  logFetch('info', 'Resolved Peachr ID', { targetId, redgifsId, htmlTitle, htmlAuthor, htmlDuration });

  // Call Peachr API for video data
  let item = null;
  if (targetId) {
    try {
      const apiRes = await fetch(`https://peachr.tv/api/shorts/gif?id=${encodeURIComponent(targetId)}`, {
        headers: {
          'User-Agent': USER_AGENT,
          'Referer': 'https://peachr.tv/'
        }
      });
      if (apiRes.ok) {
        const json = await apiRes.json();
        item = json.item;
      }
    } catch (err) {
      logFetch('warn', 'Failed to fetch shorts/gif API', { error: err.message });
    }
  }

  // Fallback for photo / reddit items
  if (!item && targetId) {
    try {
      const shortsRes = await fetch(`https://peachr.tv/api/shorts?id=${encodeURIComponent(targetId)}`, {
        headers: {
          'User-Agent': USER_AGENT,
          'Referer': 'https://peachr.tv/'
        }
      });
      if (shortsRes.ok) {
        const sJson = await shortsRes.json();
        if (Array.isArray(sJson.items) && sJson.items.length > 0) {
          const rawPid = targetId.replace(/^ph/, '');
          item = sJson.items.find(it => it.id === targetId || it.pid === rawPid) || null;
        }
      }
    } catch (err) {
      logFetch('warn', 'Failed to fetch shorts?id= API', { error: err.message });
    }
  }

  // Handle photo / image gallery posts
  if (item && (item.type === 'photo' || (!item.src && item.image))) {
    const photoTitle = (item.title || htmlTitle || 'Peachr Photo').trim();
    const photoAuthor = (item.author || htmlAuthor || 'creator').trim();
    const photoFinalTitle = photoAuthor ? `${photoTitle} - ${photoAuthor}` : photoTitle;
    const mainImg = item.image || item.thumb || htmlPoster;
    const thumbImg = item.thumb || item.image || htmlPoster;
    const proxiedThumb = `/api/v1/fetch/thumb?url=${encodeURIComponent(thumbImg)}&referer=https%3A%2F%2Fpeachr.tv%2F`;

    const variants = [
      {
        id: 'original',
        quality: 'ORIGINAL',
        displayTag: 'ORIGINAL PHOTO',
        label: `Original Photo (${item.w || 2000}x${item.h || 2000} • High Resolution)`,
        format: 'jpg',
        type: 'DIRECT',
        width: item.w || 2000,
        height: item.h || 2000,
        url: mainImg,
        downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(mainImg)}&filename=${encodeURIComponent(photoFinalTitle + ' [Original].jpg')}&referer=https%3A%2F%2Fpeachr.tv%2F`,
        streamUrl: mainImg,
        filename: `${photoFinalTitle} [Original].jpg`,
        size: 'High Res',
      },
      {
        id: 'hd',
        quality: 'HD',
        displayTag: 'HD PHOTO',
        label: 'High Definition Photo (Optimized)',
        format: 'jpg',
        type: 'DIRECT',
        width: Math.min(item.w || 1280, 1280),
        height: Math.min(item.h || 1280, 1280),
        url: thumbImg,
        downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(thumbImg)}&filename=${encodeURIComponent(photoFinalTitle + ' [HD].jpg')}&referer=https%3A%2F%2Fpeachr.tv%2F`,
        streamUrl: thumbImg,
        filename: `${photoFinalTitle} [HD].jpg`,
        size: 'Web Opt',
      }
    ];

    if (Array.isArray(item.gallery) && item.gallery.length > 1) {
      for (let gi = 0; gi < item.gallery.length; gi++) {
        const gUrl = item.gallery[gi];
        const gName = `${photoFinalTitle} - Photo ${gi + 1}.jpg`;
        variants.push({
          id: `gallery_${gi + 1}`,
          quality: 'ORIGINAL',
          displayTag: `PHOTO ${gi + 1}/${item.gallery.length}`,
          label: `Gallery Image ${gi + 1} of ${item.gallery.length}`,
          format: 'jpg',
          type: 'DIRECT',
          url: gUrl,
          downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(gUrl)}&filename=${encodeURIComponent(gName)}&referer=https%3A%2F%2Fpeachr.tv%2F`,
          streamUrl: gUrl,
          filename: gName,
        });
      }
    }

    return {
      status: 'success',
      data: {
        title: photoFinalTitle,
        rawTitle: photoTitle,
        author: photoAuthor,
        duration: '',
        thumbnail: thumbImg,
        proxiedThumb,
        previewUrl: mainImg,
        platform: 'peachr',
        mediaType: 'image',
        sourceUrl: rawUrl,
        variants,
      },
    };
  }

  // Robust fallback: if API returned null or was lowercase, synthesize item from redgifsId
  if (!item && redgifsId) {
    item = {
      id: redgifsId,
      src: `https://media.redgifs.com/${redgifsId}.mp4`,
      srcSd: `https://media.redgifs.com/${redgifsId}-mobile.mp4`,
      image: `https://media.redgifs.com/${redgifsId}-poster.jpg`,
      w: 1080,
      h: 1440,
      dur: htmlDuration || '0:30',
      title: htmlTitle || 'Peachr Video',
      rgUser: htmlAuthor || 'creator'
    };
  }

  const title = (htmlTitle || (item && item.title) || 'Peachr Video').trim();
  const author = (htmlAuthor || (item && item.rgUser) || 'creator').trim();
  const duration = (htmlDuration || (item && item.dur) || '0:30').trim();
  const rawPoster = (item && (item.image || item.thumb)) || htmlPoster;

  // Prepare URLs to sign with Peachr proxy
  const urlsToSign = [];
  if (item && item.src) urlsToSign.push(item.src);
  if (item && item.srcSd) urlsToSign.push(item.srcSd);
  if (rawPoster && rawPoster.includes('media.redgifs.com')) urlsToSign.push(rawPoster);

  let signedMap = {};
  if (urlsToSign.length > 0) {
    try {
      const signRes = await fetch('https://peachr.tv/api/px/sign', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
          'Referer': 'https://peachr.tv/'
        },
        body: JSON.stringify({ urls: urlsToSign, did: 'mdy-fetch', lim: 0 })
      });
      if (signRes.ok) {
        const signData = await signRes.json();
        if (signData && signData.map) {
          signedMap = signData.map;
        }
      }
    } catch (err) {
      logFetch('warn', 'Failed to call px/sign', { error: err.message });
    }
  }

  const finalTitle = author ? `${title} - ${author}` : title;
  const finalPoster = (signedMap[rawPoster] || rawPoster || '').trim();

  const variants = [];

  // Helper to get formatted size
  const formatSize = (bytes) => {
    if (!bytes) return null;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const rawW = item && item.w ? Number(item.w) : 1080;
  const rawH = item && item.h ? Number(item.h) : 1440;
  const maxDim = Math.max(rawW, rawH);
  const minDim = Math.min(rawW, rawH);

  let resLabel = '1080p';
  if (maxDim >= 7680 || minDim >= 4320) {
    resLabel = '8K UHD';
  } else if (maxDim >= 3840 || minDim >= 2160) {
    resLabel = '4K UHD';
  } else if (maxDim >= 2560 || minDim >= 1440) {
    resLabel = '2K QHD';
  } else if (maxDim >= 1920 || minDim >= 1080) {
    resLabel = '1080p FHD';
  } else if (maxDim >= 1280 || minDim >= 720) {
    resLabel = '720p HD';
  } else {
    resLabel = `${minDim || 480}p`;
  }

  // 1. Original (Source Master - up to 4K / 8K)
  if (item && item.src) {
    const signedUrl = signedMap[item.src] || item.src;
    const fnameOriginal = `${finalTitle} [Original].mp4`;
    variants.push({
      id: 'original',
      quality: 'ORIGINAL',
      displayTag: (resLabel.includes('4K') || resLabel.includes('8K')) ? `ORIGINAL ${resLabel}` : 'ORIGINAL',
      label: `Original Quality (${resLabel} • Source Master)`,
      format: 'mp4',
      type: 'DIRECT',
      width: rawW,
      height: rawH,
      url: signedUrl,
      directUrl: item.src,
      downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(signedUrl)}&filename=${encodeURIComponent(fnameOriginal)}`,
      streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(signedUrl)}`,
      filename: fnameOriginal
    });
  }

  // 2. HD (High Definition 1080p)
  if (item && item.src) {
    const signedUrl = signedMap[item.src] || item.src;
    const fnameHd = `${finalTitle} [HD].mp4`;
    const hdW = (maxDim >= 3840 || minDim >= 2160) ? (rawW > rawH ? 1920 : 1080) : rawW;
    const hdH = (maxDim >= 3840 || minDim >= 2160) ? (rawW > rawH ? 1080 : 1920) : rawH;
    variants.push({
      id: '1080p',
      quality: '1080p',
      displayTag: 'HD 1080P',
      label: 'MP4 1080p (High Definition)',
      format: 'mp4',
      type: 'DIRECT',
      width: hdW,
      height: hdH,
      url: signedUrl,
      directUrl: item.src,
      downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(signedUrl)}&filename=${encodeURIComponent(fnameHd)}`,
      streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(signedUrl)}`,
      filename: fnameHd
    });
  }

  // 3. SD (Standard Definition 480p)
  if (item && (item.srcSd || item.src)) {
    const sdRaw = item.srcSd || item.src;
    const signedSdUrl = signedMap[sdRaw] || sdRaw;
    const fnameSd = `${finalTitle} [SD].mp4`;
    const sdW = Math.round(rawW * 0.45) || 480;
    const sdH = Math.round(rawH * 0.45) || 640;
    variants.push({
      id: '480p',
      quality: '480p',
      displayTag: 'SD 480P',
      label: 'MP4 480p (Standard Definition)',
      format: 'mp4',
      type: 'DIRECT',
      width: sdW,
      height: sdH,
      url: signedSdUrl,
      directUrl: sdRaw,
      downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(signedSdUrl)}&filename=${encodeURIComponent(fnameSd)}`,
      streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(signedSdUrl)}`,
      filename: fnameSd
    });
  }

  // Pre-fetch Content-Length for variants so UI displays file size
  const clCache = new Map();
  for (const v of variants) {
    try {
      if (clCache.has(v.url)) {
        const cl = clCache.get(v.url);
        v.contentLength = cl;
        v.size = formatSize(cl);
        continue;
      }
      const headRes = await fetch(v.url, {
        method: 'HEAD',
        headers: { 'User-Agent': USER_AGENT, 'Referer': 'https://peachr.tv/' }
      });
      if (headRes.ok) {
        const cl = Number(headRes.headers.get('content-length'));
        if (cl > 0) {
          clCache.set(v.url, cl);
          v.contentLength = cl;
          v.size = formatSize(cl);
        }
      }
    } catch (_) {}
  }

  if (variants.length === 0) {
    throw new Error('No playable video streams found for this Peachr link. Please verify that the URL points to a specific video clip.');
  }

  const proxiedThumb = finalPoster ? `/api/v1/fetch/thumb?url=${encodeURIComponent(finalPoster)}` : '';
  const previewUrl = variants.length > 0 ? variants[0].streamUrl : '';

  const result = {
    status: 'success',
    data: {
      title: finalTitle,
      rawTitle: title,
      author: author,
      duration: duration,
      thumbnail: finalPoster,
      proxiedThumb: proxiedThumb,
      previewUrl: previewUrl,
      platform: 'peachr',
      sourceUrl: rawUrl,
      variants: variants
    }
  };

  logFetch('info', 'Peachr analysis completed successfully', {
    title: finalTitle,
    variantsCount: variants.length
  });

  return result;
}

module.exports = {
  isPeachrUrl,
  analyzePeachr,
  logFetch
};
