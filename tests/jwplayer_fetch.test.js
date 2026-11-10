'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  isGenuineJwPlayerHtml,
  isJwPlayerUrl,
  detectMediaFormat,
  normalizeQuality,
  parseJwPlayerFromHtmlSync,
  extractJwPlayerFromHtml,
  analyzeJwPlayer,
} = require('../src/providers/jwplayer');

const {
  analyzeUniversalFetch,
  isJwplyrUrl,
  isPeachrUrl,
  isSafeUrl,
  parseJwPlayerHtml,
} = require('../src/providers/universalFetchProvider');

const { fetchMediaService } = require('../src/providers/fetch_media');
const { createAppServer } = require('../src/server');

test('JW Player Fetch Media Verification Suite', async t => {
  let appInstance;
  let baseUrl;

  t.before(async () => {
    appInstance = createAppServer({ startWorkers: false });
    await new Promise(resolve => appInstance.server.listen(0, '127.0.0.1', resolve));
    const port = appInstance.server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  t.after(async () => {
    if (appInstance?.server) {
      await new Promise(resolve => appInstance.server.close(resolve));
    }
  });

  // --------------------------------------------------------------------------
  // 1. JW Player Detection & Multi-Instance Tests
  // --------------------------------------------------------------------------
  await t.test('1. JW Player Detection: Genuine instance identification and setup parsing', () => {
    const htmlWithSetup = `
      <html>
      <head>
        <script src="https://ssl.p.jwpcdn.com/player/v/8.26.2/jwplayer.js"></script>
      </head>
      <body>
        <div id="player_container" class="jwplayer jw-reset"></div>
        <script>
        jwplayer("player_container").setup({
          title: "Sample 4K Stream",
          image: "https://example.com/poster.jpg",
          duration: 180,
          sources: [
            { file: "https://example.com/master.m3u8", type: "hls", label: "Auto HLS" },
            { file: "https://example.com/4k.mp4", label: "2160p", width: 3840, height: 2160, type: "mp4" },
            { file: "https://example.com/1080p.mp4", label: "1080p", width: 1920, height: 1080, type: "mp4" }
          ]
        });
        </script>
      </body>
      </html>
    `;

    assert.equal(isGenuineJwPlayerHtml(htmlWithSetup, 'https://example.com/watch'), true);

    const parsed = parseJwPlayerFromHtmlSync(htmlWithSetup, 'https://example.com/watch');
    assert.ok(parsed, 'Must parse JW Player configuration');
    assert.equal(parsed.title, 'Sample 4K Stream');
    assert.equal(parsed.thumbnail, 'https://example.com/poster.jpg');
    assert.equal(parsed.duration, 180);
    assert.equal(parsed.sources.length, 3);

    const hlsSource = parsed.sources.find(s => s.format === 'm3u8');
    assert.ok(hlsSource, 'HLS source must be detected');
    assert.equal(hlsSource.kind, 'hls');
    assert.equal(hlsSource.contentType, 'application/x-mpegURL');

    const uhdSource = parsed.sources.find(s => s.quality === '2160p');
    assert.ok(uhdSource, '2160p source must be detected');
    assert.equal(uhdSource.height, 2160);
    assert.equal(uhdSource.width, 3840);
  });

  await t.test('1b. JW Player Detection: JavaScript-loaded / assigned variables (options & sources)', () => {
    const htmlWithAssignedSources = `
      <html>
      <head>
        <script src="/jwplayer/jwplayer.js"></script>
      </head>
      <body>
        <div id="video_player"></div>
        <script>
        const sources = [
          { "file": "https://stream.example.com/live/index.m3u8", "type": "hls" },
          { "file": "https://stream.example.com/vod/backup.mp4", "label": "720p HD", "type": "mp4" }
        ];
        const options = {
          title: "Assigned Config Stream",
          image: "https://stream.example.com/thumb.webp",
          sources: sources
        };
        const player = jwplayer('video_player');
        player.setup(options);
        </script>
      </body>
      </html>
    `;

    assert.equal(isGenuineJwPlayerHtml(htmlWithAssignedSources, 'https://example.com/watch'), true);

    const parsed = parseJwPlayerFromHtmlSync(htmlWithAssignedSources, 'https://example.com/watch');
    assert.ok(parsed);
    assert.equal(parsed.title, 'Assigned Config Stream');
    assert.equal(parsed.thumbnail, 'https://stream.example.com/thumb.webp');
    assert.equal(parsed.sources.length, 2);
  });

  await t.test('1c. JW Player Detection: Multiple JW Player instances on single page', () => {
    const htmlMulti = `
      <html>
      <head><script src="https://cdn.jwplayer.com/libraries/abc123.js"></script></head>
      <body>
        <div id="player1" class="jwplayer"></div>
        <div id="player2" class="jwplayer"></div>
        <script>
        jwplayer("player1").setup({
          title: "First Video",
          file: "https://example.com/video1.mp4"
        });
        jwplayer("player2").setup({
          title: "Second Video",
          file: "https://example.com/video2.mp4"
        });
        </script>
      </body>
      </html>
    `;

    assert.equal(isGenuineJwPlayerHtml(htmlMulti, 'https://example.com/'), true);
    const parsed = parseJwPlayerFromHtmlSync(htmlMulti, 'https://example.com/');
    assert.ok(parsed);
    assert.equal(parsed.sources.length, 2);
    assert.equal(parsed.sources[0].url, 'https://example.com/video1.mp4');
    assert.equal(parsed.sources[1].url, 'https://example.com/video2.mp4');
  });

  // --------------------------------------------------------------------------
  // 2. Strict Independence: JW Player vs JW Plyr
  // --------------------------------------------------------------------------
  await t.test('2. Strict Independence: JW Player and JW Plyr (jwplyr.com) are isolated', () => {
    // 1. URL classification
    assert.equal(isJwplyrUrl('https://jwplyr.com/e/idzqg0uqcttz'), true);
    assert.equal(isJwPlayerUrl('https://jwplyr.com/e/idzqg0uqcttz'), false, 'jwplyr.com must NOT be classified as JW Player');
    assert.equal(isJwPlayerUrl('https://cdn.jwplayer.com/players/abc123.html'), true);
    assert.equal(isJwplyrUrl('https://cdn.jwplayer.com/players/abc123.html'), false);

    // 2. Genuine detection filter strictly excludes jwplyr.com HTML
    const jwplyrHtml = `
      <html>
      <head><title>JW Plyr Streaming</title></head>
      <body>
        <div id="player" class="plyr"></div>
        <script src="https://jwplyr.com/assets/plyr.js"></script>
      </body>
      </html>
    `;
    assert.equal(isGenuineJwPlayerHtml(jwplyrHtml, 'https://jwplyr.com/e/test'), false);
  });

  // --------------------------------------------------------------------------
  // 3. Media Formats: MP4, M3U8, MPD, WebM
  // --------------------------------------------------------------------------
  await t.test('3. Media Formats: Comprehensive support for MP4, HLS, DASH, and WebM', () => {
    const mp4Info = detectMediaFormat('https://cdn.example.com/file.mp4', 'mp4');
    assert.equal(mp4Info.format, 'mp4');
    assert.equal(mp4Info.kind, 'video');
    assert.equal(mp4Info.contentType, 'video/mp4');

    const hlsInfo = detectMediaFormat('https://cdn.example.com/live/index.m3u8', 'hls');
    assert.equal(hlsInfo.format, 'm3u8');
    assert.equal(hlsInfo.kind, 'hls');
    assert.equal(hlsInfo.contentType, 'application/x-mpegURL');

    const dashInfo = detectMediaFormat('https://cdn.example.com/manifest.mpd', 'dash');
    assert.equal(dashInfo.format, 'mpd');
    assert.equal(dashInfo.kind, 'dash');
    assert.equal(dashInfo.contentType, 'application/dash+xml');

    const webmInfo = detectMediaFormat('https://cdn.example.com/clip.webm', 'webm');
    assert.equal(webmInfo.format, 'webm');
    assert.equal(webmInfo.kind, 'video');
    assert.equal(webmInfo.contentType, 'video/webm');

    const htmlAllFormats = `
      <script src="https://cdn.jwplayer.com/libraries/test.js"></script>
      <script>
      jwplayer("player").setup({
        title: "All Formats JW Player",
        sources: [
          { file: "https://example.com/video.mp4", label: "1080p", type: "mp4" },
          { file: "https://example.com/stream.m3u8", label: "HLS Stream", type: "hls" },
          { file: "https://example.com/stream.mpd", label: "DASH Stream", type: "dash" },
          { file: "https://example.com/clip.webm", label: "WebM Clip", type: "webm" }
        ]
      });
      </script>
    `;
    const parsed = parseJwPlayerFromHtmlSync(htmlAllFormats, 'https://example.com/');
    assert.equal(parsed.sources.length, 4);
    assert.ok(parsed.sources.find(s => s.format === 'mp4'));
    assert.ok(parsed.sources.find(s => s.format === 'm3u8'));
    assert.ok(parsed.sources.find(s => s.format === 'mpd'));
    assert.ok(parsed.sources.find(s => s.format === 'webm'));
  });

  // --------------------------------------------------------------------------
  // 4. Quality Levels & Resolutions
  // --------------------------------------------------------------------------
  await t.test('4. Quality Levels: Preservation of resolution and tier metadata', () => {
    const q1080 = normalizeQuality('1080p HD', 1920, 1080, 'mp4');
    assert.equal(q1080.height, 1080);
    assert.equal(q1080.width, 1920);
    assert.equal(q1080.label, '1080p HD');

    const q4k = normalizeQuality('2160p 4K', 3840, 2160, 'mp4');
    assert.equal(q4k.height, 2160);
    assert.equal(q4k.width, 3840);

    const qAuto = normalizeQuality('', null, null, 'm3u8');
    assert.equal(qAuto.label, 'HLS');
  });

  // --------------------------------------------------------------------------
  // 5. Rejection of Non-JW Players
  // --------------------------------------------------------------------------
  await t.test('5. Non-JW Players: Strict rejection of generic Video.js, Plyr, or HTML5', () => {
    const videoJsHtml = `
      <html>
      <head><link href="https://vjs.zencdn.net/7.20.3/video-js.css" rel="stylesheet"></head>
      <body>
        <video id="my-video" class="video-js vjs-default-skin" controls src="https://example.com/test.mp4"></video>
      </body>
      </html>
    `;
    assert.equal(isGenuineJwPlayerHtml(videoJsHtml, 'https://example.com/videojs'), false);

    const plyrHtml = `
      <html>
      <head><script src="https://cdn.plyr.io/3.7.8/plyr.polyfilled.js"></script></head>
      <body>
        <video id="player" playsinline controls src="https://example.com/test.mp4"></video>
      </body>
      </html>
    `;
    assert.equal(isGenuineJwPlayerHtml(plyrHtml, 'https://example.com/plyr'), false);

    const plainHtml = `<html><body><p>Hello world without video</p></body></html>`;
    assert.equal(isGenuineJwPlayerHtml(plainHtml, 'https://example.com/'), false);
    assert.equal(parseJwPlayerFromHtmlSync(plainHtml, 'https://example.com/'), null);
  });

  // --------------------------------------------------------------------------
  // 6. Existing Fetch Media Providers Preservation
  // --------------------------------------------------------------------------
  await t.test('6. Existing Providers: Peachr and direct media workflows remain fully functional', async () => {
    assert.equal(isPeachrUrl('https://peachr.tv/s/1d31443'), true);
    assert.equal(isSafeUrl('http://127.0.0.1:3000'), false);
    assert.equal(isSafeUrl('https://peachr.tv/s/1d31443'), true);

    // Direct MP4 URL fast path
    const directRes = await analyzeUniversalFetch('https://example.com/sample_video.mp4');
    assert.equal(directRes.status, 'success');
    assert.equal(directRes.platform, 'direct');
    assert.equal(directRes.detectedMedia[0].format, 'MP4');
  });

  // --------------------------------------------------------------------------
  // 7. Reference URL Compatibility & JW Player Detection
  // --------------------------------------------------------------------------
  await t.test('7. Reference URL: https://thxhub.com/watch?v=694a0635d197e11db53df480', async () => {
    const url = 'https://thxhub.com/watch?v=694a0635d197e11db53df480';
    const result = await analyzeUniversalFetch(url);

    assert.equal(result.status, 'success');
    assert.equal(result.platform, 'jwplayer', 'Must detect genuine JW Player on reference URL');
    assert.match(result.pageTitle, /Merryxming/i);
    assert.ok(result.detectedMedia.length >= 1, 'Must extract at least one media stream');

    const firstItem = result.detectedMedia[0];
    assert.equal(firstItem.format, 'M3U8');
    assert.equal(firstItem.kind, 'hls');
    assert.ok(firstItem.url.includes('.m3u8'));
  });

  // --------------------------------------------------------------------------
  // 8. API Endpoint Integration Verification
  // --------------------------------------------------------------------------
  await t.test('8. API Endpoint: /api/fetch-media/scan returns JW Player results', async () => {
    const res = await fetch(`${baseUrl}/api/fetch-media/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://thxhub.com/watch?v=694a0635d197e11db53df480' }),
    });

    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.status, 'success');
    assert.equal(json.platform, 'jwplayer');
    assert.ok(Array.isArray(json.detectedMedia));
    assert.ok(json.detectedMedia.length > 0);
  });

  // --------------------------------------------------------------------------
  // 9. User Requested URL Compatibility Test
  // --------------------------------------------------------------------------
  await t.test('9. User Requested URL: https://thxhub.com/watch?v=690379fd84f1d26add23de87', async () => {
    const result = await analyzeUniversalFetch('https://thxhub.com/watch?v=690379fd84f1d26add23de87');

    assert.equal(result.status, 'success');
    assert.equal(result.platform, 'jwplayer', 'Must detect genuine JW Player on user requested URL');
    assert.ok(result.data.title.includes('น้องหมิง'));
    assert.ok(result.data.variants.length > 0);

    const primary = result.data.variants[0];
    assert.equal(primary.type, 'HLS');
    assert.ok(primary.url.includes('/video/index.m3u8'), 'Must resolve to accessible working stream');
    assert.ok(primary.downloadUrl.includes('/api/v1/fetch/download'));
  });
});
