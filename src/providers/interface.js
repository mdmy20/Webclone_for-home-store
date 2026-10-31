'use strict';

/**
 * Unified Provider Interfaces for MDY (mdy.web.id) / Tiksavegram.
 *
 * DownloaderProvider:
 *  - canHandle(url)
 *  - extract(url, options)
 *  - getMetadata(result)
 *  - getMedia(result)
 *  - getQualities(result)
 *
 * AccountDownloaderProvider:
 *  - canHandleUsername(username)
 *  - getProfile(username)
 *  - getPosts(username, options)
 *  - getMedia(post)
 *  - getPack(username, options)
 */

class DownloaderProvider {
  canHandle(_url) {
    throw new Error('DownloaderProvider.canHandle(url) must be implemented by subclass.');
  }

  async extract(_url, _options = {}) {
    throw new Error('DownloaderProvider.extract(url) must be implemented by subclass.');
  }

  getMetadata(result) {
    if (!result || typeof result !== 'object') return null;
    return {
      platform: result.platform || 'unknown',
      username: result.username || null,
      channel: result.channel || null,
      type: result.type || 'video',
      title: result.title || 'Media',
      thumbnail: result.thumbnail || null,
    };
  }

  getMedia(result) {
    if (!result || typeof result !== 'object') return null;
    return {
      type: result.type || 'video',
      qualities: Array.isArray(result.qualities) ? result.qualities : [],
      images: Array.isArray(result.images) ? result.images : [],
      audio: result.audio || {
        available: Boolean(result.downloads && result.downloads.mp3),
        url: (result.downloads && result.downloads.mp3) || null,
      },
      downloads: result.downloads || {},
    };
  }

  getQualities(result) {
    if (!result || !Array.isArray(result.qualities)) return [];
    return result.qualities;
  }
}

class AccountDownloaderProvider {
  canHandleUsername(username) {
    if (!username || typeof username !== 'string') return false;
    const cleaned = username.trim().replace(/^@+/, '');
    return /^[a-zA-Z0-9_.]{1,64}$/.test(cleaned);
  }

  async getProfile(_username) {
    throw new Error('AccountDownloaderProvider.getProfile(username) must be implemented by subclass.');
  }

  async getPosts(_username, _options = {}) {
    throw new Error('AccountDownloaderProvider.getPosts(username) must be implemented by subclass.');
  }

  async getMedia(_post) {
    throw new Error('AccountDownloaderProvider.getMedia(post) must be implemented by subclass.');
  }

  async getPack(_username, _options = {}) {
    throw new Error('AccountDownloaderProvider.getPack(username) must be implemented by subclass.');
  }
}

module.exports = {
  DownloaderProvider,
  AccountDownloaderProvider,
};
