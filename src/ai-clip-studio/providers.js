'use strict';

/**
 * MDY AI Clip Studio — Modular BYOK AI Provider Adapter Layer
 *
 * Supports:
 *  - Google Gemini (native generateContent + audio transcription)
 *  - OpenAI (Chat Completions + Whisper verbose_json word-level timestamps)
 *  - Anthropic Claude (Messages API)
 *  - DeepSeek (OpenAI-compatible Chat Completions)
 *  - Custom OpenAI-compatible endpoints (strict HTTPS + SSRF protection)
 *
 * Security invariants:
 *  - Never hardcodes, persists, or logs user API keys.
 *  - Redacts secret tokens from all error messages.
 *  - Enforces SSRF validation (hostname + DNS IP check) on every custom endpoint.
 */

const dns = require('node:dns').promises;
const net = require('node:net');
const { isBlockedHostname, isBlockedIp } = require('../security');

const PROVIDER_CATALOG = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    capabilities: {
      text: true,
      json: true,
      audioTranscription: true,
      videoUnderstanding: true,
      wordTimestamps: false,
    },
    docsNote: 'Supports native audio/video analysis and structured JSON output.',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'whisper-1'],
    capabilities: {
      text: true,
      json: true,
      audioTranscription: true,
      videoUnderstanding: false,
      wordTimestamps: true,
    },
    docsNote: 'Supports structured JSON chat models and Whisper word-level timestamps.',
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-20250514',
    models: ['claude-sonnet-4-20250514', 'claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'],
    capabilities: {
      text: true,
      json: true,
      audioTranscription: false,
      videoUnderstanding: false,
      wordTimestamps: false,
    },
    docsNote: 'Excels at hook copywriting, narrative pacing, and highlight rationale.',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    capabilities: {
      text: true,
      json: true,
      audioTranscription: false,
      videoUnderstanding: false,
      wordTimestamps: false,
    },
    docsNote: 'Fast, cost-efficient reasoning for transcript analysis and clip selection.',
  },
  custom: {
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    baseUrl: '',
    defaultModel: 'gpt-4o-mini',
    models: [],
    capabilities: {
      text: true,
      json: true,
      audioTranscription: true,
      videoUnderstanding: false,
      wordTimestamps: true,
    },
    docsNote: 'Connect any HTTPS OpenAI-compatible endpoint (OpenRouter, Groq, Together, vLLM).',
  },
};

function maskApiKey(key) {
  const s = String(key || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function redactSecretFromText(text, apiKey) {
  let out = String(text || '');
  if (apiKey && apiKey.length >= 6) {
    out = out.split(apiKey).join('[REDACTED_KEY]');
  }
  out = out.replace(/sk-[A-Za-z0-9_-]{10,}/g, '[REDACTED_KEY]');
  out = out.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]{10,}/gi, 'Bearer [REDACTED_KEY]');
  return out;
}

async function validateCustomEndpointUrl(rawUrl, options = {}) {
  const skipDns = Boolean(options.skipDns);
  const str = String(rawUrl || '').trim();
  if (!str || str.length > 512) {
    throw new Error('Custom API base URL is required and must be under 512 characters.');
  }
  let parsed;
  try {
    parsed = new URL(str);
  } catch (_) {
    throw new Error('Custom API base URL is not a valid URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Custom API endpoints must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in custom API URLs are not allowed.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || isBlockedHostname(host)) {
    throw new Error('Connections to localhost or internal hostnames are blocked (SSRF protection).');
  }
  if (net.isIP(host)) {
    if (isBlockedIp(host, false)) {
      throw new Error('Connections to private, loopback, or metadata IP addresses are blocked (SSRF protection).');
    }
    return parsed.toString().replace(/\/+$/, '');
  }
  if (!skipDns) {
    let resolved = [];
    try {
      resolved = await dns.lookup(host, { all: true });
    } catch (_) {
      throw new Error('Could not resolve custom API hostname.');
    }
    if (!resolved.length) {
      throw new Error('Could not resolve custom API hostname.');
    }
    for (const rec of resolved) {
      if (isBlockedIp(rec.address, false)) {
        throw new Error('Custom API hostname resolved to a blocked private/internal IP address.');
      }
    }
  }
  return parsed.toString().replace(/\/+$/, '');
}

function getProviderMeta(providerId) {
  const key = String(providerId || '').toLowerCase().trim();
  return PROVIDER_CATALOG[key] || null;
}

function listPublicProviders() {
  return Object.values(PROVIDER_CATALOG).map((p) => ({
    id: p.id,
    name: p.name,
    defaultModel: p.defaultModel,
    models: p.models.slice(),
    capabilities: { ...p.capabilities },
    docsNote: p.docsNote,
  }));
}

async function resolveEndpointBase(providerId, customBaseUrl) {
  const meta = getProviderMeta(providerId);
  if (!meta) throw new Error(`Unsupported AI provider: ${providerId}`);
  if (meta.id === 'custom') {
    return await validateCustomEndpointUrl(customBaseUrl);
  }
  return meta.baseUrl;
}

function tryExtractJson(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {}
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch (_) {}
  }
  const objStart = raw.indexOf('{');
  const objEnd = raw.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    try {
      return JSON.parse(raw.slice(objStart, objEnd + 1));
    } catch (_) {}
  }
  const arrStart = raw.indexOf('[');
  const arrEnd = raw.lastIndexOf(']');
  if (arrStart >= 0 && arrEnd > arrStart) {
    try {
      return JSON.parse(raw.slice(arrStart, arrEnd + 1));
    } catch (_) {}
  }
  return null;
}

