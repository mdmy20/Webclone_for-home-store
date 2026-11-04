'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { getWorkerForSource, isYtDlpAllowed } = require('../src/adapters/router');
const youtubeWorker = require('../src/worker/youtube.worker');
const tiktokWorker = require('../src/worker/tiktok.worker');
const instagramWorker = require('../src/worker/instagram.worker');
const { RateLimiter, hashClientIp } = require('../src/security');

test('Worker Router & Strict Engine Isolation Suite', async t => {
  await t.test('Router: Maps source to correct worker', () => {
    assert.equal(getWorkerForSource('tiktok'), 'tiktok');
    assert.equal(getWorkerForSource('tiktok-account'), 'tiktok');
    assert.equal(getWorkerForSource('instagram'), 'instagram');
    assert.equal(getWorkerForSource('threads'), 'instagram');
    assert.equal(getWorkerForSource('peachr'), 'fetch');
    assert.equal(getWorkerForSource('fetch'), 'fetch');
    assert.equal(getWorkerForSource('youtube'), 'youtube');
    assert.equal(getWorkerForSource('x'), 'youtube');
    assert.equal(getWorkerForSource('reddit'), 'youtube');
    assert.equal(getWorkerForSource('facebook'), 'youtube');
    assert.equal(getWorkerForSource('other'), 'youtube');
  });

  await t.test('Router: Strict yt-dlp permission control', () => {
    assert.equal(isYtDlpAllowed('tiktok'), false);
    assert.equal(isYtDlpAllowed('tiktok-account'), false);
    assert.equal(isYtDlpAllowed('instagram'), false);
    assert.equal(isYtDlpAllowed('threads'), false);
    assert.equal(isYtDlpAllowed('peachr'), false);
    assert.equal(isYtDlpAllowed('fetch'), false);
    assert.equal(isYtDlpAllowed('youtube'), true);
    assert.equal(isYtDlpAllowed('x'), true);
    assert.equal(isYtDlpAllowed('reddit'), true);
    assert.equal(isYtDlpAllowed('facebook'), true);
    assert.equal(isYtDlpAllowed('other'), true);
  });

  await t.test('YouTube Worker: Strictly rejects yt-dlp on TikTok & Instagram sources', async () => {
    const fakeJob = {
      id: 'job_test_security_1',
      source: 'tiktok',
      normalized_url: 'https://www.tiktok.com/@test/video/12345',
      container: 'mp4',
    };

    await assert.rejects(
      () => youtubeWorker.downloadWithYtDlp(fakeJob, {}, 'C:\\tmp', {}),
      err => {
        assert.match(err.message, /strictly prohibited for source: tiktok/);
        return true;
      }
    );

    const fakeIgJob = {
      id: 'job_test_security_2',
      source: 'instagram',
      normalized_url: 'https://www.instagram.com/p/12345',
      container: 'mp4',
    };

    await assert.rejects(
      () => youtubeWorker.downloadWithYtDlp(fakeIgJob, {}, 'C:\\tmp', {}),
      err => {
        assert.match(err.message, /strictly prohibited for source: instagram/);
        return true;
      }
    );
  });

  await t.test('Security Rule: argon2 and hashClientIp NEVER present in any worker code', () => {
    const workerFiles = [
      path.join(__dirname, '../src/worker.js'),
      path.join(__dirname, '../src/worker/tiktok.worker.js'),
      path.join(__dirname, '../src/worker/instagram.worker.js'),
      path.join(__dirname, '../src/worker/youtube.worker.js'),
      path.join(__dirname, '../src/worker/common.js'),
    ];

    for (const file of workerFiles) {
      assert.ok(fs.existsSync(file), `Worker file must exist: ${file}`);
      const content = fs.readFileSync(file, 'utf8');

      // Check that argon2 is not required or imported
      assert.ok(
        !/require\s*\(\s*['"]argon2['"]\s*\)/i.test(content),
        `argon2 must never be required in ${path.basename(file)}`
      );

      // Check that hashClientIp is not called or required in workers
      assert.ok(
        !/\bhashClientIp\s*\(/i.test(content),
        `hashClientIp must never be called in worker ${path.basename(file)}`
      );
    }
  });

  await t.test('Security Rule: hashClientIp is isolated in security.js for RateLimiter only', () => {
    const ip = '203.0.113.195';
    const hashed = hashClientIp(ip);
    assert.ok(typeof hashed === 'string' && hashed.length > 0);

    const limiter = new RateLimiter(60_000);
    const r1 = limiter.check(hashed, 5);
    assert.equal(r1.allowed, true);
  });
});
