'use strict';

/**
 * YouTube & Multi-Platform Dedicated Worker (youtube.worker.js)
 *
 * STRICT REQUIREMENTS:
 *  - YOUTUBE / X / REDDIT / FACEBOOK / OTHER = BOLEH pakai yt-dlp + ffmpeg ATAU AHM7Provider
 *  - Hanya worker ini yang boleh spawn yt-dlp
 *  - NO argon2
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const logger = require('../logger');
const { getDb, transaction } = require('../db');
const { AppError } = require('../errors');
const { validateAndNormalizeUrl } = require('../security');
const { runProcess } = require('../tooling');
const { downloadDirectStream, updateJobStage, isJobCancelled } = require('./common');
const { isYtDlpAllowed, getWorkerForSource } = require('../adapters/router');

/**
 * Download media via yt-dlp or direct stream with real progress parsing and FFmpeg stream merging.
 * ONLY allowed for non-TikTok, non-Instagram sources.
 */
async function downloadWithYtDlp(job, selector, jobDir, tools) {
  if (!isYtDlpAllowed(job.source)) {
    throw new AppError(
      'PROCESSING_FAILED',
      `yt-dlp execution is strictly prohibited for source: ${job.source}`
    );
  }

  // If selector has directUrl (e.g. direct media or AHM7 stream), stream it directly
  if (selector.extractionMode === 'direct' || selector.directUrl) {
    const targetUrl = selector.directUrl || job.normalized_url;
    return await downloadDirectStream(job, targetUrl, jobDir, {
      filename: 'raw_youtube.media',
    });
  }

  if (!tools || !tools.ytDlp) {
    throw new AppError('TOOLING_UNAVAILABLE', 'yt-dlp is not installed or available on the host.');
  }

  const validated = await validateAndNormalizeUrl(job.normalized_url);
  updateJobStage(job.id, 'DOWNLOADING', {
    stageDetail: 'Downloading from source...',
    progress: 0,
  });

  const outputTemplate = path.join(jobDir, 'source.%(ext)s');
  let formatExpr;
  if (selector.mode === 'audio' || job.container === 'mp3') {
    formatExpr = 'bestaudio/best';
  } else if (selector.targetHeight) {
    const h = Number(selector.targetHeight);
    formatExpr = `bestvideo[height<=${h}]+bestaudio/best[height<=${h}]`;
  } else {
    formatExpr = 'bestvideo+bestaudio/best';
  }

  const args = [
    ...tools.ytDlp.baseArgs,
    '--force-ipv4',
    '--newline',
    '--no-playlist',
    '--no-warnings',
    '--socket-timeout',
    '20',
    '--max-filesize',
    String(config.maxFileSize),
    '--ffmpeg-location',
    tools.ffmpeg ? tools.ffmpeg.cmd : 'ffmpeg',
    '-f',
    formatExpr,
    '-o',
    outputTemplate,
    '--',
    validated.normalizedUrl,
  ];

  let lastProgressAt = 0;
  const handleLine = line => {
    const dlMatch = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
    if (dlMatch) {
      const now = Date.now();
      if (now - lastProgressAt >= 200) {
        lastProgressAt = now;
        const rawPct = Number.parseFloat(dlMatch[1]);
        const scaledPct = Math.min(82, Math.round(rawPct * 0.82));
        updateJobStage(job.id, 'DOWNLOADING', {
          stageDetail: 'Downloading media streams...',
          progress: scaledPct,
        });
      }
    } else if (/\[Merger\]|Merging formats into/i.test(line)) {
      updateJobStage(job.id, 'MERGING', {
        stageDetail: 'Merging video and audio streams...',
        progress: 86,
      });
    }
  };

  const res = await runProcess(tools.ytDlp.cmd, args, {
    cwd: jobDir,
    timeoutMs: config.jobTimeoutMs,
    onStdoutLine: handleLine,
    onStderrLine: handleLine,
    shouldCancel: () => isJobCancelled(job.id),
  });

  if (res.cancelled) {
    throw new AppError('CANCELLED');
  }
  if (res.timedOut) {
    throw new AppError('TIMEOUT');
  }
  if (res.code !== 0) {
    throw new AppError('PROCESSING_FAILED', res.stderr || 'yt-dlp download failed');
  }

  const files = fs.readdirSync(jobDir).filter(f => f.startsWith('source.') && !f.endsWith('.part'));
  if (files.length === 0) {
    throw new AppError('PROCESSING_FAILED', 'Downloaded media file not found on disk.');
  }

  return path.join(jobDir, files[0]);
}

// Standalone worker loop support for `npm run worker:youtube`
class YouTubeWorkerProcess {
  constructor() {
    this.running = false;
    this.pollTimer = null;
  }

  start() {
    this.running = true;
    logger.info('youtube_worker_process_started');
    this.schedulePoll(10);
  }

  schedulePoll(delay = 500) {
    if (!this.running) return;
    this.pollTimer = setTimeout(async () => {
      try {
        await this.tick();
      } catch (err) {
        logger.error('youtube_worker_process_error', { error: err.message });
      }
      if (this.running) this.schedulePoll(500);
    }, delay);
  }

  async tick() {
    const db = getDb();
    const candidate = transaction(db, () => {
      const row = db.prepare(
        `SELECT * FROM download_jobs
         WHERE status = 'QUEUED' AND cancel_requested = 0
         ORDER BY created_at ASC`
      ).all().find(r => getWorkerForSource(r.source) === 'youtube');

      if (!row) return null;
      const now = Date.now();
      const updated = db.prepare(
        `UPDATE download_jobs
         SET status = 'ANALYZING',
             worker_id = 'youtube-worker',
             started_at = COALESCE(started_at, ?),
             heartbeat_at = ?,
             updated_at = ?
         WHERE id = ? AND status = 'QUEUED'`
      ).run(now, now, now, row.id);

      return updated.changes === 1 ? row : null;
    });

    if (!candidate) return;

    const jobDir = path.join(config.jobsDir, candidate.id);
    fs.mkdirSync(jobDir, { recursive: true });
    const selector = JSON.parse(candidate.selector_json || '{}');
    const { detectToolchain } = require('../tooling');
    const tools = detectToolchain();

    try {
      await downloadWithYtDlp(candidate, selector, jobDir, tools);
    } catch (err) {
      logger.error('youtube_job_failed', { jobId: candidate.id, error: err.message });
    }
  }
}

if (require.main === module) {
  const worker = new YouTubeWorkerProcess();
  worker.start();
  process.on('SIGINT', () => process.exit(0));
  process.on('SIGTERM', () => process.exit(0));
}

module.exports = {
  downloadWithYtDlp,
  YouTubeWorkerProcess,
};
