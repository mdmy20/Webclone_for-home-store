'use strict';

/**
 * Media Studio Job Manager
 * Persistent queue and status tracking using SQLite media_studio_jobs.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { getDb } = require('../db');
const { AppError } = require('../errors');
const engine = require('./engine');
const logger = require('../logger');

const JOB_TTL_MS = 24 * 3600 * 1000; // 24 hours

function createJob({ category, tool, clientHash, inputFilename, inputPath, inputSize, inputMime, options = {} }) {
  const db = getDb();
  const id = `job_${category.slice(0, 3)}_${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();
  const expiresAt = now + JOB_TTL_MS;

  const stmt = db.prepare(`
    INSERT INTO media_studio_jobs (
      id, category, tool, client_hash, status, progress, stage_detail,
      input_filename, input_path, input_size, input_mime, options_json,
      created_at, updated_at, expires_at
    ) VALUES (
      ?, ?, ?, ?, 'queued', 0, 'Job queued',
      ?, ?, ?, ?, ?,
      ?, ?, ?
    )
  `);

  stmt.run(
    id,
    category,
    tool,
    clientHash,
    inputFilename,
    inputPath,
    inputSize || 0,
    inputMime || 'application/octet-stream',
    JSON.stringify(options),
    now,
    now,
    expiresAt
  );

  return getJob(id);
}

function getJob(jobId) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM media_studio_jobs WHERE id = ?').get(jobId);
  if (!row) return null;

  return {
    id: row.id,
    category: row.category,
    tool: row.tool,
    clientHash: row.client_hash,
    status: row.status,
    progress: row.progress,
    stageDetail: row.stage_detail,
    inputFilename: row.input_filename,
    inputPath: row.input_path,
    inputSize: row.input_size,
    inputMime: row.input_mime,
    options: row.options_json ? JSON.parse(row.options_json) : {},
    outputFilename: row.output_filename,
    outputPath: row.output_path,
    outputSize: row.output_size,
    outputMime: row.output_mime,
    outputMetadata: row.output_metadata_json ? JSON.parse(row.output_metadata_json) : null,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at,
    expiresAt: row.expires_at,
  };
}

function updateJobProgress(jobId, progress, stageDetail = null) {
  const db = getDb();
  const now = Date.now();
  db.prepare(`
    UPDATE media_studio_jobs
    SET status = 'processing', progress = ?, stage_detail = COALESCE(?, stage_detail), updated_at = ?
    WHERE id = ? AND status IN ('queued', 'processing')
  `).run(Math.min(100, Math.max(0, progress)), stageDetail, now, jobId);
}

function completeJob(jobId, output) {
  const db = getDb();
  const now = Date.now();
  db.prepare(`
    UPDATE media_studio_jobs
    SET status = 'completed', progress = 100, stage_detail = 'Processing complete',
        output_filename = ?, output_path = ?, output_size = ?, output_mime = ?,
        output_metadata_json = ?, updated_at = ?, finished_at = ?
    WHERE id = ?
  `).run(
    output.filename || path.basename(output.outputPath),
    output.outputPath,
    output.size || (fs.existsSync(output.outputPath) ? fs.statSync(output.outputPath).size : 0),
    output.mime || 'application/octet-stream',
    JSON.stringify(output),
    now,
    now,
    jobId
  );
}

function failJob(jobId, errorMsg) {
  const db = getDb();
  const now = Date.now();
  db.prepare(`
    UPDATE media_studio_jobs
    SET status = 'failed', stage_detail = 'Processing failed', error_message = ?, updated_at = ?, finished_at = ?
    WHERE id = ?
  `).run(errorMsg || 'An unknown error occurred.', now, now, jobId);
}

function cancelJob(jobId) {
  const db = getDb();
  const now = Date.now();
  db.prepare(`
    UPDATE media_studio_jobs
    SET status = 'cancelled', stage_detail = 'Job cancelled by user', updated_at = ?, finished_at = ?
    WHERE id = ? AND status IN ('queued', 'processing')
  `).run(now, now, jobId);
}

function listClientJobs(clientHash, limit = 25) {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM media_studio_jobs
    WHERE client_hash = ?
    ORDER BY created_at DESC
    LIMIT ?
  `).all(clientHash, limit);

  return rows.map(row => ({
    id: row.id,
    category: row.category,
    tool: row.tool,
    status: row.status,
    progress: row.progress,
    stageDetail: row.stage_detail,
    inputFilename: row.input_filename,
    outputFilename: row.output_filename,
    outputSize: row.output_size,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  }));
}

/**
 * Executes a job asynchronously using the appropriate engine function.
 */
