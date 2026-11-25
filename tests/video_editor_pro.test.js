'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const tc = require('../public/js/video-editor/utils/timecode');
const kf = require('../public/js/video-editor/engine/keyframe-engine');
const timeline = require('../public/js/video-editor/engine/timeline-engine');
const compositor = require('../public/js/video-editor/engine/render-compositor');
const audio = require('../public/js/video-editor/engine/audio-engine');
const exporter = require('../public/js/video-editor/engine/export-engine');
const storage = require('../public/js/video-editor/storage/project-storage');

test('MDY Video Editor Pro — Complete Test Suite', async (t) => {

  // ========================================================
  // 1. TIMECODE & MATH UTILITIES
  // ========================================================
  await t.test('1. Timecode conversion and formatting', () => {
    // 0 seconds at 30fps
    assert.equal(tc.secondsToTimecode(0, 30), '00:00:00:00');

    // 1.5 seconds at 30fps -> 00:00:01:15
    assert.equal(tc.secondsToTimecode(1.5, 30), '00:00:01:15');

    // 65.2 seconds at 30fps -> 1 min 5 secs 6 frames
    assert.equal(tc.secondsToTimecode(65.2, 30), '00:01:05:06');

    // 3661.1 seconds -> 1 hr 1 min 1 sec 3 frames
    assert.equal(tc.secondsToTimecode(3661.1, 30), '01:01:01:03');

    // Reverse parsing
    assert.equal(tc.timecodeToSeconds('00:00:01:15', 30), 1.5);
    assert.equal(tc.timecodeToSeconds('01:00:00:00', 30), 3600);

    // Display time
    assert.equal(tc.secondsToDisplayTime(45), '00:45');
    assert.equal(tc.secondsToDisplayTime(75), '01:15');
    assert.equal(tc.secondsToDisplayTime(3665), '01:01:05');

    // Interpolation & easing
    assert.equal(tc.lerp(10, 20, 0.5), 15);
    assert.equal(tc.clamp(150, 0, 100), 100);
    assert.equal(tc.clamp(-10, 0, 100), 0);

    const midLinear = tc.interpolate(0, 100, 0.5, 'linear');
    assert.equal(midLinear, 50);

    const midEaseIn = tc.interpolate(0, 100, 0.5, 'easeIn');
    assert.equal(midEaseIn, 25); // 0.5 * 0.5 * 100 = 25

    const midEaseOut = tc.interpolate(0, 100, 0.5, 'easeOut');
    assert.equal(midEaseOut, 75); // 0.5 * (2 - 0.5) * 100 = 75
  });

  // ========================================================
  // 2. KEYFRAME ANIMATION ENGINE
  // ========================================================
  await t.test('2. Keyframe evaluation & transform interpolation', () => {
    const keyframes = [
      { time: 1.0, value: 100, easing: 'linear' },
      { time: 3.0, value: 300, easing: 'linear' },
      { time: 5.0, value: 500, easing: 'easeIn' },
    ];

    // Evaluation before first keyframe clamp
    assert.equal(kf.evaluateProperty(keyframes, 0.5, 0), 100);

    // Exact on keyframe
    assert.equal(kf.evaluateProperty(keyframes, 1.0, 0), 100);

    // Midpoint between 1.0 and 3.0 (t = 2.0 -> value = 200)
    assert.equal(kf.evaluateProperty(keyframes, 2.0, 0), 200);

    // After last keyframe clamp
    assert.equal(kf.evaluateProperty(keyframes, 6.0, 0), 500);

    // Add or update keyframe
    const updated = kf.addOrUpdateKeyframe(keyframes, 2.0, 250, 'linear');
    assert.equal(updated.length, 4);
    assert.equal(kf.evaluateProperty(updated, 2.0, 0), 250);

    // Check near
    assert.equal(kf.hasKeyframeNear(updated, 2.01, 0.05), true);
    assert.equal(kf.hasKeyframeNear(updated, 2.5, 0.05), false);

    // Remove near
    const cleaned = kf.removeKeyframeNear(updated, 2.0, 0.05);
    assert.equal(cleaned.length, 3);
    assert.equal(kf.hasKeyframeNear(cleaned, 2.0, 0.05), false);

    // Full clip transform evaluation
    const clip = {
      transform: { positionX: 0, positionY: 0, scale: 1.0, rotation: 0, opacity: 1.0 },
      volume: 1.0,
      keyframes: {
        scale: [
          { time: 0, value: 1.0, easing: 'linear' },
          { time: 2, value: 2.0, easing: 'linear' },
        ],
        opacity: [
          { time: 0, value: 0, easing: 'linear' },
          { time: 1, value: 1.0, easing: 'linear' },
        ],
      },
    };

    const tfMid = kf.evaluateClipTransform(clip, 1.0);
    assert.equal(tfMid.scale, 1.5);
    assert.equal(tfMid.opacity, 1.0);
    assert.equal(tfMid.positionX, 0);
  });

  // ========================================================
  // 3. MULTI-TRACK TIMELINE ENGINE
  // ========================================================
  await t.test('3. Timeline project creation, multi-tracks, and non-destructive operations', () => {
    // 3.1 Project initialization with standard tracks
    const proj16_9 = timeline.createDefaultProject('Test 16:9 Project', '16:9');
    assert.equal(proj16_9.width, 1920);
    assert.equal(proj16_9.height, 1080);
    assert.equal(proj16_9.aspectRatio, '16:9');
    assert.equal(proj16_9.tracks.length, 10);

    const trackIds = proj16_9.tracks.map(t => t.id);
    assert.deepEqual(trackIds, ['track_adj1', 'track_t1', 'track_v4', 'track_v3', 'track_v2', 'track_v1', 'track_a1', 'track_a2', 'track_a3', 'track_a4']);

    const proj9_16 = timeline.createDefaultProject('Test 9:16 Reels', '9:16');
    assert.equal(proj9_16.width, 1080);
    assert.equal(proj9_16.height, 1920);

    const projSquare = timeline.createDefaultProject('Test Square', '1:1');
    assert.equal(projSquare.width, 1080);
    assert.equal(projSquare.height, 1080);

    timeline.setProject(proj16_9);

    // 3.2 Add clips to tracks
    const clip1 = {
      id: 'clip_v1_001',
      name: 'Main Video Scene 1',
      type: 'video',
      startTime: 0,
      endTime: 10,
      duration: 10,
      inPoint: 0,
      outPoint: 10,
      mediaDuration: 30,
      volume: 1.0,
      speed: 1.0,
    };
    timeline.addClipToTrack('track_v1', clip1);

    const clip2 = {
      id: 'clip_v1_002',
      name: 'Main Video Scene 2',
      type: 'video',
      startTime: 10,
      endTime: 25,
      duration: 15,
      inPoint: 0,
      outPoint: 15,
      mediaDuration: 30,
      volume: 1.0,
      speed: 1.0,
    };
    timeline.addClipToTrack('track_v1', clip2);

    const p = timeline.getProject();
    const v1Track = p.tracks.find(t => t.id === 'track_v1');
    assert.equal(v1Track.clips.length, 2);
    assert.equal(p.duration, 25);

    // 3.3 Non-destructive Split at Playhead
    // Split clip1 (0..10) at t = 4.0
    const newPart = timeline.splitClipAtTime('clip_v1_001', 4.0);
    assert.ok(newPart, 'Split must return the second segment');
    assert.equal(v1Track.clips.length, 3);

    const partA = v1Track.clips.find(c => c.id === 'clip_v1_001');
    assert.equal(partA.start, 0);
    assert.equal(partA.duration, 4.0);
    assert.equal(partA.outPoint, 4.0);

    assert.equal(newPart.start, 4.0);
    assert.equal(newPart.duration, 6.0);
    assert.equal(newPart.inPoint, 4.0);
    assert.equal(newPart.outPoint, 10.0);

    // 3.4 Trim clip: start = 5.0, duration = 4.0 (end = 9.0)
    timeline.trimClip(newPart.id, 5.0, 4.0);
    const trimmed = v1Track.clips.find(c => c.id === newPart.id);
    assert.equal(trimmed.start, 5.0);
    assert.equal(trimmed.duration, 4.0);

    // 3.5 Duplicate clip
    const dup = timeline.duplicateClip(partA.id);
    assert.ok(dup, 'Duplicated clip must exist');
    assert.notEqual(dup.id, partA.id);
    assert.equal(dup.start, partA.start + partA.duration);

    // 3.6 Snapping calculations
    // Edges are at 0, 4, 5, 9, 10, 25
    const snapResult1 = timeline.calculateSnapping(3.98, 'dummy_id', 0.1);
    assert.equal(snapResult1, 4.0);

    const snapResult2 = timeline.calculateSnapping(15.2, 'dummy_id', 0.1);
    assert.equal(snapResult2, 15.2);

    // 3.7 Ripple Delete
    // Remove the clip between 5 and 9 (duration 4), shifting subsequent clips backward
    const clipsBeforeRipple = v1Track.clips.slice();
    timeline.rippleDeleteClip(trimmed.id);
    const clipsAfterRipple = v1Track.clips;
    assert.equal(clipsAfterRipple.length, clipsBeforeRipple.length - 1);
    assert.ok(!clipsAfterRipple.some(c => c.id === trimmed.id));

    // 3.8 Undo & Redo
    assert.equal(timeline.canUndo(), true);
    timeline.undo();
    assert.equal(timeline.canRedo(), true);
    timeline.redo();
  });

  // ========================================================
  // 4. AUDIO ENGINE & WAVEFORMS
  // ========================================================
  await t.test('4. Waveform peak generation', () => {
    // Synthetic AudioBuffer mock
    const sampleRate = 44100;
    const duration = 2;
    const length = sampleRate * duration;
    const channelData = new Float32Array(length);

    // Fill with a sine wave
    for (let i = 0; i < length; i++) {
      channelData[i] = Math.sin((i / sampleRate) * 440 * 2 * Math.PI) * 0.8;
    }

    const mockBuffer = {
      getChannelData: () => channelData,
      length,
      sampleRate,
      numberOfChannels: 1,
    };

    const peaks = audio.generateWaveformPeaks(mockBuffer, 50);
    assert.equal(peaks.length, 50);
    peaks.forEach(p => {
      assert.ok(p >= 0 && p <= 1.0, `Peak ${p} must be normalized between 0 and 1`);
      assert.ok(p > 0.6, `Sine wave peak should be near 0.8, got ${p}`);
    });
  });

  // ========================================================
  // 5. RENDER COMPOSITOR & COLOR GRADING
  // ========================================================
  await t.test('5. Filter presets and color grading filter strings', () => {
    // Filter presets exist
    assert.ok(compositor.FILTER_PRESETS.cinematic);
    assert.ok(compositor.FILTER_PRESETS.vintage);
    assert.ok(compositor.FILTER_PRESETS.warm);
    assert.ok(compositor.FILTER_PRESETS.cool);
    assert.ok(compositor.FILTER_PRESETS.bw);
    assert.ok(compositor.FILTER_PRESETS.cyberpunk);
    assert.ok(compositor.FILTER_PRESETS.moody);

    // Preset filter string
    const cineStr = compositor.buildFilterString({}, 'cinematic');
    assert.equal(cineStr, compositor.FILTER_PRESETS.cinematic);

    // Custom color grading combination
    const customStr = compositor.buildFilterString({
      brightness: 20,
      contrast: 30,
      saturation: 15,
      temperature: 40,
    }, 'cool');

    assert.ok(customStr.includes('brightness('));
    assert.ok(customStr.includes('contrast('));
    assert.ok(customStr.includes('saturate('));
    assert.ok(customStr.includes('sepia('));
    assert.ok(customStr.includes(compositor.FILTER_PRESETS.cool));
  });

  // ========================================================
  // 6. EXPORT RESOLUTIONS & DIMENSION CALCULATIONS
  // ========================================================
  await t.test('6. Export dimension, bitrate, and codec preset calculations', () => {
    // 1080p 16:9
    const d1080_16_9 = exporter.calculateDimensions('1080p', '16:9');
    assert.equal(d1080_16_9.width, 1920);
    assert.equal(d1080_16_9.height, 1080);
    assert.equal(d1080_16_9.bitrate, 10_000_000);

    // 1080p 9:16 (TikTok / Reels vertical)
    const d1080_9_16 = exporter.calculateDimensions('1080p', '9:16');
    assert.equal(d1080_9_16.width, 1080);
    assert.equal(d1080_9_16.height, 1920);

    // 720p 1:1 Square
    const d720_1_1 = exporter.calculateDimensions('720p', '1:1');
    assert.equal(d720_1_1.width, 720);
    assert.equal(d720_1_1.height, 720);

    // 4K 2160p Widescreen
    const d4k = exporter.calculateDimensions('2160p', '16:9');
    assert.equal(d4k.width, 3840);
    assert.equal(d4k.height, 2160);

    // Ensure all exported dimensions are strictly even (divisible by 2) for H.264 / VP9 encoders
    ['480p', '720p', '1080p', '1440p', '2160p'].forEach(res => {
      ['16:9', '9:16', '1:1', '4:5', '21:9'].forEach(aspect => {
        const d = exporter.calculateDimensions(res, aspect);
        assert.equal(d.width % 2, 0, `Width must be even for ${res} ${aspect}, got ${d.width}`);
        assert.equal(d.height % 2, 0, `Height must be even for ${res} ${aspect}, got ${d.height}`);
      });
    });
  });

  // ========================================================
  // 7. PROJECT STORAGE & JSON SERIALIZATION
  // ========================================================
  await t.test('7. Project JSON serialization and deserialization', () => {
    const proj = timeline.createDefaultProject('Serial Test Project', '16:9');
    const jsonStr = JSON.stringify(proj);
    const parsed = storage.parseProjectJson(jsonStr);

    assert.ok(parsed, 'Parsed project must be valid');
    assert.equal(parsed.name, 'Serial Test Project');
    assert.equal(parsed.aspectRatio, '16:9');
    assert.ok(parsed.tracks.length >= 5, 'Should contain multi-layer tracks');
    assert.equal(parsed.tracks.length, 10);

    // Invalid JSON handling
    assert.equal(storage.parseProjectJson('not json'), null);
    assert.equal(storage.parseProjectJson('{"noTracks": true}'), null);
  });

  // ========================================================
  // 8. CRITICAL INVARIANTS: ADSENSE & EXISTING APP PROTECTION
  // ========================================================
  await t.test('8. Strict verification of Google AdSense and Navigation invariants', () => {
    const indexPath = path.resolve(__dirname, '../public/index.html');
    const indexHtml = fs.readFileSync(indexPath, 'utf8');

    // 1. Google AdSense Script and Publisher ID MUST be present and untouched
    assert.ok(
      indexHtml.includes('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4173955114890278'),
      'Google AdSense official script with ca-pub-4173955114890278 must remain intact'
    );
    assert.ok(
      indexHtml.includes('ca-pub-4173955114890278'),
      'AdSense publisher ID ca-pub-4173955114890278 must be present'
    );

    // 2. Navigation items must remain intact
    assert.ok(indexHtml.includes('id="navDownloader"'), 'Downloader tab must remain intact');
    assert.ok(indexHtml.includes('id="navFetch"'), 'Fetch Media tab must remain intact');
    assert.ok(indexHtml.includes('data-category="video"'), 'Video tab must remain intact');

    // 3. Video editor CSS and all modular scripts linked in index.html
    assert.ok(indexHtml.includes('/css/video-editor.css'), 'video-editor.css must be linked in index.html');
    [
      '/js/video-editor/utils/timecode.js',
      '/js/video-editor/storage/project-storage.js',
      '/js/video-editor/storage/mdes-format.js',
      '/js/video-editor/storage/cloud-connections.js',
      '/js/video-editor/engine/keyframe-engine.js',
      '/js/video-editor/engine/color-grading-engine.js',
      '/js/video-editor/engine/color-match-engine.js',
      '/js/video-editor/engine/mask-engine.js',
      '/js/video-editor/engine/motion-tracker.js',
      '/js/video-editor/engine/stabilization-engine.js',
      '/js/video-editor/engine/audio-engine.js',
      '/js/video-editor/engine/render-compositor.js',
      '/js/video-editor/engine/playback-engine.js',
      '/js/video-editor/engine/timeline-engine.js',
      '/js/video-editor/engine/export-engine.js',
      '/js/video-editor/components/editor-workspace.js',
    ].forEach((modPath) => {
      assert.ok(indexHtml.includes(modPath), `${modPath} must be loaded in index.html`);
    });

    // 4. CSS file & oauth-callback.html exist and are populated
    const cssPath = path.resolve(__dirname, '../public/css/video-editor.css');
    assert.ok(fs.existsSync(cssPath), 'public/css/video-editor.css must exist');
    const cssContent = fs.readFileSync(cssPath, 'utf8');
    assert.ok(cssContent.length > 5000, `video-editor.css must contain rich styles, got ${cssContent.length} bytes`);
    assert.ok(fs.existsSync(path.resolve(__dirname, '../public/oauth-callback.html')), 'public/oauth-callback.html must exist');
  });

  // ========================================================
  // 9. LOCAL-FIRST STORAGE USAGE & MEDIA CLEARING
  // ========================================================
  await t.test('9. Storage usage estimation and media clearing', async () => {
    assert.equal(typeof storage.getStorageUsage, 'function', 'getStorageUsage must be exposed');
    assert.equal(typeof storage.clearAllMediaBlobs, 'function', 'clearAllMediaBlobs must be exposed');

    const usage = await storage.getStorageUsage();
    assert.ok(usage && typeof usage.usage === 'number', 'Usage must report numeric bytes');
    assert.ok(usage && typeof usage.mediaCount === 'number', 'MediaCount must report numeric count');

    const clearRes = await storage.clearAllMediaBlobs();
    assert.equal(clearRes, true, 'clearAllMediaBlobs must return true');
  });

  // ========================================================
  // 10. MEDIA IMPORT & DRAG-AND-DROP WORKSPACE INTEGRITY
  // ========================================================
  await t.test('10. Workspace import engine and drag-and-drop UI elements', () => {
    const wsPath = path.resolve(__dirname, '../public/js/video-editor/components/editor-workspace.js');
    const wsContent = fs.readFileSync(wsPath, 'utf8');

    const expectedFormats = ['mp4', 'mov', 'm4v', 'webm', 'mp3', 'wav', 'aac', 'm4a', 'jpg', 'jpeg', 'png', 'webp'];
    expectedFormats.forEach(fmt => {
      const reg = new RegExp(`\\b${fmt}\\b`, 'i');
      assert.ok(reg.test(wsContent), `Workspace must support media format extension .${fmt}`);
    });

    assert.ok(wsContent.includes('veBtnImportMedia'), 'Import button ID must be present');
    assert.ok(wsContent.includes('veMediaDropZone'), 'Drop zone ID must be present');
    assert.ok(wsContent.includes('veMediaFileInput'), 'File input ID must be present');
    assert.ok(wsContent.includes('veImportProgressBox'), 'Import progress box ID must be present');
    assert.ok(wsContent.includes('veStorageIndicator'), 'Storage indicator must be present');
    assert.ok(wsContent.includes('removeMediaAsset'), 'Asset removal action must be present');
    assert.ok(wsContent.includes('data-media-id'), 'Media cards must support data-media-id');
    assert.ok(wsContent.includes('ve-lane-drag-over'), 'Timeline tracks must support dragover highlighting');
  });

  // ========================================================
  // 11. SECTION 6.1: PREMIERE MULTI-TRACK ADD/REMOVE/SOLO/INSERT/OVERWRITE/GROUP/LINK
  // ========================================================
  await t.test('11. Section 6.1 Premiere multi-layer track, insert/overwrite, group/link operations', () => {
    const p = timeline.createDefaultProject('NLE Pro Test', '16:9');
    timeline.setProject(p);

    const v4 = timeline.addTrack('video', 'Overlay V5');
    assert.ok(v4 && v4.name === 'Overlay V5');
    assert.equal(p.tracks.length, 11);

    assert.equal(timeline.renameTrack(v4.id, 'B-Roll V4'), true);
    assert.equal(v4.name, 'B-Roll V4');

    timeline.setTrackHeight(v4.id, 72);
    assert.equal(v4.height, 72);

    timeline.toggleTrackSolo(v4.id);
    assert.equal(timeline.isTrackVisible(v4), true);
    const v1 = p.tracks.find(t => t.id === 'track_v1');
    assert.equal(timeline.isTrackVisible(v1), false, 'Non-solo track must be hidden when another visual track is soloed');
    timeline.toggleTrackSolo(v4.id);

    // Insert edit shifts existing clips right
    const c1 = timeline.addClipToTrack('track_v1', { id: 'ins_c1', name: 'Shot 1', type: 'video', start: 0, duration: 5 });
    const cIns = timeline.insertClipAt('track_v1', { id: 'ins_c2', name: 'Cutaway', type: 'video', start: 2, duration: 3 });
    assert.ok(cIns);
    assert.equal(v1.clips.length, 3, 'Insert at middle splits existing clip and shifts tail right');
    const tail = v1.clips[2];
    assert.equal(tail.start, 5, 'Tail segment must shift to start at 2 + 3 = 5');

    // Overwrite edit replaces range without shifting later clips
    const cOv = timeline.overwriteClipAt('track_v1', { id: 'ov_c1', name: 'Overwrite', type: 'video', start: 1, duration: 4.5 });
    assert.ok(cOv);
    assert.ok(v1.clips.some(c => c.id === 'ov_c1'));

    // Copy, Paste, Group, Link
    const cA = timeline.addClipToTrack('track_v2', { id: 'g1', name: 'Clip A', type: 'video', start: 0, duration: 2 });
    const cB = timeline.addClipToTrack('track_a1', { id: 'g2', name: 'Audio B', type: 'audio', start: 0, duration: 2 });
    timeline.selectMultipleClips([cA.id, cB.id]);
    assert.equal(timeline.copySelectedClips(), 2);
    const pasted = timeline.pasteClipsAt(8);
    assert.equal(pasted.length, 2);
    assert.equal(pasted[0].start, 8);

    const grpId = timeline.groupSelectedClips();
    assert.ok(grpId);
    assert.equal(timeline.linkClips(cA.id, cB.id), true);
    assert.equal(timeline.getGroupAndLinkedMates(cA.id).has(cB.id), true);
    assert.equal(timeline.ungroupSelectedClips(), true);
    assert.equal(timeline.unlinkClip(cA.id), true);

    assert.equal(timeline.removeTrack(v4.id), true);
  });

  // ========================================================
  // 12. SECTION 6.2: COLOR GRADING, .CUBE LUT PARSING, CURVES & SCOPES
  // ========================================================
  await t.test('12. Section 6.2 Color Grading, .cube 3D LUT parser, curves, and scopes', () => {
    const cg = require('../public/js/video-editor/engine/color-grading-engine');

    const cubeText = [
      'TITLE "Test Teal Orange"',
      'LUT_3D_SIZE 2',
      'DOMAIN_MIN 0.0 0.0 0.0',
      'DOMAIN_MAX 1.0 1.0 1.0',
      '0.0 0.0 0.0',
      '1.0 0.0 0.0',
      '0.0 1.0 0.0',
      '1.0 1.0 0.0',
      '0.0 0.0 1.0',
      '1.0 0.0 1.0',
      '0.0 1.0 1.0',
      '1.0 1.0 1.0',
    ].join('\n');

    const lut = cg.parseCubeLut(cubeText, 'Identity 2x2x2');
    assert.equal(lut.type, '3d');
    assert.equal(lut.size, 2);
    const sampled = cg.sampleLut(lut, 0.5, 0.25, 0.75);
    assert.ok(Math.abs(sampled[0] - 0.5) < 0.001);
    assert.ok(Math.abs(sampled[1] - 0.25) < 0.001);
    assert.ok(Math.abs(sampled[2] - 0.75) < 0.001);

    const curveLut = cg.buildCurveLut([[0, 0], [0.5, 0.7], [1, 1]]);
    assert.equal(curveLut.length, 256);
    assert.ok(curveLut[128] > 0.6, 'Raised midpoint curve should brighten midtones');

    // Pixel transform verification
    const imgData = {
      width: 4,
      height: 4,
      data: new Uint8ClampedArray(4 * 4 * 4).fill(120),
    };
    for (let i = 3; i < imgData.data.length; i += 4) imgData.data[i] = 255;

    const grade = cg.createDefaultGrading();
    grade.exposure = 0.8;
    grade.temperature = 30;
    cg.applyColorGradingToImageData(imgData, grade, lut);
    assert.ok(imgData.data[0] > 130, 'Positive exposure + warm temperature must increase Red channel');
    assert.ok(imgData.data[0] > imgData.data[2], 'Warm temperature must push Red higher than Blue');

    const scopes = cg.computeVideoScopes(imgData);
    assert.equal(scopes.binsW, 128);
    assert.ok(scopes.waveBins.some(v => v > 0));
    assert.ok(scopes.paradeR.some(v => v > 0));
    assert.ok(scopes.vectorPlot.some(v => v > 0));
  });

  // ========================================================
  // 13. SECTION 6.3: AI-ASSISTED REFERENCE PHOTO COLOR MATCH
  // ========================================================
  await t.test('13. Section 6.3 Reference Photo Color Match statistical analysis', () => {
    const cm = require('../public/js/video-editor/engine/color-match-engine');

    const makeSolidImg = (r, g, b) => {
      const data = new Uint8ClampedArray(16 * 16 * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
      }
      return { width: 16, height: 16, data };
    };

    const warmBrightRef = cm.analyzeImageColorStats(makeSolidImg(220, 175, 110));
    const coolDarkTarget = cm.analyzeImageColorStats(makeSolidImg(60, 80, 115));

    assert.ok(warmBrightRef.meanLuma > coolDarkTarget.meanLuma);
    assert.ok(warmBrightRef.temperatureBias > 0);
    assert.ok(warmBrightRef.palette.length >= 1);

    const profileFull = cm.generateColorMatchProfile(coolDarkTarget, warmBrightRef, 100);
    assert.ok(profileFull.grading.exposure > 0, 'Matching dark clip to bright ref should raise exposure');
    assert.ok(profileFull.grading.temperature > 0, 'Matching cool clip to warm ref should raise temperature');

    const profileHalf = cm.generateColorMatchProfile(coolDarkTarget, warmBrightRef, 50);
    assert.ok(profileHalf.grading.exposure < profileFull.grading.exposure, '50% intensity should produce gentler adjustments');
  });

  // ========================================================
  // 14. SECTION 6.4: CUBIC BEZIER & MULTI-PROPERTY KEYFRAMES
  // ========================================================
  await t.test('14. Section 6.4 Cubic Bezier interpolation & multi-property keyframes', () => {
    const bzMid = tc.interpolate(0, 100, 0.5, 'bezier', { x1: 0.42, y1: 0, x2: 0.58, y2: 1 });
    assert.ok(Math.abs(bzMid - 50) < 2, `Symmetric Bezier at t=0.5 should be near 50, got ${bzMid}`);
    assert.equal(tc.interpolate(10, 90, 0.8, 'hold'), 10);

    const clip = {
      transform: { positionX: 0, positionY: 0, scale: 1, rotation: 0, opacity: 1 },
      crop: { top: 0, bottom: 0, left: 0, right: 0 },
      volume: 1,
      color: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, intensity: 100 },
      keyframes: {
        cropLeft: [{ time: 0, value: 0, easing: 'linear' }, { time: 2, value: 20, easing: 'linear' }],
        colorExposure: [{ time: 0, value: 0, easing: 'linear' }, { time: 2, value: 1.0, easing: 'linear' }],
      },
    };
    const ev = kf.evaluateClipTransform(clip, 1.0);
    assert.equal(ev.cropLeft, 10);
    assert.equal(ev.colorExposure, 0.5);
  });

  // ========================================================
  // 15. SECTION 6.5: MASKING SYSTEM
  // ========================================================
  await t.test('15. Section 6.5 Masking shapes, inversion, feather & tracking attachment', () => {
    const maskEngine = require('../public/js/video-editor/engine/mask-engine');
    const rectMask = maskEngine.createMask('rectangle', { feather: 12, inverted: true });
    const bezMask = maskEngine.createMask('bezier');

    assert.equal(rectMask.shape, 'rectangle');
    assert.equal(rectMask.inverted, true);
    assert.equal(bezMask.shape, 'bezier');
    assert.equal(bezMask.points.length, 4);

    const state = maskEngine.evaluateMaskState(rectMask, 1.0, { dx: 5, dy: -3 });
    assert.equal(state.feather, 12);
    assert.equal(state.offsetX, 5);
    assert.equal(state.offsetY, -3);
  });

  // ========================================================
  // 16. SECTION 6.6: ZNCC MOTION TRACKER
  // ========================================================
  await t.test('16. Section 6.6 Synthetic ZNCC Motion Tracking accuracy & manual correction', () => {
    const mt = require('../public/js/video-editor/engine/motion-tracker');
    const W = 80, H = 60;

    const makeFrame = (cx, cy, time) => {
      const luma = new Float32Array(W * H).fill(0.15);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const dx = x - cx, dy = y - cy;
          if (Math.abs(dx) <= 4 && Math.abs(dy) <= 4) {
            luma[y * W + x] = (dx === 0 && dy === 0) ? 0.95 : 0.78;
          }
        }
      }
      return { time, luma, width: W, height: H };
    };

    const frames = [
      makeFrame(30, 25, 0.0),
      makeFrame(36, 29, 0.1),
      makeFrame(42, 33, 0.2),
    ];

    const tracked = mt.trackLumaSequence(frames, { x: 30 / W, y: 25 / H, w: 0.14, h: 0.18 }, 'forward');
    assert.equal(tracked.points.length, 3);
    assert.ok(tracked.points[2].confidence > 0.85, `Expected high ZNCC confidence, got ${tracked.points[2].confidence}`);
    assert.ok(Math.abs(tracked.points[2].x * W - 42) <= 1.2, `Expected tracked X near 42, got ${tracked.points[2].x * W}`);
    assert.ok(Math.abs(tracked.points[2].y * H - 33) <= 1.2, `Expected tracked Y near 33, got ${tracked.points[2].y * H}`);

    mt.applyManualCorrection(tracked, 0.2, 0.55, 0.60);
    const evalMid = mt.evaluateTrackAtTime(tracked, 0.2);
    assert.equal(evalMid.x, 0.55);
  });

  // ========================================================
  // 17. SECTION 6.7: VIDEO STABILIZATION ENGINE
  // ========================================================
  await t.test('17. Section 6.7 Global block-matching stabilization & low-confidence diagnostics', () => {
    const stab = require('../public/js/video-editor/engine/stabilization-engine');
    const W = 96, H = 64;

    const makeTexturedFrame = (ox, oy, time) => {
      const luma = new Float32Array(W * H);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const sx = x - ox, sy = y - oy;
          luma[y * W + x] = 0.5 + 0.3 * Math.sin(sx * 0.35) * Math.cos(sy * 0.35);
        }
      }
      return { time, luma, width: W, height: H };
    };

    const shaky = [
      makeTexturedFrame(0, 0, 0),
      makeTexturedFrame(3, -2, 0.1),
      makeTexturedFrame(-3, 2, 0.2),
      makeTexturedFrame(2, -1, 0.3),
      makeTexturedFrame(0, 0, 0.4),
    ];
    const res = stab.analyzeStabilizationFrames(shaky, { strength: 85, smoothness: 75 });
    assert.equal(res.analyzed, true);
    assert.equal(res.effective, true);
    assert.ok(res.rmsShakePercent > 0.5, 'Must measure non-zero shake on jittery sequence');
    const comp = stab.evaluateStabilizationAtTime(res, 0.1);
    assert.ok(comp.scale >= 1.0);

    // Uniform flat frames should honestly flag low-confidence warning
    const flat = [0, 0.1, 0.2].map(time => ({ time, luma: new Float32Array(W * H).fill(0.5), width: W, height: H }));
    const flatRes = stab.analyzeStabilizationFrames(flat);
    assert.equal(flatRes.effective, false);
    assert.ok(flatRes.reason.toLowerCase().includes('confidence'));
  });

  // ========================================================
  // 18. SECTION 6.9: .MDES ZIP FORMAT, COLLECT & PACKAGE, CREDENTIAL STRIPPING
  // ========================================================
  await t.test('18. Section 6.9 .mdes ZIP packing/unpacking, Collect & Package, and token stripping', async () => {
    const mdes = require('../public/js/video-editor/storage/mdes-format');
    const proj = timeline.createDefaultProject('Portable Package', '16:9');
    proj.mediaLibrary.push({
      id: 'med_test_1',
      name: 'clip.mp4',
      type: 'video',
      duration: 4,
      size: 16,
      source: { type: 'gdrive', location: 'clip.mp4', accessToken: 'SECRET_OAUTH_TOKEN_DO_NOT_SAVE' },
    });
    proj.leakedSecret = 'SECRET_PASSWORD_123';

    const mockStorage = {
      saveMediaBlob: async () => true,
      getMediaBlob: async (id) => (id === 'med_test_1' ? new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) : null),
    };

    const packed = await mdes.packMdesProject(proj, { mode: 'collect-and-package', storage: mockStorage });
    assert.equal(packed.u8[0], 0x50); // 'P'
    assert.equal(packed.u8[1], 0x4b); // 'K'

    const rawText = Buffer.from(packed.u8).toString('utf8');
    assert.equal(rawText.includes('SECRET_OAUTH_TOKEN_DO_NOT_SAVE'), false, '.mdes must NEVER contain OAuth tokens');
    assert.equal(rawText.includes('SECRET_PASSWORD_123'), false, '.mdes must NEVER contain passwords or secrets');

    const unpacked = await mdes.unpackMdesProject(packed.u8, { storage: mockStorage });
    assert.equal(unpacked.manifest.format, 'mdes');
    assert.equal(unpacked.manifest.packageMode, 'collect-and-package');
    assert.equal(unpacked.manifest.embeddedMediaCount, 1);
    assert.equal(unpacked.project.name, 'Portable Package');
    assert.equal(unpacked.project.leakedSecret, undefined);
  });

  // ========================================================
  // 19. SECTION 6.8: CLOUD / FTP / MCP CONNECTIONS & GATEWAY SECURITY
  // ========================================================
  await t.test('19. Section 6.8 Cloud/FTP/MCP security gating & SSRF protection', async () => {
    const cloud = require('../public/js/video-editor/storage/cloud-connections');
    const gw = require('../src/video_editor_gateway');

    const summary = cloud.getAllConnectionSummaries();
    assert.equal(summary.gdrive.connected, false);
    assert.equal(summary.onedrive.connected, false);

    // MCP capability discovery & confirmation guard (with mocked JSON-RPC fetch)
    const origFetch = global.fetch;
    global.fetch = async (url, init) => {
      const req = JSON.parse(init.body);
      if (req.method === 'initialize') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            jsonrpc: '2.0',
            id: req.id,
            result: { capabilities: { resources: true, tools: false }, serverInfo: { name: 'MockMCP' } },
          }),
        };
      }
      if (req.method === 'resources/list') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            jsonrpc: '2.0',
            id: req.id,
            result: { resources: [{ uri: 'mcp://asset/1', name: 'Footage.mp4', mimeType: 'video/mp4' }] },
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    try {
      const srv = await cloud.connectMcpServer({ id: 'mcp_test_1', name: 'Test MCP', endpoint: 'https://mcp.example.com/rpc' });
      assert.equal(srv.connected, true);
      assert.equal(srv.capabilities.resources, true);
      assert.equal(srv.resources.length, 1);

      await assert.rejects(
        () => cloud.readMcpResource(srv.id, 'mcp://asset/1', false),
        /authorization/i
      );
      cloud.removeMcpServer(srv.id);
    } finally {
      global.fetch = origFetch;
    }

    await assert.rejects(
      () => cloud.connectMcpServer({ name: 'Bad MCP', endpoint: 'file:///etc/passwd' }),
      /HTTP or HTTPS/i
    );

    // Gateway SSRF blocking for FTP
    await assert.rejects(() => gw.validatePublicFtpHost('127.0.0.1'), /blocked/i);
    await assert.rejects(() => gw.validatePublicFtpHost('169.254.169.254'), /blocked/i);
    await assert.rejects(() => gw.validatePublicFtpHost('localhost'), /blocked/i);

    const parsedFtp = gw.parseFtpList('drwxr-xr-x 2 user grp 4096 Nov 14 10:00 footage\n-rw-r--r-- 1 user grp 2048000 Nov 14 10:01 clip.mov\n');
    assert.equal(parsedFtp.length, 2);
    assert.equal(parsedFtp[0].isFolder, true);
    assert.equal(parsedFtp[1].name, 'clip.mov');
    assert.equal(parsedFtp[1].size, 2048000);
  });

  // ========================================================
  // 20. SECTION 6.11: EXPORT CAPABILITY PROBE & WAV FALLBACK
  // ========================================================
  await t.test('20. Section 6.11 Export capability probing, audio WAV export & Dolby Vision honesty', async () => {
    const caps = await exporter.probeExportCapabilities();
    assert.equal(caps.codecs.dolbyVision.supported, false);
    assert.ok(caps.codecs.dolbyVision.note.toLowerCase().includes('dolby vision'));

    const m4aInfo = exporter.getSupportedMimeType('m4a');
    assert.equal(m4aInfo.isAudioOnly, true);

    const wav = exporter.audioBufferToWavBlob({
      numberOfChannels: 1,
      sampleRate: 8000,
      length: 100,
      getChannelData: () => new Float32Array(100),
    });
    assert.equal(wav.byteLength || wav.size, 44 + 200);

    await assert.rejects(
      () => exporter.exportVideo(timeline.createDefaultProject('DV', '16:9'), { codec: 'dolby-vision' }),
      /Dolby Vision.*not supported/i
    );
  });

  // ========================================================
  // 21. MDY VIDEO STUDIO — PREMIERE x RESOLVE NLE ARCHITECTURE
  // ========================================================
  await t.test('21. MDY Video Studio routing, neutral dark studio chrome, Resolve Color Wheels & Mobile NLE layout', () => {
    const cg = require('../public/js/video-editor/engine/color-grading-engine');
    const pb = require('../public/js/video-editor/engine/playback-engine');

    const rootDir = path.resolve(__dirname, '..');
    const routerJs = fs.readFileSync(path.join(rootDir, 'public/js/router.js'), 'utf8');
    const coreJs = fs.readFileSync(path.join(rootDir, 'public/js/studio-core.js'), 'utf8');
    const indexHtml = fs.readFileSync(path.join(rootDir, 'public/index.html'), 'utf8');
    const cssText = fs.readFileSync(path.join(rootDir, 'public/css/video-editor.css'), 'utf8');
    const wsJs = fs.readFileSync(path.join(rootDir, 'public/js/video-editor/components/editor-workspace.js'), 'utf8');

    // Dedicated /video/videostudio route & full-viewport immersion toggle
    assert.ok(routerJs.includes('/video/videostudio'), 'router.js must define /video/videostudio route');
    assert.ok(routerJs.includes('ve-studio-active'), 'router.js must toggle ve-studio-active class');
    assert.ok(coreJs.includes('ve-studio-active'), 'studio-core.js must sync ve-studio-active class');
    assert.ok(indexHtml.includes('/video/videostudio'), 'index.html entry navigation must point to /video/videostudio');

    // Neutral flat dark NLE CSS without pink accents or glass blur
    assert.equal(cssText.includes('#ff7248'), false, 'Studio CSS must not contain pink/orange #ff7248 accent');
    assert.ok(cssText.includes('body.ve-studio-active'), 'Studio CSS must style full-viewport body.ve-studio-active');
    assert.ok(cssText.includes('.ve-color-deck'), 'Studio CSS must define .ve-color-deck');
    assert.ok(cssText.includes('.ve-wheel-pad'), 'Studio CSS must define .ve-wheel-pad chromatic color wheels');
    assert.ok(cssText.includes('.ve-tool-palette'), 'Studio CSS must define .ve-tool-palette left tool strip');
    assert.ok(cssText.includes('.ve-vu-meter-pane'), 'Studio CSS must define .ve-vu-meter-pane stereo VU meter');
    assert.ok(cssText.includes('@media (max-width: 900px)'), 'Studio CSS must define responsive <=900px Mobile NLE workspace');

    // Workspace JS chrome & handlers
    assert.equal(wsJs.includes('#ff7248'), false, 'Workspace JS must not contain #ff7248 accent');
    assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(wsJs), false, 'Workspace UI must use crisp SVG icons, zero emojis');
    [
      'veWorkspaceSwitcher',
      'veColorDeck',
      'veWheelPad_${wheel}',
      'veWheelPuck_${wheel}',
      'veWheelLuma_${wheel}',
      'veWheelVals_${wheel}',
      "'lift', 'gamma', 'gain', 'offset'",
      'veColorFilmstrip',
      'veToolPalette',
      'veVuMeterPane',
      'veVuBarL',
      'veVuBarR',
      'veMobileDrawerBar',
      'veShuttleBadge',
      'setupColorWheelsDeck',
      'syncColorDeckFromClip',
      'renderColorFilmstrip',
      'fitTimelineToView',
      'startVuMeterLoop',
      'applyShuttleStep',
    ].forEach((sym) => {
      assert.ok(wsJs.includes(sym), `Workspace must implement ${sym}`);
    });

    // Engine upgrades: Offset wheel + Contrast Pivot, Stereo Master VU, Shuttle/Loop/PreviewScale
    const defGrade = cg.createDefaultGrading();
    assert.ok(defGrade.offset && typeof defGrade.offset.r === 'number', 'Color grading must expose offset wheel');
    assert.equal(defGrade.pivot, 0.5, 'Color grading must expose contrast pivot default 0.5');

    const levels = audio.getMasterLevels();
    assert.ok(levels && typeof levels.leftDb === 'number' && typeof levels.rightDb === 'number', 'Audio engine must return stereo dB levels');
    assert.ok(typeof levels.normL === 'number' && typeof levels.normR === 'number', 'Audio engine must return normalized L/R meter levels');

    assert.equal(typeof pb.setDirection, 'function', 'Playback engine must expose setDirection');
    assert.equal(typeof pb.setPlaybackRate, 'function', 'Playback engine must expose setPlaybackRate');
    assert.equal(typeof pb.setLooping, 'function', 'Playback engine must expose setLooping');
    assert.equal(typeof pb.setPreviewResolution, 'function', 'Playback engine must expose setPreviewResolution');
    assert.equal(typeof pb.setRenderOptions, 'function', 'Playback engine must expose setRenderOptions');
  });

  // ========================================================
  // 22. DRAG-TO-TIMELINE & SOURCE / PROGRAM VIDEO PREVIEW FIXES
  // ========================================================
  await t.test('22. Unified desktop+touch drag-to-timeline and Source/Program video preview reliability', () => {
    const rootDir = path.resolve(__dirname, '..');
    const rcJs = fs.readFileSync(path.join(rootDir, 'public/js/video-editor/engine/render-compositor.js'), 'utf8');
    const pbJs = fs.readFileSync(path.join(rootDir, 'public/js/video-editor/engine/playback-engine.js'), 'utf8');
    const wsJs = fs.readFileSync(path.join(rootDir, 'public/js/video-editor/components/editor-workspace.js'), 'utf8');
    const cssText = fs.readFileSync(path.join(rootDir, 'public/css/video-editor.css'), 'utf8');

    // Render compositor: avoid aggressive 0.08s re-seek loop during live playback & guard readyState >= 2
    assert.ok(rcJs.includes('isPlayingNow ? 0.35 : 0.04'), 'Compositor must use relaxed drift threshold during playback');
    assert.ok(rcJs.includes('mediaEl.readyState >= 2 && mediaEl.videoWidth > 0'), 'Compositor must guard drawImage on decoded video frame');
    assert.ok(rcJs.includes('mediaEl._thumbImg'), 'Compositor must support thumbnail fallback while seeking');

    // Playback engine: sync video elements to clip offset & pass isPlaying to compositor
    assert.ok(pbJs.includes('function syncVideoElementsForTime'), 'Playback engine must sync video elements to exact clip time');
    assert.ok(pbJs.includes('isPlaying,'), 'Playback engine must pass isPlaying into compositor render options');

    // Workspace: offscreen DOM pool, active monitor play/pause, source preview loading, unified drag-to-timeline
    [
      'function ensureOffscreenMediaPool',
      'function attachVideoToMediaPool',
      'function toggleActiveMonitorPlay',
      'function bindMediaPointerDrag',
      'function addDroppedMediaToTimeline',
      'function findTimelineDropTargetAt',
      've-drag-ghost',
      've-timeline-drop-active',
      'veBtnSourceDragTimeline',
      'handleTimelineDrop',
      'vid.load()',
      'vid.currentTime = 0.01',
      'draggable="false"',
    ].forEach((token) => {
      assert.ok(wsJs.includes(token), `editor-workspace.js must implement ${token}`);
    });

    // CSS: explicit .ve-source-video.hidden, drag ghost, drop highlight, touch-visible actions
    [
      '.ve-source-video.hidden',
      '.ve-drag-ghost',
      '.ve-tracks-scrollable.ve-timeline-drop-active',
      '@media (hover: none), (max-width: 900px)',
      '.ve-source-drag-handle',
    ].forEach((rule) => {
      assert.ok(cssText.includes(rule), `video-editor.css must define ${rule}`);
    });
  });

});



