'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const { isPeachrUrl, analyzePeachr, logFetch } = require('../src/providers/peachrProvider');
const { createAppServer } = require('../src/server');
const config = require('../src/config');

test('Downloader Fetch & Peachr.tv Production Suite', async t => {
  await t.test('Peachr: URL validation', () => {
    assert.equal(isPeachrUrl('https://peachr.tv/s/1d31443'), true);
    assert.equal(isPeachrUrl('https://peachr.tv/watch/soulfulchillyjaguarundi'), true);
    assert.equal(isPeachrUrl('http://peachr.tv/s/abc1234'), true);
    assert.equal(isPeachrUrl('https://www.tiktok.com/@test/video/123'), false);
    assert.equal(isPeachrUrl('https://www.instagram.com/p/123'), false);
    assert.equal(isPeachrUrl('https://www.youtube.com/watch?v=123'), false);
    assert.equal(isPeachrUrl(''), false);
  });

  await t.test('Peachr: Metadata extraction and signed variant resolution for https://peachr.tv/s/1d31443', async () => {
    const result = await analyzePeachr('https://peachr.tv/s/1d31443');
    assert.equal(result.status, 'success');
    assert.ok(result.data, 'result.data should exist');

    const data = result.data;
    assert.match(data.title, /Big Tits, Boobs, Tits/i);
    assert.equal(data.author, 'jennycosplay');
    assert.equal(data.duration, '0:30');
    assert.ok(data.thumbnail && data.thumbnail.startsWith('https://'), 'thumbnail should be a valid HTTPS URL');
    assert.ok(Array.isArray(data.variants) && data.variants.length >= 3, 'should contain at least 3 variants (Original, HD, SD)');

    const origVariant = data.variants.find(v => v.id === 'original');
    assert.ok(origVariant, 'original variant should exist');
    assert.equal(origVariant.format, 'mp4');
    assert.equal(origVariant.quality, 'ORIGINAL');
    assert.ok(origVariant.url && origVariant.url.startsWith('https://'), 'variant url should be HTTPS');

    const hdVariant = data.variants.find(v => v.id === '1080p');
    assert.ok(hdVariant, '1080p variant should exist');
    assert.equal(hdVariant.format, 'mp4');
    assert.equal(hdVariant.quality, '1080p');
    assert.ok(hdVariant.url && hdVariant.url.startsWith('https://'), 'variant url should be HTTPS');

    const sdVariant = data.variants.find(v => v.id === '480p');
    assert.ok(sdVariant, '480p variant should exist');
    assert.equal(sdVariant.format, 'mp4');
    assert.equal(sdVariant.quality, '480p');

    // Also test direct watch URL
    const watchResult = await analyzePeachr('https://peachr.tv/watch/soulfulchillyjaguarundi');
    assert.equal(watchResult.status, 'success');
    assert.ok(watchResult.data.variants.length >= 3, 'watch URL must resolve at least 3 variants');
  });

  await t.test('Downloader Fetch: Server API /api/v1/fetch/analyze & /api/v1/fetch/download', async () => {
    const appInstance = createAppServer({ startWorkers: false });

    await new Promise((resolve, reject) => {
      appInstance.server.listen(0, '127.0.0.1', err => (err ? reject(err) : resolve()));
    });

    const port = appInstance.server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. Analyze Peachr test URL
      const analyzeRes = await fetch(`${baseUrl}/api/v1/fetch/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://peachr.tv/s/1d31443' }),
      });

      assert.equal(analyzeRes.status, 200);
      const json = await analyzeRes.json();
      assert.equal(json.status, 'success');
      assert.match(json.data.title, /Big Tits, Boobs, Tits/i);
      assert.equal(json.data.author, 'jennycosplay');
      assert.equal(json.data.duration, '0:30');
      assert.ok(json.data.variants.length >= 2);

      // Select SD or HD variant
      const targetVariant = json.data.variants.find(v => v.id === '480p') || json.data.variants[0];

      // 2. HEAD request to verify download headers
      const headRes = await fetch(
        `${baseUrl}/api/v1/fetch/download?url=${encodeURIComponent(targetVariant.url)}&filename=${encodeURIComponent(
          targetVariant.filename
        )}`,
        { method: 'HEAD' }
      );
      assert.equal(headRes.status, 200);
      assert.match(headRes.headers.get('content-type'), /video\/mp4/i);
      assert.match(headRes.headers.get('content-disposition'), /attachment;\s*filename=/i);

      // 3. GET request to verify download stream
      const dlRes = await fetch(
        `${baseUrl}/api/v1/fetch/download?url=${encodeURIComponent(targetVariant.url)}&filename=${encodeURIComponent(
          targetVariant.filename
        )}`
      );
      assert.equal(dlRes.status, 200);
      assert.match(dlRes.headers.get('content-type'), /video\/mp4/i);
      const buf = Buffer.from(await dlRes.arrayBuffer());
      assert.ok(buf.length > 50_000, 'downloaded MP4 buffer should be substantial');

      // Check MP4 header signature (ftyp)
      const ftypIdx = buf.indexOf(Buffer.from('ftyp'));
      assert.ok(ftypIdx !== -1 && ftypIdx <= 8, 'downloaded file should be a valid MP4 with ftyp box');
    } finally {
      await appInstance.close();
    }
  });

  await t.test('Logging: Verifies storage/logs/fetch.log is written', () => {
    const logPath = path.join(config.rootDir, 'storage', 'logs', 'fetch.log');
    assert.ok(fs.existsSync(logPath), `fetch.log must exist at ${logPath}`);
    const content = fs.readFileSync(logPath, 'utf8');
    assert.match(content, /Peachr analysis/i);
    assert.match(content, /1d31443/i);
  });
});
