'use strict';

/**
 * MDY Video Editor Pro — Unified Render Compositor
 * Multi-layer video, image, overlay, text, adjustment, and effects compositor.
 * Executes the EXACT same pipeline for Program Monitor preview and final Export:
 *  - Multi-track layer ordering & solo/visibility rules
 *  - Keyframe transforms, crop, volume, and animated color/effect parameters
 *  - Stabilization motion compensation
 *  - Motion-tracked attachment offset evaluation
 *  - Rectangle, Ellipse, Polygon, and Bezier Pen Masks (feather, expansion, inversion)
 *  - Full Color Grading (Lift/Gamma/Gain, Curves, HSL Secondary, .cube 3D LUT, Vignette)
 *  - Adjustment Layer grading over underlying composited stack
 *  - Before / After comparison wipe support
 */
const _rcScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_rcScope.MDY_RENDER_COMPOSITOR = (function () {
  const kfEngine = _rcScope.MDY_KEYFRAME_ENGINE || (typeof require !== 'undefined' ? require('./keyframe-engine') : null);
  const cgEngine = _rcScope.MDY_COLOR_GRADING || (typeof require !== 'undefined' ? require('./color-grading-engine') : null);
  const maskEngine = _rcScope.MDY_MASK_ENGINE || (typeof require !== 'undefined' ? require('./mask-engine') : null);
  const mtEngine = _rcScope.MDY_MOTION_TRACKER || (typeof require !== 'undefined' ? require('./motion-tracker') : null);
  const stabEngine = _rcScope.MDY_STABILIZATION_ENGINE || (typeof require !== 'undefined' ? require('./stabilization-engine') : null);

  const FILTER_PRESETS = {
    none: '',
    cinematic: 'contrast(1.15) saturate(1.1) sepia(0.12)',
    vintage: 'sepia(0.4) contrast(0.95) brightness(1.05) saturate(0.85)',
    warm: 'sepia(0.2) saturate(1.2) brightness(1.02)',
    cool: 'saturate(0.9) brightness(0.98) hue-rotate(15deg)',
    film: 'contrast(1.08) brightness(0.96) saturate(0.92)',
    bw: 'grayscale(1.0) contrast(1.2)',
    cyberpunk: 'saturate(1.8) contrast(1.25) hue-rotate(30deg)',
    sepia: 'sepia(0.85) contrast(1.05)',
    moody: 'contrast(1.2) brightness(0.85) saturate(0.8)',
  };

  function buildFilterString(color = {}, preset = 'none') {
    const filters = [];
    const presetFilter = FILTER_PRESETS[preset] || '';
    if (presetFilter) filters.push(presetFilter);

    const b = (color.brightness || 0) + (color.exposure || 0) * 15;
    if (b !== 0) filters.push(`brightness(${Math.max(0.1, 1 + b / 100)})`);
    const c = color.contrast || 0;
    if (c !== 0) filters.push(`contrast(${Math.max(0.1, 1 + c / 100)})`);
    const s = color.saturation || 0;
    if (s !== 0) filters.push(`saturate(${Math.max(0, 1 + s / 100)})`);
    const t = color.temperature || 0;
    if (t > 0) filters.push(`sepia(${(t / 100) * 0.45})`);
    else if (t < 0) filters.push(`hue-rotate(${Math.round((t / 100) * 25)}deg)`);

    return filters.join(' ');
  }

  function renderVignette(ctx, width, height, amount = 0) {
    if (amount <= 0) return;
    const radius = Math.max(width, height) * 0.7;
    const gradient = ctx.createRadialGradient(
      width / 2, height / 2, radius * 0.28,
      width / 2, height / 2, radius
    );
    const alpha = Math.min(1, amount / 100);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(1, `rgba(0, 0, 0, ${alpha * 0.85})`);

    ctx.save();
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  function findTrackingOffset(tracks, trackId, time) {
    if (!trackId || !mtEngine || !Array.isArray(tracks)) return null;
    for (const tr of tracks) {
      for (const c of (tr.clips || [])) {
        if (c.tracking && c.tracking.id === trackId) {
          return mtEngine.evaluateTrackAtTime(c.tracking, time);
        }
        if (Array.isArray(c.trackers)) {
          const found = c.trackers.find(t => t.id === trackId);
          if (found) return mtEngine.evaluateTrackAtTime(found, time);
        }
      }
    }
    return null;
  }

  function resolveClipColorWithKeyframes(clip, kfEval) {
    const base = clip.color || {};
    if (!kfEval) return base;
    return {
      ...base,
      exposure: kfEval.colorExposure !== undefined ? kfEval.colorExposure : (base.exposure || 0),
      contrast: kfEval.colorContrast !== undefined ? kfEval.colorContrast : (base.contrast || 0),
      saturation: kfEval.colorSaturation !== undefined ? kfEval.colorSaturation : (base.saturation || 0),
      temperature: kfEval.colorTemperature !== undefined ? kfEval.colorTemperature : (base.temperature || 0),
      intensity: kfEval.effectIntensity !== undefined ? kfEval.effectIntensity : (base.intensity ?? 100),
    };
  }

  function lookupLut(projectLuts, lutId) {
    if (!lutId || !Array.isArray(projectLuts)) return null;
    return projectLuts.find(l => l.id === lutId) || null;
  }

  /**
   * Renders the full timeline state at `timelineTime` onto `ctx`.
   * Note: tracks array order is Top Layer (index 0) -> Bottom Layer (index N-1).
   * So rendering iterates bottom-to-top (higher trackIdx first, lower trackIdx on top)!
   */
  function renderFrame(ctx, width, height, tracks, timelineTime, mediaElements, renderOptions = {}) {
    const bypassGrading = Boolean(renderOptions.bypassGrading);
    const compareSplitX = typeof renderOptions.compareSplitX === 'number' ? renderOptions.compareSplitX : null; // 0..1
    const projectLuts = renderOptions.luts || [];

    // 1. Clear background
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    if (!Array.isArray(tracks) || tracks.length === 0) return;

    // Respect track Solo & Visibility across non-audio tracks
    const anyVisualSolo = tracks.some(t => t.type !== 'audio' && t.solo);

    // 2. Gather active visual clips in bottom-to-top render order
    //    Tracks with higher index (e.g. V1 below V2 below T1 below ADJ1) render FIRST.
    const activeClips = [];
    for (let trackIdx = tracks.length - 1; trackIdx >= 0; trackIdx--) {
      const track = tracks[trackIdx];
      if (track.type === 'audio') continue;
      if (!track.visible) continue;
      if (anyVisualSolo && !track.solo) continue;

      (track.clips || []).forEach((clip) => {
        const clipEnd = clip.start + clip.duration;
        if (timelineTime >= clip.start && timelineTime < clipEnd) {
          activeClips.push({ clip, trackIdx, trackType: track.type });
        }
      });
    }

    // Offscreen scratch buffer when masks, pixel color grading, or adjustment layers are active
    const createScratch = () => {
      if (typeof document === 'undefined') return null;
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      return c;
    };

    const trackingLookup = (trackId, t) => findTrackingOffset(tracks, trackId, t);

    // 3. Render each active layer bottom-to-top
    activeClips.forEach(({ clip, trackType }) => {
      const isAdjustment = trackType === 'adjustment' || clip.type === 'adjustment' || trackType === 'effects' || clip.type === 'effects';

      if (isAdjustment) {
        if (bypassGrading) return;
        const kfEval = kfEngine ? kfEngine.evaluateClipTransform(clip, timelineTime) : {};
        const resolvedColor = resolveClipColorWithKeyframes(clip, kfEval);
        const lutData = lookupLut(projectLuts, resolvedColor.lutId);

        if (cgEngine && cgEngine.hasNonDefaultGrading(resolvedColor)) {
          cgEngine.applyColorGradingToCanvas(ctx, width, height, resolvedColor, lutData);
        }
        if (resolvedColor.vignette > 0) {
          renderVignette(ctx, width, height, resolvedColor.vignette);
        }
        return;
      }

      const clipTime = (timelineTime - clip.start) * (clip.speed || 1.0) + (clip.inPoint || 0);
      const timeFromStart = timelineTime - clip.start;
      const timeToEnd = (clip.start + clip.duration) - timelineTime;

      const kfTransform = kfEngine ? kfEngine.evaluateClipTransform(clip, timelineTime) : (clip.transform || {});
      let posX = ((kfTransform.positionX || 0) / 100) * width;
      let posY = ((kfTransform.positionY || 0) / 100) * height;
      let scale = kfTransform.scale || 1.0;
      const rotRad = ((kfTransform.rotation || 0) * Math.PI) / 180;
      let opacity = kfTransform.opacity !== undefined ? kfTransform.opacity : 1.0;

      // Apply Stabilization compensation if enabled
      if (clip.stabilization && clip.stabilization.enabled && stabEngine) {
        const stabComp = stabEngine.evaluateStabilizationAtTime(clip.stabilization, timelineTime);
        posX += (stabComp.offsetX / 100) * width;
        posY += (stabComp.offsetY / 100) * height;
        scale *= stabComp.scale;
      }

      // Apply Motion Tracking attachment if this clip follows a tracked point
      if (clip.attachedToTrackId) {
        const trk = trackingLookup(clip.attachedToTrackId, timelineTime);
        if (trk) {
          posX += (trk.dx / 100) * width;
          posY += (trk.dy / 100) * height;
        }
      }

      // Handle Transitions
      let transScale = 1.0;
      let transX = 0;
      let transY = 0;
      const trans = clip.transition || {};
      const transDur = trans.duration || 0.5;

      if (timeFromStart < transDur && trans.in && trans.in !== 'none') {
        const factor = timeFromStart / transDur;
        if (trans.in === 'fade' || trans.in === 'crossDissolve') opacity *= factor;
        else if (trans.in === 'slideLeft') transX = (1 - factor) * width;
        else if (trans.in === 'slideRight') transX = -(1 - factor) * width;
        else if (trans.in === 'zoomIn') transScale = Math.max(0.05, factor);
      }

      if (timeToEnd < transDur && trans.out && trans.out !== 'none') {
        const factor = timeToEnd / transDur;
        if (trans.out === 'fade' || trans.out === 'crossDissolve') opacity *= factor;
        else if (trans.out === 'slideLeft') transX = -(1 - factor) * width;
        else if (trans.out === 'slideRight') transX = (1 - factor) * width;
        else if (trans.out === 'zoomOut') transScale = Math.max(0.05, factor);
      }

      if (opacity <= 0.001) return;

      const resolvedColor = resolveClipColorWithKeyframes(clip, kfTransform);
      const lutData = lookupLut(projectLuts, resolvedColor.lutId);
      const needsPixelColor = !bypassGrading && cgEngine && cgEngine.hasNonDefaultGrading(resolvedColor);
      const hasActiveMask = maskEngine && Array.isArray(clip.masks) && clip.masks.some(m => m && m.enabled !== false);

      const useOffscreen = (needsPixelColor || hasActiveMask) && typeof document !== 'undefined';
      const scratch = useOffscreen ? createScratch() : null;
      const drawCtx = scratch ? scratch.getContext('2d') : ctx;

      drawCtx.save();
      if (!scratch) {
        drawCtx.globalAlpha = Math.max(0, Math.min(1, opacity));
      }

      // Apply Crop clipping region around canvas center if crop > 0
      const cTop = Math.max(0, Math.min(48, kfTransform.cropTop || 0)) / 100;
      const cBottom = Math.max(0, Math.min(48, kfTransform.cropBottom || 0)) / 100;
      const cLeft = Math.max(0, Math.min(48, kfTransform.cropLeft || 0)) / 100;
      const cRight = Math.max(0, Math.min(48, kfTransform.cropRight || 0)) / 100;
      if (cTop > 0 || cBottom > 0 || cLeft > 0 || cRight > 0) {
        drawCtx.beginPath();
        drawCtx.rect(
          cLeft * width,
          cTop * height,
          Math.max(1, (1 - cLeft - cRight) * width),
          Math.max(1, (1 - cTop - cBottom) * height)
        );
        drawCtx.clip();
      }

      const centerX = width / 2 + posX + transX;
      const centerY = height / 2 + posY + transY;
      drawCtx.translate(centerX, centerY);
      drawCtx.rotate(rotRad);

      const flipH = (clip.transform && clip.transform.flipH) ? -1 : 1;
      const flipV = (clip.transform && clip.transform.flipV) ? -1 : 1;
      drawCtx.scale(scale * transScale * flipH, scale * transScale * flipV);

      const presetFilter = !bypassGrading ? (FILTER_PRESETS[clip.filterPreset || 'none'] || '') : '';
      if (presetFilter && drawCtx.filter !== undefined) {
        drawCtx.filter = presetFilter;
      }

      // Render Video / Image / Overlay
      if (trackType === 'video' || trackType === 'overlay' || clip.type === 'video' || clip.type === 'image' || clip.type === 'overlay') {
        const mediaEl = mediaElements ? mediaElements.get(clip.mediaId) : null;
        if (mediaEl) {
          const natW = mediaEl.videoWidth || mediaEl.naturalWidth || mediaEl.width || width;
          const natH = mediaEl.videoHeight || mediaEl.naturalHeight || mediaEl.height || height;
          const targetAspect = width / height;
          const mediaAspect = natW / natH;
          let drawW, drawH;
          if (mediaAspect > targetAspect) {
            drawW = width;
            drawH = width / mediaAspect;
          } else {
            drawH = height;
            drawW = height * mediaAspect;
          }

          if (mediaEl.tagName === 'VIDEO') {
            const isPlayingNow = Boolean(renderOptions.isPlaying);
            const driftThreshold = isPlayingNow ? 0.35 : 0.04;
            const targetT = Math.max(0, Math.min(mediaEl.duration || clipTime, clipTime));
            if (Math.abs((mediaEl.currentTime || 0) - targetT) > driftThreshold && !mediaEl.seeking) {
              try { mediaEl.currentTime = targetT; } catch (_) {}
            }
            if (isPlayingNow && mediaEl.paused && mediaEl.readyState >= 2) {
              mediaEl.play().catch(() => {});
            }
            if (mediaEl.readyState >= 2 && mediaEl.videoWidth > 0) {
              drawCtx.drawImage(mediaEl, -drawW / 2, -drawH / 2, drawW, drawH);
            } else if (mediaEl._thumbImg && mediaEl._thumbImg.complete && mediaEl._thumbImg.naturalWidth > 0) {
              drawCtx.drawImage(mediaEl._thumbImg, -drawW / 2, -drawH / 2, drawW, drawH);
            }
          } else {
            drawCtx.drawImage(mediaEl, -drawW / 2, -drawH / 2, drawW, drawH);
          }
        }
      }

      // Render Text / Title / Subtitle Layer
      if (trackType === 'text' || clip.type === 'text' || clip.type === 'subtitle') {
        const textStyle = clip.textStyle || {};
        let textContent = clip.text || '';
        if (textStyle.animation === 'typewriter') {
          const visibleChars = Math.floor(timeFromStart / 0.05);
          textContent = textContent.slice(0, visibleChars);
        }

        const fontSize = (textStyle.fontSize || 36) * (width / 1280);
        const fontWeight = textStyle.fontWeight || '700';
        const fontFamily = textStyle.fontFamily || '"Open Sans", sans-serif';

        drawCtx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
        drawCtx.textAlign = textStyle.textAlign || 'center';
        drawCtx.textBaseline = 'middle';

        if (textStyle.backgroundColor && textStyle.backgroundColor !== 'transparent') {
          const metrics = drawCtx.measureText(textContent);
          const padX = fontSize * 0.5;
          const padY = fontSize * 0.3;
          drawCtx.fillStyle = textStyle.backgroundColor;
          drawCtx.fillRect(
            -metrics.width / 2 - padX,
            -fontSize / 2 - padY,
            metrics.width + padX * 2,
            fontSize + padY * 2
          );
        }

        if (textStyle.shadowColor) {
          drawCtx.shadowColor = textStyle.shadowColor;
          drawCtx.shadowBlur = textStyle.shadowBlur || 8;
          drawCtx.shadowOffsetX = textStyle.shadowOffsetX || 0;
          drawCtx.shadowOffsetY = textStyle.shadowOffsetY || 3;
        }

        if (textStyle.strokeColor && textStyle.strokeWidth > 0) {
          drawCtx.strokeStyle = textStyle.strokeColor;
          drawCtx.lineWidth = textStyle.strokeWidth;
          drawCtx.strokeText(textContent, 0, 0);
        }

        drawCtx.fillStyle = textStyle.color || '#ffffff';
        drawCtx.fillText(textContent, 0, 0);
      }

      drawCtx.restore();

      if (scratch) {
        if (needsPixelColor) {
          cgEngine.applyColorGradingToCanvas(drawCtx, width, height, resolvedColor, lutData);
        }
        if (hasActiveMask) {
          maskEngine.applyMasksToCanvas(scratch, clip.masks, timelineTime, trackingLookup);
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
        ctx.drawImage(scratch, 0, 0);
        ctx.restore();
      }

      if (!bypassGrading && resolvedColor.vignette > 0) {
        renderVignette(ctx, width, height, resolvedColor.vignette);
      }
    });

    // 4. Before / After Split Wipe Comparison (if active)
    if (!bypassGrading && compareSplitX !== null && compareSplitX > 0 && compareSplitX < 1 && typeof document !== 'undefined') {
      const splitPx = Math.round(compareSplitX * width);
      const beforeCanvas = createScratch();
      if (beforeCanvas) {
        const bCtx = beforeCanvas.getContext('2d');
        renderFrame(bCtx, width, height, tracks, timelineTime, mediaElements, {
          ...renderOptions,
          bypassGrading: true,
          compareSplitX: null,
        });
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, splitPx, height);
        ctx.clip();
        ctx.drawImage(beforeCanvas, 0, 0);
        ctx.restore();

        // Divider handle line + labels
        ctx.save();
        ctx.strokeStyle = '#2d8ceb';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(splitPx, 0);
        ctx.lineTo(splitPx, height);
        ctx.stroke();

        ctx.fillStyle = 'rgba(20, 20, 20, 0.85)';
        ctx.fillRect(Math.max(8, splitPx - 78), 14, 68, 22);
        ctx.fillRect(Math.min(width - 76, splitPx + 10), 14, 66, 22);
        ctx.fillStyle = '#e5e5e5';
        ctx.font = '600 10px "Open Sans", sans-serif';
        ctx.fillText('ORIGINAL', Math.max(14, splitPx - 70), 29);
        ctx.fillText('GRADED', Math.min(width - 66, splitPx + 18), 29);
        ctx.restore();
      }
    }
  }

  return {
    renderFrame,
    buildFilterString,
    renderVignette,
    FILTER_PRESETS,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _rcScope.MDY_RENDER_COMPOSITOR;
}