async function fetchWithTimeout(url, init, timeoutMs = 35000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function runStructuredCompletion({
  provider,
  apiKey,
  model,
  baseUrl,
  systemPrompt = '',
  userPrompt = '',
  jsonMode = true,
  temperature = 0.4,
  maxTokens = 2048,
}) {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('API key is required. Configure your BYOK key in /settings/ai.');
  const meta = getProviderMeta(provider);
  if (!meta) throw new Error(`Unsupported AI provider: ${provider}`);

  const resolvedBase = await resolveEndpointBase(meta.id, baseUrl);
  const targetModel = String(model || meta.defaultModel || '').trim();
  if (!targetModel) throw new Error('Model name is required.');

  const startedAt = Date.now();

  if (meta.id === 'gemini') {
    const endpoint = `${resolvedBase}/models/${encodeURIComponent(targetModel)}:generateContent`;
    const body = {
      contents: [{ role: 'user', parts: [{ text: String(userPrompt || '') }] }],
      generationConfig: {
        temperature: Number(temperature) || 0.4,
        maxOutputTokens: Math.min(8192, Math.max(128, Number(maxTokens) || 2048)),
      },
    };
    if (systemPrompt) {
      body.systemInstruction = { parts: [{ text: String(systemPrompt) }] };
    }
    if (jsonMode) {
      body.generationConfig.responseMimeType = 'application/json';
    }
    const resp = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key,
      },
      body: JSON.stringify(body),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = data?.error?.message || `Gemini API returned HTTP ${resp.status}`;
      throw new Error(redactSecretFromText(msg, key));
    }
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    const usage = data?.usageMetadata
      ? {
          promptTokens: data.usageMetadata.promptTokenCount || 0,
          completionTokens: data.usageMetadata.candidatesTokenCount || 0,
          totalTokens: data.usageMetadata.totalTokenCount || 0,
        }
      : null;
    return {
      provider: meta.id,
      model: targetModel,
      text,
      parsedJson: jsonMode ? tryExtractJson(text) : null,
      usage,
      latencyMs: Date.now() - startedAt,
    };
  }

  if (meta.id === 'anthropic') {
    const endpoint = `${resolvedBase}/messages`;
    const body = {
      model: targetModel,
      max_tokens: Math.min(8192, Math.max(128, Number(maxTokens) || 2048)),
      temperature: Number(temperature) || 0.4,
      messages: [{ role: 'user', content: String(userPrompt || '') }],
    };
    if (systemPrompt) body.system = String(systemPrompt);

    const resp = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg = data?.error?.message || `Anthropic API returned HTTP ${resp.status}`;
      throw new Error(redactSecretFromText(msg, key));
    }
    const text = (data?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
    const usage = data?.usage
      ? {
          promptTokens: data.usage.input_tokens || 0,
          completionTokens: data.usage.output_tokens || 0,
          totalTokens: (data.usage.input_tokens || 0) + (data.usage.output_tokens || 0),
        }
      : null;
    return {
      provider: meta.id,
      model: targetModel,
      text,
      parsedJson: jsonMode ? tryExtractJson(text) : null,
      usage,
      latencyMs: Date.now() - startedAt,
    };
  }

  // OpenAI, DeepSeek, Custom OpenAI-compatible
  const endpoint = `${resolvedBase}/chat/completions`;
  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: String(systemPrompt) });
  messages.push({ role: 'user', content: String(userPrompt || '') });

  const body = {
    model: targetModel,
    messages,
    temperature: Number(temperature) || 0.4,
    max_tokens: Math.min(8192, Math.max(128, Number(maxTokens) || 2048)),
  };
  if (jsonMode && meta.id !== 'custom') {
    body.response_format = { type: 'json_object' };
  }

  const resp = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = data?.error?.message || `${meta.name} API returned HTTP ${resp.status}`;
    throw new Error(redactSecretFromText(msg, key));
  }
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  const usage = data?.usage
    ? {
        promptTokens: data.usage.prompt_tokens || 0,
        completionTokens: data.usage.completion_tokens || 0,
        totalTokens: data.usage.total_tokens || 0,
      }
    : null;
  return {
    provider: meta.id,
    model: targetModel,
    text,
    parsedJson: jsonMode ? tryExtractJson(text) : null,
    usage,
    latencyMs: Date.now() - startedAt,
  };
}

