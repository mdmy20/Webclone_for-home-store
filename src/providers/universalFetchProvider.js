'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const { isPeachrUrl, analyzePeachr, logFetch } = require('./peachrProvider');
const { detectToolchain, runProcess } = require('../tooling');
const {
  isGenuineJwPlayerHtml,
  isJwPlayerUrl,
  extractJwPlayerFromHtml,
  parseJwPlayerFromHtmlSync,
  analyzeJwPlayer,
} = require('./jwplayer');
const terapikpakProvider = require('./terapikpakProvider');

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

function formatSize(bytes) {
  if (!bytes || Number.isNaN(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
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

function unpackDeanEdwards(p, a, c, kArr) {
  function e(x) {
    return (x < a ? '' : e(parseInt(x / a, 10))) + ((x = x % a) > 35 ? String.fromCharCode(x + 29) : x.toString(36));
  }
  const dict = {};
  for (let i = 0; i < c; i++) {
    dict[e(i)] = kArr[i] || e(i);
  }
  return p.replace(/\b\w+\b/g, (w) => dict[w] !== undefined ? dict[w] : w);
}

function unpackDeanEdwardsScript(packedScript) {
  try {
    const fnStr = packedScript.replace(/^eval\s*/, '');
    const fn = new Function('return ' + fnStr);
    return String(fn() || '');
  } catch (_) {
    return '';
  }
}

function isPinayflixUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return /(?:^|\.)(?:watch)?pinayflix\.[a-z0-9.-]+/i.test(h) || h.includes('pinayflix');
  } catch (_) {
    return false;
  }
}

function isInwpornUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return /(?:^|\.)inwporn\.(?:co|com|net)/i.test(h) || h.includes('inwporn') || /(?:cdndlap\.com|upnerd\.net)/i.test(h);
  } catch (_) {
    return false;
  }
}

function isNaiwrapUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return /(?:^|\.)naiwrap\.com$/i.test(h) || h.includes('naiwrap');
  } catch (_) {
    return false;
  }
}

let cdndlapCache = null;
let cdndlapCacheTime = 0;

async function getCdndlapMapping() {
  const now = Date.now();
  if (cdndlapCache && (now - cdndlapCacheTime < 30 * 60 * 1000)) {
    return cdndlapCache;
  }
  try {
    const res = await fetch('https://player.cdndlap.com/json/codev2.json', {
      headers: { 'User-Agent': USER_AGENT, Referer: 'https://player.cdndlap.com/' },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      cdndlapCache = await res.json();
      cdndlapCacheTime = now;
      return cdndlapCache;
    }
  } catch (_) {}
  return cdndlapCache;
}

async function parseHlsMasterSourcesWorkerOrNode(masterUrl, headers) {
  const candidates = [];
  try {
    const plRes = await fetch(masterUrl, {
      headers,
      signal: AbortSignal.timeout(6000),
    });
    if (plRes.ok) {
      const plText = await plRes.text();
      const lines = plText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
          const resMatch = lines[i].match(/RESOLUTION=(\d+)x(\d+)/i) || lines[i].match(/NAME=['"]?(\d+p)['"]?/i);
          const height = resMatch ? parseInt(resMatch[2] || resMatch[1], 10) : 720;
          const qualityLabel = height ? `${height}p` : 'HD';
          let k = i + 1;
          while (k < lines.length && lines[k].startsWith('#')) k++;
          const nextLine = lines[k];
          if (nextLine) {
            const subUrl = new URL(nextLine, masterUrl).toString();
            candidates.push({
              url: subUrl,
              quality: qualityLabel,
              label: `MP4 ${qualityLabel} (${height >= 1080 ? 'Full HD' : height >= 720 ? 'High Definition' : 'Standard Definition'})`,
              format: 'mp4',
              height,
            });
          }
        }
      }
    }
  } catch (_) {}

  if (candidates.length <= 1) {
    return candidates;
  }

  // Filter out dead 404 sub-playlists (e.g. Inwporn 360p endpoints that return 404)
  const verified = [];
  await Promise.all(
    candidates.map(async (c) => {
      try {
        const subRes = await fetch(c.url, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(4000),
        });
        if (subRes.ok) {
          const subText = await subRes.text();
          if (subText && subText.includes('#EXT')) {
            verified.push(c);
          }
        }
      } catch (_) {}
    })
  );

  const finalList = verified.length > 0 ? verified : candidates;
  finalList.sort((a, b) => (b.height || 0) - (a.height || 0));
  return finalList;
}

async function resolveInwpornCode(code, pageTitle, pagePoster, originUrl) {
  if (!code) return null;

  // 1. Check Cdndlap mapping
  const cdndlapData = await getCdndlapMapping();
  if (cdndlapData && cdndlapData[code]) {
    const item = cdndlapData[code];
    const rawPath = item.path || item.r2_url || item.file || item.hls || item.url;
    const r2url = rawPath.startsWith('http') ? rawPath : `https://cdn.cdndlap.com/backup/src/hls/${rawPath}`;
    const thumb = item.thumb
      ? (item.thumb.startsWith('http') ? item.thumb : `https://thumb.cdndlap.com/dl/${item.thumb.replace(/^\/+/, '')}`)
      : pagePoster;
    let sources = await parseHlsMasterSourcesWorkerOrNode(r2url, {
      'User-Agent': USER_AGENT,
      Referer: 'https://player.cdndlap.com/',
    });

    if (sources.length === 0) {
      sources = [
        { url: r2url, quality: 'Original', label: 'Original Quality', format: 'mp4', height: 720 },
      ];
    }

    return await buildStandardResult({
      title: pageTitle || 'Video',
      author: 'Inwporn',
      duration: '',
      thumbnail: thumb,
      platform: 'inwporn',
      sourceUrl: originUrl,
      referer: 'https://player.cdndlap.com/',
      sources,
      customVariants: true,
    });
  }

  // 2. Check Upnerd codeview + parse master playlist into real resolution sub-playlists
  try {
    const codeRes = await fetch(`https://codeview.upnerd.net/${code}.json`, {
      headers: { 'User-Agent': USER_AGENT, Referer: 'https://player.upnerd.net/' },
      signal: AbortSignal.timeout(6000),
    });
    if (codeRes.ok) {
      const cJson = await codeRes.json();
      if (cJson && cJson.r2_url) {
        const upThumb = cJson.tv_pic
          ? (cJson.tv_pic.startsWith('http') ? cJson.tv_pic : `https://img.upnerd.net/${cJson.tv_pic.replace(/^\/+/, '')}`)
          : pagePoster;
        let sources = await parseHlsMasterSourcesWorkerOrNode(cJson.r2_url, {
          'User-Agent': USER_AGENT,
          Referer: 'https://player.upnerd.net/',
        });
        if (sources.length === 0) {
          sources = [
            { url: cJson.r2_url, quality: '720p', label: 'MP4 720p (High Definition)', format: 'mp4', height: 720 },
            { url: cJson.r2_url, quality: '480p', label: 'MP4 480p (Standard Definition)', format: 'mp4', height: 480 },
          ];
        }
        return await buildStandardResult({
          title: pageTitle || 'Video',
          author: 'Inwporn',
          duration: '',
          thumbnail: upThumb,
          platform: 'inwporn',
          sourceUrl: originUrl,
          referer: 'https://player.upnerd.net/',
          sources,
          customVariants: true,
        });
      }
    }
  } catch (_) {}

  // 3. Fallback: directly inspect player.upnerd.net / player.cdndlap.com embed HTML
  for (const playerUrl of [
    `https://player.upnerd.net/view?s=${encodeURIComponent(code)}`,
    `https://player.cdndlap.com/view.html?s=${encodeURIComponent(code)}`,
  ]) {
    try {
      const pRef = new URL(playerUrl).origin + '/';
      const pRes = await fetch(playerUrl, {
        headers: { 'User-Agent': USER_AGENT, Referer: originUrl || pRef },
        signal: AbortSignal.timeout(6000),
      });
      if (pRes.ok) {
        const pHtml = await pRes.text();
        const m3u8M = pHtml.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i);
        const mp4M = pHtml.match(/https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/i);
        const foundUrl = (m3u8M && m3u8M[0]) || (mp4M && mp4M[0]);
        if (foundUrl) {
          let sources = foundUrl.includes('.m3u8')
            ? await parseHlsMasterSourcesWorkerOrNode(foundUrl, { 'User-Agent': USER_AGENT, Referer: pRef })
            : [];
          if (sources.length === 0) {
            sources = [{ url: foundUrl, quality: '720p', label: 'MP4 720p (High Definition)', format: 'mp4', height: 720 }];
          }
          return await buildStandardResult({
            title: pageTitle || 'Video',
            author: 'Inwporn',
            duration: '',
            thumbnail: pagePoster,
            platform: 'inwporn',
            sourceUrl: originUrl,
            referer: pRef,
            sources,
            customVariants: true,
          });
        }
      }
    } catch (_) {}
  }

  return null;
}

// ============================================================================
// yt-dlp Universal Metadata & Extraction Engine (Fallback for 1000+ Websites)
// ============================================================================

async function extractViaYtDlp(url) {
  const tools = detectToolchain();
  if (!tools.ytDlp) return null;

  const args = [
    ...(tools.ytDlp.baseArgs || []),
    '--force-ipv4',
    '--dump-single-json',
    '--no-playlist',
    '--no-warnings',
    '--no-progress',
    '--socket-timeout',
    '15',
    '--',
    url,
  ];

  try {
    const res = await runProcess(tools.ytDlp.cmd, args, { timeoutMs: 25_000 });
    if (res.code !== 0 || !res.stdout || !res.stdout.trim()) {
      return null;
    }

    const lines = res.stdout.trim().split(/\r?\n/);
    let info = JSON.parse(lines[lines.length - 1]);
    if (info._type === 'playlist' && Array.isArray(info.entries) && info.entries[0]) {
      info = info.entries[0];
    }
    return info;
  } catch (_) {
    return null;
  }
}

function convertYtDlpInfoToSources(info, fallbackUrl) {
  const sources = [];
  const formats = Array.isArray(info.formats)
    ? info.formats
    : info.url
      ? [
          {
            url: info.url,
            height: info.height,
            width: info.width,
            ext: info.ext,
            vcodec: info.vcodec,
            acodec: info.acodec,
            filesize: info.filesize || info.filesize_approx,
          },
        ]
      : [];

  const validFormats = formats.filter(
    f => f && f.url && !f.drm && !f.has_drm && f.protocol !== 'mhtml'
  );

  const tierMap = new Map();
  let bestAudio = null;

  for (const f of validFormats) {
    const vcodec = f.vcodec && f.vcodec !== 'none';
    const acodec = f.acodec && f.acodec !== 'none';
    const h = Number(f.height) || 0;
    const w = Number(f.width) || 0;
    const effectiveH = h > 0 && w > 0 ? Math.min(h, w) : h;

    if (acodec && !vcodec) {
      if (!bestAudio || (f.abr && f.abr > (bestAudio.abr || 0))) {
        bestAudio = f;
      }
    }

    if (vcodec || (!vcodec && !acodec && (f.url.includes('.mp4') || f.url.includes('.m3u8') || f.url.includes('.mpd')))) {
      let tier = null;
      let label = 'MP4';

      if (effectiveH >= 2160 || (w >= 3840 && h >= 1600)) {
        tier = '2160p';
        label = '2160p 4K Ultra HD';
      } else if (effectiveH >= 1440 || (w >= 2560 && h >= 1080)) {
        tier = '1440p';
        label = '1440p 2K Quad HD';
      } else if (effectiveH >= 1080 || (w >= 1920 && h >= 800)) {
        tier = '1080p';
        label = '1080p Full HD';
      } else if (effectiveH >= 720 || (w >= 1280 && h >= 540)) {
        tier = '720p';
        label = '720p HD';
      } else if (effectiveH >= 480) {
        tier = '480p';
        label = '480p SD';
      } else if (effectiveH >= 240) {
        tier = '360p';
        label = '360p SD';
      } else {
        tier = 'Original';
        label = 'Original Source Quality';
      }

      const isM3u8 = f.ext === 'm3u8' || f.protocol?.includes('m3u8') || f.url.includes('.m3u8');
      const isMpd = f.ext === 'mpd' || f.protocol?.includes('dash') || f.url.includes('.mpd');
      const ext = isM3u8 ? 'm3u8' : (isMpd ? 'mpd' : (f.ext || 'mp4'));

      const sizeCandidate = Number(f.filesize || f.filesize_approx || 0) || null;
      const existing = tierMap.get(tier);

      if (!existing || (sizeCandidate && (!existing.filesize || sizeCandidate > existing.filesize))) {
        tierMap.set(tier, {
          url: f.url,
          quality: tier,
          label: `${label} (${(isM3u8 ? 'HLS' : isMpd ? 'DASH' : ext).toUpperCase()})`,
          format: ext,
          height: effectiveH || (tier === '2160p' ? 2160 : tier === '1440p' ? 1440 : tier === '1080p' ? 1080 : tier === '720p' ? 720 : tier === '480p' ? 480 : 360),
          filesize: sizeCandidate,
        });
      }
    }
  }

  // Audio track
  if (bestAudio) {
    tierMap.set('audio', {
      url: bestAudio.url,
      quality: 'Audio',
      label: 'MP3 Audio (Source Track)',
      format: 'mp3',
      height: 0,
      filesize: Number(bestAudio.filesize || bestAudio.filesize_approx || 0) || null,
    });
  }

  // Direct info.url fallback
  if (tierMap.size === 0 && info.url) {
    const isM3u8 = info.url.includes('.m3u8');
    const isMpd = info.url.includes('.mpd');
    const ext = isM3u8 ? 'm3u8' : (isMpd ? 'mpd' : (info.ext || 'mp4'));
    tierMap.set('Original', {
      url: info.url,
      quality: 'Original',
      label: `Original Quality (${ext.toUpperCase()})`,
      format: ext,
      height: info.height || 720,
      filesize: Number(info.filesize || info.filesize_approx || 0) || null,
    });
  }

  const priorityOrder = ['2160p', '1440p', '1080p', '720p', '480p', '360p', 'Original', 'audio'];
  for (const t of priorityOrder) {
    if (tierMap.has(t)) {
      sources.push(tierMap.get(t));
    }
  }

  return sources;
}

// ============================================================================
// Standard Result & Variant Builder
// ============================================================================

