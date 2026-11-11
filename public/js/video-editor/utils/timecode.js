'use strict';

/**
 * MDY Video Editor Pro — Timecode & Math Utilities
 */
const _tcScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_tcScope.MDY_TIMECODE = (function () {
  function pad(num, size = 2) {
    let s = String(Math.floor(num));
    while (s.length < size) s = '0' + s;
    return s;
  }

  function secondsToTimecode(seconds, fps = 30) {
    if (isNaN(seconds) || seconds < 0) seconds = 0;
    const totalFrames = Math.floor(seconds * fps);
    const frames = totalFrames % fps;
    const totalSecs = Math.floor(seconds);
    const secs = totalSecs % 60;
    const mins = Math.floor(totalSecs / 60) % 60;
    const hours = Math.floor(totalSecs / 3600);

    return `${pad(hours)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
  }

  function secondsToDisplayTime(seconds) {
    if (isNaN(seconds) || seconds < 0) seconds = 0;
    const totalSecs = Math.floor(seconds);
    const secs = totalSecs % 60;
    const mins = Math.floor(totalSecs / 60) % 60;
    const hours = Math.floor(totalSecs / 3600);

    if (hours > 0) {
      return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
    }
    return `${pad(mins)}:${pad(secs)}`;
  }

  function timecodeToSeconds(timecode, fps = 30) {
    if (!timecode || typeof timecode !== 'string') return 0;
    const parts = timecode.split(':').map(Number);
    if (parts.length === 4) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2] + parts[3] / fps;
    }
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
    return 0;
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // Easing Functions
  function easeLinear(t) {
    return t;
  }

  function easeInQuad(t) {
    return t * t;
  }

  function easeOutQuad(t) {
    return t * (2 - t);
  }

  function easeInOutQuad(t) {
    return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
  }

  function easeInCubic(t) {
    return t * t * t;
  }

  function easeOutCubic(t) {
    return (--t) * t * t + 1;
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1;
  }

  function interpolate(a, b, t, easing = 'linear') {
    let factor = clamp(t, 0, 1);
    switch (easing) {
      case 'easeIn':
      case 'ease-in':
        factor = easeInQuad(factor);
        break;
      case 'easeOut':
      case 'ease-out':
        factor = easeOutQuad(factor);
        break;
      case 'easeInOut':
      case 'ease-in-out':
        factor = easeInOutQuad(factor);
        break;
      case 'linear':
      default:
        factor = easeLinear(factor);
        break;
    }
    return lerp(a, b, factor);
  }

  function generateId(prefix = 'clip') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 7)}`;
  }

  return {
    pad,
    secondsToTimecode,
    secondsToDisplayTime,
    timecodeToSeconds,
    clamp,
    lerp,
    interpolate,
    generateId,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _tcScope.MDY_TIMECODE;
}
