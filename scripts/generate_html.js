'use strict';

/**
 * Helper generator script to compose public/index.html
 * Keeps all original Downloader elements intact while inserting the full
 * 9-category navigation, dedicated studio landing views, tool workspaces,
 * workspace preview lightbox, and studio script tags.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const existingHtmlPath = path.join(ROOT, 'public/index.html');
const originalHtml = fs.readFileSync(existingHtmlPath, 'utf8');

// 1. Build the updated top navigation
const updatedNav = `        <nav class="topnav" aria-label="Primary Navigation">
          <button type="button" class="nav-link active" data-view="home" id="navHome">Home</button>
          <div class="nav-dropdown">
            <button type="button" class="nav-link" data-view="downloader" id="navDownloader">
              <span>Downloader</span>
              <span class="badge-new-pill">PRO</span>
            </button>
            <div class="nav-dropdown-menu">
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.switchCategory('downloader')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg></div>
                <div><span class="mega-menu-title">Social Downloader</span><span class="mega-menu-desc">TikTok, YouTube, IG, X, Reddit</span></div>
              </a>
              <a class="mega-menu-item" onclick="switchView('fetch')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"></path></svg></div>
                <div><span class="mega-menu-title">Downloader Fetch</span><span class="mega-menu-desc">Sniffer for Peachr, HLS, Web video</span></div>
              </a>
            </div>
          </div>
          <div class="nav-dropdown">
            <button type="button" class="nav-link" data-view="video" id="navVideo">Video</button>
            <div class="nav-dropdown-menu">
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('video', 'compress')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 14l-7 7m0 0l-7-7m7 7V3"></path></svg></div>
                <div><span class="mega-menu-title">Video Compressor</span><span class="mega-menu-desc">H.264/H.265/VP9 compression</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('video', 'convert')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"></path></svg></div>
                <div><span class="mega-menu-title">Video Converter</span><span class="mega-menu-desc">MP4, MOV, MKV, WebM</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('video', 'editor')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"></path></svg></div>
                <div><span class="mega-menu-title">Timeline Video Editor</span><span class="mega-menu-desc">Multi-track clips & text overlays</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('video', 'trim')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14.121 14.121L19 19m-7-7l7-7m-7 7l-2.879 2.879M12 12L9.121 9.121m0 5.758a3 3 0 10-4.243 4.243 3 3 0 004.243-4.243zm0-5.758a3 3 0 10-4.243-4.243 3 3 0 004.243 4.243z"></path></svg></div>
                <div><span class="mega-menu-title">Video Trimmer</span><span class="mega-menu-desc">Fast frame-accurate cuts</span></div>
              </a>
            </div>
          </div>
          <div class="nav-dropdown">
            <button type="button" class="nav-link" data-view="audio" id="navAudio">Audio</button>
            <div class="nav-dropdown-menu">
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('audio', 'editor')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3"></path></svg></div>
                <div><span class="mega-menu-title">Waveform Audio Editor</span><span class="mega-menu-desc">Trim, gain, fade & normalize</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('audio', 'extract')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 100-6 3 3 0 000 6z"></path></svg></div>
                <div><span class="mega-menu-title">Extract Audio from Video</span><span class="mega-menu-desc">Rip MP3, WAV, AAC, FLAC</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('audio', 'convert')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg></div>
                <div><span class="mega-menu-title">Audio Converter</span><span class="mega-menu-desc">Convert formats & bitrates</span></div>
              </a>
            </div>
          </div>
          <div class="nav-dropdown">
            <button type="button" class="nav-link" data-view="image" id="navImage">Image</button>
            <div class="nav-dropdown-menu">
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('image', 'compress')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"></path></svg></div>
                <div><span class="mega-menu-title">Image Compressor</span><span class="mega-menu-desc">Split before/after slider</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('image', 'bg_remove')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg></div>
                <div><span class="mega-menu-title">Background Remover</span><span class="mega-menu-desc">Instant alpha transparency</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('image', 'color_picker')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21a4 4 0 01-4-4 4 4 0 014-4c1.1 0 2.05.45 2.73 1.17l5.96-5.96a2 2 0 112.83 2.83l-5.96 5.96A4 4 0 017 21z"></path></svg></div>
                <div><span class="mega-menu-title">Color Picker & Palette</span><span class="mega-menu-desc">Extract dominant hex colors</span></div>
              </a>
            </div>
          </div>
          <div class="nav-dropdown">
            <button type="button" class="nav-link" data-view="media-tools" id="navMediaTools">Media Tools</button>
            <div class="nav-dropdown-menu">
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('media-tools', 'thumbnail')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path></svg></div>
                <div><span class="mega-menu-title">Thumbnail Canvas Editor</span><span class="mega-menu-desc">YouTube, TikTok, IG presets</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('media-tools', 'gif')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"></path></svg></div>
                <div><span class="mega-menu-title">GIF Studio & Maker</span><span class="mega-menu-desc">Compress, speed, frame extract</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('media-tools', 'aspect')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"></path></svg></div>
                <div><span class="mega-menu-title">Aspect Ratio Calculator</span><span class="mega-menu-desc">16:9, 9:16, 1:1 dimension scaler</span></div>
              </a>
            </div>
          </div>
          <div class="nav-dropdown">
            <button type="button" class="nav-link" data-view="pdf" id="navPdf">PDF & Docs</button>
            <div class="nav-dropdown-menu">
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('pdf', 'compress')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"></path></svg></div>
                <div><span class="mega-menu-title">PDF Tools</span><span class="mega-menu-desc">Compress, merge, watermark</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('pdf', 'docx')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path></svg></div>
                <div><span class="mega-menu-title">Document Converter</span><span class="mega-menu-desc">DOCX to TXT, CSV to Table</span></div>
              </a>
            </div>
          </div>
          <div class="nav-dropdown">
            <button type="button" class="nav-link" data-view="file-tools" id="navFileTools">File Tools</button>
            <div class="nav-dropdown-menu">
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('file-tools', 'zip')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4"></path></svg></div>
                <div><span class="mega-menu-title">ZIP Creator & Inspector</span><span class="mega-menu-desc">Pure JS safe PKZip unpacker</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('file-tools', 'hash')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"></path></svg></div>
                <div><span class="mega-menu-title">Hash Generator (SHA-256)</span><span class="mega-menu-desc">SHA-256, SHA-512, MD5, CRC32</span></div>
              </a>
              <a class="mega-menu-item" onclick="window.MDY_STUDIO.openTool('file-tools', 'json')">
                <div class="mega-menu-icon"><svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"></path></svg></div>
                <div><span class="mega-menu-title">Developer Utilities</span><span class="mega-menu-desc">JSON, Base64, Diff, Hex viewer</span></div>
              </a>
            </div>
          </div>
          <button type="button" class="nav-link" data-view="workspace" id="navWorkspace">
            <span>Workspace</span>
            <span class="studio-tag studio-tag-blue text-[10px] ml-1">CONSOLE</span>
          </button>
          <button type="button" class="nav-link" data-view="history" id="navHistory" title="Download History">
            <span>History</span>
            <span class="nav-count hidden" id="historyCountBadge">0</span>
          </button>
          <button type="button" class="nav-link" data-view="settings" id="navSettings" title="Preferences">Settings</button>
        </nav>`;

// Replace old topnav
let newHtml = originalHtml.replace(/<nav class="topnav" aria-label="Primary Navigation">[\s\S]*?<\/nav>/, updatedNav);

// 2. Read new studio category sections template
const studioViews = fs.readFileSync(path.join(__dirname, 'studio_views.html'), 'utf8');

// Insert studio views before '</main>'
newHtml = newHtml.replace('    </main>', `${studioViews}\n    </main>`);

// 3. Add workspace preview modal & toast container before '<!-- FLOATING DOWNLOAD PANEL -->'
const modalsHtml = `    <!-- WORKSPACE FILE PREVIEW LIGHTBOX MODAL -->
    <div class="photo-lightbox-modal hidden" id="workspacePreviewModal" role="dialog" aria-modal="true" aria-label="Workspace Preview">
      <div class="lightbox-backdrop" onclick="window.MDY_WORKSPACE.closePreview()"></div>
      <div class="lightbox-container" style="max-width: 860px; width: 92%;">
        <div class="lightbox-header">
          <div class="font-bold text-white text-sm" id="previewModalTitle">Preview</div>
          <button type="button" class="lightbox-close-btn" onclick="window.MDY_WORKSPACE.closePreview()" aria-label="Close preview">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div class="lightbox-body" id="previewModalContent" style="padding: 16px;">
          <!-- Dynamically populated video/audio/image/text preview -->
        </div>
      </div>
    </div>

    <!-- TOAST CONTAINER -->
    <div id="studioToastContainer" class="studio-toast-container"></div>
`;
newHtml = newHtml.replace('    <!-- FLOATING DOWNLOAD PANEL -->', `${modalsHtml}\n    <!-- FLOATING DOWNLOAD PANEL -->`);

// 4. Update script imports at the bottom
const scriptTags = `  <script src="/js/studio-core.js?v=20261105-v9"></script>
  <script src="/js/video-studio.js?v=20261105-v9"></script>
  <script src="/js/audio-studio.js?v=20261105-v9"></script>
  <script src="/js/image-studio.js?v=20261105-v9"></script>
  <script src="/js/media-tools.js?v=20261105-v9"></script>
  <script src="/js/pdf-documents.js?v=20261105-v9"></script>
  <script src="/js/file-tools.js?v=20261105-v9"></script>
  <script src="/js/workspace.js?v=20261105-v9"></script>
  <script src="/app.js?v=20261105-v9" defer></script>`;

newHtml = newHtml.replace(/<script src="\/app\.js\?v=[^"]*" defer><\/script>/, scriptTags);

// Write to index.html
fs.writeFileSync(existingHtmlPath, newHtml, 'utf8');
console.log('Successfully updated public/index.html with full 9-category Media Studio architecture!');