async function buildStandardResult({ title, author, duration, thumbnail, platform, sourceUrl, sources, referer, customVariants }) {
  const fullTitle = (title || 'Media Video').replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanTitle = fullTitle.replace(/[/\\?%*:|"<>]/g, '').trim();
  const fileBase = (cleanTitle || 'Media Video').slice(0, 80).trim() || 'Media Video';
  const variants = [];

  // Group sources by quality and deduplicate
  const addedQualities = new Set();
  const validSources = (Array.isArray(sources) && sources.length > 0) ? sources : [];

  // Determine master/original source
  let originalSource =
    validSources.find(s => s.quality === 'Original' || s.quality === '4k' || s.quality === '2160p' || s.quality === '1080p') ||
    validSources[0] ||
    { url: sourceUrl, quality: 'Original', format: 'mp4' };

  const effectiveReferer = referer !== undefined
    ? referer
    : (sourceUrl.includes('filecoster.com')
      ? 'https://filecoster.com/'
      : (sourceUrl.includes('jwplyr.com') || (originalSource && originalSource.url && originalSource.url.includes('overfetch.video')))
      ? 'https://jwplyr.com/'
      : sourceUrl);

  const isUrlHls = (u, fmt) =>
    fmt === 'm3u8' ||
    /\.m3u8(\?|$)/i.test(String(u || '')) ||
    /type=M3U8/i.test(String(u || '')) ||
    /\/master\//i.test(String(u || ''));

  if (customVariants) {
    for (let i = 0; i < validSources.length; i++) {
      const s = validSources[i];
      const sExt = s.format || 'mp4';
      const dlExt = (sExt === 'm3u8' || sExt === 'mpd' || sExt === 'mkv' || sExt === 'webm' || sExt === 'ts') ? 'mp4' : sExt;
      const rawFname = s.filename
        ? s.filename.replace(/[/\\?%*:|"<>]/g, '').replace(/\.(m3u8|mpd|mkv|webm|ts)$/i, '.mp4').trim()
        : `${fileBase} [${s.quality || `item_${i + 1}`}].${dlExt}`;
      const fname = rawFname.length > 96
        ? `${rawFname.replace(/\.[^.]+$/, '').slice(0, 85).trim()}.${dlExt}`
        : rawFname;
      const hlsFlag = isUrlHls(s.url, sExt);
      variants.push({
        id: s.id || `item_${i + 1}`,
        quality: s.quality || `Item #${i + 1}`,
        displayTag: s.displayTag || s.quality || 'MEDIA',
        label: s.label || s.quality || `Media Item #${i + 1}`,
        format: dlExt,
        type: hlsFlag ? 'HLS' : sExt === 'mpd' ? 'DASH' : 'DIRECT',
        url: s.url,
        ...(s.size ? { size: s.size } : s.filesize ? { size: formatSize(s.filesize) } : {}),
        ...(s.contentLength ? { contentLength: s.contentLength } : s.filesize ? { contentLength: s.filesize } : {}),
        ...(s.width ? { width: s.width } : {}),
        ...(s.height ? { height: s.height } : {}),
        downloadUrl: s.downloadUrl || `/api/v1/fetch/download?url=${encodeURIComponent(s.url)}&filename=${encodeURIComponent(fname)}&referer=${encodeURIComponent(effectiveReferer)}`,
        streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(s.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
        filename: fname,
      });
    }
  } else {
    // 1. ORIGINAL Master Variant (always present as canonical download option)
    const origExt = originalSource.format || 'mp4';
    const origDlExt = (origExt === 'm3u8' || origExt === 'mpd' || origExt === 'mkv' || origExt === 'webm' || origExt === 'ts') ? 'mp4' : origExt;
    const fnameOriginal = `${fileBase} [Original].${origDlExt}`;
    variants.push({
      id: 'original',
      quality: 'ORIGINAL',
      displayTag: 'ORIGINAL',
      label: originalSource.label || `Original Quality (${origDlExt.toUpperCase()} • Source Master)`,
      format: origDlExt,
      type: isUrlHls(originalSource.url, origExt) ? 'HLS' : origExt === 'mpd' ? 'DASH' : 'DIRECT',
      url: originalSource.url,
      downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(originalSource.url)}&filename=${encodeURIComponent(fnameOriginal)}&referer=${encodeURIComponent(effectiveReferer)}`,
      streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(originalSource.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
      filename: fnameOriginal,
      height: originalSource.height || null,
      size: originalSource.filesize ? formatSize(originalSource.filesize) : null,
      contentLength: originalSource.filesize || null,
    });
    addedQualities.add('original');

    // 2. Map all genuinely available resolution tiers from sources (no fake upscaling)
    for (const s of validSources) {
      const qRaw = String(s.quality || '').toLowerCase().trim();
      if (!qRaw || qRaw === 'original') continue;

      const isAudio = qRaw === 'audio' || s.format === 'mp3';
      let id = qRaw.replace(/[^a-z0-9]/g, '');
      let displayTag = id.toUpperCase();
      let label = s.label || `MP4 ${id.toUpperCase()}`;

      if (id === '2160p' || id === '4k') {
        id = '2160p';
        displayTag = '4K 2160P';
        label = s.label || 'MP4 2160p (4K Ultra HD)';
      } else if (id === '1440p' || id === '2k') {
        id = '1440p';
        displayTag = '2K 1440P';
        label = s.label || 'MP4 1440p (2K Quad HD)';
      } else if (id === '1080p' || id === 'fhd') {
        id = '1080p';
        displayTag = 'HD 1080P';
        label = s.label || 'MP4 1080p (Full High Definition)';
      } else if (id === '720p' || id === 'hd') {
        id = '720p';
        displayTag = 'HD 720P';
        label = s.label || 'MP4 720p (High Definition)';
      } else if (id === '480p') {
        id = '480p';
        displayTag = 'SD 480P';
        label = s.label || 'MP4 480p (Standard Definition)';
      } else if (id === '360p' || id === 'sd') {
        id = '360p';
        displayTag = 'SD 360P';
        label = s.label || 'MP4 360p (Low Definition)';
      } else if (isAudio) {
        id = 'audio';
        displayTag = 'AUDIO MP3';
        label = s.label || 'MP3 Audio (High Quality Track)';
      }

      if (addedQualities.has(id)) continue;
      addedQualities.add(id);

      const rawExt = s.format || (isAudio ? 'mp3' : 'mp4');
      const ext = (rawExt === 'm3u8' || rawExt === 'mpd' || rawExt === 'mkv' || rawExt === 'webm' || rawExt === 'ts') ? 'mp4' : rawExt;
      const fname = `${fileBase} [${displayTag}].${ext}`;
      variants.push({
        id,
        quality: id,
        displayTag,
        label,
        format: ext,
        type: isUrlHls(s.url, rawExt) ? 'HLS' : rawExt === 'mpd' ? 'DASH' : 'DIRECT',
        url: s.url,
        downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(s.url)}&filename=${encodeURIComponent(fname)}&referer=${encodeURIComponent(effectiveReferer)}`,
        streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(s.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
        filename: fname,
        height: s.height || null,
        size: s.filesize ? formatSize(s.filesize) : null,
        contentLength: s.filesize || null,
      });
    }
  }

  // Pre-fetch Content-Length for direct streams if missing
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
          headers: { 'User-Agent': USER_AGENT, Referer: effectiveReferer },
          signal: AbortSignal.timeout(3000),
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

  const proxiedThumb = thumbnail
    ? `/api/v1/fetch/thumb?url=${encodeURIComponent(thumbnail)}&referer=${encodeURIComponent(effectiveReferer)}`
    : '';
  const previewUrl = variants.length > 0 ? variants[0].streamUrl : '';

  // Transform variants into detectedMedia array for Frontend UI rendering
  const detectedMedia = variants.map((v, idx) => {
    const isAudio = v.format === 'mp3';
    const isHls = v.type === 'HLS' || (v.url && v.url.includes('.m3u8')) || v.format === 'm3u8';
    const isDash = v.type === 'DASH' || (v.url && v.url.includes('.mpd')) || v.format === 'mpd';
    const cleanFname = (v.filename || 'video.mp4').replace(/\.(m3u8|mpd)$/i, '.mp4');
    return {
      id: `res_${v.id || idx}`,
      url: v.url,
      downloadUrl: v.downloadUrl,
      filename: cleanFname,
      kind: isHls ? 'hls' : isDash ? 'dash' : isAudio ? 'audio' : 'video',
      format: isHls ? 'M3U8' : isDash ? 'MPD' : isAudio ? 'MP3' : (v.format || 'mp4').toUpperCase(),
      contentType: isHls
        ? 'application/x-mpegURL'
        : isDash
          ? 'application/dash+xml'
          : isAudio
            ? 'audio/mpeg'
            : 'video/mp4',
      contentLength: v.contentLength || null,
      formattedSize: v.size || null,
      sourceDomain: new URL(sourceUrl).hostname,
      quality: v.quality,
      displayTag: v.displayTag,
      label: v.label,
    };
  });

  return {
    success: true,
    status: 'success',
    platform,
    pageUrl: sourceUrl,
    pageTitle: cleanTitle,
    screenshot: thumbnail || null,
    count: detectedMedia.length,
    detectedMedia,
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
      detectedMedia,
    },
  };
}

// ============================================================================
// 1. Social Media Adapters (TikTok, Instagram, Threads, Facebook, X, Reddit, Pinterest)
// ============================================================================

function isTikTokUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return (
      h === 'tiktok.com' ||
      h.endsWith('.tiktok.com') ||
      h === 'vm.tiktok.com' ||
      h === 'vt.tiktok.com'
    );
  } catch (_) {
    return false;
  }
}

async function analyzeTikTok(rawUrl) {
  logFetch('info', 'Executing TikTok adapter for Fetch Media', { url: rawUrl });
  const { savetikProvider } = require('./savetik');
  try {
    const result = await savetikProvider.extract(rawUrl);
    if (result && (result.downloads || (Array.isArray(result.items) && result.items.length > 0))) {
      const sources = [];
      const title = result.title || 'TikTok Video';
      const author = result.author || result.username || '@tiktok';
      const thumbnail = result.thumbnail || '';

      if (result.downloads) {
        if (result.downloads.hd) {
          sources.push({
            url: result.downloads.hd,
            quality: '1080p',
            label: 'HD 1080p (Without Watermark)',
            format: 'mp4',
            height: 1080,
          });
        }
        if (result.downloads.video || result.downloads.normal) {
          sources.push({
            url: result.downloads.video || result.downloads.normal,
            quality: '720p',
            label: 'SD 720p (Without Watermark)',
            format: 'mp4',
            height: 720,
          });
        }
        if (result.downloads.audio) {
          sources.push({
            url: result.downloads.audio,
            quality: 'Audio',
            label: 'Audio Track (MP3)',
            format: 'mp3',
            height: 0,
          });
        }
      }

      if (sources.length === 0 && Array.isArray(result.items)) {
        result.items.forEach((it, idx) => {
          sources.push({
            url: it.url,
            quality: 'Original',
            label: `${it.type === 'photo' ? 'Photo' : 'Video'} #${idx + 1}`,
            format: it.type === 'photo' ? 'jpg' : 'mp4',
            height: it.height || 1080,
          });
        });
      }

      if (sources.length > 0) {
        return await buildStandardResult({
          title,
          author,
          duration: '',
          thumbnail,
          platform: 'tiktok',
          sourceUrl: rawUrl,
          sources,
          referer: 'https://www.tiktok.com/',
        });
      }
    }
  } catch (err) {
    logFetch('warn', 'savetikProvider failed for TikTok, trying yt-dlp fallback', { error: err.message });
  }

  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'TikTok Video',
        author: info.uploader || '@tiktok',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'tiktok',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://www.tiktok.com/',
      });
    }
  }

  throw new Error('Could not extract media from this TikTok URL. The post may be private or removed.');
}

function isInstagramUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return (
      h === 'instagram.com' ||
      h.endsWith('.instagram.com') ||
      h === 'instagr.am' ||
      h === 'ddinstagram.com'
    );
  } catch (_) {
    return false;
  }
}

function isThreadsUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'threads.net' || h.endsWith('.threads.net') || h === 'threads.com';
  } catch (_) {
    return false;
  }
}

async function analyzeInstagram(rawUrl) {
  logFetch('info', 'Executing Instagram/Threads adapter for Fetch Media', { url: rawUrl });
  const { instagramProvider } = require('./instagram');
  try {
    const igData = await instagramProvider.extract(rawUrl);
    if (igData && Array.isArray(igData.items) && igData.items.length > 0) {
      const sources = igData.items.map((it, idx) => ({
        url: it.downloadUrl || it.url,
        quality: it.type === 'video' ? '1080p' : 'Original',
        label: it.type === 'video' ? `MP4 Video #${idx + 1}` : `Photo #${idx + 1}`,
        format: it.type === 'video' ? 'mp4' : 'jpg',
        height: it.height || 1080,
      }));

      return await buildStandardResult({
        title: igData.title || (isThreadsUrl(rawUrl) ? 'Threads Post' : 'Instagram Media'),
        author: igData.username || '@instagram',
        duration: '',
        thumbnail: igData.thumbnail || '',
        platform: isThreadsUrl(rawUrl) ? 'threads' : 'instagram',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://www.instagram.com/',
      });
    }
  } catch (err) {
    logFetch('warn', 'instagramProvider failed, trying yt-dlp fallback', { error: err.message });
  }

  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || (isThreadsUrl(rawUrl) ? 'Threads Post' : 'Instagram Media'),
        author: info.uploader || (isThreadsUrl(rawUrl) ? '@threads' : '@instagram'),
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: isThreadsUrl(rawUrl) ? 'threads' : 'instagram',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://www.instagram.com/',
      });
    }
  }

  throw new Error('Could not extract media from this Instagram/Threads post. Content may be private.');
}

function isFacebookUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return (
      h === 'facebook.com' ||
      h.endsWith('.facebook.com') ||
      h === 'fb.watch' ||
      h === 'fb.com'
    );
  } catch (_) {
    return false;
  }
}

async function analyzeFacebook(rawUrl) {
  logFetch('info', 'Executing Facebook adapter for Fetch Media', { url: rawUrl });
  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'Facebook Video',
        author: info.uploader || 'Facebook',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'facebook',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://www.facebook.com/',
      });
    }
  }

  // Fallback: parse direct HTML meta tags
  try {
    const res = await fetch(rawUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const html = await res.text();
      const sources = [];
      const hdMatch = html.match(/(?:hd_src|playable_url_quality_hd|browser_native_hd_url)["']\s*:\s*["']([^"']+)["']/i);
      const sdMatch = html.match(/(?:sd_src|playable_url|browser_native_sd_url)["']\s*:\s*["']([^"']+)["']/i);
      const titleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i);
      const thumbMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);

      if (hdMatch) {
        sources.push({ url: hdMatch[1].replace(/\\/g, ''), quality: '720p', label: 'HD 720p (MP4)', format: 'mp4', height: 720 });
      }
      if (sdMatch) {
        sources.push({ url: sdMatch[1].replace(/\\/g, ''), quality: '480p', label: 'SD 480p (MP4)', format: 'mp4', height: 480 });
      }
      if (sources.length > 0) {
        return await buildStandardResult({
          title: (titleMatch ? titleMatch[1] : 'Facebook Video').replace(/\| Facebook$/i, '').trim(),
          author: 'Facebook',
          duration: '',
          thumbnail: thumbMatch ? thumbMatch[1] : '',
          platform: 'facebook',
          sourceUrl: rawUrl,
          sources,
          referer: 'https://www.facebook.com/',
        });
      }
    }
  } catch (_) {}

  throw new Error('Could not extract media from this Facebook URL. Video may be private or restricted.');
}

function isTwitterUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return (
      h === 'twitter.com' ||
      h.endsWith('.twitter.com') ||
      h === 'x.com' ||
      h.endsWith('.x.com') ||
      h === 'fxtwitter.com' ||
      h === 'vxtwitter.com'
    );
  } catch (_) {
    return false;
  }
}

async function analyzeTwitter(rawUrl) {
  logFetch('info', 'Executing Twitter/X adapter for Fetch Media', { url: rawUrl });
  // 1. Try fxtwitter API
  try {
    const u = new URL(rawUrl);
    const fxUrl = `https://api.fxtwitter.com${u.pathname}`;
    const fxRes = await fetch(fxUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (fxRes.ok) {
      const fxData = await fxRes.json();
      const tweet = fxData.tweet;
      if (tweet && tweet.media && Array.isArray(tweet.media.all)) {
        const sources = [];
        for (const m of tweet.media.all) {
          if (m.type === 'video' || m.type === 'gif') {
            const vidUrl = m.url || m.variants?.[0]?.url;
            if (vidUrl) {
              const h = m.height || 720;
              const q = h >= 1080 ? '1080p' : h >= 720 ? '720p' : '480p';
              sources.push({
                url: vidUrl,
                quality: q,
                label: `MP4 ${q} (${m.width || 1280}x${m.height || 720})`,
                format: 'mp4',
                height: h,
              });
            }
          }
        }
        if (sources.length > 0) {
          return await buildStandardResult({
            title: tweet.text ? tweet.text.slice(0, 100).replace(/\n/g, ' ') : 'X/Twitter Video',
            author: tweet.author ? `@${tweet.author.screen_name}` : '@twitter',
            duration: '',
            thumbnail: tweet.media.all[0]?.thumbnail_url || '',
            platform: 'twitter',
            sourceUrl: rawUrl,
            sources,
            referer: 'https://twitter.com/',
          });
        }
      }
    }
  } catch (_) {}

  // 2. Fallback to yt-dlp
  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || info.description?.slice(0, 80) || 'X/Twitter Video',
        author: info.uploader ? `@${info.uploader}` : '@twitter',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'twitter',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://twitter.com/',
      });
    }
  }

  throw new Error('Could not extract video from this X/Twitter post.');
}

function isRedditUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return (
      h === 'reddit.com' ||
      h.endsWith('.reddit.com') ||
      h === 'redd.it' ||
      h === 'v.redd.it'
    );
  } catch (_) {
    return false;
  }
}

