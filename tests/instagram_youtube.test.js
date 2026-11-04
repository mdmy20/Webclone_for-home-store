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

  await t.test('Instagram: Rejects invalid or nonexistent post URL', async () => {
    await assert.rejects(
      () => instagramProvider.extract('https://www.instagram.com/p/INVALID_POST_999999/'),
      (err) => err.code === 'MEDIA_NOT_FOUND' || err.status === 404
    );
  });

  await t.test('Instagram: 1. Single Photo extraction and direct download', async () => {
    const url = 'https://www.instagram.com/p/Ddwoj5kBk9X/';
    const res = await instagramProvider.extract(url);
    assert.equal(res.success, true);
    assert.equal(res.platform, 'instagram');
    assert.equal(res.type, 'photo');
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].type, 'photo');
    assert.ok(res.downloads.photo, 'Must have photo download URL');

    const streamToken = instagramProvider.resolveStreamTokenForRequest(res, 'photo', 0);
    assert.ok(streamToken, 'Must resolve stream token for photo');
    const streamEntry = instagramProvider.registry.getStream(streamToken);
    assert.ok(streamEntry, 'Must find registered stream entry');

    // Test downloading the photo buffer
    const ref = streamEntry.targetUrl.includes('beubagah') ? 'https://snapinsta.lc/' : 'https://www.instagram.com/';
    const photoFetch = await fetch(streamEntry.targetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0', Referer: ref }
    });
    assert.equal(photoFetch.status, 200);
    const buf = Buffer.from(await photoFetch.arrayBuffer());
    assert.ok(buf.length > 30_000, `Photo size (${buf.length} bytes) should be > 30KB`);
    // Check JPEG magic bytes 0xFF 0xD8
    assert.equal(buf[0], 0xFF);
    assert.equal(buf[1], 0xD8);
  });

  await t.test('Instagram: 2. Single Video extraction and HD resolution download', async () => {
    const url = 'https://www.instagram.com/p/DfISRt1vadT/';
    const res = await instagramProvider.extract(url);
    assert.equal(res.success, true);
    assert.equal(res.platform, 'instagram');
    assert.equal(res.type, 'video');
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].type, 'video');
    assert.ok(res.downloads.hd, 'Must provide HD video download URL');

    const streamToken = instagramProvider.resolveStreamTokenForRequest(res, 'video', 0);
    assert.ok(streamToken, 'Must resolve stream token for video');
    const streamEntry = instagramProvider.registry.getStream(streamToken);
    assert.ok(streamEntry, 'Must find registered stream entry');

    // Prepare stream (resolves HD video URL)
    await instagramProvider.prepareStreamEntry(streamEntry);
    assert.ok(streamEntry.targetUrl, 'Must have prepared video targetUrl');

    const ref = streamEntry.targetUrl.includes('beubagah') ? 'https://snapinsta.lc/' : 'https://www.instagram.com/';
    const vidFetch = await fetch(streamEntry.targetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0', Referer: ref }
    });
    assert.equal(vidFetch.status, 200);
    const buf = Buffer.from(await vidFetch.arrayBuffer());
    assert.ok(buf.length > 50_000, `Video size (${buf.length} bytes) should be > 50KB`);
    // Check MP4 container (ftyp at offset 4)
    assert.equal(buf.toString('ascii', 4, 8), 'ftyp');
  });

  await t.test('Instagram: 3. Reel extraction and download', async () => {
    const url = 'https://www.instagram.com/reel/DfQCqMnhpsG/';
    const res = await instagramProvider.extract(url);
    assert.equal(res.success, true);
    assert.equal(res.platform, 'instagram');
    assert.equal(res.type, 'video');
    assert.equal(res.items.length, 1);
    assert.ok(res.downloads.hd, 'Must provide HD video download URL');

    const streamToken = instagramProvider.resolveStreamTokenForRequest(res, 'hd', 0);
    const streamEntry = instagramProvider.registry.getStream(streamToken);
    await instagramProvider.prepareStreamEntry(streamEntry);

    const ref = streamEntry.targetUrl.includes('beubagah') ? 'https://snapinsta.lc/' : 'https://www.instagram.com/';
    const reelFetch = await fetch(streamEntry.targetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0', Referer: ref }
    });
    assert.equal(reelFetch.status, 200);
    const buf = Buffer.from(await reelFetch.arrayBuffer());
    assert.ok(buf.length > 500_000, `Reel size (${buf.length} bytes) should be > 500KB`);
    assert.equal(buf.toString('ascii', 4, 8), 'ftyp');
  });

  await t.test('Instagram: 4. Multi-photo carousel extraction & ZIP packaging', async () => {
    const url = 'https://www.instagram.com/p/DdwalmrkTSK/';
    const res = await instagramProvider.extract(url);
    assert.equal(res.success, true);
    assert.equal(res.platform, 'instagram');
    assert.equal(res.type, 'carousel');
    assert.equal(res.items.length, 3, 'Must have 3 photos in carousel');
    assert.ok(res.items.every(it => it.type === 'photo'), 'All items should be photos');
    assert.ok(res.downloads.zip, 'Must provide ZIP download route');

    // Test downloading all items as Flat ZIP
    const zipResult = await instagramProvider.downloadAllMediaZip(url);
    assert.ok(zipResult.zipBuffer, 'Must return zipBuffer');
    assert.ok(zipResult.zipBuffer.length > 50_000, `ZIP size should be > 50KB`);
    assert.match(zipResult.displayFilename, /^mdy\.web\.id-.*\.zip$/);
    // Check PK zip header 0x50 0x4B
    assert.equal(zipResult.zipBuffer[0], 0x50);
    assert.equal(zipResult.zipBuffer[1], 0x4B);
  });

  await t.test('Instagram: 5. Mixed photo/video carousel with exact order preservation', async () => {
    const url = 'https://www.instagram.com/p/DfPQchkG1tg/';
    const res = await instagramProvider.extract(url);
    assert.equal(res.success, true);
    assert.equal(res.platform, 'instagram');
    assert.equal(res.type, 'carousel');
    assert.equal(res.items.length, 6, 'Must preserve 6 carousel items');

    // Verify order preservation: photo, video, video, video, video, photo
    assert.equal(res.items[0].type, 'photo');
    assert.equal(res.items[1].type, 'video');
    assert.equal(res.items[2].type, 'video');
    assert.equal(res.items[3].type, 'video');
    assert.equal(res.items[4].type, 'video');
    assert.equal(res.items[5].type, 'photo');

    // Test downloading all items as Flat ZIP
    const zipResult = await instagramProvider.downloadAllMediaZip(url);
    assert.ok(zipResult.zipBuffer, 'Must produce valid zip archive');
    assert.ok(zipResult.zipBuffer.length > 500_000, 'Mixed carousel ZIP should be > 500KB');
    assert.equal(zipResult.zipBuffer[0], 0x50);
    assert.equal(zipResult.zipBuffer[1], 0x4B);
  });
});
