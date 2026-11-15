'use strict';

/**
 * MDY Video Editor Pro — Professional Masking System
 * Supports Rectangle, Ellipse, Freeform Polygon, and Pen-based Cubic Bezier masks
 * with Inversion, Feathering, Expansion, Opacity, Keyframe Animation, Motion Tracking attachment,
 * and Interactive Preview Handle Rendering.
 */
const _mkScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_mkScope.MDY_MASK_ENGINE = (function () {
  const tc = _mkScope.MDY_TIMECODE || (typeof require !== 'undefined' ? require('../utils/timecode') : null);
  const kfEngine = _mkScope.MDY_KEYFRAME_ENGINE || (typeof require !== 'undefined' ? require('./keyframe-engine') : null);

  function createMask(shape = 'rectangle', options = {}) {
    const id = options.id || (tc ? tc.generateId('mask') : 'mask_' + Date.now());
    let points = options.points || null;

    if (!points) {
      if (shape === 'polygon') {
        points = [
          { x: 0.5, y: 0.2, inX: 0.5, inY: 0.2, outX: 0.5, outY: 0.2 },
          { x: 0.78, y: 0.75, inX: 0.78, inY: 0.75, outX: 0.78, outY: 0.75 },
          { x: 0.22, y: 0.75, inX: 0.22, inY: 0.75, outX: 0.22, outY: 0.75 },
        ];
      } else if (shape === 'bezier') {
        points = [
          { x: 0.5, y: 0.22, inX: 0.36, inY: 0.22, outX: 0.64, outY: 0.22 },
          { x: 0.76, y: 0.5, inX: 0.76, inY: 0.34, outX: 0.76, outY: 0.66 },
          { x: 0.5, y: 0.78, inX: 0.64, inY: 0.78, outX: 0.36, outY: 0.78 },
          { x: 0.24, y: 0.5, inX: 0.24, inY: 0.66, outX: 0.24, outY: 0.34 },
        ];
      } else {
        points = [];
      }
    }

    return {
      id,
      name: options.name || `${shape.charAt(0).toUpperCase() + shape.slice(1)} Mask`,
      shape, // 'rectangle' | 'ellipse' | 'polygon' | 'bezier'
      enabled: options.enabled !== undefined ? Boolean(options.enabled) : true,
      inverted: Boolean(options.inverted),
      x: options.x !== undefined ? Number(options.x) : 0.5, // Normalized center 0..1
      y: options.y !== undefined ? Number(options.y) : 0.5,
      width: options.width !== undefined ? Number(options.width) : 0.5,
      height: options.height !== undefined ? Number(options.height) : 0.5,
      cornerRadius: Number(options.cornerRadius || 0),
      rotation: Number(options.rotation || 0),
      feather: Number(options.feather || 0),       // px (0..100)
      expansion: Number(options.expansion || 0),   // px (-80..80)
      opacity: options.opacity !== undefined ? Number(options.opacity) : 1.0,
      offsetX: Number(options.offsetX || 0),
      offsetY: Number(options.offsetY || 0),
      scale: options.scale !== undefined ? Number(options.scale) : 1.0,
      attachedTrackId: options.attachedTrackId || null,
      points,
      keyframes: {
        feather: [],
        expansion: [],
        opacity: [],
        offsetX: [],
        offsetY: [],
        scale: [],
        ...(options.keyframes || {}),
      },
      pathKeyframes: Array.isArray(options.pathKeyframes) ? options.pathKeyframes : [],
    };
  }

  function evaluateMaskPoints(mask, time) {
    const kfs = mask.pathKeyframes;
    if (!Array.isArray(kfs) || kfs.length === 0) return mask.points || [];
    if (kfs.length === 1 || time <= kfs[0].time) return kfs[0].points;
    if (time >= kfs[kfs.length - 1].time) return kfs[kfs.length - 1].points;

    for (let i = 0; i < kfs.length - 1; i++) {
      const a = kfs[i];
      const b = kfs[i + 1];
      if (time >= a.time && time <= b.time && a.points.length === b.points.length) {
        const t = (time - a.time) / Math.max(1e-5, b.time - a.time);
        return a.points.map((pt, idx) => {
          const ptB = b.points[idx];
          const lerp = (u, v) => u + (v - u) * t;
          return {
            x: lerp(pt.x, ptB.x),
            y: lerp(pt.y, ptB.y),
            inX: lerp(pt.inX ?? pt.x, ptB.inX ?? ptB.x),
            inY: lerp(pt.inY ?? pt.y, ptB.inY ?? ptB.y),
            outX: lerp(pt.outX ?? pt.x, ptB.outX ?? ptB.x),
            outY: lerp(pt.outY ?? pt.y, ptB.outY ?? ptB.y),
          };
        });
      }
    }
    return mask.points || [];
  }

  function evaluateMaskState(mask, time, trackingOffset = { dx: 0, dy: 0 }) {
    const mk = mask.keyframes || {};
    const evalP = (list, def) => (kfEngine ? kfEngine.evaluateProperty(list, time, def) : def);

    return {
      feather: Math.max(0, evalP(mk.feather, mask.feather || 0)),
      expansion: evalP(mk.expansion, mask.expansion || 0),
      opacity: Math.max(0, Math.min(1, evalP(mk.opacity, mask.opacity ?? 1.0))),
      offsetX: evalP(mk.offsetX, mask.offsetX || 0) + (trackingOffset.dx || 0),
      offsetY: evalP(mk.offsetY, mask.offsetY || 0) + (trackingOffset.dy || 0),
      scale: Math.max(0.05, evalP(mk.scale, mask.scale ?? 1.0)),
      points: evaluateMaskPoints(mask, time),
    };
  }

  /**
   * Traces the mask geometry onto a Canvas2D context.
   */
  function traceMaskPath(ctx, mask, w, h, state) {
    const cx = (mask.x + (state.offsetX || 0) / 100) * w;
    const cy = (mask.y + (state.offsetY || 0) / 100) * h;
    const exp = state.expansion || 0;
    const sc = state.scale || 1.0;

    ctx.save();
    ctx.translate(cx, cy);
    if (mask.rotation) {
      ctx.rotate((mask.rotation * Math.PI) / 180);
    }
    ctx.scale(sc, sc);
    ctx.beginPath();

    if (mask.shape === 'rectangle') {
      const rw = Math.max(4, mask.width * w + exp * 2);
      const rh = Math.max(4, mask.height * h + exp * 2);
      const r = Math.min(rw / 2, rh / 2, Math.max(0, mask.cornerRadius || 0));
      const x0 = -rw / 2;
      const y0 = -rh / 2;
      if (r > 0 && typeof ctx.roundRect === 'function') {
        ctx.roundRect(x0, y0, rw, rh, r);
      } else {
        ctx.rect(x0, y0, rw, rh);
      }
    } else if (mask.shape === 'ellipse') {
      const rx = Math.max(2, (mask.width * w) / 2 + exp);
      const ry = Math.max(2, (mask.height * h) / 2 + exp);
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    } else if ((mask.shape === 'polygon' || mask.shape === 'bezier') && state.points && state.points.length >= 2) {
      const pts = state.points;
      const toLocalX = (nx) => (nx - mask.x) * w;
      const toLocalY = (ny) => (ny - mask.y) * h;

      // Apply radial expansion outward from centroid if exp !== 0
      const expScale = exp !== 0 ? Math.max(0.1, 1 + (exp * 2) / Math.max(60, Math.min(w, h))) : 1;
      ctx.scale(expScale, expScale);

      ctx.moveTo(toLocalX(pts[0].x), toLocalY(pts[0].y));
      for (let i = 0; i < pts.length; i++) {
        const curr = pts[i];
        const next = pts[(i + 1) % pts.length];
        if (mask.shape === 'bezier') {
          const cp1x = toLocalX(curr.outX ?? curr.x);
          const cp1y = toLocalY(curr.outY ?? curr.y);
          const cp2x = toLocalX(next.inX ?? next.x);
          const cp2y = toLocalY(next.inY ?? next.y);
          ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, toLocalX(next.x), toLocalY(next.y));
        } else {
          ctx.lineTo(toLocalX(next.x), toLocalY(next.y));
        }
      }
      ctx.closePath();
    }

    ctx.restore();
  }

  /**
   * Generates a composited alpha mask on an offscreen canvas and applies it to `clipCanvas`.
   */
  function applyMasksToCanvas(clipCanvas, masks, time, trackingDataLookup = null) {
    if (!clipCanvas || !Array.isArray(masks)) return clipCanvas;
    const activeMasks = masks.filter(m => m && m.enabled !== false);
    if (activeMasks.length === 0) return clipCanvas;

    const w = clipCanvas.width;
    const h = clipCanvas.height;
    const maskCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (!maskCanvas) return clipCanvas;
    maskCanvas.width = w;
    maskCanvas.height = h;
    const mCtx = maskCanvas.getContext('2d');

    activeMasks.forEach((mask, idx) => {
      let trackOffset = { dx: 0, dy: 0 };
      if (mask.attachedTrackId && typeof trackingDataLookup === 'function') {
        const off = trackingDataLookup(mask.attachedTrackId, time);
        if (off) trackOffset = off;
      }

      const state = evaluateMaskState(mask, time, trackOffset);
      if (state.opacity <= 0.001) return;

      const singleMaskCanvas = document.createElement('canvas');
      singleMaskCanvas.width = w;
      singleMaskCanvas.height = h;
      const sCtx = singleMaskCanvas.getContext('2d');

      if (state.feather > 0.5 && sCtx.filter !== undefined) {
        sCtx.filter = `blur(${Math.round(state.feather * (w / 1280))}px)`;
      }

      if (mask.inverted) {
        sCtx.fillStyle = `rgba(255,255,255,${state.opacity})`;
        sCtx.fillRect(0, 0, w, h);
        sCtx.globalCompositeOperation = 'destination-out';
        traceMaskPath(sCtx, mask, w, h, state);
        sCtx.fillStyle = 'rgba(255,255,255,1)';
        sCtx.fill();
      } else {
        traceMaskPath(sCtx, mask, w, h, state);
        sCtx.fillStyle = `rgba(255,255,255,${state.opacity})`;
        sCtx.fill();
      }

      if (idx === 0) {
        mCtx.drawImage(singleMaskCanvas, 0, 0);
      } else {
        mCtx.globalCompositeOperation = 'source-over';
        mCtx.drawImage(singleMaskCanvas, 0, 0);
      }
    });

    const cCtx = clipCanvas.getContext('2d');
    cCtx.save();
    cCtx.globalCompositeOperation = 'destination-in';
    cCtx.drawImage(maskCanvas, 0, 0);
    cCtx.restore();
    return clipCanvas;
  }

  /**
   * Draws interactive outline, vertices, and Bezier handles onto the Program Monitor overlay canvas.
   */
  function drawMaskOverlay(ctx, mask, w, h, time, selectedVertexIdx = -1, trackingOffset = { dx: 0, dy: 0 }) {
    if (!ctx || !mask) return;
    const state = evaluateMaskState(mask, time, trackingOffset);

    ctx.save();
    traceMaskPath(ctx, mask, w, h, state);
    ctx.strokeStyle = mask.inverted ? '#fb7185' : '#ff7248';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    const ox = (state.offsetX || 0) / 100;
    const oy = (state.offsetY || 0) / 100;

    if ((mask.shape === 'polygon' || mask.shape === 'bezier') && state.points) {
      state.points.forEach((pt, idx) => {
        const px = (pt.x + ox) * w;
        const py = (pt.y + oy) * h;

        if (mask.shape === 'bezier') {
          const inX = ((pt.inX ?? pt.x) + ox) * w;
          const inY = ((pt.inY ?? pt.y) + oy) * h;
          const outX = ((pt.outX ?? pt.x) + ox) * w;
          const outY = ((pt.outY ?? pt.y) + oy) * h;

          ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(inX, inY);
          ctx.lineTo(px, py);
          ctx.lineTo(outX, outY);
          ctx.stroke();

          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.arc(inX, inY, 4, 0, Math.PI * 2);
          ctx.arc(outX, outY, 4, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = idx === selectedVertexIdx ? '#fbbf24' : '#ffffff';
        ctx.strokeStyle = '#ff5a26';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, idx === selectedVertexIdx ? 6.5 : 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    } else {
      // Draw center & corner resize handles for Rectangle / Ellipse
      const cx = (mask.x + ox) * w;
      const cy = (mask.y + oy) * h;
      const rw = (mask.width * (state.scale || 1)) * w;
      const rh = (mask.height * (state.scale || 1)) * h;
      const corners = [
        [cx - rw / 2, cy - rh / 2],
        [cx + rw / 2, cy - rh / 2],
        [cx + rw / 2, cy + rh / 2],
        [cx - rw / 2, cy + rh / 2],
      ];
      corners.forEach(([hx, hy]) => {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#ff5a26';
        ctx.lineWidth = 2;
        ctx.fillRect(hx - 4.5, hy - 4.5, 9, 9);
        ctx.strokeRect(hx - 4.5, hy - 4.5, 9, 9);
      });
    }

    ctx.restore();
  }

  return {
    createMask,
    evaluateMaskState,
    traceMaskPath,
    applyMasksToCanvas,
    drawMaskOverlay,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _mkScope.MDY_MASK_ENGINE;
}
