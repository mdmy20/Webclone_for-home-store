'use strict';

const path = require('node:path');
const { isPeachrUrl, analyzePeachr, logFetch } = require('./peachrProvider');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const BLOCKED_HOST_REGEX =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[::1\])$/i;

function isSafeUrl(rawUrl) {
  try {
    const p = new URL(String(rawUrl || '').trim());
    if (p.protocol !== 'http:' && p.protocol !== 'https:') return false;
    const h = p.hostname.toLowerCase();
    if (BLOCKED_HOST_REGEX.test(h) || h.endsWith('.local') || h.endsWith('.internal')) {
      return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

function isJwplyrUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'jwplyr.com' || h.endsWith('.jwplyr.com');
  } catch (_) {
    return false;
  }
}

function isSpankbangUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'spankbang.com' || h.endsWith('.spankbang.com');
  } catch (_) {
    return false;
  }
}

function isPornhubUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'pornhub.com' || h.endsWith('.pornhub.com');
  } catch (_) {
    return false;
  }
}

function formatSize(bytes) {
  if (!bytes || Number.isNaN(bytes) || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// 1. Adapter: jwplyr.com
async function analyzeJwplyr(url) {
  logFetch('info', 'Executing jwplyr adapter', { url });
  const pageRes = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Referer: 'https://twitter.com/',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
  if (!pageRes.ok) throw new Error(`jwplyr returned HTTP ${pageRes.status}`);

  const html = await pageRes.text();
  const rawTitle = (html.match(/<title>(.*?)<\/title>/i) || [])[1] || 'JW Player Video';
  const cleanTitle = rawTitle.replace(/\s*-\s*DoodStream/i, '').replace(/Citra ukhty viral \d+/i, m => m).trim();

  // Find SRC
  const srcMatch = html.match(/var\s+SRC\s*=\s*['"]([^'"]+)['"]/);
  if (!srcMatch) throw new Error('JW Player iframe configuration not found in page');

  const iframeUrl = new URL(srcMatch[1], url).toString();
  const iframeRes = await fetch(iframeUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      Referer: url,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
  if (!iframeRes.ok) throw new Error(`jwplyr iframe returned HTTP ${iframeRes.status}`);

  const iframeHtml = await iframeRes.text();
  const thumbMatch =
    iframeHtml.match(/poster=["']([^"']+)["']/) ||
    iframeHtml.match(/src=["'](https?:\/\/[^"']+\.(?:jpg|png|webp))["']/i);
  const thumbnail = thumbMatch ? thumbMatch[1] : '';

  const playerPathMatch =
    iframeHtml.match(/playerPath\s*=\s*["']([^"']+)["']/) ||
    iframeHtml.match(/<link\s+rel=["']prefetch["']\s+href=["']([^"']+)["']/i);
  if (!playerPathMatch) throw new Error('jwplyr stream configuration not found');

  const streamPageUrl = playerPathMatch[1].replace(/\\u0026/g, '&').replace(/&amp;/g, '&');

  // Multi-tier header attempts to avoid Cloudflare 403 blocks
  const headerAttempts = [
    {
      'User-Agent': USER_AGENT,
      'Referer': iframeUrl,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Sec-Fetch-Dest': 'iframe',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'same-origin',
    },
    {
      'User-Agent': USER_AGENT,
      'Referer': 'https://vidoy.com/',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Sec-Fetch-Dest': 'iframe',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'cross-site',
    },
    {
      'User-Agent': USER_AGENT,
      'Referer': 'https://jwplyr.com/',
      'Accept': '*/*',
    },
  ];

  let streamHtml = '';
  let lastStatus = 0;
  for (const h of headerAttempts) {
    try {
      const res = await fetch(streamPageUrl, { headers: h });
      lastStatus = res.status;
      if (res.ok) {
        streamHtml = await res.text();
        if (streamHtml.includes('.mp4') || streamHtml.includes('overfetch.video')) {
          break;
        }
      }
    } catch (_) {}
  }

  let videoUrl = '';
  if (streamHtml) {
    const sourceMatch =
      streamHtml.match(/<source\s+src=["']([^"']+)["']/i) ||
      streamHtml.match(/https?:\/\/[^\s"'<>]+\.mp4[^\s"'<>]*/i);
    if (sourceMatch) {
      videoUrl = sourceMatch[1] || sourceMatch[0];
    }
  }

  if (!videoUrl) {
    // If blocked or 403, decode JWT payload for stream filename
    let payload = null;
    try {
      const urlObj = new URL(streamPageUrl);
      const t = urlObj.searchParams.get('t');
      if (t) {
        const p1 = t.split('.')[0];
        payload = JSON.parse(Buffer.from(p1, 'base64').toString('utf8'));
      }
    } catch (_) {}

    if (payload && payload.rf) {
      const curSec = Math.floor(Date.now() / 1000);
      videoUrl = `https://mp4-11.overfetch.video/s/proxy/${curSec}/a/${payload.rf}`;
    }
  }

  if (!videoUrl) {
    throw new Error(lastStatus === 403 ? 'jwplyr stream page returned HTTP 403' : 'jwplyr direct MP4 stream URL not found');
  }

  return buildStandardResult({
    title: cleanTitle,
    author: 'JWPLYR',
    duration: '',
    thumbnail,
    platform: 'jwplyr',
    sourceUrl: url,
    sources: [
      { url: videoUrl, quality: 'Original', label: 'Original Source Master (MP4)', format: 'mp4' },
      { url: videoUrl, quality: '1080p', label: 'MP4 1080p (High Definition)', format: 'mp4' },
      { url: videoUrl, quality: '480p', label: 'MP4 480p (Standard Definition)', format: 'mp4' },
    ],
  });
}

// 2. Adapter: Pornhub
function parsePornhubMedia(html, baseUrl) {
  const mediaMatch =
    html.match(/mediaDefinitions\s*:\s*(\[\s*\{[\s\S]*?\}\s*\])/i) ||
    html.match(/var\s+flashvars_\d+\s*=\s*(\{[\s\S]*?\});/i);
  if (!mediaMatch) return null;

  const titleMatch =
    html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i) ||
    html.match(/<title>(.*?)<\/title>/i);
  const thumbMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);

  const sources = [];
  try {
    let rawJson = mediaMatch[1];
    if (!rawJson.startsWith('[')) {
      const parsedObj = JSON.parse(rawJson);
      rawJson = JSON.stringify(parsedObj.mediaDefinitions || []);
    }
    const defs = JSON.parse(rawJson);
    if (Array.isArray(defs)) {
      for (const d of defs) {
        if (d.videoUrl && typeof d.videoUrl === 'string' && d.videoUrl.startsWith('http')) {
          sources.push({
            url: d.videoUrl,
            quality: d.quality ? `${d.quality}p` : 'MP4',
            format: d.format || 'mp4',
            height: d.quality ? parseInt(d.quality, 10) : 720,
          });
        }
      }
    }
  } catch (_) {
    const urls = mediaMatch[0].matchAll(/"videoUrl"\s*:\s*"([^"]+)"/gi);
    for (const u of urls) {
      sources.push({ url: u[1].replace(/\\/g, ''), quality: 'MP4', format: 'mp4' });
    }
  }

  if (sources.length === 0) return null;

  return {
    title: (titleMatch ? titleMatch[1] : 'Pornhub Video').replace(/\s*-\s*Pornhub\.com/i, '').trim(),
    thumbnail: thumbMatch ? thumbMatch[1] : '',
    sources,
  };
}

// 3. Adapter: SpankBang
function parseSpankbangMedia(html, baseUrl) {
  const streamDataMatch = html.match(/var\s+stream_data\s*=\s*(\{[\s\S]*?\});/i);
  if (!streamDataMatch) return null;

  const titleMatch =
    html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i) ||
    html.match(/<title>(.*?)<\/title>/i);
  const thumbMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);

  const sources = [];
  try {
    const data = JSON.parse(streamDataMatch[1]);
    for (const [q, urls] of Object.entries(data)) {
      const qClean = q.toLowerCase();
      const h = qClean.includes('4k') ? 2160 : qClean.includes('1080') ? 1080 : qClean.includes('720') ? 720 : 480;
      if (Array.isArray(urls)) {
        for (const u of urls) {
          if (u && typeof u === 'string' && u.startsWith('http')) {
            sources.push({ url: u, quality: q, format: u.includes('.m3u8') ? 'm3u8' : 'mp4', height: h });
          }
        }
      } else if (typeof urls === 'string' && urls.startsWith('http')) {
        sources.push({ url: urls, quality: q, format: urls.includes('.m3u8') ? 'm3u8' : 'mp4', height: h });
      }
    }
  } catch (_) {}

  if (sources.length === 0) return null;

  return {
    title: (titleMatch ? titleMatch[1] : 'SpankBang Video').replace(/\s*-\s*SpankBang/i, '').trim(),
    thumbnail: thumbMatch ? thumbMatch[1] : '',
    sources,
  };
}

// 4. Universal HTML5 / JW Player / OpenGraph Parser
function parseUniversalHtml(html, baseUrl) {
  let jwTitle = null;
  let jwThumb = null;
  const sources = [];

  // 4a. Check JW Player setup
  const jwMatch = html.match(/jwplayer\s*\([^)]*\)\.setup\s*\(\s*(\{[\s\S]*?\})\s*\)/i);
  if (jwMatch) {
    try {
      const rawCfg = jwMatch[1];
      const tm = rawCfg.match(/title\s*:\s*["']([^"']+)["']/i);
      if (tm) jwTitle = tm[1];
      const im = rawCfg.match(/image\s*:\s*["']([^"']+)["']/i);
      if (im) jwThumb = im[1];

      const sourcesMatch = rawCfg.match(/sources\s*:\s*(\[[\s\S]*?\])/i);
      if (sourcesMatch) {
        const fileMatches = sourcesMatch[1].matchAll(/file\s*:\s*["']([^"']+)["']/gi);
        for (const fm of fileMatches) {
          sources.push({ url: new URL(fm[1], baseUrl).toString(), quality: 'Original', format: 'mp4' });
        }
      } else {
        const fileMatch = rawCfg.match(/file\s*:\s*["']([^"']+)["']/i);
        if (fileMatch) {
          sources.push({ url: new URL(fileMatch[1], baseUrl).toString(), quality: 'Original', format: 'mp4' });
        }
      }
    } catch (_) {}
  }

  const titleMatch =
    html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i) ||
    html.match(/<meta\s+name=["']twitter:title["']\s+content=["'](.*?)["']/i) ||
    html.match(/<title>(.*?)<\/title>/i);

  const thumbMatch =
    html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i) ||
    html.match(/<meta\s+name=["']twitter:image["']\s+content=["'](.*?)["']/i) ||
    html.match(/<video[^>]*poster=["']([^"']+)["']/i);

  // 4b. Check <video src="...">
  const vSrcMatch = html.match(/<video[^>]*src=["']([^"']+)["']/i);
  if (vSrcMatch && !vSrcMatch[1].startsWith('blob:') && !vSrcMatch[1].startsWith('data:')) {
    sources.push({ url: new URL(vSrcMatch[1], baseUrl).toString(), quality: 'Original', format: 'mp4' });
  }

  // 4c. Check <source src="..." ...>
  const sourceMatches = html.matchAll(/<source[^>]*src=["']([^"']+)["'][^>]*>/gi);
  for (const sm of sourceMatches) {
    const tag = sm[0];
    const src = sm[1];
    if (src.startsWith('blob:') || src.startsWith('data:')) continue;
    const qMatch = tag.match(/data-quality=["']([^"']+)["']/i) || tag.match(/quality=["']([^"']+)["']/i);
    const typeMatch = tag.match(/type=["']([^"']+)["']/i);
    const isM3u8 = src.includes('.m3u8') || (typeMatch && typeMatch[1].includes('mpegurl'));
    sources.push({
      url: new URL(src, baseUrl).toString(),
      quality: qMatch ? qMatch[1] : (isM3u8 ? 'HLS' : 'MP4'),
      format: isM3u8 ? 'm3u8' : 'mp4',
    });
  }

  // 4d. Check OpenGraph Video
  const ogVid =
    html.match(/<meta\s+property=["']og:video(?::url)?["']\s+content=["'](.*?)["']/i) ||
    html.match(/<meta\s+name=["']twitter:player:stream["']\s+content=["'](.*?)["']/i);
  if (ogVid && !sources.some(s => s.url === ogVid[1])) {
    sources.push({ url: new URL(ogVid[1], baseUrl).toString(), quality: 'Original', format: 'mp4' });
  }

  // 4e. Fallback: Search any progressive MP4 or HLS URLs in script data
  if (sources.length === 0) {
    const mp4Matches = html.matchAll(/https?:\/\/[^\s"'<>]+\.mp4(?:\?[^\s"'<>]*)?/gi);
    for (const m of mp4Matches) {
      const u = m[0];
      if (!u.includes('preview') && !u.includes('trailer') && !sources.some(s => s.url === u)) {
        sources.push({ url: u, quality: 'Original', format: 'mp4' });
      }
    }
    const m3u8Matches = html.matchAll(/https?:\/\/[^\s"'<>]+\.m3u8(?:\?[^\s"'<>]*)?/gi);
    for (const m of m3u8Matches) {
      const u = m[0];
      if (!sources.some(s => s.url === u)) {
        sources.push({ url: u, quality: 'HLS', format: 'm3u8' });
      }
    }
  }

  if (sources.length === 0) return null;

  return {
    title: (jwTitle || (titleMatch ? titleMatch[1] : 'Web Video')).trim(),
    thumbnail: jwThumb ? new URL(jwThumb, baseUrl).toString() : thumbMatch ? new URL(thumbMatch[1], baseUrl).toString() : '',
    sources,
  };
}

// Standard Variant Builder (Original, HD, SD)
async function buildStandardResult({ title, author, duration, thumbnail, platform, sourceUrl, sources }) {
  const cleanTitle = (title || 'Media Video').replace(/[/\\?%*:|"<>]/g, '').trim();
  const variants = [];

  // Find highest resolution / master stream
  let originalSource = sources.find(s => s.quality === 'Original' || s.quality === '4k' || s.quality === '1080p') || sources[0];
  let hdSource = sources.find(s => s.quality === '1080p' || s.quality === '720p' || s.quality === 'HD') || originalSource;
  let sdSource = sources.find(s => s.quality === '480p' || s.quality === '360p' || s.quality === 'SD') || sources[sources.length - 1];

  const ext = originalSource.format || 'mp4';
  const effectiveReferer = (sourceUrl.includes('jwplyr.com') || originalSource.url.includes('overfetch.video'))
    ? 'https://jwplyr.com/'
    : sourceUrl;

  // 1. ORIGINAL
  const fnameOriginal = `${cleanTitle} [Original].${ext}`;
  variants.push({
    id: 'original',
    quality: 'ORIGINAL',
    displayTag: 'ORIGINAL',
    label: originalSource.label || `Original Quality (${ext.toUpperCase()} • Source Master)`,
    format: ext,
    type: ext === 'm3u8' ? 'HLS' : 'DIRECT',
    url: originalSource.url,
    downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(originalSource.url)}&filename=${encodeURIComponent(fnameOriginal)}&referer=${encodeURIComponent(effectiveReferer)}`,
    streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(originalSource.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
    filename: fnameOriginal,
  });

  // 2. HD
  const fnameHd = `${cleanTitle} [HD].${hdSource.format || 'mp4'}`;
  variants.push({
    id: '1080p',
    quality: '1080p',
    displayTag: 'HD 1080P',
    label: hdSource.label || `MP4 1080p (High Definition)`,
    format: hdSource.format || 'mp4',
    type: (hdSource.format || 'mp4') === 'm3u8' ? 'HLS' : 'DIRECT',
    url: hdSource.url,
    downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(hdSource.url)}&filename=${encodeURIComponent(fnameHd)}&referer=${encodeURIComponent(effectiveReferer)}`,
    streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(hdSource.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
    filename: fnameHd,
  });

  // 3. SD
  const fnameSd = `${cleanTitle} [SD].${sdSource.format || 'mp4'}`;
  variants.push({
    id: '480p',
    quality: '480p',
    displayTag: 'SD 480P',
    label: sdSource.label || `MP4 480p (Standard Definition)`,
    format: sdSource.format || 'mp4',
    type: (sdSource.format || 'mp4') === 'm3u8' ? 'HLS' : 'DIRECT',
    url: sdSource.url,
    downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(sdSource.url)}&filename=${encodeURIComponent(fnameSd)}&referer=${encodeURIComponent(effectiveReferer)}`,
    streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(sdSource.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
    filename: fnameSd,
  });

  // Pre-fetch Content-Length for direct streams
  const clCache = new Map();
  for (const v of variants) {
    if (v.format === 'mp4' && !v.size) {
      try {
        if (clCache.has(v.url)) {
          const cl = clCache.get(v.url);
          v.contentLength = cl;
          v.size = formatSize(cl);
          continue;
        }
        const headRes = await fetch(v.url, {
          method: 'HEAD',
          headers: { 'User-Agent': USER_AGENT, Referer: sourceUrl },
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
  }

  const proxiedThumb = thumbnail ? `/api/v1/fetch/thumb?url=${encodeURIComponent(thumbnail)}&referer=${encodeURIComponent(sourceUrl)}` : '';
  const previewUrl = variants.length > 0 ? variants[0].streamUrl : '';

  return {
    status: 'success',
    data: {
      title: cleanTitle,
      author: author || new URL(sourceUrl).hostname.replace(/^www\./, ''),
      duration: duration || '',
      thumbnail,
      proxiedThumb,
      previewUrl,
      platform,
      sourceUrl,
      variants,
    },
  };
}

// Master Dispatcher: Universal Fetch Analyzer
async function analyzeUniversalFetch(targetUrl, options = {}) {
  if (!isSafeUrl(targetUrl)) {
    const err = new Error('Please enter a valid, safe public HTTP or HTTPS webpage URL.');
    err.code = 'INVALID_URL';
    err.status = 400;
    throw err;
  }

  // 1. Peachr.tv dedicated adapter
  if (isPeachrUrl(targetUrl)) {
    return await analyzePeachr(targetUrl);
  }

  // 2. jwplyr.com dedicated adapter
  if (isJwplyrUrl(targetUrl)) {
    return await analyzeJwplyr(targetUrl);
  }

  // 3. Fetch HTML from target website
  logFetch('info', 'Executing universal HTML media discovery', { url: targetUrl });
  let pageRes = null;
  try {
    pageRes = await fetch(targetUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Referer: targetUrl,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
    });
  } catch (netErr) {
    const err = new Error(`Cannot connect to target website: ${netErr.message}`);
    err.code = 'NETWORK_ERROR';
    err.status = 502;
    throw err;
  }

  if (pageRes.status === 401 || pageRes.status === 403) {
    const err = new Error('This website requires login or is restricted by access controls.');
    err.code = 'ACCESS_RESTRICTED';
    err.status = 403;
    throw err;
  }

  const html = await pageRes.text();
  const finalUrl = pageRes.url || targetUrl;

  // Check login redirects
  if (finalUrl.includes('/login') || finalUrl.includes('/signin') || finalUrl.includes('/auth')) {
    const err = new Error('Target website redirected to a login page. Content requires authentication.');
    err.code = 'LOGIN_REQUIRED';
    err.status = 401;
    throw err;
  }

  // 4. Try specific parsers
  let parsed = null;
  let detectedPlatform = 'universal';

  if (isPornhubUrl(finalUrl)) {
    parsed = parsePornhubMedia(html, finalUrl);
    if (parsed) detectedPlatform = 'pornhub';
  } else if (isSpankbangUrl(finalUrl)) {
    parsed = parseSpankbangMedia(html, finalUrl);
    if (parsed) detectedPlatform = 'spankbang';
  }

  // 5. Try universal HTML5 / JW Player / OpenGraph parser
  if (!parsed) {
    parsed = parseUniversalHtml(html, finalUrl);
    if (parsed) detectedPlatform = 'html5';
  }

  // 6. Check embedded <iframe> if no direct media on main page
  if (!parsed) {
    const iframeMatches = Array.from(html.matchAll(/<iframe[^>]*src=["']([^"']+)["']/gi), m => m[1]);
    for (const iframeSrc of iframeMatches) {
      try {
        const fullIframeUrl = new URL(iframeSrc, finalUrl).toString();
        if (isSafeUrl(fullIframeUrl)) {
          if (isJwplyrUrl(fullIframeUrl)) {
            return await analyzeJwplyr(fullIframeUrl);
          }
          const subRes = await fetch(fullIframeUrl, {
            headers: { 'User-Agent': USER_AGENT, Referer: finalUrl },
          });
          if (subRes.ok) {
            const subHtml = await subRes.text();
            parsed = parseUniversalHtml(subHtml, fullIframeUrl);
            if (parsed) {
              detectedPlatform = 'embed';
              break;
            }
          }
        }
      } catch (_) {}
    }
  }

  if (!parsed || !parsed.sources || parsed.sources.length === 0) {
    const err = new Error(
      'Passive media detection did not find playable HTML5, HLS, or JW Player video streams on this page.'
    );
    err.code = 'NO_MEDIA_FOUND';
    err.status = 404;
    throw err;
  }

  return await buildStandardResult({
    title: parsed.title,
    author: new URL(finalUrl).hostname.replace(/^www\./, ''),
    duration: '',
    thumbnail: parsed.thumbnail,
    platform: detectedPlatform,
    sourceUrl: finalUrl,
    sources: parsed.sources,
  });
}

module.exports = {
  analyzeUniversalFetch,
  isPeachrUrl,
  isJwplyrUrl,
  isSpankbangUrl,
  isPornhubUrl,
  isSafeUrl,
  parseJwPlayerHtml: parseUniversalHtml,
  parsePornhubHtml: parsePornhubMedia,
  parseSpankbangHtml: parseSpankbangMedia,
  parseHtml5Video: parseUniversalHtml,
};
