'use strict';

/**
 * MDY Video Editor Pro — Video Stabilization Engine
 * Real multi-grid block-matching global camera motion estimation & temporal Gaussian trajectory smoothing.
 * Computes exact per-frame compensation offsets and border-safe crop scale applied identically
 * in Program Monitor preview and Export rendering.
 */
const _stScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_stScope.MDY_STABILIZATION_ENGINE = (function () {
  const mt = _stScope.MDY_MOTION_TRACKER || (typeof require !== 'undefined' ? require('./motion-tracker') : null);

  /**
   * Estimates global camera translation (dx, dy in normalized frame units) between two grayscale frames
   * using a 3x3 grid of feature blocks and taking the median consensus (rejects moving foreground objects).
   */
  function estimateGlobalMotion(prevLuma, currLuma, width, height) {
    if (!prevLuma || !currLuma || !mt) return { dx: 0, dy: 0, confidence: 0 };

    const gridPoints = [
      [0.25, 0.25], [0.5, 0.25], [0.75, 0.25],
      [0.25, 0.50], [0.5, 0.50], [0.75, 0.50],
      [0.25, 0.75], [0.5, 0.75], [0.75, 0.75],
    ];

    const tplW = Math.max(12, Math.round(width * 0.1));
    const tplH = Math.max(12, Math.round(height * 0.1));
    const searchR = Math.max(10, Math.round(Math.max(width, height) * 0.08));
    const halfW = Math.floor(tplW / 2);
    const halfH = Math.floor(tplH / 2);

    const dxs = [];
    const dys = [];
    const confs = [];

    for (const [gx, gy] of gridPoints) {
      const cx = Math.round(gx * width);
      const cy = Math.round(gy * height);
      const startX = Math.max(0, Math.min(width - tplW, cx - halfW));
      const startY = Math.max(0, Math.min(height - tplH, cy - halfH));

      const tpl = new Float32Array(tplW * tplH);
      let mean = 0;
      for (let py = 0; py < tplH; py++) {
        for (let px = 0; px < tplW; px++) {
          const val = prevLuma[(startY + py) * width + (startX + px)];
          tpl[py * tplW + px] = val;
          mean += val;
        }
      }
      let tplMax = 0;
      for (let i = 0; i < tpl.length; i++) {
        if (tpl[i] > tplMax) tplMax = tpl[i];
      }
      const isNormalizedScale = tplMax <= 1.05;
      const minVariance = isNormalizedScale ? 0.0003 : 18;

      mean /= tpl.length;
      let variance = 0;
      for (let i = 0; i < tpl.length; i++) {
        const d = tpl[i] - mean;
        variance += d * d;
      }
      // Skip featureless flat patches (sky/black frames)
      if (variance / tpl.length < minVariance) continue;

      const match = mt.matchTemplateZNCC(currLuma, width, height, tpl, tplW, tplH, cx, cy, searchR);
      if (match.confidence >= 0.65) {
        dxs.push((match.x - cx) / width);
        dys.push((match.y - cy) / height);
        confs.push(match.confidence);
      }
    }

    if (dxs.length === 0) {
      return { dx: 0, dy: 0, confidence: 0.15 };
    }

    dxs.sort((a, b) => a - b);
    dys.sort((a, b) => a - b);
    const mid = Math.floor(dxs.length / 2);
    const avgConf = confs.reduce((s, c) => s + c, 0) / confs.length;

    return {
      dx: dxs[mid],
      dy: dys[mid],
      confidence: Math.round(avgConf * 1000) / 1000,
    };
  }

  /**
   * Computes smoothed trajectory & per-frame stabilization compensation from a sequence of grayscale frames.
   */
  function analyzeStabilizationFrames(frames, options = {}) {
    if (!Array.isArray(frames) || frames.length < 3) {
      return {
        analyzed: false,
        effective: false,
        reason: 'At least 3 frames are required to analyze camera shake.',
        samples: [],
        maxShakePercent: 0,
        recommendedScale: 1.0,
      };
    }

    const smoothness = Math.max(0.1, Math.min(1, (options.smoothness ?? 60) / 100));
    const width = frames[0].width;
    const height = frames[0].height;

    const cumX = [0];
    const cumY = [0];
    const confs = [1.0];

    for (let i = 1; i < frames.length; i++) {
      const m = estimateGlobalMotion(frames[i - 1].luma, frames[i].luma, width, height);
      cumX.push(cumX[i - 1] + m.dx);
      cumY.push(cumY[i - 1] + m.dy);
      confs.push(m.confidence);
    }

    // Check average inter-frame tracking confidence to detect static/black/severely motion-blurred footage
    const pairConfs = confs.slice(1);
    const avgConfidence = pairConfs.length
      ? pairConfs.reduce((a, b) => a + b, 0) / pairConfs.length
      : 0;

    // Temporal Gaussian smoothing of cumulative trajectory
    const radius = Math.max(2, Math.round(smoothness * 14));
    const sigma = Math.max(1, radius * 0.45);
    const smoothX = [];
    const smoothY = [];

    for (let i = 0; i < frames.length; i++) {
      let wx = 0, wy = 0, wSum = 0;
      for (let k = -radius; k <= radius; k++) {
        const j = Math.max(0, Math.min(frames.length - 1, i + k));
        const w = Math.exp(-(k * k) / (2 * sigma * sigma));
        wx += cumX[j] * w;
        wy += cumY[j] * w;
        wSum += w;
      }
      smoothX.push(wx / wSum);
      smoothY.push(wy / wSum);
    }

    let maxAbsOffset = 0;
    let sumSq = 0;
    const samples = frames.map((f, i) => {
      // Compensation shift = smoothed trajectory - raw trajectory
      const compX = (smoothX[i] - cumX[i]) * 100; // in % of canvas width
      const compY = (smoothY[i] - cumY[i]) * 100; // in % of canvas height
      const mag = Math.hypot(compX, compY);
      if (mag > maxAbsOffset) maxAbsOffset = mag;
      sumSq += mag * mag;
      return {
        time: f.time,
        compX: Math.round(compX * 1000) / 1000,
        compY: Math.round(compY * 1000) / 1000,
        confidence: confs[i],
      };
    });

    const rmsShakePercent = Math.sqrt(sumSq / frames.length);
    const recommendedScale = Math.min(1.38, Math.round((1 + (maxAbsOffset * 2.15) / 100) * 1000) / 1000);

    let effective = true;
    let reason = 'Footage analyzed successfully.';
    if (avgConfidence < 0.35) {
      effective = false;
      reason = 'Stabilization confidence is low (excessive motion blur, very dark scenes, or uniform sky). Stabilization compensation is limited to prevent artifacts.';
    } else if (maxAbsOffset < 0.05) {
      reason = 'Footage is already steady (minimal camera shake detected).';
    }

    return {
      analyzed: true,
      effective,
      reason,
      avgConfidence: Math.round(avgConfidence * 1000) / 1000,
      maxShakePercent: Math.round(maxAbsOffset * 100) / 100,
      rmsShakePercent: Math.round(rmsShakePercent * 100) / 100,
      recommendedScale,
      strength: options.strength ?? 75,
      smoothness: options.smoothness ?? 60,
      cropAmount: options.cropAmount ?? Math.round((recommendedScale - 1) * 100),
      enabled: true,
      samples,
    };
  }

  /**
   * Browser async footage analyzer for a video clip.
   */
  async function analyzeClipForStabilization(videoEl, clip, options = {}, onProgress = null, isCancelledFn = null) {
    if (typeof document === 'undefined' || !videoEl || !clip) {
      return {
        analyzed: false,
        effective: false,
        reason: 'Video decoder unavailable in this environment.',
        samples: [],
      };
    }

    if (clip.type !== 'video' || !videoEl.videoWidth) {
      return {
        analyzed: false,
        effective: false,
        reason: 'Only decoded video clips with valid frame dimensions can be stabilized.',
        samples: [],
      };
    }

    const analysisW = 192;
    const analysisH = Math.max(64, Math.round((videoEl.videoHeight / videoEl.videoWidth) * analysisW));
    const canvas = document.createElement('canvas');
    canvas.width = analysisW;
    canvas.height = analysisH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const sampleFps = Math.min(15, options.sampleFps || 12);
    const step = 1 / sampleFps;
    const totalEnd = clip.start + clip.duration;
    const timestamps = [];
    for (let t = clip.start; t <= totalEnd + 0.001; t += step) {
      timestamps.push(Math.min(totalEnd, Math.round(t * 1000) / 1000));
    }

    const seekFrame = (srcTime) => new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; resolve(); } }, 450);
      const onSeeked = () => {
        videoEl.removeEventListener('seeked', onSeeked);
        clearTimeout(timer);
        if (!done) { done = true; resolve(); }
      };
      videoEl.addEventListener('seeked', onSeeked);
      try { videoEl.currentTime = Math.max(0, srcTime); } catch (_) { clearTimeout(timer); resolve(); }
    });

    const frames = [];
    for (let i = 0; i < timestamps.length; i++) {
      if (isCancelledFn && isCancelledFn()) throw new Error('Stabilization analysis cancelled.');
      const tlTime = timestamps[i];
      const clipSrcTime = (tlTime - clip.start) * (clip.speed || 1.0) + (clip.inPoint || 0);
      await seekFrame(clipSrcTime);
      ctx.drawImage(videoEl, 0, 0, analysisW, analysisH);
      const imgData = ctx.getImageData(0, 0, analysisW, analysisH);
      const { luma } = mt.extractLumaFromImageData(imgData);
      frames.push({ time: tlTime, luma, width: analysisW, height: analysisH });
      if (onProgress) {
        onProgress({ progress: Math.round(((i + 1) / timestamps.length) * 90), stage: `Analyzing stabilization frame ${i + 1}/${timestamps.length}` });
      }
      await new Promise(r => setTimeout(r, 0));
    }

    const result = analyzeStabilizationFrames(frames, options);
    if (onProgress) onProgress({ progress: 100, stage: 'Stabilization analysis ready' });
    return result;
  }

  /**
   * Evaluates stabilization transform compensation `(offsetX, offsetY, scale)` at timeline timestamp `time`.
   */
  function evaluateStabilizationAtTime(stab, time) {
    if (!stab || !stab.enabled || !stab.analyzed || !Array.isArray(stab.samples) || stab.samples.length === 0) {
      return { offsetX: 0, offsetY: 0, scale: 1.0 };
    }

    const strength = Math.max(0, Math.min(1, (stab.strength ?? 75) / 100));
    const cropScale = 1 + Math.max(0, Math.min(0.5, (stab.cropAmount ?? 0) / 100));
    const samples = stab.samples;

    let compX = samples[0].compX;
    let compY = samples[0].compY;

    if (time <= samples[0].time) {
      compX = samples[0].compX;
      compY = samples[0].compY;
    } else if (time >= samples[samples.length - 1].time) {
      const last = samples[samples.length - 1];
      compX = last.compX;
      compY = last.compY;
    } else {
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        if (time >= a.time && time <= b.time) {
          const t = (time - a.time) / Math.max(1e-5, b.time - a.time);
          compX = a.compX + (b.compX - a.compX) * t;
          compY = a.compY + (b.compY - a.compY) * t;
          break;
        }
      }
    }

    // Clamp compensation so crop covers edges cleanly
    const maxShift = Math.max(0, (cropScale - 1) * 48);
    const finalX = Math.max(-maxShift, Math.min(maxShift, compX * strength));
    const finalY = Math.max(-maxShift, Math.min(maxShift, compY * strength));

    return {
      offsetX: finalX,
      offsetY: finalY,
      scale: cropScale,
    };
  }

  return {
    estimateGlobalMotion,
    analyzeStabilizationFrames,
    analyzeClipForStabilization,
    evaluateStabilizationAtTime,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _stScope.MDY_STABILIZATION_ENGINE;
}
