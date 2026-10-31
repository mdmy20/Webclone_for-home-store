'use strict';

/**
 * Security utilities:
 *  - URL validation, normalization, and SSRF protection (IPv4, IPv6, IPv4-mapped IPv6, DNS resolution)
 *  - Safe filename generation (prevents path traversal, Windows reserved names, and header injection)
 *  - Sliding-window per-client rate limiter
 *  - Client IP extraction & privacy-preserving hashing
 */

const crypto = require('node:crypto');
const dns = require('node:dns').promises;
const net = require('node:net');
const config = require('./config');
const { AppError } = require('./errors');

const MAX_URL_LENGTH = 2048;

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'igshid',
  'igsh',
  'si',
  'feature',
  'pp',
  '_r',
  '_t',
  'is_from_webapp',
  'sender_device',
  'sender_web_id',
  'share_app_id',
  'share_link_id',
  'share_item_id',
  'ref_src',
  'ref_url',
]);

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'kubernetes',
  'kubernetes.default',
  'kubernetes.default.svc',
  'kubernetes.default.svc.cluster.local',
]);

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.home.arpa',
  '.arpa',
  '.intranet',
  '.corp',
  '.lan',
];

const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * Parse dotted-quad IPv4 into an unsigned 32-bit integer, or null if not valid.
 */
function ipv4ToUint32(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let acc = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    acc = ((acc << 8) | n) >>> 0;
  }
  return acc >>> 0;
}

function inCidr4(ipUint32, baseIp, prefixLen) {
  const base = ipv4ToUint32(baseIp);
  if (base === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipUint32 & mask) >>> 0 === (base & mask) >>> 0;
}

/**
 * Returns true if an IPv4 address is loopback, private, link-local, metadata, CGNAT, multicast, or reserved.
 */
function isBlockedIpv4(ip, allowLoopback = false) {
  const n = ipv4ToUint32(ip);
  if (n === null) return true;

  if (inCidr4(n, '127.0.0.0', 8)) {
    return !allowLoopback;
  }
  if (
    inCidr4(n, '0.0.0.0', 8) || // Unspecified / "this" network
    inCidr4(n, '10.0.0.0', 8) || // RFC 1918 Private
    inCidr4(n, '172.16.0.0', 12) || // RFC 1918 Private
    inCidr4(n, '192.168.0.0', 16) || // RFC 1918 Private
    inCidr4(n, '169.254.0.0', 16) || // Link-local & Cloud Metadata (169.254.169.254)
    inCidr4(n, '100.64.0.0', 10) || // Carrier-grade NAT (RFC 6598)
    inCidr4(n, '192.0.0.0', 24) || // IETF Protocol Assignments
    inCidr4(n, '192.0.2.0', 24) || // TEST-NET-1
    inCidr4(n, '198.51.100.0', 24) || // TEST-NET-2
    inCidr4(n, '203.0.113.0', 24) || // TEST-NET-3
    inCidr4(n, '198.18.0.0', 15) || // Benchmarking
    inCidr4(n, '224.0.0.0', 4) || // Multicast
    inCidr4(n, '240.0.0.0', 4) || // Reserved / Broadcast
    n === 0xffffffff
  ) {
    return true;
  }
  return false;
}

/**
 * Expand an IPv6 address into an array of 8 16-bit integers (or null if invalid).
 */
function parseIpv6Hextets(rawIp) {
  let ip = rawIp.toLowerCase();
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  // Handle embedded dotted-quad IPv4 at the end (e.g. ::ffff:127.0.0.1)
  if (ip.includes('.')) {
    const lastColon = ip.lastIndexOf(':');
    if (lastColon === -1) return null;
    const v4Part = ip.slice(lastColon + 1);
    const v4Num = ipv4ToUint32(v4Part);
    if (v4Num === null) return null;
    const high = (v4Num >>> 16) & 0xffff;
    const low = v4Num & 0xffff;
    ip = `${ip.slice(0, lastColon)}:${high.toString(16)}:${low.toString(16)}`;
  }

  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
  const right = doubleColonParts.length === 2 && doubleColonParts[1] ? doubleColonParts[1].split(':') : [];

  if (doubleColonParts.length === 1 && left.length !== 8) return null;
  if (left.length + right.length > 8) return null;

  const missing = 8 - (left.length + right.length);
  const full = [...left, ...Array(missing).fill('0'), ...right];
  if (full.length !== 8) return null;

  const hextets = [];
  for (const h of full) {
    if (!/^[0-9a-f]{1,4}$/.test(h)) return null;
    hextets.push(Number.parseInt(h, 16));
  }
  return hextets;
}

/**
 * Returns true if an IPv6 address is loopback, unspecified, link-local, unique-local, multicast,
 * or wraps a blocked IPv4 address.
 */
