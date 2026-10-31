'use strict';

/**
 * CleanupWorker — Temporary Storage & Expiration Lifecycle Manager.
 *
 * Responsibilities:
 *  1. Expire READY download jobs past `expires_at` and delete their files from disk.
 *  2. Fail stalled/abandoned jobs that exceeded `jobTimeoutMs` and delete their partial files.
 *  3. Remove orphaned job directories in `storage/jobs/`.
 *  4. Purge old `media_metadata` rows past `mediaRecordTtlMs`.
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const logger = require('./logger');
const { getDb } = require('./db');

class CleanupWorker {
  constructor(options = {}) {
    this.intervalMs = options.intervalMs || config.cleanupIntervalMs;
    this.timer = null;
    this.running = false;
  }

  start() {
    if (this.running) return;
    this.running = true;
    logger.info('cleanup_worker_started', { intervalMs: this.intervalMs });
    this.runOnce();
    this.timer = setInterval(() => {
      try {
        this.runOnce();
      } catch (err) {
        logger.error('cleanup_worker_error', { error: err.message });
      }
    }, this.intervalMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    logger.info('cleanup_worker_stopped');
  }

  runOnce(now = Date.now()) {
    const db = getDb();
    let expiredJobsCount = 0;
    let stalledJobsCount = 0;
    let deletedDirsCount = 0;
    let purgedMetadataCount = 0;

    // 1. Expire READY jobs past expires_at
    const expiredJobs = db
      .prepare(
        `SELECT id, output_path FROM download_jobs
         WHERE status = 'READY' AND expires_at IS NOT NULL AND expires_at <= ?`
      )
      .all(now);

    for (const job of expiredJobs) {
      this.removeJobFiles(job.id, job.output_path);
      db.prepare(
        `UPDATE download_jobs
         SET status = 'EXPIRED',
             stage_detail = 'Download link expired',
             output_path = NULL,
             updated_at = ?
         WHERE id = ?`
      ).run(now, job.id);
      expiredJobsCount += 1;
    }

    // 2. Fail abandoned/stalled active jobs
    const staleCutoff = now - config.jobTimeoutMs;
    const stalledJobs = db
      .prepare(
        `SELECT id, output_path FROM download_jobs
         WHERE status IN ('ANALYZING', 'DOWNLOADING', 'PROCESSING', 'MERGING', 'FINALIZING')
           AND COALESCE(heartbeat_at, started_at, created_at) <= ?`
      )
      .all(staleCutoff);

    for (const job of stalledJobs) {
      this.removeJobFiles(job.id, job.output_path);
      db.prepare(
        `UPDATE download_jobs
         SET status = 'FAILED',
             stage_detail = 'Request timed out',
             error_code = 'TIMEOUT',
             error_message = 'Please try again.',
             output_path = NULL,
             finished_at = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(now, now, job.id);
      stalledJobsCount += 1;
    }

    // 3. Remove orphaned job directories on disk
    if (fs.existsSync(config.jobsDir)) {
      const entries = fs.readdirSync(config.jobsDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const jobId = entry.name;
        const row = db
          .prepare('SELECT status, expires_at FROM download_jobs WHERE id = ?')
          .get(jobId);

        const shouldDelete =
          !row ||
          ['FAILED', 'EXPIRED', 'CANCELLED'].includes(row.status) ||
          (row.status === 'READY' && row.expires_at && row.expires_at <= now);

        if (shouldDelete) {
          this.removeJobFiles(jobId, null);
          deletedDirsCount += 1;
        }
      }
    }

    // 4. Purge old media_metadata rows that have expired and have no active jobs
    const purgeCutoff = now - config.mediaRecordTtlMs;
    const purgeRes = db
      .prepare(
        `DELETE FROM media_metadata
         WHERE expires_at <= ?
           AND id NOT IN (
             SELECT DISTINCT media_id FROM download_jobs
             WHERE status IN ('QUEUED', 'ANALYZING', 'DOWNLOADING', 'PROCESSING', 'MERGING', 'FINALIZING', 'READY')
           )`
      )
      .run(purgeCutoff);
    purgedMetadataCount = purgeRes.changes || 0;

    if (expiredJobsCount || stalledJobsCount || deletedDirsCount || purgedMetadataCount) {
      logger.info('cleanup_cycle_completed', {
        expiredJobsCount,
        stalledJobsCount,
        deletedDirsCount,
        purgedMetadataCount,
      });
    }

    return {
      expiredJobsCount,
      stalledJobsCount,
      deletedDirsCount,
      purgedMetadataCount,
    };
  }

  removeJobFiles(jobId, outputPath) {
    if (outputPath && fs.existsSync(outputPath)) {
      try {
        fs.unlinkSync(outputPath);
      } catch (_) {}
    }
    const jobDir = path.join(config.jobsDir, jobId);
    if (fs.existsSync(jobDir)) {
      try {
        fs.rmSync(jobDir, { recursive: true, force: true });
      } catch (_) {}
    }
  }
}

if (require.main === module) {
  const cleaner = new CleanupWorker();
  cleaner.start();
  process.on('SIGINT', () => {
    cleaner.stop();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleaner.stop();
    process.exit(0);
  });
}

module.exports = { CleanupWorker };
