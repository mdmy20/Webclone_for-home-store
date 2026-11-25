'use strict';

/**
 * MDY Media Studio Processing Engine
 * High-performance media transformations using FFmpeg 7.1, Python Pillow, and native Node streams.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { detectToolchain, runProcess, probeMediaFile, cleanEnv } = require('../tooling');
const { AppError } = require('../errors');
const config = require('../config');
const logger = require('../logger');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

const STORAGE_ROOT = path.resolve(config.rootDir, 'storage');
const TEMP_UPLOADS = path.join(STORAGE_ROOT, 'temp_uploads');
const PROCESSED_DIR = path.join(STORAGE_ROOT, 'processed');

ensureDir(TEMP_UPLOADS);
ensureDir(PROCESSED_DIR);

function getFfmpegCmd() {
  const tools = detectToolchain();
  if (!tools.ffmpeg || !tools.ffmpeg.cmd) {
    throw new AppError('TOOLING_UNAVAILABLE', 'FFmpeg processing engine is not available on this server.');
  }
  return tools.ffmpeg.cmd;
}

function getPythonCmd() {
  const tools = detectToolchain();
  return tools.pythonBin || 'python';
}

/**
 * ==========================================
 * VIDEO ENGINE
 * ==========================================
 */

async function videoCompress({ inputPath, outputPath, preset = 'recommended', resolution = 'original', codec = 'h264', bitrate, fps, onProgress }) {
  const ffmpeg = getFfmpegCmd();
  const probe = await probeMediaFile(inputPath);

  const args = ['-hide_banner', '-y', '-i', inputPath, '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn'];

  // Codec
  let vcodec = 'libx264';
  if (codec === 'h265' || codec === 'hevc') vcodec = 'libx265';
  else if (codec === 'vp9') vcodec = 'libvpx-vp9';
  else if (codec === 'av1') vcodec = 'libsvtav1';
  args.push('-c:v', vcodec);

  // Bitrate and preset tuning (support both API and UI preset values)
  let crf = 23;
  if (preset === 'light' || preset === 'minimal') crf = 20;
  else if (preset === 'recommended') crf = 26;
  else if (preset === 'strong' || preset === 'extreme') crf = 32;

  if (vcodec === 'libx264') {
    args.push('-profile:v', 'high', '-level:v', '4.1', '-pix_fmt', 'yuv420p', '-crf', String(crf), '-preset', 'fast');
    if (bitrate) args.push('-b:v', String(bitrate));
  } else if (vcodec === 'libx265') {
    args.push('-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-crf', String(crf), '-preset', 'fast');
    if (bitrate) args.push('-b:v', String(bitrate));
  } else if (vcodec === 'libvpx-vp9') {
    args.push('-pix_fmt', 'yuv420p', '-crf', String(crf + 6), '-b:v', bitrate ? String(bitrate) : '0');
  } else {
    args.push('-pix_fmt', 'yuv420p');
  }

  // Resolution scaling (support both '1080p' and '1080' from UI) + guarantee even dimensions for yuv420p/iOS
  const scaleFilters = [];
  if (resolution && resolution !== 'original') {
    const resKey = String(resolution).toLowerCase().replace(/p$/, '') + 'p';
    const resMap = {
      '4kp': '3840:2160',
      '2160p': '3840:2160',
      '1080p': '1920:1080',
      '720p': '1280:720',
      '480p': '854:480',
      '360p': '640:360',
    };
    const targetScale = resMap[resKey] || resMap[String(resolution).toLowerCase()];
    if (targetScale) {
      scaleFilters.push(`scale=${targetScale}:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2`);
    }
  }
  if (scaleFilters.length === 0) {
    scaleFilters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
  }

  if (fps && Number(fps) > 0) {
    args.push('-r', String(fps));
  }

  args.push('-vf', scaleFilters.join(','));

  // Audio configuration (iOS Photos friendly AAC LC 44.1kHz stereo)
  const outExt = path.extname(outputPath).toLowerCase().replace(/^\./, '');
  if (outExt === 'webm' || vcodec === 'libvpx-vp9') {
    args.push('-c:a', 'libopus', '-b:a', '128k', outputPath);
  } else {
    args.push('-c:a', 'aac', '-profile:a', 'aac_low', '-b:a', '128k', '-ac', '2', '-ar', '44100', '-movflags', '+faststart', '-avoid_negative_ts', 'make_zero', outputPath);
  }

  const res = await runProcess(ffmpeg, args, {
    timeoutMs: 180_000,
    onStderrLine: (line) => {
      if (onProgress && probe.duration) {
        const timeMatch = line.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/);
        if (timeMatch) {
          const secs = Number(timeMatch[1]) * 3600 + Number(timeMatch[2]) * 60 + Number(timeMatch[3]);
          const pct = Math.min(99, Math.round((secs / probe.duration) * 100));
          onProgress(pct);
        }
      }
    },
  });

  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Video compression failed: ${res.stderr.slice(-300)}`);
  }

  const outProbe = await probeMediaFile(outputPath);
  return {
    outputPath,
    originalSize: probe.size,
    compressedSize: outProbe.size,
    savedBytes: Math.max(0, probe.size - outProbe.size),
    savedPercent: Math.max(0, Math.round(((probe.size - outProbe.size) / probe.size) * 100)),
    duration: outProbe.duration,
    width: outProbe.width,
    height: outProbe.height,
  };
}

async function videoConvert({ inputPath, outputPath, format = 'mp4', vcodec = 'h264', acodec = 'aac', resolution, fps, quality = 'high', onProgress }) {
  const ffmpeg = getFfmpegCmd();
  const probe = await probeMediaFile(inputPath);
  const fmt = String(format || 'mp4').toLowerCase().replace(/^\./, '');
  const isAppleContainer = fmt === 'mp4' || fmt === 'mov' || fmt === 'm4v';

  const args = ['-hide_banner', '-y', '-fflags', '+genpts+igndts', '-i', inputPath, '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn'];

  // Map video codec (prevent incompatible codecs inside MP4/MOV/M4V for iOS Photos)
  let vc = 'libx264';
  if (vcodec === 'h265' || vcodec === 'hevc' || vcodec === 'libx265') vc = 'libx265';
  else if ((vcodec === 'vp9' || vcodec === 'libvpx-vp9') && !isAppleContainer) vc = 'libvpx-vp9';
  else if (vcodec === 'copy') {
    const canSafeCopy = !isAppleContainer || (probe.videoCodec === 'h264');
    vc = canSafeCopy ? 'copy' : 'libx264';
  }
  if (fmt === 'webm' && vc === 'libx264') {
    vc = 'libvpx-vp9';
  }
  args.push('-c:v', vc);

  if (vc !== 'copy') {
    const crf = quality === 'low' ? 30 : quality === 'medium' ? 24 : 20;
    if (vc === 'libx264') {
      args.push('-profile:v', 'high', '-level:v', '4.1', '-pix_fmt', 'yuv420p', '-crf', String(crf), '-preset', 'fast');
    } else if (vc === 'libx265') {
      args.push('-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-crf', String(crf), '-preset', 'fast');
    } else if (vc === 'libvpx-vp9') {
      args.push('-pix_fmt', 'yuv420p', '-crf', String(crf + 6), '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '4');
    } else {
      args.push('-pix_fmt', 'yuv420p', '-crf', String(crf), '-preset', 'fast');
    }

    // Resolution + even-dimension rounding for yuv420p / iOS Photos
    const vfParts = [];
    if (resolution && resolution !== 'original') {
      const resKey = String(resolution).toLowerCase().replace(/p$/, '') + 'p';
      const resMap = {
        '4kp': '3840:2160',
        '2160p': '3840:2160',
        '1080p': '1920:1080',
        '720p': '1280:720',
        '480p': '854:480',
        '360p': '640:360',
      };
      const targetScale = resMap[resKey] || resMap[String(resolution).toLowerCase()];
      if (targetScale) {
        vfParts.push(`scale=${targetScale}:force_original_aspect_ratio=decrease`);
      }
    }
    vfParts.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    args.push('-vf', vfParts.join(','));
  }

  if (fps && Number(fps) > 0) {
    args.push('-r', String(fps));
  }

  // Audio Codec (enforce AAC LC 44.1kHz stereo on MP4/MOV/M4V for iOS Photos)
  let ac = fmt === 'webm' ? 'libopus' : 'aac';
  if (acodec === 'mp3' && !isAppleContainer) ac = 'libmp3lame';
  else if (acodec === 'opus' && !isAppleContainer) ac = 'libopus';
  else if (acodec === 'flac' && !isAppleContainer) ac = 'flac';
  else if (acodec === 'copy') {
    ac = (!isAppleContainer || probe.audioCodec === 'aac') ? 'copy' : 'aac';
  }
  args.push('-c:a', ac);
  if (ac === 'aac') {
    args.push('-profile:a', 'aac_low', '-b:a', '128k', '-ac', '2', '-ar', '44100');
  } else if (ac === 'libopus') {
    args.push('-b:a', '128k');
  }

  if (fmt === 'mov') {
    args.push('-f', 'mov', '-movflags', '+faststart', '-avoid_negative_ts', 'make_zero');
  } else if (fmt === 'm4v') {
    args.push('-f', 'mp4', '-brand', 'M4V ', '-movflags', '+faststart', '-avoid_negative_ts', 'make_zero');
  } else if (fmt === 'mp4') {
    args.push('-f', 'mp4', '-brand', 'mp42', '-movflags', '+faststart', '-avoid_negative_ts', 'make_zero');
  }

  args.push('-max_muxing_queue_size', '1024', outputPath);

  const res = await runProcess(ffmpeg, args, {
    timeoutMs: 180_000,
    onStderrLine: (line) => {
      if (onProgress && probe.duration) {
        const timeMatch = line.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/);
        if (timeMatch) {
          const secs = Number(timeMatch[1]) * 3600 + Number(timeMatch[2]) * 60 + Number(timeMatch[3]);
          onProgress(Math.min(99, Math.round((secs / probe.duration) * 100)));
        }
      }
    },
  });

  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Video conversion failed: ${res.stderr.slice(-300)}`);
  }

  return await probeMediaFile(outputPath);
}

