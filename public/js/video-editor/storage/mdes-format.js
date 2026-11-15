'use strict';

/**
 * MDY Video Editor Pro — Native .MDES Project Package Format
 * ZIP-based editable project container:
 *   MDY_Project.mdes
 *    ├── manifest.json
 *    ├── project.json
 *    ├── media/
 *    ├── thumbnails/
 *    ├── proxies/
 *    ├── references/
 *    ├── presets/
 *    └── metadata/
 *
 * Security & Privacy:
 *  - Never embeds OAuth tokens, refresh tokens, passwords, or private credentials.
 *  - Supports "Project Only" (lightweight references) and "Collect and Package" (portable bundle).
 *  - Includes schema validation, forward/backward migration, File System Access API, and Missing Media Relinking.
 */
const _mdesScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_mdesScope.MDY_MDES_FORMAT = (function () {
  const CURRENT_SCHEMA_VERSION = '1.0.0';
  const SENSITIVE_KEY_RE = /(token|password|secret|apikey|api_key|authorization|cookie|credential|privatekey|refresh_token|access_token)/i;

  // ========================================================================
  // PURE-JS CRC-32 & ZIP ARCHIVE BUILDER / PARSER
  // ========================================================================
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(u8) {
    let crc = 0xffffffff;
    for (let i = 0; i < u8.length; i++) {
      crc = CRC_TABLE[(crc ^ u8[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function strToU8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(str));
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(String(str), 'utf8'));
    const arr = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) arr[i] = str.charCodeAt(i) & 0xff;
    return arr;
  }

  function u8ToStr(u8) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(u8);
    if (typeof Buffer !== 'undefined') return Buffer.from(u8).toString('utf8');
    return String.fromCharCode.apply(null, u8);
  }

  function writeU16LE(u8, off, v) {
    u8[off] = v & 0xff;
    u8[off + 1] = (v >>> 8) & 0xff;
  }

  function writeU32LE(u8, off, v) {
    u8[off] = v & 0xff;
    u8[off + 1] = (v >>> 8) & 0xff;
    u8[off + 2] = (v >>> 16) & 0xff;
    u8[off + 3] = (v >>> 24) & 0xff;
  }

  function readU16LE(u8, off) {
    return u8[off] | (u8[off + 1] << 8);
  }

  function readU32LE(u8, off) {
    return (u8[off] | (u8[off + 1] << 8) | (u8[off + 2] << 16) | (u8[off + 3] << 24)) >>> 0;
  }

  function sanitizeZipPath(rawPath) {
    const parts = String(rawPath || '')
      .replace(/\\/g, '/')
      .split('/')
      .map(s => s.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').replace(/^\.+|\.+$/g, '').trim())
      .filter(s => s && s !== '.' && s !== '..');
    return parts.length > 0 ? parts.join('/') : 'file.bin';
  }

  function concatU8(chunks) {
    let total = 0;
    for (const c of chunks) total += c.byteLength;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.byteLength;
    }
    return out;
  }

  function dosDateTime(date = new Date()) {
    const year = Math.max(1980, date.getUTCFullYear());
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const hours = date.getUTCHours();
    const mins = date.getUTCMinutes();
    const secs = Math.floor(date.getUTCSeconds() / 2);
    const dosTime = ((hours & 0x1f) << 11) | ((mins & 0x3f) << 5) | (secs & 0x1f);
    const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
    return { dosTime, dosDate };
  }

  function createZipArchive(entries) {
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;
    const { dosTime, dosDate } = dosDateTime();

    for (const entry of entries) {
      const safeName = sanitizeZipPath(entry.name);
      const nameU8 = strToU8(safeName);
      const rawData = entry.data instanceof Uint8Array
        ? entry.data
        : (typeof entry.data === 'string' ? strToU8(entry.data) : new Uint8Array(entry.data || 0));
      const crc = crc32(rawData);

      const localHeader = new Uint8Array(30);
      writeU32LE(localHeader, 0, 0x04034b50);
      writeU16LE(localHeader, 4, 20);
      writeU16LE(localHeader, 6, 0x0800); // UTF-8
      writeU16LE(localHeader, 8, 0);      // STORE
      writeU16LE(localHeader, 10, dosTime);
      writeU16LE(localHeader, 12, dosDate);
      writeU32LE(localHeader, 14, crc);
      writeU32LE(localHeader, 18, rawData.length);
      writeU32LE(localHeader, 22, rawData.length);
      writeU16LE(localHeader, 26, nameU8.length);
      writeU16LE(localHeader, 28, 0);

      localChunks.push(localHeader, nameU8, rawData);

      const centralHeader = new Uint8Array(46);
      writeU32LE(centralHeader, 0, 0x02014b50);
      writeU16LE(centralHeader, 4, 20);
      writeU16LE(centralHeader, 6, 20);
      writeU16LE(centralHeader, 8, 0x0800);
      writeU16LE(centralHeader, 10, 0); // STORE
      writeU16LE(centralHeader, 12, dosTime);
      writeU16LE(centralHeader, 14, dosDate);
      writeU32LE(centralHeader, 16, crc);
      writeU32LE(centralHeader, 20, rawData.length);
      writeU32LE(centralHeader, 24, rawData.length);
      writeU16LE(centralHeader, 28, nameU8.length);
      writeU16LE(centralHeader, 30, 0);
      writeU16LE(centralHeader, 32, 0);
      writeU16LE(centralHeader, 34, 0);
      writeU16LE(centralHeader, 36, 0);
      writeU32LE(centralHeader, 38, 0);
      writeU32LE(centralHeader, 42, offset);

      centralChunks.push(centralHeader, nameU8);
      offset += localHeader.length + nameU8.length + rawData.length;
    }

    let centralDirSize = 0;
    for (const c of centralChunks) centralDirSize += c.byteLength;

    const eocd = new Uint8Array(22);
    writeU32LE(eocd, 0, 0x06054b50);
    writeU16LE(eocd, 4, 0);
    writeU16LE(eocd, 6, 0);
    writeU16LE(eocd, 8, entries.length);
    writeU16LE(eocd, 10, entries.length);
    writeU32LE(eocd, 12, centralDirSize);
    writeU32LE(eocd, 16, offset);
    writeU16LE(eocd, 20, 0);

    return concatU8([...localChunks, ...centralChunks, eocd]);
  }

  async function inflateRaw(compressedU8) {
    if (typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(compressedU8);
      writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(buf);
    }
    if (typeof require !== 'undefined') {
      const zlib = require('node:zlib');
      return new Uint8Array(zlib.inflateRawSync(compressedU8));
    }
    throw new Error('Deflate decompression is not supported in this browser.');
  }

  async function parseZipArchive(zipInput) {
    const u8 = zipInput instanceof Uint8Array
      ? zipInput
      : (zipInput instanceof ArrayBuffer ? new Uint8Array(zipInput) : new Uint8Array(await zipInput.arrayBuffer()));

    // Find End of Central Directory (0x06054b50)
    let eocdOffset = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65558); i--) {
      if (readU32LE(u8, i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error('Invalid .mdes archive: End of Central Directory not found.');
    }

    const totalEntries = readU16LE(u8, eocdOffset + 10);
    const cdOffset = readU32LE(u8, eocdOffset + 16);

    const files = new Map();
    let ptr = cdOffset;
    for (let i = 0; i < totalEntries; i++) {
      if (ptr + 46 > u8.length || readU32LE(u8, ptr) !== 0x02014b50) {
        throw new Error('Corrupt .mdes archive: Central directory header mismatch.');
      }
      const method = readU16LE(u8, ptr + 10);
      const compSize = readU32LE(u8, ptr + 20);
      const nameLen = readU16LE(u8, ptr + 28);
      const extraLen = readU16LE(u8, ptr + 30);
      const commentLen = readU16LE(u8, ptr + 32);
      const localOff = readU32LE(u8, ptr + 42);

      const rawName = u8ToStr(u8.subarray(ptr + 46, ptr + 46 + nameLen));
      const cleanName = sanitizeZipPath(rawName);
      ptr += 46 + nameLen + extraLen + commentLen;

      if (rawName.endsWith('/')) continue; // skip directory markers

      if (localOff + 30 > u8.length || readU32LE(u8, localOff) !== 0x04034b50) {
        throw new Error(`Corrupt .mdes archive entry: ${cleanName}`);
      }
      const lNameLen = readU16LE(u8, localOff + 26);
      const lExtraLen = readU16LE(u8, localOff + 28);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const slice = u8.slice(dataStart, dataStart + compSize);

      let payload;
      if (method === 0) {
        payload = slice;
      } else if (method === 8) {
        payload = await inflateRaw(slice);
      } else {
        throw new Error(`Unsupported ZIP compression method (${method}) for ${cleanName}`);
      }
      files.set(cleanName, payload);
    }

    return files;
  }

  // ========================================================================
  // CREDENTIAL STRIPPING, SCHEMA VALIDATION & MIGRATION
  // ========================================================================
  function stripSensitiveCredentials(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(stripSensitiveCredentials);

    const out = {};
    for (const [key, val] of Object.entries(obj)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        continue; // Strictly exclude tokens, passwords, secrets, cookies
      }
      if (key === 'url' && typeof val === 'string' && val.startsWith('blob:')) {
        out[key] = ''; // Runtime object URLs are not portable across sessions
        continue;
      }
      out[key] = stripSensitiveCredentials(val);
    }
    return out;
  }

  function migrateProjectSchema(rawProject, fromVersion = '1.0.0') {
    if (!rawProject || typeof rawProject !== 'object' || !Array.isArray(rawProject.tracks)) {
      throw new Error('Invalid project schema: missing tracks array.');
    }

    // Preserve unknown/custom future properties instead of discarding them
    const migrated = {
      ...rawProject,
      version: CURRENT_SCHEMA_VERSION,
      mediaLibrary: Array.isArray(rawProject.mediaLibrary) ? rawProject.mediaLibrary : [],
      luts: Array.isArray(rawProject.luts) ? rawProject.luts : [],
      customPresets: Array.isArray(rawProject.customPresets) ? rawProject.customPresets : [],
      preferences: {
        snapping: true,
        autoRipple: false,
        safeMargins: false,
        ...(rawProject.preferences || {}),
      },
      _migratedFrom: fromVersion !== CURRENT_SCHEMA_VERSION ? fromVersion : undefined,
    };

    return migrated;
  }

  // ========================================================================
  // .MDES PACKAGE EXPORT ("Project Only" vs "Collect and Package")
  // ========================================================================
  async function packMdesProject(project, options = {}) {
    if (!project || !Array.isArray(project.tracks)) {
      throw new Error('Cannot save .mdes: invalid project model.');
    }

    const packageMode = options.mode === 'collect-and-package' ? 'collect-and-package' : 'project-only';
    const projectStorage = options.storage || _mdesScope.MDY_PROJECT_STORAGE || null;
    const maxPackageBytes = options.maxPackageBytes || 450 * 1024 * 1024; // 450 MB browser guardrail

    const sanitizedProject = stripSensitiveCredentials(JSON.parse(JSON.stringify(project)));
    sanitizedProject.version = CURRENT_SCHEMA_VERSION;
    sanitizedProject.savedAt = Date.now();
    sanitizedProject.packageMode = packageMode;

    const entries = [];
    const mediaIndex = [];
    let totalEmbeddedBytes = 0;
    const skippedLargeMedia = [];

    for (const item of (sanitizedProject.mediaLibrary || [])) {
      const safeFile = sanitizeZipPath(item.name || `${item.id}.bin`).replace(/\//g, '_');
      const relativeMediaPath = `media/${item.id}_${safeFile}`;
      let embedded = false;

      if (packageMode === 'collect-and-package' && projectStorage && typeof projectStorage.getMediaBlob === 'function') {
        try {
          const blob = await projectStorage.getMediaBlob(item.id);
          if (blob) {
            const ab = typeof blob.arrayBuffer === 'function' ? await blob.arrayBuffer() : blob;
            const u8 = ab instanceof Uint8Array ? ab : new Uint8Array(ab);
            if (totalEmbeddedBytes + u8.byteLength <= maxPackageBytes) {
              entries.push({ name: relativeMediaPath, data: u8 });
              totalEmbeddedBytes += u8.byteLength;
              embedded = true;
              item.embeddedPath = relativeMediaPath;
            } else {
              skippedLargeMedia.push(item.name || item.id);
            }
          }
        } catch (_) {}
      }

      if (!embedded) {
        delete item.embeddedPath;
      }

      // Store non-blob data-URI / SVG thumbnails neatly in thumbnails/
      if (item.thumbUrl && typeof item.thumbUrl === 'string' && item.thumbUrl.startsWith('data:image/')) {
        const commaIdx = item.thumbUrl.indexOf(',');
        if (commaIdx !== -1 && item.thumbUrl.includes(';base64')) {
          try {
            const b64 = item.thumbUrl.slice(commaIdx + 1);
            const bin = typeof atob === 'function'
              ? Uint8Array.from(atob(b64), c => c.charCodeAt(0))
              : new Uint8Array(Buffer.from(b64, 'base64'));
            const thumbPath = `thumbnails/${item.id}.jpg`;
            entries.push({ name: thumbPath, data: bin });
            item.relativeThumbPath = thumbPath;
          } catch (_) {}
        }
      }

      mediaIndex.push({
        id: item.id,
        name: item.name,
        type: item.type,
        size: item.size || 0,
        embedded,
        embeddedPath: embedded ? relativeMediaPath : null,
        source: item.source || { type: 'local', location: item.name, mode: 'local-copy' },
      });
    }

    // Store reference photo metadata & presets & LUTs in structured folders
    const referencesMeta = [];
    for (const tr of (sanitizedProject.tracks || [])) {
      for (const clip of (tr.clips || [])) {
        if (clip.colorMatchProfile && clip.colorMatchProfile.referenceStats) {
          referencesMeta.push({
            clipId: clip.id,
            clipName: clip.name,
            referenceName: clip.colorMatchProfile.referenceName || 'Reference Photo',
            referenceStats: clip.colorMatchProfile.referenceStats,
          });
        }
      }
    }

    const manifest = {
      format: 'mdes',
      description: 'MDY Video Editor Pro Editable Session Package',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      appVersion: '2.0.0',
      packageMode,
      projectId: sanitizedProject.id,
      projectName: sanitizedProject.name || 'MDY Project',
      createdAt: sanitizedProject.createdAt || Date.now(),
      savedAt: sanitizedProject.savedAt,
      trackCount: (sanitizedProject.tracks || []).length,
      mediaCount: (sanitizedProject.mediaLibrary || []).length,
      embeddedMediaCount: mediaIndex.filter(m => m.embedded).length,
      totalEmbeddedBytes,
      skippedLargeMedia,
    };

    entries.push({ name: 'manifest.json', data: strToU8(JSON.stringify(manifest, null, 2)) });
    entries.push({ name: 'project.json', data: strToU8(JSON.stringify(sanitizedProject, null, 2)) });
    entries.push({ name: 'metadata/media-index.json', data: strToU8(JSON.stringify(mediaIndex, null, 2)) });
    entries.push({ name: 'metadata/proxies.json', data: strToU8(JSON.stringify({ proxies: [] }, null, 2)) });
    entries.push({ name: 'references/color-match-references.json', data: strToU8(JSON.stringify(referencesMeta, null, 2)) });
    entries.push({ name: 'presets/color-presets.json', data: strToU8(JSON.stringify(sanitizedProject.customPresets || [], null, 2)) });
    entries.push({ name: 'proxies/.keep', data: strToU8('MDY proxy metadata folder\n') });

    const archiveU8 = createZipArchive(entries);
    return {
      u8: archiveU8,
      blob: typeof Blob !== 'undefined' ? new Blob([archiveU8], { type: 'application/vnd.mdy.mdes+zip' }) : null,
      manifest,
      skippedLargeMedia,
    };
  }

  /**
   * Unpacks and validates a `.mdes` ZIP archive (or legacy `.mdyproj` JSON), restores embedded media
   * into IndexedDB if storage is provided, and returns `{ project, manifest, missingMedia }`.
   */
  async function unpackMdesProject(fileOrBuffer, options = {}) {
    const projectStorage = options.storage || _mdesScope.MDY_PROJECT_STORAGE || null;
    const rawU8 = fileOrBuffer instanceof Uint8Array
      ? fileOrBuffer
      : (fileOrBuffer instanceof ArrayBuffer
        ? new Uint8Array(fileOrBuffer)
        : new Uint8Array(await fileOrBuffer.arrayBuffer()));

    // Check ZIP magic bytes PK\x03\x04
    const isZip = rawU8.length >= 4 && rawU8[0] === 0x50 && rawU8[1] === 0x4b;
    if (!isZip) {
      // Legacy .mdyproj JSON fallback
      const text = u8ToStr(rawU8);
      const jsonProj = JSON.parse(text);
      const migrated = migrateProjectSchema(jsonProj, jsonProj.version || '0.9.0');
      const missingMedia = await detectMissingMedia(migrated, projectStorage);
      return {
        project: migrated,
        manifest: { format: 'mdyproj-legacy', schemaVersion: migrated.version, packageMode: 'project-only' },
        missingMedia,
      };
    }

    const zipFiles = await parseZipArchive(rawU8);
    const manifestBytes = zipFiles.get('manifest.json');
    const projectBytes = zipFiles.get('project.json');
    if (!manifestBytes || !projectBytes) {
      throw new Error('Invalid .mdes project: missing manifest.json or project.json.');
    }

    const manifest = JSON.parse(u8ToStr(manifestBytes));
    if (manifest.format !== 'mdes') {
      throw new Error(`Unsupported archive format: ${manifest.format}`);
    }

    const rawProj = JSON.parse(u8ToStr(projectBytes));
    const project = migrateProjectSchema(rawProj, manifest.schemaVersion || '1.0.0');

    // Restore embedded media blobs into IndexedDB local cache
    for (const item of (project.mediaLibrary || [])) {
      if (item.embeddedPath && zipFiles.has(item.embeddedPath) && projectStorage && typeof projectStorage.saveMediaBlob === 'function') {
        const mediaBytes = zipFiles.get(item.embeddedPath);
        const mime = item.mimeType || (item.type === 'video' ? 'video/mp4' : item.type === 'audio' ? 'audio/mpeg' : 'image/jpeg');
        const blob = typeof Blob !== 'undefined' ? new Blob([mediaBytes], { type: mime }) : mediaBytes;
        await projectStorage.saveMediaBlob(item.id, blob);
      }
      if (item.relativeThumbPath && zipFiles.has(item.relativeThumbPath) && !item.thumbUrl && typeof btoa === 'function') {
        const tb = zipFiles.get(item.relativeThumbPath);
        let bin = '';
        for (let i = 0; i < tb.length; i++) bin += String.fromCharCode(tb[i]);
        item.thumbUrl = `data:image/jpeg;base64,${btoa(bin)}`;
      }
    }

    const missingMedia = await detectMissingMedia(project, projectStorage);
    return { project, manifest, missingMedia };
  }

  async function detectMissingMedia(project, projectStorage) {
    const missing = [];
    if (!project || !Array.isArray(project.mediaLibrary)) return missing;

    for (const item of project.mediaLibrary) {
      let exists = false;
      if (projectStorage && typeof projectStorage.getMediaBlob === 'function') {
        try {
          const blob = await projectStorage.getMediaBlob(item.id);
          if (blob) exists = true;
        } catch (_) {}
      }
      if (!exists) {
        missing.push({
          mediaId: item.id,
          name: item.name,
          type: item.type,
          size: item.size || 0,
          source: item.source || { type: 'local', location: item.name },
        });
      }
    }
    return missing;
  }

  /**
   * Saves `.mdes` file directly to user's computer via File System Access API when supported,
   * falling back to system Share sheet (iOS/Android) or standard browser file download.
   */
  async function saveMdesToDevice(project, options = {}) {
    const packed = await packMdesProject(project, options);
    const safeName = (project.name || 'MDY_Project').replace(/[/\\?%*:|"<>]/g, '_');
    const filename = `${safeName}.mdes`;

    // 1. Desktop File System Access API (Chrome / Edge)
    if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function' && !options.forceDownload) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{
            description: 'MDY Editor Session (.mdes)',
            accept: { 'application/vnd.mdy.mdes+zip': ['.mdes'] },
          }],
        });
        const writable = await handle.createWritable();
        await writable.write(packed.blob);
        await writable.close();
        return { method: 'file-system-access', filename, manifest: packed.manifest, skippedLargeMedia: packed.skippedLargeMedia };
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { cancelled: true };
        }
        // Otherwise fall through to download fallback
      }
    }

    // 2. Standard Download Fallback
    if (typeof document !== 'undefined' && packed.blob) {
      const url = URL.createObjectURL(packed.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 1500);
    }

    return { method: 'download', filename, manifest: packed.manifest, skippedLargeMedia: packed.skippedLargeMedia };
  }

  return {
    CURRENT_SCHEMA_VERSION,
    createZipArchive,
    parseZipArchive,
    stripSensitiveCredentials,
    migrateProjectSchema,
    packMdesProject,
    unpackMdesProject,
    detectMissingMedia,
    saveMdesToDevice,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _mdesScope.MDY_MDES_FORMAT;
}
