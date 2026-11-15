'use strict';

/**
 * MDY Video Editor Pro — Keyframe Engine
 * Real-time keyframe animation with Linear, EaseIn, EaseOut, EaseInOut, Hold, and Cubic Bezier interpolation
 */
const _kfScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_kfScope.MDY_KEYFRAME_ENGINE = (function () {
  const tc = _kfScope.MDY_TIMECODE || (typeof require !== 'undefined' ? require('../utils/timecode') : null);

  const KEYFRAMEABLE_PROPERTIES = [
    'anchorX', 'anchorY', 'positionX', 'positionY', 'scale', 'rotation', 'opacity',
    'cropTop', 'cropBottom', 'cropLeft', 'cropRight',
    'volume',
    'colorExposure', 'colorContrast', 'colorSaturation', 'colorTemperature', 'effectIntensity',
    'maskFeather', 'maskExpansion', 'maskOpacity', 'maskScale', 'maskOffsetX', 'maskOffsetY',
  ];

  function createEmptyKeyframes() {
    const obj = {};
    KEYFRAMEABLE_PROPERTIES.forEach((prop) => {
      obj[prop] = [];
    });
    return obj;
  }

  /**
   * Evaluates an animated property at a specific timeline timestamp.
   * @param {Array} keyframes - Array of { time, value, easing, bezier } sorted by time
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

    if (time <= keyframes[0].time) {
      return keyframes[0].value;
    }

    const last = keyframes[keyframes.length - 1];
    if (time >= last.time) {
      return last.value;
    }

    for (let i = 0; i < keyframes.length - 1; i++) {
      const k1 = keyframes[i];
      const k2 = keyframes[i + 1];

      if (time >= k1.time && time <= k2.time) {
        const segDuration = k2.time - k1.time;
        if (segDuration <= 0.0001) return k2.value;
        const t = (time - k1.time) / segDuration;
        return tc.interpolate(k1.value, k2.value, t, k1.easing || 'linear', k1.bezier || null);
      }
    }

    return last.value;
  }

  /**
   * Adds or updates a keyframe at the specified time.
   */
  function addOrUpdateKeyframe(keyframes, time, value, easing = 'linear', threshold = 0.04, bezier = null) {
    const list = Array.isArray(keyframes) ? [...keyframes] : [];
    const existingIndex = list.findIndex(k => Math.abs(k.time - time) <= threshold);

    const entry = {
      time: Math.round(Number(time) * 1000) / 1000,
      value: Number(value),
      easing: easing || 'linear',
    };
    if (bezier && Array.isArray(bezier) && bezier.length === 4) {
      entry.bezier = bezier.map(Number);
    }

    if (existingIndex !== -1) {
      list[existingIndex] = {
        ...list[existingIndex],
        value: entry.value,
        easing: easing || list[existingIndex].easing || 'linear',
        bezier: entry.bezier || list[existingIndex].bezier || null,
      };
    } else {
      list.push(entry);
      list.sort((a, b) => a.time - b.time);
    }
    return list;
  }

  /**
   * Moves an existing keyframe from `oldTime` (within threshold) to `newTime`.
   */
  function moveKeyframe(keyframes, oldTime, newTime, threshold = 0.05) {
    if (!Array.isArray(keyframes) || keyframes.length === 0) return [];
    const idx = keyframes.findIndex(k => Math.abs(k.time - oldTime) <= threshold);
    if (idx === -1) return [...keyframes];
    const list = keyframes.map((k, i) => (
      i === idx
        ? { ...k, time: Math.max(0, Math.round(Number(newTime) * 1000) / 1000) }
        : { ...k }
    ));
    list.sort((a, b) => a.time - b.time);
    return list;
  }

  /**
   * Sets easing mode (and optional bezier handles) on a keyframe near `time`.
   */
  function setKeyframeEasing(keyframes, time, easing, bezier = null, threshold = 0.05) {
    if (!Array.isArray(keyframes)) return [];
    return keyframes.map((k) => {
      if (Math.abs(k.time - time) <= threshold) {
        const next = { ...k, easing: easing || 'linear' };
        if (bezier && Array.isArray(bezier) && bezier.length === 4) {
          next.bezier = bezier.map(Number);
        }
        return next;
      }
      return k;
    });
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
   * Lists all keyframe timestamps across all properties on a clip.
   */
  function getAllClipKeyframes(clip) {
    const out = [];
    if (!clip || !clip.keyframes) return out;
    Object.keys(clip.keyframes).forEach((prop) => {
      const list = clip.keyframes[prop];
      if (Array.isArray(list)) {
        list.forEach((kf) => {
          out.push({ property: prop, time: kf.time, value: kf.value, easing: kf.easing || 'linear', bezier: kf.bezier || null });
        });
      }
    });
    out.sort((a, b) => a.time - b.time);
    return out;
  }

  /**
   * Evaluates all transform, crop, audio, color, and effect keyframes for a clip at time `t`.
   */
  function evaluateClipTransform(clip, time) {
    const kf = clip.keyframes || {};
    const base = clip.transform || {};
    const crop = clip.crop || {};
    const col = clip.color || {};

    return {
      anchorX: evaluateProperty(kf.anchorX, time, base.anchorX ?? 0),
      anchorY: evaluateProperty(kf.anchorY, time, base.anchorY ?? 0),
      positionX: evaluateProperty(kf.positionX, time, base.positionX ?? 0),
      positionY: evaluateProperty(kf.positionY, time, base.positionY ?? 0),
      scale: evaluateProperty(kf.scale, time, base.scale ?? 1.0),
      rotation: evaluateProperty(kf.rotation, time, base.rotation ?? 0),
      opacity: evaluateProperty(kf.opacity, time, base.opacity ?? 1.0),
      cropTop: evaluateProperty(kf.cropTop, time, crop.top ?? 0),
      cropBottom: evaluateProperty(kf.cropBottom, time, crop.bottom ?? 0),
      cropLeft: evaluateProperty(kf.cropLeft, time, crop.left ?? 0),
      cropRight: evaluateProperty(kf.cropRight, time, crop.right ?? 0),
      volume: evaluateProperty(kf.volume, time, clip.volume ?? 1.0),
      colorExposure: evaluateProperty(kf.colorExposure, time, col.exposure ?? 0),
      colorContrast: evaluateProperty(kf.colorContrast, time, col.contrast ?? 0),
      colorSaturation: evaluateProperty(kf.colorSaturation, time, col.saturation ?? 0),
      colorTemperature: evaluateProperty(kf.colorTemperature, time, col.temperature ?? 0),
      effectIntensity: evaluateProperty(kf.effectIntensity, time, col.intensity ?? 100),
    };
  }

  return {
    KEYFRAMEABLE_PROPERTIES,
    createEmptyKeyframes,
    evaluateProperty,
    addOrUpdateKeyframe,
    moveKeyframe,
    setKeyframeEasing,
    removeKeyframeNear,
    hasKeyframeNear,
    getAllClipKeyframes,
    evaluateClipTransform,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _kfScope.MDY_KEYFRAME_ENGINE;
}
