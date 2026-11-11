'use strict';

/**
 * MDY Video Editor Pro — Keyframe Engine
 * Real-time keyframe animation and easing interpolation
 */
const _kfScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_kfScope.MDY_KEYFRAME_ENGINE = (function () {
  const tc = _kfScope.MDY_TIMECODE || (typeof require !== 'undefined' ? require('../utils/timecode') : null);

  /**
   * Evaluates an animated property at a specific timeline timestamp.
   * @param {Array} keyframes - Array of { time, value, easing } sorted by time
   * @param {number} time - Current timeline playback time in seconds
   * @param {number} defaultValue - Default static value if no keyframes exist
   * @returns {number} Interpolated value
   */
  function evaluateProperty(keyframes, time, defaultValue = 0) {
    if (!keyframes || !Array.isArray(keyframes) || keyframes.length === 0) {
      return defaultValue;
    }

    if (keyframes.length === 1) {
      return keyframes[0].value;
    }

    // Before first keyframe
    if (time <= keyframes[0].time) {
      return keyframes[0].value;
    }

    // After last keyframe
    const last = keyframes[keyframes.length - 1];
    if (time >= last.time) {
      return last.value;
    }

    // Find the bounding keyframe segment
    for (let i = 0; i < keyframes.length - 1; i++) {
      const k1 = keyframes[i];
      const k2 = keyframes[i + 1];

      if (time >= k1.time && time <= k2.time) {
        const segDuration = k2.time - k1.time;
        if (segDuration <= 0.0001) return k2.value;
        const t = (time - k1.time) / segDuration;
        return tc.interpolate(k1.value, k2.value, t, k1.easing || 'linear');
      }
    }

    return last.value;
  }

  /**
   * Adds or updates a keyframe at the specified time.
   */
  function addOrUpdateKeyframe(keyframes, time, value, easing = 'linear', threshold = 0.04) {
    const list = Array.isArray(keyframes) ? [...keyframes] : [];
    const existingIndex = list.findIndex(k => Math.abs(k.time - time) <= threshold);

    if (existingIndex !== -1) {
      list[existingIndex] = {
        time: list[existingIndex].time,
        value: Number(value),
        easing: easing || list[existingIndex].easing || 'linear',
      };
    } else {
      list.push({
        time: Number(time),
        value: Number(value),
        easing: easing || 'linear',
      });
      list.sort((a, b) => a.time - b.time);
    }
    return list;
  }

  /**
   * Removes a keyframe near the specified time.
   */
  function removeKeyframeNear(keyframes, time, threshold = 0.05) {
    if (!Array.isArray(keyframes)) return [];
    return keyframes.filter(k => Math.abs(k.time - time) > threshold);
  }

  /**
   * Checks if a keyframe exists near the specified time.
   */
  function hasKeyframeNear(keyframes, time, threshold = 0.05) {
    if (!Array.isArray(keyframes)) return false;
    return keyframes.some(k => Math.abs(k.time - time) <= threshold);
  }

  /**
   * Evaluates all transform keyframes for a clip at time `t`.
   * Returns complete evaluated transform object.
   */
  function evaluateClipTransform(clip, time) {
    const kf = clip.keyframes || {};
    const base = clip.transform || {};

    return {
      positionX: evaluateProperty(kf.positionX, time, base.positionX ?? 0),
      positionY: evaluateProperty(kf.positionY, time, base.positionY ?? 0),
      scale: evaluateProperty(kf.scale, time, base.scale ?? 1.0),
      rotation: evaluateProperty(kf.rotation, time, base.rotation ?? 0),
      opacity: evaluateProperty(kf.opacity, time, base.opacity ?? 1.0),
      volume: evaluateProperty(kf.volume, time, clip.volume ?? 1.0),
    };
  }

  return {
    evaluateProperty,
    addOrUpdateKeyframe,
    removeKeyframeNear,
    hasKeyframeNear,
    evaluateClipTransform,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _kfScope.MDY_KEYFRAME_ENGINE;
}
