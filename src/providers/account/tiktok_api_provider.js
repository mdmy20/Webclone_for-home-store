'use strict';

/**
 * TiktokApiDiscoveryProvider
 * Discovery adapter for sangzun-han/Tiktok-Api (https://github.com/sangzun-han/Tiktok-Api)
 * Handles /tiktok/user/detail and /tiktok/user/posts with robust error distinction:
 * hasMore = false is strictly distinguished from HTTP 429/403/500/502/503/timeout.
 */

class TiktokApiDiscoveryProvider {
  constructor(options = {}) {
    this.baseUrl = (options.baseUrl || process.env.TIKTOK_API_BASE_URL || '').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs || 15000;
  }

  async resolveSecUid(username) {
    if (!this.baseUrl || !username) return '';
    try {
      const resp = await fetch(`${this.baseUrl}/tiktok/user/detail?username=${encodeURIComponent(username)}`, {
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!resp.ok) return '';
      const data = await resp.json();
      const userObj = (data.userInfo && data.userInfo.user) || data.user || data.data || {};
      return String(userObj.secUid || userObj.sec_uid || '');
    } catch (_) {
      return '';
    }
  }

  async fetchUserPostsPage(secUid, cursor = 0, count = 35) {
    if (!this.baseUrl || !secUid) {
      return { ok: false, itemList: [], hasMore: false, isTransientError: false, error: 'No base URL or secUid configured' };
    }
    const url = `${this.baseUrl}/tiktok/user/posts?secUid=${encodeURIComponent(secUid)}&cursor=${cursor}&count=${count}`;
    let lastError = '';
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const resp = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
        if (!resp.ok) {
          lastError = `HTTP ${resp.status}`;
          if ([429, 403, 500, 502, 503, 504].includes(resp.status)) {
            await new Promise(r => setTimeout(r, 1000 * attempt));
            continue;
          }
          return { ok: false, itemList: [], hasMore: false, isTransientError: false, error: lastError };
        }
        const payload = await resp.json();
        const data = payload.data || payload;
        const itemList = Array.isArray(data.itemList) ? data.itemList : (Array.isArray(data.items) ? data.items : []);
        const nextCursor = data.cursor || data.nextCursor || 0;
        const hasMore = Boolean(data.hasMore || data.has_more);
        return { ok: true, itemList, cursor: nextCursor, hasMore, isTransientError: false, error: '' };
      } catch (err) {
        lastError = err.message || 'Network error';
        await new Promise(r => setTimeout(r, 1000 * attempt));
      }
    }
    return { ok: false, itemList: [], hasMore: false, isTransientError: true, error: lastError };
  }

  async discoverPosts(username, secUid = null, maxPosts = 10000) {
    let resolvedSecUid = secUid;
    if (!resolvedSecUid) {
      resolvedSecUid = await this.resolveSecUid(username);
    }
    if (!resolvedSecUid) {
      return { entries: [], paginationExhausted: false };
    }

    const entries = [];
    const seenIds = new Set();
    let cursor = 0;
    let page = 0;
    let paginationExhausted = false;

    while (page < 500 && entries.length < maxPosts) {
      page += 1;
      const res = await this.fetchUserPostsPage(resolvedSecUid, cursor, 35);
      if (!res.ok) {
        // Transient error does not mean pagination exhausted
        break;
      }

      const items = res.itemList || [];
      let newInPage = 0;
      for (const itm of items) {
        if (!itm || typeof itm !== 'object') continue;
        const pid = String(itm.id || itm.item_id || itm.aweme_id || '');
        if (!pid || seenIds.has(pid)) continue;
        seenIds.add(pid);
        newInPage += 1;

        const videoObj = (itm.video && typeof itm.video === 'object') ? itm.video : {};
        const duration = Number(videoObj.duration || 0);
        const imgPost = itm.imagePostInfo || itm.image_post_info;
        const isPhoto = Boolean(imgPost || duration === 0);

        entries.push({
          id: pid,
          postId: pid,
          type: isPhoto ? 'photo' : 'video',
          mediaType: isPhoto ? 'photo' : 'video',
          url: `https://www.tiktok.com/@${username}/video/${pid}`,
          caption: String(itm.desc || itm.title || ''),
          createdAt: Number(itm.createTime || itm.create_time || 0),
          duration,
        });
      }

      if (!res.hasMore || newInPage === 0) {
        paginationExhausted = true;
        break;
      }

      cursor = res.cursor || (cursor + 35);
    }

    return { entries, paginationExhausted };
  }
}

module.exports = { TiktokApiDiscoveryProvider };