async function analyzeReddit(rawUrl) {
  logFetch('info', 'Executing Reddit adapter for Fetch Media', { url: rawUrl });
  // 1. Try public Reddit JSON API
  try {
    const u = new URL(rawUrl);
    const jsonUrl = u.origin + u.pathname.replace(/\/+$/, '') + '.json';
    const rRes = await fetch(jsonUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (rRes.ok) {
      const rData = await rRes.json();
      const post = rData[0]?.data?.children?.[0]?.data;
      if (post) {
        const vid = post.secure_media?.reddit_video || post.media?.reddit_video;
        if (vid) {
          const sources = [];
          if (vid.hls_url) {
            sources.push({
              url: vid.hls_url,
              quality: `${vid.height || 720}p`,
              label: `HLS ${vid.height || 720}p (Combined Audio/Video)`,
              format: 'm3u8',
              height: vid.height || 720,
            });
          }
          if (vid.fallback_url) {
            sources.push({
              url: vid.fallback_url,
              quality: `${vid.height || 720}p`,
              label: `MP4 ${vid.height || 720}p`,
              format: 'mp4',
              height: vid.height || 720,
            });
          }
          if (sources.length > 0) {
            return await buildStandardResult({
              title: post.title || 'Reddit Video',
              author: post.subreddit_name_prefixed || `u/${post.author}`,
              duration: vid.duration ? String(vid.duration) : '',
              thumbnail: post.thumbnail && post.thumbnail.startsWith('http') ? post.thumbnail : '',
              platform: 'reddit',
              sourceUrl: rawUrl,
              sources,
              referer: 'https://www.reddit.com/',
            });
          }
        }
      }
    }
  } catch (_) {}

  // 2. Fallback to yt-dlp
  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'Reddit Video',
        author: info.uploader || 'Reddit',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'reddit',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://www.reddit.com/',
      });
    }
  }

  throw new Error('Could not extract media from this Reddit URL.');
}

function isPinterestUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'pinterest.com' || h.endsWith('.pinterest.com') || h === 'pin.it';
  } catch (_) {
    return false;
  }
}

async function analyzePinterest(rawUrl) {
  logFetch('info', 'Executing Pinterest adapter for Fetch Media', { url: rawUrl });
  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'Pinterest Video',
        author: info.uploader || 'Pinterest',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'pinterest',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://www.pinterest.com/',
      });
    }
  }

  try {
    const pRes = await fetch(rawUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (pRes.ok) {
      const html = await pRes.text();
      const parsed = parseUniversalHtml(html, pRes.url || rawUrl);
      if (parsed && parsed.sources.length > 0) {
        return await buildStandardResult({
          title: parsed.title || 'Pinterest Media',
          author: 'Pinterest',
          duration: '',
          thumbnail: parsed.thumbnail || '',
          platform: 'pinterest',
          sourceUrl: pRes.url || rawUrl,
          sources: parsed.sources,
          referer: 'https://www.pinterest.com/',
        });
      }
    }
  } catch (_) {}

  throw new Error('Could not locate playable video stream for this Pinterest pin.');
}

// ============================================================================
// 2. Video Platforms (YouTube, Vimeo, Dailymotion, Twitch, Streamable)
// ============================================================================

function isYouTubeUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return (
      h === 'youtube.com' ||
      h.endsWith('.youtube.com') ||
      h === 'youtu.be' ||
      h === 'youtube-nocookie.com'
    );
  } catch (_) {
    return false;
  }
}

async function analyzeYouTube(rawUrl) {
  logFetch('info', 'Executing YouTube adapter for Fetch Media', { url: rawUrl });
  const { youtubeProvider } = require('./youtube');
  try {
    const ytData = await youtubeProvider.extract(rawUrl);
    if (ytData && (ytData.qualities?.length > 0 || ytData.audio?.available)) {
      const sources = [];
      for (const q of ytData.qualities || []) {
        sources.push({
          url: q.url || `/api/v1/download/stream/${q.id}`,
          quality: q.resolution || `${q.height || q.id}p`,
          label: q.label || `MP4 ${q.resolution || q.id}`,
          format: 'mp4',
          height: Number(q.height) || Number.parseInt(q.id, 10) || 720,
        });
      }
      if (ytData.audio?.available && ytData.audio.url) {
        sources.push({
          url: ytData.audio.url,
          quality: 'Audio',
          label: 'MP3 Audio (Source Track)',
          format: 'mp3',
          height: 0,
        });
      }
      if (sources.length > 0) {
        return await buildStandardResult({
          title: ytData.title || 'YouTube Video',
          author: ytData.channel || 'YouTube',
          duration: ytData.duration ? String(ytData.duration) : '',
          thumbnail: ytData.thumbnail || '',
          platform: 'youtube',
          sourceUrl: rawUrl,
          sources,
          referer: 'https://www.youtube.com/',
        });
      }
    }
  } catch (err) {
    logFetch('warn', 'youtubeProvider failed, trying direct yt-dlp fallback', { error: err.message });
  }

  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'YouTube Video',
        author: info.uploader || info.channel || 'YouTube',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'youtube',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://www.youtube.com/',
      });
    }
  }

  throw new Error('Could not extract media for this YouTube video.');
}

function isVimeoUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'vimeo.com' || h.endsWith('.vimeo.com') || h === 'player.vimeo.com';
  } catch (_) {
    return false;
  }
}

async function analyzeVimeo(rawUrl) {
  logFetch('info', 'Executing Vimeo adapter for Fetch Media', { url: rawUrl });
  const idMatch = rawUrl.match(/vimeo\.com\/(?:video\/)?([0-9]+)/);
  if (idMatch) {
    const videoId = idMatch[1];
    try {
      const cfgRes = await fetch(`https://player.vimeo.com/video/${videoId}/config`, {
        headers: { 'User-Agent': USER_AGENT, Referer: 'https://vimeo.com/' },
        signal: AbortSignal.timeout(8000),
      });
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        const videoMeta = cfg.video || {};
        const progressive = cfg.request?.files?.progressive || [];
        const sources = [];

        for (const p of progressive) {
          if (p.url) {
            const h = p.height || (p.quality ? parseInt(p.quality, 10) : 720);
            sources.push({
              url: p.url,
              quality: `${h}p`,
              label: `MP4 ${h}p (${p.width || ''}x${h})`,
              format: 'mp4',
              height: h,
            });
          }
        }

        if (cfg.request?.files?.hls?.cdns) {
          const cdns = Object.values(cfg.request.files.hls.cdns);
          const master = cdns.find(c => c.url)?.url;
          if (master) {
            sources.push({
              url: master,
              quality: 'HLS',
              label: 'HLS Adaptive Master Stream',
              format: 'm3u8',
              height: 1080,
            });
          }
        }

        if (sources.length > 0) {
          return await buildStandardResult({
            title: videoMeta.title || 'Vimeo Video',
            author: videoMeta.owner?.name || 'Vimeo',
            duration: videoMeta.duration ? String(videoMeta.duration) : '',
            thumbnail: cfg.video?.thumbs?.base || videoMeta.thumbs?.['640'] || '',
            platform: 'vimeo',
            sourceUrl: rawUrl,
            sources,
            referer: 'https://vimeo.com/',
          });
        }
      }
    } catch (_) {}
  }

  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'Vimeo Video',
        author: info.uploader || 'Vimeo',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'vimeo',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://vimeo.com/',
      });
    }
  }

  throw new Error('Could not extract media for this Vimeo video.');
}

function isDailymotionUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'dailymotion.com' || h.endsWith('.dailymotion.com') || h === 'dai.ly';
  } catch (_) {
    return false;
  }
}

async function analyzeDailymotion(rawUrl) {
  logFetch('info', 'Executing Dailymotion adapter for Fetch Media', { url: rawUrl });
  const m = rawUrl.match(/(?:video\/|dai\.ly\/)([a-zA-Z0-9]+)/);
  if (m) {
    const videoId = m[1];
    try {
      const dmRes = await fetch(`https://api.dailymotion.com/video/${videoId}?fields=title,duration,thumbnail_720_url,owner.screenname`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(8000),
      });
      if (dmRes.ok) {
        const dm = await dmRes.json();
        const metaRes = await fetch(`https://www.dailymotion.com/player/metadata/video/${videoId}`, {
          headers: { 'User-Agent': USER_AGENT, Referer: 'https://www.dailymotion.com/' },
          signal: AbortSignal.timeout(8000),
        });
        if (metaRes.ok) {
          const meta = await metaRes.json();
          const qualities = meta.qualities || {};
          const sources = [];
          for (const [qKey, streamList] of Object.entries(qualities)) {
            const stream = Array.isArray(streamList) ? streamList[0] : streamList;
            if (stream && stream.url) {
              const h = parseInt(qKey, 10) || 720;
              sources.push({
                url: stream.url,
                quality: `${h}p`,
                label: `HLS / MP4 ${h}p`,
                format: stream.url.includes('.m3u8') ? 'm3u8' : 'mp4',
                height: h,
              });
            }
          }
          if (sources.length > 0) {
            return await buildStandardResult({
              title: dm.title || 'Dailymotion Video',
              author: dm['owner.screenname'] || 'Dailymotion',
              duration: dm.duration ? String(dm.duration) : '',
              thumbnail: dm.thumbnail_720_url || '',
              platform: 'dailymotion',
              sourceUrl: rawUrl,
              sources,
              referer: 'https://www.dailymotion.com/',
            });
          }
        }
      }
    } catch (_) {}
  }

  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'Dailymotion Video',
        author: info.uploader || 'Dailymotion',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'dailymotion',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://www.dailymotion.com/',
      });
    }
  }

  throw new Error('Could not extract video stream from this Dailymotion URL.');
}

function isTwitchUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'twitch.tv' || h.endsWith('.twitch.tv');
  } catch (_) {
    return false;
  }
}

async function analyzeTwitch(rawUrl) {
  logFetch('info', 'Executing Twitch adapter for Fetch Media', { url: rawUrl });
  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'Twitch Clip/Stream',
        author: info.uploader || 'Twitch',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'twitch',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://www.twitch.tv/',
      });
    }
  }

  throw new Error('Could not extract media for this Twitch URL.');
}

function isStreamableUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'streamable.com' || h.endsWith('.streamable.com');
  } catch (_) {
    return false;
  }
}

async function analyzeStreamable(rawUrl) {
  logFetch('info', 'Executing Streamable adapter for Fetch Media', { url: rawUrl });
  const shortcode = new URL(rawUrl).pathname.split('/').filter(Boolean).pop();
  if (shortcode) {
    try {
      const sRes = await fetch(`https://api.streamable.com/videos/${shortcode}`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(8000),
      });
      if (sRes.ok) {
        const sData = await sRes.json();
        const sources = [];
        const files = sData.files || {};
        if (files.mp4 && files.mp4.url) {
          const h = files.mp4.height || 720;
          sources.push({
            url: files.mp4.url.startsWith('//') ? `https:${files.mp4.url}` : files.mp4.url,
            quality: `${h}p`,
            label: `MP4 ${h}p HD (${files.mp4.width}x${h})`,
            format: 'mp4',
            height: h,
            filesize: files.mp4.size || null,
          });
        }
        if (files['mp4-mobile'] && files['mp4-mobile'].url) {
          const h = files['mp4-mobile'].height || 360;
          sources.push({
            url: files['mp4-mobile'].url.startsWith('//') ? `https:${files['mp4-mobile'].url}` : files['mp4-mobile'].url,
            quality: `${h}p`,
            label: `MP4 ${h}p SD (${files['mp4-mobile'].width}x${h})`,
            format: 'mp4',
            height: h,
            filesize: files['mp4-mobile'].size || null,
          });
        }
        if (sources.length > 0) {
          return await buildStandardResult({
            title: sData.title || `Streamable ${shortcode}`,
            author: 'Streamable',
            duration: sData.duration ? String(sData.duration) : '',
            thumbnail: sData.thumbnail_url ? (sData.thumbnail_url.startsWith('//') ? `https:${sData.thumbnail_url}` : sData.thumbnail_url) : '',
            platform: 'streamable',
            sourceUrl: rawUrl,
            sources,
            referer: 'https://streamable.com/',
          });
        }
      }
    } catch (_) {}
  }

  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'Streamable Video',
        author: 'Streamable',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'streamable',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://streamable.com/',
      });
    }
  }

  throw new Error('Could not extract video from this Streamable link.');
}

// ============================================================================
// 3. Adult Video Adapters (ePorner, RedGIFs, XHamster, XVideos/XNXX, etc.)
// ============================================================================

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
    const info = await extractViaYtDlp(rawUrl);
    if (info) {
      const sources = convertYtDlpInfoToSources(info, rawUrl);
      if (sources.length > 0) {
        return await buildStandardResult({
          title: info.title || 'Eporner Video',
          author: 'Eporner',
          duration: info.duration ? String(info.duration) : '',
          thumbnail: info.thumbnail || '',
          platform: 'eporner',
          sourceUrl: rawUrl,
          sources,
          referer: 'https://www.eporner.com/',
        });
      }
    }
    const err = new Error(`Could not locate downloadable video streams for this Eporner URL (HTTP ${lastStatus || 404}).`);
    err.code = 'NO_MEDIA_FOUND';
    err.status = 404;
    throw err;
  }

  if (!title) title = vid ? `Eporner Video ${vid}` : 'Eporner Video';
  const cleanTitle = title.replace(/[/\\?%*:|"<>]/g, '').trim();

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

function isRedgifsUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'redgifs.com' || h.endsWith('.redgifs.com');
  } catch (_) {
    return false;
  }
}

async function analyzeRedgifs(rawUrl) {
  logFetch('info', 'Executing RedGIFs adapter for Fetch Media', { url: rawUrl });
  const idMatch = rawUrl.match(/(?:watch\/)([a-zA-Z0-9]+)/i);
  if (idMatch) {
    const rawId = idMatch[1];
    const candidates = [rawId.toLowerCase()];
    if (rawId.length > 5) candidates.push(rawId.toLowerCase().slice(0, -1));

    try {
      const tokRes = await fetch('https://api.redgifs.com/v2/auth/temporary', {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(6000),
      });
      if (tokRes.ok) {
        const tokJson = await tokRes.json();
        const token = tokJson.token;
        if (token) {
          for (const cid of candidates) {
            const gRes = await fetch(`https://api.redgifs.com/v2/gifs/${encodeURIComponent(cid)}`, {
              headers: { 'User-Agent': USER_AGENT, Authorization: `Bearer ${token}` },
              signal: AbortSignal.timeout(6000),
            });
            if (gRes.ok) {
              const gData = await gRes.json();
              const gif = gData.gif;
              if (gif && gif.urls) {
                const sources = [];
                if (gif.urls.hd) {
                  sources.push({
                    url: gif.urls.hd,
                    quality: '1080p',
                    label: 'HD 1080p MP4',
                    format: 'mp4',
                    height: 1080,
                  });
                }
                if (gif.urls.sd) {
                  sources.push({
                    url: gif.urls.sd,
                    quality: '480p',
                    label: 'SD 480p MP4',
                    format: 'mp4',
                    height: 480,
                  });
                }
                if (sources.length > 0) {
                  return await buildStandardResult({
                    title: `RedGIFs ${gif.id || cid}`,
                    author: gif.userName ? `@${gif.userName}` : 'RedGIFs',
                    duration: gif.duration ? String(gif.duration) : '',
                    thumbnail: gif.urls.poster || '',
                    platform: 'redgifs',
                    sourceUrl: rawUrl,
                    sources,
                    referer: 'https://www.redgifs.com/',
                  });
                }
              }
            }
          }
        }
      }
    } catch (_) {}
  }

  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'RedGIFs Video',
        author: info.uploader || 'RedGIFs',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: 'redgifs',
        sourceUrl: rawUrl,
        sources,
        referer: 'https://www.redgifs.com/',
      });
    }
  }

  throw new Error('Could not extract video stream from this RedGIFs link.');
}

function isXhamsterUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('xhamster');
  } catch (_) {
    return false;
  }
}

function isXvideosUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('xvideos') || h.includes('xnxx');
  } catch (_) {
    return false;
  }
}

async function analyzeXhamsterOrXvideos(rawUrl) {
  logFetch('info', 'Executing adult tube adapter for Fetch Media', { url: rawUrl });
  const info = await extractViaYtDlp(rawUrl);
  if (info) {
    const sources = convertYtDlpInfoToSources(info, rawUrl);
    if (sources.length > 0) {
      return await buildStandardResult({
        title: info.title || 'Adult Video',
        author: info.uploader || 'Video Hosting',
        duration: info.duration ? String(info.duration) : '',
        thumbnail: info.thumbnail || '',
        platform: isXhamsterUrl(rawUrl) ? 'xhamster' : 'xvideos',
        sourceUrl: rawUrl,
        sources,
      });
    }
  }

  try {
    const res = await fetch(rawUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const html = await res.text();
      const sources = [];
      const titleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i) || html.match(/<title>(.*?)<\/title>/i);
      const thumbMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);

      const highMatch = html.match(/html5player\.setVideoUrlHigh\s*\(\s*['"]([^'"]+)['"]\s*\)/i);
      const lowMatch = html.match(/html5player\.setVideoUrlLow\s*\(\s*['"]([^'"]+)['"]\s*\)/i);
      const hlsMatch = html.match(/html5player\.setVideoHLS\s*\(\s*['"]([^'"]+)['"]\s*\)/i);

      if (highMatch) {
        sources.push({ url: highMatch[1], quality: '720p', label: '720p High Definition MP4', format: 'mp4', height: 720 });
      }
      if (lowMatch) {
        sources.push({ url: lowMatch[1], quality: '480p', label: '480p Standard Definition MP4', format: 'mp4', height: 480 });
      }
      if (hlsMatch) {
        sources.push({ url: hlsMatch[1], quality: 'HLS', label: 'HLS Master Stream', format: 'm3u8', height: 1080 });
      }

      if (sources.length > 0) {
        return await buildStandardResult({
          title: (titleMatch ? titleMatch[1] : 'Adult Video').replace(/-\s*XVIDEOS\.COM/i, '').trim(),
          author: isXhamsterUrl(rawUrl) ? 'xHamster' : 'XVideos',
          duration: '',
          thumbnail: thumbMatch ? thumbMatch[1] : '',
          platform: isXhamsterUrl(rawUrl) ? 'xhamster' : 'xvideos',
          sourceUrl: rawUrl,
          sources,
        });
      }
    }
  } catch (_) {}

  throw new Error('Could not extract video stream from this website.');
}

