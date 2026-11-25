'use strict';

/**
 * MediaWorker — Asynchronous background job processor.
 *
 * Can run either in-process alongside the API server or as a standalone worker process
 * (`node src/worker.js`) sharing SQLite WAL state and temporary storage.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const config = require('./config');
const logger = require('./logger');
const { getDb, transaction } = require('./db');
const { AppError } = require('./errors');
const { validateAndNormalizeUrl, sanitizeFilename } = require('./security');
const { detectToolchain, runProcess, probeMediaFile } = require('./tooling');
const { getWorkerForSource, isYtDlpAllowed } = require('./adapters/router');
const tiktokWorker = require('./worker/tiktok.worker.js');
const instagramWorker = require('./worker/instagram.worker.js');
const youtubeWorker = require('./worker/youtube.worker.js');
const { downloadDirectStream } = require('./worker/common');

class MediaWorker {
  constructor(options = {}) {
    this.workerId = options.workerId || `worker-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    this.concurrency = options.concurrency || config.workerConcurrency;
    this.pollMs = options.pollMs || config.workerPollMs;
    this.activeJobs = new Set();
    this.running = false;
    this.pollTimer = null;
  }

  start() {
    if (this.running) return;
    this.running = true;
    logger.info('media_worker_started', {
      workerId: this.workerId,
      concurrency: this.concurrency,
    });
    this.schedulePoll(10);
  }

  async stop() {
    this.running = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    while (this.activeJobs.size > 0) {
      await new Promise(r => setTimeout(r, 100));
    }
    logger.info('media_worker_stopped', { workerId: this.workerId });
  }

  /** Trigger an immediate poll cycle (called by API server right after enqueueing a job). */
  nudge() {
    if (!this.running) return;
    this.schedulePoll(5);
  }

  schedulePoll(delayMs = this.pollMs) {
    if (!this.running) return;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      this.tick().catch(err => {
        logger.error('media_worker_tick_error', { error: err.message });
      });
    }, delayMs);
  }

  async tick() {
    if (!this.running) return;

    while (this.running && this.activeJobs.size < this.concurrency) {
      const job = this.claimNextJob();
      if (!job) break;

      this.activeJobs.add(job.id);
      this.processJob(job)
        .catch(err => {
          logger.error('media_worker_unhandled_job_error', {
            jobId: job.id,
            error: err.message,
          });
        })
        .finally(() => {
          this.activeJobs.delete(job.id);
          if (this.running) this.schedulePoll(20);
        });
    }

    if (this.running) {
      this.schedulePoll(this.pollMs);
    }
  }

  claimNextJob() {
    const db = getDb();
    return transaction(db, () => {
      const candidate = db
        .prepare(
          `SELECT * FROM download_jobs
           WHERE status = 'QUEUED' AND cancel_requested = 0
           ORDER BY created_at ASC
           LIMIT 1`
        )
        .get();

      if (!candidate) return null;

      const now = Date.now();
      const updated = db
        .prepare(
          `UPDATE download_jobs
           SET status = 'ANALYZING',
               stage_detail = 'Preparing media streams...',
               worker_id = ?,
               attempts = attempts + 1,
               started_at = COALESCE(started_at, ?),
               heartbeat_at = ?,
               updated_at = ?
           WHERE id = ? AND status = 'QUEUED'`
        )
        .run(this.workerId, now, now, now, candidate.id);

      if (updated.changes !== 1) return null;
      return db.prepare('SELECT * FROM download_jobs WHERE id = ?').get(candidate.id);
    });
  }

  isCancelled(jobId) {
    const db = getDb();
    const row = db
      .prepare('SELECT cancel_requested, status FROM download_jobs WHERE id = ?')
      .get(jobId);
    if (!row) return true;
    return row.cancel_requested === 1 || row.status === 'CANCELLED';
  }

  updateJobStage(jobId, status, fields = {}) {
    const db = getDb();
    const now = Date.now();
    const progressVal =
      fields.progress === undefined ? undefined : fields.progress === null ? null : Number(fields.progress);

    const sets = ['status = ?', 'updated_at = ?', 'heartbeat_at = ?'];
    const params = [status, now, now];

    if (fields.stageDetail !== undefined) {
      sets.push('stage_detail = ?');
      params.push(fields.stageDetail);
    }
    if (progressVal !== undefined) {
      sets.push('progress = ?');
      params.push(progressVal);
    }
    if (fields.bytesDownloaded !== undefined) {
      sets.push('bytes_downloaded = ?');
      params.push(fields.bytesDownloaded);
    }
    if (fields.bytesTotal !== undefined) {
      sets.push('bytes_total = ?');
      params.push(fields.bytesTotal);
    }

    params.push(jobId);
    db.prepare(`UPDATE download_jobs SET ${sets.join(', ')} WHERE id = ?`).run(...params);
  }

  async processJob(job) {
    const startTime = Date.now();
    const jobDir = path.join(config.jobsDir, job.id);
    fs.mkdirSync(jobDir, { recursive: true });

    logger.info('job_processing_started', {
      jobId: job.id,
      source: job.source,
      container: job.container,
      requestedQuality: job.requested_quality,
      resolvedQuality: job.resolved_quality,
    });

    try {
      if (this.isCancelled(job.id)) {
        throw new AppError('CANCELLED');
      }

      const selector = JSON.parse(job.selector_json);
      const tools = detectToolchain();
      if (!tools.ffmpeg) {
        throw new AppError('TOOLING_UNAVAILABLE');
      }

      let rawMediaPath;
      if (getWorkerForSource(job.source) === 'tiktok') {
        rawMediaPath = await tiktokWorker.downloadTikTokDirect(job, selector, jobDir);
      } else if (getWorkerForSource(job.source) === 'instagram') {
        rawMediaPath = await instagramWorker.downloadInstagramDirect(job, selector, jobDir);
      } else {
        rawMediaPath = await youtubeWorker.downloadWithYtDlp(job, selector, jobDir, tools);
      }

      if (this.isCancelled(job.id)) {
        throw new AppError('CANCELLED');
      }

      // Stage: PROCESSING / MERGING into target container
      const finalFilename = `output.${job.container}`;
      const finalOutputPath = path.join(jobDir, finalFilename);

      await this.processWithFfmpeg(job, rawMediaPath, finalOutputPath, selector, tools);

      if (this.isCancelled(job.id)) {
        throw new AppError('CANCELLED');
      }

      // Stage: FINALIZING — validate output file size, magic bytes, streams, and resolution
      this.updateJobStage(job.id, 'FINALIZING', {
        stageDetail: 'Validating output file...',
        progress: 98,
      });

      const probed = await probeMediaFile(finalOutputPath);
      if (probed.size > config.maxFileSize) {
        throw new AppError('FILE_TOO_LARGE');
      }
      if (job.container === 'mp3' && !probed.hasAudio) {
        throw new AppError('PROCESSING_FAILED', 'Output audio stream is missing.');
      }
      if ((job.container === 'mp4' || job.container === 'webm') && !probed.hasVideo) {
        throw new AppError('PROCESSING_FAILED', 'Output video stream is missing.');
      }

      // Remove intermediate raw file if different from final output file
      if (rawMediaPath !== finalOutputPath && fs.existsSync(rawMediaPath)) {
        try {
          fs.unlinkSync(rawMediaPath);
        } catch (_) {}
      }

      const safeDownloadName = sanitizeFilename(job.title || 'tiksavegram-media', job.container);
      const downloadToken = crypto.randomBytes(24).toString('base64url');
      const now = Date.now();
      const expiresAt = now + config.fileExpirationMs;

      const db = getDb();
      db.prepare(
        `UPDATE download_jobs
         SET status = 'READY',
             stage_detail = 'Ready to download',
             progress = 100,
             output_path = ?,
             output_filename = ?,
             output_size = ?,
             output_width = ?,
             output_height = ?,
             output_mime = ?,
             download_token = ?,
             finished_at = ?,
             expires_at = ?,
             updated_at = ?,
             heartbeat_at = ?
         WHERE id = ?`
      ).run(
        finalOutputPath,
        safeDownloadName,
        probed.size,
        probed.width,
        probed.height,
        probed.mime,
        downloadToken,
        now,
        expiresAt,
        now,
        now,
        job.id
      );

      logger.info('job_processing_completed', {
        jobId: job.id,
        source: job.source,
        status: 'READY',
        durationMs: Date.now() - startTime,
        outputSize: probed.size,
        outputWidth: probed.width,
        outputHeight: probed.height,
        container: job.container,
      });
    } catch (err) {
      // Clean up temporary job directory on failure or cancellation
      try {
        fs.rmSync(jobDir, { recursive: true, force: true });
      } catch (_) {}

      const appErr = err instanceof AppError ? err : new AppError('PROCESSING_FAILED');
      const finalStatus = appErr.code === 'CANCELLED' ? 'CANCELLED' : 'FAILED';
      const now = Date.now();

      const db = getDb();
      db.prepare(
        `UPDATE download_jobs
         SET status = ?,
             stage_detail = ?,
             error_code = ?,
             error_message = ?,
             finished_at = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(finalStatus, appErr.title, appErr.code, appErr.message, now, now, job.id);

      logger.warn('job_processing_failed', {
        jobId: job.id,
        source: job.source,
        status: finalStatus,
        errorCode: appErr.code,
        durationMs: Date.now() - startTime,
      });
    }
  }

  /**
   * Stream a direct HTTP media source to disk with SSRF re-validation, size limit enforcement,
   * and real byte progress updates.
   */
  async downloadDirectStream(job, targetUrl, jobDir) {
    const validated = await validateAndNormalizeUrl(targetUrl);

    this.updateJobStage(job.id, 'DOWNLOADING', {
      stageDetail: 'Downloading media stream...',
      progress: 0,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.jobTimeoutMs);

    try {
      const response = await fetch(validated.normalizedUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'Tiksavegram/1.0 (+https://tiksavegram.app)',
        },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) throw new AppError('MEDIA_NOT_FOUND');
        const nextUrl = new URL(loc, validated.normalizedUrl).toString();
        return await this.downloadDirectStream(job, nextUrl, jobDir);
      }

      if (!response.ok || !response.body) {
        throw new AppError('PROCESSING_FAILED', 'Unable to retrieve media stream from source.');
      }

      const totalBytes = Number(response.headers.get('content-length') || 0) || null;
      if (totalBytes && totalBytes > config.maxFileSize) {
        try { await response.body.cancel(); } catch (_) {}
        throw new AppError('FILE_TOO_LARGE');
      }

      const rawPath = path.join(jobDir, 'raw_input.media');
      const fileStream = fs.createWriteStream(rawPath);
      const nodeStream = Readable.fromWeb(response.body);

      let downloadedBytes = 0;
      let lastUpdateAt = 0;

      for await (const chunk of nodeStream) {
        if (this.isCancelled(job.id)) {
          fileStream.destroy();
          throw new AppError('CANCELLED');
        }
        downloadedBytes += chunk.length;
        if (downloadedBytes > config.maxFileSize) {
          fileStream.destroy();
          throw new AppError('FILE_TOO_LARGE');
        }

        if (!fileStream.write(chunk)) {
          await new Promise(resolve => fileStream.once('drain', resolve));
        }

        const now = Date.now();
        if (now - lastUpdateAt >= 200) {
          lastUpdateAt = now;
          const pct = totalBytes
            ? Math.min(85, Math.round((downloadedBytes / totalBytes) * 85))
            : null;
          this.updateJobStage(job.id, 'DOWNLOADING', {
            stageDetail: 'Downloading media stream...',
            progress: pct,
            bytesDownloaded: downloadedBytes,
            bytesTotal: totalBytes,
          });
        }
      }

      await new Promise((resolve, reject) => {
        fileStream.end(err => (err ? reject(err) : resolve()));
      });

      this.updateJobStage(job.id, 'DOWNLOADING', {
        stageDetail: 'Download complete',
        progress: 85,
        bytesDownloaded: downloadedBytes,
        bytesTotal: totalBytes || downloadedBytes,
      });

      return rawPath;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new AppError('TIMEOUT');
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Download media via yt-dlp with real progress parsing and FFmpeg stream merging.
   */
  async downloadWithYtDlp(job, selector, jobDir, tools) {
    return await youtubeWorker.downloadWithYtDlp(job, selector, jobDir, tools);
  }

  async _legacyDownloadWithYtDlp(job, selector, jobDir, tools) {
    if (!tools.ytDlp) {
      throw new AppError('TOOLING_UNAVAILABLE');
    }

    const validated = await validateAndNormalizeUrl(job.normalized_url);
    this.updateJobStage(job.id, 'DOWNLOADING', {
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
      tools.ffmpeg.cmd,
      '-f',
      formatExpr,
      '-o',
      outputTemplate,
      '--',
      validated.normalizedUrl,
    ];

    let lastProgressAt = 0;
    const handleLine = line => {
      // Match [download]  42.5% of   15.20MiB
      const dlMatch = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
      if (dlMatch) {
        const now = Date.now();
        if (now - lastProgressAt >= 200) {
          lastProgressAt = now;
          const rawPct = Number.parseFloat(dlMatch[1]);
          const scaledPct = Math.min(82, Math.round(rawPct * 0.82));
          this.updateJobStage(job.id, 'DOWNLOADING', {
            stageDetail: 'Downloading media streams...',
            progress: scaledPct,
          });
        }
      } else if (/\[Merger\]|Merging formats into/i.test(line)) {
        this.updateJobStage(job.id, 'MERGING', {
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
      shouldCancel: () => this.isCancelled(job.id),
    });

    if (res.cancelled) {
      throw new AppError('CANCELLED');
    }
    if (res.timedOut) {
      throw new AppError('TIMEOUT');
    }
    if (res.code !== 0) {
      const combined = `${res.stderr}\n${res.stdout}`;
      if (/File is larger than max-filesize/i.test(combined)) {
        throw new AppError('FILE_TOO_LARGE');
      }
      throw new AppError('PROCESSING_FAILED');
    }

    const files = fs
      .readdirSync(jobDir)
      .filter(f => f.startsWith('source.') && !f.endsWith('.part') && !f.endsWith('.ytdl'));

    if (files.length === 0) {
      throw new AppError('PROCESSING_FAILED', 'Downloaded media file was not produced.');
    }

    return path.join(jobDir, files[0]);
  }

  /**
   * Process/remux/convert the downloaded media into the target container (`mp4`, `webm`, `mp3`)
   * without EVER upscaling resolution.
   */
  async processWithFfmpeg(job, rawMediaPath, finalOutputPath, selector, tools) {
    const inputInfo = await probeMediaFile(rawMediaPath);

    // If a specific targetHeight was requested on a multi-resolution source and input exceeds it,
    // scale down proportionally (NEVER upscale: only if inputInfo.height > selector.targetHeight).
    const shouldDownscale =
      selector.mode === 'video' &&
      selector.targetHeight &&
      inputInfo.height &&
      inputInfo.height > selector.targetHeight;

    if (job.container === 'mp3') {
      this.updateJobStage(job.id, 'PROCESSING', {
        stageDetail: 'Extracting MP3 audio...',
        progress: 90,
      });

      const args = [
        '-y',
        '-hide_banner',
        '-i',
        rawMediaPath,
        '-vn',
        '-codec:a',
        'libmp3lame',
        '-q:a',
        '2',
        finalOutputPath,
      ];

      const res = await runProcess(tools.ffmpeg.cmd, args, {
        cwd: path.dirname(finalOutputPath),
        timeoutMs: config.jobTimeoutMs,
        shouldCancel: () => this.isCancelled(job.id),
      });

      if (res.cancelled) throw new AppError('CANCELLED');
      if (res.timedOut) throw new AppError('TIMEOUT');
      if (res.code !== 0) throw new AppError('PROCESSING_FAILED');
      return;
    }

    if (job.container === 'mp4') {
      const isIosSafeVideo =
        inputInfo.videoCodec === 'h264' &&
        (!inputInfo.pixFmt || inputInfo.pixFmt === 'yuv420p') &&
        (!inputInfo.width || inputInfo.width % 2 === 0) &&
        (!inputInfo.height || inputInfo.height % 2 === 0);
      const isIosSafeAudio = !inputInfo.hasAudio || inputInfo.audioCodec === 'aac';
      const canStreamCopy =
        !shouldDownscale &&
        inputInfo.container === 'mp4' &&
        isIosSafeVideo &&
        isIosSafeAudio;

      this.updateJobStage(job.id, canStreamCopy ? 'MERGING' : 'PROCESSING', {
        stageDetail: canStreamCopy ? 'Remuxing MP4 container...' : 'Formatting MP4 video for iOS/Web...',
        progress: 90,
      });

      const vfArgs = shouldDownscale
        ? ['-vf', `scale=-2:${Number(selector.targetHeight)},scale=trunc(iw/2)*2:trunc(ih/2)*2`]
        : ['-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2'];

      const args = canStreamCopy
        ? [
            '-y',
            '-hide_banner',
            '-i',
            rawMediaPath,
            '-map', '0:v:0?',
            '-map', '0:a:0?',
            '-sn',
            '-dn',
            '-c',
            'copy',
            '-movflags',
            '+faststart',
            '-avoid_negative_ts',
            'make_zero',
            finalOutputPath,
          ]
        : [
            '-y',
            '-hide_banner',
            '-i',
            rawMediaPath,
            '-map', '0:v:0?',
            '-map', '0:a:0?',
            '-sn',
            '-dn',
            ...vfArgs,
            '-c:v',
            'libx264',
            '-profile:v',
            'high',
            '-level:v',
            '4.1',
            '-pix_fmt',
            'yuv420p',
            '-preset',
            'veryfast',
            '-crf',
            '22',
            '-c:a',
            'aac',
            '-profile:a',
            'aac_low',
            '-b:a',
            '192k',
            '-ac',
            '2',
            '-ar',
            '44100',
            '-movflags',
            '+faststart',
            '-avoid_negative_ts',
            'make_zero',
            finalOutputPath,
          ];

      const res = await runProcess(tools.ffmpeg.cmd, args, {
        cwd: path.dirname(finalOutputPath),
        timeoutMs: config.jobTimeoutMs,
        shouldCancel: () => this.isCancelled(job.id),
      });

      if (res.cancelled) throw new AppError('CANCELLED');
      if (res.timedOut) throw new AppError('TIMEOUT');
      if (res.code !== 0) throw new AppError('PROCESSING_FAILED');
      return;
    }

    if (job.container === 'webm') {
      const canStreamCopy =
        !shouldDownscale &&
        inputInfo.container === 'webm' &&
        ['vp8', 'vp9', 'av1'].includes(inputInfo.videoCodec || '');

      this.updateJobStage(job.id, canStreamCopy ? 'MERGING' : 'PROCESSING', {
        stageDetail: canStreamCopy ? 'Remuxing WEBM container...' : 'Encoding WEBM video...',
        progress: 90,
      });

      const vfArgs = shouldDownscale
        ? ['-vf', `scale=-2:${Number(selector.targetHeight)}`]
        : [];

      const args = canStreamCopy
        ? ['-y', '-hide_banner', '-i', rawMediaPath, '-c', 'copy', finalOutputPath]
        : [
            '-y',
            '-hide_banner',
            '-i',
            rawMediaPath,
            ...vfArgs,
            '-c:v',
            'libvpx-vp9',
            '-b:v',
            '0',
            '-crf',
            '32',
            '-deadline',
            'realtime',
            '-cpu-used',
            '5',
            '-c:a',
            'libopus',
            '-b:a',
            '128k',
            finalOutputPath,
          ];

      const res = await runProcess(tools.ffmpeg.cmd, args, {
        cwd: path.dirname(finalOutputPath),
        timeoutMs: config.jobTimeoutMs,
        shouldCancel: () => this.isCancelled(job.id),
      });

      if (res.cancelled) throw new AppError('CANCELLED');
      if (res.timedOut) throw new AppError('TIMEOUT');
      if (res.code !== 0) throw new AppError('PROCESSING_FAILED');
      return;
    }

    throw new AppError('FORMAT_UNAVAILABLE');
  }
}

if (require.main === module) {
  const worker = new MediaWorker();
  worker.start();
  process.on('SIGINT', async () => {
    await worker.stop();
    process.exit(0);
  });
  process.on('SIGTERM', async () => {
    await worker.stop();
    process.exit(0);
  });
}

module.exports = { MediaWorker };
