/**
 * MDY All-in-One Media Studio — Client-Side Router & Zoom-Slider Transition Engine
 * 
 * Provides:
 * 1. Declarative URL-to-View & Tool mapping
 * 2. Real Browser History support (pushState, replaceState, popstate)
 * 3. Cinematic Zoom-Slider Page Transitions
 * 4. Automatic Link Click Interception & Active Nav Sync
 * 5. Dynamic Document Title & Metadata Updates
 */

(function (window) {
  'use strict';

  const ROUTES = {
    '/': {
      view: 'home',
      category: 'downloader',
      title: 'Tiksavegram - Media Downloader',
      description: 'Professional media processing and high-speed social downloader in your browser.'
    },
    '/downloader': {
      view: 'home',
      category: 'downloader',
      title: 'Media Downloader — Tiksavegram',
      description: 'Download media from TikTok, Instagram, YouTube, X, Reddit, and more.'
    },
    '/terapikpak-downloader': {
      view: 'terapikpak',
      category: 'terapikpak',
      title: 'TerapikPak Downloader — Tiksavegram',
      description: 'Dedicated PikPak & TeraBox cloud storage browser, folder navigator, and high-speed media downloader.'
    },
    '/fetch-media': {
      view: 'fetch',
      category: 'fetch',
      title: 'Downloader Fetch (Media Sniffer) — Tiksavegram',
      description: 'Universal media sniffer for Peachr.tv, RedGIFs, SpankBang, Pornhub, 1024Tera, and web streams.'
    },

    // Video Studio
    '/video': {
      view: 'video',
      category: 'video',
      title: 'Video Studio — MDY',
      description: 'Compress, convert, edit, crop, and upscale videos.'
    },
    '/video/compressor': {
      view: 'video',
      category: 'video',
      tool: 'compress',
      title: 'Video Compressor — MDY Video Studio'
    },
    '/video/converter': {
      view: 'video',
      category: 'video',
      tool: 'convert',
      title: 'Video Converter — MDY Video Studio'
    },
    '/video/videostudio': {
      view: 'video',
      category: 'video',
      tool: 'editor',
      immersive: true,
      title: 'MDY Video Studio — Professional NLE',
      description: 'Adobe Premiere Pro & DaVinci Resolve inspired local-first multi-track NLE studio.'
    },
    '/video/editor': {
      view: 'video',
      category: 'video',
      tool: 'editor',
      immersive: true,
      title: 'MDY Video Studio — Professional NLE'
    },
    '/video/trimmer': {
      view: 'video',
      category: 'video',
      tool: 'trim',
      title: 'Video Trimmer — MDY Video Studio'
    },
    '/video/merger': {
      view: 'video',
      category: 'video',
      tool: 'merge',
      title: 'Video Merger — MDY Video Studio'
    },
    '/video/cropper': {
      view: 'video',
      category: 'video',
      tool: 'crop',
      title: 'Video Cropper — MDY Video Studio'
    },
    '/video/rotator': {
      view: 'video',
      category: 'video',
      tool: 'rotate',
      title: 'Video Rotator — MDY Video Studio'
    },
    '/video/speed': {
      view: 'video',
      category: 'video',
      tool: 'speed',
      title: 'Video Speed Changer — MDY Video Studio'
    },
    '/video/mute': {
      view: 'video',
      category: 'video',
      tool: 'mute',
      title: 'Video Mute — MDY Video Studio'
    },
    '/video/to-gif': {
      view: 'video',
      category: 'video',
      tool: 'to_gif',
      title: 'Video to GIF — MDY Video Studio'
    },

    // Audio Studio
    '/audio': {
      view: 'audio',
      category: 'audio',
      title: 'Audio Studio — MDY',
      description: 'Waveform audio editing, format conversion, and vocal/soundtrack extraction.'
    },
    '/audio/converter': {
      view: 'audio',
      category: 'audio',
      tool: 'convert',
      title: 'Audio Converter — MDY Audio Studio'
    },
    '/audio/compressor': {
      view: 'audio',
      category: 'audio',
      tool: 'compress',
      title: 'Audio Compressor — MDY Audio Studio'
    },
    '/audio/editor': {
      view: 'audio',
      category: 'audio',
      tool: 'editor',
      title: 'Waveform Audio Editor — MDY Audio Studio'
    },
    '/audio/trimmer': {
      view: 'audio',
      category: 'audio',
      tool: 'trim',
      title: 'Audio Trimmer — MDY Audio Studio'
    },
    '/audio/merger': {
      view: 'audio',
      category: 'audio',
      tool: 'merge',
      title: 'Audio Merger — MDY Audio Studio'
    },
    '/audio/extractor': {
      view: 'audio',
      category: 'audio',
      tool: 'extract',
      title: 'Extract Audio from Video — MDY Audio Studio'
    },

    // Image Studio
    '/image': {
      view: 'image',
      category: 'image',
      title: 'Image Studio — MDY',
      description: 'Split compare image compression, background removal, and palette extraction.'
    },
    '/image/compressor': {
      view: 'image',
      category: 'image',
      tool: 'compress',
      title: 'Image Compressor — MDY Image Studio'
    },
    '/image/converter': {
      view: 'image',
      category: 'image',
      tool: 'convert',
      title: 'Image Converter — MDY Image Studio'
    },
    '/image/resizer': {
      view: 'image',
      category: 'image',
      tool: 'resize',
      title: 'Image Resizer — MDY Image Studio'
    },
    '/image/cropper': {
      view: 'image',
      category: 'image',
      tool: 'crop',
      title: 'Image Cropper — MDY Image Studio'
    },
    '/image/upscaler': {
      view: 'image',
      category: 'image',
      tool: 'upscale',
      title: 'Image Upscaler — MDY Image Studio'
    },
    '/image/background-remover': {
      view: 'image',
      category: 'image',
      tool: 'bg_remove',
      title: 'Background Remover — MDY Image Studio'
    },
    '/image/color-picker': {
      view: 'image',
      category: 'image',
      tool: 'color_picker',
      title: 'Color Picker & Palette — MDY Image Studio'
    },
    '/image/exif': {
      view: 'image',
      category: 'image',
      tool: 'exif',
      title: 'EXIF Metadata Remover — MDY Image Studio'
    },

    // Media Tools
    '/media-tools': {
      view: 'media-tools',
      category: 'media-tools',
      title: 'Media Tools Studio — MDY',
      description: 'Custom thumbnail creator, GIF tools, contact sheet, and aspect ratio solver.'
    },
    '/media-tools/gif-maker': {
      view: 'media-tools',
      category: 'media-tools',
      tool: 'gif',
      title: 'GIF Maker & Studio — MDY Media Tools'
    },
    '/media-tools/gif-compressor': {
      view: 'media-tools',
      category: 'media-tools',
      tool: 'gif',
      title: 'GIF Compressor — MDY Media Tools'
    },
    '/media-tools/thumbnail-generator': {
      view: 'media-tools',
      category: 'media-tools',
      tool: 'thumbnail',
      title: 'Thumbnail Canvas Editor — MDY Media Tools'
    },
    '/media-tools/metadata-viewer': {
      view: 'media-tools',
      category: 'media-tools',
      tool: 'inspector',
      title: 'Media Metadata Inspector — MDY Media Tools'
    },
    '/media-tools/media-inspector': {
      view: 'media-tools',
      category: 'media-tools',
      tool: 'inspector',
      title: 'Unified Media Inspector — MDY Media Tools'
    },
    '/media-tools/aspect-ratio': {
      view: 'media-tools',
      category: 'media-tools',
      tool: 'aspect',
      title: 'Aspect Ratio Calculator — MDY Media Tools'
    },
    '/media-tools/contact-sheet': {
      view: 'media-tools',
      category: 'media-tools',
      tool: 'contact_sheet',
      title: 'Contact Sheet Generator — MDY Media Tools'
    },

    // PDF & Documents
    '/pdf-documents': {
      view: 'pdf',
      category: 'pdf',
      title: 'PDF & Documents — MDY',
      description: 'PDF compressor, watermark, text extraction, images to PDF, and DOCX parser.'
    },
    '/pdf-documents/compressor': {
      view: 'pdf',
      category: 'pdf',
      tool: 'compress',
      title: 'PDF Watermark & Compressor — MDY'
    },
    '/pdf-documents/merger': {
      view: 'pdf',
      category: 'pdf',
      tool: 'compress',
      title: 'PDF Merger — MDY'
    },
    '/pdf-documents/splitter': {
      view: 'pdf',
      category: 'pdf',
      tool: 'compress',
      title: 'PDF Splitter — MDY'
    },
    '/pdf-documents/converter': {
      view: 'pdf',
      category: 'pdf',
      tool: 'docx',
      title: 'DOCX Document Converter — MDY'
    },
    '/pdf-documents/pdf-to-word': {
      view: 'pdf',
      category: 'pdf',
      tool: 'docx',
      title: 'DOCX XML Word Extractor — MDY'
    },

    // File Tools
    '/file-tools': {
      view: 'file-tools',
      category: 'file-tools',
      title: 'File Tools & Utilities — MDY',
      description: 'Safe in-browser ZIP unpacker, SHA-256 hash generator, JSON formatter, and hex viewer.'
    },
    '/file-tools/zip': {
      view: 'file-tools',
      category: 'file-tools',
      tool: 'zip',
      title: 'ZIP Archive Studio — MDY File Tools'
    },
    '/file-tools/json-formatter': {
      view: 'file-tools',
      category: 'file-tools',
      tool: 'json',
      title: 'JSON Formatter & Validator — MDY File Tools'
    },
    '/file-tools/hash-generator': {
      view: 'file-tools',
      category: 'file-tools',
      tool: 'hash',
      title: 'Hash Generator (SHA-256) — MDY File Tools'
    },
    '/file-tools/file-inspector': {
      view: 'file-tools',
      category: 'file-tools',
      tool: 'calc',
      title: 'File Size & Speed Estimator — MDY File Tools'
    },

    // Workspace & History
    '/workspace': {
      view: 'workspace',
      category: 'workspace',
      title: 'Workspace Console — MDY',
      description: 'Central workspace console for uploaded media, active jobs, and batch downloads.'
    },
    '/downloads': {
      view: 'history',
      category: 'history',
      title: 'Download History — MDY'
    },
    '/history': {
      view: 'history',
      category: 'history',
      title: 'Download History — MDY'
    },
    '/ai-clip-studio': {
      view: 'ai-clip-studio',
      category: 'ai-clip-studio',
      title: 'AI Clip Studio — MDY.web.id',
      description: 'AI-powered short-form video clipping, Auto Hook, Auto Clip, Auto Subtitle, smart 9:16 reframing, and multi-track editor.'
    },
    '/settings/ai': {
      view: 'ai-settings',
      category: 'ai-settings',
      title: 'AI Provider Settings (BYOK) — MDY.web.id',
      description: 'Configure your own Google Gemini, OpenAI, Anthropic Claude, DeepSeek, or Custom OpenAI-compatible API keys.'
    },
    '/settings': {
      view: 'settings',
      category: 'settings',
      title: 'Settings & Preferences — MDY'
    }
  };

  const MDY_ROUTER = {
    currentPath: '/',
    isTransitioning: false,
    historyStack: [],

    init() {
      // 1. Intercept all internal links
      document.addEventListener('click', (e) => {
        const target = e.target.closest('a[href], button[data-route]');
        if (!target) return;

        // Never intercept file downloads or new tab links
        if (target.hasAttribute('download') || target.getAttribute('target') === '_blank') return;

        let href = target.getAttribute('href') || target.getAttribute('data-route');
        if (!href) return;

        // Skip non-HTTP / external / mailto / anchor hash links
        if (href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return;
        if (href.startsWith('#')) return;

        // Never intercept API routes, static assets, or media stream downloads
        if (href.startsWith('/api/') || href.startsWith('/assets/') || href.startsWith('/storage/')) return;

        // Check if external link
        try {
          const parsed = new URL(href, window.location.origin);
          if (parsed.origin !== window.location.origin) return; // external
          if (parsed.pathname.startsWith('/api/')) return;
          href = parsed.pathname;
        } catch (_) {}

        // If internal route exists or starts with slash
        if (href.startsWith('/')) {
          e.preventDefault();
          this.navigate(href);
        }
      });

      // 2. Handle Browser Back & Forward buttons
      window.addEventListener('popstate', (e) => {
        this.resolveRoute(window.location.pathname, false, true);
      });

      // 3. Setup Mobile Category Bar Touch & Drag momentum
      this.initMobileCategoryScroll();

      // 4. Resolve initial URL on page load
      const initialPath = window.location.pathname || '/';
      this.resolveRoute(initialPath, true, false);
    },

    /**
     * Initializes drag-to-scroll & momentum for mobile category bar
     */
    initMobileCategoryScroll() {
      const scrollEl = document.getElementById('mobileCategoryScroll');
      if (!scrollEl) return;

      let isDown = false;
      let startX = 0;
      let scrollLeft = 0;
      let dragged = false;

      scrollEl.addEventListener('mousedown', (e) => {
        isDown = true;
        dragged = false;
        startX = e.pageX - scrollEl.offsetLeft;
        scrollLeft = scrollEl.scrollLeft;
      });

      window.addEventListener('mouseup', () => {
        isDown = false;
      });

      scrollEl.addEventListener('mousemove', (e) => {
        if (!isDown) return;
        e.preventDefault();
        const x = e.pageX - scrollEl.offsetLeft;
        const walk = (x - startX) * 1.6;
        if (Math.abs(walk) > 5) {
          dragged = true;
        }
        scrollEl.scrollLeft = scrollLeft - walk;
      });

      scrollEl.addEventListener('click', (e) => {
        if (dragged) {
          e.preventDefault();
          e.stopImmediatePropagation();
          dragged = false;
        }
      }, true);
    },

    /**
     * Programmatic navigation to a path.
     */
    navigate(path, replace = false) {
      if (this.currentPath === path && !replace) return;
      if (this.isTransitioning) return;

      if (replace) {
        window.history.replaceState(null, '', path);
      } else {
        window.history.pushState(null, '', path);
      }

      this.resolveRoute(path, false, false);
    },

    /**
     * Resolve and transition to route matching the given path.
     */
    resolveRoute(rawPath, isInitial = false, isPopState = false) {
      // Normalize path: lowercase, strip trailing slash except root
      let cleanPath = rawPath.toLowerCase().trim();
      if (cleanPath.length > 1 && cleanPath.endsWith('/')) {
        cleanPath = cleanPath.slice(0, -1);
      }

      // Check exact route or fallback to prefix match
      let route = ROUTES[cleanPath];
      if (!route) {
        // Fallback checks
        if (cleanPath.startsWith('/ai-clip-studio')) route = ROUTES['/ai-clip-studio'];
        else if (cleanPath.startsWith('/settings/ai')) route = ROUTES['/settings/ai'];
        else if (cleanPath.startsWith('/settings')) route = ROUTES['/settings'];
        else if (cleanPath.startsWith('/video')) route = ROUTES['/video'];
        else if (cleanPath.startsWith('/audio')) route = ROUTES['/audio'];
        else if (cleanPath.startsWith('/image')) route = ROUTES['/image'];
        else if (cleanPath.startsWith('/media-tools')) route = ROUTES['/media-tools'];
        else if (cleanPath.startsWith('/pdf-documents') || cleanPath.startsWith('/pdf')) route = ROUTES['/pdf-documents'];
        else if (cleanPath.startsWith('/file-tools')) route = ROUTES['/file-tools'];
        else if (cleanPath.startsWith('/workspace')) route = ROUTES['/workspace'];
        else if (cleanPath.startsWith('/downloader')) route = ROUTES['/downloader'];
        else if (cleanPath.startsWith('/fetch-media')) route = ROUTES['/fetch-media'];
        else if (cleanPath.startsWith('/downloads') || cleanPath.startsWith('/history')) route = ROUTES['/downloads'];
        else route = ROUTES['/']; // 404 fallback to Home
      }

      this.currentPath = cleanPath;

      // Execute transition and render
      if (isInitial) {
        this.renderView(route, cleanPath);
      } else {
        this.executeZoomSliderTransition(route, cleanPath, isPopState);
      }
    },

    /**
     * Performs the cinematic Zoom-Slider transition
     */
    executeZoomSliderTransition(route, path, isBack = false) {
      const container = document.querySelector('.main-container');
      if (!container) {
        this.renderView(route, path);
        return;
      }

      // Check prefers-reduced-motion
      const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        container.style.opacity = '0';
        setTimeout(() => {
          this.renderView(route, path);
          window.scrollTo({ top: 0, behavior: 'auto' });
          container.style.opacity = '1';
        }, 120);
        return;
      }

      this.isTransitioning = true;
      const direction = isBack ? 1 : -1;

      // 1. Stage Exit: scale down slightly, shift sideways, subtle blur
      container.classList.remove('page-zoom-enter-active', 'page-zoom-enter');
      container.classList.add('page-zoom-exit');
      container.style.setProperty('--zoom-slide-dir', direction);

      setTimeout(() => {
        // 2. Perform DOM view update at midpoint
        this.renderView(route, path);
        window.scrollTo({ top: 0, behavior: 'auto' });

        // 3. Stage Enter: scale in from opposite side, remove blur
        container.classList.remove('page-zoom-exit');
        container.classList.add('page-zoom-enter');

        // Force reflow
        void container.offsetHeight;

        container.classList.add('page-zoom-enter-active');

        setTimeout(() => {
          container.classList.remove('page-zoom-enter', 'page-zoom-enter-active');
          this.isTransitioning = false;
        }, 340);
      }, 190);
    },

    /**
     * Updates DOM visibility, active nav indicators, and page metadata.
     */
    renderView(route, path) {
      const { view, category, tool, title } = route;

      // 1. Update Document Title
      if (title) document.title = title;

      // 2. Sync Top Navigation Active Classes
      document.querySelectorAll('.topnav .nav-link, .nav-dropdown, .mobile-nav-item, .mobile-cat-pill, .topbar-quick-pill').forEach(btn => {
        const v = btn.dataset.view;
        const c = btn.dataset.category;
        const p = btn.dataset.route || btn.getAttribute('href');

        let isActive = false;
        if (p === path) {
          isActive = true;
        } else if (path === '/' && p === '/') {
          isActive = true;
        } else if (path === '/downloader' && p === '/downloader') {
          isActive = true;
        } else if (category === 'fetch' && (p === '/fetch-media' || v === 'fetch')) {
          isActive = true;
        } else if (category === 'ai-clip-studio' && (p === '/ai-clip-studio' || v === 'ai-clip-studio')) {
          isActive = true;
        } else if (category === 'ai-settings' && (p === '/settings/ai' || v === 'ai-settings')) {
          isActive = true;
        } else if (c && c === category && category !== 'downloader') {
          isActive = true;
        }

        btn.classList.toggle('active', Boolean(isActive));

        if (isActive && btn.classList.contains('mobile-cat-pill')) {
          try {
            btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
          } catch (_) {}
        }
      });

      // 3. Switch Category Views
      const allSections = document.querySelectorAll('.view-section');
      allSections.forEach(sec => {
        let isTarget = false;
        if (view === 'home' && sec.id === 'viewHome') isTarget = true;
        else if (view === 'fetch' && sec.id === 'viewFetch') isTarget = true;
        else if (view === 'ai-clip-studio' && sec.id === 'viewAiClipStudio') isTarget = true;
        else if (view === 'ai-settings' && sec.id === 'viewAiSettings') isTarget = true;
        else if (view === 'downloader' && (sec.id === 'viewDownloader' || sec.id === 'viewHome')) isTarget = true;
        else if (view === 'history' && sec.id === 'viewHistory') isTarget = true;
        else if (view === 'settings' && sec.id === 'viewSettings') isTarget = true;
        else if (sec.dataset.category === category || sec.id === `view${this.capitalize(category)}`) isTarget = true;

        sec.classList.toggle('hidden', !isTarget);
      });

      // 4. Handle Dedicated Studio Tools vs Landing
      const isStudioEditor = Boolean(category === 'video' && tool === 'editor');
      document.body.classList.toggle('ve-studio-active', isStudioEditor);

      if (category && window.MDY_STUDIO) {
        if (tool) {
          window.MDY_STUDIO.openTool(category, tool);
        } else {
          // Show category landing, hide subtools
          const landing = document.getElementById(`landing_${category}`);
          if (landing) landing.classList.remove('hidden');
          const subtools = document.querySelectorAll(`.studio-tool-workspace[data-category="${category}"]`);
          subtools.forEach(t => t.classList.add('hidden'));
        }
      }

      // 5. Special View Initializers & Cleanup
      if (view !== 'ai-clip-studio' && window.MDY_AI_CLIP_STUDIO && typeof window.MDY_AI_CLIP_STUDIO.suspend === 'function') {
        window.MDY_AI_CLIP_STUDIO.suspend();
      }
      if (view === 'ai-clip-studio' && window.MDY_AI_CLIP_STUDIO) {
        window.MDY_AI_CLIP_STUDIO.init();
      }
      if (view === 'ai-settings' && window.MDY_AI_SETTINGS_UI) {
        window.MDY_AI_SETTINGS_UI.init();
      }
      if (view === 'workspace' && window.MDY_WORKSPACE) {
        window.MDY_WORKSPACE.refresh();
      }
    },

    capitalize(str) {
      if (!str) return '';
      return str.charAt(0).toUpperCase() + str.slice(1).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    }
  };

  window.MDY_ROUTER = MDY_ROUTER;

  // Initialize router when DOM is loaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => MDY_ROUTER.init());
  } else {
    MDY_ROUTER.init();
  }
})(window);
