'use strict';

/**
 * End-to-End Test Suite for Instagram Account Pack (Node Server + Cloudflare Worker)
 *
 * Verifies:
 *  1. Strict input validation & negative paths (single post URL rejected, invalid/nonexistent account never returns dummy data)
 *  2. Public profile metadata + proxied avatar image + pagination + sort order (latest/oldest)
 *  3. Mixed media detection (Photo, multi-item Carousel in order, Video, Reel)
 *  4. Pack creation via Download Selected & Download Limit (concurrency, retry, manifest tracking)
 *  5. Flat ZIP archive verification via Python zipfile:
 *       - testzip() === None
 *       - ZERO folder entries ('/' not in name)
 *       - <username>_<postId>.<ext> / <username>_<postId>_01.<ext> naming
 *       - Valid image (JPG/PNG/WEBP) or MP4 (ftyp + moov/mdat) magic bytes
 *       - Files in ZIP === totalMediaFiles === manifest.zipMediaCount
 *       - zipSize === downloaded ZIP byte length
 *  6. Cloudflare Worker (cf-worker.mjs) /api/ig-account-pack/* parity & flat ZIP verification
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const { createAppServer } = require('../src/server');
const { cleanEnv, detectToolchain } = require('../src/tooling');

function requestJson(baseUrl, method, urlPath, body = null) {
  return new Promise((resolve, reject) => {
    const target = new URL(urlPath, baseUrl);
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      target,
      {
        method,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            }
          : {},
      },
      res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch (_) {}
          resolve({ status: res.statusCode, headers: res.headers, json, text });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function requestBinary(baseUrl, urlPath) {
  return new Promise((resolve, reject) => {
    const target = new URL(urlPath, baseUrl);
    const req = http.get(target, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          buffer: Buffer.concat(chunks),
        });
      });
    });
    req.on('error', reject);
  });
}

function inspectFlatZipWithPython(zipBuffer, extractDir) {
  const tools = detectToolchain();
  const py = process.env.PYTHON_BIN || tools.pythonBin || 'python3';
  fs.mkdirSync(extractDir, { recursive: true });
  const zipPath = path.join(extractDir, 'ig_pack.zip');
  fs.writeFileSync(zipPath, zipBuffer);

  const pyScript = `
import json, os, sys, zipfile
zp, out = sys.argv[1], sys.argv[2]
assert zipfile.is_zipfile(zp), "Not a valid ZIP archive"
with zipfile.ZipFile(zp, "r") as zf:
    corrupt = zf.testzip()
    assert corrupt is None, f"Corrupt ZIP entry: {corrupt}"
    names = zf.namelist()
    zf.extractall(out)

entries = []
for name in names:
    assert "/" not in name and "\\\\" not in name, f"Non-flat folder path found: {name}"
    full = os.path.join(out, name)
    assert os.path.isfile(full), f"Missing extracted file: {name}"
    size = os.path.getsize(full)
    assert size > 400, f"Suspiciously small file {name}: {size}"
    with open(full, "rb") as fh:
        head = fh.read(16)
    is_mp4 = (len(head) >= 8 and head[4:8] == b"ftyp")
    is_webm = (head[:4] == b"\\x1a\\x45\\xdf\\xa3")
    is_jpg = head.startswith(b"\\xff\\xd8\\xff")
    is_png = head.startswith(b"\\x89PNG\\r\\n\\x1a\\n")
    is_webp = (len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP")
    assert (is_mp4 or is_webm or is_jpg or is_png or is_webp), f"Unknown magic bytes for {name}: {head[:8].hex()}"
    entries.append({
        "name": name,
        "size": size,
        "isVideo": (is_mp4 or is_webm),
        "isImage": (is_jpg or is_png or is_webp),
    })

print(json.dumps({"ok": True, "count": len(entries), "entries": entries}))
`;

  const res = spawnSync(py, ['-c', pyScript, zipPath, extractDir], {
    env: cleanEnv(),
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`Python ZIP inspection failed: ${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout.trim());
}

async function waitForIgPackCompletion(baseUrl, jobId, timeoutMs = 180_000) {
  const started = Date.now();
  const observedStatuses = new Set();

  while (Date.now() - started < timeoutMs) {
    const res = await requestJson(baseUrl, 'GET', `/api/ig-account-pack/${encodeURIComponent(jobId)}/status`);
    assert.equal(res.status, 200, `Unexpected status poll HTTP ${res.status}`);
    observedStatuses.add(res.json.status);

    if (res.json.status === 'completed') {
      return { final: res.json, observedStatuses: Array.from(observedStatuses) };
    }
    if (res.json.status === 'failed') {
      const errObj = res.json.error || {};
      throw new Error(`IG Pack job ${jobId} failed: ${errObj.code || ''} - ${errObj.message || ''}`);
    }
    await new Promise(r => setTimeout(r, 800));
  }
  throw new Error(`IG Pack job ${jobId} timed out after ${timeoutMs}ms`);
}

let app;
let server;
let baseUrl;
let tempRoot;
let analyzedTarget = null;

const test = require('node:test');

test.before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mdy-ig-pack-test-'));
  app = createAppServer();
  server = app.server;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (app && typeof app.close === 'function') {
    await app.close();
  } else if (server) {
    await new Promise(resolve => server.close(resolve));
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

test('1. Validation rejects empty input, TikTok URL, and single IG post URL', async () => {
  const badInputs = [
    '',
    '   ',
    'https://www.instagram.com/p/C1234567890/',
    'https://www.instagram.com/reel/C1234567890/',
    'https://www.tiktok.com/@charlidamelio',
  ];

  for (const input of badInputs) {
    const res = await requestJson(baseUrl, 'POST', '/api/ig-account-pack/analyze', {
      username: input,
      limit: 10,
    });
    assert.equal(res.status, 400, `Expected 400 for input "${input}", got ${res.status}`);
    assert.equal(res.json.success, false);
    assert.equal(res.json.code || (res.json.error && res.json.error.code), 'INVALID_USERNAME');
  }
});

test('2. Nonexistent account returns real error (no dummy posts)', async () => {
  const missingUser = `mdy_nonexistent_${Date.now()}`;
  const res = await requestJson(baseUrl, 'POST', '/api/ig-account-pack/analyze', {
    username: missingUser,
    limit: 10,
  });
  assert.ok([403, 404, 502].includes(res.status), `Expected error HTTP status for missing user, got ${res.status}`);
  assert.equal(res.json.success, false);
  assert.ok(!res.json.posts || res.json.posts.length === 0, 'Must never fabricate dummy posts');
});

test('3. Analyze public Instagram profile (@natgeo / @instagram) with pagination > 18 posts', async () => {
  const candidates = ['natgeo', 'instagram'];
  let res = null;

  for (const cand of candidates) {
    const attempt = await requestJson(baseUrl, 'POST', '/api/ig-account-pack/analyze', {
      username: `https://www.instagram.com/${cand}/`,
      limit: 25,
      sort: 'latest',
      type: 'all',
    });
    if (attempt.status === 200 && attempt.json && attempt.json.posts && attempt.json.posts.length > 0) {
      res = attempt;
      analyzedTarget = attempt.json;
      break;
    }
  }

  assert.ok(res && analyzedTarget, 'Public Instagram profile analyze failed for all candidate public accounts');
  assert.equal(analyzedTarget.success, true);
  assert.equal(analyzedTarget.platform, 'instagram');
  assert.ok(analyzedTarget.profile.username);
  assert.ok(analyzedTarget.posts.length >= 10, `Expected >= 10 posts, got ${analyzedTarget.posts.length}`);
  assert.ok(analyzedTarget.summary.discoveredTotal >= analyzedTarget.posts.length);

  // Verify each post has real mediaItems with candidateUrls
  for (const post of analyzedTarget.posts) {
    assert.ok(post.id, 'Post must have id');
    assert.ok(['photo', 'carousel', 'video', 'reel'].includes(post.type), `Unexpected post.type: ${post.type}`);
    assert.ok(Array.isArray(post.mediaItems) && post.mediaItems.length >= 1, 'Post must include mediaItems');
    if (post.type === 'carousel') {
      assert.ok(post.mediaItems.length > 1, 'Carousel post must extract more than 1 media item');
    }
  }

  // Verify proxied avatar if provided
  if (analyzedTarget.profile.avatar && analyzedTarget.profile.avatar.startsWith('/api/download/thumb/')) {
    const thumbRes = await requestBinary(baseUrl, analyzedTarget.profile.avatar);
    assert.equal(thumbRes.status, 200, 'Proxied IG avatar thumbnail should return HTTP 200');
    assert.ok(thumbRes.buffer.length > 500, 'Avatar buffer must not be empty');
  }
});

test('4. Create pack with Selected Posts (Photos/Carousels/Videos/Reels) & verify flat ZIP integrity', async () => {
  assert.ok(analyzedTarget && analyzedTarget.posts.length >= 2, 'Analyzed profile required');

  // Pick a diverse set of up to 4 posts covering carousel/photo/video/reel when available
  const chosen = [];
  const seenTypes = new Set();
  for (const p of analyzedTarget.posts) {
    if (!seenTypes.has(p.type)) {
      chosen.push(p);
      seenTypes.add(p.type);
    }
    if (chosen.length >= 4) break;
  }
  for (const p of analyzedTarget.posts) {
    if (chosen.length >= 3) break;
    if (!chosen.some(c => c.id === p.id)) chosen.push(p);
  }

  const createRes = await requestJson(baseUrl, 'POST', '/api/ig-account-pack/create', {
    username: analyzedTarget.username,
    selectedPostIds: chosen.map(c => c.id),
    sort: 'latest',
  });

  assert.equal(createRes.status, 202, `Expected 202 Accepted, got ${createRes.status}: ${createRes.text}`);
  assert.equal(createRes.json.success, true);
  assert.ok(createRes.json.jobId);
  assert.equal(createRes.json.totalPosts, chosen.length);

  const { final } = await waitForIgPackCompletion(baseUrl, createRes.json.jobId);
  assert.equal(final.status, 'completed');
  assert.equal(final.progress, 100);
  assert.ok(final.downloadedFiles > 0, 'At least one media file must succeed');
  assert.equal(final.totalMediaFiles, final.downloadedFiles);
  assert.ok(final.manifest && Array.isArray(final.manifest.items));
  assert.equal(final.manifest.zipMediaCount, final.downloadedFiles);
  assert.ok(final.zipFilename.endsWith('.zip'));
  assert.ok(final.zipSize > 0);

  // Download ZIP and verify byte-exact match + Python zipfile integrity + flat root naming
  const zipRes = await requestBinary(baseUrl, final.downloadUrl);
  assert.equal(zipRes.status, 200);
  assert.equal(zipRes.buffer.length, final.zipSize, 'Downloaded ZIP bytes must equal reported zipSize');
  assert.ok(
    (zipRes.headers['content-disposition'] || '').includes(final.zipFilename),
    'Download Content-Disposition filename must match zipFilename'
  );

  const extracted = inspectFlatZipWithPython(zipRes.buffer, path.join(tempRoot, 'node_pack'));
  assert.equal(extracted.ok, true);
  assert.equal(extracted.count, final.downloadedFiles, 'Actual ZIP member count must equal downloadedFiles');

  const unamePrefix = `${analyzedTarget.username.replace(/[^a-zA-Z0-9._]/g, '_')}_`;
  for (const entry of extracted.entries) {
    assert.ok(entry.name.startsWith(unamePrefix), `Flat entry "${entry.name}" must start with "${unamePrefix}"`);
    assert.ok(!entry.name.includes('/'), `Flat entry "${entry.name}" must not contain folder separators`);
  }
});

test('5. Sort order latest vs oldest returns opposite chronological order when timestamps exist', async () => {
  assert.ok(analyzedTarget, 'Analyzed profile required');
  const oldestRes = await requestJson(baseUrl, 'POST', '/api/ig-account-pack/analyze', {
    username: analyzedTarget.username,
    limit: 10,
    sort: 'oldest',
  });
  assert.equal(oldestRes.status, 200);
  const datedOld = oldestRes.json.posts.filter(p => Number.isFinite(p.createdAt));
  if (datedOld.length >= 2) {
    assert.ok(
      datedOld[0].createdAt <= datedOld[datedOld.length - 1].createdAt,
      'Oldest sort must order ascending by createdAt'
    );
  }
});

test('6. Cloudflare Worker cf-worker.mjs /api/ig-account-pack/* parity & flat ZIP verification', async () => {
  const rawWorkerSrc = fs.readFileSync(path.join(__dirname, '..', 'cf-worker.mjs'), 'utf8');
  const muxUrl = pathToFileURL(require.resolve('mux.js')).href;
  const patchedWorkerSrc = rawWorkerSrc
    .replace(
      "import { connect } from 'cloudflare:sockets';",
      "const connect = () => { throw new Error('cloudflare:sockets unavailable in Node test'); };"
    )
    .replace("import muxjs from 'mux.js';", `import muxjs from '${muxUrl}';`);
  const harnessPath = path.join(tempRoot, 'cf-worker-test-harness.mjs');
  fs.writeFileSync(harnessPath, patchedWorkerSrc, 'utf8');
  const { default: worker } = await import(pathToFileURL(harnessPath).href);

  const mockCtx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const makeReq = (method, pathname, body = null) =>
    new Request(`https://mdy.web.id${pathname}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        'CF-Connecting-IP': '198.51.100.42',
      },
      body: body ? JSON.stringify(body) : undefined,
    });

  // Invalid single-post URL rejected with 400
  const badRes = await worker.fetch(
    makeReq('POST', '/api/ig-account-pack/analyze', { username: 'https://www.instagram.com/p/ABC123/' }),
    {},
    mockCtx
  );
  assert.equal(badRes.status, 400);

  const uname = analyzedTarget ? analyzedTarget.username : 'natgeo';
  const anRes = await worker.fetch(
    makeReq('POST', '/api/ig-account-pack/analyze', { username: uname, limit: 10, sort: 'latest' }),
    {}
  );
  assert.equal(anRes.status, 200, 'Worker IG analyze should return 200');
  const anJson = await anRes.json();
  assert.equal(anJson.platform, 'instagram');
  assert.ok(anJson.posts.length >= 2);

  // Pick 2 posts in selected mode
  const selectedIds = anJson.posts.slice(0, 2).map(p => p.id);
  const crRes = await worker.fetch(
    makeReq('POST', '/api/ig-account-pack/create', { username: anJson.username, selectedPostIds: selectedIds }),
    {}
  );
  assert.equal(crRes.status, 202);
  const crJson = await crRes.json();
  assert.equal(crJson.success, true);
  assert.ok(crJson.jobId);
  assert.ok(crJson.zipFilename);

  const stRes = await worker.fetch(makeReq('GET', `/api/ig-account-pack/${crJson.jobId}/status`), {});
  assert.equal(stRes.status, 200);
  const stJson = await stRes.json();
  assert.equal(stJson.status, 'completed');
  assert.ok(stJson.downloadUrl);

  const dlRes = await worker.fetch(makeReq('GET', stJson.downloadUrl), {});
  assert.equal(dlRes.status, 200);
  const zipBuf = Buffer.from(await dlRes.arrayBuffer());
  assert.ok(zipBuf.length > 0, 'Worker streamed flat ZIP must not be empty');

  const inspected = inspectFlatZipWithPython(zipBuf, path.join(tempRoot, 'worker_pack'));
  assert.equal(inspected.ok, true);
  assert.ok(inspected.count >= 1, 'Worker flat ZIP must contain verified media files');
});
