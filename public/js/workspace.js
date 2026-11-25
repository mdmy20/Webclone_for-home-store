/**
 * MDY All-in-One Media Studio - Central Workspace Module
 * 
 * Manages:
 * 1. Centralized Workspace Console
 * 2. Uploaded, Processed, Recent files & Active Jobs
 * 3. File Preview Lightbox Modal (Video, Audio, Image, Document)
 * 4. Storage Usage Gauge & Multi-select actions
 * 5. Instant Cross-tool transfer & Batch operations
 */

(function (window) {
  'use strict';

  const MDY_WORKSPACE = {
    currentTab: 'all',
    files: [],
    jobs: [],
    selectedFileIds: new Set(),
    activePreviewFile: null,

    pollTimer: null,

    init() {
      this.bindEvents();
      if (window.MDY_STUDIO && typeof window.MDY_STUDIO.addListener === 'function') {
        window.MDY_STUDIO.addListener((st) => {
          if (st && st.currentCategory === 'workspace') {
            this.refresh();
          } else if (this.pollTimer) {
            clearTimeout(this.pollTimer);
            this.pollTimer = null;
          }
        });
      }
      const wsView = document.getElementById('viewWorkspace');
      if (wsView && !wsView.classList.contains('hidden')) {
        this.refresh();
      }
    },

    scheduleNextPoll() {
      if (this.pollTimer) {
        clearTimeout(this.pollTimer);
        this.pollTimer = null;
      }
      if (document.hidden) return;
      const wsView = document.getElementById('viewWorkspace');
      if (wsView && wsView.classList.contains('hidden')) return;
      if (this.jobs.some(j => j.status === 'processing' || j.status === 'queued')) {
        this.pollTimer = setTimeout(() => this.refresh(), 3000);
      }
    },

    bindEvents() {
      const dropzone = document.getElementById('workspaceDropzone');
      if (dropzone) {
        dropzone.addEventListener('dragover', (e) => {
          e.preventDefault();
          dropzone.classList.add('border-sky-500');
        });
        dropzone.addEventListener('dragleave', () => {
          dropzone.classList.remove('border-sky-500');
        });
        dropzone.addEventListener('drop', async (e) => {
          e.preventDefault();
          dropzone.classList.remove('border-sky-500');
          if (e.dataTransfer.files && e.dataTransfer.files.length) {
            for (const file of e.dataTransfer.files) {
              await window.MDY_STUDIO.uploadFile(file);
            }
            this.refresh();
          }
        });
      }

      const uploadInput = document.getElementById('workspaceUploadInput');
      if (uploadInput) {
        uploadInput.addEventListener('change', async (e) => {
          for (const file of e.target.files) {
            await window.MDY_STUDIO.uploadFile(file);
          }
          this.refresh();
        });
      }
    },

    async refresh() {
      try {
        const res = await fetch('/api/studio/workspace');
        if (!res.ok) return;
        const data = await res.json();
        this.files = data.files || [];
        this.jobs = data.jobs || [];
        this.render();
        this.scheduleNextPoll();
      } catch (_) {}
    },

    setTab(tab) {
      this.currentTab = tab;
      document.querySelectorAll('.ws-tab-btn').forEach(btn => {
        if (btn.getAttribute('data-tab') === tab) {
          btn.classList.add('active', 'border-sky-500', 'text-sky-400');
          btn.classList.remove('text-white/60');
        } else {
          btn.classList.remove('active', 'border-sky-500', 'text-sky-400');
          btn.classList.add('text-white/60');
        }
      });
      this.render();
    },

    render() {
      this.renderStorageMeter();
      this.renderJobs();
      this.renderFiles();
    },

    renderStorageMeter() {
      const meterEl = document.getElementById('workspaceStorageMeter');
      const textEl = document.getElementById('workspaceStorageText');
      if (!meterEl || !textEl) return;

      const totalBytes = this.files.reduce((sum, f) => sum + (f.size || 0), 0);
      const totalMB = (totalBytes / (1024 * 1024)).toFixed(1);
      const maxMB = 1000; // 1GB quota
      const percent = Math.min(100, Math.round((totalMB / maxMB) * 100));

      meterEl.style.width = `${percent}%`;
      textEl.innerText = `${totalMB} MB of ${maxMB} MB (${this.files.length} files)`;
    },

    renderJobs() {
      const container = document.getElementById('workspaceActiveJobs');
      if (!container) return;

      const active = this.jobs.filter(j => j.status === 'processing' || j.status === 'queued');
      if (!active.length) {
        container.innerHTML = '';
        container.classList.add('hidden');
        return;
      }

      container.classList.remove('hidden');
      let html = `<div class="p-3 mb-4 rounded-xl bg-sky-950/40 border border-sky-500/20 space-y-2">`;
      html += `<div class="flex items-center justify-between text-xs font-semibold text-sky-400"><span>Active Processing Jobs</span><span>${active.length} running</span></div>`;

      active.forEach(job => {
        html += `
          <div class="p-2 rounded bg-white/5 border border-white/5 flex items-center justify-between text-xs">
            <div class="flex items-center gap-2">
              <span class="studio-spinner"></span>
              <span class="text-white font-medium">${job.action.replace('_', ' ').toUpperCase()}</span>
              <span class="text-white/40 font-mono text-[11px]">${job.id.substring(0, 8)}</span>
            </div>
            <div class="flex items-center gap-3">
              <span class="text-sky-400 font-bold">${job.progress || 0}%</span>
              <button class="text-rose-400 hover:text-rose-300" onclick="MDY_WORKSPACE.cancelJob('${job.id}')">Cancel</button>
            </div>
          </div>
        `;
      });
      html += `</div>`;
      container.innerHTML = html;
    },

    renderFiles() {
      const grid = document.getElementById('workspaceFilesGrid');
      const emptyState = document.getElementById('workspaceEmptyState');
      if (!grid) return;

      let list = this.files;
      if (this.currentTab === 'uploaded') {
        list = this.files.filter(f => f.role === 'upload' || !f.role);
      } else if (this.currentTab === 'processed') {
        list = this.files.filter(f => f.role === 'processed' || f.isOutput);
      }

      if (!list.length) {
        grid.innerHTML = '';
        if (emptyState) emptyState.classList.remove('hidden');
        return;
      }

      if (emptyState) emptyState.classList.add('hidden');

      let html = '';
      list.forEach(file => {
        const isChecked = this.selectedFileIds.has(file.id);
        const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
        const dateStr = new Date(file.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        let iconOrThumb = '';
        if (file.type === 'image') {
          iconOrThumb = `<img src="/api/studio/file/${file.id}" class="w-full h-full object-cover rounded-lg" loading="lazy" />`;
        } else if (file.type === 'video') {
          iconOrThumb = `<div class="w-full h-full flex flex-col items-center justify-center bg-violet-950/40 text-violet-400 rounded-lg"><svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg><span class="text-[10px] mt-1 font-mono uppercase">${file.extension || 'MP4'}</span></div>`;
        } else if (file.type === 'audio') {
          iconOrThumb = `<div class="w-full h-full flex flex-col items-center justify-center bg-cyan-950/40 text-cyan-400 rounded-lg"><svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3"></path></svg><span class="text-[10px] mt-1 font-mono uppercase">${file.extension || 'AUDIO'}</span></div>`;
        } else {
          iconOrThumb = `<div class="w-full h-full flex flex-col items-center justify-center bg-slate-800/40 text-slate-400 rounded-lg"><svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg><span class="text-[10px] mt-1 font-mono uppercase">${file.extension || 'FILE'}</span></div>`;
        }

        html += `
          <div class="studio-card p-3 flex flex-col justify-between group relative transition-all duration-200 hover:border-sky-500/50">
            <div class="relative w-full aspect-video mb-2 overflow-hidden rounded-lg bg-black/40 cursor-pointer" onclick="MDY_WORKSPACE.openPreview('${file.id}')">
              ${iconOrThumb}
              <div class="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                <span class="text-xs bg-black/70 px-2 py-1 rounded text-white font-medium">Quick Preview</span>
              </div>
            </div>
            
            <div class="space-y-1 mb-2">
              <div class="flex items-center justify-between">
                <span class="font-bold text-white text-xs truncate max-w-[150px]" title="${file.name}">${file.name}</span>
                <span class="studio-tag studio-tag-blue text-[10px]">${(file.type || 'file').toUpperCase()}</span>
              </div>
              <div class="flex items-center justify-between text-[11px] text-white/50">
                <span>${sizeMb} MB</span>
                <span>${dateStr}</span>
              </div>
            </div>

            <div class="pt-2 border-t border-white/10 flex items-center justify-between gap-1">
              <div class="flex items-center gap-1">
                <a href="/api/studio/file/${file.id}" download="${file.name}" class="action-btn action-btn-secondary !p-1.5 text-xs" title="Download">
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg>
                </a>
                <button class="action-btn action-btn-secondary !p-1.5 text-xs" title="Send to Tool" onclick="MDY_WORKSPACE.openSendModal('${file.id}')">
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg>
                </button>
              </div>
              <button class="action-btn action-btn-secondary !p-1.5 text-xs hover:!text-rose-400" title="Delete" onclick="MDY_WORKSPACE.deleteFile('${file.id}')">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
              </button>
            </div>
          </div>
        `;
      });
      grid.innerHTML = html;
    },

    // -------------------------------------------------------------
    // PREVIEW LIGHTBOX MODAL
    // -------------------------------------------------------------
    openPreview(fileId) {
      const file = this.files.find(f => f.id === fileId);
      if (!file) return;
      this.activePreviewFile = file;

      const modal = document.getElementById('workspacePreviewModal');
      const container = document.getElementById('previewModalContent');
      const title = document.getElementById('previewModalTitle');
      if (!modal || !container) return;

      if (title) title.innerText = `${file.name} (${(file.size / (1024*1024)).toFixed(2)} MB)`;

      let content = '';
      if (file.type === 'video') {
        content = `
          <video controls autoplay class="max-h-[70vh] w-auto mx-auto rounded-xl shadow-2xl">
            <source src="/api/studio/file/${file.id}" type="${file.mime || 'video/mp4'}">
          </video>
        `;
      } else if (file.type === 'audio') {
        content = `
          <div class="p-8 text-center bg-black/40 rounded-xl space-y-4">
            <div class="text-cyan-400 font-bold text-lg">${file.name}</div>
            <audio controls autoplay class="w-full max-w-md mx-auto">
              <source src="/api/studio/file/${file.id}" type="${file.mime || 'audio/mpeg'}">
            </audio>
          </div>
        `;
      } else if (file.type === 'image') {
        content = `
          <img src="/api/studio/file/${file.id}" class="max-h-[75vh] w-auto mx-auto rounded-xl shadow-2xl object-contain" />
        `;
      } else {
        content = `
          <div class="p-8 text-center bg-black/40 rounded-xl space-y-4">
            <p class="text-white/60">Binary or document preview. Click download to view locally.</p>
            <a href="/api/studio/file/${file.id}" download="${file.name}" class="action-btn action-btn-primary">Download File</a>
          </div>
        `;
      }

      container.innerHTML = content;
      modal.classList.remove('hidden');
    },

    closePreview() {
      const modal = document.getElementById('workspacePreviewModal');
      const container = document.getElementById('previewModalContent');
      if (modal) modal.classList.add('hidden');
      if (container) container.innerHTML = '';
      this.activePreviewFile = null;
    },

    // -------------------------------------------------------------
    // SEND TO STUDIO TOOL MODAL
    // -------------------------------------------------------------
    openSendModal(fileId) {
      const file = this.files.find(f => f.id === fileId);
      if (!file) return;

      const targetStudio = prompt(`Send "${file.name}" to studio:\n1. video\n2. audio\n3. image\n4. media-tools\n5. pdf\n6. file-tools\n\nType studio name:`, file.type || 'video');
      if (targetStudio) {
        window.MDY_STUDIO.sendToStudio(file.id, targetStudio.trim().toLowerCase());
      }
    },

    async deleteFile(fileId) {
      if (!confirm('Are you sure you want to delete this file from workspace?')) return;
      try {
        await fetch(`/api/studio/workspace/${fileId}`, { method: 'DELETE' });
        window.MDY_STUDIO.showToast('File deleted', 'info');
        this.refresh();
      } catch (err) {
        window.MDY_STUDIO.showToast(err.message, 'error');
      }
    },

    async clearWorkspace() {
      if (!confirm('Clear all files and processing history in workspace?')) return;
      try {
        await fetch('/api/studio/workspace', { method: 'DELETE' });
        window.MDY_STUDIO.showToast('Workspace cleared', 'info');
        this.refresh();
      } catch (err) {
        window.MDY_STUDIO.showToast(err.message, 'error');
      }
    },

    async cancelJob(jobId) {
      try {
        await fetch(`/api/studio/cancel/${jobId}`, { method: 'POST' });
        window.MDY_STUDIO.showToast('Job cancelled', 'info');
        this.refresh();
      } catch (err) {
        window.MDY_STUDIO.showToast(err.message, 'error');
      }
    }
  };

  window.MDY_WORKSPACE = MDY_WORKSPACE;
})(window);
