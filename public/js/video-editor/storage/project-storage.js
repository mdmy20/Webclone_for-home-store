'use strict';

/**
 * MDY Video Editor Pro — Project Storage & IndexedDB Media Cache
 */
const _psScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_psScope.MDY_PROJECT_STORAGE = (function () {
  const DB_NAME = 'MDY_VIDEO_EDITOR_PRO_DB';
  const DB_VERSION = 1;
  const STORE_PROJECTS = 'projects';
  const STORE_MEDIA = 'media_blobs';

  let dbPromise = null;

  function openDatabase() {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          const projectStore = db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
          projectStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
        }
      };
      request.onsuccess = (event) => resolve(event.target.result);
      request.onerror = (event) => {
        console.warn('IndexedDB failed to open, using memory fallback:', event.target.error);
        resolve(null);
      };
    });
    return dbPromise;
  }

  // Memory fallback in case IndexedDB is restricted (e.g. strict private browsing)
  const memoryFallback = {
    projects: new Map(),
    media: new Map(),
  };

  async function saveProject(project) {
    if (!project || !project.id) return false;
    project.updatedAt = Date.now();

    const db = await openDatabase();
    if (!db) {
      memoryFallback.projects.set(project.id, JSON.parse(JSON.stringify(project)));
      return true;
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([STORE_PROJECTS], 'readwrite');
        const store = tx.objectStore(STORE_PROJECTS);
        // Deep clone clean object without non-serializable properties
        const cleanProject = JSON.parse(JSON.stringify(project));
        const req = store.put(cleanProject);
        req.onsuccess = () => resolve(true);
        req.onerror = () => {
          memoryFallback.projects.set(project.id, cleanProject);
          resolve(true);
        };
      } catch (err) {
        memoryFallback.projects.set(project.id, JSON.parse(JSON.stringify(project)));
        resolve(true);
      }
    });
  }

  async function getProject(id) {
    const db = await openDatabase();
    if (!db) return memoryFallback.projects.get(id) || null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([STORE_PROJECTS], 'readonly');
        const store = tx.objectStore(STORE_PROJECTS);
        const req = store.get(id);
        req.onsuccess = () => resolve(req.result || memoryFallback.projects.get(id) || null);
        req.onerror = () => resolve(memoryFallback.projects.get(id) || null);
      } catch (_) {
        resolve(memoryFallback.projects.get(id) || null);
      }
    });
  }

  async function listProjects() {
    const db = await openDatabase();
    if (!db) {
      return Array.from(memoryFallback.projects.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([STORE_PROJECTS], 'readonly');
        const store = tx.objectStore(STORE_PROJECTS);
        const req = store.getAll();
        req.onsuccess = () => {
          const list = req.result || [];
          list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
          resolve(list);
        };
        req.onerror = () => resolve(Array.from(memoryFallback.projects.values()));
      } catch (_) {
        resolve(Array.from(memoryFallback.projects.values()));
      }
    });
  }

  async function deleteProject(id) {
    const db = await openDatabase();
    memoryFallback.projects.delete(id);
    if (!db) return true;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([STORE_PROJECTS], 'readwrite');
        const store = tx.objectStore(STORE_PROJECTS);
        const req = store.delete(id);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch (_) {
        resolve(true);
      }
    });
  }

  async function saveMediaBlob(mediaId, blob) {
    if (!mediaId || !blob) return false;
    const db = await openDatabase();
    if (!db) {
      memoryFallback.media.set(mediaId, blob);
      return true;
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([STORE_MEDIA], 'readwrite');
        const store = tx.objectStore(STORE_MEDIA);
        const req = store.put({ id: mediaId, blob, type: blob.type, size: blob.size });
        req.onsuccess = () => resolve(true);
        req.onerror = () => {
          memoryFallback.media.set(mediaId, blob);
          resolve(true);
        };
      } catch (_) {
        memoryFallback.media.set(mediaId, blob);
        resolve(true);
      }
    });
  }

  async function getMediaBlob(mediaId) {
    if (!mediaId) return null;
    const db = await openDatabase();
    if (!db) return memoryFallback.media.get(mediaId) || null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([STORE_MEDIA], 'readonly');
        const store = tx.objectStore(STORE_MEDIA);
        const req = store.get(mediaId);
        req.onsuccess = () => {
          if (req.result && req.result.blob) {
            resolve(req.result.blob);
          } else {
            resolve(memoryFallback.media.get(mediaId) || null);
          }
        };
        req.onerror = () => resolve(memoryFallback.media.get(mediaId) || null);
      } catch (_) {
        resolve(memoryFallback.media.get(mediaId) || null);
      }
    });
  }

  async function deleteMediaBlob(mediaId) {
    if (!mediaId) return true;
    const db = await openDatabase();
    memoryFallback.media.delete(mediaId);
    if (!db) return true;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction([STORE_MEDIA], 'readwrite');
        const store = tx.objectStore(STORE_MEDIA);
        const req = store.delete(mediaId);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch (_) {
        resolve(true);
      }
    });
  }

  function exportProjectJson(project) {
    const clean = JSON.parse(JSON.stringify(project));
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(clean, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    const safeName = (project.name || 'MDY_Project').replace(/[/\\?%*:|"<>]/g, '_');
    downloadAnchor.setAttribute('download', `${safeName}.mdyproj`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  }

  function parseProjectJson(jsonString) {
    try {
      const data = JSON.parse(jsonString);
      if (data && data.tracks && Array.isArray(data.tracks)) {
        return data;
      }
    } catch (_) {}
    return null;
  }

  async function getStorageUsage() {
    let estimate = { usage: 0, quota: 0 };
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
      try {
        estimate = await navigator.storage.estimate();
      } catch (_) {}
    }
    let mediaCount = memoryFallback.media.size;
    const db = await openDatabase();
    if (db) {
      try {
        mediaCount = await new Promise((resolve) => {
          const tx = db.transaction([STORE_MEDIA], 'readonly');
          const store = tx.objectStore(STORE_MEDIA);
          const req = store.count();
          req.onsuccess = () => resolve(req.result || 0);
          req.onerror = () => resolve(memoryFallback.media.size);
        });
      } catch (_) {}
    }
    return {
      usage: estimate.usage || 0,
      quota: estimate.quota || 0,
      mediaCount,
    };
  }

  async function clearAllMediaBlobs() {
    memoryFallback.media.clear();
    const db = await openDatabase();
    if (!db) return true;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction([STORE_MEDIA], 'readwrite');
        const store = tx.objectStore(STORE_MEDIA);
        const req = store.clear();
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      } catch (_) {
        resolve(true);
      }
    });
  }

  return {
    saveProject,
    getProject,
    listProjects,
    deleteProject,
    saveMediaBlob,
    getMediaBlob,
    deleteMediaBlob,
    getStorageUsage,
    clearAllMediaBlobs,
    exportProjectJson,
    parseProjectJson,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _psScope.MDY_PROJECT_STORAGE;
}