async function videoTrim({ inputPath, outputPath, startTime = 0, endTime = null, onProgress }) {
  const ffmpeg = getFfmpegCmd();
  const args = ['-hide_banner', '-y', '-ss', String(startTime), '-i', inputPath];
  if (endTime && Number(endTime) > Number(startTime)) {
    args.push('-to', String(Number(endTime) - Number(startTime)));
  }
  args.push('-c', 'copy', '-movflags', '+faststart', '-avoid_negative_ts', 'make_zero', outputPath);

  let res = await runProcess(ffmpeg, args, { timeoutMs: 60_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    // Fallback re-encode if stream copy fails on keyframes
    const fallbackArgs = ['-hide_banner', '-y', '-ss', String(startTime), '-i', inputPath];
    if (endTime && Number(endTime) > Number(startTime)) {
      fallbackArgs.push('-to', String(Number(endTime) - Number(startTime)));
    }
    fallbackArgs.push(
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'fast',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '44100',
      '-movflags', '+faststart', '-avoid_negative_ts', 'make_zero',
      outputPath
    );
    res = await runProcess(ffmpeg, fallbackArgs, { timeoutMs: 120_000 });
  }

  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Video trim failed: ${res.stderr.slice(-300)}`);
  }
  return await probeMediaFile(outputPath);
}

async function videoMerge({ inputPaths, outputPath, onProgress }) {
  const ffmpeg = getFfmpegCmd();
  if (!Array.isArray(inputPaths) || inputPaths.length < 2) {
    throw new AppError('INVALID_OPTIONS', 'Merging requires at least two video inputs.');
  }

  // Create temporary concat file list
  const tmpDir = path.join(STORAGE_ROOT, 'tmp');
  ensureDir(tmpDir);
  const listFile = path.join(tmpDir, `concat_${crypto.randomUUID()}.txt`);
  const lines = inputPaths.map((p) => `file '${p.replace(/\\/g, '/')}'`);
  fs.writeFileSync(listFile, lines.join('\n'), 'utf8');

  try {
    const args = ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', outputPath];
    let res = await runProcess(ffmpeg, args, { timeoutMs: 120_000 });

    if (res.code !== 0 || !fs.existsSync(outputPath)) {
      // Re-encode merge fallback if codecs differ
      const probes = await Promise.all(inputPaths.map((p) => probeMediaFile(p).catch(() => ({ hasAudio: false }))));
      const allHaveAudio = probes.every((p) => p && p.hasAudio);
      const filterInputs = inputPaths.map((_, i) => (allHaveAudio ? `[${i}:v][${i}:a]` : `[${i}:v]`)).join('');
      const reArgs = ['-hide_banner', '-y'];
      for (const inp of inputPaths) reArgs.push('-i', inp);
      reArgs.push(
        '-filter_complex',
        allHaveAudio
          ? `${filterInputs}concat=n=${inputPaths.length}:v=1:a=1[v][a]`
          : `${filterInputs}concat=n=${inputPaths.length}:v=1:a=0[v]`,
        '-map', '[v]',
        ...(allHaveAudio ? ['-map', '[a]'] : []),
        '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'fast',
        ...(allHaveAudio ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '44100'] : []),
        '-movflags', '+faststart',
        outputPath
      );
      res = await runProcess(ffmpeg, reArgs, { timeoutMs: 180_000 });
    }

    if (res.code !== 0 || !fs.existsSync(outputPath)) {
      throw new AppError('PROCESSING_FAILED', `Video merge failed: ${res.stderr.slice(-300)}`);
    }

    return await probeMediaFile(outputPath);
  } finally {
    if (fs.existsSync(listFile)) fs.unlinkSync(listFile);
  }
}

async function videoCrop({ inputPath, outputPath, cropX = 0, cropY = 0, cropWidth, cropHeight }) {
  const ffmpeg = getFfmpegCmd();
  const probe = await probeMediaFile(inputPath);
  const w = Math.max(2, Math.floor((cropWidth || probe.width || 640) / 2) * 2);
  const h = Math.max(2, Math.floor((cropHeight || probe.height || 360) / 2) * 2);

  const args = [
    '-hide_banner',
    '-y',
    '-i',
    inputPath,
    '-filter:v',
    `crop=${w}:${h}:${cropX}:${cropY}`,
    '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'fast',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '44100',
    '-movflags',
    '+faststart',
    outputPath,
  ];

  const res = await runProcess(ffmpeg, args, { timeoutMs: 90_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Video crop failed: ${res.stderr.slice(-300)}`);
  }
  return await probeMediaFile(outputPath);
}

