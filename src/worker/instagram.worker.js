'use strict';

/**
 * Instagram & Threads Dedicated Worker (instagram.worker.js)
 *
 * STRICT REQUIREMENTS:
 *  - INSTAGRAM / THREADS = HANYA instagramProvider + downloadDirectStream
 *  - NO yt-dlp
 *  - NO argon2
 *  - Instagram has its own CDN, NEVER use yt-dlp
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const logger = require('../logger');
const { getDb, transaction } = require('../db');
const { AppError } = require('../errors');
const { instagramProvider } = require('../providers/instagram');
const { downloadDirectStream, updateJobStage, isJobCancelled } = require('./common');
const { getWorkerForSource } = require('../adapters/router');

/**
 * Download Instagram / Threads media directly from CDN streams.
 * Never touches yt-dlp.
 */
async function downloadInstagramDirect(job, selector, jobDir) {
  let targetUrl = selector.directUrl;
  let referer = 'https://www.instagram.com/';

  if (!targetUrl) {
    updateJobStage(job.id, 'ANALYZING', {
      stageDetail: 'Resolving Instagram media stream via CDN...',
      progress: 5,
    });

    const extracted = await instagramProvider.extract(job.normalized_url);
    if (!extracted) {
      throw new AppError('SOURCE_UNAVAILABLE', 'Instagram extraction failed.');
    }

    if (job.container === 'mp3' || selector.mode === 'audio') {
      targetUrl = extracted.downloads?.audio || extracted.downloads?.video || extracted.downloads?.hd;
    } else {
      targetUrl = extracted.downloads?.video || extracted.downloads?.hd || extracted.downloads?.photo;
    }

    if (!targetUrl && extracted.items && extracted.items.length > 0) {
      targetUrl = extracted.items[0].downloadUrl || extracted.items[0].url;
    }

    if (!targetUrl) {
      throw new AppError('MEDIA_NOT_FOUND', 'No valid Instagram stream found.');
    }
  }

  if (targetUrl.includes('beubagah') || targetUrl.includes('snapinsta')) {
    referer = 'https://snapinsta.lc/';
  } else if (targetUrl.includes('threads.net')) {
    referer = 'https://www.threads.net/';
  }

  const rawPath = await downloadDirectStream(job, targetUrl, jobDir, {
    filename: 'raw_instagram.media',
    headers: {
      Referer: referer,
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
    },
  });

  if (!fs.existsSync(rawPath) || fs.statSync(rawPath).size === 0) {
    throw new AppError('PROCESSING_FAILED', 'Downloaded Instagram media file is empty.');
  }

  return rawPath;
}

// Standalone worker loop support
class InstagramWorkerProcess {
  constructor() {
    this.running = false;
    this.pollTimer = null;
  }

  start() {
    this.running = true;
    logger.info('instagram_worker_process_started');
    this.schedulePoll(10);
  }

  schedulePoll(delay = 500) {
    if (!this.running) return;
    this.pollTimer = setTimeout(async () => {
      try {
        await this.tick();
      } catch (err) {
        logger.error('instagram_worker_process_error', { error: err.message });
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
      ).all().find(r => getWorkerForSource(r.source) === 'instagram');

      if (!row) return null;
      const now = Date.now();
      const updated = db.prepare(
        `UPDATE download_jobs
         SET status = 'ANALYZING',
             worker_id = 'instagram-worker',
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
      await downloadInstagramDirect(candidate, selector, jobDir);
    } catch (err) {
      logger.error('instagram_job_failed', { jobId: candidate.id, error: err.message });
    }
  }
}

if (require.main === module) {
  const worker = new InstagramWorkerProcess();
  worker.start();
  process.on('SIGINT', () => process.exit(0));
  process.on('SIGTERM', () => process.exit(0));
}

module.exports = {
  downloadInstagramDirect,
  InstagramWorkerProcess,
};
