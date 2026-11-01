'use strict';

/**
 * Mandatory SaveTik TikTok Integration & Live End-to-End Verification Suite
 *
 * Tests the two mandatory live TikTok URLs from Section 19:
 *  1. VIDEO: https://www.tiktok.com/@odreyyysss/video/7570284235244817682
 *  2. PHOTO: https://www.tiktok.com/@odreyyysss/photo/7601179149285199122
 * Plus quality normalization (4K/FHD/HD/SD), custom filename format
 * (`mdy.web.id/<username>/<8-char-random>.<ext>`), security/SSRF, and provider error handling.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it, before, after } = require('node:test');

const TEST_TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-savetik-test-'));
process.env.NODE_ENV = 'test';
process.env.STORAGE_PATH = path.join(TEST_TMP_DIR, 'storage');
process.env.DATABASE_URL = path.join(TEST_TMP_DIR, 'storage', 'savetik-test.db');
process.env.LOG_LEVEL = 'warn';

const { closeDb } = require('../src/db');
const { createAppServer } = require('../src/server');
const {
  SavetikProvider,
  sanitizeTikTokUsername,
  validateTikTokUrl,
  generateRandomId8,
  buildCustomFilename,
  normalizeQuality,
  selectSmartDefaultQuality,
} = require('../providers/savetik');

const VIDEO_TEST_URL = 'https://www.tiktok.com/@odreyyysss/video/7570284235244817682';
const PHOTO_TEST_URL = 'https://www.tiktok.com/@odreyyysss/photo/7601179149285199122';

let appInstance = null;
let apiBaseUrl = '';

async function postDownloadApi(body) {
  const res = await fetch(`${apiBaseUrl}/api/download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Connection: 'close' },
    body: JSON.stringify(body),
  });
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/json')) {
    return { status: res.status, headers: res.headers, json: await res.json() };
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buffer };
}

describe('SaveTik TikTok End-to-End & Quality Normalization Suite', () => {
  before(async () => {
    appInstance = createAppServer({ startWorkers: false });
    await new Promise(resolve => appInstance.server.listen(0, '127.0.0.1', resolve));
    const addr = appInstance.server.address();
    apiBaseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (appInstance) {
      await appInstance.close();
    }
    closeDb();
    try {
      fs.rmSync(TEST_TMP_DIR, { recursive: true, force: true });
    } catch (_) {}
    setTimeout(() => {
      process.exit(0);
    }, 150).unref();
  });

  it('Unit: Quality normalizer maps 4K, FHD, HD, and SD accurately without inventing resolutions', () => {
    assert.deepEqual(normalizeQuality('2160p'), { label: '4K', resolution: '2160p', quality: '4k' });
    assert.deepEqual(normalizeQuality('4K'), { label: '4K', resolution: '2160p', quality: '4k' });
    assert.deepEqual(normalizeQuality('UHD'), { label: '4K', resolution: '2160p', quality: '4k' });

    assert.deepEqual(normalizeQuality('1080p'), { label: 'FHD', resolution: '1080p', quality: 'fhd' });
    assert.deepEqual(normalizeQuality('Full HD'), { label: 'FHD', resolution: '1080p', quality: 'fhd' });
    assert.deepEqual(normalizeQuality('FHD'), { label: 'FHD', resolution: '1080p', quality: 'fhd' });

    assert.deepEqual(normalizeQuality('720p'), { label: 'HD', resolution: '720p', quality: 'hd' });
    assert.deepEqual(normalizeQuality('HD'), { label: 'HD', resolution: '720p', quality: 'hd' });

    assert.deepEqual(normalizeQuality('480p'), { label: 'SD', resolution: '480p', quality: 'sd' });
    assert.deepEqual(normalizeQuality('SD'), { label: 'SD', resolution: '480p', quality: 'sd' });

    // Probed dimensions override generic labels accurately
    assert.deepEqual(normalizeQuality('Download MP4 HD', 1920, 1080), {
      label: 'FHD',
      resolution: '1080p',
      quality: 'fhd',
    });
    assert.deepEqual(normalizeQuality('Download MP4 [1]', 1024, 576), {
      label: 'SD',
      resolution: '480p',
      quality: 'sd',
    });

    // Smart default priority: 4K > FHD > HD > SD
    assert.equal(
      selectSmartDefaultQuality([
        { quality: 'hd', available: true },
        { quality: 'sd', available: true },
      ]),
      'hd'
    );
    assert.equal(
      selectSmartDefaultQuality([
        { quality: 'fhd', available: true },
        { quality: 'hd', available: true },
      ]),
      'fhd'
    );
    assert.equal(
      selectSmartDefaultQuality([
        { quality: '4k', available: true },
        { quality: 'fhd', available: true },
      ]),
      '4k'
    );
  });

  it('Unit: Username sanitization & 8-character cryptographic random filename generation', () => {
    assert.equal(sanitizeTikTokUsername('@odreyyysss'), 'odreyyysss');
    assert.equal(
      sanitizeTikTokUsername('odreyyysss/../../etc:<>*?"|'),
      'odreyyysss.etc'
    );
    assert.equal(
      sanitizeTikTokUsername('https://www.tiktok.com/@odreyyysss'),
      'odreyyysss'
    );

    const seen = new Set();
    for (let i = 0; i < 500; i += 1) {
      const r = generateRandomId8();
      assert.match(r, /^[A-Za-z0-9]{8}$/);
      seen.add(r);
    }
    assert.equal(seen.size, 500, 'Random 8-char generator must have zero collisions across 500 draws');

    const built = buildCustomFilename('odreyyysss', 'mp4');
    assert.match(built.displayFilename, /^mdy\.web\.id\/odreyyysss\/[A-Za-z0-9]{8}\.mp4$/);
    assert.match(built.storageKey, /^downloads\/odreyyysss\/[A-Za-z0-9]{8}\.mp4$/);
    assert.match(built.fallbackFilename, /^mdy\.web\.id-odreyyysss-[A-Za-z0-9]{8}\.mp4$/);
  });

  it('LIVE TEST 1 (VIDEO) — https://www.tiktok.com/@odreyyysss/video/7570284235244817682', async () => {
    // Step 1: Extract video metadata & qualities via POST /api/download
    const extractRes = await postDownloadApi({ url: VIDEO_TEST_URL });
    assert.equal(extractRes.status, 200);
    const data = extractRes.json;

    assert.equal(data.success, true);
    assert.equal(data.platform, 'tiktok');
    assert.equal(data.username, 'odreyyysss');
    assert.equal(data.type, 'video');
    assert.ok(Array.isArray(data.qualities) && data.qualities.length >= 1, 'Qualities must be populated');

    // Verify no SaveTik or SnapCDN URLs leak to the frontend
    const serialized = JSON.stringify(data);
    assert.ok(!serialized.includes('savetik.co'), 'SaveTik domain must never leak to frontend');
    assert.ok(!serialized.includes('snapcdn.app'), 'SnapCDN domain must never leak to frontend');
    assert.ok(!serialized.includes('tiktokcdn'), 'Raw TikTok CDN URLs must never leak to frontend');

    console.log('[LIVE VIDEO EXTRACT RESULT]:', JSON.stringify({
      status: extractRes.status,
      platform: data.platform,
      username: data.username,
      type: data.type,
      defaultQuality: data.defaultQuality,
      qualities: data.qualities,
      downloads: data.downloads,
    }, null, 2));

    // Step 2: Download video using the smart default quality (FHD 1080p)
    const videoDl = await postDownloadApi({
      url: VIDEO_TEST_URL,
      quality: data.defaultQuality,
    });
    assert.equal(videoDl.status, 200);
    assert.equal(videoDl.headers.get('content-type'), 'video/mp4');

    const cdHeader = videoDl.headers.get('content-disposition') || '';
    const displayFilename = videoDl.headers.get('x-display-filename') || '';
    const storageKey = videoDl.headers.get('x-storage-key') || '';

    assert.match(
      cdHeader,
      /^attachment; filename="mdy\.web\.id\/odreyyysss\/[A-Za-z0-9]{8}\.mp4"$/
    );
    assert.match(displayFilename, /^mdy\.web\.id\/odreyyysss\/[A-Za-z0-9]{8}\.mp4$/);
    assert.match(storageKey, /^downloads\/odreyyysss\/[A-Za-z0-9]{8}\.mp4$/);

    // Verify downloaded bytes are a real MP4 video file ('ftyp' at bytes 4..8)
    assert.ok(videoDl.buffer.length > 100_000, 'Downloaded video must be > 100 KB');
    assert.equal(videoDl.buffer.subarray(4, 8).toString('ascii'), 'ftyp');

    console.log('[LIVE VIDEO DOWNLOAD VERIFIED]:', {
      quality: data.defaultQuality,
      contentType: videoDl.headers.get('content-type'),
      contentDisposition: cdHeader,
      displayFilename,
      storageKey,
      bytesReceived: videoDl.buffer.length,
    });

    // Step 3: Download MP3 audio from the video
    if (data.downloads && data.downloads.mp3) {
      const mp3Dl = await postDownloadApi({
        url: VIDEO_TEST_URL,
        quality: 'mp3',
      });
      assert.equal(mp3Dl.status, 200);
      assert.equal(mp3Dl.headers.get('content-type'), 'audio/mpeg');
      const mp3Cd = mp3Dl.headers.get('content-disposition') || '';
      assert.match(
        mp3Cd,
        /^attachment; filename="mdy\.web\.id\/odreyyysss\/[A-Za-z0-9]{8}\.mp3"$/
      );
      assert.ok(mp3Dl.buffer.length > 10_000);
      console.log('[LIVE VIDEO MP3 DOWNLOAD VERIFIED]:', {
        contentType: mp3Dl.headers.get('content-type'),
        contentDisposition: mp3Cd,
        bytesReceived: mp3Dl.buffer.length,
      });
    }

    // Step 4: Verify requesting unavailable 4K returns 422 QUALITY_UNAVAILABLE (never upscales 1080p to 4K)
    const has4k = data.qualities.some(q => q.quality === '4k');
    if (!has4k) {
      const fake4kRes = await postDownloadApi({
        url: VIDEO_TEST_URL,
        quality: '4k',
      });
      assert.equal(fake4kRes.status, 422);
      assert.equal(fake4kRes.json.success, false);
      assert.equal(fake4kRes.json.error.code, 'QUALITY_UNAVAILABLE');
      assert.equal(fake4kRes.json.error.message, 'The selected quality is no longer available.');
    }
  });

  it('LIVE TEST 2 (PHOTO) — https://www.tiktok.com/@odreyyysss/photo/7601179149285199122', async () => {
    // Step 1: Extract photo metadata & images via POST /api/download
    const extractRes = await postDownloadApi({ url: PHOTO_TEST_URL });
    assert.equal(extractRes.status, 200);
    const data = extractRes.json;

    assert.equal(data.success, true);
    assert.equal(data.platform, 'tiktok');
    assert.equal(data.username, 'odreyyysss');
    assert.equal(data.type, 'photo');
    assert.ok(Array.isArray(data.images) && data.images.length >= 1, 'Photo images array must be non-empty');

    // Verify no SaveTik or SnapCDN URLs leak to frontend
    const serialized = JSON.stringify(data);
    assert.ok(!serialized.includes('savetik.co'), 'SaveTik domain must never leak to frontend');
    assert.ok(!serialized.includes('snapcdn.app'), 'SnapCDN domain must never leak to frontend');

    console.log('[LIVE PHOTO EXTRACT RESULT]:', JSON.stringify({
      status: extractRes.status,
      platform: data.platform,
      username: data.username,
      type: data.type,
      imagesCount: data.images.length,
      images: data.images,
      downloads: data.downloads,
    }, null, 2));

    // Step 2: Download Photo 1 via POST /api/download
    const photoDl1 = await postDownloadApi({
      url: PHOTO_TEST_URL,
      quality: 'photo',
      index: 0,
    });
    assert.equal(photoDl1.status, 200);
    assert.equal(photoDl1.headers.get('content-type'), 'image/jpeg');

    const cd1 = photoDl1.headers.get('content-disposition') || '';
    const file1 = photoDl1.headers.get('x-display-filename') || '';
    assert.match(
      cd1,
      /^attachment; filename="mdy\.web\.id\/odreyyysss\/[A-Za-z0-9]{8}\.jpg"$/
    );
    // Verify JPEG magic bytes (FF D8 FF)
    assert.ok(photoDl1.buffer.length > 5000, 'Downloaded photo must be > 5 KB');
    assert.equal(photoDl1.buffer[0], 0xff);
    assert.equal(photoDl1.buffer[1], 0xd8);
    assert.equal(photoDl1.buffer[2], 0xff);

    // Step 3: Download again via stream proxy URL to verify each download gets its own unique random filename
    const streamRes = await fetch(`${apiBaseUrl}${data.images[0]}`);
    assert.equal(streamRes.status, 200);
    const file2 = streamRes.headers.get('x-display-filename') || '';
    assert.match(file2, /^mdy\.web\.id\/odreyyysss\/[A-Za-z0-9]{8}\.jpg$/);
    assert.notEqual(file1, file2, 'Each photo download must receive a distinct random 8-char filename');

    console.log('[LIVE PHOTO DOWNLOAD VERIFIED]:', {
      contentType: photoDl1.headers.get('content-type'),
      contentDisposition: cd1,
      firstDownloadFilename: file1,
      secondDownloadFilename: file2,
      bytesReceived: photoDl1.buffer.length,
    });
  });

  it('Security & Error Handling: Rejects non-TikTok URLs, SSRF vectors, and handles provider failures cleanly', async () => {
    appInstance.rateLimiter.reset();

    const invalidUrls = [
      '',
      'not-a-url',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'data:text/plain;base64,SGVsbG8=',
      'http://localhost:8080/@user/video/123',
      'http://127.0.0.1/@user/video/123',
      'http://192.168.1.1/@user/video/123',
      'http://169.254.169.254/latest/meta-data/',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://evil-tiktok.com/@user/video/123456',
      'https://www.tiktok.com/',
    ];

    for (const bad of invalidUrls) {
      const res = await postDownloadApi({ url: bad });
      assert.equal(res.status, 400, `Expected 400 for invalid TikTok URL: ${bad}`);
      assert.equal(res.json.success, false);
      assert.equal(res.json.error.code, 'INVALID_URL');
      assert.equal(res.json.error.message, 'Please enter a valid TikTok URL.');
    }

    // Test provider failure simulation -> returns PROVIDER_ERROR without leaking stack traces
    const failingProvider = new SavetikProvider({
      httpRequester: async () => {
        throw new Error('Internal socket ECONNRESET savetik upstream');
      },
    });
    const failApp = createAppServer({
      startWorkers: false,
      savetikProvider: failingProvider,
    });
    await new Promise(resolve => failApp.server.listen(0, '127.0.0.1', resolve));
    const failPort = failApp.server.address().port;

    try {
      const failRes = await fetch(`http://127.0.0.1:${failPort}/api/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Connection: 'close' },
        body: JSON.stringify({ url: VIDEO_TEST_URL }),
      });
      assert.equal(failRes.status, 502);
      const failJson = await failRes.json();
      assert.equal(failJson.success, false);
      assert.equal(failJson.error.code, 'PROVIDER_ERROR');
      assert.equal(failJson.error.message, 'Unable to process this TikTok URL right now.');
      assert.ok(!JSON.stringify(failJson).includes('ECONNRESET'));
    } finally {
      await failApp.close();
    }
  });
});
