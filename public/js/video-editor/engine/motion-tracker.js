'use strict';

/**
 * MDY Video Editor Pro — Real Computer-Vision Motion Tracker
 * Uses Normalized Cross-Correlation (NCC) template matching with sub-pixel parabolic refinement
 * across video frames. Supports point/region tracking, forward/backward tracking, confidence scoring,
 * manual correction keyframes, and attachment to Text, Image, Overlay, or Mask targets.
 */
const _mtScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_mtScope.MDY_MOTION_TRACKER = (function () {
  const tc = _mtScope.MDY_TIMECODE || (typeof require !== 'undefined' ? require('../utils/timecode') : null);

  function extractLumaFromImageData(imageData) {
    const { data, width, height } = imageData;
    const luma = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      luma[p] = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    }
    return { luma, width, height };
  }

  /**
   * Searches `currLuma` around `(centerX, centerY)` within `searchRadius` to find the best match
   * for `templatePatch` (width `tplW`, height `tplH`) using Zero-Mean Normalized Cross-Correlation (ZNCC).
   */
  function matchTemplateZNCC(currLuma, imgW, imgH, tplData, tplW, tplH, estX, estY, searchRadius = 24) {
    const halfW = Math.floor(tplW / 2);
    const halfH = Math.floor(tplH / 2);
    const n = tplW * tplH;

    let tplSum = 0;
    for (let i = 0; i < n; i++) tplSum += tplData[i];
    const tplMean = tplSum / n;

    let tplVar = 0;
    for (let i = 0; i < n; i++) {
      const d = tplData[i] - tplMean;
      tplVar += d * d;
    }
    if (tplVar < 1e-4) {
      return { x: estX, y: estY, confidence: 0.25 };
    }

    const minX = Math.max(halfW, Math.round(estX - searchRadius));
    const maxX = Math.min(imgW - halfW - 1, Math.round(estX + searchRadius));
    const minY = Math.max(halfH, Math.round(estY - searchRadius));
    const maxY = Math.min(imgH - halfH - 1, Math.round(estY + searchRadius));

    let bestScore = -2;
    let bestX = estX;
    let bestY = estY;

    // Coarse search (step 2), then fine 3x3 neighborhood refinement
    const scoreGrid = new Map();
    const evalAt = (cx, cy) => {
      const key = `${cx},${cy}`;
      if (scoreGrid.has(key)) return scoreGrid.get(key);
      if (cx < halfW || cy < halfH || cx >= imgW - halfW || cy >= imgH - halfH) return -2;

      let curSum = 0;
      const startX = cx - halfW;
      const startY = cy - halfH;
      for (let py = 0; py < tplH; py++) {
        const rowOff = (startY + py) * imgW + startX;
        for (let px = 0; px < tplW; px++) {
          curSum += currLuma[rowOff + px];
        }
      }
      const curMean = curSum / n;

      let num = 0;
      let curVar = 0;
      for (let py = 0; py < tplH; py++) {
        const rowOff = (startY + py) * imgW + startX;
        const tplRow = py * tplW;
        for (let px = 0; px < tplW; px++) {
          const dc = currLuma[rowOff + px] - curMean;
          const dt = tplData[tplRow + px] - tplMean;
          num += dc * dt;
          curVar += dc * dc;
        }
      }
      const denom = Math.sqrt(tplVar * curVar);
      const score = denom > 1e-4 ? num / denom : 0;
      scoreGrid.set(key, score);
      return score;
    };

    for (let cy = minY; cy <= maxY; cy += 2) {
      for (let cx = minX; cx <= maxX; cx += 2) {
        const s = evalAt(cx, cy);
        if (s > bestScore) {
          bestScore = s;
          bestX = cx;
          bestY = cy;
        }
      }
    }

    // Fine 1px local search around best coarse position
    const fineCX = bestX;
    const fineCY = bestY;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const cx = fineCX + dx;
        const cy = fineCY + dy;
        const s = evalAt(cx, cy);
        if (s > bestScore) {
          bestScore = s;
          bestX = cx;
          bestY = cy;
        }
      }
    }

    // Sub-pixel parabolic interpolation
    const sL = evalAt(bestX - 1, bestY);
    const sR = evalAt(bestX + 1, bestY);
    const sU = evalAt(bestX, bestY - 1);
    const sD = evalAt(bestX, bestY + 1);
    let subX = 0;
    let subY = 0;
    const denomX = 2 * (sL - 2 * bestScore + sR);
    const denomY = 2 * (sU - 2 * bestScore + sD);
    if (Math.abs(denomX) > 1e-4 && sL > -1 && sR > -1) {
      subX = Math.max(-0.5, Math.min(0.5, (sL - sR) / denomX));
    }
    if (Math.abs(denomY) > 1e-4 && sU > -1 && sD > -1) {
      subY = Math.max(-0.5, Math.min(0.5, (sU - sD) / denomY));
    }

    const confidence = Math.max(0, Math.min(1, (bestScore + 1) * 0.5));
    return {
      x: bestX + subX,
      y: bestY + subY,
      confidence: Math.round(confidence * 1000) / 1000,
    };
  }

  function extractTemplatePatch(luma, imgW, imgH, centerX, centerY, tplW, tplH) {
    const halfW = Math.floor(tplW / 2);
    const halfH = Math.floor(tplH / 2);
    const patch = new Float32Array(tplW * tplH);
    const startX = Math.max(0, Math.min(imgW - tplW, Math.round(centerX - halfW)));
    const startY = Math.max(0, Math.min(imgH - tplH, Math.round(centerY - halfH)));

    for (let py = 0; py < tplH; py++) {
      const rowOff = (startY + py) * imgW + startX;
      for (let px = 0; px < tplW; px++) {
        patch[py * tplW + px] = luma[rowOff + px];
      }
    }
    return patch;
  }

  /**
   * Synchronous sequence tracker on an array of `{ time, luma, width, height }` frames.
   * Useful for both deterministic Node.js CV verification and offscreen buffer tracking.
   */
  function trackLumaSequence(frames, initialBox, direction = 'forward', options = {}) {
    if (!Array.isArray(frames) || frames.length === 0) return null;
    const width = frames[0].width;
    const height = frames[0].height;
    const boxW = Math.max(8, Math.min(48, Math.round((initialBox.w || 0.08) * width)));
    const boxH = Math.max(8, Math.min(48, Math.round((initialBox.h || 0.08) * height)));
    const searchRadius = Math.max(12, Math.round((options.searchRadius || 0.12) * Math.max(width, height)));

    const startIdx = direction === 'backward' ? frames.length - 1 : 0;
    const step = direction === 'backward' ? -1 : 1;

    let curX = (initialBox.x ?? 0.5) * width;
    let curY = (initialBox.y ?? 0.5) * height;
    let template = extractTemplatePatch(frames[startIdx].luma, width, height, curX, curY, boxW, boxH);

    const points = [{
      time: frames[startIdx].time,
      x: Math.round((curX / width) * 10000) / 10000,
      y: Math.round((curY / height) * 10000) / 10000,
      confidence: 1.0,
      manual: true,
    }];

    for (let i = startIdx + step; i >= 0 && i < frames.length; i += step) {
      const match = matchTemplateZNCC(frames[i].luma, width, height, template, boxW, boxH, curX, curY, searchRadius);
      curX = match.x;
      curY = match.y;

      // Refresh template gently only when match confidence is high to avoid drift
      if (match.confidence >= 0.88) {
        const nextPatch = extractTemplatePatch(frames[i].luma, width, height, curX, curY, boxW, boxH);
        for (let k = 0; k < template.length; k++) {
          template[k] = template[k] * 0.75 + nextPatch[k] * 0.25;
        }
      }

      points.push({
        time: frames[i].time,
        x: Math.round((curX / width) * 10000) / 10000,
        y: Math.round((curY / height) * 10000) / 10000,
        confidence: match.confidence,
        manual: false,
      });
    }

    points.sort((a, b) => a.time - b.time);
    return {
      id: options.trackId || (tc ? tc.generateId('trk') : 'trk_' + Date.now()),
      name: options.name || 'Motion Track 1',
      mode: options.mode || 'region', // 'point' | 'region'
      originX: initialBox.x ?? 0.5,
      originY: initialBox.y ?? 0.5,
      boxW: initialBox.w || 0.08,
      boxH: initialBox.h || 0.08,
      points,
    };
  }

  /**
   * Browser async tracker: seeks offscreen video element across `[startTime, endTime]` and runs ZNCC matching.
   */
  async function trackVideoClip(videoEl, clip, options = {}, onProgress = null, isCancelledFn = null) {
    if (typeof document === 'undefined' || !videoEl || !clip) {
      throw new Error('Video element and clip required for motion tracking.');
    }

    const analysisW = 240;
    const natW = videoEl.videoWidth || 1280;
    const natH = videoEl.videoHeight || 720;
    const analysisH = Math.max(80, Math.round((natH / natW) * analysisW));

    const canvas = document.createElement('canvas');
    canvas.width = analysisW;
    canvas.height = analysisH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const startTlTime = options.startTime !== undefined ? options.startTime : clip.start;
    const endTlTime = options.endTime !== undefined ? options.endTime : (clip.start + clip.duration);
    const direction = options.direction || 'forward';
    const sampleStep = Math.max(0.06, Math.min(0.25, 1 / (options.sampleFps || 12)));

    const timestamps = [];
    for (let t = startTlTime; t <= endTlTime + 0.001; t += sampleStep) {
      timestamps.push(Math.min(endTlTime, Math.round(t * 1000) / 1000));
    }
    if (timestamps.length === 0) timestamps.push(startTlTime);

    const seekOffscreen = (srcTime) => new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (!done) { done = true; resolve(); }
      }, 450);
      const onSeeked = () => {
        videoEl.removeEventListener('seeked', onSeeked);
        clearTimeout(timer);
        if (!done) { done = true; resolve(); }
      };
      videoEl.addEventListener('seeked', onSeeked);
      try {
        videoEl.currentTime = Math.max(0, srcTime);
      } catch (_) {
        clearTimeout(timer);
        resolve();
      }
    });

    const frames = [];
    for (let i = 0; i < timestamps.length; i++) {
      if (isCancelledFn && isCancelledFn()) {
        throw new Error('Motion tracking cancelled.');
      }
      const tlTime = timestamps[i];
      const clipSrcTime = (tlTime - clip.start) * (clip.speed || 1.0) + (clip.inPoint || 0);
      await seekOffscreen(clipSrcTime);
      ctx.drawImage(videoEl, 0, 0, analysisW, analysisH);
      const imgData = ctx.getImageData(0, 0, analysisW, analysisH);
      const { luma } = extractLumaFromImageData(imgData);
      frames.push({ time: tlTime, luma, width: analysisW, height: analysisH });

      if (onProgress) {
        onProgress({ progress: Math.round(((i + 1) / timestamps.length) * 90), stage: `Analyzing frame ${i + 1}/${timestamps.length}` });
      }
      // Yield to UI event loop
      await new Promise(r => setTimeout(r, 0));
    }

    const result = trackLumaSequence(frames, {
      x: options.x ?? 0.5,
      y: options.y ?? 0.5,
      w: options.w ?? 0.1,
      h: options.h ?? 0.1,
    }, direction, {
      name: options.name || 'Motion Track',
      mode: options.mode || 'region',
      trackId: options.trackId,
    });

    if (onProgress) onProgress({ progress: 100, stage: 'Tracking complete' });
    return result;
  }

  /**
   * Manually corrects a tracking point at a specific timestamp (when target drifted).
   */
  function applyManualCorrection(trackData, time, normX, normY) {
    if (!trackData || !Array.isArray(trackData.points)) return trackData;
    const idx = trackData.points.findIndex(p => Math.abs(p.time - time) <= 0.05);
    const point = {
      time: Math.round(time * 1000) / 1000,
      x: Math.max(0, Math.min(1, Number(normX))),
      y: Math.max(0, Math.min(1, Number(normY))),
      confidence: 1.0,
      manual: true,
    };
    if (idx !== -1) {
      trackData.points[idx] = point;
    } else {
      trackData.points.push(point);
      trackData.points.sort((a, b) => a.time - b.time);
    }
    return trackData;
  }

  /**
   * Evaluates tracked position `(x, y)` and percentage offset `(dx, dy)` relative to origin at `time`.
   */
  function evaluateTrackAtTime(trackData, time) {
    if (!trackData || !Array.isArray(trackData.points) || trackData.points.length === 0) {
      return null;
    }
    const pts = trackData.points;
    let x = pts[0].x;
    let y = pts[0].y;
    let confidence = pts[0].confidence ?? 1;

    if (time <= pts[0].time) {
      x = pts[0].x;
      y = pts[0].y;
      confidence = pts[0].confidence ?? 1;
    } else if (time >= pts[pts.length - 1].time) {
      const last = pts[pts.length - 1];
      x = last.x;
      y = last.y;
      confidence = last.confidence ?? 1;
    } else {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (time >= a.time && time <= b.time) {
          const factor = (time - a.time) / Math.max(1e-5, b.time - a.time);
          x = a.x + (b.x - a.x) * factor;
          y = a.y + (b.y - a.y) * factor;
          confidence = a.confidence * (1 - factor) + b.confidence * factor;
          break;
        }
      }
    }

    const ox = trackData.originX !== undefined ? trackData.originX : pts[0].x;
    const oy = trackData.originY !== undefined ? trackData.originY : pts[0].y;
    return {
      x,
      y,
      dx: (x - ox) * 100, // percentage offset (-100..100) for positionX/positionY attachment
      dy: (y - oy) * 100,
      confidence,
    };
  }

  return {
    extractLumaFromImageData,
    matchTemplateZNCC,
    trackLumaSequence,
    trackVideoClip,
    applyManualCorrection,
    evaluateTrackAtTime,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _mtScope.MDY_MOTION_TRACKER;
}