async function videoRotate({ inputPath, outputPath, rotation = 90, flipH = false, flipV = false }) {
  const ffmpeg = getFfmpegCmd();
  const filters = [];

  if (rotation === 90) filters.push('transpose=1');
  else if (rotation === 180) filters.push('transpose=1,transpose=1');
  else if (rotation === 270) filters.push('transpose=2');

  if (flipH) filters.push('hflip');
  if (flipV) filters.push('vflip');
  filters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');

  const args = ['-hide_banner', '-y', '-i', inputPath, '-vf', filters.join(',')];
  args.push(
    '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'fast',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '44100',
    '-movflags', '+faststart',
    outputPath
  );

  const res = await runProcess(ffmpeg, args, { timeoutMs: 90_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Video rotate failed: ${res.stderr.slice(-300)}`);
  }
  return await probeMediaFile(outputPath);
}

async function videoSpeed({ inputPath, outputPath, speed = 1.0 }) {
  const ffmpeg = getFfmpegCmd();
  const probe = await probeMediaFile(inputPath).catch(() => ({ hasAudio: true }));
  const spd = Math.max(0.25, Math.min(4.0, Number(speed) || 1.0));
  const pts = (1.0 / spd).toFixed(4);

  let atempoFilter = `atempo=${spd.toFixed(2)}`;
  if (spd > 2.0) {
    atempoFilter = `atempo=2.0,atempo=${(spd / 2.0).toFixed(2)}`;
  } else if (spd < 0.5) {
    atempoFilter = `atempo=0.5,atempo=${(spd / 0.5).toFixed(2)}`;
  }

  const args = ['-hide_banner', '-y', '-i', inputPath];
  if (probe && probe.hasAudio) {
    args.push(
      '-filter_complex', `[0:v]setpts=${pts}*PTS,scale=trunc(iw/2)*2:trunc(ih/2)*2[v];[0:a]${atempoFilter}[a]`,
      '-map', '[v]',
      '-map', '[a]',
      '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'fast',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '44100',
      '-movflags', '+faststart',
      outputPath
    );
  } else {
    args.push(
      '-vf', `setpts=${pts}*PTS,scale=trunc(iw/2)*2:trunc(ih/2)*2`,
      '-an',
      '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.1', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'fast',
      '-movflags', '+faststart',
      outputPath
    );
  }

  const res = await runProcess(ffmpeg, args, { timeoutMs: 120_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Video speed adjustment failed: ${res.stderr.slice(-300)}`);
  }
  return await probeMediaFile(outputPath);
}

