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
          if (response.status() >= 400) return;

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

  resolveTargetVideoFormat(targetFilename = '', formatParam = '') {
    const rawFmt = String(formatParam || '').toLowerCase().replace(/^\./, '').trim();
    if (rawFmt === 'mov' || rawFmt === 'm4v' || rawFmt === 'mp4') return rawFmt;
    const extM = String(targetFilename || '').toLowerCase().match(/\.(mp4|mov|m4v)$/);
    return extM ? extM[1] : 'mp4';
  }

  getVideoMimeType(fmt = 'mp4') {
    if (fmt === 'mov') return 'video/quicktime';
    if (fmt === 'm4v') return 'video/x-m4v';
    return 'video/mp4';
  }

  clampFilename(name, targetExt = 'mp4') {
    const cleaned = String(name || 'mdy_media')
      .replace(/[\r\n\t\x00-\x1f\x7f]/g, '')
      .replace(/[/\\?%*:|"<>]/g, '')
      .trim();
    const base = cleaned
      .replace(/\.(m3u8|mpd|mp4|ts|mkv|mov|avi|webm|flv|m4v)$/i, '')
      .trim();
    const safeBase = (base || 'mdy_media').slice(0, 85).trim() || 'mdy_media';
    return `${safeBase}.${targetExt.replace(/^\./, '')}`;
  }

  inspectMp4ContainerLayout(filePath) {
    try {
      const fd = fs.openSync(filePath, 'r');
      const stat = fs.fstatSync(fd);
      const totalSize = stat.size;
      const hdr = Buffer.alloc(16);
      let pos = 0;
      let moovPos = -1;
      let mdatPos = -1;
      let hasMoof = false;
      let boxCount = 0;
      try {
        while (pos + 8 <= totalSize && boxCount < 256) {
          const read = fs.readSync(fd, hdr, 0, 16, pos);
          if (read < 8) break;
          let size = hdr.readUInt32BE(0);
          const tag = hdr.subarray(4, 8).toString('ascii');
          if (size === 1) {
            if (read < 16) break;
            size = Number(hdr.readBigUInt64BE(8));
          } else if (size === 0) {
            size = totalSize - pos;
          }
          if (size < 8 || pos + size > totalSize) break;
          if (tag === 'moov' && moovPos === -1) moovPos = pos;
          else if (tag === 'mdat' && mdatPos === -1) mdatPos = pos;
          else if (tag === 'moof') hasMoof = true;
          pos += size;
          boxCount++;
        }
      } finally {
        fs.closeSync(fd);
      }
      return {
        hasMoov: moovPos >= 0,
        hasMoof,
        moovAfterMdat: moovPos >= 0 && mdatPos >= 0 && moovPos > mdatPos,
      };
    } catch (_) {
      return { hasMoov: false, hasMoof: false, moovAfterMdat: false };
    }
  }

  async probeMediaFile(filePath, tools = null) {
    if (!tools) tools = detectToolchain();
    if (!tools.ffmpeg) return null;
    const ffmpegCmd = tools.ffmpeg.cmd || 'ffmpeg';
    const ffprobeCmd = ffmpegCmd.endsWith('ffmpeg')
      ? `${ffmpegCmd.slice(0, -6)}ffprobe`
      : 'ffprobe';
    try {
      const probeRes = await runProcess(ffprobeCmd, [
        '-v', 'error',
        '-show_entries', 'format=format_name,start_time,duration:stream=codec_type,codec_name,codec_tag_string,profile,pix_fmt,level,width,height,channels,sample_rate',
        '-of', 'json',
        filePath,
      ], { timeoutMs: 15_000 });
      if (probeRes.code === 0 && probeRes.stdout) {
        const parsed = JSON.parse(probeRes.stdout);
        const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
        const vStream = streams.find(s => s.codec_type === 'video' && String(s.codec_name || '').toLowerCase() !== 'mjpeg');
        const aStream = streams.find(s => s.codec_type === 'audio');
        const fmtName = String(parsed.format?.format_name || '').toLowerCase();
        const vProfile = String(vStream?.profile || '').toLowerCase();
        const isSafeH264Profile =
          !vProfile ||
          vProfile.includes('baseline') ||
          vProfile.includes('main') ||
          (vProfile.includes('high') && !vProfile.includes('10') && !vProfile.includes('4:2:2') && !vProfile.includes('4:4:4'));
        const vWidth = Number(vStream?.width || 0);
        const vHeight = Number(vStream?.height || 0);
        const hasEvenDims = !vStream || (vWidth > 0 && vHeight > 0 && vWidth % 2 === 0 && vHeight % 2 === 0);
        const vLevel = Number(vStream?.level || 0);
        const isSafeLevel = !vLevel || vLevel <= 52;
        const isH264 =
          !vStream ||
          (vStream.codec_name === 'h264' &&
            String(vStream.pix_fmt || 'yuv420p') === 'yuv420p' &&
            isSafeH264Profile &&
            hasEvenDims &&
            isSafeLevel);
        const aChannels = Number(aStream?.channels || 2);
        const aSampleRate = Number(aStream?.sample_rate || 44100);
        const isAac = !aStream || (aStream.codec_name === 'aac' && aChannels <= 2 && aSampleRate <= 48000);
        const isMp4Container = fmtName.includes('mp4') || fmtName.includes('mov') || fmtName.includes('m4a') || fmtName.includes('m4v');
        const layout = isMp4Container ? this.inspectMp4ContainerLayout(filePath) : { hasMoov: false, hasMoof: false, moovAfterMdat: false };
        const needsRemux = Boolean(layout.hasMoof || layout.moovAfterMdat);
        const isCodecIosCompatible = Boolean(isH264 && isAac);
        return {
          hasVideo: Boolean(vStream),
          hasAudio: Boolean(aStream),
          videoCodec: vStream?.codec_name || null,
          videoTag: vStream?.codec_tag_string || null,
          videoProfile: vStream?.profile || null,
          width: vWidth,
          height: vHeight,
          audioCodec: aStream?.codec_name || null,
          pixFmt: vStream?.pix_fmt || null,
          formatName: fmtName,
          isFragmented: layout.hasMoof,
          moovAfterMdat: layout.moovAfterMdat,
          isCodecIosCompatible,
          isIosCompatible: Boolean(isCodecIosCompatible && isMp4Container && !needsRemux),
        };
      }
    } catch (_) {}
    return null;
  }

  async ensureIosMp4File(inputPath, outputPath, tools = null, { targetFormat = 'mp4' } = {}) {
    if (!tools) tools = detectToolchain();
    if (!tools.ffmpeg || !fs.existsSync(inputPath)) return false;

    const fmt = ['mp4', 'mov', 'm4v'].includes(String(targetFormat || '').toLowerCase())
      ? String(targetFormat).toLowerCase()
      : 'mp4';
    const muxFormatFlags = fmt === 'mov'
      ? ['-f', 'mov']
      : fmt === 'm4v'
      ? ['-f', 'mp4', '-brand', 'M4V ']
      : ['-f', 'mp4', '-brand', 'mp42'];

    const probe = await this.probeMediaFile(inputPath, tools);
    if (probe && probe.isCodecIosCompatible) {
      // Lossless remux to ensure moov atom at front (+faststart), zeroed timestamps, clean streams, and matching brand (mp4/mov/m4v)
      const copyArgs = [
        '-fflags', '+genpts+igndts',
        '-i', inputPath,
        '-map', '0:v:0?',
        '-map', '0:a:0?',
        '-sn',
        '-dn',
        '-c', 'copy',
        ...muxFormatFlags,
        '-movflags', '+faststart',
        '-avoid_negative_ts', 'make_zero',
        '-y',
        outputPath,
      ];
      const copyRes = await runProcess(tools.ffmpeg.cmd, copyArgs, { timeoutMs: 120_000 });
      if (copyRes.code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 256) {
        return true;
      }
    }

    // Full transcode to universal iOS Photos / QuickTime / Android Gallery container (H.264 High@4.1 yuv420p + AAC LC 44.1kHz)
    const transcodeArgs = [
      '-fflags', '+genpts+igndts',
      '-i', inputPath,
      '-map', '0:v:0?',
      '-map', '0:a:0?',
      '-sn',
      '-dn',
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v', 'libx264',
      '-profile:v', 'high',
      '-level:v', '4.1',
      '-pix_fmt', 'yuv420p',
      '-preset', 'veryfast',
      '-crf', '22',
      '-c:a', 'aac',
      '-profile:a', 'aac_low',
      '-b:a', '128k',
      '-ac', '2',
      '-ar', '44100',
      ...muxFormatFlags,
      '-movflags', '+faststart',
      '-avoid_negative_ts', 'make_zero',
      '-max_muxing_queue_size', '1024',
      '-y',
      outputPath,
    ];
    const transRes = await runProcess(tools.ffmpeg.cmd, transcodeArgs, { timeoutMs: 180_000 });
    return transRes.code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 256;
  }

  async downloadAndRemuxHls(mediaUrl, refererUrl = '', targetFilename = null, tools = null, targetFormat = '') {
    if (!tools) tools = detectToolchain();
    if (!tools.ffmpeg) throw new Error('FFmpeg is required for HLS remuxing.');

    const outExt = this.resolveTargetVideoFormat(targetFilename, targetFormat);
    const tempDir = path.join(config.storagePath || os.tmpdir(), 'tmp');
    if (!fs.existsSync(tempDir)) {
      try { fs.mkdirSync(tempDir, { recursive: true }); } catch (_) {}
    }
    const randomId = crypto.randomBytes(4).toString('hex');
    const tempOutput = path.join(tempDir, `fetch_stream_${randomId}.${outExt}`);
    const tempIosOutput = path.join(tempDir, `fetch_ios_${randomId}.${outExt}`);
    const tempInput = path.join(tempDir, `fetch_stream_${randomId}.ts`);
    const ref = refererUrl || mediaUrl;

    const reqHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      ...(ref ? { 'Referer': ref } : {}),
      'Accept': '*/*',
    };

    // Helper: Strip dummy image headers (JPEG ffd8 / PNG 89504e47 / GIF) to reach MPEG-TS sync packets
    const stripDummyHeader = (buf) => {
      if (!buf || buf.length < 188) return buf;
      // Do not strip valid ISOBMFF (fMP4 / moof / styp) boxes
      if (buf.length >= 8) {
        const boxTag = buf.subarray(4, 8).toString('ascii');
        if (boxTag === 'ftyp' || boxTag === 'styp' || boxTag === 'moof' || boxTag === 'sidx' || boxTag === 'emsg') {
          return buf;
        }
      }
      if (buf[0] === 0x47 && buf[188] === 0x47) return buf;
      const maxSearch = Math.min(buf.length - 188 * 3, 16384);
      for (let i = 0; i < maxSearch; i++) {
        if (buf[i] === 0x47 && buf[i + 188] === 0x47 && buf[i + 376] === 0x47) {
          return buf.subarray(i);
        }
      }
      return buf;
    };

    // Recursive playlist parser handling master variants, EXT-X-MAP, and per-segment EXT-X-KEY rotation
    const resolvePlaylistSegments = async (currentUrl, depth = 0) => {
      if (depth > 4) throw new Error('Too many playlist redirects');
      let res = await fetch(currentUrl, { headers: reqHeaders });
      if (!res.ok && res.status === 404 && currentUrl.endsWith('/index.m3u8')) {
        const candidateUrl = currentUrl.replace(/\/index\.m3u8$/, '/video/index.m3u8');
        const retryRes = await fetch(candidateUrl, { headers: reqHeaders });
        if (retryRes.ok) {
          currentUrl = candidateUrl;
          res = retryRes;
        }
      }
      if (!res.ok) throw new Error(`HLS playlist returned HTTP ${res.status}`);
      const text = await res.text();
      if (!text.includes('#EXTM3U') && !text.includes('#EXTINF') && !text.includes('#EXT-X-')) {
        throw new Error('Response is not a valid M3U8 playlist');
      }

      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const isMaster = lines.some(l => l.startsWith('#EXT-X-STREAM-INF'));
      if (isMaster) {
        let bestSubUrl = null;
        let maxBw = -1;
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
            const bwMatch = lines[i].match(/BANDWIDTH=(\d+)/i);
            const bw = bwMatch ? parseInt(bwMatch[1], 10) : 0;
            let k = i + 1;
            while (k < lines.length && lines[k].startsWith('#')) k++;
            const nextLine = lines[k];
            if (nextLine && bw >= maxBw) {
              maxBw = bw;
              bestSubUrl = new URL(nextLine, currentUrl).toString();
            }
          }
        }
        if (bestSubUrl) {
          return await resolvePlaylistSegments(bestSubUrl, depth + 1);
        }
      }

      let currentKeyInfo = null;
      let initMapUrl = null;
      const mediaSeqMatch = text.match(/#EXT-X-MEDIA-SEQUENCE:(\d+)/i);
      let mediaSeq = mediaSeqMatch ? parseInt(mediaSeqMatch[1], 10) : 0;

      const segments = [];
      for (const line of lines) {
        if (line.startsWith('#EXT-X-MAP:')) {
          const uriM = line.match(/URI=["']([^"']+)["']/i);
          if (uriM && uriM[1]) {
            initMapUrl = new URL(uriM[1], currentUrl).toString();
          }
          continue;
        }
        if (line.startsWith('#EXT-X-KEY:')) {
          const methodM = line.match(/METHOD=([A-Z0-9-]+)/i);
          const method = methodM ? methodM[1].toUpperCase() : 'NONE';
          if (method === 'AES-128') {
            const uriM = line.match(/URI=["']([^"']+)["']/i);
            const ivM = line.match(/IV=0x([a-fA-F0-9]+)/i);
            currentKeyInfo = {
              method: 'AES-128',
              keyUri: uriM && uriM[1] ? new URL(uriM[1], currentUrl).toString() : null,
              ivHex: ivM ? ivM[1] : null,
            };
          } else if (method === 'NONE') {
            currentKeyInfo = null;
          } else {
            // Non-AES-128 encryption -> let native FFmpeg attempt
            return null;
          }
          continue;
        }
        if (!line.startsWith('#')) {
          segments.push({
            url: new URL(line, currentUrl).toString(),
            seq: mediaSeq++,
            keyInfo: currentKeyInfo,
          });
        }
      }
      return { segments, initMapUrl };
    };

    const playlistData = await resolvePlaylistSegments(mediaUrl);
    if (!playlistData || !playlistData.segments || playlistData.segments.length === 0) {
      return null;
    }

    const { segments: segmentItems, initMapUrl } = playlistData;

    // Fetch EXT-X-MAP init segment if fMP4 HLS
    let initMapBuf = null;
    if (initMapUrl) {
      try {
        const mRes = await fetch(initMapUrl, { headers: reqHeaders, signal: AbortSignal.timeout(15000) });
        if (mRes.ok) initMapBuf = Buffer.from(await mRes.arrayBuffer());
      } catch (_) {}
    }

    // Cache fetched AES-128 keys by keyUri
    const keyCache = new Map();
    const fetchAesKey = async (keyUri) => {
      if (!keyUri) return null;
      if (keyCache.has(keyUri)) return keyCache.get(keyUri);
      try {
        const kRes = await fetch(keyUri, { headers: reqHeaders, signal: AbortSignal.timeout(15000) });
        if (kRes.ok) {
          const kb = Buffer.from(await kRes.arrayBuffer());
          keyCache.set(keyUri, kb);
          return kb;
        }
      } catch (_) {}
      return null;
    };

    // Pre-fetch unique keys
    const uniqueKeyUris = [...new Set(segmentItems.map(s => s.keyInfo?.keyUri).filter(Boolean))];
    await Promise.all(uniqueKeyUris.map(u => fetchAesKey(u)));

    // Download segments with concurrency pool
    const concurrency = 6;
    const segments = new Array(segmentItems.length);
    let activeIndex = 0;

    const worker = async () => {
      while (activeIndex < segmentItems.length) {
        const idx = activeIndex++;
        const item = segmentItems[idx];
        let sRes = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            sRes = await fetch(item.url, {
              headers: reqHeaders,
              signal: AbortSignal.timeout(30000),
            });
            if (sRes.ok) break;
          } catch (_) {}
        }
        if (!sRes || !sRes.ok) {
          throw new Error(`Failed to download segment ${idx + 1}/${segmentItems.length}`);
        }
        let rawBuf = Buffer.from(await sRes.arrayBuffer());

        // Decrypt AES-128 segment if key available
        if (item.keyInfo && item.keyInfo.keyUri) {
          const keyBuf = keyCache.get(item.keyInfo.keyUri);
          if (keyBuf && keyBuf.length === 16) {
            try {
              let ivBuf;
              if (item.keyInfo.ivHex) {
                ivBuf = Buffer.from(item.keyInfo.ivHex.padStart(32, '0'), 'hex');
              } else {
                ivBuf = Buffer.alloc(16);
                ivBuf.writeBigUInt64BE(BigInt(item.seq), 8);
              }
              const decipher = crypto.createDecipheriv('aes-128-cbc', keyBuf, ivBuf);
              decipher.setAutoPadding(true);
              rawBuf = Buffer.concat([decipher.update(rawBuf), decipher.final()]);
            } catch (_) {}
          }
        }

        segments[idx] = stripDummyHeader(rawBuf);
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, segmentItems.length) }, () => worker()));

    const allParts = initMapBuf ? [initMapBuf, ...segments] : segments;
    const combinedInput = Buffer.concat(allParts);
    fs.writeFileSync(tempInput, combinedInput);

    // Step A: Remux cleanly with faststart & normalized zeroed timestamps
    const muxFormatFlags = outExt === 'mov'
      ? ['-f', 'mov']
      : outExt === 'm4v'
      ? ['-f', 'mp4', '-brand', 'M4V ']
      : ['-f', 'mp4'];
    const ffmpegArgs = [
      '-fflags', '+genpts+igndts',
      '-i', tempInput,
      '-c', 'copy',
      ...muxFormatFlags,
      '-movflags', '+faststart',
      '-avoid_negative_ts', 'make_zero',
      ...(initMapBuf ? [] : ['-bsf:a', 'aac_adtstoasc']),
      '-y',
      tempOutput,
    ];

    let res = await runProcess(tools.ffmpeg.cmd, ffmpegArgs, { timeoutMs: 120_000 });
    let activeFile = (res.code === 0 && fs.existsSync(tempOutput) && fs.statSync(tempOutput).size > 256) ? tempOutput : null;

    // Step B: Verify iOS Photos / QuickTime / Gallery compatibility (H.264 yuv420p + AAC progressive)
    if (activeFile) {
      const probe = await this.probeMediaFile(activeFile, tools);
      if (probe && !probe.isIosCompatible) {
        const ok = await this.ensureIosMp4File(activeFile, tempIosOutput, tools, { targetFormat: outExt });
        if (ok) activeFile = tempIosOutput;
      }
    } else {
      // Fallback transcode directly from concatenated TS/segments
      const ok = await this.ensureIosMp4File(tempInput, tempIosOutput, tools, { targetFormat: outExt });
      if (ok) activeFile = tempIosOutput;
    }

    try { fs.unlinkSync(tempInput); } catch (_) {}

    if (activeFile && fs.existsSync(activeFile)) {
      const fileBuf = fs.readFileSync(activeFile);
      try { if (fs.existsSync(tempOutput)) fs.unlinkSync(tempOutput); } catch (_) {}
      try { if (fs.existsSync(tempIosOutput)) fs.unlinkSync(tempIosOutput); } catch (_) {}
      const fname = this.clampFilename(targetFilename || `media_${randomId}`, outExt);
      return {
        buffer: fileBuf,
        contentType: this.getVideoMimeType(outExt),
        filename: fname,
      };
    }

    try { if (fs.existsSync(tempOutput)) fs.unlinkSync(tempOutput); } catch (_) {}
    try { if (fs.existsSync(tempIosOutput)) fs.unlinkSync(tempIosOutput); } catch (_) {}
    return null;
  }

  async downloadMediaStream(mediaUrl, refererUrl = '', targetFilename = null, targetFormat = '') {
    if (!isSafeUrl(mediaUrl)) {
      const err = new Error('Invalid or restricted upstream media URL.');
      err.code = 'INVALID_URL';
      err.status = 400;
      throw err;
    }

    const outExt = this.resolveTargetVideoFormat(targetFilename, targetFormat);
    const outMime = this.getVideoMimeType(outExt);
    const isHls =
      mediaUrl.includes('.m3u8') ||
      mediaUrl.includes('type=M3U8') ||
      mediaUrl.includes('/master/') ||
      mediaUrl.includes('/hls2/') ||
      mediaUrl.includes('/files/playlist-') ||
      (targetFilename && targetFilename.toLowerCase().endsWith('.m3u8'));
    const isDash = mediaUrl.includes('.mpd') || (targetFilename && targetFilename.toLowerCase().endsWith('.mpd'));
    const tools = detectToolchain();

    // 1. If HLS or DASH, download & convert to iOS-Photos-compatible MP4/MOV/M4V using FFmpeg
    if ((isHls || isDash) && tools.ffmpeg) {
      const ref = refererUrl || mediaUrl;

      if (isHls) {
        try {
          const hlsRes = await this.downloadAndRemuxHls(mediaUrl, ref, targetFilename, tools, outExt);
          if (hlsRes && hlsRes.buffer && hlsRes.buffer.length > 0) {
            return hlsRes;
          }
        } catch (_) {}
      }

      const randomId = crypto.randomBytes(4).toString('hex');
      const tempDir = path.join(config.storagePath || os.tmpdir(), 'tmp');
      if (!fs.existsSync(tempDir)) {
        try { fs.mkdirSync(tempDir, { recursive: true }); } catch (_) {}
      }
      const tempOutput = path.join(tempDir, `fetch_stream_${randomId}.${outExt}`);
      const tempIosOutput = path.join(tempDir, `fetch_ios_${randomId}.${outExt}`);
      const muxFormatFlags = outExt === 'mov'
        ? ['-f', 'mov']
        : outExt === 'm4v'
        ? ['-f', 'mp4', '-brand', 'M4V ']
        : ['-f', 'mp4'];

      const ffmpegArgs = [
        '-headers', `Referer: ${ref}\r\nUser-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36\r\n`,
        '-fflags', '+genpts+igndts',
        '-i', mediaUrl,
        '-c', 'copy',
        ...muxFormatFlags,
        '-movflags', '+faststart',
        '-avoid_negative_ts', 'make_zero',
        '-y',
        tempOutput,
      ];
      if (isHls) {
        ffmpegArgs.splice(ffmpegArgs.indexOf('-movflags'), 0, '-bsf:a', 'aac_adtstoasc');
      }

      const res = await runProcess(tools.ffmpeg.cmd, ffmpegArgs, { timeoutMs: 120_000 });
      let finalPath = (res.code === 0 && fs.existsSync(tempOutput) && fs.statSync(tempOutput).size > 256) ? tempOutput : null;
      if (finalPath) {
        const probe = await this.probeMediaFile(finalPath, tools);
        if (probe && !probe.isIosCompatible) {
          if (await this.ensureIosMp4File(finalPath, tempIosOutput, tools, { targetFormat: outExt })) {
            finalPath = tempIosOutput;
          }
        }
      }
      if (finalPath && fs.existsSync(finalPath)) {
        const fileBuf = fs.readFileSync(finalPath);
        try { if (fs.existsSync(tempOutput)) fs.unlinkSync(tempOutput); } catch (_) {}
        try { if (fs.existsSync(tempIosOutput)) fs.unlinkSync(tempIosOutput); } catch (_) {}
        const fname = this.clampFilename(targetFilename || `mdy.web.id-media-${randomId}`, outExt);
        return {
          buffer: fileBuf,
          contentType: outMime,
          filename: fname,
        };
      }
      try { if (fs.existsSync(tempOutput)) fs.unlinkSync(tempOutput); } catch (_) {}
      try { if (fs.existsSync(tempIosOutput)) fs.unlinkSync(tempIosOutput); } catch (_) {}
    }

    // 2. Direct progressive download (with content-type / M3U8 detection + iOS MP4/MOV/M4V verification)
    const isEporner = mediaUrl.includes('eporner.com') || (refererUrl && refererUrl.includes('eporner.com'));
    const isPikPakCdn = mediaUrl.includes('mypikpak.com') || mediaUrl.includes('mypikpak.net');
    const resolvedReferer = isEporner
      ? 'https://www.eporner.com/'
      : isPikPakCdn || mediaUrl.includes('canarycdn.lol')
      ? ''
      : mediaUrl.includes('filecoster.com') || (refererUrl && refererUrl.includes('filecoster.com'))
      ? 'https://filecoster.com/'
      : (mediaUrl.includes('overfetch.video') || mediaUrl.includes('jwplyr.com'))
      ? 'https://jwplyr.com/'
      : (refererUrl || mediaUrl);

    let fileBuf = null;
    let ct = null;
    let lastStatus = 0;

    try {
      const dlHeaders = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: '*/*',
      };
      if (resolvedReferer) {
        dlHeaders['referer'] = resolvedReferer;
        dlHeaders['Referer'] = resolvedReferer;
      }
      let upstreamRes = await fetch(mediaUrl, { headers: dlHeaders });
      if (!upstreamRes.ok && isEporner) {
        try {
          const { resolveFreshEpornerCdnUrl } = require('../universalFetchProvider');
          const freshUrl = await resolveFreshEpornerCdnUrl(mediaUrl, refererUrl);
          if (freshUrl && freshUrl !== mediaUrl) {
            upstreamRes = await fetch(freshUrl, {
              headers: {
                'User-Agent': dlHeaders['User-Agent'],
                'Referer': 'https://www.eporner.com/',
                Accept: '*/*',
              },
            });
          }
        } catch (_) {}
      }
      lastStatus = upstreamRes.status;
      if (upstreamRes.ok) {
        const tempBuf = Buffer.from(await upstreamRes.arrayBuffer());
        ct = (upstreamRes.headers.get('content-type') || 'application/octet-stream').toLowerCase();

        // Detect disguised HLS M3U8 playlist served from URLs without .m3u8 extension (e.g., /streaming, /master/)
        const headText = tempBuf.subarray(0, Math.min(256, tempBuf.length)).toString('utf8').trimStart();
        if (ct.includes('mpegurl') || headText.startsWith('#EXTM3U')) {
          if (tools.ffmpeg) {
            const hlsRes = await this.downloadAndRemuxHls(mediaUrl, resolvedReferer || mediaUrl, targetFilename, tools, outExt);
            if (hlsRes && hlsRes.buffer && hlsRes.buffer.length > 0) {
              return hlsRes;
            }
          }
        } else if (ct.includes('text/html') || /^<!doctype\s+html|^<html/i.test(headText)) {
          // Do not save error HTML pages as video files
          fileBuf = null;
          lastStatus = 502;
        } else {
          fileBuf = tempBuf;
        }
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
            const outPathExt = path.extname(outPath).slice(1) || 'mp4';
            ct = outPathExt === 'mp3' ? 'audio/mpeg' : 'video/mp4';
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

    const isImg = ct && ct.startsWith('image/');
    const isAud = !isImg && ((ct && ct.includes('audio')) || mediaUrl.includes('.mp3') || (targetFilename && targetFilename.toLowerCase().endsWith('.mp3')));
    const isVid = !isImg && !isAud && ((ct && (ct.includes('video') || ct.includes('quicktime'))) || /\.(mp4|webm|mkv|mov|m4v|ts|avi|flv)(\?|$)/i.test(mediaUrl) || (targetFilename && /\.(mp4|webm|mkv|mov|m4v|avi|flv|ts)$/i.test(targetFilename)));

    // 4. For any video buffer, verify iOS Photos / Gallery compatibility (H.264/AAC progressive MP4/MOV/M4V with +faststart)
    if (isVid && tools.ffmpeg && fileBuf.length > 512) {
      const randomId = crypto.randomBytes(4).toString('hex');
      const tempDir = path.join(config.storagePath || os.tmpdir(), 'tmp');
      if (!fs.existsSync(tempDir)) {
        try { fs.mkdirSync(tempDir, { recursive: true }); } catch (_) {}
      }
      const rawTmp = path.join(tempDir, `raw_vid_${randomId}.bin`);
      const convTmp = path.join(tempDir, `ios_vid_${randomId}.${outExt}`);
      try {
        fs.writeFileSync(rawTmp, fileBuf);
        const probe = await this.probeMediaFile(rawTmp, tools);
        const isWebmOrMkv = (ct && (ct.includes('webm') || ct.includes('matroska') || ct.includes('mp2t'))) || /\.(webm|mkv|ts|flv|avi)(\?|$)/i.test(mediaUrl);
        const requestedFormatConversion =
          (outExt === 'mov' && (!probe || !String(probe.formatName || '').includes('mov') || !mediaUrl.toLowerCase().includes('.mov'))) ||
          outExt === 'm4v';
        if (!probe || !probe.isIosCompatible || isWebmOrMkv || requestedFormatConversion) {
          const ok = await this.ensureIosMp4File(rawTmp, convTmp, tools, { targetFormat: outExt });
          if (ok && fs.existsSync(convTmp)) {
            fileBuf = fs.readFileSync(convTmp);
            ct = outMime;
          }
        }
      } catch (_) {
      } finally {
        try { if (fs.existsSync(rawTmp)) fs.unlinkSync(rawTmp); } catch (_) {}
        try { if (fs.existsSync(convTmp)) fs.unlinkSync(convTmp); } catch (_) {}
      }
    }

    const ext = isVid ? outExt : (isAud ? 'mp3' : (isImg ? (ct.split('/')[1]?.split(';')[0] || 'jpg') : 'bin'));
    const fname = this.clampFilename(
      targetFilename || `mdy.web.id-${new URL(mediaUrl).hostname}-${crypto.randomBytes(4).toString('hex')}`,
      ext
    );

    return {
      buffer: fileBuf,
      contentType: isVid ? outMime : (ct || (isAud ? 'audio/mpeg' : 'application/octet-stream')),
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