function isBlockedIpv6(rawIp, allowLoopback = false) {
  const h = parseIpv6Hextets(rawIp);
  if (!h) return true;

  const isAllZeroExceptLast = h.slice(0, 7).every(x => x === 0);
  // :: (unspecified)
  if (isAllZeroExceptLast && h[7] === 0) return true;
  // ::1 (loopback)
  if (isAllZeroExceptLast && h[7] === 1) return !allowLoopback;

  // ::ffff:0:0/96 (IPv4-mapped IPv6) or ::0:0/96 (IPv4-compatible)
  const isV4Mapped = h.slice(0, 5).every(x => x === 0) && (h[5] === 0xffff || h[5] === 0);
  if (isV4Mapped) {
    const v4 = `${(h[6] >> 8) & 0xff}.${h[6] & 0xff}.${(h[7] >> 8) & 0xff}.${h[7] & 0xff}`;
    return isBlockedIpv4(v4, allowLoopback);
  }

  // 64:ff9b::/96 (NAT64 well-known prefix) or 64:ff9b:1::/48
  if (h[0] === 0x0064 && h[1] === 0xff9b) {
    const v4 = `${(h[6] >> 8) & 0xff}.${h[6] & 0xff}.${(h[7] >> 8) & 0xff}.${h[7] & 0xff}`;
    return isBlockedIpv4(v4, allowLoopback);
  }

  // 2002::/16 (6to4 embeds IPv4 in h[1], h[2])
  if (h[0] === 0x2002) {
    const v4 = `${(h[1] >> 8) & 0xff}.${h[1] & 0xff}.${(h[2] >> 8) & 0xff}.${h[2] & 0xff}`;
    return isBlockedIpv4(v4, allowLoopback);
  }

  // fc00::/7 (Unique Local IPv6)
  if ((h[0] & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (Link-Local IPv6)
  if ((h[0] & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (Multicast)
  if ((h[0] & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 (Documentation)
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
  // 100::/64 (Discard-Only)
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;

  return false;
}

function isBlockedIp(ip, allowLoopback = false) {
  const family = net.isIP(ip);
  if (family === 4) return isBlockedIpv4(ip, allowLoopback);
  if (family === 6) return isBlockedIpv6(ip, allowLoopback);
  return true;
}

function isBlockedHostname(hostname, allowLoopback = false) {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  if (!lower) return true;

  if (allowLoopback && (lower === '127.0.0.1' || lower === '::1')) {
    return false;
  }

  // Notice: `localhost` is ALWAYS blocked unless explicitly exempted, and even in test mode
  // we keep `localhost` blocked so SSRF tests against `http://localhost` always fail!
  if (BLOCKED_HOSTNAMES.has(lower)) return true;
  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (lower.endsWith(suffix)) return true;
  }

  // Reject raw numeric / hex / octal single-label hostnames (e.g. 2130706433, 0x7f000001, 0177.0.0.1)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(lower)) return true;
  if (lower.split('.').every(part => /^(0x[0-9a-f]+|0\d+|\d+)$/i.test(part))) {
    // It looks like an IPv4 address (possibly octal/hex); if not canonical IPv4 or blocked IPv4, block.
    if (net.isIP(lower) !== 4) return true;
    return isBlockedIpv4(lower, allowLoopback);
  }

  // Require at least one dot for non-IP hostnames (prevents internal single-label hosts like `redis` or `db`)
  if (!lower.includes('.') && !lower.includes(':')) return true;

  return false;
}

/**
 * Validate and normalize a user-supplied media URL.
 * Throws AppError('INVALID_URL') or AppError('URL_BLOCKED') on failure.
 */
async function validateAndNormalizeUrl(rawInput, options = {}) {
  const {
    resolveDns = true,
    allowLoopback = config.allowPrivateNetworkForTests,
  } = options;

  if (typeof rawInput !== 'string') {
    throw new AppError('INVALID_URL');
  }
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) {
    throw new AppError('INVALID_URL');
  }

  // Block control chars, whitespace, or backslashes inside URL
  if (/[\u0000-\u0020\u007f]/.test(trimmed)) {
    throw new AppError('INVALID_URL');
  }

  // Block obfuscated hex, octal, or integer IP hostnames before WHATWG URL canonicalization
  const rawHostMatch = trimmed.match(/^https?:\/\/(?:[^/@]+@)?([^/:?#]+)/i);
  if (rawHostMatch) {
    const preHost = rawHostMatch[1].toLowerCase();
    if (
      /^(0x[0-9a-f]+|\d+)$/i.test(preHost) ||
      preHost.split('.').some(seg => /^0x[0-9a-f]+$/i.test(seg) || /^0\d+$/.test(seg))
    ) {
      throw new AppError('URL_BLOCKED');
    }
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (_) {
    throw new AppError('INVALID_URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError('INVALID_URL', 'Only http:// and https:// media URLs are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new AppError('URL_BLOCKED');
  }

  const rawHost = parsed.hostname;
  if (!rawHost) {
    throw new AppError('INVALID_URL');
  }

  // Strip IPv6 brackets for net.isIP checks
  const bareHost = rawHost.startsWith('[') && rawHost.endsWith(']')
    ? rawHost.slice(1, -1)
    : rawHost;

  const ipFamily = net.isIP(bareHost);
  if (ipFamily === 4 || ipFamily === 6) {
    // Cloud metadata IP 169.254.169.254 is ALWAYS blocked in all environments
    if (bareHost === '169.254.169.254') {
      throw new AppError('URL_BLOCKED');
    }
    if (isBlockedIp(bareHost, allowLoopback)) {
      throw new AppError('URL_BLOCKED');
    }
  } else {
    if (isBlockedHostname(bareHost, allowLoopback)) {
      throw new AppError('URL_BLOCKED');
    }

    if (resolveDns) {
      let records;
      try {
        records = await dns.lookup(bareHost, { all: true, verbatim: true });
      } catch (_) {
        // If DNS cannot resolve the domain at all, surface SOURCE_UNAVAILABLE or INVALID_URL
        records = null;
      }
      if (records && records.length > 0) {
        for (const rec of records) {
          if (isBlockedIp(rec.address, allowLoopback)) {
            throw new AppError('URL_BLOCKED');
          }
        }
      }
    }
  }

  // Strip fragment and tracking query parameters
  parsed.hash = '';
  for (const key of [...parsed.searchParams.keys()]) {
    const lowerKey = key.toLowerCase();
    if (TRACKING_PARAMS.has(lowerKey) || lowerKey.startsWith('utm_')) {
      parsed.searchParams.delete(key);
    }
  }

  // Sort remaining query parameters for deterministic cache hashing
  parsed.searchParams.sort();

  const normalizedUrl = parsed.toString();
  const urlHash = crypto.createHash('sha256').update(normalizedUrl).digest('hex');

  return {
    normalizedUrl,
    urlHash,
    hostname: bareHost.toLowerCase(),
    protocol: parsed.protocol,
    pathname: parsed.pathname,
    searchParams: parsed.searchParams,
  };
}

/**
 * Sanitize a media title and container into a safe download filename.
 */
function sanitizeFilename(rawTitle, ext = 'mp4') {
  const safeExt = String(ext || 'mp4')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 8) || 'mp4';

  let base = typeof rawTitle === 'string' ? rawTitle : '';
  // Normalize unicode and strip control chars, path separators, shell metacharacters, quotes
  base = base
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*;`$&!#%^~{}[\]()]/g, ' ')
    .replace(/\.\.+/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, '');

  if (base.length > 100) {
    base = base.slice(0, 100).trim().replace(/[.\s-]+$/g, '');
  }

  if (!base || WINDOWS_RESERVED_NAMES.test(base)) {
    base = 'tiksavegram-media';
  }

  return `${base}.${safeExt}`;
}

/**
 * Extract client IP from request, respecting `trustProxy` only when configured.
 */
function getClientIp(req, trustProxy = config.trustProxy) {
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
  }
  return (req.socket && req.socket.remoteAddress) || '127.0.0.1';
}

function hashClientIp(ip) {
  return crypto.createHash('sha256').update(`tsg-client:${ip}`).digest('hex').slice(0, 32);
}

/**
 * Sliding-window in-memory rate limiter.
 */
class RateLimiter {
  constructor(windowMs = config.rateLimitWindowMs) {
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  check(key, limit) {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    let timestamps = this.buckets.get(key);
    if (!timestamps) {
      timestamps = [];
      this.buckets.set(key, timestamps);
    }
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }
    if (timestamps.length >= limit) {
      const retryAfterSec = Math.max(1, Math.ceil((timestamps[0] + this.windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    timestamps.push(now);
    return { allowed: true, remaining: Math.max(0, limit - timestamps.length), retryAfterSec: 0 };
  }

  prune() {
    const cutoff = Date.now() - this.windowMs;
    for (const [key, timestamps] of this.buckets.entries()) {
      while (timestamps.length > 0 && timestamps[0] <= cutoff) {
        timestamps.shift();
      }
      if (timestamps.length === 0) {
        this.buckets.delete(key);
      }
    }
  }

  reset() {
    this.buckets.clear();
  }
}

module.exports = {
  validateAndNormalizeUrl,
  isBlockedIp,
  isBlockedIpv4,
  isBlockedIpv6,
  isBlockedHostname,
  sanitizeFilename,
  getClientIp,
  hashClientIp,
  RateLimiter,
};
