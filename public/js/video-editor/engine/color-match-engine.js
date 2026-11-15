'use strict';

/**
 * MDY Video Editor Pro — Reference Photo Color Match Engine
 * Statistical & perceptual color analysis comparing a local reference photograph
 * against a target video clip frame to synthesize editable Lumetri grading parameters.
 *
 * Strictly local processing: never uploads reference photos or copies RGB blindly.
 */
const _cmScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_cmScope.MDY_COLOR_MATCH = (function () {
  const cg = _cmScope.MDY_COLOR_GRADING || (typeof require !== 'undefined' ? require('./color-grading-engine') : null);

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function percentileFromHist(hist, total, p) {
    const target = total * p;
    let cum = 0;
    for (let i = 0; i < 256; i++) {
      cum += hist[i];
      if (cum >= target) return i / 255;
    }
    return 1;
  }

  function rgbToHex(r, g, b) {
    const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}`;
  }

  /**
   * Analyzes ImageData for white balance, exposure, contrast, tonal zones, saturation, and dominant palette.
   */
  function analyzeImageColorStats(imageData) {
    if (!imageData || !imageData.data || imageData.data.length === 0) {
      return null;
    }

    const { data, width, height } = imageData;
    const totalPixels = Math.max(1, Math.floor(data.length / 4));
    const stride = Math.max(1, Math.floor(totalPixels / 12000));

    const lumaHist = new Uint32Array(256);
    const bucketCounts = new Map(); // quantized 4-bit-per-channel color buckets

    let sampleCount = 0;
    let sumLuma = 0;
    let sumR = 0, sumG = 0, sumB = 0;
    let sumSat = 0;

    // Zone accumulators (Shadows < 0.30, Midtones 0.30..0.70, Highlights > 0.70)
    const zones = {
      shadow: { r: 0, g: 0, b: 0, n: 0 },
      mid: { r: 0, g: 0, b: 0, n: 0 },
      high: { r: 0, g: 0, b: 0, n: 0 },
    };

    for (let p = 0; p < totalPixels; p += stride) {
      const idx = p * 4;
      const a = data[idx + 3];
      if (a < 16) continue;

      const r = data[idx] / 255;
      const g = data[idx + 1] / 255;
      const b = data[idx + 2] / 255;
      const luma = clamp(0.2126 * r + 0.7152 * g + 0.0722 * b, 0, 1);

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0.001 ? (maxC - minC) / maxC : 0;

      sumLuma += luma;
      sumR += r;
      sumG += g;
      sumB += b;
      sumSat += sat;
      sampleCount++;

      const bin = Math.min(255, Math.floor(luma * 255));
      lumaHist[bin]++;

      if (luma < 0.30) {
        zones.shadow.r += r - luma;
        zones.shadow.g += g - luma;
        zones.shadow.b += b - luma;
        zones.shadow.n++;
      } else if (luma <= 0.70) {
        zones.mid.r += r - luma;
        zones.mid.g += g - luma;
        zones.mid.b += b - luma;
        zones.mid.n++;
      } else {
        zones.high.r += r - luma;
        zones.high.g += g - luma;
        zones.high.b += b - luma;
        zones.high.n++;
      }

      // Quantize to 12-bit color bucket for palette extraction
      const qr = Math.min(15, Math.floor(r * 15));
      const qg = Math.min(15, Math.floor(g * 15));
      const qb = Math.min(15, Math.floor(b * 15));
      const key = (qr << 8) | (qg << 4) | qb;
      const cur = bucketCounts.get(key) || { count: 0, r: 0, g: 0, b: 0 };
      cur.count++;
      cur.r += data[idx];
      cur.g += data[idx + 1];
      cur.b += data[idx + 2];
      bucketCounts.set(key, cur);
    }

    if (sampleCount === 0) return null;

    const meanLuma = sumLuma / sampleCount;
    const meanR = sumR / sampleCount;
    const meanG = sumG / sampleCount;
    const meanB = sumB / sampleCount;
    const meanSat = sumSat / sampleCount;

    const p5 = percentileFromHist(lumaHist, sampleCount, 0.05);
    const p25 = percentileFromHist(lumaHist, sampleCount, 0.25);
    const p50 = percentileFromHist(lumaHist, sampleCount, 0.50);
    const p75 = percentileFromHist(lumaHist, sampleCount, 0.75);
    const p95 = percentileFromHist(lumaHist, sampleCount, 0.95);

    const dynamicRange = p95 - p5;
    const iqrContrast = p75 - p25;

    // White balance bias estimates
    const temperatureBias = clamp((meanR - meanB) * 140, -100, 100); // >0 warm, <0 cool
    const tintBias = clamp((((meanR + meanB) * 0.5) - meanG) * 160, -100, 100); // >0 magenta, <0 green

    const normZone = (z) => z.n > 0
      ? { r: z.r / z.n, g: z.g / z.n, b: z.b / z.n }
      : { r: 0, g: 0, b: 0 };

    // Extract top 6 distinct dominant palette colors
    const sortedBuckets = Array.from(bucketCounts.values()).sort((a, b) => b.count - a.count);
    const palette = [];
    for (const b of sortedBuckets) {
      const avgR = b.r / b.count;
      const avgG = b.g / b.count;
      const avgB = b.b / b.count;
      const tooClose = palette.some((p) => {
        const dist = Math.hypot(p.r - avgR, p.g - avgG, p.b - avgB);
        return dist < 44;
      });
      if (!tooClose) {
        palette.push({
          r: Math.round(avgR),
          g: Math.round(avgG),
          b: Math.round(avgB),
          hex: rgbToHex(avgR, avgG, avgB),
          ratio: Math.round((b.count / sampleCount) * 1000) / 10,
        });
      }
      if (palette.length >= 6) break;
    }

    const tonalProfile = p5 > 0.14
      ? 'Matte / Lifted Blacks'
      : (dynamicRange > 0.75 ? 'High-Contrast Cinema' : (meanLuma > 0.62 ? 'High-Key Bright' : (meanLuma < 0.36 ? 'Low-Key Moody' : 'Balanced Natural')));

    return {
      width,
      height,
      sampleCount,
      meanLuma: Math.round(meanLuma * 1000) / 1000,
      meanSat: Math.round(meanSat * 1000) / 1000,
      percentiles: { p5, p25, p50, p75, p95 },
      dynamicRange: Math.round(dynamicRange * 1000) / 1000,
      iqrContrast: Math.round(iqrContrast * 1000) / 1000,
      temperatureBias: Math.round(temperatureBias * 10) / 10,
      tintBias: Math.round(tintBias * 10) / 10,
      shadowCast: normZone(zones.shadow),
      midCast: normZone(zones.mid),
      highCast: normZone(zones.high),
      palette,
      tonalProfile,
    };
  }

  /**
   * Computes an editable grading profile matching target clip statistics toward reference photo statistics.
   */
  function generateColorMatchProfile(targetStats, refStats, intensity = 100) {
    const base = cg ? cg.createDefaultGrading() : {};
    if (!refStats) return { grading: base, summary: 'No reference image analyzed.' };

    // Use a neutral baseline if target clip frame is not yet sampled
    const tgt = targetStats || {
      meanLuma: 0.45,
      meanSat: 0.35,
      percentiles: { p5: 0.06, p25: 0.24, p50: 0.45, p75: 0.68, p95: 0.90 },
      dynamicRange: 0.84,
      iqrContrast: 0.44,
      temperatureBias: 0,
      tintBias: 0,
      shadowCast: { r: 0, g: 0, b: 0 },
      midCast: { r: 0, g: 0, b: 0 },
      highCast: { r: 0, g: 0, b: 0 },
    };

    const scaleFactor = clamp(Number(intensity) / 100, 0, 1.5);

    // 1. Exposure delta (log2 ratio with highlight safety clamp)
    const expDelta = Math.log2(Math.max(0.08, refStats.meanLuma) / Math.max(0.08, tgt.meanLuma));
    const exposure = clamp(expDelta * 0.65 * scaleFactor, -1.5, 1.5);

    // 2. Contrast & Tonal distribution
    const contrastRatio = (refStats.iqrContrast - tgt.iqrContrast) * 120;
    const contrast = clamp(Math.round(contrastRatio * scaleFactor), -65, 65);

    const blackShift = (refStats.percentiles.p5 - tgt.percentiles.p5) * 140;
    const whiteShift = (refStats.percentiles.p95 - tgt.percentiles.p95) * 120;
    const shadowShift = (refStats.percentiles.p25 - tgt.percentiles.p25) * 90;
    const highShift = (refStats.percentiles.p75 - tgt.percentiles.p75) * 90;

    // 3. White Balance (Temperature & Tint)
    const temperature = clamp(Math.round((refStats.temperatureBias - tgt.temperatureBias) * 0.75 * scaleFactor), -75, 75);
    const tint = clamp(Math.round((refStats.tintBias - tgt.tintBias) * 0.75 * scaleFactor), -60, 60);

    // 4. Saturation & Vibrance
    const satDelta = (refStats.meanSat - tgt.meanSat) * 140;
    const saturation = clamp(Math.round(satDelta * 0.75 * scaleFactor), -70, 70);
    const vibrance = clamp(Math.round(satDelta * 0.35 * scaleFactor), -45, 45);

    // 5. Lift / Gamma / Gain chromatic balance
    const wheelDelta = (refZ, tgtZ, weight) => ({
      r: clamp(Math.round(((refZ.r - tgtZ.r) * weight * scaleFactor) * 1000) / 1000, -0.35, 0.35),
      g: clamp(Math.round(((refZ.g - tgtZ.g) * weight * scaleFactor) * 1000) / 1000, -0.35, 0.35),
      b: clamp(Math.round(((refZ.b - tgtZ.b) * weight * scaleFactor) * 1000) / 1000, -0.35, 0.35),
      luma: 0,
    });

    const lift = wheelDelta(refStats.shadowCast, tgt.shadowCast, 1.4);
    const gamma = wheelDelta(refStats.midCast, tgt.midCast, 1.2);
    const gain = wheelDelta(refStats.highCast, tgt.highCast, 1.2);

    // Build tone curve slight lift if reference has lifted matte blacks
    const matteFloor = refStats.percentiles.p5 > 0.11 ? clamp((refStats.percentiles.p5 - 0.05) * 0.65 * scaleFactor, 0, 0.14) : 0;
    const curves = {
      master: [[0, Math.round(matteFloor * 100) / 100], [0.5, 0.5], [1, 1]],
      r: [[0, 0], [1, 1]],
      g: [[0, 0], [1, 1]],
      b: [[0, 0], [1, 1]],
    };

    const grading = {
      ...base,
      exposure: Math.round(exposure * 100) / 100,
      contrast,
      highlights: clamp(Math.round(highShift * scaleFactor), -60, 60),
      shadows: clamp(Math.round(shadowShift * scaleFactor), -60, 60),
      whites: clamp(Math.round(whiteShift * scaleFactor), -60, 60),
      blacks: clamp(Math.round(blackShift * scaleFactor), -60, 60),
      temperature,
      tint,
      saturation,
      vibrance,
      lift,
      gamma,
      gain,
      curves,
      intensity: 100,
    };

    return {
      grading,
      referenceStats: refStats,
      targetStats: tgt,
      intensity,
      note: 'Perceptual & statistical color match (approximate tonal/chromatic alignment; all sliders remain editable).',
    };
  }

  /**
   * Helper: extracts ImageData from a browser HTMLImageElement, HTMLVideoElement, or HTMLCanvasElement.
   */
  function sampleImageDataFromElement(el, maxDim = 240) {
    if (typeof document === 'undefined' || !el) return null;
    const natW = el.videoWidth || el.naturalWidth || el.width || 0;
    const natH = el.videoHeight || el.naturalHeight || el.height || 0;
    if (natW <= 0 || natH <= 0) return null;

    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(16, Math.round(natW * scale));
    const h = Math.max(16, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(el, 0, 0, w, h);
    try {
      return ctx.getImageData(0, 0, w, h);
    } catch (_) {
      return null;
    }
  }

  return {
    analyzeImageColorStats,
    generateColorMatchProfile,
    sampleImageDataFromElement,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _cmScope.MDY_COLOR_MATCH;
}