async function videoMute({ inputPath, outputPath }) {
  const ffmpeg = getFfmpegCmd();
  const args = ['-hide_banner', '-y', '-i', inputPath, '-an', '-c:v', 'copy', outputPath];
  const res = await runProcess(ffmpeg, args, { timeoutMs: 60_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Video mute failed: ${res.stderr.slice(-300)}`);
  }
  return await probeMediaFile(outputPath);
}

async function videoExtractThumbnail({ inputPath, outputPath, timestamp = '00:00:01' }) {
  const ffmpeg = getFfmpegCmd();
  const args = ['-hide_banner', '-y', '-ss', String(timestamp), '-i', inputPath, '-vframes', '1', '-q:v', '2', outputPath];
  const res = await runProcess(ffmpeg, args, { timeoutMs: 30_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Thumbnail extraction failed: ${res.stderr.slice(-300)}`);
  }
  const stat = fs.statSync(outputPath);
  return { outputPath, size: stat.size, mime: 'image/jpeg' };
}

async function videoToGif({ inputPath, outputPath, startTime = 0, duration = 5, fps = 15, width = 480 }) {
  const ffmpeg = getFfmpegCmd();
  const dur = Math.max(1, Math.min(20, Number(duration) || 5));
  const rate = Math.max(5, Math.min(30, Number(fps) || 15));
  const w = Math.max(160, Math.min(1080, Number(width) || 480));

  const filter = `fps=${rate},scale=${w}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`;

  const args = ['-hide_banner', '-y', '-ss', String(startTime), '-t', String(dur), '-i', inputPath, '-vf', filter, outputPath];
  const res = await runProcess(ffmpeg, args, { timeoutMs: 90_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `GIF creation failed: ${res.stderr.slice(-300)}`);
  }
  const stat = fs.statSync(outputPath);
  return { outputPath, size: stat.size, mime: 'image/gif' };
}

