'use strict';

/**
 * Instagram Account Pack Provider (src/providers/instagram/account_pack.js)
 *
 * Completely isolated from TikTok Account Pack and single-URL Fetch Media / Downloader.
 * Supports public Instagram profiles via SnapInsta Profile Viewer & pagination:
 *  - Single Photos       -> <username>_<postId>.<ext>
 *  - Multi-item Carousel -> <username>_<postId>_01.<ext>, <username>_<postId>_02.<ext>, ...
 *  - Video Posts         -> <username>_<postId>.mp4
 *  - Reels               -> <username>_<reelId>.mp4
 *  - Mixed Content       -> processed together with real media verification
 *
 * Produces a flat-root ZIP archive (zero folders) with strict integrity verification.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const config = require('../../config');
const logger = require('../../logger');
const { SavetikStreamRegistry } = require('../savetik');
const { detectToolchain, cleanEnv } = require('../../tooling');
const {
  decodeHtmlEntities,
  decodeInstaCdnUrl,
  createMediaJob,
  pollMediaJob,
  SNAPINSTA_UA,
} = require('./snapinsta');

const RETRYABLE_HTTP_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const RESERVED_IG_PATHS = new Set([
  'p',
  'reel',
  'reels',
  'tv',
  'stories',
  'explore',
  'accounts',
  'direct',
  'about',
  'legal',
  'developer',
  'privacy',
  'terms',
  'directory',
  'api',
]);

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function createIgPackError(code, status, message) {
  const err = new Error(message || 'Gagal memproses akun Instagram.');
  err.code = code || 'SCRAPER_FAILED';
  err.status = status || 502;
  return err;
}

function generateRandomToken(len = 8) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function safeRmDir(dirPath) {
  try {
    if (dirPath && fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  } catch (_) {}
}

function stripTagsAndEntities(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function isReelMediaSrc(rawSrc) {
  const src = String(rawSrc || '');
  if (!src) return false;
  if (/INSTAGRAM\.CLIPS|reels_permanent|Q0xJUFM/i.test(src)) return true;
  try {
    const u = new URL(src);
    const efg = u.searchParams.get('efg');
    if (efg) {
      const decoded = Buffer.from(efg, 'base64').toString('utf8');
      if (/INSTAGRAM\.CLIPS|\.CLIPS\./i.test(decoded)) return true;
    }
  } catch (_) {}
  return false;
}

function validateMp4Buffer(buf, contentType = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 1500) return false;
  const ct = String(contentType).toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) {
    return false;
  }
  if (ct.startsWith('image/')) return false;

  // ISO BMFF / MP4: ftyp box near start
  if (buf.length >= 12 && buf.slice(4, 8).toString('ascii') === 'ftyp') {
    return true;
  }
  // WebM / Matroska: 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return true;
  }
  // Fallback atom scan
  const head = buf.slice(0, Math.min(buf.length, 4096));
  if (head.includes(Buffer.from('ftyp')) && (head.includes(Buffer.from('moov')) || head.includes(Buffer.from('mdat')))) {
    return true;
  }
  return false;
}

function validateImageBuffer(buf, contentType = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 400) return false;
  const ct = String(contentType).toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json')) {
    return false;
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { valid: true, ext: 'jpg' };
  }
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { valid: true, ext: 'png' };
  }
  // WebP
  if (
    buf.length >= 12 &&
    buf.slice(0, 4).toString('ascii') === 'RIFF' &&
    buf.slice(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, ext: 'webp' };
  }
  return false;
}

function parseStatNumber(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!digits) return null;
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? n : null;
}

class InstagramAccountPackProvider {
  constructor(options = {}) {
    this.registry = options.registry || new SavetikStreamRegistry();
    this.jobsRootDir = options.jobsRootDir || path.join(config.jobsDir, 'ig_account_packs');
    this.jobTtlMs = options.jobTtlMs || config.downloadTtlMs || 15 * 60 * 1000;
    this.maxActiveJobsPerClient = options.maxActiveJobsPerClient || 2;
    this.maxZipBytes = options.maxZipBytes || 500 * 1024 * 1024;
    this.analysisTtlMs = options.analysisTtlMs || 20 * 60 * 1000;
    this.requestTimeoutMs = options.requestTimeoutMs || 25_000;
    this.jobs = new Map();
    this.analysisCache = new Map();

    try {
      fs.mkdirSync(this.jobsRootDir, { recursive: true });
    } catch (_) {}
  }

  normalizeUsername(input) {
    if (!input || typeof input !== 'string') {
      throw createIgPackError(
        'INVALID_USERNAME',
        400,
        'Masukkan username atau URL profil Instagram yang valid (contoh: @natgeo atau https://www.instagram.com/natgeo/).'
      );
    }

    let raw = input.trim();
    if (!raw) {
      throw createIgPackError(
        'INVALID_USERNAME',
        400,
        'Masukkan username atau URL profil Instagram yang valid.'
      );
    }

    if (/^(?:https?:\/\/)?(?:[\w-]+\.)?(?:instagram\.com|instagr\.am)\//i.test(raw)) {
      const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      let parsed;
      try {
        parsed = new URL(withProto);
      } catch (_) {
        throw createIgPackError('INVALID_USERNAME', 400, 'URL profil Instagram tidak valid.');
      }

      const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
      if (host !== 'instagram.com' && host !== 'instagr.am') {
        throw createIgPackError('INVALID_USERNAME', 400, 'Masukkan URL profil Instagram (instagram.com/username).');
      }

      const segments = parsed.pathname
        .split('/')
        .map(s => s.trim())
        .filter(Boolean);

      if (segments.length === 0) {
        throw createIgPackError('INVALID_USERNAME', 400, 'URL tidak memuat username profil Instagram.');
      }

      const first = segments[0].replace(/^@+/, '');
      if (RESERVED_IG_PATHS.has(first.toLowerCase())) {
        throw createIgPackError(
          'INVALID_USERNAME',
          400,
          'Masukkan URL profil Instagram (bukan link postingan/reel tunggal).'
        );
      }
      raw = first;
    } else if (/^https?:\/\//i.test(raw) || raw.includes('/')) {
      throw createIgPackError(
        'INVALID_USERNAME',
        400,
        'Masukkan username Instagram atau tautan profil https://www.instagram.com/username/.'
      );
    }

    const cleaned = raw.replace(/^@+/, '').trim().toLowerCase();
    if (!/^[a-z0-9._]{1,30}$/.test(cleaned) || RESERVED_IG_PATHS.has(cleaned)) {
      throw createIgPackError(
        'INVALID_USERNAME',
        400,
        'Format username Instagram tidak valid. Gunakan huruf, angka, titik, atau garis bawah (1–30 karakter).'
      );
    }

    return cleaned;
  }

  async postSnapInstaForm(endpoint, formObj, timeoutMs = this.requestTimeoutMs) {
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) {
        await sleep(750 * attempt);
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(`https://snapinsta.lc${endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': SNAPINSTA_UA,
            Referer: 'https://snapinsta.lc/',
            Origin: 'https://snapinsta.lc',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: new URLSearchParams(formObj).toString(),
          signal: controller.signal,
        });

        const text = await res.text();
        if (RETRYABLE_HTTP_STATUS.has(res.status)) {
          lastErr = createIgPackError('SCRAPER_FAILED', 502, `Sumber Instagram sibuk (HTTP ${res.status}).`);
          continue;
        }
        if (!res.ok) {
          throw createIgPackError('SCRAPER_FAILED', 502, `Sumber Instagram mengembalikan HTTP ${res.status}.`);
        }

        if (text.trim().startsWith('{')) {
          try {
            const j = JSON.parse(text.trim());
            const msg = String(j.mess || j.error || '').trim();
            if (msg) {
              if (/local_busy|rate|too many|busy/i.test(msg)) {
                lastErr = createIgPackError('UPSTREAM_RATE_LIMITED', 503, msg);
                continue;
              }
              if (/private|restricted|login/i.test(msg)) {
                throw createIgPackError(
                  'ACCOUNT_PRIVATE',
                  403,
                  'Akun Instagram ini bersifat privat atau dibatasi sehingga media tidak dapat diakses.'
                );
              }
              throw createIgPackError(
                'ACCOUNT_NOT_FOUND',
                404,
                'Akun Instagram tidak ditemukan atau belum tersedia secara publik.'
              );
            }
          } catch (e) {
            if (e.code === 'ACCOUNT_PRIVATE' || e.code === 'ACCOUNT_NOT_FOUND') throw e;
          }
        }

        return text;
      } catch (err) {
        if (err.code === 'ACCOUNT_PRIVATE' || err.code === 'ACCOUNT_NOT_FOUND') {
          throw err;
        }
        if (err.name === 'AbortError') {
          lastErr = createIgPackError('SCRAPER_TIMEOUT', 504, 'Waktu pemindaian profil Instagram habis.');
        } else {
          lastErr = err;
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr || createIgPackError('SCRAPER_FAILED', 502, 'Gagal mengambil data profil Instagram.');
  }

  parseProfileHeader(html, fallbackUsername) {
    const clean = String(html || '');
    const secMatch = clean.match(/<section[^>]*class="[^"]*profile-viewer[^"]*"[^>]*>/i);
    const secTag = secMatch ? secMatch[0] : '';

    const attr = (tag, name) => {
      const m = tag.match(new RegExp(`${name}=["']([^"']*)["']`, 'i'));
      return m ? decodeHtmlEntities(m[1]) : '';
    };

    const username = (attr(secTag, 'data-username') || fallbackUsername || '').toLowerCase();
    const viewerSession = attr(secTag, 'data-viewer-session');
    const restricted = attr(secTag, 'data-viewer-restricted').toLowerCase() === 'true';
    const rawAvatar = attr(secTag, 'data-viewer-avatar');

    let displayName = username ? `@${username}` : 'Instagram Creator';
    const summaryMatch = clean.match(/<div[^>]*class="[^"]*viewer-profile-summary[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i) ||
      clean.match(/<div[^>]*class="[^"]*viewer-profile-summary[^"]*"[^>]*>([\s\S]{0,1600})/i);
    const summaryHtml = summaryMatch ? summaryMatch[1] : clean;

    const h2Match = summaryHtml.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    if (h2Match && h2Match[1]) {
      const parsedName = stripTagsAndEntities(h2Match[1]);
      if (parsedName) displayName = parsedName;
    }

    const bioMatch = summaryHtml.match(/<p[^>]*class="[^"]*viewer-bio[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    const signature = bioMatch ? stripTagsAndEntities(bioMatch[1]) : '';

    let followers = null;
    let following = null;
    let accountPostCount = null;
    const statsPairs = [...summaryHtml.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)];
    for (const m of statsPairs) {
      const label = stripTagsAndEntities(m[1]).toLowerCase();
      const val = parseStatNumber(stripTagsAndEntities(m[2]));
      if (label.includes('follower')) followers = val;
      else if (label.includes('following')) following = val;
      else if (label.includes('post')) accountPostCount = val;
    }

    let avatar = null;
    if (rawAvatar) {
      const tok = this.registry.registerThumbnail(rawAvatar);
      avatar = `/api/download/thumb/${tok}`;
    }

    return {
      username,
      displayName,
      avatar,
      rawAvatar,
      signature,
      followers,
      following,
      accountPostCount,
      viewerSession,
      restricted,
    };
  }

  extractAfterCursor(html) {
    const btnMatch =
      String(html || '').match(/<button[^>]*class="[^"]*profile-more[^"]*"[^>]*data-after=["']([^"']+)["']/i) ||
      String(html || '').match(/<button[^>]*data-after=["']([^"']+)["'][^>]*class="[^"]*profile-more[^"]*"/i);
    return btnMatch ? decodeHtmlEntities(btnMatch[1]) : null;
  }

  parsePostsFromHtml(html, username, seenIds = new Set()) {
    const clean = String(html || '');
    // Slice to posts section if full overview HTML was returned (avoid scraping highlights/stories into feed posts)
    let postsChunk = clean;
    const postsSecIdx = clean.search(/<section[^>]*data-section=["']posts["'][^>]*>/i);
    if (postsSecIdx !== -1) {
      postsChunk = clean.slice(postsSecIdx);
    }

    const blocks = postsChunk.split(/<article\s+class=["'][^"']*profile-post[^"']*["'][^>]*data-post-id=/i);
    const parsedPosts = [];

    for (let i = 1; i < blocks.length; i += 1) {
      const blk = blocks[i];
      const idMatch = blk.match(/^["']([^"']+)["']/);
      const postId = idMatch ? idMatch[1].trim() : '';
      if (!postId || seenIds.has(postId)) continue;

      const capMatch = blk.match(/<p[^>]*class=["'][^"']*profile-post-caption[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
      const caption = capMatch ? stripTagsAndEntities(capMatch[1]).slice(0, 260) : '';

      const collMatch = blk.match(/data-collection=["']([^"']+)["']/i);
      const collection = collMatch ? collMatch[1] : null;

      // Match each individual download-items article inside this post
      const itemArticles = blk.match(/<article\s+class=["'][^"']*download-items[^"']*["'][\s\S]*?<\/article>/gi) || [];
      const mediaItems = [];

      for (let mIdx = 0; mIdx < itemArticles.length; mIdx += 1) {
        const art = itemArticles[mIdx];
        const attrVal = name => {
          const m = art.match(new RegExp(`${name}=["']([^"']*)["']`, 'i'));
          return m ? decodeHtmlEntities(m[1]) : '';
        };

        const rawType = (attrVal('data-media-type') || '').toLowerCase();
        const rawSrc = attrVal('data-media-src');
        const rawPoster = attrVal('data-media-poster');
        const rawIndex = attrVal('data-media-index');
        const rawTaken = attrVal('data-media-taken');
        const mediaId = attrVal('data-media-id') || `${postId}_${mIdx}`;

        if (!rawSrc) continue;

        const isVideo = rawType === 'video' || /\.mp4(?:\?|$)/i.test(rawSrc);
        const isReel = isVideo && isReelMediaSrc(rawSrc);
        const decodedCdn = isVideo ? rawSrc : decodeInstaCdnUrl(rawSrc);
        const candidateUrls = isVideo
          ? [rawSrc]
          : Array.from(new Set([rawSrc, decodedCdn].filter(Boolean)));

        const idxNum = rawIndex !== '' ? Number.parseInt(rawIndex, 10) : mIdx;
        const takenNum = rawTaken ? Number.parseInt(rawTaken, 10) : null;

        mediaItems.push({
          index: Number.isFinite(idxNum) ? idxNum : mIdx,
          mediaId,
          type: isVideo ? 'video' : 'photo',
          isReel,
          rawSrc,
          candidateUrls,
          posterUrl: rawPoster || (!isVideo ? rawSrc : ''),
          taken: Number.isFinite(takenNum) ? takenNum : null,
        });
      }

      if (mediaItems.length === 0) continue;
      mediaItems.sort((a, b) => a.index - b.index);
      seenIds.add(postId);

      const isCarousel = mediaItems.length > 1;
      const firstItem = mediaItems[0];
      let type = 'photo';
      let postType = 'PHOTO';
      if (isCarousel) {
        type = 'carousel';
        postType = 'CAROUSEL';
      } else if (firstItem.type === 'video') {
        type = firstItem.isReel ? 'reel' : 'video';
        postType = firstItem.isReel ? 'REEL' : 'VIDEO';
      }

      const rawThumb = firstItem.posterUrl || firstItem.rawSrc;
      const thumbToken = rawThumb ? this.registry.registerThumbnail(rawThumb) : null;
      const createdAt = mediaItems.find(m => m.taken)?.taken || null;

      parsedPosts.push({
        id: postId,
        type,
        postType,
        url:
          type === 'reel'
            ? `https://www.instagram.com/reel/${postId}/`
            : `https://www.instagram.com/p/${postId}/`,
        caption: caption || `Instagram ${postType.toLowerCase()} ${postId}`,
        createdAt,
        collection,
        mediaCount: mediaItems.length,
        thumbnail: thumbToken ? `/api/download/thumb/${thumbToken}` : null,
        mediaItems,
      });
    }

    return parsedPosts;
  }

  async analyzeAccount(usernameOrUrl, options = {}) {
    const uname = this.normalizeUsername(usernameOrUrl);
    const mediaType = String(options.mediaType || options.type || 'all').toLowerCase();
    const parsedLimit = Number.parseInt(options.limit, 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 500) : 0;
    const sort = String(options.sort || 'latest').toLowerCase() === 'oldest' ? 'oldest' : 'latest';

    logger.info('ig_account_pack_analyze_started', {
      username: uname,
      mediaType,
      limit,
      sort,
    });

    const firstHtml = await this.postSnapInstaForm('/process', {
      q: `https://www.instagram.com/${uname}/`,
      scope: 'home',
      lang: 'en',
    });

    const header = this.parseProfileHeader(firstHtml, uname);
    const seenIds = new Set();
    const allPosts = [];

    const firstPagePosts = this.parsePostsFromHtml(firstHtml, header.username || uname, seenIds);
    allPosts.push(...firstPagePosts);

    if (allPosts.length === 0 && header.restricted) {
      throw createIgPackError(
        'ACCOUNT_PRIVATE',
        403,
        `Akun @${uname} bersifat privat atau dibatasi oleh Instagram sehingga tidak bisa diakses.`
      );
    }

    let after = this.extractAfterCursor(firstHtml);
    let pageCount = 1;
    const maxPages = limit === 0 || sort === 'oldest' ? 18 : Math.min(18, Math.ceil(limit / 18) + 2);

    const countMatching = () => {
      if (mediaType === 'all') return allPosts.length;
      if (mediaType === 'photos') return allPosts.filter(p => p.type === 'photo').length;
      if (mediaType === 'carousels') return allPosts.filter(p => p.type === 'carousel').length;
      if (mediaType === 'videos') return allPosts.filter(p => p.type === 'video' || p.type === 'reel').length;
      if (mediaType === 'reels') return allPosts.filter(p => p.type === 'reel').length;
      return allPosts.length;
    };

    while (
      after &&
      header.viewerSession &&
      pageCount < maxPages &&
      (limit === 0 || sort === 'oldest' || countMatching() < limit)
    ) {
      await sleep(250);
      pageCount += 1;
      let pageHtml = '';
      try {
        pageHtml = await this.postSnapInstaForm('/viewer', {
          username: header.username || uname,
          viewerSession: header.viewerSession,
          view: 'posts',
          after,
          lang: 'en',
        });
      } catch (err) {
        logger.warn('ig_account_pack_pagination_stopped', {
          username: uname,
          page: pageCount,
          error: err.message,
        });
        break;
      }

      const nextPosts = this.parsePostsFromHtml(pageHtml, header.username || uname, seenIds);
      if (nextPosts.length === 0) break;
      allPosts.push(...nextPosts);
      const nextAfter = this.extractAfterCursor(pageHtml);
      if (!nextAfter || nextAfter === after) break;
      after = nextAfter;
    }

    if (allPosts.length === 0) {
      if (header.restricted) {
        throw createIgPackError('ACCOUNT_PRIVATE', 403, `Akun @${uname} bersifat privat.`);
      }
      throw createIgPackError(
        'NO_PUBLIC_POSTS',
        404,
        `Tidak ada postingan publik yang ditemukan pada akun @${uname}.`
      );
    }

    const discoveredSummary = {
      discoveredTotal: allPosts.length,
      discoveredPhotos: allPosts.filter(p => p.type === 'photo').length,
      discoveredCarousels: allPosts.filter(p => p.type === 'carousel').length,
      discoveredVideos: allPosts.filter(p => p.type === 'video').length,
      discoveredReels: allPosts.filter(p => p.type === 'reel').length,
    };

    let filtered = allPosts;
    if (mediaType === 'photos') {
      filtered = allPosts.filter(p => p.type === 'photo');
    } else if (mediaType === 'carousels') {
      filtered = allPosts.filter(p => p.type === 'carousel');
    } else if (mediaType === 'videos') {
      filtered = allPosts.filter(p => p.type === 'video' || p.type === 'reel');
    } else if (mediaType === 'reels') {
      filtered = allPosts.filter(p => p.type === 'reel');
    }

    if (sort === 'oldest') {
      filtered = [...filtered].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    } else {
      filtered = [...filtered].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }

    if (limit > 0) {
      filtered = filtered.slice(0, limit);
    }

    const summary = {
      total: filtered.length,
      photos: filtered.filter(p => p.type === 'photo').length,
      carousels: filtered.filter(p => p.type === 'carousel').length,
      videos: filtered.filter(p => p.type === 'video').length,
      reels: filtered.filter(p => p.type === 'reel').length,
      ...discoveredSummary,
    };

    const profile = {
      username: header.username || uname,
      displayName: header.displayName,
      avatar: header.avatar,
      signature: header.signature,
      followers: header.followers,
      following: header.following,
      accountPostCount: header.accountPostCount,
      restricted: header.restricted,
      postsCount: filtered.length,
    };

    // Cache full analyzed posts so pack creation is instant
    this.analysisCache.set(profile.username, {
      createdAt: Date.now(),
      profile,
      allPosts,
    });
    this.pruneAnalysisCache();

    logger.info('ig_account_pack_analyze_completed', {
      username: profile.username,
      total: filtered.length,
      photos: summary.photos,
      carousels: summary.carousels,
      videos: summary.videos,
      reels: summary.reels,
    });

    return {
      success: true,
      platform: 'instagram',
      username: profile.username,
      profile,
      posts: filtered,
      summary,
      stats: summary,
    };
  }

  pruneAnalysisCache() {
    const now = Date.now();
    for (const [k, v] of this.analysisCache.entries()) {
      if (now - v.createdAt > this.analysisTtlMs) {
        this.analysisCache.delete(k);
      }
    }
  }

  async createPackJob({ username, mediaType = 'all', limit = 0, sort = 'latest', selectedPostIds = [], clientHash = 'anon' }) {
    const uname = this.normalizeUsername(username);
    const activeForClient = Array.from(this.jobs.values()).filter(
      j =>
        j.clientHash === clientHash &&
        !['completed', 'failed', 'expired'].includes(j.status)
    );
    if (activeForClient.length >= this.maxActiveJobsPerClient) {
      throw createIgPackError(
        'TOO_MANY_ACTIVE_JOBS',
        429,
        'Terlalu banyak proses unduhan Instagram Pack yang sedang berjalan. Tunggu hingga selesai.'
      );
    }

    this.pruneAnalysisCache();
    let cached = this.analysisCache.get(uname);
    let targetPosts = [];

    if (!cached) {
      const analyzed = await this.analyzeAccount(uname, { mediaType, limit, sort });
      cached = this.analysisCache.get(analyzed.username);
    }

    const poolPosts = (cached && cached.allPosts) || [];
    if (Array.isArray(selectedPostIds) && selectedPostIds.length > 0) {
      const idSet = new Set(selectedPostIds.map(String));
      targetPosts = poolPosts.filter(p => idSet.has(String(p.id)));
      if (targetPosts.length === 0) {
        // Re-fetch in case selection came from deeper pagination
        const reAnalyzed = await this.analyzeAccount(uname, { mediaType: 'all', limit: 0, sort });
        targetPosts = (reAnalyzed.posts || []).filter(p => idSet.has(String(p.id)));
      }
    } else {
      let filtered = poolPosts;
      const mt = String(mediaType || 'all').toLowerCase();
      if (mt === 'photos') filtered = filtered.filter(p => p.type === 'photo');
      else if (mt === 'carousels') filtered = filtered.filter(p => p.type === 'carousel');
      else if (mt === 'videos') filtered = filtered.filter(p => p.type === 'video' || p.type === 'reel');
      else if (mt === 'reels') filtered = filtered.filter(p => p.type === 'reel');

      if (sort === 'oldest') {
        filtered = [...filtered].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      } else {
        filtered = [...filtered].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      }
      const parsedLim = Number.parseInt(limit, 10);
      targetPosts = parsedLim > 0 ? filtered.slice(0, parsedLim) : filtered;
    }

    if (targetPosts.length === 0) {
      throw createIgPackError('NO_PUBLIC_POSTS', 404, 'Tidak ada postingan yang cocok untuk diunduh.');
    }

    const jobId = `iga_${crypto.randomBytes(12).toString('hex')}`;
    const jobDir = path.join(this.jobsRootDir, jobId);
    const filesDir = path.join(jobDir, 'files');
    fs.mkdirSync(filesDir, { recursive: true });

    const zipFilename = `mdy.web.id-ig-${uname}-${generateRandomToken(8)}.zip`;
    const zipPath = path.join(jobDir, zipFilename);

    const job = {
      jobId,
      clientHash,
      username: uname,
      jobDir,
      filesDir,
      zipFilename,
      zipPath,
      targetPosts,
      status: 'queued',
      stageText: 'Queued for Instagram media extraction...',
      progress: 0,
      totalPosts: targetPosts.length,
      processedPosts: 0,
      photosDownloaded: 0,
      carouselPosts: 0,
      carouselImagesDownloaded: 0,
      videosDownloaded: 0,
      reelsDownloaded: 0,
      totalMediaFiles: 0,
      downloadedFiles: 0,
      failedFiles: 0,
      retryingCount: 0,
      zipSize: 0,
      manifest: null,
      error: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      expiresAt: Date.now() + this.jobTtlMs,
    };

    this.jobs.set(jobId, job);

    // Run pack job asynchronously
    setImmediate(() => {
      this.runPackJob(jobId).catch(err => {
        const j = this.jobs.get(jobId);
        if (j) {
          j.status = 'failed';
          j.stageText = err.message || 'Gagal membuat paket ZIP Instagram.';
          j.error = {
            code: err.code || 'ZIP_CREATION_FAILED',
            message: err.message || 'Gagal membuat paket ZIP Instagram.',
          };
          j.updatedAt = Date.now();
        }
      });
    });

    return {
      success: true,
      jobId,
      status: 'queued',
      username: uname,
      totalPosts: targetPosts.length,
    };
  }

  async fetchBufferWithHeaders(url, referer, timeoutMs = 35_000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': SNAPINSTA_UA,
          Referer: referer,
        },
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!res.ok) {
        return { ok: false, status: res.status, reason: `HTTP ${res.status}` };
      }
      const ct = res.headers.get('content-type') || '';
      const buf = Buffer.from(await res.arrayBuffer());
      return { ok: true, buf, contentType: ct };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        reason: err.name === 'AbortError' ? 'Download timeout' : err.message || 'Network error',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async downloadSingleMediaItem(post, item, uname) {
    const isVideo = item.type === 'video';
    let lastReason = 'Media source unavailable';
    let retriesUsed = 0;

    const candidates = [...(item.candidateUrls || [])];

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt > 0) {
        retriesUsed += 1;
        await sleep(600 * attempt);
      }

      for (const candidateUrl of candidates) {
        const referer = candidateUrl.includes('beubagah') || candidateUrl.includes('snapinsta')
          ? 'https://snapinsta.lc/'
          : 'https://www.instagram.com/';
        const fetched = await this.fetchBufferWithHeaders(candidateUrl, referer);
        if (!fetched.ok) {
          lastReason = fetched.reason || 'Upstream download failed';
          continue;
        }

        if (isVideo) {
          if (validateMp4Buffer(fetched.buf, fetched.contentType)) {
            return { ok: true, buf: fetched.buf, ext: 'mp4', retries: retriesUsed };
          }
          lastReason = 'Invalid video stream (not MP4/WebM)';
        } else {
          const imgCheck = validateImageBuffer(fetched.buf, fetched.contentType);
          if (imgCheck && imgCheck.valid) {
            return { ok: true, buf: fetched.buf, ext: imgCheck.ext, retries: retriesUsed };
          }
          lastReason = 'Invalid image payload';
        }
      }

      // Fallback for expired video URLs via SnapInsta media-jobs resolver
      if (isVideo && post.collection && attempt >= 1) {
        try {
          const jobToken = await createMediaJob(post.collection, 'video', item.index || 0);
          const ready = await pollMediaJob(jobToken, 15_000);
          if (ready && ready.cdn_download) {
            const fetched = await this.fetchBufferWithHeaders(ready.cdn_download, 'https://snapinsta.lc/');
            if (fetched.ok && validateMp4Buffer(fetched.buf, fetched.contentType)) {
              return { ok: true, buf: fetched.buf, ext: 'mp4', retries: retriesUsed };
            }
          }
        } catch (err) {
          lastReason = err.message || lastReason;
        }
      }
    }

    return { ok: false, reason: lastReason, retries: retriesUsed };
  }

  async runPackJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return;

    const safeUsername = job.username.replace(/[^a-zA-Z0-9._]/g, '_');
    const tasks = [];

    for (let pIdx = 0; pIdx < job.targetPosts.length; pIdx += 1) {
      const post = job.targetPosts[pIdx];
      const safePostId = String(post.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      const isCarousel = post.type === 'carousel' || post.mediaItems.length > 1;

      for (let mIdx = 0; mIdx < post.mediaItems.length; mIdx += 1) {
        const item = post.mediaItems[mIdx];
        const slidePad = String(mIdx + 1).padStart(2, '0');
        const defaultExt = item.type === 'video' ? 'mp4' : 'jpg';
        const baseFilename = isCarousel
          ? `${safeUsername}_${safePostId}_${slidePad}.${defaultExt}`
          : `${safeUsername}_${safePostId}.${defaultExt}`;

        tasks.push({
          post,
          item,
          isCarousel,
          baseFilename,
          postTypeLabel: post.postType,
        });
      }
    }

    job.status = 'downloading';
    job.stageText = `Downloading ${tasks.length} media files from ${job.targetPosts.length} posts...`;
    job.progress = 5;
    job.updatedAt = Date.now();

    const usedNames = new Set();
    const savedEntries = [];
    const manifestItems = [];
    const processedPostIds = new Set();
    const carouselPostIds = new Set();
    let totalBytes = 0;
    let completedTasks = 0;
    let nextIdx = 0;

    const ensureUniqueFilename = candidate => {
      let clean = path.basename(String(candidate || 'file.bin')).replace(/[/\\]/g, '');
      if (!usedNames.has(clean)) {
        usedNames.add(clean);
        return clean;
      }
      const dot = clean.lastIndexOf('.');
      const stem = dot > 0 ? clean.slice(0, dot) : clean;
      const ext = dot > 0 ? clean.slice(dot) : '';
      let n = 1;
      while (usedNames.has(`${stem}_dup${n}${ext}`)) n += 1;
      clean = `${stem}_dup${n}${ext}`;
      usedNames.add(clean);
      return clean;
    };

    const concurrency = 3;
    const worker = async () => {
      while (nextIdx < tasks.length) {
        const current = tasks[nextIdx++];
        const res = await this.downloadSingleMediaItem(current.post, current.item, job.username);
        completedTasks += 1;
        processedPostIds.add(current.post.id);
        job.processedPosts = processedPostIds.size;
        job.retryingCount += res.retries || 0;

        if (res.ok && res.buf) {
          totalBytes += res.buf.length;
          if (totalBytes > this.maxZipBytes) {
            throw createIgPackError(
              'STORAGE_LIMIT_EXCEEDED',
              413,
              'Total ukuran media melebihi batas maksimum penyimpanan sementara (500 MB).'
            );
          }

          const dot = current.baseFilename.lastIndexOf('.');
          const stem = dot > 0 ? current.baseFilename.slice(0, dot) : current.baseFilename;
          const desiredName = `${stem}.${res.ext}`;
          const finalName = ensureUniqueFilename(desiredName);

          fs.writeFileSync(path.join(job.filesDir, finalName), res.buf);
          savedEntries.push(finalName);

          if (current.isCarousel) {
            carouselPostIds.add(current.post.id);
            job.carouselPosts = carouselPostIds.size;
            job.carouselImagesDownloaded += 1;
          } else if (current.post.type === 'reel') {
            job.reelsDownloaded += 1;
          } else if (current.post.type === 'video') {
            job.videosDownloaded += 1;
          } else {
            job.photosDownloaded += 1;
          }

          job.downloadedFiles = savedEntries.length;
          job.totalMediaFiles = savedEntries.length;

          manifestItems.push({
            index: String(manifestItems.length + 1).padStart(3, '0'),
            postId: current.post.id,
            postUrl: current.post.url,
            postType: current.postTypeLabel,
            filename: finalName,
            downloadStatus: 'SUCCESS',
            retryCount: res.retries || 0,
            errorReason: 'Verified OK',
          });
        } else {
          job.failedFiles += 1;
          manifestItems.push({
            index: String(manifestItems.length + 1).padStart(3, '0'),
            postId: current.post.id,
            postUrl: current.post.url,
            postType: current.postTypeLabel,
            filename: current.baseFilename,
            downloadStatus: 'FAILED',
            retryCount: res.retries || 0,
            errorReason: res.reason || 'Failed to download media',
          });
        }

        job.progress = Math.min(90, 5 + Math.round((completedTasks / (tasks.length || 1)) * 85));
        job.stageText = `Downloading media... ${completedTasks} / ${tasks.length} (${job.downloadedFiles} OK, ${job.failedFiles} failed)`;
        job.updatedAt = Date.now();
      }
    };

    const pool = [];
    for (let c = 0; c < Math.min(concurrency, tasks.length); c += 1) {
      pool.push(worker());
    }
    await Promise.all(pool);

    if (savedEntries.length === 0) {
      throw createIgPackError(
        'MEDIA_DOWNLOAD_FAILED',
        502,
        'Tidak ada file media Instagram yang berhasil diunduh (semua permintaan gagal atau diblokir CDN).'
      );
    }

    // Build and verify flat ZIP via Python zipfile
    job.status = 'creating_zip';
    job.stageText = 'Creating and verifying flat ZIP archive...';
    job.progress = 93;
    job.updatedAt = Date.now();

    const tools = detectToolchain();
    const pythonBin = tools.pythonBin || 'python3';
    const pyScript = `
import os, sys, zipfile
files_dir, zip_path = sys.argv[1], sys.argv[2]
entries = sorted(os.listdir(files_dir))
with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_STORED) as zf:
    for name in entries:
        fp = os.path.join(files_dir, name)
        if os.path.isfile(fp) and os.path.getsize(fp) > 0:
            zf.write(fp, arcname=name)
with zipfile.ZipFile(zip_path, "r") as zf:
    bad = zf.testzip()
    if bad is not None:
        raise RuntimeError(f"Corrupt ZIP member: {bad}")
    names = zf.namelist()
    if any("/" in n or "\\\\" in n for n in names):
        raise RuntimeError("ZIP contains unexpected folder paths")
    print(len(names))
`;

    await new Promise((resolve, reject) => {
      const child = spawn(pythonBin, ['-c', pyScript, job.filesDir, job.zipPath], {
        cwd: config.rootDir,
        env: cleanEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      let errOut = '';
      child.stdout.on('data', d => { out += d.toString(); });
      child.stderr.on('data', d => { errOut += d.toString(); });
      child.on('error', reject);
      child.on('close', code => {
        if (code !== 0) {
          return reject(createIgPackError('ZIP_CREATION_FAILED', 500, errOut.trim() || 'Gagal memverifikasi arsip ZIP.'));
        }
        const verifiedCount = Number.parseInt(out.trim(), 10);
        if (!Number.isFinite(verifiedCount) || verifiedCount !== savedEntries.length) {
          return reject(createIgPackError('ZIP_CREATION_FAILED', 500, 'Jumlah file di dalam ZIP tidak cocok.'));
        }
        resolve();
      });
    });

    const stat = fs.statSync(job.zipPath);
    if (!stat.isFile() || stat.size <= 0) {
      throw createIgPackError('ZIP_CREATION_FAILED', 500, 'File ZIP kosong atau rusak.');
    }

    job.zipSize = stat.size;
    job.progress = 100;
    job.status = 'completed';
    job.stageText = 'Ready';
    job.expiresAt = Date.now() + this.jobTtlMs;
    job.updatedAt = Date.now();
    job.manifest = {
      username: job.username,
      createdAt: new Date().toISOString(),
      discoveredTotal: job.totalPosts,
      photosDownloaded: job.photosDownloaded,
      carouselPosts: job.carouselPosts,
      carouselImagesDownloaded: job.carouselImagesDownloaded,
      videosDownloaded: job.videosDownloaded,
      reelsDownloaded: job.reelsDownloaded,
      totalMediaFiles: job.downloadedFiles,
      failed: job.failedFiles,
      totalRetries: job.retryingCount,
      zipMediaCount: job.downloadedFiles,
      items: manifestItems,
    };

    // Clean temp individual files folder immediately to conserve disk space, leaving only verified zip
    safeRmDir(job.filesDir);

    logger.info('ig_account_pack_job_completed', {
      jobId: job.jobId,
      username: job.username,
      downloadedFiles: job.downloadedFiles,
      failedFiles: job.failedFiles,
      zipSize: job.zipSize,
    });
  }

  getJobStatus(jobId, clientHash) {
    const job = this.jobs.get(jobId);
    if (!job || (clientHash && job.clientHash && job.clientHash !== clientHash)) {
      throw createIgPackError('JOB_NOT_FOUND', 404, 'Job Instagram Account Pack tidak ditemukan.');
    }

    return {
      success: true,
      platform: 'instagram',
      jobId: job.jobId,
      username: job.username,
      status: job.status,
      stageText: job.stageText,
      progress: job.progress,
      totalPosts: job.totalPosts,
      processedPosts: job.processedPosts,
      photosDownloaded: job.photosDownloaded,
      carouselPosts: job.carouselPosts,
      carouselImagesDownloaded: job.carouselImagesDownloaded,
      videosDownloaded: job.videosDownloaded,
      reelsDownloaded: job.reelsDownloaded,
      totalMediaFiles: job.totalMediaFiles,
      downloadedFiles: job.downloadedFiles,
      failedFiles: job.failedFiles,
      retryingCount: job.retryingCount,
      zipFilename: job.zipFilename,
      zipSize: job.zipSize,
      downloadUrl: job.status === 'completed' ? `/api/ig-account-pack/${encodeURIComponent(job.jobId)}/download` : null,
      manifest: job.manifest,
      error: job.error,
      expiresAt: job.expiresAt,
    };
  }

  getJobForDownload(jobId, clientHash) {
    const job = this.jobs.get(jobId);
    if (!job || (clientHash && job.clientHash && job.clientHash !== clientHash)) {
      throw createIgPackError('JOB_NOT_FOUND', 404, 'Job Instagram Account Pack tidak ditemukan.');
    }
    if (Date.now() > job.expiresAt) {
      this.completeAndCleanupJob(jobId);
      throw createIgPackError('DOWNLOAD_EXPIRED', 410, 'Tautan ZIP Instagram Pack telah kedaluwarsa.');
    }
    if (job.status !== 'completed' || !job.zipPath || !fs.existsSync(job.zipPath)) {
      throw createIgPackError('DOWNLOAD_NOT_READY', 409, 'Paket ZIP Instagram belum siap diunduh.');
    }
    return {
      zipPath: job.zipPath,
      zipFilename: job.zipFilename,
      downloadedFiles: job.downloadedFiles,
      failedFiles: job.failedFiles,
    };
  }

  async completeAndCleanupJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return;
    safeRmDir(job.jobDir);
    this.jobs.delete(jobId);
  }

  cleanupExpiredJobs() {
    const now = Date.now();
    for (const [id, job] of this.jobs.entries()) {
      if (now > job.expiresAt) {
        safeRmDir(job.jobDir);
        this.jobs.delete(id);
      }
    }
    this.pruneAnalysisCache();
  }
}

const igAccountPackProvider = new InstagramAccountPackProvider();

module.exports = {
  InstagramAccountPackProvider,
  igAccountPackProvider,
};
