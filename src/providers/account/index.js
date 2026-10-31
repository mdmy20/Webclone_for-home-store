'use strict';

/**
 * TikTok Account / Username Pack Provider (AccountDownloaderProvider)
 *
 * Implements:
 *  - canHandleUsername(username)
 *  - getProfile(username)
 *  - getPosts(username, options)
 *  - getMedia(post)
 *  - getPack(username, options)
 *
 * Configuration:
 *  - Reads process.env.ACCOUNT_PROVIDER
 *  - If ACCOUNT_PROVIDER is not configured, throws:
 *      { code: "ACCOUNT_PROVIDER_UNAVAILABLE", message: "Account pack provider is not configured." }
 *  - Never uses mock/dummy account posts.
 */

const { AccountDownloaderProvider } = require('../interface');
const { sanitizeTikTokUsername, generateRandomId8 } = require('../savetik');
const { createZipArchive, sanitizeZipEntryPath } = require('../../zip');

const ALLOWED_LIMITS = new Set([10, 25, 50, 100]);
const ALLOWED_TYPES = new Set(['videos', 'photos', 'all']);

function createUnavailableError() {
  const err = new Error('Account pack provider is not configured.');
  err.code = 'ACCOUNT_PROVIDER_UNAVAILABLE';
  err.status = 503;
  return err;
}

class TikTokAccountProvider extends AccountDownloaderProvider {
  constructor(options = {}) {
    super();
    this.providerUrl =
      options.providerUrl !== undefined
        ? options.providerUrl
        : process.env.ACCOUNT_PROVIDER || '';
    this.httpRequester = options.httpRequester || null;
  }

  isConfigured() {
    return Boolean(this.providerUrl && String(this.providerUrl).trim());
  }

  normalizeUsername(rawUsername) {
    if (!this.canHandleUsername(rawUsername)) {
      const err = new Error('Please enter a valid TikTok @username.');
      err.code = 'INVALID_URL';
      err.status = 400;
      throw err;
    }
    return sanitizeTikTokUsername(rawUsername);
  }

  async getProfile(rawUsername) {
    const username = this.normalizeUsername(rawUsername);
    if (!this.isConfigured()) {
      throw createUnavailableError();
    }

    if (typeof this.httpRequester === 'function') {
      return await this.httpRequester('profile', { username });
    }

    const endpoint = `${this.providerUrl.replace(/\/+$/, '')}/profile?username=${encodeURIComponent(username)}`;
    const res = await fetch(endpoint, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw createUnavailableError();
    }
    const data = await res.json();
    return {
      username,
      avatar: data.avatar || null,
      nickname: data.nickname || username,
      totalVideos: Number(data.totalVideos || 0),
      totalPhotos: Number(data.totalPhotos || 0),
    };
  }

  async getPosts(rawUsername, options = {}) {
    const username = this.normalizeUsername(rawUsername);
    if (!this.isConfigured()) {
      throw createUnavailableError();
    }

    const limit = ALLOWED_LIMITS.has(Number(options.limit)) ? Number(options.limit) : 25;
    const type = ALLOWED_TYPES.has(String(options.type || 'all').toLowerCase())
      ? String(options.type || 'all').toLowerCase()
      : 'all';

    if (typeof this.httpRequester === 'function') {
      return await this.httpRequester('posts', { username, limit, type });
    }

    const endpoint = `${this.providerUrl.replace(/\/+$/, '')}/posts?username=${encodeURIComponent(username)}&limit=${limit}&type=${type}`;
    const res = await fetch(endpoint, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw createUnavailableError();
    }
    const data = await res.json();
    return Array.isArray(data.posts) ? data.posts.slice(0, limit) : [];
  }

  async getMedia(post) {
    if (!this.isConfigured()) {
      throw createUnavailableError();
    }
    if (!post || !post.downloadUrl) return null;
    const res = await fetch(post.downloadUrl);
    if (!res.ok) return null;
    const data = Buffer.from(await res.arrayBuffer());
    return {
      data,
      type: post.type === 'photo' ? 'photo' : 'video',
      ext: post.type === 'photo' ? 'jpg' : 'mp4',
    };
  }

  async getPack(rawUsername, options = {}) {
    const username = this.normalizeUsername(rawUsername);
    if (!this.isConfigured()) {
      throw createUnavailableError();
    }

    const posts = await this.getPosts(username, options);
    const entries = [];

    for (const post of posts) {
      const media = await this.getMedia(post);
      if (!media || !media.data || media.data.length === 0) continue;
      const random8 = generateRandomId8();
      const folder = media.type === 'photo' ? 'photos' : 'videos';
      const internalPath = sanitizeZipEntryPath(
        `mdy.web.id/${username}/${folder}/${random8}.${media.ext}`
      );
      entries.push({
        name: internalPath,
        data: media.data,
      });
    }

    const zipRandom = generateRandomId8();
    const zipFilename = `mdy.web.id-${username}-${zipRandom}.zip`;
    const zipBuffer = createZipArchive(entries);

    return {
      username,
      zipFilename,
      storageKey: `downloads/${username}/${zipRandom}.zip`,
      totalFiles: entries.length,
      zipBuffer,
    };
  }
}

const accountProvider = new TikTokAccountProvider();

module.exports = {
  TikTokAccountProvider,
  accountProvider,
  ALLOWED_LIMITS,
  ALLOWED_TYPES,
};