/**
 * ==========================================
 * AUDIO ENGINE
 * ==========================================
 */

async function audioConvert({ inputPath, outputPath, format = 'mp3', bitrate = '192k', sampleRate = 44100, channels = 2 }) {
  const ffmpeg = getFfmpegCmd();
  const args = ['-hide_banner', '-y', '-i', inputPath];

  let ac = 'libmp3lame';
  if (format === 'wav') ac = 'pcm_s16le';
  else if (format === 'flac') ac = 'flac';
  else if (format === 'aac' || format === 'm4a') ac = 'aac';
  else if (format === 'ogg') ac = 'libvorbis';
  else if (format === 'opus') ac = 'libopus';

  args.push('-c:a', ac);
  if (format !== 'wav' && format !== 'flac') {
    args.push('-b:a', String(bitrate));
  }
  args.push('-ar', String(sampleRate), '-ac', String(channels), outputPath);

  const res = await runProcess(ffmpeg, args, { timeoutMs: 90_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Audio convert failed: ${res.stderr.slice(-300)}`);
  }
  return await probeMediaFile(outputPath);
}

async function audioCompress({ inputPath, outputPath, bitrate = '128k' }) {
  return await audioConvert({ inputPath, outputPath, format: 'mp3', bitrate });
}

async function audioTrim({ inputPath, outputPath, startTime = 0, endTime = null }) {
  const ffmpeg = getFfmpegCmd();
  const args = ['-hide_banner', '-y', '-ss', String(startTime), '-i', inputPath];
  if (endTime && Number(endTime) > Number(startTime)) {
    args.push('-to', String(Number(endTime) - Number(startTime)));
  }
  args.push('-c', 'copy', outputPath);

  let res = await runProcess(ffmpeg, args, { timeoutMs: 60_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    const fallbackArgs = ['-hide_banner', '-y', '-ss', String(startTime), '-i', inputPath];
    if (endTime && Number(endTime) > Number(startTime)) {
      fallbackArgs.push('-to', String(Number(endTime) - Number(startTime)));
    }
    fallbackArgs.push('-c:a', 'libmp3lame', '-b:a', '192k', outputPath);
    res = await runProcess(ffmpeg, fallbackArgs, { timeoutMs: 60_000 });
  }

  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Audio trim failed: ${res.stderr.slice(-300)}`);
  }
  return await probeMediaFile(outputPath);
}

