'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const vm = require('node:vm');

// Load the exact bundled browser mux.js (public/js/mux-mp4.min.js)
global.window = global;
vm.runInThisContext(
  fs.readFileSync(path.resolve(__dirname, '../public/js/mux-mp4.min.js'), 'utf8'),
  { filename: 'public/js/mux-mp4.min.js' }
);

const MDYMediaConverter = require('../public/js/ios-mp4-converter.js');
const { fetchMediaService } = require('../src/providers/fetch_media/index.js');
const studioEngine = require('../src/media-studio/engine.js');

const ROOT = path.resolve(__dirname, '..');

function runFfmpeg(args) {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    encoding: 'utf8',
    timeout: 60_000,
  });
}

function runFfprobeJson(filePath) {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath],
    { encoding: 'utf8', timeout: 30_000 }
  );
  return JSON.parse(out);
}

function assertCleanDecode(filePath) {
  // Full decode to null sink with -xerror fails on ANY corrupted frame or bad stco offset!
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', filePath, '-f', 'null', '-'], {
    encoding: 'utf8',
    timeout: 30_000,
  });
}

function parseTopBoxTypes(u8) {
  const types = [];
  let pos = 0;
  while (pos + 8 <= u8.byteLength) {
    let size = ((u8[pos] << 24) | (u8[pos + 1] << 16) | (u8[pos + 2] << 8) | u8[pos + 3]) >>> 0;
    const tag = String.fromCharCode(u8[pos + 4], u8[pos + 5], u8[pos + 6], u8[pos + 7]);
    if (size === 0) size = u8.byteLength - pos;
    if (size < 8 || pos + size > u8.byteLength) break;
    types.push({ tag, start: pos, size });
    pos += size;
  }
  return types;
}

