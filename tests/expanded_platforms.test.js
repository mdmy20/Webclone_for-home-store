'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const {
  BaseExtractor,
  sharedStreamRegistry,
  XExtractor,
  ThreadsExtractor,
  SnapchatExtractor,
  RedditExtractor,
  getExtractorForUrl,
  getExtractorByPlatform,
} = require('../src/extractors');
const { classifyUrlPlatform } = require('../src/server');
const { isAllowedUpstreamMediaUrl } = require('../src/providers/savetik');
const { AppError } = require('../src/errors');

test('Expanded Platforms Integration Test Suite (X, Threads, Snapchat, Reddit)', async (t) => {
  const xExt = new XExtractor();
  const threadsExt = new ThreadsExtractor();
  const snapExt = new SnapchatExtractor();
  const redditExt = new RedditExtractor();

  await t.test('1. URL Detection & Platform Classification', () => {
    // X (Twitter)
    assert.equal(xExt.detect('https://x.com/jack/status/20'), true);
    assert.equal(xExt.detect('https://twitter.com/elonmusk/status/123456789'), true);
    assert.equal(xExt.detect('https://mobile.twitter.com/user/status/123'), true);
    assert.equal(xExt.detect('https://fxtwitter.com/user/status/123'), true);
    assert.equal(xExt.detect('https://vxtwitter.com/user/status/123'), true);
    assert.equal(xExt.detect('https://instagram.com/p/123'), false);
    assert.equal(classifyUrlPlatform('https://x.com/user/status/123'), 'x');
    assert.equal(classifyUrlPlatform('https://twitter.com/user/status/123'), 'x');

    // Threads
    assert.equal(threadsExt.detect('https://www.threads.net/@zuck/post/CuW6'), true);
    assert.equal(threadsExt.detect('https://threads.net/@user/post/12345'), true);
    assert.equal(threadsExt.detect('https://threads.com/@user/post/12345'), true);
    assert.equal(threadsExt.detect('https://youtube.com/watch?v=123'), false);
    assert.equal(classifyUrlPlatform('https://www.threads.net/@user/post/123'), 'threads');

    // Snapchat
    assert.equal(snapExt.detect('https://www.snapchat.com/spotlight/W7_EDD32X1'), true);
    assert.equal(snapExt.detect('https://story.snapchat.com/s/username/snapId'), true);
    assert.equal(snapExt.detect('https://snapchat.com/add/user'), true);
    assert.equal(snapExt.detect('https://tiktok.com/@user/video/123'), false);
    assert.equal(classifyUrlPlatform('https://www.snapchat.com/spotlight/123'), 'snapchat');

    // Reddit
    assert.equal(redditExt.detect('https://www.reddit.com/r/funny/comments/12345/funny_video/'), true);
    assert.equal(redditExt.detect('https://old.reddit.com/r/gifs/comments/67890/cool_gif/'), true);
    assert.equal(redditExt.detect('https://redd.it/12345'), true);
    assert.equal(redditExt.detect('https://v.redd.it/cgwb6lm9u12e1'), true);
    assert.equal(redditExt.detect('https://i.redd.it/abcdef123456.jpg'), true);
    assert.equal(classifyUrlPlatform('https://www.reddit.com/r/test/comments/123'), 'reddit');
    assert.equal(classifyUrlPlatform('https://v.redd.it/cgwb6lm9u12e1'), 'reddit');

    // Factory Helpers
    assert.equal(getExtractorForUrl('https://x.com/user/status/123')?.platformId, 'x');
    assert.equal(getExtractorForUrl('https://threads.net/@user/post/123')?.platformId, 'threads');
    assert.equal(getExtractorForUrl('https://snapchat.com/spotlight/123')?.platformId, 'snapchat');
    assert.equal(getExtractorForUrl('https://reddit.com/r/test/comments/123')?.platformId, 'reddit');
    assert.equal(getExtractorByPlatform('x')?.platformId, 'x');
    assert.equal(getExtractorByPlatform('threads')?.platformId, 'threads');
    assert.equal(getExtractorByPlatform('snapchat')?.platformId, 'snapchat');
    assert.equal(getExtractorByPlatform('reddit')?.platformId, 'reddit');
  });

  await t.test('2. Allowed Upstream Media CDN Hosts for Proxy Streaming', () => {
    // Twitter/X CDNs
    assert.equal(isAllowedUpstreamMediaUrl('https://video.twimg.com/ext_tw_video/123/pu/vid/720x1280/test.mp4'), true);
    assert.equal(isAllowedUpstreamMediaUrl('https://pbs.twimg.com/media/F12345.jpg?name=orig'), true);

    // Threads CDNs
    assert.equal(isAllowedUpstreamMediaUrl('https://scontent.cdninstagram.com/v/t51.2885-15/threads_video.mp4'), true);

    // Snapchat CDNs
    assert.equal(isAllowedUpstreamMediaUrl('https://cf-st.sc-cdn.net/d/spotlight_video.mp4'), true);

    // Reddit CDNs
    assert.equal(isAllowedUpstreamMediaUrl('https://v.redd.it/cgwb6lm9u12e1/DASH_720.mp4'), true);
    assert.equal(isAllowedUpstreamMediaUrl('https://i.redd.it/abc123xyz.png'), true);
    assert.equal(isAllowedUpstreamMediaUrl('https://preview.redd.it/abc123xyz.jpg'), true);
    assert.equal(isAllowedUpstreamMediaUrl('https://sd.rapidsave.com/download.php?token=123'), true);

    // Disallowed untrusted hosts
    assert.equal(isAllowedUpstreamMediaUrl('https://malicious-site.example.com/exploit.mp4'), false);
  });

  await t.test('3. BaseExtractor Stream Registry & Token Resolution', () => {
    const reg = sharedStreamRegistry;
    const token = reg.registerStream({
      targetUrl: 'https://v.redd.it/test/DASH_720.mp4',
      username: 'testuser',
      mediaKind: 'video',
      quality: '720p',
      targetFormat: 'mp4',
    });

    assert.ok(token, 'Must return non-empty token string');
    const entry = reg.getStream(token);
    assert.ok(entry, 'Must locate entry by token');
    assert.equal(entry.username, 'testuser');
    assert.equal(entry.quality, '720p');
    assert.equal(entry.targetFormat, 'mp4');

    // Test resolveStreamTokenForRequest
    const mockPayload = {
      platform: 'reddit',
      username: 'testuser',
      qualities: [
        { quality: '1080p', url: '/api/download/stream/tok_1080' },
        { quality: '720p', url: `/api/download/stream/${token}` },
        { quality: '360p', url: '/api/download/stream/tok_360' },
      ],
      downloads: {
        hd: `/api/download/stream/${token}`,
        normal: '/api/download/stream/tok_360',
      },
      items: [
        { index: 0, type: 'video', downloadUrl: `/api/download/stream/${token}` },
        { index: 1, type: 'photo', downloadUrl: '/api/download/stream/tok_photo' },
      ],
    };

    // By explicit quality
    assert.equal(redditExt.resolveStreamTokenForRequest(mockPayload, '720p'), token);
    assert.equal(redditExt.resolveStreamTokenForRequest(mockPayload, 'hd'), token);
    assert.equal(redditExt.resolveStreamTokenForRequest(mockPayload, '360p'), 'tok_360');

    // By explicit item index
    assert.equal(redditExt.resolveStreamTokenForRequest(mockPayload, null, 0), token);
    assert.equal(redditExt.resolveStreamTokenForRequest(mockPayload, null, 1), 'tok_photo');

    // By fallback
    assert.equal(redditExt.resolveStreamTokenForRequest(mockPayload, null, null), token);
  });

  await t.test('4. Standard Error Classification', () => {
    const pErr = redditExt.handleError(new Error('Post is private or requires authentication'));
    assert.equal(pErr.code, 'MEDIA_PRIVATE');

    const fErr = redditExt.handleError(new Error('Content not found (404) or deleted'));
    assert.equal(fErr.code, 'MEDIA_NOT_FOUND');

    const rErr = redditExt.handleError(new Error('HTTP 429 rate limit exceeded'));
    assert.equal(rErr.code, 'RATE_LIMITED');

    const tErr = redditExt.handleError(new Error('Connection timed out'));
    assert.equal(tErr.code, 'TIMEOUT');
  });

  await t.test('5. Native FFmpeg Stream Muxing & Media Validation', async () => {
    // Verify FFmpeg merges video and audio cleanly into iOS Photos & VLC-compatible MP4
    const testVideo = 'https://v.redd.it/cgwb6lm9u12e1/DASH_360.mp4';
    const testAudio = 'https://v.redd.it/cgwb6lm9u12e1/DASH_AUDIO_128.mp4';

    const mergedPath = await redditExt.mergeSeparateStreams(testVideo, testAudio, 'test_merge');
    assert.ok(fs.existsSync(mergedPath), 'Merged file must exist on disk');
    const stat = fs.statSync(mergedPath);
    assert.ok(stat.size > 1000, `Merged MP4 must be valid size, got ${stat.size} bytes`);

    // Clean up temporary file
    try {
      fs.unlinkSync(mergedPath);
    } catch (_) {}
  });

  await t.test('6. Reddit Direct Video Parser & Format Mapping', async () => {
    const rawUrl = 'https://v.redd.it/cgwb6lm9u12e1';
    const extracted = await redditExt.extract(rawUrl);

    assert.equal(extracted.success, true);
    assert.equal(extracted.platform, 'reddit');
    assert.equal(extracted.type, 'video');
    assert.ok(extracted.qualities.length >= 1, 'Must return video qualities');
    assert.ok(extracted.downloads.hd, 'Must provide HD download option');
    assert.ok(extracted.downloads.normal, 'Must provide Normal download option');
    assert.match(extracted.downloads.hd, /\/api\/download\/stream\/[A-Za-z0-9_-]+/);

    // Verify prepareFn muxing logic on the registered stream entry
    const token = extracted.downloads.hd.replace('/api/download/stream/', '');
    const entry = sharedStreamRegistry.getStream(token);
    assert.ok(entry, 'Stream entry must be registered in shared registry');
    assert.equal(typeof entry.prepareFn, 'function', 'prepareFn must be assigned for auto-muxing');
  });

  await t.test('7. Multi-Photo ZIP Packaging Mechanism', async () => {
    const sampleImages = [
      'https://www.google.com/favicon.ico',
      'https://www.google.com/favicon.ico',
    ];
    const zipResult = await xExt.createPhotosZip(sampleImages, 'testuser');
    assert.ok(zipResult.zipBuffer, 'Must produce ZIP buffer');
    assert.ok(zipResult.zipBuffer.length > 50, 'ZIP buffer must contain data');
    assert.match(zipResult.filename, /^mdy\.web\.id-testuser-[a-f0-9]+\.zip$/);
    assert.equal(zipResult.count, 2);
  });
});
