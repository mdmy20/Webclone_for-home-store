'use strict';

/**
 * MDY AI Clip Studio — Asynchronous Server-Side FFmpeg Render Engine
 *
 * Separates AI reasoning from video processing.
 * Features:
 *  - Asynchronous job queue with progress tracking (0..100%)
 *  - Cancellation (SIGTERM), automatic retry on transient failure, error reporting
 *  - Real FFmpeg cutting, smart 9:16 / 1:1 / 16:9 reframing around focus point (x, y),
 *    dynamic zoom, color correction (eq), audio volume/fade, optional SRT subtitle burn-in
 *  - Produces iOS Photos / TikTok / Reels / Shorts compatible H.264 yuv420p + AAC +faststart MP4
 *  - Automatic temporary storage cleanup
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const config = require('../config');
const logger = require('../logger');

const RENDER_DIR = path.join(config.storageDir || path.join(config.rootDir, 'storage'), 'ai_clip_renders');
const MAX_JOB_TTL_MS = 60 * 60 * 1000; // 1 hour auto cleanup
const MAX_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB safety cap

const jobs = new Map();

function ensureRenderDir() {
  fs.mkdirSync(RENDER_DIR, { recursive: true });
}

function getTargetDimensions(aspectRatio, resolution = '1080p') {
  const is720 = resolution === '720p';
  if (aspectRatio === '1:1') return is720 ? { w: 720, h: 720 } : { w: 1080, h: 1080 };
  if (aspectRatio === '16:9') return is720 ? { w: 1280, h: 720 } : { w: 1920, h: 1080 };
  return is720 ? { w: 720, h: 1280 } : { w: 1080, h: 1920 }; // 9:16 vertical default
}

function escapeFfmpegFilterPath(filePath) {
  return String(filePath || '')
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}

function buildFfmpegFilterChain(opts) {
  const { w, h } = getTargetDimensions(opts.aspectRatio || '9:16', opts.resolution || '1080p');
  const focusX = Math.max(0, Math.min(1, Number(opts.cropFocusX ?? 0.5)));
  const focusY = Math.max(0, Math.min(1, Number(opts.cropFocusY ?? 0.5)));
  const zoom = Math.max(1.0, Math.min(1.8, Number(opts.zoomFactor ?? 1.0)));

  const scaledW = Math.round((w * zoom) / 2) * 2;
  const scaledH = Math.round((h * zoom) / 2) * 2;

  const vFilters = [
    // Scale preserving aspect ratio so frame covers target canvas completely
    `scale=${scaledW}:${scaledH}:force_original_aspect_ratio=increase`,
    // Smart crop centered on focal tracking point (focusX, focusY)
    `crop=${w}:${h}:(in_w-${w})*${focusX.toFixed(3)}:(in_h-${h})*${focusY.toFixed(3)}`,
  ];

  // Basic color correction (brightness -1..1, contrast 0..2, saturation 0..3)
  const color = opts.color || {};
  const bright = Math.max(-0.5, Math.min(0.5, Number(color.brightness || 0)));
  const contrast = Math.max(0.5, Math.min(1.8, Number(color.contrast ?? 1)));
  const sat = Math.max(0, Math.min(2.2, Number(color.saturation ?? 1)));
  if (Math.abs(bright) > 0.01 || Math.abs(contrast - 1) > 0.01 || Math.abs(sat - 1) > 0.01) {
    vFilters.push(`eq=brightness=${bright.toFixed(2)}:contrast=${contrast.toFixed(2)}:saturation=${sat.toFixed(2)}`);
  }

  // Optional fades
  const dur = Math.max(0.5, Number(opts.duration) || 10);
  if (Number(opts.fadeIn) > 0) {
    vFilters.push(`fade=t=in:st=0:d=${Math.min(2, Number(opts.fadeIn)).toFixed(2)}`);
  }
  if (Number(opts.fadeOut) > 0 && dur > 1) {
    const fd = Math.min(2, Number(opts.fadeOut));
    vFilters.push(`fade=t=out:st=${Math.max(0, dur - fd).toFixed(2)}:d=${fd.toFixed(2)}`);
  }

  // Optional burned-in SRT subtitles
  if (opts.srtPath && fs.existsSync(opts.srtPath)) {
    const escaped = escapeFfmpegFilterPath(opts.srtPath);
    const fontSize = Math.max(14, Math.min(42, Number(opts.subtitleFontSize || 20)));
    const marginV = Math.max(20, Math.min(240, Number(opts.subtitleMarginV || 90)));
    vFilters.push(
      `subtitles='${escaped}':force_style='FontName=Sans,FontSize=${fontSize},PrimaryColour=&H00FFFFFF,OutlineColour=&H00181818,BorderStyle=1,Outline=2,Shadow=1,Alignment=2,MarginV=${marginV}'`
    );
  }

  vFilters.push('setsar=1', 'format=yuv420p');

  const aFilters = [];
  const vol = Math.max(0, Math.min(2.5, Number(opts.audioVolume ?? 1)));
  if (Math.abs(vol - 1) > 0.01) {
    aFilters.push(`volume=${vol.toFixed(2)}`);
  }
  if (Number(opts.fadeIn) > 0) {
    aFilters.push(`afade=t=in:st=0:d=${Math.min(2, Number(opts.fadeIn)).toFixed(2)}`);
  }
  if (Number(opts.fadeOut) > 0 && dur > 1) {
    const fd = Math.min(2, Number(opts.fadeOut));
    aFilters.push(`afade=t=out:st=${Math.max(0, dur - fd).toFixed(2)}:d=${fd.toFixed(2)}`);
  }

  return {
    vFilter: vFilters.join(','),
    aFilter: aFilters.length > 0 ? aFilters.join(',') : null,
    width: w,
    height: h,
  };
}

function parseFfmpegTimeSeconds(stderrChunk) {
  const m = String(stderrChunk || '').match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function runFfmpegJob(job, attempt = 1) {
  return new Promise((resolve, reject) => {
    const { opts, inputPath, outputPath, srtPath } = job;
    const startTime = Math.max(0, Number(opts.startTime) || 0);
    const endTime = Number(opts.endTime) > startTime ? Number(opts.endTime) : startTime + 15;
    const duration = Math.max(0.5, endTime - startTime);

    const { vFilter, aFilter, width, height } = buildFfmpegFilterChain({
      ...opts,
      duration,
      srtPath: attempt === 1 ? srtPath : null, // Retry without subtitle filter if libass fails
    });

    const args = [
      '-hide_banner',
      '-y',
      '-ss', startTime.toFixed(3),
      '-i', inputPath,
      '-t', duration.toFixed(3),
      '-vf', vFilter,
    ];

    if (aFilter) {
      args.push('-af', aFilter);
    }

    args.push(
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '22',
      '-profile:v', 'high',
      '-level:v', '4.1',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '44100',
      '-ac', '2',
      '-movflags', '+faststart',
      outputPath
    );

    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    job._child = child;
    job.width = width;
    job.height = height;
    let stderrTail = '';

    child.stderr.on('data', (chunk) => {
      const str = chunk.toString('utf8');
      stderrTail = (stderrTail + str).slice(-2000);
      const tSec = parseFfmpegTimeSeconds(str);
      if (tSec !== null && duration > 0) {
        job.progress = Math.max(5, Math.min(96, Math.round((tSec / duration) * 95)));
        job.updatedAt = Date.now();
      }
    });

    child.on('error', (err) => {
      job._child = null;
      reject(err);
    });

    child.on('close', (code) => {
      job._child = null;
      if (job.status === 'CANCELLED') {
        return reject(new Error('Render job cancelled by user.'));
      }
      if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
        return resolve();
      }
      reject(new Error(`FFmpeg exited with code ${code}: ${stderrTail.slice(-300).trim()}`));
    });
  });
}

async function executeJob(job) {
  job.status = 'PROCESSING';
  job.stage = 'Rendering clip with FFmpeg';
  job.progress = 5;
  job.updatedAt = Date.now();

  try {
    await runFfmpegJob(job, 1);
  } catch (err1) {
    if (job.status === 'CANCELLED') return;
    // Automatic retry (e.g., if subtitle burn-in filter is missing in FFmpeg build)
    job.retries += 1;
    job.stage = 'Retrying render (fallback pipeline)';
    job.updatedAt = Date.now();
    try {
      await runFfmpegJob(job, 2);
    } catch (err2) {
      if (job.status === 'CANCELLED') return;
      job.status = 'FAILED';
      job.error = err2.message || err1.message || 'Video render failed';
      job.stage = 'Failed';
      job.updatedAt = Date.now();
      cleanupTempInput(job);
      return;
    }
  }

  const stat = fs.statSync(job.outputPath);
  job.status = 'READY';
  job.progress = 100;
  job.stage = 'Completed';
  job.outputSize = stat.size;
  job.finishedAt = Date.now();
  job.updatedAt = Date.now();
  cleanupTempInput(job);
}

function cleanupTempInput(job) {
  if (job.deleteInputAfter && job.inputPath && fs.existsSync(job.inputPath)) {
    try { fs.unlinkSync(job.inputPath); } catch (_) {}
  }
  if (job.srtPath && fs.existsSync(job.srtPath)) {
    try { fs.unlinkSync(job.srtPath); } catch (_) {}
  }
}

function createRenderJob({ clientHash, inputPath, deleteInputAfter = false, opts = {} }) {
  ensureRenderDir();
  if (!inputPath || !fs.existsSync(inputPath)) {
    throw new Error('Source video file not found for render job.');
  }
  const jobId = `clipjob_${crypto.randomBytes(6).toString('hex')}`;
  const safeTitle = String(opts.title || 'mdy_clip')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 48) || 'mdy_clip';
  const outputPath = path.join(RENDER_DIR, `${jobId}_${safeTitle}.mp4`);

  let srtPath = null;
  if (opts.subtitlesSrt && String(opts.subtitlesSrt).trim()) {
    srtPath = path.join(RENDER_DIR, `${jobId}.srt`);
    fs.writeFileSync(srtPath, String(opts.subtitlesSrt), 'utf8');
  }

  const job = {
    jobId,
    clientHash,
    title: safeTitle,
    status: 'QUEUED',
    stage: 'Queued for rendering',
    progress: 0,
    retries: 0,
    error: null,
    inputPath,
    deleteInputAfter,
    srtPath,
    outputPath,
    outputFilename: `${safeTitle}.mp4`,
    outputSize: 0,
    width: 1080,
    height: 1920,
    opts,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    finishedAt: null,
    _child: null,
  };

  jobs.set(jobId, job);
  setImmediate(() => {
    executeJob(job).catch((err) => {
      logger.warn('ai_clip_render_error', { jobId, error: err.message });
    });
  });

  return serializeJob(job);
}

function serializeJob(job) {
  if (!job) return null;
  return {
    jobId: job.jobId,
    title: job.title,
    status: job.status,
    stage: job.stage,
    progress: job.progress,
    retries: job.retries,
    error: job.error,
    width: job.width,
    height: job.height,
    outputSize: job.outputSize,
    outputFilename: job.outputFilename,
    downloadUrl: job.status === 'READY' ? `/api/v1/clips/render/${job.jobId}/download` : null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    finishedAt: job.finishedAt,
  };
}

function getRenderJob(jobId) {
  return jobs.get(jobId) || null;
}

function cancelRenderJob(jobId) {
  const job = jobs.get(jobId);
  if (!job) return null;
  if (job.status === 'READY' || job.status === 'FAILED') return serializeJob(job);
  job.status = 'CANCELLED';
  job.stage = 'Cancelled';
  job.updatedAt = Date.now();
  if (job._child) {
    try { job._child.kill('SIGTERM'); } catch (_) {}
  }
  cleanupTempInput(job);
  if (job.outputPath && fs.existsSync(job.outputPath)) {
    try { fs.unlinkSync(job.outputPath); } catch (_) {}
  }
  return serializeJob(job);
}

function listRenderJobs(clientHash) {
  const out = [];
  for (const job of jobs.values()) {
    if (!clientHash || job.clientHash === clientHash) {
      out.push(serializeJob(job));
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
}

function cleanupExpiredRenderJobs() {
  const cutoff = Date.now() - MAX_JOB_TTL_MS;
  for (const [id, job] of jobs.entries()) {
    if (job.updatedAt < cutoff && job.status !== 'PROCESSING') {
      cleanupTempInput(job);
      if (job.outputPath && fs.existsSync(job.outputPath)) {
        try { fs.unlinkSync(job.outputPath); } catch (_) {}
      }
      jobs.delete(id);
    }
  }
}

module.exports = {
  RENDER_DIR,
  MAX_UPLOAD_BYTES,
  getTargetDimensions,
  buildFfmpegFilterChain,
  createRenderJob,
  getRenderJob,
  serializeJob,
  cancelRenderJob,
  listRenderJobs,
  cleanupExpiredRenderJobs,
};
