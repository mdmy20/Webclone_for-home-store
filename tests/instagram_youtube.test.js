'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { youtubeProvider, sanitizeYouTubeChannel, buildYouTubeCustomFilename } = require('../src/providers/youtube');
const { instagramProvider } = require('../src/providers/instagram');

test('YouTube & Instagram Provider Test Suite', async (t) => {
  await t.test('YouTube: Channel sanitization & custom filename building', () => {
    assert.equal(sanitizeYouTubeChannel(''), '@youtube');
    assert.equal(sanitizeYouTubeChannel('@jawed'), '@jawed');
    assert.equal(sanitizeYouTubeChannel('jawed'), '@jawed');
    assert.equal(sanitizeYouTubeChannel('Rick Astley Official'), '@RickAstleyOfficial');

    const fn = buildYouTubeCustomFilename('jawed', 'mp4', '12345678');
    assert.equal(fn.displayFilename, 'mdy.web.id/@jawed/12345678.mp4');
    assert.equal(fn.storageKey, 'downloads/@jawed/12345678.mp4');
    assert.equal(fn.fallbackFilename, 'mdy.web.id-@jawed-12345678.mp4');

    const fnAudio = buildYouTubeCustomFilename('jawed', 'mp3', '87654321');
    assert.equal(fnAudio.displayFilename, 'mdy.web.id/@jawed/87654321.mp3');
  });

  await t.test('YouTube: URL recognition and validation', () => {
    assert.equal(youtubeProvider.canHandle('https://www.youtube.com/watch?v=jNQXAC9IVRw'), true);
    assert.equal(youtubeProvider.canHandle('https://youtu.be/jNQXAC9IVRw'), true);
    assert.equal(youtubeProvider.canHandle('https://www.youtube.com/shorts/abcdef12345'), true);
    assert.equal(youtubeProvider.canHandle('https://www.instagram.com/reel/C-U4W-lIPpB/'), false);
    assert.equal(youtubeProvider.canHandle('https://www.tiktok.com/@user/video/123'), false);
  });

  await t.test('YouTube: Extract metadata & genuine resolutions (Me at the zoo)', async () => {
    const res = await youtubeProvider.extract('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    assert.equal(res.success, true);
    assert.equal(res.platform, 'youtube');
    assert.equal(res.type, 'video');
    assert.match(res.title, /zoo/i);
    assert.ok(res.qualities.length > 0, 'Must return at least 1 video quality');

    // Verify audio options (MP3, M4A, WAV, FLAC with 320, 256, 192, 128 kbps)
    assert.equal(res.audio.available, true);
    assert.ok(res.audio.url, 'Must provide an audio download stream URL');
    assert.ok(res.audio.options.length > 0, 'Must expose audio format choices');

    const formatsFound = new Set(res.audio.options.map((o) => o.format));
    assert.ok(formatsFound.has('mp3'), 'Must support MP3 format');
    assert.ok(formatsFound.has('m4a'), 'Must support M4A format');
    assert.ok(formatsFound.has('wav'), 'Must support WAV format');
    assert.ok(formatsFound.has('flac'), 'Must support FLAC format');
  });

  await t.test('Instagram: URL recognition and validation', () => {
    assert.equal(instagramProvider.canHandle('https://www.instagram.com/p/B_8h3d-J5jZ/'), true);
    assert.equal(instagramProvider.canHandle('https://www.instagram.com/reel/C-U4W-lIPpB/'), true);
    assert.equal(instagramProvider.canHandle('https://instagr.am/p/B_8h3d-J5jZ/'), true);
    assert.equal(instagramProvider.canHandle('https://www.youtube.com/watch?v=jNQXAC9IVRw'), false);
    assert.equal(instagramProvider.canHandle('https://www.tiktok.com/@user/video/123'), false);
  });

  await t.test('Instagram: Rejects invalid non-Instagram URL', async () => {
    await assert.rejects(
      () => instagramProvider.extract('https://www.google.com'),
      (err) => err.code === 'INVALID_URL'
    );
  });
});