// ============================================================================
// 4. Existing Video Host & Platform Adapters (JW Player, Filecoster, Slicedrive, USCinema, TeraBox, MEGA, PimpBunny, etc.)
// ============================================================================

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
    throw new Error(
      lastStatus === 403
        ? `${isFilecoster ? 'filecoster' : 'jwplyr'} stream page returned HTTP 403`
        : `${isFilecoster ? 'filecoster' : 'jwplyr'} direct MP4 stream URL not found`
    );
  }

  return await buildStandardResult({
    title: cleanTitle,
    author: isFilecoster ? 'FILECOSTER' : 'JWPLYR',
    duration: '',
    thumbnail,
    platform: isFilecoster ? 'filecoster' : 'jwplyr',
    sourceUrl: url,
    sources: [
      { url: videoUrl, quality: 'Original', label: 'Original Source Master (MP4)', format: 'mp4', height: 1080 },
      { url: videoUrl, quality: '1080p', label: 'MP4 1080p (High Definition)', format: 'mp4', height: 1080 },
      { url: videoUrl, quality: '480p', label: 'MP4 480p (Standard Definition)', format: 'mp4', height: 480 },
    ],
    referer: isFilecoster ? 'https://filecoster.com/' : 'https://jwplyr.com/',
  });
}

function isSpankbangUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'spankbang.com' || h.endsWith('.spankbang.com');
  } catch (_) {
    return false;
  }
}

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
    const rankOrder = { '4k': 2160, '2160p': 2160, '2k': 1440, '1440p': 1440, '1080p': 1080, '720p': 720, '480p': 480, '320p': 320, '240p': 240 };
    const sortedKeys = Object.keys(data).sort((a, b) => (rankOrder[b.toLowerCase()] || 0) - (rankOrder[a.toLowerCase()] || 0));
    for (const q of sortedKeys) {
      const urls = data[q];
      const qClean = q.toLowerCase();
      const normQ = (qClean === '4k' || qClean === '2160p') ? '2160p' : (qClean === '2k' || qClean === '1440p') ? '1440p' : qClean;
      const h = (normQ === '2160p') ? 2160 : (normQ === '1440p') ? 1440 : (normQ === '1080p') ? 1080 : (normQ === '720p') ? 720 : 480;
      const displayTag = normQ === '2160p' ? '4K 2160P' : normQ === '1440p' ? '2K 1440P' : normQ === '1080p' ? 'HD 1080P' : normQ === '720p' ? 'HD 720P' : `SD ${normQ.toUpperCase()}`;
      const label = normQ === '2160p' ? 'MP4 2160p (4K Ultra HD)' : normQ === '1440p' ? 'MP4 1440p (2K Quad HD)' : normQ === '1080p' ? 'MP4 1080p (Full HD)' : normQ === '720p' ? 'MP4 720p (High Definition)' : `MP4 ${normQ}`;
      const uList = Array.isArray(urls) ? urls : [urls];
      for (const u of uList) {
        if (u && typeof u === 'string' && u.startsWith('http') && !sources.some(s => s.url === u)) {
          sources.push({ url: u, quality: normQ, displayTag, label, format: u.includes('.m3u8') ? 'm3u8' : 'mp4', height: h });
        }
      }
    }
  } catch (_) {}

  const resRegex = /(?:const|var|let)?\s*stream_url_(4k|2k|1440p|1080p|720p|480p|320p|240p)\s*[:=]\s*['"]([^'"]+)['"]/gi;
  for (const m of html.matchAll(resRegex)) {
    const rawQ = m[1].toLowerCase();
    const u = m[2];
    const normQ = (rawQ === '4k' || rawQ === '2160p') ? '2160p' : (rawQ === '2k' || rawQ === '1440p') ? '1440p' : rawQ;
    const h = (normQ === '2160p') ? 2160 : (normQ === '1440p') ? 1440 : (normQ === '1080p') ? 1080 : (normQ === '720p') ? 720 : 480;
    const displayTag = normQ === '2160p' ? '4K 2160P' : normQ === '1440p' ? '2K 1440P' : normQ === '1080p' ? 'HD 1080P' : normQ === '720p' ? 'HD 720P' : `SD ${normQ.toUpperCase()}`;
    const label = normQ === '2160p' ? 'MP4 2160p (4K Ultra HD)' : normQ === '1440p' ? 'MP4 1440p (2K Quad HD)' : normQ === '1080p' ? 'MP4 1080p (Full HD)' : normQ === '720p' ? 'MP4 720p (High Definition)' : `MP4 ${normQ}`;
    if (!sources.some(s => s.url === u)) {
      sources.push({ url: u, quality: normQ, displayTag, label, format: u.includes('.m3u8') ? 'm3u8' : 'mp4', height: h });
    }
  }

  if (sources.length === 0) return null;

  return {
    title: (titleMatch ? titleMatch[1] : 'SpankBang Video').replace(/\s*-\s*SpankBang/i, '').trim(),
    thumbnail: thumbMatch ? thumbMatch[1] : '',
    sources,
  };
}

function isPornhubUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'pornhub.com' || h.endsWith('.pornhub.com');
  } catch (_) {
    return false;
  }
}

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

function isSlicedriveUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h.includes('slicedrive.my.id');
  } catch (_) {
    return false;
  }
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
      { url: item.cdn, quality: 'Original', format: 'mp4', height: 1080 },
      { url: item.cdn, quality: '1080p', format: 'mp4', height: 1080 },
      { url: item.cdn, quality: '480p', format: 'mp4', height: 480 },
    ],
  });
}

function isUscinemaUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h.includes('uscinema.space');
  } catch (_) {
    return false;
  }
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
      { url: directVideoUrl, quality: 'Original', format: 'mp4', height: 1080 },
      { url: directVideoUrl, quality: '1080p', format: 'mp4', height: 1080 },
      { url: directVideoUrl, quality: '480p', format: 'mp4', height: 480 },
    ],
  });
}

function isPikPakUrl(rawUrl) {
  return terapikpakProvider.isPikPakUrl(rawUrl);
}

async function analyzePikPak(rawUrl) {
  let parsed;
  try {
    parsed = terapikpakProvider.parsePikPakShare(rawUrl);
  } catch (err) {
    const outErr = new Error(err.message || 'Invalid PikPak link.');
    outErr.code = 'INVALID_URL';
    outErr.status = 400;
    throw outErr;
  }

  let browse = await terapikpakProvider.browsePikPak({ url: rawUrl });
  if (browse && browse.requirePassword) {
    const err = new Error('This PikPak share is password protected. Open it in TerapikPak Downloader to enter the password.');
    err.code = 'PASSWORD_REQUIRED';
    err.status = 403;
    throw err;
  }

  const passCodeToken = browse?.passCodeToken || '';
  let targetFiles = Array.isArray(browse?.files) ? browse.files : [];

  // If URL points to a specific fileId (often 3rd segment or inside subfolder), resolve it directly first
  if (parsed.fileId) {
    try {
      const directInfo = await terapikpakProvider.getPikPakFileInfo({
        shareId: parsed.shareId,
        fileId: parsed.fileId,
        passCodeToken,
      });
      if (directInfo && directInfo.downloadUrl) {
        const sources = [];
        const seenUrls = new Set();
        const medias = Array.isArray(directInfo.medias) ? directInfo.medias : [];
        for (const m of medias) {
          if (!m.url || seenUrls.has(m.url)) continue;
          seenUrls.add(m.url);
          sources.push({
            url: m.url,
            quality: m.quality || (m.height ? `${m.height}p` : 'HD'),
            label: `${m.quality || 'Stream'} (${m.resolution || directInfo.sizeFormatted || 'MP4'})`,
            format: 'mp4',
            height: Number(m.height) || 720,
            filesize: directInfo.size || null,
          });
        }
        if (directInfo.webContentLink && !seenUrls.has(directInfo.webContentLink)) {
          sources.unshift({
            url: directInfo.webContentLink,
            quality: 'Original',
            label: `Original File (${directInfo.sizeFormatted || 'MP4'})`,
            format: 'mp4',
            height: 1080,
            filesize: directInfo.size || null,
          });
        }
        if (sources.length === 0 && directInfo.downloadUrl) {
          sources.push({
            url: directInfo.downloadUrl,
            quality: 'Original',
            label: `Original (${directInfo.sizeFormatted || 'MP4'})`,
            format: 'mp4',
            height: 1080,
            filesize: directInfo.size || null,
          });
        }
        return await buildStandardResult({
          title: (directInfo.name || browse?.shareTitle || 'PikPak Video').replace(/\.[^.]+$/, ''),
          author: 'PikPak',
          thumbnail: directInfo.thumbnail || '',
          platform: 'pikpak',
          sourceUrl: rawUrl,
          referer: '',
          sources,
        });
      }
    } catch (_) {
      // Fallback to browsing folder hierarchy (some PikPak URLs encode parent chain / folder id in 3rd segment)
    }
  }

  // If root/target folder has only subfolders and no files, traverse up to 3 subfolders to find media files
  if (targetFiles.length === 0 && Array.isArray(browse?.folders) && browse.folders.length > 0) {
    for (const sub of browse.folders.slice(0, 3)) {
      try {
        const subRes = await terapikpakProvider.browsePikPak({
          shareId: parsed.shareId,
          parentId: sub.id,
          pwd: parsed.pwd || '',
        });
        if (Array.isArray(subRes?.files) && subRes.files.length > 0) {
          targetFiles = subRes.files;
          browse = { ...browse, ...subRes, passCodeToken: subRes.passCodeToken || passCodeToken };
          break;
        }
      } catch (_) {}
    }
  }

  const videoFiles = targetFiles.filter(
    f =>
      String(f.mimeType || '').startsWith('video/') ||
      /\.(mp4|mkv|mov|avi|webm|ts|m4v|3gp|flv)$/i.test(String(f.name || ''))
  );
  const candidates = videoFiles.length > 0 ? videoFiles : targetFiles.slice(0, 8);

  const resolvedFiles = [];
  for (const f of candidates.slice(0, 6)) {
    try {
      const info = await terapikpakProvider.getPikPakFileInfo({
        shareId: parsed.shareId,
        fileId: f.id,
        passCodeToken: browse?.passCodeToken || passCodeToken,
      });
      if (info && info.downloadUrl) {
        resolvedFiles.push(info);
      }
    } catch (_) {}
  }

  if (resolvedFiles.length === 1) {
    const only = resolvedFiles[0];
    const sources = [];
    const seen = new Set();
    if (only.webContentLink) {
      seen.add(only.webContentLink);
      sources.push({
        url: only.webContentLink,
        quality: 'Original',
        label: `Original (${only.sizeFormatted || 'MP4'})`,
        format: 'mp4',
        height: 1080,
        filesize: only.size || null,
      });
    }
    for (const m of Array.isArray(only.medias) ? only.medias : []) {
      if (!m.url || seen.has(m.url)) continue;
      seen.add(m.url);
      sources.push({
        url: m.url,
        quality: m.quality || (m.height ? `${m.height}p` : 'HD'),
        label: `${m.quality || 'HD'} (${m.resolution || only.sizeFormatted || 'MP4'})`,
        format: 'mp4',
        height: Number(m.height) || 720,
        filesize: only.size || null,
      });
    }
    if (sources.length === 0 && only.downloadUrl) {
      sources.push({
        url: only.downloadUrl,
        quality: 'Original',
        label: `Original (${only.sizeFormatted || 'MP4'})`,
        format: 'mp4',
        height: 1080,
        filesize: only.size || null,
      });
    }
    return await buildStandardResult({
      title: (only.name || browse?.shareTitle || 'PikPak Video').replace(/\.[^.]+$/, ''),
      author: 'PikPak',
      thumbnail: only.thumbnail || '',
      platform: 'pikpak',
      sourceUrl: rawUrl,
      referer: '',
      sources,
    });
  }

  if (resolvedFiles.length > 1) {
    const sources = resolvedFiles.map((rf, idx) => {
      const bestUrl = rf.webContentLink || rf.downloadUrl || rf.medias?.[0]?.url || '';
      const cleanBase = String(rf.name || `pikpak_${idx + 1}`).replace(/\.[^.]+$/, '');
      return {
        id: `pikpak_${rf.fileId || idx}`,
        url: bestUrl,
        quality: cleanBase,
        displayTag: 'VIDEO',
        label: `${rf.name} (${rf.sizeFormatted || 'MP4'})`,
        format: 'mp4',
        filename: `${cleanBase}.mp4`,
        height: Number(rf.medias?.[0]?.height) || 720,
        filesize: rf.size || null,
      };
    }).filter(s => s.url);

    return await buildStandardResult({
      title: browse?.shareTitle || 'PikPak Shared Files',
      author: 'PikPak',
      thumbnail: resolvedFiles[0].thumbnail || '',
      platform: 'pikpak',
      sourceUrl: rawUrl,
      referer: '',
      sources,
      customVariants: true,
    });
  }

  const err = new Error('No downloadable video files found inside this PikPak link. Try opening subfolders in TerapikPak Downloader.');
  err.code = 'NO_MEDIA_FOUND';
  err.status = 404;
  throw err;
}

function isTeraboxUrl(rawUrl) {
  return terapikpakProvider.isTeraBoxUrl(rawUrl);
}

function extractTeraboxSurl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.searchParams.has('surl')) return u.searchParams.get('surl');
    const pathSeg = u.pathname.replace(/\/+$/, '');
    const m = pathSeg.match(/\/s\/(?:1)?([a-zA-Z0-9_-]+)/);
    if (m) return m[1];
    return pathSeg.split('/').filter(Boolean).pop() || '';
  } catch (_) {
    return '';
  }
}

