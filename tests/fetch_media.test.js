'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { isSafeUrl, fetchMediaService } = require('../src/providers/fetch_media');
const { youtubeProvider } = require('../src/providers/youtube');
const { createAppServer } = require('../src/server');

test('Fetch Media & YouTube Verification Suite', async (t) => {
  let appInstance;
  let baseUrl;

  t.before(async () => {
    appInstance = createAppServer({ startWorkers: false });
    await new Promise((resolve) => appInstance.server.listen(0, '127.0.0.1', resolve));
    const port = appInstance.server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  t.after(async () => {
    if (appInstance?.server) {
      await new Promise((resolve) => appInstance.server.close(resolve));
    }
  });

  await t.test('Fetch Media: SSRF & URL safety protection', () => {
    assert.equal(isSafeUrl('http://localhost:3000'), false);
    assert.equal(isSafeUrl('http://127.0.0.1:8080'), false);
    assert.equal(isSafeUrl('http://192.168.1.10'), false);
    assert.equal(isSafeUrl('http://10.0.0.1'), false);
    assert.equal(isSafeUrl('http://169.254.169.254/latest/meta-data'), false);
    assert.equal(isSafeUrl('javascript:alert(1)'), false);
    assert.equal(isSafeUrl('file:///etc/passwd'), false);
    assert.equal(isSafeUrl('https://example.com/video'), true);
    assert.equal(isSafeUrl('https://peachr.tv/s/1d31443'), true);
  });

  await t.test('Fetch Media: Browser sniffer engine availability', () => {
    assert.equal(fetchMediaService.isAvailable(), true);
  });

  await t.test('Fetch Media: API endpoint rejects unsafe URLs', async () => {
    const res = await fetch(`${baseUrl}/api/fetch-media/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:8080' }),
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error.code, 'INVALID_URL');
  });

  await t.test('YouTube: Download and merge verification with yt-dlp + FFmpeg', async () => {
    // Me at the zoo (19s standard public video)
    const dl = await youtubeProvider.downloadMediaFile('https://www.youtube.com/watch?v=jNQXAC9IVRw', '720p', 'mp4');
    assert.ok(dl.filePath, 'Downloaded file path must exist');
    assert.equal(dl.contentType, 'video/mp4');
    assert.ok(dl.size > 100_000, `Size must be > 100KB (actual: ${dl.size})`);
    
    // Cleanup temporary file
    const fs = require('node:fs');
    if (fs.existsSync(dl.filePath)) {
      fs.unlinkSync(dl.filePath);
    }
  });

  await t.test('YouTube: MP3 audio extraction verification', async () => {
    const audioDl = await youtubeProvider.downloadMediaFile('https://www.youtube.com/watch?v=jNQXAC9IVRw', 'mp3', 'mp3');
    assert.ok(audioDl.filePath, 'Audio file path must exist');
    assert.equal(audioDl.contentType, 'audio/mpeg');
    assert.ok(audioDl.size > 50_000, `Audio size must be > 50KB (actual: ${audioDl.size})`);

    const fs = require('node:fs');
    if (fs.existsSync(audioDl.filePath)) {
      fs.unlinkSync(audioDl.filePath);
    }
  });
});
