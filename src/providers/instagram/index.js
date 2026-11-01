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
const {
  SavetikStreamRegistry,
  generateRandomId8,
  createZipArchive,
  resolveMediaExtension,
} = require('../savetik');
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

    const images = items.filter(it => it.type === 'photo').map(it => it.downloadUrl);
    const videos = items.filter(it => it.type === 'video').map(it => it.downloadUrl);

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
      images,
      videos,
      items: items.map(it => ({
        id: it.id,
        type: it.type,
        thumbnail: it.thumbnail,
        downloadUrl: it.downloadUrl,
      })),
    };
  }

  resolveStreamTokenForRequest(extractedData, requestedQuality, itemIndex = 0) {
    if (!extractedData || !Array.isArray(extractedData.items)) return null;
    const idx = Math.max(0, Number.parseInt(itemIndex, 10) || 0);
    const item = extractedData.items[idx] || extractedData.items[0];
    if (!item || !item.downloadUrl) return null;
    const m = String(item.downloadUrl).match(/\/api\/download\/stream\/([a-f0-9]+)/i);
    return m ? m[1] : null;
  }

  async downloadAllMediaZip(rawUrl) {
    const extracted = await this.extract(rawUrl);
    const items = Array.isArray(extracted.items) ? extracted.items : [];
    if (items.length === 0) {
      const err = new Error('No downloadable media items found for this Instagram URL.');
      err.code = 'MEDIA_NOT_FOUND';
      err.status = 404;
      throw err;
    }

    const username = (extracted.username || 'instagram_user').replace(/^@+/, '');

    const fetchBuffer = async targetUrl => {
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 25_000);
        try {
          const upstream = await fetch(targetUrl, {
            method: 'GET',
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
              Accept: '*/*',
              Referer: 'https://www.instagram.com/',
            },
            redirect: 'follow',
            signal: controller.signal,
          });
          if (!upstream.ok) {
            if (attempt < 2) continue;
            return null;
          }
          const buf = Buffer.from(await upstream.arrayBuffer());
          if (buf.length === 0) return null;
          return {
            buf,
            contentType: upstream.headers.get('content-type') || '',
          };
        } catch (_) {
          if (attempt < 2) continue;
          return null;
        } finally {
          clearTimeout(timer);
        }
      }
      return null;
    };

    const entries = [];
    for (let i = 0; i < items.length; i += 1) {
      const token = this.resolveStreamTokenForRequest(extracted, null, i);
      const streamEntry = token ? this.registry.getStream(token) : null;
      if (!streamEntry) continue;
      const fetched = await fetchBuffer(streamEntry.targetUrl);
      if (!fetched || !fetched.buf) continue;
      const isVid = streamEntry.mediaKind === 'video';
      const resolved = resolveMediaExtension({
        contentType: fetched.contentType,
        firstChunk: fetched.buf.subarray(0, 32),
        fallbackType: isVid ? 'video' : 'photo',
      });
      const numPrefix = String(i + 1).padStart(3, '0');
      const filename = `${numPrefix}.${resolved.ext}`;
      entries.push({
        name: filename,
        data: fetched.buf,
      });
    }

    if (entries.length === 0) {
      const err = new Error('Failed to retrieve Instagram media files for ZIP packaging.');
      err.code = 'PROVIDER_ERROR';
      err.status = 502;
      throw err;
    }

    const zipRandom = generateRandomId8();
    const displayFilename = `mdy.web.id-${username}-${zipRandom}.zip`;
    const storageKey = `downloads/${username}/${zipRandom}.zip`;
    const zipBuffer = createZipArchive(entries);

    return {
      username,
      displayFilename,
      storageKey,
      count: entries.length,
      zipBuffer,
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