async function analyzeTerabox(rawUrl) {
  const surl = extractTeraboxSurl(rawUrl);
  if (!surl) {
    const err = new Error('Invalid TeraBox link. Could not extract share identifier.');
    err.code = 'INVALID_URL';
    err.status = 400;
    throw err;
  }

  let pathParam = '';
  let pwdParam = '';
  try {
    const u = new URL(rawUrl);
    if (u.searchParams.has('path')) pathParam = u.searchParams.get('path');
    else if (u.searchParams.has('dir')) pathParam = u.searchParams.get('dir');
    if (u.searchParams.has('pwd')) pwdParam = u.searchParams.get('pwd');
  } catch (_) {}

  // 1. Primary resilient TeraBox resolution using TerapikPak provider (handles cookies, jsToken, __INITIAL_STATE__, subfolders & M3U8_AUTO_480)
  try {
    let tb = await terapikpakProvider.browseTeraBox({ url: rawUrl, surl: surl.replace(/^1/, ''), dir: pathParam, pwd: pwdParam });
    if (tb && tb.requirePassword) {
      const pErr = new Error('This TeraBox share requires a password. Open it in TerapikPak Downloader to enter the password.');
      pErr.code = 'PASSWORD_REQUIRED';
      pErr.status = 403;
      throw pErr;
    }

    let files = Array.isArray(tb?.files) ? tb.files : [];
    const pickVideos = (arr) =>
      arr.filter(
        f =>
          String(f.mimeType || '').startsWith('video/') ||
          /\.(mp4|mkv|mov|avi|webm|ts|m4v|3gp|flv)$/i.test(String(f.name || ''))
      );

    let videoFiles = pickVideos(files);
    // If folder root only has subfolders, descend once into the first subfolder to locate videos
    if (videoFiles.length === 0 && Array.isArray(tb?.folders) && tb.folders.length > 0) {
      for (const sub of tb.folders.slice(0, 3)) {
        try {
          const subTb = await terapikpakProvider.browseTeraBox({
            url: rawUrl,
            surl: tb.surl || surl.replace(/^1/, ''),
            dir: sub.path,
            pwd: pwdParam,
          });
          const subVids = pickVideos(subTb?.files || []);
          if (subVids.length > 0) {
            tb = subTb;
            videoFiles = subVids;
            break;
          }
        } catch (_) {}
      }
    }

    if (videoFiles.length > 0) {
      const sharePageUrl = `https://www.1024tera.com/wap/share/filelist?surl=${encodeURIComponent(tb.surl || surl.replace(/^1/, ''))}${tb.currentDir ? `&path=${encodeURIComponent(tb.currentDir)}` : ''}`;
      const sources = [];
      for (let i = 0; i < videoFiles.length; i++) {
        const f = videoFiles[i];
        const fileName = f.name || `terabox_${i + 1}.mp4`;
        const cleanName = fileName.replace(/\.[^.]+$/, '');
        const mediaUrl = f.streamUrl || '';
        if (!mediaUrl) continue;

        if (videoFiles.length === 1) {
          sources.push({
            url: mediaUrl,
            quality: '480p (iOS MP4)',
            label: `${fileName} (${f.sizeFormatted || 'MP4'})`,
            format: 'mp4',
            height: 480,
            filesize: f.size || null,
          });
        } else {
          sources.push({
            id: `tera_${f.id || i}`,
            url: mediaUrl,
            quality: cleanName,
            displayTag: 'VIDEO',
            label: `${fileName} (${f.sizeFormatted || 'MP4'})`,
            format: 'mp4',
            filename: `${cleanName}.mp4`,
            height: 480,
            filesize: f.size || null,
          });
        }
      }

      if (sources.length > 0) {
        const folderTitle =
          (pathParam ? pathParam.split('/').filter(Boolean).pop() : '') ||
          (videoFiles.length === 1 ? videoFiles[0].name.replace(/\.[^.]+$/, '') : 'TeraBox Shared Videos');
        return await buildStandardResult({
          title: folderTitle,
          author: 'TeraBox',
          thumbnail: videoFiles[0].thumbnail || '',
          platform: 'terabox',
          sourceUrl: rawUrl,
          referer: sharePageUrl,
          sources,
          customVariants: sources.length > 1,
        });
      }
    }
  } catch (err) {
    if (err?.code === 'PASSWORD_REQUIRED') throw err;
  }

  // 2. Fallback direct SSR __INITIAL_STATE__ inspection (single file / sharing/link edge cases)
  try {
    const cleanSurl = surl.replace(/^1/, '');
    const candidateUrls = [
      rawUrl,
      `https://www.1024tera.com/wap/share/filelist?surl=${encodeURIComponent(cleanSurl)}${pathParam ? `&path=${encodeURIComponent(pathParam)}` : ''}`,
      `https://www.terabox.com/sharing/link?surl=${encodeURIComponent(cleanSurl)}`,
    ];

    let state = null;
    let finalShareUrl = rawUrl;
    for (const sUrl of candidateUrls) {
      try {
        const sRes = await fetch(sUrl, {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
          signal: AbortSignal.timeout(10000),
        });
        if (sRes.ok) {
          const html = await sRes.text();
          const stateMatch = html.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});/);
          if (stateMatch) {
            state = JSON.parse(stateMatch[1]);
            finalShareUrl = sUrl;
            break;
          }
        }
      } catch (_) {}
    }

    if (state) {
      const share = state.pinia?.share || state.share;
      const shareInfo = share?.shareInfo || state.shareInfo || share;
      const shareid = shareInfo?.shareid;
      const uk = shareInfo?.uk;
      const sign = shareInfo?.sign;
      const timestamp = shareInfo?.timestamp;
      const folderTitle =
        shareInfo?.fileInfo?.server_filename ||
        (pathParam ? pathParam.split('/').filter(Boolean).pop() : '') ||
        shareInfo?.title ||
        'TeraBox Files';
      const rootThumb = shareInfo?.head_url || '';

      let fileList = [];
      if (Array.isArray(share?.shareFiles) && share.shareFiles.length > 0) {
        fileList = share.shareFiles;
      }
      if (fileList.length === 0 && share?.currentFile) {
        fileList = [share.currentFile];
      }

      const videoFiles = fileList.filter(
        f =>
          f.category === 1 ||
          String(f.server_filename || '').match(/\.(mp4|mkv|mov|avi|webm|ts|m4v|3gp|flv)$/i)
      );

      if (videoFiles.length > 0) {
        const sources = [];
        for (let i = 0; i < videoFiles.length; i++) {
          const f = videoFiles[i];
          const fileName = f.server_filename || `video_${i + 1}.mp4`;
          const cleanName = fileName.replace(/\.[^.]+$/, '');
          const sizeStr = formatSize(f.size);

          let mediaUrl = f.dlink || f.download_url || f.direct_link;
          if (!mediaUrl && shareid && uk && sign && timestamp && f.fs_id) {
            mediaUrl = `https://www.1024tera.com/share/streaming?app_id=250528&web=1&channel=dubox&clienttype=0&type=M3U8_AUTO_480&shareid=${shareid}&uk=${uk}&sign=${sign}&timestamp=${timestamp}&fid=${f.fs_id}`;
          }

          if (mediaUrl) {
            sources.push({
              id: `tera_${f.fs_id || i}`,
              url: mediaUrl,
              quality: cleanName,
              displayTag: 'VIDEO',
              label: `${fileName} (${sizeStr || 'HD'})`,
              format: 'mp4',
              filename: `${cleanName}.mp4`,
              height: 480,
              filesize: f.size || null,
            });
          }
        }

        if (sources.length > 0) {
          const firstThumb = videoFiles[0].thumbs?.url3 || videoFiles[0].thumbs?.url2 || videoFiles[0].thumbs?.url1 || rootThumb;
          return await buildStandardResult({
            title: folderTitle,
            author: 'TeraBox',
            thumbnail: firstThumb,
            platform: 'terabox',
            sourceUrl: rawUrl,
            referer: finalShareUrl,
            sources,
            customVariants: true,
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

function isMegaUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'mega.nz' || h.endsWith('.mega.nz') || h === 'mega.io' || h.endsWith('.mega.io') || h.includes('mega.co.nz');
  } catch (_) {
    return false;
  }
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
      { url: downloadUrl, quality: 'Original', label: `Original Master (${formatSize(fileData.s) || 'Direct'})`, format: ext, height: 1080 },
      { url: downloadUrl, quality: '1080p', label: '1080p (High Definition)', format: ext, height: 1080 },
      { url: downloadUrl, quality: '480p', label: '480p (Standard Definition)', format: ext, height: 480 },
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
    let height = 720;
    if (su.includes('1440p')) { q = '1440p'; label = '1440p QHD'; height = 1440; }
    else if (su.includes('1080p')) { q = '1080p'; label = '1080p FHD'; height = 1080; }
    else if (su.includes('720p')) { q = '720p'; label = '720p HD'; height = 720; }
    else if (su.includes('480p')) { q = '480p'; label = '480p SD'; height = 480; }
    else if (su.includes('360p')) { q = '360p'; label = '360p SD'; height = 360; }

    sources.push({
      url: su,
      quality: q,
      label,
      format: su.includes('.m3u8') ? 'm3u8' : 'mp4',
      height,
    });
  }

  if (sources.length === 0) {
    const err = new Error('Could not locate downloadable video streams for this PimpBunny page.');
    err.code = 'NO_STREAMS_FOUND';
    err.status = 404;
    throw err;
  }

  return await buildStandardResult({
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

// ============================================================================
// 5. Universal HTML5, Player Frameworks, and OpenGraph Parser
// ============================================================================

function parseUniversalHtml(html, baseUrl) {
  let jwTitle = null;
  let jwThumb = null;
  const sources = [];

  // 1a. PLAYER_CONFIG / playerConfig (e.g. vdohide, bobateam, vdohls, etc.)
  const playerConfigMatch = html.match(/(?:window\.)?(?:PLAYER_CONFIG|playerConfig)\s*=\s*(\{[\s\S]*?\});/i);
  if (playerConfigMatch) {
    try {
      const pc = JSON.parse(playerConfigMatch[1]);
      if (pc && pc.vdoId) {
        const plHost = (pc.node && pc.node.playlist) || pc.playlist || pc.nodeUrl;
        if (plHost) {
          const cleanHost = String(plHost).replace(/^https?:\/\//, '').replace(/\/+$/, '');
          sources.push({
            url: `https://${cleanHost}/${encodeURIComponent(pc.vdoId)}/playlist.m3u8`,
            quality: 'HLS',
            format: 'm3u8',
            height: 1080,
          });
        }
        if (pc.node && pc.node.static && !jwThumb) {
          jwThumb = `https://${String(pc.node.static).replace(/^https?:\/\//, '').replace(/\/+$/, '')}/thumb/${encodeURIComponent(pc.vdoId)}/poster.jpg`;
        }
      }
    } catch (_) {}
  }

  // 1b. Dean Edwards Packed JavaScript unpacker (eval(function(p,a,c,k,e,r/d)...))
  const packedMatch = html.match(/eval\(function\(p,a,c,k,e,[rd]\)\{[\s\S]*?\}\s*\((['"][\s\S]*?['"]\s*,\s*\d+\s*,\s*\d+\s*,\s*['"][^'"]*['"]\.split\(['"]\|['"]\))\s*\)\)/i);
  if (packedMatch) {
    try {
      const rawArgs = packedMatch[1];
      const pArg = rawArgs.match(/^(['"])([\s\S]*?)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])([\s\S]*?)\5\.split/);
      if (pArg) {
        const rawP = pArg[2];
        const a = parseInt(pArg[3], 10);
        const c = parseInt(pArg[4], 10);
        const k = pArg[6].split('|');
        const p = unpackDeanEdwards(rawP, a, c, k);
        const unpackedSources = p.matchAll(/(?:file|src|source|url)\s*:\s*["']([^"']+\.(?:mp4|m3u8|webm)[^"']*)["']/gi);
        for (const us of unpackedSources) {
          const u = new URL(us[1], baseUrl).toString();
          if (!sources.some(s => s.url === u)) {
            sources.push({
              url: u,
              quality: 'Original',
              format: u.includes('.m3u8') ? 'm3u8' : 'mp4',
            });
          }
        }
        if (!jwThumb) {
          const posterM = p.match(/(?:poster|image|thumb|thumbnail)\s*:\s*["']([^"']+\.(?:jpg|png|webp|jpeg)[^"']*)["']/i);
          if (posterM) {
            jwThumb = new URL(posterM[1], baseUrl).toString();
          }
        }
      }
    } catch (_) {}
  }

  // 1c. Data attributes scanner (data-src, data-video, data-url, data-hls, data-file, data-stream)
  const dataAttrMatches = html.matchAll(/(?:data-src|data-video|data-url|data-hls|data-file|data-stream|data-video-url|data-mp4)=["']([^"']+\.(?:mp4|m3u8|webm|mpd)[^"']*)["']/gi);
  for (const dam of dataAttrMatches) {
    try {
      const rawSrc = dam[1].trim();
      if (!rawSrc.startsWith('blob:') && !rawSrc.startsWith('data:')) {
        const u = new URL(rawSrc, baseUrl).toString();
        if (!sources.some(s => s.url === u)) {
          sources.push({
            url: u,
            quality: 'Original',
            format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : (u.includes('.webm') ? 'webm' : 'mp4')),
          });
        }
      }
    } catch (_) {}
  }

  // 1d. Base64 encoded video sources (aHR0c = http)
  const b64Matches = html.matchAll(/(?:file|source|src|url|stream|playback)\s*[:=]\s*["'](aHR0c[a-zA-Z0-9+/=]{10,})["']/gi);
  for (const b64m of b64Matches) {
    try {
      const decoded = Buffer.from(b64m[1], 'base64').toString('utf8');
      if (/^https?:\/\/[^\s"']+\.(?:mp4|m3u8|webm)/i.test(decoded)) {
        if (!sources.some(s => s.url === decoded)) {
          sources.push({
            url: decoded,
            quality: 'Original',
            format: decoded.includes('.m3u8') ? 'm3u8' : 'mp4',
          });
        }
      }
    } catch (_) {}
  }

  // 1e. Explicit JS media variable declarations
  const jsVarMatches = html.matchAll(/(?:const|var|let)\s+(?:video_url|videoUrl|hls_url|hlsUrl|stream_url|streamUrl|mediaUrl)\s*=\s*["']([^"']+\.(?:mp4|m3u8|webm)[^"']*)["']/gi);
  for (const jvm of jsVarMatches) {
    try {
      const u = new URL(jvm[1].trim(), baseUrl).toString();
      if (!sources.some(s => s.url === u)) {
        sources.push({
          url: u,
          quality: 'Original',
          format: u.includes('.m3u8') ? 'm3u8' : 'mp4',
        });
      }
    } catch (_) {}
  }

  // 1f. VIDEO_BASE pattern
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
          height: 1080,
        });
      }
    } catch (_) {}
  }

  // 2. JW Player setup (Dedicated JW Player parser)
  try {
    const jwSync = parseJwPlayerFromHtmlSync(html, baseUrl);
    if (jwSync && jwSync.sources && jwSync.sources.length > 0) {
      if (jwSync.title) jwTitle = jwSync.title;
      if (jwSync.thumbnail) jwThumb = jwSync.thumbnail;
      for (const s of jwSync.sources) {
        if (!sources.some(existing => existing.url === s.url)) {
          sources.push(s);
        }
      }
    }
  } catch (_) {}

  // 3. Modern Web Player frameworks: DPlayer, Playerjs, Clappr, Artplayer, Video.js
  const dplayerMatch = html.match(/new\s+DPlayer\s*\(\s*\{[\s\S]*?url\s*:\s*["']([^"']+)["']/i);
  if (dplayerMatch) {
    const u = new URL(dplayerMatch[1], baseUrl).toString();
    sources.push({ url: u, quality: 'Original', format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : 'mp4'), height: 1080 });
  }
  const playerjsMatch = html.match(/new\s+Playerjs\s*\(\s*\{[\s\S]*?file\s*:\s*["']([^"']+)["']/i);
  if (playerjsMatch) {
    const u = new URL(playerjsMatch[1], baseUrl).toString();
    sources.push({ url: u, quality: 'Original', format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : 'mp4'), height: 1080 });
  }
  const clapprMatch = html.match(/new\s+Clappr\.Player\s*\(\s*\{[\s\S]*?source\s*:\s*["']([^"']+)["']/i);
  if (clapprMatch) {
    const u = new URL(clapprMatch[1], baseUrl).toString();
    sources.push({ url: u, quality: 'Original', format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : 'mp4'), height: 1080 });
  }
  const artplayerMatch = html.match(/new\s+Artplayer\s*\(\s*\{[\s\S]*?url\s*:\s*["']([^"']+)["']/i);
  if (artplayerMatch) {
    const u = new URL(artplayerMatch[1], baseUrl).toString();
    sources.push({ url: u, quality: 'Original', format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : 'mp4'), height: 1080 });
  }

  // 4. Check <video src="...">
  const vSrcMatch = html.match(/<video[^>]*src=["']([^"']+)["']/i);
  if (vSrcMatch && !vSrcMatch[1].startsWith('blob:') && !vSrcMatch[1].startsWith('data:')) {
    const u = new URL(vSrcMatch[1], baseUrl).toString();
    sources.push({ url: u, quality: 'Original', format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : 'mp4'), height: 1080 });
  }

  // 5. Check <source src="..." ...>
  const sourceMatches = html.matchAll(/<source[^>]*src=["']([^"']+)["'][^>]*>/gi);
  for (const sm of sourceMatches) {
    const tag = sm[0];
    const src = sm[1];
    if (src.startsWith('blob:') || src.startsWith('data:')) continue;
    const qMatch = tag.match(/data-quality=["']([^"']+)["']/i) || tag.match(/quality=["']([^"']+)["']/i) || tag.match(/size=["']([^"']+)["']/i);
    const typeMatch = tag.match(/type=["']([^"']+)["']/i);
    const isM3u8 = src.includes('.m3u8') || (typeMatch && typeMatch[1].includes('mpegurl'));
    const isMpd = src.includes('.mpd') || (typeMatch && typeMatch[1].includes('dash'));
    const isWebm = src.includes('.webm') || (typeMatch && typeMatch[1].includes('webm'));
    const qStr = qMatch ? qMatch[1] : (isM3u8 ? 'HLS' : isMpd ? 'DASH' : 'Original');
    const h = parseInt(qStr, 10) || (qStr.toLowerCase().includes('4k') ? 2160 : qStr.toLowerCase().includes('1080') ? 1080 : 720);

    sources.push({
      url: new URL(src, baseUrl).toString(),
      quality: qStr,
      format: isM3u8 ? 'm3u8' : (isMpd ? 'mpd' : (isWebm ? 'webm' : 'mp4')),
      height: h,
    });
  }

  // 6. Check JSON-LD VideoObject
  const jsonLdMatches = html.matchAll(/<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi);
  for (const jm of jsonLdMatches) {
    try {
      const ld = JSON.parse(jm[1]);
      const obj = ld['@type'] === 'VideoObject' ? ld : (ld['@graph']?.find(g => g['@type'] === 'VideoObject'));
      if (obj && obj.contentUrl && typeof obj.contentUrl === 'string') {
        const u = new URL(obj.contentUrl, baseUrl).toString();
        if (!sources.some(s => s.url === u)) {
          sources.push({
            url: u,
            quality: 'Original',
            format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : 'mp4'),
            height: 1080,
          });
        }
      }
    } catch (_) {}
  }

  // 6b. Schema.org Microdata: <meta itemprop="contentURL" ...> and <meta itemprop="thumbnailUrl" ...>
  const metaContentUrl = html.match(/<meta[^>]+itemprop=["']contentURL["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+itemprop=["']contentURL["']/i);
  if (metaContentUrl) {
    let rawVal = metaContentUrl[1].trim().replace(/&#038;|&amp;/g, '&');
    try {
      const parsedU = new URL(rawVal, baseUrl);
      const mParam = parsedU.searchParams.get('mediaURL') || parsedU.searchParams.get('mediaUrl') || parsedU.searchParams.get('file');
      if (mParam && (mParam.startsWith('http://') || mParam.startsWith('https://'))) {
        rawVal = mParam;
      }
    } catch (_) {}
    if (!rawVal.startsWith('blob:') && !rawVal.startsWith('data:')) {
      const u = new URL(rawVal, baseUrl).toString();
      if (!sources.some(s => s.url === u)) {
        sources.push({
          url: u,
          quality: 'Original',
          format: u.includes('.m3u8') || u.includes('/player?') ? 'm3u8' : 'mp4',
          height: 720,
        });
      }
    }
  }
  const metaThumb = html.match(/<meta[^>]+itemprop=["']thumbnailUrl["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+itemprop=["']thumbnailUrl["']/i);
  if (metaThumb && !jwThumb) {
    let cleanThumb = metaThumb[1].trim().replace(/&#038;|&amp;/g, '&');
    try {
      const parsedT = new URL(cleanThumb, baseUrl);
      const imgParam = parsedT.searchParams.get('image');
      if (imgParam && (imgParam.startsWith('http://') || imgParam.startsWith('https://'))) {
        cleanThumb = imgParam;
      }
    } catch (_) {}
    jwThumb = new URL(cleanThumb, baseUrl).toString();
  }

  // 6c. Explicit DOM video.src assignment (e.g. abplayer.xyz: video.src = "stream.php?id=...")
  const videoSrcAssign = html.match(/video\.src\s*=\s*["']([^"']+)["']/i);
  if (videoSrcAssign) {
    const u = new URL(videoSrcAssign[1].trim(), baseUrl).toString();
    if (!sources.some(s => s.url === u)) {
      sources.push({ url: u, quality: 'Original', format: u.includes('.m3u8') ? 'm3u8' : 'mp4', height: 720 });
    }
  }

  // 6d. Cyberlumina & player master URLs (PLAYER_MASTER_URL, master link preload)
  const masterUrlM = html.match(/PLAYER_MASTER_URL\s*=\s*["']([^"']+)["']/i) ||
    html.match(/<link[^>]+as=["']fetch["'][^>]+href=["']([^"']+\/master\/[^"']+)["']/i);
  if (masterUrlM) {
    const mUrl = masterUrlM[1].replaceAll('\\/', '/').replace(/\\/g, '');
    const u = new URL(mUrl, baseUrl).toString();
    if (!sources.some(s => s.url === u)) {
      sources.push({ url: u, quality: 'HLS', format: 'm3u8', height: 720 });
    }
  }

  // 7. Check OpenGraph Video & Twitter Player Stream
  const ogVid =
    html.match(/<meta\s+property=["']og:video(?::url|:secure_url)?["']\s+content=["'](.*?)["']/i) ||
    html.match(/<meta\s+name=["']twitter:player:stream["']\s+content=["'](.*?)["']/i);
  if (ogVid && !sources.some(s => s.url === ogVid[1])) {
    const u = new URL(ogVid[1], baseUrl).toString();
    sources.push({
      url: u,
      quality: 'Original',
      format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : 'mp4'),
      height: 1080,
    });
  }

  // 8. Fallback: Search any progressive MP4, WebM, HLS, or DASH URLs in script data
  if (sources.length === 0) {
    const mp4Matches = html.matchAll(/https?:\/\/[^\s"'<>]+\.(?:mp4|webm)(?:\?[^\s"'<>]*)?/gi);
    for (const m of mp4Matches) {
      const u = m[0];
      if (!u.includes('preview') && !u.includes('trailer') && !u.includes('banner') && !sources.some(s => s.url === u)) {
        sources.push({ url: u, quality: 'Original', format: u.includes('.webm') ? 'webm' : 'mp4', height: 1080 });
      }
    }
    const m3u8Matches = html.matchAll(/https?:\/\/[^\s"'<>]+\.m3u8(?:\?[^\s"'<>]*)?/gi);
    for (const m of m3u8Matches) {
      const u = m[0];
      if (!sources.some(s => s.url === u)) {
        sources.push({ url: u, quality: 'HLS', format: 'm3u8', height: 1080 });
      }
    }
    const mpdMatches = html.matchAll(/https?:\/\/[^\s"'<>]+\.mpd(?:\?[^\s"'<>]*)?/gi);
    for (const m of mpdMatches) {
      const u = m[0];
      if (!sources.some(s => s.url === u)) {
        sources.push({ url: u, quality: 'DASH', format: 'mpd', height: 1080 });
      }
    }
  }

  if (sources.length === 0) return null;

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

function isVkUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return (
      h === 'vk.com' || h.endsWith('.vk.com') ||
      h === 'vk.ru' || h.endsWith('.vk.ru') ||
      h === 'vkvideo.ru' || h.endsWith('.vkvideo.ru')
    );
  } catch (_) {
    return false;
  }
}

function isCamwhoresUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('camwhores');
  } catch (_) {
    return false;
  }
}

function isSimpbunUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('simpbun.com');
  } catch (_) {
    return false;
  }
}

function isNotfansUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('notfans.com');
  } catch (_) {
    return false;
  }
}

function findFirstPostUrl(html, baseUrl) {
  try {
    const b = baseUrl.replace(/\/+$/, '');
    const links = [...html.matchAll(/href=["'](https?:\/\/[^"']+)["']/gi)]
      .map(m => m[1])
      .filter(u => u.startsWith(b) && !u.includes('/categor') && !u.includes('/page/') && !u.includes('/feed') && !u.includes('/comments/') && !u.includes('/tag') && !u.includes('/actor') && !u.includes('/wp-') && !u.includes('xmlrpc') && !u.includes('?') && u !== b && u !== b + '/');
    return links[0] || null;
  } catch (_) {
    return null;
  }
}

async function fetchVkVideoDetails(videoOidId, listParam = '', userAgent = USER_AGENT) {
  try {
    const body = 'act=show&al=1&video=' + encodeURIComponent(videoOidId) + '&list=' + encodeURIComponent(listParam || '') + '&module=direct';
    const res = await fetch('https://vk.com/al_video.php?act=show', {
      method: 'POST',
      headers: {
        'User-Agent': userAgent,
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: 'https://vk.com/',
      },
      body,
    });
    const text = await res.text();
    const titleM = text.match(/"md_title":\s*"([^"]+)"/);
    const authorM = text.match(/"md_author":\s*"([^"]+)"/);
    const thumbM = text.match(/"thumb":\s*"([^"]+)"/);

    const sources = [];
    const qualityKeys = [
      { key: 'url2160', q: '2160p', h: 2160 },
      { key: 'url1440', q: '1440p', h: 1440 },
      { key: 'url1080', q: '1080p', h: 1080 },
      { key: 'url720',  q: '720p',  h: 720 },
      { key: 'url480',  q: '480p',  h: 480 },
      { key: 'url360',  q: '360p',  h: 360 },
      { key: 'url240',  q: '240p',  h: 240 },
      { key: 'url144',  q: '144p',  h: 144 },
    ];
    for (const item of qualityKeys) {
      const regex = new RegExp('"' + item.key + '":\\s*"([^"]+)"');
      const m = text.match(regex);
      if (m) {
        sources.push({
          url: m[1].replaceAll('\\/', '/'),
          quality: item.q,
          format: 'mp4',
          height: item.h,
        });
      }
    }
    const hlsM = text.match(/"hls":\s*"([^"]+)"/);
    if (hlsM) {
      sources.push({
        url: hlsM[1].replaceAll('\\/', '/'),
        quality: 'HLS',
        format: 'm3u8',
      });
    }
    return {
      id: videoOidId,
      title: titleM ? titleM[1] : 'VK Video',
      author: authorM ? authorM[1] : 'VK User',
      thumbnail: thumbM ? thumbM[1].replaceAll('\\/', '/') : '',
      sources,
    };
  } catch (_) {
    return null;
  }
}

async function analyzeVk(rawUrl) {
  const isWall = /\/wall(-?\d+_\d+)/.test(rawUrl);
  if (isWall) {
    const wallMatch = rawUrl.match(/\/wall(-?\d+_\d+)/);
    const wallId = wallMatch[1];
    let wallHtml = '';

    const candidateUrls = [
      'https://m.vk.com/wall' + wallId + '?al=1',
      'https://m.vk.ru/wall' + wallId + '?al=1',
      'https://vk.com/wall' + wallId + '?al=1',
      'https://vk.ru/wall' + wallId + '?al=1',
      'https://vk.com/wall' + wallId,
      'https://m.vk.com/wall' + wallId,
    ];

    for (const cu of candidateUrls) {
      try {
        const isPost = cu.includes('?al=1');
        const res = await fetch(cu, {
          method: isPost ? 'POST' : 'GET',
          headers: {
            'User-Agent': USER_AGENT,
            ...(isPost ? {
              'X-Requested-With': 'XMLHttpRequest',
              'Content-Type': 'application/x-www-form-urlencoded',
            } : {
              Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            }),
            Referer: 'https://vk.com/wall' + wallId,
          },
          ...(isPost ? { body: 'al=1' } : {}),
        });
        if (res.ok) {
          const ct = res.headers.get('content-type') || '';
          let text = '';
          if (ct.includes('json')) {
            const data = await res.json().catch(() => ({}));
            text = data.html || JSON.stringify(data);
          } else {
            text = await res.text();
          }
          if (text.includes('video')) {
            wallHtml = text;
            break;
          }
        }
      } catch (_) {}
    }

    const videoEntries = [];
    const linkRegex = /(?:href=["'\\]*|\/|https?:\/\/[^"'\s]+\/)video(-?\d+_\d+)(?:\?([^"'\s\\]*))?/gi;
    let m;
    while ((m = linkRegex.exec(wallHtml)) !== null) {
      const vId = m[1];
      const query = m[2] || '';
      const listMatch = query.match(/list=([a-zA-Z0-9_-]+)/);
      const list = listMatch ? listMatch[1] : '';
      if (vId !== wallId && !videoEntries.some(v => v.id === vId)) {
        videoEntries.push({ id: vId, list });
      }
    }

    const jsonRegex = /(?:&quot;|")id(?:&quot;|"):(\d+),(?:&quot;|")owner_id(?:&quot;|"):(-?\d+)/g;
    while ((m = jsonRegex.exec(wallHtml)) !== null) {
      const vId = m[2] + '_' + m[1];
      if (vId !== wallId && !videoEntries.some(v => v.id === vId)) {
        videoEntries.push({ id: vId, list: '' });
      }
    }

    const rawVidRegex = /video(-?\d+_\d+)/g;
    while ((m = rawVidRegex.exec(wallHtml)) !== null) {
      const vId = m[1];
      if (vId !== wallId && !videoEntries.some(v => v.id === vId)) {
        videoEntries.push({ id: vId, list: '' });
      }
    }

    const fetchedVideos = (await Promise.all(
      videoEntries.map(entry => fetchVkVideoDetails(entry.id, entry.list, USER_AGENT))
    )).filter(v => v && v.sources.length > 0);

    if (fetchedVideos.length === 0) {
      const err = new Error('No playable video items found on this VK wall post.');
      err.code = 'NO_MEDIA_FOUND';
      err.status = 404;
      throw err;
    }
    const variants = [];
    for (let i = 0; i < fetchedVideos.length; i++) {
      const v = fetchedVideos[i];
      const top = v.sources[0];
      const safeTitle = (v.title || `Video_${i + 1}`).replace(/[/\\?%*:|"<>]/g, '_');
      const fname = `VK_Wall_${wallId}_${i + 1}_${safeTitle}.mp4`;
      variants.push({
        id: `vk_video_${i + 1}`,
        quality: top.quality.toUpperCase(),
        displayTag: `VIDEO ${i + 1}/${fetchedVideos.length} • ${top.quality.toUpperCase()}`,
        label: `Video ${i + 1} of ${fetchedVideos.length}: ${v.title} (${top.quality} • MP4)`,
        format: 'mp4',
        type: 'DIRECT',
        height: top.height || 720,
        url: top.url,
        downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(top.url)}&filename=${encodeURIComponent(fname)}&referer=https%3A%2F%2Fvk.com%2F`,
        streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(top.url)}&referer=https%3A%2F%2Fvk.com%2F`,
        filename: fname,
      });
    }
    const firstThumb = fetchedVideos[0]?.thumbnail || '';
    const proxiedThumb = firstThumb ? `/api/v1/fetch/thumb?url=${encodeURIComponent(firstThumb)}&referer=https%3A%2F%2Fvk.com%2F` : '';
    return {
      success: true,
      status: 'success',
      data: {
        title: `VK Wall Post (${wallId}) — ${fetchedVideos.length} Videos`,
        author: fetchedVideos[0]?.author || 'VK',
        thumbnail: firstThumb,
        proxiedThumb,
        previewUrl: variants[0]?.streamUrl || '',
        platform: 'vk',
        sourceUrl: rawUrl,
        variants,
        detectedMedia: variants,
      },
      variants,
      detectedMedia: variants,
    };
  } else {
    // Single VK Video
    const vm = rawUrl.match(/(?:video|clip)(-?\d+_\d+)/);
    if (!vm) {
      const err = new Error('Could not parse VK video ID from URL.');
      err.code = 'INVALID_URL';
      err.status = 400;
      throw err;
    }
    const v = await fetchVkVideoDetails(vm[1]);
    if (!v || v.sources.length === 0) {
      const err = new Error('Could not extract playable streams for this VK video.');
      err.code = 'NO_MEDIA_FOUND';
      err.status = 404;
      throw err;
    }
    return await buildStandardResult({
      title: v.title,
      author: v.author,
      duration: '',
      thumbnail: v.thumbnail,
      platform: 'vk',
      sourceUrl: rawUrl,
      sources: v.sources,
      customVariants: true,
    });
  }
}

async function analyzeCamwhores(rawUrl) {
  const pageRes = await fetch(rawUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
  if (!pageRes.ok) {
    const err = new Error(`Cannot load Camwhores page: ${pageRes.status}`);
    err.code = 'ACCESS_ERROR';
    err.status = pageRes.status;
    throw err;
  }
  const html = await pageRes.text();
  const vmatch = html.match(/video_url:\s*['"]([^'"]+)['"]/);
  if (!vmatch) {
    const err = new Error('Video stream URL not found on Camwhores page.');
    err.code = 'NO_MEDIA_FOUND';
    err.status = 404;
    throw err;
  }
  const rndMatch = html.match(/rnd:\s*['"]([^'"]+)['"]/);
  const rnd = rndMatch ? rndMatch[1] : '';
  let getFileUrl = vmatch[1];
  if (rnd && !getFileUrl.includes('rnd=')) {
    getFileUrl += (getFileUrl.includes('?') ? '&' : '?') + 'rnd=' + encodeURIComponent(rnd);
  }

  const titleM = html.match(/<title>([^<]+)<\/title>/i);
  const cleanTitle = titleM ? titleM[1].replace(/- CamWhores\.TV/i, '').replace(/- Camwhores/i, '').trim() : 'Camwhores Video';
  const posterM = html.match(/preview_url:\s*['"]([^'"]+)['"]/);
  const poster = posterM ? posterM[1] : '';

  // Probe get_file to resolve 302 upstream CDN location
  let directUrl = getFileUrl;
  let upstreamSize = null;
  try {
    const gRes = await fetch(getFileUrl, {
      headers: { 'User-Agent': USER_AGENT, Referer: rawUrl },
      redirect: 'manual',
      signal: AbortSignal.timeout(7000),
    });
    if (gRes.status === 301 || gRes.status === 302) {
      const loc = gRes.headers.get('location');
      if (loc) {
        if (loc.includes('video_error.mp4')) {
          const err = new Error('This video has been removed or is no longer available on the CamWhores storage server (host returned 404 Video File Not Found).');
          err.code = 'VIDEO_DELETED';
          err.status = 404;
          throw err;
        }
        directUrl = loc;
        // Probe upstream CDN server
        const upRes = await fetch(loc, {
          method: 'HEAD',
          headers: { 'User-Agent': USER_AGENT, Referer: 'https://www.camwhores.tv/' },
          signal: AbortSignal.timeout(6000),
        });
        if (upRes.status === 404) {
          const err = new Error('This video has been removed or is no longer available on the CamWhores storage server (host returned 404 Video File Not Found).');
          err.code = 'VIDEO_DELETED';
          err.status = 404;
          throw err;
        }
        if (upRes.ok) {
          const cl = Number(upRes.headers.get('content-length'));
          if (cl > 0) upstreamSize = cl;
        }
      }
    }
  } catch (probeErr) {
    if (probeErr.code === 'VIDEO_DELETED') throw probeErr;
  }

  return await buildStandardResult({
    title: cleanTitle,
    author: 'CamWhores',
    duration: '',
    thumbnail: poster,
    platform: 'camwhores',
    sourceUrl: rawUrl,
    referer: 'https://www.camwhores.tv/',
    sources: [
      { url: directUrl, quality: 'Original', format: 'mp4', height: 720, ...(upstreamSize ? { filesize: upstreamSize } : {}) },
      { url: directUrl, quality: '720p', format: 'mp4', height: 720, ...(upstreamSize ? { filesize: upstreamSize } : {}) },
      { url: directUrl, quality: '480p', format: 'mp4', height: 480 },
    ],
    customVariants: true,
  });
}

async function analyzeSimpbun(rawUrl) {
  const pageRes = await fetch(rawUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      Referer: rawUrl,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(10000),
  });
  if (!pageRes.ok) {
    const err = new Error(`Cannot load SimpBun page: ${pageRes.status}`);
    err.code = 'ACCESS_ERROR';
    err.status = pageRes.status;
    throw err;
  }
  const html = await pageRes.text();

  const titleM = html.match(/<div class="wrapped-title">(?:<span[^>]*>[^<]*<\/span>\s*)?([^<]+)<\/div>/i) ||
                 html.match(/<h1[^>]*>(?:<span>)?(?:\[[^\]]*\]\s*)?([^<]+)(?:<\/span>)?<\/h1>/i) ||
                 html.match(/<title>([^<]+)<\/title>/i);
  const cleanTitle = titleM ? titleM[1].replace(/-\s*SimpBun.*$/i, '').trim() : 'SimpBun Video';

  const posterM = html.match(/poster=["']([^"']+)["']/i) ||
                  html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  const poster = posterM ? posterM[1] : '';

  const sources = [];
  const playerBlock = html.match(/<video[^>]*class=["'][^"']*v-player[^"']*["'][^>]*>([\s\S]*?)<\/video>/i);
  if (playerBlock) {
    const smatches = [...playerBlock[1].matchAll(/<source[^>]+src=["']([^"']+)["'][^>]*>/gi)];
    for (const sm of smatches) {
      const tag = sm[0];
      const src = sm[1];
      const sizeM = tag.match(/size=["']([^"']+)["']/i) || tag.match(/quality=["']([^"']+)["']/i);
      const qStr = sizeM ? `${sizeM[1]}p` : 'MP4';
      const h = sizeM ? parseInt(sizeM[1], 10) : 720;
      if (!sources.some(s => s.url === src)) {
        sources.push({
          url: src,
          quality: qStr,
          format: 'mp4',
          height: h,
        });
      }
    }
  }

  // Fallback: look for video sources directly if player block format differed
  if (sources.length === 0) {
    const genericSources = [...html.matchAll(/<source[^>]+src=["']([^"']+\.mp4[^"']*)["'][^>]*>/gi)];
    for (const sm of genericSources) {
      const src = sm[1];
      if (!sources.some(s => s.url === src)) {
        sources.push({ url: src, quality: 'Original', format: 'mp4', height: 720 });
      }
    }
  }

  if (sources.length === 0) {
    const err = new Error('No playable video sources found on this SimpBun page.');
    err.code = 'NO_MEDIA_FOUND';
    err.status = 404;
    throw err;
  }

  return await buildStandardResult({
    title: cleanTitle,
    author: 'SimpBun',
    duration: '',
    thumbnail: poster,
    platform: 'simpbun',
    sourceUrl: rawUrl,
    referer: 'https://simpbun.com/',
    sources,
    customVariants: true,
  });
}

async function analyzeNotfans(rawUrl) {
  const pageRes = await fetch(rawUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      Referer: rawUrl,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(10000),
  });
  if (!pageRes.ok) {
    const err = new Error(`Cannot load NotFans page: ${pageRes.status}`);
    err.code = 'ACCESS_ERROR';
    err.status = pageRes.status;
    throw err;
  }
  const html = await pageRes.text();

  const titleM = html.match(/<div class="headline">\s*<h1[^>]*>([\s\S]*?)<\/h1>/i) ||
                 html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
                 html.match(/<title>([^<]+)<\/title>/i);
  const cleanTitle = titleM ? titleM[1].replace(/<[^>]+>/g, '').replace(/\s*-\s*NotFans.*$/i, '').trim() : 'NotFans Video';

  const posterM = html.match(/preview_url:\s*["']([^"']+)["']/i) ||
                  html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  const poster = posterM ? posterM[1] : '';

  const vmatch = html.match(/video_url:\s*["']([^"']+)["']/i);
  if (!vmatch) {
    const err = new Error('Video stream URL not found on NotFans page.');
    err.code = 'NO_MEDIA_FOUND';
    err.status = 404;
    throw err;
  }
  const getFileUrl = vmatch[1];

  let directUrl = getFileUrl;
  let upstreamSize = null;
  try {
    const gRes = await fetch(getFileUrl, {
      headers: { 'User-Agent': USER_AGENT, Referer: 'https://notfans.com/' },
      redirect: 'manual',
      signal: AbortSignal.timeout(7000),
    });
    if (gRes.status === 301 || gRes.status === 302) {
      const loc = gRes.headers.get('location');
      if (loc) {
        directUrl = loc;
        const upRes = await fetch(loc, {
          method: 'HEAD',
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(6000),
        });
        if (upRes.ok) {
          const cl = Number(upRes.headers.get('content-length'));
          if (cl > 0) upstreamSize = cl;
        }
      }
    }
  } catch (_) {}

  return await buildStandardResult({
    title: cleanTitle,
    author: 'NotFans',
    duration: '',
    thumbnail: poster,
    platform: 'notfans',
    sourceUrl: rawUrl,
    referer: 'https://notfans.com/',
    sources: [
      { url: directUrl, quality: 'Original', format: 'mp4', height: 1080, ...(upstreamSize ? { filesize: upstreamSize } : {}) },
      { url: directUrl, quality: '720p', format: 'mp4', height: 720, ...(upstreamSize ? { filesize: upstreamSize } : {}) },
      { url: directUrl, quality: '480p', format: 'mp4', height: 480 },
    ],
    customVariants: true,
  });
}

// ============================================================================
// 6. Master Dispatcher: Universal Fetch Analyzer (Auto Recognition)
// ============================================================================

async function analyzeUniversalFetch(targetUrl, options = {}) {
  // Auto-normalize Inwporn domain and path: e.g. inwporn.com/watch/28952, inwporn.com/28952 -> https://www.inwporn.co/pornid/28952
  if (isInwpornUrl(targetUrl)) {
    const inwNumMatch = targetUrl.match(/inwporn\.(?:co|com|net)\/(?:pornid\/|watch\/|video\/)?(\d+)/i);
    if (inwNumMatch) {
      targetUrl = `https://www.inwporn.co/pornid/${inwNumMatch[1]}`;
    }
  }

  if (!isSafeUrl(targetUrl)) {
    const err = new Error('Please enter a valid, safe public HTTP or HTTPS webpage URL.');
    err.code = 'INVALID_URL';
    err.status = 400;
    throw err;
  }

  if (isSimpbunUrl(targetUrl)) {
    return await analyzeSimpbun(targetUrl);
  }

  if (isNotfansUrl(targetUrl)) {
    return await analyzeNotfans(targetUrl);
  }

  if (isVkUrl(targetUrl)) {
    return await analyzeVk(targetUrl);
  }

  if (isCamwhoresUrl(targetUrl)) {
    return await analyzeCamwhores(targetUrl);
  }

  // 1. Social Media Platforms
  if (isTikTokUrl(targetUrl)) {
    return await analyzeTikTok(targetUrl);
  }
  if (isInstagramUrl(targetUrl) || isThreadsUrl(targetUrl)) {
    return await analyzeInstagram(targetUrl);
  }
  if (isFacebookUrl(targetUrl)) {
    return await analyzeFacebook(targetUrl);
  }
  if (isTwitterUrl(targetUrl)) {
    return await analyzeTwitter(targetUrl);
  }
  if (isRedditUrl(targetUrl)) {
    return await analyzeReddit(targetUrl);
  }
  if (isPinterestUrl(targetUrl)) {
    return await analyzePinterest(targetUrl);
  }

  // 2. Video Platforms
  if (isYouTubeUrl(targetUrl)) {
    return await analyzeYouTube(targetUrl);
  }
  if (isVimeoUrl(targetUrl)) {
    return await analyzeVimeo(targetUrl);
  }
  if (isDailymotionUrl(targetUrl)) {
    return await analyzeDailymotion(targetUrl);
  }
  if (isTwitchUrl(targetUrl)) {
    return await analyzeTwitch(targetUrl);
  }
  if (isStreamableUrl(targetUrl)) {
    return await analyzeStreamable(targetUrl);
  }

  // 3. Adult Video Platforms
  if (isEpornerUrl(targetUrl)) {
    return await analyzeEporner(targetUrl);
  }
  if (isRedgifsUrl(targetUrl)) {
    return await analyzeRedgifs(targetUrl);
  }
  if (isXhamsterUrl(targetUrl) || isXvideosUrl(targetUrl)) {
    return await analyzeXhamsterOrXvideos(targetUrl);
  }
  if (isPeachrUrl(targetUrl)) {
    return await analyzePeachr(targetUrl);
  }
  if (isPimpbunnyUrl(targetUrl)) {
    return await analyzePimpbunny(targetUrl);
  }

  // 4. Cloud & Video Hosting Platforms
  if (isJwplyrUrl(targetUrl) || isFilecosterUrl(targetUrl)) {
    return await analyzeJwplyr(targetUrl);
  }
  if (isJwPlayerUrl(targetUrl)) {
    return await analyzeJwPlayer(targetUrl);
  }
  if (isSlicedriveUrl(targetUrl)) {
    return await analyzeSlicedrive(targetUrl);
  }
  if (isUscinemaUrl(targetUrl)) {
    return await analyzeUscinema(targetUrl);
  }
  if (isPikPakUrl(targetUrl)) {
    return await analyzePikPak(targetUrl);
  }
  if (isTeraboxUrl(targetUrl)) {
    return await analyzeTerabox(targetUrl);
  }
  if (isMegaUrl(targetUrl)) {
    return await analyzeMega(targetUrl);
  }

  // 5. Direct Media Stream by URL Extension (Fast Path)
  const pathLower = new URL(targetUrl).pathname.toLowerCase();
  if (
    pathLower.endsWith('.mp4') ||
    pathLower.endsWith('.webm') ||
    pathLower.endsWith('.m3u8') ||
    pathLower.endsWith('.mpd') ||
    pathLower.endsWith('.mov') ||
    pathLower.endsWith('.m4v') ||
    pathLower.endsWith('.mkv') ||
    pathLower.endsWith('.mp3') ||
    pathLower.endsWith('.m4a')
  ) {
    const filename = path.basename(new URL(targetUrl).pathname) || 'media.mp4';
    const ext = filename.includes('.') ? filename.split('.').pop() : 'mp4';
    const cleanTitle = filename.replace(/\.[^.]+$/, '');
    return await buildStandardResult({
      title: cleanTitle,
      author: new URL(targetUrl).hostname.replace(/^www\./, ''),
      duration: '',
      thumbnail: '',
      platform: 'direct',
      sourceUrl: targetUrl,
      sources: [
        { url: targetUrl, quality: 'Original', format: ext, height: 1080 },
        { url: targetUrl, quality: '1080p', format: ext, height: 1080 },
        { url: targetUrl, quality: '480p', format: ext, height: 480 },
      ],
    });
  }

  // 6. Generic Webpage Fetch & Universal Inspection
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
      signal: AbortSignal.timeout(20000),
    });
  } catch (netErr) {
    // If direct fetch has network issue, try yt-dlp before failing
    const info = await extractViaYtDlp(targetUrl);
    if (info) {
      const sources = convertYtDlpInfoToSources(info, targetUrl);
      if (sources.length > 0) {
        return await buildStandardResult({
          title: info.title || 'Web Video',
          author: info.uploader || new URL(targetUrl).hostname.replace(/^www\./, ''),
          duration: info.duration ? String(info.duration) : '',
          thumbnail: info.thumbnail || '',
          platform: 'ytdlp',
          sourceUrl: targetUrl,
          sources,
        });
      }
    }

    const err = new Error(`Cannot connect to target website: ${netErr.message}`);
    err.code = 'NETWORK_ERROR';
    err.status = 502;
    throw err;
  }

  if (pageRes.status === 401 || pageRes.status === 403) {
    // Try yt-dlp in case cookies or alternate headers succeed
    const info = await extractViaYtDlp(targetUrl);
    if (info) {
      const sources = convertYtDlpInfoToSources(info, targetUrl);
      if (sources.length > 0) {
        return await buildStandardResult({
          title: info.title || 'Web Video',
          author: info.uploader || new URL(targetUrl).hostname.replace(/^www\./, ''),
          duration: info.duration ? String(info.duration) : '',
          thumbnail: info.thumbnail || '',
          platform: 'ytdlp',
          sourceUrl: targetUrl,
          sources,
        });
      }
    }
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
    const ext = filename.includes('.')
      ? filename.split('.').pop()
      : contentType.includes('mpegurl')
        ? 'm3u8'
        : contentType.includes('dash')
          ? 'mpd'
          : 'mp4';
    const cleanTitle = filename.replace(/\.[^.]+$/, '');
    return await buildStandardResult({
      title: cleanTitle,
      author: new URL(finalUrl).hostname.replace(/^www\./, ''),
      duration: '',
      thumbnail: '',
      platform: 'direct',
      sourceUrl: finalUrl,
      sources: [
        { url: finalUrl, quality: 'Original', format: ext, height: 1080 },
        { url: finalUrl, quality: '1080p', format: ext, height: 1080 },
        { url: finalUrl, quality: '480p', format: ext, height: 480 },
      ],
    });
  }

  const html = await pageRes.text();
  const titleM = html.match(/<title>([^<]+)<\/title>/i);
  const ogTitleM = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const ogImageM = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  const rawPageTitle = (ogTitleM ? ogTitleM[1] : (titleM ? titleM[1] : '')).trim();
  const cleanTitle = (rawPageTitle || 'Web Video').replace(/[/\\?%*:|"<>]/g, '').trim();
  const pagePoster = ogImageM ? ogImageM[1].trim() : '';

  if (finalUrl.includes('/login') || finalUrl.includes('/signin') || finalUrl.includes('/auth')) {
    const err = new Error('Target website redirected to a login page. Content requires authentication.');
    err.code = 'LOGIN_REQUIRED';
    err.status = 401;
    throw err;
  }

  // 7. Domain-specific parsers
  let parsed = null;
  let detectedPlatform = 'universal';

  if (isPornhubUrl(finalUrl)) {
    parsed = parsePornhubMedia(html, finalUrl);
    if (parsed) detectedPlatform = 'pornhub';
  } else if (isSpankbangUrl(finalUrl)) {
    parsed = parseSpankbangMedia(html, finalUrl);
    if (parsed) detectedPlatform = 'spankbang';
  } else if (isNaiwrapUrl(finalUrl)) {
    const mUrlMatch = html.match(/mediaURL=(https?:\/\/[^\s"'&]+)/i);
    const imgMatch = html.match(/image=(https?:\/\/[^\s"'&]+)/i);
    if (mUrlMatch) {
      const mediaUrl = mUrlMatch[1].replace(/&#038;|&amp;/g, '&');
      const baseMovie = mediaUrl.replace(/movie\.m3u8$/i, '');
      const thumb = imgMatch ? imgMatch[1].replace(/&#038;|&amp;/g, '&') : pagePoster;
      return await buildStandardResult({
        title: cleanTitle || 'Naiwrap Video',
        author: 'Naiwarp',
        duration: '',
        thumbnail: thumb || '',
        platform: 'naiwrap',
        sourceUrl: finalUrl,
        referer: 'https://naiwrap.com/',
        sources: [
          { url: `${baseMovie}movie_3.m3u8`, quality: '1080p', label: 'MP4 1080p (Full High Definition)', format: 'mp4', height: 1080 },
          { url: `${baseMovie}movie_2.m3u8`, quality: '720p', label: 'MP4 720p (High Definition)', format: 'mp4', height: 720 },
          { url: `${baseMovie}movie_1.m3u8`, quality: '480p', label: 'MP4 480p (Standard Definition)', format: 'mp4', height: 480 },
          { url: `${baseMovie}movie_0.m3u8`, quality: '360p', label: 'MP4 360p (Low Definition)', format: 'mp4', height: 360 },
        ],
        customVariants: true,
      });
    }
  }

  const directCyberMatch = finalUrl.match(/cyberlumina\.com\/player\/([a-f0-9-]{36})/i);
  if (directCyberMatch) {
    const uuid = directCyberMatch[1];
    const mUrl = `https://cyberlumina.com/master/${uuid}`;
    return await buildStandardResult({
      title: cleanTitle || 'OnlyFans Video',
      author: 'OnlyFans',
      duration: '',
      thumbnail: pagePoster || `https://ckthislk78.online/${uuid}/thumb/thumb.jpg`,
      platform: 'cyberlumina',
      sourceUrl: finalUrl,
      referer: `https://cyberlumina.com/player/${uuid}`,
      sources: [
        { url: mUrl, quality: '720p', label: 'MP4 720p (High Definition)', format: 'mp4', height: 720 },
        { url: mUrl, quality: '360p', label: 'MP4 360p (Standard Definition)', format: 'mp4', height: 360 },
      ],
      customVariants: true,
    });
  }

  // 8. Dedicated JW Player Detection (Independent from jwplyr)
  if (!parsed && isGenuineJwPlayerHtml(html, finalUrl)) {
    try {
      const jwRes = await extractJwPlayerFromHtml(html, finalUrl, { fetchIframes: true });
      if (jwRes && jwRes.sources && jwRes.sources.length > 0) {
        logFetch('info', 'Executing JW Player detection adapter', { url: finalUrl, sourcesCount: jwRes.sources.length });
        return await buildStandardResult({
          title: jwRes.title || cleanTitle,
          author: new URL(finalUrl).hostname.replace(/^www\./, ''),
          duration: jwRes.duration ? String(jwRes.duration) : '',
          thumbnail: jwRes.thumbnail || '',
          platform: 'jwplayer',
          sourceUrl: finalUrl,
          sources: jwRes.sources,
          referer: finalUrl,
        });
      }
    } catch (_) {}
  }

  // 9. Universal HTML5 / OpenGraph / Playerjs / JSON-LD parser
  if (!parsed) {
    parsed = parseUniversalHtml(html, finalUrl);
    if (parsed) detectedPlatform = 'html5';
  }

  // 10. Embedded iframe recursion (supports both src and data-src)
  if (!parsed) {
    const isPrivateVideo =
      /this\s+video\s+is\s+a\s+private\s+video/i.test(html) ||
      /only\s+(?:active\s+)?members\s+(?:who\s+upload\s+videos\s+)?can\s+watch/i.test(html) ||
      /only\s+subscribers\s+can\s+watch/i.test(html) ||
      /private\s+video.*(?:login|sign\s*up)/i.test(html) ||
      /video\s+ini\s+bersifat\s+pribadi/i.test(html);

    if (isPrivateVideo) {
      const err = new Error(
        'Video ini disetel sebagai video privat (Private Video) oleh pemiliknya di website sumber dan hanya dapat diakses oleh member yang sudah login. Sumber video tidak tersedia secara publik.'
      );
      err.code = 'ACCESS_RESTRICTED';
      err.status = 403;
      throw err;
    }

    const iframeMatches = Array.from(
      html.matchAll(/<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/gi),
      m => m[1]
    );
    for (const rawIframeSrc of iframeMatches) {
      try {
        const iframeSrc = (rawIframeSrc || '').trim();
        if (!iframeSrc || iframeSrc.startsWith('about:') || iframeSrc.startsWith('javascript:')) continue;
        if (/googlesyndication|doubleclick|googleads|disqus|facebook\.com\/plugins|banner|creo\/glv|popunder|exoclick|trafficjunky|juicyads/i.test(iframeSrc)) continue;
        const fullIframeUrl = new URL(iframeSrc, finalUrl).toString();
        if (isSafeUrl(fullIframeUrl)) {
          if (isJwplyrUrl(fullIframeUrl) || isFilecosterUrl(fullIframeUrl)) {
            return await analyzeJwplyr(fullIframeUrl);
          }
          if (isJwPlayerUrl(fullIframeUrl)) {
            return await analyzeJwPlayer(fullIframeUrl);
          }
          if (isEpornerUrl(fullIframeUrl)) {
            return await analyzeEporner(fullIframeUrl);
          }
          if (isYouTubeUrl(fullIframeUrl)) {
            return await analyzeYouTube(fullIframeUrl);
          }
          if (isVimeoUrl(fullIframeUrl)) {
            return await analyzeVimeo(fullIframeUrl);
          }
          if (isDailymotionUrl(fullIframeUrl)) {
            return await analyzeDailymotion(fullIframeUrl);
          }

          const inwCodeMatch = fullIframeUrl.match(/(?:views|view\?s|view\.html\?s)=([a-zA-Z0-9_-]+)/i);
          if (inwCodeMatch) {
            const inwRes = await resolveInwpornCode(inwCodeMatch[1], cleanTitle, pagePoster, targetUrl);
            if (inwRes) return inwRes;
          }

          const lumiereMatch = fullIframeUrl.match(/lumierecore\.com\/([a-f0-9-]{36})/i);
          if (lumiereMatch) {
            try {
              const uuid = lumiereMatch[1];
              const pxRes = await fetch(`https://px.lumierecore.com/api/proxy/${uuid}`, {
                method: 'POST',
                headers: { 'User-Agent': USER_AGENT, Referer: 'https://lumierecore.com/', Origin: 'https://lumierecore.com' },
                signal: AbortSignal.timeout(6000),
              });
              if (pxRes.ok) {
                const pxData = await pxRes.json();
                if (pxData && pxData.masterUrl) {
                  return await buildStandardResult({
                    title: cleanTitle || 'OnlyFans Video',
                    author: 'OnlyFans',
                    duration: '',
                    thumbnail: pxData.posterUrl || '',
                    platform: 'lumierecore',
                    sourceUrl: targetUrl,
                    sources: [
                      { url: pxData.masterUrl, quality: 'HLS', format: 'm3u8', height: 720 }
                    ],
                    customVariants: true,
                  });
                }
              }
            } catch (_) {}
          }

          const luluMatch = fullIframeUrl.match(/(?:luluvdo|lulustream)\.com\/e\/([a-zA-Z0-9_-]+)/i);
          if (luluMatch) {
            try {
              const luluRes = await fetch(fullIframeUrl, {
                headers: { 'User-Agent': USER_AGENT, Referer: finalUrl },
                signal: AbortSignal.timeout(10000),
              });
              if (luluRes.ok) {
                const luluHtml = await luluRes.text();
                const pMatch = luluHtml.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]*?\.split\(['"]\|['"]\)\)\)/);
                if (pMatch) {
                  const unpacked = unpackDeanEdwardsScript(pMatch[0]);
                  const m3u8Match = unpacked.match(/https?:\/\/[^\s"'\\'<>]+\.m3u8[^\s"'\\'<>]*/i);
                  const posterMatch = unpacked.match(/poster:\s*['"]([^'"]+)['"]/i) || luluHtml.match(/poster:\s*['"]([^'"]+)['"]/i);
                  if (m3u8Match) {
                    const luluM3u8 = m3u8Match[0];
                    const luluPoster = posterMatch ? posterMatch[1] : pagePoster;
                    return await buildStandardResult({
                      title: cleanTitle || 'Video',
                      author: new URL(finalUrl).hostname.replace(/^www\./, ''),
                      duration: '',
                      thumbnail: luluPoster,
                      platform: 'lulustream',
                      sourceUrl: finalUrl,
                      referer: fullIframeUrl,
                      sources: [
                        { url: luluM3u8, quality: '720p', label: '720p (High Definition)', format: 'mp4', height: 720 },
                        { url: luluM3u8, quality: '480p', label: '480p (Standard Definition)', format: 'mp4', height: 480 },
                      ],
                      customVariants: true,
                    });
                  }
                }
              }
            } catch (_) {}
          }

          const cyberMatch = fullIframeUrl.match(/cyberlumina\.com\/player\/([a-f0-9-]{36})/i);
          if (cyberMatch) {
            try {
              const uuid = cyberMatch[1];
              const mUrl = `https://cyberlumina.com/master/${uuid}`;
              return await buildStandardResult({
                title: cleanTitle || 'OnlyFans Video',
                author: new URL(finalUrl).hostname.replace(/^www\./, ''),
                duration: '',
                thumbnail: pagePoster || `https://ckthislk78.online/${uuid}/thumb/thumb.jpg`,
                platform: 'cyberlumina',
                sourceUrl: finalUrl,
                referer: `https://cyberlumina.com/player/${uuid}`,
                sources: [
                  { url: mUrl, quality: '720p', label: 'MP4 720p (High Definition)', format: 'mp4', height: 720 },
                  { url: mUrl, quality: '360p', label: 'MP4 360p (Standard Definition)', format: 'mp4', height: 360 },
                ],
                customVariants: true,
              });
            } catch (_) {}
          }

          const subRes = await fetch(fullIframeUrl, {
            headers: { 'User-Agent': USER_AGENT, Referer: finalUrl },
            signal: AbortSignal.timeout(6000),
          });
          if (subRes.ok) {
            const subHtml = await subRes.text();
            const nestedIframeMatch = subHtml.match(/<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/i);
            if (nestedIframeMatch) {
              const nestedUrl = new URL(nestedIframeMatch[1], fullIframeUrl).toString();
              const nestedCodeMatch = nestedUrl.match(/(?:views|view\?s|view\.html\?s)=([a-zA-Z0-9_-]+)/i);
              if (nestedCodeMatch) {
                const resNested = await resolveInwpornCode(nestedCodeMatch[1], cleanTitle, pagePoster, targetUrl);
                if (resNested) return resNested;
              }
            }
            if (isGenuineJwPlayerHtml(subHtml, fullIframeUrl)) {
              const jwSub = await extractJwPlayerFromHtml(subHtml, fullIframeUrl, { fetchIframes: false });
              if (jwSub && jwSub.sources && jwSub.sources.length > 0) {
                return await buildStandardResult({
                  title: jwSub.title || cleanTitle,
                  author: new URL(finalUrl).hostname.replace(/^www\./, ''),
                  duration: jwSub.duration ? String(jwSub.duration) : '',
                  thumbnail: jwSub.thumbnail || '',
                  platform: 'jwplayer',
                  sourceUrl: finalUrl,
                  sources: jwSub.sources,
                  referer: fullIframeUrl,
                });
              }
            }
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

  // 9b. Homepage / Blog listing fallback
  if (!parsed || !parsed.sources || parsed.sources.length === 0) {
    const firstPost = findFirstPostUrl(html, finalUrl);
    if (firstPost && firstPost !== finalUrl) {
      try {
        const postRes = await fetch(firstPost, {
          headers: { 'User-Agent': USER_AGENT, Referer: finalUrl },
          signal: AbortSignal.timeout(6000),
        });
        if (postRes.ok) {
          const postHtml = await postRes.text();
          if (isGenuineJwPlayerHtml(postHtml, firstPost)) {
            const jwPost = await extractJwPlayerFromHtml(postHtml, firstPost, { fetchIframes: false });
            if (jwPost && jwPost.sources && jwPost.sources.length > 0) {
              parsed = jwPost;
              detectedPlatform = 'jwplayer';
            }
          }
          if (!parsed) {
            const uPost = parseUniversalHtml(postHtml, firstPost);
            if (uPost && uPost.sources && uPost.sources.length > 0) {
              parsed = uPost;
              detectedPlatform = 'html5';
            }
          }
        }
      } catch (_) {}
    }
  }

  // 10. Universal yt-dlp discovery fallback (for thousands of websites)
  if (!parsed || !parsed.sources || parsed.sources.length === 0) {
    const info = await extractViaYtDlp(finalUrl);
    if (info) {
      const sources = convertYtDlpInfoToSources(info, finalUrl);
      if (sources.length > 0) {
        return await buildStandardResult({
          title: info.title || 'Web Video',
          author: info.uploader || new URL(finalUrl).hostname.replace(/^www\./, ''),
          duration: info.duration ? String(info.duration) : '',
          thumbnail: info.thumbnail || '',
          platform: 'ytdlp',
          sourceUrl: finalUrl,
          sources,
        });
      }
    }
  }

  if (!parsed || !parsed.sources || parsed.sources.length === 0) {
    const isPrivateVideo =
      /this\s+video\s+is\s+a\s+private\s+video/i.test(html) ||
      /only\s+(?:active\s+)?members\s+(?:who\s+upload\s+videos\s+)?can\s+watch/i.test(html) ||
      /only\s+subscribers\s+can\s+watch/i.test(html) ||
      /private\s+video.*(?:login|sign\s*up)/i.test(html) ||
      /video\s+ini\s+bersifat\s+pribadi/i.test(html);

    if (isPrivateVideo) {
      const err = new Error(
        'Video ini disetel sebagai video privat (Private Video) oleh pemiliknya di website sumber dan hanya dapat diakses oleh member yang sudah login. Sumber video tidak tersedia secara publik.'
      );
      err.code = 'ACCESS_RESTRICTED';
      err.status = 403;
      throw err;
    }

    const err = new Error(
      'Passive media detection did not find playable HTML5, HLS, or video streams on this page.'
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
  // Classification checks
  isTikTokUrl,
  isInstagramUrl,
  isThreadsUrl,
  isFacebookUrl,
  isTwitterUrl,
  isRedditUrl,
  isPinterestUrl,
  isYouTubeUrl,
  isVimeoUrl,
  isDailymotionUrl,
  isTwitchUrl,
  isStreamableUrl,
  isEpornerUrl,
  isRedgifsUrl,
  isXhamsterUrl,
  isXvideosUrl,
  isPeachrUrl,
  isJwplyrUrl,
  isFilecosterUrl,
  isSpankbangUrl,
  isPornhubUrl,
  isPimpbunnyUrl,
  isPinayflixUrl,
  isInwpornUrl,
  isVkUrl,
  isCamwhoresUrl,
  isSimpbunUrl,
  isNotfansUrl,
  isSlicedriveUrl,
  isUscinemaUrl,
  isPikPakUrl,
  isTeraboxUrl,
  isMegaUrl,
  isSafeUrl,

  // Analyzers
  analyzeTikTok,
  analyzeInstagram,
  analyzeFacebook,
  analyzeTwitter,
  analyzeReddit,
  analyzePinterest,
  analyzeYouTube,
  analyzeVimeo,
  analyzeDailymotion,
  analyzeTwitch,
  analyzeStreamable,
  analyzeEporner,
  resolveFreshEpornerCdnUrl,
  analyzeRedgifs,
  analyzeXhamsterOrXvideos,
  analyzePimpbunny,
  analyzeVk,
  analyzeCamwhores,
  analyzeSimpbun,
  analyzeNotfans,
  analyzePikPak,
  analyzeTerabox,
  analyzeUniversalFetch,
  buildStandardResult,

  // JW Player Dedicated Detection Provider (Separate from jwplyr)
  isJwPlayerUrl,
  analyzeJwPlayer,
  isGenuineJwPlayerHtml,
  extractJwPlayerFromHtml,
  parseJwPlayerFromHtmlSync,

  // Backward compatibility exports
  parseJwPlayerHtml: parseUniversalHtml,
  parsePornhubHtml: parsePornhubMedia,
  parseSpankbangHtml: parseSpankbangMedia,
  parseHtml5Video: parseUniversalHtml,
  extractViaYtDlp,
  convertYtDlpInfoToSources,
};
