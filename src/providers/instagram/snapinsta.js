'use strict';

const logger = require('../../logger');

const SNAPINSTA_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function decodeInstaCdnUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('instacdn.beubagah.com') || parsed.searchParams.has('u')) {
      const u = parsed.searchParams.get('u');
      if (u) {
        const decoded = Buffer.from(u, 'base64').toString('utf8');
        if (decoded.startsWith('http')) return decoded;
      }
    }
  } catch (_) {}
  return url;
}

function parseSnapInstaHtml(html, rawUrl) {
  const clean = String(html || '');
  if (clean.trim().startsWith('{')) {
    try {
      const j = JSON.parse(clean.trim());
      if (j.mess || j.error) {
        const err = new Error(j.mess || j.error || 'Instagram API request failed');
        err.code = 'MEDIA_NOT_FOUND';
        throw err;
      }
    } catch (e) {
      if (e.code === 'MEDIA_NOT_FOUND') throw e;
    }
  }

  // Extract collection ID
  const collMatch = clean.match(/data-collection=["']([^"']+)["']/i);
  const collection = collMatch ? collMatch[1] : null;

  // Extract caption / title
  let title = 'Instagram Post';
  const titleMatch =
    clean.match(/<h3[^>]*class=["'][^"']*card-title[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i) ||
    clean.match(/<p[^>]*class=["'][^"']*card-text[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
  if (titleMatch && titleMatch[1]) {
    const rawTitle = titleMatch[1].replace(/<[^>]+>/g, '').trim();
    if (rawTitle) title = decodeHtmlEntities(rawTitle).slice(0, 160);
  }

  // Extract author username
  let username = '@instagram';
  const userMatch =
    clean.match(/@([a-zA-Z0-9._]{2,30})/i) ||
    String(rawUrl || '').match(/instagram\.com\/([a-zA-Z0-9._]{2,30})\/(?:p|reel)/i);
  if (userMatch && userMatch[1] && !['p', 'reel', 'reels', 'tv', 'stories', 'share'].includes(userMatch[1].toLowerCase())) {
    username = `@${userMatch[1]}`;
  }

  // Parse download item articles
  const articleRegex = /<article[\s\S]*?<\/article>/gi;
  const rawArticles = clean.match(articleRegex) || [];
  const items = [];

  for (let i = 0; i < rawArticles.length; i += 1) {
    const art = rawArticles[i];
    const typeMatch = art.match(/data-media-type=["']([^"']+)["']/i);
    const srcMatch = art.match(/data-media-src=["']([^"']+)["']/i);
    const posterMatch = art.match(/data-media-poster=["']([^"']+)["']/i);
    const indexMatch = art.match(/data-media-index=["']([^"']+)["']/i);

    let rawSrc = srcMatch ? decodeHtmlEntities(srcMatch[1]) : '';
    let rawPoster = posterMatch ? decodeHtmlEntities(posterMatch[1]) : '';
    let rawType = (typeMatch ? typeMatch[1] : '').toLowerCase();

    // Fallback if data-media-src not present on article
    if (!rawSrc) {
      const btnMatch =
        art.match(/<a[^>]*href=["']([^"']+)["'][^>]*download/i) ||
        art.match(/<a[^>]*download[^>]*href=["']([^"']+)["']/i);
      if (btnMatch) rawSrc = decodeHtmlEntities(btnMatch[1]);
    }

    if (!rawPoster) {
      const imgMatch = art.match(/<img[^>]*src=["']([^"']+)["']/i);
      if (imgMatch) rawPoster = decodeHtmlEntities(imgMatch[1]);
    }

    if (!rawType) {
      if (rawSrc.includes('.mp4') || art.includes('download-video') || art.includes('Unduh Video')) {
        rawType = 'video';
      } else {
        rawType = 'image';
      }
    }

    const isVideo = rawType === 'video';
    const mediaType = isVideo ? 'video' : 'photo';

    let directUrl = rawSrc;
    if (!isVideo && rawSrc) {
      directUrl = decodeInstaCdnUrl(rawSrc);
    }
    const posterUrl = rawPoster ? decodeInstaCdnUrl(rawPoster) : (isVideo ? '' : directUrl);

    const idx = indexMatch ? Number.parseInt(indexMatch[1], 10) : i;

    items.push({
      index: Number.isNaN(idx) ? i : idx,
      id: `ig_${i + 1}`,
      type: mediaType,
      url: directUrl || rawSrc,
      proxySrc: rawSrc,
      thumbnail: posterUrl || directUrl || rawSrc,
    });
  }

  // Sort items by index to preserve carousel order
  items.sort((a, b) => a.index - b.index);

  if (items.length === 0) {
    const err = new Error('No downloadable Instagram media found. The post may be private or unavailable.');
    err.code = 'MEDIA_NOT_FOUND';
    err.status = 404;
    throw err;
  }

  let resolvedType = 'video';
  if (items.length > 1) {
    resolvedType = 'carousel';
  } else if (items.length === 1) {
    resolvedType = items[0].type;
  }

  return {
    collection,
    username,
    title,
    type: resolvedType,
    thumbnail: items[0]?.thumbnail || '',
    items,
  };
}

async function extractSnapInsta(rawUrl, timeoutMs = 25_000) {
  let candidates = [rawUrl];
  const shortcodeMatch = String(rawUrl || '').match(/(?:p|reel|reels)\/([a-zA-Z0-9_-]{5,30})/i);
  if (shortcodeMatch) {
    const sc = shortcodeMatch[1];
    const canonical = `https://www.instagram.com/p/${sc}/`;
    if (!candidates.includes(canonical)) {
      candidates.push(canonical);
    }
  }

  let lastErr = null;
  for (const targetUrl of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        await new Promise(r => setTimeout(r, 900));
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const form = new URLSearchParams({
          q: targetUrl,
          scope: 'home',
          lang: 'id',
        });

        const response = await fetch('https://snapinsta.lc/process', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': SNAPINSTA_UA,
            Referer: 'https://snapinsta.lc/',
            Origin: 'https://snapinsta.lc',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: form.toString(),
          signal: controller.signal,
        });

        if (!response.ok) {
          const err = new Error(`SnapInsta HTTP ${response.status}`);
          err.code = 'PROVIDER_ERROR';
          err.status = response.status >= 500 ? 502 : 404;
          throw err;
        }

        const html = await response.text();
        return parseSnapInstaHtml(html, rawUrl);
      } catch (err) {
        lastErr = err;
      } finally {
        clearTimeout(timer);
      }
    }
  }
  throw lastErr || new Error('SnapInsta extraction failed');
}

async function createMediaJob(collection, kind, index = 0, timeoutMs = 15_000) {
  const form = new URLSearchParams({
    collection,
    kind,
  });
  if (kind !== 'album') {
    form.set('index', String(index));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch('https://snapinsta.lc/media-jobs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': SNAPINSTA_UA,
        Referer: 'https://snapinsta.lc/',
        Origin: 'https://snapinsta.lc',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!res.ok) {
      const err = new Error(`SnapInsta media-jobs HTTP ${res.status}`);
      err.code = 'PROVIDER_ERROR';
      throw err;
    }

    const data = await res.json();
    if (!data || !data.job) {
      throw new Error('SnapInsta did not return a valid job ID.');
    }
    return data.job;
  } finally {
    clearTimeout(timer);
  }
}

async function pollMediaJob(jobId, maxWaitMs = 25_000) {
  const startTime = Date.now();
  while (Date.now() - startTime < maxWaitMs) {
    await new Promise(r => setTimeout(r, 1000));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`https://snapinsta.lc/media-jobs/${jobId}`, {
        headers: {
          'User-Agent': SNAPINSTA_UA,
          Referer: 'https://snapinsta.lc/',
        },
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (data && data.status === 'ready' && data.cdn_download) {
        return data;
      }
      if (data && data.status === 'error') {
        throw new Error(data.message || 'SnapInsta job failed.');
      }
    } catch (e) {
      if (e.message && e.message.includes('SnapInsta job failed')) throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`SnapInsta media job ${jobId} timed out after ${maxWaitMs}ms`);
}

async function fetchVideoDownloadUrl(collection, index = 0) {
  if (!collection) return null;
  const jobId = await createMediaJob(collection, 'video', index);
  const result = await pollMediaJob(jobId);
  return result.cdn_download;
}

async function fetchAlbumZipUrl(collection) {
  if (!collection) return null;
  const jobId = await createMediaJob(collection, 'album');
  const result = await pollMediaJob(jobId);
  return result.cdn_download;
}

module.exports = {
  SNAPINSTA_UA,
  decodeHtmlEntities,
  decodeInstaCdnUrl,
  parseSnapInstaHtml,
  extractSnapInsta,
  createMediaJob,
  pollMediaJob,
  fetchVideoDownloadUrl,
  fetchAlbumZipUrl,
};
