/**
 * MDY All-in-One Media Studio - Media Tools Module
 * 
 * Provides:
 * 1. GIF Tools (Maker, Compressor, Resizer, Cropper, Speed, Frame Extractor, GIF to MP4, MP4 to GIF)
 * 2. Thumbnail Tools (Video Thumbnail Generator, Canvas Editor with text, badges, presets: YouTube, TikTok, IG, Twitter, FB)
 * 3. Unified Media Inspector (probe video/audio/image codecs, bitrate, dimensions, color space, duration)
 * 4. Media Prep (Aspect Ratio Calculator, Batch Media Renamer, Media Contact Sheet Generator)
 * 5. Cross-Media Conversion Matrix
 */

(function (window) {
  'use strict';

  const MDY_MEDIA_TOOLS = {
    currentTool: 'gif-maker',
    canvasEditor: {
      canvas: null,
      ctx: null,
      image: null,
      preset: { width: 1280, height: 720, name: 'YouTube Thumbnail' },
      headline: 'BEST STREAM MOMENTS',
      textColor: '#ffffff',
      textSize: 48,
      textStroke: '#000000',
      badge: '4K ULTRA',
      badgeColor: '#ec4899',
      gradient: 'dark-bottom'
    },
    aspectCalc: {
      width: 1920,
      height: 1080,
      ratio: '16:9'
    },

    init() {
      this.initCanvasEditor();
      this.initAspectRatioCalc();
      this.initBatchRenamer();
    },

    // -------------------------------------------------------------
    // GIF TOOLS
    // -------------------------------------------------------------
    async processGifAction(action) {
      const fileInput = document.getElementById('gifFileInput');
      if (!fileInput || !fileInput.files.length) {
        window.MDY_STUDIO.showToast('Please select a file first.', 'error');
        return;
      }
      const file = fileInput.files[0];
      const statusEl = document.getElementById('gifToolStatus');
      if (statusEl) statusEl.innerHTML = `<span class="studio-spinner"></span> Uploading & processing ${action}...`;

      try {
        const uploadRes = await window.MDY_STUDIO.uploadFile(file);
        let jobAction = 'video_to_gif';
        let params = {};

        if (action === 'compress') {
          jobAction = 'video_compress';
          params = { preset: 'high', crf: 28, scale: '640:-1' };
        } else if (action === 'to_mp4') {
          jobAction = 'video_convert';
          params = { format: 'mp4', vcodec: 'libx264', acodec: 'aac' };
        } else if (action === 'speed') {
          const speed = parseFloat(document.getElementById('gifSpeedSelect')?.value || '1.5');
          jobAction = 'video_speed';
          params = { speed };
        } else if (action === 'resize') {
          const scale = document.getElementById('gifResizeSelect')?.value || '480:-1';
          jobAction = 'video_crop'; // Or scale filter
          params = { scale };
        }

        const jobRes = await window.MDY_STUDIO.processJob({
          fileId: uploadRes.file.id,
          action: jobAction,
          params
        });

        if (statusEl) statusEl.innerHTML = `<span class="studio-spinner"></span> Generating output...`;

        await window.MDY_STUDIO.pollJob(jobRes.job.id, (job) => {
          if (statusEl) statusEl.innerText = `Processing: ${job.progress || 0}%`;
          if (job.status === 'completed') {
            if (statusEl) {
              statusEl.innerHTML = `
                <div class="studio-alert studio-alert-success">
                  <strong>Success!</strong> Your processed media is ready.
                  <div class="mt-2 flex gap-2">
                    <a href="${job.downloadUrl}" class="action-btn action-btn-primary" download>Download File</a>
                    <button class="action-btn action-btn-secondary" onclick="window.MDY_STUDIO.switchCategory('workspace')">View in Workspace</button>
                  </div>
                </div>
              `;
            }
          }
        });
      } catch (err) {
        if (statusEl) statusEl.innerHTML = `<div class="studio-alert studio-alert-danger">${err.message}</div>`;
      }
    },

    // Extract frames from GIF / Video locally
    async extractFramesLocally() {
      const fileInput = document.getElementById('gifFileInput');
      if (!fileInput || !fileInput.files.length) {
        window.MDY_STUDIO.showToast('Please select a video or GIF file.', 'error');
        return;
      }
      const file = fileInput.files[0];
      const previewArea = document.getElementById('gifFramesOutput');
      if (!previewArea) return;
      previewArea.innerHTML = `<div class="p-4 text-center"><span class="studio-spinner"></span> Extracting frames into memory...</div>`;

      const video = document.createElement('video');
      video.muted = true;
      video.crossOrigin = 'anonymous';
      const url = URL.createObjectURL(file);
      video.src = url;

      await new Promise(resolve => {
        video.onloadedmetadata = resolve;
        video.onerror = resolve;
      });

      const duration = video.duration || 5;
      const frameCount = 12;
      const interval = duration / frameCount;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 360;
      const ctx = canvas.getContext('2d');

      previewArea.innerHTML = `<div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2" id="framesGrid"></div>`;
      const grid = document.getElementById('framesGrid');

      for (let i = 0; i < frameCount; i++) {
        const time = i * interval;
        video.currentTime = time;
        await new Promise(r => { video.onseeked = r; });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frameData = canvas.toDataURL('image/jpeg', 0.85);

        const card = document.createElement('div');
        card.className = 'studio-card p-2 text-center text-xs';
        card.innerHTML = `
          <img src="${frameData}" class="rounded w-full aspect-video object-cover mb-1 border border-white/10" />
          <div class="text-white/60">${time.toFixed(1)}s</div>
          <a href="${frameData}" download="frame_${i + 1}.jpg" class="text-sky-400 hover:underline mt-1 inline-block">Download</a>
        `;
        grid.appendChild(card);
      }
      URL.revokeObjectURL(url);
    },

    // -------------------------------------------------------------
    // THUMBNAIL CANVAS EDITOR
    // -------------------------------------------------------------
    initCanvasEditor() {
      const canvas = document.getElementById('thumbnailCanvas');
      if (!canvas) return;
      this.canvasEditor.canvas = canvas;
      this.canvasEditor.ctx = canvas.getContext('2d');
      this.setCanvasPreset(1280, 720, 'YouTube Thumbnail');
    },

    setCanvasPreset(w, h, name) {
      this.canvasEditor.preset = { width: w, height: h, name };
      const el = document.getElementById('thumbnailPresetLabel');
      if (el) el.innerText = `${name} (${w}×${h})`;
      if (this.canvasEditor.canvas) {
        this.canvasEditor.canvas.width = w;
        this.canvasEditor.canvas.height = h;
        this.renderCanvas();
      }
    },

    handleThumbnailImageUpload(e) {
      const file = e.target.files[0];
      if (!file) return;
      const img = new Image();
      img.onload = () => {
        this.canvasEditor.image = img;
        this.renderCanvas();
      };
      img.src = URL.createObjectURL(file);
    },

    updateCanvasParam(key, val) {
      this.canvasEditor[key] = val;
      this.renderCanvas();
    },

    renderCanvas() {
      const { canvas, ctx, image, preset, headline, textColor, textSize, textStroke, badge, badgeColor, gradient } = this.canvasEditor;
      if (!canvas || !ctx) return;

      const w = canvas.width;
      const h = canvas.height;

      // 1. Draw Background
      if (image) {
        // Cover fit
        const scale = Math.max(w / image.width, h / image.height);
        const sw = image.width * scale;
        const sh = image.height * scale;
        const sx = (w - sw) / 2;
        const sy = (h - sh) / 2;
        ctx.drawImage(image, sx, sy, sw, sh);
      } else {
        const bgGrad = ctx.createLinearGradient(0, 0, w, h);
        bgGrad.addColorStop(0, '#0f172a');
        bgGrad.addColorStop(1, '#1e1b4b');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);
      }

      // 2. Gradient Overlay for readability
      if (gradient === 'dark-bottom') {
        const darkGrad = ctx.createLinearGradient(0, h * 0.4, 0, h);
        darkGrad.addColorStop(0, 'rgba(0,0,0,0)');
        darkGrad.addColorStop(1, 'rgba(0,0,0,0.85)');
        ctx.fillStyle = darkGrad;
        ctx.fillRect(0, 0, w, h);
      } else if (gradient === 'vignette') {
        const radGrad = ctx.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, w * 0.7);
        radGrad.addColorStop(0, 'rgba(0,0,0,0)');
        radGrad.addColorStop(1, 'rgba(0,0,0,0.7)');
        ctx.fillStyle = radGrad;
        ctx.fillRect(0, 0, w, h);
      }

      // 3. Render Badge (Top Left)
      if (badge && badge.trim()) {
        ctx.font = `bold ${Math.round(h * 0.045)}px 'Inter', sans-serif`;
        const textMetrics = ctx.measureText(badge);
        const padX = h * 0.03;
        const padY = h * 0.015;
        const badgeW = textMetrics.width + padX * 2;
        const badgeH = h * 0.07;
        const bx = w * 0.05;
        const by = h * 0.06;

        ctx.fillStyle = badgeColor || '#ec4899';
        this.roundRect(ctx, bx, by, badgeW, badgeH, 8);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge, bx + padX, by + badgeH / 2);
      }

      // 4. Render Headline Text (Bottom Left)
      if (headline && headline.trim()) {
        const computedSize = Math.round((h * (textSize || 48)) / 500);
        ctx.font = `900 ${computedSize}px 'Inter', system-ui, sans-serif`;
        ctx.textBaseline = 'bottom';
        const tx = w * 0.05;
        const ty = h * 0.92;

        if (textStroke) {
          ctx.lineWidth = Math.max(4, Math.round(computedSize * 0.12));
          ctx.strokeStyle = textStroke;
          ctx.strokeText(headline, tx, ty);
        }

        ctx.fillStyle = textColor || '#ffffff';
        ctx.fillText(headline, tx, ty);
      }
    },

    roundRect(ctx, x, y, width, height, radius) {
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.lineTo(x + width - radius, y);
      ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
      ctx.lineTo(x + width, y + height - radius);
      ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
      ctx.lineTo(x + radius, y + height);
      ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
      ctx.lineTo(x, y + radius);
      ctx.quadraticCurveTo(x, y, x + radius, y);
      ctx.closePath();
    },

    downloadThumbnail() {
      if (!this.canvasEditor.canvas) return;
      const link = document.createElement('a');
      link.download = `thumbnail_${this.canvasEditor.preset.name.toLowerCase().replace(/\s+/g, '_')}.png`;
      link.href = this.canvasEditor.canvas.toDataURL('image/png');
      link.click();
    },

    // -------------------------------------------------------------
    // MEDIA INSPECTOR
    // -------------------------------------------------------------
    async inspectMediaFile(input) {
      const file = input.files[0];
      if (!file) return;
      const resContainer = document.getElementById('inspectorResults');
      if (!resContainer) return;
      resContainer.innerHTML = `<span class="studio-spinner"></span> Analyzing container & metadata...`;

      try {
        // Upload to backend probe
        const uploadRes = await window.MDY_STUDIO.uploadFile(file);
        const meta = uploadRes.file.metadata || {};

        let html = `
          <div class="studio-card p-4 space-y-3">
            <div class="flex items-center justify-between border-b border-white/10 pb-2">
              <h4 class="font-bold text-white text-base">${file.name}</h4>
              <span class="studio-tag studio-tag-blue">${uploadRes.file.type.toUpperCase()}</span>
            </div>
            <div class="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
              <div>
                <span class="text-white/40 block text-xs">File Size</span>
                <span class="text-white font-medium">${(file.size / (1024 * 1024)).toFixed(2)} MB</span>
              </div>
              <div>
                <span class="text-white/40 block text-xs">MIME Type</span>
                <span class="text-white font-medium">${uploadRes.file.mime}</span>
              </div>
              <div>
                <span class="text-white/40 block text-xs">Duration</span>
                <span class="text-white font-medium">${meta.duration ? meta.duration.toFixed(2) + 's' : 'N/A'}</span>
              </div>
              <div>
                <span class="text-white/40 block text-xs">Dimensions</span>
                <span class="text-white font-medium">${meta.width ? `${meta.width} × ${meta.height}` : 'N/A'}</span>
              </div>
              <div>
                <span class="text-white/40 block text-xs">Video Codec</span>
                <span class="text-white font-medium">${meta.vcodec || 'N/A'}</span>
              </div>
              <div>
                <span class="text-white/40 block text-xs">Audio Codec</span>
                <span class="text-white font-medium">${meta.acodec || 'N/A'}</span>
              </div>
              <div>
                <span class="text-white/40 block text-xs">Bitrate</span>
                <span class="text-white font-medium">${meta.bitrate ? Math.round(meta.bitrate / 1000) + ' kbps' : 'N/A'}</span>
              </div>
              <div>
                <span class="text-white/40 block text-xs">FPS / Framerate</span>
                <span class="text-white font-medium">${meta.fps || 'N/A'}</span>
              </div>
            </div>
            <div class="pt-3 border-t border-white/10 flex gap-2">
              <button class="action-btn action-btn-secondary text-xs" onclick="window.MDY_STUDIO.sendToStudio('${uploadRes.file.id}', 'video')">Open in Video Studio</button>
              <button class="action-btn action-btn-secondary text-xs" onclick="window.MDY_STUDIO.sendToStudio('${uploadRes.file.id}', 'audio')">Open in Audio Studio</button>
            </div>
          </div>
        `;
        resContainer.innerHTML = html;
      } catch (err) {
        resContainer.innerHTML = `<div class="studio-alert studio-alert-danger">${err.message}</div>`;
      }
    },

    // -------------------------------------------------------------
    // ASPECT RATIO CALCULATOR
    // -------------------------------------------------------------
    initAspectRatioCalc() {
      this.calculateAspect('w');
    },

    setAspectPreset(ratioStr) {
      this.aspectCalc.ratio = ratioStr;
      const [rw, rh] = ratioStr.split(':').map(Number);
      if (rw && rh) {
        const curW = parseInt(document.getElementById('aspectWidth')?.value || '1920', 10);
        const newH = Math.round((curW * rh) / rw);
        if (document.getElementById('aspectHeight')) document.getElementById('aspectHeight').value = newH;
        this.updateAspectDisplay();
      }
    },

    calculateAspect(changedField) {
      const wEl = document.getElementById('aspectWidth');
      const hEl = document.getElementById('aspectHeight');
      if (!wEl || !hEl) return;

      const w = parseInt(wEl.value || '1920', 10);
      const h = parseInt(hEl.value || '1080', 10);

      if (changedField === 'w' && this.aspectCalc.ratio) {
        const [rw, rh] = this.aspectCalc.ratio.split(':').map(Number);
        if (rw && rh) hEl.value = Math.round((w * rh) / rw);
      } else if (changedField === 'h' && this.aspectCalc.ratio) {
        const [rw, rh] = this.aspectCalc.ratio.split(':').map(Number);
        if (rw && rh) wEl.value = Math.round((h * rw) / rh);
      }
      this.updateAspectDisplay();
    },

    scaleDimension(factor) {
      const wEl = document.getElementById('aspectWidth');
      const hEl = document.getElementById('aspectHeight');
      if (!wEl || !hEl) return;
      wEl.value = Math.round(parseInt(wEl.value, 10) * factor);
      hEl.value = Math.round(parseInt(hEl.value, 10) * factor);
      this.updateAspectDisplay();
    },

    updateAspectDisplay() {
      const w = parseInt(document.getElementById('aspectWidth')?.value || '1920', 10);
      const h = parseInt(document.getElementById('aspectHeight')?.value || '1080', 10);
      const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
      const divisor = gcd(w, h);
      const calcRatio = `${w / divisor}:${h / divisor}`;

      const el = document.getElementById('aspectCalculatedDisplay');
      if (el) {
        el.innerText = `${w} × ${h} (${calcRatio}) — Total Pixels: ${(w * h).toLocaleString()}`;
      }
    },

    // -------------------------------------------------------------
    // BATCH MEDIA RENAMER
    // -------------------------------------------------------------
    selectedRenamerFiles: [],

    initBatchRenamer() {
      const input = document.getElementById('renamerFilesInput');
      if (!input) return;
      input.addEventListener('change', (e) => {
        this.selectedRenamerFiles = Array.from(e.target.files);
        this.renderRenamerPreview();
      });
    },

    renderRenamerPreview() {
      const previewList = document.getElementById('renamerPreviewList');
      if (!previewList) return;

      if (!this.selectedRenamerFiles.length) {
        previewList.innerHTML = `<p class="text-white/40 text-center py-4">No files selected</p>`;
        return;
      }

      const pattern = document.getElementById('renamerPattern')?.value || '{name}_{index}';
      const prefix = document.getElementById('renamerPrefix')?.value || '';
      const suffix = document.getElementById('renamerSuffix')?.value || '';
      const caseMode = document.getElementById('renamerCaseMode')?.value || 'original';
      const today = new Date().toISOString().split('T')[0];

      let html = `<div class="space-y-2">`;
      this.selectedRenamerFiles.forEach((file, idx) => {
        const parts = file.name.split('.');
        const ext = parts.length > 1 ? parts.pop() : '';
        let baseName = parts.join('.');

        let newName = pattern
          .replace('{name}', baseName)
          .replace('{index}', String(idx + 1).padStart(2, '0'))
          .replace('{date}', today);

        newName = `${prefix}${newName}${suffix}`;

        if (caseMode === 'lowercase') newName = newName.toLowerCase();
        else if (caseMode === 'uppercase') newName = newName.toUpperCase();
        else if (caseMode === 'kebab') newName = newName.replace(/[\s_]+/g, '-').toLowerCase();
        else if (caseMode === 'snake') newName = newName.replace(/[\s-]+/g, '_').toLowerCase();

        const finalFilename = ext ? `${newName}.${ext}` : newName;

        html += `
          <div class="flex items-center justify-between p-2 rounded bg-white/5 border border-white/5 text-xs">
            <span class="text-white/60 truncate max-w-[200px]">${file.name}</span>
            <span class="text-sky-400 font-mono font-medium truncate max-w-[240px]">➔ ${finalFilename}</span>
          </div>
        `;
      });
      html += `</div>`;
      previewList.innerHTML = html;
    },

    // -------------------------------------------------------------
    // VIDEO CONTACT SHEET GENERATOR
    // -------------------------------------------------------------
    async generateContactSheet() {
      const fileInput = document.getElementById('contactSheetVideoInput');
      if (!fileInput || !fileInput.files.length) {
        window.MDY_STUDIO.showToast('Please select a video file first.', 'error');
        return;
      }
      const file = fileInput.files[0];
      const statusEl = document.getElementById('contactSheetStatus');
      const canvas = document.getElementById('contactSheetCanvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');

      if (statusEl) statusEl.innerHTML = `<span class="studio-spinner"></span> Extracting contact sheet frames...`;

      const video = document.createElement('video');
      video.muted = true;
      video.crossOrigin = 'anonymous';
      const url = URL.createObjectURL(file);
      video.src = url;

      await new Promise(r => { video.onloadedmetadata = r; });

      const cols = 4;
      const rows = 3;
      const totalFrames = cols * rows;
      const frameW = 320;
      const frameH = 180;
      const headerH = 60;

      canvas.width = cols * frameW;
      canvas.height = rows * frameH + headerH;

      // Draw Header
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px Inter, sans-serif';
      ctx.fillText(`MDY Contact Sheet: ${file.name}`, 20, 28);
      ctx.font = '12px Inter, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillText(`Duration: ${(video.duration || 0).toFixed(1)}s | Resolution: ${video.videoWidth}x${video.videoHeight} | Size: ${(file.size / (1024*1024)).toFixed(2)} MB`, 20, 48);

      const interval = (video.duration || 10) / totalFrames;

      for (let i = 0; i < totalFrames; i++) {
        const time = i * interval;
        video.currentTime = time;
        await new Promise(r => { video.onseeked = r; });

        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = col * frameW;
        const y = headerH + row * frameH;

        ctx.drawImage(video, x, y, frameW, frameH);

        // Timestamp overlay
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(x + 5, y + frameH - 25, 60, 20);
        ctx.fillStyle = '#ffffff';
        ctx.font = '11px monospace';
        ctx.fillText(`${time.toFixed(1)}s`, x + 10, y + frameH - 11);
      }

      URL.revokeObjectURL(url);
      if (statusEl) {
        statusEl.innerHTML = `
          <div class="studio-alert studio-alert-success">
            <strong>Contact Sheet Generated!</strong>
            <button class="action-btn action-btn-primary mt-2" onclick="MDY_MEDIA_TOOLS.downloadContactSheet()">Download Contact Sheet (PNG)</button>
          </div>
        `;
      }
    },

    downloadContactSheet() {
      const canvas = document.getElementById('contactSheetCanvas');
      if (!canvas) return;
      const link = document.createElement('a');
      link.download = `contact_sheet_${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    }
  };

  window.MDY_MEDIA_TOOLS = MDY_MEDIA_TOOLS;
})(window);