async function testProviderConnection({ provider, apiKey, model, baseUrl }) {
  const result = await runStructuredCompletion({
    provider,
    apiKey,
    model,
    baseUrl,
    systemPrompt: 'Respond with JSON {"status":"ok"} only.',
    userPrompt: 'Connection check.',
    jsonMode: true,
    temperature: 0,
    maxTokens: 32,
  });
  return {
    ok: true,
    provider: result.provider,
    model: result.model,
    latencyMs: result.latencyMs,
    usage: result.usage,
    message: `Connected to ${getProviderMeta(result.provider)?.name || result.provider} (${result.model}) in ${result.latencyMs}ms.`,
  };
}

async function runAudioTranscription({
  provider,
  apiKey,
  model,
  baseUrl,
  audioBuffer,
  mimeType = 'audio/mp4',
  filename = 'audio.m4a',
  language = '',
}) {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('API key is required for transcription.');
  const meta = getProviderMeta(provider);
  if (!meta) throw new Error(`Unsupported transcription provider: ${provider}`);
  if (!meta.capabilities.audioTranscription) {
    throw new Error(`${meta.name} does not support direct audio transcription. Choose OpenAI Whisper, Gemini, or a Custom Whisper-compatible endpoint.`);
  }
  if (!audioBuffer || audioBuffer.length === 0) {
    throw new Error('Audio payload is empty.');
  }
  if (audioBuffer.length > 24 * 1024 * 1024) {
    throw new Error('Audio payload exceeds 24 MB transcription limit.');
  }

  const resolvedBase = await resolveEndpointBase(meta.id, baseUrl);

  if (meta.id === 'gemini') {
    const targetModel = String(model || 'gemini-2.5-flash').trim();
    const endpoint = `${resolvedBase}/models/${encodeURIComponent(targetModel)}:generateContent`;
    const prompt = [
      'Transcribe this audio accurately with punctuation and speaker turns.',
      language ? `Language hint: ${language}.` : '',
      'Return strictly valid JSON: {"language":"en","text":"full transcript","segments":[{"start":0.0,"end":4.2,"speaker":"Speaker 1","text":"..."}]}',
      'Use realistic timestamps in seconds starting from 0. Never invent dialogue not heard in the audio.',
    ].filter(Boolean).join(' ');

    const resp = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: Buffer.from(audioBuffer).toString('base64') } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    }, 60000);

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(redactSecretFromText(data?.error?.message || `Gemini transcription failed (${resp.status})`, key));
    }
    const rawText = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    const parsed = tryExtractJson(rawText) || {};
    const segments = Array.isArray(parsed.segments) ? parsed.segments : [];
    return {
      provider: 'gemini',
      model: targetModel,
      language: parsed.language || language || 'auto',
      text: parsed.text || segments.map((s) => s.text).join(' ').trim(),
      segments: segments.map((s, idx) => ({
        id: `seg_${idx + 1}`,
        start: Math.max(0, Number(s.start) || 0),
        end: Math.max(0.2, Number(s.end) || (Number(s.start) || 0) + 2),
        speaker: String(s.speaker || 'Speaker 1'),
        text: String(s.text || '').trim(),
        words: [],
      })),
    };
  }

  // OpenAI Whisper / Custom Whisper-compatible multipart/form-data
  const targetModel = String(model || 'whisper-1').trim();
  const endpoint = `${resolvedBase}/audio/transcriptions`;
  const form = new FormData();
  form.append('file', new Blob([audioBuffer], { type: mimeType }), filename);
  form.append('model', targetModel);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');
  form.append('timestamp_granularities[]', 'word');
  if (language) form.append('language', language);

  const resp = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  }, 60000);

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(redactSecretFromText(data?.error?.message || `Transcription API returned HTTP ${resp.status}`, key));
  }

  const allWords = Array.isArray(data.words)
    ? data.words.map((w) => ({
        word: String(w.word || '').trim(),
        start: Math.max(0, Number(w.start) || 0),
        end: Math.max(0, Number(w.end) || 0),
      }))
    : [];

  const rawSegments = Array.isArray(data.segments) ? data.segments : [];
  const segments = rawSegments.map((s, idx) => {
    const segStart = Math.max(0, Number(s.start) || 0);
    const segEnd = Math.max(segStart + 0.1, Number(s.end) || segStart + 2);
    const segWords = allWords.filter((w) => w.start >= segStart - 0.08 && w.end <= segEnd + 0.08);
    return {
      id: `seg_${idx + 1}`,
      start: segStart,
      end: segEnd,
      speaker: 'Speaker 1',
      text: String(s.text || '').trim(),
      words: segWords,
    };
  });

  return {
    provider: meta.id,
    model: targetModel,
    language: data.language || language || 'auto',
    text: String(data.text || segments.map((s) => s.text).join(' ')).trim(),
    segments,
    words: allWords,
  };
}

