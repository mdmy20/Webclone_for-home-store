'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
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

function isFilecosterUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'filecoster.com' || h.endsWith('.filecoster.com');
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

function isSlicedriveUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h.includes('slicedrive.my.id');
  } catch (_) {
    return false;
  }
}

function isUscinemaUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h.includes('uscinema.space');
  } catch (_) {
    return false;
  }
}

function isTeraboxUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return (
      h.includes('terabox') ||
      h.includes('1024tera') ||
      h.includes('4funbox') ||
      h.includes('mirrobox') ||
      h.includes('momerybox') ||
      h.includes('tibibox') ||
      h.includes('terafileshare')
    );
  } catch (_) {
    return false;
  }
}

function extractTeraboxSurl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.searchParams.has('surl')) return u.searchParams.get('surl');
    const path = u.pathname.replace(/\/+$/, '');
    const m = path.match(/\/s\/(?:1)?([a-zA-Z0-9_-]+)/);
    if (m) return m[1];
    return path.split('/').filter(Boolean).pop() || '';
  } catch (_) {
    return '';
  }
}

function isMegaUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'mega.nz' || h.endsWith('.mega.nz') || h === 'mega.io' || h.endsWith('.mega.io') || h.includes('mega.co.nz');
  } catch (_) {
    return false;
  }
}

function isDirectMediaContentType(ct) {
  if (!ct) return false;
  const c = ct.toLowerCase();
  return (
    c.startsWith('video/') ||
    c.startsWith('audio/') ||
    c.includes('application/vnd.apple.mpegurl') ||
    c.includes('application/x-mpegurl') ||
    c.includes('application/dash+xml')
  );
}

function megaBase64UrlDecode(str) {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  return Buffer.from(b64, 'base64');
}

function bufferToA32(buf) {
  const paddedLen = Math.ceil(buf.length / 4) * 4;
  const paddedBuf = Buffer.alloc(paddedLen);
  buf.copy(paddedBuf);
  const a32 = [];
  for (let i = 0; i < paddedBuf.length; i += 4) {
    a32.push(paddedBuf.readUInt32BE(i));
  }
  return a32;
}

function a32ToBuffer(a32) {
  const buf = Buffer.alloc(a32.length * 4);
  for (let i = 0; i < a32.length; i++) {
    buf.writeUInt32BE(a32[i], i * 4);
  }
  return buf;
}

function decryptMegaAttributes(atEncryptedB64, fileKeyB64) {
  try {
    const rawKeyBuf = megaBase64UrlDecode(fileKeyB64);
    const keyInts = bufferToA32(rawKeyBuf);
    const k = [
      keyInts[0] ^ keyInts[4],
      keyInts[1] ^ keyInts[5],
      keyInts[2] ^ keyInts[6],
      keyInts[3] ^ keyInts[7],
    ];
    const aesKeyBuffer = a32ToBuffer(k);
    const encryptedData = megaBase64UrlDecode(atEncryptedB64);
    const iv = Buffer.alloc(16, 0);

    const decipher = crypto.createDecipheriv('aes-128-cbc', aesKeyBuffer, iv);
    decipher.setAutoPadding(false);
    let decrypted = Buffer.concat([decipher.update(encryptedData), decipher.final()]);
    const cleanStr = decrypted.toString('utf8').replace(/\0+$/, '');
    if (cleanStr.startsWith('MEGA')) {
      return JSON.parse(cleanStr.substring(4));
    }
  } catch (_) {}
  return null;
}

