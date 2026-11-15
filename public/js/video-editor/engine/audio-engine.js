'use strict';

/**
 * MDY Video Editor Pro — Audio Engine
 * Web Audio API real-time mixer, waveform peak extraction, and offline export rendering
 */
const _aeScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_aeScope.MDY_AUDIO_ENGINE = (function () {
  let audioCtx = null;
  let masterGain = null;
  let analyserNode = null;
  let meterDataArray = null;
  const audioBufferCache = new Map(); // mediaId -> AudioBuffer
  const activeSources = new Map(); // clipId -> { sourceNode, gainNode }
  let isMuted = false;

  function getAudioContext() {
    if (!audioCtx) {
      const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
      if (AudioCtxClass) {
        audioCtx = new AudioCtxClass();
        masterGain = audioCtx.createGain();
        if (typeof audioCtx.createAnalyser === 'function') {
          analyserNode = audioCtx.createAnalyser();
          analyserNode.fftSize = 256;
          meterDataArray = new Uint8Array(analyserNode.fftSize);
          masterGain.connect(analyserNode);
          analyserNode.connect(audioCtx.destination);
        } else {
          masterGain.connect(audioCtx.destination);
        }
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function getMasterLevels() {
    if (!analyserNode || !meterDataArray || activeSources.size === 0 || isMuted) {
      return { leftDb: -60, rightDb: -60, normL: 0, normR: 0 };
    }
    analyserNode.getByteTimeDomainData(meterDataArray);
    let sumSqL = 0;
    let sumSqR = 0;
    const len = meterDataArray.length;
    for (let i = 0; i < len; i++) {
      const v = (meterDataArray[i] - 128) / 128;
      if (i % 2 === 0) sumSqL += v * v;
      else sumSqR += v * v;
    }
    const rmsL = Math.sqrt(sumSqL / Math.max(1, len / 2));
    const rmsR = Math.sqrt(sumSqR / Math.max(1, len / 2));
    const toDb = (rms) => (rms <= 0.001 ? -60 : Math.max(-60, Math.min(0, 20 * Math.log10(rms))));
    const leftDb = toDb(rmsL);
    const rightDb = toDb(rmsR);
    return {
      leftDb,
      rightDb,
      normL: Math.max(0, Math.min(1, (leftDb + 60) / 60)),
      normR: Math.max(0, Math.min(1, (rightDb + 60) / 60)),
    };
  }

  function getMasterGain() {
    getAudioContext();
    return masterGain;
  }

  function setMasterVolume(val) {
    if (masterGain && audioCtx) {
      masterGain.gain.setValueAtTime(isMuted ? 0 : Math.max(0, Math.min(2, val)), audioCtx.currentTime);
    }
  }

  function toggleMasterMute() {
    isMuted = !isMuted;
    if (masterGain && audioCtx) {
      masterGain.gain.setValueAtTime(isMuted ? 0 : 1, audioCtx.currentTime);
    }
    return isMuted;
  }

  /**
   * Decodes an ArrayBuffer or Blob into an AudioBuffer and caches it.
   */
  async function decodeAudioData(mediaId, arrayBufferOrBlob) {
    if (audioBufferCache.has(mediaId)) {
      return audioBufferCache.get(mediaId);
    }

    const ctx = getAudioContext();
    if (!ctx) return null;

    try {
      let arrayBuffer;
      if (arrayBufferOrBlob instanceof Blob) {
        arrayBuffer = await arrayBufferOrBlob.arrayBuffer();
      } else {
        arrayBuffer = arrayBufferOrBlob.slice(0);
      }

      const decoded = await ctx.decodeAudioData(arrayBuffer);
      audioBufferCache.set(mediaId, decoded);
      return decoded;
    } catch (err) {
      console.warn('Audio decoding failed for mediaId:', mediaId, err);
      return null;
    }
  }

  /**
   * Generates normalized peak amplitudes (0 to 1) for rendering audio waveforms on timeline clips.
   */
  function generateWaveformPeaks(audioBuffer, numPeaks = 300) {
    if (!audioBuffer) return [];
    const channelData = audioBuffer.getChannelData(0);
    const totalSamples = channelData.length;
    const blockSize = Math.floor(totalSamples / numPeaks);
    const peaks = [];

    for (let i = 0; i < numPeaks; i++) {
      const start = i * blockSize;
      let max = 0;
      for (let j = 0; j < blockSize; j++) {
        const val = Math.abs(channelData[start + j] || 0);
        if (val > max) max = val;
      }
      peaks.push(Math.min(1, Math.round(max * 100) / 100));
    }
    return peaks;
  }

  /**
   * Stops all currently playing Web Audio sources.
   */
  function stopAll() {
    activeSources.forEach(({ sourceNode, gainNode }) => {
      try {
        sourceNode.stop();
        sourceNode.disconnect();
        gainNode.disconnect();
      } catch (_) {}
    });
    activeSources.clear();
  }

  /**
   * Starts playing all active audio clips at timeline timestamp `timelineTime`.
   */
  function playActiveClips(tracks, timelineTime) {
    stopAll();
    const ctx = getAudioContext();
    if (!ctx) return;

    const anyAudioSolo = tracks.some(t => t.type === 'audio' && t.solo);

    tracks.forEach((track) => {
      if (track.muted || !track.visible) return;
      if (track.type === 'audio' && anyAudioSolo && !track.solo) return;

      track.clips.forEach((clip) => {
        const clipEnd = clip.start + clip.duration;
        if (timelineTime >= clip.start && timelineTime < clipEnd) {
          const buffer = audioBufferCache.get(clip.mediaId);
          if (!buffer) return;

          const sourceNode = ctx.createBufferSource();
          sourceNode.buffer = buffer;

          const gainNode = ctx.createGain();
          const clipTime = (timelineTime - clip.start) * (clip.speed || 1.0) + (clip.inPoint || 0);

          // Calculate volume with fades
          let vol = clip.volume !== undefined ? clip.volume : 1.0;
          const timeFromStart = timelineTime - clip.start;
          const timeToEnd = clipEnd - timelineTime;

          if (clip.fadeIn && clip.fadeIn > 0 && timeFromStart < clip.fadeIn) {
            vol *= (timeFromStart / clip.fadeIn);
          }
          if (clip.fadeOut && clip.fadeOut > 0 && timeToEnd < clip.fadeOut) {
            vol *= (timeToEnd / clip.fadeOut);
          }

          gainNode.gain.setValueAtTime(Math.max(0, Math.min(2, vol)), ctx.currentTime);
          sourceNode.playbackRate.setValueAtTime(clip.speed || 1.0, ctx.currentTime);

          if (clip.pan && typeof ctx.createStereoPanner === 'function') {
            const panner = ctx.createStereoPanner();
            panner.pan.setValueAtTime(Math.max(-1, Math.min(1, clip.pan)), ctx.currentTime);
            sourceNode.connect(gainNode);
            gainNode.connect(panner);
            panner.connect(masterGain);
          } else {
            sourceNode.connect(gainNode);
            gainNode.connect(masterGain);
          }

          const remainingDuration = (clip.duration - (timelineTime - clip.start)) / (clip.speed || 1.0);
          sourceNode.start(0, clipTime, Math.max(0, remainingDuration));

          activeSources.set(clip.id, { sourceNode, gainNode });
        }
      });
    });
  }

  /**
   * Offline Audio Rendering: Renders entire timeline's mixed audio tracks to an AudioBuffer.
   */
  async function renderOfflineAudio(tracks, totalDuration, sampleRate = 44100) {
    if (totalDuration <= 0) return null;

    const OfflineCtxClass = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtxClass) return null;

    const totalSamples = Math.ceil(totalDuration * sampleRate);
    const offlineCtx = new OfflineCtxClass(2, Math.max(1024, totalSamples), sampleRate);
    const anyAudioSolo = tracks.some(t => t.type === 'audio' && t.solo);

    tracks.forEach((track) => {
      if (track.muted) return;
      if (track.type === 'audio' && anyAudioSolo && !track.solo) return;

      track.clips.forEach((clip) => {
        const buffer = audioBufferCache.get(clip.mediaId);
        if (!buffer) return;

        const src = offlineCtx.createBufferSource();
        src.buffer = buffer;
        src.playbackRate.value = clip.speed || 1.0;

        const gain = offlineCtx.createGain();
        const baseVol = clip.volume !== undefined ? clip.volume : 1.0;

        const startTime = clip.start;
        const dur = clip.duration;
        const fadeIn = clip.fadeIn || 0;
        const fadeOut = clip.fadeOut || 0;

        gain.gain.setValueAtTime(baseVol, startTime);

        if (fadeIn > 0) {
          gain.gain.setValueAtTime(0, startTime);
          gain.gain.linearRampToValueAtTime(baseVol, startTime + Math.min(fadeIn, dur));
        }

        if (fadeOut > 0) {
          const fadeStart = Math.max(startTime, startTime + dur - fadeOut);
          gain.gain.setValueAtTime(baseVol, fadeStart);
          gain.gain.linearRampToValueAtTime(0, startTime + dur);
        }

        if (clip.pan && typeof offlineCtx.createStereoPanner === 'function') {
          const panner = offlineCtx.createStereoPanner();
          panner.pan.value = Math.max(-1, Math.min(1, clip.pan));
          src.connect(gain);
          gain.connect(panner);
          panner.connect(offlineCtx.destination);
        } else {
          src.connect(gain);
          gain.connect(offlineCtx.destination);
        }

        const inPoint = clip.inPoint || 0;
        src.start(startTime, inPoint, dur);
      });
    });

    try {
      const renderedBuffer = await offlineCtx.startRendering();
      return renderedBuffer;
    } catch (err) {
      console.warn('Offline audio rendering error:', err);
      return null;
    }
  }

  return {
    getAudioContext,
    getMasterGain,
    getMasterLevels,
    setMasterVolume,
    toggleMasterMute,
    decodeAudioData,
    generateWaveformPeaks,
    playActiveClips,
    stopAll,
    renderOfflineAudio,
    getAudioBuffer: (id) => audioBufferCache.get(id) || null,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _aeScope.MDY_AUDIO_ENGINE;
}
