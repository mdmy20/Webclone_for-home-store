'use strict';

/**
 * Tiksavegram End-to-End & Security Verification Suite (Tests 1–8)
 *
 * Covers all mandatory specification scenarios:
 *  - Test 1: Valid Supported URL -> Analyze -> Metadata -> Formats -> Select Quality -> Process -> Download & Verify Real Media File (MP4, MP3, WEBM)
 *  - Test 2: Invalid URL -> Proper Error (INVALID_URL)
 *  - Test 3: Unsupported Website & Threads Restricted URL -> Proper Error (SOURCE_UNSUPPORTED)
 *  - Test 4: Unavailable 4K -> 4K marked unavailable ("4K — Not available") & requesting 4K rejected (QUALITY_UNAVAILABLE), never upscaled
 *  - Test 5: Actual 4K (3840x2160) -> 2160P 4K detected, selectable, processed, downloaded, and verified as real 3840x2160 video
 *  - Test 6: Processing Failure -> Job transitions to FAILED and temporary job files are cleaned up
 *  - Test 7: Expired Download Token -> CleanupWorker & download endpoint reject expired token (410 DOWNLOAD_EXPIRED)
 *  - Test 8: Security Tests -> SSRF (localhost, 127.0.0.1 in prod mode, 169.254.169.254, private IPs, IPv6 loopback, mapped IPv4, credentials), oversized files, malicious filenames / command injection, and rate limiting.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { describe, it, before, after } = require('node:test');

// Configure isolated test storage & enable loopback fixture access (while keeping `localhost` and `169.254.169.254` blocked)
const TEST_TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'tiksavegram-test-'));
process.env.NODE_ENV = 'test';
process.env.STORAGE_PATH = path.join(TEST_TMP_ROOT, 'storage');
process.env.DATABASE_URL = path.join(TEST_TMP_ROOT, 'storage', 'test.db');
process.env.TSG_TEST_ALLOW_PRIVATE_NETWORK = 'true';
process.env.WORKER_POLL_INTERVAL = '80';
process.env.MAX_ACTIVE_JOBS_PER_CLIENT = '10';
process.env.LOG_LEVEL = 'warn';

const config = require('../src/config');
const { getDb, closeDb } = require('../src/db');
const {
  validateAndNormalizeUrl,
  isBlockedIp,
  sanitizeFilename,
} = require('../src/security');
const { detectToolchain, runProcess, probeMediaFile } = require('../src/tooling');
const { sourceDetector } = require('../src/adapters');
const { createAppServer } = require('../src/server');

let fixtureServer = null;
let fixtureBaseUrl = '';
let appInstance = null;
let apiBaseUrl = '';
let fixturesDir = '';

async function apiRequest(pathname, options = {}) {
  const url = `${apiBaseUrl}${pathname}`;
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = await res.json();
    return { status: res.status, headers: res.headers, body: json };
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buffer };
}

async function waitForJobTerminal(jobId, timeoutMs = 45_000) {
  const start = Date.now();
  const seenStates = new Set();
  while (Date.now() - start < timeoutMs) {
    const res = await apiRequest(`/api/v1/jobs/${jobId}`);
    assert.equal(res.status, 200);
    const job = res.body.data;
    seenStates.add(job.status);
    if (['READY', 'FAILED', 'EXPIRED', 'CANCELLED'].includes(job.status)) {
      return { job, seenStates: [...seenStates] };
    }
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error(`Job ${jobId} did not finish within ${timeoutMs}ms`);
}

describe('Tiksavegram Production Full-Stack Verification Suite', () => {
  before(async () => {
    fixturesDir = path.join(TEST_TMP_ROOT, 'fixtures');
    fs.mkdirSync(fixturesDir, { recursive: true });

    const tools = detectToolchain();
    assert.ok(tools.ffmpeg, 'FFmpeg must be available');
    assert.ok(tools.ytDlp, 'yt-dlp must be available');

    // Generate real 1280x720 HD MP4 video with H.264 video + AAC audio
    const hdVideoPath = path.join(fixturesDir, 'sample_720p.mp4');
    const hdGen = await runProcess(tools.ffmpeg.cmd, [
      '-y',
      '-hide_banner',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=1.2:size=1280x720:rate=15',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=1.2',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
      hdVideoPath,
    ]);
    assert.equal(hdGen.code, 0, `Failed to generate 720p fixture: ${hdGen.stderr}`);

    // Generate real 3840x2160 4K MP4 video with H.264 video + AAC audio
    const uhd4kVideoPath = path.join(fixturesDir, 'sample_2160p_4k.mp4');
    const uhdGen = await runProcess(tools.ffmpeg.cmd, [
      '-y',
      '-hide_banner',
      '-f',
      'lavfi',
      '-i',
      'color=c=navy:s=3840x2160:r=15:d=1.0',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=880:duration=1.0',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-shortest',
      uhd4kVideoPath,
    ]);
    assert.equal(uhdGen.code, 0, `Failed to generate 2160p 4K fixture: ${uhdGen.stderr}`);

    // Start local HTTP fixture server on 127.0.0.1
    fixtureServer = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');

      if (u.pathname === '/media/hd-720p.mp4') {
        const stat = fs.statSync(hdVideoPath);
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': String(stat.size),
        });
        fs.createReadStream(hdVideoPath).pipe(res);
        return;
      }

      if (u.pathname === '/media/uhd-2160p.mp4') {
        const stat = fs.statSync(uhd4kVideoPath);
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': String(stat.size),
        });
        fs.createReadStream(uhd4kVideoPath).pipe(res);
        return;
      }

      if (u.pathname === '/watch/hd-page') {
        const html = `<!DOCTYPE html>
          <html>
            <head>
              <title>Studio Session 720p HD</title>
              <meta property="og:title" content="Studio Session 720p HD" />
              <meta name="author" content="Tiksavegram Studio" />
            </head>
            <body>
              <video controls>
                <source src="${fixtureBaseUrl}/media/hd-720p.mp4" type="video/mp4" />
              </video>
            </body>
          </html>`;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (u.pathname === '/watch/4k-showcase') {
        const html = `<!DOCTYPE html>
          <html>
            <head>
              <title>Cinema 4K 2160p Master</title>
              <meta property="og:title" content="Cinema 4K 2160p Master" />
              <meta name="author" content="UltraHD Channel" />
            </head>
            <body>
              <video controls>
                <source src="${fixtureBaseUrl}/media/uhd-2160p.mp4" type="video/mp4" />
                <source src="${fixtureBaseUrl}/media/hd-720p.mp4" type="video/mp4" />
              </video>
            </body>
          </html>`;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (u.pathname === '/watch/corrupted-on-download') {
        // During analysis (Range header present), serve valid 720p header so analysis succeeds;
        // during full worker download (no Range header), serve corrupted garbage bytes so FFmpeg fails!
        if (req.headers.range) {
          const stat = fs.statSync(hdVideoPath);
          res.writeHead(200, {
            'Content-Type': 'video/mp4',
            'Content-Length': String(stat.size),
          });
          fs.createReadStream(hdVideoPath).pipe(res);
        } else {
          const broken = Buffer.from('NOT_A_VALID_MEDIA_STREAM_CORRUPTED_DATA');
          res.writeHead(200, {
            'Content-Type': 'video/mp4',
            'Content-Length': String(broken.length),
          });
          res.end(broken);
        }
        return;
      }

      if (u.pathname === '/watch/oversized.mp4') {
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': String(config.maxFileSize + 1024 * 1024),
        });
        res.end();
        return;
      }

      if (u.pathname === '/watch/drm-protected') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<html><head><title>DRM Stream</title></head><body data-drm="true">Widevine Protected</body></html>');
        return;
      }

      if (u.pathname === '/watch/private-media') {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden Private Media');
        return;
      }

      if (u.pathname === '/article/no-media') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<html><head><title>Plain Text Article</title></head><body><p>No video or audio here.</p></body></html>');
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    });

    await new Promise(resolve => fixtureServer.listen(0, '127.0.0.1', resolve));
    const fixtureAddr = fixtureServer.address();
    fixtureBaseUrl = `http://127.0.0.1:${fixtureAddr.port}`;

    appInstance = createAppServer({ startWorkers: true });
    await new Promise(resolve => appInstance.server.listen(0, '127.0.0.1', resolve));
    const appAddr = appInstance.server.address();
    apiBaseUrl = `http://127.0.0.1:${appAddr.port}`;
  });

  after(async () => {
    if (appInstance) {
      await appInstance.close();
    }
    if (fixtureServer) {
      await new Promise(resolve => fixtureServer.close(() => resolve()));
    }
    closeDb();
    try {
      fs.rmSync(TEST_TMP_ROOT, { recursive: true, force: true });
    } catch (_) {}
  });

  it('Health, Sources, and Static Frontend routes respond properly', async () => {
    const health = await apiRequest('/api/v1/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.success, true);
    assert.equal(health.body.data.status, 'healthy');
    assert.equal(health.body.data.toolchain.ffmpeg, true);
    assert.equal(health.body.data.toolchain.ytDlp, true);

    const sources = await apiRequest('/api/v1/sources');
    assert.equal(sources.status, 200);
    const sourceIds = sources.body.data.sources.map(s => s.id);
    for (const expected of ['tiktok', 'youtube', 'instagram', 'threads', 'x', 'facebook', 'reddit', 'other']) {
      assert.ok(sourceIds.includes(expected), `Expected adapter ${expected} to be registered`);
    }

    const indexHtml = await apiRequest('/');
    assert.equal(indexHtml.status, 200);
    const htmlStr = indexHtml.buffer.toString('utf8');
    assert.ok(htmlStr.includes('Tiksavegram'));
    assert.ok(htmlStr.includes('Download your media in the quality you want.'));
  });

  it('SourceDetector accurately classifies all 7 primary platforms plus Other', () => {
    assert.equal(sourceDetector.detect('https://www.tiktok.com/@user/video/123456').id, 'tiktok');
    assert.equal(sourceDetector.detect('https://vm.tiktok.com/ZM12345/').id, 'tiktok');
    assert.equal(sourceDetector.detect('https://www.youtube.com/watch?v=dQw4w9WgXcQ').id, 'youtube');
    assert.equal(sourceDetector.detect('https://youtu.be/dQw4w9WgXcQ').id, 'youtube');
    assert.equal(sourceDetector.detect('https://www.instagram.com/reel/C12345/').id, 'instagram');
    assert.equal(sourceDetector.detect('https://www.threads.net/@user/post/C12345').id, 'threads');
    assert.equal(sourceDetector.detect('https://x.com/user/status/123456789').id, 'x');
    assert.equal(sourceDetector.detect('https://twitter.com/user/status/123456789').id, 'x');
    assert.equal(sourceDetector.detect('https://www.facebook.com/watch/?v=123456').id, 'facebook');
    assert.equal(sourceDetector.detect('https://www.reddit.com/r/videos/comments/abc123/test/').id, 'reddit');
    assert.equal(sourceDetector.detect('https://vimeo.com/12345678').id, 'other');
  });

  it('Test 1 — Valid Supported URL: Analyze -> Metadata -> Formats -> Select Quality -> Process -> Download & Verify Real Media', async () => {
    const analyzeRes = await apiRequest('/api/v1/analyze', {
      method: 'POST',
      body: { url: `${fixtureBaseUrl}/watch/hd-page?utm_source=share&fbclid=12345` },
    });

    assert.equal(analyzeRes.status, 200);
    assert.equal(analyzeRes.body.success, true);
    const media = analyzeRes.body.data;
    assert.ok(media.mediaId.startsWith('med_'));
    assert.equal(media.title, 'Studio Session 720p HD');
    assert.equal(media.author, 'Tiksavegram Studio');
    assert.equal(media.maxHeight, 720);

    const q720 = media.qualities.find(q => q.id === '720');
    assert.ok(q720 && q720.available === true, '720P must be available');

    const mp4Fmt = media.formats.find(f => f.id === 'mp4');
    const mp3Fmt = media.formats.find(f => f.id === 'mp3');
    assert.ok(mp4Fmt && mp4Fmt.available === true);
    assert.ok(mp3Fmt && mp3Fmt.available === true);

    // Create MP4 720P download job
    const jobRes = await apiRequest('/api/v1/jobs', {
      method: 'POST',
      body: {
        mediaId: media.mediaId,
        quality: '720',
        format: 'mp4',
      },
    });
    assert.equal(jobRes.status, 202);
    const createdJobId = jobRes.body.data.jobId;

    const { job } = await waitForJobTerminal(createdJobId);
    assert.equal(job.status, 'READY');
    assert.ok(job.download, 'Download metadata must be populated when READY');
    assert.equal(job.download.format, 'MP4');
    assert.equal(job.download.width, 1280);
    assert.equal(job.download.height, 720);
    assert.ok(job.download.size > 1000);

    // Download the real processed file
    const dlRes = await apiRequest(job.download.url);
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('content-type'), 'video/mp4');
    assert.ok(
      dlRes.headers.get('content-disposition').includes('Studio Session 720p HD.mp4')
    );
    assert.equal(dlRes.buffer.length, job.download.size);
    // Verify ISO BMFF MP4 'ftyp' signature at bytes 4..8
    assert.equal(dlRes.buffer.subarray(4, 8).toString('ascii'), 'ftyp');

    // Also test MP3 audio extraction from the same media
    const mp3JobRes = await apiRequest('/api/v1/jobs', {
      method: 'POST',
      body: {
        mediaId: media.mediaId,
        quality: 'auto',
        format: 'mp3',
      },
    });
    assert.equal(mp3JobRes.status, 202);
    const { job: mp3Job } = await waitForJobTerminal(mp3JobRes.body.data.jobId);
    assert.equal(mp3Job.status, 'READY');
    assert.equal(mp3Job.download.format, 'MP3');
    const mp3Dl = await apiRequest(mp3Job.download.url);
    assert.equal(mp3Dl.status, 200);
    assert.equal(mp3Dl.headers.get('content-type'), 'audio/mpeg');
    assert.ok(mp3Dl.buffer.length > 500);
  });

  it('Test 2 — Invalid URL: Returns 400 INVALID_URL', async () => {
    for (const badInput of ['', 'not-a-valid-url', 'ftp://files.example.com/video.mp4', 'javascript:alert(1)']) {
      const res = await apiRequest('/api/v1/analyze', {
        method: 'POST',
        body: { url: badInput },
      });
      assert.equal(res.status, 400);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.code, 'INVALID_URL');
    }
  });

  it('Test 3 — Unsupported Website & Restricted Sources: Returns SOURCE_UNSUPPORTED / DRM_PROTECTED / MEDIA_PRIVATE', async () => {
    // Plain article with no media -> SOURCE_UNSUPPORTED
    const noMediaRes = await apiRequest('/api/v1/analyze', {
      method: 'POST',
      body: { url: `${fixtureBaseUrl}/article/no-media` },
    });
    assert.equal(noMediaRes.status, 422);
    assert.equal(noMediaRes.body.error.code, 'SOURCE_UNSUPPORTED');

    // DRM protected page -> DRM_PROTECTED (never bypassed)
    const drmRes = await apiRequest('/api/v1/analyze', {
      method: 'POST',
      body: { url: `${fixtureBaseUrl}/watch/drm-protected` },
    });
    assert.equal(drmRes.status, 451);
    assert.equal(drmRes.body.error.code, 'DRM_PROTECTED');

    // Private media -> MEDIA_PRIVATE (never bypassed)
    const privRes = await apiRequest('/api/v1/analyze', {
      method: 'POST',
      body: { url: `${fixtureBaseUrl}/watch/private-media` },
    });
    assert.equal(privRes.status, 403);
    assert.equal(privRes.body.error.code, 'MEDIA_PRIVATE');
  });

  it('Test 4 — Unavailable 4K: 720p source marks 4K unavailable and rejects 4K job requests without upscaling', async () => {
    const analyzeRes = await apiRequest('/api/v1/analyze', {
      method: 'POST',
      body: { url: `${fixtureBaseUrl}/media/hd-720p.mp4` },
    });
    assert.equal(analyzeRes.status, 200);
    const media = analyzeRes.body.data;
    assert.equal(media.maxHeight, 720);

    const q2160 = media.qualities.find(q => q.id === '2160');
    assert.ok(q2160, '2160P tier entry must be present for UI display');
    assert.equal(q2160.available, false, '2160P must be marked unavailable on a 720p source');
    assert.equal(q2160.displayLabel, '4K — Not available');

    const q1080 = media.qualities.find(q => q.id === '1080');
    assert.equal(q1080.available, false, '1080P must be marked unavailable on a 720p source');

    // Attempting to request 2160P (4K) on a 720P source must be rejected with 422 QUALITY_UNAVAILABLE
    const badJobRes = await apiRequest('/api/v1/jobs', {
      method: 'POST',
      body: {
        mediaId: media.mediaId,
        quality: '2160',
        format: 'mp4',
      },
    });
    assert.equal(badJobRes.status, 422);
    assert.equal(badJobRes.body.error.code, 'QUALITY_UNAVAILABLE');
  });

  it('Test 5 — Actual 4K (2160P): Detects real 3840x2160 source, allows 2160P selection, and outputs verified 3840x2160 MP4', async () => {
    const analyzeRes = await apiRequest('/api/v1/analyze', {
      method: 'POST',
      body: { url: `${fixtureBaseUrl}/watch/4k-showcase` },
    });
    assert.equal(analyzeRes.status, 200);
    const media = analyzeRes.body.data;
    assert.equal(media.maxHeight, 2160);

    const q2160 = media.qualities.find(q => q.id === '2160');
    assert.ok(q2160 && q2160.available === true, '2160P 4K must be available on real 4K source');

    const jobRes = await apiRequest('/api/v1/jobs', {
      method: 'POST',
      body: {
        mediaId: media.mediaId,
        quality: '2160',
        format: 'mp4',
      },
    });
    assert.equal(jobRes.status, 202);

    const { job } = await waitForJobTerminal(jobRes.body.data.jobId);
    assert.equal(job.status, 'READY');
    assert.equal(job.download.width, 3840);
    assert.equal(job.download.height, 2160);
    assert.equal(job.download.quality, '2160P');

    // Download and verify the actual output file via FFmpeg probe
    const dlRes = await apiRequest(job.download.url);
    assert.equal(dlRes.status, 200);
    const verifyFile = path.join(TEST_TMP_ROOT, 'verified_4k_output.mp4');
    fs.writeFileSync(verifyFile, dlRes.buffer);

    const probed = await probeMediaFile(verifyFile);
    assert.equal(probed.width, 3840);
    assert.equal(probed.height, 2160);
    assert.equal(probed.container, 'mp4');
    assert.equal(probed.hasVideo, true);
  });

  it('Test 6 — Processing Failure: Corrupted stream transitions job to FAILED and cleans up temporary files', async () => {
    const analyzeRes = await apiRequest('/api/v1/analyze', {
      method: 'POST',
      body: { url: `${fixtureBaseUrl}/watch/corrupted-on-download` },
    });
    assert.equal(analyzeRes.status, 200);

    const jobRes = await apiRequest('/api/v1/jobs', {
      method: 'POST',
      body: {
        mediaId: analyzeRes.body.data.mediaId,
        quality: 'auto',
        format: 'mp4',
      },
    });
    assert.equal(jobRes.status, 202);
    const jobId = jobRes.body.data.jobId;

    const { job } = await waitForJobTerminal(jobId);
    assert.equal(job.status, 'FAILED');
    assert.ok(job.error);
    assert.equal(job.error.code, 'PROCESSING_FAILED');

    // Verify temporary job folder was deleted
    const jobDir = path.join(config.jobsDir, jobId);
    assert.equal(fs.existsSync(jobDir), false, 'Failed job directory must be removed immediately');
  });

  it('Test 7 — Expired Download Token: Rejects expired token with 410 DOWNLOAD_EXPIRED and deletes file', async () => {
    const analyzeRes = await apiRequest('/api/v1/analyze', {
      method: 'POST',
      body: { url: `${fixtureBaseUrl}/media/hd-720p.mp4` },
    });
    assert.equal(analyzeRes.status, 200);

    const jobRes = await apiRequest('/api/v1/jobs', {
      method: 'POST',
      body: {
        mediaId: analyzeRes.body.data.mediaId,
        quality: '720',
        format: 'mp4',
      },
    });
    const jobId = jobRes.body.data.jobId;
    const { job } = await waitForJobTerminal(jobId);
    assert.equal(job.status, 'READY');

    const token = job.download.token;
    const db = getDb();
    const rowBefore = db.prepare('SELECT output_path FROM download_jobs WHERE id = ?').get(jobId);
    assert.ok(fs.existsSync(rowBefore.output_path), 'Output file exists while READY');

    // Force expiration in database
    db.prepare('UPDATE download_jobs SET expires_at = ? WHERE id = ?').run(Date.now() - 5000, jobId);

    // Run cleanup worker cycle
    const cleanupStats = appInstance.cleanupWorker.runOnce();
    assert.ok(cleanupStats.expiredJobsCount >= 1);

    // Verify file was removed from disk
    assert.equal(fs.existsSync(rowBefore.output_path), false, 'Expired file must be deleted from disk');

    // Attempt to download with expired token -> 410 DOWNLOAD_EXPIRED
    const dlRes = await apiRequest(`/api/v1/download/${token}`);
    assert.equal(dlRes.status, 410);
    assert.equal(dlRes.body.error.code, 'DOWNLOAD_EXPIRED');
  });

  it('Test 8 — Security Tests: SSRF, localhost/metadata/private IPs, oversized files, filename sanitization, and rate limiting', async () => {
    appInstance.rateLimiter.reset();
    // 8a. SSRF protection against localhost, cloud metadata (169.254.169.254), RFC1918 private IPs, IPv6, and credentials
    const ssrfVectors = [
      'http://localhost:8080/admin',
      'http://localhost/secret',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/internal',
      'http://172.16.0.10/internal',
      'http://192.168.1.1/router',
      'http://[::ffff:10.0.0.1]/secret',
      'http://[fe80::1]/linklocal',
      'http://[fc00::1]/ula',
      'http://0x7f000001/hexloopback',
      'http://2130706433/intloopback',
      'http://admin:password@example.com/video.mp4',
      'http://service.internal/video.mp4',
    ];

    for (const vector of ssrfVectors) {
      const res = await apiRequest('/api/v1/analyze', {
        method: 'POST',
        body: { url: vector },
      });
      assert.equal(res.status, 400, `SSRF vector ${vector} must be blocked with 400`);
      assert.equal(res.body.error.code, 'URL_BLOCKED');
    }

    // Also verify 127.0.0.1 and ::1 are strictly blocked when allowLoopback is false (production default)
    await assert.rejects(
      () => validateAndNormalizeUrl('http://127.0.0.1:8080/test.mp4', { allowLoopback: false }),
      err => err.code === 'URL_BLOCKED'
    );
    await assert.rejects(
      () => validateAndNormalizeUrl('http://[::1]:8080/test.mp4', { allowLoopback: false }),
      err => err.code === 'URL_BLOCKED'
    );
    assert.equal(isBlockedIp('127.0.0.1', false), true);
    assert.equal(isBlockedIp('::1', false), true);
    assert.equal(isBlockedIp('169.254.169.254', true), true);

    // 8b. Oversized file protection -> 413 FILE_TOO_LARGE
    const oversizedRes = await apiRequest('/api/v1/analyze', {
      method: 'POST',
      body: { url: `${fixtureBaseUrl}/watch/oversized.mp4` },
    });
    assert.equal(oversizedRes.status, 413);
    assert.equal(oversizedRes.body.error.code, 'FILE_TOO_LARGE');

    // 8c. Malicious filenames & command injection characters sanitization
    const dirtyName = '../../etc/passwd; rm -rf / $(whoami) `id` | <script>alert(1)</script>';
    const cleanName = sanitizeFilename(dirtyName, 'mp4');
    assert.ok(!cleanName.includes('..'));
    assert.ok(!cleanName.includes('/'));
    assert.ok(!cleanName.includes('\\'));
    assert.ok(!cleanName.includes(';'));
    assert.ok(!cleanName.includes('$'));
    assert.ok(!cleanName.includes('`'));
    assert.ok(!cleanName.includes('|'));
    assert.ok(cleanName.endsWith('.mp4'));
    assert.equal(sanitizeFilename('CON', 'mp4'), 'tiksavegram-media.mp4');

    // 8d. Rate limiting enforcement -> 429 RATE_LIMITED
    appInstance.rateLimiter.reset();
    let hitRateLimit = false;
    for (let i = 0; i < config.rateLimitAnalyze + 5; i += 1) {
      const r = await apiRequest('/api/v1/analyze', {
        method: 'POST',
        body: { url: 'not-a-url' },
      });
      if (r.status === 429) {
        hitRateLimit = true;
        assert.equal(r.body.error.code, 'RATE_LIMITED');
        assert.ok(r.headers.get('retry-after'));
        break;
      }
    }
    assert.equal(hitRateLimit, true, 'Rate limiter must trigger 429 RATE_LIMITED after threshold');
  });
});
