'use strict';

/**
 * Tiksavegram Instagram Provider
 * Implements multi-engine analyze & download with sequential fallback:
 *   1. yt-dlp
 *   2. gallery-dl
 *   3. Instaloader
 *   4. OmniDL-compatible adapter
 *   5. Alternative source/API
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const config = require('../../config');
const logger = require('../../logger');
const { DownloaderProvider } = require('../interface');
const { SavetikStreamRegistry, generateRandomId8 } = require('../savetik');
const { detectToolchain, cleanEnv } = require('../../tooling');

const ALLOWED_INSTAGRAM_HOSTS = new Set([
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
  'instagr.am',
  'www.instagr.am',
  'ddinstagram.com',
]);

class InstagramProvider extends DownloaderProvider {
  constructor(options = {}) {
    super();
    this.timeoutMs = options.timeoutMs || 45_000;
    this.registry = options.registry || new SavetikStreamRegistry();
    this.bridgePath = path.join(__dirname, 'instagram_bridge.py');
  }

  canHandle(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || '').trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
      return ALLOWED_INSTAGRAM_HOSTS.has(host);
    } catch (_) {
      return false;
    }
  }

  runBridge(args, options = {}) {
    const { onProgress = null, timeoutMs = this.timeoutMs } = options;
    const tools = detectToolchain();
    const pythonBin = tools.pythonBin || 'python';

    return new Promise((resolve, reject) => {
      const child = spawn(pythonBin, [this.bridgePath, ...args], {
        cwd: config.rootDir,
        env: cleanEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let result = null;
      let timer = null;

      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch (_) {}
          reject(new Error(`Instagram engine bridge timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }

      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');

      child.stdout.on('data', chunk => {
        stdout += chunk;
        const lines = stdout.split(/\r?\n/);
        stdout = lines.pop() || '';
        for (const line of lines) {
          if (line.startsWith('PROGRESS:')) {
            try {
              const p = JSON.parse(line.slice(9));
              if (onProgress) onProgress(p);
            } catch (_) {}
          } else if (line.startsWith('RESULT:')) {
            try {
              result = JSON.parse(line.slice(7));
            } catch (_) {}
          }
        }
      });

      child.stderr.on('data', chunk => {
        stderr += chunk;
        process.stderr.write(chunk); // Output logs: "Trying yt-dlp...", "Source found", etc.
      });

      child.on('error', err => {
        if (timer) clearTimeout(timer);
        reject(err);
      });

      child.on('close', code => {
        if (timer) clearTimeout(timer);
        if (stdout.trim().startsWith('RESULT:')) {
          try {
            result = JSON.parse(stdout.trim().slice(7));
          } catch (_) {}
        }
        if (result && result.success !== false) {
          resolve(result);
        } else {
          const errMsg = (result && result.error) || stderr.trim() || `Bridge exited with code ${code}`;
          reject(new Error(errMsg));
        }
      });
    });
  }

  async extract(rawUrl) {
    if (!this.canHandle(rawUrl)) {
      const err = new Error('Please enter a valid Instagram URL.');
      err.code = 'INVALID_URL';
      err.status = 400;
      throw err;
    }

    const bridgeResult = await this.runBridge(['analyze', rawUrl]);
    const data = bridgeResult.data || bridgeResult;
    const username = data.username || '@instagram';
    const title = data.title || 'Instagram Post';
    const type = data.type || 'video';
    const items = Array.isArray(data.items) ? data.items : [];

    // Register streams
    const downloads = {};
    const qualities = [];

    items.forEach((item, idx) => {
      const token = this.registry.registerStream({
        targetUrl: item.url,
        username,
        mediaKind: item.type,
        quality: 'original',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      item.downloadUrl = proxyUrl;
      if (idx === 0) {
        downloads.hd = proxyUrl;
        downloads.original = proxyUrl;
      }
      qualities.push({
        id: `media_${idx + 1}`,
        label: `${item.type.toUpperCase()} ${idx + 1} (${item.width || 'Orig'}x${item.height || 'Orig'})`,
        available: true,
        url: proxyUrl,
        type: item.type,
        thumbnail: item.thumbnail,
      });
    });

    return {
      success: true,
      platform: 'instagram',
      username,
      title,
      type,
      thumbnail: data.thumbnail || (items[0] && items[0].thumbnail) || null,
      defaultQuality: 'original',
      qualities,
      downloads,
      items: items.map(it => ({
        id: it.id,
        type: it.type,
        thumbnail: it.thumbnail,
        downloadUrl: it.downloadUrl,
      })),
    };
  }

  async analyzeAccount(username, options = {}) {
    const maxPosts = options.maxPosts || 50;
    const bridgeResult = await this.runBridge(['analyze_account', username, String(maxPosts)]);
    return bridgeResult.data || bridgeResult;
  }
}

const instagramProvider = new InstagramProvider();

module.exports = {
  InstagramProvider,
  instagramProvider,
  ALLOWED_INSTAGRAM_HOSTS,
};
