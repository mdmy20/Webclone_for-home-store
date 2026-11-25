'use strict';

/**
 * MDY Video Editor Pro — Playback Engine
 * Master timeline clock, requestAnimationFrame animation loop, and frame-stepping controller
 */
const _pbScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_pbScope.MDY_PLAYBACK_ENGINE = (function () {
  const audioEngine = _pbScope.MDY_AUDIO_ENGINE || (typeof require !== 'undefined' ? require('./audio-engine') : null);
  const compositor = _pbScope.MDY_RENDER_COMPOSITOR || (typeof require !== 'undefined' ? require('./render-compositor') : null);

  let currentTime = 0;
  let duration = 10;
  let fps = 30;
  let isPlaying = false;
  let playbackRate = 1.0;
  let playbackDirection = 1; // 1 forward | -1 reverse
  let isLooping = false;
  let previewScale = 1.0; // 1.0 Full | 0.5 Half | 0.25 Quarter

  let animFrameId = null;
  let lastTimestamp = 0;

  let canvasCtx = null;
  let canvasEl = null;
  let scratchCanvas = null;
  let scratchCtx = null;
  let currentProject = null;
  const mediaElements = new Map(); // mediaId -> HTMLVideoElement | HTMLImageElement

  const renderOptions = {
    bypassGrading: false,
    compareSplitX: null,
  };

  const listeners = {
    timeupdate: new Set(),
    play: new Set(),
    pause: new Set(),
    seek: new Set(),
    durationchange: new Set(),
    framerender: new Set(),
  };

  function init(canvas, project) {
    canvasEl = canvas;
    if (canvasEl) {
      canvasCtx = canvasEl.getContext('2d');
    }
    setProject(project);
  }

  function setProject(project) {
    currentProject = project;
    if (project) {
      fps = project.fps || 30;
      duration = Math.max(1, project.duration || 10);
      notify('durationchange', duration);
      renderCurrentFrame();
    }
  }

  function setRenderOptions(opts = {}) {
    Object.assign(renderOptions, opts);
    renderCurrentFrame();
  }

  function setPreviewResolution(scale = 1.0) {
    previewScale = [1, 0.5, 0.25].includes(Number(scale)) ? Number(scale) : 1.0;
    renderCurrentFrame();
  }

  function registerMediaElement(mediaId, element) {
    mediaElements.set(mediaId, element);
  }

  function unregisterMediaElement(mediaId) {
    mediaElements.delete(mediaId);
  }

  function getMediaElement(mediaId) {
    return mediaElements.get(mediaId) || null;
  }

  function syncVideoElementsForTime(time, shouldPlay) {
    if (!currentProject || !Array.isArray(currentProject.tracks)) return;
    const activeVideoTargets = new Map();
    for (const track of currentProject.tracks) {
      if (track.type === 'audio' || !track.visible) continue;
      for (const clip of (track.clips || [])) {
        if (clip.type === 'video' && time >= clip.start && time < clip.start + clip.duration) {
          const clipTime = Math.max(0, (time - clip.start) * (clip.speed || 1.0) + (clip.inPoint || 0));
          activeVideoTargets.set(clip.mediaId, { clipTime, speed: (clip.speed || 1.0) * playbackRate });
        }
      }
    }

    mediaElements.forEach((el, mediaId) => {
      if (!el || el.tagName !== 'VIDEO') return;
      const target = activeVideoTargets.get(mediaId);
      if (target) {
        const clampedT = Number.isFinite(el.duration) && el.duration > 0
          ? Math.min(el.duration - 0.01, Math.max(0, target.clipTime))
          : Math.max(0, target.clipTime);
        if (Math.abs((el.currentTime || 0) - clampedT) > (shouldPlay ? 0.25 : 0.03) && !el.seeking) {
          try { el.currentTime = clampedT; } catch (_) {}
        }
        if (shouldPlay && playbackDirection > 0) {
          el.playbackRate = Math.max(0.25, Math.min(4, target.speed || playbackRate));
          if (el.paused) el.play().catch(() => {});
        } else if (!el.paused) {
          el.pause();
        }
      } else if (!el.paused) {
        el.pause();
      }
    });
  }

  function renderCurrentFrame() {
    if (!canvasCtx || !canvasEl || !currentProject) return;
    const w = canvasEl.width;
    const h = canvasEl.height;

    const opts = {
      ...renderOptions,
      isPlaying,
      luts: currentProject.luts || [],
    };

    if (previewScale < 1.0 && typeof document !== 'undefined') {
      const sw = Math.max(160, Math.round(w * previewScale));
      const sh = Math.max(90, Math.round(h * previewScale));
      if (!scratchCanvas) scratchCanvas = document.createElement('canvas');
      if (scratchCanvas.width !== sw || scratchCanvas.height !== sh) {
        scratchCanvas.width = sw;
        scratchCanvas.height = sh;
        scratchCtx = scratchCanvas.getContext('2d');
      }
      compositor.renderFrame(scratchCtx, sw, sh, currentProject.tracks, currentTime, mediaElements, opts);
      canvasCtx.clearRect(0, 0, w, h);
      canvasCtx.drawImage(scratchCanvas, 0, 0, w, h);
    } else {
      compositor.renderFrame(canvasCtx, w, h, currentProject.tracks, currentTime, mediaElements, opts);
    }
    notify('framerender', { canvas: canvasEl, ctx: canvasCtx, time: currentTime });
  }

  function play() {
    if (isPlaying) return;
    if (playbackDirection > 0 && currentTime >= duration) {
      currentTime = 0;
    } else if (playbackDirection < 0 && currentTime <= 0) {
      currentTime = duration;
    }

    isPlaying = true;
    lastTimestamp = performance.now();

    // Start audio clips (forward only; browsers do not decode reverse PCM natively without reversal buffer)
    if (currentProject && playbackDirection > 0) {
      audioEngine.playActiveClips(currentProject.tracks, currentTime);
    }

    // Synchronize active HTML5 video elements to their exact clip offset before playing
    syncVideoElementsForTime(currentTime, true);

    notify('play');
    loop(lastTimestamp);
  }

  function pause() {
    if (!isPlaying) return;
    isPlaying = false;
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }

    audioEngine.stopAll();

    mediaElements.forEach((el) => {
      if (el.tagName === 'VIDEO') {
        el.pause();
      }
    });

    notify('pause');
  }

  function togglePlay() {
    if (isPlaying) pause();
    else play();
    return isPlaying;
  }

  function seek(time) {
    const prevTime = currentTime;
    currentTime = Math.max(0, Math.min(duration, time));

    syncVideoElementsForTime(currentTime, isPlaying);
    renderCurrentFrame();

    if (isPlaying && currentProject && playbackDirection > 0) {
      audioEngine.playActiveClips(currentProject.tracks, currentTime);
    }

    notify('seek', { time: currentTime, prevTime });
    notify('timeupdate', currentTime);
  }

  function stepFrame(frameDelta) {
    pause();
    const frameDuration = 1 / fps;
    seek(currentTime + frameDelta * frameDuration);
  }

  function setPlaybackRate(rate) {
    playbackRate = Number(rate) || 1.0;
    mediaElements.forEach((el) => {
      if (el.tagName === 'VIDEO') {
        el.playbackRate = playbackRate;
      }
    });
  }

  function setDirection(dir) {
    playbackDirection = dir < 0 ? -1 : 1;
    if (isPlaying) {
      if (playbackDirection < 0) {
        audioEngine.stopAll();
        mediaElements.forEach((el) => { if (el.tagName === 'VIDEO') el.pause(); });
      } else {
        if (currentProject) audioEngine.playActiveClips(currentProject.tracks, currentTime);
      }
    }
  }

  function setLooping(flag) {
    isLooping = Boolean(flag);
  }

  function loop(now) {
    if (!isPlaying) return;

    const deltaMs = now - lastTimestamp;
    lastTimestamp = now;

    const deltaSecs = (deltaMs / 1000) * playbackRate * playbackDirection;
    currentTime += deltaSecs;

    if (playbackDirection > 0 && currentTime >= duration) {
      if (isLooping) {
        currentTime = 0;
        if (currentProject) audioEngine.playActiveClips(currentProject.tracks, 0);
      } else {
        currentTime = duration;
        pause();
        renderCurrentFrame();
        notify('timeupdate', currentTime);
        return;
      }
    } else if (playbackDirection < 0 && currentTime <= 0) {
      if (isLooping) {
        currentTime = duration;
      } else {
        currentTime = 0;
        pause();
        renderCurrentFrame();
        notify('timeupdate', currentTime);
        return;
      }
    }

    renderCurrentFrame();
    notify('timeupdate', currentTime);

    animFrameId = requestAnimationFrame(loop);
  }

  function on(event, callback) {
    if (listeners[event]) listeners[event].add(callback);
  }

  function off(event, callback) {
    if (listeners[event]) listeners[event].delete(callback);
  }

  function notify(event, data) {
    if (listeners[event]) {
      listeners[event].forEach((cb) => {
        try { cb(data); } catch (_) {}
      });
    }
  }

  return {
    init,
    setProject,
    setRenderOptions,
    getRenderOptions: () => ({ ...renderOptions }),
    setPreviewResolution,
    getPreviewResolution: () => previewScale,
    setDirection,
    getDirection: () => playbackDirection,
    setLooping,
    getLooping: () => isLooping,
    play,
    pause,
    togglePlay,
    seek,
    stepFrame,
    setPlaybackRate,
    renderCurrentFrame,
    registerMediaElement,
    unregisterMediaElement,
    getMediaElement,
    getCurrentTime: () => currentTime,
    getDuration: () => duration,
    getFps: () => fps,
    getIsPlaying: () => isPlaying,
    setDuration: (d) => { duration = Math.max(0.1, d); notify('durationchange', duration); },
    on,
    off,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _pbScope.MDY_PLAYBACK_ENGINE;
}
