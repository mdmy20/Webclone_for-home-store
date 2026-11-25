'use strict';

/**
 * Safe media tooling layer (yt-dlp & FFmpeg).
 *
 * Security invariants:
 *  - Every external command is invoked via `child_process.spawn` with `shell: false`
 *    and an explicit array of arguments. User input is NEVER interpolated into a shell string.
 *  - When passing URLs to yt-dlp, `--` is placed immediately before the URL so a URL
 *    could never be parsed as a CLI option flag.
 *  - `PYTHONHOME` is stripped from child environments to avoid Python runtime conflicts on Windows.
 */

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const logger = require('./logger');
const { AppError } = require('./errors');

let cachedToolchain = null;

function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.PYTHONHOME;
  return env;
}

function tryCommand(cmd, args = ['--version']) {
  try {
    const res = spawnSync(cmd, args, {
      shell: false,
      windowsHide: true,
      timeout: 8000,
      env: cleanEnv(),
      encoding: 'utf8',
    });
    if (res.error) return null;
    const out = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
    return { status: res.status, output: out };
  } catch (_) {
    return null;
  }
}

function findPythonBinary() {
  const candidates = [
    config.pythonPath,
    'C:\\Python314\\python.exe',
    'C:\\Python313\\python.exe',
    'C:\\Python312\\python.exe',
    'C:\\Python311\\python.exe',
    'python3',
    'python',
  ].filter(Boolean);

  for (const candidate of candidates) {
    const res = tryCommand(candidate, ['--version']);
    if (res && res.status === 0) {
      return candidate;
    }
  }
  return null;
}

function findFfmpegBinary(pythonBin) {
  const candidates = [
    config.ffmpegPath,
    '/usr/bin/ffmpeg',
    'ffmpeg',
    'C:\\Users\\ASUS\\AppData\\Roaming\\Python\\Python314\\site-packages\\imageio_ffmpeg\\binaries\\ffmpeg-win-x86_64-v7.1.exe',
  ].filter(Boolean);

  for (const candidate of candidates) {
    const res = tryCommand(candidate, ['-version']);
    if (res && res.status === 0 && /ffmpeg version/i.test(res.output)) {
      return { cmd: candidate, version: res.output.split(/\r?\n/)[0] };
    }
  }

  if (pythonBin) {
    const pyRes = tryCommand(pythonBin, [
      '-c',
      'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())',
    ]);
    if (pyRes && pyRes.status === 0 && pyRes.output) {
      const exePath = pyRes.output.split(/\r?\n/)[0].trim();
      if (exePath && fs.existsSync(exePath)) {
        const check = tryCommand(exePath, ['-version']);
        if (check && check.status === 0) {
          return { cmd: exePath, version: check.output.split(/\r?\n/)[0] };
        }
      }
    }
  }

  return null;
}

function findYtDlpCommand(pythonBin) {
  if (config.ytDlpPath) {
    const res = tryCommand(config.ytDlpPath, ['--version']);
    if (res && res.status === 0) {
      return { cmd: config.ytDlpPath, baseArgs: [], version: res.output.split(/\r?\n/)[0] };
    }
  }

  const direct = tryCommand('yt-dlp', ['--version']);
  if (direct && direct.status === 0) {
    return { cmd: 'yt-dlp', baseArgs: [], version: direct.output.split(/\r?\n/)[0] };
  }

  const userLocal = path.join(process.env.HOME || '', '.local', 'bin', 'yt-dlp');
  if (fs.existsSync(userLocal)) {
    const res = tryCommand(userLocal, ['--version']);
    if (res && res.status === 0) {
      return { cmd: userLocal, baseArgs: [], version: res.output.split(/\r?\n/)[0] };
    }
  }

  if (pythonBin) {
    const pyMod = tryCommand(pythonBin, ['-m', 'yt_dlp', '--version']);
    if (pyMod && pyMod.status === 0) {
      return {
        cmd: pythonBin,
        baseArgs: ['-m', 'yt_dlp'],
        version: pyMod.output.split(/\r?\n/)[0],
      };
    }
  }

  return null;
}

function detectToolchain(forceRefresh = false) {
  if (cachedToolchain && !forceRefresh) return cachedToolchain;

  const pythonBin = findPythonBinary();
  const ffmpeg = findFfmpegBinary(pythonBin);
  const ytDlp = findYtDlpCommand(pythonBin);

  cachedToolchain = {
    pythonBin,
    ffmpeg,
    ytDlp,
    ready: Boolean(ffmpeg && ytDlp),
  };

  logger.info('media_toolchain_detected', {
    ffmpegAvailable: Boolean(ffmpeg),
    ffmpegVersion: ffmpeg ? ffmpeg.version : null,
    ytDlpAvailable: Boolean(ytDlp),
    ytDlpVersion: ytDlp ? ytDlp.version : null,
  });

  return cachedToolchain;
}

/**
 * Spawn an external command safely with `shell: false`, timeout, and optional line callbacks.
 */
