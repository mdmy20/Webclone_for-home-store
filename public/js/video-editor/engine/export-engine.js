'use strict';

/**
 * MDY Video Editor Pro — Browser Export Engine
 * 100% local, client-side video & audio rendering with MediaRecorder + WebCodecs probing
 * Supports MP4, MOV, WebM, M4A/WAV, H.264, H.265 (if browser-supported), VP9, AV1, and HDR capability probing.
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

  function isRecorderSupported(mime) {
    return typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime);
  }

  /**
   * Probes real browser encoding capabilities via WebCodecs & MediaRecorder.
   */
  async function probeExportCapabilities() {
    const hasWebCodecs = typeof VideoEncoder !== 'undefined' && typeof VideoEncoder.isConfigSupported === 'function';
    const hasMediaRecorder = typeof MediaRecorder !== 'undefined';

    const probeCodec = async (codecStr) => {
      if (!hasWebCodecs) return false;
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec: codecStr,
          width: 1280,
          height: 720,
          bitrate: 4_000_000,
          framerate: 30,
        });
        return Boolean(res && res.supported);
      } catch (_) {
        return false;
      }
    };

    const h264WebCodecs = await probeCodec('avc1.42E01E');
    const h265WebCodecs = await probeCodec('hev1.1.6.L93.B0') || await probeCodec('hvc1.1.6.L93.B0');
    const av1WebCodecs = await probeCodec('av01.0.08M.08');
    const vp9WebCodecs = await probeCodec('vp09.00.10.08');
    const hdr10WebCodecs = await probeCodec('vp09.02.10.10') || await probeCodec('hev1.2.4.L120.90');

    const recMp4H264 = isRecorderSupported('video/mp4;codecs=avc1.42E01E,mp4a.40.2') || isRecorderSupported('video/mp4;codecs=avc1,mp4a.40.2') || isRecorderSupported('video/mp4');
    const recMp4H265 = isRecorderSupported('video/mp4;codecs=hev1,mp4a.40.2') || isRecorderSupported('video/mp4;codecs=hvc1,mp4a.40.2');
    const recWebmVp9 = isRecorderSupported('video/webm;codecs=vp9,opus') || isRecorderSupported('video/webm');
    const recWebmAv1 = isRecorderSupported('video/webm;codecs=av01,opus');
    const recM4a = isRecorderSupported('audio/mp4;codecs=mp4a.40.2') || isRecorderSupported('audio/mp4');

    return {
      hasWebCodecs,
      hasMediaRecorder,
      containers: {
        mp4: recMp4H264 || hasMediaRecorder,
        mov: recMp4H264 || isRecorderSupported('video/quicktime'),
        webm: recWebmVp9 || hasMediaRecorder,
        m4a: true, // Uses audio/mp4 MediaRecorder when available, or offline lossless WAV fallback
      },
      codecs: {
        h264: { supported: h264WebCodecs || recMp4H264, note: (h264WebCodecs || recMp4H264) ? 'Supported' : 'Uses browser fallback container' },
        h265: { supported: h265WebCodecs || recMp4H265, note: (h265WebCodecs || recMp4H265) ? 'Hardware/OS encoder available' : 'Unavailable in this browser; falls back to H.264/VP9' },
        av1: { supported: av1WebCodecs || recWebmAv1, note: (av1WebCodecs || recWebmAv1) ? 'Supported' : 'Unavailable in this browser' },
        vp9: { supported: vp9WebCodecs || recWebmVp9, note: 'Supported via WebM' },
        hdr: { supported: hdr10WebCodecs, note: hdr10WebCodecs ? '10-bit PQ/HLG encoder detected (SDR 8-bit canvas pipeline warning)' : 'Standard SDR 8-bit canvas export (HDR metadata pass-through unavailable)' },
        dolbyVision: { supported: false, note: 'Dolby Vision proprietary RPU encoding is not supported by browser WebCodecs or MediaRecorder.' },
      },
    };
  }

  function getSupportedMimeType(preferredFormat = 'mp4', codec = 'auto') {
    if (preferredFormat === 'm4a') {
      const m4aTypes = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'];
      for (const t of m4aTypes) {
        if (isRecorderSupported(t)) return { mimeType: t, ext: 'm4a', isAudioOnly: true };
      }
      return { mimeType: 'audio/wav', ext: 'wav', isAudioOnly: true, fallbackNote: 'AAC/M4A MediaRecorder unavailable in this browser; exported lossless PCM WAV instead.' };
    }

    const codecPrefMp4 = codec === 'h265'
      ? ['video/mp4;codecs=hvc1,mp4a.40.2', 'video/mp4;codecs=hev1,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4']
      : ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4'];

    const codecPrefWebm = codec === 'av1'
      ? ['video/webm;codecs=av01,opus', 'video/webm;codecs=vp9,opus', 'video/webm']
      : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

    if (preferredFormat === 'mov') {
      if (isRecorderSupported('video/quicktime')) {
        return { mimeType: 'video/quicktime', ext: 'mov' };
      }
      for (const t of codecPrefMp4) {
        if (isRecorderSupported(t)) {
          return { mimeType: t, ext: 'mov', fallbackNote: 'Encoded ISO-BMFF H.264/AAC wrapped as QuickTime-compatible .mov' };
        }
      }
    }

    if (preferredFormat === 'mp4' || preferredFormat === 'mov') {
      for (const t of codecPrefMp4) {
        if (isRecorderSupported(t)) {
          return { mimeType: t, ext: preferredFormat === 'mov' ? 'mov' : 'mp4' };
        }
      }
    }

    for (const t of codecPrefWebm) {
      if (isRecorderSupported(t)) {
        return {
          mimeType: t,
          ext: 'webm',
          fallbackNote: preferredFormat !== 'webm' ? `Browser MediaRecorder does not support ${preferredFormat.toUpperCase()} natively; fell back to WebM.` : undefined,
        };
      }
    }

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

    w = w % 2 === 0 ? w : w - 1;
    h = h % 2 === 0 ? h : h - 1;
    return { width: w, height: h, bitrate: preset.bitrate };
  }

  /**
   * Converts an AudioBuffer to a downloadable 16-bit PCM WAV Blob (offline, zero browser codec gaps).
   */
  function audioBufferToWavBlob(buffer) {
    const numChannels = Math.min(2, buffer.numberOfChannels || 1);
    const sampleRate = buffer.sampleRate || 44100;
    const length = buffer.length || 0;
    const dataBytes = length * numChannels * 2;
    const ab = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(ab);

    const writeStr = (off, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * 2, true);
    view.setUint16(32, numChannels * 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataBytes, true);

    const ch0 = buffer.getChannelData(0);
    const ch1 = numChannels > 1 ? buffer.getChannelData(1) : ch0;
    let offset = 44;
    for (let i = 0; i < length; i++) {
      const s0 = Math.max(-1, Math.min(1, ch0[i] || 0));
      view.setInt16(offset, s0 < 0 ? s0 * 0x8000 : s0 * 0x7fff, true);
      offset += 2;
      if (numChannels > 1) {
        const s1 = Math.max(-1, Math.min(1, ch1[i] || 0));
        view.setInt16(offset, s1 < 0 ? s1 * 0x8000 : s1 * 0x7fff, true);
        offset += 2;
      }
    }

    return typeof Blob !== 'undefined' ? new Blob([ab], { type: 'audio/wav' }) : new Uint8Array(ab);
  }

  function seekVideoElement(videoEl, targetTime) {
    return new Promise((resolve) => {
      if (!videoEl || videoEl.tagName !== 'VIDEO') return resolve();
      const clamped = Math.max(0, Math.min(videoEl.duration || 99999, targetTime));
      if (Math.abs((videoEl.currentTime || 0) - clamped) < 0.04 && videoEl.readyState >= 2) {
        return resolve();
      }
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          videoEl.removeEventListener('seeked', finish);
          resolve();
        }
      };
      const timer = setTimeout(finish, 260);
      videoEl.addEventListener('seeked', finish);
      try {
        videoEl.currentTime = clamped;
      } catch (_) {
        finish();
      }
    });
  }

  /**
   * Starts local client-side rendering of the project (baking tracks, grading, LUTs, masks, tracking, stabilization, keyframes).
   */
  async function exportVideo(project, options = {}, onProgress = null) {
    if (isRendering) throw new Error('A render job is already in progress.');
    if (!project || !project.tracks) throw new Error('Invalid project structure.');

    if (options.codec === 'dolby-vision') {
      throw new Error('Dolby Vision proprietary encoding is not supported in browser WebCodecs or MediaRecorder. Please select H.264, H.265, AV1, or VP9.');
    }

    isRendering = true;
    shouldCancel = false;

    try {
      const resKey = options.resolution || '1080p';
      const fps = Number(options.fps || project.fps || 30);
      const preferredFormat = (options.format || 'mp4').toLowerCase();
      const codec = (options.codec || 'auto').toLowerCase();
      const qualityMultiplier = options.quality === 'high' ? 1.5 : options.quality === 'low' ? 0.6 : 1.0;

      const { width, height, bitrate: baseBitrate } = calculateDimensions(resKey, project.aspectRatio);
      const targetBitrate = Math.round(baseBitrate * qualityMultiplier);
      const formatInfo = getSupportedMimeType(preferredFormat, codec);
      const totalDuration = Math.max(1, project.duration);

      if (onProgress) onProgress({ progress: 2, stage: 'Rendering multi-track audio mix...' });
      const renderedAudioBuffer = await audioEngine.renderOfflineAudio(project.tracks, totalDuration);

      // Audio-only fast path (M4A / WAV)
      if (formatInfo.isAudioOnly) {
        if (onProgress) onProgress({ progress: 50, stage: `Encoding audio (${formatInfo.ext.toUpperCase()})...` });
        if (!renderedAudioBuffer) {
          throw new Error('No audio tracks or clips produced sound to export.');
        }

        if (formatInfo.mimeType === 'audio/wav' || typeof MediaRecorder === 'undefined') {
          const wavBlob = audioBufferToWavBlob(renderedAudioBuffer);
          if (onProgress) onProgress({ progress: 100, stage: 'Audio export complete!' });
          return {
            blob: wavBlob,
            ext: 'wav',
            mimeType: 'audio/wav',
            width: 0,
            height: 0,
            duration: totalDuration,
            fallbackNote: formatInfo.fallbackNote,
          };
        }

        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const dest = audioCtx.createMediaStreamDestination();
        const src = audioCtx.createBufferSource();
        src.buffer = renderedAudioBuffer;
        src.connect(dest);
        const chunks = [];
        const rec = new MediaRecorder(dest.stream, { mimeType: formatInfo.mimeType });
        rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
        const donePromise = new Promise((resolve, reject) => {
          rec.onstop = () => resolve(new Blob(chunks, { type: formatInfo.mimeType }));
          rec.onerror = (e) => reject(new Error(e.error?.message || 'Audio recorder failed'));
        });
        rec.start(100);
        src.start(0);
        await new Promise((r) => setTimeout(r, Math.min(totalDuration * 1000 + 250, 120000)));
        rec.stop();
        const blob = await donePromise;
        try { audioCtx.close(); } catch (_) {}
        if (onProgress) onProgress({ progress: 100, stage: 'Audio export complete!' });
        return {
          blob,
          ext: formatInfo.ext,
          mimeType: formatInfo.mimeType,
          width: 0,
          height: 0,
          duration: totalDuration,
        };
      }

      const totalFrames = Math.ceil(totalDuration * fps);
      const frameIntervalSecs = 1 / fps;

      if (onProgress) onProgress({ progress: 5, stage: 'Preparing compositor canvas & media...' });

      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = width;
      exportCanvas.height = height;
      const ctx = exportCanvas.getContext('2d');

      const mediaElements = new Map();
      if (_eeScope.MDY_PLAYBACK_ENGINE) {
        (project.mediaLibrary || []).forEach((m) => {
          const el = _eeScope.MDY_PLAYBACK_ENGINE.getMediaElement(m.id);
          if (el) {
            if (el.tagName === 'VIDEO') el.pause();
            mediaElements.set(m.id, el);
          }
        });
      }

      const stream = exportCanvas.captureStream(fps);
      if (renderedAudioBuffer && typeof AudioContext !== 'undefined') {
        try {
          const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          const dest = audioCtx.createMediaStreamDestination();
          const src = audioCtx.createBufferSource();
          src.buffer = renderedAudioBuffer;
          src.connect(dest);
          src.start(0);

          if (dest.stream && dest.stream.getAudioTracks().length > 0) {
            stream.addTrack(dest.stream.getAudioTracks()[0]);
          }
        } catch (err) {
          console.warn('Could not attach audio track to export stream:', err);
        }
      }

      const recordedChunks = [];
      let recorder;
      try {
        recorder = new MediaRecorder(stream, {
          mimeType: formatInfo.mimeType,
          videoBitsPerSecond: targetBitrate,
        });
      } catch (_) {
        recorder = new MediaRecorder(stream);
      }

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordedChunks.push(e.data);
      };

      const completionPromise = new Promise((resolve, reject) => {
        recorder.onstop = async () => {
          if (shouldCancel) {
            reject(new Error('Export cancelled by user.'));
          } else {
            let blob = new Blob(recordedChunks, { type: formatInfo.mimeType });
            if (
              (formatInfo.ext === 'mp4' || formatInfo.ext === 'mov') &&
              typeof window !== 'undefined' &&
              window.MDYMediaConverter &&
              typeof window.MDYMediaConverter.convertBufferToIosProgressiveMedia === 'function'
            ) {
              try {
                const rawBuf = new Uint8Array(await blob.arrayBuffer());
                const fixed = window.MDYMediaConverter.convertBufferToIosProgressiveMedia(rawBuf, formatInfo.ext);
                if (fixed && fixed.blob && fixed.bytes && fixed.bytes.byteLength > 256) {
                  blob = fixed.blob;
                }
              } catch (_) {}
            }
            resolve({
              blob,
              ext: formatInfo.ext,
              mimeType: formatInfo.ext === 'mov' ? 'video/quicktime' : (formatInfo.ext === 'mp4' ? 'video/mp4' : formatInfo.mimeType),
              width,
              height,
              duration: totalDuration,
              codec,
              fallbackNote: formatInfo.fallbackNote,
            });
          }
        };
        recorder.onerror = (e) => reject(new Error('MediaRecorder error: ' + (e.error?.message || 'Unknown error')));
      });

      recorder.start(100);

      const frameDelayMs = Math.max(8, Math.floor(1000 / fps));
      const startTime = performance.now();

      for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
        if (shouldCancel) {
          recorder.stop();
          throw new Error('Export cancelled by user.');
        }

        const t = frameIdx * frameIntervalSecs;

        // Seek active video elements cleanly to current clip source time
        const seekTasks = [];
        for (const tr of project.tracks) {
          if (tr.type === 'audio' || !tr.visible) continue;
          for (const clip of (tr.clips || [])) {
            if (clip.type === 'video' && t >= clip.start && t < clip.start + clip.duration) {
              const el = mediaElements.get(clip.mediaId);
              if (el && el.tagName === 'VIDEO') {
                const clipTime = (t - clip.start) * (clip.speed || 1.0) + (clip.inPoint || 0);
                seekTasks.push(seekVideoElement(el, clipTime));
              }
            }
          }
        }
        if (seekTasks.length > 0) await Promise.all(seekTasks);

        compositor.renderFrame(ctx, width, height, project.tracks, t, mediaElements, {
          luts: project.luts || [],
          bypassGrading: false,
        });

        const pct = Math.min(98, 8 + Math.round((frameIdx / totalFrames) * 90));
        const elapsed = (performance.now() - startTime) / 1000;
        const rate = frameIdx > 0 ? elapsed / frameIdx : 0;
        const remaining = Math.max(0, Math.round((totalFrames - frameIdx) * rate));

        if (onProgress && frameIdx % 4 === 0) {
          onProgress({
            progress: pct,
            stage: `Baking frame ${frameIdx + 1}/${totalFrames} (${width}x${height})`,
            etaSeconds: remaining,
          });
        }

        await new Promise((r) => setTimeout(r, frameDelayMs));
      }

      if (onProgress) onProgress({ progress: 99, stage: `Finalizing ${formatInfo.ext.toUpperCase()} container...` });
      await new Promise((r) => setTimeout(r, 350));
      recorder.stop();

      const result = await completionPromise;
      if (onProgress) onProgress({ progress: 100, stage: 'Export complete!' });
      return result;
    } finally {
      isRendering = false;
    }
  }

  function cancelExport() {
    if (isRendering) shouldCancel = true;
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
    probeExportCapabilities,
    audioBufferToWavBlob,
    calculateDimensions,
    isRendering: () => isRendering,
    RESOLUTION_PRESETS,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _eeScope.MDY_EXPORT_ENGINE;
}
