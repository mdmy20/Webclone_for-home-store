'use strict';

/**
 * Shared Worker Utilities
 *
 * Provides:
 *  - downloadDirectStream: safe streaming of HTTP media to disk with SSRF checks & progress updates
 *  - updateJobStage: updates job status/progress in SQLite
 *  - isJobCancelled: checks if job cancellation was requested
 *
 * NOTE: argon2 and hashClientIp are strictly forbidden here and reserved only for security.js.
 */

const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const config = require('../config');
const { getDb } = require('../db');
const { AppError } = require('../errors');
const { validateAndNormalizeUrl } = require('../security');

function isJobCancelled(jobId) {
  const db = getDb();
  const row = db
    .prepare('SELECT cancel_requested, status FROM download_jobs WHERE id = ?')
    .get(jobId);
  if (!row) return true;
  return row.cancel_requested === 1 || row.status === 'CANCELLED';
}

function updateJobStage(jobId, status, fields = {}) {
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

/**
 * Stream a direct HTTP media source to disk with SSRF re-validation, size limit enforcement,
 * and real byte progress updates.
 */
async function downloadDirectStream(job, targetUrl, jobDir, options = {}) {
  const validated = await validateAndNormalizeUrl(targetUrl);

  updateJobStage(job.id, 'DOWNLOADING', {
    stageDetail: 'Downloading media stream...',
    progress: 0,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.jobTimeoutMs);

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
    ...(options.headers || {}),
  };

  try {
    const response = await fetch(validated.normalizedUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: controller.signal,
    });

    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) throw new AppError('MEDIA_NOT_FOUND');
      const nextUrl = new URL(loc, validated.normalizedUrl).toString();
      return await downloadDirectStream(job, nextUrl, jobDir, options);
    }

    if (!response.ok || !response.body) {
      throw new AppError('PROCESSING_FAILED', 'Unable to retrieve media stream from source.');
    }

    const totalBytes = Number(response.headers.get('content-length') || 0) || null;
    if (totalBytes && totalBytes > config.maxFileSize) {
      try { await response.body.cancel(); } catch (_) {}
      throw new AppError('FILE_TOO_LARGE');
    }

    const rawPath = path.join(jobDir, options.filename || 'raw_input.media');
    const fileStream = fs.createWriteStream(rawPath);
    const nodeStream = Readable.fromWeb(response.body);

    let downloadedBytes = 0;
    let lastUpdateAt = 0;

    for await (const chunk of nodeStream) {
      if (isJobCancelled(job.id)) {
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
        updateJobStage(job.id, 'DOWNLOADING', {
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

    updateJobStage(job.id, 'DOWNLOADING', {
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

module.exports = {
  isJobCancelled,
  updateJobStage,
  downloadDirectStream,
};
