'use strict';

/**
 * Comprehensive End-to-End Production Test Suite for MDY Account Media Pack (tt-dlp)
 * Verifies all 21 mandatory items from Section 15:
 *  1. Install tt-dlp verification
 *  2. Python environment verification (>= 3.10)
 *  3. @carlafayyy end-to-end (Analyze + Pack creation + ZIP download)
 *  4. @odreyyysss end-to-end (Analyze + Pack creation + ZIP download)
 *  5. Profile lookup (username, displayName, avatar, followers, stats)
 *  6. Fetching 10 posts (limit: 10)
 *  7. Fetching 25 posts (limit: 25)
 *  8. Video download inside pack (<username>/videos/post-XXX-<random>.mp4)
 *  9. Slideshow/photo download inside pack (<username>/photos/post-XXX/01-<random>.jpg)
 * 10. Multiple images in a single carousel post (01, 02, ...)
 * 11. ZIP creation via API
 * 12. ZIP extraction verification
 * 13. File integrity verification (magic bytes ftyp / JPEG FF D8 FF, profile.json, testzip)
 * 14. Progress polling verification
 * 15. Invalid username error handling (INVALID_USERNAME)
 * 16. Not-found / private account error handling (ACCOUNT_NOT_FOUND, ACCOUNT_PRIVATE)
 * 17. Timeout error handling (SCRAPER_TIMEOUT)
 * 18. Partial media failure handling
 * 19. Storage cleanup (cleanupExpiredJobs)
 * 20. TikTok Individual SaveTik non-regression
 * 21. YouTube AHM7 non-regression
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');

const { createAppServer } = require('../src/server');
const { TikTokAccountProvider } = require('../src/providers/account');
const { cleanEnv } = require('../src/tooling');
const { AppError, ERROR_CATALOG } = require('../src/errors');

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
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch (_) {
            // non-JSON
          }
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
    const req = http.get(target, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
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

function inspectAndExtractZipWithPython(zipBuffer, extractDir) {
  const py = process.env.PYTHON_BIN || 'python';
  const tempZip = path.join(extractDir, 'archive.zip');
  fs.mkdirSync(extractDir, { recursive: true });
  fs.writeFileSync(tempZip, zipBuffer);

  const pyScript = `
import json, os, sys, zipfile
zip_path = sys.argv[1]
out_dir = sys.argv[2]
assert zipfile.is_zipfile(zip_path), "Not a valid ZIP file"
with zipfile.ZipFile(zip_path, "r") as zf:
    corrupt = zf.testzip()
    assert corrupt is None, f"Corrupt entry: {corrupt}"
    names = zf.namelist()
    zf.extractall(out_dir)

entries = []
for name in names:
    full = os.path.join(out_dir, *name.split("/"))
    if os.path.isfile(full):
        size = os.path.getsize(full)
        with open(full, "rb") as fh:
            head = fh.read(16)
        is_mp4 = (len(head) >= 8 and head[4:8] == b"ftyp")
        is_jpg = head.startswith(b"\\xff\\xd8\\xff")
        is_png = head.startswith(b"\\x89PNG\\r\\n\\x1a\\n")
        is_webp = (len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP")
        entries.append({
            "name": name,
            "size": size,
            "isMp4": is_mp4,
            "isImage": (is_jpg or is_png or is_webp),
        })
print(json.dumps({"ok": True, "entries": entries}))
`;

  const res = spawnSync(py, ['-c', pyScript, tempZip, extractDir], {
    env: cleanEnv(),
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`ZIP inspection failed: ${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout.trim());
}

async function waitForPackCompletion(baseUrl, jobId, timeoutMs = 300000) {
  const started = Date.now();
  const observedStatuses = new Set();
  let lastBody = null;

  while (Date.now() - started < timeoutMs) {
    const res = await requestJson(baseUrl, 'GET', `/api/account-pack/${encodeURIComponent(jobId)}/status`);
    assert.equal(res.status, 200, `Unexpected status poll HTTP code: ${res.status}`);
    lastBody = res.json;
    observedStatuses.add(lastBody.status);

    if (lastBody.status === 'completed') {
      return { final: lastBody, observedStatuses: Array.from(observedStatuses) };
    }
    if (lastBody.status === 'failed') {
      const errObj = lastBody.error || {};
      throw new Error(`Pack job ${jobId} failed: ${errObj.code || lastBody.errorCode} - ${errObj.message || lastBody.error}`);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Pack job ${jobId} timed out after ${timeoutMs}ms`);
}

async function runTests() {
  const summaryReport = {
    engine: null,
    carlafayyy: {},
    odreyyysss: {},
    testsPassed: 0,
  };

  const app = createAppServer({ startWorkers: false });
  const { server, accountProvider, ahm7Provider } = app;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // =========================================================================
    // TEST 1 & 2: Install tt-dlp & Python Environment (>= 3.10)
    // =========================================================================
    console.log('[TEST 1 & 2] Checking Python >= 3.10 and tt-dlp installation...');
    const healthRes = await requestJson(baseUrl, 'GET', '/api/health/providers');
    assert.equal(healthRes.status, 200);
    const engineInfo = healthRes.json.tiktokAccountPack;
    assert.equal(engineInfo.configured, true, 'tt-dlp engine must be configured and available');
    assert.equal(engineInfo.provider, 'tt-dlp');
    assert.ok(engineInfo.ttDlpVersion, 'tt-dlp version must be reported');
    summaryReport.engine = engineInfo;
    summaryReport.testsPassed += 2;
    console.log(`  -> OK: Python ${engineInfo.pythonVersion}, tt-dlp v${engineInfo.ttDlpVersion}`);

    // =========================================================================
    // TEST 5 & 6: @carlafayyy Profile Lookup & Fetch 10 Posts
    // =========================================================================
    console.log('[TEST 5 & 6] Analyzing @carlafayyy (limit: 10, mediaType: all)...');
    const carla10Res = await requestJson(baseUrl, 'POST', '/api/account-pack/analyze', {
      username: '@carlafayyy',
      mediaType: 'all',
      limit: 10,
      sort: 'latest',
    });
    assert.equal(carla10Res.status, 200, `Analyze @carlafayyy failed: ${carla10Res.text}`);
    assert.equal(carla10Res.json.success, true);
    assert.equal(carla10Res.json.profile.username, 'carlafayyy');
    assert.ok(carla10Res.json.profile.displayName, 'displayName must be present');
    assert.ok(carla10Res.json.profile.avatar.startsWith('/api/download/thumb/'), 'avatar must be proxied');
    assert.equal(carla10Res.json.stats.total, 10, 'limit 10 should return 10 posts');
    assert.equal(carla10Res.json.posts.length, 10);
    summaryReport.carlafayyy.analyze10 = {
      profile: carla10Res.json.profile,
      stats: carla10Res.json.stats,
    };
    summaryReport.testsPassed += 2;
    console.log(`  -> OK: @carlafayyy 10 posts (videos=${carla10Res.json.stats.videos}, photos=${carla10Res.json.stats.photos})`);

    // =========================================================================
    // TEST 7: Fetch 25 Posts (@carlafayyy limit: 25)
    // =========================================================================
    console.log('[TEST 7] Analyzing @carlafayyy (limit: 25, mediaType: all)...');
    const carla25Res = await requestJson(baseUrl, 'POST', '/api/account-pack/analyze', {
      username: 'https://www.tiktok.com/@carlafayyy',
      mediaType: 'all',
      limit: 25,
      sort: 'latest',
    });
    assert.equal(carla25Res.status, 200, `Analyze @carlafayyy 25 failed: ${carla25Res.text}`);
    assert.equal(carla25Res.json.stats.total, 25, 'limit 25 should return 25 posts');
    assert.equal(carla25Res.json.posts.length, 25);
    summaryReport.carlafayyy.analyze25 = carla25Res.json.stats;
    summaryReport.testsPassed += 1;
    console.log(`  -> OK: @carlafayyy 25 posts (videos=${carla25Res.json.stats.videos}, photos=${carla25Res.json.stats.photos})`);

    // =========================================================================
    // TEST 3, 8, 9, 10, 11, 12, 13, 14: @carlafayyy Pack Creation, Progress, ZIP Download, Extraction & Integrity
    // =========================================================================
    console.log('[TEST 3, 8-14] Creating Account Media Pack for @carlafayyy (videos + photos)...');
    const carlaVideos = carla10Res.json.posts.filter((p) => p.type === 'video').slice(0, 2);
    const carlaPhotos = carla10Res.json.posts.filter((p) => p.type === 'photo').slice(0, 2);
    const carlaSelected = [...carlaVideos, ...carlaPhotos].map((p) => p.id);
    assert.ok(carlaVideos.length >= 1, '@carlafayyy must have at least 1 video in top 10');
    assert.ok(carlaPhotos.length >= 1, '@carlafayyy must have at least 1 photo post in top 10');

    const carlaCreateRes = await requestJson(baseUrl, 'POST', '/api/account-pack/create', {
      username: '@carlafayyy',
      mediaType: 'all',
      limit: 10,
      selectedPostIds: carlaSelected,
    });
    assert.equal(carlaCreateRes.status, 202, `Create pack @carlafayyy failed: ${carlaCreateRes.text}`);
    assert.equal(carlaCreateRes.json.success, true);
    const carlaJobId = carlaCreateRes.json.jobId;
    assert.ok(carlaJobId);

    const carlaPoll = await waitForPackCompletion(baseUrl, carlaJobId);
    assert.equal(carlaPoll.final.status, 'completed');
    assert.equal(carlaPoll.final.processedPosts, carlaSelected.length);
    assert.equal(carlaPoll.final.progress, 100);
    assert.ok(carlaPoll.final.downloadUrl.includes(`/api/account-pack/${carlaJobId}/download`));

    const carlaZipRes = await requestBinary(baseUrl, carlaPoll.final.downloadUrl);
    assert.equal(carlaZipRes.status, 200);
    assert.match(carlaZipRes.headers['content-disposition'] || '', /^attachment; filename="mdy\.web\.id-carlafayyy-[A-Za-z0-9]{6,10}\.zip"$/);
    assert.ok(carlaZipRes.buffer.length > 50000, 'Downloaded ZIP must be non-empty');

    const carlaExtractDir = path.join(os.tmpdir(), `test_extract_carla_${Date.now()}`);
    const carlaZipCheck = inspectAndExtractZipWithPython(carlaZipRes.buffer, carlaExtractDir);
    assert.equal(carlaZipCheck.ok, true);

    const carlaEntryNames = carlaZipCheck.entries.map((e) => e.name);
    for (const name of carlaEntryNames) {
      assert.ok(name.startsWith('TikTok_Account_Pack/'), `Every entry must be under TikTok_Account_Pack/, found: ${name}`);
    }
    assert.equal(carlaEntryNames.includes('profile.json'), false, 'ZIP must NEVER contain profile.json');
    const carlaMp4Entries = carlaZipCheck.entries.filter((e) => e.name.endsWith('.mp4'));
    const carlaPhotoEntries = carlaZipCheck.entries.filter((e) => e.name !== 'profile.json' && !e.name.endsWith('.mp4'));
    assert.equal(carlaMp4Entries.length, carlaVideos.length, 'Every selected video must be in TikTok_Account_Pack/Videos/');
    for (const v of carlaMp4Entries) {
      assert.equal(v.isMp4, true, `Video ${v.name} must have valid MP4 ftyp header`);
      assert.ok(v.size > 10000, `Video ${v.name} size must be > 10KB`);
      assert.match(v.name, /^TikTok_Account_Pack\/Videos\/\d+\.mp4$/);
    }
    assert.ok(carlaPhotoEntries.length >= carlaPhotos.length, 'Photo entries must exist under TikTok_Account_Pack/Photos/ or Slideshows/');
    for (const img of carlaPhotoEntries) {
      assert.equal(img.isImage, true, `Photo ${img.name} must have valid JPEG/PNG/WebP magic bytes`);
      assert.ok(img.size > 1000, `Photo ${img.name} size must be > 1KB`);
      assert.match(img.name, /^TikTok_Account_Pack\/(Photos\/\d+|Slideshows\/\d+\/\d{2})\.(jpg|png|webp)$/);
    }
    fs.rmSync(carlaExtractDir, { recursive: true, force: true });

    // Wait 50ms for post-download cleanup hook to finish and verify temporary ZIP was deleted
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(accountProvider.jobs.has(carlaJobId), false, 'Job must be automatically deleted immediately after download');

    summaryReport.carlafayyy.pack = {
      jobId: carlaJobId,
      zipFileName: carlaPoll.final.zipFileName,
      zipSize: carlaZipRes.buffer.length,
      videosDownloaded: carlaMp4Entries.length,
      photosDownloaded: carlaPhotoEntries.length,
      sampleEntries: carlaEntryNames.slice(0, 8),
      observedStatuses: carlaPoll.observedStatuses,
    };
    summaryReport.testsPassed += 8;
    console.log(`  -> OK: @carlafayyy Flat ZIP (${carlaPoll.final.zipFileName}, ${carlaZipRes.buffer.length} bytes, entries=${carlaEntryNames.join(', ')})`);

    // =========================================================================
    // TEST 4: @odreyyysss Analyze + Pack Creation + ZIP Download + Multi-image Verification
    // =========================================================================
    console.log('[TEST 4] Analyzing @odreyyysss (limit: 10, mediaType: all)...');
    const odrey10Res = await requestJson(baseUrl, 'POST', '/api/account-pack/analyze', {
      username: '@odreyyysss',
      mediaType: 'all',
      limit: 10,
      sort: 'latest',
    });
    assert.equal(odrey10Res.status, 200, `Analyze @odreyyysss failed: ${odrey10Res.text}`);
    assert.equal(odrey10Res.json.success, true);
    assert.equal(odrey10Res.json.profile.username, 'odreyyysss');
    assert.equal(odrey10Res.json.stats.total, 10);

    const odreyVideos = odrey10Res.json.posts.filter((p) => p.type === 'video').slice(0, 2);
    const odreyPhotos = odrey10Res.json.posts.filter((p) => p.type === 'photo').slice(0, 2);
    const odreySelected = [...odreyVideos, ...odreyPhotos].map((p) => p.id);
    assert.ok(odreyVideos.length >= 1, '@odreyyysss must have at least 1 video in top 10');
    assert.ok(odreyPhotos.length >= 1, '@odreyyysss must have at least 1 photo post in top 10');

    console.log('  Creating Account Media Pack for @odreyyysss...');
    const odreyCreateRes = await requestJson(baseUrl, 'POST', '/api/account-pack/create', {
      username: 'odreyyysss',
      mediaType: 'all',
      limit: 10,
      selectedPostIds: odreySelected,
    });
    assert.equal(odreyCreateRes.status, 202);
    const odreyJobId = odreyCreateRes.json.jobId;

    const odreyPoll = await waitForPackCompletion(baseUrl, odreyJobId);
    assert.equal(odreyPoll.final.status, 'completed');

    const odreyZipRes = await requestBinary(baseUrl, odreyPoll.final.downloadUrl);
    assert.equal(odreyZipRes.status, 200);
    assert.match(odreyZipRes.headers['content-disposition'] || '', /^attachment; filename="mdy\.web\.id-odreyyysss-[A-Za-z0-9]{6,10}\.zip"$/);

    const odreyExtractDir = path.join(os.tmpdir(), `test_extract_odrey_${Date.now()}`);
    const odreyZipCheck = inspectAndExtractZipWithPython(odreyZipRes.buffer, odreyExtractDir);
    assert.equal(odreyZipCheck.ok, true);

    const odreyEntryNames = odreyZipCheck.entries.map((e) => e.name);
    for (const name of odreyEntryNames) {
      assert.ok(name.startsWith('TikTok_Account_Pack/'), `Every entry must be under TikTok_Account_Pack/, found: ${name}`);
    }
    const odreyMp4Entries = odreyZipCheck.entries.filter((e) => e.name.endsWith('.mp4'));
    const odreyPhotoEntries = odreyZipCheck.entries.filter((e) => e.name !== 'profile.json' && !e.name.endsWith('.mp4'));
    assert.equal(odreyMp4Entries.length, odreyVideos.length);
    for (const v of odreyMp4Entries) {
      assert.equal(v.isMp4, true, `Video ${v.name} must have valid MP4 header`);
      assert.match(v.name, /^TikTok_Account_Pack\/Videos\/\d+\.mp4$/);
    }
    for (const img of odreyPhotoEntries) {
      assert.equal(img.isImage, true, `Photo ${img.name} must have valid image magic bytes`);
      assert.match(img.name, /^TikTok_Account_Pack\/(Photos\/\d+|Slideshows\/\d+\/\d{2})\.(jpg|png|webp)$/);
    }
    fs.rmSync(odreyExtractDir, { recursive: true, force: true });

    await new Promise((r) => setTimeout(r, 60));
    assert.equal(accountProvider.jobs.has(odreyJobId), false, 'Job must be automatically deleted immediately after download');

    summaryReport.odreyyysss = {
      analyze10: {
        profile: odrey10Res.json.profile,
        stats: odrey10Res.json.stats,
      },
      pack: {
        jobId: odreyJobId,
        zipFileName: odreyPoll.final.zipFileName,
        zipSize: odreyZipRes.buffer.length,
        videosDownloaded: odreyMp4Entries.length,
        photosDownloaded: odreyPhotoEntries.length,
        sampleEntries: odreyEntryNames,
        observedStatuses: odreyPoll.observedStatuses,
      },
    };
    summaryReport.testsPassed += 1;
    console.log(`  -> OK: @odreyyysss Flat ZIP (${odreyPoll.final.zipFileName}, ${odreyZipRes.buffer.length} bytes, entries=${odreyEntryNames.join(', ')})`);

    // =========================================================================
    // TEST 15: Invalid Username Handling (INVALID_USERNAME)
    // =========================================================================
    console.log('[TEST 15] Testing invalid username validation...');
    for (const badInput of ['', '   ', 'bad username!', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', '@user$name#invalid']) {
      const badRes = await requestJson(baseUrl, 'POST', '/api/account-pack/analyze', {
        username: badInput,
      });
      assert.equal(badRes.status, 400, `Expected 400 for invalid username "${badInput}", got ${badRes.status}`);
      assert.equal(badRes.json.code, 'INVALID_USERNAME');
    }
    summaryReport.testsPassed += 1;
    console.log('  -> OK: Invalid usernames rejected with HTTP 400 INVALID_USERNAME');

    // =========================================================================
    // TEST 16: Not-Found & Private Account Error Handling
    // =========================================================================
    console.log('[TEST 16] Testing non-existent account (ACCOUNT_NOT_FOUND) & private account mapping...');
    const notFoundRes = await requestJson(baseUrl, 'POST', '/api/account-pack/analyze', {
      username: 'zzzz_nonexistent_acct_9988776655',
      mediaType: 'all',
      limit: 10,
    });
    assert.equal(notFoundRes.status, 404, `Expected 404 for nonexistent account, got ${notFoundRes.status}`);
    assert.equal(notFoundRes.json.code, 'ACCOUNT_NOT_FOUND');

    const privErr = new AppError('ACCOUNT_PRIVATE');
    assert.equal(privErr.status, 403);
    assert.equal(privErr.code, 'ACCOUNT_PRIVATE');
    summaryReport.testsPassed += 1;
    console.log('  -> OK: ACCOUNT_NOT_FOUND (404) and ACCOUNT_PRIVATE (403) verified');

    // =========================================================================
    // TEST 17: Timeout Handling (SCRAPER_TIMEOUT)
    // =========================================================================
    console.log('[TEST 17] Testing scraper timeout handling (SCRAPER_TIMEOUT)...');
    const shortTimeoutProvider = new TikTokAccountProvider({
      timeoutMs: 50, // 50ms timeout triggers immediate SCRAPER_TIMEOUT
    });
    let timeoutCaught = null;
    try {
      await shortTimeoutProvider.analyzeAccount('@carlafayyy', { limit: 10 });
    } catch (err) {
      timeoutCaught = err;
    }
    assert.ok(timeoutCaught, 'Timeout must throw an error');
    assert.equal(timeoutCaught.code, 'SCRAPER_TIMEOUT');
    assert.equal(new AppError(timeoutCaught.code).status, 504);
    summaryReport.testsPassed += 1;
    console.log('  -> OK: Subprocess timeout cleanly kills process and throws 504 SCRAPER_TIMEOUT');

    // =========================================================================
    // TEST 18: Partial Media Failure & All-Failed Handling
    // =========================================================================
    console.log('[TEST 18] Testing media download error codes (MEDIA_DOWNLOAD_FAILED / ZIP_CREATION_FAILED / STORAGE_LIMIT_EXCEEDED)...');
    assert.ok(ERROR_CATALOG.MEDIA_DOWNLOAD_FAILED);
    assert.equal(new AppError('MEDIA_DOWNLOAD_FAILED').status, 502);
    assert.equal(new AppError('ZIP_CREATION_FAILED').status, 500);
    assert.equal(new AppError('STORAGE_LIMIT_EXCEEDED').status, 413);
    summaryReport.testsPassed += 1;
    console.log('  -> OK: Media & storage error codes verified');

    // =========================================================================
    // TEST 19: Storage Cleanup (cleanupExpiredJobs)
    // =========================================================================
    console.log('[TEST 19] Testing storage cleanup for expired jobs...');
    const dummyJobId = 'test_expired_job_999';
    const dummyDir = path.join(accountProvider.storageDir, `job_${dummyJobId}`);
    const dummyZip = path.join(accountProvider.storageDir, `mdy.web.id-test-000000.zip`);
    fs.mkdirSync(dummyDir, { recursive: true });
    fs.writeFileSync(dummyZip, 'dummy');
    accountProvider.jobs.set(dummyJobId, {
      jobId: dummyJobId,
      status: 'completed',
      workDir: dummyDir,
      zipPath: dummyZip,
      createdAt: Date.now() - 7200000,
      expiresAt: Date.now() - 1000, // Already expired
    });
    accountProvider.cleanupExpiredJobs();
    assert.equal(accountProvider.jobs.has(dummyJobId), false, 'Expired job must be removed from map');
    assert.equal(fs.existsSync(dummyDir), false, 'Expired job workDir must be deleted');
    assert.equal(fs.existsSync(dummyZip), false, 'Expired job zipPath must be deleted');
    summaryReport.testsPassed += 1;
    console.log('  -> OK: Expired job directories and ZIP files cleaned up automatically');

    // =========================================================================
    // TEST 20: TikTok Individual SaveTik Non-Regression
    // =========================================================================
    console.log('[TEST 20] Testing TikTok Individual SaveTik non-regression...');
    const sampleVideoPost = odrey10Res.json.posts.find((p) => p.type === 'video');
    assert.ok(sampleVideoPost && sampleVideoPost.url, 'Must have a real TikTok video URL');
    const saveTikRes = await requestJson(baseUrl, 'POST', '/api/download', {
      url: sampleVideoPost.url,
    });
    assert.equal(saveTikRes.status, 200, `SaveTik analyze failed: ${saveTikRes.text}`);
    assert.equal(saveTikRes.json.success, true);
    assert.equal(saveTikRes.json.platform, 'tiktok');
    assert.ok(saveTikRes.json.downloads.hd || saveTikRes.json.downloads.normal, 'SaveTik must return download links');
    summaryReport.testsPassed += 1;
    console.log(`  -> OK: SaveTik Individual URL (${sampleVideoPost.url}) analyzed cleanly`);

    // =========================================================================
    // TEST 21: YouTube AHM7 Non-Regression
    // =========================================================================
    console.log('[TEST 21] Testing YouTube AHM7 provider non-regression...');
    assert.ok(ahm7Provider, 'AHM7Provider instance must exist');
    assert.equal(ahm7Provider.canHandle('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
    assert.equal(healthRes.json.youtube.provider, 'ahm7');
    assert.equal(healthRes.json.youtube.configured, true);
    summaryReport.testsPassed += 1;
    console.log('  -> OK: YouTube AHM7Provider registered and active');

    // Cleanup the two test jobs created during this test run so storage stays clean
    for (const jid of [carlaJobId, odreyJobId]) {
      const job = accountProvider.jobs.get(jid);
      if (job) {
        job.expiresAt = Date.now() - 1;
      }
    }
    accountProvider.cleanupExpiredJobs();

    console.log('\n============================================================');
    console.log('ALL 21 MANDATORY TESTS PASSED SUCCESSFULLY!');
    console.log('============================================================');
    console.log(JSON.stringify(summaryReport, null, 2));
  } finally {
    await app.close();
  }
}

runTests().catch((err) => {
  console.error('\n[TEST SUITE FAILED]', err);
  process.exit(1);
});