async function processJobAsync(jobId) {
  const job = getJob(jobId);
  if (!job) return;

  try {
    updateJobProgress(jobId, 5, 'Initializing processing engine');

    const ext = path.extname(job.inputFilename || '').toLowerCase();
    const outExt = job.options.format ? `.${job.options.format.replace(/^\./, '')}` : ext || '.mp4';
    const outputFilename = `out_${job.tool}_${Date.now()}${outExt}`;
    const outputPath = path.join(engine.PROCESSED_DIR, outputFilename);

    let result = null;

    switch (job.tool) {
      // VIDEO
      case 'video_compress':
        result = await engine.videoCompress({
          inputPath: job.inputPath,
          outputPath,
          preset: job.options.preset,
          resolution: job.options.resolution,
          codec: job.options.codec,
          bitrate: job.options.bitrate,
          fps: job.options.fps,
          onProgress: p => updateJobProgress(jobId, 10 + Math.round(p * 0.85), 'Compressing video stream'),
        });
        break;

      case 'video_convert':
        result = await engine.videoConvert({
          inputPath: job.inputPath,
          outputPath,
          format: job.options.format || 'mp4',
          vcodec: job.options.vcodec,
          acodec: job.options.acodec,
          resolution: job.options.resolution,
          fps: job.options.fps,
          quality: job.options.quality,
          onProgress: p => updateJobProgress(jobId, 10 + Math.round(p * 0.85), 'Transcoding video'),
        });
        break;

      case 'video_trim':
        result = await engine.videoTrim({
          inputPath: job.inputPath,
          outputPath,
          startTime: job.options.startTime || 0,
          endTime: job.options.endTime,
          onProgress: p => updateJobProgress(jobId, 20 + Math.round(p * 0.7), 'Trimming video segment'),
        });
        break;

      case 'video_crop':
        result = await engine.videoCrop({
          inputPath: job.inputPath,
          outputPath,
          cropX: job.options.x,
          cropY: job.options.y,
          cropWidth: job.options.width,
          cropHeight: job.options.height,
        });
        break;

      case 'video_rotate':
        result = await engine.videoRotate({
          inputPath: job.inputPath,
          outputPath,
          rotation: Number(job.options.rotation) || 90,
          flipH: Boolean(job.options.flipH),
          flipV: Boolean(job.options.flipV),
        });
        break;

      case 'video_speed':
        result = await engine.videoSpeed({
          inputPath: job.inputPath,
          outputPath,
          speed: Number(job.options.speed) || 1.0,
        });
        break;

      case 'video_mute':
        result = await engine.videoMute({
          inputPath: job.inputPath,
          outputPath,
        });
        break;

      case 'video_thumbnail':
        result = await engine.videoExtractThumbnail({
          inputPath: job.inputPath,
          outputPath: path.join(engine.PROCESSED_DIR, `thumb_${Date.now()}.jpg`),
          timestamp: job.options.timestamp || '00:00:01',
        });
        break;

      case 'video_to_gif':
        result = await engine.videoToGif({
          inputPath: job.inputPath,
          outputPath: path.join(engine.PROCESSED_DIR, `gif_${Date.now()}.gif`),
          startTime: job.options.startTime || 0,
          duration: job.options.duration || 5,
          fps: job.options.fps || 15,
          width: job.options.width || 480,
        });
        break;

      // AUDIO
      case 'audio_convert':
        result = await engine.audioConvert({
          inputPath: job.inputPath,
          outputPath,
          format: job.options.format || 'mp3',
          bitrate: job.options.bitrate || '192k',
        });
        break;

      case 'audio_compress':
        result = await engine.audioCompress({
          inputPath: job.inputPath,
          outputPath,
          bitrate: job.options.bitrate || '128k',
        });
        break;

      case 'audio_trim':
        result = await engine.audioTrim({
          inputPath: job.inputPath,
          outputPath,
          startTime: job.options.startTime || 0,
          endTime: job.options.endTime,
        });
        break;

      case 'audio_extract':
        result = await engine.audioExtractFromVideo({
          inputPath: job.inputPath,
          outputPath: path.join(engine.PROCESSED_DIR, `audio_${Date.now()}.${job.options.format || 'mp3'}`),
          format: job.options.format || 'mp3',
          bitrate: job.options.bitrate || '256k',
        });
        break;

      case 'audio_volume':
        result = await engine.audioVolume({
          inputPath: job.inputPath,
          outputPath,
          volume: job.options.volume || 1.0,
        });
        break;

      // IMAGE
      case 'image_compress':
        result = await engine.imageCompress({
          inputPath: job.inputPath,
          outputPath,
          quality: Number(job.options.quality) || 80,
          format: job.options.format,
        });
        break;

      case 'image_resize':
        result = await engine.imageResize({
          inputPath: job.inputPath,
          outputPath,
          width: Number(job.options.width) || 800,
          height: Number(job.options.height) || 600,
          fit: job.options.fit || 'contain',
        });
        break;

      case 'image_exif_remove':
        result = await engine.imageExifRemover({
          inputPath: job.inputPath,
          outputPath,
        });
        break;

      case 'image_to_pdf':
        result = await engine.imageToPdf({
          inputPaths: [job.inputPath],
          outputPath: path.join(engine.PROCESSED_DIR, `doc_${Date.now()}.pdf`),
        });
        break;

      // FILE
      case 'hash_generate':
        result = await engine.calculateHashes(job.inputPath);
        break;

      default:
        throw new AppError('INVALID_TOOL', `Unsupported processing tool: ${job.tool}`);
    }

    completeJob(jobId, {
      outputPath: result.outputPath || outputPath,
      filename: path.basename(result.outputPath || outputPath),
      size: result.compressedSize || result.size || (fs.existsSync(outputPath) ? fs.statSync(outputPath).size : 0),
      mime: result.mime || 'application/octet-stream',
      ...result,
    });
  } catch (err) {
    logger.error('job_processing_error', { jobId, error: err.message });
    failJob(jobId, err.message);
  }
}

module.exports = {
  createJob,
  getJob,
  updateJobProgress,
  completeJob,
  failJob,
  cancelJob,
  listClientJobs,
  processJobAsync,
};