async function audioExtractFromVideo({ inputPath, outputPath, format = 'mp3', bitrate = '256k' }) {
  const ffmpeg = getFfmpegCmd();
  const args = ['-hide_banner', '-y', '-i', inputPath, '-vn'];

  let ac = 'libmp3lame';
  if (format === 'wav') ac = 'pcm_s16le';
  else if (format === 'aac') ac = 'aac';
  else if (format === 'flac') ac = 'flac';

  args.push('-c:a', ac);
  if (format !== 'wav' && format !== 'flac') {
    args.push('-b:a', String(bitrate));
  }
  args.push(outputPath);

  const res = await runProcess(ffmpeg, args, { timeoutMs: 90_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Audio extraction failed: ${res.stderr.slice(-300)}`);
  }
  return await probeMediaFile(outputPath);
}

async function audioVolume({ inputPath, outputPath, volume = 1.0 }) {
  const ffmpeg = getFfmpegCmd();
  const vol = Math.max(0, Math.min(5.0, Number(volume) || 1.0));
  const args = ['-hide_banner', '-y', '-i', inputPath, '-filter:a', `volume=${vol.toFixed(2)}`, '-c:a', 'libmp3lame', '-b:a', '192k', outputPath];
  const res = await runProcess(ffmpeg, args, { timeoutMs: 60_000 });
  if (res.code !== 0 || !fs.existsSync(outputPath)) {
    throw new AppError('PROCESSING_FAILED', `Audio volume adjustment failed: ${res.stderr.slice(-300)}`);
  }
  return await probeMediaFile(outputPath);
}

/**
 * ==========================================
 * IMAGE ENGINE (via Python Pillow script bridge)
 * ==========================================
 */

async function runPythonImageScript(scriptPy, args = []) {
  const pythonBin = getPythonCmd();
  const res = await runProcess(pythonBin, ['-c', scriptPy, ...args], { timeoutMs: 60_000 });
  if (res.code !== 0) {
    throw new AppError('PROCESSING_FAILED', `Image engine error: ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

async function imageCompress({ inputPath, outputPath, quality = 80, format = null }) {
  const script = `
from PIL import Image
import sys, os

inp = sys.argv[1]
out = sys.argv[2]
q = int(sys.argv[3])
fmt = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] != 'None' else None

im = Image.open(inp)
if not fmt:
    fmt = im.format or 'JPEG'

fmt_upper = fmt.upper()
if fmt_upper in ('JPG', 'JPEG'):
    if im.mode in ('RGBA', 'P'):
        im = im.convert('RGB')
    im.save(out, 'JPEG', quality=q, optimize=True)
elif fmt_upper == 'PNG':
    im.save(out, 'PNG', optimize=True)
elif fmt_upper == 'WEBP':
    im.save(out, 'WEBP', quality=q, method=6)
else:
    im.save(out, fmt_upper)

stat_in = os.path.getsize(inp)
stat_out = os.path.getsize(out)
print(f"{stat_in}|{stat_out}|{im.width}|{im.height}")
`;
  const raw = await runPythonImageScript(script, [inputPath, outputPath, String(quality), String(format || 'None')]);
  const [origSize, newSize, w, h] = raw.split('|').map(Number);
  return {
    outputPath,
    originalSize: origSize,
    compressedSize: newSize,
    savedPercent: Math.max(0, Math.round(((origSize - newSize) / origSize) * 100)),
    width: w,
    height: h,
  };
}

async function imageResize({ inputPath, outputPath, width, height, fit = 'contain' }) {
  const script = `
from PIL import Image
import sys

inp = sys.argv[1]
out = sys.argv[2]
tw = int(sys.argv[3])
th = int(sys.argv[4])
fit_mode = sys.argv[5]

im = Image.open(inp)
if fit_mode == 'cover':
    ratio = max(tw / im.width, th / im.height)
    new_w, new_h = int(im.width * ratio), int(im.height * ratio)
    im = im.resize((new_w, new_h), Image.LANCZOS)
    left = (new_w - tw) // 2
    top = (new_h - th) // 2
    im = im.crop((left, top, left + tw, top + th))
else:
    im = im.resize((tw, th), Image.LANCZOS)

if im.mode == 'RGBA' and out.lower().endswith(('.jpg', '.jpeg')):
    im = im.convert('RGB')

im.save(out)
print(f"{im.width}|{im.height}")
`;
  const raw = await runPythonImageScript(script, [inputPath, outputPath, String(width), String(height), fit]);
  const [w, h] = raw.split('|').map(Number);
  const stat = fs.statSync(outputPath);
  return { outputPath, size: stat.size, width: w, height: h };
}

async function imageExifRemover({ inputPath, outputPath }) {
  const script = `
from PIL import Image
import sys

inp = sys.argv[1]
out = sys.argv[2]

im = Image.open(inp)
data = list(im.getdata())
im_clean = Image.new(im.mode, im.size)
im_clean.putdata(data)
if im.mode == 'RGBA' and out.lower().endswith(('.jpg', '.jpeg')):
    im_clean = im_clean.convert('RGB')
im_clean.save(out)
print("OK")
`;
  await runPythonImageScript(script, [inputPath, outputPath]);
  const stat = fs.statSync(outputPath);
  return { outputPath, size: stat.size };
}

async function imageToPdf({ inputPaths, outputPath }) {
  const script = `
from PIL import Image
import sys

out = sys.argv[1]
inputs = sys.argv[2:]

images = []
for p in inputs:
    im = Image.open(p)
    if im.mode in ('RGBA', 'P'):
        im = im.convert('RGB')
    images.append(im)

if images:
    images[0].save(out, 'PDF', resolution=100.0, save_all=True, append_images=images[1:])
    print("OK")
else:
    print("NO_IMAGES")
`;
  await runPythonImageScript(script, [outputPath, ...inputPaths]);
  const stat = fs.statSync(outputPath);
  return { outputPath, size: stat.size, mime: 'application/pdf' };
}

/**
 * ==========================================
 * FILE & ARCHIVE ENGINE
 * ==========================================
 */

async function calculateHashes(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new AppError('NOT_FOUND', 'File not found for hash calculation.');
  }

  return new Promise((resolve, reject) => {
    const sha256 = crypto.createHash('sha256');
    const md5 = crypto.createHash('md5');
    const stream = fs.createReadStream(filePath);

    stream.on('data', chunk => {
      sha256.update(chunk);
      md5.update(chunk);
    });

    stream.on('error', err => reject(err));

    stream.on('end', () => {
      resolve({
        sha256: sha256.digest('hex'),
        md5: md5.digest('hex'),
      });
    });
  });
}

function detectFileType(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, buf, 0, 64, 0);
    if (bytesRead < 4) return { ext: 'bin', mime: 'application/octet-stream', name: 'Unknown Binary' };

    // PDF: %PDF-
    if (buf.subarray(0, 4).toString('ascii') === '%PDF') {
      return { ext: 'pdf', mime: 'application/pdf', name: 'PDF Document' };
    }
    // PNG: \x89PNG
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { ext: 'png', mime: 'image/png', name: 'PNG Image' };
    }
    // JPEG: \xFF\xD8\xFF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { ext: 'jpg', mime: 'image/jpeg', name: 'JPEG Image' };
    }
    // GIF: GIF87a or GIF89a
    if (buf.subarray(0, 3).toString('ascii') === 'GIF') {
      return { ext: 'gif', mime: 'image/gif', name: 'GIF Animation' };
    }
    // WebP: RIFF....WEBP
    if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
      return { ext: 'webp', mime: 'image/webp', name: 'WebP Image' };
    }
    // ZIP: PK\x03\x04
    if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
      return { ext: 'zip', mime: 'application/zip', name: 'ZIP Archive' };
    }
    // MP4: ftyp
    if (bytesRead >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
      return { ext: 'mp4', mime: 'video/mp4', name: 'MP4 Video' };
    }
    // MP3
    if ((buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) {
      return { ext: 'mp3', mime: 'audio/mpeg', name: 'MP3 Audio' };
    }

    const fallbackExt = path.extname(filePath).toLowerCase().replace(/^\./, '') || 'bin';
    return { ext: fallbackExt, mime: 'application/octet-stream', name: `${fallbackExt.toUpperCase()} File` };
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = {
  TEMP_UPLOADS,
  PROCESSED_DIR,
  ensureDir,
  probeMediaFile,
  videoCompress,
  videoConvert,
  videoTrim,
  videoMerge,
  videoCrop,
  videoRotate,
  videoSpeed,
  videoMute,
  videoExtractThumbnail,
  videoToGif,
  audioConvert,
  audioCompress,
  audioTrim,
  audioExtractFromVideo,
  audioVolume,
  imageCompress,
  imageResize,
  imageExifRemover,
  imageToPdf,
  calculateHashes,
  detectFileType,
};
