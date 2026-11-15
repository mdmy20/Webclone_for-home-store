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
  let activeTool = 'select'; // 'select' | 'razor' | 'mask' | 'track'
  let activeMonitorTab = 'program'; // 'program' | 'source'
  let activeInspectorTab = 'controls'; // 'controls' | 'color' | 'mask' | 'track' | 'stab' | 'audio'
  let activeConnProvider = 'gdrive'; // 'gdrive' | 'onedrive' | 'ftp' | 'mcp'
  let scopeMode = 'waveform'; // 'waveform' | 'parade' | 'vectorscope'
  let activeCurveChannel = 'master';
  let compareWipeEnabled = false;
  let compareSplitX = 0.5;
  let safeMarginsEnabled = false;
  let selectedMaskId = null;
  let selectedVertexIdx = -1;
  let activeTrackBox = { x: 0.5, y: 0.5, w: 0.14, h: 0.14 };
  let isTrackingCancelRequested = false;
  let isStabCancelRequested = false;
  let sourceState = { mediaId: null, inPoint: 0, outPoint: 5, duration: 5 };
  let refMatchState = { refName: '', refStats: null, targetStats: null, generated: null, intensity: 100 };
  let activeFileHandle = null;
  let autosaveTimer = null;
  let isInitialized = false;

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
    const color = isVid ? '#ff7248' : isAud ? '#06b6d4' : '#ff6b9d';
    const icon = isVid ? '🎬' : isAud ? '🎵' : '🖼️';
    const label = escHtml((name || type).slice(0, 18));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" viewBox="0 0 160 90">
      <rect width="160" height="90" fill="#1b0b12" />
      <circle cx="80" cy="38" r="20" fill="${color}" opacity="0.25" />
      <text x="80" y="44" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#ffffff">${icon}</text>
      <text x="80" y="72" font-family="sans-serif" font-size="9" text-anchor="middle" fill="rgba(255,255,255,0.75)">${label}</text>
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
      project = timeline.createDefaultProject('MDY Edit Pro', '16:9');
    }

    timeline.setProject(project);
    const canvas = document.getElementById('vePreviewCanvas');
    playback.init(canvas, project);
    updateCanvasDimensions(project.aspectRatio || '16:9');

    await restoreProjectMediaElements(project);

    setupToolbar();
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

    renderTimelineUI();
    updateInspectorUI(timeline.getSelectedClip());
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
        createAndRegisterMediaElement(item.id, item.type, url);
      } else if (item.url && !item.url.startsWith('blob:')) {
        item.missing = false;
        createAndRegisterMediaElement(item.id, item.type, item.url);
      } else {
        item.missing = true;
      }
    }
  }

  function createAndRegisterMediaElement(mediaId, type, url) {
    if (type === 'video') {
      const v = document.createElement('video');
      v.src = url;
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.crossOrigin = 'anonymous';
      v.addEventListener('loadedmetadata', () => playback.renderCurrentFrame());
      playback.registerMediaElement(mediaId, v);
    } else if (type === 'image') {
      const img = new Image();
      img.src = url;
      img.crossOrigin = 'anonymous';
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
    updateInspectorUI(timeline.getSelectedClip());
    scheduleAutosave();
  }

  function onClipSelected(clip) {
    selectedVertexIdx = -1;
    if (clip && Array.isArray(clip.masks) && clip.masks.length > 0 && !clip.masks.some(m => m.id === selectedMaskId)) {
      selectedMaskId = clip.masks[0].id;
    }
    renderTimelineUI();
    updateInspectorUI(clip);
    drawProgramOverlay();
  }

  function onPlaybackTimeUpdate(currentTime) {
    updatePlayheadUI(currentTime);
    drawProgramOverlay();
  }

  function onFrameRendered({ canvas }) {
    drawProgramOverlay();
    if (activeInspectorTab === 'color' && cg && canvas) {
      updateScopesCanvas(canvas);
    }
  }

  function scheduleAutosave() {
    if (autosaveTimer) clearTimeout(autosaveTimer);
    const saveIndicator = document.getElementById('veAutosaveIndicator');
    if (saveIndicator) saveIndicator.textContent = '● Saving...';
    autosaveTimer = setTimeout(async () => {
      const p = timeline.getProject();
      if (p) {
        await storage.saveProject(p);
        if (saveIndicator) saveIndicator.textContent = '✓ Auto-saved';
      }
    }, 1200);
  }

  // ========================================================================
  // DOM LAYOUT
  // ========================================================================
  function buildWorkspaceHtml(container) {
    container.innerHTML = `
      <div class="ve-workspace" id="veWorkspaceRoot">
        <!-- 1. TOP PREMIERE TOOLBAR -->
        <header class="ve-toolbar">
          <div class="ve-brand-section">
            <button type="button" class="studio-back-btn" onclick="window.MDY_STUDIO && window.MDY_STUDIO.closeTool ? window.MDY_STUDIO.closeTool('video') : history.back()">← Exit</button>
            <span class="ve-badge">MDY NLE PRO</span>
            <input type="text" id="veProjectNameInput" class="ve-project-name" value="MDY Edit Pro" title="Project Name" />
            <span id="veAutosaveIndicator" class="text-[11px] opacity-60">✓ Auto-saved</span>
            <span id="veStorageIndicator" class="text-[11px] opacity-60" title="Local IndexedDB usage">💾 0 B</span>
          </div>

          <div class="ve-center-actions">
            <button type="button" class="ve-btn-sm" id="veBtnSaveMdes" title="Save Editable Project (.mdes)">💾 Save .mdes</button>
            <button type="button" class="ve-btn-sm" id="veBtnSavePackageModal" title="Save As / Collect & Package .mdes">📦 Package</button>
            <button type="button" class="ve-btn-sm" id="veBtnOpenMdes" title="Open .mdes or .mdyproj">📂 Open</button>
            <input type="file" id="veMdesFileInput" accept=".mdes,.zip,.mdyproj,.json" class="hidden" />
            <button type="button" class="ve-btn-icon" id="veBtnUndo" title="Undo (Ctrl+Z)">↶</button>
            <button type="button" class="ve-btn-icon" id="veBtnRedo" title="Redo (Ctrl+Y)">↷</button>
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

          <div class="ve-toolbar-right">
            <button type="button" class="ve-btn-sm" id="veBtnQuickConnections" title="Cloud / FTP / MCP Connections">☁️ Connections</button>
            <button type="button" class="ve-btn-icon" id="veBtnShortcutsHelp" title="Keyboard Shortcuts">⌨️</button>
            <button type="button" class="ve-btn-export" id="veBtnOpenExport">Export</button>
          </div>
        </header>

        <!-- 2. MAIN WORKSPACE PANELS -->
        <div class="ve-main-area">
          <!-- LEFT PROJECT & ASSET BROWSER -->
          <aside class="ve-sidebar">
            <nav class="ve-sidebar-tabs">
              <button type="button" class="ve-tab-btn active" data-tab="media"><span>📁</span><span>Media</span></button>
              <button type="button" class="ve-tab-btn" data-tab="effects"><span>✨</span><span>Effects</span></button>
              <button type="button" class="ve-tab-btn" data-tab="text"><span>💬</span><span>Titles</span></button>
              <button type="button" class="ve-tab-btn" data-tab="audio"><span>🎵</span><span>Audio</span></button>
              <button type="button" class="ve-tab-btn" data-tab="connections"><span>☁️</span><span>Cloud</span></button>
              <button type="button" class="ve-tab-btn" data-tab="storage"><span>⚙️</span><span>Project</span></button>
            </nav>

            <div class="ve-sidebar-content">
              <!-- MEDIA BIN -->
              <div id="veTabPane_media" class="ve-tab-pane">
                <div id="veMissingMediaBanner" class="hidden mb-2 p-2 rounded-lg bg-rose-500/15 border border-rose-400/40 text-[11px]">
                  <div class="font-bold text-rose-300 mb-1">⚠ Offline / Missing Media Detected</div>
                  <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnOpenRelinkModal">Relink Missing Files</button>
                </div>
                <button type="button" class="action-btn action-btn-primary w-full mb-2 py-2 text-xs font-bold flex items-center justify-center gap-1" id="veBtnImportMedia">
                  + Import Local Media
                </button>
                <div class="ve-upload-zone" id="veMediaDropZone">
                  <div class="font-bold text-xs">Drop Video, Audio, or Images</div>
                  <div class="text-[10px] opacity-60">MP4, MOV, M4V, WebM, MP3, WAV, AAC, M4A, JPG, PNG, WebP</div>
                </div>
                <input type="file" id="veMediaFileInput" multiple accept="video/*,audio/*,image/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.mp3,.wav,.aac,.m4a,.ogg,.flac,.jpg,.jpeg,.png,.webp,.gif" class="hidden" />

                <div id="veImportProgressBox" class="hidden my-2 p-2 rounded-lg bg-white/5 border border-white/10">
                  <div class="flex justify-between text-[10px] mb-1">
                    <span id="veImportProgressStatus" class="truncate">Importing...</span>
                    <span id="veImportProgressPct" class="font-bold">0%</span>
                  </div>
                  <div class="ve-progress-track"><div id="veImportProgressBar" class="ve-progress-fill" style="width:0%"></div></div>
                </div>

                <div class="mb-2">
                  <input type="text" id="veMediaSearchInput" class="ve-input-dark w-full" placeholder="Filter media bin..." />
                </div>
                <div class="ve-media-grid" id="veMediaLibraryGrid"></div>
              </div>

              <!-- EFFECTS, ADJUSTMENT LAYERS, LUTS & TRANSITIONS -->
              <div id="veTabPane_effects" class="ve-tab-pane hidden space-y-3">
                <div>
                  <div class="ve-group-title">Adjustment & Effect Layers</div>
                  <div class="grid grid-cols-2 gap-2">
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
                <div class="pt-2 border-t border-white/10">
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
                <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnSaveMdesProjectOnly">💾 Export Project Only (.mdes)</button>
                <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnSaveMdesCollect">📦 Collect & Package (.mdes)</button>
                <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnExportProjectJson">📄 Legacy JSON Backup (.mdyproj)</button>
                <button type="button" class="ve-btn-sm w-full justify-center text-rose-300" id="veBtnClearStorageMedia">🗑 Clear Media Cache</button>
                <button type="button" class="ve-btn-sm w-full justify-center text-rose-300" id="veBtnResetProject">🔄 New Empty Project</button>
                <div class="pt-2 border-t border-white/10">
                  <div class="ve-group-title">Recent Local Projects</div>
                  <div id="veRecentProjectsList" class="space-y-1 text-[11px]"></div>
                </div>
              </div>
            </div>
          </aside>

          <!-- CENTER DUAL MONITORS (PROGRAM & SOURCE) -->
          <main class="ve-preview-area">
            <div class="ve-monitor-tabs">
              <div class="ve-monitor-tab-group">
                <button type="button" class="ve-monitor-tab active" data-monitor="program">Program Monitor</button>
                <button type="button" class="ve-monitor-tab" data-monitor="source">Source Monitor</button>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" class="ve-btn-sm" id="veBtnToggleBeforeAfter" title="Before / After Grading Wipe">◧ Wipe</button>
                <button type="button" class="ve-btn-sm" id="veBtnToggleSafeMargins" title="Toggle Safe Margins">⊞ Safe</button>
              </div>
            </div>

            <div class="ve-canvas-wrapper" id="veCanvasWrapper">
              <!-- Program Stage -->
              <div class="ve-stage-box" id="veProgramStage">
                <canvas id="vePreviewCanvas" class="ve-preview-canvas" width="1280" height="720"></canvas>
                <canvas id="veOverlayCanvas" class="ve-overlay-canvas" width="1280" height="720"></canvas>
              </div>

              <!-- Source Monitor Stage -->
              <div class="ve-source-stage hidden" id="veSourceStage">
                <div class="text-xs opacity-70" id="veSourceClipTitle">Load any clip from the Media Bin to mark In / Out points</div>
                <video id="veSourceVideo" class="ve-source-video hidden" controls playsinline></video>
                <img id="veSourceImg" class="ve-source-video hidden" alt="Source Preview" />
                <div class="flex items-center gap-2 flex-wrap justify-center">
                  <button type="button" class="ve-btn-sm" id="veBtnSourceMarkIn" title="Mark In (I)">[ Mark In (<span id="veSourceInLabel">00:00</span>)</button>
                  <button type="button" class="ve-btn-sm" id="veBtnSourceMarkOut" title="Mark Out (O)">] Mark Out (<span id="veSourceOutLabel">00:05</span>)</button>
                  <button type="button" class="ve-btn-sm" id="veBtnSourceInsert" title="Insert Edit (,)">⤓ Insert</button>
                  <button type="button" class="ve-btn-sm" id="veBtnSourceOverwrite" title="Overwrite Edit (.)">⤒ Overwrite</button>
                </div>
              </div>
            </div>

            <div class="ve-transport-bar">
              <div class="ve-timecode-display" id="veTimecodeDisplay">00:00:00:00 / 00:00:15:00</div>
              <div class="ve-transport-controls">
                <button type="button" class="ve-btn-icon" id="veBtnStepBack" title="Step Back 1 Frame (Left)">⏮</button>
                <button type="button" class="ve-btn-play" id="veBtnPlayPause" title="Play / Pause (Space)">▶</button>
                <button type="button" class="ve-btn-icon" id="veBtnStepForward" title="Step Forward 1 Frame (Right)">⏭</button>
              </div>
              <div class="flex items-center gap-2">
                <span id="veMonitorOverlayHint" class="text-[10px] opacity-60">Tool: Select</span>
                <button type="button" class="ve-btn-icon" id="veBtnFullscreen" title="Fullscreen Monitor">⛶</button>
              </div>
            </div>
          </main>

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

        <div class="ve-splitter-h" id="veTimelineSplitter" title="Drag to resize timeline height"></div>

        <!-- 3. BOTTOM MULTI-TRACK TIMELINE -->
        <footer class="ve-timeline-panel" id="veTimelinePanel">
          <div class="ve-timeline-toolbar">
            <div class="ve-timeline-tools-left">
              <button type="button" class="ve-timeline-btn active" id="veToolSelectBtn" title="Select Tool (V)">🖱 Select</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineSplit" title="Razor / Split at Playhead (S / C)">✂️ Split</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineCopy" title="Copy Selected (Ctrl+C)">📄 Copy</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelinePaste" title="Paste at Playhead (Ctrl+V)">📋 Paste</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineDuplicate" title="Duplicate (Ctrl+D)">⧉ Dup</button>
              <button type="button" class="ve-timeline-btn text-rose-300" id="veBtnTimelineDelete" title="Delete (Del)">🗑 Del</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineRippleDelete" title="Ripple Delete (Shift+Del)">⚡ Ripple</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineGroup" title="Group Selected (Ctrl+G)">🔗 Group</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineUngroup" title="Ungroup">🔓 Ungroup</button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineLink" title="Link / Unlink Selected Clips">⛓ Link</button>
              <button type="button" class="ve-timeline-btn active" id="veBtnToggleSnap" title="Magnetic Snapping">🧲 <span id="veSnapText">Snap: ON</span></button>
            </div>
            <div class="ve-timeline-tools-right">
              <button type="button" class="ve-timeline-btn" id="veBtnAddTrackV" title="Add Video/Overlay Track">+V</button>
              <button type="button" class="ve-timeline-btn" id="veBtnAddTrackA" title="Add Audio Track">+A</button>
              <button type="button" class="ve-timeline-btn" id="veBtnAddTrackAdj" title="Add Adjustment Track">+ADJ</button>
              <button type="button" class="ve-timeline-btn" id="veBtnAddTrackT" title="Add Text Track">+T</button>
              <div class="ve-timeline-zoom">
                <span>Zoom</span>
                <input type="range" id="veZoomSlider" min="0.25" max="4.0" step="0.05" value="1.0" />
              </div>
            </div>
          </div>

          <div class="ve-timeline-body">
            <div class="ve-track-headers" id="veTrackHeadersList"></div>
            <div class="ve-tracks-scrollable" id="veTracksScrollable">
              <div class="ve-timeline-ruler" id="veTimelineRuler"></div>
              <div class="ve-playhead" id="vePlayhead"><div class="ve-playhead-head" id="vePlayheadHead"></div></div>
              <div id="veTrackLanesContainer" class="relative"></div>
            </div>
          </div>
        </footer>
      </div>

      <!-- EXPORT MODAL -->
      <div id="veExportModal" class="ve-modal-backdrop hidden">
        <div class="ve-modal-card space-y-3">
          <div class="flex justify-between items-center">
            <h3 class="text-base font-bold">Export Project Media</h3>
            <button type="button" class="ve-btn-icon" id="veBtnCloseExport">✕</button>
          </div>
          <p class="text-[11px] opacity-70">Renders timeline layers, grades, .cube LUTs, masks, stabilization, tracking & keyframes locally in your browser.</p>

          <div id="veCapabilityBadgeBox" class="p-2.5 rounded-lg bg-white/5 border border-white/10 text-[11px] space-y-1">
            <div>Probing browser codec capabilities...</div>
          </div>

          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="text-[11px] opacity-60 block mb-1">Container / Format</label>
              <select id="veExportFormat" class="setting-select w-full">
                <option value="mp4" selected>MP4 (Video + Audio)</option>
                <option value="mov">MOV (QuickTime ISO-BMFF)</option>
                <option value="webm">WebM (VP9 / AV1)</option>
                <option value="m4a">M4A / WAV (Audio Only)</option>
              </select>
            </div>
            <div>
              <label class="text-[11px] opacity-60 block mb-1">Video Codec Profile</label>
              <select id="veExportCodec" class="setting-select w-full">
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
              <select id="veExportResolution" class="setting-select w-full">
                <option value="1080p" selected>1080p Full HD (1920x1080)</option>
                <option value="720p">720p HD (1280x720)</option>
                <option value="480p">480p SD (854x480)</option>
                <option value="1440p">1440p 2K (2560x1440)</option>
                <option value="2160p">2160p 4K (3840x2160)</option>
              </select>
            </div>
            <div>
              <label class="text-[11px] opacity-60 block mb-1">Quality Preset</label>
              <select id="veExportQuality" class="setting-select w-full">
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
            <button type="button" class="action-btn action-btn-secondary flex-1" id="veBtnCancelExportModal">Cancel</button>
            <button type="button" class="action-btn action-btn-primary flex-1" id="veBtnStartExport">Render & Save Local</button>
          </div>
          <button type="button" class="ve-btn-sm w-full justify-center hidden" id="veBtnUploadExportCloud">☁️ Also Upload Last Render to Connected Cloud</button>
        </div>
      </div>

      <!-- .MDES PACKAGE SAVE & RELINK MODAL -->
      <div id="veMdesModal" class="ve-modal-backdrop hidden">
        <div class="ve-modal-card space-y-3">
          <div class="flex justify-between items-center">
            <h3 class="text-base font-bold" id="veMdesModalTitle">Save Editable Project (.mdes)</h3>
            <button type="button" class="ve-btn-icon" id="veBtnCloseMdesModal">✕</button>
          </div>
          <div id="veMdesModalBody" class="space-y-3 text-xs"></div>
        </div>
      </div>

      <!-- KEYBOARD SHORTCUTS MODAL -->
      <div id="veShortcutsModal" class="ve-modal-backdrop hidden">
        <div class="ve-modal-card space-y-3">
          <div class="flex justify-between items-center">
            <h3 class="text-base font-bold">NLE Keyboard Shortcuts</h3>
            <button type="button" class="ve-btn-icon" id="veBtnCloseShortcuts">✕</button>
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs opacity-85">
            <div><b>Space</b>: Play / Pause</div>
            <div><b>S / C</b>: Split Clip at Playhead</div>
            <div><b>V</b>: Select Tool</div>
            <div><b>I / O</b>: Source Mark In / Out</div>
            <div><b>, / .</b>: Insert / Overwrite Edit</div>
            <div><b>Ctrl+C / V</b>: Copy / Paste Clips</div>
            <div><b>Ctrl+D</b>: Duplicate Clip</div>
            <div><b>Ctrl+G</b>: Group Selected Clips</div>
            <div><b>Del / Shift+Del</b>: Delete / Ripple Del</div>
            <div><b>Ctrl+Z / Y</b>: Undo / Redo</div>
            <div><b>← / →</b>: Step 1 Frame Back/Fwd</div>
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
      if (nameInput) nameInput.value = project.name || 'MDY Edit Pro';
      if (aspectSelect) aspectSelect.value = project.aspectRatio || '16:9';
      if (fpsSelect) fpsSelect.value = String(project.fps || 30);
    }

    if (nameInput) {
      nameInput.addEventListener('change', () => {
        const p = timeline.getProject();
        if (p) {
          p.name = nameInput.value.trim() || 'MDY Edit Pro';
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
        const playing = playback.togglePlay();
        const ppBtn = document.getElementById('veBtnPlayPause');
        if (ppBtn) ppBtn.innerHTML = playing ? '⏸' : '▶';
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
      } else if (e.code === 'KeyS' || e.code === 'KeyC') {
        e.preventDefault();
        splitSelectedClipAtPlayhead();
      } else if (e.code === 'KeyV') {
        setActiveTool('select');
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
        playback.stepFrame(-1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        playback.stepFrame(1);
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        e.preventDefault();
        if (e.shiftKey) rippleDeleteSelectedClip();
        else deleteSelectedClip();
      }
    });
  }

  function setupSplitter() {
    const splitter = document.getElementById('veTimelineSplitter');
    const panel = document.getElementById('veTimelinePanel');
    if (!splitter || !panel) return;
    splitter.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const startY = e.clientY;
      const startH = panel.getBoundingClientRect().height;
      const onMove = (ev) => {
        const nextH = Math.max(200, Math.min(540, startH - (ev.clientY - startY)));
        panel.style.height = `${nextH}px`;
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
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
    if (hint) {
      hint.textContent = toolName === 'mask'
        ? 'Mask Pen: Click/Drag points on Program Monitor'
        : (toolName === 'track' ? 'Tracker: Drag target box on Program Monitor' : 'Tool: Select');
    }
    const selBtn = document.getElementById('veToolSelectBtn');
    if (selBtn) selBtn.classList.toggle('active', toolName === 'select');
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
      v.preload = 'auto';

      await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; clearTimeout(t); resolve(); } };
        const t = setTimeout(finish, 3000);
        v.onloadedmetadata = () => {
          duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 5;
          width = v.videoWidth || 1280;
          height = v.videoHeight || 720;
          try { v.currentTime = Math.min(0.5, Math.max(0.05, duration / 4)); } catch (_) { finish(); }
        };
        v.onseeked = () => {
          try {
            const c = document.createElement('canvas');
            c.width = 160; c.height = 90;
            c.getContext('2d').drawImage(v, 0, 0, 160, 90);
            thumbUrl = c.toDataURL('image/jpeg', 0.65);
          } catch (_) {}
          finish();
        };
        v.onerror = finish;
      });
      if (!thumbUrl) thumbUrl = generateFallbackThumbnail('video', file.name);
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
    project.mediaLibrary.splice(idx, 1);
    try { storage.deleteMediaBlob(mediaId); } catch (_) {}
    renderMediaLibraryGrid();
    refreshMissingMediaBanner();
    scheduleAutosave();
    updateStorageIndicator();
    notify(`Removed ${item.name}`, 'info');
  }

  function renderMediaLibraryGrid() {
    const grid = document.getElementById('veMediaLibraryGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const project = timeline.getProject();
    const query = (document.getElementById('veMediaSearchInput')?.value || '').trim().toLowerCase();
    const items = (project?.mediaLibrary || []).filter(m => !query || (m.name || '').toLowerCase().includes(query));

    if (items.length === 0) {
      grid.innerHTML = `<div class="ve-media-empty-state"><span class="text-xs opacity-50">${query ? 'No matching media.' : 'No media imported yet. Drop files above or import from Cloud.'}</span></div>`;
      return;
    }

    items.forEach((item) => {
      const card = document.createElement('div');
      card.className = `ve-media-item ${item.missing ? 'missing' : ''}`;
      card.setAttribute('draggable', 'true');
      card.setAttribute('data-media-id', item.id);
      card.dataset.mediaId = item.id;

      card.addEventListener('dragstart', (e) => {
        const payload = { mediaId: item.id, name: item.name, type: item.type, duration: item.duration };
        e.dataTransfer.setData('application/json', JSON.stringify(payload));
        e.dataTransfer.setData('text/plain', JSON.stringify(payload));
        e.dataTransfer.effectAllowed = 'copy';
      });

      const thumbImg = item.thumbUrl || generateFallbackThumbnail(item.type, item.name);
      const srcTag = item.missing ? 'MISSING' : ((item.source?.type || 'local').toUpperCase());
      const metaText = item.type === 'image'
        ? `${item.width ? `${item.width}x${item.height} • ` : ''}${formatFileSize(item.size)}`
        : `${tc.secondsToDisplayTime(item.duration)} • ${formatFileSize(item.size)}`;

      card.innerHTML = `
        <div class="ve-media-thumb-box">
          <img src="${escHtml(thumbImg)}" class="ve-media-thumb" alt="${escHtml(item.name)}" loading="lazy" />
          <span class="ve-media-badge badge-${escHtml(item.type)}">${escHtml(item.type.toUpperCase())}</span>
          <span class="ve-source-badge">${escHtml(srcTag)}</span>
          <div class="ve-media-actions-top">
            <button type="button" class="ve-media-mini-btn remove" title="Remove">✕</button>
            <div class="flex gap-1">
              <button type="button" class="ve-media-mini-btn source" title="Load in Source Monitor">S</button>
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
        const targetTrack = item.type === 'audio' ? 'track_a1' : 'track_v1';
        timeline.addClipToTrack(targetTrack, {
          mediaId: item.id,
          name: item.name,
          type: item.type,
          start: playback.getCurrentTime(),
          duration: Math.min(item.duration, 30),
          inPoint: 0,
          outPoint: Math.min(item.duration, 30),
        });
      });
      card.addEventListener('dblclick', () => loadIntoSourceMonitor(item));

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
  function setupMonitorArea() {
    const monTabs = document.querySelectorAll('.ve-monitor-tab');
    monTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        monTabs.forEach(t => t.classList.remove('active'));
        btn.classList.add('active');
        activeMonitorTab = btn.dataset.monitor;
        document.getElementById('veProgramStage')?.classList.toggle('hidden', activeMonitorTab !== 'program');
        document.getElementById('veSourceStage')?.classList.toggle('hidden', activeMonitorTab !== 'source');
      });
    });

    const playBtn = document.getElementById('veBtnPlayPause');
    const backBtn = document.getElementById('veBtnStepBack');
    const fwdBtn = document.getElementById('veBtnStepForward');
    const fsBtn = document.getElementById('veBtnFullscreen');
    const wipeBtn = document.getElementById('veBtnToggleBeforeAfter');
    const safeBtn = document.getElementById('veBtnToggleSafeMargins');

    if (playBtn) {
      playBtn.addEventListener('click', () => {
        const playing = playback.togglePlay();
        playBtn.innerHTML = playing ? '⏸' : '▶';
      });
    }
    if (backBtn) backBtn.addEventListener('click', () => playback.stepFrame(-1));
    if (fwdBtn) fwdBtn.addEventListener('click', () => playback.stepFrame(1));
    if (fsBtn) {
      fsBtn.addEventListener('click', () => {
        const w = document.getElementById('veCanvasWrapper');
        if (!w) return;
        if (!document.fullscreenElement) w.requestFullscreen().catch(() => {});
        else document.exitFullscreen().catch(() => {});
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

    // Source Monitor Mark In/Out & Insert/Overwrite
    document.getElementById('veBtnSourceMarkIn')?.addEventListener('click', () => markSourcePoint('in'));
    document.getElementById('veBtnSourceMarkOut')?.addEventListener('click', () => markSourcePoint('out'));
    document.getElementById('veBtnSourceInsert')?.addEventListener('click', () => commitSourceEdit('insert'));
    document.getElementById('veBtnSourceOverwrite')?.addEventListener('click', () => commitSourceEdit('overwrite'));

    setupProgramOverlayInteractions();
  }

  function loadIntoSourceMonitor(item) {
    if (!item) return;
    sourceState = {
      mediaId: item.id,
      inPoint: 0,
      outPoint: Math.min(item.duration || 5, 30),
      duration: item.duration || 5,
    };

    const title = document.getElementById('veSourceClipTitle');
    const vid = document.getElementById('veSourceVideo');
    const img = document.getElementById('veSourceImg');
    if (title) title.textContent = `${item.name} (${tc.secondsToDisplayTime(sourceState.duration)})`;

    if (item.type === 'video' || item.type === 'audio') {
      img?.classList.add('hidden');
      if (vid) {
        vid.src = item.url || '';
        vid.classList.remove('hidden');
      }
    } else {
      vid?.classList.add('hidden');
      if (img) {
        img.src = item.url || item.thumbUrl || '';
        img.classList.remove('hidden');
      }
    }

    document.getElementById('veSourceInLabel').textContent = tc.secondsToDisplayTime(sourceState.inPoint);
    document.getElementById('veSourceOutLabel').textContent = tc.secondsToDisplayTime(sourceState.outPoint);
    document.querySelector('.ve-monitor-tab[data-monitor="source"]')?.click();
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
    const trackId = item.type === 'audio' ? 'track_a1' : 'track_v1';
    const dur = Math.max(0.2, sourceState.outPoint - sourceState.inPoint);
    const clipPayload = {
      mediaId: item.id,
      name: item.name,
      type: item.type,
      start: playback.getCurrentTime(),
      duration: dur,
      inPoint: sourceState.inPoint,
      outPoint: sourceState.outPoint,
    };
    if (mode === 'insert') timeline.insertClipAt(trackId, clipPayload);
    else timeline.overwriteClipAt(trackId, clipPayload);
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
      ctx.strokeStyle = '#ff7248';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
      ctx.fillStyle = '#ff7248';
      ctx.font = 'bold 14px sans-serif';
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
        card.innerHTML = `<span>⚡</span><div>${tr.name}</div>`;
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
        card.innerHTML = `<span>🎨</span><div>${f.name}</div>`;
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
        row.innerHTML = `<span>🎵 ${s.name}</span><span class="opacity-50">${s.dur}s</span>`;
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
                 <button type="button" class="ve-btn-sm text-rose-300" id="veBtnCloudDisconnect">Disconnect</button>`
              : `<button type="button" class="action-btn action-btn-primary w-full py-1.5 text-xs" id="veBtnCloudConnect">Sign in with ${label}</button>`}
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
          listBox.innerHTML = `<div class="text-rose-300">${escHtml(err.message)}</div>`;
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
          <button type="button" class="action-btn action-btn-primary w-full py-1.5 text-xs" id="veBtnFtpConnect">Connect & List Directory</button>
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
          if (out) out.innerHTML = `<div class="text-rose-300">${escHtml(err.message)}</div>`;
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
          <button type="button" class="action-btn action-btn-primary w-full py-1.5 text-xs" id="veBtnAddMcp">Add & Discover Capabilities</button>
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
                <button type="button" class="ve-btn-sm text-rose-300 ve-mcp-del" data-id="${escHtml(s.id)}">✕</button>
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
      <div class="flex justify-between items-center p-1.5 rounded bg-white/5 border border-white/10">
        <span class="truncate">${f.isFolder ? '📁' : '🎬'} ${escHtml(f.name)}</span>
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
          <div class="font-bold">⚡ Project Only (.mdes)</div>
          <div class="text-[11px] opacity-70">Compact editable file: timeline, keyframes, color grades, LUTs, curves, masks, tracking data & media references (zero secrets/tokens).</div>
        </button>
        <button type="button" class="ve-preset-card w-full text-left p-3" id="veModalPackCollect">
          <div class="font-bold">📦 Collect and Package (.mdes)</div>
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
      const fresh = timeline.createDefaultProject('MDY Edit Pro', '16:9');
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
      if (topInd) topInd.textContent = `💾 ${fmt}`;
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
    return `<button type="button" class="ve-kf-btn ${active}" data-kf-prop="${escHtml(prop)}" title="Toggle Keyframe (${escHtml(prop)})">♦</button>`;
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
        <div class="ve-group-title"><span>Motion & Transform</span></div>
        <div class="ve-control-row"><label>Position X (%)</label><input type="range" id="veCtrlPosX" min="-100" max="100" step="1" value="${tr.positionX || 0}" /><span class="w-8 text-right">${tr.positionX || 0}</span>${kfBtnHtml(clip, 'positionX', t)}</div>
        <div class="ve-control-row"><label>Position Y (%)</label><input type="range" id="veCtrlPosY" min="-100" max="100" step="1" value="${tr.positionY || 0}" /><span class="w-8 text-right">${tr.positionY || 0}</span>${kfBtnHtml(clip, 'positionY', t)}</div>
        <div class="ve-control-row"><label>Scale</label><input type="range" id="veCtrlScale" min="0.1" max="3" step="0.05" value="${tr.scale || 1}" /><span class="w-8 text-right">${(tr.scale || 1).toFixed(2)}</span>${kfBtnHtml(clip, 'scale', t)}</div>
        <div class="ve-control-row"><label>Rotation (°)</label><input type="range" id="veCtrlRot" min="-180" max="180" step="1" value="${tr.rotation || 0}" /><span class="w-8 text-right">${tr.rotation || 0}</span>${kfBtnHtml(clip, 'rotation', t)}</div>
        <div class="ve-control-row"><label>Opacity</label><input type="range" id="veCtrlOpacity" min="0" max="1" step="0.02" value="${tr.opacity ?? 1}" /><span class="w-8 text-right">${Math.round((tr.opacity ?? 1) * 100)}%</span>${kfBtnHtml(clip, 'opacity', t)}</div>
        <div class="flex gap-1.5 mt-1">
          <button type="button" class="ve-btn-sm flex-1 justify-center" id="veCtrlFlipH">Flip H</button>
          <button type="button" class="ve-btn-sm flex-1 justify-center" id="veCtrlFlipV">Flip V</button>
        </div>
      </div>

      <div class="ve-section-card">
        <div class="ve-group-title"><span>Crop (%) & Speed</span></div>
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
          <div class="ve-control-row"><label>Font Size</label><input type="range" id="veCtrlFontSize" min="14" max="110" step="2" value="${clip.textStyle?.fontSize || 36}" /><span>${clip.textStyle?.fontSize || 36}px</span></div>
          <div class="ve-control-row"><label>Color</label><input type="color" id="veCtrlTextColor" value="${escHtml(clip.textStyle?.color || '#ffffff')}" /></div>
        </div>
      ` : ''}

      <div class="ve-section-card">
        <div class="ve-group-title"><span>Keyframe Animation List (${allKfs.length})</span></div>
        ${allKfs.length === 0 ? `<div class="text-[10px] opacity-55">Click ♦ next to any property to add animated keyframes.</div>` : `
          <div class="space-y-1 max-h-40 overflow-y-auto">
            ${allKfs.map(item => `
              <div class="flex items-center justify-between gap-1 text-[10px] p-1 rounded bg-white/5">
                <button type="button" class="underline text-left truncate ve-kf-jump" data-t="${item.time}">${escHtml(item.property)} @ ${item.time.toFixed(2)}s</button>
                <select class="ve-select-sm ve-kf-ease" data-prop="${escHtml(item.property)}" data-t="${item.time}" style="font-size:9px;padding:1px 3px;">
                  ${['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold', 'bezier'].map(e => `<option value="${e}" ${item.easing === e ? 'selected' : ''}>${e}</option>`).join('')}
                </select>
                <button type="button" class="text-rose-300 px-1 ve-kf-del" data-prop="${escHtml(item.property)}" data-t="${item.time}">✕</button>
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
    body.querySelector('#veCtrlFontSize')?.addEventListener('input', (e) => { clip.textStyle.fontSize = Number(e.target.value); refresh(); });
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
            ${['waveform', 'parade', 'vectorscope'].map(m => `<button type="button" class="ve-btn-sm ve-scope-mode ${scopeMode === m ? 'active' : ''}" data-mode="${m}" style="padding:2px 6px;font-size:9px;">${m.toUpperCase()}</button>`).join('')}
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
        <div class="ve-group-title"><span>Basic Lumetri</span>${kfBtnHtml(clip, 'effectIntensity', t)}</div>
        ${[
          ['intensity', 'Effect Intensity %', 0, 100, 1],
          ['exposure', 'Exposure (EV)', -2.5, 2.5, 0.05],
          ['contrast', 'Contrast', -100, 100, 1],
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
          <div class="ve-control-row"><label>${lbl}</label><input type="range" class="ve-col-slider" data-key="${k}" min="${mn}" max="${mx}" step="${st}" value="${col[k] ?? 0}" /><span class="w-9 text-right">${col[k] ?? 0}</span></div>
        `).join('')}
      </div>

      <!-- Lift / Gamma / Gain Wheels -->
      <div class="ve-section-card">
        <div class="ve-group-title"><span>Color Wheels (Lift / Gamma / Gain)</span></div>
        ${['lift', 'gamma', 'gain'].map(wheel => `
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
            ${['master', 'r', 'g', 'b'].map(ch => `<button type="button" class="ve-btn-sm ve-curve-ch ${activeCurveChannel === ch ? 'active' : ''}" data-ch="${ch}" style="padding:1px 6px;font-size:9px;">${ch.toUpperCase()}</button>`).join('')}
            <button type="button" class="ve-btn-sm" id="veCurveResetBtn" style="padding:1px 6px;font-size:9px;">Reset</button>
          </div>
        </div>
        <canvas id="veCurveCanvas" class="ve-curve-canvas" width="260" height="140"></canvas>
      </div>

      <!-- HSL Secondary & LUTs -->
      <div class="ve-section-card space-y-1.5">
        <div class="ve-group-title"><span>HSL Secondary & .cube LUT</span></div>
        <label class="flex items-center gap-2 text-[11px]"><input type="checkbox" id="veHslEnable" ${col.hslSecondary?.enabled ? 'checked' : ''} /> Enable HSL Secondary</label>
        <label class="flex items-center gap-2 text-[11px]"><input type="checkbox" id="veHslMaskPreview" ${col.hslSecondary?.showMask ? 'checked' : ''} /> Show Color/Gray Isolation Mask</label>
        <div class="ve-control-row"><label>Hue Center</label><input type="range" id="veHslHueC" min="0" max="360" value="${col.hslSecondary?.hueCenter ?? 30}" /><span>${col.hslSecondary?.hueCenter ?? 30}°</span></div>
        <div class="ve-control-row"><label>Hue Shift</label><input type="range" id="veHslHueS" min="-180" max="180" value="${col.hslSecondary?.hueShift ?? 0}" /><span>${col.hslSecondary?.hueShift ?? 0}°</span></div>
        <div class="ve-control-row"><label>Sat Shift</label><input type="range" id="veHslSatS" min="-100" max="100" value="${col.hslSecondary?.satShift ?? 0}" /><span>${col.hslSecondary?.satShift ?? 0}</span></div>
        <div class="ve-control-row"><label>.cube LUT</label>
          <select id="veColorLutSelect" class="ve-select-sm flex-1">
            <option value="">None</option>
            ${luts.map(l => `<option value="${escHtml(l.id)}" ${col.lutId === l.id ? 'selected' : ''}>${escHtml(l.name)}</option>`).join('')}
          </select>
        </div>
        <div class="ve-control-row"><label>LUT Mix %</label><input type="range" id="veColorLutMix" min="0" max="100" value="${col.lutIntensity ?? 100}" /><span>${col.lutIntensity ?? 100}%</span></div>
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
        <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnUploadColorMatchRef">📷 Load Local Reference Photo</button>
        <div id="veColorMatchResultBox" class="space-y-1.5 text-[10px]">
          ${refMatchState.refStats ? `
            <div><b>${escHtml(refMatchState.refName)}</b> • ${escHtml(refMatchState.refStats.tonalProfile)}</div>
            <div class="ve-swatch-row">${(refMatchState.refStats.palette || []).map(sw => `<div class="ve-swatch-chip" style="background:${sw.hex}" title="${sw.hex}"></div>`).join('')}</div>
            <div class="ve-control-row"><label>Match %</label><input type="range" id="veMatchIntensity" min="0" max="140" value="${refMatchState.intensity}" /><span>${refMatchState.intensity}%</span></div>
            <button type="button" class="action-btn action-btn-primary w-full py-1 text-[11px]" id="veBtnApplyColorMatch">Apply Generated Match Grade</button>
          ` : `<div class="opacity-55">Analyzes tonal distribution, white balance, and dominant palette locally without uploading.</div>`}
        </div>
      </div>
    `;

    const applyAndRedraw = () => {
      playback.renderCurrentFrame();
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
      ctx.fillStyle = '#0d060a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.moveTo(0, h); ctx.lineTo(w, 0);
      ctx.stroke();

      const lut = cg.buildCurveLut(pts);
      const colors = { master: '#ffffff', r: '#fb7185', g: '#4ade80', b: '#38bdf8' };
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
          <button type="button" class="ve-btn-sm justify-center ve-add-mask" data-shape="rectangle">▭ Rectangle</button>
          <button type="button" class="ve-btn-sm justify-center ve-add-mask" data-shape="ellipse">◯ Ellipse</button>
          <button type="button" class="ve-btn-sm justify-center ve-add-mask" data-shape="polygon">⬠ Polygon</button>
          <button type="button" class="ve-btn-sm justify-center ve-add-mask" data-shape="bezier">✒ Bezier Pen</button>
        </div>
        <button type="button" class="ve-btn-sm w-full justify-center ${activeTool === 'mask' ? 'active' : ''}" id="veBtnToggleMaskPenMode">✒ Toggle Interactive Monitor Editing</button>
      </div>

      ${activeMask ? `
        <div class="ve-section-card space-y-1.5">
          <div class="ve-group-title"><span>Mask: ${escHtml(activeMask.name)}</span><button type="button" class="text-rose-300 text-[10px]" id="veBtnDelMask">Delete</button></div>
          <select id="veMaskSelector" class="ve-select-sm w-full mb-1">
            ${clip.masks.map(m => `<option value="${escHtml(m.id)}" ${m.id === activeMask.id ? 'selected' : ''}>${escHtml(m.name)} (${escHtml(m.shape)})</option>`).join('')}
          </select>
          <label class="flex items-center gap-2 text-[11px]"><input type="checkbox" id="veMaskInvert" ${activeMask.inverted ? 'checked' : ''} /> Inverted Mask</label>
          <div class="ve-control-row"><label>Feather (px)</label><input type="range" id="veMaskFeather" min="0" max="100" value="${activeMask.feather || 0}" /><span>${activeMask.feather || 0}</span>${kfBtnHtml(clip, 'maskFeather', t)}</div>
          <div class="ve-control-row"><label>Opacity</label><input type="range" id="veMaskOpacity" min="0" max="1" step="0.02" value="${activeMask.opacity ?? 1}" /><span>${Math.round((activeMask.opacity ?? 1) * 100)}%</span>${kfBtnHtml(clip, 'maskOpacity', t)}</div>
          <div class="ve-control-row"><label>Expansion</label><input type="range" id="veMaskExpand" min="-100" max="100" value="${activeMask.expansion || 0}" /><span>${activeMask.expansion || 0}</span></div>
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
          <button type="button" class="ve-btn-sm flex-1 justify-center" id="veBtnTrackBwd">◀ Backward</button>
          <button type="button" class="action-btn action-btn-primary flex-1 py-1 text-xs" id="veBtnTrackFwd">Forward ▶</button>
        </div>
        <div id="veTrackProgBox" class="hidden text-[10px]">
          <div class="flex justify-between"><span id="veTrackStage">Tracking...</span><button type="button" id="veTrackCancelBtn" class="text-rose-300">Cancel</button></div>
          <div class="ve-progress-track"><div class="ve-progress-fill" id="veTrackProgBar"></div></div>
        </div>
      </div>

      <div class="ve-section-card space-y-1.5">
        <div class="ve-group-title"><span>Track Data & Attachments</span></div>
        ${trk ? `
          <div class="text-[11px]">Tracked Points: <b>${trk.points.length}</b> • Confidence: <b>${avgConf}%</b></div>
          <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnTrackManualFix">📍 Manual Correction at Playhead</button>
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
        <button type="button" class="action-btn action-btn-primary w-full py-1.5 text-xs" id="veBtnAnalyzeStab">⚙ Analyze Footage</button>
        <div id="veStabProgBox" class="hidden text-[10px]">
          <div class="flex justify-between"><span id="veStabStage">Analyzing...</span><button type="button" id="veStabCancelBtn" class="text-rose-300">Cancel</button></div>
          <div class="ve-progress-track"><div class="ve-progress-fill" id="veStabProgBar"></div></div>
        </div>
        ${stab.analyzed ? `
          <div class="p-2 rounded ${stab.effective ? 'bg-emerald-500/15 text-emerald-200' : 'bg-amber-500/15 text-amber-200'} text-[10px]">
            <b>${stab.effective ? 'Ready' : 'Limited Confidence'}:</b> ${escHtml(stab.reason)}<br/>
            RMS Shake: ${stab.rmsShakePercent}% • Confidence: ${Math.round((stab.avgConfidence || 0) * 100)}%
          </div>
          <label class="flex items-center gap-2 text-[11px]"><input type="checkbox" id="veStabEnable" ${stab.enabled ? 'checked' : ''} /> Enable Stabilization</label>
          <div class="ve-control-row"><label>Strength %</label><input type="range" id="veStabStrength" min="0" max="100" value="${stab.strength ?? 75}" /><span>${stab.strength ?? 75}%</span></div>
          <div class="ve-control-row"><label>Crop Scale %</label><input type="range" id="veStabCrop" min="0" max="35" value="${stab.cropAmount ?? 6}" /><span>${stab.cropAmount ?? 6}%</span></div>
          <button type="button" class="ve-btn-sm w-full justify-center" id="veBtnStabReset">Reset Stabilization</button>
        ` : `<div class="text-[10px] opacity-60">Runs multi-grid block matching & trajectory smoothing locally.</div>`}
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
        <div class="ve-group-title"><span>Audio Level & Panning</span>${kfBtnHtml(clip, 'volume', t)}</div>
        <div class="ve-control-row"><label>Volume</label><input type="range" id="veAudVol" min="0" max="2" step="0.05" value="${clip.volume ?? 1}" /><span>${Math.round((clip.volume ?? 1) * 100)}%</span></div>
        <div class="ve-control-row"><label>Pan (L / R)</label><input type="range" id="veAudPan" min="-1" max="1" step="0.05" value="${clip.pan || 0}" /><span>${Math.round((clip.pan || 0) * 100)}</span></div>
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
  // MULTI-TRACK TIMELINE UI, DRAG ACROSS TRACKS, GROUP/LINK, KEYFRAME DIAMONDS
  // ========================================================================
  function setupTimeline() {
    document.getElementById('veToolSelectBtn')?.addEventListener('click', () => setActiveTool('select'));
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

    const ruler = document.getElementById('veTimelineRuler');
    const ph = document.getElementById('vePlayhead');
    if (ruler) ruler.addEventListener('pointerdown', (e) => { isDraggingPlayhead = true; seekToRulerPosition(e); });
    if (ph) ph.addEventListener('pointerdown', (e) => { e.stopPropagation(); isDraggingPlayhead = true; });
    window.addEventListener('pointermove', (e) => { if (isDraggingPlayhead) seekToRulerPosition(e); });
    window.addEventListener('pointerup', () => { isDraggingPlayhead = false; });
  }

  function seekToRulerPosition(e) {
    const scrollable = document.getElementById('veTracksScrollable');
    const project = timeline.getProject();
    if (!scrollable || !project) return;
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

    project.tracks.forEach((track) => {
      const thHeight = track.height || 48;
      const header = document.createElement('div');
      header.className = 've-track-header';
      header.style.height = `${thHeight}px`;
      header.innerHTML = `
        <span class="ve-track-name" title="Double-click to rename">${escHtml(track.name)}</span>
        <div class="ve-track-controls">
          <button type="button" class="ve-track-icon-btn btn-h" title="Toggle Track Height">↕</button>
          ${track.type !== 'audio' ? `<button type="button" class="ve-track-icon-btn btn-v ${!track.visible ? 'active' : ''}" title="Visibility">👁</button>` : ''}
          <button type="button" class="ve-track-icon-btn btn-m ${track.muted ? 'active' : ''}" title="Mute">🔇</button>
          <button type="button" class="ve-track-icon-btn solo btn-s ${track.solo ? 'active' : ''}" title="Solo">S</button>
          <button type="button" class="ve-track-icon-btn btn-l ${track.locked ? 'active' : ''}" title="Lock">🔒</button>
          <button type="button" class="ve-track-icon-btn btn-rm" title="Remove Track">✕</button>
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
      lane.className = 've-track-lane';
      lane.dataset.trackId = track.id;
      lane.style.height = `${thHeight}px`;

      lane.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; lane.classList.add('ve-lane-drag-over'); });
      lane.addEventListener('dragleave', () => lane.classList.remove('ve-lane-drag-over'));
      lane.addEventListener('drop', (e) => {
        e.preventDefault();
        lane.classList.remove('ve-lane-drag-over');
        try {
          const raw = e.dataTransfer.getData('application/json') || e.dataTransfer.getData('text/plain');
          const data = JSON.parse(raw || '{}');
          if (!data.mediaId) return;
          const scrollable = document.getElementById('veTracksScrollable');
          const rect = scrollable.getBoundingClientRect();
          const dropTime = Math.max(0, (e.clientX - rect.left + scrollable.scrollLeft) / pxPerSec);
          timeline.addClipToTrack(track.id, {
            mediaId: data.mediaId,
            name: data.name,
            type: data.type || (track.type === 'audio' ? 'audio' : 'video'),
            start: dropTime,
            duration: Math.min(data.duration || 5, 30),
            inPoint: 0,
            outPoint: Math.min(data.duration || 5, 30),
          });
        } catch (_) {}
      });

      track.clips.forEach((clip) => {
        const leftPx = clip.start * pxPerSec;
        const widthPx = Math.max(14, clip.duration * pxPerSec);
        const clipEl = document.createElement('div');
        clipEl.className = `ve-clip clip-${clip.type} ${selectedIds.has(clip.id) ? 'selected' : ''}`;
        clipEl.style.left = `${leftPx}px`;
        clipEl.style.width = `${widthPx}px`;

        const badgeStr = `${clip.groupId ? '🔗' : ''}${clip.linkedClipId ? '⛓' : ''}`;
        clipEl.innerHTML = `
          <div class="ve-clip-trim-left"></div>
          <span class="truncate z-10 pointer-events-none">${badgeStr ? badgeStr + ' ' : ''}${escHtml(clip.name)}</span>
          <span class="text-[9px] opacity-60 z-10 pointer-events-none">${clip.duration.toFixed(1)}s</span>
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
    importMediaFile,
    getTimeline: () => timeline,
    getPlayback: () => playback,
    getStorage: () => storage,
  };
})();
