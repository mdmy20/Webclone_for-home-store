'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const engine = require('../src/media-studio/engine');
const jobs = require('../src/media-studio/jobs');
const workspace = require('../src/media-studio/workspace');
const { runProcess, detectToolchain } = require('../src/tooling');

const TEST_DIR = path.join(__dirname, '..', 'storage', 'tmp', 'studio_test');
engine.ensureDir(TEST_DIR);

test('MDY Media Studio Engine Verification Suite', async (t) => {
  const tools = detectToolchain();
  assert.ok(tools.ffmpeg, 'FFmpeg binary must be available for Media Studio');

  const sampleVideo = path.join(TEST_DIR, 'source_video.mp4');
  const sampleImage = path.join(TEST_DIR, 'source_image.png');

  await t.test('1. Fixture Generation: synthetic 2s test video with audio', async () => {
    // Generate synthetic 640x360 2s video with sine audio
    const res = await runProcess(
      tools.ffmpeg.cmd,
      [
        '-hide_banner',
        '-y',
        '-f', 'lavfi', '-i', 'testsrc=duration=2:size=640x360:rate=25',
        '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=2',
        '-c:v', 'libx264', '-preset', 'ultrafast',
        '-c:a', 'aac',
        sampleVideo,
      ],
      { timeoutMs: 30_000 }
    );
    assert.equal(res.code, 0, 'FFmpeg test video generation should succeed');
    assert.ok(fs.existsSync(sampleVideo), 'Sample video file must exist');

    const probe = await engine.probeMediaFile(sampleVideo);
    assert.equal(probe.width, 640);
    assert.equal(probe.height, 360);
    assert.equal(probe.hasVideo, true);
    assert.equal(probe.hasAudio, true);
  });

  await t.test('2. Video Compressor: compress sample video', async () => {
    const outCompressed = path.join(TEST_DIR, 'compressed.mp4');
    let progressRecorded = false;
    const res = await engine.videoCompress({
      inputPath: sampleVideo,
      outputPath: outCompressed,
      preset: 'recommended',
      resolution: '480p',
      codec: 'h264',
      onProgress: (p) => { progressRecorded = p > 0; },
    });

    assert.ok(fs.existsSync(outCompressed), 'Compressed video must exist');
    assert.ok(res.compressedSize > 0, 'Output file size must be non-zero');
    assert.ok(progressRecorded, 'Progress callback should have reported progress');
    const probe = await engine.probeMediaFile(outCompressed);
    assert.equal(probe.hasVideo, true);
  });

  await t.test('3. Video Trimmer & Thumbnail Extractor', async () => {
    const outTrimmed = path.join(TEST_DIR, 'trimmed.mp4');
    await engine.videoTrim({
      inputPath: sampleVideo,
      outputPath: outTrimmed,
      startTime: 0,
      endTime: 1,
    });
    assert.ok(fs.existsSync(outTrimmed), 'Trimmed video must exist');

    const outThumb = path.join(TEST_DIR, 'thumb.jpg');
    const thumbRes = await engine.videoExtractThumbnail({
      inputPath: sampleVideo,
      outputPath: outThumb,
      timestamp: '00:00:00.5',
    });
    assert.ok(fs.existsSync(outThumb), 'Extracted thumbnail must exist');
    assert.ok(thumbRes.size > 0);
  });

  await t.test('4. Video to GIF Converter', async () => {
    const outGif = path.join(TEST_DIR, 'clip.gif');
    const res = await engine.videoToGif({
      inputPath: sampleVideo,
      outputPath: outGif,
      startTime: 0,
      duration: 1,
      fps: 10,
      width: 320,
    });
    assert.ok(fs.existsSync(outGif), 'Generated GIF must exist');
    assert.equal(res.mime, 'image/gif');
  });

  await t.test('5. Audio Extractor & Audio Converter', async () => {
    const outAudio = path.join(TEST_DIR, 'extracted.mp3');
    await engine.audioExtractFromVideo({
      inputPath: sampleVideo,
      outputPath: outAudio,
      format: 'mp3',
      bitrate: '192k',
    });
    assert.ok(fs.existsSync(outAudio), 'Extracted MP3 must exist');

    const outWav = path.join(TEST_DIR, 'converted.wav');
    await engine.audioConvert({
      inputPath: outAudio,
      outputPath: outWav,
      format: 'wav',
      sampleRate: 44100,
      channels: 2,
    });
    assert.ok(fs.existsSync(outWav), 'Converted WAV must exist');
  });

  await t.test('6. Image Tools: Resize & Hash Calculation', async () => {
    // Create a 200x200 PNG test fixture using Python Pillow
    const genScript = `
from PIL import Image
im = Image.new('RGB', (200, 200), (45, 120, 230))
im.save(r'${sampleImage.replace(/\\/g, '/')}')
`;
    await runProcess(tools.pythonBin, ['-c', genScript]);
    assert.ok(fs.existsSync(sampleImage));

    const outResized = path.join(TEST_DIR, 'resized.png');
    const res = await engine.imageResize({
      inputPath: sampleImage,
      outputPath: outResized,
      width: 100,
      height: 100,
    });
    assert.equal(res.width, 100);
    assert.equal(res.height, 100);

    const hashes = await engine.calculateHashes(sampleImage);
    assert.ok(typeof hashes.sha256 === 'string' && hashes.sha256.length === 64);
    assert.ok(typeof hashes.md5 === 'string' && hashes.md5.length === 32);
  });

  await t.test('7. Workspace & Job Queue Lifecycle', async () => {
    const clientHash = `test_client_hash_${Date.now()}`;
    const wsSampleVideo = path.join(TEST_DIR, 'ws_sample.mp4');
    fs.copyFileSync(sampleVideo, wsSampleVideo);

    const wsFile = workspace.addWorkspaceFile({
      clientHash,
      filename: 'sample_video.mp4',
      category: 'video',
      sourceOrigin: 'upload',
      filePath: wsSampleVideo,
    });
    assert.ok(wsFile.id.startsWith('ws_'));

    const list = workspace.listWorkspaceFiles(clientHash);
    assert.equal(list.length, 1);
    assert.equal(list[0].id, wsFile.id);

    // Create and execute a real job
    const job = jobs.createJob({
      category: 'video',
      tool: 'video_mute',
      clientHash,
      inputFilename: 'sample_video.mp4',
      inputPath: wsSampleVideo,
    });
    assert.equal(job.status, 'queued');

    await jobs.processJobAsync(job.id);

    const finished = jobs.getJob(job.id);
    assert.equal(finished.status, 'completed');
    assert.equal(finished.progress, 100);
    assert.ok(fs.existsSync(finished.outputPath));

    // Cleanup
    workspace.clearWorkspace(clientHash);
    assert.equal(workspace.listWorkspaceFiles(clientHash).length, 0);
  });
});
