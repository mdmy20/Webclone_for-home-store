'use strict';

/**
 * TikTok Dedicated Worker (tiktok.worker.js)
 *
 * STRICT REQUIREMENTS:
 *  - TIKTOK = HANYA savetikProvider + downloadDirectStream
 *  - NO yt-dlp
 *  - NO argon2
 *  - NO instagram logic
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const logger = require('../logger');
const { getDb, transaction } = require('../db');
const { AppError } = require('../errors');
const { savetikProvider } = require('../providers/savetik');
const { downloadDirectStream, updateJobStage, isJobCancelled } = require('./common');
const { getWorkerForSource } = require('../adapters/router');

/**
 * Download a TikTok job directly using SaveTik streams.
 * Never touches yt-dlp or Instagram logic.
 */
async function downloadTikTokDirect(job, selector, jobDir) {
  let targetUrl = selector.directUrl;

  if (!targetUrl) {
    updateJobStage(job.id, 'ANALYZING', {
      stageDetail: 'Resolving TikTok media stream via SaveTik...',
      progress: 5,
    });

    const extracted = await savetikProvider.extract(job.normalized_url);
    if (!extracted || !extracted.downloads) {
      throw new AppError('SOURCE_UNAVAILABLE', 'SaveTik could not resolve downloadable media.');
    }

    if (job.container === 'mp3' || selector.mode === 'audio') {
      targetUrl = extracted.downloads.audio || extracted.downloads.mp3;
    } else if (selector.targetHeight && selector.targetHeight >= 1080) {
      targetUrl = extracted.downloads.hd || extracted.downloads.video || extracted.downloads.normal;
    } else {
      targetUrl = extracted.downloads.video || extracted.downloads.hd || extracted.downloads.normal;
    }

    if (!targetUrl && extracted.items && extracted.items.length > 0) {
      targetUrl = extracted.items[0].url;
    }

    if (!targetUrl) {
      throw new AppError('MEDIA_NOT_FOUND', 'No valid TikTok download stream found.');
    }
  }

  const rawPath = await downloadDirectStream(job, targetUrl, jobDir, {
    filename: 'raw_tiktok.media',
  });

  if (!fs.existsSync(rawPath) || fs.statSync(rawPath).size === 0) {
    throw new AppError('PROCESSING_FAILED', 'Downloaded TikTok media file is empty.');
  }

  return rawPath;
}

// Standalone worker loop support for `npm run worker:tiktok`
class TikTokWorkerProcess {
  constructor() {
    this.running = false;
    this.pollTimer = null;
  }

  start() {
    this.running = true;
    logger.info('tiktok_worker_process_started');
    this.schedulePoll(10);
  }

  schedulePoll(delay = 500) {
    if (!this.running) return;
    this.pollTimer = setTimeout(async () => {
      try {
        await this.tick();
      } catch (err) {
        logger.error('tiktok_worker_process_error', { error: err.message });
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
      ).all().find(r => getWorkerForSource(r.source) === 'tiktok');

      if (!row) return null;
      const now = Date.now();
      const updated = db.prepare(
        `UPDATE download_jobs
         SET status = 'ANALYZING',
             worker_id = 'tiktok-worker',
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

    try {
      await downloadTikTokDirect(candidate, selector, jobDir);
    } catch (err) {
      logger.error('tiktok_job_failed', { jobId: candidate.id, error: err.message });
    }
  }
}

if (require.main === module) {
  const worker = new TikTokWorkerProcess();
  worker.start();
  process.on('SIGINT', () => process.exit(0));
  process.on('SIGTERM', () => process.exit(0));
}

module.exports = {
  downloadTikTokDirect,
  TikTokWorkerProcess,
};
