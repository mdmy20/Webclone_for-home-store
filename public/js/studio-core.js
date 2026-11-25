'use strict';

/**
 * MDY Media Studio Core Controller
 * Category routing, navigation state, job polling, toast alerts, and workspace pipeline.
 */

window.MDY_STUDIO = (function () {
  const state = {
    currentCategory: 'home',
    currentTool: null,
    activeJobs: new Map(),
    workspaceFiles: [],
    listeners: new Set(),
  };

  function showToast(message, type = 'info', duration = 4000) {
    let container = document.getElementById('studioToastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'studioToastContainer';
      container.className = 'studio-toast-container';
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `studio-toast toast-${type}`;
    const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : type === 'warn' ? '⚠' : 'ℹ';
    toast.innerHTML = `<span class="toast-icon">${icon}</span><span class="toast-text">${escapeHtml(message)}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('toast-fade');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatBytes(bytes, decimals = 1) {
    if (!bytes || bytes <= 0) return '0 B';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  }

  function formatTime(seconds) {
    if (!seconds || isNaN(seconds)) return '00:00';
    const s = Math.floor(seconds);
    const m = Math.floor(s / 60);
    const remS = s % 60;
    const h = Math.floor(m / 60);
    const remM = m % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(remM).padStart(2, '0')}:${String(remS).padStart(2, '0')}`;
    }
    return `${String(remM).padStart(2, '0')}:${String(remS).padStart(2, '0')}`;
  }

  /**
   * Uploads a file via streaming to /api/studio/upload.
   */
  async function uploadFile(file, onProgress = null) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/studio/upload', true);
      xhr.setRequestHeader('x-filename', encodeURIComponent(file.name));
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

      if (xhr.upload && onProgress) {
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) {
            const pct = Math.round((e.loaded / e.total) * 100);
            onProgress(pct);
          }
        };
      }

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const res = JSON.parse(xhr.responseText);
            if (res.ok) resolve({ ...res.file, file: res.file });
            else reject(new Error(res.error?.message || 'Upload failed'));
          } catch (e) {
            reject(new Error('Invalid response from server'));
          }
        } else {
          reject(new Error(`Upload failed with HTTP ${xhr.status}`));
        }
      };

      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.send(file);
    });
  }

  /**
   * Enqueues a backend media studio processing job.
   */
  async function startJob({ category, tool, fileId, inputPath, options = {} }) {
    const resp = await fetch('/api/studio/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, tool, fileId, inputPath, options }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error?.message || `Job submission failed: ${resp.status}`);
    }
    return await resp.json();
  }

  async function processJob({ category, tool, action, fileId, inputPath, options, params }) {
    const resolvedTool = tool || action;
    const resolvedCategory = category || (String(resolvedTool || '').startsWith('pdf') ? 'pdf' : 'video');
    const resp = await startJob({
      category: resolvedCategory,
      tool: resolvedTool,
      fileId,
      inputPath,
      options: options || params || {},
    });
    return { ...resp, job: { id: resp.jobId, status: resp.status } };
  }

  /**
   * Polls a job until completion, failure, or cancellation.
   * Supports both ({ onProgress, onComplete, onError }) and legacy (callbackFn) signatures.
   */
  function pollJob(jobId, optsOrCallback = {}) {
    const isFn = typeof optsOrCallback === 'function';
    const onProgress = isFn ? null : optsOrCallback.onProgress;
    const onComplete = isFn ? null : optsOrCallback.onComplete;
    const onError = isFn ? null : optsOrCallback.onError;
    const intervalMs = (!isFn && optsOrCallback.intervalMs) || 1000;
    let timer = null;
    let stopped = false;

    async function check() {
      if (stopped) return;
      try {
        const resp = await fetch(`/api/studio/job/${encodeURIComponent(jobId)}`);
        if (!resp.ok) throw new Error('Job status check failed');
        const data = await resp.json();
        const job = data.job;

        if (isFn) {
          optsOrCallback(job);
        } else if (onProgress) {
          onProgress(job.progress, job.stageDetail, job);
        }

        if (job.status === 'completed') {
          stopped = true;
          if (onComplete) onComplete(job);
        } else if (job.status === 'failed' || job.status === 'cancelled') {
          stopped = true;
          if (onError) onError(new Error(job.errorMessage || `Job ${job.status}`));
        } else {
          timer = setTimeout(check, intervalMs);
        }
      } catch (err) {
        stopped = true;
        if (onError) onError(err);
      }
    }

    check();

    return {
      stop: () => {
        stopped = true;
        if (timer) clearTimeout(timer);
      },
      cancel: async () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        await fetch(`/api/studio/cancel/${encodeURIComponent(jobId)}`, { method: 'POST' }).catch(() => {});
      },
    };
  }

  /**
   * Send a file or downloaded asset to a specific studio tool.
   */
  function sendToStudio(fileOrBlob, targetCategory, targetTool = null) {
    switchCategory(targetCategory);
    if (targetTool) {
      openTool(targetCategory, targetTool);
    }
    // Dispatch custom event so the target tool receives the preloaded asset
    window.dispatchEvent(
      new CustomEvent('mdy:file-loaded', {
        detail: {
          file: fileOrBlob,
          category: targetCategory,
          tool: targetTool,
        },
      })
    );
    showToast(`Loaded media into ${targetCategory.toUpperCase()}${targetTool ? ` (${targetTool})` : ''}`, 'success');
  }

  /**
   * Switch the active category view.
   */
  function switchCategory(catName) {
    state.currentCategory = catName;
    state.currentTool = null;
    document.body.classList.remove('ve-studio-active');
    if (window.MDY_VIDEO_EDITOR_PRO && typeof window.MDY_VIDEO_EDITOR_PRO.suspend === 'function') {
      try { window.MDY_VIDEO_EDITOR_PRO.suspend(); } catch (_) {}
    }

    // Update navigation active pill / button
    const navButtons = document.querySelectorAll('.topnav .nav-link, .category-tab-btn');
    navButtons.forEach((btn) => {
      const match = btn.dataset.view === catName || btn.dataset.category === catName;
      btn.classList.toggle('active', match);
    });

    // Hide all view sections, show requested one
    const allViews = document.querySelectorAll('.view-section');
    allViews.forEach((v) => {
      const isTarget = v.dataset.category === catName || v.id === `view_${catName}` || v.id === `view${capitalize(catName)}`;
      v.classList.toggle('hidden', !isTarget);
    });

    // If switching to landing, ensure tool container is hidden and landing cards are visible
    const toolWrappers = document.querySelectorAll(`.studio-tool-workspace[data-category="${catName}"]`);
    toolWrappers.forEach((w) => w.classList.add('hidden'));

    const landingWrapper = document.getElementById(`landing_${catName}`);
    if (landingWrapper) landingWrapper.classList.remove('hidden');

    window.scrollTo({ top: 0, behavior: 'smooth' });
    notifyListeners();
  }

  /**
   * Open a specific dedicated tool workspace inside a category.
   */
  function openTool(category, toolId) {
    state.currentCategory = category;
    state.currentTool = toolId;

    // Switch to category view first
    switchCategory(category);

    const isStudioEditor = category === 'video' && toolId === 'editor';
    document.body.classList.toggle('ve-studio-active', isStudioEditor);

    // Hide landing cards
    const landingWrapper = document.getElementById(`landing_${category}`);
    if (landingWrapper) landingWrapper.classList.add('hidden');

    // Show specific tool workspace
    const allCategoryTools = document.querySelectorAll(`.studio-tool-workspace[data-category="${category}"]`);
    allCategoryTools.forEach((w) => {
      const matches = w.dataset.tool === toolId || w.id === `tool_${category}_${toolId}`;
      w.classList.toggle('hidden', !matches);
    });

    if (isStudioEditor && window.MDY_VIDEO_EDITOR_PRO && typeof window.MDY_VIDEO_EDITOR_PRO.init === 'function') {
      try { window.MDY_VIDEO_EDITOR_PRO.init(); } catch (_) {}
    }

    window.scrollTo({ top: 0, behavior: isStudioEditor ? 'auto' : 'smooth' });
    notifyListeners();
  }

  /**
   * Return to the category landing page from a tool workspace.
   */
  function closeTool(category) {
    document.body.classList.remove('ve-studio-active');
    if (window.MDY_VIDEO_EDITOR_PRO && typeof window.MDY_VIDEO_EDITOR_PRO.suspend === 'function') {
      try { window.MDY_VIDEO_EDITOR_PRO.suspend(); } catch (_) {}
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    if (window.MDY_ROUTER && typeof window.MDY_ROUTER.navigate === 'function' && category === 'video') {
      window.MDY_ROUTER.navigate('/video');
      return;
    }
    switchCategory(category);
  }

  function capitalize(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  }

  function addListener(fn) {
    state.listeners.add(fn);
  }

  function notifyListeners() {
    state.listeners.forEach((fn) => {
      try {
        fn(state);
      } catch (_) {}
    });
  }

  return {
    state,
    showToast,
    escapeHtml,
    formatBytes,
    formatTime,
    uploadFile,
    startJob,
    processJob,
    pollJob,
    sendToStudio,
    switchCategory,
    openTool,
    closeTool,
    addListener,
  };
})();
