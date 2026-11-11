'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { ThreadsExtractor } = require('../src/extractors/threads.extractor');
const { XExtractor } = require('../src/extractors/x.extractor');
const { AppError } = require('../src/errors');

test('Threads & X.com Platform Support + Navigation UI Verification', async (t) => {
  const threadsExt = new ThreadsExtractor();
  const xExt = new XExtractor();

  // Test cases supplied by user
  const threadsTest1 = 'https://www.threads.com/share/BAlubk5pU6';
  const threadsTest2 = 'https://www.threads.com/share/_pWuc5991';
  const xTest = 'https://x.com/ibrahimkcrn/status/2120150260643398129?a=QjuDE5Stjs-bNASjje4&s=46';

  await t.test('1. Threads URL Recognition & Share Redirects', async () => {
    // Both share links must be detected
    assert.equal(threadsExt.detect(threadsTest1), true, 'threadsTest1 must be detected');
    assert.equal(threadsExt.detect(threadsTest2), true, 'threadsTest2 must be detected');

    // Canonical resolution of share redirects
    const resolved1 = await threadsExt.resolve(threadsTest1);
    assert.match(resolved1, /threads\.(?:net|com)\/@baotran\.311\/post\/DflmNE4kzjC/, 'threadsTest1 must resolve to canonical post URL');

    const resolved2 = await threadsExt.resolve(threadsTest2);
    assert.match(resolved2, /threads\.(?:net|com)\/@crispcyx\/post\/Dfk2LmBkwlb/, 'threadsTest2 must resolve to canonical post URL');
  });

  await t.test('2. Threads Test 2: Public Media Extraction (Highest Quality Video)', async () => {
    const result = await threadsExt.extract(threadsTest2);

    assert.equal(result.success, true, 'Extraction must be successful');
    assert.equal(result.platform, 'threads');
    assert.equal(result.type, 'video');
    assert.ok(result.username, 'Must include author handle');
    assert.ok(result.items.length >= 1, 'Must contain at least 1 media item');
    assert.ok(result.qualities.length >= 1, 'Must contain available qualities');
    assert.ok(result.downloads.hd, 'Must contain HD MP4 download proxy link');
    assert.match(result.downloads.hd, /\/api\/download\/stream\/[A-Za-z0-9_-]+/);

    // Verify upstream video stream is accessible and returns valid MP4
    const token = result.downloads.hd.replace('/api/download/stream/', '');
    const streamEntry = threadsExt.registry.getStream(token);
    assert.ok(streamEntry, 'Stream token must be registered in extractor registry');
    assert.ok(streamEntry.targetUrl, 'Target upstream URL must be present');

    const headRes = await fetch(streamEntry.targetUrl, { method: 'HEAD' });
    assert.equal(headRes.status, 200, 'Upstream video must return HTTP 200');
    assert.equal(headRes.headers.get('content-type'), 'video/mp4', 'Upstream video must be video/mp4');
    const bytes = Number(headRes.headers.get('content-length')) || 0;
    assert.ok(bytes > 1_000_000, `Video must be substantial MP4 size, got ${bytes} bytes`);
  });

  await t.test('3. Threads Test 1: Audience-Restricted Post Handling', async () => {
    let thrownError = null;
    try {
      await threadsExt.extract(threadsTest1);
    } catch (err) {
      thrownError = err;
    }

    assert.ok(thrownError, 'Restricted post must throw an informative error');
    assert.ok(thrownError instanceof AppError, 'Must be instance of AppError');
    assert.equal(thrownError.code, 'MEDIA_RESTRICTED');
    assert.equal(thrownError.status, 403);
    assert.match(thrownError.message, /unavailable/i);
  });

  await t.test('4. X.com Extraction: Query Params, Video Qualities & Highest Resolution', async () => {
    // Detect with query parameters
    assert.equal(xExt.detect(xTest), true, 'X test URL with query parameters must be detected');

    const tweetId = xExt.getTweetId(xTest);
    assert.equal(tweetId, '2120150260643398129', 'Must extract status ID correctly without query params');

    const result = await xExt.extract(xTest);
    assert.equal(result.success, true);
    assert.equal(result.platform, 'x');
    assert.equal(result.type, 'video');
    assert.equal(result.username, '@ibrahimkcrn');
    assert.ok(result.qualities.length >= 2, 'Must provide multiple qualities');
    assert.ok(result.downloads.hd, 'Must provide HD MP4 download option');

    // Verify upstream stream returns HTTP 200 valid MP4
    const token = result.downloads.hd.replace('/api/download/stream/', '');
    const streamEntry = xExt.registry.getStream(token);
    assert.ok(streamEntry, 'Stream token must be registered');
    assert.ok(streamEntry.targetUrl, 'Target video URL must be present');

    const headRes = await fetch(streamEntry.targetUrl, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('content-type'), 'video/mp4');
    const bytes = Number(headRes.headers.get('content-length')) || 0;
    assert.ok(bytes > 100_000, `X video must be valid MP4 size, got ${bytes} bytes`);
  });

  await t.test('5. Navigation UI Verification (Desktop Topnav & Mobile Category Bar)', () => {
    const htmlPath = path.resolve(__dirname, '../public/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    // Desktop Navigation
    const navDownloaderMatch = html.match(/<a[^>]+id=["']navDownloader["'][^>]*>([\s\S]*?)<\/a>/i);
    assert.ok(navDownloaderMatch, 'Desktop #navDownloader must exist');
    const navDownloaderContent = navDownloaderMatch[1];
    assert.ok(!navDownloaderContent.includes('<svg'), 'Desktop #navDownloader must NOT contain an icon');
    assert.ok(!navDownloaderContent.includes('⚡'), 'Desktop #navDownloader must NOT contain ⚡');
    assert.ok(navDownloaderContent.includes('Downloader'), 'Desktop #navDownloader must contain text "Downloader"');

    const navFetchMatch = html.match(/<a[^>]+id=["']navFetch["'][^>]*>([\s\S]*?)<\/a>/i);
    assert.ok(navFetchMatch, 'Desktop #navFetch must exist');
    const navFetchContent = navFetchMatch[1];
    assert.ok(!navFetchContent.includes('<svg'), 'Desktop #navFetch must NOT contain an icon');
    assert.ok(!navFetchContent.includes('🛰️') && !navFetchContent.includes('📡'), 'Desktop #navFetch must NOT contain satellite emoji');
    assert.ok(navFetchContent.includes('Fetch Media'), 'Desktop #navFetch must contain text "Fetch Media"');
    assert.ok(navFetchContent.includes('NEW'), 'Desktop #navFetch must preserve NEW badge');

    // Mobile Category Bar
    const mobDownloaderMatch = html.match(/<a[^>]+id=["']mobPillDownloader["'][^>]*>([\s\S]*?)<\/a>/i);
    assert.ok(mobDownloaderMatch, 'Mobile #mobPillDownloader must exist');
    assert.ok(!mobDownloaderMatch[1].includes('⚡'), 'Mobile #mobPillDownloader must NOT contain ⚡');
    assert.ok(mobDownloaderMatch[1].includes('Downloader'), 'Mobile #mobPillDownloader must contain "Downloader"');

    const mobFetchMatch = html.match(/<a[^>]+id=["']mobPillFetch["'][^>]*>([\s\S]*?)<\/a>/i);
    assert.ok(mobFetchMatch, 'Mobile #mobPillFetch must exist');
    assert.ok(!mobFetchMatch[1].includes('🛰️') && !mobFetchMatch[1].includes('📡'), 'Mobile #mobPillFetch must NOT contain satellite emoji');
    assert.ok(mobFetchMatch[1].includes('Fetch Media'), 'Mobile #mobPillFetch must contain "Fetch Media"');
    assert.ok(mobFetchMatch[1].includes('NEW'), 'Mobile #mobPillFetch must preserve NEW badge');

    // Video menu must retain clapperboard icon
    const mobVideoMatch = html.match(/<a[^>]+id=["']mobPillVideo["'][^>]*>([\s\S]*?)<\/a>/i);
    assert.ok(mobVideoMatch, 'Mobile #mobPillVideo must exist');
    assert.ok(mobVideoMatch[1].includes('🎬'), 'Mobile #mobPillVideo MUST keep clapperboard icon');

    // Platform icons on Downloader page must remain intact
    const platformPickerMatch = html.match(/<div class=["']platform-picker["'][\s\S]*?<\/div>/);
    assert.ok(platformPickerMatch, 'Platform picker must be preserved');
    assert.ok(html.includes('data-platform="x"'), 'X platform button must be preserved');
    assert.ok(html.includes('data-platform="threads"'), 'Threads platform button must be preserved');
    assert.ok(html.includes('data-platform="tiktok"'), 'TikTok platform button must be preserved');
    assert.ok(html.includes('data-platform="youtube"'), 'YouTube platform button must be preserved');
    assert.ok(html.includes('data-platform="instagram"'), 'Instagram platform button must be preserved');
  });
});