function runProcess(cmd, args, options = {}) {
  const {
    cwd = config.rootDir,
    timeoutMs = 60_000,
    maxOutputBytes = 12 * 1024 * 1024,
    onStdoutLine = null,
    onStderrLine = null,
    shouldCancel = null,
  } = options;

  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      shell: false,
      windowsHide: true,
      env: cleanEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let stdoutRemainder = '';
    let stderrRemainder = '';
    let timedOut = false;
    let cancelled = false;
    let settled = false;

    const killChild = () => {
      try {
        child.kill('SIGKILL');
      } catch (_) {}
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, timeoutMs);

    const cancelInterval = shouldCancel
      ? setInterval(() => {
          try {
            if (shouldCancel()) {
              cancelled = true;
              killChild();
            }
          } catch (_) {}
        }, 400)
      : null;

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', chunk => {
      if (stdout.length < maxOutputBytes) {
        stdout += chunk.slice(0, maxOutputBytes - stdout.length);
      }
      if (onStdoutLine) {
        stdoutRemainder += chunk;
        const lines = stdoutRemainder.split(/\r\n|\r|\n/);
        stdoutRemainder = lines.pop() || '';
        for (const line of lines) {
          if (line) onStdoutLine(line);
        }
      }
    });

    child.stderr.on('data', chunk => {
      if (stderr.length < maxOutputBytes) {
        stderr += chunk.slice(0, maxOutputBytes - stderr.length);
      }
      if (onStderrLine) {
        stderrRemainder += chunk;
        const lines = stderrRemainder.split(/\r\n|\r|\n/);
        stderrRemainder = lines.pop() || '';
        for (const line of lines) {
          if (line) onStderrLine(line);
        }
      }
    });

    child.on('error', err => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (cancelInterval) clearInterval(cancelInterval);
      reject(err);
    });

    child.on('close', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (cancelInterval) clearInterval(cancelInterval);

      if (onStdoutLine && stdoutRemainder) onStdoutLine(stdoutRemainder);
      if (onStderrLine && stderrRemainder) onStderrLine(stderrRemainder);

      resolve({
        code: code ?? -1,
        stdout,
        stderr,
        timedOut,
        cancelled,
      });
    });
  });
}

/**
 * Inspect file magic bytes to verify container format integrity.
 */
function inspectFileMagic(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, buf, 0, 64, 0);
    if (bytesRead < 4) return null;

    // MP4 / ISO Base Media File Format: bytes 4..7 == 'ftyp'
    if (bytesRead >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
      return { container: 'mp4', mime: 'video/mp4' };
    }

    // WebM / Matroska EBML header: 0x1A 0x45 0xDF 0xA3
    if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
      return { container: 'webm', mime: 'video/webm' };
    }

    // MP3: 'ID3' tag header or MPEG audio frame sync (0xFF followed by 0xE0..0xFF)
    if (
      (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) ||
      (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)
    ) {
      return { container: 'mp3', mime: 'audio/mpeg' };
    }

    return null;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Probe a local media file using FFmpeg to determine real dimensions, codecs, duration, and container validity.
 */
async function probeMediaFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new AppError('PROCESSING_FAILED', 'Output media file was not created.');
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size <= 0) {
    throw new AppError('PROCESSING_FAILED', 'Output media file is empty.');
  }

  const magic = inspectFileMagic(filePath);
  const tools = detectToolchain();
  if (!tools.ffmpeg) {
    throw new AppError('TOOLING_UNAVAILABLE');
  }

  const res = await runProcess(
    tools.ffmpeg.cmd,
    ['-hide_banner', '-i', filePath],
    { timeoutMs: 15_000 }
  );

  const infoText = `${res.stderr || ''}\n${res.stdout || ''}`;

  // Parse duration: Duration: 00:00:05.12
  let duration = null;
  const durMatch = infoText.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (durMatch) {
    duration = Math.round(
      Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
    );
  }

  // Parse video stream: Stream #0:0...: Video: h264 ..., 1920x1080
  let width = null;
  let height = null;
  let videoCodec = null;
  let pixFmt = null;
  const videoLineMatch = infoText.match(/Stream\s+#\d+:\d+[^\r\n]*Video:\s*([a-zA-Z0-9_]+)[^\r\n]*/);
  if (videoLineMatch) {
    videoCodec = videoLineMatch[1].toLowerCase();
    const pixMatch = videoLineMatch[0].match(/,\s*(yuv[a-z0-9_]+|rgb[a-z0-9_]+|gbrp[a-z0-9_]*|nv12|gray[a-z0-9_]*)(?:[\s,(]|$)/i);
    if (pixMatch) pixFmt = pixMatch[1].toLowerCase();
    const dimMatch = videoLineMatch[0].match(/,\s*(\d{2,5})x(\d{2,5})(?:[\s,[]|$)/);
    if (dimMatch) {
      width = Number.parseInt(dimMatch[1], 10);
      height = Number.parseInt(dimMatch[2], 10);
    }
  }

  // Parse audio stream: Stream #0:1...: Audio: aac ...
  let audioCodec = null;
  const audioLineMatch = infoText.match(/Stream\s+#\d+:\d+[^\r\n]*Audio:\s*([a-zA-Z0-9_]+)[^\r\n]*/);
  if (audioLineMatch) {
    audioCodec = audioLineMatch[1].toLowerCase();
  }

  const ext = path.extname(filePath).toLowerCase().replace(/^\./, '');
  const container = (magic && magic.container) || ext || 'mp4';
  const mimeMap = {
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    m4v: 'video/x-m4v',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
  };

  return {
    size: stat.size,
    duration,
    width,
    height,
    videoCodec,
    pixFmt,
    audioCodec,
    hasVideo: Boolean(videoCodec),
    hasAudio: Boolean(audioCodec),
    container,
    magicValid: Boolean(magic),
    mime: (magic && magic.mime) || mimeMap[container] || 'application/octet-stream',
  };
}

module.exports = {
  detectToolchain,
  runProcess,
  inspectFileMagic,
  probeMediaFile,
  cleanEnv,
};
