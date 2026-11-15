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
  let isLooping = false;

  let animFrameId = null;
  let lastTimestamp = 0;

  let canvasCtx = null;
  let canvasEl = null;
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

  function registerMediaElement(mediaId, element) {
    mediaElements.set(mediaId, element);
  }

  function unregisterMediaElement(mediaId) {
    mediaElements.delete(mediaId);
  }

  function getMediaElement(mediaId) {
    return mediaElements.get(mediaId) || null;
  }

  function renderCurrentFrame() {
    if (!canvasCtx || !canvasEl || !currentProject) return;
    const w = canvasEl.width;
    const h = canvasEl.height;
    compositor.renderFrame(canvasCtx, w, h, currentProject.tracks, currentTime, mediaElements, {
      ...renderOptions,
      luts: currentProject.luts || [],
    });
    notify('framerender', { canvas: canvasEl, ctx: canvasCtx, time: currentTime });
  }

  function play() {
    if (isPlaying) return;
    if (currentTime >= duration) {
      currentTime = 0;
    }

    isPlaying = true;
    lastTimestamp = performance.now();

    // Start audio clips
    if (currentProject) {
      audioEngine.playActiveClips(currentProject.tracks, currentTime);
    }

    // Synchronize HTML5 video elements for live preview
    mediaElements.forEach((el) => {
      if (el.tagName === 'VIDEO') {
        el.playbackRate = playbackRate;
        el.play().catch(() => {});
      }
    });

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

    // Stop audio clips
    audioEngine.stopAll();

    // Pause HTML5 video elements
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

    renderCurrentFrame();

    if (isPlaying && currentProject) {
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

  function loop(now) {
    if (!isPlaying) return;

    const deltaMs = now - lastTimestamp;
    lastTimestamp = now;

    const deltaSecs = (deltaMs / 1000) * playbackRate;
    currentTime += deltaSecs;

    if (currentTime >= duration) {
      if (isLooping) {
        currentTime = 0;
        if (currentProject) {
          audioEngine.playActiveClips(currentProject.tracks, 0);
        }
      } else {
        currentTime = duration;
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
