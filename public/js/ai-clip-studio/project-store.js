'use strict';

/**
 * MDY AI Clip Studio — Independent .mdyclips Project Management & Version History
 *
 * Stores structured editing metadata, timeline tracks, transcript cues, hooks,
 * clip recommendations, reframing/tracking instructions, and version snapshots.
 * Strictly NEVER embeds raw video binary files inside .mdyclips exports.
 */
window.MDY_CLIP_PROJECTS = (function () {
  const DB_NAME = 'mdy_clip_studio_projects_v1';
  const STORE_PROJECTS = 'projects';
  const RECOVERY_KEY = 'mdy_clip_last_active_project_v1';
  const SCHEMA_VERSION = '1.0.0';

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open clip project DB'));
    });
    return dbPromise;
  }

  function uid(prefix = 'clp') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function createEmptyProject(name = 'Untitled Clip Project') {
    const now = Date.now();
    return {
      format: 'mdyclips',
      schemaVersion: SCHEMA_VERSION,
      id: uid('proj'),
      name: String(name || 'Untitled Clip Project').trim(),
      createdAt: now,
      updatedAt: now,
      sourceMedia: {
        name: '',
        size: 0,
        type: '',
        duration: 0,
        width: 0,
        height: 0,
        sourceUrl: '',
      },
      transcript: {
        language: 'auto',
        text: '',
        segments: [], // { id, start, end, speaker, text, words: [{ word, start, end }] }
      },
      subtitleStyle: {
        preset: 'editorial',
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 34,
        positionY: 78,
        bgColor: 'rgba(24, 26, 32, 0.78)',
        textColor: '#FFFFFF',
        highlightColor: '#EBC6AD',
        highlightActiveWord: true,
      },
      hooks: [], // { id, category, text, rationale, applied }
      clips: [], // validated AI clips
      activeClipId: null,
      editor: {
        aspectRatio: '9:16',
        safeZones: true,
        autoReframe: true,
        faceTracking: true,
        autoZoom: false,
        silenceRemoval: false,
        silenceIntervals: [],
        introEnabled: false,
        introText: '',
        outroEnabled: false,
        outroText: '',
        cropFocusX: 0.5,
        cropFocusY: 0.45,
        zoomFactor: 1.0,
        color: { brightness: 0, contrast: 1.0, saturation: 1.0 },
        transition: 'fade',
        audioVolume: 1.0,
        bgMusicVolume: 0.25,
        fadeIn: 0.25,
        fadeOut: 0.25,
        tracks: [
          { id: 'trk_video', name: 'Video 1', type: 'video', visible: true, locked: false, clips: [] },
          { id: 'trk_audio', name: 'Audio / Music', type: 'audio', visible: true, locked: false, clips: [] },
          { id: 'trk_sub', name: 'Subtitles', type: 'subtitle', visible: true, locked: false, clips: [] },
          { id: 'trk_overlay', name: 'Hook / Text', type: 'overlay', visible: true, locked: false, clips: [] },
        ],
      },
      aiHistory: [],
      renderHistory: [],
      versions: [], // max 12 lightweight snapshots
    };
  }

  function sanitizeForStorage(project) {
    // Deep clone and strip any transient blob URLs or binary buffers
    const clone = JSON.parse(JSON.stringify(project, (k, v) => {
      if (k === 'objectUrl' || k === 'fileRef' || k === 'binaryData' || k === 'videoBlob') return undefined;
      return v;
    }));
    clone.format = 'mdyclips';
    clone.schemaVersion = SCHEMA_VERSION;
    clone.updatedAt = Date.now();
    return clone;
  }

  async function saveProject(project, { createSnapshot = false, snapshotLabel = 'Manual Save' } = {}) {
    const clean = sanitizeForStorage(project);
    if (createSnapshot) {
      const snap = {
        versionId: uid('ver'),
        savedAt: Date.now(),
        label: snapshotLabel,
        state: {
          name: clean.name,
          clips: clean.clips,
          hooks: clean.hooks,
          activeClipId: clean.activeClipId,
          subtitleStyle: clean.subtitleStyle,
          editor: clean.editor,
        },
      };
      clean.versions = [snap, ...(clean.versions || [])].slice(0, 12);
    }

    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      const req = tx.objectStore(STORE_PROJECTS).put(clean);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
    try { localStorage.setItem(RECOVERY_KEY, clean.id); } catch (_) {}
    return clean;
  }

  async function getProject(id) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function listProjects() {
    try {
      const db = await openDb();
      const rows = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_PROJECTS, 'readonly');
        const req = tx.objectStore(STORE_PROJECTS).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      return rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    } catch (_) {
      return [];
    }
  }

  async function deleteProject(id) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      const req = tx.objectStore(STORE_PROJECTS).delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
    return true;
  }

  async function duplicateProject(id) {
    const orig = await getProject(id);
    if (!orig) return null;
    const copy = sanitizeForStorage(orig);
    copy.id = uid('proj');
    copy.name = `${orig.name} (Copy)`;
    copy.createdAt = Date.now();
    copy.updatedAt = Date.now();
    copy.versions = [];
    return await saveProject(copy, { createSnapshot: true, snapshotLabel: 'Duplicated' });
  }

  async function restoreVersion(project, versionId) {
    const found = (project.versions || []).find((v) => v.versionId === versionId);
    if (!found || !found.state) return null;
    project.name = found.state.name || project.name;
    project.clips = JSON.parse(JSON.stringify(found.state.clips || []));
    project.hooks = JSON.parse(JSON.stringify(found.state.hooks || []));
    project.activeClipId = found.state.activeClipId || null;
    project.subtitleStyle = JSON.parse(JSON.stringify(found.state.subtitleStyle || project.subtitleStyle));
    project.editor = JSON.parse(JSON.stringify(found.state.editor || project.editor));
    return await saveProject(project, { createSnapshot: true, snapshotLabel: `Restored from ${found.label}` });
  }

  function exportMdyClipsFile(project) {
    const clean = sanitizeForStorage(project);
    const json = JSON.stringify(clean, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = (clean.name || 'project').replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.href = url;
    a.download = `${safeName}.mdyclips`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return clean;
  }

  function parseMdyClipsJson(rawText) {
    const parsed = JSON.parse(String(rawText || ''));
    if (!parsed || typeof parsed !== 'object' || parsed.format !== 'mdyclips') {
      throw new Error('Invalid .mdyclips project file.');
    }
    const base = createEmptyProject(parsed.name || 'Imported Project');
    return sanitizeForStorage({
      ...base,
      ...parsed,
      id: parsed.id || base.id,
      editor: { ...base.editor, ...(parsed.editor || {}) },
      subtitleStyle: { ...base.subtitleStyle, ...(parsed.subtitleStyle || {}) },
    });
  }

  function getLastActiveProjectId() {
    try { return localStorage.getItem(RECOVERY_KEY) || null; } catch (_) { return null; }
  }

  return {
    SCHEMA_VERSION,
    uid,
    createEmptyProject,
    sanitizeForStorage,
    saveProject,
    getProject,
    listProjects,
    deleteProject,
    duplicateProject,
    restoreVersion,
    exportMdyClipsFile,
    parseMdyClipsJson,
    getLastActiveProjectId,
  };
})();
