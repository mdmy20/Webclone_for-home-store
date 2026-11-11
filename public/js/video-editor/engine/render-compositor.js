'use strict';

/**
 * MDY Video Editor Pro — Render Compositor
 * Multi-layer video, image, text, transition, and color grading frame compositor
 */
const _rcScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_rcScope.MDY_RENDER_COMPOSITOR = (function () {
  const kfEngine = _rcScope.MDY_KEYFRAME_ENGINE || (typeof require !== 'undefined' ? require('./keyframe-engine') : null);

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

  /**
   * Builds canvas filter CSS string from color grading and filter preset.
   */
  function buildFilterString(color = {}, preset = 'none') {
    const filters = [];

    // Base preset
    const presetFilter = FILTER_PRESETS[preset] || '';
    if (presetFilter) filters.push(presetFilter);

    // Custom color grading
    const b = (color.brightness || 0) + (color.exposure || 0) * 0.5;
    if (b !== 0) filters.push(`brightness(${Math.max(0.1, 1 + b / 100)})`);

    const c = color.contrast || 0;
    if (c !== 0) filters.push(`contrast(${Math.max(0.1, 1 + c / 100)})`);

    const s = color.saturation || 0;
    if (s !== 0) filters.push(`saturate(${Math.max(0, 1 + s / 100)})`);

    const temp = color.temperature || 0;
    if (temp > 0) filters.push(`sepia(${temp / 200})`);
    else if (temp < 0) filters.push(`hue-rotate(${temp * 0.2}deg)`);

    const tint = color.tint || 0;
    if (tint !== 0) filters.push(`hue-rotate(${tint * 0.3}deg)`);

    return filters.join(' ');
  }

  /**
   * Renders a vignette effect onto the canvas.
   */
  function renderVignette(ctx, width, height, amount = 0) {
    if (amount <= 0) return;
    const radius = Math.max(width, height) * 0.7;
    const gradient = ctx.createRadialGradient(
      width / 2, height / 2, radius * 0.3,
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

  /**
   * Main render function: draws timeline state at time `t` onto the target canvas.
   */
  function renderFrame(ctx, width, height, tracks, timelineTime, mediaElements) {
    // 1. Clear background
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // 2. Identify active clips across visible tracks, sorted by layer (bottom to top)
    const activeClips = [];
    tracks.forEach((track, trackIdx) => {
      if (!track.visible) return;

      track.clips.forEach((clip) => {
        const clipEnd = clip.start + clip.duration;
        if (timelineTime >= clip.start && timelineTime < clipEnd) {
          activeClips.push({ clip, trackIdx, trackType: track.type });
        }
      });
    });

    // Sort by track index (lower index renders below higher index)
    activeClips.sort((a, b) => a.trackIdx - b.trackIdx);

    // 3. Render each active clip
    activeClips.forEach(({ clip, trackType }) => {
      const clipTime = (timelineTime - clip.start) * (clip.speed || 1.0) + (clip.inPoint || 0);
      const timeFromStart = timelineTime - clip.start;
      const timeToEnd = (clip.start + clip.duration) - timelineTime;

      // Evaluate keyframes for transform & opacity
      const kfTransform = kfEngine.evaluateClipTransform(clip, timelineTime);
      const posX = (kfTransform.positionX / 100) * width;
      const posY = (kfTransform.positionY / 100) * height;
      const scale = kfTransform.scale || 1.0;
      const rotRad = ((kfTransform.rotation || 0) * Math.PI) / 180;
      let opacity = kfTransform.opacity !== undefined ? kfTransform.opacity : 1.0;

      // Handle transitions
      let transScale = 1.0;
      let transX = 0;
      let transY = 0;
      const trans = clip.transition || {};
      const transDur = trans.duration || 0.5;

      if (timeFromStart < transDur && trans.in) {
        const factor = timeFromStart / transDur;
        if (trans.in === 'fade' || trans.in === 'crossDissolve') {
          opacity *= factor;
        } else if (trans.in === 'slideLeft') {
          transX = (1 - factor) * width;
        } else if (trans.in === 'slideRight') {
          transX = -(1 - factor) * width;
        } else if (trans.in === 'zoomIn') {
          transScale = factor;
        }
      }

      if (timeToEnd < transDur && trans.out) {
        const factor = timeToEnd / transDur;
        if (trans.out === 'fade' || trans.out === 'crossDissolve') {
          opacity *= factor;
        } else if (trans.out === 'slideLeft') {
          transX = -(1 - factor) * width;
        } else if (trans.out === 'slideRight') {
          transX = (1 - factor) * width;
        } else if (trans.out === 'zoomOut') {
          transScale = factor;
        }
      }

      if (opacity <= 0.001) return;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, opacity));

      // Global canvas center transform
      const centerX = width / 2 + posX + transX;
      const centerY = height / 2 + posY + transY;
      ctx.translate(centerX, centerY);
      ctx.rotate(rotRad);

      const flipH = (clip.transform && clip.transform.flipH) ? -1 : 1;
      const flipV = (clip.transform && clip.transform.flipV) ? -1 : 1;
      ctx.scale(scale * transScale * flipH, scale * transScale * flipV);

      // Apply color grading & filters
      const filterStr = buildFilterString(clip.color, clip.filterPreset || 'none');
      if (filterStr && ctx.filter !== undefined) {
        ctx.filter = filterStr;
      }

      // Render Visual Element: Video or Image
      if (trackType === 'video' || clip.type === 'video' || clip.type === 'image') {
        const mediaEl = mediaElements.get(clip.mediaId);
        if (mediaEl) {
          const natW = mediaEl.videoWidth || mediaEl.naturalWidth || mediaEl.width || width;
          const natH = mediaEl.videoHeight || mediaEl.naturalHeight || mediaEl.height || height;

          // Fit media while maintaining aspect ratio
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

          // Video seeking synchronization for preview
          if (mediaEl.tagName === 'VIDEO' && Math.abs(mediaEl.currentTime - clipTime) > 0.08) {
            if (!mediaEl.seeking) {
              mediaEl.currentTime = clipTime;
            }
          }

          ctx.drawImage(mediaEl, -drawW / 2, -drawH / 2, drawW, drawH);
        }
      }

      // Render Text or Subtitle Layer
      if (trackType === 'text' || clip.type === 'text' || clip.type === 'subtitle') {
        const textStyle = clip.textStyle || {};
        let textContent = clip.text || '';

        // Text animation (e.g. typewriter)
        if (textStyle.animation === 'typewriter') {
          const charSpeed = 0.05;
          const visibleChars = Math.floor(timeFromStart / charSpeed);
          textContent = textContent.slice(0, visibleChars);
        }

        const fontSize = (textStyle.fontSize || 36) * (width / 1280);
        const fontWeight = textStyle.fontWeight || '700';
        const fontFamily = textStyle.fontFamily || 'Inter, sans-serif';

        ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
        ctx.textAlign = textStyle.textAlign || 'center';
        ctx.textBaseline = 'middle';

        // Background box
        if (textStyle.backgroundColor && textStyle.backgroundColor !== 'transparent') {
          const metrics = ctx.measureText(textContent);
          const padX = fontSize * 0.5;
          const padY = fontSize * 0.3;
          ctx.fillStyle = textStyle.backgroundColor;
          ctx.fillRect(
            -metrics.width / 2 - padX,
            -fontSize / 2 - padY,
            metrics.width + padX * 2,
            fontSize + padY * 2
          );
        }

        // Text shadow
        if (textStyle.shadowColor) {
          ctx.shadowColor = textStyle.shadowColor;
          ctx.shadowBlur = textStyle.shadowBlur || 8;
          ctx.shadowOffsetX = textStyle.shadowOffsetX || 0;
          ctx.shadowOffsetY = textStyle.shadowOffsetY || 3;
        }

        // Text stroke
        if (textStyle.strokeColor && textStyle.strokeWidth > 0) {
          ctx.strokeStyle = textStyle.strokeColor;
          ctx.lineWidth = textStyle.strokeWidth;
          ctx.strokeText(textContent, 0, 0);
        }

        // Text fill
        ctx.fillStyle = textStyle.color || '#ffffff';
        ctx.fillText(textContent, 0, 0);
      }

      ctx.restore();

      // Render clip-level vignette if applicable
      if (clip.color && clip.color.vignette) {
        renderVignette(ctx, width, height, clip.color.vignette);
      }
    });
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
