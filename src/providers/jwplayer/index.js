'use strict';

/**
 * Dedicated JW Player Detection and Media Extraction Module
 *
 * Implements genuine JW Player detection, configuration extraction,
 * dynamic/delayed player inspection, multi-instance handling, and
 * metadata extraction (MP4, M3U8, MPD, WebM, qualities, resolutions, durations).
 *
 * IMPORTANT: JW Player and JW Plyr (jwplyr.com) are strictly different
 * implementations. This module strictly handles genuine JW Player instances.
 */

const path = require('node:path');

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

/**
 * Check if the given HTML or hostname represents genuine JW Player.
 * Strictly excludes JW Plyr (jwplyr.com) and unrelated player libraries.
 */
function isGenuineJwPlayerHtml(html, url = '') {
  if (!html || typeof html !== 'string') return false;

  // Strict exclusion of JW Plyr (jwplyr.com / filecoster.com)
  try {
    if (url) {
      const h = new URL(url).hostname.toLowerCase();
      if (h === 'jwplyr.com' || h.endsWith('.jwplyr.com') || h === 'filecoster.com' || h.endsWith('.filecoster.com')) {
        return false;
      }
    }
  } catch (_) {}

  // 1. JW Player script library references
  const hasJwScript =
    /<script[^>]*src=["'][^"']*jwplayer[^"']*["']/i.test(html) ||
    /jwplayer(?:\.core|\.controls)?\.js/i.test(html) ||
    /cdn\.jwplayer\.com\/libraries\//i.test(html) ||
    /ssl\.p\.jwpcdn\.com\/player\/v\//i.test(html) ||
    /content\.jwplatform\.com\/libraries\//i.test(html) ||
    /content\.jwplatform\.com\/players\//i.test(html);

  // 2. JW Player stylesheet references
  const hasJwCss = /<link[^>]*href=["'][^"']*jwplayer[^"']*["']/i.test(html);

  // 3. JW Player setup call or license key
  const hasJwSetup =
    /jwplayer\s*\([^)]*\)\.setup\s*\(/i.test(html) ||
    /jwplayer\s*\(\s*\)\.setup\s*\(/i.test(html) ||
    /jwplayer\s*=\s*jwplayer\(/i.test(html) ||
    /(?:jwplayer|player)\.setup\s*\(/i.test(html) ||
    /jwplayer8quality/i.test(html) ||
    /\bjwplayer\s*\(/i.test(html);

  // 4. JW Player DOM structure classes
  const hasJwDom =
    /class=["'][^"']*\bjwplayer\b[^"']*["']/i.test(html) ||
    /class=["'][^"']*\bjw-reset\b[^"']*["']/i.test(html) ||
    /class=["'][^"']*\bjw-media\b[^"']*["']/i.test(html) ||
    /class=["'][^"']*\bjw-wrapper\b[^"']*["']/i.test(html);

  return Boolean(
    hasJwScript ||
    (hasJwCss && (hasJwSetup || hasJwDom || html.includes('iframe'))) ||
    (hasJwSetup && (hasJwScript || hasJwDom || hasJwCss)) ||
    (hasJwDom && (hasJwScript || hasJwCss))
  );
}

/**
 * Check if the URL is a direct JW Player CDN or platform URL.
 * Strictly independent from JW Plyr (jwplyr.com).
 */
function isJwPlayerUrl(rawUrl) {
  try {
    const p = new URL(String(rawUrl || '').trim());
    const h = p.hostname.toLowerCase();
    if (h === 'jwplyr.com' || h.endsWith('.jwplyr.com')) return false;
    return (
      h === 'cdn.jwplayer.com' ||
      h.endsWith('.jwplayer.com') ||
      h === 'content.jwplatform.com' ||
      h.endsWith('.jwplatform.com') ||
      h === 'ssl.p.jwpcdn.com'
    );
  } catch (_) {
    return false;
  }
}

/**
 * Helper to determine media format and kind from file URL and type
 */
function detectMediaFormat(fileUrl, explicitType = '') {
  const urlLower = String(fileUrl || '').toLowerCase();
  const typeLower = String(explicitType || '').toLowerCase();

  const isHls =
    urlLower.includes('.m3u8') ||
    typeLower.includes('hls') ||
    typeLower.includes('mpegurl') ||
    typeLower.includes('apple');

  const isDash =
    urlLower.includes('.mpd') ||
    typeLower.includes('dash');

  const isWebm =
    urlLower.includes('.webm') ||
    typeLower.includes('webm');

  const isAudio =
    urlLower.includes('.mp3') ||
    urlLower.includes('.m4a') ||
    urlLower.includes('.aac') ||
    typeLower.includes('audio');

  if (isHls) return { format: 'm3u8', kind: 'hls', contentType: 'application/x-mpegURL' };
  if (isDash) return { format: 'mpd', kind: 'dash', contentType: 'application/dash+xml' };
  if (isWebm) return { format: 'webm', kind: 'video', contentType: 'video/webm' };
  if (isAudio) return { format: urlLower.includes('.m4a') ? 'm4a' : 'mp3', kind: 'audio', contentType: 'audio/mpeg' };
  return { format: 'mp4', kind: 'video', contentType: 'video/mp4' };
}

/**
 * Helper to normalize quality string and derive resolution height
 */
function normalizeQuality(rawLabel, width, height, format) {
  let label = String(rawLabel || '').trim();
  let h = Number(height) || 0;
  let w = Number(width) || 0;

  if (h > 0) {
    if (!label || label === '0' || label.toLowerCase() === 'auto') {
      label = `${h}p`;
    }
  }

  if (label) {
    const m = label.match(/(\d{3,4})p?/i);
    if (m && !h) {
      h = parseInt(m[1], 10);
    }
  }

  if (!label || label === '0') {
    label = format === 'm3u8' ? 'HLS' : format === 'mpd' ? 'DASH' : 'Original';
  }

  return { label, height: h || 1080, width: w || (h ? Math.round(h * 16 / 9) : 1920) };
}

/**
 * Parse JSON or JS object-like string safely
 */
function parseJsObject(str) {
  if (!str) return null;
  try {
    return JSON.parse(str);
  } catch (_) {
    try {
      // Clean trailing commas, unquoted keys
      const clean = str
        .replace(/([{,]\s*)([a-zA-Z0-9_$]+)\s*:/g, '$1"$2":')
        .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"')
        .replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(clean);
    } catch (_) {
      return null;
    }
  }
}

/**
 * Synchronous Static HTML Parser for JW Player Configurations
 * Extracts media information from inline JW Player setup and script configs.
 */
function parseJwPlayerFromHtmlSync(html, pageUrl) {
  if (!html || typeof html !== 'string') return null;

  const results = {
    title: '',
    thumbnail: '',
    duration: null,
    sources: [],
    instances: [],
  };

  // 1. Extract page-level title and thumbnail fallback
  const ogTitleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i);
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (ogTitleMatch) {
    results.title = ogTitleMatch[1].trim();
  } else if (titleMatch) {
    results.title = titleMatch[1].trim();
  }

  const ogImgMatch =
    html.match(/<meta\s+property=["']og:image(?::secure_url)?["']\s+content=["']([^"']+)["']/i) ||
    html.match(/<link\s+rel=["']preload["']\s+as=["']image["']\s+href=["']([^"']+)["']/i);
  if (ogImgMatch) {
    try {
      results.thumbnail = new URL(ogImgMatch[1], pageUrl).toString();
    } catch (_) {}
  }

  // Helper to add a source cleanly
  const addSource = (fileUrl, label, type, width, height, duration) => {
    if (!fileUrl || typeof fileUrl !== 'string') return;
    if (fileUrl.startsWith('blob:') || fileUrl.startsWith('data:')) return;

    try {
      const fullUrl = new URL(fileUrl, pageUrl).toString();
      if (!isSafeUrl(fullUrl)) return;

      const fmtInfo = detectMediaFormat(fullUrl, type);
      const qInfo = normalizeQuality(label, width, height, fmtInfo.format);

      if (!results.sources.some(s => s.url === fullUrl)) {
        results.sources.push({
          url: fullUrl,
          quality: qInfo.label,
          label: qInfo.label,
          format: fmtInfo.format,
          kind: fmtInfo.kind,
          contentType: fmtInfo.contentType,
          height: qInfo.height,
          width: qInfo.width,
          duration: duration || results.duration || null,
        });
      }
    } catch (_) {}
  };

  // 2. Scan inline jwplayer setup calls: jwplayer(...).setup({ ... })
  const setupRegex = /jwplayer\s*\([^)]*\)\.setup\s*\(\s*(\{[\s\S]*?\})\s*\)/gi;
  let match;
  while ((match = setupRegex.exec(html)) !== null) {
    const rawCfg = match[1];

    const tm = rawCfg.match(/title\s*:\s*["']([^"']+)["']/i);
    if (tm) results.title = tm[1];

    const im = rawCfg.match(/image\s*:\s*["']([^"']+)["']/i);
    if (im) {
      try { results.thumbnail = new URL(im[1], pageUrl).toString(); } catch (_) {}
    }

    const dm = rawCfg.match(/duration\s*:\s*(\d+(?:\.\d+)?)/i);
    if (dm && !results.duration) results.duration = parseFloat(dm[1]);

    // Check sources array in setup
    const sourcesMatch = rawCfg.match(/sources\s*:\s*(\[[\s\S]*?\])/i);
    if (sourcesMatch) {
      const parsedSources = parseJsObject(sourcesMatch[1]);
      if (Array.isArray(parsedSources)) {
        for (const s of parsedSources) {
          if (s && s.file) {
            addSource(s.file, s.label, s.type, s.width, s.height);
          }
        }
      } else {
        // Fallback regex matching within sources block
        const fileRegex = /\{[\s\S]*?file\s*:\s*["']([^"']+)["'][\s\S]*?\}/gi;
        let fm;
        while ((fm = fileRegex.exec(sourcesMatch[1])) !== null) {
          const block = fm[0];
          const fu = fm[1];
          const lm = block.match(/label\s*:\s*["']([^"']+)["']/i);
          const tym = block.match(/type\s*:\s*["']([^"']+)["']/i);
          addSource(fu, lm ? lm[1] : '', tym ? tym[1] : '');
        }
      }
    }

    // Check single file in setup
    const singleFileMatch = rawCfg.match(/file\s*:\s*["']([^"']+)["']/i);
    if (singleFileMatch) {
      addSource(singleFileMatch[1], '', '');
    }

    // Check playlist array in setup
    const playlistMatch = rawCfg.match(/playlist\s*:\s*(\[[\s\S]*?\])/i);
    if (playlistMatch) {
      const parsedPlaylist = parseJsObject(playlistMatch[1]);
      if (Array.isArray(parsedPlaylist)) {
        for (const item of parsedPlaylist) {
          if (!item) continue;
          if (item.title) results.title = item.title;
          if (item.image) {
            try { results.thumbnail = new URL(item.image, pageUrl).toString(); } catch (_) {}
          }
          if (item.duration && !results.duration) results.duration = item.duration;
          if (Array.isArray(item.sources)) {
            for (const s of item.sources) {
              if (s && s.file) addSource(s.file, s.label, s.type, s.width, s.height, item.duration);
            }
          } else if (item.file) {
            addSource(item.file, '', '', null, null, item.duration);
          }
        }
      }
    }
  }

  // 3. Scan assigned sources array: const sources = [ ... ] (common in modern JW Player script setups)
  const directSourcesRegex = /(?:const|var|let)\s+sources\s*=\s*(\[[\s\S]*?\]);/gi;
  let dsm;
  while ((dsm = directSourcesRegex.exec(html)) !== null) {
    const parsed = parseJsObject(dsm[1]);
    if (Array.isArray(parsed)) {
      for (const s of parsed) {
        if (s && s.file) {
          addSource(s.file, s.label, s.type, s.width, s.height);
        }
      }
    }
  }

  // 4. Scan assigned options / config object: const options = { ... sources: [ ... ] ... }
  const optionsMatch = html.match(/(?:const|var|let)\s+(?:options|jwConfig|playerOptions)\s*=\s*(\{[\s\S]*?\});/i);
  if (optionsMatch) {
    const rawOpt = optionsMatch[1];
    const tm = rawOpt.match(/title\s*:\s*["']([^"']+)["']/i);
    if (tm) results.title = tm[1];

    const im = rawOpt.match(/image\s*:\s*["']([^"']+)["']/i);
    if (im) {
      try { results.thumbnail = new URL(im[1], pageUrl).toString(); } catch (_) {}
    }

    const sm = rawOpt.match(/sources\s*:\s*(\[[\s\S]*?\])/i);
    if (sm) {
      const parsed = parseJsObject(sm[1]);
      if (Array.isArray(parsed)) {
        for (const s of parsed) {
          if (s && s.file) addSource(s.file, s.label, s.type, s.width, s.height);
        }
      }
    }
  }

  if (results.sources.length === 0) return null;
  return results;
}

/**
 * Passive / Static HTML Parser for JW Player Configurations
 *
 * Extracts media information from:
 *  - Inline jwplayer().setup({ ... })
 *  - Assigned variables: options = { sources: [...] }; player.setup(options)
 *  - Sources array: const sources = [...];
 *  - Playlist array: playlist = [{ sources: [...] }]
 *  - Linked or embedded iframes (src and data-src)
 */
async function extractJwPlayerFromHtml(html, pageUrl, options = {}) {
  if (!html || typeof html !== 'string') return null;

  let results = parseJwPlayerFromHtmlSync(html, pageUrl);
  if (!results) {
    results = {
      title: '',
      thumbnail: '',
      duration: null,
      sources: [],
      instances: [],
    };
  }

  // 5. Check iframes (both src and data-src) if no sources found yet
  if (results.sources.length === 0 && options.fetchIframes !== false) {
    const iframeMatches = Array.from(
      html.matchAll(/<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/gi),
      m => m[1]
    );

    const visitedIframes = new Set();
    for (const iframeSrc of iframeMatches) {
      try {
        const fullIframeUrl = new URL(iframeSrc, pageUrl).toString();
        if (visitedIframes.has(fullIframeUrl)) continue;
        visitedIframes.add(fullIframeUrl);

        if (!isSafeUrl(fullIframeUrl)) continue;

        // Skip non-video/tracking iframes
        const iframePath = new URL(fullIframeUrl).pathname.toLowerCase();
        if (
          iframePath.includes('analytics') ||
          iframePath.includes('ads') ||
          iframePath.includes('pixel') ||
          iframePath.includes('tracker')
        ) {
          continue;
        }

        const subRes = await fetch(fullIframeUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            Referer: pageUrl,
          },
          signal: AbortSignal.timeout(12000),
        });

        if (subRes.ok) {
          const subHtml = await subRes.text();
          if (isGenuineJwPlayerHtml(subHtml, fullIframeUrl)) {
            const subParsed = await extractJwPlayerFromHtml(subHtml, fullIframeUrl, { fetchIframes: false });
            if (subParsed && subParsed.sources.length > 0) {
              if (subParsed.title) results.title = subParsed.title;
              if (subParsed.thumbnail && !results.thumbnail) results.thumbnail = subParsed.thumbnail;
              if (subParsed.duration && !results.duration) results.duration = subParsed.duration;
              for (const s of subParsed.sources) {
                if (!results.sources.some(existing => existing.url === s.url)) {
                  results.sources.push(s);
                }
              }
              break;
            }
          }
        }
      } catch (_) {}
    }
  }

  // 6. Preflight verification: prioritize accessible sources and handle 404 fallbacks
  if (results.sources.length > 0 && options.fetchIframes === false) {
    try {
      const liveSources = [];
      await Promise.all(
        results.sources.map(async (s) => {
          try {
            const headRes = await fetch(s.url, {
              method: 'HEAD',
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                Referer: pageUrl,
              },
              signal: AbortSignal.timeout(3500),
            });
            if (headRes.ok) {
              liveSources.push(s);
            } else if (headRes.status === 404 && s.url.endsWith('/index.m3u8')) {
              const altUrl = s.url.replace(/\/index\.m3u8$/, '/video/index.m3u8');
              const altHead = await fetch(altUrl, {
                method: 'HEAD',
                headers: {
                  'User-Agent':
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                  Referer: pageUrl,
                },
                signal: AbortSignal.timeout(3500),
              });
              if (altHead.ok) {
                liveSources.push({ ...s, url: altUrl });
              }
            } else if (headRes.status !== 404) {
              liveSources.push(s);
            }
          } catch (_) {
            liveSources.push(s);
          }
        })
      );
      if (liveSources.length > 0) {
        const seen = new Set();
        const deduped = [];
        for (const s of liveSources) {
          if (!seen.has(s.url)) {
            seen.add(s.url);
            deduped.push(s);
          }
        }
        results.sources = deduped;
      }
    } catch (_) {}
  }

  if (results.sources.length === 0) return null;
  return results;
}

/**
 * In-Browser / Puppeteer JW Player Detection Logic
 *
 * Runs inside the browser page across all frames (including dynamically loaded iframes),
 * interacts with delayed/dynamic initializations, and inspects genuine jwplayer() instances.
 */
async function extractJwPlayerFromBrowser(page, options = {}) {
  if (!page) return null;

  const timeoutMs = options.timeoutMs || 4000;

  // 1. Auto-trigger player facades, play buttons, or click-to-load overlays
  try {
    await page.evaluate(() => {
      const clickTargets = [
        '#facade-play-btn',
        '.facade-play-btn',
        '#video-facade',
        '.video-facade',
        '.jw-display-icon-display',
        '.jw-preview',
        '.jw-overlay',
        'button.play-btn',
        'button[aria-label*="play" i]',
        '.jwplayer',
      ];
      for (const sel of clickTargets) {
        const el = document.querySelector(sel);
        if (el) {
          try { el.click(); } catch (_) {}
        }
      }
    });
  } catch (_) {}

  // 2. Poll for player initialization if delayed
  const startTime = Date.now();
  let hasPlayerInstance = false;

  while (Date.now() - startTime < timeoutMs) {
    try {
      const foundInAny = await Promise.all(
        page.frames().map(async f => {
          try {
            return await f.evaluate(() => {
              if (typeof window.jwplayer === 'function') {
                try {
                  const p0 = window.jwplayer(0);
                  if (p0 && (typeof p0.getPlaylist === 'function' || typeof p0.getConfig === 'function')) {
                    const pl = p0.getPlaylist ? p0.getPlaylist() : [];
                    if (Array.isArray(pl) && pl.length > 0) return true;
                    const cfg = p0.getConfig ? p0.getConfig() : null;
                    if (cfg && (cfg.sources || cfg.file || cfg.playlist)) return true;
                  }
                } catch (_) {}
              }
              return false;
            });
          } catch (_) {
            return false;
          }
        })
      );

      if (foundInAny.some(Boolean)) {
        hasPlayerInstance = true;
        break;
      }
    } catch (_) {}

    await new Promise(r => setTimeout(r, 400));
  }

  // 3. Inspect every frame for genuine JW Player instances
  const detectedSources = [];
  let pageTitle = '';
  let posterThumb = '';
  let mediaDuration = null;

  for (const frame of page.frames()) {
    try {
      const frameData = await frame.evaluate(() => {
        if (typeof window.jwplayer !== 'function') {
          // Check DOM fallback for genuine JW Player
          const jwContainer = document.querySelector('.jwplayer, .jw-wrapper, .jw-media');
          if (!jwContainer) return null;
          const vid = jwContainer.querySelector('video, audio');
          if (vid && vid.src && !vid.src.startsWith('blob:') && !vid.src.startsWith('data:')) {
            return {
              isGenuine: true,
              version: 'DOM-Fallback',
              instances: [
                {
                  title: document.title || '',
                  image: vid.poster || '',
                  duration: vid.duration || null,
                  sources: [{ file: vid.src, type: vid.src.includes('.m3u8') ? 'hls' : 'mp4' }],
                },
              ],
            };
          }
          return null;
        }

        const instances = [];
        const checkedIds = new Set();

        // Method A: Check indexed players 0 to 9
        for (let i = 0; i < 10; i++) {
          try {
            const p = window.jwplayer(i);
            if (p && typeof p.getPlaylist === 'function') {
              const pId = p.id || `idx_${i}`;
              if (checkedIds.has(pId)) continue;
              checkedIds.add(pId);

              const pl = p.getPlaylist() || [];
              const cfg = typeof p.getConfig === 'function' ? p.getConfig() : {};
              const qLevels = typeof p.getQualityLevels === 'function' ? p.getQualityLevels() : [];

              instances.push({
                id: pId,
                playlist: pl,
                config: {
                  title: cfg.title,
                  image: cfg.image,
                  duration: cfg.duration,
                  sources: cfg.sources,
                  file: cfg.file,
                },
                qualityLevels: qLevels,
                state: typeof p.getState === 'function' ? p.getState() : '',
              });
            }
          } catch (_) {}
        }

        // Method B: Check elements with ID in .jwplayer containers
        document.querySelectorAll('.jwplayer[id], [id^="video_player"], [id*="player"]').forEach(el => {
          try {
            if (checkedIds.has(el.id)) return;
            const p = window.jwplayer(el.id);
            if (p && typeof p.getPlaylist === 'function') {
              checkedIds.add(el.id);
              const pl = p.getPlaylist() || [];
              const cfg = typeof p.getConfig === 'function' ? p.getConfig() : {};
              const qLevels = typeof p.getQualityLevels === 'function' ? p.getQualityLevels() : [];
              instances.push({
                id: el.id,
                playlist: pl,
                config: {
                  title: cfg.title,
                  image: cfg.image,
                  duration: cfg.duration,
                  sources: cfg.sources,
                  file: cfg.file,
                },
                qualityLevels: qLevels,
                state: typeof p.getState === 'function' ? p.getState() : '',
              });
            }
          } catch (_) {}
        });

        // Method C: Script-scoped sources or options variable if present in frame
        let scriptSources = null;
        try {
          if (Array.isArray(window.sources)) scriptSources = window.sources;
        } catch (_) {}

        return {
          isGenuine: true,
          version: window.jwplayer.version || '8.x',
          instances,
          scriptSources,
          pageTitle: document.title || '',
        };
      });

      if (!frameData || !frameData.isGenuine) continue;

      if (frameData.pageTitle && !pageTitle) pageTitle = frameData.pageTitle;

      // Process instances from this frame
      const frameUrl = frame.url();
      for (const inst of frameData.instances || []) {
        // 1. From playlist
        for (const plItem of inst.playlist || []) {
          if (!plItem) continue;
          if (plItem.title && !pageTitle) pageTitle = plItem.title;
          if (plItem.image && !posterThumb) posterThumb = plItem.image;
          if (plItem.duration && !mediaDuration) mediaDuration = plItem.duration;

          const sourcesList = Array.isArray(plItem.sources) && plItem.sources.length > 0
            ? plItem.sources
            : Array.isArray(plItem.allSources) && plItem.allSources.length > 0
            ? plItem.allSources
            : plItem.file
            ? [{ file: plItem.file }]
            : [];

          for (const s of sourcesList) {
            if (s && s.file) {
              detectedSources.push({
                file: s.file,
                label: s.label || '',
                type: s.type || '',
                width: s.width || null,
                height: s.height || null,
                duration: plItem.duration || null,
                title: plItem.title || pageTitle,
                image: plItem.image || posterThumb,
                frameUrl,
              });
            }
          }
        }

        // 2. From config fallback
        if (inst.config) {
          if (inst.config.title && !pageTitle) pageTitle = inst.config.title;
          if (inst.config.image && !posterThumb) posterThumb = inst.config.image;
          if (inst.config.duration && !mediaDuration) mediaDuration = inst.config.duration;

          if (Array.isArray(inst.config.sources)) {
            for (const s of inst.config.sources) {
              if (s && s.file) {
                detectedSources.push({
                  file: s.file,
                  label: s.label || '',
                  type: s.type || '',
                  width: s.width || null,
                  height: s.height || null,
                  duration: inst.config.duration || null,
                  title: inst.config.title || pageTitle,
                  image: inst.config.image || posterThumb,
                  frameUrl,
                });
              }
            }
          } else if (inst.config.file) {
            detectedSources.push({
              file: inst.config.file,
              label: '',
              type: '',
              duration: inst.config.duration || null,
              title: inst.config.title || pageTitle,
              image: inst.config.image || posterThumb,
              frameUrl,
            });
          }
        }

        // 3. From quality levels metadata
        if (Array.isArray(inst.qualityLevels) && inst.qualityLevels.length > 0) {
          for (const q of inst.qualityLevels) {
            // Quality levels might specify width/height/label
            const matchSource = detectedSources.find(s => s.frameUrl === frameUrl);
            if (matchSource && !matchSource.qualityLevels) {
              matchSource.qualityLevels = inst.qualityLevels;
            }
          }
        }
      }

      // 4. From script-scoped sources variable
      if (Array.isArray(frameData.scriptSources)) {
        for (const s of frameData.scriptSources) {
          if (s && s.file) {
            detectedSources.push({
              file: s.file,
              label: s.label || '',
              type: s.type || '',
              width: s.width || null,
              height: s.height || null,
              frameUrl,
            });
          }
        }
      }
    } catch (_) {}
  }

  if (detectedSources.length === 0) return null;

  return {
    title: pageTitle,
    thumbnail: posterThumb,
    duration: mediaDuration,
    sources: detectedSources,
  };
}

/**
 * Dedicated JW Player Provider Analysis Function
 * Resolves media sources from target URL and returns standard buildStandardResult.
 */
async function analyzeJwPlayer(targetUrl, options = {}) {
  if (!isSafeUrl(targetUrl)) {
    const err = new Error('Please enter a valid, safe public HTTP or HTTPS webpage URL.');
    err.code = 'INVALID_URL';
    err.status = 400;
    throw err;
  }

  const { buildStandardResult } = require('../universalFetchProvider');

  let pageRes = null;
  try {
    pageRes = await fetch(targetUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Referer: targetUrl,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(12000),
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
    err.status = pageRes.status;
    throw err;
  }

  const finalUrl = pageRes.url || targetUrl;
  const html = await pageRes.text();

  const jwData = await extractJwPlayerFromHtml(html, finalUrl, { fetchIframes: true });
  if (!jwData || !jwData.sources || jwData.sources.length === 0) {
    const err = new Error('No JW Player media streams found on this webpage.');
    err.code = 'NO_MEDIA_FOUND';
    err.status = 404;
    throw err;
  }

  return await buildStandardResult({
    title: jwData.title || 'JW Player Video',
    author: new URL(finalUrl).hostname.replace(/^www\./, ''),
    duration: jwData.duration ? String(jwData.duration) : '',
    thumbnail: jwData.thumbnail || '',
    platform: 'jwplayer',
    sourceUrl: finalUrl,
    sources: jwData.sources,
    referer: finalUrl,
  });
}

module.exports = {
  isSafeUrl,
  isGenuineJwPlayerHtml,
  isJwPlayerUrl,
  detectMediaFormat,
  normalizeQuality,
  parseJwPlayerFromHtmlSync,
  extractJwPlayerFromHtml,
  extractJwPlayerFromBrowser,
  analyzeJwPlayer,
};
