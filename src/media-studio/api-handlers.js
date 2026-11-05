'use strict';

/**
 * Media Studio API Request Handlers for HTTP Server.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const engine = require('./engine');
const jobs = require('./jobs');
const workspace = require('./workspace');
const { AppError } = require('../errors');
const logger = require('../logger');

function streamFileWithRanges(filePath, mimeType, req, res, asDownload = false, downloadFilename = null) {
  if (!fs.existsSync(filePath)) {
    throw new AppError('NOT_FOUND', 'Requested file does not exist on server.');
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (asDownload) {
    const fn = downloadFilename || path.basename(filePath);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(fn)}"`);
  }

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (start >= fileSize || end >= fileSize) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }
    const chunksize = end - start + 1;
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(chunksize));
    res.setHeader('Content-Type', mimeType || 'application/octet-stream');

    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(filePath, { start, end });
    return stream.pipe(res);
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', String(fileSize));
  res.setHeader('Content-Type', mimeType || 'application/octet-stream');

  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(filePath);
  return stream.pipe(res);
}

async function handleStudioUpload(req, res, clientHash) {
  let originalFilename = 'file.bin';
  if (req.headers['x-filename']) {
    try {
      originalFilename = decodeURIComponent(req.headers['x-filename']);
    } catch (_) {
      originalFilename = req.headers['x-filename'];
    }
  }

  const ext = path.extname(originalFilename).toLowerCase() || '.bin';
  const fileId = `up_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const saveFilename = `${fileId}${ext}`;
  const targetPath = path.join(engine.TEMP_UPLOADS, saveFilename);

  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(targetPath);
    req.pipe(out);
    out.on('finish', resolve);
    out.on('error', reject);
    req.on('error', reject);
  });

  const stat = fs.statSync(targetPath);
  if (stat.size <= 0) {
    fs.unlinkSync(targetPath);
    throw new AppError('BAD_REQUEST', 'Uploaded file is empty.');
  }

  const typeInfo = engine.detectFileType(targetPath);
  let metadata = null;

  if (typeInfo.mime.startsWith('video/') || typeInfo.mime.startsWith('audio/')) {
    try {
      metadata = await engine.probeMediaFile(targetPath);
    } catch (e) {
      metadata = { note: 'Deep probe unavailable', size: stat.size };
    }
  }

  let category = 'file_tools';
  if (typeInfo.mime.startsWith('video/')) category = 'video';
  else if (typeInfo.mime.startsWith('audio/')) category = 'audio';
  else if (typeInfo.mime.startsWith('image/')) category = 'image';
  else if (typeInfo.mime === 'application/pdf') category = 'pdf';

  const wsFile = workspace.addWorkspaceFile({
    clientHash,
    filename: originalFilename,
    category,
    sourceOrigin: 'upload',
    filePath: targetPath,
    fileSize: stat.size,
    mimeType: typeInfo.mime,
    metadata,
  });

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      ok: true,
      file: {
        id: wsFile.id,
        filename: originalFilename,
        size: stat.size,
        mime: typeInfo.mime,
        category,
        metadata,
        previewUrl: `/api/studio/file/${wsFile.id}`,
      },
    })
  );
}

async function handleStudioProcess(req, res, clientHash, readJsonBody) {
  const body = await readJsonBody(req);
  const { category, tool, fileId, options = {} } = body;

  if (!category || !tool) {
    throw new AppError('BAD_REQUEST', 'category and tool are required.');
  }

  let inputPath = null;
  let inputFilename = 'input.bin';
  let inputSize = 0;
  let inputMime = 'application/octet-stream';

  if (fileId) {
    const wsFile = workspace.getWorkspaceFile(fileId, clientHash);
    if (!wsFile || !wsFile.exists) {
      throw new AppError('NOT_FOUND', 'Specified input file was not found in workspace.');
    }
    inputPath = wsFile.filePath;
    inputFilename = wsFile.filename;
    inputSize = wsFile.fileSize;
    inputMime = wsFile.mimeType;
  } else if (body.inputPath && fs.existsSync(body.inputPath)) {
    inputPath = body.inputPath;
    inputFilename = path.basename(inputPath);
    inputSize = fs.statSync(inputPath).size;
  } else {
    throw new AppError('BAD_REQUEST', 'fileId or valid inputPath is required.');
  }

  const job = jobs.createJob({
    category,
    tool,
    clientHash,
    inputFilename,
    inputPath,
    inputSize,
    inputMime,
    options,
  });

  // Start processing in background (async without blocking HTTP response)
  jobs.processJobAsync(job.id).then(() => {
    // Register output into workspace on completion
    const finishedJob = jobs.getJob(job.id);
    if (finishedJob && finishedJob.status === 'completed' && finishedJob.outputPath) {
      workspace.addWorkspaceFile({
        clientHash,
        filename: finishedJob.outputFilename,
        category,
        sourceOrigin: 'processed',
        sourceJobId: job.id,
        filePath: finishedJob.outputPath,
        fileSize: finishedJob.outputSize,
        mimeType: finishedJob.outputMime,
        metadata: finishedJob.outputMetadata,
      });
    }
  }).catch(err => {
    logger.error('async_job_error', { jobId: job.id, err: err.message });
  });

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      ok: true,
      jobId: job.id,
      status: job.status,
      progress: job.progress,
      stageDetail: job.stageDetail,
    })
  );
}

function handleStudioJobStatus(req, res, jobId) {
  const job = jobs.getJob(jobId);
  if (!job) {
    throw new AppError('NOT_FOUND', 'Job not found.');
  }

  const respData = {
    ...job,
    downloadUrl: job.status === 'completed' ? `/api/studio/download/${job.id}` : null,
  };

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ ok: true, job: respData }));
}

function handleStudioDownload(req, res, jobId) {
  const job = jobs.getJob(jobId);
  if (!job || !job.outputPath || !fs.existsSync(job.outputPath)) {
    throw new AppError('NOT_FOUND', 'Processed output file not found or has expired.');
  }
  return streamFileWithRanges(job.outputPath, job.outputMime, req, res, true, job.outputFilename);
}

function handleStudioFileStream(req, res, fileId, clientHash) {
  const file = workspace.getWorkspaceFile(fileId, clientHash);
  if (!file || !file.exists) {
    throw new AppError('NOT_FOUND', 'Workspace file not found or has expired.');
  }
  return streamFileWithRanges(file.filePath, file.mimeType, req, res, false, file.filename);
}

function handleStudioCancel(req, res, jobId) {
  jobs.cancelJob(jobId);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ ok: true, cancelled: true }));
}

function handleStudioWorkspaceList(req, res, clientHash) {
  const files = workspace.listWorkspaceFiles(clientHash, 100);
  const recentJobs = jobs.listClientJobs(clientHash, 25);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ ok: true, files, recentJobs }));
}

async function handleStudioWorkspaceAdd(req, res, clientHash, readJsonBody) {
  const body = await readJsonBody(req);
  const { filename, category, sourceOrigin, filePath, fileSize, mimeType, metadata } = body;

  if (!filePath || !fs.existsSync(filePath)) {
    throw new AppError('NOT_FOUND', 'File not found on server to add to workspace.');
  }

  const file = workspace.addWorkspaceFile({
    clientHash,
    filename: filename || path.basename(filePath),
    category: category || 'media',
    sourceOrigin: sourceOrigin || 'download',
    filePath,
    fileSize,
    mimeType,
    metadata,
  });

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ ok: true, file }));
}

function handleStudioWorkspaceDelete(req, res, fileId, clientHash) {
  const deleted = workspace.deleteWorkspaceFile(fileId, clientHash);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ ok: true, deleted }));
}

function handleStudioWorkspaceClear(req, res, clientHash) {
  const result = workspace.clearWorkspace(clientHash);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ ok: true, ...result }));
}

module.exports = {
  handleStudioUpload,
  handleStudioProcess,
  handleStudioJobStatus,
  handleStudioDownload,
  handleStudioFileStream,
  handleStudioCancel,
  handleStudioWorkspaceList,
  handleStudioWorkspaceAdd,
  handleStudioWorkspaceDelete,
  handleStudioWorkspaceClear,
};
