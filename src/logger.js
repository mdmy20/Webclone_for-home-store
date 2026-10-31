'use strict';

/**
 * Structured JSON logger.
 * Never log credentials, tokens, or full media URLs. Use `redactUrl` for URLs.
 */

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] || LEVELS.info;

const SENSITIVE_KEYS = /token|secret|password|authorization|cookie|api[_-]?key/i;

function sanitize(value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return value;
  if (typeof value === 'string') return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  if (Array.isArray(value)) return value.slice(0, 20).map(v => sanitize(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEYS.test(k) ? '[REDACTED]' : sanitize(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** Reduce a URL to scheme + host so logs never contain full media paths or query strings. */
function redactUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return `${u.protocol}//${u.hostname}/…`;
  } catch (_) {
    return '[invalid-url]';
  }
}

function write(level, msg, fields) {
  if (LEVELS[level] < threshold) return;
  const entry = {
    ts: new Date().toISOString(),
    level,
    service: process.env.TSG_SERVICE || 'tiksavegram',
    msg,
    ...sanitize(fields || {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error' || level === 'warn') process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

const logger = {
  debug: (msg, f) => write('debug', msg, f),
  info: (msg, f) => write('info', msg, f),
  warn: (msg, f) => write('warn', msg, f),
  error: (msg, f) => write('error', msg, f),
  child(bound) {
    return {
      debug: (msg, f) => write('debug', msg, { ...bound, ...f }),
      info: (msg, f) => write('info', msg, { ...bound, ...f }),
      warn: (msg, f) => write('warn', msg, { ...bound, ...f }),
      error: (msg, f) => write('error', msg, { ...bound, ...f }),
    };
  },
};

module.exports = { ...logger, logger, redactUrl };
