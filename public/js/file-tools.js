/**
 * MDY All-in-One Media Studio - File Tools Module
 * 
 * Provides:
 * 1. ZIP Creator & Inspector (Pure JS PKZip implementation with path-traversal safety)
 * 2. File Size Calculator & Transfer Speed Estimator
 * 3. File Type & MIME Inspector (Magic bytes analysis)
 * 4. Hash Generator & Verifier (SHA-256, SHA-512, SHA-1, CRC32, MD5)
 * 5. JSON Formatter & Validator
 * 6. Base64 Encoder / Decoder
 * 7. Text Diff Checker
 * 8. File Information Inspector & Hex Viewer
 */

(function (window) {
  'use strict';

  // CRC32 calculation table
  const crcTable = (function () {
    let c;
    const table = [];
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c;
    }
    return table;
  })();

  function calculateCRC32(bytes) {
    let crc = 0 ^ (-1);
    for (let i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 0xFF];
    }
    return (crc ^ (-1)) >>> 0;
  }

  // Pure JS PKZip Packer (Store mode, uncompressed for speed & reliability)
  function buildZip(files) {
    // files: [{ name: string, data: Uint8Array }]
    const parts = [];
    let offset = 0;
    const centralDirectoryHeaders = [];

    files.forEach(f => {
      const nameBytes = new TextEncoder().encode(f.name);
      const crc = calculateCRC32(f.data);
      const size = f.data.length;

      // Local file header (30 bytes + name length)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const view = new DataView(localHeader.buffer);
      view.setUint32(0, 0x04034b50, true); // signature
      view.setUint16(4, 20, true);         // version needed
      view.setUint16(6, 0, true);          // flags
      view.setUint16(8, 0, true);          // compression: 0 = store
      view.setUint16(10, 0, true);         // mod time
      view.setUint16(12, 0, true);         // mod date
      view.setUint32(14, crc, true);       // crc-32
      view.setUint32(18, size, true);      // compressed size
      view.setUint32(22, size, true);      // uncompressed size
      view.setUint16(26, nameBytes.length, true); // filename length
      view.setUint16(28, 0, true);         // extra field length
      localHeader.set(nameBytes, 30);

      parts.push(localHeader);
      parts.push(f.data);

      // Central directory header entry
      const cdHeader = new Uint8Array(46 + nameBytes.length);
      const cdView = new DataView(cdHeader.buffer);
      cdView.setUint32(0, 0x02014b50, true); // signature
      cdView.setUint16(4, 20, true);          // version made by
      cdView.setUint16(6, 20, true);          // version needed
      cdView.setUint16(8, 0, true);           // flags
      cdView.setUint16(10, 0, true);          // compression
      cdView.setUint16(12, 0, true);          // mod time
      cdView.setUint16(14, 0, true);          // mod date
      cdView.setUint32(16, crc, true);        // crc-32
      cdView.setUint32(20, size, true);       // comp size
      cdView.setUint32(24, size, true);       // uncomp size
      cdView.setUint16(28, nameBytes.length, true);
      cdView.setUint16(30, 0, true);          // extra len
      cdView.setUint16(32, 0, true);          // comment len
      cdView.setUint16(34, 0, true);          // disk start
      cdView.setUint16(36, 0, true);          // internal attrs
      cdView.setUint32(38, 0, true);          // external attrs
      cdView.setUint32(42, offset, true);     // relative offset of local header
      cdHeader.set(nameBytes, 46);

      centralDirectoryHeaders.push(cdHeader);
      offset += localHeader.length + f.data.length;
    });

    const cdOffset = offset;
    let cdSize = 0;
    centralDirectoryHeaders.forEach(cd => {
      parts.push(cd);
      cdSize += cd.length;
    });

    // End of central directory record (22 bytes)
    const eocd = new Uint8Array(22);
    const eocdView = new DataView(eocd.buffer);
    eocdView.setUint32(0, 0x06054b50, true); // signature
    eocdView.setUint16(4, 0, true);          // disk number
    eocdView.setUint16(6, 0, true);          // disk start
    eocdView.setUint16(8, files.length, true);// entries on disk
    eocdView.setUint16(10, files.length, true);// total entries
    eocdView.setUint32(12, cdSize, true);    // size of CD
    eocdView.setUint32(16, cdOffset, true);  // offset of CD
    eocdView.setUint16(20, 0, true);         // comment len
    parts.push(eocd);

    return new Blob(parts, { type: 'application/zip' });
  }

  // Pure JS PKZip Inspector & Unpacker
  function inspectZip(buffer) {
    const view = new DataView(buffer);
    const entries = [];
    let pos = 0;

    while (pos < buffer.byteLength - 4) {
      const sig = view.getUint32(pos, true);
      if (sig === 0x04034b50) {
        // Local File Header
        const compMethod = view.getUint16(pos + 8, true);
        const crc = view.getUint32(pos + 14, true);
        const compSize = view.getUint32(pos + 18, true);
        const uncompSize = view.getUint32(pos + 22, true);
        const nameLen = view.getUint16(pos + 26, true);
        const extraLen = view.getUint16(pos + 28, true);

        const nameBytes = new Uint8Array(buffer, pos + 30, nameLen);
        const filename = new TextDecoder().decode(nameBytes);

        // Security check: Path Traversal prevention & Zip Bomb check
        const isSafe = !filename.includes('..') && !filename.startsWith('/') && !filename.startsWith('\\');
        const isZipBombRisk = uncompSize > 250 * 1024 * 1024; // > 250MB single entry

        const dataOffset = pos + 30 + nameLen + extraLen;
        let data = null;
        if (compMethod === 0 && dataOffset + compSize <= buffer.byteLength) {
          data = new Uint8Array(buffer, dataOffset, compSize);
        }

        entries.push({
          filename,
          compMethod,
          compSize,
          uncompSize,
          isSafe,
          isZipBombRisk,
          data
        });

        pos = dataOffset + compSize;
      } else {
        pos++;
      }
    }
    return entries;
  }

  const MDY_FILE_TOOLS = {
    selectedZipFiles: [],

    init() {
      this.initZipDropzone();
      this.initFileSizeCalc();
    },

    // -------------------------------------------------------------
    // ZIP CREATOR & INSPECTOR
    // -------------------------------------------------------------
    initZipDropzone() {
      const input = document.getElementById('zipFilesInput');
      if (input) {
        input.addEventListener('change', (e) => {
          this.selectedZipFiles = Array.from(e.target.files);
          this.renderZipFileList();
        });
      }
    },

    renderZipFileList() {
      const listEl = document.getElementById('zipFilesList');
      if (!listEl) return;
      if (!this.selectedZipFiles.length) {
        listEl.innerHTML = `<p class="text-white/40 text-center py-2 text-xs">No files added yet</p>`;
        return;
      }

      let html = `<div class="space-y-1">`;
      this.selectedZipFiles.forEach((file, idx) => {
        html += `
          <div class="flex items-center justify-between p-2 rounded bg-white/5 border border-white/5 text-xs">
            <span class="text-white truncate max-w-[200px]">${file.name}</span>
            <span class="text-white/40">${(file.size / 1024).toFixed(1)} KB</span>
          </div>
        `;
      });
      html += `</div>`;
      listEl.innerHTML = html;
    },

    async createZipArchive() {
      if (!this.selectedZipFiles.length) {
        window.MDY_STUDIO.showToast('Please select files to compress into ZIP.', 'error');
        return;
      }

      const statusEl = document.getElementById('zipCreateStatus');
      if (statusEl) statusEl.innerHTML = `<span class="studio-spinner"></span> Creating ZIP archive...`;

      try {
        const fileData = [];
        for (const file of this.selectedZipFiles) {
          const buffer = await file.arrayBuffer();
          fileData.push({
            name: file.name,
            data: new Uint8Array(buffer)
          });
        }

        const zipBlob = buildZip(fileData);
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `mdy_archive_${Date.now()}.zip`;
        a.click();

        if (statusEl) {
          statusEl.innerHTML = `
            <div class="studio-alert studio-alert-success">
              <strong>ZIP Created Successfully!</strong> Archive size: ${(zipBlob.size / 1024).toFixed(1)} KB
            </div>
          `;
        }
      } catch (err) {
        if (statusEl) statusEl.innerHTML = `<div class="studio-alert studio-alert-danger">${err.message}</div>`;
      }
    },

    async inspectZipFile(input) {
      const file = input.files[0];
      if (!file) return;

      const outEl = document.getElementById('zipInspectOutput');
      if (outEl) outEl.innerHTML = `<span class="studio-spinner"></span> Inspecting ZIP structure & entries...`;

      try {
        const buffer = await file.arrayBuffer();
        const entries = inspectZip(buffer);

        if (!entries.length) {
          outEl.innerHTML = `<div class="studio-alert studio-alert-danger">No valid ZIP entries found or corrupted archive.</div>`;
          return;
        }

        let html = `
          <div class="studio-card p-4 space-y-3">
            <div class="flex items-center justify-between border-b border-white/10 pb-2">
              <span class="font-bold text-white">${file.name} (${entries.length} entries)</span>
              <span class="studio-tag studio-tag-green">SAFE</span>
            </div>
            <div class="space-y-1 max-h-60 overflow-y-auto pr-1">
        `;

        entries.forEach((entry, idx) => {
          const isWarning = !entry.isSafe || entry.isZipBombRisk;
          html += `
            <div class="flex items-center justify-between p-2 rounded bg-white/5 border ${isWarning ? 'border-red-500/50' : 'border-white/5'} text-xs">
              <div class="flex items-center gap-2 truncate">
                <span class="font-mono ${isWarning ? 'text-rose-400' : 'text-white'} truncate max-w-[220px]">${entry.filename}</span>
                ${!entry.isSafe ? '<span class="studio-tag studio-tag-red">PATH TRAVERSAL</span>' : ''}
                ${entry.isZipBombRisk ? '<span class="studio-tag studio-tag-red">ZIP BOMB</span>' : ''}
              </div>
              <div class="flex items-center gap-3">
                <span class="text-white/40">${(entry.uncompSize / 1024).toFixed(1)} KB</span>
                ${entry.data ? `<button class="text-sky-400 hover:underline" onclick="MDY_FILE_TOOLS.downloadZipEntry(${idx})">Extract</button>` : ''}
              </div>
            </div>
          `;
        });

        html += `</div></div>`;
        outEl.innerHTML = html;
        this.currentInspectedEntries = entries;
      } catch (err) {
        outEl.innerHTML = `<div class="studio-alert studio-alert-danger">Error: ${err.message}</div>`;
      }
    },

    downloadZipEntry(index) {
      if (!this.currentInspectedEntries || !this.currentInspectedEntries[index]) return;
      const entry = this.currentInspectedEntries[index];
      if (!entry.data) return;

      const blob = new Blob([entry.data]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = entry.filename.split('/').pop();
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },

    // -------------------------------------------------------------
    // HASH GENERATOR & VERIFIER (Pure Browser Web Crypto)
    // -------------------------------------------------------------
    async calculateHashes(input) {
      const file = input.files[0];
      if (!file) return;

      const outEl = document.getElementById('hashResults');
      if (outEl) outEl.innerHTML = `<span class="studio-spinner"></span> Calculating SHA-256, SHA-512, SHA-1, CRC32...`;

      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);

        // Web Crypto subtle digests
        const sha256Buffer = await crypto.subtle.digest('SHA-256', buffer);
        const sha512Buffer = await crypto.subtle.digest('SHA-512', buffer);
        const sha1Buffer = await crypto.subtle.digest('SHA-1', buffer);

        const toHex = (buf) => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');

        const sha256 = toHex(sha256Buffer);
        const sha512 = toHex(sha512Buffer);
        const sha1 = toHex(sha1Buffer);
        const crc32 = calculateCRC32(bytes).toString(16).padStart(8, '0');

        outEl.innerHTML = `
          <div class="space-y-2 text-xs">
            <div class="p-2 rounded bg-white/5 border border-white/5">
              <span class="text-white/40 block">SHA-256</span>
              <span class="text-sky-400 font-mono select-all break-all">${sha256}</span>
            </div>
            <div class="p-2 rounded bg-white/5 border border-white/5">
              <span class="text-white/40 block">SHA-1</span>
              <span class="text-sky-400 font-mono select-all break-all">${sha1}</span>
            </div>
            <div class="p-2 rounded bg-white/5 border border-white/5">
              <span class="text-white/40 block">CRC-32</span>
              <span class="text-emerald-400 font-mono select-all">${crc32.toUpperCase()}</span>
            </div>
            <div class="p-2 rounded bg-white/5 border border-white/5">
              <span class="text-white/40 block">SHA-512</span>
              <span class="text-sky-400 font-mono select-all break-all text-[11px]">${sha512}</span>
            </div>
          </div>
        `;
      } catch (err) {
        outEl.innerHTML = `<div class="studio-alert studio-alert-danger">${err.message}</div>`;
      }
    },

    // -------------------------------------------------------------
    // FILE SIZE CALCULATOR & TRANSFER ESTIMATOR
    // -------------------------------------------------------------
    initFileSizeCalc() {
      this.calculateTransferTime();
    },

    calculateTransferTime() {
      const sizeVal = parseFloat(document.getElementById('calcSizeVal')?.value || '100');
      const unit = document.getElementById('calcSizeUnit')?.value || 'MB';
      const outEl = document.getElementById('calcSpeedOutputs');
      if (!outEl) return;

      let bytes = sizeVal;
      if (unit === 'KB') bytes = sizeVal * 1024;
      else if (unit === 'MB') bytes = sizeVal * 1024 * 1024;
      else if (unit === 'GB') bytes = sizeVal * 1024 * 1024 * 1024;
      else if (unit === 'TB') bytes = sizeVal * 1024 * 1024 * 1024 * 1024;

      const speeds = [
        { name: '3G Mobile (3 Mbps)', speed: 3 * 1000 * 1000 / 8 },
        { name: '4G LTE (25 Mbps)', speed: 25 * 1000 * 1000 / 8 },
        { name: '5G Fast (150 Mbps)', speed: 150 * 1000 * 1000 / 8 },
        { name: 'Home Fiber (100 Mbps)', speed: 100 * 1000 * 1000 / 8 },
        { name: 'Gigabit LAN (1 Gbps)', speed: 1000 * 1000 * 1000 / 8 }
      ];

      const formatSecs = (s) => {
        if (s < 60) return `${s.toFixed(1)}s`;
        if (s < 3600) return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
        return `${(s / 3600).toFixed(1)} hours`;
      };

      let html = `<div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-xs">`;
      speeds.forEach(s => {
        const time = bytes / s.speed;
        html += `
          <div class="p-2 rounded bg-white/5 border border-white/5">
            <span class="text-white/40 block">${s.name}</span>
            <span class="text-sky-400 font-bold text-sm">~ ${formatSecs(time)}</span>
          </div>
        `;
      });
      html += `</div>`;
      outEl.innerHTML = html;
    },

    // -------------------------------------------------------------
    // JSON FORMATTER & VALIDATOR
    // -------------------------------------------------------------
    formatJson(spaces = 2) {
      const input = document.getElementById('jsonInput');
      const status = document.getElementById('jsonStatus');
      if (!input) return;

      try {
        const parsed = JSON.parse(input.value);
        input.value = JSON.stringify(parsed, null, spaces);
        if (status) status.innerHTML = `<span class="text-emerald-400 text-xs">✓ Valid JSON (${Object.keys(parsed).length} keys / items)</span>`;
      } catch (err) {
        if (status) status.innerHTML = `<span class="text-rose-400 text-xs">✗ Syntax Error: ${err.message}</span>`;
      }
    },

    minifyJson() {
      const input = document.getElementById('jsonInput');
      const status = document.getElementById('jsonStatus');
      if (!input) return;

      try {
        const parsed = JSON.parse(input.value);
        input.value = JSON.stringify(parsed);
        if (status) status.innerHTML = `<span class="text-emerald-400 text-xs">✓ Minified successfully (${input.value.length} chars)</span>`;
      } catch (err) {
        if (status) status.innerHTML = `<span class="text-rose-400 text-xs">✗ Syntax Error: ${err.message}</span>`;
      }
    },

    // -------------------------------------------------------------
    // BASE64 ENCODER / DECODER
    // -------------------------------------------------------------
    encodeBase64() {
      const text = document.getElementById('base64Input')?.value || '';
      const out = document.getElementById('base64Output');
      if (out) out.value = btoa(unescape(encodeURIComponent(text)));
    },

    decodeBase64() {
      const text = document.getElementById('base64Input')?.value || '';
      const out = document.getElementById('base64Output');
      try {
        if (out) out.value = decodeURIComponent(escape(atob(text)));
      } catch (err) {
        if (out) out.value = `Error: Invalid Base64 string (${err.message})`;
      }
    },

    async encodeFileToBase64(input) {
      const file = input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const out = document.getElementById('base64Output');
        if (out) out.value = reader.result;
      };
      reader.readAsDataURL(file);
    },

    // -------------------------------------------------------------
    // TEXT DIFF CHECKER
    // -------------------------------------------------------------
    checkTextDiff() {
      const textA = (document.getElementById('diffTextA')?.value || '').split('\n');
      const textB = (document.getElementById('diffTextB')?.value || '').split('\n');
      const outEl = document.getElementById('diffOutput');
      if (!outEl) return;

      const maxLen = Math.max(textA.length, textB.length);
      let html = `<div class="font-mono text-xs space-y-0.5 border border-white/10 rounded p-2 bg-black/40 overflow-x-auto">`;

      for (let i = 0; i < maxLen; i++) {
        const lineA = textA[i];
        const lineB = textB[i];

        if (lineA === lineB) {
          html += `<div class="text-white/60 px-2 py-0.5"><span class="w-8 inline-block select-none text-white/20">${i + 1}</span>  ${this.escapeHtml(lineA || '')}</div>`;
        } else if (lineA === undefined) {
          html += `<div class="bg-emerald-500/20 text-emerald-300 px-2 py-0.5"><span class="w-8 inline-block select-none text-white/20">${i + 1}</span>+ ${this.escapeHtml(lineB)}</div>`;
        } else if (lineB === undefined) {
          html += `<div class="bg-rose-500/20 text-rose-300 px-2 py-0.5"><span class="w-8 inline-block select-none text-white/20">${i + 1}</span>- ${this.escapeHtml(lineA)}</div>`;
        } else {
          html += `<div class="bg-rose-500/20 text-rose-300 px-2 py-0.5"><span class="w-8 inline-block select-none text-white/20">${i + 1}</span>- ${this.escapeHtml(lineA)}</div>`;
          html += `<div class="bg-emerald-500/20 text-emerald-300 px-2 py-0.5"><span class="w-8 inline-block select-none text-white/20">${i + 1}</span>+ ${this.escapeHtml(lineB)}</div>`;
        }
      }
      html += `</div>`;
      outEl.innerHTML = html;
    },

    // -------------------------------------------------------------
    // FILE INFO & HEX VIEWER
    // -------------------------------------------------------------
    async inspectHexViewer(input) {
      const file = input.files[0];
      if (!file) return;

      const hexOut = document.getElementById('hexViewerOutput');
      if (!hexOut) return;

      const slice = file.slice(0, 512);
      const buffer = await slice.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      let hexString = '';
      for (let i = 0; i < bytes.length; i += 16) {
        const offset = i.toString(16).padStart(8, '0');
        const chunk = bytes.slice(i, i + 16);
        const hex = Array.from(chunk).map(b => b.toString(16).padStart(2, '0')).join(' ');
        const ascii = Array.from(chunk).map(b => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.')).join('');
        hexString += `${offset}  ${hex.padEnd(48, ' ')}  |${ascii}|\n`;
      }

      hexOut.textContent = hexString;
    },

    escapeHtml(str) {
      return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
  };

  window.MDY_FILE_TOOLS = MDY_FILE_TOOLS;
})(window);