function formatSize(bytes) {
  if (!bytes || Number.isNaN(bytes) || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// 1. Adapter: jwplyr.com / filecoster.com
async function analyzeJwplyr(url) {
  const isFilecoster = isFilecosterUrl(url);
  logFetch('info', isFilecoster ? 'Executing filecoster adapter' : 'Executing jwplyr adapter', { url });
  let pageRes = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Referer: 'https://twitter.com/',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
  if (!pageRes.ok) {
    pageRes = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Referer: url,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
  }
  if (!pageRes.ok) throw new Error(`${isFilecoster ? 'filecoster' : 'jwplyr'} returned HTTP ${pageRes.status}`);

  const html = await pageRes.text();
  const rawTitle = (html.match(/<title>(.*?)<\/title>/i) || [])[1] || (isFilecoster ? 'Filecoster Video' : 'JW Player Video');
  const cleanTitle = rawTitle.replace(/\s*-\s*DoodStream/i, '').replace(/Citra ukhty viral \d+/i, m => m).trim();

  // Find SRC
  const srcMatch = html.match(/var\s+SRC\s*=\s*['"]([^'"]+)['"]/);
  if (!srcMatch) throw new Error('JW Player iframe configuration not found in page');

  const iframeUrl = new URL(srcMatch[1], url).toString();
  let thumbnail = '';
  let streamPageUrl = '';
  let streamHtml = '';
  let lastStatus = 0;

  try {
    const iframeRes = await fetch(iframeUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Referer: url,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (iframeRes.ok) {
      const iframeHtml = await iframeRes.text();
      const thumbMatch =
        iframeHtml.match(/poster=["']([^"']+)["']/) ||
        iframeHtml.match(/src=["'](https?:\/\/[^"']+\.(?:jpg|png|webp))["']/i);
      if (thumbMatch) thumbnail = thumbMatch[1];

      const playerPathMatch =
        iframeHtml.match(/playerPath\s*=\s*["']([^"']+)["']/) ||
        iframeHtml.match(/<link\s+rel=["']prefetch["']\s+href=["']([^"']+)["']/i);
      if (playerPathMatch) {
        streamPageUrl = playerPathMatch[1].replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
      }
    }
  } catch (_) {}

  if (streamPageUrl) {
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
        'Referer': isFilecoster ? 'https://filecoster.com/' : 'https://jwplyr.com/',
        'Accept': '*/*',
      },
    ];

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
  }

  let videoUrl = '';
  if (streamHtml) {
    const sourceMatch =
      streamHtml.match(/<source\s+[^>]*src=["']([^"']+)["']/i) ||
      streamHtml.match(/<video[^>]*src=["']([^"']+)["']/i) ||
      streamHtml.match(/https?:\/\/[^\s"'<>]+\.mp4[^\s"'<>]*/i) ||
      streamHtml.match(/https?:\/\/[^\s"'<>]*overfetch\.video[^\s"'<>]*/i);
    if (sourceMatch) {
      videoUrl = (sourceMatch[1] || sourceMatch[0]).replace(/&amp;/g, '&');
    }
    if (!thumbnail) {
      const streamThumbMatch = streamHtml.match(/poster=["']([^"']+)["']/i);
      if (streamThumbMatch) thumbnail = streamThumbMatch[1];
    }
  }

  if (!videoUrl) {
    // If blocked or 403, decode JWT payload for stream filename
    let payload = null;
    try {
      const urlObj = new URL(streamPageUrl || iframeUrl);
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
    if (!thumbnail && payload && payload.im) {
      thumbnail = `https://i.${isFilecoster ? 'filecoster.com' : 'jwplyr.com'}/image/${payload.im}`;
    }
  }

  if (!videoUrl) {
    throw new Error(lastStatus === 403 ? `${isFilecoster ? 'filecoster' : 'jwplyr'} stream page returned HTTP 403` : `${isFilecoster ? 'filecoster' : 'jwplyr'} direct MP4 stream URL not found`);
  }

  return buildStandardResult({
    title: cleanTitle,
    author: isFilecoster ? 'FILECOSTER' : 'JWPLYR',
    duration: '',
    thumbnail,
    platform: isFilecoster ? 'filecoster' : 'jwplyr',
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

  // 4a. VIDEO_BASE pattern (e.g. uscinema.space and dynamic streaming clones)
  const baseMatch = html.match(/(?:const|var|let)?\s*VIDEO_BASE\s*=\s*["']([^"']+)["']/i);
  if (baseMatch) {
    try {
      const videoBase = baseMatch[1].replace(/\/+$/, '');
      const pathname = new URL(baseUrl).pathname.replace(/\/+$/, '');
      const filename = pathname.split('/').filter(Boolean).pop() || '';
      if (filename) {
        sources.push({
          url: `${videoBase}/${filename}`,
          quality: 'Original',
          format: filename.split('.').pop() || 'mp4',
        });
      }
    } catch (_) {}
  }

  // 4b. Check JW Player setup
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
          sources.push({ url: new URL(fm[1], baseUrl).toString(), quality: 'Original', format: fm[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
        }
      } else {
        const fileMatch = rawCfg.match(/file\s*:\s*["']([^"']+)["']/i);
        if (fileMatch) {
          sources.push({ url: new URL(fileMatch[1], baseUrl).toString(), quality: 'Original', format: fileMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
        }
      }
    } catch (_) {}
  }

  // 4c. Modern Web Player frameworks: DPlayer, Playerjs, Clappr, Artplayer
  const dplayerMatch = html.match(/new\s+DPlayer\s*\(\s*\{[\s\S]*?url\s*:\s*["']([^"']+)["']/i);
  if (dplayerMatch) {
    sources.push({ url: new URL(dplayerMatch[1], baseUrl).toString(), quality: 'Original', format: dplayerMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }
  const playerjsMatch = html.match(/new\s+Playerjs\s*\(\s*\{[\s\S]*?file\s*:\s*["']([^"']+)["']/i);
  if (playerjsMatch) {
    sources.push({ url: new URL(playerjsMatch[1], baseUrl).toString(), quality: 'Original', format: playerjsMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }
  const clapprMatch = html.match(/new\s+Clappr\.Player\s*\(\s*\{[\s\S]*?source\s*:\s*["']([^"']+)["']/i);
  if (clapprMatch) {
    sources.push({ url: new URL(clapprMatch[1], baseUrl).toString(), quality: 'Original', format: clapprMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }
  const artplayerMatch = html.match(/new\s+Artplayer\s*\(\s*\{[\s\S]*?url\s*:\s*["']([^"']+)["']/i);
  if (artplayerMatch) {
    sources.push({ url: new URL(artplayerMatch[1], baseUrl).toString(), quality: 'Original', format: artplayerMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }

  // 4d. Check <video src="...">
  const vSrcMatch = html.match(/<video[^>]*src=["']([^"']+)["']/i);
  if (vSrcMatch && !vSrcMatch[1].startsWith('blob:') && !vSrcMatch[1].startsWith('data:')) {
    sources.push({ url: new URL(vSrcMatch[1], baseUrl).toString(), quality: 'Original', format: vSrcMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }

  // 4e. Check <source src="..." ...>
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

  // 4f. Check OpenGraph Video
  const ogVid =
    html.match(/<meta\s+property=["']og:video(?::url|:secure_url)?["']\s+content=["'](.*?)["']/i) ||
    html.match(/<meta\s+name=["']twitter:player:stream["']\s+content=["'](.*?)["']/i);
  if (ogVid && !sources.some(s => s.url === ogVid[1])) {
    sources.push({ url: new URL(ogVid[1], baseUrl).toString(), quality: 'Original', format: ogVid[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }

  // 4g. Fallback: Search any progressive MP4 or HLS URLs in script data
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

  // Title extraction with smart fallback
  const titleMatch =
    html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i) ||
    html.match(/<meta\s+name=["']twitter:title["']\s+content=["'](.*?)["']/i) ||
    html.match(/<title>(.*?)<\/title>/i);

  const thumbMatch =
    html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i) ||
    html.match(/<meta\s+name=["']twitter:image["']\s+content=["'](.*?)["']/i) ||
    html.match(/<video[^>]*poster=["']([^"']+)["']/i);

  let cleanTitle = (jwTitle || (titleMatch ? titleMatch[1] : '')).trim();
  const genericTitles = ['video', 'video player', 'untitled', 'html5 video', 'watch video', 'index'];
  if (!cleanTitle || genericTitles.includes(cleanTitle.toLowerCase())) {
    try {
      const uObj = new URL(baseUrl);
      const lastSeg = (uObj.hash || uObj.pathname).split('/').filter(Boolean).pop() || '';
      const stripped = lastSeg.replace(/^#\/?/, '').replace(/\.[a-zA-Z0-9]+$/, '').trim();
      if (stripped) {
        cleanTitle = stripped;
      } else {
        cleanTitle = `${uObj.hostname.replace(/^www\./, '')} Media`;
      }
    } catch (_) {
      cleanTitle = 'Web Video';
    }
  }

  return {
    title: cleanTitle,
    thumbnail: jwThumb ? new URL(jwThumb, baseUrl).toString() : thumbMatch ? new URL(thumbMatch[1], baseUrl).toString() : '',
    sources,
  };
}

// Standard Variant Builder (Original, HD, SD, or Custom Variants)
async function buildStandardResult({ title, author, duration, thumbnail, platform, sourceUrl, sources, referer, customVariants }) {
  const cleanTitle = (title || 'Media Video').replace(/[/\\?%*:|"<>]/g, '').trim();
  const variants = [];

  let originalSource = sources.find(s => s.quality === 'Original' || s.quality === '4k' || s.quality === '2160p' || s.quality === '1080p') || sources[0];
  const ext = (originalSource && originalSource.format) || 'mp4';
  const effectiveReferer = referer || (sourceUrl.includes('filecoster.com')
    ? 'https://filecoster.com/'
    : (sourceUrl.includes('jwplyr.com') || (originalSource && originalSource.url && originalSource.url.includes('overfetch.video')))
    ? 'https://jwplyr.com/'
    : sourceUrl.includes('eporner.com')
    ? sourceUrl
    : sourceUrl);

  if (customVariants) {
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      const sExt = s.format || 'mp4';
      const fname = s.filename || `${cleanTitle} [${s.quality || `item_${i + 1}`}].${sExt}`;
      variants.push({
        id: s.id || `item_${i + 1}`,
        quality: s.quality || `Item #${i + 1}`,
        displayTag: s.displayTag || s.quality || 'MEDIA',
        label: s.label || s.quality || `Media Item #${i + 1}`,
        format: sExt,
        type: sExt === 'm3u8' ? 'HLS' : 'DIRECT',
        url: s.url,
        ...(s.size ? { size: s.size } : {}),
        ...(s.contentLength ? { contentLength: s.contentLength } : {}),
        ...(s.width ? { width: s.width } : {}),
        ...(s.height ? { height: s.height } : {}),
        downloadUrl: s.downloadUrl || `/api/v1/fetch/download?url=${encodeURIComponent(s.url)}&filename=${encodeURIComponent(fname)}&referer=${encodeURIComponent(effectiveReferer)}`,
        streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(s.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
        filename: fname,
      });
    }
  } else {
    let hdSource = sources.find(s => s.quality === '1080p' || s.quality === '720p' || s.quality === 'HD') || originalSource;
    let sdSource = sources.find(s => s.quality === '480p' || s.quality === '360p' || s.quality === 'SD') || sources[sources.length - 1];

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
  }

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

async function analyzeSlicedrive(rawUrl) {
  const u = new URL(rawUrl);
  const hash = decodeURIComponent((u.hash || '').replace(/^#\/?/, ''));
  const videoId = hash || u.pathname.replace(/^\/+/, '') || 'J172Hi.mp4';
  const manifestUrl = new URL('videos.json', rawUrl).toString();

  const mRes = await fetch(manifestUrl, {
    headers: { 'User-Agent': USER_AGENT, Referer: rawUrl },
    signal: AbortSignal.timeout(8000),
  });
  if (!mRes.ok) throw new Error(`Slicedrive manifest returned HTTP ${mRes.status}`);

  const mData = await mRes.json();
  const list = mData.videos || [];
  const item =
    list.find(v => v.id === videoId) ||
    list.find(v => v.id && v.id.includes(videoId.split('.')[0])) ||
    list[0];

  if (!item || !item.cdn) {
    const err = new Error(`Video ID ${videoId} not found in SliceDrive manifest.`);
    err.code = 'NO_MEDIA_FOUND';
    err.status = 404;
    throw err;
  }

  const fname = item.id || videoId;
  const cleanTitle = fname.replace(/\.[^.]+$/, '');

  return await buildStandardResult({
    title: cleanTitle,
    author: 'SliceDrive',
    duration: '',
    thumbnail: '',
    platform: 'slicedrive',
    sourceUrl: rawUrl,
    sources: [
      { url: item.cdn, quality: 'Original', format: 'mp4' },
      { url: item.cdn, quality: '1080p', format: 'mp4' },
      { url: item.cdn, quality: '480p', format: 'mp4' },
    ],
  });
}

async function analyzeUscinema(rawUrl) {
  const u = new URL(rawUrl);
  const pathname = u.pathname.replace(/\/+$/, '');
  const filename = pathname.split('/').filter(Boolean).pop() || '';
  if (!filename) {
    const err = new Error('USCinema URL missing video filename path.');
    err.code = 'INVALID_URL';
    err.status = 400;
    throw err;
  }

  const directVideoUrl = `https://cdn.slicedrive.com/${filename}`;
  const cleanTitle = filename.replace(/\.[^.]+$/, '');

  return await buildStandardResult({
    title: cleanTitle,
    author: 'USCinema',
    duration: '',
    thumbnail: '',
    platform: 'uscinema',
    sourceUrl: rawUrl,
    sources: [
      { url: directVideoUrl, quality: 'Original', format: 'mp4' },
      { url: directVideoUrl, quality: '1080p', format: 'mp4' },
      { url: directVideoUrl, quality: '480p', format: 'mp4' },
    ],
  });
}

async function analyzeTerabox(rawUrl) {
  const surl = extractTeraboxSurl(rawUrl);
  if (!surl) {
    const err = new Error('Invalid TeraBox link. Could not extract share identifier.');
    err.code = 'INVALID_URL';
    err.status = 400;
    throw err;
  }

  // 1. Try public resolver APIs
  const gateways = [
    `https://terabox-dl.qtcloud.workers.dev/api/get-info?shorturl=${encodeURIComponent(surl)}`,
    `https://terabox-api.grayhat.in/api/v1/download?url=${encodeURIComponent(rawUrl)}`,
  ];
  for (const gw of gateways) {
    try {
      const gRes = await fetch(gw, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });
      if (gRes.ok) {
        const gData = await gRes.json();
        const file = gData.list?.[0] || gData.files?.[0] || gData.data?.[0] || gData.data;
        if (file && (file.dlink || file.download_url || file.direct_link)) {
          const directUrl = file.dlink || file.download_url || file.direct_link;
          const fileName = file.server_filename || file.file_name || file.name || `terabox_${surl}.mp4`;
          const thumb = file.thumbs?.url3 || file.thumbs?.url2 || file.thumb || '';
          return await buildStandardResult({
            title: fileName.replace(/\.[^.]+$/, ''),
            author: 'TeraBox',
            duration: file.duration ? String(file.duration) : '',
            thumbnail: thumb,
            platform: 'terabox',
            sourceUrl: rawUrl,
            sources: [
              { url: directUrl, quality: 'Original', label: `Original Master (${formatSize(file.size) || 'Direct'})`, format: fileName.split('.').pop() || 'mp4' },
              { url: directUrl, quality: '1080p', label: '1080p (High Definition)', format: 'mp4' },
              { url: directUrl, quality: '480p', label: '480p (Standard Definition)', format: 'mp4' },
            ],
          });
        }
      }
    } catch (_) {}
  }

  // 2. Direct TeraBox web SSR fetch
  try {
    const cleanSurl = surl.replace(/^1/, '');
    const shareUrl = `https://www.terabox.com/sharing/link?surl=${encodeURIComponent(cleanSurl)}`;
    const sRes = await fetch(shareUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (sRes.ok) {
      const html = await sRes.text();
      const stateMatch = html.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});/);
      if (stateMatch) {
        const state = JSON.parse(stateMatch[1]);
        const share = state.pinia?.share || state.share;
        const fileList = share?.shareFiles || [];
        const file = fileList[0] || share?.currentFile;
        if (file && (file.dlink || file.direct_link)) {
          const directUrl = file.dlink || file.direct_link;
          const fileName = file.server_filename || `terabox_${surl}.mp4`;
          return await buildStandardResult({
            title: fileName.replace(/\.[^.]+$/, ''),
            author: 'TeraBox',
            thumbnail: file.thumbs?.url3 || file.thumbs?.url2 || '',
            platform: 'terabox',
            sourceUrl: rawUrl,
            sources: [
              { url: directUrl, quality: 'Original', format: fileName.split('.').pop() || 'mp4' },
              { url: directUrl, quality: '1080p', format: 'mp4' },
              { url: directUrl, quality: '480p', format: 'mp4' },
            ],
          });
        }
      }
    }
  } catch (_) {}

  const err = new Error('Could not retrieve direct media download link for this TeraBox file. Link may be expired or private.');
  err.code = 'NO_MEDIA_FOUND';
  err.status = 404;
  throw err;
}

async function analyzeMega(rawUrl) {
  let fileId = '';
  let fileKey = '';
  if (rawUrl.includes('/file/')) {
    const parts = rawUrl.split('/file/')[1].split('#');
    fileId = parts[0];
    fileKey = parts[1] || '';
  } else if (rawUrl.includes('/#!')) {
    const parts = rawUrl.split('/#!')[1].split('!');
    fileId = parts[0];
    fileKey = parts[1] || '';
  }

  if (!fileId) {
    const err = new Error('Invalid MEGA URL. Could not find file identifier.');
    err.code = 'INVALID_MEGA_URL';
    err.status = 400;
    throw err;
  }

  const megaRes = await fetch('https://g.api.mega.co.nz/cs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ a: 'g', g: 1, p: fileId }]),
    signal: AbortSignal.timeout(10000),
  });
  if (!megaRes.ok) {
    const err = new Error(`MEGA API error ${megaRes.status}`);
    err.code = 'MEGA_ERROR';
    err.status = 502;
    throw err;
  }

  const data = await megaRes.json();
  const fileData = Array.isArray(data) ? data[0] : data;

  if (typeof fileData === 'number') {
    if (fileData === -2) {
      const err = new Error('MEGA file not found or has been removed.');
      err.code = 'MEDIA_NOT_FOUND';
      err.status = 404;
      throw err;
    }
    if (fileData === -9) {
      const err = new Error('MEGA file access denied or requires a valid decryption key.');
      err.code = 'ACCESS_RESTRICTED';
      err.status = 403;
      throw err;
    }
    const err = new Error(`MEGA API returned error code ${fileData}.`);
    err.code = 'MEGA_ERROR';
    err.status = 400;
    throw err;
  }

  let fileName = `mega_${fileId}.mp4`;
  if (fileData.at && fileKey) {
    const attr = decryptMegaAttributes(fileData.at, fileKey);
    if (attr && attr.n) fileName = attr.n;
  }

  const downloadUrl = fileData.g;
  if (!downloadUrl) {
    const err = new Error('No direct stream URL returned by MEGA.');
    err.code = 'NO_MEDIA_FOUND';
    err.status = 404;
    throw err;
  }

  const ext = fileName.includes('.') ? fileName.split('.').pop() : 'mp4';
  const cleanTitle = fileName.replace(/\.[^.]+$/, '');

  return await buildStandardResult({
    title: cleanTitle,
    author: 'MEGA',
    duration: '',
    thumbnail: '',
    platform: 'mega',
    sourceUrl: rawUrl,
    sources: [
      { url: downloadUrl, quality: 'Original', label: `Original Master (${formatSize(fileData.s) || 'Direct'})`, format: ext },
      { url: downloadUrl, quality: '1080p', label: '1080p (High Definition)', format: ext },
      { url: downloadUrl, quality: '480p', label: '480p (Standard Definition)', format: ext },
    ],
  });
}


function isPimpbunnyUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'pimpbunny.com' || h.endsWith('.pimpbunny.com');
  } catch (_) {
    return false;
  }
}

async function analyzePimpbunny(rawUrl) {
  logFetch('info', 'Executing PimpBunny video extraction', { url: rawUrl });
  let pageRes = null;
  try {
    pageRes = await fetch(rawUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Referer': 'https://pimpbunny.com/',
      },
      redirect: 'follow',
    });
  } catch (netErr) {
    const err = new Error(`Cannot connect to PimpBunny: ${netErr.message}`);
    err.code = 'NETWORK_ERROR';
    err.status = 502;
    throw err;
  }

  if (!pageRes.ok) {
    const err = new Error(`PimpBunny returned HTTP ${pageRes.status}`);
    err.code = 'PROVIDER_ERROR';
    err.status = pageRes.status;
    throw err;
  }

  const html = await pageRes.text();
  const finalUrl = pageRes.url || rawUrl;

  let title = '';
  const titleMatch = html.match(/<title>(.*?)<\/title>/i);
  if (titleMatch) title = titleMatch[1].replace(/\s*\|\s*PimpBunny\s*$/i, '').trim();

  let duration = '';
  let poster = '';
  let mainContentUrl = '';

  const jsonLdMatch = html.match(/<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/i);
  if (jsonLdMatch) {
    try {
      const ld = JSON.parse(jsonLdMatch[1]);
      if (ld['@type'] === 'VideoObject' || ld.name) {
        if (!title && ld.name) title = ld.name.trim();
        if (ld.thumbnailUrl) poster = ld.thumbnailUrl;
        if (ld.contentUrl) mainContentUrl = ld.contentUrl;
        if (ld.duration) {
          const dm = ld.duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
          if (dm) {
            const h = dm[1] ? Number(dm[1]) : 0;
            const m = dm[2] ? Number(dm[2]) : 0;
            const s = dm[3] ? String(dm[3]).padStart(2, '0') : '00';
            duration = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
          }
        }
      }
    } catch (_) {}
  }

  if (!poster) {
    const ogImg = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);
    if (ogImg) poster = ogImg[1];
  }

  if (!title) {
    const ogTitle = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i);
    if (ogTitle) title = ogTitle[1].replace(/\s*\|\s*PimpBunny\s*$/i, '').trim();
  }
  if (!title) title = 'PimpBunny Video';

  const streamUrls = new Set();
  if (mainContentUrl) streamUrls.add(mainContentUrl);

  const urlMatches = html.matchAll(/https?:\/\/[^"'\s<>]+\.(?:mp4|m3u8)[^"'\s<>]*/gi);
  for (const um of urlMatches) {
    const s = um[0];
    if (s.includes('preview') || s.includes('ad') || s.includes('banner')) continue;
    if (s.includes('/get_file/')) {
      streamUrls.add(s);
    }
  }

  const sorted = Array.from(streamUrls).sort((a, b) => {
    const rank = u => {
      if (u.includes('1440p')) return 5;
      if (u.includes('1080p')) return 4;
      if (u.includes('720p')) return 3;
      if (u.includes('480p')) return 2;
      if (u.includes('360p')) return 1;
      return 0;
    };
    return rank(b) - rank(a);
  });

  const sources = [];
  for (const su of sorted) {
    let q = 'Original';
    let label = 'MP4';
    if (su.includes('1440p')) { q = '1440p'; label = '1440p QHD'; }
    else if (su.includes('1080p')) { q = '1080p'; label = '1080p FHD'; }
    else if (su.includes('720p')) { q = '720p'; label = '720p HD'; }
    else if (su.includes('480p')) { q = '480p'; label = '480p SD'; }
    else if (su.includes('360p')) { q = '360p'; label = '360p SD'; }

    sources.push({
      url: su,
      quality: q,
      label,
      format: su.includes('.m3u8') ? 'm3u8' : 'mp4',
    });
  }

  if (sources.length === 0) {
    const err = new Error('Could not locate downloadable video streams for this PimpBunny page.');
    err.code = 'NO_STREAMS_FOUND';
    err.status = 404;
    throw err;
  }

  return buildStandardFetchResult({
    title,
    author: 'PimpBunny',
    duration,
    thumbnail: poster,
    platform: 'pimpbunny',
    sourceUrl: finalUrl,
    sources,
    referer: 'https://pimpbunny.com/',
  });
}

const EPORNER_QUALITY_META = {
  '2160p': { rank: 2160, width: 3840, height: 2160, displayTag: '4K 2160P', label: 'MP4 2160p 4K (Ultra HD)' },
  '1440p': { rank: 1440, width: 2560, height: 1440, displayTag: '2K 1440P', label: 'MP4 1440p 2K (Quad HD)' },
  '1080p': { rank: 1080, width: 1920, height: 1080, displayTag: 'HD 1080P', label: 'MP4 1080p (Full HD)' },
  '720p':  { rank: 720,  width: 1280, height: 720,  displayTag: 'HD 720P',  label: 'MP4 720p (High Definition)' },
  '480p':  { rank: 480,  width: 854,  height: 480,  displayTag: 'SD 480P',  label: 'MP4 480p (Standard Definition)' },
  '360p':  { rank: 360,  width: 640,  height: 360,  displayTag: 'SD 360P',  label: 'MP4 360p (Medium Quality)' },
  '240p':  { rank: 240,  width: 426,  height: 240,  displayTag: 'SD 240P',  label: 'MP4 240p (Low Data)' },
};

function isEpornerUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'eporner.com' || h.endsWith('.eporner.com');
  } catch (_) {
    return false;
  }
}

function extractEpornerVideoId(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const m =
      u.pathname.match(/\/video-([a-zA-Z0-9]+)/i) ||
      u.pathname.match(/\/(?:hd-porn|embed|dload)\/([a-zA-Z0-9]+)/i);
    return m ? m[1] : '';
  } catch (_) {
    return '';
  }
}

function computeEpornerHash(hexHash) {
  if (!hexHash || hexHash.length < 32) return '';
  let b36 = '';
  for (let i = 0; i < 32; i += 8) {
    const chunk = parseInt(hexHash.substring(i, i + 8), 16);
    if (Number.isNaN(chunk)) return '';
    b36 += chunk.toString(36);
  }
  return b36;
}

async function resolveFreshEpornerCdnUrl(mediaUrl, refererUrl = '') {
  try {
    const vid = extractEpornerVideoId(refererUrl) || extractEpornerVideoId(mediaUrl);
    if (!vid) return '';
    const qMatch = String(mediaUrl || '').match(/-(\d+p)(?:-av1)?\.mp4/i);
    const targetQuality = qMatch ? qMatch[1].toLowerCase() : '';

    const embedUrl = `https://www.eporner.com/embed/${vid}/`;
    const res = await fetch(embedUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        'Referer': 'https://www.eporner.com/',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (res.ok) {
      const html = await res.text();
      const hashM =
        html.match(/EP\.video\.player\.hash\s*=\s*['"]([a-f0-9]{32})['"]/i) ||
        html.match(/hash\s*[:=]\s*['"]([a-f0-9]{32})['"]/i);
      if (hashM) {
        const b36 = computeEpornerHash(hashM[1]);
        if (b36) {
          const xhrUrl = `https://www.eporner.com/xhr/video/${vid}?hash=${b36}&domain=www.eporner.com&fallback=false&embed=true&supportedFormats=dash,mp4`;
          const xRes = await fetch(xhrUrl, {
            headers: {
              'User-Agent': USER_AGENT,
              'Referer': embedUrl,
              'X-Requested-With': 'XMLHttpRequest',
            },
          });
          if (xRes.ok) {
            const xData = await xRes.json();
            const mp4Map = (xData && xData.sources && xData.sources.mp4) || {};
            let bestSrc = '';
            let bestRank = -1;
            for (const [k, val] of Object.entries(mp4Map)) {
              if (!val || !val.src) continue;
              const qStr = (val.labelShort || k).match(/\d+p/i);
              const q = qStr ? qStr[0].toLowerCase() : '';
              if (targetQuality && q === targetQuality) {
                return val.src;
              }
              const r = EPORNER_QUALITY_META[q] ? EPORNER_QUALITY_META[q].rank : 0;
              if (r > bestRank) {
                bestRank = r;
                bestSrc = val.src;
              }
            }
            if (bestSrc) return bestSrc;
          }
        }
      }
    }
    return `https://gvideo.eporner.com/${vid}/${vid}.mp4`;
  } catch (_) {
    return '';
  }
}

async function analyzeEporner(rawUrl) {
  logFetch('info', 'Executing Eporner video extraction', { url: rawUrl });

  let vid = extractEpornerVideoId(rawUrl);
  let html = '';
  let finalUrl = rawUrl;
  let lastStatus = 0;

  const fetchHeaders = [
    {
      'User-Agent': USER_AGENT,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': 'https://www.eporner.com/',
    },
    {
      'User-Agent': USER_AGENT,
      'Accept': '*/*',
    },
  ];

  for (const h of fetchHeaders) {
    try {
      const pageRes = await fetch(rawUrl, { headers: h, redirect: 'follow' });
      lastStatus = pageRes.status;
      if (pageRes.ok) {
        html = await pageRes.text();
        finalUrl = pageRes.url || rawUrl;
        if (html && (html.includes('EP.video.player') || html.includes('application/ld+json'))) {
          break;
        }
      }
    } catch (_) {}
  }

  let title = '';
  let author = 'Eporner';
  let duration = '';
  let poster = '';
  let hexHash = '';
  let fallbackContentUrl = '';
  const dloadSizes = {};

  if (html) {
    const vidMatch =
      html.match(/EP\.video\.player\.vid\s*=\s*['"]([^'"]+)['"]/i) ||
      html.match(/vid\s*=\s*['"]([a-zA-Z0-9]+)\//i);
    if (!vid && vidMatch) vid = vidMatch[1];
    if (!vid) vid = extractEpornerVideoId(finalUrl);

    const hashMatch =
      html.match(/EP\.video\.player\.hash\s*=\s*['"]([a-f0-9]{32})['"]/i) ||
      html.match(/hash\s*[:=]\s*['"]([a-f0-9]{32})['"]/i);
    if (hashMatch) hexHash = hashMatch[1];

    const posterMatch = html.match(/EP\.video\.player\.poster\s*=\s*['"]([^'"]+)['"]/i);
    if (posterMatch) poster = posterMatch[1];

    const uploaderMatch = html.match(/<a[^>]+href=["']\/profile\/([^/"']+)\/["'][^>]*>([^<]+)<\/a>/i);
    if (uploaderMatch) author = uploaderMatch[2].trim() || uploaderMatch[1].trim();

    // Extract JSON-LD metadata
    const ldBlocks = html.matchAll(/<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi);
    for (const lb of ldBlocks) {
      try {
        const ld = JSON.parse(lb[1]);
        if (ld['@type'] === 'VideoObject' || ld.contentUrl || ld.duration) {
          if (!title && ld.name) title = String(ld.name).trim();
          if (!poster && ld.thumbnailUrl) {
            poster = Array.isArray(ld.thumbnailUrl) ? ld.thumbnailUrl[0] : ld.thumbnailUrl;
          }
          if (!poster && ld.image) poster = ld.image;
          if (ld.contentUrl) fallbackContentUrl = ld.contentUrl;
          if (!duration && ld.duration) {
            const dm = String(ld.duration).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
            if (dm) {
              const h = dm[1] ? Number(dm[1]) : 0;
              const m = dm[2] ? Number(dm[2]) : 0;
              const s = dm[3] ? String(dm[3]).padStart(2, '0') : '00';
              duration = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
            }
          }
        }
      } catch (_) {}
    }

    if (!title) {
      const ogTitle = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i);
      if (ogTitle) title = ogTitle[1].replace(/\s*-\s*EPORNER.*$/i, '').trim();
    }
    if (!title) {
      const tMatch = html.match(/<title>(.*?)<\/title>/i);
      if (tMatch) title = tMatch[1].replace(/\s*-\s*EPORNER.*$/i, '').trim();
    }
    if (!poster) {
      const ogImg = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);
      if (ogImg) poster = ogImg[1];
    }

    // Parse exact file sizes per quality from #hd-porn-dload
    const dloadRegex = /href=["']\/dload\/[^"']+?-(\d+p)(-av1)?\.mp4["'][^>]*>[^<]*?\(([^)]+)\)/gi;
    for (const dm of html.matchAll(dloadRegex)) {
      const qKey = dm[1].toLowerCase();
      const isAv1 = Boolean(dm[2]);
      const infoParts = dm[3].split(',').map(s => s.trim());
      const sizePart = infoParts.find(p => /\d+(?:\.\d+)?\s*(?:MB|GB|KB)/i.test(p));
      if (sizePart && (!dloadSizes[qKey] || !isAv1)) {
        dloadSizes[qKey] = sizePart;
      }
    }
  }

  // Fallback Method 2: Fetch Embed Page if hash is still missing
  if (vid && !hexHash) {
    try {
      const embedUrl = `https://www.eporner.com/embed/${vid}/`;
      const emRes = await fetch(embedUrl, {
        headers: { 'User-Agent': USER_AGENT, 'Referer': 'https://www.eporner.com/' },
      });
      if (emRes.ok) {
        const emHtml = await emRes.text();
        const hm =
          emHtml.match(/EP\.video\.player\.hash\s*=\s*['"]([a-f0-9]{32})['"]/i) ||
          emHtml.match(/hash\s*[:=]\s*['"]([a-f0-9]{32})['"]/i);
        if (hm) hexHash = hm[1];
        if (!poster) {
          const pm = emHtml.match(/EP\.video\.player\.poster\s*=\s*['"]([^'"]+)['"]/i);
          if (pm) poster = pm[1];
        }
        if (!title) {
          const tm = emHtml.match(/<title>(.*?)<\/title>/i);
          if (tm) title = tm[1].replace(/\s*-\s*EPORNER.*$/i, '').trim();
        }
      }
    } catch (_) {}
  }

  // Method 1 & 2 XHR Video API Resolution (with fallback retry)
  const resolvedQualities = new Map();
  if (vid && hexHash) {
    const b36 = computeEpornerHash(hexHash);
    if (b36) {
      const xhrEndpoints = [
        `https://www.eporner.com/xhr/video/${vid}?hash=${b36}&domain=www.eporner.com&fallback=false&embed=false&supportedFormats=dash,mp4`,
        `https://www.eporner.com/xhr/video/${vid}?hash=${b36}&domain=www.eporner.com&fallback=true&embed=true&supportedFormats=mp4`,
      ];
      for (const xhrUrl of xhrEndpoints) {
        try {
          const xRes = await fetch(xhrUrl, {
            headers: {
              'User-Agent': USER_AGENT,
              'Referer': finalUrl || `https://www.eporner.com/video-${vid}/`,
              'X-Requested-With': 'XMLHttpRequest',
              'Accept': 'application/json, text/javascript, */*; q=0.01',
            },
          });
          if (xRes.ok) {
            const xData = await xRes.json();
            if (!duration && xData && xData.duration) {
              const dSec = Number(xData.duration) || 0;
              if (dSec > 0) {
                const h = Math.floor(dSec / 3600);
                const m = Math.floor((dSec % 3600) / 60);
                const s = String(dSec % 60).padStart(2, '0');
                duration = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
              }
            }
            const mp4Obj = (xData && xData.sources && xData.sources.mp4) || {};
            for (const [k, val] of Object.entries(mp4Obj)) {
              if (!val || !val.src) continue;
              const qMatch = (val.labelShort || k || val.src).match(/(2160p|1440p|1080p|720p|480p|360p|240p)/i);
              const qKey = qMatch ? qMatch[1].toLowerCase() : (val.labelShort || k).trim();
              if (!resolvedQualities.has(qKey)) {
                resolvedQualities.set(qKey, val.src);
              }
            }
            if (resolvedQualities.size > 0) break;
          }
        } catch (_) {}
      }
    }
  }

  // Fallback Method 3: Eporner Public API v2 + gvideo stream
  if (vid && (!title || !poster || resolvedQualities.size === 0)) {
    try {
      const apiRes = await fetch(`https://www.eporner.com/api/v2/video/id/?id=${encodeURIComponent(vid)}&thumbsize=big&format=json`, {
        headers: { 'User-Agent': USER_AGENT, 'Accept': 'application/json' },
      });
      if (apiRes.ok) {
        const apiData = await apiRes.json();
        if (!title && apiData.title) title = String(apiData.title).trim();
        if (!poster && apiData.default_thumb && apiData.default_thumb.src) poster = apiData.default_thumb.src;
        if (!duration && apiData.length_min) duration = String(apiData.length_min).trim();
      }
    } catch (_) {}
  }

  if (resolvedQualities.size === 0) {
    const gvideoCandidate = fallbackContentUrl || (vid ? `https://gvideo.eporner.com/${vid}/${vid}.mp4` : '');
    if (gvideoCandidate) {
      resolvedQualities.set('Original', gvideoCandidate);
    }
  }

  if (resolvedQualities.size === 0) {
    const err = new Error(`Could not locate downloadable video streams for this Eporner URL (HTTP ${lastStatus || 404}).`);
    err.code = 'NO_MEDIA_FOUND';
    err.status = 404;
    throw err;
  }

  if (!title) title = vid ? `Eporner Video ${vid}` : 'Eporner Video';
  const cleanTitle = title.replace(/[/\\?%*:|"<>]/g, '').trim();

  // Sort available resolutions strictly from highest (4K 2160p) to lowest (240p)
  const sortedEntries = Array.from(resolvedQualities.entries()).sort((a, b) => {
    const rankA = EPORNER_QUALITY_META[a[0]] ? EPORNER_QUALITY_META[a[0]].rank : 500;
    const rankB = EPORNER_QUALITY_META[b[0]] ? EPORNER_QUALITY_META[b[0]].rank : 500;
    return rankB - rankA;
  });

  const sources = sortedEntries.map(([qKey, srcUrl], idx) => {
    const meta = EPORNER_QUALITY_META[qKey] || {
      rank: 500,
      width: undefined,
      height: undefined,
      displayTag: qKey.toUpperCase(),
      label: `MP4 ${qKey}`,
    };
    const isTop = idx === 0;
    const tagPrefix = qKey === '2160p' ? '4K 2160p' : qKey === '1440p' ? '2K 1440p' : qKey;
    return {
      id: qKey,
      url: srcUrl,
      quality: qKey,
      displayTag: meta.displayTag,
      label: isTop ? `${meta.label.replace(/\)$/, ' • Highest Quality)')}` : meta.label,
      format: 'mp4',
      width: meta.width,
      height: meta.height,
      size: dloadSizes[qKey] || undefined,
      filename: `${cleanTitle} [${tagPrefix}].mp4`,
    };
  });

  const canonicalReferer = vid ? `https://www.eporner.com/video-${vid}/` : finalUrl;

  return await buildStandardResult({
    title: cleanTitle,
    author,
    duration,
    thumbnail: poster,
    platform: 'eporner',
    sourceUrl: canonicalReferer,
    sources,
    referer: canonicalReferer,
    customVariants: true,
  });
}

// Master Dispatcher: Universal Fetch Analyzer
async function analyzeUniversalFetch(targetUrl, options = {}) {
  if (!isSafeUrl(targetUrl)) {
    const err = new Error('Please enter a valid, safe public HTTP or HTTPS webpage URL.');
    err.code = 'INVALID_URL';
    err.status = 400;
    throw err;
  }

  // 1. Dedicated adapters
  if (isPeachrUrl(targetUrl)) {
    return await analyzePeachr(targetUrl);
  }
  if (isJwplyrUrl(targetUrl) || isFilecosterUrl(targetUrl)) {
    return await analyzeJwplyr(targetUrl);
  }
  if (isSlicedriveUrl(targetUrl)) {
    return await analyzeSlicedrive(targetUrl);
  }
  if (isUscinemaUrl(targetUrl)) {
    return await analyzeUscinema(targetUrl);
  }
  if (isTeraboxUrl(targetUrl)) {
    return await analyzeTerabox(targetUrl);
  }
  if (isMegaUrl(targetUrl)) {
    return await analyzeMega(targetUrl);
  }
  if (isPimpbunnyUrl(targetUrl)) {
    return await analyzePimpbunny(targetUrl);
  }
  if (isEpornerUrl(targetUrl)) {
    return await analyzeEporner(targetUrl);
  }

  // 2. Fetch page / stream
  logFetch('info', 'Executing universal HTML media discovery', { url: targetUrl });
  let pageRes = null;
  try {
    pageRes = await fetch(targetUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Referer: targetUrl,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,video/*,*/*;q=0.8',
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

  const finalUrl = pageRes.url || targetUrl;
  const contentType = (pageRes.headers.get('content-type') || '').toLowerCase();

  // Check direct media stream by Content-Type
  if (isDirectMediaContentType(contentType)) {
    const pathname = new URL(finalUrl).pathname;
    const filename = pathname.split('/').filter(Boolean).pop() || 'media.mp4';
    const ext = filename.includes('.') ? filename.split('.').pop() : (contentType.includes('mpegurl') ? 'm3u8' : 'mp4');
    const cleanTitle = filename.replace(/\.[^.]+$/, '');
    return await buildStandardResult({
      title: cleanTitle,
      author: new URL(finalUrl).hostname.replace(/^www\./, ''),
      duration: '',
      thumbnail: '',
      platform: 'direct',
      sourceUrl: finalUrl,
      sources: [
        { url: finalUrl, quality: 'Original', format: ext },
        { url: finalUrl, quality: '1080p', format: ext },
        { url: finalUrl, quality: '480p', format: ext },
      ],
    });
  }

  const html = await pageRes.text();

  // Check login redirects
  if (finalUrl.includes('/login') || finalUrl.includes('/signin') || finalUrl.includes('/auth')) {
    const err = new Error('Target website redirected to a login page. Content requires authentication.');
    err.code = 'LOGIN_REQUIRED';
    err.status = 401;
    throw err;
  }

  // 3. Specific domain parsers
  let parsed = null;
  let detectedPlatform = 'universal';

  if (isPornhubUrl(finalUrl)) {
    parsed = parsePornhubMedia(html, finalUrl);
    if (parsed) detectedPlatform = 'pornhub';
  } else if (isSpankbangUrl(finalUrl)) {
    parsed = parseSpankbangMedia(html, finalUrl);
    if (parsed) detectedPlatform = 'spankbang';
  }

  // 4. Universal HTML5 / JW Player / OpenGraph / Playerjs parser
  if (!parsed) {
    parsed = parseUniversalHtml(html, finalUrl);
    if (parsed) detectedPlatform = 'html5';
  }

  // 5. Embedded iframe recursion
  if (!parsed) {
    const iframeMatches = Array.from(html.matchAll(/<iframe[^>]*src=["']([^"']+)["']/gi), m => m[1]);
    for (const iframeSrc of iframeMatches) {
      try {
        const fullIframeUrl = new URL(iframeSrc, finalUrl).toString();
        if (isSafeUrl(fullIframeUrl)) {
          if (isJwplyrUrl(fullIframeUrl) || isFilecosterUrl(fullIframeUrl)) {
            return await analyzeJwplyr(fullIframeUrl);
          }
          if (isEpornerUrl(fullIframeUrl)) {
            return await analyzeEporner(fullIframeUrl);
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
  isPimpbunnyUrl,
  analyzePimpbunny,
  isEpornerUrl,
  analyzeEporner,
  resolveFreshEpornerCdnUrl,
  analyzeUniversalFetch,
  isPeachrUrl,
  isJwplyrUrl,
  isFilecosterUrl,
  isSpankbangUrl,
  isPornhubUrl,
  isSafeUrl,
  parseJwPlayerHtml: parseUniversalHtml,
  parsePornhubHtml: parsePornhubMedia,
  parseSpankbangHtml: parseSpankbangMedia,
  parseHtml5Video: parseUniversalHtml,
};