/**
 * Validates and snaps AI-recommended clip timestamps strictly against real media duration
 * and transcript sentence boundaries (never invents timestamps, never cuts mid-sentence).
 */
function validateClipRecommendations(rawClips, mediaDuration, transcriptSegments = []) {
  const maxDur = Math.max(1, Number(mediaDuration) || 60);
  const segs = Array.isArray(transcriptSegments)
    ? transcriptSegments
        .filter((s) => s && Number.isFinite(Number(s.start)) && Number.isFinite(Number(s.end)))
        .map((s) => ({
          start: Math.max(0, Math.min(maxDur, Number(s.start))),
          end: Math.max(0, Math.min(maxDur, Number(s.end))),
          text: String(s.text || '').trim(),
          speaker: s.speaker || 'Speaker 1',
        }))
        .sort((a, b) => a.start - b.start)
    : [];

  const list = Array.isArray(rawClips) ? rawClips : [];
  const validated = [];

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    let start = Number(item.startTime ?? item.start ?? item.start_time);
    let end = Number(item.endTime ?? item.end ?? item.end_time);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

    // Reject wildly invented timestamps outside source media bounds
    if (start < -2 || start >= maxDur || end <= 0) continue;

    start = Math.max(0, Math.min(maxDur - 1, start));
    end = Math.max(start + 1, Math.min(maxDur, end));

    // Snap boundaries to nearest complete transcript segment so sentences are not cut in half
    if (segs.length > 0) {
      const covering = segs.filter((s) => s.end > start + 0.15 && s.start < end - 0.15);
      if (covering.length > 0) {
        start = Math.max(0, covering[0].start);
        end = Math.min(maxDur, covering[covering.length - 1].end);
      }
    }

    const duration = Number((end - start).toFixed(2));
    if (duration < 2.0) continue;

    // Derive verified transcript strictly from the segments inside [start, end]
    const matchedTranscript = segs.length > 0
      ? segs.filter((s) => s.end > start + 0.1 && s.start < end - 0.1).map((s) => s.text).join(' ').trim()
      : String(item.transcript || '').trim();

    validated.push({
      clipId: String(item.clipId || `clip_${Date.now().toString(36)}_${i + 1}`),
      startTime: Number(start.toFixed(2)),
      endTime: Number(end.toFixed(2)),
      duration,
      transcript: matchedTranscript || String(item.transcript || '').trim(),
      suggestedHook: String(item.suggestedHook || item.hook || '').trim(),
      title: String(item.title || `Highlight Clip ${i + 1}`).trim(),
      description: String(item.description || '').trim(),
      rationale: String(item.rationale || item.selectionRationale || 'High semantic & narrative engagement.').trim(),
      confidenceScore: Math.max(1, Math.min(100, Math.round(Number(item.confidenceScore ?? item.score ?? 80)))),
    });
  }

  return validated.sort((a, b) => b.confidenceScore - a.confidenceScore);
}

module.exports = {
  PROVIDER_CATALOG,
  maskApiKey,
  redactSecretFromText,
  validateCustomEndpointUrl,
  getProviderMeta,
  listPublicProviders,
  tryExtractJson,
  runStructuredCompletion,
  testProviderConnection,
  runAudioTranscription,
  validateClipRecommendations,
};
