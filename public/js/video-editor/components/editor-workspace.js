'use strict';

/**
 * MDY Video Editor Pro — Complete Premiere-Inspired Browser NLE Workspace
 * Connects Multi-Track Timeline, Source/Program Monitors, Lumetri Color + Curves + Scopes + .cube LUTs,
 * AI-Assisted Reference Photo Color Match, Multi-Property Bezier Keyframes, Pen/Bezier Masks,
 * ZNCC Motion Tracking, Optical Stabilization, .mdes Archive Save/Open/Relink,
 * Centralized Cloud/FTP/MCP Connections, and Capability-Probed Local Export.
 */
window.MDY_VIDEO_EDITOR_PRO = (function () {
  const tc = window.MDY_TIMECODE;
  const storage = window.MDY_PROJECT_STORAGE;
  const mdes = window.MDY_MDES_FORMAT;
  const cloud = window.MDY_CLOUD_CONNECTIONS;
  const audio = window.MDY_AUDIO_ENGINE;
  const kf = window.MDY_KEYFRAME_ENGINE;
  const cg = window.MDY_COLOR_GRADING;
  const cm = window.MDY_COLOR_MATCH;
  const maskEngine = window.MDY_MASK_ENGINE;
  const tracker = window.MDY_MOTION_TRACKER;
  const stabEngine = window.MDY_STABILIZATION_ENGINE;
  const compositor = window.MDY_RENDER_COMPOSITOR;
  const playback = window.MDY_PLAYBACK_ENGINE;
  const timeline = window.MDY_TIMELINE_ENGINE;
  const exporter = window.MDY_EXPORT_ENGINE;

  let timelineZoom = 1.0;
  let isDraggingPlayhead = false;
  let isSnappingEnabled = true;
  let activeTool = 'select'; // 'select' | 'track-select' | 'ripple' | 'razor' | 'slip' | 'hand' | 'mask' | 'type' | 'zoom' | 'track'
  let workspaceMode = 'editing'; // 'assembly' | 'editing' | 'color' | 'effects' | 'audio'
  let monitorLayout = 'dual'; // 'dual' | 'program' | 'source'
  let activeMonitorTab = 'program';
  let activeInspectorTab = 'controls'; // 'controls' | 'color' | 'mask' | 'track' | 'stab' | 'audio'
  let activeConnProvider = 'gdrive'; // 'gdrive' | 'onedrive' | 'ftp' | 'mcp'
  let scopeMode = 'waveform'; // 'waveform' | 'parade' | 'vectorscope'
  let activeCurveChannel = 'master';
  let compareWipeEnabled = false;
  let compareSplitX = 0.5;
  let bypassGradeEnabled = false;
  let safeMarginsEnabled = false;
  let isLooping = false;
  let previewRes = 1.0;
  let previewZoom = 'fit';
  let mediaViewMode = 'grid'; // 'grid' | 'list'
  let mediaTypeFilter = 'all'; // 'all' | 'video' | 'audio' | 'image'
  let shuttleSpeedIdx = 0; // -3..3 for J/K/L
  let mobileDrawer = 'none'; // 'none' | 'sidebar' | 'inspector'
  let selectedMaskId = null;
  let selectedVertexIdx = -1;
  let activeTrackBox = { x: 0.5, y: 0.5, w: 0.14, h: 0.14 };
  let isTrackingCancelRequested = false;
  let isStabCancelRequested = false;
  let sourceState = { mediaId: null, inPoint: 0, outPoint: 5, duration: 5 };
  let sourceLoadSeq = 0;
  let activeDraggedMedia = null;
  let selectedMediaId = null;
  let suppressMediaClickUntil = 0;
  let refMatchState = { refName: '', refStats: null, targetStats: null, generated: null, intensity: 100 };
  let activeFileHandle = null;
  let autosaveTimer = null;
  let vuRafId = null;
  let isInitialized = false;

  const SVG_ICONS = {
    back: '<polyline points="15 18 9 12 15 6"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
    package: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    undo: '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
    redo: '<polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>',
    cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
    keyboard: '<rect x="2" y="4" width="20" height="16" rx="2"/><line x1="6" y1="8" x2="6.01" y2="8"/><line x1="10" y1="8" x2="10.01" y2="8"/><line x1="14" y1="8" x2="14.01" y2="8"/><line x1="18" y1="8" x2="18.01" y2="8"/><line x1="8" y1="16" x2="16" y2="16"/>',
    export: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    play: '<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="4" width="4" height="16" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" fill="currentColor" stroke="none"/>',
    stepBack: '<polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5"/>',
    stepFwd: '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/>',
    loop: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
    fullscreen: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
    cursor: '<path d="M5 3l14 9-6 2-3 6z"/>',
    razor: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>',
    ripple: '<polyline points="17 18 22 12 17 6"/><polyline points="7 6 2 12 7 18"/><line x1="12" y1="4" x2="12" y2="20"/>',
    trackSelect: '<polyline points="9 6 15 12 9 18"/><polyline points="4 6 10 12 4 18"/>',
    slip: '<polyline points="8 7 3 12 8 17"/><polyline points="16 7 21 12 16 17"/><line x1="3" y1="12" x2="21" y2="12"/>',
    hand: '<path d="M18 11V6a2 2 0 0 0-4 0v4"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8l-1.5-1.5a2 2 0 0 0-2.83 2.83L7 21h9a4 4 0 0 0 4-4v-6a2 2 0 0 0-2-2z"/>',
    pen: '<path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/>',
    type: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
    zoom: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    paste: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/>',
    dup: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    magnet: '<path d="M6 15v-5a6 6 0 1 1 12 0v5"/><path d="M6 15v3h3v-3"/><path d="M15 15v3h3v-3"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    mute: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    wipe: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="3" x2="12" y2="21"/>',
    safe: '<rect x="3" y="3" width="18" height="18" rx="1"/><rect x="7" y="7" width="10" height="10" rx="1"/>',
    diamond: '<polygon points="12 3 21 12 12 21 3 12 12 3"/>',
    close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  };

  function ico(name, size = 13) {
    const body = SVG_ICONS[name] || '';
    return `<svg class="ve-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function notify(msg, type = 'info') {
    if (window.MDY_STUDIO && typeof window.MDY_STUDIO.showToast === 'function') {
      window.MDY_STUDIO.showToast(msg, type);
    }
  }

  function formatFileSize(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / Math.pow(1024, idx)).toFixed(1)} ${units[idx]}`;
  }

  function detectMediaType(file) {
    if (!file) return null;
    const name = (file.name || '').toLowerCase();
    const type = (file.type || '').toLowerCase();
    if (type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|avi|3gp|flv)$/i.test(name)) return 'video';
    if (type.startsWith('audio/') || /\.(mp3|wav|aac|m4a|ogg|flac|m4r|wma)$/i.test(name)) return 'audio';
    if (type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|svg|bmp|avif)$/i.test(name)) return 'image';
    return null;
  }

  function generateFallbackThumbnail(type, name) {
    const isVid = type === 'video';
    const isAud = type === 'audio';
    const accent = isVid ? '#2d8ceb' : isAud ? '#24a168' : '#d49a3a';
    const badge = isVid ? 'VID' : isAud ? 'AUD' : 'IMG';
    const label = escHtml((name || type).slice(0, 18));
    const glyph = isVid
      ? '<polygon points="75,30 91,38 75,46" fill="#e5e5e5"/>'
      : isAud
        ? '<rect x="70" y="34" width="3" height="10" fill="#e5e5e5"/><rect x="76" y="29" width="3" height="18" fill="#e5e5e5"/><rect x="82" y="32" width="3" height="14" fill="#e5e5e5"/><rect x="88" y="35" width="3" height="8" fill="#e5e5e5"/>'
        : '<rect x="70" y="30" width="20" height="15" rx="1" fill="none" stroke="#e5e5e5" stroke-width="1.8"/><circle cx="76" cy="35" r="2" fill="#e5e5e5"/>';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" viewBox="0 0 160 90">
      <rect width="160" height="90" fill="#161616" />
      <rect x="0" y="0" width="160" height="3" fill="${accent}" />
      <circle cx="80" cy="38" r="18" fill="${accent}" opacity="0.16" stroke="${accent}" stroke-width="1" />
      ${glyph}
      <text x="80" y="66" font-family="sans-serif" font-size="8" font-weight="700" text-anchor="middle" fill="${accent}">${badge}</text>
      <text x="80" y="79" font-family="sans-serif" font-size="9" text-anchor="middle" fill="rgba(255,255,255,0.72)">${label}</text>
    </svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  async function init() {
    const root = document.getElementById('tool_video_editor');
    if (!root) return;
    if (isInitialized) {
      try { playback.renderCurrentFrame(); } catch (_) {}
      return;
    }
    isInitialized = true;

    buildWorkspaceHtml(root);

    let project = null;
    try {
      const projects = await storage.listProjects();
      if (projects.length > 0) {
        project = await storage.getProject(projects[0].id);
      }
    } catch (_) {}

    if (!project) {
      project = timeline.createDefaultProject('MDY Studio Sequence', '16:9');
    }

    timeline.setProject(project);
    const canvas = document.getElementById('vePreviewCanvas');
    playback.init(canvas, project);
    updateCanvasDimensions(project.aspectRatio || '16:9');

    await restoreProjectMediaElements(project);

    setupToolbar();
    setupWorkspaceSwitcher();
    setupMobileDrawer();
    setupSplitter();
    setupSidebarTabs();
    setupMediaLibrary();
    setupAudioLibrary();
    setupTextLibrary();
    setupEffectsLibrary();
    setupConnectionsPanel();
    setupStorageTab();
    setupMonitorArea();
    setupInspectorTabs();
    setupColorWheelsDeck();
    setupTimeline();
    setupMdesModal();
    setupExportModal();
    setupShortcutsModal();
    updateStorageIndicator();
    refreshMissingMediaBanner();

    timeline.on('change', onProjectChanged);
    timeline.on('select', onClipSelected);
    playback.on('timeupdate', onPlaybackTimeUpdate);
    playback.on('framerender', onFrameRendered);
    playback.on('play', () => {
      syncPlayPauseButton();
      startVuMeterLoop();
    });
    playback.on('pause', () => {
      syncPlayPauseButton();
      stopVuMeterLoop();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) suspend();
    });

    setWorkspaceMode(workspaceMode);
    renderTimelineUI();
    renderColorFilmstrip();
    updateInspectorUI(timeline.getSelectedClip());
    syncColorDeckFromClip(timeline.getSelectedClip());
  }

  function isSourceMonitorPlayable() {
    const vid = document.getElementById('veSourceVideo');
    return Boolean(vid && !vid.classList.contains('hidden') && (vid.currentSrc || vid.getAttribute('src')));
  }

  function pauseSourceMonitorVideo() {
    const vid = document.getElementById('veSourceVideo');
    if (vid && !vid.paused) {
      try { vid.pause(); } catch (_) {}
    }
  }

  function syncPlayPauseButton() {
    const ppBtn = document.getElementById('veBtnPlayPause');
    if (!ppBtn) return;
    const vid = document.getElementById('veSourceVideo');
    const playing = (activeMonitorTab === 'source' && isSourceMonitorPlayable())
      ? Boolean(vid && !vid.paused && !vid.ended)
      : playback.getIsPlaying();
    ppBtn.innerHTML = playing ? ico('pause', 13) : ico('play', 13);
  }

  function toggleActiveMonitorPlay() {
    const vid = document.getElementById('veSourceVideo');
    if (activeMonitorTab === 'source' && isSourceMonitorPlayable()) {
      if (playback.getIsPlaying()) playback.pause();
      if (vid.paused || vid.ended) {
        if (vid.ended) {
          try { vid.currentTime = 0; } catch (_) {}
        }
        vid.play().catch((err) => {
          vid.muted = true;
          vid.play().catch(() => {
            notify(`Cannot play source video: ${err?.message || 'format unsupported'}`, 'warn');
          });
        });
      } else {
        vid.pause();
      }
      syncPlayPauseButton();
      return;
    }
    pauseSourceMonitorVideo();
    playback.togglePlay();
    syncPlayPauseButton();
  }

  function ensureOffscreenMediaPool() {
    let pool = document.getElementById('veOffscreenMediaPool');
    if (!pool) {
      pool = document.createElement('div');
      pool.id = 'veOffscreenMediaPool';
      pool.setAttribute('aria-hidden', 'true');
      pool.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0.001;overflow:hidden;pointer-events:none;z-index:-1;';
      const host = document.getElementById('veWorkspaceRoot') || document.body;
      host.appendChild(pool);
    }
    return pool;
  }

  function attachVideoToMediaPool(v, mediaId, thumbUrl) {
    if (!v) return;
    v.dataset.veMediaId = mediaId;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', 'true');
    v.playsInline = true;
    v.muted = true;
    v.preload = 'auto';
    if (thumbUrl) {
      const tImg = new Image();
      tImg.src = thumbUrl;
      tImg.onload = () => { try { playback.renderCurrentFrame(); } catch (_) {} };
      v._thumbImg = tImg;
    }
    if (!v._veFrameHooksBound) {
      v._veFrameHooksBound = true;
      const rerender = () => { try { playback.renderCurrentFrame(); } catch (_) {} };
      v.addEventListener('loadedmetadata', rerender);
      v.addEventListener('loadeddata', rerender);
      v.addEventListener('canplay', rerender);
      v.addEventListener('seeked', rerender);
    }
    const pool = ensureOffscreenMediaPool();
    if (v.parentNode !== pool) pool.appendChild(v);
  }

  async function restoreProjectMediaElements(project) {
    if (!project || !project.mediaLibrary) return;
    for (const item of project.mediaLibrary) {
      let blob = null;
      try { blob = await storage.getMediaBlob(item.id); } catch (_) {}
      if (blob) {
        const url = URL.createObjectURL(blob);
        item.url = url;
        item.missing = false;
        createAndRegisterMediaElement(item.id, item.type, url, item.thumbUrl);
      } else if (item.url && !item.url.startsWith('blob:')) {
        item.missing = false;
        createAndRegisterMediaElement(item.id, item.type, item.url, item.thumbUrl);
      } else {
        item.missing = true;
      }
    }
  }

  function createAndRegisterMediaElement(mediaId, type, url, thumbUrl = '') {
    if (type === 'video') {
      const v = document.createElement('video');
      v.src = url;
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      if (url && !url.startsWith('blob:')) v.crossOrigin = 'anonymous';
      attachVideoToMediaPool(v, mediaId, thumbUrl);
      try { v.load(); } catch (_) {}
      playback.registerMediaElement(mediaId, v);
    } else if (type === 'image') {
      const img = new Image();
      img.src = url;
      if (url && !url.startsWith('blob:')) img.crossOrigin = 'anonymous';
      img.onload = () => playback.renderCurrentFrame();
      playback.registerMediaElement(mediaId, img);
    } else if (type === 'audio') {
      fetch(url)
        .then(r => r.arrayBuffer())
        .then(buf => audio.decodeAudioData(mediaId, buf))
        .catch(() => {});
    }
  }

  function onProjectChanged(project) {
    playback.setProject(project);
    renderTimelineUI();
    renderColorFilmstrip();
    updateInspectorUI(timeline.getSelectedClip());
    syncColorDeckFromClip(timeline.getSelectedClip());
    scheduleAutosave();
  }

  function onClipSelected(clip) {
    selectedVertexIdx = -1;
    if (clip && Array.isArray(clip.masks) && clip.masks.length > 0 && !clip.masks.some(m => m.id === selectedMaskId)) {
      selectedMaskId = clip.masks[0].id;
    }
    renderTimelineUI();
    renderColorFilmstrip();
    updateInspectorUI(clip);
    syncColorDeckFromClip(clip);
    drawProgramOverlay();
  }

  function onPlaybackTimeUpdate(currentTime) {
    updatePlayheadUI(currentTime);
    drawProgramOverlay();
  }

  function onFrameRendered({ canvas }) {
    drawProgramOverlay();
    if ((activeInspectorTab === 'color' || workspaceMode === 'color') && cg && canvas) {
      updateScopesCanvas(canvas);
    }
  }

  function scheduleAutosave() {
    if (autosaveTimer) clearTimeout(autosaveTimer);
    const saveIndicator = document.getElementById('veAutosaveIndicator');
    if (saveIndicator) saveIndicator.textContent = 'Saving...';
    autosaveTimer = setTimeout(async () => {
      const p = timeline.getProject();
      if (p) {
        await storage.saveProject(p);
        if (saveIndicator) saveIndicator.textContent = 'Saved';
      }
    }, 1200);
  }

  // ========================================================================
  // DOM LAYOUT
  // ========================================================================
  function buildWorkspaceHtml(container) {
    container.innerHTML = `
      <div class="ve-workspace" id="veWorkspaceRoot" data-ws="${escHtml(workspaceMode)}" data-mobile-drawer="none">
        <!-- 1. TOP PREMIERE WORKSPACE BAR -->
        <header class="ve-toolbar">
          <div class="ve-brand-section">
            <button type="button" class="ve-btn-sm" onclick="window.MDY_STUDIO && window.MDY_STUDIO.closeTool ? window.MDY_STUDIO.closeTool('video') : history.back()" title="Exit Studio">${ico('back', 12)}<span>Exit</span></button>
            <span class="ve-mark"><span class="ve-mark-dot"></span><span>MDY STUDIO</span></span>
            <input type="text" id="veProjectNameInput" class="ve-project-name" value="MDY Studio Sequence" title="Project Name" />
            <span id="veAutosaveIndicator" class="ve-status-pill">Saved</span>
            <span id="veStorageIndicator" class="ve-status-pill" title="Local IndexedDB usage">0 B</span>
            <span class="ve-divider-v"></span>
            <button type="button" class="ve-btn-sm" id="veBtnSaveMdes" title="Save Editable Project (.mdes)">${ico('save', 12)}<span>Save</span></button>
            <button type="button" class="ve-btn-sm" id="veBtnSavePackageModal" title="Collect & Package (.mdes)">${ico('package', 12)}<span>Package</span></button>
            <button type="button" class="ve-btn-sm" id="veBtnOpenMdes" title="Open .mdes or .mdyproj">${ico('folder', 12)}<span>Open</span></button>
            <input type="file" id="veMdesFileInput" accept=".mdes,.zip,.mdyproj,.json" class="hidden" />
            <button type="button" class="ve-btn-icon" id="veBtnUndo" title="Undo (Ctrl+Z)">${ico('undo', 13)}</button>
            <button type="button" class="ve-btn-icon" id="veBtnRedo" title="Redo (Ctrl+Y)">${ico('redo', 13)}</button>
            <select id="veAspectRatioSelect" class="ve-select-sm" title="Sequence Aspect Ratio">
              <option value="16:9">16:9 HD</option>
              <option value="9:16">9:16 Vertical</option>
              <option value="1:1">1:1 Square</option>
              <option value="4:5">4:5 Portrait</option>
              <option value="21:9">21:9 Cinema</option>
            </select>
            <select id="veFpsSelect" class="ve-select-sm" title="Sequence Frame Rate">
              <option value="24">24 fps</option>
              <option value="30" selected>30 fps</option>
              <option value="60">60 fps</option>
            </select>
          </div>

          <nav class="ve-workspace-switcher" id="veWorkspaceSwitcher" aria-label="Studio Workspaces">
            <button type="button" class="ve-ws-tab" data-ws="assembly">Assembly</button>
            <button type="button" class="ve-ws-tab active" data-ws="editing">Editing</button>
            <button type="button" class="ve-ws-tab" data-ws="color">Color</button>
            <button type="button" class="ve-ws-tab" data-ws="effects">Effects</button>
            <button type="button" class="ve-ws-tab" data-ws="audio">Audio</button>
            <button type="button" class="ve-ws-tab" data-ws="export">Export</button>
          </nav>

          <div class="ve-toolbar-right">
            <button type="button" class="ve-btn-sm" id="veBtnQuickConnections" title="Cloud / FTP / MCP Connections">${ico('cloud', 12)}<span>Cloud</span></button>
            <button type="button" class="ve-btn-icon" id="veBtnShortcutsHelp" title="Keyboard Shortcuts">${ico('keyboard', 13)}</button>
            <button type="button" class="ve-btn-export" id="veBtnOpenExport">${ico('export', 12)}<span>Export</span></button>
          </div>
        </header>

        <!-- 2. MAIN UPPER QUADRANT: PROJECT BIN | DUAL MONITORS | INSPECTOR -->
        <div class="ve-main-area">
          <!-- LEFT PROJECT & ASSET BROWSER -->
          <aside class="ve-sidebar" id="veLeftSidebar">
            <nav class="ve-sidebar-tabs">
              <button type="button" class="ve-tab-btn active" data-tab="media">${ico('folder', 12)}<span>Media</span></button>
              <button type="button" class="ve-tab-btn" data-tab="effects"><span>Effects</span></button>
              <button type="button" class="ve-tab-btn" data-tab="text">${ico('type', 12)}<span>Titles</span></button>
              <button type="button" class="ve-tab-btn" data-tab="audio"><span>Audio</span></button>
              <button type="button" class="ve-tab-btn" data-tab="connections">${ico('cloud', 12)}<span>Cloud</span></button>
              <button type="button" class="ve-tab-btn" data-tab="storage"><span>Project</span></button>
            </nav>

            <div class="ve-sidebar-content">
              <!-- MEDIA BIN -->
              <div id="veTabPane_media" class="ve-tab-pane">
                <div id="veMissingMediaBanner" class="hidden mb-2 p-2 rounded border border-[#e05252] bg-[#2a1717] text-[11px]">
                  <div class="font-bold text-[#f08a8a] mb-1">Offline / Missing Media Detected</div>
                  <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnOpenRelinkModal">Relink Missing Files</button>
                </div>
                <button type="button" class="ve-btn-primary w-full mb-2" id="veBtnImportMedia">
                  + Import Local Media
                </button>
                <div class="ve-upload-zone" id="veMediaDropZone">
                  <div class="font-bold text-xs">Drop Video, Audio, or Images</div>
                  <div class="text-[10px] opacity-60">MP4, MOV, M4V, WebM, MP3, WAV, AAC, M4A, JPG, JPEG, PNG, WebP</div>
                </div>
                <input type="file" id="veMediaFileInput" multiple accept="video/*,audio/*,image/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.mp3,.wav,.aac,.m4a,.ogg,.flac,.jpg,.jpeg,.png,.webp,.gif" class="hidden" />

                <div id="veImportProgressBox" class="hidden my-2 p-2 rounded bg-[#181818] border border-[#333333]">
                  <div class="flex justify-between text-[10px] mb-1">
                    <span id="veImportProgressStatus" class="truncate">Importing...</span>
                    <span id="veImportProgressPct" class="font-bold">0%</span>
                  </div>
                  <div class="ve-progress-track"><div id="veImportProgressBar" class="ve-progress-fill" style="width:0%"></div></div>
                </div>

                <div class="ve-media-toolbar">
                  <input type="text" id="veMediaSearchInput" class="ve-input-dark flex-1 min-w-0" placeholder="Filter media bin..." />
                  <select id="veMediaTypeFilter" class="ve-select-sm" title="Filter by media type">
                    <option value="all">All</option>
                    <option value="video">Video</option>
                    <option value="audio">Audio</option>
                    <option value="image">Image</option>
                  </select>
                  <button type="button" class="ve-btn-sm" id="veBtnMediaViewMode" title="Toggle Grid / List view">Grid</button>
                </div>
                <div class="ve-media-grid" id="veMediaLibraryGrid"></div>
              </div>

              <!-- EFFECTS, ADJUSTMENT LAYERS, LUTS & TRANSITIONS -->
              <div id="veTabPane_effects" class="ve-tab-pane hidden space-y-3">
                <div>
                  <div class="ve-group-title">Adjustment & Effect Layers</div>
                  <div class="grid grid-cols-2 gap-1.5">
                    <button type="button" class="ve-preset-card" id="veBtnAddAdjustmentLayer">+ Adjustment Layer</button>
                    <button type="button" class="ve-preset-card" id="veBtnAddEffectsLayer">+ Effects Clip</button>
                  </div>
                </div>
                <div>
                  <div class="ve-group-title">Import 3D / 1D LUT (.cube)</div>
                  <input type="file" id="veCubeLutInput" accept=".cube,.txt" class="hidden" />
                  <button type="button" class="ve-btn-sm w-full justify-center mb-2" id="veBtnImportCubeLut">+ Load .cube LUT File</button>
                  <div id="veLoadedLutsList" class="space-y-1 text-[11px]"></div>
                </div>
                <div>
                  <div class="ve-group-title">Transitions (Apply to Selected)</div>
                  <div class="ve-preset-grid" id="veTransitionsGrid"></div>
                </div>
                <div>
                  <div class="ve-group-title">Filter Looks (Apply to Selected)</div>
                  <div class="ve-preset-grid" id="veFiltersGrid"></div>
                </div>
              </div>

              <!-- TITLES & SUBTITLES -->
              <div id="veTabPane_text" class="ve-tab-pane hidden space-y-2">
                <button type="button" class="ve-preset-card w-full text-left" id="veBtnAddHeadingText">+ Main Title Heading</button>
                <button type="button" class="ve-preset-card w-full text-left" id="veBtnAddLowerThirdText">+ Lower Third Banner</button>
                <button type="button" class="ve-preset-card w-full text-left" id="veBtnAddSubtitleText">+ Subtitle Caption</button>
                <button type="button" class="ve-preset-card w-full text-left" id="veBtnAddBodyText">+ Body Text Block</button>
                <div class="pt-2 border-t border-[#333333]">
                  <div class="ve-group-title">Import Captions</div>
                  <input type="file" id="veSubtitleFileInput" accept=".srt,.vtt" class="hidden" />
                  <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnImportSrt">Import .SRT / .VTT</button>
                </div>
              </div>

              <!-- AUDIO -->
              <div id="veTabPane_audio" class="ve-tab-pane hidden">
                <button type="button" class="ve-btn-sm w-full justify-center mb-2" id="veBtnImportAudioDirect">+ Import Audio File</button>
                <div class="ve-group-title">Built-in SFX Generators</div>
                <div class="space-y-1.5" id="veAudioPresetsList"></div>
              </div>

              <!-- CENTRALIZED CLOUD, FTP/SFTP & MCP CONNECTIONS -->
              <div id="veTabPane_connections" class="ve-tab-pane hidden">
                <div class="flex gap-1 mb-2 flex-wrap" id="veConnProviderTabs">
                  <button type="button" class="ve-btn-sm active" data-provider="gdrive">Drive</button>
                  <button type="button" class="ve-btn-sm" data-provider="onedrive">OneDrive</button>
                  <button type="button" class="ve-btn-sm" data-provider="ftp">FTP/SFTP</button>
                  <button type="button" class="ve-btn-sm" data-provider="mcp">MCP</button>
                </div>
                <div id="veConnectionsBody" class="space-y-2 text-[11px]"></div>
              </div>

              <!-- PROJECT & LOCAL STORAGE -->
              <div id="veTabPane_storage" class="ve-tab-pane hidden space-y-2">
                <div class="ve-section-card text-[11px] space-y-1">
                  <div class="font-bold">Local-First Privacy</div>
                  <div class="opacity-70">All editing, scopes, tracking, and rendering run locally. External uploads only occur when you explicitly connect your own account.</div>
                  <div class="flex justify-between pt-1"><span>Browser Cache:</span><span id="veStorageUsageText" class="font-bold">0 B</span></div>
                  <div class="flex justify-between"><span>Media Assets:</span><span id="veStorageMediaCount" class="font-bold">0 files</span></div>
                </div>
                <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnSaveMdesProjectOnly">Export Project Only (.mdes)</button>
                <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnSaveMdesCollect">Collect & Package (.mdes)</button>
                <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnExportProjectJson">Legacy JSON Backup (.mdyproj)</button>
                <button type="button" class="ve-btn-sm danger w-full justify-center" id="veBtnClearStorageMedia">Clear Media Cache</button>
                <button type="button" class="ve-btn-sm danger w-full justify-center" id="veBtnResetProject">New Empty Project</button>
                <div class="pt-2 border-t border-[#333333]">
                  <div class="ve-group-title">Recent Local Projects</div>
                  <div id="veRecentProjectsList" class="space-y-1 text-[11px]"></div>
                </div>
              </div>
            </div>
          </aside>

          <div class="ve-splitter-v" id="veLeftSplitter" title="Drag to resize Project panel"></div>

          <!-- CENTER DUAL MONITORS (SOURCE & PROGRAM) -->
          <main class="ve-preview-area">
            <div class="ve-monitor-tabs">
              <div class="ve-monitor-tab-group">
                <button type="button" class="ve-monitor-tab" data-monitor="source">Source</button>
                <button type="button" class="ve-monitor-tab active" data-monitor="program">Program</button>
                <select id="veMonitorLayoutSelect" class="ve-select-sm ml-1" title="Monitor Layout">
                  <option value="dual">Dual</option>
                  <option value="program">Program Only</option>
                  <option value="source">Source Only</option>
                </select>
              </div>
              <div class="ve-monitor-actions">
                <select id="veMonitorZoomSelect" class="ve-select-sm" title="Stage Zoom">
                  <option value="fit">Fit</option>
                  <option value="0.5">50%</option>
                  <option value="1">100%</option>
                  <option value="1.5">150%</option>
                </select>
                <select id="vePreviewResSelect" class="ve-select-sm" title="Playback Preview Quality">
                  <option value="1">Full</option>
                  <option value="0.5">1/2</option>
                  <option value="0.25">1/4</option>
                </select>
                <button type="button" class="ve-btn-sm" id="veBtnBypassGrade" title="Bypass All Color Grading">Bypass</button>
                <button type="button" class="ve-btn-sm" id="veBtnToggleBeforeAfter" title="Before / After Grading Wipe">${ico('wipe', 12)}<span>Wipe</span></button>
                <button type="button" class="ve-btn-sm" id="veBtnToggleSafeMargins" title="Toggle Safe Margins">${ico('safe', 12)}<span>Safe</span></button>
              </div>
            </div>

            <div class="ve-canvas-wrapper" id="veCanvasWrapper">
              <!-- Source Monitor Pane -->
              <section class="ve-monitor-pane" id="veSourceMonitorPane">
                <div class="ve-monitor-subhead">
                  <b>SOURCE</b>
                  <span id="veSourceClipTitle" class="truncate">No clip loaded</span>
                </div>
                <div class="ve-source-stage" id="veSourceStage">
                  <div class="ve-source-media-wrap" id="veSourceMediaWrap">
                    <video id="veSourceVideo" class="ve-source-video hidden" controls playsinline webkit-playsinline="true" preload="auto"></video>
                    <img id="veSourceImg" class="ve-source-video hidden" alt="Source Preview" draggable="false" />
                    <span id="veSourceEmptyHint" class="text-[11px] opacity-55 px-3 text-center">Click any media item to preview, or drag it onto the timeline</span>
                  </div>
                  <div class="ve-source-bar">
                    <button type="button" class="ve-btn-sm" id="veBtnSourceMarkIn" title="Mark In (I)">In (<span id="veSourceInLabel">00:00</span>)</button>
                    <button type="button" class="ve-btn-sm" id="veBtnSourceMarkOut" title="Mark Out (O)">Out (<span id="veSourceOutLabel">00:05</span>)</button>
                    <button type="button" class="ve-btn-sm" id="veBtnSourceInsert" title="Insert Edit (,)">Insert</button>
                    <button type="button" class="ve-btn-sm" id="veBtnSourceOverwrite" title="Overwrite Edit (.)">Overwrite</button>
                    <button type="button" class="ve-btn-sm ve-source-drag-handle" id="veBtnSourceDragTimeline" title="Drag or click to add source clip to timeline">+ Drag to Timeline</button>
                  </div>
                </div>
              </section>

              <!-- Program Monitor Pane -->
              <section class="ve-monitor-pane" id="veProgramMonitorPane">
                <div class="ve-monitor-subhead">
                  <b>PROGRAM</b>
                  <span id="veProgramSequenceBadge">16:9</span>
                </div>
                <div class="ve-stage-viewport">
                  <div class="ve-stage-box" id="veProgramStage">
                    <canvas id="vePreviewCanvas" class="ve-preview-canvas" width="1280" height="720"></canvas>
                    <canvas id="veOverlayCanvas" class="ve-overlay-canvas" width="1280" height="720"></canvas>
                  </div>
                </div>
              </section>
            </div>

            <!-- Color Page Clip Filmstrip -->
            <div class="ve-color-filmstrip" id="veColorFilmstrip"></div>

            <div class="ve-transport-bar">
              <div class="ve-timecode-display" id="veTimecodeDisplay">00:00:00:00 / 00:00:15:00</div>
              <div class="ve-transport-controls">
                <button type="button" class="ve-btn-icon" id="veBtnStepBack" title="Step Back 1 Frame (Left)">${ico('stepBack', 12)}</button>
                <button type="button" class="ve-btn-play" id="veBtnPlayPause" title="Play / Pause (Space / K)">${ico('play', 13)}</button>
                <button type="button" class="ve-btn-icon" id="veBtnStepForward" title="Step Forward 1 Frame (Right)">${ico('stepFwd', 12)}</button>
                <button type="button" class="ve-btn-icon" id="veBtnLoopPlay" title="Toggle Loop Playback">${ico('loop', 12)}</button>
              </div>
              <div class="flex items-center gap-2">
                <span id="veShuttleBadge" class="ve-status-pill">1x</span>
                <span id="veMonitorOverlayHint" class="text-[10px] opacity-60">Tool: Select</span>
                <button type="button" class="ve-btn-icon" id="veBtnFullscreen" title="Fullscreen Monitor">${ico('fullscreen', 12)}</button>
              </div>
            </div>
          </main>

          <!-- MOBILE DRAWER SWITCHER BAR (<= 900px only) -->
          <div class="ve-mobile-drawer-bar" id="veMobileDrawerBar">
            <button type="button" class="ve-mobile-drawer-tab" data-drawer="sidebar">Media &amp; Effects</button>
            <button type="button" class="ve-mobile-drawer-tab" data-drawer="inspector">Inspector &amp; Grade</button>
            <button type="button" class="ve-mobile-drawer-tab active" data-drawer="none">Focus Stage</button>
          </div>

          <div class="ve-splitter-v" id="veRightSplitter" title="Drag to resize Inspector panel"></div>

          <!-- RIGHT PREMIERE TABBED INSPECTOR -->
          <aside class="ve-inspector" id="veInspectorPanel">
            <nav class="ve-inspector-tabs">
              <button type="button" class="ve-insp-tab active" data-itab="controls">Controls</button>
              <button type="button" class="ve-insp-tab" data-itab="color">Color</button>
              <button type="button" class="ve-insp-tab" data-itab="mask">Mask</button>
              <button type="button" class="ve-insp-tab" data-itab="track">Track</button>
              <button type="button" class="ve-insp-tab" data-itab="stab">Stab</button>
              <button type="button" class="ve-insp-tab" data-itab="audio">Audio</button>
            </nav>
            <div class="ve-inspector-header">
              <span id="veInspectorHeaderName">Effect Controls</span>
              <span id="veInspectorClipType" class="text-[10px] opacity-60">NO SELECTION</span>
            </div>
            <div class="ve-inspector-body" id="veInspectorBody"></div>
          </aside>
        </div>

        <!-- 3. DAVINCI RESOLVE DEDICATED COLOR WHEELS & PRIMARY DECK (Visible in Color Workspace) -->
        <section class="ve-color-deck" id="veColorDeck" aria-label="Color Grading Wheels Deck">
          <div class="ve-color-deck-bar">
            <div class="flex items-center gap-2">
              <span class="text-[11px] font-bold text-[#f2f2f2]">PRIMARY COLOR WHEELS</span>
              <span id="veDeckClipLabel" class="text-[10.5px] opacity-65">No clip selected</span>
            </div>
            <div class="flex items-center gap-1.5">
              <button type="button" class="ve-btn-sm" id="veDeckCopyBtn">Copy Grade</button>
              <button type="button" class="ve-btn-sm" id="veDeckPasteBtn">Paste Grade</button>
              <button type="button" class="ve-btn-sm" id="veDeckResetAllBtn">Reset All Wheels</button>
            </div>
          </div>
          <div class="ve-color-deck-grid">
            ${['lift', 'gamma', 'gain', 'offset'].map(wheel => `
              <div class="ve-wheel-card" data-wheel-card="${wheel}">
                <div class="ve-wheel-head">
                  <span>${wheel.toUpperCase()}</span>
                  <button type="button" class="ve-btn-sm ve-wheel-reset" data-wheel="${wheel}" style="height:19px;padding:0 5px;font-size:9.5px;">Reset</button>
                </div>
                <div class="ve-wheel-pad" data-wheel="${wheel}" id="veWheelPad_${wheel}">
                  <div class="ve-wheel-cross"></div>
                  <div class="ve-wheel-puck" id="veWheelPuck_${wheel}"></div>
                </div>
                <div class="ve-wheel-luma-wrap">
                  <input type="range" class="ve-wheel-luma-slider" data-wheel="${wheel}" id="veWheelLuma_${wheel}" min="-0.5" max="0.5" step="0.01" value="0" title="${wheel} Master Luminance" />
                </div>
                <div class="ve-wheel-vals" id="veWheelVals_${wheel}">
                  <span>R <b>0.00</b></span><span>G <b>0.00</b></span><span>B <b>0.00</b></span><span>Y <b>0.00</b></span>
                </div>
              </div>
            `).join('')}

            <div class="ve-deck-bars-card">
              <div class="ve-group-title"><span>Primary Bars &amp; Contrast Pivot</span></div>
              <div class="ve-control-row"><label>Contrast</label><input type="range" class="ve-deck-primary-slider" data-key="contrast" min="-100" max="100" step="1" value="0" /><span class="ve-num-readout">0</span></div>
              <div class="ve-control-row"><label>Pivot</label><input type="range" class="ve-deck-primary-slider" data-key="pivot" min="0.1" max="0.9" step="0.02" value="0.5" /><span class="ve-num-readout">0.5</span></div>
              <div class="ve-control-row"><label>Exposure</label><input type="range" class="ve-deck-primary-slider" data-key="exposure" min="-2.5" max="2.5" step="0.05" value="0" /><span class="ve-num-readout">0</span></div>
              <div class="ve-control-row"><label>Highlights</label><input type="range" class="ve-deck-primary-slider" data-key="highlights" min="-100" max="100" step="1" value="0" /><span class="ve-num-readout">0</span></div>
              <div class="ve-control-row"><label>Shadows</label><input type="range" class="ve-deck-primary-slider" data-key="shadows" min="-100" max="100" step="1" value="0" /><span class="ve-num-readout">0</span></div>
              <div class="ve-control-row"><label>Temp</label><input type="range" class="ve-deck-primary-slider" data-key="temperature" min="-100" max="100" step="1" value="0" /><span class="ve-num-readout">0</span></div>
              <div class="ve-control-row"><label>Tint</label><input type="range" class="ve-deck-primary-slider" data-key="tint" min="-100" max="100" step="1" value="0" /><span class="ve-num-readout">0</span></div>
              <div class="ve-control-row"><label>Saturation</label><input type="range" class="ve-deck-primary-slider" data-key="saturation" min="-100" max="100" step="1" value="0" /><span class="ve-num-readout">0</span></div>
            </div>
          </div>
        </section>

        <div class="ve-splitter-h" id="veTimelineSplitter" title="Drag to resize timeline height"></div>

        <!-- 4. BOTTOM MULTI-TRACK TIMELINE -->
        <footer class="ve-timeline-panel" id="veTimelinePanel">
          <div class="ve-timeline-toolbar">
            <div class="ve-timeline-tools-left">
              <button type="button" class="ve-timeline-btn active" id="veToolSelectBtn" title="Select Tool (V)">${ico('cursor', 11)}<span>Select</span></button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineSplit" title="Razor / Split at Playhead (S / C)">${ico('razor', 11)}<span>Split</span></button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineCopy" title="Copy Selected (Ctrl+C)">${ico('copy', 11)}<span>Copy</span></button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelinePaste" title="Paste at Playhead (Ctrl+V)">${ico('paste', 11)}<span>Paste</span></button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineDuplicate" title="Duplicate (Ctrl+D)">${ico('dup', 11)}<span>Dup</span></button>
              <button type="button" class="ve-timeline-btn danger" id="veBtnTimelineDelete" title="Delete (Del)">${ico('trash', 11)}<span>Del</span></button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineRippleDelete" title="Ripple Delete (Shift+Del)">${ico('ripple', 11)}<span>Ripple</span></button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineGroup" title="Group Selected (Ctrl+G)">Group</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineUngroup" title="Ungroup">Ungroup</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineLink" title="Link / Unlink Selected Clips">${ico('link', 11)}<span>Link</span></button>
              <button type="button" class="ve-timeline-btn active" id="veBtnToggleSnap" title="Magnetic Snapping">${ico('magnet', 11)}<span id="veSnapText">Snap: ON</span></button>
            </div>
            <div class="ve-timeline-tools-right">
              <button type="button" class="ve-timeline-btn" id="veBtnAddTrackV" title="Add Video/Overlay Track">+V</button>
              <button type="button" class="ve-timeline-btn" id="veBtnAddTrackA" title="Add Audio Track">+A</button>
              <button type="button" class="ve-timeline-btn" id="veBtnAddTrackAdj" title="Add Adjustment Track">+ADJ</button>
              <button type="button" class="ve-timeline-btn" id="veBtnAddTrackT" title="Add Text Track">+T</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineFit" title="Fit Sequence in Timeline (Shift+Z)">Fit</button>
              <div class="ve-timeline-zoom">
                <span>Zoom</span>
                <input type="range" id="veZoomSlider" min="0.25" max="4.0" step="0.05" value="1.0" />
              </div>
            </div>
          </div>

          <div class="ve-timeline-body">
            <!-- Left Vertical Tool Strip -->
            <div class="ve-tool-palette" id="veToolPalette" role="toolbar" aria-label="Editing Tools">
              <button type="button" class="ve-palette-btn active" data-tool="select" title="Selection Tool (V)">${ico('cursor', 13)}</button>
              <button type="button" class="ve-palette-btn" data-tool="track-select" title="Track Select Forward (A)">${ico('trackSelect', 13)}</button>
              <button type="button" class="ve-palette-btn" data-tool="ripple" title="Ripple Edit (B)">${ico('ripple', 13)}</button>
              <button type="button" class="ve-palette-btn" data-tool="razor" title="Razor Blade (C)">${ico('razor', 13)}</button>
              <button type="button" class="ve-palette-btn" data-tool="slip" title="Slip Tool (Y)">${ico('slip', 13)}</button>
              <button type="button" class="ve-palette-btn" data-tool="hand" title="Hand Pan (H)">${ico('hand', 13)}</button>
              <button type="button" class="ve-palette-btn" data-tool="mask" title="Pen / Mask Tool (P)">${ico('pen', 13)}</button>
              <button type="button" class="ve-palette-btn" data-tool="type" title="Type Tool (T)">${ico('type', 13)}</button>
              <button type="button" class="ve-palette-btn" data-tool="zoom" title="Timeline Zoom (Z)">${ico('zoom', 13)}</button>
            </div>

            <div class="ve-track-headers" id="veTrackHeadersList"></div>
            <div class="ve-tracks-scrollable" id="veTracksScrollable">
              <div class="ve-timeline-ruler" id="veTimelineRuler"></div>
              <div class="ve-playhead" id="vePlayhead"><div class="ve-playhead-head" id="vePlayheadHead"></div></div>
              <div id="veTrackLanesContainer" class="relative"></div>
            </div>

            <!-- Right-Edge Stereo Master VU Meter -->
            <div class="ve-vu-meter-pane" id="veVuMeterPane" title="Master Audio Meters (dBFS)">
              <div class="ve-vu-title">LR</div>
              <div class="ve-vu-bars-wrap">
                <div class="ve-vu-channel"><div class="ve-vu-fill" id="veVuBarL"></div></div>
                <div class="ve-vu-channel"><div class="ve-vu-fill" id="veVuBarR"></div></div>
              </div>
              <div class="ve-vu-db" id="veVuPeakLabel">-inf</div>
            </div>
          </div>
        </footer>
      </div>

      <!-- EXPORT MODAL -->
      <div id="veExportModal" class="ve-modal-backdrop hidden">
        <div class="ve-modal-card space-y-3">
          <div class="flex justify-between items-center">
            <h3 class="text-base font-bold">Export Project Media</h3>
            <button type="button" class="ve-btn-icon" id="veBtnCloseExport">${ico('close', 13)}</button>
          </div>
          <p class="text-[11px] opacity-70">Renders timeline layers, grades, .cube LUTs, masks, stabilization, tracking &amp; keyframes locally in your browser.</p>

          <div id="veCapabilityBadgeBox" class="p-2.5 rounded bg-[#181818] border border-[#333333] text-[11px] space-y-1">
            <div>Probing browser codec capabilities...</div>
          </div>

          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="text-[11px] opacity-60 block mb-1">Container / Format</label>
              <select id="veExportFormat" class="ve-select-sm w-full">
                <option value="mp4" selected>MP4 (Video + Audio)</option>
                <option value="mov">MOV (QuickTime ISO-BMFF)</option>
                <option value="webm">WebM (VP9 / AV1)</option>
                <option value="m4a">M4A / WAV (Audio Only)</option>
              </select>
            </div>
            <div>
              <label class="text-[11px] opacity-60 block mb-1">Video Codec Profile</label>
              <select id="veExportCodec" class="ve-select-sm w-full">
                <option value="auto" selected>Auto (Best Supported)</option>
                <option value="h264">H.264 / AVC</option>
                <option value="h265">H.265 / HEVC (If Supported)</option>
                <option value="av1">AV1 (WebM / WebCodecs)</option>
                <option value="vp9">VP9 (WebM)</option>
                <option value="dolby-vision">Dolby Vision (Capability Check)</option>
              </select>
            </div>
            <div>
              <label class="text-[11px] opacity-60 block mb-1">Resolution</label>
              <select id="veExportResolution" class="ve-select-sm w-full">
                <option value="1080p" selected>1080p Full HD (1920x1080)</option>
                <option value="720p">720p HD (1280x720)</option>
                <option value="480p">480p SD (854x480)</option>
                <option value="1440p">1440p 2K (2560x1440)</option>
                <option value="2160p">2160p 4K (3840x2160)</option>
              </select>
            </div>
            <div>
              <label class="text-[11px] opacity-60 block mb-1">Quality Preset</label>
              <select id="veExportQuality" class="ve-select-sm w-full">
                <option value="high" selected>High Bitrate</option>
                <option value="medium">Balanced</option>
                <option value="low">Fast / Compact</option>
              </select>
            </div>
          </div>

          <div id="veExportProgressBox" class="hidden">
            <div class="flex justify-between text-xs mb-1">
              <span id="veExportStageLabel">Preparing render...</span>
              <span id="veExportPercentLabel" class="font-bold">0%</span>
            </div>
            <div class="ve-progress-track"><div class="ve-progress-fill" id="veExportProgressBar"></div></div>
            <div class="text-[10px] opacity-60" id="veExportEtaLabel">Estimated remaining: calculating...</div>
          </div>

          <div class="flex gap-2 pt-2">
            <button type="button" class="ve-btn-sm flex-1 justify-center" id="veBtnCancelExportModal">Cancel</button>
            <button type="button" class="ve-btn-primary flex-1" id="veBtnStartExport">Render &amp; Save Local</button>
          </div>
          <button type="button" class="ve-btn-sm w-full justify-center hidden" id="veBtnUploadExportCloud">Upload Last Render to Connected Cloud</button>
        </div>
      </div>

      <!-- .MDES PACKAGE SAVE & RELINK MODAL -->
      <div id="veMdesModal" class="ve-modal-backdrop hidden">
        <div class="ve-modal-card space-y-3">
          <div class="flex justify-between items-center">
            <h3 class="text-base font-bold" id="veMdesModalTitle">Save Editable Project (.mdes)</h3>
            <button type="button" class="ve-btn-icon" id="veBtnCloseMdesModal">${ico('close', 13)}</button>
          </div>
          <div id="veMdesModalBody" class="space-y-3 text-xs"></div>
        </div>
      </div>

      <!-- KEYBOARD SHORTCUTS MODAL -->
      <div id="veShortcutsModal" class="ve-modal-backdrop hidden">
        <div class="ve-modal-card space-y-3">
          <div class="flex justify-between items-center">
            <h3 class="text-base font-bold">NLE Keyboard Shortcuts</h3>
            <button type="button" class="ve-btn-icon" id="veBtnCloseShortcuts">${ico('close', 13)}</button>
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs opacity-85">
            <div><b>Space / K</b>: Play / Pause</div>
            <div><b>J / L</b>: Shuttle Reverse / Forward</div>
            <div><b>S / C</b>: Split / Razor Tool</div>
            <div><b>V / A / B / P</b>: Select / Track / Ripple / Pen</div>
            <div><b>I / O</b>: Source Mark In / Out</div>
            <div><b>, / .</b>: Insert / Overwrite Edit</div>
            <div><b>Shift+Z</b>: Fit Timeline</div>
            <div><b>Ctrl+C / V</b>: Copy / Paste Clips</div>
            <div><b>Ctrl+D</b>: Duplicate Clip</div>
            <div><b>Ctrl+G</b>: Group Selected Clips</div>
            <div><b>Del / Shift+Del</b>: Delete / Ripple Del</div>
            <div><b>Ctrl+Z / Y</b>: Undo / Redo</div>
            <div><b>Left / Right</b>: Step 1 Frame Back/Fwd</div>
            <div><b>Ctrl+S</b>: Quick Save .mdes</div>
          </div>
        </div>
      </div>
    `;
  }

  // ========================================================================
  // TOOLBAR, SPLITTER & SHORTCUTS
  // ========================================================================
  function setupToolbar() {
    const nameInput = document.getElementById('veProjectNameInput');
    const undoBtn = document.getElementById('veBtnUndo');
    const redoBtn = document.getElementById('veBtnRedo');
    const aspectSelect = document.getElementById('veAspectRatioSelect');
    const fpsSelect = document.getElementById('veFpsSelect');
    const quickConn = document.getElementById('veBtnQuickConnections');

    const project = timeline.getProject();
    if (project) {
      if (nameInput) nameInput.value = project.name || 'MDY Studio Sequence';
      if (aspectSelect) aspectSelect.value = project.aspectRatio || '16:9';
      if (fpsSelect) fpsSelect.value = String(project.fps || 30);
    }

    if (nameInput) {
      nameInput.addEventListener('change', () => {
        const p = timeline.getProject();
        if (p) {
          p.name = nameInput.value.trim() || 'MDY Studio Sequence';
          timeline.pushHistory();
          scheduleAutosave();
        }
      });
    }

    if (undoBtn) undoBtn.addEventListener('click', () => timeline.undo());
    if (redoBtn) redoBtn.addEventListener('click', () => timeline.redo());

    if (aspectSelect) {
      aspectSelect.addEventListener('change', () => {
        const p = timeline.getProject();
        if (p) {
          p.aspectRatio = aspectSelect.value;
          updateCanvasDimensions(p.aspectRatio);
          timeline.pushHistory();
          playback.renderCurrentFrame();
          scheduleAutosave();
        }
      });
    }

    if (fpsSelect) {
      fpsSelect.addEventListener('change', () => {
        const p = timeline.getProject();
        if (p) {
          p.fps = Number(fpsSelect.value) || 30;
          timeline.pushHistory();
          playback.setProject(p);
        }
      });
    }

    if (quickConn) {
      quickConn.addEventListener('click', () => {
        if (window.innerWidth <= 900) setMobileDrawer('sidebar');
        const btn = document.querySelector('.ve-tab-btn[data-tab="connections"]');
        if (btn) btn.click();
      });
    }

    window.addEventListener('keydown', (e) => {
      const root = document.getElementById('tool_video_editor');
      if (!root || root.classList.contains('hidden')) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable) return;

      if (e.code === 'Space') {
        e.preventDefault();
        shuttleSpeedIdx = 0;
        playback.setDirection(1);
        playback.setPlaybackRate(1);
        updateShuttleBadge();
        toggleActiveMonitorPlay();
      } else if (e.code === 'KeyJ') {
        e.preventDefault();
        applyShuttleStep(-1);
      } else if (e.code === 'KeyK') {
        e.preventDefault();
        shuttleSpeedIdx = 0;
        pauseSourceMonitorVideo();
        playback.pause();
        playback.setDirection(1);
        playback.setPlaybackRate(1);
        updateShuttleBadge();
        syncPlayPauseButton();
      } else if (e.code === 'KeyL') {
        e.preventDefault();
        applyShuttleStep(1);
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        saveMdesQuick('project-only');
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyC') {
        e.preventDefault();
        const n = timeline.copySelectedClips();
        if (n > 0) notify(`Copied ${n} clip(s)`, 'info');
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV') {
        e.preventDefault();
        timeline.pasteClipsAt(playback.getCurrentTime());
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyG') {
        e.preventDefault();
        timeline.groupSelectedClips();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) timeline.redo();
        else timeline.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        timeline.redo();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD') {
        e.preventDefault();
        duplicateSelectedClip();
      } else if (e.shiftKey && e.code === 'KeyZ') {
        e.preventDefault();
        fitTimelineToView();
      } else if (e.code === 'KeyS') {
        e.preventDefault();
        splitSelectedClipAtPlayhead();
      } else if (e.code === 'KeyC') {
        e.preventDefault();
        setActiveTool(activeTool === 'razor' ? 'select' : 'razor');
      } else if (e.code === 'KeyV') {
        setActiveTool('select');
      } else if (e.code === 'KeyA') {
        setActiveTool('track-select');
      } else if (e.code === 'KeyB') {
        setActiveTool('ripple');
      } else if (e.code === 'KeyY') {
        setActiveTool('slip');
      } else if (e.code === 'KeyH') {
        setActiveTool('hand');
      } else if (e.code === 'KeyP') {
        setActiveTool('mask');
      } else if (e.code === 'KeyT') {
        setActiveTool('type');
      } else if (e.code === 'KeyZ') {
        setActiveTool('zoom');
      } else if (e.code === 'KeyI') {
        markSourcePoint('in');
      } else if (e.code === 'KeyO') {
        markSourcePoint('out');
      } else if (e.key === ',') {
        commitSourceEdit('insert');
      } else if (e.key === '.') {
        commitSourceEdit('overwrite');
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        stepActiveMonitorFrame(-1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        stepActiveMonitorFrame(1);
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        e.preventDefault();
        if (e.shiftKey) rippleDeleteSelectedClip();
        else deleteSelectedClip();
      }
    });
  }

  function applyShuttleStep(delta) {
    const rates = [0, 1, 2, 4];
    shuttleSpeedIdx = Math.max(-3, Math.min(3, shuttleSpeedIdx + delta));
    if (shuttleSpeedIdx === 0) {
      playback.pause();
      playback.setDirection(1);
      playback.setPlaybackRate(1);
    } else {
      const dir = shuttleSpeedIdx < 0 ? -1 : 1;
      const rate = rates[Math.abs(shuttleSpeedIdx)] || 1;
      playback.setDirection(dir);
      playback.setPlaybackRate(rate);
      if (!playback.getIsPlaying()) playback.play();
    }
    updateShuttleBadge();
    syncPlayPauseButton();
  }

  function updateShuttleBadge() {
    const el = document.getElementById('veShuttleBadge');
    if (!el) return;
    const rates = [1, 1, 2, 4];
    if (shuttleSpeedIdx === 0) {
      el.textContent = '1x';
      return;
    }
    const sign = shuttleSpeedIdx < 0 ? '-' : '';
    el.textContent = `${sign}${rates[Math.abs(shuttleSpeedIdx)]}x`;
  }

  function setupWorkspaceSwitcher() {
    document.querySelectorAll('#veWorkspaceSwitcher .ve-ws-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ws = btn.dataset.ws;
        if (ws === 'export') {
          document.getElementById('veBtnOpenExport')?.click();
          return;
        }
        setWorkspaceMode(ws);
      });
    });
  }

  function setWorkspaceMode(mode) {
    if (!mode || mode === 'export') return;
    workspaceMode = mode;
    const root = document.getElementById('veWorkspaceRoot');
    if (root) root.dataset.ws = mode;

    document.querySelectorAll('#veWorkspaceSwitcher .ve-ws-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.ws === mode);
    });

    if (mode === 'assembly') {
      document.querySelector('.ve-tab-btn[data-tab="media"]')?.click();
      document.querySelector('.ve-insp-tab[data-itab="controls"]')?.click();
      setMonitorLayout('dual');
    } else if (mode === 'editing') {
      document.querySelector('.ve-tab-btn[data-tab="media"]')?.click();
      document.querySelector('.ve-insp-tab[data-itab="controls"]')?.click();
      setMonitorLayout('dual');
    } else if (mode === 'color') {
      document.querySelector('.ve-insp-tab[data-itab="color"]')?.click();
      setMonitorLayout('program');
      renderColorFilmstrip();
      syncColorDeckFromClip(timeline.getSelectedClip());
      updateScopesCanvas(document.getElementById('vePreviewCanvas'));
    } else if (mode === 'effects') {
      document.querySelector('.ve-tab-btn[data-tab="effects"]')?.click();
      document.querySelector('.ve-insp-tab[data-itab="controls"]')?.click();
      setMonitorLayout('program');
    } else if (mode === 'audio') {
      document.querySelector('.ve-tab-btn[data-tab="audio"]')?.click();
      document.querySelector('.ve-insp-tab[data-itab="audio"]')?.click();
      setMonitorLayout('program');
    }
  }

  function setupMobileDrawer() {
    document.querySelectorAll('#veMobileDrawerBar .ve-mobile-drawer-tab').forEach((btn) => {
      btn.addEventListener('click', () => setMobileDrawer(btn.dataset.drawer));
    });
  }

  function setMobileDrawer(drawer) {
    mobileDrawer = drawer || 'none';
    const root = document.getElementById('veWorkspaceRoot');
    if (root) root.dataset.mobileDrawer = mobileDrawer;
    document.querySelectorAll('#veMobileDrawerBar .ve-mobile-drawer-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.drawer === mobileDrawer);
    });
  }

  function setupSplitter() {
    const timelineSplit = document.getElementById('veTimelineSplitter');
    const timelinePanel = document.getElementById('veTimelinePanel');
    if (timelineSplit && timelinePanel) {
      timelineSplit.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const startY = e.clientY;
        const startH = timelinePanel.getBoundingClientRect().height;
        const onMove = (ev) => {
          const nextH = Math.max(150, Math.min(540, startH - (ev.clientY - startY)));
          timelinePanel.style.height = `${nextH}px`;
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    }

    const leftSplit = document.getElementById('veLeftSplitter');
    const leftPanel = document.getElementById('veLeftSidebar');
    if (leftSplit && leftPanel) {
      leftSplit.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const startX = e.clientX;
        const startW = leftPanel.getBoundingClientRect().width;
        const onMove = (ev) => {
          const nextW = Math.max(210, Math.min(540, startW + (ev.clientX - startX)));
          leftPanel.style.width = `${nextW}px`;
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    }

    const rightSplit = document.getElementById('veRightSplitter');
    const rightPanel = document.getElementById('veInspectorPanel');
    if (rightSplit && rightPanel) {
      rightSplit.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const startX = e.clientX;
        const startW = rightPanel.getBoundingClientRect().width;
        const onMove = (ev) => {
          const nextW = Math.max(240, Math.min(520, startW - (ev.clientX - startX)));
          rightPanel.style.width = `${nextW}px`;
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    }
  }

  function setupShortcutsModal() {
    const open = document.getElementById('veBtnShortcutsHelp');
    const modal = document.getElementById('veShortcutsModal');
    const close = document.getElementById('veBtnCloseShortcuts');
    if (open && modal) open.addEventListener('click', () => modal.classList.remove('hidden'));
    if (close && modal) close.addEventListener('click', () => modal.classList.add('hidden'));
  }

  function updateCanvasDimensions(aspectRatio) {
    const canvas = document.getElementById('vePreviewCanvas');
    const overlay = document.getElementById('veOverlayCanvas');
    const badge = document.getElementById('veProgramSequenceBadge');
    if (badge) badge.textContent = aspectRatio || '16:9';
    if (!canvas) return;
    let w = 1280, h = 720;
    if (aspectRatio === '9:16') { w = 720; h = 1280; }
    else if (aspectRatio === '1:1') { w = 1080; h = 1080; }
    else if (aspectRatio === '4:5') { w = 864; h = 1080; }
    else if (aspectRatio === '21:9') { w = 1920; h = 822; }
    canvas.width = w;
    canvas.height = h;
    if (overlay) { overlay.width = w; overlay.height = h; }
  }

  function setActiveTool(toolName) {
    activeTool = toolName;
    const hint = document.getElementById('veMonitorOverlayHint');
    const labels = {
      select: 'Select',
      'track-select': 'Track Select',
      ripple: 'Ripple Edit',
      razor: 'Razor (Click clip to split)',
      slip: 'Slip',
      hand: 'Hand Pan',
      mask: 'Mask Pen: Click/Drag points on Program Monitor',
      type: 'Type Tool',
      zoom: 'Timeline Zoom',
      track: 'Tracker: Drag target box on Program Monitor',
    };
    if (hint) {
      hint.textContent = `Tool: ${labels[toolName] || toolName}`;
    }
    const selBtn = document.getElementById('veToolSelectBtn');
    if (selBtn) selBtn.classList.toggle('active', toolName === 'select');
    document.querySelectorAll('#veToolPalette .ve-palette-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === toolName);
    });
    drawProgramOverlay();
  }

  // ========================================================================
  // SIDEBAR MEDIA, EFFECTS, TITLES, AUDIO, CONNECTIONS & PROJECT
  // ========================================================================
  function setupSidebarTabs() {
    const tabs = document.querySelectorAll('.ve-tab-btn');
    tabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        tabs.forEach(t => t.classList.remove('active'));
        btn.classList.add('active');
        const tabKey = btn.dataset.tab;
        document.querySelectorAll('.ve-tab-pane').forEach((p) => {
          p.classList.toggle('hidden', p.id !== `veTabPane_${tabKey}`);
        });
        if (tabKey === 'storage') refreshRecentProjects();
        if (tabKey === 'connections') renderConnectionsPanel();
      });
    });
  }

  function setupMediaLibrary() {
    const dropZone = document.getElementById('veMediaDropZone');
    const fileInput = document.getElementById('veMediaFileInput');
    const importBtn = document.getElementById('veBtnImportMedia');
    const searchInput = document.getElementById('veMediaSearchInput');
    const typeFilter = document.getElementById('veMediaTypeFilter');
    const viewBtn = document.getElementById('veBtnMediaViewMode');
    const relinkBannerBtn = document.getElementById('veBtnOpenRelinkModal');

    if (fileInput) {
      if (importBtn) importBtn.addEventListener('click', () => fileInput.click());
      if (dropZone) {
        dropZone.addEventListener('click', (e) => { if (e.target !== fileInput) fileInput.click(); });
        dropZone.addEventListener('dragover', (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          dropZone.classList.add('ve-drop-over');
        });
        dropZone.addEventListener('dragleave', () => dropZone.classList.remove('ve-drop-over'));
        dropZone.addEventListener('drop', (e) => {
          e.preventDefault();
          dropZone.classList.remove('ve-drop-over');
          if (e.dataTransfer?.files?.length) handleIncomingFiles(e.dataTransfer.files);
        });
      }
      fileInput.addEventListener('click', (e) => e.stopPropagation());
      fileInput.addEventListener('change', () => {
        if (fileInput.files?.length) {
          const files = Array.from(fileInput.files);
          fileInput.value = '';
          handleIncomingFiles(files);
        }
      });
    }

    if (searchInput) {
      searchInput.addEventListener('input', () => renderMediaLibraryGrid());
    }
    if (typeFilter) {
      typeFilter.addEventListener('change', () => {
        mediaTypeFilter = typeFilter.value || 'all';
        renderMediaLibraryGrid();
      });
    }
    if (viewBtn) {
      viewBtn.addEventListener('click', () => {
        mediaViewMode = mediaViewMode === 'grid' ? 'list' : 'grid';
        viewBtn.textContent = mediaViewMode === 'grid' ? 'Grid' : 'List';
        renderMediaLibraryGrid();
      });
    }
    if (relinkBannerBtn) {
      relinkBannerBtn.addEventListener('click', openMissingMediaRelinkModal);
    }

    renderMediaLibraryGrid();
  }

  async function handleIncomingFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const progressBox = document.getElementById('veImportProgressBox');
    const progressStatus = document.getElementById('veImportProgressStatus');
    const progressBar = document.getElementById('veImportProgressBar');
    const progressPct = document.getElementById('veImportProgressPct');

    if (progressBox) progressBox.classList.remove('hidden');

    let successCount = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const pct = Math.round((i / files.length) * 100);
      if (progressStatus) progressStatus.textContent = `Importing (${i + 1}/${files.length}): ${file.name}`;
      if (progressBar) progressBar.style.width = `${pct}%`;
      if (progressPct) progressPct.textContent = `${pct}%`;
      const result = await importMediaFile(file);
      if (result) successCount++;
      await new Promise(r => setTimeout(r, 20));
    }

    if (progressBar) progressBar.style.width = '100%';
    if (progressPct) progressPct.textContent = '100%';
    if (progressStatus) progressStatus.textContent = `Imported ${successCount} of ${files.length} files`;
    setTimeout(() => { if (progressBox) progressBox.classList.add('hidden'); }, 1000);
    updateStorageIndicator();
  }

  async function importMediaFile(file, sourceMeta = null) {
    const mediaType = detectMediaType(file);
    if (!mediaType) {
      notify(`Unsupported file format: ${file.name}`, 'error');
      return null;
    }

    const mediaId = tc.generateId('med');
    const url = URL.createObjectURL(file);

    try { await storage.saveMediaBlob(mediaId, file); } catch (_) {}

    let duration = 5, width = 0, height = 0, thumbUrl = '';

    if (mediaType === 'video') {
      const v = document.createElement('video');
      v.src = url;
      v.muted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', 'true');
      v.preload = 'auto';
      // Mount inside offscreen DOM pool BEFORE loading so mobile Safari/Chrome hardware-decode frames
      const pool = ensureOffscreenMediaPool();
      pool.appendChild(v);
      try { v.load(); } catch (_) {}

      await new Promise((resolve) => {
        let done = false;
        let captured = false;
        const captureThumb = () => {
          if (captured || v.readyState < 2 || !v.videoWidth) return false;
          try {
            const c = document.createElement('canvas');
            c.width = 160; c.height = 90;
            c.getContext('2d').drawImage(v, 0, 0, 160, 90);
            thumbUrl = c.toDataURL('image/jpeg', 0.65);
            captured = true;
            return true;
          } catch (_) {
            return false;
          }
        };
        const finish = () => {
          if (!done) {
            done = true;
            clearTimeout(t);
            v.onloadedmetadata = null;
            v.onloadeddata = null;
            v.onseeked = null;
            v.onerror = null;
            resolve();
          }
        };
        const t = setTimeout(() => { captureThumb(); finish(); }, 3500);
        v.onloadedmetadata = () => {
          duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 5;
          width = v.videoWidth || 1280;
          height = v.videoHeight || 720;
          try { v.currentTime = Math.min(0.5, Math.max(0.05, duration / 4)); } catch (_) { finish(); }
        };
        v.onloadeddata = () => {
          if (!captured && v.currentTime > 0) {
            if (captureThumb()) finish();
          }
        };
        v.onseeked = () => {
          captureThumb();
          finish();
        };
        v.onerror = finish;
      });
      if (!thumbUrl) thumbUrl = generateFallbackThumbnail('video', file.name);
      try { v.currentTime = 0; } catch (_) {}
      attachVideoToMediaPool(v, mediaId, thumbUrl);
      playback.registerMediaElement(mediaId, v);
    } else if (mediaType === 'image') {
      const img = new Image();
      img.src = url;
      await new Promise((resolve) => {
        img.onload = () => { width = img.naturalWidth || 800; height = img.naturalHeight || 600; duration = 5; thumbUrl = url; resolve(); };
        img.onerror = () => { thumbUrl = generateFallbackThumbnail('image', file.name); resolve(); };
        setTimeout(resolve, 1500);
      });
      playback.registerMediaElement(mediaId, img);
    } else if (mediaType === 'audio') {
      try {
        const buf = await file.arrayBuffer();
        const decoded = await audio.decodeAudioData(mediaId, buf);
        if (decoded) duration = decoded.duration || 10;
      } catch (_) { duration = 10; }
      thumbUrl = generateFallbackThumbnail('audio', file.name);
    }

    const item = {
      id: mediaId,
      name: file.name,
      type: mediaType,
      duration: Math.max(0.5, duration),
      width,
      height,
      size: file.size || 0,
      url,
      thumbUrl,
      missing: false,
      source: sourceMeta || { type: 'local', location: file.name, mode: 'local-copy' },
    };

    const project = timeline.getProject();
    if (project) {
      if (!Array.isArray(project.mediaLibrary)) project.mediaLibrary = [];
      project.mediaLibrary.push(item);
      renderMediaLibraryGrid();
      refreshMissingMediaBanner();
      scheduleAutosave();

      if (!sourceState.mediaId) {
        loadIntoSourceMonitor(item, { autoSwitchMobile: false });
      }

      const mainTrack = project.tracks.find(t => t.id === 'track_v1');
      if (mediaType === 'video' && mainTrack && mainTrack.clips.length === 0) {
        timeline.addClipToTrack('track_v1', {
          mediaId: item.id,
          name: item.name,
          type: 'video',
          start: 0,
          duration: item.duration,
          inPoint: 0,
          outPoint: item.duration,
        });
        playback.seek(0);
        setTimeout(() => playback.renderCurrentFrame(), 80);
      }
    }

    notify(`Imported ${file.name}`, 'success');
    return item;
  }

  function removeMediaAsset(mediaId) {
    const project = timeline.getProject();
    if (!project || !project.mediaLibrary) return;
    const idx = project.mediaLibrary.findIndex(m => m.id === mediaId);
    if (idx === -1) return;
    const item = project.mediaLibrary[idx];
    if (item?.url?.startsWith('blob:')) {
      try { URL.revokeObjectURL(item.url); } catch (_) {}
    }
    const pool = document.getElementById('veOffscreenMediaPool');
    const pooledEl = pool?.querySelector(`[data-ve-media-id="${CSS.escape ? CSS.escape(mediaId) : mediaId}"]`);
    if (pooledEl) {
      try { pooledEl.pause(); pooledEl.removeAttribute('src'); pooledEl.load(); } catch (_) {}
      pooledEl.remove();
    }
    if (selectedMediaId === mediaId) selectedMediaId = null;
    project.mediaLibrary.splice(idx, 1);
    try { storage.deleteMediaBlob(mediaId); } catch (_) {}
    renderMediaLibraryGrid();
    refreshMissingMediaBanner();
    scheduleAutosave();
    updateStorageIndicator();
    notify(`Removed ${item.name}`, 'info');
  }

  // ========================================================================
  // UNIFIED DESKTOP + TOUCH DRAG-TO-TIMELINE ENGINE
  // ========================================================================
  function clearTimelineDropHighlights() {
    document.querySelectorAll('.ve-track-lane.ve-lane-drag-over').forEach((el) => el.classList.remove('ve-lane-drag-over'));
    document.getElementById('veTracksScrollable')?.classList.remove('ve-timeline-drop-active');
    document.getElementById('veTimelinePanel')?.classList.remove('ve-timeline-drop-active');
  }

  function resolveTargetTrackForMedia(mediaType, preferredTrackId) {
    const project = timeline.getProject();
    if (!project || !Array.isArray(project.tracks)) return null;
    const isAudio = mediaType === 'audio';
    if (preferredTrackId) {
      const pref = project.tracks.find(t => t.id === preferredTrackId);
      if (pref && !pref.locked) {
        if (isAudio && pref.type === 'audio') return pref;
        if (!isAudio && (pref.type === 'video' || pref.type === 'overlay')) return pref;
      }
    }
    if (isAudio) {
      return project.tracks.find(t => t.id === 'track_a1' && !t.locked)
        || project.tracks.find(t => t.type === 'audio' && !t.locked)
        || timeline.addTrack('audio');
    }
    return project.tracks.find(t => t.id === 'track_v1' && !t.locked)
      || project.tracks.find(t => (t.type === 'video' || t.type === 'overlay') && !t.locked)
      || timeline.addTrack('video');
  }

  function computeTimelineTimeFromClientX(clientX) {
    const scrollable = document.getElementById('veTracksScrollable');
    const pxPerSec = 40 * timelineZoom;
    if (!scrollable || typeof clientX !== 'number') return playback.getCurrentTime();
    const rect = scrollable.getBoundingClientRect();
    const rawTime = Math.max(0, (clientX - rect.left + scrollable.scrollLeft) / pxPerSec);
    return isSnappingEnabled ? timeline.calculateSnapping(rawTime, null) : rawTime;
  }

  function extractDraggedMediaPayload(e) {
    if (e && e.dataTransfer) {
      const raw = e.dataTransfer.getData('application/json') || e.dataTransfer.getData('text/plain');
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.mediaId) return parsed;
        } catch (_) {}
      }
    }
    return activeDraggedMedia;
  }

  function addDroppedMediaToTimeline(data, preferredTrackId = null, clientX = null) {
    if (!data || !data.mediaId) return null;
    const project = timeline.getProject();
    if (!project) return null;
    const asset = (project.mediaLibrary || []).find(m => m.id === data.mediaId);
    const mediaType = data.type || asset?.type || 'video';
    const targetTrack = resolveTargetTrackForMedia(mediaType, preferredTrackId);
    if (!targetTrack) {
      notify('No unlocked compatible track available', 'warn');
      return null;
    }

    const inPt = Math.max(0, Number(data.inPoint || 0));
    const fullDur = Math.max(0.5, Number(data.duration || asset?.duration || 5));
    const outPt = data.outPoint ? Math.max(inPt + 0.2, Number(data.outPoint)) : inPt + fullDur;
    const clipDur = Math.max(0.2, outPt - inPt);
    const dropTime = clientX !== null ? computeTimelineTimeFromClientX(clientX) : playback.getCurrentTime();

    const added = timeline.addClipToTrack(targetTrack.id, {
      mediaId: data.mediaId,
      name: data.name || asset?.name || 'Clip',
      type: mediaType,
      start: dropTime,
      duration: clipDur,
      inPoint: inPt,
      outPoint: outPt,
    });

    if (added) {
      timeline.selectClip(added.id);
      activeMonitorTab = 'program';
      pauseSourceMonitorVideo();
      if (window.innerWidth <= 900) {
        setMobileDrawer('none');
        setMonitorLayout('program');
      } else {
        setMonitorLayout(monitorLayout);
      }
      playback.seek(dropTime);
      setTimeout(() => playback.renderCurrentFrame(), 60);
      notify(`Added "${added.name}" to ${targetTrack.name} (${tc.secondsToDisplayTime(dropTime)})`, 'success');
    }
    return added;
  }

  function findTimelineDropTargetAt(clientX, clientY) {
    const els = document.elementsFromPoint ? document.elementsFromPoint(clientX, clientY) : [];
    let laneEl = null;
    let overTimeline = false;
    for (const el of els) {
      if (!laneEl && el.classList && el.classList.contains('ve-track-lane')) {
        laneEl = el;
        overTimeline = true;
      }
      if (el.id === 'veTracksScrollable' || el.id === 'veTimelinePanel' || el.id === 'veTrackLanesContainer') {
        overTimeline = true;
      }
    }
    if (!overTimeline) {
      const panel = document.getElementById('veTimelinePanel');
      if (panel) {
        const r = panel.getBoundingClientRect();
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
          overTimeline = true;
        }
      }
    }
    return { laneEl, overTimeline };
  }

  function bindMediaPointerDrag(el, getPayloadFn) {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('.ve-media-mini-btn')) return;

      const payload = getPayloadFn();
      if (!payload || !payload.mediaId) return;

      const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let cancelled = false;
      let ghost = null;
      let holdTimer = null;
      let lastX = startX;
      let lastY = startY;

      const updateGhostAndTarget = (cx, cy) => {
        if (!ghost) return;
        ghost.style.transform = `translate3d(${Math.round(cx + 12)}px, ${Math.round(cy - 18)}px, 0)`;
        clearTimelineDropHighlights();
        const { laneEl, overTimeline } = findTimelineDropTargetAt(cx, cy);
        const sub = ghost.querySelector('.ve-drag-ghost-sub');
        if (overTimeline) {
          document.getElementById('veTracksScrollable')?.classList.add('ve-timeline-drop-active');
          if (laneEl) laneEl.classList.add('ve-lane-drag-over');
          const track = resolveTargetTrackForMedia(payload.type, laneEl?.dataset?.trackId || null);
          const dropT = computeTimelineTimeFromClientX(cx);
          ghost.classList.add('over-timeline');
          if (sub) sub.textContent = `Drop on ${track ? track.name : 'Timeline'} @ ${tc.secondsToDisplayTime(dropT)}`;
        } else {
          ghost.classList.remove('over-timeline');
          if (sub) sub.textContent = 'Drag down onto Timeline';
        }
      };

      const activateDrag = (cx, cy) => {
        if (dragging || cancelled) return;
        dragging = true;
        activeDraggedMedia = payload;
        el.classList.add('is-dragging');
        document.body.classList.add('ve-media-dragging');

        // On mobile, collapse sidebar drawer once drag starts so Timeline underneath is visible
        if (window.innerWidth <= 900 && mobileDrawer !== 'none') {
          setMobileDrawer('none');
        }
        if (isTouch && navigator.vibrate) {
          try { navigator.vibrate(15); } catch (_) {}
        }

        ghost = document.createElement('div');
        ghost.className = 've-drag-ghost';
        ghost.innerHTML = `
          <div class="ve-drag-ghost-title">${escHtml(payload.name || 'Media Clip')}</div>
          <div class="ve-drag-ghost-sub">Drag onto Timeline</div>
        `;
        document.body.appendChild(ghost);
        updateGhostAndTarget(cx, cy);
      };

      const blockTouchScroll = (ev) => {
        if (dragging) ev.preventDefault();
      };

      const cleanup = () => {
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('touchmove', blockTouchScroll, { passive: false });
        el.classList.remove('is-dragging');
        document.body.classList.remove('ve-media-dragging');
        if (ghost) { ghost.remove(); ghost = null; }
        clearTimelineDropHighlights();
      };

      const onMove = (ev) => {
        lastX = ev.clientX;
        lastY = ev.clientY;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const dist = Math.hypot(dx, dy);

        if (!dragging) {
          if (isTouch) {
            // Allow normal vertical scrolling in media bin before long-press activates
            if (dist > 14 && Math.abs(dy) > Math.abs(dx) * 1.15) {
              cancelled = true;
              cleanup();
              return;
            }
            if (dist > 16 && Math.abs(dx) >= Math.abs(dy)) {
              activateDrag(ev.clientX, ev.clientY);
            }
          } else if (dist > 7) {
            activateDrag(ev.clientX, ev.clientY);
          }
        }
        if (dragging) {
          ev.preventDefault();
          updateGhostAndTarget(ev.clientX, ev.clientY);
        }
      };

      const onUp = (ev) => {
        const wasDragging = dragging;
        cleanup();
        if (wasDragging) {
          suppressMediaClickUntil = Date.now() + 260;
          const { laneEl, overTimeline } = findTimelineDropTargetAt(ev.clientX, ev.clientY);
          if (overTimeline) {
            addDroppedMediaToTimeline(payload, laneEl?.dataset?.trackId || null, ev.clientX);
          }
          activeDraggedMedia = null;
        }
      };

      const onCancel = () => {
        cancelled = true;
        cleanup();
        activeDraggedMedia = null;
      };

      if (isTouch) {
        holdTimer = setTimeout(() => {
          if (!cancelled) activateDrag(lastX, lastY);
        }, 200);
      }

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('touchmove', blockTouchScroll, { passive: false });
    });
  }

  function renderMediaLibraryGrid() {
    const grid = document.getElementById('veMediaLibraryGrid');
    if (!grid) return;
    grid.innerHTML = '';
    grid.classList.toggle('list-mode', mediaViewMode === 'list');

    const project = timeline.getProject();
    const query = (document.getElementById('veMediaSearchInput')?.value || '').trim().toLowerCase();
    const items = (project?.mediaLibrary || []).filter((m) => {
      const matchQuery = !query || (m.name || '').toLowerCase().includes(query);
      const matchType = mediaTypeFilter === 'all' || m.type === mediaTypeFilter;
      return matchQuery && matchType;
    });

    if (items.length === 0) {
      grid.innerHTML = `<div class="ve-media-empty-state"><span class="text-xs opacity-50">${query || mediaTypeFilter !== 'all' ? 'No matching media.' : 'No media imported yet. Drop files above or import from Cloud.'}</span></div>`;
      return;
    }

    items.forEach((item) => {
      const card = document.createElement('div');
      card.className = `ve-media-item ${item.missing ? 'missing' : ''} ${selectedMediaId === item.id ? 'selected-media' : ''}`;
      card.setAttribute('draggable', 'false');
      card.setAttribute('data-media-id', item.id);
      card.dataset.mediaId = item.id;

      const thumbImg = item.thumbUrl || generateFallbackThumbnail(item.type, item.name);
      const srcTag = item.missing ? 'MISSING' : ((item.source?.type || 'local').toUpperCase());
      const metaText = item.type === 'image'
        ? `${item.width ? `${item.width}x${item.height} • ` : ''}${formatFileSize(item.size)}`
        : `${tc.secondsToDisplayTime(item.duration)} • ${formatFileSize(item.size)}`;

      card.innerHTML = `
        <div class="ve-media-thumb-box">
          <img src="${escHtml(thumbImg)}" class="ve-media-thumb" alt="${escHtml(item.name)}" loading="lazy" draggable="false" />
          <span class="ve-media-badge badge-${escHtml(item.type)}">${escHtml(item.type.toUpperCase())}</span>
          <span class="ve-source-badge">${escHtml(srcTag)}</span>
          <div class="ve-media-actions-top">
            <button type="button" class="ve-media-mini-btn remove" title="Remove">${ico('close', 10)}</button>
            <div class="flex gap-1">
              <button type="button" class="ve-media-mini-btn source" title="Preview in Source Monitor">S</button>
              <button type="button" class="ve-media-mini-btn add" title="Add to Timeline">+</button>
            </div>
          </div>
        </div>
        <div class="ve-media-info">
          <span class="ve-media-title" title="${escHtml(item.name)}">${escHtml(item.name)}</span>
          <span class="ve-media-dur">${escHtml(metaText)}</span>
        </div>
      `;

      card.querySelector('.remove').addEventListener('click', (e) => { e.stopPropagation(); removeMediaAsset(item.id); });
      card.querySelector('.source').addEventListener('click', (e) => { e.stopPropagation(); loadIntoSourceMonitor(item); });
      card.querySelector('.add').addEventListener('click', (e) => {
        e.stopPropagation();
        addDroppedMediaToTimeline({
          mediaId: item.id,
          name: item.name,
          type: item.type,
          duration: item.duration,
        }, null, null);
      });

      // Single-click previews immediately in Source Monitor; double-click also starts playback
      card.addEventListener('click', (e) => {
        if (e.target.closest('.ve-media-mini-btn')) return;
        if (Date.now() < suppressMediaClickUntil) return;
        loadIntoSourceMonitor(item);
      });
      card.addEventListener('dblclick', (e) => {
        if (e.target.closest('.ve-media-mini-btn')) return;
        loadIntoSourceMonitor(item, { autoPlay: true });
      });

      // Unified Pointer Drag-to-Timeline (works on Desktop Mouse + Mobile Touch/Pen)
      bindMediaPointerDrag(card, () => ({
        mediaId: item.id,
        name: item.name,
        type: item.type,
        duration: item.duration,
      }));

      grid.appendChild(card);
    });
  }

  function refreshMissingMediaBanner() {
    const banner = document.getElementById('veMissingMediaBanner');
    const project = timeline.getProject();
    if (!banner || !project) return;
    const missing = (project.mediaLibrary || []).filter(m => m.missing || (!m.url && m.source?.type !== 'synthetic'));
    banner.classList.toggle('hidden', missing.length === 0);
  }

  // ========================================================================
  // SOURCE & PROGRAM MONITORS + INTERACTIVE OVERLAY CANVAS
  // ========================================================================
  function setMonitorLayout(layout) {
    monitorLayout = ['dual', 'program', 'source'].includes(layout) ? layout : 'dual';
    if (window.innerWidth <= 900 && monitorLayout === 'dual') {
      monitorLayout = activeMonitorTab === 'source' ? 'source' : 'program';
    }
    const sel = document.getElementById('veMonitorLayoutSelect');
    if (sel) sel.value = monitorLayout;

    const srcPane = document.getElementById('veSourceMonitorPane');
    const prgPane = document.getElementById('veProgramMonitorPane');
    if (srcPane) {
      srcPane.classList.toggle('hidden', monitorLayout === 'program');
      srcPane.classList.toggle('active-pane', activeMonitorTab === 'source');
    }
    if (prgPane) {
      prgPane.classList.toggle('hidden', monitorLayout === 'source');
      prgPane.classList.toggle('active-pane', activeMonitorTab === 'program');
    }

    document.querySelectorAll('.ve-monitor-tab').forEach((t) => {
      if (monitorLayout === 'dual') t.classList.toggle('active', t.dataset.monitor === activeMonitorTab);
      else t.classList.toggle('active', t.dataset.monitor === monitorLayout);
    });
    syncPlayPauseButton();
  }

  function updateSourceTimecodeDisplay() {
    if (activeMonitorTab !== 'source') return;
    const vid = document.getElementById('veSourceVideo');
    const tcDisplay = document.getElementById('veTimecodeDisplay');
    const project = timeline.getProject();
    const fps = project?.fps || 30;
    if (!tcDisplay || !vid) return;
    const cur = Number.isFinite(vid.currentTime) ? vid.currentTime : 0;
    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : (sourceState.duration || 0);
    tcDisplay.textContent = `SRC ${tc.secondsToTimecode(cur, fps)} / ${tc.secondsToTimecode(dur, fps)}`;
  }

  function stepActiveMonitorFrame(dir) {
    const project = timeline.getProject();
    const fps = project?.fps || 30;
    const vid = document.getElementById('veSourceVideo');
    if (activeMonitorTab === 'source' && isSourceMonitorPlayable()) {
      vid.pause();
      const maxDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : (sourceState.duration || 0);
      vid.currentTime = Math.max(0, Math.min(maxDur, (vid.currentTime || 0) + (dir / fps)));
      updateSourceTimecodeDisplay();
      syncPlayPauseButton();
      return;
    }
    playback.stepFrame(dir);
  }

  function setupMonitorArea() {
    const monTabs = document.querySelectorAll('.ve-monitor-tab');
    monTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeMonitorTab = btn.dataset.monitor;
        if (activeMonitorTab === 'program') {
          pauseSourceMonitorVideo();
          updatePlayheadUI(playback.getCurrentTime());
        } else {
          if (playback.getIsPlaying()) playback.pause();
          updateSourceTimecodeDisplay();
        }
        if (window.innerWidth <= 900 || monitorLayout !== 'dual') {
          setMonitorLayout(activeMonitorTab);
        } else {
          setMonitorLayout(monitorLayout);
        }
      });
    });

    document.getElementById('veSourceMonitorPane')?.addEventListener('pointerdown', () => {
      if (activeMonitorTab !== 'source') {
        activeMonitorTab = 'source';
        setMonitorLayout(monitorLayout);
        updateSourceTimecodeDisplay();
      }
    });

    document.getElementById('veProgramMonitorPane')?.addEventListener('pointerdown', () => {
      if (activeMonitorTab !== 'program') {
        activeMonitorTab = 'program';
        setMonitorLayout(monitorLayout);
        updatePlayheadUI(playback.getCurrentTime());
      }
    });

    const srcVid = document.getElementById('veSourceVideo');
    if (srcVid) {
      srcVid.addEventListener('play', () => {
        activeMonitorTab = 'source';
        if (playback.getIsPlaying()) playback.pause();
        setMonitorLayout(monitorLayout);
        syncPlayPauseButton();
      });
      srcVid.addEventListener('pause', () => syncPlayPauseButton());
      srcVid.addEventListener('ended', () => syncPlayPauseButton());
      srcVid.addEventListener('timeupdate', () => updateSourceTimecodeDisplay());
      srcVid.addEventListener('loadedmetadata', () => updateSourceTimecodeDisplay());
      srcVid.addEventListener('error', () => {
        const errCode = srcVid.error?.code;
        if (srcVid.getAttribute('src')) {
          notify(`Source video failed to decode (error ${errCode || 'unknown'}). Try H.264 MP4.`, 'warn');
        }
      });
    }

    document.getElementById('veMonitorLayoutSelect')?.addEventListener('change', (e) => {
      setMonitorLayout(e.target.value);
    });

    document.getElementById('veMonitorZoomSelect')?.addEventListener('change', (e) => {
      previewZoom = e.target.value || 'fit';
      const stage = document.getElementById('veProgramStage');
      if (stage) {
        stage.style.transform = previewZoom === 'fit' ? 'none' : `scale(${Number(previewZoom)})`;
      }
    });

    document.getElementById('vePreviewResSelect')?.addEventListener('change', (e) => {
      previewRes = Number(e.target.value) || 1.0;
      playback.setPreviewResolution(previewRes);
    });

    const bypassBtn = document.getElementById('veBtnBypassGrade');
    if (bypassBtn) {
      bypassBtn.addEventListener('click', () => {
        bypassGradeEnabled = !bypassGradeEnabled;
        bypassBtn.classList.toggle('active', bypassGradeEnabled);
        playback.setRenderOptions({ bypassGrading: bypassGradeEnabled });
      });
    }

    const loopBtn = document.getElementById('veBtnLoopPlay');
    if (loopBtn) {
      loopBtn.addEventListener('click', () => {
        isLooping = !isLooping;
        loopBtn.classList.toggle('active', isLooping);
        playback.setLooping(isLooping);
      });
    }

    const playBtn = document.getElementById('veBtnPlayPause');
    const backBtn = document.getElementById('veBtnStepBack');
    const fwdBtn = document.getElementById('veBtnStepForward');
    const fsBtn = document.getElementById('veBtnFullscreen');
    const wipeBtn = document.getElementById('veBtnToggleBeforeAfter');
    const safeBtn = document.getElementById('veBtnToggleSafeMargins');

    if (playBtn) {
      playBtn.addEventListener('click', () => {
        toggleActiveMonitorPlay();
      });
    }
    if (backBtn) backBtn.addEventListener('click', () => stepActiveMonitorFrame(-1));
    if (fwdBtn) fwdBtn.addEventListener('click', () => stepActiveMonitorFrame(1));
    if (fsBtn) {
      fsBtn.addEventListener('click', () => {
        const w = document.getElementById('veCanvasWrapper');
        if (!w) return;
        if (w.requestFullscreen && !document.fullscreenElement) {
          w.requestFullscreen().catch(() => {
            document.body.classList.toggle('ve-ios-immersive');
          });
        } else if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          document.body.classList.toggle('ve-ios-immersive');
        }
      });
    }

    if (wipeBtn) {
      wipeBtn.addEventListener('click', () => {
        compareWipeEnabled = !compareWipeEnabled;
        wipeBtn.classList.toggle('active', compareWipeEnabled);
        playback.setRenderOptions({ compareSplitX: compareWipeEnabled ? compareSplitX : null });
        drawProgramOverlay();
      });
    }

    if (safeBtn) {
      safeBtn.addEventListener('click', () => {
        safeMarginsEnabled = !safeMarginsEnabled;
        safeBtn.classList.toggle('active', safeMarginsEnabled);
        drawProgramOverlay();
      });
    }

    // Source Monitor Mark In/Out, Insert/Overwrite, and Drag/Click to Timeline
    document.getElementById('veBtnSourceMarkIn')?.addEventListener('click', () => markSourcePoint('in'));
    document.getElementById('veBtnSourceMarkOut')?.addEventListener('click', () => markSourcePoint('out'));
    document.getElementById('veBtnSourceInsert')?.addEventListener('click', () => commitSourceEdit('insert'));
    document.getElementById('veBtnSourceOverwrite')?.addEventListener('click', () => commitSourceEdit('overwrite'));

    const dragSourceBtn = document.getElementById('veBtnSourceDragTimeline');
    if (dragSourceBtn) {
      const getSourcePayload = () => {
        const project = timeline.getProject();
        const item = project?.mediaLibrary?.find(m => m.id === sourceState.mediaId);
        if (!item) return null;
        return {
          mediaId: item.id,
          name: item.name,
          type: item.type,
          duration: Math.max(0.2, sourceState.outPoint - sourceState.inPoint),
          inPoint: sourceState.inPoint,
          outPoint: sourceState.outPoint,
        };
      };
      bindMediaPointerDrag(dragSourceBtn, getSourcePayload);
      dragSourceBtn.addEventListener('click', () => {
        if (Date.now() < suppressMediaClickUntil) return;
        const payload = getSourcePayload();
        if (!payload) {
          notify('Click a media item first to load it in Source Monitor', 'warn');
          return;
        }
        addDroppedMediaToTimeline(payload, null, null);
      });
    }

    setMonitorLayout(monitorLayout);
    setupProgramOverlayInteractions();
  }

  async function loadIntoSourceMonitor(item, options = {}) {
    if (!item) return;
    const loadSeq = ++sourceLoadSeq;
    const autoPlay = Boolean(options.autoPlay);
    const autoSwitchMobile = options.autoSwitchMobile !== false;

    selectedMediaId = item.id;
    document.querySelectorAll('.ve-media-item').forEach((card) => {
      card.classList.toggle('selected-media', card.dataset.mediaId === item.id);
    });

    // Resolve valid playable URL even after page reload or restored project
    let resolvedUrl = item.url || '';
    if (!resolvedUrl) {
      const regEl = playback.getMediaElement(item.id);
      if (regEl && regEl.src) resolvedUrl = regEl.src;
    }
    if (!resolvedUrl || item.missing) {
      try {
        const blob = await storage.getMediaBlob(item.id);
        if (blob) {
          resolvedUrl = URL.createObjectURL(blob);
          item.url = resolvedUrl;
          item.missing = false;
          if (!playback.getMediaElement(item.id)) {
            createAndRegisterMediaElement(item.id, item.type, resolvedUrl, item.thumbUrl);
          }
        }
      } catch (_) {}
    }
    if (loadSeq !== sourceLoadSeq) return;

    sourceState = {
      mediaId: item.id,
      inPoint: 0,
      outPoint: Math.max(0.5, item.duration || 5),
      duration: Math.max(0.5, item.duration || 5),
    };

    const title = document.getElementById('veSourceClipTitle');
    const vid = document.getElementById('veSourceVideo');
    const img = document.getElementById('veSourceImg');
    const emptyHint = document.getElementById('veSourceEmptyHint');
    if (title) title.textContent = `${item.name} (${tc.secondsToDisplayTime(sourceState.duration)})`;
    if (emptyHint) emptyHint.classList.add('hidden');

    if (item.type === 'video' || item.type === 'audio') {
      img?.classList.add('hidden');
      if (vid) {
        try { vid.pause(); } catch (_) {}
        vid.setAttribute('playsinline', '');
        vid.setAttribute('webkit-playsinline', 'true');
        vid.playsInline = true;
        vid.preload = 'auto';
        vid.muted = false;
        vid.poster = item.thumbUrl || '';
        vid.classList.remove('hidden');

        if (!resolvedUrl) {
          notify(`Media file "${item.name}" is offline. Please re-import or relink it.`, 'warn');
        } else {
          const onMetaReady = () => {
            if (loadSeq !== sourceLoadSeq) return;
            if (Number.isFinite(vid.duration) && vid.duration > 0) {
              sourceState.duration = vid.duration;
              sourceState.outPoint = vid.duration;
              item.duration = vid.duration;
              if (title) title.textContent = `${item.name} (${tc.secondsToDisplayTime(vid.duration)})`;
              const outLbl = document.getElementById('veSourceOutLabel');
              if (outLbl) outLbl.textContent = tc.secondsToDisplayTime(sourceState.outPoint);
            }
            // Nudge to 0.01s so iOS Safari / Chrome immediately paints first video frame instead of black
            if (!autoPlay && vid.currentTime === 0 && (vid.duration || 0) > 0.05) {
              try { vid.currentTime = 0.01; } catch (_) {}
            }
            if (autoPlay) {
              vid.play().catch(() => {
                vid.muted = true;
                vid.play().catch(() => {});
              });
            }
            updateSourceTimecodeDisplay();
            syncPlayPauseButton();
          };
          vid.addEventListener('loadedmetadata', onMetaReady, { once: true });
          vid.src = resolvedUrl;
          try { vid.load(); } catch (_) {}
        }
      }
    } else {
      pauseSourceMonitorVideo();
      vid?.classList.add('hidden');
      if (img) {
        img.src = resolvedUrl || item.thumbUrl || '';
        img.classList.remove('hidden');
      }
    }

    const inLbl = document.getElementById('veSourceInLabel');
    const outLbl = document.getElementById('veSourceOutLabel');
    if (inLbl) inLbl.textContent = tc.secondsToDisplayTime(sourceState.inPoint);
    if (outLbl) outLbl.textContent = tc.secondsToDisplayTime(sourceState.outPoint);

    if (autoSwitchMobile || window.innerWidth > 900) {
      activeMonitorTab = 'source';
      if (window.innerWidth <= 900) setMonitorLayout('source');
      else if (monitorLayout === 'program') setMonitorLayout('dual');
      else setMonitorLayout(monitorLayout);
      updateSourceTimecodeDisplay();
    }
    syncPlayPauseButton();
  }

  function markSourcePoint(which) {
    const vid = document.getElementById('veSourceVideo');
    const cur = vid && !vid.classList.contains('hidden') ? (vid.currentTime || 0) : (which === 'in' ? 0 : sourceState.duration);
    if (which === 'in') {
      sourceState.inPoint = Math.max(0, Math.min(cur, sourceState.outPoint - 0.1));
      const el = document.getElementById('veSourceInLabel');
      if (el) el.textContent = tc.secondsToDisplayTime(sourceState.inPoint);
    } else {
      sourceState.outPoint = Math.max(sourceState.inPoint + 0.1, Math.min(sourceState.duration, cur || sourceState.duration));
      const el = document.getElementById('veSourceOutLabel');
      if (el) el.textContent = tc.secondsToDisplayTime(sourceState.outPoint);
    }
  }

  function commitSourceEdit(mode = 'insert') {
    const project = timeline.getProject();
    if (!project || !sourceState.mediaId) {
      notify('Load a media clip in Source Monitor first', 'warn');
      return;
    }
    const item = project.mediaLibrary.find(m => m.id === sourceState.mediaId);
    if (!item) return;
    const track = resolveTargetTrackForMedia(item.type, null);
    if (!track) return;
    const dur = Math.max(0.2, sourceState.outPoint - sourceState.inPoint);
    const dropTime = playback.getCurrentTime();
    const clipPayload = {
      mediaId: item.id,
      name: item.name,
      type: item.type,
      start: dropTime,
      duration: dur,
      inPoint: sourceState.inPoint,
      outPoint: sourceState.outPoint,
    };
    if (mode === 'insert') timeline.insertClipAt(track.id, clipPayload);
    else timeline.overwriteClipAt(track.id, clipPayload);
    activeMonitorTab = 'program';
    pauseSourceMonitorVideo();
    if (window.innerWidth <= 900) setMonitorLayout('program');
    else setMonitorLayout(monitorLayout);
    playback.seek(dropTime);
    setTimeout(() => playback.renderCurrentFrame(), 60);
    notify(`${mode === 'insert' ? 'Inserted' : 'Overwrote'} ${item.name} at playhead`, 'success');
  }

  function setupProgramOverlayInteractions() {
    const overlay = document.getElementById('veOverlayCanvas');
    if (!overlay) return;

    let dragState = null;

    const getNormCoords = (e) => {
      const rect = overlay.getBoundingClientRect();
      return {
        nx: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
        ny: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
      };
    };

    overlay.addEventListener('pointerdown', (e) => {
      const { nx, ny } = getNormCoords(e);

      // 1. Wipe Divider Dragging
      if (compareWipeEnabled && Math.abs(nx - compareSplitX) < 0.04) {
        dragState = { kind: 'wipe' };
        return;
      }

      const clip = timeline.getSelectedClip();
      if (!clip) return;

      // 2. Mask Interactive Vertex / Pen / Box Editing
      if (activeTool === 'mask' || activeInspectorTab === 'mask') {
        const mask = (clip.masks || []).find(m => m.id === selectedMaskId) || (clip.masks || [])[0];
        if (mask) {
          selectedMaskId = mask.id;
          if (mask.shape === 'polygon' || mask.shape === 'bezier') {
            const hitIdx = (mask.points || []).findIndex(pt => Math.hypot(pt.x - nx, pt.y - ny) < 0.035);
            if (hitIdx !== -1) {
              selectedVertexIdx = hitIdx;
              dragState = { kind: 'mask-vertex', mask, idx: hitIdx };
              drawProgramOverlay();
              return;
            }
            // Add new point if in mask pen tool mode
            if (activeTool === 'mask') {
              mask.points = mask.points || [];
              mask.points.push({ x: nx, y: ny, inX: nx - 0.04, inY: ny, outX: nx + 0.04, outY: ny });
              selectedVertexIdx = mask.points.length - 1;
              timeline.pushHistory();
              playback.renderCurrentFrame();
              return;
            }
          } else {
            if (Math.hypot(mask.x - nx, mask.y - ny) < Math.max(0.15, mask.width * 0.5)) {
              dragState = { kind: 'mask-center', mask, startX: nx, startY: ny, origX: mask.x, origY: mask.y };
              return;
            }
          }
        }
      }

      // 3. Tracker Region Box Dragging
      if (activeTool === 'track' || activeInspectorTab === 'track') {
        dragState = { kind: 'track-box', startX: nx, startY: ny };
        activeTrackBox.x = nx;
        activeTrackBox.y = ny;
        drawProgramOverlay();
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!dragState) return;
      const { nx, ny } = getNormCoords(e);
      if (dragState.kind === 'wipe') {
        compareSplitX = Math.max(0.05, Math.min(0.95, nx));
        playback.setRenderOptions({ compareSplitX });
      } else if (dragState.kind === 'mask-vertex') {
        const pt = dragState.mask.points[dragState.idx];
        const dx = nx - pt.x;
        const dy = ny - pt.y;
        pt.x = nx;
        pt.y = ny;
        pt.inX = (pt.inX ?? nx) + dx;
        pt.inY = (pt.inY ?? ny) + dy;
        pt.outX = (pt.outX ?? nx) + dx;
        pt.outY = (pt.outY ?? ny) + dy;
        playback.renderCurrentFrame();
      } else if (dragState.kind === 'mask-center') {
        dragState.mask.x = Math.max(0, Math.min(1, dragState.origX + (nx - dragState.startX)));
        dragState.mask.y = Math.max(0, Math.min(1, dragState.origY + (ny - dragState.startY)));
        playback.renderCurrentFrame();
      } else if (dragState.kind === 'track-box') {
        const w = Math.max(0.04, Math.min(0.5, Math.abs(nx - dragState.startX) * 2));
        const h = Math.max(0.04, Math.min(0.5, Math.abs(ny - dragState.startY) * 2));
        activeTrackBox.w = Math.round(w * 100) / 100;
        activeTrackBox.h = Math.round(h * 100) / 100;
        drawProgramOverlay();
      }
    });

    window.addEventListener('pointerup', () => {
      if (dragState) {
        if (dragState.kind !== 'wipe') {
          timeline.pushHistory();
          scheduleAutosave();
          if (dragState.kind === 'track-box') updateInspectorUI(timeline.getSelectedClip());
        }
        dragState = null;
      }
    });
  }

  function drawProgramOverlay() {
    const overlay = document.getElementById('veOverlayCanvas');
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    const w = overlay.width;
    const h = overlay.height;
    ctx.clearRect(0, 0, w, h);

    const t = playback.getCurrentTime();

    if (safeMarginsEnabled) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
      ctx.strokeRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8);
      ctx.restore();
    }

    if (compareWipeEnabled) {
      const sx = compareSplitX * w;
      ctx.save();
      ctx.strokeStyle = '#2d8ceb';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
      ctx.fillStyle = '#2d8ceb';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('BEFORE', Math.max(12, sx - 74), 24);
      ctx.fillText('AFTER', Math.min(w - 64, sx + 12), 24);
      ctx.restore();
    }

    const clip = timeline.getSelectedClip();
    if (!clip) return;

    if ((activeInspectorTab === 'mask' || activeTool === 'mask') && maskEngine && Array.isArray(clip.masks)) {
      const activeMask = clip.masks.find(m => m.id === selectedMaskId) || clip.masks[0];
      if (activeMask) {
        maskEngine.drawMaskOverlay(ctx, activeMask, w, h, t, selectedVertexIdx);
      }
    }

    if (activeInspectorTab === 'track' || activeTool === 'track') {
      ctx.save();
      let bx = activeTrackBox.x * w;
      let by = activeTrackBox.y * h;
      if (clip.tracking && tracker) {
        const evalPt = tracker.evaluateTrackAtTime(clip.tracking, t);
        if (evalPt) {
          bx = evalPt.x * w;
          by = evalPt.y * h;
        }
      }
      const bw = activeTrackBox.w * w;
      const bh = activeTrackBox.h * h;
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx - bw / 2, by - bh / 2, bw, bh);
      ctx.beginPath();
      ctx.moveTo(bx - 10, by); ctx.lineTo(bx + 10, by);
      ctx.moveTo(bx, by - 10); ctx.lineTo(bx, by + 10);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ========================================================================
  // EFFECTS, LUTS, TEXT, AUDIO LIBRARIES
  // ========================================================================
  function setupEffectsLibrary() {
    document.getElementById('veBtnAddAdjustmentLayer')?.addEventListener('click', () => {
      const p = timeline.getProject();
      const track = p?.tracks.find(t => t.type === 'adjustment') || timeline.addTrack('adjustment', 'Adjustment');
      if (track) {
        timeline.addClipToTrack(track.id, {
          name: 'Adjustment Grade',
          type: 'adjustment',
          start: playback.getCurrentTime(),
          duration: 5,
        });
        notify('Added Adjustment Layer clip', 'success');
      }
    });

    document.getElementById('veBtnAddEffectsLayer')?.addEventListener('click', () => {
      const p = timeline.getProject();
      const track = p?.tracks.find(t => t.type === 'adjustment') || timeline.addTrack('adjustment', 'Effects');
      if (track) {
        timeline.addClipToTrack(track.id, {
          name: 'Effects Grade FX',
          type: 'effects',
          start: playback.getCurrentTime(),
          duration: 4,
          color: { ...(cg ? cg.createDefaultGrading() : {}), vignette: 35, contrast: 15 },
        });
        notify('Added Effects Layer clip', 'success');
      }
    });

    const lutBtn = document.getElementById('veBtnImportCubeLut');
    const lutInput = document.getElementById('veCubeLutInput');
    if (lutBtn && lutInput) {
      lutBtn.addEventListener('click', () => lutInput.click());
      lutInput.addEventListener('change', async () => {
        const file = lutInput.files?.[0];
        lutInput.value = '';
        if (!file || !cg) return;
        try {
          const text = await file.text();
          const parsed = cg.parseCubeLut(text, file.name.replace(/\.cube$/i, ''));
          const p = timeline.getProject();
          if (p) {
            p.luts = p.luts || [];
            p.luts.push(parsed);
            timeline.pushHistory();
            scheduleAutosave();
            renderLoadedLutsList();
            const sel = timeline.getSelectedClip();
            if (sel) {
              sel.color = sel.color || cg.createDefaultGrading();
              sel.color.lutId = parsed.id;
              playback.renderCurrentFrame();
              updateInspectorUI(sel);
            }
            notify(`Imported .cube LUT: ${parsed.name} (${parsed.type})`, 'success');
          }
        } catch (err) {
          notify(`LUT parse error: ${err.message}`, 'error');
        }
      });
    }
    renderLoadedLutsList();

    const tGrid = document.getElementById('veTransitionsGrid');
    if (tGrid) {
      [
        { id: 'fade', name: 'Fade In/Out' },
        { id: 'crossDissolve', name: 'Cross Dissolve' },
        { id: 'slideLeft', name: 'Slide Left' },
        { id: 'slideRight', name: 'Slide Right' },
        { id: 'zoomIn', name: 'Zoom In' },
        { id: 'zoomOut', name: 'Zoom Out' },
      ].forEach((tr) => {
        const card = document.createElement('div');
        card.className = 've-preset-card';
        card.innerHTML = `<div>${tr.name}</div>`;
        card.addEventListener('click', () => {
          const sel = timeline.getSelectedClip();
          if (!sel) return notify('Select a clip on timeline first', 'warn');
          sel.transition = { in: tr.id, out: tr.id, duration: 0.5 };
          timeline.pushHistory();
          playback.renderCurrentFrame();
          notify(`Applied ${tr.name}`, 'success');
        });
        tGrid.appendChild(card);
      });
    }

    const fGrid = document.getElementById('veFiltersGrid');
    if (fGrid) {
      [
        { id: 'none', name: 'Original' },
        { id: 'cinematic', name: 'Cinematic' },
        { id: 'vintage', name: 'Vintage' },
        { id: 'warm', name: 'Warm Sunset' },
        { id: 'cool', name: 'Cool Teal' },
        { id: 'film', name: 'Analog Film' },
        { id: 'bw', name: 'B & W' },
        { id: 'cyberpunk', name: 'Cyberpunk' },
        { id: 'moody', name: 'Moody Dark' },
      ].forEach((f) => {
        const card = document.createElement('div');
        card.className = 've-preset-card';
        card.innerHTML = `<div>${f.name}</div>`;
        card.addEventListener('click', () => {
          const sel = timeline.getSelectedClip();
          if (!sel) return notify('Select a clip on timeline first', 'warn');
          sel.filterPreset = f.id;
          timeline.pushHistory();
          playback.renderCurrentFrame();
          notify(`Applied ${f.name} filter`, 'success');
        });
        fGrid.appendChild(card);
      });
    }
  }

  function renderLoadedLutsList() {
    const list = document.getElementById('veLoadedLutsList');
    const p = timeline.getProject();
    if (!list || !p) return;
    if (!p.luts || p.luts.length === 0) {
      list.innerHTML = `<div class="opacity-50 text-[10px]">No .cube LUTs loaded yet.</div>`;
      return;
    }
    list.innerHTML = p.luts.map(l => `
      <div class="flex items-center justify-between p-1.5 rounded bg-white/5 border border-white/10">
        <span class="truncate">${escHtml(l.name)} (${l.type}, ${l.size})</span>
        <button type="button" class="ve-btn-sm ve-apply-lut-btn" data-lut="${escHtml(l.id)}">Apply</button>
      </div>
    `).join('');
    list.querySelectorAll('.ve-apply-lut-btn').forEach(b => {
      b.addEventListener('click', () => {
        const sel = timeline.getSelectedClip();
        if (!sel) return notify('Select a visual or adjustment clip first', 'warn');
        sel.color = sel.color || cg.createDefaultGrading();
        sel.color.lutId = b.dataset.lut;
        timeline.pushHistory();
        playback.renderCurrentFrame();
        updateInspectorUI(sel);
      });
    });
  }

  function setupTextLibrary() {
    const tStart = () => playback.getCurrentTime();
    document.getElementById('veBtnAddHeadingText')?.addEventListener('click', () => {
      timeline.addClipToTrack('track_t1', { name: 'Main Title', type: 'text', text: 'HEADLINE TITLE', start: tStart(), duration: 4, textStyle: { fontSize: 54, fontWeight: '800', color: '#ffffff', shadowBlur: 10 } });
    });
    document.getElementById('veBtnAddLowerThirdText')?.addEventListener('click', () => {
      timeline.addClipToTrack('track_t1', { name: 'Lower Third', type: 'text', text: 'SPEAKER NAME • TITLE', start: tStart(), duration: 4, transform: { positionX: -18, positionY: 34, scale: 1, rotation: 0, opacity: 1 }, textStyle: { fontSize: 30, fontWeight: '700', color: '#ffffff', backgroundColor: 'rgba(255, 90, 38, 0.85)' } });
    });
    document.getElementById('veBtnAddSubtitleText')?.addEventListener('click', () => {
      timeline.addClipToTrack('track_t1', { name: 'Subtitle', type: 'text', text: 'Caption Subtitle Text', start: tStart(), duration: 3, transform: { positionX: 0, positionY: 36, scale: 1, rotation: 0, opacity: 1 }, textStyle: { fontSize: 30, fontWeight: '600', color: '#facc15', backgroundColor: 'rgba(0,0,0,0.65)' } });
    });
    document.getElementById('veBtnAddBodyText')?.addEventListener('click', () => {
      timeline.addClipToTrack('track_t1', { name: 'Body Text', type: 'text', text: 'Standard narrative caption', start: tStart(), duration: 4, textStyle: { fontSize: 24, fontWeight: '400', color: '#f1f5f9' } });
    });

    const subInput = document.getElementById('veSubtitleFileInput');
    document.getElementById('veBtnImportSrt')?.addEventListener('click', () => subInput?.click());
    subInput?.addEventListener('change', async () => {
      const f = subInput.files?.[0];
      if (!f) return;
      const text = await f.text();
      const blocks = text.replace(/\r\n/g, '\n').split('\n\n');
      let count = 0;
      const parseSec = (ts) => {
        const parts = ts.replace(',', '.').split(':').map(Number);
        return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : 0;
      };
      blocks.forEach((b) => {
        const lines = b.trim().split('\n');
        const tl = lines.find(l => l.includes('-->'));
        if (tl) {
          const [s, e] = tl.split('-->').map(x => parseSec(x.trim()));
          const cap = lines.slice(lines.indexOf(tl) + 1).join(' ');
          if (cap && e > s) {
            timeline.addClipToTrack('track_t1', { name: `Sub: ${cap.slice(0, 14)}`, type: 'text', text: cap, start: s, duration: e - s, textStyle: { fontSize: 28, fontWeight: '600', color: '#ffffff', backgroundColor: 'rgba(0,0,0,0.55)' } });
            count++;
          }
        }
      });
      if (count > 0) notify(`Imported ${count} captions`, 'success');
    });
  }

  function setupAudioLibrary() {
    const list = document.getElementById('veAudioPresetsList');
    document.getElementById('veBtnImportAudioDirect')?.addEventListener('click', () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'audio/*,.mp3,.wav,.aac,.m4a,.ogg,.flac';
      inp.onchange = () => { if (inp.files?.[0]) importMediaFile(inp.files[0]); };
      inp.click();
    });

    if (list) {
      [
        { name: 'Cinematic Boom', dur: 3.5 },
        { name: 'Whoosh Transition', dur: 1.2 },
        { name: 'Lo-Fi Pulse', dur: 12.0 },
        { name: 'Ambient Pad', dur: 8.0 },
      ].forEach((s) => {
        const row = document.createElement('div');
        row.className = 've-preset-card flex justify-between items-center';
        row.innerHTML = `<span>${s.name}</span><span class="opacity-50">${s.dur}s</span>`;
        row.addEventListener('click', () => createSyntheticAudioClip(s.name, s.dur));
        list.appendChild(row);
      });
    }
  }

  async function createSyntheticAudioClip(name, dur) {
    const audioCtx = audio.getAudioContext();
    if (!audioCtx) return;
    const sr = audioCtx.sampleRate;
    const n = Math.floor(sr * dur);
    const buf = audioCtx.createBuffer(2, n, sr);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const val = Math.sin(2 * Math.PI * (220 + Math.sin(t * 4) * 75) * t) * Math.exp(-t * 0.8) * 0.25;
      L[i] = val; R[i] = val;
    }
    const mediaId = tc.generateId('syn_aud');
    audio.decodeAudioData(mediaId, buf);
    timeline.addClipToTrack('track_a2', { mediaId, name, type: 'audio', start: playback.getCurrentTime(), duration: dur, inPoint: 0, outPoint: dur, volume: 0.8 });
  }

  // ========================================================================
  // CENTRALIZED CLOUD / FTP / SFTP / MCP CONNECTIONS MANAGER (Section 6.8)
  // ========================================================================
  function setupConnectionsPanel() {
    document.querySelectorAll('#veConnProviderTabs button').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#veConnProviderTabs button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeConnProvider = btn.dataset.provider;
        renderConnectionsPanel();
      });
    });
    if (cloud) {
      cloud.restoreNonSecretProfiles();
      cloud.loadPublicOAuthConfig().then(() => renderConnectionsPanel()).catch(() => {});
    }
    renderConnectionsPanel();
  }

  async function renderConnectionsPanel() {
    const body = document.getElementById('veConnectionsBody');
    if (!body || !cloud) return;
    const summaries = cloud.getAllConnectionSummaries();

    if (activeConnProvider === 'gdrive' || activeConnProvider === 'onedrive') {
      const isDrive = activeConnProvider === 'gdrive';
      const info = isDrive ? summaries.gdrive : summaries.onedrive;
      const label = isDrive ? 'Google Drive' : 'Microsoft OneDrive';
      body.innerHTML = `
        <div class="ve-section-card space-y-2">
          <div class="flex justify-between items-center">
            <span class="font-bold">${label}</span>
            <span class="text-[10px] px-1.5 py-0.5 rounded ${info.connected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 opacity-70'}">${escHtml(info.status.toUpperCase())}</span>
          </div>
          ${info.connected ? `<div class="opacity-80">Signed in: <b>${escHtml(info.accountName || info.accountEmail || 'User')}</b></div>` : ''}
          <div>
            <label class="opacity-60 block mb-0.5">OAuth Client ID (User / Server Config)</label>
            <input type="text" id="veCloudClientIdInput" class="ve-input-dark w-full" value="${escHtml(info.clientId || '')}" placeholder="Enter your OAuth 2.0 Web Client ID" />
          </div>
          <label class="flex items-center gap-1.5 opacity-80">
            <input type="checkbox" id="veCloudAllowWrite" /> Allow Save Project / Export Upload to ${label}
          </label>
          <div class="flex gap-1.5">
            ${info.connected
              ? `<button type="button" class="ve-btn-sm flex-1 justify-center" id="veBtnCloudBrowse">Browse Files</button>
                 <button type="button" class="ve-btn-sm danger" id="veBtnCloudDisconnect">Disconnect</button>`
              : `<button type="button" class="ve-btn-primary w-full" id="veBtnCloudConnect">Sign in with ${label}</button>`}
          </div>
        </div>
        <div id="veCloudFileBrowser" class="space-y-1"></div>
      `;

      document.getElementById('veBtnCloudConnect')?.addEventListener('click', async () => {
        const clientId = document.getElementById('veCloudClientIdInput')?.value.trim();
        const allowWrite = Boolean(document.getElementById('veCloudAllowWrite')?.checked);
        try {
          if (isDrive) await cloud.connectGoogleDrive({ clientId, allowWrite });
          else await cloud.connectOneDrive({ clientId, allowWrite });
          notify(`Connected to ${label}`, 'success');
          renderConnectionsPanel();
        } catch (err) {
          notify(err.message, 'error');
        }
      });

      document.getElementById('veBtnCloudDisconnect')?.addEventListener('click', async () => {
        if (isDrive) await cloud.disconnectGoogleDrive();
        else await cloud.disconnectOneDrive();
        notify(`Disconnected ${label}`, 'info');
        renderConnectionsPanel();
      });

      document.getElementById('veBtnCloudBrowse')?.addEventListener('click', async () => {
        const listBox = document.getElementById('veCloudFileBrowser');
        if (!listBox) return;
        listBox.innerHTML = `<div class="opacity-60">Loading remote directory...</div>`;
        try {
          const files = isDrive ? await cloud.listGoogleDriveFiles() : await cloud.listOneDriveFiles();
          renderRemoteFilesList(listBox, files, async (fileObj) => {
            const blob = isDrive ? await cloud.downloadGoogleDriveFile(fileObj.id) : await cloud.downloadOneDriveFile(fileObj.id);
            const f = new File([blob], fileObj.name, { type: blob.type || fileObj.mimeType || 'application/octet-stream' });
            await importMediaFile(f, { type: fileObj.provider, location: fileObj.name, remoteId: fileObj.id, mode: 'local-copy' });
          });
        } catch (err) {
          listBox.innerHTML = `<div class="text-[#f08a8a]">${escHtml(err.message)}</div>`;
        }
      });
    } else if (activeConnProvider === 'ftp') {
      const f = summaries.ftp;
      body.innerHTML = `
        <div class="ve-section-card space-y-1.5">
          <div class="flex justify-between items-center">
            <span class="font-bold">FTP / FTPS / SFTP</span>
            <span class="text-[10px] opacity-70">Volatile Password (Never Saved)</span>
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <select id="veFtpProto" class="ve-select-sm w-full">
              <option value="sftp" ${f.protocol === 'sftp' ? 'selected' : ''}>SFTP (Companion)</option>
              <option value="ftps" ${f.protocol === 'ftps' ? 'selected' : ''}>FTPS (TLS Gateway)</option>
              <option value="ftp" ${f.protocol === 'ftp' ? 'selected' : ''}>FTP (Gateway)</option>
            </select>
            <input type="number" id="veFtpPort" class="ve-input-dark w-full" value="${f.port || 22}" placeholder="Port" />
          </div>
          <input type="text" id="veFtpHost" class="ve-input-dark w-full" value="${escHtml(f.host || '')}" placeholder="Hostname (e.g. files.example.com)" />
          <div class="grid grid-cols-2 gap-1.5">
            <input type="text" id="veFtpUser" class="ve-input-dark w-full" value="${escHtml(f.username || '')}" placeholder="Username" />
            <input type="password" id="veFtpPass" class="ve-input-dark w-full" value="" placeholder="Password (session only)" />
          </div>
          <input type="text" id="veFtpDir" class="ve-input-dark w-full" value="${escHtml(f.remoteDir || '/')}" placeholder="Remote Folder (/)" />
          <input type="text" id="veFtpGateway" class="ve-input-dark w-full" value="${escHtml(f.gatewayUrl || '')}" placeholder="Optional Companion Bridge URL (for SFTP)" />
          <button type="button" class="ve-btn-primary w-full" id="veBtnFtpConnect">Connect & List Directory</button>
        </div>
        <div id="veFtpFileBrowser" class="space-y-1"></div>
      `;

      document.getElementById('veBtnFtpConnect')?.addEventListener('click', async () => {
        const cfg = {
          protocol: document.getElementById('veFtpProto').value,
          port: Number(document.getElementById('veFtpPort').value || 21),
          host: document.getElementById('veFtpHost').value.trim(),
          username: document.getElementById('veFtpUser').value.trim(),
          password: document.getElementById('veFtpPass').value,
          remoteDir: document.getElementById('veFtpDir').value.trim() || '/',
          gatewayUrl: document.getElementById('veFtpGateway').value.trim(),
        };
        const out = document.getElementById('veFtpFileBrowser');
        if (out) out.innerHTML = `<div class="opacity-60">Connecting...</div>`;
        try {
          cloud.configureFtpConnection(cfg);
          const files = await cloud.listFtpDirectory(cfg.remoteDir);
          renderRemoteFilesList(out, files, async (item) => {
            const fullPath = `${cfg.remoteDir.replace(/\/$/, '')}/${item.name}`;
            const blob = await cloud.downloadFtpFile(fullPath);
            const fObj = new File([blob], item.name, { type: blob.type || 'application/octet-stream' });
            await importMediaFile(fObj, { type: cfg.protocol, location: `${cfg.host}${fullPath}`, mode: 'local-copy' });
          });
        } catch (err) {
          if (out) out.innerHTML = `<div class="text-[#f08a8a]">${escHtml(err.message)}</div>`;
        }
      });
    } else if (activeConnProvider === 'mcp') {
      const mcpList = summaries.mcpServers || [];
      body.innerHTML = `
        <div class="ve-section-card space-y-1.5">
          <div class="font-bold">Add Compatible MCP Server (JSON-RPC 2.0)</div>
          <input type="text" id="veMcpName" class="ve-input-dark w-full" placeholder="Server Name (e.g. Studio Asset MCP)" />
          <input type="url" id="veMcpEndpoint" class="ve-input-dark w-full" placeholder="HTTPS or Localhost MCP Endpoint URL" />
          <input type="password" id="veMcpToken" class="ve-input-dark w-full" placeholder="Optional Bearer Token (session only)" />
          <button type="button" class="ve-btn-primary w-full" id="veBtnAddMcp">Add & Discover Capabilities</button>
        </div>
        <div class="space-y-2" id="veMcpServersList">
          ${mcpList.length === 0 ? `<div class="opacity-50">No MCP servers configured.</div>` : mcpList.map(s => `
            <div class="ve-section-card space-y-1.5">
              <div class="flex justify-between items-center">
                <b>${escHtml(s.name)}</b>
                <span class="text-[10px] ${s.connected ? 'text-emerald-300' : 'opacity-60'}">${escHtml(s.status)}</span>
              </div>
              <div class="text-[10px] opacity-60 truncate">${escHtml(s.endpoint)}</div>
              <div class="flex gap-1">
                <button type="button" class="ve-btn-sm flex-1 justify-center ve-mcp-discover" data-id="${escHtml(s.id)}">Discover</button>
                <button type="button" class="ve-btn-sm flex-1 justify-center ve-mcp-browse" data-id="${escHtml(s.id)}">Resources (${s.resourceCount})</button>
                <button type="button" class="ve-btn-sm danger ve-mcp-del" data-id="${escHtml(s.id)}">${ico('close', 11)}</button>
              </div>
              <div id="veMcpRes_${escHtml(s.id)}" class="space-y-1"></div>
            </div>
          `).join('')}
        </div>
      `;

      document.getElementById('veBtnAddMcp')?.addEventListener('click', async () => {
        const name = document.getElementById('veMcpName').value.trim();
        const endpoint = document.getElementById('veMcpEndpoint').value.trim();
        const authToken = document.getElementById('veMcpToken').value;
        try {
          const srv = cloud.addMcpServer({ name, endpoint, authToken });
          await cloud.discoverMcpCapabilities(srv.id);
          notify(`Discovered MCP capabilities for ${srv.name}`, 'success');
          renderConnectionsPanel();
        } catch (err) {
          notify(err.message, 'error');
        }
      });

      body.querySelectorAll('.ve-mcp-discover').forEach(b => b.addEventListener('click', async () => {
        try {
          const res = await cloud.discoverMcpCapabilities(b.dataset.id);
          notify(`MCP Protocol v${res.protocolVersion}: ${res.resources.length} resources, ${res.tools.length} tools`, 'success');
          renderConnectionsPanel();
        } catch (err) { notify(err.message, 'error'); }
      }));

      body.querySelectorAll('.ve-mcp-browse').forEach(b => b.addEventListener('click', async () => {
        const resBox = document.getElementById(`veMcpRes_${b.dataset.id}`);
        try {
          const resources = await cloud.listMcpResources(b.dataset.id);
          if (!resBox) return;
          if (resources.length === 0) {
            resBox.innerHTML = `<div class="opacity-60">Server exposed 0 resources.</div>`;
            return;
          }
          resBox.innerHTML = resources.map(r => `
            <div class="flex justify-between items-center p-1 rounded bg-black/20">
              <span class="truncate">${escHtml(r.name)}</span>
              <button type="button" class="ve-btn-sm ve-mcp-read" data-srv="${escHtml(b.dataset.id)}" data-uri="${escHtml(r.uri)}">Import</button>
            </div>
          `).join('');
          resBox.querySelectorAll('.ve-mcp-read').forEach(rb => rb.addEventListener('click', async () => {
            if (!confirm(`Confirm permission: Import remote MCP resource "${rb.dataset.uri}" into local project?`)) return;
            try {
              const out = await cloud.readMcpResource(rb.dataset.srv, rb.dataset.uri, { userConfirmed: true });
              const first = out.contents?.[0];
              if (first?.blob) {
                const bin = Uint8Array.from(atob(first.blob), c => c.charCodeAt(0));
                const fname = rb.dataset.uri.split('/').pop() || 'mcp_media.bin';
                const f = new File([bin], fname, { type: first.mimeType || 'application/octet-stream' });
                await importMediaFile(f, { type: 'mcp', location: rb.dataset.uri, mode: 'local-copy' });
              } else {
                notify('MCP resource returned text metadata only (no binary media stream).', 'info');
              }
            } catch (err) { notify(err.message, 'error'); }
          }));
        } catch (err) { notify(err.message, 'error'); }
      }));

      body.querySelectorAll('.ve-mcp-del').forEach(b => b.addEventListener('click', () => {
        cloud.removeMcpServer(b.dataset.id);
        renderConnectionsPanel();
      }));
    }
  }

  function renderRemoteFilesList(container, files, onImportFn) {
    if (!container) return;
    if (!files || files.length === 0) {
      container.innerHTML = `<div class="opacity-60">Empty directory or no readable media.</div>`;
      return;
    }
    container.innerHTML = files.map((f, idx) => `
      <div class="flex justify-between items-center p-1.5 rounded bg-[#181818] border border-[#333333]">
        <span class="truncate flex items-center gap-1.5">${f.isFolder ? ico('folder', 11) : ico('play', 10)} ${escHtml(f.name)}</span>
        ${f.isFolder ? `<span class="text-[9px] opacity-50">Folder</span>` : `<button type="button" class="ve-btn-sm ve-remote-import" data-idx="${idx}">Import</button>`}
      </div>
    `).join('');
    container.querySelectorAll('.ve-remote-import').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = '...';
        try {
          await onImportFn(files[Number(btn.dataset.idx)]);
        } catch (err) {
          notify(err.message, 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Import';
        }
      });
    });
  }

  // ========================================================================
  // .MDES PROJECT SAVE, COLLECT & PACKAGE, OPEN, RELINK & LOCAL STORAGE
  // ========================================================================
  function setupMdesModal() {
    document.getElementById('veBtnSaveMdes')?.addEventListener('click', () => saveMdesQuick('project-only'));
    document.getElementById('veBtnSavePackageModal')?.addEventListener('click', openSavePackageModal);
    document.getElementById('veBtnSaveMdesProjectOnly')?.addEventListener('click', () => saveMdesQuick('project-only'));
    document.getElementById('veBtnSaveMdesCollect')?.addEventListener('click', () => saveMdesQuick('collect-and-package'));

    const mdesInput = document.getElementById('veMdesFileInput');
    document.getElementById('veBtnOpenMdes')?.addEventListener('click', () => mdesInput?.click());
    mdesInput?.addEventListener('change', async () => {
      const f = mdesInput.files?.[0];
      mdesInput.value = '';
      if (!f || !mdes) return;
      try {
        const res = await mdes.unpackMdesProject(f, { storage });
        activeFileHandle = null;
        timeline.setProject(res.project);
        updateCanvasDimensions(res.project.aspectRatio || '16:9');
        const ni = document.getElementById('veProjectNameInput');
        if (ni) ni.value = res.project.name || 'MDY Project';
        await restoreProjectMediaElements(res.project);
        renderMediaLibraryGrid();
        renderLoadedLutsList();
        refreshMissingMediaBanner();
        updateStorageIndicator();
        notify(`Opened project "${res.project.name}" (${res.manifest.packageMode || 'legacy'})`, 'success');
        if (res.missingMedia && res.missingMedia.length > 0) {
          openMissingMediaRelinkModal();
        }
      } catch (err) {
        notify(`Could not open .mdes: ${err.message}`, 'error');
      }
    });

    document.getElementById('veBtnCloseMdesModal')?.addEventListener('click', () => {
      document.getElementById('veMdesModal')?.classList.add('hidden');
    });
  }

  async function saveMdesQuick(mode = 'project-only') {
    const project = timeline.getProject();
    if (!project || !mdes) return;
    try {
      notify(`Packaging .mdes (${mode === 'collect-and-package' ? 'Collect & Package' : 'Project Only'})...`, 'info');
      const packed = await mdes.packMdesProject(project, { mode, storage });
      const res = await mdes.saveMdesToDevice(packed, project.name || 'MDY_Project', activeFileHandle);
      if (res.fileHandle) activeFileHandle = res.fileHandle;
      if (packed.skippedLargeMedia?.length) {
        notify(`Saved .mdes (skipped oversized assets: ${packed.skippedLargeMedia.join(', ')})`, 'warn');
      } else {
        notify(`Saved ${project.name}.mdes via ${res.method}`, 'success');
      }
    } catch (err) {
      if (!String(err.message).includes('AbortError')) notify(`Save failed: ${err.message}`, 'error');
    }
  }

  function openSavePackageModal() {
    const modal = document.getElementById('veMdesModal');
    const title = document.getElementById('veMdesModalTitle');
    const body = document.getElementById('veMdesModalBody');
    if (!modal || !body) return;
    title.textContent = 'Save / Package Project (.mdes)';
    body.innerHTML = `
      <p class="opacity-75">Choose how your editable <code>.mdes</code> ZIP container should be packaged:</p>
      <div class="space-y-2">
        <button type="button" class="ve-preset-card w-full text-left p-3" id="veModalPackProjectOnly">
          <div class="font-bold">Project Only (.mdes)</div>
          <div class="text-[11px] opacity-70">Compact editable file: timeline, keyframes, color grades, LUTs, curves, masks, tracking data & media references (zero secrets/tokens).</div>
        </button>
        <button type="button" class="ve-preset-card w-full text-left p-3" id="veModalPackCollect">
          <div class="font-bold">Collect and Package (.mdes)</div>
          <div class="text-[11px] opacity-70">Portable self-contained bundle embedding imported media blobs inside <code>media/</code>, thumbnails, references & presets.</div>
        </button>
      </div>
    `;
    modal.classList.remove('hidden');
    document.getElementById('veModalPackProjectOnly').onclick = async () => { modal.classList.add('hidden'); await saveMdesQuick('project-only'); };
    document.getElementById('veModalPackCollect').onclick = async () => { modal.classList.add('hidden'); await saveMdesQuick('collect-and-package'); };
  }

  function openMissingMediaRelinkModal() {
    const modal = document.getElementById('veMdesModal');
    const title = document.getElementById('veMdesModalTitle');
    const body = document.getElementById('veMdesModalBody');
    const project = timeline.getProject();
    if (!modal || !body || !project) return;

    const missing = (project.mediaLibrary || []).filter(m => m.missing || (!m.url && m.source?.type !== 'synthetic'));
    title.textContent = 'Relink Missing Media';
    body.innerHTML = missing.length === 0
      ? `<div class="text-emerald-300">All project media files are currently online!</div>`
      : missing.map(m => `
        <div class="p-2 rounded bg-white/5 border border-white/10 flex justify-between items-center gap-2">
          <div class="min-w-0">
            <div class="font-bold truncate">${escHtml(m.name)}</div>
            <div class="text-[10px] opacity-60">Source: ${escHtml(m.source?.type || 'local')} • ${escHtml(m.type)}</div>
          </div>
          <button type="button" class="ve-btn-sm ve-relink-pick" data-id="${escHtml(m.id)}">Locate File...</button>
        </div>
      `).join('');

    modal.classList.remove('hidden');
    body.querySelectorAll('.ve-relink-pick').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = 'video/*,audio/*,image/*';
        inp.onchange = async () => {
          const f = inp.files?.[0];
          if (!f) return;
          const item = project.mediaLibrary.find(m => m.id === btn.dataset.id);
          if (!item) return;
          await storage.saveMediaBlob(item.id, f);
          const url = URL.createObjectURL(f);
          item.url = url;
          item.missing = false;
          createAndRegisterMediaElement(item.id, item.type, url);
          renderMediaLibraryGrid();
          refreshMissingMediaBanner();
          playback.renderCurrentFrame();
          notify(`Relinked ${item.name}`, 'success');
          openMissingMediaRelinkModal();
        };
        inp.click();
      });
    });
  }

  function setupStorageTab() {
    document.getElementById('veBtnExportProjectJson')?.addEventListener('click', () => {
      const p = timeline.getProject();
      if (p) { storage.exportProjectJson(p); notify('Downloaded .mdyproj JSON backup', 'success'); }
    });
    document.getElementById('veBtnClearStorageMedia')?.addEventListener('click', async () => {
      if (!confirm('Clear cached media blobs from local IndexedDB?')) return;
      await storage.clearAllMediaBlobs();
      await updateStorageIndicator();
      notify('Cleared local media cache', 'info');
    });
    document.getElementById('veBtnResetProject')?.addEventListener('click', async () => {
      if (!confirm('Start a fresh empty project?')) return;
      activeFileHandle = null;
      const fresh = timeline.createDefaultProject('MDY Studio Sequence', '16:9');
      timeline.setProject(fresh);
      playback.setProject(fresh);
      renderMediaLibraryGrid();
      renderLoadedLutsList();
      await storage.saveProject(fresh);
      await updateStorageIndicator();
      notify('Created new project', 'success');
    });
    refreshRecentProjects();
  }

  async function refreshRecentProjects() {
    const box = document.getElementById('veRecentProjectsList');
    if (!box) return;
    const list = await storage.listProjects();
    if (!list || list.length === 0) {
      box.innerHTML = `<div class="opacity-50">No saved local projects yet.</div>`;
      return;
    }
    box.innerHTML = list.slice(0, 6).map(p => `
      <div class="flex justify-between items-center p-1.5 rounded bg-white/5 border border-white/10">
        <span class="truncate">${escHtml(p.name || 'Untitled')}</span>
        <button type="button" class="ve-btn-sm ve-load-recent" data-id="${escHtml(p.id)}">Load</button>
      </div>
    `).join('');
    box.querySelectorAll('.ve-load-recent').forEach(b => b.addEventListener('click', async () => {
      const loaded = await storage.getProject(b.dataset.id);
      if (loaded) {
        timeline.setProject(loaded);
        await restoreProjectMediaElements(loaded);
        renderMediaLibraryGrid();
        refreshMissingMediaBanner();
        notify(`Loaded "${loaded.name}"`, 'success');
      }
    }));
  }

  async function updateStorageIndicator() {
    const topInd = document.getElementById('veStorageIndicator');
    const usageTxt = document.getElementById('veStorageUsageText');
    const countTxt = document.getElementById('veStorageMediaCount');
    try {
      const info = await storage.getStorageUsage();
      const fmt = formatFileSize(info.usage);
      if (topInd) topInd.textContent = fmt;
      if (usageTxt) usageTxt.textContent = `${fmt}${info.quota ? ` / ${formatFileSize(info.quota)}` : ''}`;
      if (countTxt) countTxt.textContent = `${info.mediaCount} files`;
    } catch (_) {}
  }

  // ========================================================================
  // PREMIERE TABBED RIGHT INSPECTOR (Controls, Color+Match+Scopes, Mask, Track, Stab, Audio)
  // ========================================================================
  function setupInspectorTabs() {
    const tabs = document.querySelectorAll('.ve-insp-tab');
    const labels = {
      controls: 'Effect Controls',
      color: 'Lumetri Color & Scopes',
      mask: 'Masking & Pen',
      track: 'Motion Tracking',
      stab: 'Stabilization',
      audio: 'Audio Channel',
    };
    tabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        tabs.forEach(t => t.classList.remove('active'));
        btn.classList.add('active');
        activeInspectorTab = btn.dataset.itab;
        const h = document.getElementById('veInspectorHeaderName');
        if (h) h.textContent = labels[activeInspectorTab] || 'Inspector';
        updateInspectorUI(timeline.getSelectedClip());
        drawProgramOverlay();
      });
    });
  }

  function updateInspectorUI(clip) {
    const body = document.getElementById('veInspectorBody');
    const typeLabel = document.getElementById('veInspectorClipType');
    if (!body || !typeLabel) return;

    if (!clip) {
      typeLabel.textContent = 'NO SELECTION';
      body.innerHTML = `<div class="text-center text-xs opacity-50 py-8">Select a clip on the timeline to inspect controls, color grading, masks, tracking, or stabilization.</div>`;
      return;
    }

    typeLabel.textContent = `${clip.type.toUpperCase()} • ${clip.name.slice(0, 14)}`;
    if (activeInspectorTab === 'controls') renderInspectorControls(body, clip);
    else if (activeInspectorTab === 'color') renderInspectorColor(body, clip);
    else if (activeInspectorTab === 'mask') renderInspectorMask(body, clip);
    else if (activeInspectorTab === 'track') renderInspectorTrack(body, clip);
    else if (activeInspectorTab === 'stab') renderInspectorStab(body, clip);
    else if (activeInspectorTab === 'audio') renderInspectorAudio(body, clip);
  }

  function kfBtnHtml(clip, prop, t) {
    const active = kf.hasKeyframeNear(clip.keyframes?.[prop], t) ? 'active' : '';
    return `<button type="button" class="ve-kf-btn ${active}" data-kf-prop="${escHtml(prop)}" title="Toggle Keyframe (${escHtml(prop)})">${ico('diamond', 9)}</button>`;
  }

  function bindKeyframeToggles(container, clip, getValueFn) {
    container.querySelectorAll('.ve-kf-btn[data-kf-prop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prop = btn.dataset.kfProp;
        const t = playback.getCurrentTime();
        clip.keyframes = clip.keyframes || kf.createEmptyKeyframes();
        if (kf.hasKeyframeNear(clip.keyframes[prop], t)) {
          clip.keyframes[prop] = kf.removeKeyframeNear(clip.keyframes[prop], t);
          btn.classList.remove('active');
        } else {
          clip.keyframes[prop] = kf.addOrUpdateKeyframe(clip.keyframes[prop], t, getValueFn(prop), 'easeInOut');
          btn.classList.add('active');
        }
        timeline.pushHistory();
        renderTimelineUI();
        updateInspectorUI(clip);
      });
    });
  }

  function renderInspectorControls(body, clip) {
    const tr = clip.transform || {};
    const cr = clip.crop || { top: 0, bottom: 0, left: 0, right: 0 };
    const t = playback.getCurrentTime();
    const allKfs = kf.getAllClipKeyframes(clip);

    body.innerHTML = `
      <div class="ve-section-card">
        <div class="ve-group-title"><span>Motion &amp; Transform</span></div>
        <div class="ve-control-row"><label>Position X (%)</label><input type="range" id="veCtrlPosX" min="-100" max="100" step="1" value="${tr.positionX || 0}" /><span class="ve-num-readout">${tr.positionX || 0}</span>${kfBtnHtml(clip, 'positionX', t)}</div>
        <div class="ve-control-row"><label>Position Y (%)</label><input type="range" id="veCtrlPosY" min="-100" max="100" step="1" value="${tr.positionY || 0}" /><span class="ve-num-readout">${tr.positionY || 0}</span>${kfBtnHtml(clip, 'positionY', t)}</div>
        <div class="ve-control-row"><label>Scale</label><input type="range" id="veCtrlScale" min="0.1" max="3" step="0.05" value="${tr.scale || 1}" /><span class="ve-num-readout">${(tr.scale || 1).toFixed(2)}</span>${kfBtnHtml(clip, 'scale', t)}</div>
        <div class="ve-control-row"><label>Rotation (°)</label><input type="range" id="veCtrlRot" min="-180" max="180" step="1" value="${tr.rotation || 0}" /><span class="ve-num-readout">${tr.rotation || 0}</span>${kfBtnHtml(clip, 'rotation', t)}</div>
        <div class="ve-control-row"><label>Opacity</label><input type="range" id="veCtrlOpacity" min="0" max="1" step="0.02" value="${tr.opacity ?? 1}" /><span class="ve-num-readout">${Math.round((tr.opacity ?? 1) * 100)}%</span>${kfBtnHtml(clip, 'opacity', t)}</div>
        <div class="flex gap-1.5 mt-1">
          <button type="button" class="ve-btn-sm flex-1 justify-center" id="veCtrlFlipH">Flip H</button>
          <button type="button" class="ve-btn-sm flex-1 justify-center" id="veCtrlFlipV">Flip V</button>
        </div>
      </div>

      <div class="ve-section-card">
        <div class="ve-group-title"><span>Crop (%) &amp; Speed</span></div>
        <div class="ve-control-row"><label>Top / Bottom</label><input type="number" id="veCropTop" min="0" max="48" value="${cr.top || 0}" />${kfBtnHtml(clip, 'cropTop', t)}<input type="number" id="veCropBottom" min="0" max="48" value="${cr.bottom || 0}" />${kfBtnHtml(clip, 'cropBottom', t)}</div>
        <div class="ve-control-row"><label>Left / Right</label><input type="number" id="veCropLeft" min="0" max="48" value="${cr.left || 0}" />${kfBtnHtml(clip, 'cropLeft', t)}<input type="number" id="veCropRight" min="0" max="48" value="${cr.right || 0}" />${kfBtnHtml(clip, 'cropRight', t)}</div>
        <div class="ve-control-row"><label>Playback Speed</label>
          <select id="veCtrlSpeed" class="ve-select-sm flex-1">
            ${[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4].map(s => `<option value="${s}" ${(clip.speed || 1) === s ? 'selected' : ''}>${s}x</option>`).join('')}
          </select>
        </div>
      </div>

      ${clip.type === 'text' ? `
        <div class="ve-section-card">
          <div class="ve-group-title"><span>Text Styling</span></div>
          <textarea id="veCtrlTextContent" rows="2" class="ve-input-dark w-full mb-1.5">${escHtml(clip.text || '')}</textarea>
          <div class="ve-control-row"><label>Font Size</label><input type="range" id="veCtrlFontSize" min="14" max="110" step="2" value="${clip.textStyle?.fontSize || 36}" /><span class="ve-num-readout">${clip.textStyle?.fontSize || 36}px</span></div>
          <div class="ve-control-row"><label>Color</label><input type="color" id="veCtrlTextColor" value="${escHtml(clip.textStyle?.color || '#ffffff')}" /></div>
        </div>
      ` : ''}

      <div class="ve-section-card">
        <div class="ve-group-title"><span>Keyframe Animation List (${allKfs.length})</span></div>
        ${allKfs.length === 0 ? `<div class="text-[10px] opacity-55">Click the diamond button next to any property to add animated keyframes.</div>` : `
          <div class="space-y-1 max-h-40 overflow-y-auto">
            ${allKfs.map(item => `
              <div class="flex items-center justify-between gap-1 text-[10px] p-1 rounded bg-white/5">
                <button type="button" class="underline text-left truncate ve-kf-jump" data-t="${item.time}">${escHtml(item.property)} @ ${item.time.toFixed(2)}s</button>
                <select class="ve-select-sm ve-kf-ease" data-prop="${escHtml(item.property)}" data-t="${item.time}" style="font-size:9px;padding:1px 3px;">
                  ${['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold', 'bezier'].map(e => `<option value="${e}" ${item.easing === e ? 'selected' : ''}>${e}</option>`).join('')}
                </select>
                <button type="button" class="text-rose-400 px-1 ve-kf-del" data-prop="${escHtml(item.property)}" data-t="${item.time}" title="Delete Keyframe">${ico('close', 10)}</button>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;

    const refresh = () => { playback.renderCurrentFrame(); scheduleAutosave(); };
    clip.transform = clip.transform || {};
    clip.crop = clip.crop || { top: 0, bottom: 0, left: 0, right: 0 };

    body.querySelector('#veCtrlPosX')?.addEventListener('input', (e) => { clip.transform.positionX = Number(e.target.value); e.target.nextElementSibling.textContent = e.target.value; refresh(); });
    body.querySelector('#veCtrlPosY')?.addEventListener('input', (e) => { clip.transform.positionY = Number(e.target.value); e.target.nextElementSibling.textContent = e.target.value; refresh(); });
    body.querySelector('#veCtrlScale')?.addEventListener('input', (e) => { clip.transform.scale = Number(e.target.value); e.target.nextElementSibling.textContent = Number(e.target.value).toFixed(2); refresh(); });
    body.querySelector('#veCtrlRot')?.addEventListener('input', (e) => { clip.transform.rotation = Number(e.target.value); e.target.nextElementSibling.textContent = e.target.value; refresh(); });
    body.querySelector('#veCtrlOpacity')?.addEventListener('input', (e) => { clip.transform.opacity = Number(e.target.value); e.target.nextElementSibling.textContent = `${Math.round(e.target.value * 100)}%`; refresh(); });
    body.querySelector('#veCtrlFlipH')?.addEventListener('click', () => { clip.transform.flipH = !clip.transform.flipH; refresh(); });
    body.querySelector('#veCtrlFlipV')?.addEventListener('click', () => { clip.transform.flipV = !clip.transform.flipV; refresh(); });

    body.querySelector('#veCropTop')?.addEventListener('input', (e) => { clip.crop.top = Number(e.target.value); refresh(); });
    body.querySelector('#veCropBottom')?.addEventListener('input', (e) => { clip.crop.bottom = Number(e.target.value); refresh(); });
    body.querySelector('#veCropLeft')?.addEventListener('input', (e) => { clip.crop.left = Number(e.target.value); refresh(); });
    body.querySelector('#veCropRight')?.addEventListener('input', (e) => { clip.crop.right = Number(e.target.value); refresh(); });
    body.querySelector('#veCtrlSpeed')?.addEventListener('change', (e) => { clip.speed = Number(e.target.value); refresh(); });

    body.querySelector('#veCtrlTextContent')?.addEventListener('input', (e) => { clip.text = e.target.value; refresh(); });
    body.querySelector('#veCtrlFontSize')?.addEventListener('input', (e) => { clip.textStyle.fontSize = Number(e.target.value); e.target.nextElementSibling.textContent = `${e.target.value}px`; refresh(); });
    body.querySelector('#veCtrlTextColor')?.addEventListener('input', (e) => { clip.textStyle.color = e.target.value; refresh(); });

    bindKeyframeToggles(body, clip, (prop) => {
      if (prop.startsWith('crop')) return clip.crop[prop.replace('crop', '').toLowerCase()] || 0;
      return clip.transform[prop] ?? (prop === 'scale' || prop === 'opacity' ? 1 : 0);
    });

    body.querySelectorAll('.ve-kf-jump').forEach(b => b.addEventListener('click', () => playback.seek(Number(b.dataset.t))));
    body.querySelectorAll('.ve-kf-ease').forEach(sel => sel.addEventListener('change', () => {
      kf.setKeyframeEasing(clip.keyframes[sel.dataset.prop], Number(sel.dataset.t), sel.value);
      timeline.pushHistory();
      playback.renderCurrentFrame();
    }));
    body.querySelectorAll('.ve-kf-del').forEach(b => b.addEventListener('click', () => {
      clip.keyframes[b.dataset.prop] = kf.removeKeyframeNear(clip.keyframes[b.dataset.prop], Number(b.dataset.t), 0.01);
      timeline.pushHistory();
      renderTimelineUI();
      updateInspectorUI(clip);
    }));
  }

  function renderInspectorColor(body, clip) {
    if (!cg) return;
    clip.color = { ...cg.createDefaultGrading(), ...(clip.color || {}) };
    const col = clip.color;
    const t = playback.getCurrentTime();
    const project = timeline.getProject();
    const luts = project?.luts || [];
    const customPresets = cg.loadCustomPresets();

    body.innerHTML = `
      <!-- Live Scopes -->
      <div class="ve-section-card">
        <div class="ve-group-title">
          <span>Video Scopes</span>
          <div class="flex gap-1">
            ${['waveform', 'parade', 'vectorscope'].map(m => `<button type="button" class="ve-btn-sm ve-scope-mode ${scopeMode === m ? 'active' : ''}" data-mode="${m}" style="padding:1px 6px;font-size:9px;height:20px;">${m.toUpperCase()}</button>`).join('')}
          </div>
        </div>
        <canvas id="veScopesCanvas" class="ve-scope-canvas" width="280" height="110"></canvas>
      </div>

      <!-- Grade Actions -->
      <div class="flex gap-1 flex-wrap">
        <button type="button" class="ve-btn-sm" id="veColorCopy">Copy Grade</button>
        <button type="button" class="ve-btn-sm" id="veColorPaste">Paste Grade</button>
        <button type="button" class="ve-btn-sm" id="veColorReset">Reset</button>
        <button type="button" class="ve-btn-sm" id="veColorSavePreset">+ Preset</button>
      </div>

      <!-- Basic Correction -->
      <div class="ve-section-card">
        <div class="ve-group-title"><span>Basic Correction</span>${kfBtnHtml(clip, 'effectIntensity', t)}</div>
        ${[
          ['intensity', 'Effect Intensity %', 0, 100, 1],
          ['exposure', 'Exposure (EV)', -2.5, 2.5, 0.05],
          ['contrast', 'Contrast', -100, 100, 1],
          ['pivot', 'Contrast Pivot', 0.1, 0.9, 0.02],
          ['highlights', 'Highlights', -100, 100, 1],
          ['shadows', 'Shadows', -100, 100, 1],
          ['whites', 'Whites', -100, 100, 1],
          ['blacks', 'Blacks', -100, 100, 1],
          ['temperature', 'Temperature', -100, 100, 1],
          ['tint', 'Tint (G/M)', -100, 100, 1],
          ['saturation', 'Saturation', -100, 100, 1],
          ['vibrance', 'Vibrance', -100, 100, 1],
          ['hue', 'Hue (°)', -180, 180, 1],
          ['masterGamma', 'Master Gamma', 0.4, 2.2, 0.05],
          ['vignette', 'Vignette %', 0, 100, 1],
        ].map(([k, lbl, mn, mx, st]) => `
          <div class="ve-control-row"><label>${lbl}</label><input type="range" class="ve-col-slider" data-key="${k}" min="${mn}" max="${mx}" step="${st}" value="${col[k] ?? 0}" /><span class="ve-num-readout">${col[k] ?? 0}</span></div>
        `).join('')}
      </div>

      <!-- Lift / Gamma / Gain / Offset Sliders -->
      <div class="ve-section-card">
        <div class="ve-group-title"><span>Wheels Fine Sliders</span></div>
        ${['lift', 'gamma', 'gain', 'offset'].map(wheel => `
          <div class="text-[10px] font-bold uppercase opacity-75 mt-1">${wheel}</div>
          <div class="grid grid-cols-3 gap-1 text-[9px]">
            <label>R <input type="range" class="ve-wheel-slider w-full" data-wheel="${wheel}" data-ch="r" min="-0.4" max="0.4" step="0.02" value="${col[wheel]?.r || 0}" /></label>
            <label>G <input type="range" class="ve-wheel-slider w-full" data-wheel="${wheel}" data-ch="g" min="-0.4" max="0.4" step="0.02" value="${col[wheel]?.g || 0}" /></label>
            <label>B <input type="range" class="ve-wheel-slider w-full" data-wheel="${wheel}" data-ch="b" min="-0.4" max="0.4" step="0.02" value="${col[wheel]?.b || 0}" /></label>
          </div>
        `).join('')}
      </div>

      <!-- Curves Canvas -->
      <div class="ve-section-card">
        <div class="ve-group-title">
          <span>RGB Curves</span>
          <div class="flex gap-1">
            ${['master', 'r', 'g', 'b'].map(ch => `<button type="button" class="ve-btn-sm ve-curve-ch ${activeCurveChannel === ch ? 'active' : ''}" data-ch="${ch}" style="padding:1px 6px;font-size:9px;height:20px;">${ch.toUpperCase()}</button>`).join('')}
            <button type="button" class="ve-btn-sm" id="veCurveResetBtn" style="padding:1px 6px;font-size:9px;height:20px;">Reset</button>
          </div>
        </div>
        <canvas id="veCurveCanvas" class="ve-curve-canvas" width="260" height="140"></canvas>
      </div>

      <!-- HSL Secondary & LUTs -->
      <div class="ve-section-card space-y-1.5">
        <div class="ve-group-title"><span>HSL Secondary &amp; .cube LUT</span></div>
        <label class="flex items-center gap-2 text-[11px]"><input type="checkbox" id="veHslEnable" ${col.hslSecondary?.enabled ? 'checked' : ''} /> Enable HSL Secondary</label>
        <label class="flex items-center gap-2 text-[11px]"><input type="checkbox" id="veHslMaskPreview" ${col.hslSecondary?.showMask ? 'checked' : ''} /> Show Color/Gray Isolation Mask</label>
        <div class="ve-control-row"><label>Hue Center</label><input type="range" id="veHslHueC" min="0" max="360" value="${col.hslSecondary?.hueCenter ?? 30}" /><span class="ve-num-readout">${col.hslSecondary?.hueCenter ?? 30}°</span></div>
        <div class="ve-control-row"><label>Hue Shift</label><input type="range" id="veHslHueS" min="-180" max="180" value="${col.hslSecondary?.hueShift ?? 0}" /><span class="ve-num-readout">${col.hslSecondary?.hueShift ?? 0}°</span></div>
        <div class="ve-control-row"><label>Sat Shift</label><input type="range" id="veHslSatS" min="-100" max="100" value="${col.hslSecondary?.satShift ?? 0}" /><span class="ve-num-readout">${col.hslSecondary?.satShift ?? 0}</span></div>
        <div class="ve-control-row"><label>.cube LUT</label>
          <select id="veColorLutSelect" class="ve-select-sm flex-1">
            <option value="">None</option>
            ${luts.map(l => `<option value="${escHtml(l.id)}" ${col.lutId === l.id ? 'selected' : ''}>${escHtml(l.name)}</option>`).join('')}
          </select>
        </div>
        <div class="ve-control-row"><label>LUT Mix %</label><input type="range" id="veColorLutMix" min="0" max="100" value="${col.lutIntensity ?? 100}" /><span class="ve-num-readout">${col.lutIntensity ?? 100}%</span></div>
        ${customPresets.length ? `
          <div class="pt-1 border-t border-white/10">
            <div class="text-[10px] opacity-60 mb-1">Saved Grade Presets:</div>
            <div class="flex flex-wrap gap-1">
              ${customPresets.map(p => `<button type="button" class="ve-btn-sm ve-apply-custom-preset" data-id="${escHtml(p.id)}">${escHtml(p.name)}</button>`).join('')}
            </div>
          </div>
        ` : ''}
      </div>

      <!-- AI-ASSISTED REFERENCE PHOTO COLOR MATCH (Section 6.3) -->
      <div class="ve-section-card space-y-2">
        <div class="ve-group-title"><span>Color Match (Reference Photo)</span></div>
        <input type="file" id="veColorMatchRefInput" accept="image/*" class="hidden" />
        <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnUploadColorMatchRef">Load Local Reference Photo</button>
        <div id="veColorMatchResultBox" class="space-y-1.5 text-[10px]">
          ${refMatchState.refStats ? `
            <div><b>${escHtml(refMatchState.refName)}</b> • ${escHtml(refMatchState.refStats.tonalProfile)}</div>
            <div class="ve-swatch-row">${(refMatchState.refStats.palette || []).map(sw => `<div class="ve-swatch-chip" style="background:${sw.hex}" title="${sw.hex}"></div>`).join('')}</div>
            <div class="ve-control-row"><label>Match %</label><input type="range" id="veMatchIntensity" min="0" max="140" value="${refMatchState.intensity}" /><span class="ve-num-readout">${refMatchState.intensity}%</span></div>
            <button type="button" class="ve-btn-primary w-full justify-center py-1 text-[11px]" id="veBtnApplyColorMatch">Apply Generated Match Grade</button>
          ` : `<div class="opacity-55">Analyzes tonal distribution, white balance, and dominant palette locally without uploading.</div>`}
        </div>
      </div>
    `;

    const applyAndRedraw = () => {
      playback.renderCurrentFrame();
      syncColorDeckFromClip(clip);
      scheduleAutosave();
    };

    body.querySelectorAll('.ve-scope-mode').forEach(b => b.addEventListener('click', () => {
      scopeMode = b.dataset.mode;
      body.querySelectorAll('.ve-scope-mode').forEach(x => x.classList.toggle('active', x.dataset.mode === scopeMode));
      updateScopesCanvas(document.getElementById('vePreviewCanvas'));
    }));

    body.querySelectorAll('.ve-col-slider').forEach((s) => s.addEventListener('input', () => {
      clip.color[s.dataset.key] = Number(s.value);
      s.nextElementSibling.textContent = s.value;
      applyAndRedraw();
    }));

    body.querySelectorAll('.ve-wheel-slider').forEach((s) => s.addEventListener('input', () => {
      clip.color[s.dataset.wheel] = clip.color[s.dataset.wheel] || { r: 0, g: 0, b: 0, luma: 0 };
      clip.color[s.dataset.wheel][s.dataset.ch] = Number(s.value);
      applyAndRedraw();
    }));

    body.querySelector('#veColorCopy')?.addEventListener('click', () => { cg.copyGrading(clip.color); notify('Copied color grade', 'info'); });
    body.querySelector('#veColorPaste')?.addEventListener('click', () => {
      const c = cg.getCopiedGrading();
      if (!c) return notify('No copied grade in clipboard', 'warn');
      clip.color = c;
      timeline.pushHistory();
      applyAndRedraw();
      updateInspectorUI(clip);
    });
    body.querySelector('#veColorReset')?.addEventListener('click', () => {
      clip.color = cg.createDefaultGrading();
      timeline.pushHistory();
      applyAndRedraw();
      updateInspectorUI(clip);
    });
    body.querySelector('#veColorSavePreset')?.addEventListener('click', () => {
      const name = prompt('Preset name:', 'My Custom Look');
      if (!name) return;
      const saved = cg.saveCustomPreset(name, clip.color);
      project.customPresets = cg.loadCustomPresets();
      scheduleAutosave();
      updateInspectorUI(clip);
      notify(`Saved preset "${saved.name}"`, 'success');
    });

    body.querySelector('#veHslEnable')?.addEventListener('change', (e) => { clip.color.hslSecondary.enabled = e.target.checked; applyAndRedraw(); });
    body.querySelector('#veHslMaskPreview')?.addEventListener('change', (e) => { clip.color.hslSecondary.showMask = e.target.checked; applyAndRedraw(); });
    body.querySelector('#veHslHueC')?.addEventListener('input', (e) => { clip.color.hslSecondary.hueCenter = Number(e.target.value); e.target.nextElementSibling.textContent = `${e.target.value}°`; applyAndRedraw(); });
    body.querySelector('#veHslHueS')?.addEventListener('input', (e) => { clip.color.hslSecondary.hueShift = Number(e.target.value); e.target.nextElementSibling.textContent = `${e.target.value}°`; applyAndRedraw(); });
    body.querySelector('#veHslSatS')?.addEventListener('input', (e) => { clip.color.hslSecondary.satShift = Number(e.target.value); e.target.nextElementSibling.textContent = e.target.value; applyAndRedraw(); });
    body.querySelector('#veColorLutSelect')?.addEventListener('change', (e) => { clip.color.lutId = e.target.value || null; applyAndRedraw(); });
    body.querySelector('#veColorLutMix')?.addEventListener('input', (e) => { clip.color.lutIntensity = Number(e.target.value); e.target.nextElementSibling.textContent = `${e.target.value}%`; applyAndRedraw(); });
    body.querySelectorAll('.ve-apply-custom-preset').forEach(b => b.addEventListener('click', () => {
      const p = cg.loadCustomPresets().find(x => x.id === b.dataset.id);
      if (p) { clip.color = JSON.parse(JSON.stringify(p.grading)); timeline.pushHistory(); applyAndRedraw(); updateInspectorUI(clip); }
    }));

    setupCurveCanvas(body.querySelector('#veCurveCanvas'), clip);
    body.querySelectorAll('.ve-curve-ch').forEach(b => b.addEventListener('click', () => {
      activeCurveChannel = b.dataset.ch;
      updateInspectorUI(clip);
    }));
    body.querySelector('#veCurveResetBtn')?.addEventListener('click', () => {
      clip.color.curves[activeCurveChannel] = [[0, 0], [1, 1]];
      applyAndRedraw();
      updateInspectorUI(clip);
    });

    // Reference Photo Color Match handlers
    const refInput = body.querySelector('#veColorMatchRefInput');
    body.querySelector('#veBtnUploadColorMatchRef')?.addEventListener('click', () => refInput?.click());
    refInput?.addEventListener('change', async () => {
      const file = refInput.files?.[0];
      if (!file || !cm) return;
      const img = new Image();
      img.src = URL.createObjectURL(file);
      await new Promise((r) => { img.onload = r; img.onerror = r; });
      const c = document.createElement('canvas');
      c.width = 160; c.height = 90;
      const cctx = c.getContext('2d');
      cctx.drawImage(img, 0, 0, 160, 90);
      const refStats = cm.analyzeImageColorStats(cctx.getImageData(0, 0, 160, 90));
      const pv = document.getElementById('vePreviewCanvas');
      let tgtStats = null;
      if (pv) {
        try { tgtStats = cm.analyzeImageColorStats(pv.getContext('2d').getImageData(0, 0, pv.width, pv.height)); } catch (_) {}
      }
      refMatchState = {
        refName: file.name,
        refStats,
        targetStats: tgtStats,
        generated: cm.generateColorMatchProfile(tgtStats, refStats, 100),
        intensity: 100,
      };
      updateInspectorUI(clip);
    });

    body.querySelector('#veMatchIntensity')?.addEventListener('input', (e) => {
      refMatchState.intensity = Number(e.target.value);
      e.target.nextElementSibling.textContent = `${refMatchState.intensity}%`;
      if (refMatchState.refStats && cm) {
        refMatchState.generated = cm.generateColorMatchProfile(refMatchState.targetStats, refMatchState.refStats, refMatchState.intensity);
      }
    });

    body.querySelector('#veBtnApplyColorMatch')?.addEventListener('click', () => {
      if (!refMatchState.generated) return;
      clip.color = { ...cg.createDefaultGrading(), ...refMatchState.generated.grading };
      clip.colorMatchProfile = { referenceName: refMatchState.refName, referenceStats: refMatchState.refStats, intensity: refMatchState.intensity };
      timeline.pushHistory();
      applyAndRedraw();
      updateInspectorUI(clip);
      notify('Applied Color Match profile to clip', 'success');
    });

    bindKeyframeToggles(body, clip, (p) => (p === 'effectIntensity' ? (clip.color.intensity ?? 100) : 0));
    updateScopesCanvas(document.getElementById('vePreviewCanvas'));
  }

  // ========================================================================
  // DAVINCI RESOLVE COLOR WHEELS DECK & CLIP FILMSTRIP
  // ========================================================================
  function ensureEditableColorClip() {
    let clip = timeline.getSelectedClip();
    if (!clip) {
      const p = timeline.getProject();
      for (const tr of (p?.tracks || [])) {
        if (tr.type !== 'audio' && tr.clips.length > 0) {
          clip = tr.clips[0];
          timeline.selectClip(clip.id);
          break;
        }
      }
    }
    if (!clip) return null;
    if (cg) clip.color = { ...cg.createDefaultGrading(), ...(clip.color || {}) };
    return clip;
  }

  function setupColorWheelsDeck() {
    const applyDeckUpdate = (clip) => {
      playback.renderCurrentFrame();
      syncColorDeckFromClip(clip);
      if (activeInspectorTab === 'color') updateInspectorUI(clip);
      scheduleAutosave();
    };

    document.querySelectorAll('.ve-wheel-pad').forEach((pad) => {
      const wheel = pad.dataset.wheel;
      const updateFromPointer = (ev) => {
        const clip = ensureEditableColorClip();
        if (!clip || !wheel) return;
        const rect = pad.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const radius = Math.max(12, rect.width / 2 - 4);
        let dx = (ev.clientX - cx) / radius;
        let dy = (ev.clientY - cy) / radius;
        const mag = Math.hypot(dx, dy);
        if (mag > 1) { dx /= mag; dy /= mag; }

        const scale = 0.4;
        const r = Number((-dy * scale).toFixed(3));
        const g = Number(((0.8660254 * dx + 0.5 * dy) * scale).toFixed(3));
        const b = Number(((-0.8660254 * dx + 0.5 * dy) * scale).toFixed(3));

        clip.color[wheel] = { ...(clip.color[wheel] || { luma: 0 }), r, g, b };
        playback.renderCurrentFrame();
        syncColorDeckFromClip(clip);
      };

      pad.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        pad.setPointerCapture?.(e.pointerId);
        updateFromPointer(e);
        const onMove = (ev) => updateFromPointer(ev);
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          const clip = timeline.getSelectedClip();
          if (clip) applyDeckUpdate(clip);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });

      pad.addEventListener('dblclick', () => {
        const clip = ensureEditableColorClip();
        if (!clip) return;
        clip.color[wheel] = { r: 0, g: 0, b: 0, luma: 0 };
        timeline.pushHistory();
        applyDeckUpdate(clip);
      });
    });

    document.querySelectorAll('.ve-wheel-luma-slider').forEach((slider) => {
      slider.addEventListener('input', () => {
        const clip = ensureEditableColorClip();
        if (!clip) return;
        const wheel = slider.dataset.wheel;
        clip.color[wheel] = clip.color[wheel] || { r: 0, g: 0, b: 0, luma: 0 };
        clip.color[wheel].luma = Number(slider.value);
        applyDeckUpdate(clip);
      });
    });

    document.querySelectorAll('.ve-wheel-reset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const clip = ensureEditableColorClip();
        if (!clip) return;
        const wheel = btn.dataset.wheel;
        clip.color[wheel] = { r: 0, g: 0, b: 0, luma: 0 };
        timeline.pushHistory();
        applyDeckUpdate(clip);
      });
    });

    document.querySelectorAll('.ve-deck-primary-slider').forEach((slider) => {
      slider.addEventListener('input', () => {
        const clip = ensureEditableColorClip();
        if (!clip) return;
        const k = slider.dataset.key;
        clip.color[k] = Number(slider.value);
        if (slider.nextElementSibling) slider.nextElementSibling.textContent = slider.value;
        playback.renderCurrentFrame();
        if (activeInspectorTab === 'color') updateInspectorUI(clip);
        scheduleAutosave();
      });
    });

    document.getElementById('veDeckCopyBtn')?.addEventListener('click', () => {
      const clip = timeline.getSelectedClip();
      if (!clip || !cg) return notify('Select a graded clip first', 'warn');
      cg.copyGrading(clip.color || cg.createDefaultGrading());
      notify('Copied color grade', 'info');
    });

    document.getElementById('veDeckPasteBtn')?.addEventListener('click', () => {
      const clip = ensureEditableColorClip();
      const copied = cg?.getCopiedGrading();
      if (!clip || !copied) return notify('No copied grade available', 'warn');
      clip.color = copied;
      timeline.pushHistory();
      applyDeckUpdate(clip);
      notify('Pasted color grade', 'success');
    });

    document.getElementById('veDeckResetAllBtn')?.addEventListener('click', () => {
      const clip = ensureEditableColorClip();
      if (!clip || !cg) return;
      clip.color = cg.createDefaultGrading();
      timeline.pushHistory();
      applyDeckUpdate(clip);
      notify('Reset clip color grade', 'info');
    });
  }

  function syncColorDeckFromClip(clip) {
    const label = document.getElementById('veDeckClipLabel');
    const col = clip?.color && cg ? { ...cg.createDefaultGrading(), ...clip.color } : (cg ? cg.createDefaultGrading() : null);
    if (label) label.textContent = clip ? `${clip.name} (${clip.type.toUpperCase()})` : 'No clip selected';
    if (!col) return;

    ['lift', 'gamma', 'gain', 'offset'].forEach((wheel) => {
      const w = col[wheel] || { r: 0, g: 0, b: 0, luma: 0 };
      const puck = document.getElementById(`veWheelPuck_${wheel}`);
      const lumaSlider = document.getElementById(`veWheelLuma_${wheel}`);
      const valsEl = document.getElementById(`veWheelVals_${wheel}`);

      if (puck) {
        const mean = ((w.r || 0) + (w.g || 0) + (w.b || 0)) / 3;
        const r0 = (w.r || 0) - mean;
        const g0 = (w.g || 0) - mean;
        const b0 = (w.b || 0) - mean;
        let dx = (g0 - b0) / (2 * 0.8660254 * 0.4);
        let dy = -r0 / 0.4;
        const mag = Math.hypot(dx, dy);
        if (mag > 1) { dx /= mag; dy /= mag; }
        puck.style.left = `${(50 + dx * 42).toFixed(1)}%`;
        puck.style.top = `${(50 + dy * 42).toFixed(1)}%`;
      }
      if (lumaSlider) lumaSlider.value = w.luma || 0;
      if (valsEl) {
        valsEl.innerHTML = `<span>R <b>${(w.r || 0).toFixed(2)}</b></span><span>G <b>${(w.g || 0).toFixed(2)}</b></span><span>B <b>${(w.b || 0).toFixed(2)}</b></span><span>Y <b>${(w.luma || 0).toFixed(2)}</b></span>`;
      }
    });

    document.querySelectorAll('.ve-deck-primary-slider').forEach((s) => {
      const val = col[s.dataset.key] ?? (s.dataset.key === 'pivot' ? 0.5 : 0);
      s.value = val;
      if (s.nextElementSibling) s.nextElementSibling.textContent = String(val);
    });
  }

  function renderColorFilmstrip() {
    const strip = document.getElementById('veColorFilmstrip');
    const project = timeline.getProject();
    if (!strip || !project) return;

    const visualClips = [];
    project.tracks.forEach((tr) => {
      if (tr.type === 'audio') return;
      tr.clips.forEach((c) => visualClips.push(c));
    });
    visualClips.sort((a, b) => a.start - b.start);

    if (visualClips.length === 0) {
      strip.innerHTML = `<span class="text-[10px] opacity-55 px-1">Add video or image clips to the timeline to grade them individually.</span>`;
      return;
    }

    const selId = timeline.getSelectedClip()?.id;
    strip.innerHTML = visualClips.map((c, idx) => {
      const asset = (project.mediaLibrary || []).find(m => m.id === c.mediaId);
      const thumb = asset?.thumbnailUrl || generateFallbackThumbnail(c.type, c.name);
      return `
        <button type="button" class="ve-filmstrip-item ${c.id === selId ? 'selected' : ''}" data-clip-id="${escHtml(c.id)}" data-start="${c.start}" title="${escHtml(c.name)}">
          <img src="${escHtml(thumb)}" alt="" />
          <span class="ve-filmstrip-tag">#${idx + 1} ${escHtml(c.name.slice(0, 12))}</span>
        </button>
      `;
    }).join('');

    strip.querySelectorAll('.ve-filmstrip-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        timeline.selectClip(btn.dataset.clipId);
        playback.seek(Number(btn.dataset.start) + 0.01);
      });
    });
  }

  function updateScopesCanvas(sourceCanvas) {
    const scopeCanvas = document.getElementById('veScopesCanvas');
    if (!scopeCanvas || !sourceCanvas || !cg) return;
    try {
      const sCtx = sourceCanvas.getContext('2d');
      const imgData = sCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
      cg.renderScopeToCanvas(scopeCanvas, imgData, scopeMode);
    } catch (_) {}
  }

  function setupCurveCanvas(canvas, clip) {
    if (!canvas || !cg) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const pts = clip.color.curves[activeCurveChannel] || [[0, 0], [1, 1]];

    const drawCurve = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#0c0c0c';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.moveTo(0, h); ctx.lineTo(w, 0);
      ctx.stroke();

      const lut = cg.buildCurveLut(pts);
      const colors = { master: '#ffffff', r: '#ef4444', g: '#22c55e', b: '#38bdf8' };
      ctx.strokeStyle = colors[activeCurveChannel] || '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 256; i++) {
        const px = (i / 255) * w;
        const py = h - lut[i] * h;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      pts.forEach(([px, py]) => {
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(px * w, (1 - py) * h, 4.5, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    drawCurve();

    let activePt = -1;
    canvas.onpointerdown = (e) => {
      const rect = canvas.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
      activePt = pts.findIndex(([x, y]) => Math.hypot(x - nx, y - ny) < 0.08);
      if (activePt === -1) {
        pts.push([Math.round(nx * 100) / 100, Math.round(ny * 100) / 100]);
        pts.sort((a, b) => a[0] - b[0]);
        activePt = pts.findIndex(p => Math.abs(p[0] - Math.round(nx * 100) / 100) < 0.02);
      }
      drawCurve();
      playback.renderCurrentFrame();
    };
    canvas.onpointermove = (e) => {
      if (activePt < 0) return;
      const rect = canvas.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
      if (activePt > 0 && activePt < pts.length - 1) pts[activePt][0] = nx;
      pts[activePt][1] = ny;
      drawCurve();
      playback.renderCurrentFrame();
    };
    canvas.onpointerup = () => {
      if (activePt >= 0) { activePt = -1; scheduleAutosave(); }
    };
  }

  function renderInspectorMask(body, clip) {
    if (!maskEngine) return;
    clip.masks = clip.masks || [];
    const activeMask = clip.masks.find(m => m.id === selectedMaskId) || clip.masks[0] || null;
    if (activeMask) selectedMaskId = activeMask.id;
    const t = playback.getCurrentTime();
    const allTracks = [];
    timeline.getProject()?.tracks.forEach(tr => tr.clips.forEach(c => { if (c.tracking) allTracks.push(c.tracking); }));

    body.innerHTML = `
      <div class="ve-section-card space-y-2">
        <div class="ve-group-title"><span>Create Mask</span></div>
        <div class="grid grid-cols-2 gap-1.5">
          <button type="button" class="ve-btn-sm justify-center ve-add-mask" data-shape="rectangle">Rectangle</button>
          <button type="button" class="ve-btn-sm justify-center ve-add-mask" data-shape="ellipse">Ellipse</button>
          <button type="button" class="ve-btn-sm justify-center ve-add-mask" data-shape="polygon">Polygon</button>
          <button type="button" class="ve-btn-sm justify-center ve-add-mask" data-shape="bezier">Bezier Pen</button>
        </div>
        <button type="button" class="ve-btn-sm w-full justify-center ${activeTool === 'mask' ? 'active' : ''}" id="veBtnToggleMaskPenMode">${ico('pen', 11)}<span>Toggle Interactive Monitor Editing</span></button>
      </div>

      ${activeMask ? `
        <div class="ve-section-card space-y-1.5">
          <div class="ve-group-title"><span>Mask: ${escHtml(activeMask.name)}</span><button type="button" class="text-rose-400 text-[10px]" id="veBtnDelMask">Delete</button></div>
          <select id="veMaskSelector" class="ve-select-sm w-full mb-1">
            ${clip.masks.map(m => `<option value="${escHtml(m.id)}" ${m.id === activeMask.id ? 'selected' : ''}>${escHtml(m.name)} (${escHtml(m.shape)})</option>`).join('')}
          </select>
          <label class="flex items-center gap-2 text-[11px]"><input type="checkbox" id="veMaskInvert" ${activeMask.inverted ? 'checked' : ''} /> Inverted Mask</label>
          <div class="ve-control-row"><label>Feather (px)</label><input type="range" id="veMaskFeather" min="0" max="100" value="${activeMask.feather || 0}" /><span class="ve-num-readout">${activeMask.feather || 0}</span>${kfBtnHtml(clip, 'maskFeather', t)}</div>
          <div class="ve-control-row"><label>Opacity</label><input type="range" id="veMaskOpacity" min="0" max="1" step="0.02" value="${activeMask.opacity ?? 1}" /><span class="ve-num-readout">${Math.round((activeMask.opacity ?? 1) * 100)}%</span>${kfBtnHtml(clip, 'maskOpacity', t)}</div>
          <div class="ve-control-row"><label>Expansion</label><input type="range" id="veMaskExpand" min="-100" max="100" value="${activeMask.expansion || 0}" /><span class="ve-num-readout">${activeMask.expansion || 0}</span></div>
          <div class="ve-control-row"><label>Attach Track</label>
            <select id="veMaskTrackSelect" class="ve-select-sm flex-1">
              <option value="">None</option>
              ${allTracks.map(tr => `<option value="${escHtml(tr.id)}" ${activeMask.attachedTrackId === tr.id ? 'selected' : ''}>${escHtml(tr.name)}</option>`).join('')}
            </select>
          </div>
        </div>
      ` : `<div class="text-xs opacity-55">Add a Rectangle, Ellipse, Polygon, or Bezier mask above.</div>`}
    `;

    body.querySelectorAll('.ve-add-mask').forEach(b => b.addEventListener('click', () => {
      const m = maskEngine.createMask(b.dataset.shape);
      clip.masks.push(m);
      selectedMaskId = m.id;
      setActiveTool('mask');
      timeline.pushHistory();
      playback.renderCurrentFrame();
      updateInspectorUI(clip);
    }));

    body.querySelector('#veBtnToggleMaskPenMode')?.addEventListener('click', () => {
      setActiveTool(activeTool === 'mask' ? 'select' : 'mask');
      updateInspectorUI(clip);
    });

    if (activeMask) {
      body.querySelector('#veMaskSelector')?.addEventListener('change', (e) => { selectedMaskId = e.target.value; updateInspectorUI(clip); drawProgramOverlay(); });
      body.querySelector('#veBtnDelMask')?.addEventListener('click', () => {
        clip.masks = clip.masks.filter(m => m.id !== activeMask.id);
        selectedMaskId = clip.masks[0]?.id || null;
        timeline.pushHistory();
        playback.renderCurrentFrame();
        updateInspectorUI(clip);
      });
      body.querySelector('#veMaskInvert')?.addEventListener('change', (e) => { activeMask.inverted = e.target.checked; playback.renderCurrentFrame(); drawProgramOverlay(); scheduleAutosave(); });
      body.querySelector('#veMaskFeather')?.addEventListener('input', (e) => { activeMask.feather = Number(e.target.value); e.target.nextElementSibling.textContent = e.target.value; playback.renderCurrentFrame(); });
      body.querySelector('#veMaskOpacity')?.addEventListener('input', (e) => { activeMask.opacity = Number(e.target.value); e.target.nextElementSibling.textContent = `${Math.round(e.target.value * 100)}%`; playback.renderCurrentFrame(); });
      body.querySelector('#veMaskExpand')?.addEventListener('input', (e) => { activeMask.expansion = Number(e.target.value); e.target.nextElementSibling.textContent = e.target.value; playback.renderCurrentFrame(); });
      body.querySelector('#veMaskTrackSelect')?.addEventListener('change', (e) => { activeMask.attachedTrackId = e.target.value || null; playback.renderCurrentFrame(); });
      bindKeyframeToggles(body, clip, (p) => p === 'maskFeather' ? activeMask.feather : activeMask.opacity);
    }
  }

  function renderInspectorTrack(body, clip) {
    if (!tracker) return;
    const allOverlays = [];
    timeline.getProject()?.tracks.forEach(tr => tr.clips.forEach(c => { if (c.id !== clip.id && tr.type !== 'audio') allOverlays.push(c); }));
    const trk = clip.tracking;
    const avgConf = trk?.points?.length ? Math.round((trk.points.reduce((a, b) => a + (b.confidence || 0), 0) / trk.points.length) * 100) : 0;

    body.innerHTML = `
      <div class="ve-section-card space-y-2">
        <div class="ve-group-title"><span>ZNCC Motion Tracker</span></div>
        <div class="text-[10px] opacity-70">Drag target box on Program Monitor, then Track Forward or Backward.</div>
        <div class="ve-control-row"><label>Mode</label><select id="veTrackMode" class="ve-select-sm flex-1"><option value="region">Region Match</option><option value="point">Point Tracker</option></select></div>
        <div class="flex gap-1.5">
          <button type="button" class="ve-btn-sm flex-1 justify-center" id="veBtnTrackBwd">${ico('stepBack', 11)}<span>Backward</span></button>
          <button type="button" class="ve-btn-primary flex-1 justify-center" id="veBtnTrackFwd"><span>Forward</span>${ico('stepFwd', 11)}</button>
        </div>
        <div id="veTrackProgBox" class="hidden text-[10px]">
          <div class="flex justify-between"><span id="veTrackStage">Tracking...</span><button type="button" id="veTrackCancelBtn" class="text-rose-400">Cancel</button></div>
          <div class="ve-progress-track"><div class="ve-progress-fill" id="veTrackProgBar"></div></div>
        </div>
      </div>

      <div class="ve-section-card space-y-1.5">
        <div class="ve-group-title"><span>Track Data &amp; Attachments</span></div>
        ${trk ? `
          <div class="text-[11px]">Tracked Points: <b>${trk.points.length}</b> • Confidence: <b>${avgConf}%</b></div>
          <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnTrackManualFix">Manual Correction at Playhead</button>
          <div class="ve-control-row"><label>Attach Clip</label>
            <select id="veTrackAttachTarget" class="ve-select-sm flex-1">
              <option value="">Select Text/Image Overlay...</option>
              ${allOverlays.map(o => `<option value="${escHtml(o.id)}" ${o.attachedToTrackId === trk.id ? 'selected' : ''}>${escHtml(o.name)}</option>`).join('')}
            </select>
          </div>
          <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnApplyTrackAttach">Attach Selected Overlay</button>
        ` : `<div class="text-[10px] opacity-55">No motion track generated on this clip yet.</div>`}
      </div>
    `;

    const runTrack = async (dir) => {
      const vid = playback.getMediaElement(clip.mediaId);
      if (!vid || clip.type !== 'video') return notify('Motion tracking requires a video clip', 'warn');
      isTrackingCancelRequested = false;
      const pBox = body.querySelector('#veTrackProgBox');
      const pBar = body.querySelector('#veTrackProgBar');
      const pStg = body.querySelector('#veTrackStage');
      pBox?.classList.remove('hidden');
      try {
        clip.tracking = await tracker.trackVideoClip(vid, clip, {
          ...activeTrackBox,
          startTime: clip.start,
          endTime: clip.start + clip.duration,
          direction: dir,
          mode: body.querySelector('#veTrackMode').value,
        }, ({ progress, stage }) => {
          if (pBar) pBar.style.width = `${progress}%`;
          if (pStg) pStg.textContent = stage;
        }, () => isTrackingCancelRequested);
        timeline.pushHistory();
        playback.renderCurrentFrame();
        updateInspectorUI(clip);
        notify('Motion tracking complete', 'success');
      } catch (err) {
        notify(err.message, 'warn');
      }
    };

    body.querySelector('#veBtnTrackFwd')?.addEventListener('click', () => runTrack('forward'));
    body.querySelector('#veBtnTrackBwd')?.addEventListener('click', () => runTrack('backward'));
    body.querySelector('#veTrackCancelBtn')?.addEventListener('click', () => { isTrackingCancelRequested = true; });
    body.querySelector('#veBtnTrackManualFix')?.addEventListener('click', () => {
      if (!clip.tracking) return;
      tracker.applyManualCorrection(clip.tracking, playback.getCurrentTime(), activeTrackBox.x, activeTrackBox.y);
      timeline.pushHistory();
      playback.renderCurrentFrame();
      notify('Updated tracking point at playhead', 'success');
    });
    body.querySelector('#veBtnApplyTrackAttach')?.addEventListener('click', () => {
      const targetId = body.querySelector('#veTrackAttachTarget')?.value;
      const found = targetId && timeline.findClipAndTrack(targetId);
      if (found && clip.tracking) {
        found.clip.attachedToTrackId = clip.tracking.id;
        timeline.pushHistory();
        playback.renderCurrentFrame();
        notify(`Attached "${found.clip.name}" to Motion Track`, 'success');
      }
    });
  }

  function renderInspectorStab(body, clip) {
    if (!stabEngine) return;
    const stab = clip.stabilization || {};
    body.innerHTML = `
      <div class="ve-section-card space-y-2">
        <div class="ve-group-title"><span>Video Stabilization</span></div>
        <button type="button" class="ve-btn-primary w-full justify-center py-1 text-xs" id="veBtnAnalyzeStab">Analyze Footage</button>
        <div id="veStabProgBox" class="hidden text-[10px]">
          <div class="flex justify-between"><span id="veStabStage">Analyzing...</span><button type="button" id="veStabCancelBtn" class="text-rose-400">Cancel</button></div>
          <div class="ve-progress-track"><div class="ve-progress-fill" id="veStabProgBar"></div></div>
        </div>
        ${stab.analyzed ? `
          <div class="p-2 rounded ${stab.effective ? 'bg-emerald-500/15 text-emerald-200' : 'bg-amber-500/15 text-amber-200'} text-[10px]">
            <b>${stab.effective ? 'Ready' : 'Limited Confidence'}:</b> ${escHtml(stab.reason)}<br/>
            RMS Shake: ${stab.rmsShakePercent}% • Confidence: ${Math.round((stab.avgConfidence || 0) * 100)}%
          </div>
          <label class="flex items-center gap-2 text-[11px]"><input type="checkbox" id="veStabEnable" ${stab.enabled ? 'checked' : ''} /> Enable Stabilization</label>
          <div class="ve-control-row"><label>Strength %</label><input type="range" id="veStabStrength" min="0" max="100" value="${stab.strength ?? 75}" /><span class="ve-num-readout">${stab.strength ?? 75}%</span></div>
          <div class="ve-control-row"><label>Crop Scale %</label><input type="range" id="veStabCrop" min="0" max="35" value="${stab.cropAmount ?? 6}" /><span class="ve-num-readout">${stab.cropAmount ?? 6}%</span></div>
          <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnStabReset">Reset Stabilization</button>
        ` : `<div class="text-[10px] opacity-60">Runs multi-grid block matching &amp; trajectory smoothing locally.</div>`}
      </div>
    `;

    body.querySelector('#veBtnAnalyzeStab')?.addEventListener('click', async () => {
      const vid = playback.getMediaElement(clip.mediaId);
      isStabCancelRequested = false;
      const pBox = body.querySelector('#veStabProgBox');
      const pBar = body.querySelector('#veStabProgBar');
      const pStg = body.querySelector('#veStabStage');
      pBox?.classList.remove('hidden');
      try {
        clip.stabilization = await stabEngine.analyzeClipForStabilization(vid, clip, {}, ({ progress, stage }) => {
          if (pBar) pBar.style.width = `${progress}%`;
          if (pStg) pStg.textContent = stage;
        }, () => isStabCancelRequested);
        timeline.pushHistory();
        playback.renderCurrentFrame();
        updateInspectorUI(clip);
      } catch (err) {
        notify(err.message, 'warn');
      }
    });
    body.querySelector('#veStabCancelBtn')?.addEventListener('click', () => { isStabCancelRequested = true; });
    body.querySelector('#veStabEnable')?.addEventListener('change', (e) => { clip.stabilization.enabled = e.target.checked; playback.renderCurrentFrame(); });
    body.querySelector('#veStabStrength')?.addEventListener('input', (e) => { clip.stabilization.strength = Number(e.target.value); e.target.nextElementSibling.textContent = `${e.target.value}%`; playback.renderCurrentFrame(); });
    body.querySelector('#veStabCrop')?.addEventListener('input', (e) => { clip.stabilization.cropAmount = Number(e.target.value); e.target.nextElementSibling.textContent = `${e.target.value}%`; playback.renderCurrentFrame(); });
    body.querySelector('#veBtnStabReset')?.addEventListener('click', () => { clip.stabilization = null; playback.renderCurrentFrame(); updateInspectorUI(clip); });
  }

  function renderInspectorAudio(body, clip) {
    const t = playback.getCurrentTime();
    body.innerHTML = `
      <div class="ve-section-card space-y-2">
        <div class="ve-group-title"><span>Audio Level &amp; Panning</span>${kfBtnHtml(clip, 'volume', t)}</div>
        <div class="ve-control-row"><label>Volume</label><input type="range" id="veAudVol" min="0" max="2" step="0.05" value="${clip.volume ?? 1}" /><span class="ve-num-readout">${Math.round((clip.volume ?? 1) * 100)}%</span></div>
        <div class="ve-control-row"><label>Pan (L / R)</label><input type="range" id="veAudPan" min="-1" max="1" step="0.05" value="${clip.pan || 0}" /><span class="ve-num-readout">${Math.round((clip.pan || 0) * 100)}</span></div>
        <div class="ve-control-row"><label>Fade In (s)</label><input type="number" id="veAudFadeIn" min="0" max="10" step="0.1" value="${clip.fadeIn || 0}" /></div>
        <div class="ve-control-row"><label>Fade Out (s)</label><input type="number" id="veAudFadeOut" min="0" max="10" step="0.1" value="${clip.fadeOut || 0}" /></div>
      </div>
    `;
    body.querySelector('#veAudVol')?.addEventListener('input', (e) => { clip.volume = Number(e.target.value); e.target.nextElementSibling.textContent = `${Math.round(e.target.value * 100)}%`; scheduleAutosave(); });
    body.querySelector('#veAudPan')?.addEventListener('input', (e) => { clip.pan = Number(e.target.value); e.target.nextElementSibling.textContent = `${Math.round(e.target.value * 100)}`; scheduleAutosave(); });
    body.querySelector('#veAudFadeIn')?.addEventListener('input', (e) => { clip.fadeIn = Number(e.target.value); scheduleAutosave(); });
    body.querySelector('#veAudFadeOut')?.addEventListener('input', (e) => { clip.fadeOut = Number(e.target.value); scheduleAutosave(); });
    bindKeyframeToggles(body, clip, () => clip.volume ?? 1);
  }

  // ========================================================================
  // MULTI-TRACK TIMELINE UI, TOOL STRIP, DRAG ACROSS TRACKS & STEREO VU METER
  // ========================================================================
  function setupTimeline() {
    document.getElementById('veToolSelectBtn')?.addEventListener('click', () => setActiveTool('select'));
    document.querySelectorAll('#veToolPalette .ve-palette-btn').forEach((btn) => {
      btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
    });
    document.getElementById('veBtnTimelineFit')?.addEventListener('click', fitTimelineToView);

    document.getElementById('veBtnTimelineSplit')?.addEventListener('click', splitSelectedClipAtPlayhead);
    document.getElementById('veBtnTimelineCopy')?.addEventListener('click', () => {
      const n = timeline.copySelectedClips();
      notify(n > 0 ? `Copied ${n} clip(s)` : 'Select clip(s) to copy', n > 0 ? 'info' : 'warn');
    });
    document.getElementById('veBtnTimelinePaste')?.addEventListener('click', () => timeline.pasteClipsAt(playback.getCurrentTime()));
    document.getElementById('veBtnTimelineDuplicate')?.addEventListener('click', duplicateSelectedClip);
    document.getElementById('veBtnTimelineDelete')?.addEventListener('click', deleteSelectedClip);
    document.getElementById('veBtnTimelineRippleDelete')?.addEventListener('click', rippleDeleteSelectedClip);
    document.getElementById('veBtnTimelineGroup')?.addEventListener('click', () => {
      const id = timeline.groupSelectedClips();
      notify(id ? 'Grouped selected clips' : 'Shift/Ctrl+Click 2+ clips to group', id ? 'success' : 'warn');
    });
    document.getElementById('veBtnTimelineUngroup')?.addEventListener('click', () => timeline.ungroupSelectedClips());
    document.getElementById('veBtnTimelineLink')?.addEventListener('click', () => {
      const sel = timeline.getSelectedClips();
      if (sel.length === 1 && sel[0].linkedClipId) {
        timeline.unlinkClip(sel[0].id);
        notify('Unlinked clip', 'info');
      } else if (sel.length >= 2) {
        timeline.linkClips(sel[0].id, sel[1].id);
        notify('Linked clips A/V', 'success');
      } else {
        notify('Select 2 clips to link, or 1 linked clip to unlink', 'warn');
      }
    });

    document.getElementById('veBtnAddTrackV')?.addEventListener('click', () => timeline.addTrack('video'));
    document.getElementById('veBtnAddTrackA')?.addEventListener('click', () => timeline.addTrack('audio'));
    document.getElementById('veBtnAddTrackAdj')?.addEventListener('click', () => timeline.addTrack('adjustment'));
    document.getElementById('veBtnAddTrackT')?.addEventListener('click', () => timeline.addTrack('text'));

    document.getElementById('veBtnToggleSnap')?.addEventListener('click', () => {
      isSnappingEnabled = !isSnappingEnabled;
      document.getElementById('veBtnToggleSnap')?.classList.toggle('active', isSnappingEnabled);
      const t = document.getElementById('veSnapText');
      if (t) t.textContent = isSnappingEnabled ? 'Snap: ON' : 'Snap: OFF';
    });

    document.getElementById('veZoomSlider')?.addEventListener('input', (e) => {
      timelineZoom = Number(e.target.value);
      renderTimelineUI();
    });

    const scrollable = document.getElementById('veTracksScrollable');
    const timelinePanel = document.getElementById('veTimelinePanel');

    const handleTimelineDragOver = (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      scrollable?.classList.add('ve-timeline-drop-active');
      const hoveredLane = e.target?.closest?.('.ve-track-lane');
      document.querySelectorAll('.ve-track-lane.ve-lane-drag-over').forEach((el) => {
        if (el !== hoveredLane) el.classList.remove('ve-lane-drag-over');
      });
      if (hoveredLane) hoveredLane.classList.add('ve-lane-drag-over');
    };

    const handleTimelineDrop = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      clearTimelineDropHighlights();
      const laneEl = e.target?.closest?.('.ve-track-lane');
      const preferredTrackId = laneEl?.dataset?.trackId || null;

      // Support dropping OS files directly from Finder / Explorer onto timeline
      if (e.dataTransfer?.files?.length) {
        const files = Array.from(e.dataTransfer.files);
        for (const f of files) {
          const imported = await importMediaFile(f);
          if (imported) {
            addDroppedMediaToTimeline({
              mediaId: imported.id,
              name: imported.name,
              type: imported.type,
              duration: imported.duration,
            }, preferredTrackId, e.clientX);
          }
        }
        return;
      }

      const data = extractDraggedMediaPayload(e);
      if (data && data.mediaId) {
        addDroppedMediaToTimeline(data, preferredTrackId, e.clientX);
      }
      activeDraggedMedia = null;
    };

    [scrollable, timelinePanel].forEach((zone) => {
      if (!zone) return;
      zone.addEventListener('dragover', handleTimelineDragOver);
      zone.addEventListener('dragleave', (e) => {
        if (!zone.contains(e.relatedTarget)) clearTimelineDropHighlights();
      });
      zone.addEventListener('drop', handleTimelineDrop);
    });

    timelinePanel?.addEventListener('pointerdown', () => {
      if (activeMonitorTab !== 'program') {
        activeMonitorTab = 'program';
        pauseSourceMonitorVideo();
        setMonitorLayout(monitorLayout);
        updatePlayheadUI(playback.getCurrentTime());
      }
    });

    scrollable?.addEventListener('pointerdown', (e) => {
      if (activeTool === 'zoom') {
        const factor = e.altKey ? 0.75 : 1.35;
        timelineZoom = Math.max(0.25, Math.min(4.0, timelineZoom * factor));
        const zs = document.getElementById('veZoomSlider');
        if (zs) zs.value = String(timelineZoom);
        renderTimelineUI();
      } else if (activeTool === 'hand') {
        const startX = e.clientX, startScroll = scrollable.scrollLeft;
        const onMove = (ev) => { scrollable.scrollLeft = startScroll - (ev.clientX - startX); };
        const onUp = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      }
    });

    const ruler = document.getElementById('veTimelineRuler');
    const ph = document.getElementById('vePlayhead');
    if (ruler) ruler.addEventListener('pointerdown', (e) => { isDraggingPlayhead = true; seekToRulerPosition(e); });
    if (ph) ph.addEventListener('pointerdown', (e) => { e.stopPropagation(); isDraggingPlayhead = true; });
    window.addEventListener('pointermove', (e) => { if (isDraggingPlayhead) seekToRulerPosition(e); });
    window.addEventListener('pointerup', () => { isDraggingPlayhead = false; });
  }

  function fitTimelineToView() {
    const scrollable = document.getElementById('veTracksScrollable');
    const project = timeline.getProject();
    if (!scrollable || !project) return;
    const dur = Math.max(5, project.duration || 15);
    const availW = Math.max(320, scrollable.clientWidth - 28);
    timelineZoom = Math.max(0.25, Math.min(4.0, availW / (dur * 40)));
    const zs = document.getElementById('veZoomSlider');
    if (zs) zs.value = String(timelineZoom);
    scrollable.scrollLeft = 0;
    renderTimelineUI();
  }

  function seekToRulerPosition(e) {
    const scrollable = document.getElementById('veTracksScrollable');
    const project = timeline.getProject();
    if (!scrollable || !project) return;
    if (activeMonitorTab !== 'program') {
      activeMonitorTab = 'program';
      pauseSourceMonitorVideo();
      setMonitorLayout(monitorLayout);
    }
    const rect = scrollable.getBoundingClientRect();
    const clickX = e.clientX - rect.left + scrollable.scrollLeft;
    playback.seek(Math.max(0, Math.min(project.duration, clickX / (40 * timelineZoom))));
  }

  function splitSelectedClipAtPlayhead() {
    const sel = timeline.getSelectedClip();
    if (!sel) return notify('Select a clip to split', 'warn');
    if (timeline.splitClipAtTime(sel.id, playback.getCurrentTime())) notify('Split clip at playhead', 'success');
  }
  function duplicateSelectedClip() { const s = timeline.getSelectedClip(); if (s) timeline.duplicateClip(s.id); }
  function deleteSelectedClip() { timeline.getSelectedClips().forEach(c => timeline.removeClip(c.id)); }
  function rippleDeleteSelectedClip() { const s = timeline.getSelectedClip(); if (s) timeline.rippleDeleteClip(s.id); }

  function hasActiveFxOnClip(clip) {
    if (!clip) return false;
    if (clip.filterPreset && clip.filterPreset !== 'none') return true;
    if (clip.masks?.length || clip.tracking || clip.stabilization?.enabled) return true;
    const c = clip.color;
    if (!c) return false;
    return !!(
      c.exposure || c.contrast || c.saturation || c.temperature || c.tint || c.lutId ||
      c.lift?.r || c.lift?.g || c.lift?.b || c.lift?.luma ||
      c.gamma?.r || c.gamma?.g || c.gamma?.b || c.gamma?.luma ||
      c.gain?.r || c.gain?.g || c.gain?.b || c.gain?.luma ||
      c.offset?.r || c.offset?.g || c.offset?.b || c.offset?.luma
    );
  }

  function renderTimelineUI() {
    const headersList = document.getElementById('veTrackHeadersList');
    const lanesContainer = document.getElementById('veTrackLanesContainer');
    const ruler = document.getElementById('veTimelineRuler');
    const project = timeline.getProject();
    if (!headersList || !lanesContainer || !ruler || !project) return;

    const totalDur = project.duration;
    const pxPerSec = 40 * timelineZoom;
    const widthPx = Math.max(900, totalDur * pxPerSec);
    lanesContainer.style.width = `${widthPx}px`;
    ruler.style.width = `${widthPx}px`;

    ruler.innerHTML = '';
    const tickInterval = timelineZoom > 1.5 ? 1 : timelineZoom < 0.6 ? 5 : 2;
    for (let s = 0; s <= totalDur; s += tickInterval) {
      const tick = document.createElement('div');
      tick.className = 've-ruler-tick';
      tick.style.left = `${s * pxPerSec}px`;
      tick.textContent = tc.secondsToDisplayTime(s);
      ruler.appendChild(tick);
    }

    headersList.innerHTML = '';
    lanesContainer.innerHTML = '';
    const selectedIds = timeline.getSelectedClipIds ? timeline.getSelectedClipIds() : new Set([timeline.getSelectedClip()?.id].filter(Boolean));
    const mediaMap = new Map((project.mediaLibrary || []).map(m => [m.id, m]));

    project.tracks.forEach((track, idx) => {
      const thHeight = track.height || 46;
      const trackGroup = track.type === 'audio' ? 'audio'
        : (track.type === 'text' || track.type === 'adjustment' || track.type === 'effects') ? 'overlay'
        : 'video';
      const nextTrack = project.tracks[idx + 1];
      const isStackBoundary = track.type !== 'audio' && nextTrack?.type === 'audio';

      const header = document.createElement('div');
      header.className = `ve-track-header${isStackBoundary ? ' ve-stack-divider' : ''}`;
      header.dataset.trackGroup = trackGroup;
      header.style.height = `${thHeight}px`;
      header.innerHTML = `
        <span class="ve-track-name" title="Double-click to rename">${escHtml(track.name)}</span>
        <div class="ve-track-controls">
          <button type="button" class="ve-track-icon-btn btn-h" title="Toggle Track Height">H</button>
          ${track.type !== 'audio' ? `<button type="button" class="ve-track-icon-btn btn-v ${!track.visible ? 'active' : ''}" title="Toggle Visibility">${ico('eye', 10)}</button>` : ''}
          <button type="button" class="ve-track-icon-btn mute btn-m ${track.muted ? 'active' : ''}" title="Mute Track">${ico('mute', 10)}</button>
          <button type="button" class="ve-track-icon-btn solo btn-s ${track.solo ? 'active' : ''}" title="Solo Track">S</button>
          <button type="button" class="ve-track-icon-btn btn-l ${track.locked ? 'active' : ''}" title="Lock Track">${ico('lock', 10)}</button>
          <button type="button" class="ve-track-icon-btn btn-rm" title="Remove Track">${ico('close', 10)}</button>
        </div>
      `;

      header.querySelector('.ve-track-name').addEventListener('dblclick', () => {
        const nextName = prompt('Rename track:', track.name);
        if (nextName && nextName.trim()) timeline.renameTrack(track.id, nextName.trim());
      });
      header.querySelector('.btn-h').addEventListener('click', () => timeline.setTrackHeight(track.id, thHeight > 60 ? 46 : 74));
      header.querySelector('.btn-v')?.addEventListener('click', () => { track.visible = !track.visible; playback.renderCurrentFrame(); renderTimelineUI(); });
      header.querySelector('.btn-m').addEventListener('click', () => { track.muted = !track.muted; renderTimelineUI(); });
      header.querySelector('.btn-s').addEventListener('click', () => timeline.toggleTrackSolo(track.id));
      header.querySelector('.btn-l').addEventListener('click', () => { track.locked = !track.locked; renderTimelineUI(); });
      header.querySelector('.btn-rm').addEventListener('click', () => {
        if (!timeline.removeTrack(track.id)) notify('Keep at least 1 track of this type', 'warn');
      });
      headersList.appendChild(header);

      const lane = document.createElement('div');
      lane.className = `ve-track-lane${isStackBoundary ? ' ve-stack-divider' : ''}`;
      lane.dataset.trackId = track.id;
      lane.style.height = `${thHeight}px`;

      lane.addEventListener('dragover', (e) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; lane.classList.add('ve-lane-drag-over'); });
      lane.addEventListener('dragleave', () => lane.classList.remove('ve-lane-drag-over'));
      lane.addEventListener('drop', (e) => {
        if (e.dataTransfer?.files?.length) return; // handled by timeline container OS file drop
        e.preventDefault();
        e.stopPropagation();
        clearTimelineDropHighlights();
        const data = extractDraggedMediaPayload(e);
        if (data && data.mediaId) {
          addDroppedMediaToTimeline(data, track.id, e.clientX);
        }
        activeDraggedMedia = null;
      });

      track.clips.forEach((clip) => {
        const leftPx = clip.start * pxPerSec;
        const widthPx = Math.max(14, clip.duration * pxPerSec);
        const clipEl = document.createElement('div');
        clipEl.className = `ve-clip clip-${clip.type} ${selectedIds.has(clip.id) ? 'selected' : ''}`;
        clipEl.style.left = `${leftPx}px`;
        clipEl.style.width = `${widthPx}px`;

        const asset = mediaMap.get(clip.mediaId);
        const thumbSrc = asset?.thumbUrl || asset?.thumbnailUrl || '';
        const showThumb = (clip.type === 'video' || clip.type === 'image') && widthPx >= 64 && Boolean(thumbSrc);
        const hasFx = hasActiveFxOnClip(clip);
        const linkGlyph = (clip.groupId || clip.linkedClipId) ? ico('link', 9) : '';

        clipEl.innerHTML = `
          <div class="ve-clip-trim-left"></div>
          ${showThumb ? `<img class="ve-clip-thumb-strip" src="${escHtml(thumbSrc)}" alt="" draggable="false" />` : ''}
          <div class="ve-clip-label-row" style="${showThumb ? 'padding-left:42px;' : ''}">
            ${hasFx ? '<span class="ve-clip-fx-badge">fx</span>' : ''}
            ${linkGlyph}
            <span class="truncate">${escHtml(clip.name)}</span>
          </div>
          <span class="text-[9px] opacity-65 z-10 pointer-events-none">${clip.duration.toFixed(1)}s</span>
          <div class="ve-clip-trim-right"></div>
        `;

        // Keyframe diamonds along bottom of clip
        if (kf) {
          const allKfs = kf.getAllClipKeyframes(clip);
          const seen = new Set();
          allKfs.forEach((kItem) => {
            const rel = kItem.time - clip.start;
            const key = Math.round(rel * 20);
            if (rel >= 0 && rel <= clip.duration && !seen.has(key)) {
              seen.add(key);
              const dEl = document.createElement('div');
              dEl.className = 've-clip-kf-diamond';
              dEl.style.left = `${(rel / clip.duration) * 100}%`;
              clipEl.appendChild(dEl);
            }
          });
        }

        if (clip.type === 'audio') {
          const waveCanvas = document.createElement('canvas');
          waveCanvas.className = 've-clip-wave-canvas';
          waveCanvas.width = Math.round(widthPx);
          waveCanvas.height = Math.max(24, thHeight - 10);
          renderAudioWaveform(waveCanvas, clip.mediaId);
          clipEl.appendChild(waveCanvas);
        }

        clipEl.addEventListener('pointerdown', (e) => {
          if (e.target.classList.contains('ve-clip-trim-left') || e.target.classList.contains('ve-clip-trim-right')) return;
          e.stopPropagation();

          if (activeTool === 'razor') {
            const scrollable = document.getElementById('veTracksScrollable');
            if (scrollable) {
              const rect = scrollable.getBoundingClientRect();
              const splitTime = Math.max(0, (e.clientX - rect.left + scrollable.scrollLeft) / pxPerSec);
              if (timeline.splitClipAtTime(clip.id, splitTime)) {
                notify(`Split clip at ${splitTime.toFixed(2)}s`, 'info');
              }
            }
            return;
          }

          if (e.shiftKey || e.ctrlKey || e.metaKey) {
            const next = Array.from(selectedIds);
            if (selectedIds.has(clip.id)) next.splice(next.indexOf(clip.id), 1);
            else next.push(clip.id);
            timeline.selectMultipleClips(next);
            return;
          }
          timeline.selectClip(clip.id);
          initClipDrag(e, clip, track, pxPerSec);
        });

        clipEl.querySelector('.ve-clip-trim-left').addEventListener('pointerdown', (e) => { e.stopPropagation(); initClipTrim(e, clip, 'left', pxPerSec); });
        clipEl.querySelector('.ve-clip-trim-right').addEventListener('pointerdown', (e) => { e.stopPropagation(); initClipTrim(e, clip, 'right', pxPerSec); });
        lane.appendChild(clipEl);
      });

      lanesContainer.appendChild(lane);
    });

    updatePlayheadUI(playback.getCurrentTime());
  }

  function stopVuMeterLoop() {
    if (vuRafId) {
      cancelAnimationFrame(vuRafId);
      vuRafId = null;
    }
    const barL = document.getElementById('veVuBarL');
    const barR = document.getElementById('veVuBarR');
    const peakEl = document.getElementById('veVuPeakLabel');
    if (barL) barL.style.height = '0%';
    if (barR) barR.style.height = '0%';
    if (peakEl) peakEl.textContent = '-inf';
  }

  function suspend() {
    pauseSourceMonitorVideo();
    if (playback && playback.getIsPlaying && playback.getIsPlaying()) {
      try { playback.pause(); } catch (_) {}
    }
    stopVuMeterLoop();
    syncPlayPauseButton();
  }

  function startVuMeterLoop() {
    if (vuRafId) cancelAnimationFrame(vuRafId);
    let lastTick = 0;
    const tick = (now) => {
      if (document.hidden || !playback.getIsPlaying() || !document.body.classList.contains('ve-studio-active')) {
        stopVuMeterLoop();
        return;
      }
      if (now - lastTick >= 50) {
        lastTick = now;
        const barL = document.getElementById('veVuBarL');
        const barR = document.getElementById('veVuBarR');
        const peakEl = document.getElementById('veVuPeakLabel');
        if (barL && barR && audio?.getMasterLevels) {
          const lvl = audio.getMasterLevels();
          const normL = Math.max(0, Math.min(1, lvl.normL || 0));
          const normR = Math.max(0, Math.min(1, lvl.normR || 0));
          barL.style.height = `${(normL * 100).toFixed(1)}%`;
          barR.style.height = `${(normR * 100).toFixed(1)}%`;
          if (peakEl) {
            const maxDb = Math.max(lvl.leftDb ?? -60, lvl.rightDb ?? -60);
            peakEl.textContent = maxDb <= -58 ? '-inf' : `${Math.round(maxDb)}dB`;
          }
        }
      }
      vuRafId = requestAnimationFrame(tick);
    };
    vuRafId = requestAnimationFrame(tick);
  }

  function renderAudioWaveform(canvas, mediaId) {
    const buf = audio.getAudioBuffer(mediaId);
    if (!buf) return;
    const ctx = canvas.getContext('2d');
    const peaks = audio.generateWaveformPeaks(buf, Math.min(canvas.width, 150));
    ctx.fillStyle = '#67e8f9';
    const midY = canvas.height / 2;
    const step = canvas.width / peaks.length;
    peaks.forEach((p, idx) => {
      const h = p * midY;
      ctx.fillRect(idx * step, midY - h, Math.max(1, step - 0.5), h * 2);
    });
  }

  function initClipDrag(e, clip, track, pxPerSec) {
    const startX = e.clientX;
    const mateIds = timeline.getGroupAndLinkedMates ? timeline.getGroupAndLinkedMates(clip.id) : new Set([clip.id]);
    const origStarts = new Map();
    timeline.getProject()?.tracks.forEach(tr => tr.clips.forEach(c => { if (mateIds.has(c.id)) origStarts.set(c.id, c.start); }));

    const onMove = (ev) => {
      const deltaSec = (ev.clientX - startX) / pxPerSec;
      let targetStart = (origStarts.get(clip.id) || 0) + deltaSec;
      if (isSnappingEnabled) targetStart = timeline.calculateSnapping(targetStart, clip.id);
      const effectiveDelta = Math.max(-origStarts.get(clip.id), targetStart - (origStarts.get(clip.id) || 0));

      timeline.getProject()?.tracks.forEach(tr => tr.clips.forEach(c => {
        if (origStarts.has(c.id)) c.start = Math.max(0, origStarts.get(c.id) + effectiveDelta);
      }));

      // Vertical drag across compatible tracks
      const elUnder = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.ve-track-lane');
      if (elUnder && elUnder.dataset.trackId && elUnder.dataset.trackId !== track.id) {
        if (timeline.moveClipToTrack(clip.id, elUnder.dataset.trackId, clip.start)) {
          track = timeline.findClipAndTrack(clip.id)?.track || track;
        }
      }
      renderTimelineUI();
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      timeline.recalculateDuration();
      timeline.pushHistory();
      playback.renderCurrentFrame();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function initClipTrim(e, clip, edge, pxPerSec) {
    const startX = e.clientX;
    const origStart = clip.start, origDur = clip.duration, origIn = clip.inPoint;
    const onMove = (ev) => {
      const d = (ev.clientX - startX) / pxPerSec;
      if (edge === 'left') {
        timeline.trimClip(clip.id, Math.max(0, origStart + d), Math.max(0.2, origDur - d), Math.max(0, origIn + d * (clip.speed || 1)));
      } else {
        timeline.trimClip(clip.id, origStart, Math.max(0.2, origDur + d));
      }
    };
    const onUp = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function updatePlayheadUI(time) {
    const playhead = document.getElementById('vePlayhead');
    const tcDisplay = document.getElementById('veTimecodeDisplay');
    const project = timeline.getProject();
    if (!project) return;
    if (playhead) playhead.style.transform = `translateX(${time * 40 * timelineZoom}px)`;
    if (tcDisplay) tcDisplay.textContent = `${tc.secondsToTimecode(time, project.fps || 30)} / ${tc.secondsToTimecode(project.duration, project.fps || 30)}`;
  }

  // ========================================================================
  // EXPORT MODAL WITH CAPABILITY PROBE & OPTIONAL REMOTE UPLOAD
  // ========================================================================
  function setupExportModal() {
    const openBtn = document.getElementById('veBtnOpenExport');
    const modal = document.getElementById('veExportModal');
    const closeX = document.getElementById('veBtnCloseExport');
    const cancelBtn = document.getElementById('veBtnCancelExportModal');
    const startBtn = document.getElementById('veBtnStartExport');
    const cloudBtn = document.getElementById('veBtnUploadExportCloud');
    const progressBox = document.getElementById('veExportProgressBox');
    const progressBar = document.getElementById('veExportProgressBar');
    const stageLabel = document.getElementById('veExportStageLabel');
    const percentLabel = document.getElementById('veExportPercentLabel');
    const etaLabel = document.getElementById('veExportEtaLabel');
    let lastResult = null;

    const closeModal = () => {
      if (exporter.isRendering()) exporter.cancelExport();
      modal?.classList.add('hidden');
    };

    openBtn?.addEventListener('click', async () => {
      modal?.classList.remove('hidden');
      const box = document.getElementById('veCapabilityBadgeBox');
      if (box && exporter.probeExportCapabilities) {
        const cap = await exporter.probeExportCapabilities();
        box.innerHTML = `
          <div><b>Browser Capabilities:</b> H.264 ${cap.codecs.h264.supported ? '✓' : '○'} | H.265 ${cap.codecs.h265.supported ? '✓' : '✗'} | AV1 ${cap.codecs.av1.supported ? '✓' : '✗'} | VP9 ${cap.codecs.vp9.supported ? '✓' : '○'} | HDR ${cap.codecs.hdr.supported ? '✓' : 'SDR'}</div>
          <div class="opacity-65">${escHtml(cap.codecs.dolbyVision.note)}</div>
        `;
      }
    });

    closeX?.addEventListener('click', closeModal);
    cancelBtn?.addEventListener('click', closeModal);

    startBtn?.addEventListener('click', async () => {
      const resolution = document.getElementById('veExportResolution')?.value || '1080p';
      const format = document.getElementById('veExportFormat')?.value || 'mp4';
      const codec = document.getElementById('veExportCodec')?.value || 'auto';
      const quality = document.getElementById('veExportQuality')?.value || 'high';
      const project = timeline.getProject();

      progressBox?.classList.remove('hidden');
      startBtn.disabled = true;

      try {
        const result = await exporter.exportVideo(project, { resolution, format, codec, quality }, ({ progress, stage, etaSeconds }) => {
          if (progressBar) progressBar.style.width = `${progress}%`;
          if (percentLabel) percentLabel.textContent = `${progress}%`;
          if (stageLabel) stageLabel.textContent = stage;
          if (etaLabel && etaSeconds !== undefined) etaLabel.textContent = `ETA: ${tc.secondsToDisplayTime(etaSeconds)}`;
        });
        lastResult = result;
        if (result.fallbackNote) notify(result.fallbackNote, 'info');
        notify('Export complete! Saving to device...', 'success');
        exporter.downloadExportResult(result, project.name || 'MDY_Video');
        if (cloudBtn && cloud && (cloud.getConnectionSummary('gdrive').connected || cloud.getConnectionSummary('onedrive').connected)) {
          cloudBtn.classList.remove('hidden');
        }
      } catch (err) {
        notify(err.message, 'error');
        if (stageLabel) stageLabel.textContent = err.message;
      } finally {
        startBtn.disabled = false;
      }
    });

    cloudBtn?.addEventListener('click', async () => {
      if (!lastResult || !lastResult.blob || !cloud) return;
      const p = timeline.getProject();
      const fname = `${(p?.name || 'MDY_Export').replace(/[^\w.-]+/g, '_')}.${lastResult.ext}`;
      try {
        if (cloud.getConnectionSummary('gdrive').connected) {
          await cloud.uploadToGoogleDrive(fname, lastResult.blob, lastResult.mimeType);
          notify(`Uploaded ${fname} to Google Drive`, 'success');
        } else if (cloud.getConnectionSummary('onedrive').connected) {
          await cloud.uploadToOneDrive(fname, lastResult.blob);
          notify(`Uploaded ${fname} to OneDrive`, 'success');
        }
      } catch (err) {
        notify(err.message, 'error');
      }
    });
  }

  return {
    init,
    suspend,
    importMediaFile,
    getTimeline: () => timeline,
    getPlayback: () => playback,
    getStorage: () => storage,
  };
})();
