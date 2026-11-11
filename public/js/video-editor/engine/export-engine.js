'use strict';

/**
 * MDY Video Editor Pro — Browser Export Engine
 * 100% local, client-side video rendering & export with MediaRecorder / WebCodecs fallback
 */
const _eeScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_eeScope.MDY_EXPORT_ENGINE = (function () {
  const compositor = _eeScope.MDY_RENDER_COMPOSITOR || (typeof require !== 'undefined' ? require('./render-compositor') : null);
  const audioEngine = _eeScope.MDY_AUDIO_ENGINE || (typeof require !== 'undefined' ? require('./audio-engine') : null);

  let isRendering = false;
  let shouldCancel = false;

  const RESOLUTION_PRESETS = {
    '480p': { baseWidth: 854, baseHeight: 480, bitrate: 2_500_000 },
    '720p': { baseWidth: 1280, baseHeight: 720, bitrate: 5_000_000 },
    '1080p': { baseWidth: 1920, baseHeight: 1080, bitrate: 10_000_000 },
    '1440p': { baseWidth: 2560, baseHeight: 1440, bitrate: 18_000_000 },
    '2160p': { baseWidth: 3840, baseHeight: 2160, bitrate: 35_000_000 },
  };

  function getSupportedMimeType(preferredFormat = 'mp4') {
    const mp4Types = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
    ];
    const webmTypes = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];

    if (preferredFormat === 'mp4') {
      for (const t of mp4Types) {
        if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) {
          return { mimeType: t, ext: 'mp4' };
        }
      }
    }

    for (const t of webmTypes) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) {
        return { mimeType: t, ext: 'webm' };
      }
    }

    // Default fallback
    return { mimeType: 'video/webm', ext: 'webm' };
  }

  function calculateDimensions(resKey, aspectRatio = '16:9') {
    const preset = RESOLUTION_PRESETS[resKey] || RESOLUTION_PRESETS['1080p'];
    let w = preset.baseWidth;
    let h = preset.baseHeight;

    if (aspectRatio === '9:16') {
      w = preset.baseHeight;
      h = preset.baseWidth;
    } else if (aspectRatio === '1:1') {
      w = preset.baseHeight;
      h = preset.baseHeight;
    } else if (aspectRatio === '4:5') {
      w = preset.baseHeight;
      h = Math.round(preset.baseHeight * 1.25);
    } else if (aspectRatio === '21:9') {
      w = Math.round(preset.baseHeight * 2.37);
      h = preset.baseHeight;
    }

    // Ensure even dimensions for video codecs
    w = w % 2 === 0 ? w : w - 1;
    h = h % 2 === 0 ? h : h - 1;

    return { width: w, height: h, bitrate: preset.bitrate };
  }

  /**
   * Starts local client-side rendering of the project.
   */
  async function exportVideo(project, options = {}, onProgress = null) {
    if (isRendering) throw new Error('A render job is already in progress.');
    if (!project || !project.tracks) throw new Error('Invalid project structure.');

    isRendering = true;
    shouldCancel = false;

    const resKey = options.resolution || '1080p';
    const fps = Number(options.fps || project.fps || 30);
    const preferredFormat = options.format || 'mp4';
    const qualityMultiplier = options.quality === 'high' ? 1.5 : options.quality === 'low' ? 0.6 : 1.0;

    const { width, height, bitrate: baseBitrate } = calculateDimensions(resKey, project.aspectRatio);
    const targetBitrate = Math.round(baseBitrate * qualityMultiplier);

    const { mimeType, ext } = getSupportedMimeType(preferredFormat);
    const totalDuration = Math.max(1, project.duration);
    const totalFrames = Math.ceil(totalDuration * fps);
    const frameIntervalSecs = 1 / fps;

    if (onProgress) onProgress({ progress: 1, stage: 'Preparing media & canvas...' });

    // 1. Create offline export canvas
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = width;
    exportCanvas.height = height;
    const ctx = exportCanvas.getContext('2d');

    // 2. Prepare media elements map
    const mediaElements = new Map();
    if (window.MDY_PLAYBACK_ENGINE) {
      project.mediaLibrary.forEach((m) => {
        const el = window.MDY_PLAYBACK_ENGINE.getMediaElement(m.id);
        if (el) mediaElements.set(m.id, el);
      });
    }

    // 3. Render audio tracks offline
    if (onProgress) onProgress({ progress: 5, stage: 'Rendering audio tracks...' });
    const renderedAudioBuffer = await audioEngine.renderOfflineAudio(project.tracks, totalDuration);

    // 4. Setup MediaStream & Audio Destination
    const stream = exportCanvas.captureStream(fps);
    let audioStreamTrack = null;

    if (renderedAudioBuffer && typeof AudioContext !== 'undefined') {
      try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const dest = audioCtx.createMediaStreamDestination();
        const src = audioCtx.createBufferSource();
        src.buffer = renderedAudioBuffer;
        src.connect(dest);
        src.start(0);

        if (dest.stream && dest.stream.getAudioTracks().length > 0) {
          audioStreamTrack = dest.stream.getAudioTracks()[0];
          stream.addTrack(audioStreamTrack);
        }
      } catch (err) {
        console.warn('Could not attach audio track to export stream:', err);
      }
    }

    // 5. Initialize MediaRecorder
    const recordedChunks = [];
    let recorder;
    try {
      recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: targetBitrate,
      });
    } catch (_) {
      recorder = new MediaRecorder(stream);
    }

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        recordedChunks.push(e.data);
      }
    };

    const completionPromise = new Promise((resolve, reject) => {
      recorder.onstop = () => {
        if (shouldCancel) {
          reject(new Error('Export cancelled by user.'));
        } else {
          const blob = new Blob(recordedChunks, { type: mimeType });
          resolve({ blob, ext, mimeType, width, height, duration: totalDuration });
        }
      };
      recorder.onerror = (e) => reject(new Error('MediaRecorder error: ' + (e.error?.message || 'Unknown error')));
    });

    recorder.start(100);

    // 6. Frame-by-frame rendering loop
    const frameDelayMs = Math.max(8, Math.floor(1000 / fps));
    const startTime = performance.now();

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (shouldCancel) {
        recorder.stop();
        isRendering = false;
        throw new Error('Export cancelled by user.');
      }

      const t = frameIdx * frameIntervalSecs;

      // Render video and overlay frame onto exportCanvas
      compositor.renderFrame(ctx, width, height, project.tracks, t, mediaElements);

      // Report progress
      const pct = Math.min(98, 10 + Math.round((frameIdx / totalFrames) * 88));
      const elapsed = (performance.now() - startTime) / 1000;
      const rate = frameIdx > 0 ? elapsed / frameIdx : 0;
      const remaining = Math.max(0, Math.round((totalFrames - frameIdx) * rate));

      if (onProgress && frameIdx % 5 === 0) {
        onProgress({
          progress: pct,
          stage: `Rendering frame ${frameIdx + 1}/${totalFrames}`,
          etaSeconds: remaining,
        });
      }

      // Small tick delay to allow recorder to capture frame
      await new Promise((r) => setTimeout(r, frameDelayMs));
    }

    if (onProgress) onProgress({ progress: 99, stage: 'Finalizing export file container...' });

    // Allow recorder to collect trailing buffers
    await new Promise((r) => setTimeout(r, 400));
    recorder.stop();

    const result = await completionPromise;
    isRendering = false;

    if (onProgress) onProgress({ progress: 100, stage: 'Export complete!' });
    return result;
  }

  function cancelExport() {
    if (isRendering) {
      shouldCancel = true;
    }
  }

  function downloadExportResult(result, projectName = 'MDY_Project') {
    if (!result || !result.blob) return;
    const safeName = (projectName || 'MDY_Video_Edit').replace(/[/\\?%*:|"<>]/g, '_');
    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `${safeName}_${dateStr}.${result.ext}`;

    const url = URL.createObjectURL(result.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1000);
  }

  return {
    exportVideo,
    cancelExport,
    downloadExportResult,
    getSupportedMimeType,
    calculateDimensions,
    isRendering: () => isRendering,
    RESOLUTION_PRESETS,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _eeScope.MDY_EXPORT_ENGINE;
}
