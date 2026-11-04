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

  // Extract og:url
  const ogUrlMatch = html.match(/<meta\s+property=["']og:url["']\s+content=["'](.*?)["']/i);
  if (ogUrlMatch) {
    const parts = ogUrlMatch[1].split('/watch/');
    if (parts.length > 1) {
      targetId = parts[1].replace(/[^a-zA-Z0-9_-]/g, '');
    }
  }

  // Fallback targetId from URL path
  if (!targetId) {
    const matchWatch = u.pathname.match(/\/watch\/([a-zA-Z0-9_-]+)/);
    if (matchWatch) targetId = matchWatch[1];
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

  // Extract og:image
  const imgMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);
  if (imgMatch) {
    htmlPoster = imgMatch[1].trim();
  }

  if (!targetId) {
    // Check if ID is in shortlink itself
    const sMatch = u.pathname.match(/\/s\/([a-zA-Z0-9_-]+)/);
    if (sMatch) targetId = sMatch[1];
  }

  logFetch('info', 'Resolved Peachr ID', { targetId, htmlTitle, htmlAuthor, htmlDuration });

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

  if (item && item.src) {
    const signedUrl = signedMap[item.src] || item.src;
    const fname = `${finalTitle}.mp4`;
    variants.push({
      id: '1080p',
      quality: '1080p',
      label: 'MP4 1080p (HD)',
      format: 'mp4',
      type: 'DIRECT',
      width: item.w || 1080,
      height: item.h || 1440,
      url: signedUrl,
      directUrl: item.src,
      downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(signedUrl)}&filename=${encodeURIComponent(fname)}`,
      streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(signedUrl)}`,
      filename: fname
    });
  }

  if (item && item.srcSd) {
    const signedSdUrl = signedMap[item.srcSd] || item.srcSd;
    const fnameSd = `${finalTitle} [480p].mp4`;
    variants.push({
      id: '480p',
      quality: '480p',
      label: 'MP4 480p (SD)',
      format: 'mp4',
      type: 'DIRECT',
      width: Math.round((item.w || 1080) * 0.45),
      height: Math.round((item.h || 1440) * 0.45),
      url: signedSdUrl,
      directUrl: item.srcSd,
      downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(signedSdUrl)}&filename=${encodeURIComponent(fnameSd)}`,
      streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(signedSdUrl)}`,
      filename: fnameSd
    });
  }

  // Pre-fetch Content-Length for variants so UI displays file size
  for (const v of variants) {
    try {
      const headRes = await fetch(v.url, {
        method: 'HEAD',
        headers: { 'User-Agent': USER_AGENT, 'Referer': 'https://peachr.tv/' }
      });
      if (headRes.ok) {
        const cl = Number(headRes.headers.get('content-length'));
        if (cl > 0) {
          v.contentLength = cl;
          v.size = formatSize(cl);
        }
      }
    } catch (_) {}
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
