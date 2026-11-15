'use strict';

/**
 * MDY Video Editor Pro — Professional Color Grading & Video Scopes Engine
 * Unified pixel-accurate color pipeline used identically by both Preview & Export:
 *  - Exposure, Contrast, Highlights, Shadows, Whites, Blacks
 *  - Temperature, Tint, Saturation, Vibrance, Hue, Master Gamma
 *  - Color Wheels: Lift (Shadows), Gamma (Midtones), Gain (Highlights)
 *  - RGB Channel Gain & Curves (Master, R, G, B 256-entry LUTs)
 *  - HSL Secondary Correction (with Show Mask preview)
 *  - .cube 1D & 3D LUT Parser & Trilinear Sampler
 *  - Vignette & Master Effect Intensity (Wet/Dry Mix)
 *  - Real-time Scopes: Luma Waveform, RGB Parade, and Vectorscope
 */
const _cgScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_cgScope.MDY_COLOR_GRADING = (function () {
  const PRESET_STORAGE_KEY = 'mdy_ve_custom_color_presets_v1';
  let copiedGrading = null;

  function createDefaultGrading() {
    return {
      exposure: 0,      // -3.0 to +3.0 EV
      brightness: 0,    // -100 to +100
      contrast: 0,      // -100 to +100
      pivot: 0.5,       // 0.1 to 0.9 contrast pivot point
      highlights: 0,    // -100 to +100
      shadows: 0,       // -100 to +100
      whites: 0,        // -100 to +100
      blacks: 0,        // -100 to +100
      temperature: 0,   // -100 (cool) to +100 (warm)
      tint: 0,          // -100 (green) to +100 (magenta)
      saturation: 0,    // -100 to +100
      vibrance: 0,      // -100 to +100
      hue: 0,           // -180 to +180 degrees
      masterGamma: 1.0, // 0.3 to 2.5
      lift: { r: 0, g: 0, b: 0, luma: 0 },     // -0.5 to +0.5
      gamma: { r: 0, g: 0, b: 0, luma: 0 },    // -0.5 to +0.5
      gain: { r: 0, g: 0, b: 0, luma: 0 },     // -0.5 to +0.5
      offset: { r: 0, g: 0, b: 0, luma: 0 },   // -0.5 to +0.5
      rgbGain: { r: 1, g: 1, b: 1 },           // 0.2 to 2.0
      curves: {
        master: [[0, 0], [0.5, 0.5], [1, 1]],
        r: [[0, 0], [1, 1]],
        g: [[0, 0], [1, 1]],
        b: [[0, 0], [1, 1]],
      },
      hslSecondary: {
        enabled: false,
        hueCenter: 30,
        hueWidth: 40,
        satMin: 15,
        lumaMin: 10,
        hueShift: 0,
        satShift: 0,
        lumaShift: 0,
        showMask: false,
      },
      vignette: 0,       // 0 to 100
      intensity: 100,    // 0 to 100 master wet/dry mix
      lutId: null,
      lutIntensity: 100, // 0 to 100
    };
  }

  function hasNonDefaultGrading(color) {
    if (!color) return false;
    if ((color.intensity ?? 100) === 0) return false;
    if (
      (color.exposure || 0) !== 0 ||
      (color.brightness || 0) !== 0 ||
      (color.contrast || 0) !== 0 ||
      Math.abs((color.pivot ?? 0.5) - 0.5) > 0.005 ||
      (color.highlights || 0) !== 0 ||
      (color.shadows || 0) !== 0 ||
      (color.whites || 0) !== 0 ||
      (color.blacks || 0) !== 0 ||
      (color.temperature || 0) !== 0 ||
      (color.tint || 0) !== 0 ||
      (color.saturation || 0) !== 0 ||
      (color.vibrance || 0) !== 0 ||
      (color.hue || 0) !== 0 ||
      Math.abs((color.masterGamma ?? 1.0) - 1.0) > 0.005 ||
      (color.vignette || 0) > 0 ||
      color.lutId
    ) {
      return true;
    }

    const wheels = ['lift', 'gamma', 'gain', 'offset'];
    for (const w of wheels) {
      const obj = color[w];
      if (obj && ((obj.r || 0) !== 0 || (obj.g || 0) !== 0 || (obj.b || 0) !== 0 || (obj.luma || 0) !== 0)) {
        return true;
      }
    }

    if (color.rgbGain && (Math.abs((color.rgbGain.r ?? 1) - 1) > 0.005 || Math.abs((color.rgbGain.g ?? 1) - 1) > 0.005 || Math.abs((color.rgbGain.b ?? 1) - 1) > 0.005)) {
      return true;
    }

    if (color.hslSecondary && color.hslSecondary.enabled) return true;

    if (color.curves) {
      const checkCurve = (pts) => {
        if (!Array.isArray(pts) || pts.length < 2) return false;
        return pts.some(([x, y]) => Math.abs(x - y) > 0.005);
      };
      if (checkCurve(color.curves.master) || checkCurve(color.curves.r) || checkCurve(color.curves.g) || checkCurve(color.curves.b)) {
        return true;
      }
    }

    return false;
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  /**
   * Builds a 256-entry 1D LUT [0..1] from control points [[x,y], ...].
   * Uses Catmull-Rom / clamped linear spline so curves are smooth and monotonic-safe.
   */
  function buildCurveLut(points) {
    const lut = new Float32Array(256);
    if (!Array.isArray(points) || points.length < 2) {
      for (let i = 0; i < 256; i++) lut[i] = i / 255;
      return lut;
    }

    const sorted = [...points]
      .map(p => [clamp01(Number(p[0]) || 0), clamp01(Number(p[1]) || 0)])
      .sort((a, b) => a[0] - b[0]);

    for (let i = 0; i < 256; i++) {
      const x = i / 255;
      if (x <= sorted[0][0]) {
        lut[i] = sorted[0][1];
        continue;
      }
      if (x >= sorted[sorted.length - 1][0]) {
        lut[i] = sorted[sorted.length - 1][1];
        continue;
      }
      let seg = 0;
      for (let j = 0; j < sorted.length - 1; j++) {
        if (x >= sorted[j][0] && x <= sorted[j + 1][0]) {
          seg = j;
          break;
        }
      }
      const p0 = sorted[Math.max(0, seg - 1)];
      const p1 = sorted[seg];
      const p2 = sorted[seg + 1];
      const p3 = sorted[Math.min(sorted.length - 1, seg + 2)];
      const span = Math.max(1e-5, p2[0] - p1[0]);
      const t = (x - p1[0]) / span;
      const t2 = t * t;
      const t3 = t2 * t;
      // Catmull-Rom interpolation on Y
      const y = 0.5 * (
        (2 * p1[1]) +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
      );
      lut[i] = clamp01(y);
    }
    return lut;
  }

  /**
   * Parses an Adobe .cube 3D or 1D LUT text file.
   */
  function parseCubeLut(cubeText, name = 'Custom LUT') {
    if (!cubeText || typeof cubeText !== 'string') return null;
    const lines = cubeText.split(/\r?\n/);
    let title = name;
    let size3D = 0;
    let size1D = 0;
    let domainMin = [0, 0, 0];
    let domainMax = [1, 1, 1];
    const table = [];

    for (const rawLine of lines) {
      const line = rawLine.split('#')[0].trim();
      if (!line) continue;
      if (line.startsWith('TITLE')) {
        title = line.slice(5).trim().replace(/^["']|["']$/g, '') || name;
        continue;
      }
      if (line.startsWith('LUT_3D_SIZE')) {
        size3D = parseInt(line.split(/\s+/)[1], 10) || 0;
        continue;
      }
      if (line.startsWith('LUT_1D_SIZE')) {
        size1D = parseInt(line.split(/\s+/)[1], 10) || 0;
        continue;
      }
      if (line.startsWith('DOMAIN_MIN')) {
        const nums = line.split(/\s+/).slice(1).map(Number);
        if (nums.length >= 3) domainMin = nums.slice(0, 3);
        continue;
      }
      if (line.startsWith('DOMAIN_MAX')) {
        const nums = line.split(/\s+/).slice(1).map(Number);
        if (nums.length >= 3) domainMax = nums.slice(0, 3);
        continue;
      }
      const parts = line.split(/\s+/).map(Number);
      if (parts.length >= 3 && !parts.some(Number.isNaN)) {
        table.push(parts[0], parts[1], parts[2]);
      }
    }

    if (size3D > 1 && table.length >= size3D * size3D * size3D * 3) {
      return {
        id: 'lut_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        name: title,
        type: '3d',
        size: size3D,
        domainMin,
        domainMax,
        table: table.slice(0, size3D * size3D * size3D * 3),
      };
    }

    if (size1D > 1 && table.length >= size1D * 3) {
      return {
        id: 'lut_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        name: title,
        type: '1d',
        size: size1D,
        domainMin,
        domainMax,
        table: table.slice(0, size1D * 3),
      };
    }

    return null;
  }

  /**
   * Trilinear 3D LUT / linear 1D LUT lookup for RGB in [0..1].
   */
  function sampleLut(lut, r, g, b) {
    if (!lut || !lut.table || !lut.size) return [r, g, b];
    const min = lut.domainMin || [0, 0, 0];
    const max = lut.domainMax || [1, 1, 1];
    const nr = clamp01((r - min[0]) / Math.max(1e-5, max[0] - min[0]));
    const ng = clamp01((g - min[1]) / Math.max(1e-5, max[1] - min[1]));
    const nb = clamp01((b - min[2]) / Math.max(1e-5, max[2] - min[2]));
    const N = lut.size;
    const t = lut.table;

    if (lut.type === '1d') {
      const idxR = nr * (N - 1);
      const idxG = ng * (N - 1);
      const idxB = nb * (N - 1);
      const r0 = Math.floor(idxR), r1 = Math.min(N - 1, r0 + 1), fr = idxR - r0;
      const g0 = Math.floor(idxG), g1 = Math.min(N - 1, g0 + 1), fg = idxG - g0;
      const b0 = Math.floor(idxB), b1 = Math.min(N - 1, b0 + 1), fb = idxB - b0;
      return [
        t[r0 * 3] + (t[r1 * 3] - t[r0 * 3]) * fr,
        t[g0 * 3 + 1] + (t[g1 * 3 + 1] - t[g0 * 3 + 1]) * fg,
        t[b0 * 3 + 2] + (t[b1 * 3 + 2] - t[b0 * 3 + 2]) * fb,
      ];
    }

    // 3D LUT trilinear interpolation (.cube order: B outer, G middle, R inner)
    const x = nr * (N - 1);
    const y = ng * (N - 1);
    const z = nb * (N - 1);
    const x0 = Math.floor(x), x1 = Math.min(N - 1, x0 + 1), dx = x - x0;
    const y0 = Math.floor(y), y1 = Math.min(N - 1, y0 + 1), dy = y - y0;
    const z0 = Math.floor(z), z1 = Math.min(N - 1, z0 + 1), dz = z - z0;

    const idx = (xi, yi, zi) => ((zi * N * N + yi * N + xi) * 3);
    const c000 = idx(x0, y0, z0), c100 = idx(x1, y0, z0);
    const c010 = idx(x0, y1, z0), c110 = idx(x1, y1, z0);
    const c001 = idx(x0, y0, z1), c101 = idx(x1, y0, z1);
    const c011 = idx(x0, y1, z1), c111 = idx(x1, y1, z1);

    const out = [0, 0, 0];
    for (let ch = 0; ch < 3; ch++) {
      const c00 = t[c000 + ch] * (1 - dx) + t[c100 + ch] * dx;
      const c10 = t[c010 + ch] * (1 - dx) + t[c110 + ch] * dx;
      const c01 = t[c001 + ch] * (1 - dx) + t[c101 + ch] * dx;
      const c11 = t[c011 + ch] * (1 - dx) + t[c111 + ch] * dx;
      const c0 = c00 * (1 - dy) + c10 * dy;
      const c1 = c01 * (1 - dy) + c11 * dy;
      out[ch] = clamp01(c0 * (1 - dz) + c1 * dz);
    }
    return out;
  }

  function rgbToHsl(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0;
    let s = 0;
    const l = (max + min) * 0.5;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return [h * 360, s, l];
  }

  function hue2rgb(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }

  function hslToRgb(hDeg, s, l) {
    const h = (((hDeg % 360) + 360) % 360) / 360;
    if (s <= 0) return [l, l, l];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
      hue2rgb(p, q, h + 1 / 3),
      hue2rgb(p, q, h),
      hue2rgb(p, q, h - 1 / 3),
    ];
  }

  /**
   * Pixel-accurate unified Color Grading processor.
   * Identical mathematical result across Program Monitor preview and Export renderer.
   */
  function applyColorGradingToImageData(imageData, grading, lutData = null) {
    if (!imageData || !imageData.data || !hasNonDefaultGrading(grading)) return imageData;
    const data = imageData.data;
    const g = { ...createDefaultGrading(), ...grading };
    const mix = clamp01((g.intensity !== undefined ? g.intensity : 100) / 100);
    if (mix <= 0) return imageData;

    const expMult = Math.pow(2, Number(g.exposure || 0)) * (1 + Number(g.brightness || 0) / 200);
    const contrastFactor = 1 + Number(g.contrast || 0) / 100;
    const contrastPivot = Math.max(0.1, Math.min(0.9, Number(g.pivot ?? 0.5)));
    const tempShift = Number(g.temperature || 0) / 100;
    const tintShift = Number(g.tint || 0) / 100;
    const satMult = Math.max(0, 1 + Number(g.saturation || 0) / 100);
    const vibAmt = Number(g.vibrance || 0) / 100;
    const hueShift = Number(g.hue || 0);
    const invGamma = 1 / Math.max(0.2, Number(g.masterGamma || 1.0));

    const hlAmt = Number(g.highlights || 0) / 100;
    const shAmt = Number(g.shadows || 0) / 100;
    const whAmt = Number(g.whites || 0) / 100;
    const blAmt = Number(g.blacks || 0) / 100;

    const lift = g.lift || { r: 0, g: 0, b: 0, luma: 0 };
    const gammaW = g.gamma || { r: 0, g: 0, b: 0, luma: 0 };
    const gainW = g.gain || { r: 0, g: 0, b: 0, luma: 0 };
    const offsetW = g.offset || { r: 0, g: 0, b: 0, luma: 0 };
    const rgbGain = g.rgbGain || { r: 1, g: 1, b: 1 };

    const lutMix = clamp01((g.lutIntensity ?? 100) / 100);
    const hslSec = g.hslSecondary || { enabled: false };

    const curves = g.curves || {};
    const cMaster = buildCurveLut(curves.master);
    const cR = buildCurveLut(curves.r);
    const cG = buildCurveLut(curves.g);
    const cB = buildCurveLut(curves.b);

    const len = data.length;
    for (let i = 0; i < len; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;

      const origR = data[i] / 255;
      const origG = data[i + 1] / 255;
      const origB = data[i + 2] / 255;

      // 1. Exposure, RGB gain, White Balance (Temp & Tint), Offset wheel
      let r = origR * expMult * (rgbGain.r ?? 1) * (1 + tempShift * 0.22 + tintShift * 0.1) + (offsetW.r + offsetW.luma) * 0.5;
      let gr = origG * expMult * (rgbGain.g ?? 1) * (1 - tintShift * 0.18) + (offsetW.g + offsetW.luma) * 0.5;
      let b = origB * expMult * (rgbGain.b ?? 1) * (1 - tempShift * 0.22 + tintShift * 0.1) + (offsetW.b + offsetW.luma) * 0.5;

      // 2. Lift / Gamma / Gain Color Wheels + Master Gamma
      const lum0 = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
      const shW = Math.pow(clamp01(1 - lum0), 1.5);
      const midW = 4 * clamp01(lum0) * clamp01(1 - lum0);
      const hiW = Math.pow(clamp01(lum0), 1.5);

      r = clamp01(r + (lift.r + lift.luma) * shW * 0.5 + (gammaW.r + gammaW.luma) * midW * 0.5) * (1 + (gainW.r + gainW.luma) * hiW * 0.8);
      gr = clamp01(gr + (lift.g + lift.luma) * shW * 0.5 + (gammaW.g + gammaW.luma) * midW * 0.5) * (1 + (gainW.g + gainW.luma) * hiW * 0.8);
      b = clamp01(b + (lift.b + lift.luma) * shW * 0.5 + (gammaW.b + gammaW.luma) * midW * 0.5) * (1 + (gainW.b + gainW.luma) * hiW * 0.8);

      // Shadows / Highlights / Whites / Blacks tonal shaping
      const lum = clamp01(0.2126 * r + 0.7152 * gr + 0.0722 * b);
      const toneDelta =
        shAmt * 0.35 * (1 - lum) * (1 - lum) +
        hlAmt * 0.35 * lum * lum +
        whAmt * 0.28 * Math.pow(lum, 3) +
        blAmt * 0.28 * Math.pow(1 - lum, 3);

      r = clamp01(r + toneDelta);
      gr = clamp01(gr + toneDelta);
      b = clamp01(b + toneDelta);

      // Contrast around Pivot & Master Gamma
      r = clamp01(Math.pow(clamp01((r - contrastPivot) * contrastFactor + contrastPivot), invGamma));
      gr = clamp01(Math.pow(clamp01((gr - contrastPivot) * contrastFactor + contrastPivot), invGamma));
      b = clamp01(Math.pow(clamp01((b - contrastPivot) * contrastFactor + contrastPivot), invGamma));

      // 3. Curves (Channel R/G/B then Master)
      r = cMaster[Math.round(cR[Math.round(r * 255)] * 255)];
      gr = cMaster[Math.round(cG[Math.round(gr * 255)] * 255)];
      b = cMaster[Math.round(cB[Math.round(b * 255)] * 255)];

      // 4. Saturation, Vibrance, Hue
      if (satMult !== 1 || vibAmt !== 0 || hueShift !== 0) {
        if (hueShift !== 0) {
          const [hh, ss, ll] = rgbToHsl(r, gr, b);
          const shifted = hslToRgb(hh + hueShift, ss, ll);
          r = shifted[0]; gr = shifted[1]; b = shifted[2];
        }
        const luma = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
        const maxC = Math.max(r, gr, b);
        const minC = Math.min(r, gr, b);
        const curSat = maxC - minC;
        const dynSat = satMult + vibAmt * (1 - curSat);
        r = clamp01(luma + (r - luma) * dynSat);
        gr = clamp01(luma + (gr - luma) * dynSat);
        b = clamp01(luma + (b - luma) * dynSat);
      }

      // 5. HSL Secondary Correction
      if (hslSec.enabled) {
        const [hh, ss, ll] = rgbToHsl(r, gr, b);
        let hDist = Math.abs(hh - (hslSec.hueCenter || 0));
        if (hDist > 180) hDist = 360 - hDist;
        const halfW = Math.max(5, (hslSec.hueWidth || 30) * 0.5);
        const sOk = ss * 100 >= (hslSec.satMin || 0);
        const lOk = ll * 100 >= (hslSec.lumaMin || 0);
        let maskWeight = 0;
        if (sOk && lOk && hDist <= halfW * 1.4) {
          maskWeight = hDist <= halfW ? 1 : clamp01(1 - (hDist - halfW) / (halfW * 0.4));
        }

        if (hslSec.showMask) {
          const gray = (r + gr + b) * 0.25;
          r = r * maskWeight + gray * (1 - maskWeight);
          gr = gr * maskWeight + gray * (1 - maskWeight);
          b = b * maskWeight + gray * (1 - maskWeight);
        } else if (maskWeight > 0.001) {
          const nH = hh + (hslSec.hueShift || 0) * maskWeight;
          const nS = clamp01(ss + ((hslSec.satShift || 0) / 100) * maskWeight);
          const nL = clamp01(ll + ((hslSec.lumaShift || 0) / 100) * maskWeight);
          const [sr, sg, sb] = hslToRgb(nH, nS, nL);
          r = sr; gr = sg; b = sb;
        }
      }

      // 6. 3D/1D LUT application
      if (lutData && lutMix > 0) {
        const [lr, lg, lb] = sampleLut(lutData, r, gr, b);
        r = r + (lr - r) * lutMix;
        gr = gr + (lg - gr) * lutMix;
        b = b + (lb - b) * lutMix;
      }

      // 7. Master Intensity (Wet/Dry mix)
      if (mix < 1) {
        r = origR + (r - origR) * mix;
        gr = origG + (gr - origG) * mix;
        b = origB + (b - origB) * mix;
      }

      data[i] = Math.round(clamp01(r) * 255);
      data[i + 1] = Math.round(clamp01(gr) * 255);
      data[i + 2] = Math.round(clamp01(b) * 255);
    }

    return imageData;
  }

  function applyColorGradingToCanvas(ctx, width, height, grading, lutData = null) {
    if (!ctx || !hasNonDefaultGrading(grading)) return;
    try {
      const imgData = ctx.getImageData(0, 0, width, height);
      applyColorGradingToImageData(imgData, grading, lutData);
      ctx.putImageData(imgData, 0, 0);
    } catch (err) {
      // Cross-origin canvas taint fallback — skip pixel pass safely
    }
  }

  /**
   * Computes real Waveform, RGB Parade, and Vectorscope data from ImageData.
   */
  function computeVideoScopes(imageData, options = {}) {
    const binsW = options.bins || 128;
    const waveBins = new Uint16Array(binsW * 64);      // Luma waveform (128 x 64)
    const paradeR = new Uint16Array(binsW * 64);
    const paradeG = new Uint16Array(binsW * 64);
    const paradeB = new Uint16Array(binsW * 64);
    const vectorPlot = new Uint16Array(96 * 96);       // Cb/Cr 96x96

    if (!imageData || !imageData.data) {
      return { binsW, waveBins, paradeR, paradeG, paradeB, vectorPlot };
    }

    const { data, width, height } = imageData;
    const stepX = Math.max(1, Math.floor(width / 256));
    const stepY = Math.max(1, Math.floor(height / 144));

    for (let y = 0; y < height; y += stepY) {
      for (let x = 0; x < width; x += stepX) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        const bx = Math.min(binsW - 1, Math.floor((x / width) * binsW));
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;

        const wy = 63 - Math.min(63, Math.floor((luma / 255) * 63));
        const ry = 63 - Math.min(63, Math.floor((r / 255) * 63));
        const gy = 63 - Math.min(63, Math.floor((g / 255) * 63));
        const by = 63 - Math.min(63, Math.floor((b / 255) * 63));

        waveBins[wy * binsW + bx]++;
        paradeR[ry * binsW + bx]++;
        paradeG[gy * binsW + bx]++;
        paradeB[by * binsW + bx]++;

        // Rec.709 Cb & Cr in [-0.5..0.5]
        const cb = -0.1146 * (r / 255) - 0.3854 * (g / 255) + 0.5 * (b / 255);
        const cr = 0.5 * (r / 255) - 0.4542 * (g / 255) - 0.0458 * (b / 255);
        const vx = Math.max(0, Math.min(95, Math.round((cb + 0.5) * 95)));
        const vy = Math.max(0, Math.min(95, Math.round((0.5 - cr) * 95)));
        vectorPlot[vy * 96 + vx]++;
      }
    }

    return { binsW, waveBins, paradeR, paradeG, paradeB, vectorPlot };
  }

  /**
   * Renders selected scope mode ('waveform' | 'parade' | 'vectorscope') onto a canvas.
   */
  function renderScopeToCanvas(canvas, sourceImageData, mode = 'waveform') {
    if (!canvas || !sourceImageData) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0c0c0c';
    ctx.fillRect(0, 0, w, h);

    // Draw subtle IRE graticule lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1;
    [0.25, 0.5, 0.75].forEach((f) => {
      ctx.beginPath();
      ctx.moveTo(0, h * f);
      ctx.lineTo(w, h * f);
      ctx.stroke();
    });

    const scopes = computeVideoScopes(sourceImageData);
    const out = ctx.getImageData(0, 0, w, h);
    const od = out.data;

    if (mode === 'waveform') {
      for (let py = 0; py < 64; py++) {
        for (let px = 0; px < scopes.binsW; px++) {
          const cnt = scopes.waveBins[py * scopes.binsW + px];
          if (cnt === 0) continue;
          const intensity = Math.min(255, 45 + cnt * 48);
          const dx = Math.floor((px / scopes.binsW) * w);
          const dy = Math.floor((py / 64) * h);
          const pIdx = (dy * w + dx) * 4;
          od[pIdx] = Math.min(255, od[pIdx] + Math.round(intensity * 0.5));
          od[pIdx + 1] = Math.min(255, od[pIdx + 1] + intensity);
          od[pIdx + 2] = Math.min(255, od[pIdx + 2] + Math.round(intensity * 0.8));
          od[pIdx + 3] = 255;
        }
      }
      ctx.putImageData(out, 0, 0);
    } else if (mode === 'parade') {
      const third = Math.floor(w / 3);
      const drawChannel = (arr, xOff, rM, gM, bM) => {
        for (let py = 0; py < 64; py++) {
          for (let px = 0; px < scopes.binsW; px++) {
            const cnt = arr[py * scopes.binsW + px];
            if (cnt === 0) continue;
            const intensity = Math.min(255, 50 + cnt * 52);
            const dx = xOff + Math.floor((px / scopes.binsW) * third);
            const dy = Math.floor((py / 64) * h);
            const pIdx = (dy * w + dx) * 4;
            od[pIdx] = Math.min(255, od[pIdx] + Math.round(intensity * rM));
            od[pIdx + 1] = Math.min(255, od[pIdx + 1] + Math.round(intensity * gM));
            od[pIdx + 2] = Math.min(255, od[pIdx + 2] + Math.round(intensity * bM));
            od[pIdx + 3] = 255;
          }
        }
      };
      drawChannel(scopes.paradeR, 0, 1, 0.2, 0.2);
      drawChannel(scopes.paradeG, third, 0.2, 1, 0.3);
      drawChannel(scopes.paradeB, third * 2, 0.25, 0.55, 1);
      ctx.putImageData(out, 0, 0);
    } else if (mode === 'vectorscope') {
      for (let vy = 0; vy < 96; vy++) {
        for (let vx = 0; vx < 96; vx++) {
          const cnt = scopes.vectorPlot[vy * 96 + vx];
          if (cnt === 0) continue;
          const intensity = Math.min(255, 65 + cnt * 42);
          const dx = Math.floor((vx / 96) * w);
          const dy = Math.floor((vy / 96) * h);
          const pIdx = (dy * w + dx) * 4;
          od[pIdx] = Math.min(255, od[pIdx] + intensity);
          od[pIdx + 1] = Math.min(255, od[pIdx + 1] + Math.round(intensity * 0.72));
          od[pIdx + 2] = Math.min(255, od[pIdx + 2] + Math.round(intensity * 0.85));
          od[pIdx + 3] = 255;
        }
      }
      ctx.putImageData(out, 0, 0);
      // Draw circular vectorscope ring and crosshairs
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.42, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w / 2, h);
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
    }
  }

  function copyGrading(color) {
    copiedGrading = JSON.parse(JSON.stringify(color || createDefaultGrading()));
    return copiedGrading;
  }

  function getCopiedGrading() {
    return copiedGrading ? JSON.parse(JSON.stringify(copiedGrading)) : null;
  }

  function loadCustomPresets(projectPresets = []) {
    let saved = [];
    if (typeof localStorage !== 'undefined') {
      try {
        saved = JSON.parse(localStorage.getItem(PRESET_STORAGE_KEY) || '[]');
      } catch (_) { saved = []; }
    }
    const merged = [...saved];
    projectPresets.forEach((p) => {
      if (!merged.some(m => m.id === p.id)) merged.push(p);
    });
    return merged;
  }

  function saveCustomPreset(name, color, project = null) {
    const preset = {
      id: 'cpre_' + Date.now().toString(36),
      name: (name || 'Custom Grade').trim().slice(0, 40),
      color: JSON.parse(JSON.stringify(color || createDefaultGrading())),
      createdAt: Date.now(),
    };
    const existing = loadCustomPresets();
    existing.unshift(preset);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(existing.slice(0, 40)));
      } catch (_) {}
    }
    if (project) {
      if (!Array.isArray(project.customPresets)) project.customPresets = [];
      project.customPresets.unshift(preset);
    }
    return preset;
  }

  function deleteCustomPreset(presetId, project = null) {
    const existing = loadCustomPresets().filter(p => p.id !== presetId);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(existing));
      } catch (_) {}
    }
    if (project && Array.isArray(project.customPresets)) {
      project.customPresets = project.customPresets.filter(p => p.id !== presetId);
    }
    return existing;
  }

  return {
    createDefaultGrading,
    hasNonDefaultGrading,
    buildCurveLut,
    parseCubeLut,
    sampleLut,
    applyColorGradingToImageData,
    applyColorGradingToCanvas,
    computeVideoScopes,
    renderScopeToCanvas,
    copyGrading,
    getCopiedGrading,
    loadCustomPresets,
    saveCustomPreset,
    deleteCustomPreset,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _cgScope.MDY_COLOR_GRADING;
}
