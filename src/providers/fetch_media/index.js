'use strict';

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const config = require('../../config');
const logger = require('../../logger');
const { detectToolchain, runProcess } = require('../../tooling');

let puppeteer = null;
try {
  puppeteer = require('puppeteer-core');
} catch (_) {}

const {
  extractJwPlayerFromBrowser,
  detectMediaFormat,
  normalizeQuality,
  isGenuineJwPlayerHtml,
} = require('../jwplayer');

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

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_BIN,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Users\\ASUS\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
  ].filter(Boolean);

  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch (_) {}
  }
  return null;
}

function formatBytes(bytes) {
  if (!bytes || Number.isNaN(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

class FetchMediaService {
  constructor(options = {}) {
    this.chromePath = options.chromePath || findChromeExecutable();
    this.timeoutMs = options.timeoutMs || 25_000;
  }

  isAvailable() {
    return Boolean(puppeteer && this.chromePath);
  }

  async scanUrl(targetUrl, options = {}) {
    if (!isSafeUrl(targetUrl)) {
      const err = new Error('Please enter a valid, safe public HTTP or HTTPS webpage URL.');
      err.code = 'INVALID_URL';
      err.status = 400;
      throw err;
    }

    if (!this.isAvailable()) {
      const err = new Error('Browser sniffer engine is not available on this server environment.');
      err.code = 'BROWSER_UNAVAILABLE';
      err.status = 503;
      throw err;
    }

    const chromePath = this.chromePath;
    let browser = null;
    let page = null;

    const detectedMap = new Map();
    let pageTitle = 'Webpage';
    let screenshotBase64 = null;
    let isJwDetected = false;

    try {
      browser = await puppeteer.launch({
        executablePath: chromePath,
        headless: 'new',
        ignoreHTTPSErrors: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas',
          '--disable-gpu',
          '--mute-audio',
          '--window-size=1280,720',
          '--ignore-certificate-errors',
        ],
      });

      page = await browser.newPage();
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      );

      // Network response listener
      page.on('response', async response => {
        try {
          const url = response.url();
          if (!url || url.startsWith('data:') || url.startsWith('blob:')) return;

          const headers = response.headers();
          const ct = (headers['content-type'] || '').toLowerCase();
          const cl = headers['content-length'] ? Number(headers['content-length']) : null;

          if (ct.startsWith('image/') || ct.includes('text/') || ct.includes('manifest') || ct.includes('javascript') || ct.includes('json')) {
            if (!ct.includes('mpegurl') && !ct.includes('dash+xml')) return;
          }

          let pathnameLower = '';
          try { pathnameLower = new URL(url).pathname.toLowerCase(); } catch (_) {}

          const isHls =
            ct.includes('application/vnd.apple.mpegurl') ||
            ct.includes('application/x-mpegurl') ||
            pathnameLower.endsWith('.m3u8');
          const isDash = ct.includes('application/dash+xml') || pathnameLower.endsWith('.mpd');
          const isVideo =
            ct.includes('video/') ||
            /\.(?:mp4|webm|mov|m4v)(?:\?|#|$)/i.test(url);
          const isAudio =
            ct.includes('audio/') ||
            /\.(?:mp3|aac|m4a|ogg|wav|flac)(?:\?|#|$)/i.test(url);

          if (isHls || isDash || isVideo || isAudio) {
            // Filter tiny beacons
            if (cl && cl < 1000 && !isHls && !isDash) return;

            const cleanUrl = url.split('#')[0];
            if (!detectedMap.has(cleanUrl)) {
              let ext = 'mp4';
              let kind = 'video';
              if (isHls) {
                ext = 'm3u8';
                kind = 'hls';
              } else if (isDash) {
                ext = 'mpd';
                kind = 'dash';
              } else if (isAudio) {
                ext = url.includes('.mp3') ? 'mp3' : url.includes('.m4a') ? 'm4a' : 'mp3';
                kind = 'audio';
              } else if (url.includes('.webm')) {
                ext = 'webm';
              }

              let filename = path.basename(new URL(cleanUrl).pathname) || `media.${ext}`;
              if (!filename.includes('.')) filename += `.${ext}`;

              detectedMap.set(cleanUrl, {
                id: `res_${crypto.randomBytes(4).toString('hex')}`,
                url: cleanUrl,
                filename,
                kind,
                format: ext.toUpperCase(),
                contentType: ct || (kind === 'video' ? 'video/mp4' : kind === 'audio' ? 'audio/mpeg' : 'application/x-mpegURL'),
                contentLength: cl,
                formattedSize: formatBytes(cl),
                sourceDomain: new URL(cleanUrl).hostname,
              });
            }
          }
        } catch (_) {}
      });

      // Navigate to target
      try {
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 15_000 });
      } catch (_) {}

      // Get page title
      try {
        pageTitle = (await page.title()) || 'Webpage';
      } catch (_) {}

      // Auto-click gates, modals, or play buttons
      try {
        await page.evaluate(() => {
          // 1. Age gate / verification buttons
          const buttons = Array.from(document.querySelectorAll('button, a, input[type="button"], input[type="submit"]'));
          for (const b of buttons) {
            const txt = (b.innerText || b.value || '').toLowerCase();
            if (
              txt.includes('18') ||
              txt.includes('enter') ||
              txt.includes('agree') ||
              txt.includes('accept') ||
              txt.includes('continue') ||
              txt.includes('masuk') ||
              txt.includes('setuju') ||
              txt.includes('lanjut')
            ) {
              b.click();
              break;
            }
          }

          // 2. Play buttons, facades, or Video elements
          const playBtn = document.querySelector(
            '#facade-play-btn, .facade-play-btn, #video-facade, .video-facade, .jw-display-icon-display, .jw-preview, .jw-overlay, button.vjs-big-play-button, .play-button, button[aria-label*="play" i], .plyr__control--overlaid, .mejs__overlay-play'
          );
          if (playBtn) playBtn.click();

          document.querySelectorAll('video').forEach(v => {
            v.muted = true;
            v.play().catch(() => {});
          });
        });
      } catch (_) {}

      // Wait a moment for dynamic requests
      await new Promise(r => setTimeout(r, 3500));

      // Dedicated JW Player Detection across page and all frames
      try {
        const jwData = await extractJwPlayerFromBrowser(page, { timeoutMs: 2500 });
        if (jwData && Array.isArray(jwData.sources) && jwData.sources.length > 0) {
          isJwDetected = true;
          if (jwData.title && (!pageTitle || pageTitle === 'Webpage')) {
            pageTitle = jwData.title;
          }
          for (const s of jwData.sources) {
            try {
              const cleanUrl = (s.file || '').split('#')[0];
              if (cleanUrl && !detectedMap.has(cleanUrl)) {
                const fmtInfo = detectMediaFormat(cleanUrl, s.type);
                const qInfo = normalizeQuality(s.label, s.width, s.height, fmtInfo.format);
                let filename = path.basename(new URL(cleanUrl).pathname) || `media.${fmtInfo.format}`;
                if (!filename.includes('.')) filename += `.${fmtInfo.format}`;

                detectedMap.set(cleanUrl, {
                  id: `res_${crypto.randomBytes(4).toString('hex')}`,
                  url: cleanUrl,
                  filename,
                  kind: fmtInfo.kind,
                  format: fmtInfo.format.toUpperCase(),
                  contentType: fmtInfo.contentType,
                  contentLength: null,
                  formattedSize: null,
                  sourceDomain: new URL(cleanUrl).hostname,
                  quality: qInfo.label,
                  resolution: s.width && s.height ? `${s.width}x${s.height}` : null,
                  duration: s.duration || null,
                  provider: 'jwplayer',
                });
              }
            } catch (_) {}
          }
        }
      } catch (_) {}

      // Inspect DOM for video/audio/source tags
      try {
        const domMedia = await page.evaluate(() => {
          const items = [];
          document.querySelectorAll('video, audio, source').forEach(el => {
            const src = el.src || el.getAttribute('data-src') || el.currentSrc;
            if (src && !src.startsWith('blob:') && !src.startsWith('data:')) {
              items.push({
                src,
                tag: el.tagName.toLowerCase(),
                type: el.type || '',
              });
            }
          });
          return items;
        });

        for (const dm of domMedia) {
          try {
            const absoluteUrl = new URL(dm.src, targetUrl).toString();
            if (!detectedMap.has(absoluteUrl)) {
              const isVid = dm.tag === 'video' || dm.type.includes('video') || absoluteUrl.includes('.mp4');
              const isHls = absoluteUrl.includes('.m3u8') || dm.type.includes('mpegurl');
              const ext = isHls ? 'm3u8' : (isVid ? 'mp4' : 'mp3');
              const filename = path.basename(new URL(absoluteUrl).pathname) || `media.${ext}`;
              detectedMap.set(absoluteUrl, {
                id: `res_${crypto.randomBytes(4).toString('hex')}`,
                url: absoluteUrl,
                filename,
                kind: isHls ? 'hls' : (isVid ? 'video' : 'audio'),
                format: ext.toUpperCase(),
                contentType: dm.type || (isVid ? 'video/mp4' : 'audio/mpeg'),
                contentLength: null,
                formattedSize: null,
                sourceDomain: new URL(absoluteUrl).hostname,
              });
            }
          } catch (_) {}
        }
      } catch (_) {}

      // Take a preview screenshot
      try {
        const shotBuf = await page.screenshot({ type: 'jpeg', quality: 50 });
        screenshotBase64 = `data:image/jpeg;base64,${shotBuf.toString('base64')}`;
      } catch (_) {}

    } finally {
      if (page) {
        try {
          await page.close();
        } catch (_) {}
      }
      if (browser) {
        try {
          await browser.close();
        } catch (_) {}
      }
    }

    const detectedMedia = Array.from(detectedMap.values());

    return {
      success: true,
      platform: isJwDetected ? 'jwplayer' : 'fetch_media',
      pageUrl: targetUrl,
      pageTitle,
      screenshot: screenshotBase64,
      count: detectedMedia.length,
      detectedMedia,
    };
  }

  async downloadMediaStream(mediaUrl, refererUrl = '', targetFilename = null) {
    if (!isSafeUrl(mediaUrl)) {
      const err = new Error('Invalid or restricted upstream media URL.');
      err.code = 'INVALID_URL';
      err.status = 400;
      throw err;
    }

    const isHls = mediaUrl.includes('.m3u8');
    const isDash = mediaUrl.includes('.mpd');
    const tools = detectToolchain();

    // 1. If HLS (.m3u8) or DASH (.mpd), download & remux to MP4 using FFmpeg
    if ((isHls || isDash) && tools.ffmpeg) {
      const randomId = crypto.randomBytes(4).toString('hex');
      const tempDir = path.join(config.storagePath || os.tmpdir(), 'tmp');
      if (!fs.existsSync(tempDir)) {
        try { fs.mkdirSync(tempDir, { recursive: true }); } catch (_) {}
      }
      const tempOutput = path.join(tempDir, `fetch_stream_${randomId}.mp4`);
      const ref = refererUrl || mediaUrl;

      const ffmpegArgs = [
        '-headers', `Referer: ${ref}\r\nUser-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36\r\n`,
        '-i', mediaUrl,
        '-c', 'copy',
        '-movflags', '+faststart',
        '-y',
        tempOutput,
      ];
      if (isHls) {
        ffmpegArgs.splice(6, 0, '-bsf:a', 'aac_adtstoasc');
      }

      const res = await runProcess(tools.ffmpeg.cmd, ffmpegArgs, { timeoutMs: 90_000 });
      if (res.code === 0 && fs.existsSync(tempOutput)) {
        const fileBuf = fs.readFileSync(tempOutput);
        try { fs.unlinkSync(tempOutput); } catch (_) {}
        const fname = targetFilename || `mdy.web.id-media-${randomId}.mp4`;
        return {
          buffer: fileBuf,
          contentType: 'video/mp4',
          filename: fname,
        };
      }
    }

    // 2. Direct progressive download
    const isEporner = mediaUrl.includes('eporner.com') || (refererUrl && refererUrl.includes('eporner.com'));
    const resolvedReferer = isEporner
      ? 'https://www.eporner.com/'
      : mediaUrl.includes('filecoster.com') || (refererUrl && refererUrl.includes('filecoster.com'))
      ? 'https://filecoster.com/'
      : (mediaUrl.includes('overfetch.video') || mediaUrl.includes('jwplyr.com'))
      ? 'https://jwplyr.com/'
      : (refererUrl || mediaUrl);

    let fileBuf = null;
    let ct = null;
    let lastStatus = 0;

    try {
      let upstreamRes = await fetch(mediaUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'referer': resolvedReferer,
          'Referer': resolvedReferer,
          Accept: '*/*',
        },
      });
      if (!upstreamRes.ok && isEporner) {
        try {
          const { resolveFreshEpornerCdnUrl } = require('../universalFetchProvider');
          const freshUrl = await resolveFreshEpornerCdnUrl(mediaUrl, refererUrl);
          if (freshUrl && freshUrl !== mediaUrl) {
            upstreamRes = await fetch(freshUrl, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Referer': 'https://www.eporner.com/',
                Accept: '*/*',
              },
            });
          }
        } catch (_) {}
      }
      lastStatus = upstreamRes.status;
      if (upstreamRes.ok) {
        fileBuf = Buffer.from(await upstreamRes.arrayBuffer());
        ct = upstreamRes.headers.get('content-type') || 'application/octet-stream';
      }
    } catch (_) {}

    // 3. Fallback to yt-dlp if direct fetch failed
    if (!fileBuf && tools.ytDlp) {
      try {
        const randomId = crypto.randomBytes(4).toString('hex');
        const tempDir = path.join(config.storagePath || os.tmpdir(), 'tmp');
        if (!fs.existsSync(tempDir)) {
          try { fs.mkdirSync(tempDir, { recursive: true }); } catch (_) {}
        }
        const tempOutput = path.join(tempDir, `fetch_dl_${randomId}.%(ext)s`);
        const ytdlpArgs = [
          ...(tools.ytDlp.baseArgs || []),
          '--force-ipv4',
          '--no-playlist',
          '--no-warnings',
          '--socket-timeout', '20',
          '--referer', refererUrl || mediaUrl,
          '-o', tempOutput,
          '--',
          mediaUrl,
        ];
        if (tools.ffmpeg) {
          const ffmpegLoc = path.isAbsolute(tools.ffmpeg.cmd) ? tools.ffmpeg.cmd : '/usr/bin/ffmpeg';
          ytdlpArgs.push('--ffmpeg-location', ffmpegLoc);
        }
        const res = await runProcess(tools.ytDlp.cmd, ytdlpArgs, { timeoutMs: 90_000 });
        if (res.code === 0) {
          const files = fs.readdirSync(tempDir).filter(f => f.startsWith(`fetch_dl_${randomId}.`));
          if (files.length > 0) {
            const outPath = path.join(tempDir, files[0]);
            fileBuf = fs.readFileSync(outPath);
            try { fs.unlinkSync(outPath); } catch (_) {}
            const outExt = path.extname(outPath).slice(1) || 'mp4';
            ct = outExt === 'mp3' ? 'audio/mpeg' : 'video/mp4';
          }
        }
      } catch (_) {}
    }

    if (!fileBuf) {
      const err = new Error(`Upstream media HTTP ${lastStatus || 502}`);
      err.code = 'PROVIDER_ERROR';
      err.status = 502;
      throw err;
    }

    const isVid = (ct && ct.includes('video')) || mediaUrl.includes('.mp4') || mediaUrl.includes('.webm');
    const isAud = (ct && ct.includes('audio')) || mediaUrl.includes('.mp3') || (targetFilename && targetFilename.endsWith('.mp3'));
    const ext = isVid ? 'mp4' : (isAud ? 'mp3' : 'bin');
    const fname = targetFilename || `mdy.web.id-${new URL(mediaUrl).hostname}-${crypto.randomBytes(4).toString('hex')}.${ext}`;

    return {
      buffer: fileBuf,
      contentType: ct || (isVid ? 'video/mp4' : (isAud ? 'audio/mpeg' : 'application/octet-stream')),
      filename: fname,
    };
  }
}

const fetchMediaService = new FetchMediaService();

module.exports = {
  FetchMediaService,
  fetchMediaService,
  isSafeUrl,
  extractJwPlayerFromBrowser,
  isGenuineJwPlayerHtml,
};
