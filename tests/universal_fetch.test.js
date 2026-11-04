'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const http = require('node:http');

const {
  analyzeUniversalFetch,
  isPeachrUrl,
  isJwplyrUrl,
  isSpankbangUrl,
  isPornhubUrl,
  isSafeUrl,
  parseJwPlayerHtml,
  parsePornhubHtml,
  parseSpankbangHtml,
  parseHtml5Video,
} = require('../src/providers/universalFetchProvider');

const { createAppServer } = require('../src/server');

test('Universal Fetch Media Extended Compatibility Suite', async t => {
  await t.test('Universal Fetch: URL Classification & SSRF Safety', () => {
    assert.equal(isJwplyrUrl('https://jwplyr.com/e/idzqg0uqcttz'), true);
    assert.equal(isJwplyrUrl('https://sub.jwplyr.com/video/123'), true);
    assert.equal(isJwplyrUrl('https://example.com/'), false);

    assert.equal(isPeachrUrl('https://peachr.tv/s/1d31443'), true);
    assert.equal(isPornhubUrl('https://www.pornhub.com/view_video.php?viewkey=123'), true);
    assert.equal(isSpankbangUrl('https://spankbang.com/89kdf/video/trending'), true);

    // SSRF Safety
    assert.equal(isSafeUrl('http://127.0.0.1:8080'), false);
    assert.equal(isSafeUrl('http://localhost:3000'), false);
    assert.equal(isSafeUrl('http://192.168.1.1/secret'), false);
    assert.equal(isSafeUrl('http://169.254.169.254/latest/meta-data'), false);
    assert.equal(isSafeUrl('https://jwplyr.com/e/idzqg0uqcttz'), true);
    assert.equal(isSafeUrl('https://peachr.tv/s/1d31443'), true);
  });

  await t.test('Universal Fetch: JW Player Setup parser from HTML', () => {
    const html = `
      <html>
      <head><title>JW Video Player</title></head>
      <body>
      <div id="player"></div>
      <script>
      jwplayer("player").setup({
        title: "Test JW Video",
        image: "https://cdn.example.com/thumb.jpg",
        sources: [
          { file: "https://cdn.example.com/video_1080p.mp4", label: "1080p HD", type: "mp4" },
          { file: "https://cdn.example.com/video_480p.mp4", label: "480p SD", type: "mp4" }
        ]
      });
      </script>
      </body>
      </html>
    `;
    const result = parseJwPlayerHtml(html, 'https://example.com/');
    assert.ok(result, 'should parse JW Player config');
    assert.equal(result.title, 'Test JW Video');
    assert.equal(result.thumbnail, 'https://cdn.example.com/thumb.jpg');
    assert.equal(result.sources.length, 2);
  });

  await t.test('Universal Fetch: Pornhub mediaDefinitions parser', () => {
    const html = `
      <meta property="og:title" content="Test Pornhub Video" />
      <meta property="og:image" content="https://ei.phncdn.com/poster.jpg" />
      <script>
      var flashvars_123 = {
        "mediaDefinitions": [
          { "format": "mp4", "quality": "1080", "videoUrl": "https://cv.phncdn.com/videos/1080p.mp4" },
          { "format": "mp4", "quality": "480", "videoUrl": "https://cv.phncdn.com/videos/480p.mp4" }
        ]
      };
      </script>
    `;
    const result = parsePornhubHtml(html, 'https://pornhub.com/');
    assert.ok(result);
    assert.equal(result.title, 'Test Pornhub Video');
    assert.equal(result.thumbnail, 'https://ei.phncdn.com/poster.jpg');
    assert.equal(result.sources.length, 2);
  });

  await t.test('Universal Fetch: SpankBang stream_data parser', () => {
    const html = `
      <meta property="og:title" content="Spankbang Test Clip" />
      <script>
      var stream_data = {
        "1080p": ["https://sb-cdn.com/1080p.mp4"],
        "480p": ["https://sb-cdn.com/480p.mp4"]
      };
      </script>
    `;
    const result = parseSpankbangHtml(html, 'https://spankbang.com/');
    assert.ok(result);
    assert.equal(result.title, 'Spankbang Test Clip');
    assert.equal(result.sources.length, 2);
  });

  await t.test('Universal Fetch: HTML5 video and source tag parser', () => {
    const html = `
      <title>HTML5 Video Hub</title>
      <video controls poster="https://cdn.example.com/thumb.jpg">
        <source src="https://cdn.example.com/movie_1080p.mp4" type="video/mp4" data-quality="1080p" />
        <source src="https://cdn.example.com/movie_480p.mp4" type="video/mp4" data-quality="480p" />
      </video>
    `;
    const result = parseHtml5Video(html, 'https://example.com/');
    assert.ok(result);
    assert.equal(result.title, 'HTML5 Video Hub');
    assert.equal(result.thumbnail, 'https://cdn.example.com/thumb.jpg');
    assert.equal(result.sources.length, 2);
  });

  await t.test('Universal Fetch: Live Test Case: jwplyr.com/e/idzqg0uqcttz', async () => {
    const result = await analyzeUniversalFetch('https://jwplyr.com/e/idzqg0uqcttz');
    assert.equal(result.status, 'success');
    assert.ok(result.data);
    assert.match(result.data.title, /Citra ukhty viral 3/i);
    assert.equal(result.data.platform, 'jwplyr');
    assert.ok(result.data.thumbnail && result.data.thumbnail.includes('jwplyr.com'));
    assert.ok(Array.isArray(result.data.variants) && result.data.variants.length >= 3);

    const orig = result.data.variants.find(v => v.id === 'original');
    assert.ok(orig, 'Original variant must exist');
    assert.equal(orig.quality, 'ORIGINAL');
    assert.match(orig.url, /mp4-11\.overfetch\.video.*\.mp4/);

    const hd = result.data.variants.find(v => v.id === '1080p');
    assert.ok(hd, 'HD variant must exist');

    const sd = result.data.variants.find(v => v.id === '480p');
    assert.ok(sd, 'SD variant must exist');
  });

  await t.test('Universal Fetch: Live Test Case: peachr.tv/s/1d31443', async () => {
    const result = await analyzeUniversalFetch('https://peachr.tv/s/1d31443');
    assert.equal(result.status, 'success');
    assert.ok(result.data);
    assert.match(result.data.title, /Big Tits, Boobs, Tits/i);
    assert.equal(result.data.author, 'jennycosplay');
    assert.ok(result.data.variants.length >= 3);
  });
});
