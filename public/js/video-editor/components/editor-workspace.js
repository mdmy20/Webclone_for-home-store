'use strict';

/**
 * MDY Video Editor Pro — Complete Editor Workspace Orchestrator
 * Integrates CapCut / DaVinci Resolve style NLE interface with multi-track timeline, inspector, and client-side rendering
 */
window.MDY_VIDEO_EDITOR_PRO = (function () {
  const tc = window.MDY_TIMECODE;
  const storage = window.MDY_PROJECT_STORAGE;
  const audio = window.MDY_AUDIO_ENGINE;
  const kf = window.MDY_KEYFRAME_ENGINE;
  const compositor = window.MDY_RENDER_COMPOSITOR;
  const playback = window.MDY_PLAYBACK_ENGINE;
  const timeline = window.MDY_TIMELINE_ENGINE;
  const exporter = window.MDY_EXPORT_ENGINE;

  let timelineZoom = 1.0; // pixels per second multiplier
  let isDraggingPlayhead = false;
  let isDraggingClip = false;
  let dragClipData = null;
  let autosaveTimer = null;
  let isSnappingEnabled = true;
  let isInitialized = false;

  async function init() {
    const root = document.getElementById('tool_video_editor');
    if (!root) return;
    if (isInitialized) {
      try { playback.renderCurrentFrame(); } catch (_) {}
      return;
    }
    isInitialized = true;

    // 1. Build the complete UI layout inside #tool_video_editor
    buildWorkspaceHtml(root);

    // 2. Load latest project or create default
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

    // 3. Initialize Engines
    timeline.setProject(project);
    const canvas = document.getElementById('vePreviewCanvas');
    playback.init(canvas, project);

    // 4. Restore media elements from project media library
    await restoreProjectMediaElements(project);

    // 5. Setup UI Event Listeners
    setupToolbar();
    setupSidebarTabs();
    setupMediaLibrary();
    setupAudioLibrary();
    setupTextLibrary();
    setupTransitionsLibrary();
    setupFiltersLibrary();
    setupStorageTab();
    setupPreviewTransport();
    setupInspector();
    setupTimeline();
    setupExportModal();
    updateStorageIndicator();

    // 6. Timeline and Playback synchronization
    timeline.on('change', onProjectChanged);
    timeline.on('select', onClipSelected);
    playback.on('timeupdate', onPlaybackTimeUpdate);

    renderTimelineUI();
    updateInspectorUI(null);
  }

  async function restoreProjectMediaElements(project) {
    if (!project.mediaLibrary) return;
    for (const item of project.mediaLibrary) {
      let blob = null;
      try {
        blob = await storage.getMediaBlob(item.id);
      } catch (_) {}

      if (blob) {
        const url = URL.createObjectURL(blob);
        item.url = url;
        createAndRegisterMediaElement(item.id, item.type, url);
      } else if (item.url) {
        createAndRegisterMediaElement(item.id, item.type, item.url);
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
    const selected = timeline.getSelectedClip();
    updateInspectorUI(selected);
    scheduleAutosave();
  }

  function onClipSelected(clip) {
    renderTimelineUI();
    updateInspectorUI(clip);
  }

  function onPlaybackTimeUpdate(currentTime) {
    updatePlayheadUI(currentTime);
  }

  function scheduleAutosave() {
    if (autosaveTimer) clearTimeout(autosaveTimer);
    const saveIndicator = document.getElementById('veAutosaveIndicator');
    if (saveIndicator) saveIndicator.textContent = '● Saving...';

    autosaveTimer = setTimeout(async () => {
      const p = timeline.getProject();
      if (p) {
        await storage.saveProject(p);
        if (saveIndicator) saveIndicator.textContent = '✓ Saved locally';
      }
    }, 1500);
  }

  /**
   * ========================================================================
   * DOM BUILDER: Injects the complete CapCut/DaVinci Professional NLE Layout
   * ========================================================================
   */
  function buildWorkspaceHtml(container) {
    container.innerHTML = `
      <div class="ve-workspace">
        <!-- 1. Top Toolbar -->
        <header class="ve-toolbar">
          <div class="ve-brand-section">
            <button type="button" class="studio-back-btn" onclick="window.MDY_STUDIO.closeTool('video')">← Exit Editor</button>
            <span class="ve-badge">MDY VIDEO PRO</span>
            <input type="text" id="veProjectNameInput" class="ve-project-name" value="MDY Project" title="Click to rename project" />
            <span id="veAutosaveIndicator" class="text-xs text-white/40 ml-2">✓ Saved</span>
            <span id="veStorageIndicator" class="text-xs text-white/40 ml-2" title="Local browser storage">💾 0 MB</span>
          </div>

          <div class="ve-center-actions">
            <button type="button" class="ve-btn-icon" id="veBtnUndo" title="Undo (Ctrl+Z)">↶</button>
            <button type="button" class="ve-btn-icon" id="veBtnRedo" title="Redo (Ctrl+Y)">↷</button>
            
            <label class="text-xs text-white/50 ml-2">Aspect:</label>
            <select id="veAspectRatioSelect" class="ve-select-sm">
              <option value="16:9" selected>16:9 (Widescreen)</option>
              <option value="9:16">9:16 (TikTok/Reels)</option>
              <option value="1:1">1:1 (Square)</option>
              <option value="4:5">4:5 (Portrait)</option>
              <option value="21:9">21:9 (Cinematic)</option>
            </select>

            <label class="text-xs text-white/50 ml-2">FPS:</label>
            <select id="veFpsSelect" class="ve-select-sm">
              <option value="24">24 fps</option>
              <option value="30" selected>30 fps</option>
              <option value="60">60 fps</option>
            </select>
          </div>

          <div class="flex items-center gap-2">
            <button type="button" class="ve-btn-export" id="veBtnOpenExport">
              <svg width="15" height="15" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"></path></svg>
              <span>Export Video</span>
            </button>
          </div>
        </header>

        <!-- 2. Main Editing Layout (Sidebar, Canvas, Inspector) -->
        <div class="ve-main-area">
          <!-- Left Sidebar -->
          <aside class="ve-sidebar">
            <nav class="ve-sidebar-tabs">
              <button type="button" class="ve-tab-btn active" data-tab="media">
                <span>📁</span><span>Media</span>
              </button>
              <button type="button" class="ve-tab-btn" data-tab="audio">
                <span>🎵</span><span>Audio</span>
              </button>
              <button type="button" class="ve-tab-btn" data-tab="text">
                <span>💬</span><span>Text</span>
              </button>
              <button type="button" class="ve-tab-btn" data-tab="transitions">
                <span>⚡</span><span>Transition</span>
              </button>
              <button type="button" class="ve-tab-btn" data-tab="filters">
                <span>🎨</span><span>Filters</span>
              </button>
              <button type="button" class="ve-tab-btn" data-tab="storage">
                <span>⚙️</span><span>Storage</span>
              </button>
            </nav>

            <div class="ve-sidebar-content">
              <!-- Media Tab -->
              <div id="veTabPane_media" class="ve-tab-pane">
                <button type="button" class="action-btn action-btn-primary w-full mb-2 flex items-center justify-center gap-2 py-2.5 text-xs font-bold" id="veBtnImportMedia">
                  <svg width="15" height="15" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"></path></svg>
                  <span>Import Media Files</span>
                </button>
                <div class="ve-upload-zone" id="veMediaDropZone">
                  <div class="text-2xl mb-1">📤</div>
                  <div class="font-bold text-xs text-white">Drag & Drop Media</div>
                  <div class="text-[10px] text-white/50">MP4, MOV, WebM, MP3, WAV, AAC, M4A, JPG, PNG, WebP</div>
                </div>
                <input type="file" id="veMediaFileInput" multiple accept="video/*,audio/*,image/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.mp3,.wav,.aac,.m4a,.ogg,.flac,.jpg,.jpeg,.png,.webp,.gif" class="hidden" />

                <!-- Import Progress Box -->
                <div id="veImportProgressBox" class="hidden my-2 p-2.5 rounded-xl bg-white/5 border border-white/10">
                  <div class="flex justify-between text-[11px] text-white/80 mb-1">
                    <span id="veImportProgressStatus" class="truncate">Importing...</span>
                    <span id="veImportProgressPct" class="font-bold">0%</span>
                  </div>
                  <div class="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div id="veImportProgressBar" class="h-full bg-gradient-to-r from-orange-500 to-pink-500 transition-all duration-150" style="width: 0%"></div>
                  </div>
                </div>

                <div class="ve-media-grid" id="veMediaLibraryGrid"></div>
              </div>

              <!-- Audio Tab -->
              <div id="veTabPane_audio" class="ve-tab-pane hidden">
                <button type="button" class="ve-timeline-btn w-full mb-3 justify-center" id="veBtnImportAudioDirect">+ Import Custom Audio</button>
                <div class="text-[11px] font-bold text-white/50 uppercase mb-2">Sound Effects & BGM</div>
                <div class="space-y-2" id="veAudioPresetsList"></div>
              </div>

              <!-- Text Tab -->
              <div id="veTabPane_text" class="ve-tab-pane hidden">
                <div class="space-y-2 mb-3">
                  <button type="button" class="ve-preset-card w-full text-left" id="veBtnAddHeadingText">+ Add Main Heading</button>
                  <button type="button" class="ve-preset-card w-full text-left" id="veBtnAddSubtitleText">+ Add Subtitle Caption</button>
                  <button type="button" class="ve-preset-card w-full text-left" id="veBtnAddBodyText">+ Add Body Text</button>
                </div>
                <div class="pt-2 border-t border-white/10">
                  <div class="text-[11px] font-bold text-white/50 uppercase mb-2">Import Subtitles</div>
                  <input type="file" id="veSubtitleFileInput" accept=".srt,.vtt" class="hidden" />
                  <button type="button" class="ve-timeline-btn w-full justify-center" onclick="document.getElementById('veSubtitleFileInput').click()">Import SRT / VTT</button>
                </div>
              </div>

              <!-- Transitions Tab -->
              <div id="veTabPane_transitions" class="ve-tab-pane hidden">
                <div class="text-[11px] text-white/60 mb-2">Select a clip on the timeline, then click a transition to apply:</div>
                <div class="ve-preset-grid" id="veTransitionsGrid"></div>
              </div>

              <!-- Filters Tab -->
              <div id="veTabPane_filters" class="ve-tab-pane hidden">
                <div class="text-[11px] text-white/60 mb-2">Select a video or image clip to apply color grade preset:</div>
                <div class="ve-preset-grid" id="veFiltersGrid"></div>
              </div>

              <!-- Storage Tab -->
              <div id="veTabPane_storage" class="ve-tab-pane hidden">
                <div class="text-xs font-bold text-white mb-1">Local-First Storage</div>
                <p class="text-[11px] text-white/60 mb-3">Your media stays strictly on this device. No uploads to servers or cloud APIs.</p>
                <div class="p-3 rounded-lg bg-white/5 border border-white/10 mb-3 space-y-1.5 text-xs">
                  <div class="flex justify-between text-white/80">
                    <span>Estimated Storage:</span>
                    <span id="veStorageUsageText" class="font-bold">Calculating...</span>
                  </div>
                  <div class="flex justify-between text-white/80">
                    <span>Project Assets:</span>
                    <span id="veStorageMediaCount" class="font-bold">0 files</span>
                  </div>
                </div>
                <div class="space-y-2">
                  <button type="button" class="action-btn action-btn-secondary w-full text-xs justify-center" id="veBtnExportProjectJson">💾 Backup Project (.mdyproj)</button>
                  <button type="button" class="action-btn action-btn-secondary w-full text-xs justify-center text-rose-300 border-rose-500/30" id="veBtnClearStorageMedia">🗑 Clear Cached Media</button>
                  <button type="button" class="action-btn action-btn-secondary w-full text-xs justify-center text-rose-300 border-rose-500/30" id="veBtnResetProject">🔄 Reset / New Project</button>
                </div>
              </div>
            </div>
          </aside>

          <!-- Center Preview Canvas Area -->
          <main class="ve-preview-area">
            <div class="ve-canvas-wrapper" id="veCanvasWrapper">
              <canvas id="vePreviewCanvas" class="ve-preview-canvas" width="1280" height="720"></canvas>
            </div>

            <div class="ve-transport-bar">
              <div class="ve-timecode-display" id="veTimecodeDisplay">00:00:00:00 / 00:00:10:00</div>

              <div class="ve-transport-controls">
                <button type="button" class="ve-btn-icon" id="veBtnStepBack" title="Step Back 1 Frame">⏮</button>
                <button type="button" class="ve-btn-play" id="veBtnPlayPause" title="Play / Pause (Space)">▶</button>
                <button type="button" class="ve-btn-icon" id="veBtnStepForward" title="Step Forward 1 Frame">⏭</button>
              </div>

              <div class="flex items-center gap-2">
                <button type="button" class="ve-btn-icon" id="veBtnFullscreen" title="Toggle Fullscreen">⛶</button>
              </div>
            </div>
          </main>

          <!-- Right Inspector Panel -->
          <aside class="ve-inspector" id="veInspectorPanel">
            <div class="ve-inspector-header">
              <span>Properties</span>
              <span id="veInspectorClipType" class="text-[10px] text-white/40">NO SELECTION</span>
            </div>

            <div class="ve-inspector-body" id="veInspectorBody">
              <div class="text-center text-xs text-white/40 py-8">Select a clip on the timeline to edit its transform, colors, speed, or keyframes.</div>
            </div>
          </aside>
        </div>

        <!-- 3. Bottom Timeline Panel -->
        <footer class="ve-timeline-panel">
          <div class="ve-timeline-toolbar">
            <div class="ve-timeline-tools-left">
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineSplit" title="Split Clip at Playhead (S)">
                <span>✂️</span><span>Split</span>
              </button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineDuplicate" title="Duplicate Clip (Ctrl+D)">
                <span>📋</span><span>Duplicate</span>
              </button>
              <button type="button" class="ve-timeline-btn text-rose-400" id="veBtnTimelineDelete" title="Delete Clip (Del)">
                <span>🗑️</span><span>Delete</span>
              </button>
              <button type="button" class="ve-timeline-btn" id="veBtnTimelineRippleDelete" title="Ripple Delete (Shift+Del)">
                <span>⚡</span><span>Ripple Del</span>
              </button>
              <button type="button" class="ve-timeline-btn" id="veBtnToggleSnap" title="Toggle Magnetic Snapping">
                <span id="veSnapIcon">🧲</span><span id="veSnapText">Snap: ON</span>
              </button>
            </div>

            <div class="ve-timeline-zoom">
              <span>Zoom</span>
              <input type="range" id="veZoomSlider" min="0.3" max="3.0" step="0.1" value="1.0" />
            </div>
          </div>

          <div class="ve-timeline-body">
            <!-- Left Track Headers -->
            <div class="ve-track-headers" id="veTrackHeadersList"></div>

            <!-- Scrollable Timeline Track Lanes & Ruler -->
            <div class="ve-tracks-scrollable" id="veTracksScrollable">
              <div class="ve-timeline-ruler" id="veTimelineRuler"></div>
              
              <!-- Red Playhead Line -->
              <div class="ve-playhead" id="vePlayhead">
                <div class="ve-playhead-head" id="vePlayheadHead"></div>
              </div>

              <!-- Lanes Container -->
              <div id="veTrackLanesContainer" class="relative"></div>
            </div>
          </div>
        </footer>
      </div>

      <!-- Export Modal Dialog -->
      <div id="veExportModal" class="ve-modal-backdrop hidden">
        <div class="ve-modal-card">
          <h3 class="text-lg font-bold text-white mb-2">Export Project Video</h3>
          <p class="text-xs text-white/60 mb-4">Pure client-side rendering in your browser. No files uploaded to any server.</p>

          <div class="space-y-3 mb-6">
            <div>
              <label class="text-xs text-white/50 block mb-1">Resolution</label>
              <select id="veExportResolution" class="setting-select w-full">
                <option value="1080p" selected>1080p Full HD (1920x1080)</option>
                <option value="720p">720p HD (1280x720)</option>
                <option value="480p">480p SD (854x480)</option>
                <option value="1440p">1440p 2K (2560x1440)</option>
                <option value="2160p">2160p 4K (3840x2160)</option>
              </select>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="text-xs text-white/50 block mb-1">Format</label>
                <select id="veExportFormat" class="setting-select w-full">
                  <option value="mp4" selected>MP4 (H.264 / AAC)</option>
                  <option value="webm">WebM (VP9 / Opus)</option>
                </select>
              </div>
              <div>
                <label class="text-xs text-white/50 block mb-1">Quality</label>
                <select id="veExportQuality" class="setting-select w-full">
                  <option value="high" selected>High (Clear)</option>
                  <option value="medium">Medium (Balanced)</option>
                  <option value="low">Low (Fast)</option>
                </select>
              </div>
            </div>
          </div>

          <!-- Progress Box (hidden until exporting) -->
          <div id="veExportProgressBox" class="hidden mb-6">
            <div class="flex justify-between text-xs text-white mb-1">
              <span id="veExportStageLabel">Rendering frames...</span>
              <span id="veExportPercentLabel" class="font-bold">0%</span>
            </div>
            <div class="ve-progress-track">
              <div class="ve-progress-fill" id="veExportProgressBar" style="width: 0%"></div>
            </div>
            <div class="text-[11px] text-white/40" id="veExportEtaLabel">Estimated remaining: calculating...</div>
          </div>

          <div class="flex gap-2">
            <button type="button" class="action-btn action-btn-secondary flex-1" id="veBtnCloseExport">Cancel</button>
            <button type="button" class="action-btn action-btn-primary flex-1" id="veBtnStartExport">Start Export</button>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * ========================================================================
   * TOOLBAR CONTROLS
   * ========================================================================
   */
  function setupToolbar() {
    const nameInput = document.getElementById('veProjectNameInput');
    const undoBtn = document.getElementById('veBtnUndo');
    const redoBtn = document.getElementById('veBtnRedo');
    const aspectSelect = document.getElementById('veAspectRatioSelect');
    const fpsSelect = document.getElementById('veFpsSelect');

    const project = timeline.getProject();
    if (project) {
      if (nameInput) nameInput.value = project.name || 'Untitled Project';
      if (aspectSelect) aspectSelect.value = project.aspectRatio || '16:9';
      if (fpsSelect) fpsSelect.value = String(project.fps || 30);
    }

    if (nameInput) {
      nameInput.addEventListener('change', () => {
        const p = timeline.getProject();
        if (p) {
          p.name = nameInput.value.trim() || 'Untitled Project';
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
        }
      });
    }

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      // Ignore if typing inside an input or textarea
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        playback.togglePlay();
      } else if (e.code === 'KeyS') {
        e.preventDefault();
        splitSelectedClipAtPlayhead();
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        e.preventDefault();
        if (e.shiftKey) {
          rippleDeleteSelectedClip();
        } else {
          deleteSelectedClip();
        }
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
      }
    });
  }

  function updateCanvasDimensions(aspectRatio) {
    const canvas = document.getElementById('vePreviewCanvas');
    if (!canvas) return;

    if (aspectRatio === '9:16') {
      canvas.width = 720;
      canvas.height = 1280;
    } else if (aspectRatio === '1:1') {
      canvas.width = 1080;
      canvas.height = 1080;
    } else if (aspectRatio === '4:5') {
      canvas.width = 864;
      canvas.height = 1080;
    } else if (aspectRatio === '21:9') {
      canvas.width = 1920;
      canvas.height = 822;
    } else {
      // 16:9
      canvas.width = 1280;
      canvas.height = 720;
    }
  }

  /**
   * ========================================================================
   * SIDEBAR TABS & MEDIA LIBRARIES
   * ========================================================================
   */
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
      });
    });
  }

  function detectMediaType(file) {
    if (!file) return null;
    const name = (file.name || '').toLowerCase();
    const type = (file.type || '').toLowerCase();

    if (type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|avi|3gp|flv)$/i.test(name)) {
      return 'video';
    }
    if (type.startsWith('audio/') || /\.(mp3|wav|aac|m4a|ogg|flac|m4r|wma)$/i.test(name)) {
      return 'audio';
    }
    if (type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|svg|bmp|avif)$/i.test(name)) {
      return 'image';
    }
    return null;
  }

  function formatFileSize(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / Math.pow(1024, idx)).toFixed(1)} ${units[idx]}`;
  }

  function generateFallbackThumbnail(type, name) {
    const isVid = type === 'video';
    const isAud = type === 'audio';
    const color = isVid ? '#ff7248' : isAud ? '#06b6d4' : '#ff6b9d';
    const icon = isVid ? '🎬' : isAud ? '🎵' : '🖼️';
    const label = (name || type).slice(0, 18);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" viewBox="0 0 160 90">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#2d0d1a" />
          <stop offset="100%" stop-color="#140b10" />
        </linearGradient>
      </defs>
      <rect width="160" height="90" fill="url(#g)" />
      <circle cx="80" cy="38" r="20" fill="${color}" opacity="0.25" />
      <text x="80" y="44" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#ffffff">${icon}</text>
      <text x="80" y="72" font-family="sans-serif" font-size="9" text-anchor="middle" fill="rgba(255,255,255,0.7)">${label}</text>
    </svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function setupMediaLibrary() {
    const dropZone = document.getElementById('veMediaDropZone');
    const fileInput = document.getElementById('veMediaFileInput');
    const importBtn = document.getElementById('veBtnImportMedia');

    if (fileInput) {
      if (importBtn) {
        importBtn.addEventListener('click', () => fileInput.click());
      }
      if (dropZone) {
        dropZone.addEventListener('click', (e) => {
          if (e.target !== fileInput) fileInput.click();
        });
        dropZone.addEventListener('dragover', (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          dropZone.classList.add('ve-drop-over');
        });
        dropZone.addEventListener('dragleave', () => dropZone.classList.remove('ve-drop-over'));
        dropZone.addEventListener('drop', (e) => {
          e.preventDefault();
          dropZone.classList.remove('ve-drop-over');
          if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleIncomingFiles(e.dataTransfer.files);
          }
        });
      }

      fileInput.addEventListener('click', (e) => e.stopPropagation());
      fileInput.addEventListener('change', () => {
        if (fileInput.files && fileInput.files.length > 0) {
          const files = Array.from(fileInput.files);
          fileInput.value = ''; // Reset so the same file can be selected again
          handleIncomingFiles(files);
        }
      });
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
      await new Promise(r => setTimeout(r, 25));
    }

    if (progressBar) progressBar.style.width = '100%';
    if (progressPct) progressPct.textContent = '100%';
    if (progressStatus) progressStatus.textContent = `Imported ${successCount} of ${files.length} files`;

    setTimeout(() => {
      if (progressBox) progressBox.classList.add('hidden');
    }, 1200);

    updateStorageIndicator();
  }

  async function importMediaFile(file) {
    const mediaType = detectMediaType(file);
    if (!mediaType) {
      if (window.MDY_STUDIO && typeof window.MDY_STUDIO.showToast === 'function') {
        window.MDY_STUDIO.showToast(`Format file tidak didukung: ${file.name}`, 'error');
      }
      return null;
    }

    const mediaId = tc.generateId('med');
    const url = URL.createObjectURL(file);

    // Save Blob in IndexedDB (local-first storage)
    try {
      await storage.saveMediaBlob(mediaId, file);
    } catch (err) {
      console.warn('Storage saveMediaBlob notice:', err);
    }

    let duration = 5;
    let width = 0;
    let height = 0;
    let thumbUrl = '';

    if (mediaType === 'video') {
      const v = document.createElement('video');
      v.src = url;
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';

      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (!done) {
            done = true;
            clearTimeout(safetyTimer);
            resolve();
          }
        };
        const safetyTimer = setTimeout(finish, 3200);

        v.onloadedmetadata = () => {
          duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 5;
          width = v.videoWidth || 1280;
          height = v.videoHeight || 720;
          try {
            v.currentTime = Math.min(0.5, Math.max(0.05, duration / 4));
          } catch (_) {
            finish();
          }
        };

        v.onseeked = () => {
          try {
            const c = document.createElement('canvas');
            c.width = 160;
            c.height = 90;
            const ctx = c.getContext('2d');
            ctx.drawImage(v, 0, 0, 160, 90);
            thumbUrl = c.toDataURL('image/jpeg', 0.65);
          } catch (_) {}
          finish();
        };

        v.onerror = finish;
      });

      if (!thumbUrl) {
        thumbUrl = generateFallbackThumbnail('video', file.name);
      }
      playback.registerMediaElement(mediaId, v);
    } else if (mediaType === 'image') {
      const img = new Image();
      img.src = url;
      await new Promise((resolve) => {
        img.onload = () => {
          width = img.naturalWidth || 800;
          height = img.naturalHeight || 600;
          duration = 5;
          thumbUrl = url;
          resolve();
        };
        img.onerror = () => {
          thumbUrl = generateFallbackThumbnail('image', file.name);
          resolve();
        };
        setTimeout(resolve, 1500);
      });
      playback.registerMediaElement(mediaId, img);
    } else if (mediaType === 'audio') {
      try {
        const buf = await file.arrayBuffer();
        const decoded = await audio.decodeAudioData(mediaId, buf);
        if (decoded) {
          duration = decoded.duration || 10;
        }
      } catch (_) {
        duration = 10;
      }
      thumbUrl = generateFallbackThumbnail('audio', file.name);
    }

    const item = {
      id: mediaId,
      name: file.name,
      type: mediaType,
      duration: Math.max(0.5, duration),
      width,
      height,
      size: file.size,
      url,
      thumbUrl,
    };

    const project = timeline.getProject();
    if (project) {
      if (!Array.isArray(project.mediaLibrary)) project.mediaLibrary = [];
      project.mediaLibrary.push(item);
      renderMediaLibraryGrid();
      scheduleAutosave();

      // Auto-add first imported video to main timeline track V1 if empty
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

    if (window.MDY_STUDIO && typeof window.MDY_STUDIO.showToast === 'function') {
      window.MDY_STUDIO.showToast(`Imported ${file.name}`, 'success');
    }
    return item;
  }

  function removeMediaAsset(mediaId) {
    const project = timeline.getProject();
    if (!project || !project.mediaLibrary) return;

    const idx = project.mediaLibrary.findIndex(m => m.id === mediaId);
    if (idx === -1) return;

    const item = project.mediaLibrary[idx];
    if (item && item.url && item.url.startsWith('blob:')) {
      try { URL.revokeObjectURL(item.url); } catch (_) {}
    }

    project.mediaLibrary.splice(idx, 1);
    try { storage.deleteMediaBlob(mediaId); } catch (_) {}

    renderMediaLibraryGrid();
    scheduleAutosave();
    updateStorageIndicator();

    if (window.MDY_STUDIO && typeof window.MDY_STUDIO.showToast === 'function') {
      window.MDY_STUDIO.showToast(`Removed ${item.name}`, 'info');
    }
  }

  function renderMediaLibraryGrid() {
    const grid = document.getElementById('veMediaLibraryGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const project = timeline.getProject();
    if (!project || !project.mediaLibrary || project.mediaLibrary.length === 0) {
      grid.innerHTML = `
        <div class="ve-media-empty-state">
          <span class="text-xs text-white/40">No media imported yet. Click "Import Media Files" or drag files above.</span>
        </div>
      `;
      return;
    }

    project.mediaLibrary.forEach((item) => {
      const card = document.createElement('div');
      card.className = 've-media-item';
      card.setAttribute('draggable', 'true');
      card.setAttribute('data-media-id', item.id);
      card.dataset.mediaId = item.id;

      // Allow dragging from media library to timeline
      card.addEventListener('dragstart', (e) => {
        const payload = {
          mediaId: item.id,
          name: item.name,
          type: item.type,
          duration: item.duration,
        };
        e.dataTransfer.setData('application/json', JSON.stringify(payload));
        e.dataTransfer.setData('text/plain', JSON.stringify(payload));
        e.dataTransfer.effectAllowed = 'copy';
        card.classList.add('opacity-50');
      });

      card.addEventListener('dragend', () => {
        card.classList.remove('opacity-50');
      });

      const thumbImg = item.thumbUrl || generateFallbackThumbnail(item.type, item.name);
      const metaText = item.type === 'image'
        ? `${item.width ? `${item.width}x${item.height} • ` : ''}${formatFileSize(item.size)}`
        : `${tc.secondsToDisplayTime(item.duration)} • ${formatFileSize(item.size)}`;

      card.innerHTML = `
        <div class="ve-media-thumb-box">
          <img src="${thumbImg}" class="ve-media-thumb" alt="${item.name}" loading="lazy" />
          <span class="ve-media-badge badge-${item.type}">${item.type.toUpperCase()}</span>
          <button type="button" class="ve-media-remove-btn" title="Remove from Media Library">✕</button>
        </div>
        <div class="ve-media-info">
          <span class="ve-media-title" title="${item.name}">${item.name}</span>
          <span class="ve-media-dur">${metaText}</span>
        </div>
        <button type="button" class="ve-media-add-btn" title="Add to Timeline">+</button>
      `;

      // Remove asset button
      const removeBtn = card.querySelector('.ve-media-remove-btn');
      if (removeBtn) {
        removeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          removeMediaAsset(item.id);
        });
      }

      // Add to timeline button
      const addBtn = card.querySelector('.ve-media-add-btn');
      if (addBtn) {
        addBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const targetTrackId = item.type === 'audio' ? 'track_a1' : 'track_v1';
          const playheadTime = playback.getCurrentTime();
          timeline.addClipToTrack(targetTrackId, {
            mediaId: item.id,
            name: item.name,
            type: item.type,
            start: playheadTime,
            duration: Math.min(item.duration, 30),
            inPoint: 0,
            outPoint: Math.min(item.duration, 30),
          });
        });
      }

      grid.appendChild(card);
    });
  }

  async function updateStorageIndicator() {
    const topInd = document.getElementById('veStorageIndicator');
    const usageTxt = document.getElementById('veStorageUsageText');
    const countTxt = document.getElementById('veStorageMediaCount');
    if (!topInd && !usageTxt) return;

    try {
      const info = await storage.getStorageUsage();
      const usageFormatted = formatFileSize(info.usage);
      if (topInd) topInd.textContent = `💾 ${usageFormatted}`;
      if (usageTxt) usageTxt.textContent = `${usageFormatted}${info.quota ? ` / ${formatFileSize(info.quota)}` : ''}`;
      if (countTxt) countTxt.textContent = `${info.mediaCount} files`;
    } catch (_) {}
  }

  function setupStorageTab() {
    const exportBtn = document.getElementById('veBtnExportProjectJson');
    const clearBtn = document.getElementById('veBtnClearStorageMedia');
    const resetBtn = document.getElementById('veBtnResetProject');

    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        const project = timeline.getProject();
        if (project) {
          storage.exportProjectJson(project);
          window.MDY_STUDIO.showToast('Downloaded project backup (.mdyproj)', 'success');
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', async () => {
        if (!confirm('Are you sure you want to clear cached media blobs from local storage? Original timeline clips will remain.')) return;
        await storage.clearAllMediaBlobs();
        await updateStorageIndicator();
        window.MDY_STUDIO.showToast('Cleared cached local media storage', 'info');
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        if (!confirm('Start a new empty project? Current unsaved changes will be cleared.')) return;
        const fresh = timeline.createDefaultProject('MDY Edit Pro', '16:9');
        timeline.setProject(fresh);
        playback.setProject(fresh);
        renderTimelineUI();
        renderMediaLibraryGrid();
        updateInspectorUI(null);
        await storage.saveProject(fresh);
        await updateStorageIndicator();
        window.MDY_STUDIO.showToast('New project created', 'success');
      });
    }
  }

  function setupAudioLibrary() {
    const list = document.getElementById('veAudioPresetsList');
    const importBtn = document.getElementById('veBtnImportAudioDirect');

    if (importBtn) {
      importBtn.addEventListener('click', () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = 'audio/*';
        inp.onchange = () => {
          if (inp.files && inp.files[0]) importMediaFile(inp.files[0]);
        };
        inp.click();
      });
    }

    if (list) {
      const soundEffects = [
        { name: 'Cinematic Boom', dur: 3.5 },
        { name: 'Whoosh Transition', dur: 1.2 },
        { name: 'Upbeat Lo-Fi Chill', dur: 15.0 },
        { name: 'Subtle Ambience', dur: 10.0 },
      ];
      soundEffects.forEach((s) => {
        const row = document.createElement('div');
        row.className = 've-preset-card flex justify-between items-center';
        row.innerHTML = `<span>🎵 ${s.name}</span><span class="text-white/40">${s.dur}s</span>`;
        row.addEventListener('click', () => {
          // Synthetic audio beep / tone generation
          createSyntheticAudioClip(s.name, s.dur);
        });
        list.appendChild(row);
      });
    }
  }

  async function createSyntheticAudioClip(name, dur) {
    const audioCtx = audio.getAudioContext();
    if (!audioCtx) return;

    const sampleRate = audioCtx.sampleRate;
    const numSamples = Math.floor(sampleRate * dur);
    const buffer = audioCtx.createBuffer(2, numSamples, sampleRate);
    const dataL = buffer.getChannelData(0);
    const dataR = buffer.getChannelData(1);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const freq = 220 + Math.sin(t * 4) * 80;
      const env = Math.exp(-t * 0.8);
      const val = Math.sin(2 * Math.PI * freq * t) * env * 0.25;
      dataL[i] = val;
      dataR[i] = val;
    }

    const mediaId = tc.generateId('syn_aud');
    // Pre-cache decoded buffer in AudioEngine
    audio.decodeAudioData(mediaId, buffer);

    timeline.addClipToTrack('track_a2', {
      mediaId,
      name,
      type: 'audio',
      start: playback.getCurrentTime(),
      duration: dur,
      inPoint: 0,
      outPoint: dur,
      volume: 0.8,
    });
  }

  function setupTextLibrary() {
    const btnHeading = document.getElementById('veBtnAddHeadingText');
    const btnSubtitle = document.getElementById('veBtnAddSubtitleText');
    const btnBody = document.getElementById('veBtnAddBodyText');
    const subtitleInput = document.getElementById('veSubtitleFileInput');

    if (btnHeading) {
      btnHeading.addEventListener('click', () => {
        timeline.addClipToTrack('track_t1', {
          name: 'Main Heading',
          type: 'text',
          text: 'HEADLINE TITLE',
          start: playback.getCurrentTime(),
          duration: 3,
          textStyle: { fontSize: 52, fontWeight: '800', color: '#ffffff', shadowBlur: 10 },
        });
      });
    }

    if (btnSubtitle) {
      btnSubtitle.addEventListener('click', () => {
        timeline.addClipToTrack('track_t1', {
          name: 'Subtitle',
          type: 'text',
          text: 'Caption Subtitle Text',
          start: playback.getCurrentTime(),
          duration: 3,
          textStyle: { fontSize: 32, fontWeight: '600', color: '#facc15', backgroundColor: 'rgba(0,0,0,0.6)' },
        });
      });
    }

    if (btnBody) {
      btnBody.addEventListener('click', () => {
        timeline.addClipToTrack('track_t1', {
          name: 'Body Text',
          type: 'text',
          text: 'Standard narrative description goes here',
          start: playback.getCurrentTime(),
          duration: 4,
          textStyle: { fontSize: 24, fontWeight: '400', color: '#f1f5f9' },
        });
      });
    }

    if (subtitleInput) {
      subtitleInput.addEventListener('change', () => {
        if (subtitleInput.files && subtitleInput.files[0]) {
          parseAndImportSubtitleFile(subtitleInput.files[0]);
        }
      });
    }
  }

  async function parseAndImportSubtitleFile(file) {
    const text = await file.text();
    // Simple SRT / VTT parser
    const blocks = text.replace(/\r\n/g, '\n').split('\n\n');
    let importedCount = 0;

    blocks.forEach((block) => {
      const lines = block.trim().split('\n');
      if (lines.length >= 2) {
        const timeLine = lines.find(l => l.includes('-->'));
        if (timeLine) {
          const [startStr, endStr] = timeLine.split('-->').map(s => s.trim());
          const parseSec = (ts) => {
            const parts = ts.replace(',', '.').split(':').map(Number);
            if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
            return 0;
          };
          const start = parseSec(startStr);
          const end = parseSec(endStr);
          const caption = lines.slice(lines.indexOf(timeLine) + 1).join(' ');

          if (caption && end > start) {
            timeline.addClipToTrack('track_t1', {
              name: `Sub: ${caption.slice(0, 15)}...`,
              type: 'text',
              text: caption,
              start,
              duration: end - start,
              textStyle: { fontSize: 28, fontWeight: '600', color: '#ffffff', backgroundColor: 'rgba(0,0,0,0.5)' },
            });
            importedCount++;
          }
        }
      }
    });

    if (importedCount > 0) {
      window.MDY_STUDIO.showToast(`Imported ${importedCount} subtitles to Timeline`, 'success');
    }
  }

  function setupTransitionsLibrary() {
    const grid = document.getElementById('veTransitionsGrid');
    if (!grid) return;
    const transitions = [
      { id: 'fade', name: 'Fade In/Out' },
      { id: 'crossDissolve', name: 'Cross Dissolve' },
      { id: 'slideLeft', name: 'Slide Left' },
      { id: 'slideRight', name: 'Slide Right' },
      { id: 'zoomIn', name: 'Zoom In' },
      { id: 'zoomOut', name: 'Zoom Out' },
    ];

    transitions.forEach((tr) => {
      const card = document.createElement('div');
      card.className = 've-preset-card';
      card.innerHTML = `<span>⚡</span><div class="mt-1">${tr.name}</div>`;
      card.addEventListener('click', () => {
        const selected = timeline.getSelectedClip();
        if (!selected) {
          window.MDY_STUDIO.showToast('Select a clip on the timeline first', 'warn');
          return;
        }
        selected.transition = { in: tr.id, out: tr.id, duration: 0.5 };
        timeline.pushHistory();
        playback.renderCurrentFrame();
        window.MDY_STUDIO.showToast(`Applied ${tr.name} to ${selected.name}`, 'success');
      });
      grid.appendChild(card);
    });
  }

  function setupFiltersLibrary() {
    const grid = document.getElementById('veFiltersGrid');
    if (!grid) return;
    const presets = [
      { id: 'none', name: 'Original (None)' },
      { id: 'cinematic', name: 'Cinematic' },
      { id: 'vintage', name: 'Vintage' },
      { id: 'warm', name: 'Warm Sunset' },
      { id: 'cool', name: 'Cool Teal' },
      { id: 'film', name: 'Analog Film' },
      { id: 'bw', name: 'Black & White' },
      { id: 'cyberpunk', name: 'Cyberpunk' },
      { id: 'moody', name: 'Moody Dark' },
    ];

    presets.forEach((f) => {
      const card = document.createElement('div');
      card.className = 've-preset-card';
      card.innerHTML = `<span>🎨</span><div class="mt-1">${f.name}</div>`;
      card.addEventListener('click', () => {
        const selected = timeline.getSelectedClip();
        if (!selected) {
          window.MDY_STUDIO.showToast('Select a clip on the timeline first', 'warn');
          return;
        }
        selected.filterPreset = f.id;
        timeline.pushHistory();
        playback.renderCurrentFrame();
        window.MDY_STUDIO.showToast(`Applied ${f.name} filter to ${selected.name}`, 'success');
      });
      grid.appendChild(card);
    });
  }

  /**
   * ========================================================================
   * PREVIEW TRANSPORT CONTROLS
   * ========================================================================
   */
  function setupPreviewTransport() {
    const playPauseBtn = document.getElementById('veBtnPlayPause');
    const stepBackBtn = document.getElementById('veBtnStepBack');
    const stepFwdBtn = document.getElementById('veBtnStepForward');
    const fsBtn = document.getElementById('veBtnFullscreen');

    if (playPauseBtn) {
      playPauseBtn.addEventListener('click', () => {
        const isPlaying = playback.togglePlay();
        playPauseBtn.innerHTML = isPlaying ? '⏸' : '▶';
      });
    }

    if (stepBackBtn) stepBackBtn.addEventListener('click', () => playback.stepFrame(-1));
    if (stepFwdBtn) stepFwdBtn.addEventListener('click', () => playback.stepFrame(1));

    if (fsBtn) {
      fsBtn.addEventListener('click', () => {
        const wrapper = document.getElementById('veCanvasWrapper');
        if (!wrapper) return;
        if (!document.fullscreenElement) {
          wrapper.requestFullscreen().catch(() => {});
        } else {
          document.exitFullscreen().catch(() => {});
        }
      });
    }
  }

  /**
   * ========================================================================
   * RIGHT INSPECTOR CONTROLS
   * ========================================================================
   */
  function setupInspector() {
    // Inspector events are updated contextually in updateInspectorUI(clip)
  }

  function updateInspectorUI(clip) {
    const body = document.getElementById('veInspectorBody');
    const typeLabel = document.getElementById('veInspectorClipType');
    if (!body || !typeLabel) return;

    if (!clip) {
      typeLabel.textContent = 'NO SELECTION';
      body.innerHTML = `
        <div class="text-center text-xs text-white/40 py-8">
          Select a clip on the timeline to edit its properties.
        </div>
      `;
      return;
    }

    typeLabel.textContent = clip.type.toUpperCase();
    const tr = clip.transform || {};
    const col = clip.color || {};
    const curTime = playback.getCurrentTime();

    let html = `
      <!-- Transform Section -->
      <div>
        <div class="ve-group-title">
          <span>Transform</span>
          <button type="button" class="ve-kf-btn ${kf.hasKeyframeNear(clip.keyframes?.scale, curTime) ? 'active' : ''}" id="veKfScaleBtn" title="Keyframe Scale">♦</button>
        </div>
        <div class="ve-control-row">
          <label>Scale</label>
          <input type="range" id="veInspScaleSlider" min="0.1" max="3.0" step="0.05" value="${tr.scale || 1.0}" />
          <input type="number" id="veInspScaleNum" step="0.1" value="${tr.scale || 1.0}" />
        </div>
        <div class="ve-control-row">
          <label>Rotation</label>
          <input type="range" id="veInspRotSlider" min="-180" max="180" step="1" value="${tr.rotation || 0}" />
          <input type="number" id="veInspRotNum" value="${tr.rotation || 0}" />
        </div>
        <div class="ve-control-row">
          <label>Position X</label>
          <input type="range" id="veInspPosX" min="-100" max="100" step="1" value="${tr.positionX || 0}" />
          <span>${tr.positionX || 0}%</span>
        </div>
        <div class="ve-control-row">
          <label>Position Y</label>
          <input type="range" id="veInspPosY" min="-100" max="100" step="1" value="${tr.positionY || 0}" />
          <span>${tr.positionY || 0}%</span>
        </div>
        <div class="ve-control-row">
          <label>Opacity</label>
          <input type="range" id="veInspOpacity" min="0" max="1" step="0.05" value="${tr.opacity !== undefined ? tr.opacity : 1.0}" />
          <span>${Math.round((tr.opacity !== undefined ? tr.opacity : 1.0) * 100)}%</span>
        </div>
        <div class="flex gap-2 mt-2">
          <button type="button" class="ve-timeline-btn flex-1 justify-center" id="veInspFlipH">Flip H</button>
          <button type="button" class="ve-timeline-btn flex-1 justify-center" id="veInspFlipV">Flip V</button>
        </div>
      </div>
    `;

    // Speed & Volume Section
    html += `
      <div class="pt-3 border-t border-white/10">
        <div class="ve-group-title">Speed & Audio</div>
        <div class="ve-control-row">
          <label>Speed</label>
          <select id="veInspSpeedSelect" class="ve-select-sm flex-1">
            <option value="0.25" ${clip.speed === 0.25 ? 'selected' : ''}>0.25x</option>
            <option value="0.5" ${clip.speed === 0.5 ? 'selected' : ''}>0.5x</option>
            <option value="0.75" ${clip.speed === 0.75 ? 'selected' : ''}>0.75x</option>
            <option value="1.0" ${clip.speed === 1.0 || !clip.speed ? 'selected' : ''}>1.0x (Normal)</option>
            <option value="1.25" ${clip.speed === 1.25 ? 'selected' : ''}>1.25x</option>
            <option value="1.5" ${clip.speed === 1.5 ? 'selected' : ''}>1.5x</option>
            <option value="2.0" ${clip.speed === 2.0 ? 'selected' : ''}>2.0x</option>
          </select>
        </div>
        <div class="ve-control-row">
          <label>Volume</label>
          <input type="range" id="veInspVolume" min="0" max="2.0" step="0.05" value="${clip.volume !== undefined ? clip.volume : 1.0}" />
          <span>${Math.round((clip.volume !== undefined ? clip.volume : 1.0) * 100)}%</span>
        </div>
      </div>
    `;

    // Text specific section
    if (clip.type === 'text') {
      const ts = clip.textStyle || {};
      html += `
        <div class="pt-3 border-t border-white/10">
          <div class="ve-group-title">Text Content & Style</div>
          <div class="mb-2">
            <textarea id="veInspTextContent" rows="2" class="w-full bg-white/5 border border-white/10 rounded p-2 text-xs text-white">${clip.text || ''}</textarea>
          </div>
          <div class="ve-control-row">
            <label>Font Size</label>
            <input type="range" id="veInspFontSize" min="16" max="96" step="2" value="${ts.fontSize || 36}" />
            <span>${ts.fontSize || 36}px</span>
          </div>
          <div class="ve-control-row">
            <label>Color</label>
            <input type="color" id="veInspTextColor" value="${ts.color || '#ffffff'}" class="w-8 h-6 bg-transparent border-0 cursor-pointer" />
          </div>
          <div class="ve-control-row">
            <label>Animation</label>
            <select id="veInspTextAnim" class="ve-select-sm flex-1">
              <option value="none" ${ts.animation === 'none' ? 'selected' : ''}>None</option>
              <option value="typewriter" ${ts.animation === 'typewriter' ? 'selected' : ''}>Typewriter</option>
            </select>
          </div>
        </div>
      `;
    }

    // Color Grading Section
    html += `
      <div class="pt-3 border-t border-white/10">
        <div class="ve-group-title">Color Grading</div>
        <div class="ve-control-row">
          <label>Brightness</label>
          <input type="range" id="veInspBrightness" min="-100" max="100" value="${col.brightness || 0}" />
          <span>${col.brightness || 0}</span>
        </div>
        <div class="ve-control-row">
          <label>Contrast</label>
          <input type="range" id="veInspContrast" min="-100" max="100" value="${col.contrast || 0}" />
          <span>${col.contrast || 0}</span>
        </div>
        <div class="ve-control-row">
          <label>Saturation</label>
          <input type="range" id="veInspSaturation" min="-100" max="100" value="${col.saturation || 0}" />
          <span>${col.saturation || 0}</span>
        </div>
        <div class="ve-control-row">
          <label>Vignette</label>
          <input type="range" id="veInspVignette" min="0" max="100" value="${col.vignette || 0}" />
          <span>${col.vignette || 0}%</span>
        </div>
      </div>
    `;

    body.innerHTML = html;
    bindInspectorEvents(clip);
  }

  function bindInspectorEvents(clip) {
    const scaleSlider = document.getElementById('veInspScaleSlider');
    const scaleNum = document.getElementById('veInspScaleNum');
    const rotSlider = document.getElementById('veInspRotSlider');
    const rotNum = document.getElementById('veInspRotNum');
    const posX = document.getElementById('veInspPosX');
    const posY = document.getElementById('veInspPosY');
    const opacity = document.getElementById('veInspOpacity');
    const flipH = document.getElementById('veInspFlipH');
    const flipV = document.getElementById('veInspFlipV');
    const speedSelect = document.getElementById('veInspSpeedSelect');
    const volume = document.getElementById('veInspVolume');
    const kfScaleBtn = document.getElementById('veKfScaleBtn');

    const updateTransform = () => {
      playback.renderCurrentFrame();
      scheduleAutosave();
    };

    if (scaleSlider && scaleNum) {
      scaleSlider.addEventListener('input', () => {
        clip.transform.scale = Number(scaleSlider.value);
        scaleNum.value = scaleSlider.value;
        updateTransform();
      });
      scaleNum.addEventListener('input', () => {
        clip.transform.scale = Number(scaleNum.value);
        scaleSlider.value = scaleNum.value;
        updateTransform();
      });
    }

    if (rotSlider && rotNum) {
      rotSlider.addEventListener('input', () => {
        clip.transform.rotation = Number(rotSlider.value);
        rotNum.value = rotSlider.value;
        updateTransform();
      });
      rotNum.addEventListener('input', () => {
        clip.transform.rotation = Number(rotNum.value);
        rotSlider.value = rotNum.value;
        updateTransform();
      });
    }

    if (posX) posX.addEventListener('input', () => { clip.transform.positionX = Number(posX.value); updateTransform(); });
    if (posY) posY.addEventListener('input', () => { clip.transform.positionY = Number(posY.value); updateTransform(); });
    if (opacity) opacity.addEventListener('input', () => { clip.transform.opacity = Number(opacity.value); updateTransform(); });

    if (flipH) flipH.addEventListener('click', () => { clip.transform.flipH = !clip.transform.flipH; updateTransform(); });
    if (flipV) flipV.addEventListener('click', () => { clip.transform.flipV = !clip.transform.flipV; updateTransform(); });

    if (speedSelect) {
      speedSelect.addEventListener('change', () => {
        clip.speed = Number(speedSelect.value);
        updateTransform();
      });
    }

    if (volume) {
      volume.addEventListener('input', () => {
        clip.volume = Number(volume.value);
        updateTransform();
      });
    }

    // Keyframe Toggle for Scale
    if (kfScaleBtn) {
      kfScaleBtn.addEventListener('click', () => {
        const curTime = playback.getCurrentTime();
        if (kf.hasKeyframeNear(clip.keyframes.scale, curTime)) {
          clip.keyframes.scale = kf.removeKeyframeNear(clip.keyframes.scale, curTime);
          kfScaleBtn.classList.remove('active');
          window.MDY_STUDIO.showToast('Removed Scale Keyframe', 'info');
        } else {
          clip.keyframes.scale = kf.addOrUpdateKeyframe(clip.keyframes.scale, curTime, clip.transform.scale || 1.0, 'easeInOut');
          kfScaleBtn.classList.add('active');
          window.MDY_STUDIO.showToast('Added Scale Keyframe at playhead', 'success');
        }
        timeline.pushHistory();
      });
    }

    // Text specific events
    const textContent = document.getElementById('veInspTextContent');
    const fontSize = document.getElementById('veInspFontSize');
    const textColor = document.getElementById('veInspTextColor');
    const textAnim = document.getElementById('veInspTextAnim');

    if (textContent) {
      textContent.addEventListener('input', () => {
        clip.text = textContent.value;
        updateTransform();
      });
    }
    if (fontSize) {
      fontSize.addEventListener('input', () => {
        clip.textStyle.fontSize = Number(fontSize.value);
        updateTransform();
      });
    }
    if (textColor) {
      textColor.addEventListener('input', () => {
        clip.textStyle.color = textColor.value;
        updateTransform();
      });
    }
    if (textAnim) {
      textAnim.addEventListener('change', () => {
        clip.textStyle.animation = textAnim.value;
        updateTransform();
      });
    }

    // Color grading events
    const bSlider = document.getElementById('veInspBrightness');
    const cSlider = document.getElementById('veInspContrast');
    const sSlider = document.getElementById('veInspSaturation');
    const vSlider = document.getElementById('veInspVignette');

    if (bSlider) bSlider.addEventListener('input', () => { clip.color.brightness = Number(bSlider.value); updateTransform(); });
    if (cSlider) cSlider.addEventListener('input', () => { clip.color.contrast = Number(cSlider.value); updateTransform(); });
    if (sSlider) sSlider.addEventListener('input', () => { clip.color.saturation = Number(sSlider.value); updateTransform(); });
    if (vSlider) vSlider.addEventListener('input', () => { clip.color.vignette = Number(vSlider.value); updateTransform(); });
  }

  /**
   * ========================================================================
   * BOTTOM MULTI-TRACK TIMELINE UI & DRAG-AND-DROP
   * ========================================================================
   */
  function setupTimeline() {
    const splitBtn = document.getElementById('veBtnTimelineSplit');
    const dupBtn = document.getElementById('veBtnTimelineDuplicate');
    const delBtn = document.getElementById('veBtnTimelineDelete');
    const ripDelBtn = document.getElementById('veBtnTimelineRippleDelete');
    const snapBtn = document.getElementById('veBtnToggleSnap');
    const zoomSlider = document.getElementById('veZoomSlider');
    const ruler = document.getElementById('veTimelineRuler');
    const playhead = document.getElementById('vePlayhead');

    if (splitBtn) splitBtn.addEventListener('click', splitSelectedClipAtPlayhead);
    if (dupBtn) dupBtn.addEventListener('click', duplicateSelectedClip);
    if (delBtn) delBtn.addEventListener('click', deleteSelectedClip);
    if (ripDelBtn) ripDelBtn.addEventListener('click', rippleDeleteSelectedClip);

    if (snapBtn) {
      snapBtn.addEventListener('click', () => {
        isSnappingEnabled = !isSnappingEnabled;
        const text = document.getElementById('veSnapText');
        if (text) text.textContent = isSnappingEnabled ? 'Snap: ON' : 'Snap: OFF';
      });
    }

    if (zoomSlider) {
      zoomSlider.addEventListener('input', () => {
        timelineZoom = Number(zoomSlider.value);
        renderTimelineUI();
      });
    }

    // Click on ruler to seek playhead
    if (ruler) {
      ruler.addEventListener('pointerdown', (e) => {
        isDraggingPlayhead = true;
        seekToRulerPosition(e);
      });
    }

    window.addEventListener('pointermove', (e) => {
      if (isDraggingPlayhead) {
        seekToRulerPosition(e);
      }
    });

    window.addEventListener('pointerup', () => {
      isDraggingPlayhead = false;
    });
  }

  function seekToRulerPosition(e) {
    const scrollable = document.getElementById('veTracksScrollable');
    if (!scrollable) return;
    const rect = scrollable.getBoundingClientRect();
    const clickX = e.clientX - rect.left + scrollable.scrollLeft;

    const project = timeline.getProject();
    if (!project) return;

    const pxPerSec = 40 * timelineZoom;
    const targetSec = Math.max(0, Math.min(project.duration, clickX / pxPerSec));
    playback.seek(targetSec);
  }

  function splitSelectedClipAtPlayhead() {
    const selected = timeline.getSelectedClip();
    if (!selected) {
      window.MDY_STUDIO.showToast('Select a clip to split', 'warn');
      return;
    }
    const curTime = playback.getCurrentTime();
    const ok = timeline.splitClipAtTime(selected.id, curTime);
    if (ok) window.MDY_STUDIO.showToast('Split clip at playhead', 'success');
  }

  function duplicateSelectedClip() {
    const selected = timeline.getSelectedClip();
    if (!selected) return;
    timeline.duplicateClip(selected.id);
  }

  function deleteSelectedClip() {
    const selected = timeline.getSelectedClip();
    if (!selected) return;
    timeline.removeClip(selected.id);
  }

  function rippleDeleteSelectedClip() {
    const selected = timeline.getSelectedClip();
    if (!selected) return;
    timeline.rippleDeleteClip(selected.id);
  }

  function renderTimelineUI() {
    const headersList = document.getElementById('veTrackHeadersList');
    const lanesContainer = document.getElementById('veTrackLanesContainer');
    const ruler = document.getElementById('veTimelineRuler');

    if (!headersList || !lanesContainer || !ruler) return;

    const project = timeline.getProject();
    if (!project) return;

    const totalDur = project.duration;
    const pxPerSec = 40 * timelineZoom;
    const timelineWidthPx = Math.max(800, totalDur * pxPerSec);

    lanesContainer.style.width = `${timelineWidthPx}px`;
    ruler.style.width = `${timelineWidthPx}px`;

    // 1. Render Ruler Ticks
    ruler.innerHTML = '';
    const tickInterval = timelineZoom > 1.5 ? 1 : timelineZoom < 0.6 ? 5 : 2;
    for (let s = 0; s <= totalDur; s += tickInterval) {
      const tick = document.createElement('div');
      tick.className = 've-ruler-tick';
      tick.style.left = `${s * pxPerSec}px`;
      tick.textContent = tc.secondsToDisplayTime(s);
      ruler.appendChild(tick);
    }

    // 2. Render Track Headers
    headersList.innerHTML = '';
    project.tracks.forEach((track) => {
      const header = document.createElement('div');
      header.className = 've-track-header';
      header.innerHTML = `
        <span class="truncate">${track.name}</span>
        <div class="ve-track-controls">
          <button type="button" class="ve-track-icon-btn ${!track.visible ? 'active' : ''}" title="Visibility">👁</button>
          <button type="button" class="ve-track-icon-btn ${track.muted ? 'active' : ''}" title="Mute">🔇</button>
          <button type="button" class="ve-track-icon-btn ${track.locked ? 'active' : ''}" title="Lock">🔒</button>
        </div>
      `;

      const btns = header.querySelectorAll('.ve-track-icon-btn');
      btns[0].addEventListener('click', () => { track.visible = !track.visible; playback.renderCurrentFrame(); renderTimelineUI(); });
      btns[1].addEventListener('click', () => { track.muted = !track.muted; renderTimelineUI(); });
      btns[2].addEventListener('click', () => { track.locked = !track.locked; renderTimelineUI(); });

      headersList.appendChild(header);
    });

    // 3. Render Track Lanes & Clips
    lanesContainer.innerHTML = '';
    const selectedClip = timeline.getSelectedClip();

    project.tracks.forEach((track) => {
      const lane = document.createElement('div');
      lane.className = 've-track-lane';

      // Drag & drop media from library onto track lane
      lane.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        lane.classList.add('ve-lane-drag-over');
      });
      lane.addEventListener('dragleave', () => {
        lane.classList.remove('ve-lane-drag-over');
      });
      lane.addEventListener('drop', (e) => {
        e.preventDefault();
        lane.classList.remove('ve-lane-drag-over');
        try {
          const raw = e.dataTransfer.getData('application/json') || e.dataTransfer.getData('text/plain');
          if (!raw) return;
          const data = JSON.parse(raw);
          if (!data || !data.mediaId) return;

          const scrollable = document.getElementById('veTracksScrollable');
          const rect = scrollable.getBoundingClientRect();
          const dropX = e.clientX - rect.left + scrollable.scrollLeft;
          const dropTime = Math.max(0, dropX / pxPerSec);

          timeline.addClipToTrack(track.id, {
            mediaId: data.mediaId,
            name: data.name,
            type: data.type || (track.type === 'audio' ? 'audio' : 'video'),
            start: dropTime,
            duration: Math.min(data.duration || 5, 30),
            inPoint: 0,
            outPoint: Math.min(data.duration || 5, 30),
          });
          if (window.MDY_STUDIO && typeof window.MDY_STUDIO.showToast === 'function') {
            window.MDY_STUDIO.showToast(`Placed ${data.name} on ${track.name}`, 'success');
          }
        } catch (_) {}
      });

      track.clips.forEach((clip) => {
        const leftPx = clip.start * pxPerSec;
        const widthPx = Math.max(12, clip.duration * pxPerSec);

        const clipEl = document.createElement('div');
        clipEl.className = `ve-clip clip-${clip.type} ${selectedClip && selectedClip.id === clip.id ? 'selected' : ''}`;
        clipEl.style.left = `${leftPx}px`;
        clipEl.style.width = `${widthPx}px`;

        clipEl.innerHTML = `
          <div class="ve-clip-trim-left"></div>
          <span class="truncate z-10 pointer-events-none">${clip.name}</span>
          <span class="text-[9px] text-white/50 z-10 pointer-events-none">${clip.duration.toFixed(1)}s</span>
          <div class="ve-clip-trim-right"></div>
        `;

        // If audio clip, render waveform canvas
        if (clip.type === 'audio') {
          const waveCanvas = document.createElement('canvas');
          waveCanvas.className = 've-clip-wave-canvas';
          waveCanvas.width = Math.round(widthPx);
          waveCanvas.height = 40;
          renderAudioWaveform(waveCanvas, clip.mediaId);
          clipEl.appendChild(waveCanvas);
        }

        // Clip Selection & Dragging
        clipEl.addEventListener('pointerdown', (e) => {
          if (e.target.classList.contains('ve-clip-trim-left') || e.target.classList.contains('ve-clip-trim-right')) {
            return; // handled by trim listeners
          }
          e.stopPropagation();
          timeline.selectClip(clip.id);
          initClipDrag(e, clip, track, pxPerSec);
        });

        // Left Trim Handle
        const trimL = clipEl.querySelector('.ve-clip-trim-left');
        trimL.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          initClipTrim(e, clip, 'left', pxPerSec);
        });

        // Right Trim Handle
        const trimR = clipEl.querySelector('.ve-clip-trim-right');
        trimR.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          initClipTrim(e, clip, 'right', pxPerSec);
        });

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
    isDraggingClip = true;
    const startX = e.clientX;
    const origStart = clip.start;

    const onMove = (moveEvt) => {
      const deltaPx = moveEvt.clientX - startX;
      let newStart = origStart + deltaPx / pxPerSec;
      if (isSnappingEnabled) {
        newStart = timeline.calculateSnapping(newStart, clip.id);
      }
      clip.start = Math.max(0, newStart);
      renderTimelineUI();
    };

    const onUp = () => {
      isDraggingClip = false;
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
    const origStart = clip.start;
    const origDur = clip.duration;
    const origIn = clip.inPoint;

    const onMove = (moveEvt) => {
      const deltaSec = (moveEvt.clientX - startX) / pxPerSec;
      if (edge === 'left') {
        const newStart = Math.max(0, origStart + deltaSec);
        const newDur = Math.max(0.2, origDur - deltaSec);
        const newIn = Math.max(0, origIn + deltaSec * (clip.speed || 1.0));
        timeline.trimClip(clip.id, newStart, newDur, newIn);
      } else {
        const newDur = Math.max(0.2, origDur + deltaSec);
        timeline.trimClip(clip.id, origStart, newDur);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function updatePlayheadUI(time) {
    const playhead = document.getElementById('vePlayhead');
    const tcDisplay = document.getElementById('veTimecodeDisplay');
    const project = timeline.getProject();
    if (!project) return;

    const pxPerSec = 40 * timelineZoom;
    const xPos = time * pxPerSec;

    if (playhead) {
      playhead.style.transform = `translateX(${xPos}px)`;
    }

    if (tcDisplay) {
      tcDisplay.textContent = `${tc.secondsToTimecode(time, project.fps || 30)} / ${tc.secondsToTimecode(project.duration, project.fps || 30)}`;
    }
  }

  /**
   * ========================================================================
   * EXPORT MODAL & CLIENT-SIDE RENDERER
   * ========================================================================
   */
  function setupExportModal() {
    const openBtn = document.getElementById('veBtnOpenExport');
    const modal = document.getElementById('veExportModal');
    const closeBtn = document.getElementById('veBtnCloseExport');
    const startBtn = document.getElementById('veBtnStartExport');
    const progressBox = document.getElementById('veExportProgressBox');
    const progressBar = document.getElementById('veExportProgressBar');
    const stageLabel = document.getElementById('veExportStageLabel');
    const percentLabel = document.getElementById('veExportPercentLabel');
    const etaLabel = document.getElementById('veExportEtaLabel');

    if (openBtn && modal) {
      openBtn.addEventListener('click', () => modal.classList.remove('hidden'));
    }

    if (closeBtn && modal) {
      closeBtn.addEventListener('click', () => {
        if (exporter.isRendering()) {
          exporter.cancelExport();
        }
        modal.classList.add('hidden');
      });
    }

    if (startBtn) {
      startBtn.addEventListener('click', async () => {
        const resolution = document.getElementById('veExportResolution')?.value || '1080p';
        const format = document.getElementById('veExportFormat')?.value || 'mp4';
        const quality = document.getElementById('veExportQuality')?.value || 'high';
        const project = timeline.getProject();

        if (progressBox) progressBox.classList.remove('hidden');
        startBtn.disabled = true;

        try {
          const result = await exporter.exportVideo(project, { resolution, format, quality }, ({ progress, stage, etaSeconds }) => {
            if (progressBar) progressBar.style.width = `${progress}%`;
            if (percentLabel) percentLabel.textContent = `${progress}%`;
            if (stageLabel) stageLabel.textContent = stage;
            if (etaLabel && etaSeconds !== undefined) {
              etaLabel.textContent = `Estimated remaining: ${tc.secondsToDisplayTime(etaSeconds)}`;
            }
          });

          window.MDY_STUDIO.showToast('Rendering finished successfully! Downloading...', 'success');
          exporter.downloadExportResult(result, project.name || 'MDY_Video');

          setTimeout(() => {
            modal.classList.add('hidden');
            if (progressBox) progressBox.classList.add('hidden');
            startBtn.disabled = false;
          }, 1000);
        } catch (err) {
          if (err.message && err.message.includes('cancelled')) {
            window.MDY_STUDIO.showToast('Export cancelled by user', 'info');
          } else {
            window.MDY_STUDIO.showToast(`Export error: ${err.message}`, 'error');
          }
          if (stageLabel) stageLabel.textContent = `Status: ${err.message}`;
          startBtn.disabled = false;
          setTimeout(() => {
            if (progressBox) progressBox.classList.add('hidden');
          }, 1500);
        }
      });
    }
  }

  return {
    init,
    importMediaFile,
    getTimeline: () => timeline,
    getPlayback: () => playback,
    getStorage: () => storage,
  };
})();