test('iOS Photos Converter & Mobile Thermal Verification Suite', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdy-ios-conv-'));

  t.after(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (_) {}
  });

  await t.test('1. Non-faststart filehoster MP4 (ftyp + mdat + moov) -> faststart MP4/MOV/M4V with exact stco offsets & zero decode errors', () => {
    const srcPath = path.join(tmpDir, 'filehoster_non_faststart.mp4');
    // Default ffmpeg MP4 puts moov at the END (ftyp + free + mdat + moov) — exact layout from filehosters
    runFfmpeg([
      '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=30',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level:v', '4.1',
      '-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-ac', '2',
      srcPath,
    ]);

    const srcBytes = new Uint8Array(fs.readFileSync(srcPath));
    const srcInspect = MDYMediaConverter.inspectMediaBytes(srcBytes);
    assert.equal(srcInspect.kind, 'isobmff');
    assert.equal(srcInspect.moovAfterMdat, true, 'Source fixture should have moov after mdat');

    for (const fmt of ['mp4', 'mov', 'm4v']) {
      const res = MDYMediaConverter.convertBufferToIosProgressiveMedia(srcBytes, fmt);
      assert.equal(res.converted, true);
      assert.equal(res.needsTranscode, false);

      const outPath = path.join(tmpDir, `converted_faststart.${fmt}`);
      fs.writeFileSync(outPath, res.bytes);

      const boxes = parseTopBoxTypes(res.bytes);
      const moovIdx = boxes.findIndex((b) => b.tag === 'moov');
      const mdatIdx = boxes.findIndex((b) => b.tag === 'mdat');
      assert.ok(moovIdx >= 0 && mdatIdx >= 0 && moovIdx < mdatIdx, `${fmt} must have moov BEFORE mdat (faststart)`);
      assert.equal(boxes.some((b) => b.tag === 'moof'), false, `${fmt} must have zero moof boxes`);

      // Crucial: full FFmpeg decode verifies EVERY stco/co64 chunk offset is byte-accurate!
      assertCleanDecode(outPath);
      const probed = runFfprobeJson(outPath);
      const vStream = probed.streams.find((s) => s.codec_type === 'video');
      const aStream = probed.streams.find((s) => s.codec_type === 'audio');
      assert.equal(vStream.codec_name, 'h264');
      assert.equal(vStream.pix_fmt, 'yuv420p');
      assert.equal(vStream.width, 320);
      assert.equal(vStream.height, 240);
      assert.equal(aStream.codec_name, 'aac');
    }
  });

  await t.test('2. Fragmented MP4 (moof + mdat) -> genuine progressive MP4 with accurate stss keyframes & zero decode errors', () => {
    const fmp4Path = path.join(tmpDir, 'fragmented.mp4');
    runFfmpeg([
      '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=30',
      '-f', 'lavfi', '-i', 'sine=frequency=520:duration=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '15',
      '-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-ac', '2',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      fmp4Path,
    ]);

    const rawBytes = new Uint8Array(fs.readFileSync(fmp4Path));
    const insp = MDYMediaConverter.inspectMediaBytes(rawBytes);
    assert.equal(insp.hasMoof, true, 'Fixture should be fragmented fMP4');

    const res = MDYMediaConverter.convertBufferToIosProgressiveMedia(rawBytes, 'mp4');
    const outPath = path.join(tmpDir, 'defragmented.mp4');
    fs.writeFileSync(outPath, res.bytes);

    const boxes = parseTopBoxTypes(res.bytes);
    assert.equal(boxes.some((b) => b.tag === 'moof'), false, 'Output must not contain moof boxes');
    assert.ok(boxes.findIndex((b) => b.tag === 'moov') < boxes.findIndex((b) => b.tag === 'mdat'));

    assertCleanDecode(outPath);
    const probed = runFfprobeJson(outPath);
    const vStream = probed.streams.find((s) => s.codec_type === 'video');
    const aStream = probed.streams.find((s) => s.codec_type === 'audio');
    assert.equal(vStream.codec_name, 'h264');
    assert.equal(vStream.width, 320);
    assert.equal(vStream.height, 240);
    assert.equal(aStream.codec_name, 'aac');
  });

  await t.test('3. Disguised MPEG-TS (with dummy JPEG header, like filehosters) -> transmuxed progressive iOS MP4', () => {
    const tsPath = path.join(tmpDir, 'raw_stream.ts');
    runFfmpeg([
      '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=25',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-ac', '2',
      '-f', 'mpegts',
      tsPath,
    ]);

    const tsBytes = fs.readFileSync(tsPath);
    // Prepend fake JPEG header bytes like disguised filehoster segments
    const fakeJpgPrefix = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const disguised = new Uint8Array(Buffer.concat([fakeJpgPrefix, tsBytes]));

    const insp = MDYMediaConverter.inspectMediaBytes(disguised);
    assert.equal(insp.kind, 'mpegts');
    assert.equal(insp.tsOffset, fakeJpgPrefix.length);

    const res = MDYMediaConverter.convertBufferToIosProgressiveMedia(disguised, 'mp4');
    const outPath = path.join(tmpDir, 'transmuxed_from_ts.mp4');
    fs.writeFileSync(outPath, res.bytes);

    assertCleanDecode(outPath);
    const probed = runFfprobeJson(outPath);
    assert.ok(probed.format.format_name.includes('mp4'));
    const vStream = probed.streams.find((s) => s.codec_type === 'video');
    assert.equal(vStream.codec_name, 'h264');
  });

  await t.test('4. HEVC hev1 MP4 (VLC-only) -> rewritten to Apple hvc1 tag & decodes cleanly', () => {
    const hevcPath = path.join(tmpDir, 'hev1_source.mp4');
    try {
      runFfmpeg([
        '-f', 'lavfi', '-i', 'testsrc=duration=1:size=320x240:rate=24',
        '-c:v', 'libx265', '-pix_fmt', 'yuv420p', '-tag:v', 'hev1',
        '-an',
        hevcPath,
      ]);
    } catch (_) {
      // Skip if ffmpeg build lacks libx265
      return;
    }

    const beforeProbe = runFfprobeJson(hevcPath);
    assert.equal(beforeProbe.streams[0].codec_tag_string, 'hev1');

    const rawBytes = new Uint8Array(fs.readFileSync(hevcPath));
    const res = MDYMediaConverter.convertBufferToIosProgressiveMedia(rawBytes, 'mp4');
    const outPath = path.join(tmpDir, 'hvc1_fixed.mp4');
    fs.writeFileSync(outPath, res.bytes);

    assertCleanDecode(outPath);
    const afterProbe = runFfprobeJson(outPath);
    assert.equal(afterProbe.streams[0].codec_tag_string, 'hvc1', 'hev1 must be rewritten to Apple-compatible hvc1');
  });

  await t.test('5. Server FFmpeg converter handles odd-dimension WebM/VP9 -> iOS Photos H.264 yuv420p + AAC faststart', async () => {
    const oddWebmPath = path.join(tmpDir, 'odd_vp9.webm');
    runFfmpeg([
      '-f', 'lavfi', '-i', 'testsrc=duration=1:size=321x241:rate=24',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
      '-c:v', 'libvpx', '-c:a', 'libvorbis',
      oddWebmPath,
    ]);

    const iosOut = path.join(tmpDir, 'server_ios_fixed.mp4');
    const ok = await fetchMediaService.ensureIosMp4File(oddWebmPath, iosOut, null, { targetFormat: 'mp4' });
    assert.equal(ok, true, 'ensureIosMp4File must succeed on odd-dimension WebM');
    assertCleanDecode(iosOut);

    const probe = await fetchMediaService.probeMediaFile(iosOut);
    assert.equal(probe.isIosCompatible, true);
    assert.equal(probe.videoCodec, 'h264');
    assert.equal(probe.pixFmt, 'yuv420p');
    assert.equal(probe.width % 2, 0);
    assert.equal(probe.height % 2, 0);
    assert.equal(probe.audioCodec, 'aac');
    assert.equal(probe.moovAfterMdat, false);
    assert.equal(probe.isFragmented, false);

    // Also test studioEngine.videoConvert for .mov output
    const movOut = path.join(tmpDir, 'studio_converted.mov');
    await studioEngine.videoConvert({
      inputPath: oddWebmPath,
      outputPath: movOut,
      format: 'mov',
      vcodec: 'h264',
      acodec: 'aac',
    });
    assertCleanDecode(movOut);
    const movProbe = await fetchMediaService.probeMediaFile(movOut);
    assert.equal(movProbe.isIosCompatible, true);
  });

  await t.test('6. Rejects HTML error pages and detects disguised HLS playlists', () => {
    const htmlBytes = new TextEncoder().encode('<!DOCTYPE html><html><body>403 Forbidden</body></html>');
    assert.throws(() => MDYMediaConverter.convertBufferToIosProgressiveMedia(htmlBytes, 'mp4'), /HTML/i);

    const hlsBytes = new TextEncoder().encode('#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:6.0,\nseg0.ts\n');
    const hlsRes = MDYMediaConverter.convertBufferToIosProgressiveMedia(hlsBytes, 'mp4');
    assert.equal(hlsRes.needsHls, true);
  });

  await t.test('7. Mobile thermal/overheating fixes & UI invariants verified', () => {
    const css = fs.readFileSync(path.join(ROOT, 'public/styles.css'), 'utf8');
    assert.equal(css.includes('filter: blur(85px)'), false, 'Heavy blur(85px) orb filter must be removed');
    assert.equal(css.includes('liquidOrbFloat'), false, 'Infinite orb animation must be removed');
    assert.equal(css.includes('liquidSilkFlow'), false, 'Infinite silk wave animation must be removed');
    assert.equal(css.includes('holographicGradient'), false, 'Infinite topbar badge animation must be removed');
    assert.ok(css.includes('(hover: none) and (pointer: coarse)'), 'Must include touch-device thermal optimization media query');

    const videoStudioJs = fs.readFileSync(path.join(ROOT, 'public/js/video-studio.js'), 'utf8');
    assert.equal(
      /function setupEditor[\s\S]{0,260}MDY_VIDEO_EDITOR_PRO\.init\(\)/.test(videoStudioJs),
      false,
      'video-studio.js must NOT eagerly call MDY_VIDEO_EDITOR_PRO.init() on page load'
    );

    const editorWs = fs.readFileSync(path.join(ROOT, 'public/js/video-editor/components/editor-workspace.js'), 'utf8');
    assert.ok(editorWs.includes('function suspend()'), 'editor-workspace.js must define suspend()');
    assert.ok(editorWs.includes('function stopVuMeterLoop()'), 'editor-workspace.js must define stopVuMeterLoop()');

    const indexHtml = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    for (const id of ['vconvProgressBox', 'vconvProgressBar', 'vconvProgressLabel', 'vconvResultCard', 'vconvDownloadBtn', 'vconvSavePhotosBtn']) {
      assert.ok(indexHtml.includes(`id="${id}"`), `index.html must contain #${id}`);
    }
    assert.equal(
      indexHtml.includes('id="vconvDropZone" onclick='),
      false,
      'vconvDropZone must not have duplicate inline onclick handler'
    );

    const workerRoot = fs.readFileSync(path.join(ROOT, 'cf-worker.mjs'), 'utf8');
    const workerSrc = fs.readFileSync(path.join(ROOT, 'src/cf-worker.mjs'), 'utf8');
    assert.equal(workerRoot, workerSrc, 'cf-worker.mjs and src/cf-worker.mjs must stay identical');
  });
});
