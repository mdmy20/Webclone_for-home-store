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
    assert.equal(proj16_9.tracks.length, 5);

    const trackIds = proj16_9.tracks.map(t => t.id);
    assert.deepEqual(trackIds, ['track_v2', 'track_v1', 'track_t1', 'track_a1', 'track_a2']);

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
    assert.equal(parsed.tracks.length, 5);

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
      indexHtml.includes('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6711078190397912'),
      'Google AdSense official script with ca-pub-6711078190397912 must remain intact'
    );
    assert.ok(
      indexHtml.includes('ca-pub-6711078190397912'),
      'AdSense publisher ID ca-pub-6711078190397912 must be present'
    );

    // 2. Navigation items must remain intact
    assert.ok(indexHtml.includes('id="navDownloader"'), 'Downloader tab must remain intact');
    assert.ok(indexHtml.includes('id="navFetch"'), 'Fetch Media tab must remain intact');
    assert.ok(indexHtml.includes('data-category="video"'), 'Video tab must remain intact');

    // 3. Video editor CSS and modular scripts linked in index.html
    assert.ok(indexHtml.includes('/css/video-editor.css'), 'video-editor.css must be linked in index.html');
    assert.ok(indexHtml.includes('/js/video-editor/utils/timecode.js'), 'timecode.js must be loaded in index.html');
    assert.ok(indexHtml.includes('/js/video-editor/components/editor-workspace.js'), 'editor-workspace.js must be loaded in index.html');

    // 4. CSS file exists and is populated
    const cssPath = path.resolve(__dirname, '../public/css/video-editor.css');
    assert.ok(fs.existsSync(cssPath), 'public/css/video-editor.css must exist');
    const cssContent = fs.readFileSync(cssPath, 'utf8');
    assert.ok(cssContent.length > 5000, `video-editor.css must contain rich styles, got ${cssContent.length} bytes`);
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

    // Supported media format detections
    const expectedFormats = ['mp4', 'mov', 'webm', 'mp3', 'wav', 'aac', 'm4a', 'jpg', 'jpeg', 'png', 'webp'];
    expectedFormats.forEach(fmt => {
      const reg = new RegExp(`\\b${fmt}\\b`, 'i');
      assert.ok(
        reg.test(wsContent),
        `Workspace must support media format extension .${fmt}`
      );
    });

    // Essential UI IDs and classes for local-first import and drag-and-drop
    assert.ok(wsContent.includes('veBtnImportMedia'), 'Import button ID must be present');
    assert.ok(wsContent.includes('veMediaDropZone'), 'Drop zone ID must be present');
    assert.ok(wsContent.includes('veMediaFileInput'), 'File input ID must be present');
    assert.ok(wsContent.includes('veImportProgressBox'), 'Import progress box ID must be present');
    assert.ok(wsContent.includes('veStorageIndicator'), 'Storage indicator must be present');
    assert.ok(wsContent.includes('removeMediaAsset'), 'Asset removal action must be present');
    assert.ok(wsContent.includes('data-media-id'), 'Media cards must support data-media-id');
    assert.ok(wsContent.includes('ve-lane-drag-over'), 'Timeline tracks must support dragover highlighting');
  });

});

