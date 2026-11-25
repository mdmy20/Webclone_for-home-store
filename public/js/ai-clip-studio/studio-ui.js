'use strict';

/**
 * MDY.WEB.ID — AI Clip Studio (/ai-clip-studio)
 *
 * Full-featured short-form clipping & non-linear editing platform:
 *  - Dashboard (Upload MP4/MOV/WebM, Import URL, Projects, Version History, Render Queue)
 *  - Transcript & Auto Subtitle (BYOK Whisper/Gemini, SRT/VTT import/export, word highlight, silence detection)
 *  - Auto Hook (7 categories) & Auto Clip (validated highlight boundaries)
 *  - Professional Clip Editor Workspace (Preview Monitor, 9:16 Smart Reframe & Face/Subject Tracking,
 *    Multi-Track Timeline with drag/trim/split/zoom/snap/undo/redo/keyframes/lock/hide, Inspector, AI Assistant)
 *  - Server-side FFmpeg Async Render + Browser Canvas Fallback + .mdyclips Project Export
 */
window.MDY_AI_CLIP_STUDIO = (function () {
  const MAX_FILE_BYTES = 250 * 1024 * 1024;
  const ALLOWED_EXT_RE = /\.(mp4|mov|m4v|webm)$/i;

  let initialized = false;
  let activeTab = 'dashboard'; // 'dashboard' | 'transcript' | 'hooks-clips' | 'editor' | 'export'
  let project = null;
  let projectsList = [];
  let sourceFile = null;
  let sourceObjectUrl = '';
  let sourceVideoEl = null;
  let bgMusicFile = null;
  let bgMusicAudioEl = null;

  // Editor runtime state
  let isPlaying = false;
  let playheadSec = 0;
  let timelineZoom = 1.0;
  let snapEnabled = true;
  let selectedTrackClip = null; // { trackId, clipId }
  let undoStack = [];
  let redoStack = [];
  let pendingProposal = null;
  let autosaveTimer = null;
  let previewRafId = null;
  let lastFrameTs = 0;
  let renderJobs = [];
  let activeRenderPoll = null;
  let isBrowserExporting = false;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg, type = 'info') {
    if (window.MDY_STUDIO && typeof window.MDY_STUDIO.showToast === 'function') {
      window.MDY_STUDIO.showToast(msg, type);
    }
  }

  function fmtTime(sec) {
    const t = Math.max(0, Number(sec) || 0);
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    const ds = Math.floor((t - Math.floor(t)) * 10);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ds}`;
  }

  function fmtBytes(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
  }

  function icon(pathD, size = 15) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pathD}</svg>`;
  }

  const ICONS = {
    scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="2" y1="14" x2="6" y2="14"/><line x1="10" y1="8" x2="14" y2="8"/><line x1="18" y1="16" x2="22" y2="16"/>',
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>',
    play: '<polygon points="6 4 20 12 6 20 6 4"/>',
    pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
    wand: '<path d="M15 4V2"/><path d="M15 16v-2"/><path d="M8 9h2"/><path d="M20 9h2"/><path d="M17.8 11.8 19 13"/><path d="M15 9h.01"/><path d="M17.8 6.2 19 5"/><path d="m3 21 9-9"/><path d="M12.2 6.2 11 5"/>',
    subtitles: '<rect x="2" y="5" width="20" height="14" rx="2"/><line x1="6" y1="13" x2="14" y2="13"/><line x1="16" y1="13" x2="18" y2="13"/><line x1="6" y1="16" x2="11" y2="16"/><line x1="13" y1="16" x2="18" y2="16"/>',
    film: '<rect x="2" y="2" width="20" height="20" rx="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
    undo: '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
    redo: '<polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>',
    maximize: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
  };

  function getActiveClip() {
    if (!project) return null;
    if (project.activeClipId) {
      const found = (project.clips || []).find((c) => c.clipId === project.activeClipId);
      if (found) return found;
    }
    if ((project.clips || []).length > 0) {
      project.activeClipId = project.clips[0].clipId;
      return project.clips[0];
    }
    const dur = Math.max(5, project.sourceMedia?.duration || 15);
    return {
      clipId: 'clip_full',
      startTime: 0,
      endTime: Math.min(dur, 30),
      duration: Math.min(dur, 30),
      title: project.sourceMedia?.name || 'Active Sequence',
      transcript: project.transcript?.text || '',
      suggestedHook: '',
      rationale: 'Default clip span.',
      confidenceScore: 80,
    };
  }

  function pushUndoSnapshot() {
    if (!project) return;
    undoStack.push(JSON.stringify({ editor: project.editor, clips: project.clips, subtitleStyle: project.subtitleStyle }));
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
  }

  function undoEdit() {
    if (!undoStack.length || !project) return;
    redoStack.push(JSON.stringify({ editor: project.editor, clips: project.clips, subtitleStyle: project.subtitleStyle }));
    const prev = JSON.parse(undoStack.pop());
    project.editor = prev.editor;
    project.clips = prev.clips;
    project.subtitleStyle = prev.subtitleStyle;
    scheduleAutosave();
    render();
    toast('Undo applied', 'info');
  }

  function redoEdit() {
    if (!redoStack.length || !project) return;
    undoStack.push(JSON.stringify({ editor: project.editor, clips: project.clips, subtitleStyle: project.subtitleStyle }));
    const next = JSON.parse(redoStack.pop());
    project.editor = next.editor;
    project.clips = next.clips;
    project.subtitleStyle = next.subtitleStyle;
    scheduleAutosave();
    render();
    toast('Redo applied', 'info');
  }

  function scheduleAutosave() {
    if (!project || !window.MDY_CLIP_PROJECTS) return;
    const pill = document.getElementById('acsAutosavePill');
    if (pill) pill.textContent = 'Saving...';
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(async () => {
      try {
        project = await window.MDY_CLIP_PROJECTS.saveProject(project, { createSnapshot: false });
        projectsList = await window.MDY_CLIP_PROJECTS.listProjects();
        if (pill) pill.textContent = 'Autosaved';
      } catch (_) {
        if (pill) pill.textContent = 'Local';
      }
    }, 900);
  }

  function ensureHiddenVideoPool() {
    let el = document.getElementById('acsHiddenSourceVideo');
    if (!el) {
      el = document.createElement('video');
      el.id = 'acsHiddenSourceVideo';
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', 'true');
      el.playsInline = true;
      el.preload = 'auto';
      el.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0.001;pointer-events:none;';
      document.body.appendChild(el);
    }
    return el;
  }

  function rebuildTimelineTracksFromClip() {
    if (!project) return;
    const clip = getActiveClip();
    const dur = Math.max(2, clip.endTime - clip.startTime);
    const tracks = project.editor.tracks;

    const vTrack = tracks.find((t) => t.id === 'trk_video');
    if (vTrack) {
      vTrack.clips = [{
        id: 'tl_v1',
        name: clip.title || 'Main Video',
        start: 0,
        duration: dur,
        sourceIn: clip.startTime,
        sourceOut: clip.endTime,
        posX: 0,
        posY: 0,
        scale: project.editor.zoomFactor || 1.0,
        rotation: 0,
        opacity: 1,
        speed: 1,
        volume: project.editor.audioVolume ?? 1,
        animation: 'none',
        keyframes: [],
      }];
    }

    const aTrack = tracks.find((t) => t.id === 'trk_audio');
    if (aTrack) {
      aTrack.clips = [{
        id: 'tl_a1',
        name: bgMusicFile ? `BGM: ${bgMusicFile.name}` : 'Original Audio',
        start: 0,
        duration: dur,
        volume: project.editor.audioVolume ?? 1,
        speed: 1,
        opacity: 1,
        scale: 1,
        rotation: 0,
        posX: 0,
        posY: 0,
        animation: 'none',
        keyframes: [],
      }];
    }

    const sTrack = tracks.find((t) => t.id === 'trk_sub');
    if (sTrack) {
      const relSegs = (project.transcript?.segments || [])
        .filter((s) => s.end > clip.startTime && s.start < clip.endTime)
        .map((s, idx) => ({
          id: `tl_s_${idx + 1}`,
          name: s.text.slice(0, 26),
          text: s.text,
          start: Math.max(0, Number((s.start - clip.startTime).toFixed(2))),
          duration: Math.max(0.4, Number((Math.min(clip.endTime, s.end) - Math.max(clip.startTime, s.start)).toFixed(2))),
          opacity: 1,
          scale: 1,
          rotation: 0,
          posX: 0,
          posY: 0,
          speed: 1,
          volume: 1,
          animation: 'pop',
          keyframes: [],
        }));
      sTrack.clips = relSegs;
    }

    const oTrack = tracks.find((t) => t.id === 'trk_overlay');
    if (oTrack && oTrack.clips.length === 0 && clip.suggestedHook) {
      oTrack.clips = [{
        id: 'tl_hook_1',
        name: `Hook: ${clip.suggestedHook.slice(0, 24)}`,
        text: clip.suggestedHook,
        start: 0,
        duration: Math.min(3.5, dur),
        posX: 0,
        posY: -28,
        scale: 1,
        rotation: 0,
        opacity: 1,
        speed: 1,
        volume: 1,
        animation: 'slideUp',
        keyframes: [],
      }];
    }

    if (!selectedTrackClip && vTrack?.clips?.[0]) {
      selectedTrackClip = { trackId: 'trk_video', clipId: vTrack.clips[0].id };
    }
  }

  function validateBrowserCapabilities() {
    return {
      mediaRecorder: typeof window.MediaRecorder !== 'undefined',
      webCrypto: Boolean(window.crypto && window.crypto.subtle),
      audioContext: Boolean(window.AudioContext || window.webkitAudioContext),
      faceDetector: typeof window.FaceDetector === 'function',
    };
  }

  async function loadLocalVideoFile(file, sourceUrl = '') {
    if (!file) return;
    if (!ALLOWED_EXT_RE.test(file.name || '') && !(file.type || '').startsWith('video/')) {
      toast('Unsupported video format. Please use MP4, MOV, or WebM.', 'error');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      toast(`Video exceeds 250 MB limit (${fmtBytes(file.size)}).`, 'error');
      return;
    }

    if (sourceObjectUrl) {
      try { URL.revokeObjectURL(sourceObjectUrl); } catch (_) {}
    }
    sourceFile = file;
    sourceObjectUrl = URL.createObjectURL(file);
    sourceVideoEl = ensureHiddenVideoPool();
    sourceVideoEl.src = sourceObjectUrl;
    sourceVideoEl.muted = false;
    try { sourceVideoEl.load(); } catch (_) {}

    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
      const timer = setTimeout(finish, 4000);
      sourceVideoEl.onloadedmetadata = () => {
        try { sourceVideoEl.currentTime = 0.05; } catch (_) {}
        finish();
      };
      sourceVideoEl.onerror = finish;
    });

    const dur = Number.isFinite(sourceVideoEl.duration) && sourceVideoEl.duration > 0 ? sourceVideoEl.duration : 15;
    if (!project) {
      project = window.MDY_CLIP_PROJECTS.createEmptyProject(file.name.replace(/\.[^.]+$/, ''));
    }
    project.sourceMedia = {
      name: file.name,
      size: file.size,
      type: file.type || 'video/mp4',
      duration: Number(dur.toFixed(2)),
      width: sourceVideoEl.videoWidth || 1280,
      height: sourceVideoEl.videoHeight || 720,
      sourceUrl: sourceUrl || '',
    };
    if (project.name === 'Untitled Clip Project') {
      project.name = file.name.replace(/\.[^.]+$/, '');
    }

    // Create default initial clip window if none yet
    if (!project.clips || project.clips.length === 0) {
      project.clips = [{
        clipId: window.MDY_CLIP_PROJECTS.uid('clip'),
        startTime: 0,
        endTime: Number(Math.min(dur, 30).toFixed(2)),
        duration: Number(Math.min(dur, 30).toFixed(2)),
        transcript: project.transcript?.text || '',
        suggestedHook: '',
        title: `${project.name} — Opening Clip`,
        description: 'Initial clip range ready for AI analysis or manual editing.',
        rationale: 'Default bounded sequence.',
        confidenceScore: 80,
      }];
      project.activeClipId = project.clips[0].clipId;
    }

    rebuildTimelineTracksFromClip();
    playheadSec = 0;
    scheduleAutosave();
    toast(`Loaded "${file.name}" (${fmtTime(dur)}, ${project.sourceMedia.width}x${project.sourceMedia.height})`, 'success');
    render();
    drawPreviewFrame();
  }

  async function importFromVideoUrl(rawUrl) {
    const clean = String(rawUrl || '').trim();
    if (!clean) {
      toast('Paste a supported video URL first.', 'warn');
      return;
    }
    const statusEl = document.getElementById('acsUrlImportStatus');
    if (statusEl) statusEl.textContent = 'Analyzing video URL via MDY extractor...';

    try {
      let mediaStreamUrl = '';
      let title = 'Imported_Video';
      // 1. Try existing /api/v1/analyze endpoint first
      const res = await fetch('/api/v1/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data) {
        title = data.title || title;
        if (data.downloads?.hd) mediaStreamUrl = data.downloads.hd;
        else if (data.downloads?.sd) mediaStreamUrl = data.downloads.sd;
        else if (Array.isArray(data.items) && data.items[0]?.url) mediaStreamUrl = data.items[0].url;
      }

      // 2. Fallback to existing Fetch Media endpoint
      if (!mediaStreamUrl) {
        const res2 = await fetch('/api/v1/fetch/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: clean }),
        });
        const d2 = await res2.json().catch(() => ({}));
        if (res2.ok && Array.isArray(d2.media) && d2.media.length > 0) {
          const vid = d2.media.find((m) => m.type === 'video') || d2.media[0];
          title = d2.title || vid.title || title;
          mediaStreamUrl = vid.streamUrl || vid.downloadUrl || vid.url || '';
        }
      }

      if (!mediaStreamUrl) {
        throw new Error('Could not extract a direct playable video from that URL. Download it via Downloader/Fetch Media first, then upload the MP4 here.');
      }

      if (statusEl) statusEl.textContent = 'Fetching video stream into AI Clip Studio...';
      const blobResp = await fetch(mediaStreamUrl);
      if (!blobResp.ok) throw new Error(`Video stream returned HTTP ${blobResp.status}`);
      const blob = await blobResp.blob();
      const safeName = `${title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'imported'}.mp4`;
      const file = new File([blob], safeName, { type: blob.type || 'video/mp4' });
      await loadLocalVideoFile(file, clean);
      if (statusEl) statusEl.textContent = `Imported "${safeName}" successfully.`;
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message;
      toast(err.message, 'error');
    }
  }

  /**
   * Face / Subject Focal Tracking:
   * Uses native Browser FaceDetector API when available, with a deterministic
   * Canvas skin-tone & luminance-saliency centroid tracker fallback so 9:16
   * smart reframing tracks the speaker in EVERY browser.
   */
  async function runSmartFaceTrack() {
    if (!sourceVideoEl || sourceVideoEl.readyState < 2 || !sourceVideoEl.videoWidth) {
      toast('Load a video first to run face & subject tracking.', 'warn');
      return;
    }
    try {
      let fx = 0.5;
      let fy = 0.42;
      let method = 'Canvas Subject Centroid';

      if (typeof window.FaceDetector === 'function') {
        try {
          const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 2 });
          const faces = await detector.detect(sourceVideoEl);
          if (faces && faces.length > 0) {
            const box = faces[0].boundingBox;
            fx = (box.x + box.width / 2) / sourceVideoEl.videoWidth;
            fy = (box.y + box.height / 2) / sourceVideoEl.videoHeight;
            method = 'Native FaceDetector API';
          }
        } catch (_) {}
      }

      if (method === 'Canvas Subject Centroid') {
        const tmp = document.createElement('canvas');
        tmp.width = 96;
        tmp.height = 54;
        const tctx = tmp.getContext('2d', { willReadFrequently: true });
        tctx.drawImage(sourceVideoEl, 0, 0, 96, 54);
        const data = tctx.getImageData(0, 0, 96, 54).data;
        let sumX = 0, sumY = 0, weightSum = 0;
        for (let y = 4; y < 50; y++) {
          for (let x = 8; x < 88; x++) {
            const idx = (y * 96 + x) * 4;
            const r = data[idx], g = data[idx + 1], b = data[idx + 2];
            // Skin-tone heuristic + center-weighted saliency
            const isSkin = r > 85 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 12;
            const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            const w = isSkin ? 4.0 : (luma > 0.25 && luma < 0.9 ? 0.4 : 0.05);
            sumX += (x / 96) * w;
            sumY += (y / 54) * w;
            weightSum += w;
          }
        }
        if (weightSum > 0) {
          fx = Math.max(0.15, Math.min(0.85, sumX / weightSum));
          fy = Math.max(0.15, Math.min(0.75, sumY / weightSum));
        }
      }

      pushUndoSnapshot();
      project.editor.cropFocusX = Number(fx.toFixed(2));
      project.editor.cropFocusY = Number(fy.toFixed(2));
      project.editor.autoReframe = true;
      project.editor.faceTracking = true;
      scheduleAutosave();
      drawPreviewFrame();
      render();
      toast(`Smart Reframe locked on subject (${Math.round(fx * 100)}%, ${Math.round(fy * 100)}%) via ${method}`, 'success');
    } catch (err) {
      toast(`Tracking failed: ${err.message}`, 'warn');
    }
  }

  function getCanvasDimsForAspect(aspect) {
    if (aspect === '1:1') return { w: 720, h: 720 };
    if (aspect === '16:9') return { w: 960, h: 540 };
    return { w: 540, h: 960 }; // 9:16 crisp preview canvas
  }

  function drawPreviewFrame() {
    const canvas = document.getElementById('acsPreviewCanvas');
    if (!canvas || !project) return;
    const ed = project.editor;
    const { w, h } = getCanvasDimsForAspect(ed.aspectRatio || '9:16');
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#14151A';
    ctx.fillRect(0, 0, w, h);

    const clip = getActiveClip();
    const absTime = (clip?.startTime || 0) + playheadSec;
    const vTrack = ed.tracks.find((t) => t.id === 'trk_video');
    const vClip = vTrack?.clips?.[0];

    // 1. Video frame with Smart 9:16 Reframe + Zoom + Color + Transform
    if (vTrack?.visible !== false && sourceVideoEl && sourceVideoEl.readyState >= 2 && sourceVideoEl.videoWidth > 0) {
      ctx.save();
      const bright = 100 + Math.round((ed.color?.brightness || 0) * 100);
      const contrast = Math.round((ed.color?.contrast ?? 1) * 100);
      const sat = Math.round((ed.color?.saturation ?? 1) * 100);
      ctx.filter = `brightness(${bright}%) contrast(${contrast}%) saturate(${sat}%)`;
      ctx.globalAlpha = vClip ? (vClip.opacity ?? 1) : 1;

      const srcW = sourceVideoEl.videoWidth;
      const srcH = sourceVideoEl.videoHeight;
      const targetAspect = w / h;
      const srcAspect = srcW / srcH;

      let cropW = srcW, cropH = srcH;
      if (ed.autoReframe) {
        if (srcAspect > targetAspect) {
          cropH = srcH;
          cropW = srcH * targetAspect;
        } else {
          cropW = srcW;
          cropH = srcW / targetAspect;
        }
      }
      const zoom = Math.max(1.0, (ed.zoomFactor || 1.0) * (vClip?.scale || 1.0));
      const dynZoom = ed.autoZoom ? zoom * (1 + 0.04 * Math.sin(playheadSec * 2.2)) : zoom;
      const zCropW = cropW / dynZoom;
      const zCropH = cropH / dynZoom;
      const fx = Math.max(0, Math.min(1, ed.cropFocusX ?? 0.5));
      const fy = Math.max(0, Math.min(1, ed.cropFocusY ?? 0.45));
      const sx = Math.max(0, Math.min(srcW - zCropW, (srcW - zCropW) * fx));
      const sy = Math.max(0, Math.min(srcH - zCropH, (srcH - zCropH) * fy));

      ctx.translate(w / 2 + ((vClip?.posX || 0) * w / 100), h / 2 + ((vClip?.posY || 0) * h / 100));
      if (vClip?.rotation) ctx.rotate((vClip.rotation * Math.PI) / 180);
      ctx.drawImage(sourceVideoEl, sx, sy, zCropW, zCropH, -w / 2, -h / 2, w, h);
      ctx.restore();
    } else {
      ctx.fillStyle = '#9C9CA8';
      ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sourceFile ? 'Loading video frame...' : 'Upload or import a video in Dashboard', w / 2, h / 2);
    }

    // 2. Intro / Outro Cards
    const clipDur = Math.max(1, (clip?.endTime || 10) - (clip?.startTime || 0));
    if (ed.introEnabled && ed.introText && playheadSec < 1.8) {
      drawBannerOverlay(ctx, w, h, ed.introText, 0.24, '#C7B9E5');
    }
    if (ed.outroEnabled && ed.outroText && playheadSec > clipDur - 2.0) {
      drawBannerOverlay(ctx, w, h, ed.outroText, 0.5, '#C5D2BC');
    }

    // 3. Hook / Text Overlay Track
    const oTrack = ed.tracks.find((t) => t.id === 'trk_overlay');
    if (oTrack?.visible !== false) {
      for (const oc of (oTrack?.clips || [])) {
        if (playheadSec >= oc.start && playheadSec <= oc.start + oc.duration && oc.text) {
          drawBannerOverlay(ctx, w, h, oc.text, 0.16 + ((oc.posY || 0) / 200), '#F7F5F0');
        }
      }
    }

    // 4. Synchronized Active Subtitles
    const sTrack = ed.tracks.find((t) => t.id === 'trk_sub');
    if (sTrack?.visible !== false && window.MDY_CLIP_SUBTITLES && (project.transcript?.segments || []).length > 0) {
      window.MDY_CLIP_SUBTITLES.drawSubtitleOnCanvas(
        ctx,
        w,
        h,
        project.transcript.segments,
        absTime,
        project.subtitleStyle
      );
    }

    // 5. Safe Area Guides (TikTok / Reels / Shorts UI overlay margins)
    if (ed.safeZones) {
      ctx.save();
      ctx.strokeStyle = 'rgba(247, 245, 240, 0.35)';
      ctx.setLineDash([6, 5]);
      ctx.lineWidth = 1.5;
      if (ed.aspectRatio === '9:16') {
        // Top notch/header 10%, bottom caption/CTA 20%, right action bar 14%
        ctx.strokeRect(w * 0.06, h * 0.11, w * 0.80, h * 0.67);
      } else {
        ctx.strokeRect(w * 0.08, h * 0.08, w * 0.84, h * 0.84);
      }
      ctx.restore();
    }

    const tcEl = document.getElementById('acsPreviewTimecode');
    if (tcEl) tcEl.textContent = `${fmtTime(playheadSec)} / ${fmtTime(clipDur)}`;
    const phEl = document.getElementById('acsPlayhead');
    if (phEl) phEl.style.left = `${Math.round(playheadSec * 45 * timelineZoom)}px`;
  }

  function drawBannerOverlay(ctx, w, h, text, yRatio, bgHex) {
    ctx.save();
    const fontSize = Math.max(16, Math.round(w * 0.052));
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
    const maxW = w * 0.82;
    const words = String(text).split(/\s+/);
    const lines = [];
    let cur = '';
    for (const word of words) {
      const test = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(test).width > maxW && cur) {
        lines.push(cur);
        cur = word;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);

    const lh = fontSize * 1.3;
    const boxW = Math.min(maxW + 28, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 32);
    const boxH = lines.length * lh + 18;
    const bx = (w - boxW) / 2;
    const by = h * yRatio - boxH / 2;

    ctx.fillStyle = bgHex || '#F7F5F0';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx, by, boxW, boxH, 12) : ctx.rect(bx, by, boxW, boxH);
    ctx.fill();

    ctx.fillStyle = '#292B32';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      ctx.fillText(line, w / 2, by + 10 + lh * (idx + 0.5));
    });
    ctx.restore();
  }

  function startPreviewLoop() {
    if (previewRafId) cancelAnimationFrame(previewRafId);
    lastFrameTs = performance.now();
    const clip = getActiveClip();
    const clipDur = Math.max(1, (clip?.endTime || 10) - (clip?.startTime || 0));

    if (sourceVideoEl) {
      const targetAbs = (clip?.startTime || 0) + playheadSec;
      if (Math.abs((sourceVideoEl.currentTime || 0) - targetAbs) > 0.25) {
        try { sourceVideoEl.currentTime = targetAbs; } catch (_) {}
      }
      const vClip = project.editor.tracks.find((t) => t.id === 'trk_video')?.clips?.[0];
      sourceVideoEl.playbackRate = Math.max(0.5, Math.min(2, vClip?.speed || 1));
      sourceVideoEl.volume = Math.max(0, Math.min(1, project.editor.audioVolume ?? 1));
      sourceVideoEl.play().catch(() => {
        sourceVideoEl.muted = true;
        sourceVideoEl.play().catch(() => {});
      });
    }
    if (bgMusicAudioEl) {
      bgMusicAudioEl.volume = Math.max(0, Math.min(1, project.editor.bgMusicVolume ?? 0.25));
      bgMusicAudioEl.play().catch(() => {});
    }

    const tick = (now) => {
      if (!isPlaying) return;
      const dt = Math.min(0.1, (now - lastFrameTs) / 1000);
      lastFrameTs = now;
      const vClip = project.editor.tracks.find((t) => t.id === 'trk_video')?.clips?.[0];
      const spd = vClip?.speed || 1;
      playheadSec += dt * spd;

      // Silence removal jump-skip during playback
      if (project.editor.silenceRemoval && (project.editor.silenceIntervals || []).length > 0) {
        const absT = (clip?.startTime || 0) + playheadSec;
        const inSilence = project.editor.silenceIntervals.find((s) => absT >= s.start && absT < s.end - 0.08);
        if (inSilence) {
          playheadSec = Math.max(playheadSec, inSilence.end - (clip?.startTime || 0));
          if (sourceVideoEl) {
            try { sourceVideoEl.currentTime = inSilence.end; } catch (_) {}
          }
        }
      }

      if (playheadSec >= clipDur) {
        playheadSec = 0;
        pausePreview();
        drawPreviewFrame();
        return;
      }

      drawPreviewFrame();
      previewRafId = requestAnimationFrame(tick);
    };
    previewRafId = requestAnimationFrame(tick);
  }

  function pausePreview() {
    isPlaying = false;
    if (previewRafId) {
      cancelAnimationFrame(previewRafId);
      previewRafId = null;
    }
    if (sourceVideoEl && !sourceVideoEl.paused) {
      try { sourceVideoEl.pause(); } catch (_) {}
    }
    if (bgMusicAudioEl && !bgMusicAudioEl.paused) {
      try { bgMusicAudioEl.pause(); } catch (_) {}
    }
    const btn = document.getElementById('acsBtnPlayToggle');
    if (btn) btn.innerHTML = `${icon(ICONS.play, 14)}<span>Play</span>`;
  }

  function togglePreviewPlay() {
    if (isPlaying) {
      pausePreview();
    } else {
      isPlaying = true;
      const btn = document.getElementById('acsBtnPlayToggle');
      if (btn) btn.innerHTML = `${icon(ICONS.pause, 14)}<span>Pause</span>`;
      startPreviewLoop();
    }
  }

  function seekPlayhead(sec) {
    const clip = getActiveClip();
    const clipDur = Math.max(1, (clip?.endTime || 10) - (clip?.startTime || 0));
    playheadSec = Math.max(0, Math.min(clipDur, Number(sec) || 0));
    if (sourceVideoEl) {
      const targetAbs = (clip?.startTime || 0) + playheadSec;
      try { sourceVideoEl.currentTime = targetAbs; } catch (_) {}
      sourceVideoEl.addEventListener('seeked', () => drawPreviewFrame(), { once: true });
    }
    drawPreviewFrame();
  }

  function applyAssistantProposal(proposal) {
    if (!proposal || !Array.isArray(proposal.operations)) return;
    pushUndoSnapshot();
    const ed = project.editor;
    const vClip = ed.tracks.find((t) => t.id === 'trk_video')?.clips?.[0];
    const oTrack = ed.tracks.find((t) => t.id === 'trk_overlay');

    for (const op of proposal.operations) {
      if (op.action === 'setSilenceRemoval') ed.silenceRemoval = Boolean(op.value);
      else if (op.action === 'setAutoZoom') {
        ed.autoZoom = Boolean(op.value);
        if (op.zoomFactor) ed.zoomFactor = Math.max(1, Math.min(1.6, Number(op.zoomFactor)));
      } else if (op.action === 'setSpeed' && vClip) {
        vClip.speed = Math.max(0.5, Math.min(2, Number(op.value) || 1));
      } else if (op.action === 'setTransition') {
        ed.transition = String(op.value || 'fade');
      } else if (op.action === 'addHookOverlay' && oTrack) {
        oTrack.clips = [{
          id: window.MDY_CLIP_PROJECTS.uid('ovl'),
          name: `Hook: ${String(op.value).slice(0, 22)}`,
          text: String(op.value),
          start: 0,
          duration: 3.5,
          posX: 0,
          posY: -26,
          scale: 1,
          rotation: 0,
          opacity: 1,
          speed: 1,
          volume: 1,
          animation: 'slideUp',
          keyframes: [],
        }];
      } else if (op.action === 'setSubtitlePreset' && window.MDY_CLIP_SUBTITLES) {
        const preset = window.MDY_CLIP_SUBTITLES.SUBTITLE_PRESETS[op.value];
        if (preset) {
          project.subtitleStyle = { ...project.subtitleStyle, ...preset, preset: op.value, highlightActiveWord: true };
        }
      } else if (op.action === 'setAspectRatio') {
        ed.aspectRatio = ['9:16', '1:1', '16:9'].includes(op.value) ? op.value : '9:16';
        ed.autoReframe = true;
      } else if (op.action === 'setColor' && op.value && typeof op.value === 'object') {
        ed.color = { ...ed.color, ...op.value };
      } else if (op.action === 'setAudioVolume') {
        ed.audioVolume = Math.max(0, Math.min(2, Number(op.value) || 1));
      }
    }

    project.aiHistory = [{ at: Date.now(), summary: proposal.summary, source: proposal.source }, ...(project.aiHistory || [])].slice(0, 20);
    pendingProposal = null;
    scheduleAutosave();
    render();
    drawPreviewFrame();
    toast('Applied AI editing instructions (Undo anytime).', 'success');
  }

  async function startServerFfmpegExport() {
    if (!sourceFile) {
      toast('Upload or import a video first before exporting.', 'warn');
      return;
    }
    const clip = getActiveClip();
    const srt = window.MDY_CLIP_SUBTITLES
      ? window.MDY_CLIP_SUBTITLES.toSrt(project.transcript?.segments || [], clip.startTime, clip.endTime)
      : '';

    const opts = {
      title: clip.title || project.name,
      startTime: clip.startTime,
      endTime: clip.endTime,
      aspectRatio: project.editor.aspectRatio || '9:16',
      resolution: document.getElementById('acsExportRes')?.value || '1080p',
      cropFocusX: project.editor.cropFocusX ?? 0.5,
      cropFocusY: project.editor.cropFocusY ?? 0.45,
      zoomFactor: project.editor.zoomFactor || 1.0,
      color: project.editor.color,
      audioVolume: project.editor.audioVolume ?? 1.0,
      fadeIn: project.editor.fadeIn ?? 0.25,
      fadeOut: project.editor.fadeOut ?? 0.25,
      subtitlesSrt: document.getElementById('acsExportBurnSubs')?.checked ? srt : '',
    };

    const statusEl = document.getElementById('acsExportStatus');
    if (statusEl) statusEl.textContent = 'Uploading video & starting FFmpeg server job...';

    try {
      const encodedOpts = btoa(unescape(encodeURIComponent(JSON.stringify(opts))));
      const resp = await fetch('/api/v1/clips/render', {
        method: 'POST',
        headers: {
          'Content-Type': sourceFile.type || 'video/mp4',
          'X-Clip-Options': encodedOpts,
        },
        body: sourceFile,
      });
      if (resp.status === 404 || resp.status === 501) {
        if (statusEl) statusEl.textContent = 'Server FFmpeg worker unavailable on this host — switching to local browser export.';
        await runBrowserFallbackExport();
        return;
      }
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok) {
        throw new Error(data.error?.message || data.error || `Server render error (${resp.status})`);
      }
      renderJobs = [data.job, ...renderJobs.filter((j) => j.jobId !== data.job.jobId)];
      project.renderHistory = [data.job, ...(project.renderHistory || [])].slice(0, 15);
      scheduleAutosave();
      render();
      pollRenderJob(data.job.jobId);
      toast('FFmpeg render job queued!', 'success');
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message;
      toast(err.message, 'error');
    }
  }

  function pollRenderJob(jobId) {
    if (activeRenderPoll) clearInterval(activeRenderPoll);
    activeRenderPoll = setInterval(async () => {
      try {
        const res = await fetch(`/api/v1/clips/render/${encodeURIComponent(jobId)}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.job) return;
        renderJobs = [data.job, ...renderJobs.filter((j) => j.jobId !== jobId)];
        project.renderHistory = [data.job, ...(project.renderHistory || []).filter((j) => j.jobId !== jobId)].slice(0, 15);
        render();
        if (['READY', 'FAILED', 'CANCELLED'].includes(data.job.status)) {
          clearInterval(activeRenderPoll);
          activeRenderPoll = null;
          scheduleAutosave();
          if (data.job.status === 'READY') toast('MP4 clip rendered and ready to download!', 'success');
          else if (data.job.status === 'FAILED') toast(`Render failed: ${data.job.error}`, 'error');
        }
      } catch (_) {}
    }, 1000);
  }

  async function runBrowserFallbackExport() {
    if (isBrowserExporting || !sourceVideoEl || !sourceFile) return;
    if (typeof window.MediaRecorder === 'undefined') {
      toast('MediaRecorder is unavailable in this browser. Use Server FFmpeg export.', 'error');
      return;
    }
    isBrowserExporting = true;
    const statusEl = document.getElementById('acsExportStatus');
    const progBar = document.getElementById('acsExportProgBar');
    const clip = getActiveClip();
    const clipDur = Math.max(1, Math.min(60, (clip?.endTime || 10) - (clip?.startTime || 0)));

    try {
      const canvas = document.getElementById('acsPreviewCanvas') || document.createElement('canvas');
      const { w, h } = getCanvasDimsForAspect(project.editor.aspectRatio || '9:16');
      canvas.width = w;
      canvas.height = h;

      const mime = MediaRecorder.isTypeSupported('video/mp4;codecs=avc1.42E01E,mp4a.40.2')
        ? 'video/mp4;codecs=avc1.42E01E,mp4a.40.2'
        : MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : 'video/webm';

      const stream = canvas.captureStream(30);
      const chunks = [];
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_500_000 });
      recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

      const donePromise = new Promise((resolve) => { recorder.onstop = resolve; });
      recorder.start(250);

      playheadSec = 0;
      sourceVideoEl.currentTime = clip.startTime;
      sourceVideoEl.muted = true;
      await sourceVideoEl.play().catch(() => {});

      const started = performance.now();
      while (playheadSec < clipDur) {
        playheadSec = (performance.now() - started) / 1000;
        drawPreviewFrame();
        const pct = Math.min(99, Math.round((playheadSec / clipDur) * 100));
        if (progBar) progBar.style.width = `${pct}%`;
        if (statusEl) statusEl.textContent = `Rendering in browser... ${pct}%`;
        await new Promise((r) => setTimeout(r, 33));
      }

      sourceVideoEl.pause();
      recorder.stop();
      await donePromise;

      const blob = new Blob(chunks, { type: mime });
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(clip.title || 'mdy_clip').replace(/[^a-zA-Z0-9_-]+/g, '_')}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      if (progBar) progBar.style.width = '100%';
      if (statusEl) statusEl.textContent = `Exported ${ext.toUpperCase()} (${fmtBytes(blob.size)}) locally.`;
      toast('Browser clip export complete!', 'success');
    } catch (err) {
      toast(`Browser export failed: ${err.message}`, 'error');
    } finally {
      isBrowserExporting = false;
    }
  }

  function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ========================================================================
  // MAIN RENDERER
  // ========================================================================
  function render() {
    const root = document.getElementById('aiClipStudioRoot');
    if (!root || !project) return;

    const meta = window.MDY_AI_VAULT ? window.MDY_AI_VAULT.loadMeta() : { providers: {} };
    const activeProviders = Object.values(meta.providers || {}).filter((p) => p && p.hasKey);
    const caps = validateBrowserCapabilities();

    root.innerHTML = `
      <div class="wc-page-header">
        <div>
          <div class="wc-eyebrow">${icon(ICONS.scissors, 13)}<span>AI Clip Studio • Short-Form Creator Suite</span></div>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
            <h1 class="wc-page-title">AI Clip Studio</h1>
            <input type="text" id="acsProjectNameInput" class="wc-input" value="${esc(project.name)}" aria-label="Project Name" style="width:210px;padding:5px 10px;font-size:0.86rem;font-weight:600;" />
            <span class="wc-status-badge" id="acsAutosavePill">Autosaved</span>
          </div>
          <p class="wc-page-subtitle">Transform long-form videos into TikTok, Reels &amp; Shorts with BYOK AI hooks, verified highlight clips, word-level subtitles, smart 9:16 reframing, and FFmpeg export.</p>
        </div>
        <div class="wc-header-actions">
          <a href="/settings/ai" data-route="/settings/ai" class="wc-btn-watercolor">
            ${icon(ICONS.key, 15)}
            <span>AI Keys (${activeProviders.length})</span>
          </a>
          <button type="button" class="wc-btn-secondary" id="acsBtnManualSave" style="padding:8px 13px;font-size:0.83rem;">${icon(ICONS.save, 14)}<span>Save Snapshot</span></button>
          <button type="button" class="wc-btn-primary" id="acsBtnExportMdyClips" style="padding:8px 13px;font-size:0.83rem;">Export .mdyclips</button>
        </div>
      </div>

      <nav class="acs-tabs" role="tablist" aria-label="AI Clip Studio Sections">
        <button type="button" class="acs-tab-btn ${activeTab === 'dashboard' ? 'active' : ''}" data-acs-tab="dashboard">${icon(ICONS.upload, 14)}<span>1. Dashboard &amp; Media</span></button>
        <button type="button" class="acs-tab-btn ${activeTab === 'transcript' ? 'active' : ''}" data-acs-tab="transcript">${icon(ICONS.subtitles, 14)}<span>2. Transcript &amp; Subtitles</span></button>
        <button type="button" class="acs-tab-btn ${activeTab === 'hooks-clips' ? 'active' : ''}" data-acs-tab="hooks-clips">${icon(ICONS.wand, 14)}<span>3. Auto Hook &amp; Auto Clip</span></button>
        <button type="button" class="acs-tab-btn ${activeTab === 'editor' ? 'active' : ''}" data-acs-tab="editor">${icon(ICONS.film, 14)}<span>4. Clip Editor Workspace</span></button>
        <button type="button" class="acs-tab-btn ${activeTab === 'export' ? 'active' : ''}" data-acs-tab="export">${icon(ICONS.download, 14)}<span>5. Export &amp; Render</span></button>
      </nav>

      <div id="acsTabBody">
        ${activeTab === 'dashboard' ? renderDashboardTab(caps, activeProviders) : ''}
        ${activeTab === 'transcript' ? renderTranscriptTab() : ''}
        ${activeTab === 'hooks-clips' ? renderHooksClipsTab() : ''}
        ${activeTab === 'editor' ? renderEditorTab() : ''}
        ${activeTab === 'export' ? renderExportTab() : ''}
      </div>
    `;

    bindGlobalShellEvents();
    if (activeTab === 'dashboard') bindDashboardEvents();
    else if (activeTab === 'transcript') bindTranscriptEvents();
    else if (activeTab === 'hooks-clips') bindHooksClipsEvents();
    else if (activeTab === 'editor') {
      bindEditorEvents();
      drawPreviewFrame();
    } else if (activeTab === 'export') bindExportEvents();
  }

  function renderDashboardTab(caps, activeProviders) {
    return `
      <div class="wc-grid-2">
        <section class="wc-card">
          <h2 class="wc-card-title">${icon(ICONS.upload, 16)}<span>Upload Video or Import URL</span></h2>
          <div class="acs-dropzone" id="acsVideoDropzone">
            <div style="font-weight:700;font-size:0.95rem;margin-bottom:4px;">Drop MP4, MOV, or WebM Video Here</div>
            <div style="font-size:0.8rem;color:var(--wc-text-secondary);">Up to 250 MB • Validated locally before processing</div>
            <button type="button" class="wc-btn-primary" id="acsBtnPickVideo" style="margin-top:12px;padding:8px 16px;font-size:0.84rem;">Choose Video File</button>
            <input type="file" id="acsVideoFileInput" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm" class="hidden" />
          </div>

          <div style="margin-top:14px;">
            <label for="acsUrlImportInput" style="font-size:0.78rem;font-weight:600;color:var(--wc-text-secondary);display:block;margin-bottom:5px;">Or Import Supported Video URL (TikTok, YouTube, Instagram, Direct Stream)</label>
            <div style="display:flex;gap:8px;">
              <input type="url" id="acsUrlImportInput" class="wc-input" placeholder="https://..." value="${esc(project.sourceMedia?.sourceUrl || '')}" />
              <button type="button" class="wc-btn-secondary" id="acsBtnImportUrl" style="padding:8px 14px;white-space:nowrap;font-size:0.83rem;">Import URL</button>
            </div>
            <div id="acsUrlImportStatus" style="font-size:0.76rem;color:var(--wc-text-secondary);margin-top:5px;"></div>
          </div>

          ${project.sourceMedia?.name ? `
            <div style="margin-top:14px;padding:12px;border-radius:12px;background:var(--wc-surface-soft);border:1px solid var(--wc-border);font-size:0.82rem;">
              <div style="font-weight:700;">Active Source Media: ${esc(project.sourceMedia.name)}</div>
              <div style="color:var(--wc-text-secondary);margin-top:2px;">
                Duration: ${fmtTime(project.sourceMedia.duration)} • Resolution: ${project.sourceMedia.width}x${project.sourceMedia.height} • Size: ${fmtBytes(project.sourceMedia.size)}
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:9px;">
                <button type="button" class="wc-btn-primary acs-go-tab" data-go="transcript" style="padding:6px 12px;font-size:0.78rem;">Next: Transcribe</button>
                <button type="button" class="wc-btn-secondary acs-go-tab" data-go="hooks-clips" style="padding:6px 12px;font-size:0.78rem;">Auto Hook &amp; Clip</button>
                <button type="button" class="wc-btn-secondary acs-go-tab" data-go="editor" style="padding:6px 12px;font-size:0.78rem;">Open Clip Editor</button>
              </div>
            </div>
          ` : ''}

          <div style="margin-top:14px;display:flex;flex-wrap:wrap;gap:6px;">
            <span class="wc-status-badge ${activeProviders.length ? 'connected' : 'pending'}">BYOK AI: ${activeProviders.length ? `${activeProviders.length} Provider(s) Ready` : 'Configure in /settings/ai'}</span>
            <span class="wc-status-badge ${caps.mediaRecorder ? 'connected' : ''}">Browser Export: ${caps.mediaRecorder ? 'Ready' : 'Server Only'}</span>
            <span class="wc-status-badge ${caps.faceDetector ? 'connected' : ''}">Tracking: ${caps.faceDetector ? 'Native FaceDetector' : 'Canvas Subject Tracker'}</span>
          </div>
        </section>

        <section class="wc-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;">
            <h2 class="wc-card-title" style="margin-bottom:0;">${icon(ICONS.film, 16)}<span>Projects &amp; .mdyclips History</span></h2>
            <div style="display:flex;gap:6px;">
              <button type="button" class="wc-btn-secondary" id="acsBtnImportProject" style="padding:6px 10px;font-size:0.76rem;">Open .mdyclips</button>
              <input type="file" id="acsImportProjectInput" accept=".mdyclips,.json" class="hidden" />
              <button type="button" class="wc-btn-primary" id="acsBtnNewProject" style="padding:6px 11px;font-size:0.76rem;">+ New Project</button>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;max-height:240px;overflow-y:auto;">
            ${projectsList.length === 0 ? `
              <div style="padding:18px;text-align:center;color:var(--wc-text-secondary);font-size:0.82rem;">No saved projects yet. Your current project autosaves automatically.</div>
            ` : projectsList.map((p) => `
              <div class="ai-provider-row" style="padding:10px 12px;">
                <div style="min-width:0;flex:1;">
                  <div style="font-size:0.86rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                    ${esc(p.name)} ${p.id === project.id ? '<span class="wc-status-badge connected" style="margin-left:4px;">Active</span>' : ''}
                  </div>
                  <div style="font-size:0.73rem;color:var(--wc-text-secondary);">
                    ${(p.clips || []).length} clip(s) • ${(p.versions || []).length} snapshot(s) • Updated ${new Date(p.updatedAt || Date.now()).toLocaleString()}
                  </div>
                </div>
                <div style="display:flex;gap:5px;flex-shrink:0;">
                  <button type="button" class="wc-btn-secondary acs-proj-open" data-id="${esc(p.id)}" style="padding:5px 9px;font-size:0.74rem;">Open</button>
                  <button type="button" class="wc-btn-secondary acs-proj-dup" data-id="${esc(p.id)}" style="padding:5px 9px;font-size:0.74rem;">Dup</button>
                  <button type="button" class="wc-btn-danger acs-proj-del" data-id="${esc(p.id)}" style="padding:5px 8px;font-size:0.74rem;">Del</button>
                </div>
              </div>
            `).join('')}
          </div>

          ${(project.versions || []).length > 0 ? `
            <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--wc-border);">
              <div style="font-size:0.78rem;font-weight:700;color:var(--wc-text-secondary);margin-bottom:6px;">Version History (Current Project)</div>
              <div style="display:flex;flex-direction:column;gap:6px;max-height:120px;overflow-y:auto;">
                ${project.versions.map((v) => `
                  <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.77rem;padding:6px 9px;border-radius:8px;background:var(--wc-surface-soft);border:1px solid var(--wc-border);">
                    <span>${esc(v.label)} — ${new Date(v.savedAt).toLocaleTimeString()}</span>
                    <button type="button" class="wc-btn-secondary acs-ver-restore" data-vid="${esc(v.versionId)}" style="padding:3px 8px;font-size:0.72rem;">Restore</button>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </section>
      </div>
    `;
  }

  function renderTranscriptTab() {
    const segs = project.transcript?.segments || [];
    const st = project.subtitleStyle;
    const presets = window.MDY_CLIP_SUBTITLES ? window.MDY_CLIP_SUBTITLES.SUBTITLE_PRESETS : {};

    return `
      <div class="wc-grid-2">
        <section class="wc-card">
          <h2 class="wc-card-title">${icon(ICONS.subtitles, 16)}<span>Speech-to-Text &amp; Transcript Editor</span></h2>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
            <button type="button" class="wc-btn-primary" id="acsBtnAiTranscribe" style="padding:8px 14px;font-size:0.82rem;">AI Transcribe (BYOK Whisper / Gemini)</button>
            <button type="button" class="wc-btn-secondary" id="acsBtnImportSrt" style="padding:8px 12px;font-size:0.82rem;">Import .SRT / .VTT</button>
            <input type="file" id="acsSrtFileInput" accept=".srt,.vtt,.txt" class="hidden" />
            <button type="button" class="wc-btn-secondary" id="acsBtnDetectSilence" style="padding:8px 12px;font-size:0.82rem;">Detect Silence Pauses</button>
            <button type="button" class="wc-btn-secondary" id="acsBtnAddCue" style="padding:8px 12px;font-size:0.82rem;">+ Add Cue</button>
          </div>
          <div id="acsTranscribeStatus" style="font-size:0.78rem;color:var(--wc-text-secondary);margin-bottom:10px;">
            ${(project.editor.silenceIntervals || []).length > 0 ? `Detected ${project.editor.silenceIntervals.length} silence pause(s) ready for auto-removal.` : 'Run BYOK transcription, import SRT/VTT, or paste/edit cues below.'}
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;max-height:380px;overflow-y:auto;" id="acsCueList">
            ${segs.length === 0 ? `
              <div class="wc-field">
                <label for="acsQuickTranscriptPaste">Quick Transcript Paste (auto-timed across video duration)</label>
                <textarea id="acsQuickTranscriptPaste" class="wc-textarea" placeholder="Paste your video script or transcript here to generate timed cues immediately..."></textarea>
                <button type="button" class="wc-btn-secondary" id="acsBtnBuildCuesFromText" style="margin-top:6px;padding:7px 12px;font-size:0.8rem;width:fit-content;">Convert Text to Timed Subtitles</button>
              </div>
            ` : segs.map((s, idx) => `
              <div style="padding:10px;border-radius:11px;background:var(--wc-surface-soft);border:1px solid var(--wc-border);display:flex;flex-direction:column;gap:6px;">
                <div style="display:grid;grid-template-columns:80px 80px 1fr auto;gap:6px;align-items:center;">
                  <input type="number" step="0.1" min="0" class="wc-input acs-cue-start" data-idx="${idx}" value="${s.start}" title="Start (s)" style="padding:5px 7px;font-size:0.76rem;" />
                  <input type="number" step="0.1" min="0.1" class="wc-input acs-cue-end" data-idx="${idx}" value="${s.end}" title="End (s)" style="padding:5px 7px;font-size:0.76rem;" />
                  <input type="text" class="wc-input acs-cue-speaker" data-idx="${idx}" value="${esc(s.speaker || 'Speaker 1')}" placeholder="Speaker" style="padding:5px 8px;font-size:0.76rem;" />
                  <button type="button" class="wc-btn-danger acs-cue-del" data-idx="${idx}" style="padding:4px 8px;font-size:0.72rem;">Del</button>
                </div>
                <input type="text" class="wc-input acs-cue-text" data-idx="${idx}" value="${esc(s.text)}" style="padding:6px 9px;font-size:0.83rem;" />
              </div>
            `).join('')}
          </div>
        </section>

        <section class="wc-card">
          <h2 class="wc-card-title">${icon(ICONS.sliders, 16)}<span>Subtitle Style &amp; Export</span></h2>
          <div class="wc-field">
            <label for="acsSubPreset">Subtitle Visual Preset</label>
            <select id="acsSubPreset" class="wc-select">
              ${Object.entries(presets).map(([k, p]) => `<option value="${k}" ${st.preset === k ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="wc-grid-2">
            <div class="wc-field">
              <label for="acsSubFont">Font Family</label>
              <select id="acsSubFont" class="wc-select">
                <option value='"Plus Jakarta Sans", sans-serif' ${st.fontFamily.includes('Jakarta') ? 'selected' : ''}>Plus Jakarta Sans</option>
                <option value='"Inter", sans-serif' ${st.fontFamily.includes('Inter') ? 'selected' : ''}>Inter</option>
                <option value='"Georgia", serif' ${st.fontFamily.includes('Georgia') ? 'selected' : ''}>Editorial Serif</option>
                <option value='"JetBrains Mono", monospace' ${st.fontFamily.includes('Mono') ? 'selected' : ''}>Monospace</option>
              </select>
            </div>
            <div class="wc-field">
              <label for="acsSubSize">Font Size (${st.fontSize}px)</label>
              <input type="range" id="acsSubSize" min="20" max="58" value="${st.fontSize}" />
            </div>
          </div>
          <div class="wc-grid-2">
            <div class="wc-field">
              <label for="acsSubPosY">Vertical Position (${st.positionY}%)</label>
              <input type="range" id="acsSubPosY" min="15" max="92" value="${st.positionY}" />
            </div>
            <div class="wc-field">
              <label for="acsSubHighlight">Active Word Highlight Color</label>
              <input type="color" id="acsSubHighlight" value="${esc(st.highlightColor || '#EBC6AD')}" style="height:36px;width:100%;border-radius:8px;border:1px solid var(--wc-border);" />
            </div>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;margin:8px 0 14px;">
            <input type="checkbox" id="acsSubActiveWord" ${st.highlightActiveWord !== false ? 'checked' : ''} />
            <span>Highlight active spoken word (word-level sync)</span>
          </label>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button type="button" class="wc-btn-primary" id="acsBtnExportSrt" style="padding:8px 14px;font-size:0.82rem;">Export .SRT</button>
            <button type="button" class="wc-btn-secondary" id="acsBtnExportVtt" style="padding:8px 14px;font-size:0.82rem;">Export .VTT</button>
          </div>
        </section>
      </div>
    `;
  }

  function renderHooksClipsTab() {
    const hooks = project.hooks || [];
    const clips = project.clips || [];

    return `
      <div class="wc-grid-2">
        <!-- AUTO HOOK ENGINE -->
        <section class="wc-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
            <h2 class="wc-card-title" style="margin-bottom:0;">${icon(ICONS.wand, 16)}<span>AI Auto Hook (7 Categories)</span></h2>
            <button type="button" class="wc-btn-primary" id="acsBtnGenerateHooks" style="padding:7px 13px;font-size:0.8rem;">Generate / Regenerate Hooks</button>
          </div>
          <div id="acsHookStatus" style="font-size:0.77rem;color:var(--wc-text-secondary);margin-bottom:10px;">
            Generates Curiosity, Emotional, Educational, Storytelling, Controversial, Unexpected Statement, and Question-Based hooks strictly grounded in your transcript.
          </div>

          <div style="display:flex;flex-direction:column;gap:9px;max-height:460px;overflow-y:auto;">
            ${hooks.length === 0 ? `
              <div style="padding:22px;border:1px dashed var(--wc-border-strong);border-radius:12px;text-align:center;color:var(--wc-text-secondary);font-size:0.83rem;">
                Click "Generate Hooks" to craft 7 context-accurate opening variations.
              </div>
            ` : hooks.map((h, idx) => `
              <div class="acs-hook-chip">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <span class="acs-hook-cat">${esc(h.category)}</span>
                  <span style="font-size:0.7rem;color:var(--wc-text-secondary);">${esc(h.source || '')}</span>
                </div>
                <input type="text" class="wc-input acs-hook-edit" data-idx="${idx}" value="${esc(h.text)}" style="padding:6px 9px;font-size:0.84rem;font-weight:600;" />
                <div style="font-size:0.74rem;color:var(--wc-text-secondary);">${esc(h.rationale || '')}</div>
                <div style="display:flex;gap:6px;margin-top:2px;">
                  <button type="button" class="wc-btn-secondary acs-hook-apply" data-idx="${idx}" style="padding:5px 10px;font-size:0.76rem;">
                    ${h.applied ? 'Applied to Overlay' : 'Apply as Hook Overlay'}
                  </button>
                </div>
              </div>
            `).join('')}
          </div>
        </section>

        <!-- AUTO CLIP HIGHLIGHT DETECTION -->
        <section class="wc-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
            <h2 class="wc-card-title" style="margin-bottom:0;">${icon(ICONS.scissors, 16)}<span>AI Auto Clip Highlights</span></h2>
            <button type="button" class="wc-btn-primary" id="acsBtnDetectClips" style="padding:7px 13px;font-size:0.8rem;">Detect Highlights</button>
          </div>
          <div id="acsClipStatus" style="font-size:0.77rem;color:var(--wc-text-secondary);margin-bottom:10px;">
            Every clip timestamp is validated against real video duration (${fmtTime(project.sourceMedia?.duration || 0)}) and snapped to complete sentences.
          </div>

          <div style="display:flex;flex-direction:column;gap:10px;max-height:460px;overflow-y:auto;">
            ${clips.length === 0 ? `
              <div style="padding:22px;border:1px dashed var(--wc-border-strong);border-radius:12px;text-align:center;color:var(--wc-text-secondary);font-size:0.83rem;">
                Load a video and click "Detect Highlights" to generate short-form clips.
              </div>
            ` : clips.map((c, idx) => `
              <div class="acs-clip-card ${project.activeClipId === c.clipId ? 'selected' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                  <div>
                    <div style="font-size:0.9rem;font-weight:700;">${esc(c.title)}</div>
                    <div style="font-size:0.73rem;color:var(--wc-text-secondary);font-family:var(--font-mono);">ID: ${esc(c.clipId)} • ${fmtTime(c.startTime)} → ${fmtTime(c.endTime)} (${c.duration}s)</div>
                  </div>
                  <span class="acs-score-pill">Score ${c.confidenceScore}%</span>
                </div>
                ${c.suggestedHook ? `<div style="font-size:0.8rem;padding:6px 9px;border-radius:8px;background:rgba(199,185,229,0.22);"><strong>Hook:</strong> ${esc(c.suggestedHook)}</div>` : ''}
                <div style="font-size:0.78rem;color:var(--wc-text-secondary);"><strong>Rationale:</strong> ${esc(c.rationale)}</div>
                ${c.transcript ? `<div style="font-size:0.76rem;color:var(--wc-text-primary);max-height:56px;overflow:hidden;">"${esc(c.transcript.slice(0, 180))}${c.transcript.length > 180 ? '...' : ''}"</div>` : ''}
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:2px;">
                  <div>
                    <label style="font-size:0.7rem;color:var(--wc-text-secondary);">Start (s)</label>
                    <input type="number" step="0.1" min="0" class="wc-input acs-clip-start" data-idx="${idx}" value="${c.startTime}" style="padding:5px 8px;font-size:0.78rem;" />
                  </div>
                  <div>
                    <label style="font-size:0.7rem;color:var(--wc-text-secondary);">End (s)</label>
                    <input type="number" step="0.1" min="0.5" class="wc-input acs-clip-end" data-idx="${idx}" value="${c.endTime}" style="padding:5px 8px;font-size:0.78rem;" />
                  </div>
                </div>
                <div style="display:flex;gap:6px;margin-top:4px;">
                  <button type="button" class="wc-btn-primary acs-clip-open-editor" data-cid="${esc(c.clipId)}" style="padding:6px 12px;font-size:0.78rem;">Open in Clip Editor</button>
                  <button type="button" class="wc-btn-secondary acs-clip-select" data-cid="${esc(c.clipId)}" style="padding:6px 10px;font-size:0.78rem;">Select</button>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      </div>
    `;
  }

  function renderEditorTab() {
    const ed = project.editor;
    const clip = getActiveClip();
    const clipDur = Math.max(2, (clip?.endTime || 10) - (clip?.startTime || 0));
    const pxPerSec = 45 * timelineZoom;
    const laneW = Math.max(640, Math.ceil(clipDur * pxPerSec) + 80);

    const selTrack = selectedTrackClip ? ed.tracks.find((t) => t.id === selectedTrackClip.trackId) : ed.tracks[0];
    const selClip = (selTrack?.clips || []).find((c) => c.id === selectedTrackClip?.clipId) || selTrack?.clips?.[0] || null;

    return `
      <div class="acs-editor-layout">
        <!-- 1. PREVIEW MONITOR -->
        <section class="acs-monitor-card">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="font-size:0.86rem;">Preview Monitor</strong>
            <div style="display:flex;gap:5px;align-items:center;">
              <select id="acsAspectSelect" class="wc-select" style="width:auto;padding:4px 8px;font-size:0.76rem;">
                <option value="9:16" ${ed.aspectRatio === '9:16' ? 'selected' : ''}>9:16 Vertical</option>
                <option value="1:1" ${ed.aspectRatio === '1:1' ? 'selected' : ''}>1:1 Square</option>
                <option value="16:9" ${ed.aspectRatio === '16:9' ? 'selected' : ''}>16:9 Landscape</option>
              </select>
              <button type="button" class="wc-btn-secondary ${ed.safeZones ? 'active' : ''}" id="acsBtnSafeZones" style="padding:4px 8px;font-size:0.74rem;">Safe Area</button>
              <button type="button" class="wc-btn-secondary" id="acsBtnFullscreen" title="Fullscreen Preview" style="padding:4px 7px;">${icon(ICONS.maximize, 13)}</button>
            </div>
          </div>

          <div class="acs-stage-wrap" id="acsStageWrap">
            <canvas id="acsPreviewCanvas" class="acs-preview-canvas" width="540" height="960"></canvas>
          </div>

          <div class="acs-transport">
            <div style="display:flex;gap:6px;align-items:center;">
              <button type="button" class="wc-btn-primary" id="acsBtnPlayToggle" style="padding:6px 12px;font-size:0.8rem;display:inline-flex;align-items:center;gap:5px;">
                ${isPlaying ? icon(ICONS.pause, 14) : icon(ICONS.play, 14)}<span>${isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button type="button" class="wc-btn-secondary" id="acsBtnFaceTrack" style="padding:6px 10px;font-size:0.76rem;">Smart Face Reframe</button>
            </div>
            <span class="acs-timecode" id="acsPreviewTimecode">${fmtTime(playheadSec)} / ${fmtTime(clipDur)}</span>
          </div>
        </section>

        <!-- 2. INSPECTOR PANEL -->
        <section class="wc-card" style="padding:14px;">
          <h3 class="wc-card-title" style="font-size:0.9rem;margin-bottom:10px;">${icon(ICONS.sliders, 15)}<span>Clip Inspector ${selClip ? `— ${esc(selClip.name)}` : ''}</span></h3>
          ${selClip ? `
            <div class="wc-grid-2" style="gap:8px;">
              <div class="wc-field" style="margin-bottom:6px;"><label>Position X (${selClip.posX || 0}%)</label><input type="range" id="acsInspPosX" min="-50" max="50" value="${selClip.posX || 0}" /></div>
              <div class="wc-field" style="margin-bottom:6px;"><label>Position Y (${selClip.posY || 0}%)</label><input type="range" id="acsInspPosY" min="-50" max="50" value="${selClip.posY || 0}" /></div>
              <div class="wc-field" style="margin-bottom:6px;"><label>Scale (${(selClip.scale || 1).toFixed(2)}x)</label><input type="range" id="acsInspScale" min="0.5" max="2.0" step="0.05" value="${selClip.scale || 1}" /></div>
              <div class="wc-field" style="margin-bottom:6px;"><label>Rotation (${selClip.rotation || 0} deg)</label><input type="range" id="acsInspRot" min="-180" max="180" value="${selClip.rotation || 0}" /></div>
              <div class="wc-field" style="margin-bottom:6px;"><label>Crop Focus X (${Math.round((ed.cropFocusX ?? 0.5) * 100)}%)</label><input type="range" id="acsInspCropX" min="0" max="1" step="0.02" value="${ed.cropFocusX ?? 0.5}" /></div>
              <div class="wc-field" style="margin-bottom:6px;"><label>Crop Focus Y (${Math.round((ed.cropFocusY ?? 0.45) * 100)}%)</label><input type="range" id="acsInspCropY" min="0" max="1" step="0.02" value="${ed.cropFocusY ?? 0.45}" /></div>
              <div class="wc-field" style="margin-bottom:6px;"><label>Speed (${(selClip.speed || 1).toFixed(2)}x)</label><input type="range" id="acsInspSpeed" min="0.5" max="2.0" step="0.05" value="${selClip.speed || 1}" /></div>
              <div class="wc-field" style="margin-bottom:6px;"><label>Opacity (${Math.round((selClip.opacity ?? 1) * 100)}%)</label><input type="range" id="acsInspOpacity" min="0.1" max="1" step="0.05" value="${selClip.opacity ?? 1}" /></div>
              <div class="wc-field" style="margin-bottom:6px;"><label>Audio Vol (${Math.round((ed.audioVolume ?? 1) * 100)}%)</label><input type="range" id="acsInspVol" min="0" max="2" step="0.05" value="${ed.audioVolume ?? 1}" /></div>
              <div class="wc-field" style="margin-bottom:6px;"><label>Transition</label>
                <select id="acsInspTrans" class="wc-select" style="padding:5px 7px;font-size:0.76rem;">
                  <option value="fade" ${ed.transition === 'fade' ? 'selected' : ''}>Fade</option>
                  <option value="cut" ${ed.transition === 'cut' ? 'selected' : ''}>Clean Cut</option>
                  <option value="zoom" ${ed.transition === 'zoom' ? 'selected' : ''}>Zoom Pop</option>
                  <option value="slide" ${ed.transition === 'slide' ? 'selected' : ''}>Slide</option>
                </select>
              </div>
            </div>
            <div class="wc-grid-3" style="gap:6px;margin-top:4px;">
              <div class="wc-field" style="margin-bottom:4px;"><label>Bright</label><input type="range" id="acsColBright" min="-0.4" max="0.4" step="0.02" value="${ed.color?.brightness || 0}" /></div>
              <div class="wc-field" style="margin-bottom:4px;"><label>Contrast</label><input type="range" id="acsColContrast" min="0.6" max="1.6" step="0.04" value="${ed.color?.contrast ?? 1}" /></div>
              <div class="wc-field" style="margin-bottom:4px;"><label>Saturate</label><input type="range" id="acsColSat" min="0" max="2.0" step="0.05" value="${ed.color?.saturation ?? 1}" /></div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;font-size:0.78rem;">
              <label><input type="checkbox" id="acsChkAutoZoom" ${ed.autoZoom ? 'checked' : ''} /> Auto Zoom</label>
              <label><input type="checkbox" id="acsChkSilence" ${ed.silenceRemoval ? 'checked' : ''} /> Remove Silence</label>
              <label><input type="checkbox" id="acsChkIntro" ${ed.introEnabled ? 'checked' : ''} /> Intro</label>
              <label><input type="checkbox" id="acsChkOutro" ${ed.outroEnabled ? 'checked' : ''} /> Outro</label>
            </div>
            <div style="display:flex;gap:6px;margin-top:8px;">
              <button type="button" class="wc-btn-secondary" id="acsBtnAddKeyframe" style="padding:5px 9px;font-size:0.75rem;">+ Keyframe (${(selClip.keyframes || []).length})</button>
              <button type="button" class="wc-btn-secondary" id="acsBtnAddBgm" style="padding:5px 9px;font-size:0.75rem;">+ BG Music / SFX</button>
              <input type="file" id="acsBgmInput" accept="audio/*,.mp3,.wav,.m4a" class="hidden" />
            </div>
          ` : '<div style="font-size:0.8rem;color:var(--wc-text-secondary);">Select any clip on the timeline to inspect its parameters.</div>'}
        </section>

        <!-- 3. AI ASSISTANT PANEL -->
        <section class="wc-card" style="padding:14px;">
          <h3 class="wc-card-title" style="font-size:0.9rem;margin-bottom:8px;">${icon(ICONS.wand, 15)}<span>AI Editing Assistant</span></h3>
          <p style="font-size:0.77rem;color:var(--wc-text-secondary);margin-bottom:8px;">Describe how you want to refine this clip. Review &amp; confirm proposed timeline changes before applying.</p>
          <textarea id="acsAiPromptInput" class="wc-textarea" style="min-height:66px;font-size:0.82rem;" placeholder="e.g. Make this clip more engaging, zoom in on emphasis, remove long pauses, and highlight important words"></textarea>
          <div style="display:flex;flex-wrap:wrap;gap:5px;margin:7px 0;">
            ${['Make pacing faster', 'Remove long pauses', 'Zoom on emphasis', 'Dynamic subtitles', 'Add stronger hook'].map((p) => `<button type="button" class="wc-btn-secondary acs-ai-chip" data-prompt="${esc(p)}" style="padding:3px 8px;font-size:0.71rem;">${esc(p)}</button>`).join('')}
          </div>
          <button type="button" class="wc-btn-primary" id="acsBtnAskAi" style="width:100%;padding:8px 12px;font-size:0.82rem;">Generate Editing Proposal</button>

          ${pendingProposal ? `
            <div class="acs-ai-proposal" id="acsProposalBox">
              <div style="font-weight:700;margin-bottom:4px;">${esc(pendingProposal.summary)}</div>
              <div style="font-size:0.72rem;color:var(--wc-text-secondary);margin-bottom:6px;">Source: ${esc(pendingProposal.source || 'AI')} ${pendingProposal.destructive ? '• Major timeline change — confirmation required' : ''}</div>
              <ul style="padding-left:16px;margin-bottom:8px;font-size:0.78rem;">
                ${pendingProposal.operations.map((op) => `<li>${esc(op.label)}</li>`).join('')}
              </ul>
              <div style="display:flex;gap:6px;">
                <button type="button" class="wc-btn-primary" id="acsBtnConfirmProposal" style="padding:6px 12px;font-size:0.76rem;">Confirm &amp; Apply</button>
                <button type="button" class="wc-btn-secondary" id="acsBtnDiscardProposal" style="padding:6px 10px;font-size:0.76rem;">Discard</button>
              </div>
            </div>
          ` : ''}
        </section>
      </div>

      <!-- MULTI-TRACK TIMELINE -->
      <section class="acs-timeline-card">
        <div class="acs-timeline-toolbar">
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
            <button type="button" class="wc-btn-secondary" id="acsTlUndo" style="padding:5px 9px;font-size:0.75rem;">${icon(ICONS.undo, 13)} Undo</button>
            <button type="button" class="wc-btn-secondary" id="acsTlRedo" style="padding:5px 9px;font-size:0.75rem;">${icon(ICONS.redo, 13)} Redo</button>
            <button type="button" class="wc-btn-secondary" id="acsTlSplit" style="padding:5px 10px;font-size:0.75rem;">${icon(ICONS.scissors, 13)} Split</button>
            <button type="button" class="wc-btn-secondary" id="acsTlAddText" style="padding:5px 10px;font-size:0.75rem;">+ Text Overlay</button>
            <button type="button" class="wc-btn-secondary ${snapEnabled ? 'active' : ''}" id="acsTlSnap" style="padding:5px 9px;font-size:0.75rem;">Snap: ${snapEnabled ? 'ON' : 'OFF'}</button>
          </div>
          <div style="display:flex;align-items:center;gap:8px;font-size:0.76rem;">
            <label for="acsTlZoom">Zoom</label>
            <input type="range" id="acsTlZoom" min="0.4" max="3.0" step="0.1" value="${timelineZoom}" style="width:90px;" />
          </div>
        </div>

        <div class="acs-timeline-body">
          <div class="acs-track-headers">
            ${ed.tracks.map((tr) => `
              <div class="acs-track-header">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(tr.name)}</span>
                <div style="display:flex;gap:4px;">
                  <button type="button" class="wc-btn-secondary acs-trk-vis" data-tid="${esc(tr.id)}" title="Toggle Visibility" style="padding:2px 5px;font-size:0.68rem;">${tr.visible ? 'V' : 'H'}</button>
                  <button type="button" class="wc-btn-secondary acs-trk-lock" data-tid="${esc(tr.id)}" title="Toggle Lock" style="padding:2px 5px;font-size:0.68rem;">${tr.locked ? 'L' : 'U'}</button>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="acs-track-lanes-scroll" id="acsTrackScroll">
            <div class="acs-ruler" id="acsRuler" style="width:${laneW}px;">
              ${Array.from({ length: Math.ceil(clipDur) + 1 }, (_, s) => s % (timelineZoom < 0.8 ? 5 : 2) === 0 ? `<div class="acs-ruler-tick" style="left:${Math.round(s * pxPerSec)}px;">${s}s</div>` : '').join('')}
            </div>
            <div class="acs-playhead" id="acsPlayhead" style="left:${Math.round(playheadSec * pxPerSec)}px;"></div>
            ${ed.tracks.map((tr) => `
              <div class="acs-track-lane" data-track-id="${esc(tr.id)}" style="width:${laneW}px;opacity:${tr.visible ? '1' : '0.4'};">
                ${(tr.clips || []).map((c) => {
                  const left = Math.round(c.start * pxPerSec);
                  const wPx = Math.max(26, Math.round(c.duration * pxPerSec));
                  const isSel = selectedTrackClip && selectedTrackClip.trackId === tr.id && selectedTrackClip.clipId === c.id;
                  return `
                    <div class="acs-tl-clip type-${esc(tr.type)} ${isSel ? 'selected' : ''}" data-tid="${esc(tr.id)}" data-cid="${esc(c.id)}" style="left:${left}px;width:${wPx}px;">
                      <div class="acs-trim-handle left" data-edge="left"></div>
                      <span style="overflow:hidden;text-overflow:ellipsis;pointer-events:none;">${esc(c.name)}</span>
                      <span style="font-size:0.68rem;opacity:0.75;pointer-events:none;">${c.duration.toFixed(1)}s</span>
                      <div class="acs-trim-handle right" data-edge="right"></div>
                    </div>
                  `;
                }).join('')}
              </div>
            `).join('')}
          </div>
        </div>
      </section>
    `;
  }

  function renderExportTab() {
    const clip = getActiveClip();
    const history = renderJobs.length > 0 ? renderJobs : (project.renderHistory || []);

    return `
      <div class="wc-grid-2">
        <section class="wc-card">
          <h2 class="wc-card-title">${icon(ICONS.download, 16)}<span>Export Playable Clip &amp; Assets</span></h2>
          <div style="font-size:0.83rem;color:var(--wc-text-secondary);margin-bottom:12px;">
            Active Clip: <strong>${esc(clip?.title || project.name)}</strong> (${fmtTime(clip?.startTime || 0)} → ${fmtTime(clip?.endTime || 0)}, Aspect ${esc(project.editor.aspectRatio)})
          </div>

          <div class="wc-grid-2">
            <div class="wc-field">
              <label for="acsExportRes">Output Resolution</label>
              <select id="acsExportRes" class="wc-select">
                <option value="1080p" selected>1080p Full HD (TikTok / Reels / Shorts)</option>
                <option value="720p">720p Fast HD</option>
              </select>
            </div>
            <div class="wc-field" style="justify-content:flex-end;">
              <label style="display:flex;align-items:center;gap:8px;padding-top:22px;">
                <input type="checkbox" id="acsExportBurnSubs" checked />
                <span>Burn-in Subtitles (FFmpeg)</span>
              </label>
            </div>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">
            <button type="button" class="wc-btn-primary" id="acsBtnRenderServer" style="padding:9px 16px;font-size:0.85rem;">Render MP4 (Server FFmpeg)</button>
            <button type="button" class="wc-btn-watercolor" id="acsBtnRenderBrowser" style="padding:9px 15px;font-size:0.84rem;">Fast Browser Export</button>
          </div>

          <div style="margin-top:12px;">
            <div class="wc-progress"><div class="wc-progress-bar" id="acsExportProgBar"></div></div>
            <div id="acsExportStatus" style="font-size:0.78rem;color:var(--wc-text-secondary);margin-top:6px;">Ready to render playable MP4, SRT, VTT, or .mdyclips project.</div>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid var(--wc-border);">
            <button type="button" class="wc-btn-secondary" id="acsExpSrtBtn" style="padding:7px 12px;font-size:0.8rem;">Download .SRT</button>
            <button type="button" class="wc-btn-secondary" id="acsExpVttBtn" style="padding:7px 12px;font-size:0.8rem;">Download .VTT</button>
            <button type="button" class="wc-btn-secondary" id="acsExpProjBtn" style="padding:7px 12px;font-size:0.8rem;">Download .mdyclips</button>
          </div>
        </section>

        <section class="wc-card">
          <h2 class="wc-card-title">${icon(ICONS.film, 16)}<span>Async Render Queue &amp; History</span></h2>
          <div style="display:flex;flex-direction:column;gap:8px;max-height:340px;overflow-y:auto;">
            ${history.length === 0 ? `
              <div style="padding:20px;border:1px dashed var(--wc-border-strong);border-radius:12px;text-align:center;color:var(--wc-text-secondary);font-size:0.82rem;">
                No render jobs yet. Start a Server FFmpeg render to track progress, retries, and downloads here.
              </div>
            ` : history.map((j) => {
              const cls = j.status === 'READY' ? 'connected' : j.status === 'FAILED' ? 'error' : 'pending';
              return `
                <div class="ai-provider-row" style="padding:10px 12px;">
                  <div style="flex:1;min-width:160px;">
                    <div style="font-size:0.85rem;font-weight:700;">${esc(j.outputFilename || j.title)} <span class="wc-status-badge ${cls}">${esc(j.status)} ${j.progress ?? 0}%</span></div>
                    <div style="font-size:0.74rem;color:var(--wc-text-secondary);">${esc(j.stage || '')} ${j.outputSize ? `• ${fmtBytes(j.outputSize)}` : ''} ${j.error ? `• ${esc(j.error)}` : ''}</div>
                  </div>
                  <div style="display:flex;gap:6px;">
                    ${j.status === 'READY' && j.downloadUrl ? `<a href="${esc(j.downloadUrl)}" download="${esc(j.outputFilename)}" class="wc-btn-primary" style="padding:5px 10px;font-size:0.75rem;text-decoration:none;">Download MP4</a>` : ''}
                    ${['QUEUED', 'PROCESSING'].includes(j.status) ? `<button type="button" class="wc-btn-danger acs-job-cancel" data-jid="${esc(j.jobId)}" style="padding:5px 9px;font-size:0.74rem;">Cancel</button>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;
  }

  // ========================================================================
  // EVENT BINDINGS
  // ========================================================================
  function bindGlobalShellEvents() {
    document.querySelectorAll('[data-acs-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pausePreview();
        activeTab = btn.dataset.acsTab;
        if (activeTab === 'editor') rebuildTimelineTracksFromClip();
        render();
      });
    });

    document.getElementById('acsProjectNameInput')?.addEventListener('change', (e) => {
      project.name = e.target.value.trim() || 'Untitled Clip Project';
      scheduleAutosave();
    });

    document.getElementById('acsBtnManualSave')?.addEventListener('click', async () => {
      project = await window.MDY_CLIP_PROJECTS.saveProject(project, { createSnapshot: true, snapshotLabel: 'Manual Snapshot' });
      projectsList = await window.MDY_CLIP_PROJECTS.listProjects();
      toast('Saved project version snapshot.', 'success');
      render();
    });

    document.getElementById('acsBtnExportMdyClips')?.addEventListener('click', () => {
      window.MDY_CLIP_PROJECTS.exportMdyClipsFile(project);
      toast('Exported .mdyclips project metadata file.', 'success');
    });
  }

  function bindDashboardEvents() {
    const fileInp = document.getElementById('acsVideoFileInput');
    const dz = document.getElementById('acsVideoDropzone');
    document.getElementById('acsBtnPickVideo')?.addEventListener('click', (e) => { e.stopPropagation(); fileInp?.click(); });
    dz?.addEventListener('click', (e) => { if (e.target === dz) fileInp?.click(); });
    dz?.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
    dz?.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
    dz?.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('drag-over');
      if (e.dataTransfer?.files?.[0]) loadLocalVideoFile(e.dataTransfer.files[0]);
    });
    fileInp?.addEventListener('change', () => {
      if (fileInp.files?.[0]) {
        const f = fileInp.files[0];
        fileInp.value = '';
        loadLocalVideoFile(f);
      }
    });

    document.getElementById('acsBtnImportUrl')?.addEventListener('click', () => {
      importFromVideoUrl(document.getElementById('acsUrlImportInput')?.value || '');
    });

    document.querySelectorAll('.acs-go-tab').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.dataset.go;
        if (activeTab === 'editor') rebuildTimelineTracksFromClip();
        render();
      });
    });

    document.getElementById('acsBtnNewProject')?.addEventListener('click', async () => {
      project = window.MDY_CLIP_PROJECTS.createEmptyProject(`Clip Project ${projectsList.length + 1}`);
      project = await window.MDY_CLIP_PROJECTS.saveProject(project, { createSnapshot: true, snapshotLabel: 'Created' });
      projectsList = await window.MDY_CLIP_PROJECTS.listProjects();
      sourceFile = null;
      render();
      toast('Created new AI Clip Studio project.', 'success');
    });

    const impInp = document.getElementById('acsImportProjectInput');
    document.getElementById('acsBtnImportProject')?.addEventListener('click', () => impInp?.click());
    impInp?.addEventListener('change', async () => {
      const f = impInp.files?.[0];
      impInp.value = '';
      if (!f) return;
      try {
        const parsed = window.MDY_CLIP_PROJECTS.parseMdyClipsJson(await f.text());
        project = await window.MDY_CLIP_PROJECTS.saveProject(parsed, { createSnapshot: true, snapshotLabel: 'Imported .mdyclips' });
        projectsList = await window.MDY_CLIP_PROJECTS.listProjects();
        toast(`Opened project "${project.name}"`, 'success');
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    document.querySelectorAll('.acs-proj-open').forEach((b) => {
      b.addEventListener('click', async () => {
        const loaded = await window.MDY_CLIP_PROJECTS.getProject(b.dataset.id);
        if (loaded) {
          project = loaded;
          rebuildTimelineTracksFromClip();
          toast(`Reopened "${project.name}"`, 'info');
          render();
        }
      });
    });
    document.querySelectorAll('.acs-proj-dup').forEach((b) => {
      b.addEventListener('click', async () => {
        const dup = await window.MDY_CLIP_PROJECTS.duplicateProject(b.dataset.id);
        if (dup) {
          projectsList = await window.MDY_CLIP_PROJECTS.listProjects();
          toast(`Duplicated "${dup.name}"`, 'success');
          render();
        }
      });
    });
    document.querySelectorAll('.acs-proj-del').forEach((b) => {
      b.addEventListener('click', async () => {
        await window.MDY_CLIP_PROJECTS.deleteProject(b.dataset.id);
        projectsList = await window.MDY_CLIP_PROJECTS.listProjects();
        if (project.id === b.dataset.id) {
          project = projectsList[0] || window.MDY_CLIP_PROJECTS.createEmptyProject();
        }
        toast('Deleted project.', 'info');
        render();
      });
    });
    document.querySelectorAll('.acs-ver-restore').forEach((b) => {
      b.addEventListener('click', async () => {
        await window.MDY_CLIP_PROJECTS.restoreVersion(project, b.dataset.vid);
        rebuildTimelineTracksFromClip();
        toast('Restored project snapshot.', 'success');
        render();
      });
    });
  }

  function bindTranscriptEvents() {
    const subs = window.MDY_CLIP_SUBTITLES;
    const status = document.getElementById('acsTranscribeStatus');

    document.getElementById('acsBtnAiTranscribe')?.addEventListener('click', async () => {
      if (!sourceFile) {
        toast('Upload a video in Dashboard first.', 'warn');
        return;
      }
      if (status) status.textContent = 'Running BYOK AI transcription...';
      try {
        const res = await window.MDY_AI_VAULT.transcribeAudioBlob(sourceFile, { filename: sourceFile.name });
        if (!res.ok) throw new Error(res.error || 'Transcription failed');
        project.transcript = {
          language: res.language || 'auto',
          text: res.text || '',
          segments: (res.segments || []).map((s) => ({ ...s, words: subs.ensureWordTimestamps(s) })),
        };
        rebuildTimelineTracksFromClip();
        scheduleAutosave();
        toast(`Transcribed ${project.transcript.segments.length} timed segment(s)!`, 'success');
        render();
      } catch (err) {
        if (status) status.textContent = err.message;
        toast(err.message, 'error');
      }
    });

    const srtInp = document.getElementById('acsSrtFileInput');
    document.getElementById('acsBtnImportSrt')?.addEventListener('click', () => srtInp?.click());
    srtInp?.addEventListener('change', async () => {
      const f = srtInp.files?.[0];
      srtInp.value = '';
      if (!f) return;
      const segs = subs.parseSrtOrVtt(await f.text());
      project.transcript = { language: 'auto', text: segs.map((s) => s.text).join(' '), segments: segs };
      rebuildTimelineTracksFromClip();
      scheduleAutosave();
      toast(`Imported ${segs.length} subtitle cues.`, 'success');
      render();
    });

    document.getElementById('acsBtnDetectSilence')?.addEventListener('click', async () => {
      if (!sourceFile) return toast('Upload a video first to analyze audio silence.', 'warn');
      if (status) status.textContent = 'Analyzing audio waveform for long pauses...';
      const silences = await subs.detectSilenceFromVideoFile(sourceFile);
      project.editor.silenceIntervals = silences;
      scheduleAutosave();
      toast(`Detected ${silences.length} silence interval(s).`, 'success');
      render();
    });

    document.getElementById('acsBtnBuildCuesFromText')?.addEventListener('click', () => {
      const raw = (document.getElementById('acsQuickTranscriptPaste')?.value || '').trim();
      if (!raw) return;
      const sentences = raw.split(/(?<=[.!?])\s+/).filter(Boolean);
      const totalDur = Math.max(sentences.length * 2.5, project.sourceMedia?.duration || sentences.length * 3);
      const step = totalDur / Math.max(1, sentences.length);
      project.transcript.segments = sentences.map((txt, i) => {
        const s = { id: `seg_${i + 1}`, start: Number((i * step).toFixed(2)), end: Number(((i + 1) * step).toFixed(2)), speaker: 'Speaker 1', text: txt, words: [] };
        s.words = subs.ensureWordTimestamps(s);
        return s;
      });
      project.transcript.text = raw;
      rebuildTimelineTracksFromClip();
      scheduleAutosave();
      render();
    });

    document.getElementById('acsBtnAddCue')?.addEventListener('click', () => {
      const lastEnd = project.transcript.segments.length ? project.transcript.segments[project.transcript.segments.length - 1].end : 0;
      const cue = { id: `seg_${Date.now()}`, start: lastEnd, end: Number((lastEnd + 3).toFixed(2)), speaker: 'Speaker 1', text: 'New subtitle line', words: [] };
      cue.words = subs.ensureWordTimestamps(cue);
      project.transcript.segments.push(cue);
      scheduleAutosave();
      render();
    });

    const syncCue = (idx) => {
      const seg = project.transcript.segments[idx];
      if (!seg) return;
      seg.words = subs.ensureWordTimestamps(seg);
      project.transcript.text = project.transcript.segments.map((s) => s.text).join(' ');
      scheduleAutosave();
    };
    document.querySelectorAll('.acs-cue-start').forEach((el) => el.addEventListener('change', () => { project.transcript.segments[Number(el.dataset.idx)].start = Math.max(0, Number(el.value) || 0); syncCue(Number(el.dataset.idx)); }));
    document.querySelectorAll('.acs-cue-end').forEach((el) => el.addEventListener('change', () => { project.transcript.segments[Number(el.dataset.idx)].end = Math.max(0.2, Number(el.value) || 1); syncCue(Number(el.dataset.idx)); }));
    document.querySelectorAll('.acs-cue-speaker').forEach((el) => el.addEventListener('change', () => { project.transcript.segments[Number(el.dataset.idx)].speaker = el.value; syncCue(Number(el.dataset.idx)); }));
    document.querySelectorAll('.acs-cue-text').forEach((el) => el.addEventListener('change', () => { project.transcript.segments[Number(el.dataset.idx)].text = el.value; syncCue(Number(el.dataset.idx)); }));
    document.querySelectorAll('.acs-cue-del').forEach((el) => el.addEventListener('click', () => { project.transcript.segments.splice(Number(el.dataset.idx), 1); scheduleAutosave(); render(); }));

    document.getElementById('acsSubPreset')?.addEventListener('change', (e) => {
      const p = subs.SUBTITLE_PRESETS[e.target.value];
      if (p) {
        project.subtitleStyle = { ...project.subtitleStyle, ...p, preset: e.target.value };
        scheduleAutosave();
        render();
      }
    });
    document.getElementById('acsSubFont')?.addEventListener('change', (e) => { project.subtitleStyle.fontFamily = e.target.value; scheduleAutosave(); });
    document.getElementById('acsSubSize')?.addEventListener('input', (e) => { project.subtitleStyle.fontSize = Number(e.target.value); scheduleAutosave(); });
    document.getElementById('acsSubPosY')?.addEventListener('input', (e) => { project.subtitleStyle.positionY = Number(e.target.value); scheduleAutosave(); });
    document.getElementById('acsSubHighlight')?.addEventListener('input', (e) => { project.subtitleStyle.highlightColor = e.target.value; scheduleAutosave(); });
    document.getElementById('acsSubActiveWord')?.addEventListener('change', (e) => { project.subtitleStyle.highlightActiveWord = e.target.checked; scheduleAutosave(); });

    document.getElementById('acsBtnExportSrt')?.addEventListener('click', () => {
      downloadTextFile(`${project.name.replace(/\W+/g, '_')}.srt`, subs.toSrt(project.transcript.segments));
    });
    document.getElementById('acsBtnExportVtt')?.addEventListener('click', () => {
      downloadTextFile(`${project.name.replace(/\W+/g, '_')}.vtt`, subs.toVtt(project.transcript.segments), 'text/vtt;charset=utf-8');
    });
  }

  function bindHooksClipsEvents() {
    const ai = window.MDY_CLIP_AI_ENGINE;

    document.getElementById('acsBtnGenerateHooks')?.addEventListener('click', async () => {
      const st = document.getElementById('acsHookStatus');
      if (st) st.textContent = 'Generating 7 contextual opening hooks...';
      try {
        const res = await ai.generateAutoHooks({
          transcriptText: project.transcript?.text,
          segments: project.transcript?.segments,
          selectedClip: getActiveClip(),
        });
        project.hooks = res.hooks;
        scheduleAutosave();
        toast(`Generated ${res.hooks.length} hooks (${res.source}).`, 'success');
        render();
      } catch (err) {
        if (st) st.textContent = err.message;
        toast(err.message, 'error');
      }
    });

    document.querySelectorAll('.acs-hook-edit').forEach((inp) => {
      inp.addEventListener('change', () => {
        project.hooks[Number(inp.dataset.idx)].text = inp.value;
        scheduleAutosave();
      });
    });

    document.querySelectorAll('.acs-hook-apply').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        const h = project.hooks[idx];
        if (!h) return;
        project.hooks.forEach((x, i) => { x.applied = i === idx; });
        const clip = getActiveClip();
        if (clip) clip.suggestedHook = h.text;
        const oTrack = project.editor.tracks.find((t) => t.id === 'trk_overlay');
        if (oTrack) {
          oTrack.clips = [{
            id: window.MDY_CLIP_PROJECTS.uid('hook'),
            name: `Hook: ${h.text.slice(0, 22)}`,
            text: h.text,
            start: 0,
            duration: 3.5,
            posX: 0,
            posY: -26,
            scale: 1,
            rotation: 0,
            opacity: 1,
            speed: 1,
            volume: 1,
            animation: 'slideUp',
            keyframes: [],
          }];
        }
        scheduleAutosave();
        toast('Applied hook as text overlay on timeline.', 'success');
        render();
      });
    });

    document.getElementById('acsBtnDetectClips')?.addEventListener('click', async () => {
      const st = document.getElementById('acsClipStatus');
      if (st) st.textContent = 'Analyzing transcript & boundaries for high-impact clips...';
      try {
        const dur = project.sourceMedia?.duration || (project.transcript?.segments?.slice(-1)[0]?.end) || 30;
        const res = await ai.detectAutoClips({
          mediaDuration: dur,
          segments: project.transcript?.segments || [],
          silenceIntervals: project.editor.silenceIntervals || [],
        });
        project.clips = res.clips;
        if (res.clips[0]) project.activeClipId = res.clips[0].clipId;
        rebuildTimelineTracksFromClip();
        scheduleAutosave();
        toast(`Found ${res.clips.length} validated clip highlight(s) (${res.source}).`, 'success');
        render();
      } catch (err) {
        if (st) st.textContent = err.message;
        toast(err.message, 'error');
      }
    });

    document.querySelectorAll('.acs-clip-start').forEach((inp) => {
      inp.addEventListener('change', () => {
        const c = project.clips[Number(inp.dataset.idx)];
        if (!c) return;
        const maxD = project.sourceMedia?.duration || 3600;
        c.startTime = Math.max(0, Math.min(c.endTime - 1, Math.min(maxD - 1, Number(inp.value) || 0)));
        c.duration = Number((c.endTime - c.startTime).toFixed(2));
        scheduleAutosave();
        render();
      });
    });
    document.querySelectorAll('.acs-clip-end').forEach((inp) => {
      inp.addEventListener('change', () => {
        const c = project.clips[Number(inp.dataset.idx)];
        if (!c) return;
        const maxD = project.sourceMedia?.duration || 3600;
        c.endTime = Math.max(c.startTime + 1, Math.min(maxD, Number(inp.value) || c.startTime + 5));
        c.duration = Number((c.endTime - c.startTime).toFixed(2));
        scheduleAutosave();
        render();
      });
    });
    document.querySelectorAll('.acs-clip-select').forEach((btn) => {
      btn.addEventListener('click', () => {
        project.activeClipId = btn.dataset.cid;
        rebuildTimelineTracksFromClip();
        scheduleAutosave();
        render();
      });
    });
    document.querySelectorAll('.acs-clip-open-editor').forEach((btn) => {
      btn.addEventListener('click', () => {
        project.activeClipId = btn.dataset.cid;
        rebuildTimelineTracksFromClip();
        activeTab = 'editor';
        playheadSec = 0;
        render();
      });
    });
  }

  function bindEditorEvents() {
    const ed = project.editor;
    const selTrack = selectedTrackClip ? ed.tracks.find((t) => t.id === selectedTrackClip.trackId) : ed.tracks[0];
    const selClip = (selTrack?.clips || []).find((c) => c.id === selectedTrackClip?.clipId) || selTrack?.clips?.[0] || null;

    document.getElementById('acsAspectSelect')?.addEventListener('change', (e) => {
      pushUndoSnapshot();
      ed.aspectRatio = e.target.value;
      scheduleAutosave();
      drawPreviewFrame();
    });
    document.getElementById('acsBtnSafeZones')?.addEventListener('click', () => {
      ed.safeZones = !ed.safeZones;
      render();
    });
    document.getElementById('acsBtnFullscreen')?.addEventListener('click', () => {
      const stage = document.getElementById('acsStageWrap');
      if (stage?.requestFullscreen) stage.requestFullscreen().catch(() => {});
    });
    document.getElementById('acsBtnPlayToggle')?.addEventListener('click', togglePreviewPlay);
    document.getElementById('acsBtnFaceTrack')?.addEventListener('click', runSmartFaceTrack);

    // Inspector bindings
    const bindRange = (id, fn) => {
      document.getElementById(id)?.addEventListener('input', (e) => {
        fn(Number(e.target.value));
        scheduleAutosave();
        drawPreviewFrame();
      });
    };
    if (selClip) {
      bindRange('acsInspPosX', (v) => { selClip.posX = v; });
      bindRange('acsInspPosY', (v) => { selClip.posY = v; });
      bindRange('acsInspScale', (v) => { selClip.scale = v; });
      bindRange('acsInspRot', (v) => { selClip.rotation = v; });
      bindRange('acsInspCropX', (v) => { ed.cropFocusX = v; });
      bindRange('acsInspCropY', (v) => { ed.cropFocusY = v; });
      bindRange('acsInspSpeed', (v) => { selClip.speed = v; });
      bindRange('acsInspOpacity', (v) => { selClip.opacity = v; });
      bindRange('acsInspVol', (v) => { ed.audioVolume = v; if (sourceVideoEl) sourceVideoEl.volume = Math.min(1, v); });
      bindRange('acsColBright', (v) => { ed.color.brightness = v; });
      bindRange('acsColContrast', (v) => { ed.color.contrast = v; });
      bindRange('acsColSat', (v) => { ed.color.saturation = v; });

      document.getElementById('acsInspTrans')?.addEventListener('change', (e) => { ed.transition = e.target.value; scheduleAutosave(); });
      document.getElementById('acsChkAutoZoom')?.addEventListener('change', (e) => { ed.autoZoom = e.target.checked; scheduleAutosave(); drawPreviewFrame(); });
      document.getElementById('acsChkSilence')?.addEventListener('change', (e) => { ed.silenceRemoval = e.target.checked; scheduleAutosave(); });
      document.getElementById('acsChkIntro')?.addEventListener('change', (e) => {
        ed.introEnabled = e.target.checked;
        if (ed.introEnabled && !ed.introText) ed.introText = project.name;
        scheduleAutosave();
        drawPreviewFrame();
      });
      document.getElementById('acsChkOutro')?.addEventListener('change', (e) => {
        ed.outroEnabled = e.target.checked;
        if (ed.outroEnabled && !ed.outroText) ed.outroText = 'Follow for more';
        scheduleAutosave();
        drawPreviewFrame();
      });
      document.getElementById('acsBtnAddKeyframe')?.addEventListener('click', () => {
        pushUndoSnapshot();
        selClip.keyframes = selClip.keyframes || [];
        selClip.keyframes.push({ time: Number(playheadSec.toFixed(2)), scale: selClip.scale || 1, posX: selClip.posX || 0, posY: selClip.posY || 0 });
        scheduleAutosave();
        toast(`Added keyframe at ${fmtTime(playheadSec)}`, 'success');
        render();
      });

      const bgmInp = document.getElementById('acsBgmInput');
      document.getElementById('acsBtnAddBgm')?.addEventListener('click', () => bgmInp?.click());
      bgmInp?.addEventListener('change', () => {
        const f = bgmInp.files?.[0];
        if (!f) return;
        bgMusicFile = f;
        if (!bgMusicAudioEl) bgMusicAudioEl = new Audio();
        bgMusicAudioEl.src = URL.createObjectURL(f);
        rebuildTimelineTracksFromClip();
        toast(`Added background audio: ${f.name}`, 'success');
        render();
      });
    }

    // AI Assistant bindings
    document.querySelectorAll('.acs-ai-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const inp = document.getElementById('acsAiPromptInput');
        if (inp) inp.value = chip.dataset.prompt;
      });
    });
    document.getElementById('acsBtnAskAi')?.addEventListener('click', async () => {
      const inp = document.getElementById('acsAiPromptInput');
      const prompt = (inp?.value || '').trim();
      if (!prompt) return toast('Enter an AI editing command first.', 'warn');
      try {
        pendingProposal = await window.MDY_CLIP_AI_ENGINE.proposeAssistantEdits({
          instruction: prompt,
          clip: getActiveClip(),
          editorState: project.editor,
        });
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    document.getElementById('acsBtnConfirmProposal')?.addEventListener('click', () => applyAssistantProposal(pendingProposal));
    document.getElementById('acsBtnDiscardProposal')?.addEventListener('click', () => { pendingProposal = null; render(); });

    // Timeline toolbar bindings
    document.getElementById('acsTlUndo')?.addEventListener('click', undoEdit);
    document.getElementById('acsTlRedo')?.addEventListener('click', redoEdit);
    document.getElementById('acsTlSnap')?.addEventListener('click', () => { snapEnabled = !snapEnabled; render(); });
    document.getElementById('acsTlZoom')?.addEventListener('input', (e) => { timelineZoom = Number(e.target.value); render(); });
    document.getElementById('acsTlAddText')?.addEventListener('click', () => {
      pushUndoSnapshot();
      const oTrack = ed.tracks.find((t) => t.id === 'trk_overlay');
      if (oTrack) {
        oTrack.clips.push({
          id: window.MDY_CLIP_PROJECTS.uid('txt'),
          name: 'Text Overlay',
          text: 'Key Takeaway',
          start: Number(playheadSec.toFixed(2)),
          duration: 3.0,
          posX: 0,
          posY: -22,
          scale: 1,
          rotation: 0,
          opacity: 1,
          speed: 1,
          volume: 1,
          animation: 'fade',
          keyframes: [],
        });
        scheduleAutosave();
        render();
      }
    });
    document.getElementById('acsTlSplit')?.addEventListener('click', () => {
      if (!selTrack || !selClip || selTrack.locked) return;
      if (playheadSec <= selClip.start + 0.2 || playheadSec >= selClip.start + selClip.duration - 0.2) {
        toast('Move playhead inside the selected clip to split.', 'warn');
        return;
      }
      pushUndoSnapshot();
      const firstDur = Number((playheadSec - selClip.start).toFixed(2));
      const secondDur = Number((selClip.duration - firstDur).toFixed(2));
      selClip.duration = firstDur;
      selTrack.clips.push({
        ...JSON.parse(JSON.stringify(selClip)),
        id: window.MDY_CLIP_PROJECTS.uid('split'),
        name: `${selClip.name} (2)`,
        start: Number(playheadSec.toFixed(2)),
        duration: secondDur,
      });
      scheduleAutosave();
      render();
      toast(`Split clip at ${fmtTime(playheadSec)}`, 'success');
    });

    // Track visibility & lock
    document.querySelectorAll('.acs-trk-vis').forEach((b) => {
      b.addEventListener('click', () => {
        const tr = ed.tracks.find((t) => t.id === b.dataset.tid);
        if (tr) { tr.visible = !tr.visible; scheduleAutosave(); render(); }
      });
    });
    document.querySelectorAll('.acs-trk-lock').forEach((b) => {
      b.addEventListener('click', () => {
        const tr = ed.tracks.find((t) => t.id === b.dataset.tid);
        if (tr) { tr.locked = !tr.locked; scheduleAutosave(); render(); }
      });
    });

    // Ruler scrub
    const ruler = document.getElementById('acsRuler');
    const scrollEl = document.getElementById('acsTrackScroll');
    ruler?.addEventListener('pointerdown', (e) => {
      const scrub = (ev) => {
        const rect = scrollEl.getBoundingClientRect();
        const x = ev.clientX - rect.left + scrollEl.scrollLeft;
        seekPlayhead(x / (45 * timelineZoom));
      };
      scrub(e);
      const onUp = () => { window.removeEventListener('pointermove', scrub); window.removeEventListener('pointerup', onUp); };
      window.addEventListener('pointermove', scrub);
      window.addEventListener('pointerup', onUp);
    });

    // Clip drag & trim
    document.querySelectorAll('.acs-tl-clip').forEach((el) => {
      el.addEventListener('pointerdown', (e) => {
        const tid = el.dataset.tid;
        const cid = el.dataset.cid;
        const tr = ed.tracks.find((t) => t.id === tid);
        const c = tr?.clips?.find((x) => x.id === cid);
        if (!tr || !c) return;
        selectedTrackClip = { trackId: tid, clipId: cid };
        if (tr.locked) { render(); return; }

        const edge = e.target.dataset?.edge || null;
        const startX = e.clientX;
        const origStart = c.start;
        const origDur = c.duration;
        const pxPerSec = 45 * timelineZoom;
        let moved = false;

        const onMove = (ev) => {
          const dSec = (ev.clientX - startX) / pxPerSec;
          if (Math.abs(dSec) > 0.05) moved = true;
          if (edge === 'left') {
            const nextStart = Math.max(0, origStart + dSec);
            const delta = nextStart - origStart;
            if (origDur - delta >= 0.4) {
              c.start = Number(nextStart.toFixed(2));
              c.duration = Number((origDur - delta).toFixed(2));
            }
          } else if (edge === 'right') {
            c.duration = Number(Math.max(0.4, origDur + dSec).toFixed(2));
          } else {
            let nextS = Math.max(0, origStart + dSec);
            if (snapEnabled && Math.abs(nextS - playheadSec) < 0.25) nextS = playheadSec;
            c.start = Number(nextS.toFixed(2));
          }
          el.style.left = `${Math.round(c.start * pxPerSec)}px`;
          el.style.width = `${Math.max(26, Math.round(c.duration * pxPerSec))}px`;
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          if (moved) {
            pushUndoSnapshot();
            scheduleAutosave();
          }
          render();
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    });
  }

  function bindExportEvents() {
    const subs = window.MDY_CLIP_SUBTITLES;
    const clip = getActiveClip();

    document.getElementById('acsBtnRenderServer')?.addEventListener('click', startServerFfmpegExport);
    document.getElementById('acsBtnRenderBrowser')?.addEventListener('click', runBrowserFallbackExport);
    document.getElementById('acsExpSrtBtn')?.addEventListener('click', () => {
      downloadTextFile(`${(clip?.title || project.name).replace(/\W+/g, '_')}.srt`, subs.toSrt(project.transcript.segments, clip?.startTime || 0, clip?.endTime || Infinity));
    });
    document.getElementById('acsExpVttBtn')?.addEventListener('click', () => {
      downloadTextFile(`${(clip?.title || project.name).replace(/\W+/g, '_')}.vtt`, subs.toVtt(project.transcript.segments, clip?.startTime || 0, clip?.endTime || Infinity), 'text/vtt;charset=utf-8');
    });
    document.getElementById('acsExpProjBtn')?.addEventListener('click', () => {
      window.MDY_CLIP_PROJECTS.exportMdyClipsFile(project);
    });
    document.querySelectorAll('.acs-job-cancel').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await fetch(`/api/v1/clips/render/${encodeURIComponent(btn.dataset.jid)}/cancel`, { method: 'POST' }).catch(() => {});
        toast('Cancelled render job.', 'info');
        render();
      });
    });
  }

  async function init() {
    if (!window.MDY_CLIP_PROJECTS) return;
    if (!initialized) {
      initialized = true;
      projectsList = await window.MDY_CLIP_PROJECTS.listProjects();
      const lastId = window.MDY_CLIP_PROJECTS.getLastActiveProjectId();
      if (lastId) project = await window.MDY_CLIP_PROJECTS.getProject(lastId);
      if (!project && projectsList.length > 0) project = projectsList[0];
      if (!project) {
        project = window.MDY_CLIP_PROJECTS.createEmptyProject('Untitled Clip Project');
        project = await window.MDY_CLIP_PROJECTS.saveProject(project);
        projectsList = await window.MDY_CLIP_PROJECTS.listProjects();
      }
      // Load existing render history from Node server if available
      fetch('/api/v1/clips/renders')
        .then((r) => r.ok ? r.json() : null)
        .then((d) => { if (d && Array.isArray(d.jobs)) { renderJobs = d.jobs; if (activeTab === 'export') render(); } })
        .catch(() => {});
    }
    render();
  }

  function suspend() {
    pausePreview();
  }

  return { init, render, suspend };
})();
