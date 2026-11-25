'use strict';

/**
 * MDY AI Clip Studio — Secure HTTP API Handlers
 *
 * Endpoints:
 *  - GET  /api/v1/ai/providers
 *  - POST /api/v1/ai/test
 *  - POST /api/v1/ai/complete
 *  - POST /api/v1/ai/transcribe
 *  - POST /api/v1/clips/render
 *  - GET  /api/v1/clips/renders
 *  - GET  /api/v1/clips/render/:jobId
 *  - POST /api/v1/clips/render/:jobId/cancel
 *  - GET  /api/v1/clips/render/:jobId/download
 *
 * Security:
 *  - BYOK API key is read exclusively from X-AI-Api-Key header (ephemeral, never logged or stored).
 *  - Dedicated per-IP rate limiting for AI requests and FFmpeg render jobs.
 *  - File size & content-type validation on uploads.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { AppError } = require('../errors');
const { RateLimiter } = require('../security');
const {
  listPublicProviders,
  testProviderConnection,
  runStructuredCompletion,
  runAudioTranscription,
  validateClipRecommendations,
  redactSecretFromText,
} = require('./providers');
const renderEngine = require('./render-engine');

const aiRateLimiter = new RateLimiter({ maxRequests: 40, windowMs: 60_000 });
const renderRateLimiter = new RateLimiter({ maxRequests: 12, windowMs: 60_000 });

function enforceRateLimit(limiter, clientHash, label) {
  const check = limiter.check(clientHash || 'anon');
  if (!check.allowed) {
    throw new AppError('RATE_LIMITED', `Too many ${label} requests. Please retry in a moment.`);
  }
}

function readRawBuffer(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new AppError('PAYLOAD_TOO_LARGE', `Upload exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)} MB limit.`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function handleListProviders(req, res, sendJson) {
  return sendJson(res, 200, {
    ok: true,
    byokNotice: 'Bring Your Own API Key (BYOK): you connect and pay your own AI provider account directly. MDY never charges for AI usage and never stores your API keys on our servers.',
    providers: listPublicProviders(),
  });
}

async function handleAiTest(req, res, clientHash, readJsonBody, sendJson) {
  enforceRateLimit(aiRateLimiter, clientHash, 'AI');
  const apiKey = String(req.headers['x-ai-api-key'] || '').trim();
  const body = await readJsonBody(req, 32 * 1024);
  if (!apiKey) {
    throw new AppError('BAD_REQUEST', 'Missing X-AI-Api-Key header.');
  }
  try {
    const result = await testProviderConnection({
      provider: body.provider,
      apiKey,
      model: body.model,
      baseUrl: body.baseUrl,
    });
    return sendJson(res, 200, result);
  } catch (err) {
    return sendJson(res, 400, {
      ok: false,
      error: redactSecretFromText(err.message || 'Connection test failed', apiKey),
    });
  }
}

async function handleAiComplete(req, res, clientHash, readJsonBody, sendJson) {
  enforceRateLimit(aiRateLimiter, clientHash, 'AI');
  const apiKey = String(req.headers['x-ai-api-key'] || '').trim();
  const body = await readJsonBody(req, 256 * 1024);
  if (!apiKey) {
    throw new AppError('BAD_REQUEST', 'Missing X-AI-Api-Key header. Add your key in /settings/ai.');
  }
  try {
    const result = await runStructuredCompletion({
      provider: body.provider,
      apiKey,
      model: body.model,
      baseUrl: body.baseUrl,
      systemPrompt: body.systemPrompt || '',
      userPrompt: body.userPrompt || '',
      jsonMode: body.jsonMode !== false,
      temperature: body.temperature ?? 0.4,
      maxTokens: body.maxTokens ?? 2048,
    });

    // Optional server-side timestamp validation if caller sends task='clipSelection'
    if (body.task === 'clipSelection' && result.parsedJson) {
      const rawClips = Array.isArray(result.parsedJson)
        ? result.parsedJson
        : (Array.isArray(result.parsedJson.clips) ? result.parsedJson.clips : []);
      result.validatedClips = validateClipRecommendations(
        rawClips,
        body.mediaDuration,
        body.transcriptSegments
      );
    }

    return sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    return sendJson(res, 400, {
      ok: false,
      error: redactSecretFromText(err.message || 'AI completion failed', apiKey),
    });
  }
}

async function handleAiTranscribe(req, res, clientHash, sendJson) {
  enforceRateLimit(aiRateLimiter, clientHash, 'AI transcription');
  const apiKey = String(req.headers['x-ai-api-key'] || '').trim();
  const provider = String(req.headers['x-ai-provider'] || 'openai').trim();
  const model = String(req.headers['x-ai-model'] || '').trim();
  const baseUrl = String(req.headers['x-ai-base-url'] || '').trim();
  const language = String(req.headers['x-ai-language'] || '').trim();
  const mimeType = String(req.headers['content-type'] || 'audio/mp4').split(';')[0].trim();
  const filename = String(req.headers['x-file-name'] || 'audio.m4a').replace(/[^a-zA-Z0-9._-]/g, '_');

  if (!apiKey) {
    throw new AppError('BAD_REQUEST', 'Missing X-AI-Api-Key header.');
  }

  const audioBuffer = await readRawBuffer(req, 24 * 1024 * 1024);
  try {
    const result = await runAudioTranscription({
      provider,
      apiKey,
      model,
      baseUrl,
      audioBuffer,
      mimeType,
      filename,
      language,
    });
    return sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    return sendJson(res, 400, {
      ok: false,
      error: redactSecretFromText(err.message || 'Transcription failed', apiKey),
    });
  }
}

async function handleStartClipRender(req, res, clientHash, sendJson) {
  enforceRateLimit(renderRateLimiter, clientHash, 'clip render');

  // Supports raw binary video upload with JSON render options in X-Clip-Options (base64 JSON)
  const optsHeader = String(req.headers['x-clip-options'] || '').trim();
  let opts = {};
  if (optsHeader) {
    try {
      const decoded = Buffer.from(optsHeader, 'base64').toString('utf8');
      opts = JSON.parse(decoded);
    } catch (_) {
      throw new AppError('BAD_REQUEST', 'Invalid X-Clip-Options header.');
    }
  }

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.startsWith('video/') && !contentType.includes('octet-stream')) {
    throw new AppError('BAD_REQUEST', 'Expected video binary upload (MP4, MOV, or WebM).');
  }

  const videoBuffer = await readRawBuffer(req, renderEngine.MAX_UPLOAD_BYTES);
  if (!videoBuffer || videoBuffer.length < 1024) {
    throw new AppError('BAD_REQUEST', 'Uploaded video file is empty or too small.');
  }

  fs.mkdirSync(renderEngine.RENDER_DIR, { recursive: true });
  const ext = contentType.includes('webm') ? '.webm' : contentType.includes('quicktime') ? '.mov' : '.mp4';
  const tempInputPath = path.join(renderEngine.RENDER_DIR, `in_${crypto.randomBytes(6).toString('hex')}${ext}`);
  fs.writeFileSync(tempInputPath, videoBuffer);

  const job = renderEngine.createRenderJob({
    clientHash,
    inputPath: tempInputPath,
    deleteInputAfter: true,
    opts,
  });

  return sendJson(res, 202, { ok: true, job });
}

function handleGetClipRender(req, res, jobId, sendJson) {
  const job = renderEngine.getRenderJob(jobId);
  if (!job) throw new AppError('NOT_FOUND', 'Render job not found.');
  return sendJson(res, 200, { ok: true, job: renderEngine.serializeJob(job) });
}

function handleCancelClipRender(req, res, jobId, sendJson) {
  const job = renderEngine.cancelRenderJob(jobId);
  if (!job) throw new AppError('NOT_FOUND', 'Render job not found.');
  return sendJson(res, 200, { ok: true, job });
}

function handleListClipRenders(req, res, clientHash, sendJson) {
  renderEngine.cleanupExpiredRenderJobs();
  return sendJson(res, 200, { ok: true, jobs: renderEngine.listRenderJobs(clientHash) });
}

function handleDownloadClipRender(req, res, jobId) {
  const job = renderEngine.getRenderJob(jobId);
  if (!job || job.status !== 'READY' || !job.outputPath || !fs.existsSync(job.outputPath)) {
    throw new AppError('NOT_FOUND', 'Rendered clip file is not ready or has expired.');
  }
  const stat = fs.statSync(job.outputPath);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Content-Length', stat.size);
  res.setHeader('Content-Disposition', `attachment; filename="${job.outputFilename}"`);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(job.outputPath);
  stream.pipe(res);
}

module.exports = {
  handleListProviders,
  handleAiTest,
  handleAiComplete,
  handleAiTranscribe,
  handleStartClipRender,
  handleGetClipRender,
  handleCancelClipRender,
  handleListClipRenders,
  handleDownloadClipRender,
};
