'use strict';

/**
 * Tiksavegram Frontend Application
 * Connects to the real /api/v1/* backend pipeline.
 */

(function () {
  const STORAGE_KEYS = {
    HISTORY: 'tiksavegram_history_v1',
    SETTINGS: 'tiksavegram_settings_v1',
  };

  const DEFAULT_SETTINGS = {
    preferredQuality: 'auto',
    preferredFormat: 'mp4',
    autoDownload: false,
    language: 'en',
    theme: 'light',
  };

  const I18N = {
    en: {
      heroHeadline: 'tiksavegram',
      heroSubheadline: 'Download your media',
      inputPlaceholder: 'Paste your link here...',
      analyze: 'Download',
      analyzing: 'Downloading...',
      prepareDownload: 'Prepare Download',
      downloadFile: 'Download File',
    },
    id: {
      heroHeadline: 'tiksavegram',
      heroSubheadline: 'Download your media',
      inputPlaceholder: 'Tempel link Anda di sini...',
      analyze: 'Download',
      analyzing: 'Menganalisis...',
      prepareDownload: 'Siapkan Unduhan',
      downloadFile: 'Unduh File',
    },
  };

  const state = {
    currentView: 'home',
    settings: loadSettings(),
    history: loadHistory(),
    currentUrl: '',
    media: null,
    tiktokData: null,
    tiktokSelectedQuality: 'fhd',
    currentPhotoSlides: [],
    lightboxCurrentIndex: 0,
    selectedFormat: 'mp4',
    selectedContainerFormat: 'mp4',
    selectedQuality: 'auto',
    activeJobId: null,
    pollTimer: null,
    expiryTimer: null,
  };

  // DOM Elements
  const els = {
    brandLink: document.getElementById('brandLink'),
    navHome: document.getElementById('navHome'),
    navTerapikPak: document.getElementById('navTerapikPak'),
    mobPillTerapikPak: document.getElementById('mobPillTerapikPak'),
    viewTerapikpak: document.getElementById('viewTerapikpak'),
    navFetch: document.getElementById('navFetch'),
    viewFetch: document.getElementById('viewFetch'),
    fetchForm: document.getElementById('fetchForm'),
    fetchUrlInput: document.getElementById('fetchUrlInput'),
    fetchPasteUrlBtn: document.getElementById('fetchPasteUrlBtn'),
    fetchClearUrlBtn: document.getElementById('fetchClearUrlBtn'),
    fetchSubmitBtn: document.getElementById('fetchSubmitBtn'),
    fetchSubmitSpinner: document.getElementById('fetchSubmitSpinner'),
    fetchFormError: document.getElementById('fetchFormError'),
    fetchLoadingBox: document.getElementById('fetchLoadingBox'),
    fetchResultCard: document.getElementById('fetchResultCard'),
    fetchThumbImg: document.getElementById('fetchThumbImg'),
    fetchDurationBadge: document.getElementById('fetchDurationBadge'),
    fetchPlatformBadge: document.getElementById('fetchPlatformBadge'),
    fetchAuthorBadge: document.getElementById('fetchAuthorBadge'),
    fetchMediaTitle: document.getElementById('fetchMediaTitle'),
    fetchVariantsContainer: document.getElementById('fetchVariantsContainer'),
    fetchVideoPlayer: document.getElementById('fetchVideoPlayer'),
    fetchVideoWrapper: document.getElementById('fetchVideoWrapper'),
    navHistory: document.getElementById('navHistory'),
    navSettings: document.getElementById('navSettings'),
    historyCountBadge: document.getElementById('historyCountBadge'),

    viewHome: document.getElementById('viewHome'),
    viewHistory: document.getElementById('viewHistory'),
    viewSettings: document.getElementById('viewSettings'),

    heroHeadline: document.getElementById('heroHeadline'),
    heroSubheadline: document.getElementById('heroSubheadline'),
    analyzeForm: document.getElementById('analyzeForm'),
    urlInput: document.getElementById('urlInput'),
    pasteUrlBtn: document.getElementById('pasteUrlBtn'),
    clearUrlBtn: document.getElementById('clearUrlBtn'),
    analyzeBtn: document.getElementById('analyzeBtn'),
    analyzeBtnText: document.getElementById('analyzeBtnText'),

    analyzingPanel: document.getElementById('analyzingPanel'),
    errorPanel: document.getElementById('errorPanel'),
    errorTitle: document.getElementById('errorTitle'),
    errorCodeBadge: document.getElementById('errorCodeBadge'),
    errorMessage: document.getElementById('errorMessage'),
    errorResetBtn: document.getElementById('errorResetBtn'),

    tiktokWorkspace: document.getElementById('tiktokWorkspace'),
    ttThumbImg: document.getElementById('ttThumbImg'),
    ttThumbFallback: document.getElementById('ttThumbFallback'),
    ttPlatformLabel: document.getElementById('ttPlatformLabel'),
    ttFoundBadge: document.getElementById('ttFoundBadge'),
    ttUsernameDisplay: document.getElementById('ttUsernameDisplay'),
    ttTitleDisplay: document.getElementById('ttTitleDisplay'),
    ttVideoSection: document.getElementById('ttVideoSection'),
    ttQualityOptions: document.getElementById('ttQualityOptions'),
    ttDownloadSelectedBtn: document.getElementById('ttDownloadSelectedBtn'),
    ttDownloadHdBtn: document.getElementById('ttDownloadHdBtn'),
    ttDownloadNormalBtn: document.getElementById('ttDownloadNormalBtn'),
    ttDownloadMp3Btn: document.getElementById('ttDownloadMp3Btn'),
    ttPhotoSection: document.getElementById('ttPhotoSection'),
    ttPhotoCountHint: document.getElementById('ttPhotoCountHint'),
    ttPhotoButtons: document.getElementById('ttPhotoButtons'),
    ttPhotoMediaGrid: document.getElementById('ttPhotoMediaGrid'),
    ttPhotoGlobalActions: document.getElementById('ttPhotoGlobalActions'),
    ttPhotoDownloadZipBtn: document.getElementById('ttPhotoDownloadZipBtn'),
    ttPhotoDownloadMp3Btn: document.getElementById('ttPhotoDownloadMp3Btn'),
    photoLightboxModal: document.getElementById('photoLightboxModal'),
    lightboxBackdrop: document.getElementById('lightboxBackdrop'),
    lightboxCloseBtn: document.getElementById('lightboxCloseBtn'),
    lightboxSlideIndex: document.getElementById('lightboxSlideIndex'),
    lightboxPrevBtn: document.getElementById('lightboxPrevBtn'),
    lightboxNextBtn: document.getElementById('lightboxNextBtn'),
    lightboxImg: document.getElementById('lightboxImg'),
    lightboxVideo: document.getElementById('lightboxVideo'),
    lightboxFooterActions: document.getElementById('lightboxFooterActions'),
    ttDownloadStatusBanner: document.getElementById('ttDownloadStatusBanner'),
    ttStatusLabel: document.getElementById('ttStatusLabel'),
    ttLastFilename: document.getElementById('ttLastFilename'),
    ttLastStorageKey: document.getElementById('ttLastStorageKey'),

    otherWorkspace: document.getElementById('otherWorkspace'),
    fetchMediaForm: document.getElementById('fetchMediaForm'),
    fetchMediaUrlInput: document.getElementById('fetchMediaUrlInput'),
    fetchMediaPasteUrlBtn: document.getElementById('fetchMediaPasteUrlBtn'),
    fetchMediaClearUrlBtn: document.getElementById('fetchMediaClearUrlBtn'),
    fetchMediaSubmitBtn: document.getElementById('fetchMediaSubmitBtn'),
    fetchMediaBtnLabel: document.getElementById('fetchMediaBtnLabel'),
    fetchMediaSpinner: document.getElementById('fetchMediaSpinner'),
    fetchMediaError: document.getElementById('fetchMediaError'),
    fetchScanStatus: document.getElementById('fetchScanStatus'),
    fetchResultsWrap: document.getElementById('fetchResultsWrap'),
    fetchPreviewWrap: document.getElementById('fetchPreviewWrap'),
    fetchPreviewImg: document.getElementById('fetchPreviewImg'),
    fetchResultCount: document.getElementById('fetchResultCount'),
    fetchPageTitleDisplay: document.getElementById('fetchPageTitleDisplay'),
    fetchPageUrlDisplay: document.getElementById('fetchPageUrlDisplay'),
    fetchMediaList: document.getElementById('fetchMediaList'),

    mediaWorkspace: document.getElementById('mediaWorkspace'),
    mediaThumbImg: document.getElementById('mediaThumbImg'),
    mediaThumbFallback: document.getElementById('mediaThumbFallback'),
    mediaDurationChip: document.getElementById('mediaDurationChip'),
    mediaSourceIndicator: document.getElementById('mediaSourceIndicator'),
    mediaMaxBadge: document.getElementById('mediaMaxBadge'),
    mediaTitle: document.getElementById('mediaTitle'),
    mediaAuthor: document.getElementById('mediaAuthor'),

    selectorSection: document.getElementById('selectorSection'),
    formatOptions: document.getElementById('formatOptions'),
    qualityBlock: document.getElementById('qualityBlock'),
    qualityHint: document.getElementById('qualityHint'),
    qualityOptions: document.getElementById('qualityOptions'),
    startJobBtn: document.getElementById('startJobBtn'),

    jobProgressSection: document.getElementById('jobProgressSection'),
    jobStateBadge: document.getElementById('jobStateBadge'),
    jobStageText: document.getElementById('jobStageText'),
    jobPercentText: document.getElementById('jobPercentText'),
    jobProgressBar: document.getElementById('jobProgressBar'),
    jobSpecSummary: document.getElementById('jobSpecSummary'),
    cancelJobBtn: document.getElementById('cancelJobBtn'),

    downloadReadySection: document.getElementById('downloadReadySection'),
    downloadExpiryText: document.getElementById('downloadExpiryText'),
    readyFileName: document.getElementById('readyFileName'),
    readyFormat: document.getElementById('readyFormat'),
    readyResolution: document.getElementById('readyResolution'),
    readyFileSize: document.getElementById('readyFileSize'),
    downloadFileLink: document.getElementById('downloadFileLink'),
    reconfigureBtn: document.getElementById('reconfigureBtn'),

    historyEmptyState: document.getElementById('historyEmptyState'),
    historyList: document.getElementById('historyList'),
    clearHistoryBtn: document.getElementById('clearHistoryBtn'),

    settingPreferredQuality: document.getElementById('settingPreferredQuality'),
    settingPreferredFormat: document.getElementById('settingPreferredFormat'),
    settingAutoDownload: document.getElementById('settingAutoDownload'),
    settingLanguage: document.getElementById('settingLanguage'),
    settingTheme: document.getElementById('settingTheme'),
    settingsClearHistoryBtn: document.getElementById('settingsClearHistoryBtn'),
  };

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch (_) {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(state.settings));
    } catch (_) {}
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 50) : [];
    } catch (_) {
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(state.history.slice(0, 50)));
    } catch (_) {}
    updateHistoryBadge();
  }

  function addHistoryEntry(entry) {
    state.history = [
      entry,
      ...state.history.filter(item => item.jobId !== entry.jobId),
    ].slice(0, 50);
    saveHistory();
    renderHistory();
  }

  function updateHistoryBadge() {
    const count = state.history.length;
    if (count > 0) {
      els.historyCountBadge.textContent = String(count);
      els.historyCountBadge.classList.remove('hidden');
    } else {
      els.historyCountBadge.classList.add('hidden');
    }
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    const total = Math.round(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '—';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function formatRemainingTime(expiresAt) {
    if (!expiresAt) return '';
    const diffMs = expiresAt - Date.now();
    if (diffMs <= 0) return 'Expired';
    const totalSecs = Math.ceil(diffMs / 1000);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    if (mins > 0) {
      return `Expires in ${mins}m ${secs}s`;
    }
    return `Expires in ${secs}s`;
  }

  function applySettingsToDocument() {
    if (state.settings.theme !== 'dark') state.settings.theme = 'light';
    document.documentElement.setAttribute('data-theme', state.settings.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', state.settings.theme === 'light' ? '#F7F5F0' : '#17181D');
    const dict = I18N[state.settings.language] || I18N.en;
    if (els.heroHeadline && !els.heroHeadline.querySelector('[data-tsg-logo]')) {
      els.heroHeadline.textContent = dict.heroHeadline;
    }
    els.heroSubheadline.textContent = dict.heroSubheadline;
    if (!state.platform) els.urlInput.placeholder = dict.inputPlaceholder;
    els.analyzeBtnText.textContent = dict.analyze;
    els.startJobBtn.textContent = dict.prepareDownload;
    els.downloadFileLink.textContent = dict.downloadFile;

    els.settingPreferredQuality.value = state.settings.preferredQuality;
    els.settingPreferredFormat.value = state.settings.preferredFormat;
    els.settingAutoDownload.checked = Boolean(state.settings.autoDownload);
    els.settingLanguage.value = state.settings.language;
    els.settingTheme.value = state.settings.theme;
  }

  function switchView(viewName) {
    const prevView = state.currentView;
    const applySwitch = () => {
      state.currentView = viewName;
      document.querySelectorAll('.topnav .nav-link, .mobile-cat-pill').forEach(btn => {
        let match = false;
        if (btn.dataset.view) {
          match = (btn.dataset.view === viewName || (viewName === 'downloader' && btn.dataset.view === 'home'));
        } else if (btn.dataset.category) {
          match = (btn.dataset.category === viewName);
        }
        btn.classList.toggle('active', match);
        if (match && typeof btn.scrollIntoView === 'function') {
          try {
            btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
          } catch (_) {}
        }
      });

      const isStudioCat = ['video', 'audio', 'image', 'media-tools', 'pdf', 'file-tools', 'workspace'].includes(viewName);
      if (isStudioCat && window.MDY_STUDIO) {
        window.MDY_STUDIO.switchCategory(viewName);
      }

      if (els.viewHome) els.viewHome.classList.toggle('hidden', viewName !== 'home' && viewName !== 'downloader');
      if (els.viewTerapikpak) els.viewTerapikpak.classList.toggle('hidden', viewName !== 'terapikpak');
      if (els.viewFetch) els.viewFetch.classList.toggle('hidden', viewName !== 'fetch');
      if (els.viewHistory) els.viewHistory.classList.toggle('hidden', viewName !== 'history');
      if (els.viewSettings) els.viewSettings.classList.toggle('hidden', viewName !== 'settings');

      const studioViews = document.querySelectorAll('.view-section[data-category]');
      studioViews.forEach(v => {
        const isTarget = v.dataset.category === viewName || v.id === `view_${viewName}` || v.id === `view${viewName.charAt(0).toUpperCase() + viewName.slice(1)}`;
        v.classList.toggle('hidden', !isTarget);
      });

      if (viewName === 'history') {
        renderHistory();
      }
    };

    if (
      prevView &&
      prevView !== viewName &&
      typeof document !== 'undefined' &&
      typeof document.startViewTransition === 'function' &&
      !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    ) {
      try {
        document.startViewTransition(() => applySwitch());
        return;
      } catch (_) {}
    }
    applySwitch();
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function stopExpiryTimer() {
    if (state.expiryTimer) {
      clearInterval(state.expiryTimer);
      state.expiryTimer = null;
    }
  }

  function isTikTokInputUrl(rawUrl) {
    try {
      const u = new URL(rawUrl);
      const h = u.hostname.toLowerCase();
      return (
        h === 'tiktok.com' ||
        h === 'www.tiktok.com' ||
        h === 'vm.tiktok.com' ||
        h === 'vt.tiktok.com' ||
        h === 'm.tiktok.com'
      );
    } catch (_) {
      return false;
    }
  }

  function hideAllWorkspacePanels() {
    els.analyzingPanel.classList.add('hidden');
    els.errorPanel.classList.add('hidden');
    els.tiktokWorkspace.classList.add('hidden');
    els.ttDownloadStatusBanner.classList.add('hidden');
    els.mediaWorkspace.classList.add('hidden');
    els.jobProgressSection.classList.add('hidden');
    els.downloadReadySection.classList.add('hidden');
    if (els.otherWorkspace) els.otherWorkspace.classList.add('hidden');
  }

  const FRIENDLY_ERRORS = {
    INVALID_URL: {
      title: 'URL Tidak Valid',
      message: 'Silakan masukkan URL TikTok atau media yang valid.',
    },
    TIKTOK_PROVIDER_ERROR: {
      title: 'Layanan TikTok Sibuk',
      message: 'TikTok sementara tidak dapat diproses. Silakan coba lagi.',
    },
    TIKTOK_TIMEOUT: {
      title: 'Waktu Koneksi Habis',
      message: 'Koneksi ke penyedia TikTok melebihi batas waktu (timeout). Silakan coba lagi.',
    },
    TIKTOK_RATE_LIMITED: {
      title: 'Terlalu Banyak Permintaan',
      message: 'Terlalu banyak permintaan ke TikTok saat ini. Silakan tunggu sebentar.',
    },
    TIKTOK_NO_MEDIA: {
      title: 'Media Tidak Ditemukan',
      message: 'Media TikTok tidak ditemukan atau akun bersifat privat.',
    },
    TIKTOK_PARSE_ERROR: {
      title: 'Gagal Membaca Media',
      message: 'TikTok sementara tidak dapat diproses. Silakan coba lagi.',
    },
    QUALITY_UNAVAILABLE: {
      title: 'Kualitas Tidak Tersedia',
      message: 'Kualitas yang dipilih tidak tersedia untuk media ini.',
    },
  };

  function showError(errObj) {
    stopPolling();
    stopExpiryTimer();
    els.analyzingPanel.classList.add('hidden');
    els.tiktokWorkspace.classList.add('hidden');
    els.mediaWorkspace.classList.add('hidden');
    els.errorPanel.classList.remove('hidden');

    const code = (errObj && errObj.code) || 'TIKTOK_PROVIDER_ERROR';
    const mapped = FRIENDLY_ERRORS[code];
    const title =
      (errObj && errObj.title) ||
      (mapped && mapped.title) ||
      code.replace(/_/g, ' ');
    const message =
      (errObj && errObj.message) ||
      (mapped && mapped.message) ||
      'TikTok sementara tidak dapat diproses. Silakan coba lagi.';

    els.errorTitle.textContent = title;
    els.errorCodeBadge.textContent = code;
    els.errorMessage.textContent = message;
  }

  async function handleAnalyzeSubmit(event) {
    if (event) event.preventDefault();
    const rawUrl = els.urlInput.value.trim();
    if (!rawUrl) {
      showError({
        code: 'INVALID_URL',
        title: 'Invalid URL',
        message: 'Please enter a valid media URL.',
      });
      return;
    }

    const detected = detectPlatformFromUrl(rawUrl);
    if (detected === 'fetch' || detected === 'other' || state.platform === 'other') {
      switchView('fetch');
      if (els.fetchUrlInput) {
        els.fetchUrlInput.value = rawUrl;
      }
      handleFetchSubmit();
      return;
    }

    stopPolling();
    stopExpiryTimer();
    state.currentUrl = rawUrl;
    state.media = null;
    state.tiktokData = null;
    state.activeJobId = null;

    hideAllWorkspacePanels();
    els.analyzingPanel.classList.remove('hidden');
    els.analyzeBtn.disabled = true;
    els.analyzeBtn.classList.add('is-analyzing');
    const dict = I18N[state.settings.language] || I18N.en;
    els.analyzeBtnText.textContent = dict.analyzing;

    let response;
    let payload;
    try {
      // Unified Backend Endpoint: POST /api/analyze (routes TikTok -> SaveTik, YouTube -> AHM7)
      response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: rawUrl }),
      });
      payload = await response.json();
    } catch (_) {
      els.analyzeBtn.disabled = false;
      els.analyzeBtn.classList.remove('is-analyzing');
      els.analyzeBtnText.textContent = dict.analyze;
      showError({
        code: isTikTokInputUrl(rawUrl) ? 'TIKTOK_PROVIDER_ERROR' : 'SOURCE_UNAVAILABLE',
        title: 'Gagal Terhubung ke Server',
        message: isTikTokInputUrl(rawUrl)
          ? 'TikTok sementara tidak dapat diproses. Silakan coba lagi.'
          : 'Could not reach the server. Please try again.',
      });
      return;
    }

    try {
      if (!response.ok || !payload || !payload.success) {
        showError(
          (payload && payload.error) || {
            code: isTikTokInputUrl(rawUrl) ? 'TIKTOK_PROVIDER_ERROR' : 'PROCESSING_FAILED',
            message: 'TikTok sementara tidak dapat diproses. Silakan coba lagi.',
          }
        );
        return;
      }

      if (
        payload.platform === 'tiktok' ||
        payload.provider === 'tiktok' ||
        payload.platform === 'instagram' ||
        payload.provider === 'instagram' ||
        payload.platform === 'x' ||
        payload.platform === 'threads' ||
        payload.platform === 'snapchat' ||
        payload.platform === 'reddit'
      ) {
        state.tiktokData = payload;
        renderTikTokWorkspace(payload);
        return;
      }

      if (payload.detectedMedia || payload.platform === 'fetch' || (payload.data && payload.data.detectedMedia)) {
        switchView('fetch');
        renderFetchMediaResults(payload, rawUrl);
        return;
      }

      state.media = payload.data || payload;
      renderMediaWorkspace(state.media);
    } finally {
      els.analyzeBtn.disabled = false;
      els.analyzeBtn.classList.remove('is-analyzing');
      els.analyzeBtnText.textContent = dict.analyze;
    }
  }

  function renderTikTokWorkspace(data) {
    els.analyzingPanel.classList.add('hidden');
    els.errorPanel.classList.add('hidden');
    els.mediaWorkspace.classList.add('hidden');
    els.tiktokWorkspace.classList.remove('hidden');
    els.ttDownloadStatusBanner.classList.add('hidden');

    const platform = (data.platform || data.provider || 'tiktok').toLowerCase();
    const platformLabelMap = {
      youtube: '● YouTube',
      instagram: '● Instagram',
      x: '● X',
      threads: '● Threads',
      snapchat: '● Snapchat',
      reddit: '● Reddit',
      tiktok: '● TikTok',
    };
    els.ttPlatformLabel.textContent = platformLabelMap[platform] || `● ${platform.toUpperCase()}`;

    const defaultUsername =
      platform === 'x' ? 'x_user' :
      platform === 'threads' ? 'threads_user' :
      platform === 'snapchat' ? 'snap_user' :
      platform === 'reddit' ? 'redditor' :
      platform === 'youtube' ? 'youtube' :
      platform === 'instagram' ? 'instagram' : 'tiktok_user';

    els.ttUsernameDisplay.textContent = `@${(data.username || defaultUsername).replace(/^@/, '')}`;
    const defaultTitle = `${platformLabelMap[platform] ? platformLabelMap[platform].replace('● ', '') : platform} Media`;
    els.ttTitleDisplay.textContent = data.title || defaultTitle;
    els.ttFoundBadge.textContent =
      data.type === 'carousel'
        ? 'Carousel found'
        : data.type === 'photo'
          ? 'Photo found'
          : 'Video found';

    if (data.thumbnail) {
      els.ttThumbImg.src = data.thumbnail;
      els.ttThumbImg.classList.remove('hidden');
      els.ttThumbFallback.classList.add('hidden');
      els.ttThumbImg.onerror = () => {
        els.ttThumbImg.classList.add('hidden');
        els.ttThumbFallback.classList.remove('hidden');
      };
    } else {
      els.ttThumbImg.classList.add('hidden');
      els.ttThumbFallback.classList.remove('hidden');
    }

    const hasMultipleItems = Array.isArray(data.items) && data.items.length > 1;
    if (data.type === 'photo' || data.type === 'carousel' || hasMultipleItems) {
      els.ttVideoSection.classList.add('hidden');
      els.ttPhotoSection.classList.remove('hidden');
      if (els.ttPhotoButtons) els.ttPhotoButtons.innerHTML = '';
      if (els.ttPhotoMediaGrid) els.ttPhotoMediaGrid.innerHTML = '';

      const rawItems = Array.isArray(data.items) && data.items.length > 0 ? data.items : [];
      const rawImages = Array.isArray(data.images) ? data.images : [];

      let slides = [];
      if (Array.isArray(data.slides) && data.slides.length > 0) {
        slides = data.slides;
      } else if (rawItems.length > 0) {
        slides = rawItems.map((item, idx) => ({
          index: idx + 1,
          type: item.type === 'video' ? 'video' : 'photo',
          isLivePhoto: false,
          photoUrl: item.url || (rawImages && rawImages[idx]) || null,
          motionUrl: item.type === 'video' ? item.url : null,
          thumbnailUrl: item.thumbnail || item.url || (rawImages && rawImages[idx]) || null,
        }));
      } else {
        slides = rawImages.map((img, idx) => ({
          index: idx + 1,
          type: 'photo',
          isLivePhoto: false,
          photoUrl: img,
          motionUrl: null,
          thumbnailUrl: img,
        }));
      }

      state.currentPhotoSlides = slides;
      const totalCount = slides.length;
      els.ttPhotoCountHint.textContent = `${totalCount} item${totalCount === 1 ? '' : 's'} available`;

      // Render Apple Liquid Glass Media Cards
      slides.forEach((slide, idx) => {
        const card = document.createElement('div');
        card.className = 'photo-media-card';
        card.dataset.index = String(idx);

        // Thumbnail wrapper with click to open lightbox
        const thumbWrapper = document.createElement('div');
        thumbWrapper.className = 'card-thumb-wrapper';
        thumbWrapper.setAttribute('role', 'button');
        thumbWrapper.setAttribute('tabindex', '0');
        thumbWrapper.setAttribute('title', 'Click to enlarge preview');

        const thumbImg = document.createElement('img');
        thumbImg.className = 'card-thumb-img';
        thumbImg.src = slide.thumbnailUrl || slide.photoUrl;
        thumbImg.alt = `Slide ${idx + 1}`;
        thumbImg.loading = 'lazy';
        thumbImg.onerror = () => {
          if (slide.photoUrl && thumbImg.src !== slide.photoUrl) {
            thumbImg.src = slide.photoUrl;
          }
        };
        thumbWrapper.appendChild(thumbImg);

        // Slide index pill
        const numPill = document.createElement('div');
        numPill.className = 'card-slide-number';
        numPill.textContent = String(idx + 1).padStart(2, '0');
        thumbWrapper.appendChild(numPill);

        // LIVE PHOTO or VIDEO badge
        if (slide.isLivePhoto) {
          const liveBadge = document.createElement('div');
          liveBadge.className = 'live-photo-badge';
          liveBadge.innerHTML = `
            <span class="live-badge-dot"></span>
            <span class="live-badge-text">LIVE</span>
            <span class="live-badge-sub">Photo + Motion</span>
          `;
          thumbWrapper.appendChild(liveBadge);
        } else if (slide.type === 'video') {
          const vidBadge = document.createElement('div');
          vidBadge.className = 'live-photo-badge';
          vidBadge.innerHTML = `
            <span class="live-badge-dot" style="background:#38bdf8;"></span>
            <span class="live-badge-text">VIDEO</span>
          `;
          thumbWrapper.appendChild(vidBadge);
        }

        // Hover overlay with enlarge icon
        const overlay = document.createElement('div');
        overlay.className = 'card-thumb-overlay';
        overlay.innerHTML = `
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
          <span>Enlarge</span>
        `;
        thumbWrapper.appendChild(overlay);

        thumbWrapper.addEventListener('click', () => openPhotoLightbox(idx));
        thumbWrapper.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openPhotoLightbox(idx);
          }
        });
        card.appendChild(thumbWrapper);

        // Card actions
        const actionsWrapper = document.createElement('div');
        actionsWrapper.className = 'card-actions-wrapper';

        const isVideoSlide = slide.type === 'video';
        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'btn-card-action';
        if (isVideoSlide) {
          dlBtn.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>
            <span>Download Video</span>
          `;
          dlBtn.addEventListener('click', e => {
            e.stopPropagation();
            triggerTikTokDownload('video', idx);
          });
        } else {
          dlBtn.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            <span>Download Photo</span>
          `;
          dlBtn.addEventListener('click', e => {
            e.stopPropagation();
            triggerTikTokDownload('photo', idx);
          });
        }
        actionsWrapper.appendChild(dlBtn);

        if (slide.isLivePhoto) {
          const dlLiveBtn = document.createElement('button');
          dlLiveBtn.type = 'button';
          dlLiveBtn.className = 'btn-card-action btn-card-live';
          dlLiveBtn.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>
            <span>Download Live Photo</span>
          `;
          dlLiveBtn.addEventListener('click', e => {
            e.stopPropagation();
            triggerTikTokDownload('live_photo', idx);
          });
          actionsWrapper.appendChild(dlLiveBtn);
        }

        card.appendChild(actionsWrapper);
        if (els.ttPhotoMediaGrid) els.ttPhotoMediaGrid.appendChild(card);
      });

      // Global Actions: Download All (ZIP)
      if (els.ttPhotoDownloadZipBtn) {
        els.ttPhotoDownloadZipBtn.onclick = () => triggerTikTokDownload('zip', 0);
      }

      // Global Actions: Download MP3
      const hasAudio =
        (data.audio && data.audio.url) ||
        (data.downloads && data.downloads.mp3);
      if (els.ttPhotoDownloadMp3Btn) {
        if (hasAudio) {
          els.ttPhotoDownloadMp3Btn.classList.remove('hidden');
          els.ttPhotoDownloadMp3Btn.onclick = () => triggerTikTokDownload('mp3', 0);
        } else {
          els.ttPhotoDownloadMp3Btn.classList.add('hidden');
        }
      }

      return;
    }

    // Video mode
    els.ttPhotoSection.classList.add('hidden');
    els.ttVideoSection.classList.remove('hidden');

    const qualities = Array.isArray(data.qualities) ? data.qualities.filter(q => q.available) : [];
    // Smart default priority: 4K > FHD > HD > SD
    state.tiktokSelectedQuality =
      data.defaultQuality ||
      (qualities[0] && qualities[0].quality) ||
      'hd';

    renderTikTokQualityButtons(qualities);

    els.ttDownloadHdBtn.classList.toggle('hidden', !(data.downloads && data.downloads.hd));
    els.ttDownloadNormalBtn.classList.toggle('hidden', !(data.downloads && data.downloads.normal));
    els.ttDownloadMp3Btn.classList.toggle('hidden', !(data.downloads && data.downloads.mp3));

    els.ttDownloadSelectedBtn.onclick = () => triggerTikTokDownload(state.tiktokSelectedQuality, 0);
    els.ttDownloadHdBtn.onclick = () => triggerTikTokDownload('hd', 0);
    els.ttDownloadNormalBtn.onclick = () => triggerTikTokDownload('normal', 0);
    els.ttDownloadMp3Btn.onclick = () => triggerTikTokDownload('mp3', 0);
  }

  function renderTikTokQualityButtons(qualities) {
    els.ttQualityOptions.innerHTML = '';
    for (const q of qualities) {
      if (!q.available) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = state.tiktokSelectedQuality === q.quality;
      btn.className = `option-btn${isSelected ? ' selected' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');

      const labelSpan = document.createElement('span');
      labelSpan.textContent = q.label;

      const resSpan = document.createElement('span');
      resSpan.className = 'option-badge';
      let badge = q.resolution || q.label;
      if (q.fps && q.fps > 30) badge += ` ${q.fps}fps`;
      if (q.vcodec) badge += ` • ${q.vcodec.toUpperCase()}`;
      if (q.filesize) {
        const mb = (q.filesize / (1024 * 1024)).toFixed(1);
        badge += ` • ${mb} MB`;
      }
      resSpan.textContent = badge;

      btn.appendChild(labelSpan);
      btn.appendChild(resSpan);

      btn.addEventListener('click', () => {
        state.tiktokSelectedQuality = q.quality;
        renderTikTokQualityButtons(qualities);
      });

      els.ttQualityOptions.appendChild(btn);
    }
  }

  function openPhotoLightbox(index) {
    const slides = state.currentPhotoSlides || [];
    if (!slides || slides.length === 0) return;
    const idx = ((index % slides.length) + slides.length) % slides.length;
    state.lightboxCurrentIndex = idx;
    const slide = slides[idx];

    if (els.lightboxSlideIndex) {
      els.lightboxSlideIndex.textContent = `${String(idx + 1).padStart(2, '0')} / ${String(slides.length).padStart(2, '0')}`;
    }

    if (els.lightboxImg) {
      els.lightboxImg.src = slide.photoUrl || slide.thumbnailUrl;
      els.lightboxImg.classList.remove('hidden');
    }
    if (els.lightboxVideo) {
      els.lightboxVideo.classList.add('hidden');
      els.lightboxVideo.pause();
      els.lightboxVideo.src = '';
    }

    // Populate lightbox footer actions
    if (els.lightboxFooterActions) {
      els.lightboxFooterActions.innerHTML = '';

      if (slide.type === 'video') {
        const dlVid = document.createElement('button');
        dlVid.type = 'button';
        dlVid.className = 'btn-glass';
        dlVid.innerHTML = `
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>
          <span>Download Video</span>
        `;
        dlVid.addEventListener('click', () => triggerTikTokDownload('video', idx));
        els.lightboxFooterActions.appendChild(dlVid);
      } else {
        const dlPhoto = document.createElement('button');
        dlPhoto.type = 'button';
        dlPhoto.className = 'btn-glass';
        dlPhoto.innerHTML = `
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>Download Photo</span>
        `;
        dlPhoto.addEventListener('click', () => triggerTikTokDownload('photo', idx));
        els.lightboxFooterActions.appendChild(dlPhoto);
      }

      if (slide.isLivePhoto) {
        const dlLive = document.createElement('button');
        dlLive.type = 'button';
        dlLive.className = 'btn-glass btn-card-live';
        dlLive.innerHTML = `
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>
          <span>Download Live Photo</span>
        `;
        dlLive.addEventListener('click', () => triggerTikTokDownload('live_photo', idx));
        els.lightboxFooterActions.appendChild(dlLive);

        // Motion play button in lightbox
        if (slide.motionUrl) {
          const playMotion = document.createElement('button');
          playMotion.type = 'button';
          playMotion.className = 'btn-glass';
          playMotion.innerHTML = `
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>
            <span>Play Motion</span>
          `;
          playMotion.addEventListener('click', () => {
            if (els.lightboxImg && els.lightboxVideo) {
              els.lightboxImg.classList.add('hidden');
              els.lightboxVideo.src = slide.motionUrl;
              els.lightboxVideo.classList.remove('hidden');
              els.lightboxVideo.play().catch(() => {});
            }
          });
          els.lightboxFooterActions.appendChild(playMotion);
        }
      }
    }

    if (els.photoLightboxModal) {
      els.photoLightboxModal.classList.remove('hidden');
    }
  }

  function closePhotoLightbox() {
    if (els.photoLightboxModal) {
      els.photoLightboxModal.classList.add('hidden');
    }
    if (els.lightboxVideo) {
      els.lightboxVideo.pause();
      els.lightboxVideo.src = '';
    }
  }

  // Setup Lightbox listeners
  if (els.lightboxBackdrop) els.lightboxBackdrop.addEventListener('click', closePhotoLightbox);
  if (els.lightboxCloseBtn) els.lightboxCloseBtn.addEventListener('click', closePhotoLightbox);
  if (els.lightboxPrevBtn) els.lightboxPrevBtn.addEventListener('click', () => openPhotoLightbox(state.lightboxCurrentIndex - 1));
  if (els.lightboxNextBtn) els.lightboxNextBtn.addEventListener('click', () => openPhotoLightbox(state.lightboxCurrentIndex + 1));

  document.addEventListener('keydown', e => {
    if (els.photoLightboxModal && !els.photoLightboxModal.classList.contains('hidden')) {
      if (e.key === 'Escape') {
        closePhotoLightbox();
      } else if (e.key === 'ArrowLeft') {
        openPhotoLightbox(state.lightboxCurrentIndex - 1);
      } else if (e.key === 'ArrowRight') {
        openPhotoLightbox(state.lightboxCurrentIndex + 1);
      }
    }
  });

  async function triggerTikTokDownload(quality, index = 0) {
    if (!state.currentUrl || !state.tiktokData) return;

    els.ttDownloadStatusBanner.classList.remove('hidden');
    els.ttStatusLabel.textContent = 'STREAMING DOWNLOAD...';
    els.ttLastFilename.textContent = 'Generating custom filename...';
    els.ttLastStorageKey.textContent = '—';

    try {
      const response = await fetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: state.currentUrl,
          quality,
          index,
        }),
      });

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!response.ok || contentType.includes('application/json')) {
        const errJson = await response.json();
        showError(
          (errJson && errJson.error) || {
            code: 'QUALITY_UNAVAILABLE',
            message: 'The selected quality is no longer available.',
          }
        );
        return;
      }

      // Extract custom filename from Content-Disposition or X-Display-Filename
      let customFilename = response.headers.get('x-display-filename') || '';
      const cd = response.headers.get('content-disposition') || '';
      if (!customFilename) {
        const m = cd.match(/filename="([^"]+)"/i);
        if (m && m[1]) customFilename = m[1];
      }
      const storageKey = response.headers.get('x-storage-key') || customFilename.replace(/^mdy\.web\.id\//, 'downloads/');

      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = customFilename || `mdy.web.id/${state.tiktokData.username}/download.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);

      els.ttStatusLabel.textContent = 'DOWNLOAD COMPLETE';
      els.ttLastFilename.textContent = customFilename;
      els.ttLastStorageKey.textContent = storageKey;

      const isCurrentInsta = state.tiktokData && state.tiktokData.platform === 'instagram';
      const isCurrentYt = state.tiktokData && state.tiktokData.platform === 'youtube';
      addHistoryEntry({
        jobId: `${isCurrentYt ? 'yt' : isCurrentInsta ? 'ig' : 'tt'}_${Date.now()}`,
        title: `@${state.tiktokData.username} — ${customFilename}`,
        source: isCurrentYt ? { id: 'youtube', name: 'YouTube' } : isCurrentInsta ? { id: 'instagram', name: 'Instagram' } : { id: 'tiktok', name: 'TikTok' },
        url: state.currentUrl,
        format: customFilename.split('.').pop().toUpperCase(),
        quality: String(quality).toUpperCase(),
        size: blob.size,
        downloadUrl: null,
        filename: customFilename,
        createdAt: Date.now(),
        expiresAt: Date.now() + 15 * 60 * 1000,
      });
    } catch (_) {
      const isInsta = state.tiktokData && state.tiktokData.platform === 'instagram';
      showError({
        code: 'PROVIDER_ERROR',
        message: isInsta
          ? 'Unable to process this Instagram URL right now.'
          : 'Unable to process this TikTok URL right now.',
      });
    }
  }

  function renderMediaWorkspace(media) {
    els.analyzingPanel.classList.add('hidden');
    els.errorPanel.classList.add('hidden');
    els.mediaWorkspace.classList.remove('hidden');
    els.selectorSection.classList.remove('hidden');
    els.jobProgressSection.classList.add('hidden');
    els.downloadReadySection.classList.add('hidden');

    els.mediaSourceIndicator.textContent = `● ${media.source.name}`;
    els.mediaTitle.textContent = media.title || 'Untitled Media';
    els.mediaAuthor.textContent = media.author || media.source.name;

    if (media.maxHeight) {
      const badgeSuffix =
        media.maxHeight >= 2160
          ? ' 4K'
          : media.maxHeight >= 1440
            ? ' 2K'
            : media.maxHeight >= 1080
              ? ' FHD'
              : media.maxHeight >= 720
                ? ' HD'
                : '';
      els.mediaMaxBadge.textContent = `MAX ${media.maxHeight}P${badgeSuffix}`;
      els.mediaMaxBadge.classList.remove('hidden');
    } else {
      els.mediaMaxBadge.classList.add('hidden');
    }

    const durText = formatDuration(media.duration);
    if (durText) {
      els.mediaDurationChip.textContent = durText;
      els.mediaDurationChip.classList.remove('hidden');
    } else {
      els.mediaDurationChip.classList.add('hidden');
    }

    if (media.thumbnailUrl) {
      els.mediaThumbImg.src = media.thumbnailUrl;
      els.mediaThumbImg.classList.remove('hidden');
      els.mediaThumbFallback.classList.add('hidden');
      els.mediaThumbImg.onerror = () => {
        els.mediaThumbImg.classList.add('hidden');
        els.mediaThumbFallback.classList.remove('hidden');
      };
    } else {
      els.mediaThumbImg.classList.add('hidden');
      els.mediaThumbFallback.classList.remove('hidden');
    }

    // Choose initial format based on user preference & source availability
    const availableFormats = media.formats.filter(f => f.available);
    const preferredFormatAvail = availableFormats.find(
      f => f.id === state.settings.preferredFormat
    );
    state.selectedFormat = preferredFormatAvail
      ? preferredFormatAvail.id
      : availableFormats[0]
        ? availableFormats[0].id
        : 'mp4';

    // Choose initial quality based on user preference & source availability
    const availableQualities = media.qualities.filter(q => q.available);
    const preferredQualAvail = availableQualities.find(
      q => q.id === state.settings.preferredQuality
    );
    state.selectedQuality = preferredQualAvail
      ? preferredQualAvail.id
      : availableQualities[0]
        ? availableQualities[0].id
        : 'auto';

    renderFormatSelector(media);
    renderQualitySelector(media);
  }

  function renderFormatSelector(media) {
    els.formatOptions.innerHTML = '';
    for (const fmt of media.formats) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `option-btn${state.selectedFormat === fmt.id ? ' selected' : ''}`;
      btn.disabled = !fmt.available;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', state.selectedFormat === fmt.id ? 'true' : 'false');

      const labelSpan = document.createElement('span');
      labelSpan.textContent = fmt.label;

      const badgeSpan = document.createElement('span');
      badgeSpan.className = 'option-badge';
      badgeSpan.textContent = fmt.type === 'audio' ? 'AUDIO' : 'VIDEO';

      btn.appendChild(labelSpan);
      btn.appendChild(badgeSpan);

      btn.addEventListener('click', () => {
        if (!fmt.available) return;
        state.selectedFormat = fmt.id;
        renderFormatSelector(media);
        renderQualitySelector(media);
      });

      els.formatOptions.appendChild(btn);
    }
  }

  function renderQualitySelector(media) {
    els.qualityOptions.innerHTML = '';

    if (state.selectedFormat === 'mp3') {
      els.qualityHint.textContent = 'Audio extraction uses highest available source stream';
      const audioNotice = document.createElement('button');
      audioNotice.type = 'button';
      audioNotice.className = 'option-btn selected';
      audioNotice.disabled = true;
      audioNotice.innerHTML = '<span>Best Audio Stream</span><span class="option-badge">MP3</span>';
      els.qualityOptions.appendChild(audioNotice);
      return;
    }

    els.qualityHint.textContent = 'Unavailable qualities are disabled — never upscaled';

    for (const q of media.qualities) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = q.available && state.selectedQuality === q.id;
      btn.className = `option-btn${isSelected ? ' selected' : ''}`;
      btn.disabled = !q.available;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
      if (q.reason) {
        btn.title = q.reason;
      }

      const labelSpan = document.createElement('span');
      labelSpan.textContent = q.available ? q.label : q.displayLabel;

      const badgeSpan = document.createElement('span');
      badgeSpan.className = 'option-badge';
      badgeSpan.textContent = q.available
        ? q.estimatedSize
          ? formatBytes(q.estimatedSize)
          : q.badge || ''
        : 'N/A';

      btn.appendChild(labelSpan);
      btn.appendChild(badgeSpan);

      btn.addEventListener('click', () => {
        if (!q.available) return;
        state.selectedQuality = q.id;
        renderQualitySelector(media);
      });

      els.qualityOptions.appendChild(btn);
    }
  }

  async function startDownloadJob() {
    if (!state.media) return;
    stopPolling();
    stopExpiryTimer();

    els.selectorSection.classList.add('hidden');
    els.downloadReadySection.classList.add('hidden');
    els.jobProgressSection.classList.remove('hidden');

    updateJobProgressUI({
      status: 'QUEUED',
      stageDetail: 'Queued for processing...',
      progress: 0,
      format: state.selectedFormat.toUpperCase(),
      qualityLabel: state.selectedFormat === 'mp3' ? 'AUDIO' : state.selectedQuality.toUpperCase(),
    });

    try {
      const response = await fetch('/api/v1/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mediaId: state.media.mediaId,
          quality: state.selectedFormat === 'mp3' ? 'auto' : state.selectedQuality,
          format: state.selectedFormat,
        }),
      });

      const payload = await response.json();
      if (!response.ok || !payload.success) {
        showError(payload.error || { code: 'PROCESSING_FAILED', title: 'Could not create job' });
        return;
      }

      const job = payload.data;
      state.activeJobId = job.jobId;
      updateJobProgressUI(job);
      pollJobStatus(job.jobId);
    } catch (_) {
      showError({
        code: 'PROCESSING_FAILED',
        title: 'Processing failed',
        message: 'Could not start media processing. Please try again.',
      });
    }
  }

  function updateJobProgressUI(job) {
    els.jobStateBadge.textContent = job.status;
    els.jobStageText.textContent = job.stageDetail || 'Processing...';
    els.jobSpecSummary.textContent = `${job.format || 'MP4'} · ${job.qualityLabel || 'AUTO'}`;

    if (typeof job.progress === 'number' && Number.isFinite(job.progress)) {
      const clamped = Math.max(0, Math.min(100, Math.round(job.progress)));
      els.jobPercentText.textContent = `${clamped}%`;
      els.jobProgressBar.classList.remove('indeterminate');
      els.jobProgressBar.style.width = `${clamped}%`;
    } else {
      els.jobPercentText.textContent = 'Processing...';
      els.jobProgressBar.classList.add('indeterminate');
    }
  }

  async function pollJobStatus(jobId) {
    stopPolling();
    try {
      const response = await fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`);
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        showError(payload.error || { code: 'PROCESSING_FAILED', title: 'Processing failed' });
        return;
      }

      const job = payload.data;
      if (job.status === 'READY' && job.download) {
        renderDownloadReady(job);
        return;
      }

      if (job.status === 'FAILED' || job.status === 'EXPIRED') {
        showError({
          code: (job.error && job.error.code) || job.status,
          title: job.stageDetail || 'Processing failed',
          message: (job.error && job.error.message) || 'The media could not be processed.',
        });
        return;
      }

      if (job.status === 'CANCELLED') {
        els.jobProgressSection.classList.add('hidden');
        els.selectorSection.classList.remove('hidden');
        return;
      }

      updateJobProgressUI(job);
      state.pollTimer = setTimeout(() => pollJobStatus(jobId), 650);
    } catch (_) {
      state.pollTimer = setTimeout(() => pollJobStatus(jobId), 1200);
    }
  }

  function renderDownloadReady(job) {
    stopPolling();
    stopExpiryTimer();

    els.jobProgressSection.classList.add('hidden');
    els.selectorSection.classList.add('hidden');
    els.downloadReadySection.classList.remove('hidden');

    const dl = job.download;
    els.readyFileName.textContent = dl.filename;
    els.readyFormat.textContent = dl.format;
    els.readyResolution.textContent =
      dl.width && dl.height
        ? `${dl.width}×${dl.height} · ${dl.quality}`
        : dl.quality || 'Audio Stream';
    els.readyFileSize.textContent = formatBytes(dl.size);
    els.downloadFileLink.href = dl.url;
    els.downloadFileLink.setAttribute('download', dl.filename);

    const updateExpiry = () => {
      const text = formatRemainingTime(dl.expiresAt);
      els.downloadExpiryText.textContent = text;
      if (text === 'Expired') {
        stopExpiryTimer();
        els.downloadFileLink.classList.add('disabled');
      }
    };
    updateExpiry();
    state.expiryTimer = setInterval(updateExpiry, 1000);

    addHistoryEntry({
      jobId: job.jobId,
      title: job.title || (state.media && state.media.title) || 'Media',
      source: job.source || (state.media && state.media.source) || { id: 'other', name: 'Other' },
      url: state.currentUrl,
      format: dl.format,
      quality: dl.quality,
      size: dl.size,
      downloadUrl: dl.url,
      filename: dl.filename,
      createdAt: Date.now(),
      expiresAt: dl.expiresAt,
    });

    if (state.settings.autoDownload) {
      els.downloadFileLink.click();
    }
  }

  async function cancelActiveJob() {
    stopPolling();
    const jobId = state.activeJobId;
    state.activeJobId = null;
    els.jobProgressSection.classList.add('hidden');
    els.selectorSection.classList.remove('hidden');

    if (jobId) {
      try {
        await fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
      } catch (_) {}
    }
  }

  function renderHistory() {
    updateHistoryBadge();
    els.historyList.innerHTML = '';

    if (state.history.length === 0) {
      els.historyEmptyState.classList.remove('hidden');
      els.historyList.classList.add('hidden');
      return;
    }

    els.historyEmptyState.classList.add('hidden');
    els.historyList.classList.remove('hidden');

    const now = Date.now();
    for (const item of state.history) {
      const isExpired = !item.expiresAt || now >= item.expiresAt;
      const card = document.createElement('div');
      card.className = 'history-item';
      card.setAttribute('role', 'listitem');

      const main = document.createElement('div');
      main.className = 'history-item-main';

      const meta = document.createElement('div');
      meta.className = 'history-item-meta';

      const sourceSpan = document.createElement('span');
      sourceSpan.className = 'source-indicator';
      sourceSpan.textContent = `● ${(item.source && item.source.name) || 'Other'}`;

      const badgeSpan = document.createElement('span');
      badgeSpan.className = 'code-badge';
      badgeSpan.textContent = `${item.format || 'MP4'} · ${item.quality || 'AUTO'}`;

      const statusSpan = document.createElement('span');
      statusSpan.className = 'code-badge';
      statusSpan.textContent = isExpired ? 'EXPIRED' : 'AVAILABLE';

      meta.appendChild(sourceSpan);
      meta.appendChild(badgeSpan);
      meta.appendChild(statusSpan);

      const titleEl = document.createElement('p');
      titleEl.className = 'history-item-title';
      titleEl.textContent = item.title || 'Media';

      const subEl = document.createElement('p');
      subEl.className = 'history-item-sub';
      const dateStr = new Date(item.createdAt || now).toLocaleString();
      subEl.textContent = `${formatBytes(item.size)} · ${dateStr}`;

      main.appendChild(meta);
      main.appendChild(titleEl);
      main.appendChild(subEl);

      const actions = document.createElement('div');
      actions.className = 'history-item-actions';

      if (!isExpired && item.downloadUrl) {
        const dlBtn = document.createElement('a');
        dlBtn.href = item.downloadUrl;
        dlBtn.download = item.filename || 'media';
        dlBtn.className = 'btn-primary';
        dlBtn.textContent = 'Download';
        actions.appendChild(dlBtn);
      } else if (item.url) {
        const reBtn = document.createElement('button');
        reBtn.type = 'button';
        reBtn.className = 'btn-secondary';
        reBtn.textContent = 'Re-analyze';
        reBtn.addEventListener('click', () => {
          els.urlInput.value = item.url;
          els.clearUrlBtn.classList.remove('hidden');
          switchView('home');
          handleAnalyzeSubmit();
        });
        actions.appendChild(reBtn);
      }

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn-ghost';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        state.history = state.history.filter(h => h.jobId !== item.jobId);
        saveHistory();
        renderHistory();
      });
      actions.appendChild(removeBtn);

      card.appendChild(main);
      card.appendChild(actions);
      els.historyList.appendChild(card);
    }
  }

  // Event Listeners
  els.brandLink.addEventListener('click', e => {
    e.preventDefault();
    switchView('home');
  });
  // Mobile Navigation Drawer Toggle
  const mobileToggle = document.getElementById('mobileMenuToggle');
  const mobileDrawer = document.getElementById('mobileNavDrawer');
  const mobileClose = document.getElementById('mobileNavCloseBtn');
  const mobileBackdrop = document.getElementById('mobileNavBackdrop');

  if (mobileToggle && mobileDrawer) {
    mobileToggle.addEventListener('click', () => {
      mobileDrawer.classList.remove('hidden');
      setTimeout(() => mobileDrawer.classList.add('open'), 10);
    });
  }
  const closeMobileNav = () => {
    if (mobileDrawer) {
      mobileDrawer.classList.remove('open');
      setTimeout(() => mobileDrawer.classList.add('hidden'), 300);
    }
  };
  if (mobileClose) mobileClose.addEventListener('click', closeMobileNav);
  if (mobileBackdrop) mobileBackdrop.addEventListener('click', closeMobileNav);
  document.querySelectorAll('.mobile-nav-item').forEach(item => {
    item.addEventListener('click', closeMobileNav);
  });
  if (els.fetchForm) els.fetchForm.addEventListener('submit', handleFetchSubmit);

  // Platform picker (logo-only). Auto-detects the platform from a pasted URL.
  const PLATFORM_NAMES = {
    tiktok: 'TikTok',
    instagram: 'Instagram',
    youtube: 'YouTube',
    x: 'X',
    threads: 'Threads',
    snapchat: 'Snapchat',
    reddit: 'Reddit',
    other: 'media',
  };
  const platformPicker = document.getElementById('platformPicker');

  function detectPlatformFromUrl(rawUrl) {
    try {
      const trimmed = String(rawUrl || '').trim();
      if (!trimmed) return null;
      if (/^@[A-Za-z0-9_.-]+$/.test(trimmed)) return 'tiktok';
      const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const h = new URL(withProto).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
      if (h === 'tiktok.com' || h.endsWith('.tiktok.com') || h === 'vm.tiktok.com' || h === 'vt.tiktok.com' || h === 'm.tiktok.com') return 'tiktok';
      if (h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtu.be' || h === 'music.youtube.com' || h === 'm.youtube.com' || h === 'youtube-nocookie.com') return 'youtube';
      if (h === 'threads.net' || h.endsWith('.threads.net') || h === 'threads.com' || h.endsWith('.threads.com')) return 'threads';
      if (h === 'snapchat.com' || h.endsWith('.snapchat.com')) return 'snapchat';
      if (h === 'instagram.com' || h.endsWith('.instagram.com') || h === 'instagr.am' || h.endsWith('.instagr.am') || h === 'ddinstagram.com' || h.endsWith('.ddinstagram.com')) return 'instagram';
      if (h === 'twitter.com' || h === 'x.com' || h.endsWith('.twitter.com') || h.endsWith('.x.com') || h === 'fxtwitter.com' || h === 'vxtwitter.com' || h === 'fixupx.com') return 'x';
      if (h === 'reddit.com' || h === 'redd.it' || h.endsWith('.reddit.com') || h === 'v.redd.it' || h === 'i.redd.it') return 'reddit';
      if (h === 'facebook.com' || h === 'fb.watch' || h.endsWith('.facebook.com')) return 'facebook';
      if (h === 'redgifs.com' || h.endsWith('.redgifs.com') || h === 'refgifs.com' || h.endsWith('.refgifs.com')) {
        return 'fetch';
      }
      if (
        h === 'inwporn.co' || h.endsWith('.inwporn.co') ||
        h === 'olf-thai.net' || h.endsWith('.olf-thai.net') ||
        h === 'camwhores.tv' || h.endsWith('.camwhores.tv') ||
        h === 'pinaycute.tv' || h.endsWith('.pinaycute.tv') ||
        h === 'pinayflix.lu' || h.endsWith('.pinayflix.lu') ||
        h.includes('pinayflix') ||
        h === 'kantotin.cam' || h.endsWith('.kantotin.cam') ||
        h === 'naiwrap.com' || h.endsWith('.naiwrap.com') ||
        h === 'vk.com' || h === 'm.vk.com' || h === 'vk.ru' || h === 'm.vk.ru' || h === 'vkvideo.ru' || h === 'm.vkvideo.ru' ||
        h === 'cyberlumina.com' || h.endsWith('.cyberlumina.com') ||
        h === 'cdndlap.com' || h.endsWith('.cdndlap.com') ||
        h === 'upnerd.net' || h.endsWith('.upnerd.net') ||
        h === 'luluvdo.com' || h.endsWith('.luluvdo.com') ||
        h === 'lulustream.com' || h.endsWith('.lulustream.com') ||
        h === 'pimpbunny.com' || h.endsWith('.pimpbunny.com') ||
        h === 'peachr.tv' || h.endsWith('.peachr.tv') ||
        h === 'jwplyr.com' || h.endsWith('.jwplyr.com') ||
        h === 'filecoster.com' || h.endsWith('.filecoster.com') ||
        h === 'thothd.com' || h.endsWith('.thothd.com') ||
        h === 'asianviralhub.com' || h.endsWith('.asianviralhub.com') ||
        h === 'picazor.com' || h.endsWith('.picazor.com') ||
        h === 'pornhub.com' || h.endsWith('.pornhub.com') ||
        h === 'spankbang.com' || h.endsWith('.spankbang.com') ||
        h === 'eporner.com' || h.endsWith('.eporner.com') ||
        h === '1024tera.com' || h.endsWith('.1024tera.com') ||
        h.includes('terabox')
      ) {
        return 'fetch';
      }
      return 'other';
    } catch (_) {
      return null;
    }
  }

  function selectPlatform(platform) {
    if (!platformPicker || !PLATFORM_NAMES[platform]) return;
    state.platform = platform;
    for (const btn of platformPicker.querySelectorAll('[data-platform]')) {
      const active = btn.dataset.platform === platform;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    }
    const dict = I18N[state.settings.language] || I18N.en;
    els.urlInput.placeholder = dict.inputPlaceholder || 'Paste your link here...';

    if (platform === 'other') {
      if (els.otherWorkspace) els.otherWorkspace.classList.remove('hidden');
    } else {
      if (els.otherWorkspace) els.otherWorkspace.classList.add('hidden');
    }
  }

  async function handleFetchMediaScan(rawTargetUrl) {
    const url = (rawTargetUrl || (els.fetchMediaUrlInput && els.fetchMediaUrlInput.value) || els.urlInput.value || '').trim();
    if (!url) {
      if (els.fetchMediaError) {
        els.fetchMediaError.textContent = 'Please enter a webpage URL to sniff media.';
        els.fetchMediaError.classList.remove('hidden');
      }
      return;
    }

    if (els.fetchMediaUrlInput) els.fetchMediaUrlInput.value = url;
    if (els.fetchMediaError) els.fetchMediaError.classList.add('hidden');
    if (els.fetchScanStatus) els.fetchScanStatus.classList.remove('hidden');
    if (els.fetchResultsWrap) els.fetchResultsWrap.classList.add('hidden');
    if (els.fetchMediaSubmitBtn) els.fetchMediaSubmitBtn.disabled = true;
    if (els.fetchMediaSpinner) els.fetchMediaSpinner.classList.remove('hidden');

    try {
      const res = await fetch('/api/fetch-media/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok || !data || !data.success) {
        throw new Error((data && data.message) || 'Failed to sniff media from this webpage.');
      }

      renderFetchMediaResults(data);
    } catch (err) {
      if (els.fetchMediaError) {
        els.fetchMediaError.textContent = err.message || 'Error scanning webpage resources.';
        els.fetchMediaError.classList.remove('hidden');
      }
    } finally {
      if (els.fetchScanStatus) els.fetchScanStatus.classList.add('hidden');
      if (els.fetchMediaSubmitBtn) els.fetchMediaSubmitBtn.disabled = false;
      if (els.fetchMediaSpinner) els.fetchMediaSpinner.classList.add('hidden');
    }
  }

  function getContainerMime(fmt) {
    const f = String(fmt || state.selectedContainerFormat || 'mp4').toLowerCase().replace(/^\./, '');
    if (f === 'mov') return 'video/quicktime';
    if (f === 'm4v') return 'video/x-m4v';
    return 'video/mp4';
  }

  function applyFormatExtension(filename, fmt) {
    const f = ['mp4', 'mov', 'm4v'].includes(String(fmt || '').toLowerCase())
      ? String(fmt).toLowerCase()
      : (state.selectedContainerFormat || 'mp4');
    const raw = String(filename || `video.${f}`).trim();
    if (/\.(mp4|mov|m4v|m3u8|mpd|mkv|webm|ts|avi|flv)$/i.test(raw)) {
      return raw.replace(/\.(mp4|mov|m4v|m3u8|mpd|mkv|webm|ts|avi|flv)$/i, `.${f}`);
    }
    if (!/\.[a-zA-Z0-9]{2,5}$/.test(raw)) {
      return `${raw}.${f}`;
    }
    return raw;
  }

  function isHlsMediaUrl(urlStr, formatHint = '') {
    const u = String(urlStr || '').toLowerCase();
    const f = String(formatHint || '').toLowerCase();
    return (
      f === 'm3u8' ||
      f === 'hls' ||
      u.includes('.m3u8') ||
      u.includes('/master/') ||
      u.includes('type=m3u8') ||
      u.includes('/share/streaming')
    );
  }

  function appendFormatToDownloadUrl(dlUrl, fmt, updatedFilename) {
    try {
      const u = new URL(dlUrl, window.location.origin);
      u.searchParams.set('format', fmt);
      if (updatedFilename) {
        u.searchParams.set('filename', updatedFilename);
      }
      return u.pathname + u.search;
    } catch (_) {
      const sep = dlUrl.includes('?') ? '&' : '?';
      return `${dlUrl}${sep}format=${encodeURIComponent(fmt)}`;
    }
  }

  function buildFormatSelectorBar(onFormatChange) {
    const bar = document.createElement('div');
    bar.className = 'ios27-format-selector';
    const formats = [
      { id: 'mp4', label: 'MP4', sub: 'Universal iOS/Web' },
      { id: 'mov', label: 'MOV', sub: 'Apple QuickTime' },
      { id: 'm4v', label: 'M4V', sub: 'iTunes / Photos' },
    ];
    const current = state.selectedContainerFormat || 'mp4';

    const leftTitle = document.createElement('div');
    leftTitle.className = 'ios27-format-label';
    leftTitle.innerHTML = `
      <span class="ios27-format-dot"></span>
      <span>Format Video Output</span>
      <span class="ios27-format-badge">${current.toUpperCase()} • iOS Photos Ready</span>
    `;

    const segGroup = document.createElement('div');
    segGroup.className = 'ios27-format-pills';
    segGroup.setAttribute('role', 'group');
    segGroup.setAttribute('aria-label', 'Select video container format');

    formats.forEach((f) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ios27-format-pill${f.id === current ? ' active' : ''}`;
      btn.setAttribute('data-video-format', f.id);
      btn.innerHTML = `<span class="pill-ext">.${f.label}</span><span class="pill-sub">${f.sub}</span>`;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        state.selectedContainerFormat = f.id;
        document.querySelectorAll('.ios27-format-pill').forEach((el) => {
          el.classList.toggle('active', el.getAttribute('data-video-format') === f.id);
        });
        document.querySelectorAll('.ios27-format-badge').forEach((el) => {
          el.textContent = `${f.id.toUpperCase()} • iOS Photos Ready`;
        });
        if (typeof onFormatChange === 'function') {
          onFormatChange(f.id);
        }
      });
      segGroup.appendChild(btn);
    });

    bar.appendChild(leftTitle);
    bar.appendChild(segGroup);
    return bar;
  }

  function triggerBlobDownload(blob, filename) {
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  }

  async function prepareProgressiveVideoBlob({
    rawMediaUrl = '',
    downloadUrl = '',
    refererUrl = '',
    filename = 'video.mp4',
    targetFormat = '',
    isHls = false,
    onProgress = null,
  }) {
    const fmt = ['mp4', 'mov', 'm4v'].includes(String(targetFormat || state.selectedContainerFormat || 'mp4').toLowerCase())
      ? String(targetFormat || state.selectedContainerFormat || 'mp4').toLowerCase()
      : 'mp4';
    const cleanName = applyFormatExtension(filename, fmt);
    const mime = getContainerMime(fmt);
    const report = (pct, msg) => {
      if (typeof onProgress === 'function') {
        try { onProgress(pct, msg); } catch (_) {}
      }
    };

    const effectiveHls = isHls || isHlsMediaUrl(rawMediaUrl);

    if (effectiveHls && rawMediaUrl && window.MDYMediaConverter && typeof window.MDYMediaConverter.convertHlsToProgressiveMedia === 'function') {
      const converted = await window.MDYMediaConverter.convertHlsToProgressiveMedia(
        rawMediaUrl,
        refererUrl || '',
        fmt,
        report
      );
      return {
        blob: converted.blob || new Blob([converted.bytes], { type: mime }),
        filename: cleanName,
        mime: converted.mime || mime,
        format: fmt,
      };
    }

    const finalDlUrl = appendFormatToDownloadUrl(downloadUrl || rawMediaUrl, fmt, cleanName);
    report(15, `Fetching ${fmt.toUpperCase()}...`);
    const res = await fetch(finalDlUrl);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const rawBuf = await res.arrayBuffer();
    let finalBytes = new Uint8Array(rawBuf);

    // Inspect & convert raw bytes (handles disguised HLS, HTML errors, MPEG-TS, fMP4, non-faststart MP4, hev1->hvc1)
    if (window.MDYMediaConverter && finalBytes.byteLength > 16) {
      if (typeof window.MDYMediaConverter.convertBufferToIosProgressiveMedia === 'function') {
        report(86, `Optimizing ${fmt.toUpperCase()} for iOS Photos...`);
        const convRes = window.MDYMediaConverter.convertBufferToIosProgressiveMedia(finalBytes, fmt);
        if (convRes && convRes.needsHls && typeof window.MDYMediaConverter.convertHlsToProgressiveMedia === 'function') {
          const hlsConverted = await window.MDYMediaConverter.convertHlsToProgressiveMedia(
            rawMediaUrl || finalDlUrl,
            refererUrl || '',
            fmt,
            report
          );
          return {
            blob: hlsConverted.blob || new Blob([hlsConverted.bytes], { type: mime }),
            filename: cleanName,
            mime: hlsConverted.mime || mime,
            format: fmt,
          };
        }
        if (convRes && convRes.bytes && convRes.bytes.byteLength > 32) {
          finalBytes = convRes.bytes;
        }
      } else if (typeof window.MDYMediaConverter.defragmentFmp4ToProgressiveIsoBmff === 'function' && finalBytes.byteLength > 32) {
        try {
          report(88, `Optimizing ${fmt.toUpperCase()} for Photos...`);
          finalBytes = window.MDYMediaConverter.defragmentFmp4ToProgressiveIsoBmff([finalBytes], fmt);
        } catch (_) {}
      }
    }

    report(100, 'Ready!');
    return {
      blob: new Blob([finalBytes], { type: mime }),
      filename: cleanName,
      mime,
      format: fmt,
    };
  }

  async function shareVideoToPhotos(downloadUrl, filename, triggerBtn, options = {}) {
    const origHtml = triggerBtn.innerHTML;
    triggerBtn.disabled = true;
    const reqFmt = options.format || state.selectedContainerFormat || 'mp4';
    triggerBtn.innerHTML = `<span class="spin">⏳</span> Preparing ${reqFmt.toUpperCase()}...`;
    try {
      const prepared = await prepareProgressiveVideoBlob({
        rawMediaUrl: options.rawUrl || '',
        downloadUrl,
        refererUrl: options.referer || '',
        filename,
        targetFormat: reqFmt,
        isHls: Boolean(options.isHls),
        onProgress: (pct) => {
          triggerBtn.innerHTML = `<span class="spin">⏳</span> ${pct}% (${reqFmt.toUpperCase()})`;
        },
      });
      const file = new File([prepared.blob], prepared.filename, { type: prepared.mime });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: prepared.filename,
        });
        triggerBtn.innerHTML = `✓ Saved (.${prepared.format.toUpperCase()})`;
      } else {
        triggerBlobDownload(prepared.blob, prepared.filename);
        triggerBtn.innerHTML = `✓ Downloaded (.${prepared.format.toUpperCase()})`;
      }
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        try {
          const fallbackName = applyFormatExtension(filename, reqFmt);
          const fallbackUrl = appendFormatToDownloadUrl(downloadUrl, reqFmt, fallbackName);
          window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
        } catch (_) {}
      }
    } finally {
      setTimeout(() => {
        triggerBtn.disabled = false;
        triggerBtn.innerHTML = origHtml;
      }, 3000);
    }
  }

  function renderFetchMediaResults(data) {
    if (!els.fetchResultsWrap) return;
    els.fetchResultsWrap.classList.remove('hidden');

    if (data.screenshot && els.fetchPreviewImg && els.fetchPreviewWrap) {
      els.fetchPreviewImg.src = data.screenshot;
      els.fetchPreviewWrap.classList.remove('hidden');
    } else if (els.fetchPreviewWrap) {
      els.fetchPreviewWrap.classList.add('hidden');
    }

    if (els.fetchPageTitleDisplay) els.fetchPageTitleDisplay.textContent = data.pageTitle || 'Webpage';
    if (els.fetchPageUrlDisplay) els.fetchPageUrlDisplay.textContent = data.pageUrl || '';
    if (els.fetchResultCount) {
      const c = data.count || (data.detectedMedia && data.detectedMedia.length) || 0;
      els.fetchResultCount.textContent = `${c} resource${c === 1 ? '' : 's'} detected`;
    }

    if (els.fetchMediaList) {
      els.fetchMediaList.innerHTML = '';
      const items = Array.isArray(data.detectedMedia) ? data.detectedMedia : [];
      if (items.length === 0) {
        els.fetchMediaList.innerHTML = '<p style="color:var(--text-secondary);font-size:0.88rem;padding:12px;">No active media streams or direct video/audio elements detected on this page.</p>';
        return;
      }

      const rowUpdaters = [];
      const fmtBar = buildFormatSelectorBar((newFmt) => {
        rowUpdaters.forEach((fn) => fn(newFmt));
      });
      els.fetchMediaList.appendChild(fmtBar);

      items.forEach(item => {
        const row = document.createElement('div');
        row.className = 'variant-card-item';
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;border-radius:16px;padding:12px 16px;gap:12px;flex-wrap:wrap;';

        const left = document.createElement('div');
        left.style.cssText = 'display:flex;align-items:center;gap:12px;min-width:0;flex:1;';

        const badge = document.createElement('span');
        badge.className = 'option-badge';
        const isHls = item.kind === 'hls' || item.format === 'M3U8' || isHlsMediaUrl(item.url, item.format);
        const isAud = item.kind === 'audio' || item.format === 'MP3' || item.format === 'M4A';
        const badgeColor = isHls ? 'rgba(234,179,8,0.2)' : isAud ? 'rgba(168,85,247,0.2)' : 'rgba(56,189,248,0.2)';
        const badgeBorder = isHls ? 'rgba(234,179,8,0.5)' : isAud ? 'rgba(168,85,247,0.5)' : 'rgba(56,189,248,0.5)';
        const textColor = isHls ? '#eab308' : isAud ? '#a855f7' : '#38bdf8';
        badge.style.cssText = `font-weight:700;background:${badgeColor};color:${textColor};border:1px solid ${badgeBorder};padding:4px 8px;border-radius:6px;font-size:0.75rem;`;
        badge.textContent = isAud ? (item.format || 'MP3') : (state.selectedContainerFormat || 'mp4').toUpperCase();
        left.appendChild(badge);

        const info = document.createElement('div');
        info.style.cssText = 'min-width:0;flex:1;';

        const name = document.createElement('div');
        name.style.cssText = 'font-weight:600;font-size:0.9rem;color:var(--text-primary);text-overflow:ellipsis;overflow:hidden;white-space:nowrap;';
        name.textContent = isAud ? (item.filename || 'audio.mp3') : applyFormatExtension(item.filename || 'media.mp4', state.selectedContainerFormat);
        info.appendChild(name);

        const meta = document.createElement('div');
        meta.style.cssText = 'font-size:0.75rem;color:var(--text-secondary);display:flex;gap:8px;';
        const domSpan = document.createElement('span');
        domSpan.textContent = item.sourceDomain || '';
        meta.appendChild(domSpan);

        if (item.formattedSize) {
          const sep = document.createElement('span');
          sep.textContent = '•';
          const sizeSpan = document.createElement('span');
          sizeSpan.textContent = item.formattedSize;
          meta.appendChild(sep);
          meta.appendChild(sizeSpan);
        } else if (isHls) {
          const sep = document.createElement('span');
          sep.textContent = '•';
          const hlsSpan = document.createElement('span');
          hlsSpan.textContent = `Progressive ${(state.selectedContainerFormat || 'mp4').toUpperCase()}`;
          meta.appendChild(sep);
          meta.appendChild(hlsSpan);
        }
        info.appendChild(meta);
        left.appendChild(info);
        row.appendChild(left);

        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';

        const getBaseDlUrl = (fmt) => {
          const fname = isAud ? (item.filename || 'audio.mp3') : applyFormatExtension(item.filename || 'media.mp4', fmt);
          return `/api/fetch-media/download?url=${encodeURIComponent(item.url)}&referer=${encodeURIComponent(data.pageUrl || '')}&filename=${encodeURIComponent(fname)}&format=${encodeURIComponent(fmt)}`;
        };

        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'btn-primary';
        dlBtn.style.cssText = 'padding:7px 14px;font-size:0.82rem;border-radius:10px;white-space:nowrap;cursor:pointer;';
        dlBtn.textContent = isAud ? 'Download' : `Download .${(state.selectedContainerFormat || 'mp4').toUpperCase()}`;

        if (!isAud) {
          rowUpdaters.push((newFmt) => {
            badge.textContent = newFmt.toUpperCase();
            name.textContent = applyFormatExtension(item.filename || 'media.mp4', newFmt);
            dlBtn.textContent = `Download .${newFmt.toUpperCase()}`;
          });
        }

        dlBtn.addEventListener('click', async () => {
          const fmt = state.selectedContainerFormat || 'mp4';
          const fname = isAud ? (item.filename || 'audio.mp3') : applyFormatExtension(item.filename || 'media.mp4', fmt);
          const currentDlUrl = getBaseDlUrl(fmt);
          dlBtn.disabled = true;
          const origText = dlBtn.textContent;
          try {
            if (!isAud && (isHls || fmt !== 'mp4')) {
              const prepared = await prepareProgressiveVideoBlob({
                rawMediaUrl: item.url,
                downloadUrl: currentDlUrl,
                refererUrl: data.pageUrl || '',
                filename: fname,
                targetFormat: fmt,
                isHls,
                onProgress: (pct) => { dlBtn.textContent = `⏳ ${pct}%`; },
              });
              triggerBlobDownload(prepared.blob, prepared.filename);
              dlBtn.textContent = `✓ .${fmt.toUpperCase()}`;
            } else {
              dlBtn.textContent = 'Downloading...';
              const link = document.createElement('a');
              link.href = currentDlUrl;
              link.download = fname;
              document.body.appendChild(link);
              link.click();
              link.remove();
            }
          } catch (_) {
            window.location.href = currentDlUrl;
          } finally {
            setTimeout(() => {
              dlBtn.disabled = false;
              dlBtn.textContent = isAud ? 'Download' : `Download .${(state.selectedContainerFormat || 'mp4').toUpperCase()}`;
            }, 3000);
          }
        });

        const shareBtn = document.createElement('button');
        shareBtn.type = 'button';
        shareBtn.className = 'btn-secondary';
        shareBtn.style.cssText = 'padding:7px 11px;font-size:0.82rem;border-radius:10px;white-space:nowrap;background:rgba(236,72,153,0.14);border:1px solid rgba(236,72,153,0.38);color:#f472b6;cursor:pointer;';
        shareBtn.title = 'Save to Photos (iOS) or Share Video';
        shareBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg> Save to Photos`;

        shareBtn.addEventListener('click', () => {
          const fmt = state.selectedContainerFormat || 'mp4';
          const fname = applyFormatExtension(item.filename || 'media.mp4', fmt);
          shareVideoToPhotos(getBaseDlUrl(fmt), fname, shareBtn, {
            rawUrl: item.url,
            referer: data.pageUrl || '',
            isHls,
            format: fmt,
          });
        });

        actions.appendChild(dlBtn);
        actions.appendChild(shareBtn);
        row.appendChild(actions);
        els.fetchMediaList.appendChild(row);
      });

      const iosGuide = document.createElement('div');
      iosGuide.style.cssText = 'margin-top: 10px; padding: 10px 12px; border-radius: 12px; background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.28); font-size: 0.78rem; color: #cbd5e1;';
      iosGuide.innerHTML = `
        <div style="display: flex; align-items: flex-start; gap: 6px;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="2" style="flex-shrink:0;margin-top:1px;"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
          <div>
            <strong style="color: #93c5fd;">iOS Photos Ready (MP4 / MOV / M4V):</strong> Pilih format <strong style="color:#fff;">.MP4</strong>, <strong style="color:#fff;">.MOV</strong>, atau <strong style="color:#fff;">.M4V</strong> di atas lalu tekan <strong style="color:#fff;">Save to Photos</strong> ➔ <em style="color:#93c5fd;">"Save Video"</em> untuk menyimpan langsung ke aplikasi Photos iPhone/iPad.
          </div>
        </div>
      `;
      els.fetchMediaList.appendChild(iosGuide);
    }
  }

  if (platformPicker) {
    platformPicker.addEventListener('click', e => {
      const btn = e.target.closest('[data-platform]');
      if (!btn) return;
      selectPlatform(btn.dataset.platform);
      els.urlInput.focus();
    });
    selectPlatform('tiktok');
  }

  els.urlInput.addEventListener('input', () => {
    if (els.clearUrlBtn) els.clearUrlBtn.classList.toggle('hidden', !els.urlInput.value);
    const detected = detectPlatformFromUrl(els.urlInput.value.trim());
    if (detected) selectPlatform(detected);
  });

  if (els.pasteUrlBtn) {
    els.pasteUrlBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      try {
        if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
          const text = await navigator.clipboard.readText();
          if (text) {
            els.urlInput.value = text.trim();
            if (els.clearUrlBtn) els.clearUrlBtn.classList.remove('hidden');
            els.urlInput.dispatchEvent(new Event('input', { bubbles: true }));
            els.urlInput.focus();
            return;
          }
        }
      } catch (_) {}
      els.urlInput.focus();
    });
  }

  const themeToggleBtn = document.getElementById('themeToggleBtn');
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light';
      saveSettings();
      applySettingsToDocument();
    });
  }

  if (els.fetchMediaForm) {
    els.fetchMediaForm.addEventListener('submit', e => {
      e.preventDefault();
      handleFetchMediaScan();
    });
  }

  if (els.fetchMediaUrlInput) {
    els.fetchMediaUrlInput.addEventListener('input', () => {
      if (els.fetchMediaClearUrlBtn) {
        els.fetchMediaClearUrlBtn.classList.toggle('hidden', !els.fetchMediaUrlInput.value);
      }
    });
  }

  if (els.fetchMediaPasteUrlBtn) {
    els.fetchMediaPasteUrlBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      try {
        if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
          const text = await navigator.clipboard.readText();
          if (text) {
            els.fetchMediaUrlInput.value = text.trim();
            if (els.fetchMediaClearUrlBtn) els.fetchMediaClearUrlBtn.classList.remove('hidden');
            els.fetchMediaUrlInput.dispatchEvent(new Event('input', { bubbles: true }));
            els.fetchMediaUrlInput.focus();
            return;
          }
        }
      } catch (_) {}
      els.fetchMediaUrlInput.focus();
    });
  }

  if (els.fetchMediaClearUrlBtn) {
    els.fetchMediaClearUrlBtn.addEventListener('click', (e) => {
      e.preventDefault();
      els.fetchMediaUrlInput.value = '';
      els.fetchMediaClearUrlBtn.classList.add('hidden');
      els.fetchMediaUrlInput.dispatchEvent(new Event('input', { bubbles: true }));
      els.fetchMediaUrlInput.focus();
    });
  }

  if (els.clearUrlBtn) {
    els.clearUrlBtn.addEventListener('click', (e) => {
      e.preventDefault();
      els.urlInput.value = '';
      els.clearUrlBtn.classList.add('hidden');
      els.urlInput.dispatchEvent(new Event('input', { bubbles: true }));
      els.urlInput.focus();
    });
  }

  els.analyzeForm.addEventListener('submit', handleAnalyzeSubmit);

  els.errorResetBtn.addEventListener('click', () => {
    hideAllWorkspacePanels();
    els.urlInput.focus();
  });

  els.startJobBtn.addEventListener('click', startDownloadJob);
  els.cancelJobBtn.addEventListener('click', cancelActiveJob);

  els.reconfigureBtn.addEventListener('click', () => {
    stopExpiryTimer();
    els.downloadReadySection.classList.add('hidden');
    els.selectorSection.classList.remove('hidden');
  });

  els.clearHistoryBtn.addEventListener('click', () => {
    state.history = [];
    saveHistory();
    renderHistory();
  });

  els.settingsClearHistoryBtn.addEventListener('click', () => {
    state.history = [];
    saveHistory();
    renderHistory();
  });

  els.settingPreferredQuality.addEventListener('change', () => {
    state.settings.preferredQuality = els.settingPreferredQuality.value;
    saveSettings();
  });

  els.settingPreferredFormat.addEventListener('change', () => {
    state.settings.preferredFormat = els.settingPreferredFormat.value;
    saveSettings();
  });

  els.settingAutoDownload.addEventListener('change', () => {
    state.settings.autoDownload = els.settingAutoDownload.checked;
    saveSettings();
  });

  els.settingLanguage.addEventListener('change', () => {
    state.settings.language = els.settingLanguage.value;
    saveSettings();
    applySettingsToDocument();
  });

  els.settingTheme.addEventListener('change', () => {
    state.settings.theme = els.settingTheme.value;
    saveSettings();
    applySettingsToDocument();
  });

  // Account Pack Event Listeners (tt-dlp Engine)
  const accountPackForm = document.getElementById('accountPackForm');
  const accountUsernameInput = document.getElementById('accountUsernameInput');
  const analyzeAccountBtn = document.getElementById('analyzeAccountBtn');
  const analyzeAccountBtnLabel = document.getElementById('analyzeAccountBtnLabel');
  const analyzeAccountSpinner = document.getElementById('analyzeAccountSpinner');
  const accountInputError = document.getElementById('accountInputError');

  const accountTypeOptions = document.getElementById('accountTypeOptions');
  const accountLimitOptions = document.getElementById('accountLimitOptions');
  const accountSortOptions = document.getElementById('accountSortOptions');

  const accountAnalysisWorkspace = document.getElementById('accountAnalysisWorkspace');
  const accountProfileAvatar = document.getElementById('accountProfileAvatar');
  const accountProfileAvatarFallback = document.getElementById('accountProfileAvatarFallback');
  const accountDisplayName = document.getElementById('accountDisplayName');
  const accountUsernameBadge = document.getElementById('accountUsernameBadge');
  const accountSignature = document.getElementById('accountSignature');
  const accountFollowersPill = document.getElementById('accountFollowersPill');
  const accountFoundTotalPill = document.getElementById('accountFoundTotalPill');
  const accountFoundVideosPill = document.getElementById('accountFoundVideosPill');
  const accountFoundPhotosPill = document.getElementById('accountFoundPhotosPill');

  const accountSelectAllCheckbox = document.getElementById('accountSelectAllCheckbox');
  const accountSelectionCountText = document.getElementById('accountSelectionCountText');
  const downloadSelectedPackBtn = document.getElementById('downloadSelectedPackBtn');
  const downloadAllPackBtn = document.getElementById('downloadAllPackBtn');
  const accountPostsGrid = document.getElementById('accountPostsGrid');

  const accountJobProgressSection = document.getElementById('accountJobProgressSection');
  const accountJobSpinner = document.getElementById('accountJobSpinner');
  const accountJobStateBadge = document.getElementById('accountJobStateBadge');
  const accountJobStageText = document.getElementById('accountJobStageText');
  const accountJobPercentText = document.getElementById('accountJobPercentText');
  const accountJobProgressBar = document.getElementById('accountJobProgressBar');
  const accountStatDiscovered = document.getElementById('accountStatDiscovered');
  const accountStatProcessed = document.getElementById('accountStatProcessed');
  const accountStatCompleted = document.getElementById('accountStatCompleted');
  const accountStatFailed = document.getElementById('accountStatFailed');
  const accountStatRetrying = document.getElementById('accountStatRetrying');
  const accountStatDownloaded = document.getElementById('accountStatDownloaded');
  const accountStatStage = document.getElementById('accountStatStage');
  const accountStatVideos = document.getElementById('accountStatVideos');
  const accountStatSinglePhotos = document.getElementById('accountStatSinglePhotos');
  const accountStatSlideshowPosts = document.getElementById('accountStatSlideshowPosts');
  const accountStatSlideshowImages = document.getElementById('accountStatSlideshowImages');
  const accountStatTotalMedia = document.getElementById('accountStatTotalMedia');
  const accountStatZipSize = document.getElementById('accountStatZipSize');
  const accountRetryFailedBtn = document.getElementById('accountRetryFailedBtn');
  const accountManifestContainer = document.getElementById('accountManifestContainer');
  const manifestSummaryCards = document.getElementById('manifestSummaryCards');
  const accountManifestTableBody = document.getElementById('accountManifestTableBody');

  const accountPackReadyBanner = document.getElementById('accountPackReadyBanner');
  const accountReadyZipName = document.getElementById('accountReadyZipName');
  const accountReadyZipSize = document.getElementById('accountReadyZipSize');
  const accountReadyMediaSummary = document.getElementById('accountReadyMediaSummary');
  const accountReadyFailedSummary = document.getElementById('accountReadyFailedSummary');
  const downloadAccountZipLink = document.getElementById('downloadAccountZipLink');

  const accountPackResult = document.getElementById('accountPackResult');
  const accountPackStatusText = document.getElementById('accountPackStatusText');

  const floatingDownloadDock = document.getElementById('floatingDownloadDock');
  const dockStatusOrb = document.getElementById('dockStatusOrb');
  const dockTitleText = document.getElementById('dockTitleText');
  const dockPercentText = document.getElementById('dockPercentText');
  const dockProgressBar = document.getElementById('dockProgressBar');
  const dockSubText = document.getElementById('dockSubText');
  const dockDownloadBtn = document.getElementById('dockDownloadBtn');
  const dockCloseBtn = document.getElementById('dockCloseBtn');

  if (dockCloseBtn && floatingDownloadDock) {
    dockCloseBtn.addEventListener('click', () => {
      floatingDownloadDock.classList.add('hidden');
    });
  }

  const accountState = {
    mediaType: 'all',
    limit: 0,
    sort: 'latest',
    analyzedUsername: '',
    profile: null,
    posts: [],
    selectedIds: new Set(),
    activeJobId: null,
    pollTimer: null,
    isAnalyzing: false,
    activeZipBlob: null,
    activeZipFilename: '',
    activeManifestItems: [],
    downloadedFilesMap: new Map(),
    failedItemsList: [],
  };

  const STAGE_LABELS = {
    queued: 'Scanning profile...',
    scanning_profile: 'Scanning profile...',
    collecting_posts: 'Scanning profile...',
    downloading: 'Downloading media...',
    downloading_videos: 'Downloading media...',
    downloading_photos: 'Downloading media...',
    retrying: 'Retrying failed items...',
    creating_zip: 'Creating ZIP...',
    uploading_artifact: 'Preparing download...',
    completed: 'Ready',
    failed: 'Gagal memproses paket.',
  };

  function showAccountError(msg) {
    if (!accountInputError) return;
    if (!msg) {
      accountInputError.textContent = '';
      accountInputError.classList.add('hidden');
    } else {
      accountInputError.textContent = msg;
      accountInputError.classList.remove('hidden');
    }
  }

  function formatNumberCompact(num) {
    if (typeof num !== 'number' || !Number.isFinite(num)) return '—';
    return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(num);
  }

  function updateAccountSelectionUI() {
    const total = accountState.posts.length;
    const selected = accountState.selectedIds.size;
    if (accountSelectionCountText) {
      accountSelectionCountText.textContent = `${selected} of ${total} selected`;
    }
    if (accountSelectAllCheckbox) {
      accountSelectAllCheckbox.checked = total > 0 && selected === total;
      accountSelectAllCheckbox.indeterminate = selected > 0 && selected < total;
    }
    if (downloadSelectedPackBtn) {
      downloadSelectedPackBtn.disabled = selected === 0 || Boolean(accountState.activeJobId);
      downloadSelectedPackBtn.textContent = `Download Selected (${selected})`;
    }
    if (downloadAllPackBtn) {
      downloadAllPackBtn.disabled = total === 0 || Boolean(accountState.activeJobId);
      downloadAllPackBtn.textContent = `Download All (${total})`;
    }
  }

  function renderAccountAnalysis(data) {
    accountState.analyzedUsername = data.username || (data.profile && data.profile.username) || '';
    accountState.profile = data.profile || {};
    accountState.posts = Array.isArray(data.posts) ? data.posts : [];
    accountState.selectedIds = new Set(accountState.posts.map(p => String(p.id)));

    const prof = accountState.profile;
    const sum = data.summary || {
      total: accountState.posts.length,
      videos: accountState.posts.filter(p => p.type === 'video').length,
      photos: accountState.posts.filter(p => p.type === 'photo').length,
    };

    if (accountDisplayName) {
      accountDisplayName.textContent = prof.displayName || prof.nickname || `@${accountState.analyzedUsername}`;
    }
    if (accountUsernameBadge) {
      accountUsernameBadge.textContent = `@${accountState.analyzedUsername}`;
    }
    if (accountSignature) {
      accountSignature.textContent = prof.signature || '';
      accountSignature.classList.toggle('hidden', !prof.signature);
    }
    if (accountProfileAvatar && accountProfileAvatarFallback) {
      if (prof.avatar) {
        accountProfileAvatar.src = prof.avatar;
        accountProfileAvatar.classList.remove('hidden');
        accountProfileAvatarFallback.classList.add('hidden');
        accountProfileAvatar.onerror = () => {
          accountProfileAvatar.classList.add('hidden');
          accountProfileAvatarFallback.classList.remove('hidden');
        };
      } else {
        accountProfileAvatar.classList.add('hidden');
        accountProfileAvatarFallback.classList.remove('hidden');
      }
    }

    const isSinglePhoto = p => p.type === 'photo' && (p.imageCount || (p.urls && p.urls.length) || 1) <= 1;
    const isSlide = p => p.type === 'photo' && (p.imageCount || (p.urls && p.urls.length) || 1) > 1;
    const vids = sum.videos ?? accountState.posts.filter(p => p.type === 'video').length;
    const singlePics = sum.singlePhotos ?? accountState.posts.filter(isSinglePhoto).length;
    const slidePosts = sum.slideshows ?? sum.photos ?? accountState.posts.filter(isSlide).length;

    if (accountFollowersPill) {
      accountFollowersPill.textContent =
        typeof prof.followers === 'number'
          ? `Followers: ${formatNumberCompact(prof.followers)}`
          : 'Followers: —';
    }
    if (accountFoundTotalPill) {
      accountFoundTotalPill.textContent = `Found: ${sum.total || accountState.posts.length} posts`;
    }
    if (accountFoundVideosPill) {
      accountFoundVideosPill.textContent = `Videos: ${vids}`;
    }
    if (accountFoundPhotosPill) {
      accountFoundPhotosPill.textContent = singlePics > 0
        ? `Photos: ${singlePics} · Slideshows: ${slidePosts}`
        : `Slideshows: ${slidePosts}`;
    }

    if (accountPostsGrid) {
      accountPostsGrid.innerHTML = '';
      const buildPostCard = post => {
        const pid = String(post.id);
        const card = document.createElement('div');
        card.className = 'account-post-card selected';
        card.setAttribute('role', 'listitem');
        card.dataset.postId = pid;

        const thumbWrap = document.createElement('div');
        thumbWrap.className = 'account-post-thumb-wrap';

        if (post.thumbnail) {
          const img = document.createElement('img');
          img.className = 'account-post-thumb';
          img.src = post.thumbnail;
          img.alt = post.caption || `Post ${pid}`;
          img.loading = 'lazy';
          thumbWrap.appendChild(img);
        }

        const cbWrap = document.createElement('div');
        cbWrap.className = 'account-post-checkbox-wrap';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = true;
        cb.setAttribute('aria-label', `Select post ${pid}`);
        cbWrap.appendChild(cb);
        thumbWrap.appendChild(cbWrap);

        const isSingle = post.type === 'photo' && (post.imageCount || (post.urls && post.urls.length) || 1) <= 1;
        const isSlidePost = post.type === 'photo' && (post.imageCount || (post.urls && post.urls.length) || 1) > 1;
        const imgCount = post.imageCount || (post.urls && post.urls.length) || 1;

        const typeBadge = document.createElement('span');
        typeBadge.className = 'account-post-type-badge';
        typeBadge.textContent = isSlidePost
          ? `SLIDESHOW · ${imgCount}`
          : (isSingle ? 'PHOTO' : 'VIDEO');
        thumbWrap.appendChild(typeBadge);

        const body = document.createElement('div');
        body.className = 'account-post-body';

        const cap = document.createElement('p');
        cap.className = 'account-post-caption';
        cap.textContent = post.caption || `TikTok post #${pid}`;

        const dateEl = document.createElement('span');
        dateEl.className = 'account-post-date';
        dateEl.textContent = post.createdAt
          ? new Date(post.createdAt * 1000).toLocaleDateString()
          : 'Public post';

        body.appendChild(cap);
        body.appendChild(dateEl);

        card.appendChild(thumbWrap);
        card.appendChild(body);

        const toggleSelection = (checkedVal) => {
          if (checkedVal) {
            accountState.selectedIds.add(pid);
          } else {
            accountState.selectedIds.delete(pid);
          }
          cb.checked = checkedVal;
          card.classList.toggle('selected', checkedVal);
          updateAccountSelectionUI();
        };

        cb.addEventListener('click', ev => {
          ev.stopPropagation();
          toggleSelection(cb.checked);
        });

        card.addEventListener('click', () => {
          toggleSelection(!cb.checked);
        });

        return card;
      };

      // Render every post (even 500+) in batches so the page stays fast
      const POST_BATCH = 60;
      let renderedCount = 0;
      const moreWrap = document.createElement('div');
      moreWrap.className = 'account-more-wrap';
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'btn-secondary';
      moreWrap.appendChild(moreBtn);
      const renderNextBatch = () => {
        const frag = document.createDocumentFragment();
        const end = Math.min(renderedCount + POST_BATCH, accountState.posts.length);
        for (; renderedCount < end; renderedCount += 1) {
          const card = buildPostCard(accountState.posts[renderedCount]);
          card.classList.toggle('selected', accountState.selectedIds.has(String(accountState.posts[renderedCount].id)));
          const cbx = card.querySelector('input[type="checkbox"]');
          if (cbx) cbx.checked = card.classList.contains('selected');
          frag.appendChild(card);
        }
        accountPostsGrid.insertBefore(frag, moreWrap.parentNode ? moreWrap : null);
        const remaining = accountState.posts.length - renderedCount;
        if (remaining > 0) {
          moreBtn.textContent = `Show more (${remaining} remaining)`;
          if (!moreWrap.parentNode) accountPostsGrid.appendChild(moreWrap);
        } else if (moreWrap.parentNode) {
          moreWrap.remove();
        }
      };
      moreBtn.addEventListener('click', renderNextBatch);
      renderNextBatch();
    }

    if (accountAnalysisWorkspace) {
      accountAnalysisWorkspace.classList.remove('hidden');
    }
    updateAccountSelectionUI();
  }

  if (accountSelectAllCheckbox) {
    accountSelectAllCheckbox.addEventListener('change', () => {
      const checkAll = accountSelectAllCheckbox.checked;
      accountState.selectedIds.clear();
      if (checkAll) {
        for (const p of accountState.posts) {
          accountState.selectedIds.add(String(p.id));
        }
      }
      if (accountPostsGrid) {
        for (const card of accountPostsGrid.querySelectorAll('.account-post-card')) {
          card.classList.toggle('selected', checkAll);
          const cb = card.querySelector('input[type="checkbox"]');
          if (cb) cb.checked = checkAll;
        }
      }
      updateAccountSelectionUI();
    });
  }

  if (accountTypeOptions) {
    accountTypeOptions.addEventListener('click', e => {
      const btn = e.target.closest('[data-pack-type]');
      if (!btn) return;
      accountState.mediaType = btn.dataset.packType;
      for (const b of accountTypeOptions.querySelectorAll('[data-pack-type]')) {
        b.classList.toggle('selected', b === btn);
      }
    });
  }

  if (accountLimitOptions) {
    accountLimitOptions.addEventListener('click', e => {
      const btn = e.target.closest('[data-pack-limit]');
      if (!btn) return;
      accountState.limit = Number.parseInt(btn.dataset.packLimit, 10);
      for (const b of accountLimitOptions.querySelectorAll('[data-pack-limit]')) {
        b.classList.toggle('selected', b === btn);
      }
    });
  }

  if (accountSortOptions) {
    accountSortOptions.addEventListener('click', e => {
      const btn = e.target.closest('[data-pack-sort]');
      if (!btn) return;
      accountState.sort = btn.dataset.packSort;
      for (const b of accountSortOptions.querySelectorAll('[data-pack-sort]')) {
        b.classList.toggle('selected', b === btn);
      }
    });
  }

  function stopAccountJobPolling() {
    if (accountState.pollTimer) {
      clearInterval(accountState.pollTimer);
      accountState.pollTimer = null;
    }
  }

  class MDYZipBuilder {
    constructor() {
      this.files = [];
      this.crcTable = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
          c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        this.crcTable[i] = c >>> 0;
      }
    }

    crc32(bytes) {
      let crc = 0xffffffff;
      for (let i = 0; i < bytes.length; i++) {
        crc = (crc >>> 8) ^ this.crcTable[(crc ^ bytes[i]) & 0xff];
      }
      return (crc ^ 0xffffffff) >>> 0;
    }

    addFile(name, uint8Data) {
      let cleanName = String(name || '').replace(/\\/g, '/').split('/').pop() || `file_${this.files.length + 1}.bin`;
      const existing = new Set(this.files.map(f => f.name));
      if (existing.has(cleanName)) {
        const dotIdx = cleanName.lastIndexOf('.');
        const stem = dotIdx > 0 ? cleanName.slice(0, dotIdx) : cleanName;
        const ext = dotIdx > 0 ? cleanName.slice(dotIdx) : '';
        let d = 1;
        while (existing.has(`${stem}_dup${d}${ext}`)) d += 1;
        cleanName = `${stem}_dup${d}${ext}`;
      }
      this.files.push({
        name: cleanName,
        data: uint8Data instanceof Uint8Array ? uint8Data : new Uint8Array(uint8Data),
      });
      return cleanName;
    }

    buildBlob() {
      const encoder = new TextEncoder();
      const chunks = [];
      const centralRecords = [];
      let offset = 0;

      for (const file of this.files) {
        const nameBytes = encoder.encode(file.name);
        const size = file.data.byteLength;
        const crc = this.crc32(file.data);

        // Local Header (30 + nameLen)
        const local = new Uint8Array(30 + nameBytes.length);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0800, true); // UTF-8
        lv.setUint16(8, 0, true); // STORE (0 compression)
        lv.setUint16(10, 0, true);
        lv.setUint16(12, 0, true);
        lv.setUint32(14, crc, true);
        lv.setUint32(18, size, true);
        lv.setUint32(22, size, true);
        lv.setUint16(26, nameBytes.length, true);
        lv.setUint16(28, 0, true);
        local.set(nameBytes, 30);

        chunks.push(local);
        chunks.push(file.data);

        // Central Directory Header (46 + nameLen)
        const central = new Uint8Array(46 + nameBytes.length);
        const cv = new DataView(central.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, 0, true);
        cv.setUint16(12, 0, true);
        cv.setUint16(14, 0, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, size, true);
        cv.setUint32(24, size, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint16(30, 0, true);
        cv.setUint16(32, 0, true);
        cv.setUint16(34, 0, true);
        cv.setUint16(36, 0, true);
        cv.setUint32(38, 0, true);
        cv.setUint32(42, offset, true);
        central.set(nameBytes, 46);

        centralRecords.push(central);
        offset += local.byteLength + size;
      }

      let centralDirSize = 0;
      for (const cr of centralRecords) {
        centralDirSize += cr.byteLength;
        chunks.push(cr);
      }

      // End of Central Directory (22 bytes)
      const eocd = new Uint8Array(22);
      const ev = new DataView(eocd.buffer);
      ev.setUint32(0, 0x06054b50, true);
      ev.setUint16(4, 0, true);
      ev.setUint16(6, 0, true);
      ev.setUint16(8, this.files.length, true);
      ev.setUint16(10, this.files.length, true);
      ev.setUint32(12, centralDirSize, true);
      ev.setUint32(16, offset, true);
      ev.setUint16(20, 0, true);
      chunks.push(eocd);

      return new Blob(chunks, { type: 'application/zip' });
    }
  }

  function makeStreamUrl(rawUrl, username, type = 'video') {
    if (!rawUrl) return '';
    try {
      const payload = {
        u: rawUrl,
        usr: String(username || 'tiktok').replace(/^@/, ''),
        k: type === 'photo' ? 'photo' : 'video',
        q: 'original',
      };
      const jsonStr = JSON.stringify(payload);
      const bytes = new TextEncoder().encode(jsonStr);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return `/api/download/stream/st_${b64}`;
    } catch (_) {
      return `/api/fetch-media/download?url=${encodeURIComponent(rawUrl)}`;
    }
  }

  async function fetchMediaBytes(rawUrl, username, type = 'video') {
    const streamProxy = makeStreamUrl(rawUrl, username, type);
    const candidateUrls = [
      streamProxy,
      `/api/fetch-media/download?url=${encodeURIComponent(rawUrl)}`,
      rawUrl,
    ];

    let lastErr = null;
    for (const url of candidateUrls) {
      if (!url) continue;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 35000);
          const r = await fetch(url, { signal: ctrl.signal });
          clearTimeout(tid);
          if (r.ok) {
            const buf = await r.arrayBuffer();
            if (buf.byteLength > 100) {
              const u8 = new Uint8Array(buf);
              if (type === 'video') {
                const hasFtyp = (u8.length >= 8 && u8[4] === 0x66 && u8[5] === 0x74 && u8[6] === 0x79 && u8[7] === 0x70);
                if (hasFtyp || u8.length > 5000) {
                  return { ok: true, data: u8 };
                }
              } else {
                const isJpg = (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff);
                const isPng = (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47);
                const isWebp = (u8.length >= 12 && u8[0] === 0x52 && u8[1] === 0x49 && u8[8] === 0x57 && u8[9] === 0x45);
                if (isJpg || isPng || isWebp || u8.length > 500) {
                  return { ok: true, data: u8 };
                }
              }
            }
          }
        } catch (err) {
          lastErr = err;
        }
        await new Promise(res => setTimeout(res, 600));
      }
    }
    return { ok: false, error: lastErr ? lastErr.message : 'Failed to retrieve media file' };
  }

  function triggerIosCompatibleDownload(blob, filename) {
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(blobUrl);
    }, 60000);
  }

  async function pollAccountJobStatus(jobId) {
    try {
      const res = await fetch(`/api/account-pack/${encodeURIComponent(jobId)}/status`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error((data.error && data.error.message) || 'Failed to poll pack job status.');
      }

      const stage = data.status || 'queued';
      const pct = typeof data.progress === 'number' ? data.progress : 0;
      let dynamicLabel = data.stageText;
      if (!dynamicLabel) {
        if (stage === 'scanning_profile' || stage === 'collecting_posts' || stage === 'queued') {
          dynamicLabel = data.discoveredPosts
            ? `Scanning profile... ${data.discoveredPosts} posts found`
            : 'Scanning profile...';
        } else if (stage.startsWith('downloading')) {
          dynamicLabel = `Downloading media... ${data.processedPosts || 0} / ${data.totalPosts || 0} (Video: ${data.videosDownloaded || 0}, Photos: ${data.photosDownloaded || 0}, Failed: ${data.failedFiles || 0})`;
        } else if (stage === 'retrying') {
          dynamicLabel = `Retrying ${data.retryingCount || 1} failed items...`;
        } else if (stage === 'creating_zip') {
          dynamicLabel = 'Creating ZIP...';
        } else if (stage === 'completed') {
          dynamicLabel = 'Ready';
        } else {
          dynamicLabel = STAGE_LABELS[stage] || stage;
        }
      }

      if (accountJobStateBadge) {
        accountJobStateBadge.textContent = stage.toUpperCase().replace(/_/g, ' ');
      }
      if (accountJobStageText) {
        accountJobStageText.textContent = dynamicLabel;
      }
      if (accountJobPercentText) {
        accountJobPercentText.textContent = `${pct}%`;
      }
      if (accountJobProgressBar) {
        accountJobProgressBar.style.width = `${pct}%`;
      }
      if (accountStatDiscovered) {
        const discTotal = data.discoveredPosts || data.totalPosts || 0;
        accountStatDiscovered.textContent = `${discTotal} posts`;
      }
      if (accountStatProcessed) {
        accountStatProcessed.textContent = `${data.processedPosts || 0} / ${data.totalPosts || 0}`;
      }
      if (accountStatCompleted) {
        accountStatCompleted.textContent = String(data.completedPosts || 0);
      }
      if (accountStatVideos) {
        accountStatVideos.textContent = String(data.videosDownloaded ?? 0);
      }
      if (accountStatSinglePhotos) {
        accountStatSinglePhotos.textContent = String(data.singlePhotosDownloaded ?? 0);
      }
      if (accountStatSlideshowPosts) {
        accountStatSlideshowPosts.textContent = String(data.slideshowPosts ?? 0);
      }
      if (accountStatSlideshowImages) {
        accountStatSlideshowImages.textContent = String(data.slideshowImagesDownloaded ?? 0);
      }
      if (accountStatTotalMedia) {
        accountStatTotalMedia.textContent = String(data.totalMediaFiles ?? data.downloadedFiles ?? 0);
      }
      if (accountStatFailed) {
        accountStatFailed.textContent = String(data.failedFiles ?? data.failedPosts ?? 0);
      }
      if (accountStatRetrying) {
        accountStatRetrying.textContent = String(data.retryingCount || 0);
      }
      if (accountStatDownloaded) {
        accountStatDownloaded.textContent = String(data.downloadedFiles ?? data.totalMediaFiles ?? 0);
      }
      if (accountStatZipSize) {
        accountStatZipSize.textContent = data.zipSize ? formatBytes(data.zipSize) : '—';
      }
      if (accountStatStage) {
        accountStatStage.textContent = stage;
      }

      if (floatingDownloadDock) {
        floatingDownloadDock.classList.remove('hidden');
        if (dockTitleText) dockTitleText.textContent = dynamicLabel;
        if (dockPercentText) dockPercentText.textContent = `${pct}%`;
        if (dockProgressBar) dockProgressBar.style.width = `${pct}%`;
        if (dockSubText) {
          dockSubText.textContent = `@${data.username || accountState.analyzedUsername} · ${data.downloadedFiles || 0} file diunduh${data.failedFiles ? ` · ${data.failedFiles} gagal` : ''}`;
        }
      }

      if (stage === 'completed') {
        stopAccountJobPolling();
        accountState.activeJobId = null;
        updateAccountSelectionUI();

        // If running in edge mode where server zipSize is 0, execute verified client-side packaging
        if (!data.zipSize || data.zipSize <= 0) {
          const selectedPostIds = Array.from(accountState.selectedIds);
          await executeClientAccountPack(selectedPostIds, data.zipFilename, jobId, data.manifest);
          return;
        }

        if (accountJobSpinner) accountJobSpinner.classList.add('hidden');
        if (accountPackReadyBanner) accountPackReadyBanner.classList.remove('hidden');
        if (accountReadyZipName) {
          accountReadyZipName.textContent = data.zipFilename || `mdy.web.id-${data.username}.zip`;
        }
        if (accountReadyZipSize) {
          accountReadyZipSize.textContent = formatBytes(data.zipSize || 0);
        }
        if (accountReadyMediaSummary) {
          const vCount = data.videosDownloaded || 0;
          const sPhotoCount = data.singlePhotosDownloaded || 0;
          const sSlidePostCount = data.slideshowPosts || 0;
          const sSlideImgCount = data.slideshowImagesDownloaded || 0;
          accountReadyMediaSummary.textContent = `${data.downloadedFiles || 0} files (${vCount} videos, ${sPhotoCount} single photos, ${sSlideImgCount} slideshow images in ${sSlidePostCount} posts)`;
        }
        if (accountReadyFailedSummary) {
          accountReadyFailedSummary.textContent = `${data.failedFiles || 0} failed`;
        }
        if (downloadAccountZipLink && data.downloadUrl) {
          downloadAccountZipLink.href = data.downloadUrl;
          if (data.zipFilename) {
            downloadAccountZipLink.setAttribute('download', data.zipFilename);
          }
        }
        if (dockStatusOrb) dockStatusOrb.classList.add('ready');
        if (dockDownloadBtn && data.downloadUrl) {
          dockDownloadBtn.href = data.downloadUrl;
          if (data.zipFilename) {
            dockDownloadBtn.setAttribute('download', data.zipFilename);
          }
          dockDownloadBtn.classList.remove('hidden');
        }

        if (data.manifest && accountManifestContainer) {
          accountManifestContainer.classList.remove('hidden');
          const m = data.manifest;
          if (manifestSummaryCards) {
            manifestSummaryCards.innerHTML = `
              <div class="manifest-card">
                <span class="manifest-card-num">${m.discoveredTotal || data.totalPosts || 0}</span>
                <span class="manifest-card-lbl">Posts Found</span>
              </div>
              <div class="manifest-card">
                <span class="manifest-card-num">${data.videosDownloaded ?? m.discoveredVideos ?? 0}</span>
                <span class="manifest-card-lbl">Videos</span>
              </div>
              <div class="manifest-card">
                <span class="manifest-card-num">${data.singlePhotosDownloaded ?? m.discoveredPhotos ?? 0}</span>
                <span class="manifest-card-lbl">Single Photos</span>
              </div>
              <div class="manifest-card">
                <span class="manifest-card-num">${data.slideshowPosts ?? m.discoveredCarousels ?? 0}</span>
                <span class="manifest-card-lbl">Slideshow Posts</span>
              </div>
              <div class="manifest-card">
                <span class="manifest-card-num">${data.slideshowImagesDownloaded ?? 0}</span>
                <span class="manifest-card-lbl">Slideshow Images</span>
              </div>
              <div class="manifest-card highlight">
                <span class="manifest-card-num">${data.totalMediaFiles || data.downloadedFiles || 0}</span>
                <span class="manifest-card-lbl">Total Media</span>
              </div>
              <div class="manifest-card ${m.failed > 0 || data.failedFiles > 0 ? 'failed' : ''}">
                <span class="manifest-card-num">${data.failedFiles ?? m.failed ?? 0}</span>
                <span class="manifest-card-lbl">Failed</span>
              </div>
              <div class="manifest-card">
                <span class="manifest-card-num">${data.retryingCount ?? m.totalRetries ?? 0}</span>
                <span class="manifest-card-lbl">Retrying</span>
              </div>
              <div class="manifest-card success">
                <span class="manifest-card-num">${data.downloadedFiles || m.zipMediaCount || 0}</span>
                <span class="manifest-card-lbl">Files in ZIP</span>
              </div>
            `;
          }

          if (accountManifestTableBody && Array.isArray(m.items)) {
            accountManifestTableBody.innerHTML = m.items.map(it => `
              <tr>
                <td class="mono">${escapeHtml(it.index || '')}</td>
                <td class="mono"><a href="${escapeHtml(it.postUrl || '#')}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.postId || '')}</a></td>
                <td><span class="type-pill ${(it.postType || 'video').toLowerCase().replace(/\s+/g, '-')}">${escapeHtml(it.postType || 'VIDEO')}</span></td>
                <td class="mono" style="font-size: 11px;">${escapeHtml(it.filename || (Array.isArray(it.files) ? it.files.join(', ') : '') || it.archivePath || '')}</td>
                <td><span class="status-pill ${it.downloadStatus === 'SUCCESS' ? 'success' : 'failed'}">${escapeHtml(it.downloadStatus || 'SUCCESS')}</span></td>
                <td>${Number(it.retryCount || 0)}</td>
                <td class="manifest-reason">${escapeHtml(it.errorReason || (it.downloadStatus === 'SUCCESS' ? 'Verified OK' : 'Extraction failed'))}</td>
              </tr>
            `).join('');
          }
        }
      } else if (stage === 'failed') {
        stopAccountJobPolling();
        accountState.activeJobId = null;
        updateAccountSelectionUI();
        if (accountJobSpinner) accountJobSpinner.classList.add('hidden');
        if (floatingDownloadDock) floatingDownloadDock.classList.add('hidden');
        const errMsg = (data.error && data.error.message) || 'Gagal membuat paket ZIP.';
        showAccountError(errMsg);
      }
    } catch (err) {
      stopAccountJobPolling();
      accountState.activeJobId = null;
      updateAccountSelectionUI();
      showAccountError(err.message || 'Gagal memeriksa status pembuatan ZIP.');
    }
  }

  async function executeClientAccountPack(selectedPostIds, targetZipFilename, jobId, serverManifest) {
    stopAccountJobPolling();
    accountState.activeJobId = jobId;
    updateAccountSelectionUI();

    if (accountPackReadyBanner) accountPackReadyBanner.classList.add('hidden');
    if (accountJobProgressSection) accountJobProgressSection.classList.remove('hidden');
    if (accountJobSpinner) accountJobSpinner.classList.remove('hidden');
    if (accountJobStateBadge) accountJobStateBadge.textContent = 'DOWNLOADING';
    if (accountJobStageText) accountJobStageText.textContent = 'Downloading media items...';

    const username = accountState.analyzedUsername || 'tiktok';
    const idSet = new Set(selectedPostIds.map(String));
    const targetPosts = accountState.posts.filter(p => idSet.has(String(p.id)));

    const mediaItems = [];
    for (let pIdx = 0; pIdx < targetPosts.length; pIdx++) {
      const p = targetPosts[pIdx];
      const pid = String(p.id);
      const isPhoto = p.type === 'photo';
      const rawUrls = p.urls || (isPhoto ? p.imageUrls : p.videoUrls) || [];
      const imgCount = p.imageCount || (isPhoto ? rawUrls.length : 0);
      const isSlide = isPhoto && imgCount > 1;
      const isSingle = isPhoto && imgCount <= 1;

      if (!isPhoto) {
        mediaItems.push({
          postIndex: pIdx + 1,
          postId: pid,
          postUrl: p.url || `https://www.tiktok.com/@${username}/video/${pid}`,
          postType: 'VIDEO',
          mediaKind: 'video',
          archivePath: `${pid}.mp4`,
          candidateUrls: rawUrls,
          targetPost: p,
        });
      } else if (isSingle) {
        const u = rawUrls[0] || p.thumbnail || '';
        mediaItems.push({
          postIndex: pIdx + 1,
          postId: pid,
          postUrl: p.url || `https://www.tiktok.com/@${username}/photo/${pid}`,
          postType: 'PHOTO',
          mediaKind: 'single_photo',
          archivePath: `${pid}.jpg`,
          candidateUrls: u ? [u] : [],
          targetPost: p,
        });
      } else {
        for (let sIdx = 0; sIdx < rawUrls.length; sIdx++) {
          const slideNum = String(sIdx + 1).padStart(2, '0');
          mediaItems.push({
            postIndex: pIdx + 1,
            postId: pid,
            postUrl: p.url || `https://www.tiktok.com/@${username}/photo/${pid}`,
            postType: 'SLIDESHOW',
            mediaKind: 'slideshow_image',
            slideIndex: sIdx + 1,
            archivePath: `${pid}_${slideNum}.jpg`,
            candidateUrls: [rawUrls[sIdx]],
            targetPost: p,
          });
        }
      }
    }

    const zipBuilder = new MDYZipBuilder();
    const manifestItems = [];
    accountState.activeManifestItems = manifestItems;
    accountState.failedItemsList = [];

    let processedCount = 0;
    let videosCount = 0;
    let singlePhotosCount = 0;
    let slideshowImagesCount = 0;
    const slideshowPostsSet = new Set();
    let failedCount = 0;
    let retryCounter = 0;

    const totalMediaCount = mediaItems.length;

    const updateLiveUI = (stageText = 'Downloading media...') => {
      const pct = Math.min(92, Math.round((processedCount / (totalMediaCount || 1)) * 92));
      if (accountJobPercentText) accountJobPercentText.textContent = `${pct}%`;
      if (accountJobProgressBar) accountJobProgressBar.style.width = `${pct}%`;
      if (accountJobStageText) accountJobStageText.textContent = stageText;

      if (accountStatDiscovered) {
        accountStatDiscovered.textContent = `${targetPosts.length} posts`;
      }
      if (accountStatProcessed) {
        const postsProcessed = new Set(manifestItems.map(m => m.postId)).size;
        accountStatProcessed.textContent = `${postsProcessed} / ${targetPosts.length}`;
      }
      if (accountStatVideos) accountStatVideos.textContent = String(videosCount);
      if (accountStatSinglePhotos) accountStatSinglePhotos.textContent = String(singlePhotosCount);
      if (accountStatSlideshowPosts) accountStatSlideshowPosts.textContent = String(slideshowPostsSet.size);
      if (accountStatSlideshowImages) accountStatSlideshowImages.textContent = String(slideshowImagesCount);
      if (accountStatTotalMedia) accountStatTotalMedia.textContent = String(videosCount + singlePhotosCount + slideshowImagesCount);
      if (accountStatFailed) accountStatFailed.textContent = String(failedCount);
      if (accountStatRetrying) accountStatRetrying.textContent = String(retryCounter);
      if (accountStatDownloaded) accountStatDownloaded.textContent = String(zipBuilder.files.length);
      if (accountStatZipSize) accountStatZipSize.textContent = '—';

      if (floatingDownloadDock) {
        floatingDownloadDock.classList.remove('hidden');
        if (dockTitleText) dockTitleText.textContent = stageText;
        if (dockPercentText) dockPercentText.textContent = `${pct}%`;
        if (dockProgressBar) dockProgressBar.style.width = `${pct}%`;
        if (dockSubText) {
          dockSubText.textContent = `@${username} · ${zipBuilder.files.length} / ${totalMediaCount} files${failedCount ? ` · ${failedCount} gagal` : ''}`;
        }
      }

      if (accountManifestContainer) accountManifestContainer.classList.remove('hidden');
      if (accountManifestTableBody) {
        accountManifestTableBody.innerHTML = manifestItems.map(it => `
          <tr>
            <td class="mono">${escapeHtml(it.index || '')}</td>
            <td class="mono"><a href="${escapeHtml(it.postUrl || '#')}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.postId || '')}</a></td>
            <td><span class="type-pill ${(it.postType || 'video').toLowerCase().replace(/\s+/g, '-')}">${escapeHtml(it.postType || 'VIDEO')}</span></td>
            <td class="mono" style="font-size: 11px;">${escapeHtml(it.filename || '')}</td>
            <td><span class="status-pill ${it.status === 'SUCCESS' ? 'success' : 'failed'}">${escapeHtml(it.status || 'SUCCESS')}</span></td>
            <td>${Number(it.retries || 0)}</td>
            <td class="manifest-reason">${escapeHtml(it.reason || (it.status === 'SUCCESS' ? 'Verified OK' : 'Failed'))}</td>
          </tr>
        `).join('');
      }
    };

    updateLiveUI('Starting download pool...');

    const concurrency = 2;
    let nextIdx = 0;

    const worker = async () => {
      while (nextIdx < mediaItems.length) {
        const item = mediaItems[nextIdx++];
        const rawUrl = (item.candidateUrls && item.candidateUrls[0]) || '';
        const itemType = item.mediaKind === 'video' ? 'video' : 'photo';
        let retries = 0;
        let downloadedData = null;
        let errMsg = '';

        if (!rawUrl) {
          errMsg = 'No direct URL available';
        } else {
          for (let att = 0; att < 3; att++) {
            if (att > 0) {
              retries += 1;
              retryCounter += 1;
              updateLiveUI(`Retrying item ${item.postId}...`);
              await new Promise(r => setTimeout(r, 800));
            }
            const res = await fetchMediaBytes(rawUrl, username, itemType);
            if (res.ok && res.data) {
              downloadedData = res.data;
              break;
            } else {
              errMsg = res.error || 'Download failed';
            }
          }
        }

        processedCount += 1;

        if (downloadedData) {
          zipBuilder.addFile(item.archivePath, downloadedData);
          accountState.downloadedFilesMap.set(item.archivePath, downloadedData);
          if (item.mediaKind === 'video') videosCount += 1;
          else if (item.mediaKind === 'single_photo') singlePhotosCount += 1;
          else if (item.mediaKind === 'slideshow_image') {
            slideshowImagesCount += 1;
            slideshowPostsSet.add(item.postId);
          }

          manifestItems.push({
            index: manifestItems.length + 1,
            postId: item.postId,
            postUrl: item.postUrl,
            postType: item.postType,
            filename: item.archivePath,
            status: 'SUCCESS',
            retries,
            reason: 'Verified OK',
          });
        } else {
          failedCount += 1;
          accountState.failedItemsList.push(item);
          manifestItems.push({
            index: manifestItems.length + 1,
            postId: item.postId,
            postUrl: item.postUrl,
            postType: item.postType,
            filename: item.archivePath,
            status: 'FAILED',
            retries,
            reason: errMsg || 'Corrupt or blocked media stream',
          });
        }

        updateLiveUI(`Downloading media... ${processedCount} / ${totalMediaCount}`);
      }
    };

    const pool = [];
    for (let c = 0; c < Math.min(concurrency, mediaItems.length); c++) {
      pool.push(worker());
    }
    await Promise.all(pool);

    // Creating & validating ZIP
    if (accountJobStageText) accountJobStageText.textContent = 'Building and validating ZIP archive...';
    if (accountJobStateBadge) accountJobStateBadge.textContent = 'CREATING ZIP';
    if (accountJobPercentText) accountJobPercentText.textContent = '95%';
    if (accountJobProgressBar) accountJobProgressBar.style.width = '95%';

    await new Promise(r => setTimeout(r, 60));

    const zipBlob = zipBuilder.buildBlob();
    const actualZipSize = zipBlob.size;
    const formattedZipSize = formatBytes(actualZipSize);
    const finalZipName = targetZipFilename || `mdy.web.id-${username}-${Math.random().toString(36).slice(2, 10)}.zip`;

    accountState.activeZipBlob = zipBlob;
    accountState.activeZipFilename = finalZipName;

    // Final UI updates
    if (accountJobSpinner) accountJobSpinner.classList.add('hidden');
    if (accountJobStateBadge) accountJobStateBadge.textContent = 'COMPLETED';
    if (accountJobStageText) accountJobStageText.textContent = 'Ready';
    if (accountJobPercentText) accountJobPercentText.textContent = '100%';
    if (accountJobProgressBar) accountJobProgressBar.style.width = '100%';

    if (accountStatZipSize) accountStatZipSize.textContent = formattedZipSize;
    if (accountStatDownloaded) accountStatDownloaded.textContent = String(zipBuilder.files.length);
    if (accountStatFailed) accountStatFailed.textContent = String(failedCount);
    if (accountStatRetrying) accountStatRetrying.textContent = String(retryCounter);

    if (manifestSummaryCards) {
      manifestSummaryCards.innerHTML = `
        <div class="manifest-card">
          <span class="manifest-card-num">${targetPosts.length}</span>
          <span class="manifest-card-lbl">Posts Found</span>
        </div>
        <div class="manifest-card">
          <span class="manifest-card-num">${videosCount}</span>
          <span class="manifest-card-lbl">Videos</span>
        </div>
        <div class="manifest-card">
          <span class="manifest-card-num">${singlePhotosCount}</span>
          <span class="manifest-card-lbl">Single Photos</span>
        </div>
        <div class="manifest-card">
          <span class="manifest-card-num">${slideshowPostsSet.size}</span>
          <span class="manifest-card-lbl">Slideshow Posts</span>
        </div>
        <div class="manifest-card">
          <span class="manifest-card-num">${slideshowImagesCount}</span>
          <span class="manifest-card-lbl">Slideshow Images</span>
        </div>
        <div class="manifest-card highlight">
          <span class="manifest-card-num">${videosCount + singlePhotosCount + slideshowImagesCount}</span>
          <span class="manifest-card-lbl">Total Media</span>
        </div>
        <div class="manifest-card ${failedCount > 0 ? 'failed' : ''}">
          <span class="manifest-card-num">${failedCount}</span>
          <span class="manifest-card-lbl">Failed</span>
        </div>
        <div class="manifest-card">
          <span class="manifest-card-num">${retryCounter}</span>
          <span class="manifest-card-lbl">Retrying</span>
        </div>
        <div class="manifest-card success">
          <span class="manifest-card-num">${zipBuilder.files.length}</span>
          <span class="manifest-card-lbl">Files in ZIP</span>
        </div>
      `;
    }

    if (accountReadyZipName) accountReadyZipName.textContent = finalZipName;
    if (accountReadyZipSize) accountReadyZipSize.textContent = formattedZipSize;
    if (accountReadyMediaSummary) {
      accountReadyMediaSummary.textContent = `${zipBuilder.files.length} files (${videosCount} videos, ${singlePhotosCount} single photos, ${slideshowImagesCount} slideshow images in ${slideshowPostsSet.size} slideshows)`;
    }
    if (accountReadyFailedSummary) {
      accountReadyFailedSummary.textContent = `${failedCount} failed`;
    }

    const blobUrl = URL.createObjectURL(zipBlob);
    if (downloadAccountZipLink) {
      downloadAccountZipLink.href = blobUrl;
      downloadAccountZipLink.setAttribute('download', finalZipName);
      downloadAccountZipLink.onclick = (e) => {
        triggerIosCompatibleDownload(zipBlob, finalZipName);
        e.preventDefault();
      };
    }

    if (dockStatusOrb) dockStatusOrb.classList.add('ready');
    if (dockDownloadBtn) {
      dockDownloadBtn.href = blobUrl;
      dockDownloadBtn.setAttribute('download', finalZipName);
      dockDownloadBtn.classList.remove('hidden');
      dockDownloadBtn.onclick = (e) => {
        triggerIosCompatibleDownload(zipBlob, finalZipName);
        e.preventDefault();
      };
    }

    if (accountRetryFailedBtn) {
      if (failedCount > 0) {
        accountRetryFailedBtn.classList.remove('hidden');
      } else {
        accountRetryFailedBtn.classList.add('hidden');
      }
    }

    // Validation complete: reveal banner
    if (accountPackReadyBanner) {
      accountPackReadyBanner.classList.remove('hidden');
    }

    accountState.activeJobId = null;
    updateAccountSelectionUI();
  }

  async function retryFailedMediaItems() {
    if (!accountState.failedItemsList || accountState.failedItemsList.length === 0) return;
    const itemsToRetry = [...accountState.failedItemsList];
    accountState.failedItemsList = [];

    const username = accountState.analyzedUsername || 'tiktok';
    let newlyRecovered = 0;

    for (const item of itemsToRetry) {
      const rawUrl = (item.candidateUrls && item.candidateUrls[0]) || '';
      const itemType = item.mediaKind === 'video' ? 'video' : 'photo';
      const res = await fetchMediaBytes(rawUrl, username, itemType);
      if (res.ok && res.data) {
        accountState.downloadedFilesMap.set(item.archivePath, res.data);
        newlyRecovered += 1;
        // Update manifest item status
        const found = accountState.activeManifestItems.find(m => m.filename === item.archivePath);
        if (found) {
          found.status = 'SUCCESS';
          found.retries = (found.retries || 0) + 1;
          found.reason = 'Verified OK (Retried)';
        }
      } else {
        accountState.failedItemsList.push(item);
        const found = accountState.activeManifestItems.find(m => m.filename === item.archivePath);
        if (found) {
          found.retries = (found.retries || 0) + 1;
          found.reason = res.error || 'Retry failed';
        }
      }
    }

    // Rebuild zip with all recovered files
    const newZip = new MDYZipBuilder();
    for (const [name, data] of accountState.downloadedFilesMap.entries()) {
      newZip.addFile(name, data);
    }

    const zipBlob = newZip.buildBlob();
    const formattedZipSize = formatBytes(zipBlob.size);
    const finalZipName = accountState.activeZipFilename;

    accountState.activeZipBlob = zipBlob;
    if (accountStatZipSize) accountStatZipSize.textContent = formattedZipSize;
    if (accountReadyZipSize) accountReadyZipSize.textContent = formattedZipSize;
    if (accountStatDownloaded) accountStatDownloaded.textContent = String(newZip.files.length);
    if (accountStatFailed) accountStatFailed.textContent = String(accountState.failedItemsList.length);

    const blobUrl = URL.createObjectURL(zipBlob);
    if (downloadAccountZipLink) {
      downloadAccountZipLink.href = blobUrl;
      downloadAccountZipLink.setAttribute('download', finalZipName);
      downloadAccountZipLink.onclick = (e) => {
        triggerIosCompatibleDownload(zipBlob, finalZipName);
        e.preventDefault();
      };
    }
    if (dockDownloadBtn) {
      dockDownloadBtn.href = blobUrl;
      dockDownloadBtn.setAttribute('download', finalZipName);
      dockDownloadBtn.onclick = (e) => {
        triggerIosCompatibleDownload(zipBlob, finalZipName);
        e.preventDefault();
      };
    }

    if (accountRetryFailedBtn) {
      if (accountState.failedItemsList.length > 0) {
        accountRetryFailedBtn.classList.remove('hidden');
      } else {
        accountRetryFailedBtn.classList.add('hidden');
      }
    }

    if (accountManifestTableBody) {
      accountManifestTableBody.innerHTML = accountState.activeManifestItems.map(it => `
        <tr>
          <td class="mono">${escapeHtml(it.index || '')}</td>
          <td class="mono"><a href="${escapeHtml(it.postUrl || '#')}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.postId || '')}</a></td>
          <td><span class="type-pill ${(it.postType || 'video').toLowerCase().replace(/\s+/g, '-')}">${escapeHtml(it.postType || 'VIDEO')}</span></td>
          <td class="mono" style="font-size: 11px;">${escapeHtml(it.filename || '')}</td>
          <td><span class="status-pill ${it.status === 'SUCCESS' ? 'success' : 'failed'}">${escapeHtml(it.status || 'SUCCESS')}</span></td>
          <td>${Number(it.retries || 0)}</td>
          <td class="manifest-reason">${escapeHtml(it.reason || (it.status === 'SUCCESS' ? 'Verified OK' : 'Failed'))}</td>
        </tr>
      `).join('');
    }
  }

  async function startAccountPackJob(useSelectedOnly) {
    if (accountState.activeJobId) {
      return;
    }

    const username =
      accountState.analyzedUsername ||
      (accountUsernameInput && accountUsernameInput.value.trim()) ||
      '';
    if (!username) {
      showAccountError('Masukkan username TikTok terlebih dahulu.');
      return;
    }

    const selectedPostIds = useSelectedOnly
      ? Array.from(accountState.selectedIds)
      : Array.from(new Set(accountState.posts.map(p => String(p.id))));

    if (selectedPostIds.length === 0) {
      showAccountError('Pilih minimal 1 postingan untuk diunduh.');
      return;
    }

    showAccountError('');
    if (accountPackReadyBanner) accountPackReadyBanner.classList.add('hidden');
    if (accountJobProgressSection) accountJobProgressSection.classList.remove('hidden');
    if (accountJobSpinner) accountJobSpinner.classList.remove('hidden');
    if (accountJobStateBadge) accountJobStateBadge.textContent = 'QUEUED';
    if (accountJobStageText) accountJobStageText.textContent = STAGE_LABELS.queued;
    if (accountJobPercentText) accountJobPercentText.textContent = '0%';
    if (accountJobProgressBar) accountJobProgressBar.style.width = '0%';

    try {
      const res = await fetch('/api/account-pack/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          mediaType: accountState.mediaType,
          limit: selectedPostIds.length > 0 ? selectedPostIds.length : accountState.limit,
          sort: accountState.sort,
          selectedPostIds,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success || !payload.jobId) {
        if (accountJobProgressSection) accountJobProgressSection.classList.add('hidden');
        showAccountError(
          (payload.error && payload.error.message) || 'Gagal memulai pembuatan paket ZIP.'
        );
        return;
      }

      accountState.activeJobId = payload.jobId;
      updateAccountSelectionUI();

      // If running on Edge where payload.zipSize is 0, execute client-side download pool directly
      if (typeof payload.zipSize === 'number' && payload.zipSize === 0) {
        await executeClientAccountPack(selectedPostIds, payload.zipFilename, payload.jobId, payload.manifest);
        return;
      }

      await pollAccountJobStatus(payload.jobId);
      if (accountState.activeJobId === payload.jobId) {
        accountState.pollTimer = setInterval(() => {
          pollAccountJobStatus(payload.jobId);
        }, 1200);
      }
    } catch (_) {
      if (accountJobProgressSection) accountJobProgressSection.classList.add('hidden');
      showAccountError('Gagal menghubungi server untuk membuat paket ZIP.');
    }
  }

  if (downloadSelectedPackBtn) {
    downloadSelectedPackBtn.addEventListener('click', () => startAccountPackJob(true));
  }
  if (downloadAllPackBtn) {
    downloadAllPackBtn.addEventListener('click', () => startAccountPackJob(false));
  }
  if (accountRetryFailedBtn) {
    accountRetryFailedBtn.addEventListener('click', async () => {
      if (!accountState.failedItemsList || accountState.failedItemsList.length === 0) return;
      accountRetryFailedBtn.disabled = true;
      accountRetryFailedBtn.textContent = 'Retrying Failed Media...';
      try {
        await retryFailedMediaItems();
      } finally {
        accountRetryFailedBtn.disabled = false;
        accountRetryFailedBtn.textContent = 'Retry Failed Media';
      }
    });
  }

  if (accountPackForm) {
    accountPackForm.addEventListener('submit', async e => {
      e.preventDefault();
      if (accountState.isAnalyzing) return;

      const username = (accountUsernameInput && accountUsernameInput.value.trim()) || '';
      if (!username) {
        showAccountError('Masukkan username TikTok (contoh: @username atau https://www.tiktok.com/@username).');
        return;
      }

      showAccountError('');
      accountState.isAnalyzing = true;
      if (analyzeAccountBtn) {
        analyzeAccountBtn.disabled = true;
        analyzeAccountBtn.classList.add('is-analyzing');
      }
      if (analyzeAccountBtnLabel) analyzeAccountBtnLabel.textContent = 'Analyzing...';
      if (analyzeAccountSpinner) analyzeAccountSpinner.classList.remove('hidden');
      if (accountPackResult) accountPackResult.classList.remove('hidden');
      if (accountPackStatusText) {
        accountPackStatusText.textContent = `Scanning @${username.replace(/^@/, '')}...`;
      }

      try {
        const res = await fetch('/api/account-pack/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            mediaType: accountState.mediaType,
            limit: accountState.limit,
            sort: accountState.sort,
          }),
        });
        const payload = await res.json();
        if (!res.ok || !payload.success) {
          const msg =
            (payload.error && payload.error.message) ||
            'Gagal memindai akun TikTok. Silakan coba lagi.';
          showAccountError(msg);
          if (accountPackStatusText) accountPackStatusText.textContent = msg;
          return;
        }

        renderAccountAnalysis(payload);
        if (accountPackStatusText) {
          accountPackStatusText.textContent = `@${payload.username}: ${payload.summary.total} posts (${payload.summary.videos} videos, ${payload.summary.photos} slideshows) ready for ZIP download.`;
        }
      } catch (_) {
        const msg = 'Gagal menghubungi server saat memindai akun TikTok.';
        showAccountError(msg);
        if (accountPackStatusText) accountPackStatusText.textContent = msg;
      } finally {
        accountState.isAnalyzing = false;
        if (analyzeAccountBtn) {
          analyzeAccountBtn.disabled = false;
          analyzeAccountBtn.classList.remove('is-analyzing');
        }
        if (analyzeAccountBtnLabel) analyzeAccountBtnLabel.textContent = 'Analyze Account';
        if (analyzeAccountSpinner) analyzeAccountSpinner.classList.add('hidden');
      }
    });
  }

  // ==========================
  // INSTAGRAM ACCOUNT PACK CONTROLLER (Isolated from TikTok & Single-URL Downloader)
  // ==========================
  const igAccountPackForm = document.getElementById('igAccountPackForm');
  const igAccountUsernameInput = document.getElementById('igAccountUsernameInput');
  const igAnalyzeAccountBtn = document.getElementById('igAnalyzeAccountBtn');
  const igAnalyzeAccountBtnLabel = document.getElementById('igAnalyzeAccountBtnLabel');
  const igAnalyzeAccountSpinner = document.getElementById('igAnalyzeAccountSpinner');
  const igAccountInputError = document.getElementById('igAccountInputError');
  const igAccountTypeOptions = document.getElementById('igAccountTypeOptions');
  const igAccountLimitOptions = document.getElementById('igAccountLimitOptions');
  const igAccountSortOptions = document.getElementById('igAccountSortOptions');
  const igAccountAnalysisWorkspace = document.getElementById('igAccountAnalysisWorkspace');
  const igAccountProfileAvatar = document.getElementById('igAccountProfileAvatar');
  const igAccountProfileAvatarFallback = document.getElementById('igAccountProfileAvatarFallback');
  const igAccountDisplayName = document.getElementById('igAccountDisplayName');
  const igAccountUsernameBadge = document.getElementById('igAccountUsernameBadge');
  const igAccountSignature = document.getElementById('igAccountSignature');
  const igAccountFollowersPill = document.getElementById('igAccountFollowersPill');
  const igAccountFoundTotalPill = document.getElementById('igAccountFoundTotalPill');
  const igAccountFoundPhotosPill = document.getElementById('igAccountFoundPhotosPill');
  const igAccountFoundCarouselsPill = document.getElementById('igAccountFoundCarouselsPill');
  const igAccountFoundVideosPill = document.getElementById('igAccountFoundVideosPill');
  const igAccountSelectAllCheckbox = document.getElementById('igAccountSelectAllCheckbox');
  const igAccountSelectionCountText = document.getElementById('igAccountSelectionCountText');
  const igSelectAllBtn = document.getElementById('igSelectAllBtn');
  const igDeselectAllBtn = document.getElementById('igDeselectAllBtn');
  const igDownloadSelectedPackBtn = document.getElementById('igDownloadSelectedPackBtn');
  const igDownloadAllPackBtn = document.getElementById('igDownloadAllPackBtn');
  const igAccountPostsGrid = document.getElementById('igAccountPostsGrid');
  const igAccountJobProgressSection = document.getElementById('igAccountJobProgressSection');
  const igAccountJobSpinner = document.getElementById('igAccountJobSpinner');
  const igAccountJobStateBadge = document.getElementById('igAccountJobStateBadge');
  const igAccountJobStageText = document.getElementById('igAccountJobStageText');
  const igAccountJobPercentText = document.getElementById('igAccountJobPercentText');
  const igAccountJobProgressBar = document.getElementById('igAccountJobProgressBar');
  const igStatDiscovered = document.getElementById('igStatDiscovered');
  const igStatProcessed = document.getElementById('igStatProcessed');
  const igStatPhotos = document.getElementById('igStatPhotos');
  const igStatCarouselPosts = document.getElementById('igStatCarouselPosts');
  const igStatCarouselImages = document.getElementById('igStatCarouselImages');
  const igStatVideos = document.getElementById('igStatVideos');
  const igStatReels = document.getElementById('igStatReels');
  const igStatTotalMedia = document.getElementById('igStatTotalMedia');
  const igStatFailed = document.getElementById('igStatFailed');
  const igStatDownloaded = document.getElementById('igStatDownloaded');
  const igStatZipSize = document.getElementById('igStatZipSize');
  const igAccountPackReadyBanner = document.getElementById('igAccountPackReadyBanner');
  const igAccountReadyZipName = document.getElementById('igAccountReadyZipName');
  const igAccountReadyZipSize = document.getElementById('igAccountReadyZipSize');
  const igAccountReadyMediaSummary = document.getElementById('igAccountReadyMediaSummary');
  const igAccountReadyFailedSummary = document.getElementById('igAccountReadyFailedSummary');
  const igDownloadAccountZipLink = document.getElementById('igDownloadAccountZipLink');
  const igAccountManifestContainer = document.getElementById('igAccountManifestContainer');
  const igManifestSummaryCards = document.getElementById('igManifestSummaryCards');
  const igAccountManifestTableBody = document.getElementById('igAccountManifestTableBody');
  const igAccountRetryFailedBtn = document.getElementById('igAccountRetryFailedBtn');

  const igAccountState = {
    mediaType: 'all',
    limit: 25,
    sort: 'latest',
    analyzedUsername: null,
    posts: [],
    selectedIds: new Set(),
    activeJobId: null,
    pollTimer: null,
    isAnalyzing: false,
    failedItemsList: [],
    downloadedFilesMap: new Map(),
    activeManifestItems: [],
    activeZipFilename: null,
    activeZipBlob: null,
  };

  function showIgAccountError(msg) {
    if (!igAccountInputError) return;
    if (!msg) {
      igAccountInputError.textContent = '';
      igAccountInputError.classList.add('hidden');
      return;
    }
    igAccountInputError.textContent = msg;
    igAccountInputError.classList.remove('hidden');
  }

  function updateIgSelectionUI() {
    const total = igAccountState.posts.length;
    const selected = igAccountState.selectedIds.size;
    if (igAccountSelectionCountText) {
      igAccountSelectionCountText.textContent = `${selected} / ${total} selected`;
    }
    if (igAccountSelectAllCheckbox) {
      igAccountSelectAllCheckbox.checked = total > 0 && selected === total;
      igAccountSelectAllCheckbox.indeterminate = selected > 0 && selected < total;
    }
    if (igDownloadSelectedPackBtn) {
      igDownloadSelectedPackBtn.disabled = selected === 0 || Boolean(igAccountState.activeJobId);
      igDownloadSelectedPackBtn.textContent = selected > 0 ? `Download Selected (${selected})` : 'Download Selected';
    }
    if (igDownloadAllPackBtn) {
      igDownloadAllPackBtn.disabled = total === 0 || Boolean(igAccountState.activeJobId);
    }
  }

  function renderIgPostsGrid(posts) {
    if (!igAccountPostsGrid) return;
    igAccountPostsGrid.innerHTML = '';
    if (!Array.isArray(posts) || posts.length === 0) {
      igAccountPostsGrid.innerHTML = '<p class="empty-subtitle" style="grid-column: 1 / -1; text-align:center; padding: 24px 0;">Tidak ada postingan Instagram publik pada filter ini.</p>';
      updateIgSelectionUI();
      return;
    }

    const INITIAL_BATCH = 60;
    let renderedCount = 0;

    const createCard = post => {
      const card = document.createElement('div');
      card.className = 'account-post-card';
      card.setAttribute('role', 'listitem');
      const isSelected = igAccountState.selectedIds.has(String(post.id));
      if (isSelected) card.classList.add('selected');

      const typeLabel =
        post.type === 'carousel'
          ? `CAROUSEL (${post.mediaCount || (post.mediaItems ? post.mediaItems.length : 1)})`
          : post.type === 'reel'
          ? 'REEL'
          : post.type === 'video'
          ? 'VIDEO'
          : 'PHOTO';

      const thumbSrc = post.thumbnail || '';
      const dateStr = post.createdAt ? new Date(post.createdAt * 1000).toLocaleDateString() : 'Instagram';

      card.innerHTML = `
        <div class="account-post-thumb-wrap">
          ${thumbSrc ? `<img class="account-post-thumb" src="${escapeHtml(thumbSrc)}" alt="IG Post thumbnail" loading="lazy" />` : '<div class="account-avatar-fallback" style="width:100%;height:100%;">IG</div>'}
          <label class="account-post-checkbox-wrap" aria-label="Select Instagram post ${escapeHtml(post.id)}">
            <input type="checkbox" class="ig-post-checkbox" data-post-id="${escapeHtml(post.id)}" ${isSelected ? 'checked' : ''} />
          </label>
          <span class="account-post-type-badge">${escapeHtml(typeLabel)}</span>
        </div>
        <div class="account-post-body">
          <p class="account-post-caption">${escapeHtml(post.caption || `Instagram post ${post.id}`)}</p>
          <div class="account-post-meta">
            <span>${escapeHtml(dateStr)}</span>
            <span class="mono">${escapeHtml(String(post.id).slice(-8))}</span>
          </div>
        </div>
      `;

      const cb = card.querySelector('.ig-post-checkbox');
      card.addEventListener('click', ev => {
        if (ev.target && ev.target.classList && ev.target.classList.contains('ig-post-checkbox')) return;
        if (cb) {
          cb.checked = !cb.checked;
          cb.dispatchEvent(new Event('change'));
        }
      });

      if (cb) {
        cb.addEventListener('change', () => {
          const id = String(post.id);
          if (cb.checked) {
            igAccountState.selectedIds.add(id);
            card.classList.add('selected');
          } else {
            igAccountState.selectedIds.delete(id);
            card.classList.remove('selected');
          }
          updateIgSelectionUI();
        });
      }
      return card;
    };

    const appendBatch = count => {
      const fragment = document.createDocumentFragment();
      const end = Math.min(renderedCount + count, posts.length);
      for (let i = renderedCount; i < end; i += 1) {
        fragment.appendChild(createCard(posts[i]));
      }
      renderedCount = end;
      const existingMore = igAccountPostsGrid.querySelector('.ig-more-wrap');
      if (existingMore) existingMore.remove();
      igAccountPostsGrid.appendChild(fragment);

      if (renderedCount < posts.length) {
        const moreWrap = document.createElement('div');
        moreWrap.className = 'account-more-wrap ig-more-wrap';
        const remaining = posts.length - renderedCount;
        const moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'btn-secondary';
        moreBtn.textContent = `Show More (${remaining} remaining posts)`;
        moreBtn.addEventListener('click', () => appendBatch(60));
        moreWrap.appendChild(moreBtn);
        igAccountPostsGrid.appendChild(moreWrap);
      }
    };

    appendBatch(INITIAL_BATCH);
    updateIgSelectionUI();
  }

  function renderIgAccountAnalysis(data) {
    if (!igAccountAnalysisWorkspace) return;
    igAccountAnalysisWorkspace.classList.remove('hidden');

    const profile = data.profile || {};
    igAccountState.analyzedUsername = profile.username || data.username;
    igAccountState.posts = Array.isArray(data.posts) ? data.posts : [];
    igAccountState.selectedIds = new Set(igAccountState.posts.map(p => String(p.id)));

    if (igAccountDisplayName) igAccountDisplayName.textContent = profile.displayName || `@${profile.username}`;
    if (igAccountUsernameBadge) igAccountUsernameBadge.textContent = `@${profile.username || 'instagram'}`;
    if (igAccountSignature) igAccountSignature.textContent = profile.signature || '';

    if (igAccountProfileAvatar && igAccountProfileAvatarFallback) {
      if (profile.avatar) {
        igAccountProfileAvatar.src = profile.avatar;
        igAccountProfileAvatar.classList.remove('hidden');
        igAccountProfileAvatarFallback.classList.add('hidden');
      } else {
        igAccountProfileAvatar.classList.add('hidden');
        igAccountProfileAvatarFallback.classList.remove('hidden');
        igAccountProfileAvatarFallback.textContent = (profile.username || 'I').charAt(0).toUpperCase();
      }
    }

    if (igAccountFollowersPill) {
      const f = profile.followers;
      igAccountFollowersPill.textContent =
        f !== null && f !== undefined ? `Followers: ${Number(f).toLocaleString()}` : 'Followers: —';
    }
    const summary = data.summary || {};
    if (igAccountFoundTotalPill) igAccountFoundTotalPill.textContent = `Found: ${summary.total ?? igAccountState.posts.length} posts`;
    if (igAccountFoundPhotosPill) igAccountFoundPhotosPill.textContent = `Photos: ${summary.photos || 0}`;
    if (igAccountFoundCarouselsPill) igAccountFoundCarouselsPill.textContent = `Carousels: ${summary.carousels || 0}`;
    if (igAccountFoundVideosPill) {
      igAccountFoundVideosPill.textContent = `Videos/Reels: ${(summary.videos || 0) + (summary.reels || 0)}`;
    }

    renderIgPostsGrid(igAccountState.posts);
  }

  if (igAccountTypeOptions) {
    igAccountTypeOptions.addEventListener('click', e => {
      const btn = e.target.closest('[data-ig-type]');
      if (!btn) return;
      igAccountTypeOptions.querySelectorAll('.option-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      igAccountState.mediaType = btn.dataset.igType || 'all';
    });
  }

  if (igAccountLimitOptions) {
    igAccountLimitOptions.addEventListener('click', e => {
      const btn = e.target.closest('[data-ig-limit]');
      if (!btn) return;
      igAccountLimitOptions.querySelectorAll('.option-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      const lim = Number.parseInt(btn.dataset.igLimit, 10);
      igAccountState.limit = Number.isFinite(lim) ? lim : 25;
    });
  }

  if (igAccountSortOptions) {
    igAccountSortOptions.addEventListener('click', e => {
      const btn = e.target.closest('[data-ig-sort]');
      if (!btn) return;
      igAccountSortOptions.querySelectorAll('.option-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      igAccountState.sort = btn.dataset.igSort || 'latest';
    });
  }

  if (igAccountSelectAllCheckbox) {
    igAccountSelectAllCheckbox.addEventListener('change', () => {
      const checkAll = igAccountSelectAllCheckbox.checked;
      igAccountState.selectedIds = checkAll ? new Set(igAccountState.posts.map(p => String(p.id))) : new Set();
      if (igAccountPostsGrid) {
        igAccountPostsGrid.querySelectorAll('.ig-post-checkbox').forEach(cb => {
          cb.checked = checkAll;
          const card = cb.closest('.account-post-card');
          if (card) card.classList.toggle('selected', checkAll);
        });
      }
      updateIgSelectionUI();
    });
  }

  if (igSelectAllBtn) {
    igSelectAllBtn.addEventListener('click', () => {
      if (igAccountSelectAllCheckbox) {
        igAccountSelectAllCheckbox.checked = true;
        igAccountSelectAllCheckbox.dispatchEvent(new Event('change'));
      }
    });
  }

  if (igDeselectAllBtn) {
    igDeselectAllBtn.addEventListener('click', () => {
      if (igAccountSelectAllCheckbox) {
        igAccountSelectAllCheckbox.checked = false;
        igAccountSelectAllCheckbox.dispatchEvent(new Event('change'));
      }
    });
  }

  function stopIgAccountPolling() {
    if (igAccountState.pollTimer) {
      clearInterval(igAccountState.pollTimer);
      igAccountState.pollTimer = null;
    }
  }

  function renderIgManifestSummaryAndTable(data) {
    if (!igAccountManifestContainer) return;
    igAccountManifestContainer.classList.remove('hidden');
    const m = data.manifest || {};
    if (igManifestSummaryCards) {
      igManifestSummaryCards.innerHTML = `
        <div class="manifest-card">
          <span class="manifest-card-num">${m.discoveredTotal ?? data.totalPosts ?? 0}</span>
          <span class="manifest-card-lbl">Posts Found</span>
        </div>
        <div class="manifest-card">
          <span class="manifest-card-num">${data.photosDownloaded ?? m.photosDownloaded ?? 0}</span>
          <span class="manifest-card-lbl">Photos</span>
        </div>
        <div class="manifest-card">
          <span class="manifest-card-num">${data.carouselPosts ?? m.carouselPosts ?? 0}</span>
          <span class="manifest-card-lbl">Carousel Posts</span>
        </div>
        <div class="manifest-card">
          <span class="manifest-card-num">${data.carouselImagesDownloaded ?? m.carouselImagesDownloaded ?? 0}</span>
          <span class="manifest-card-lbl">Carousel Items</span>
        </div>
        <div class="manifest-card">
          <span class="manifest-card-num">${data.videosDownloaded ?? m.videosDownloaded ?? 0}</span>
          <span class="manifest-card-lbl">Videos</span>
        </div>
        <div class="manifest-card">
          <span class="manifest-card-num">${data.reelsDownloaded ?? m.reelsDownloaded ?? 0}</span>
          <span class="manifest-card-lbl">Reels</span>
        </div>
        <div class="manifest-card highlight">
          <span class="manifest-card-num">${data.totalMediaFiles ?? data.downloadedFiles ?? 0}</span>
          <span class="manifest-card-lbl">Total Media</span>
        </div>
        <div class="manifest-card ${(data.failedFiles ?? m.failed ?? 0) > 0 ? 'failed' : ''}">
          <span class="manifest-card-num">${data.failedFiles ?? m.failed ?? 0}</span>
          <span class="manifest-card-lbl">Failed</span>
        </div>
        <div class="manifest-card success">
          <span class="manifest-card-num">${data.downloadedFiles ?? m.zipMediaCount ?? 0}</span>
          <span class="manifest-card-lbl">Files in ZIP</span>
        </div>
      `;
    }
    if (igAccountManifestTableBody && Array.isArray(m.items)) {
      igAccountManifestTableBody.innerHTML = m.items.map(it => `
        <tr>
          <td class="mono">${escapeHtml(it.index || '')}</td>
          <td class="mono"><a href="${escapeHtml(it.postUrl || '#')}" target="_blank" rel="noopener noreferrer">${escapeHtml(it.postId || '')}</a></td>
          <td><span class="type-pill ${(it.postType || 'photo').toLowerCase().replace(/\s+/g, '-')}">${escapeHtml(it.postType || 'PHOTO')}</span></td>
          <td class="mono" style="font-size: 11px;">${escapeHtml(it.filename || '')}</td>
          <td><span class="status-pill ${(it.downloadStatus || it.status) === 'SUCCESS' ? 'success' : 'failed'}">${escapeHtml(it.downloadStatus || it.status || 'SUCCESS')}</span></td>
          <td>${Number(it.retryCount ?? it.retries ?? 0)}</td>
          <td class="manifest-reason">${escapeHtml(it.errorReason || it.reason || 'Verified OK')}</td>
        </tr>
      `).join('');
    }
  }

  async function fetchIgMediaBytes(item, username) {
    const isVideo = item.mediaKind === 'video';
    const candidates = [];
    if (item.streamUrl) candidates.push(item.streamUrl);
    for (const u of item.candidateUrls || []) {
      candidates.push(makeStreamUrl(u, username, isVideo ? 'video' : 'photo'));
      candidates.push(`/api/fetch-media/download?url=${encodeURIComponent(u)}`);
    }

    let lastErr = 'Failed to retrieve Instagram media';
    for (const url of candidates) {
      if (!url) continue;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 35000);
          const r = await fetch(url, { signal: ctrl.signal });
          clearTimeout(tid);
          if (r.ok) {
            const buf = await r.arrayBuffer();
            if (buf.byteLength > 300) {
              const u8 = new Uint8Array(buf);
              if (isVideo) {
                const hasFtyp = u8.length >= 12 && u8[4] === 0x66 && u8[5] === 0x74 && u8[6] === 0x79 && u8[7] === 0x70;
                const isWebm = u8.length >= 4 && u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf && u8[3] === 0xa3;
                if (hasFtyp || isWebm || u8.length > 8192) {
                  return { ok: true, data: u8, ext: 'mp4' };
                }
                lastErr = 'Invalid video stream';
              } else {
                const isJpg = u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff;
                const isPng = u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47;
                const isWebp = u8.length >= 12 && u8[0] === 0x52 && u8[1] === 0x49 && u8[8] === 0x57 && u8[9] === 0x45;
                if (isJpg) return { ok: true, data: u8, ext: 'jpg' };
                if (isPng) return { ok: true, data: u8, ext: 'png' };
                if (isWebp) return { ok: true, data: u8, ext: 'webp' };
                lastErr = 'Invalid image bytes';
              }
            }
          } else {
            lastErr = `HTTP ${r.status}`;
          }
        } catch (err) {
          lastErr = err && err.name === 'AbortError' ? 'Download timeout' : (err && err.message) || 'Network error';
        }
        await new Promise(res => setTimeout(res, 650));
      }
    }
    return { ok: false, error: lastErr };
  }

  async function executeClientIgAccountPack(selectedPostIds, targetZipFilename, jobId) {
    stopIgAccountPolling();
    igAccountState.activeJobId = jobId;
    updateIgSelectionUI();

    if (igAccountPackReadyBanner) igAccountPackReadyBanner.classList.add('hidden');
    if (igAccountJobProgressSection) igAccountJobProgressSection.classList.remove('hidden');
    if (igAccountJobSpinner) igAccountJobSpinner.classList.remove('hidden');
    if (igAccountJobStateBadge) igAccountJobStateBadge.textContent = 'DOWNLOADING';
    if (igAccountJobStageText) igAccountJobStageText.textContent = 'Extracting Instagram media items...';

    const username = (igAccountState.analyzedUsername || 'instagram').replace(/[^a-zA-Z0-9._]/g, '_');
    const idSet = new Set(selectedPostIds.map(String));
    const targetPosts = igAccountState.posts.filter(p => idSet.has(String(p.id)));

    const mediaTasks = [];
    for (let pIdx = 0; pIdx < targetPosts.length; pIdx += 1) {
      const post = targetPosts[pIdx];
      const safePid = String(post.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      const items = Array.isArray(post.mediaItems) ? post.mediaItems : [];
      const isCarousel = post.type === 'carousel' || items.length > 1;
      for (let mIdx = 0; mIdx < items.length; mIdx += 1) {
        const it = items[mIdx];
        const pad = String(mIdx + 1).padStart(2, '0');
        const defExt = it.type === 'video' ? 'mp4' : 'jpg';
        const baseName = isCarousel ? `${username}_${safePid}_${pad}.${defExt}` : `${username}_${safePid}.${defExt}`;
        mediaTasks.push({
          postId: String(post.id),
          postUrl: post.url,
          postType: post.postType || 'PHOTO',
          postCategory: post.type,
          isCarousel,
          mediaKind: it.type === 'video' ? 'video' : 'photo',
          streamUrl: it.streamUrl || null,
          candidateUrls: it.candidateUrls || (it.rawSrc ? [it.rawSrc] : []),
          archivePath: baseName,
        });
      }
    }

    const zipBuilder = new MDYZipBuilder();
    const manifestItems = [];
    igAccountState.activeManifestItems = manifestItems;
    igAccountState.failedItemsList = [];
    igAccountState.downloadedFilesMap = new Map();

    let processedCount = 0;
    let photosCount = 0;
    const carouselPostSet = new Set();
    let carouselImgsCount = 0;
    let videosCount = 0;
    let reelsCount = 0;
    let failedCount = 0;
    const totalTasks = mediaTasks.length;

    const updateIgLiveUI = (stageText = 'Downloading Instagram media...') => {
      const pct = Math.min(92, Math.round((processedCount / (totalTasks || 1)) * 92));
      if (igAccountJobPercentText) igAccountJobPercentText.textContent = `${pct}%`;
      if (igAccountJobProgressBar) igAccountJobProgressBar.style.width = `${pct}%`;
      if (igAccountJobStageText) igAccountJobStageText.textContent = stageText;

      if (igStatDiscovered) igStatDiscovered.textContent = `${targetPosts.length} posts`;
      if (igStatProcessed) {
        const postsDone = new Set(manifestItems.map(m => m.postId)).size;
        igStatProcessed.textContent = `${postsDone} / ${targetPosts.length}`;
      }
      if (igStatPhotos) igStatPhotos.textContent = String(photosCount);
      if (igStatCarouselPosts) igStatCarouselPosts.textContent = String(carouselPostSet.size);
      if (igStatCarouselImages) igStatCarouselImages.textContent = String(carouselImgsCount);
      if (igStatVideos) igStatVideos.textContent = String(videosCount);
      if (igStatReels) igStatReels.textContent = String(reelsCount);
      if (igStatTotalMedia) igStatTotalMedia.textContent = String(zipBuilder.files.length);
      if (igStatFailed) igStatFailed.textContent = String(failedCount);
      if (igStatDownloaded) igStatDownloaded.textContent = String(zipBuilder.files.length);
      if (igStatZipSize) igStatZipSize.textContent = '—';

      if (floatingDownloadDock) {
        floatingDownloadDock.classList.remove('hidden');
        if (dockTitleText) dockTitleText.textContent = stageText;
        if (dockPercentText) dockPercentText.textContent = `${pct}%`;
        if (dockProgressBar) dockProgressBar.style.width = `${pct}%`;
        if (dockSubText) {
          dockSubText.textContent = `IG @${username} · ${zipBuilder.files.length} / ${totalTasks} files${failedCount ? ` · ${failedCount} failed` : ''}`;
        }
      }

      renderIgManifestSummaryAndTable({
        totalPosts: targetPosts.length,
        photosDownloaded: photosCount,
        carouselPosts: carouselPostSet.size,
        carouselImagesDownloaded: carouselImgsCount,
        videosDownloaded: videosCount,
        reelsDownloaded: reelsCount,
        totalMediaFiles: zipBuilder.files.length,
        downloadedFiles: zipBuilder.files.length,
        failedFiles: failedCount,
        manifest: {
          discoveredTotal: targetPosts.length,
          failed: failedCount,
          zipMediaCount: zipBuilder.files.length,
          items: manifestItems,
        },
      });
    };

    updateIgLiveUI('Starting Instagram download pool...');

    let nextIdx = 0;
    const concurrency = 2;
    const worker = async () => {
      while (nextIdx < mediaTasks.length) {
        const task = mediaTasks[nextIdx++];
        const res = await fetchIgMediaBytes(task, username);
        processedCount += 1;

        if (res.ok && res.data) {
          const dot = task.archivePath.lastIndexOf('.');
          const stem = dot > 0 ? task.archivePath.slice(0, dot) : task.archivePath;
          const desired = `${stem}.${res.ext}`;
          const finalName = zipBuilder.addFile(desired, res.data);
          igAccountState.downloadedFilesMap.set(finalName, res.data);

          if (task.isCarousel) {
            carouselPostSet.add(task.postId);
            carouselImgsCount += 1;
          } else if (task.postCategory === 'reel') {
            reelsCount += 1;
          } else if (task.postCategory === 'video') {
            videosCount += 1;
          } else {
            photosCount += 1;
          }

          manifestItems.push({
            index: String(manifestItems.length + 1).padStart(3, '0'),
            postId: task.postId,
            postUrl: task.postUrl,
            postType: task.postType,
            filename: finalName,
            downloadStatus: 'SUCCESS',
            retryCount: 0,
            errorReason: 'Verified OK',
          });
        } else {
          failedCount += 1;
          task.failedReason = res.error || 'Failed to retrieve media';
          igAccountState.failedItemsList.push(task);
          manifestItems.push({
            index: String(manifestItems.length + 1).padStart(3, '0'),
            postId: task.postId,
            postUrl: task.postUrl,
            postType: task.postType,
            filename: task.archivePath,
            downloadStatus: 'FAILED',
            retryCount: 1,
            errorReason: task.failedReason,
          });
        }
        updateIgLiveUI(`Downloading Instagram media (${processedCount}/${totalTasks})...`);
      }
    };

    const pool = [];
    for (let i = 0; i < Math.min(concurrency, mediaTasks.length); i += 1) {
      pool.push(worker());
    }
    await Promise.all(pool);

    if (zipBuilder.files.length === 0) {
      igAccountState.activeJobId = null;
      updateIgSelectionUI();
      if (igAccountJobSpinner) igAccountJobSpinner.classList.add('hidden');
      if (igAccountJobStateBadge) igAccountJobStateBadge.textContent = 'FAILED';
      showIgAccountError('Tidak ada file media Instagram yang berhasil diunduh ke dalam ZIP.');
      return;
    }

    if (igAccountJobStageText) igAccountJobStageText.textContent = 'Building & verifying flat ZIP archive...';
    if (igAccountJobPercentText) igAccountJobPercentText.textContent = '96%';
    if (igAccountJobProgressBar) igAccountJobProgressBar.style.width = '96%';

    const zipBlob = zipBuilder.buildBlob();
    const formattedZipSize = formatBytes(zipBlob.size);
    const finalZipName = targetZipFilename || `mdy.web.id-ig-${username}.zip`;
    igAccountState.activeZipFilename = finalZipName;
    igAccountState.activeZipBlob = zipBlob;
    igAccountState.activeJobId = null;
    updateIgSelectionUI();

    if (igAccountJobSpinner) igAccountJobSpinner.classList.add('hidden');
    if (igAccountJobStateBadge) igAccountJobStateBadge.textContent = 'COMPLETED';
    if (igAccountJobStageText) igAccountJobStageText.textContent = 'Ready';
    if (igAccountJobPercentText) igAccountJobPercentText.textContent = '100%';
    if (igAccountJobProgressBar) igAccountJobProgressBar.style.width = '100%';
    if (igStatZipSize) igStatZipSize.textContent = formattedZipSize;
    if (igStatDownloaded) igStatDownloaded.textContent = String(zipBuilder.files.length);

    if (igAccountPackReadyBanner) igAccountPackReadyBanner.classList.remove('hidden');
    if (igAccountReadyZipName) igAccountReadyZipName.textContent = finalZipName;
    if (igAccountReadyZipSize) igAccountReadyZipSize.textContent = formattedZipSize;
    if (igAccountReadyMediaSummary) {
      igAccountReadyMediaSummary.textContent = `${zipBuilder.files.length} files (${photosCount} photos, ${carouselImgsCount} carousel items in ${carouselPostSet.size} posts, ${videosCount} videos, ${reelsCount} reels)`;
    }
    if (igAccountReadyFailedSummary) igAccountReadyFailedSummary.textContent = `${failedCount} failed`;

    const blobUrl = URL.createObjectURL(zipBlob);
    if (igDownloadAccountZipLink) {
      igDownloadAccountZipLink.href = blobUrl;
      igDownloadAccountZipLink.setAttribute('download', finalZipName);
      igDownloadAccountZipLink.onclick = e => {
        triggerIosCompatibleDownload(zipBlob, finalZipName);
        e.preventDefault();
      };
    }

    if (igAccountRetryFailedBtn) {
      igAccountRetryFailedBtn.classList.toggle('hidden', igAccountState.failedItemsList.length === 0);
    }

    if (floatingDownloadDock) {
      floatingDownloadDock.classList.remove('hidden');
      if (dockTitleText) dockTitleText.textContent = 'Instagram ZIP Ready!';
      if (dockPercentText) dockPercentText.textContent = '100%';
      if (dockProgressBar) dockProgressBar.style.width = '100%';
      if (dockSubText) dockSubText.textContent = `${finalZipName} · ${formattedZipSize}`;
      if (dockStatusOrb) dockStatusOrb.classList.add('ready');
      if (dockDownloadBtn) {
        dockDownloadBtn.href = blobUrl;
        dockDownloadBtn.setAttribute('download', finalZipName);
        dockDownloadBtn.classList.remove('hidden');
        dockDownloadBtn.onclick = e => {
          triggerIosCompatibleDownload(zipBlob, finalZipName);
          e.preventDefault();
        };
      }
    }
  }

  async function retryFailedIgMediaItems() {
    const failed = [...(igAccountState.failedItemsList || [])];
    if (failed.length === 0) return;
    igAccountState.failedItemsList = [];
    const username = igAccountState.analyzedUsername || 'instagram';

    for (const task of failed) {
      const res = await fetchIgMediaBytes(task, username);
      const row = igAccountState.activeManifestItems.find(m => m.filename === task.archivePath && m.postId === task.postId);
      if (res.ok && res.data) {
        const stem = task.archivePath.replace(/\.[^.]+$/, '');
        const resolvedName = res.ext ? `${stem}.${res.ext}` : task.archivePath;
        task.archivePath = resolvedName;
        igAccountState.downloadedFilesMap.set(resolvedName, res.data);
        if (row) {
          row.filename = resolvedName;
          row.downloadStatus = 'SUCCESS';
          row.retryCount = (row.retryCount || 0) + 1;
          row.errorReason = 'Verified OK (Retried)';
        }
      } else {
        igAccountState.failedItemsList.push(task);
        if (row) {
          row.retryCount = (row.retryCount || 0) + 1;
          row.errorReason = res.error || 'Retry failed';
        }
      }
    }

    const rebuilt = new MDYZipBuilder();
    for (const [name, data] of igAccountState.downloadedFilesMap.entries()) {
      rebuilt.addFile(name, data);
    }
    const zipBlob = rebuilt.buildBlob();
    const formattedSize = formatBytes(zipBlob.size);
    const finalName = igAccountState.activeZipFilename || `mdy.web.id-ig-${username}.zip`;
    igAccountState.activeZipBlob = zipBlob;

    if (igStatZipSize) igStatZipSize.textContent = formattedSize;
    if (igAccountReadyZipSize) igAccountReadyZipSize.textContent = formattedSize;
    if (igStatDownloaded) igStatDownloaded.textContent = String(rebuilt.files.length);
    if (igStatFailed) igStatFailed.textContent = String(igAccountState.failedItemsList.length);
    if (igAccountReadyFailedSummary) igAccountReadyFailedSummary.textContent = `${igAccountState.failedItemsList.length} failed`;
    if (igAccountRetryFailedBtn) {
      igAccountRetryFailedBtn.classList.toggle('hidden', igAccountState.failedItemsList.length === 0);
    }

    const blobUrl = URL.createObjectURL(zipBlob);
    if (igDownloadAccountZipLink) {
      igDownloadAccountZipLink.href = blobUrl;
      igDownloadAccountZipLink.setAttribute('download', finalName);
      igDownloadAccountZipLink.onclick = e => {
        triggerIosCompatibleDownload(zipBlob, finalName);
        e.preventDefault();
      };
    }

    renderIgManifestSummaryAndTable({
      totalPosts: igAccountState.posts.length,
      downloadedFiles: rebuilt.files.length,
      totalMediaFiles: rebuilt.files.length,
      failedFiles: igAccountState.failedItemsList.length,
      manifest: {
        discoveredTotal: igAccountState.posts.length,
        failed: igAccountState.failedItemsList.length,
        zipMediaCount: rebuilt.files.length,
        items: igAccountState.activeManifestItems,
      },
    });
  }

  async function pollIgAccountJobStatus(jobId) {
    try {
      const res = await fetch(`/api/ig-account-pack/${encodeURIComponent(jobId)}/status`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        stopIgAccountPolling();
        igAccountState.activeJobId = null;
        updateIgSelectionUI();
        if (igAccountJobSpinner) igAccountJobSpinner.classList.add('hidden');
        showIgAccountError((data.error && data.error.message) || 'Gagal memeriksa status Instagram ZIP.');
        return;
      }

      const stage = String(data.status || 'queued').toLowerCase();
      const pct = Math.min(100, Math.max(0, Number(data.progress) || 0));

      if (igAccountJobStateBadge) igAccountJobStateBadge.textContent = stage.toUpperCase();
      if (igAccountJobStageText) igAccountJobStageText.textContent = data.stageText || STAGE_LABELS[stage] || 'Processing...';
      if (igAccountJobPercentText) igAccountJobPercentText.textContent = `${pct}%`;
      if (igAccountJobProgressBar) igAccountJobProgressBar.style.width = `${pct}%`;

      if (igStatDiscovered) igStatDiscovered.textContent = `${data.totalPosts || 0} posts`;
      if (igStatProcessed) igStatProcessed.textContent = `${data.processedPosts || 0} / ${data.totalPosts || 0}`;
      if (igStatPhotos) igStatPhotos.textContent = String(data.photosDownloaded || 0);
      if (igStatCarouselPosts) igStatCarouselPosts.textContent = String(data.carouselPosts || 0);
      if (igStatCarouselImages) igStatCarouselImages.textContent = String(data.carouselImagesDownloaded || 0);
      if (igStatVideos) igStatVideos.textContent = String(data.videosDownloaded || 0);
      if (igStatReels) igStatReels.textContent = String(data.reelsDownloaded || 0);
      if (igStatTotalMedia) igStatTotalMedia.textContent = String(data.totalMediaFiles || data.downloadedFiles || 0);
      if (igStatFailed) igStatFailed.textContent = String(data.failedFiles || 0);
      if (igStatDownloaded) igStatDownloaded.textContent = String(data.downloadedFiles || 0);
      if (igStatZipSize) igStatZipSize.textContent = data.zipSize > 0 ? formatBytes(data.zipSize) : '—';

      if (floatingDownloadDock) {
        floatingDownloadDock.classList.remove('hidden');
        if (dockTitleText) dockTitleText.textContent = data.stageText || 'Packaging Instagram ZIP...';
        if (dockPercentText) dockPercentText.textContent = `${pct}%`;
        if (dockProgressBar) dockProgressBar.style.width = `${pct}%`;
        if (dockSubText) dockSubText.textContent = `IG @${data.username || igAccountState.analyzedUsername} · ${data.downloadedFiles || 0} files`;
      }

      if (stage === 'completed') {
        stopIgAccountPolling();
        igAccountState.activeJobId = null;
        updateIgSelectionUI();

        // Edge mode returns zipSize <= 0 -> package cleanly client-side with MDYZipBuilder
        if (!data.zipSize || data.zipSize <= 0) {
          const ids = Array.from(igAccountState.selectedIds);
          await executeClientIgAccountPack(ids, data.zipFilename, jobId);
          return;
        }

        if (igAccountJobSpinner) igAccountJobSpinner.classList.add('hidden');
        if (igAccountPackReadyBanner) igAccountPackReadyBanner.classList.remove('hidden');
        if (igAccountReadyZipName) igAccountReadyZipName.textContent = data.zipFilename || `mdy.web.id-ig-${data.username}.zip`;
        if (igAccountReadyZipSize) igAccountReadyZipSize.textContent = formatBytes(data.zipSize);
        if (igAccountReadyMediaSummary) {
          igAccountReadyMediaSummary.textContent = `${data.downloadedFiles || 0} files (${data.photosDownloaded || 0} photos, ${data.carouselImagesDownloaded || 0} carousel items in ${data.carouselPosts || 0} posts, ${data.videosDownloaded || 0} videos, ${data.reelsDownloaded || 0} reels)`;
        }
        if (igAccountReadyFailedSummary) igAccountReadyFailedSummary.textContent = `${data.failedFiles || 0} failed`;

        if (igDownloadAccountZipLink && data.downloadUrl) {
          igDownloadAccountZipLink.href = data.downloadUrl;
          if (data.zipFilename) igDownloadAccountZipLink.setAttribute('download', data.zipFilename);
          igDownloadAccountZipLink.onclick = null;
        }

        if (dockStatusOrb) dockStatusOrb.classList.add('ready');
        if (dockDownloadBtn && data.downloadUrl) {
          dockDownloadBtn.href = data.downloadUrl;
          if (data.zipFilename) dockDownloadBtn.setAttribute('download', data.zipFilename);
          dockDownloadBtn.onclick = null;
          dockDownloadBtn.classList.remove('hidden');
        }

        renderIgManifestSummaryAndTable(data);
      } else if (stage === 'failed') {
        stopIgAccountPolling();
        igAccountState.activeJobId = null;
        updateIgSelectionUI();
        if (igAccountJobSpinner) igAccountJobSpinner.classList.add('hidden');
        if (floatingDownloadDock) floatingDownloadDock.classList.add('hidden');
        showIgAccountError((data.error && data.error.message) || 'Gagal membuat paket ZIP Instagram.');
      }
    } catch (err) {
      stopIgAccountPolling();
      igAccountState.activeJobId = null;
      updateIgSelectionUI();
      showIgAccountError(err.message || 'Gagal memeriksa status pembuatan ZIP Instagram.');
    }
  }

  async function startIgAccountPackJob(useSelectedOnly) {
    if (igAccountState.activeJobId) return;

    const username =
      igAccountState.analyzedUsername ||
      (igAccountUsernameInput && igAccountUsernameInput.value.trim()) ||
      '';
    if (!username) {
      showIgAccountError('Masukkan username atau URL profil Instagram terlebih dahulu.');
      return;
    }

    const selectedPostIds = useSelectedOnly
      ? Array.from(igAccountState.selectedIds)
      : Array.from(new Set(igAccountState.posts.map(p => String(p.id))));

    if (selectedPostIds.length === 0) {
      showIgAccountError('Pilih minimal 1 postingan Instagram untuk diunduh.');
      return;
    }

    showIgAccountError('');
    if (igAccountPackReadyBanner) igAccountPackReadyBanner.classList.add('hidden');
    if (igAccountJobProgressSection) igAccountJobProgressSection.classList.remove('hidden');
    if (igAccountJobSpinner) igAccountJobSpinner.classList.remove('hidden');
    if (igAccountJobStateBadge) igAccountJobStateBadge.textContent = 'QUEUED';
    if (igAccountJobStageText) igAccountJobStageText.textContent = STAGE_LABELS.queued;
    if (igAccountJobPercentText) igAccountJobPercentText.textContent = '0%';
    if (igAccountJobProgressBar) igAccountJobProgressBar.style.width = '0%';

    try {
      const res = await fetch('/api/ig-account-pack/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          mediaType: igAccountState.mediaType,
          limit: igAccountState.limit,
          sort: igAccountState.sort,
          selectedPostIds,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success || !payload.jobId) {
        if (igAccountJobProgressSection) igAccountJobProgressSection.classList.add('hidden');
        showIgAccountError((payload.error && payload.error.message) || 'Gagal memulai proses Instagram Account Pack.');
        return;
      }

      igAccountState.activeJobId = payload.jobId;
      updateIgSelectionUI();

      // Immediate client packaging when server provides prebuilt edge manifest with zipSize: 0
      if (payload.zipFilename && payload.manifest) {
        await executeClientIgAccountPack(selectedPostIds, payload.zipFilename, payload.jobId);
        return;
      }

      await pollIgAccountJobStatus(payload.jobId);
      if (igAccountState.activeJobId === payload.jobId) {
        igAccountState.pollTimer = setInterval(() => {
          pollIgAccountJobStatus(payload.jobId);
        }, 1200);
      }
    } catch (_) {
      if (igAccountJobProgressSection) igAccountJobProgressSection.classList.add('hidden');
      showIgAccountError('Gagal menghubungi server untuk membuat paket ZIP Instagram.');
    }
  }

  if (igDownloadSelectedPackBtn) {
    igDownloadSelectedPackBtn.addEventListener('click', () => startIgAccountPackJob(true));
  }
  if (igDownloadAllPackBtn) {
    igDownloadAllPackBtn.addEventListener('click', () => startIgAccountPackJob(false));
  }
  if (igAccountRetryFailedBtn) {
    igAccountRetryFailedBtn.addEventListener('click', async () => {
      if (!igAccountState.failedItemsList || igAccountState.failedItemsList.length === 0) return;
      igAccountRetryFailedBtn.disabled = true;
      igAccountRetryFailedBtn.textContent = 'Retrying Failed Media...';
      try {
        await retryFailedIgMediaItems();
      } finally {
        igAccountRetryFailedBtn.disabled = false;
        igAccountRetryFailedBtn.textContent = 'Retry Failed Media';
      }
    });
  }

  if (igAccountPackForm) {
    igAccountPackForm.addEventListener('submit', async e => {
      e.preventDefault();
      if (igAccountState.isAnalyzing) return;

      const username = (igAccountUsernameInput && igAccountUsernameInput.value.trim()) || '';
      if (!username) {
        showIgAccountError('Masukkan username atau URL profil Instagram (contoh: @natgeo atau https://www.instagram.com/natgeo/).');
        return;
      }

      showIgAccountError('');
      igAccountState.isAnalyzing = true;
      if (igAnalyzeAccountBtn) {
        igAnalyzeAccountBtn.disabled = true;
        igAnalyzeAccountBtn.classList.add('is-analyzing');
      }
      if (igAnalyzeAccountBtnLabel) igAnalyzeAccountBtnLabel.textContent = 'Fetching...';
      if (igAnalyzeAccountSpinner) igAnalyzeAccountSpinner.classList.remove('hidden');

      try {
        const res = await fetch('/api/ig-account-pack/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            mediaType: igAccountState.mediaType,
            limit: igAccountState.limit,
            sort: igAccountState.sort,
          }),
        });
        const payload = await res.json();
        if (!res.ok || !payload.success) {
          showIgAccountError((payload.error && payload.error.message) || 'Gagal mengambil profil Instagram.');
          return;
        }
        renderIgAccountAnalysis(payload);
      } catch (_) {
        showIgAccountError('Gagal menghubungi server saat memindai profil Instagram.');
      } finally {
        igAccountState.isAnalyzing = false;
        if (igAnalyzeAccountBtn) {
          igAnalyzeAccountBtn.disabled = false;
          igAnalyzeAccountBtn.classList.remove('is-analyzing');
        }
        if (igAnalyzeAccountBtnLabel) igAnalyzeAccountBtnLabel.textContent = 'Fetch Account';
        if (igAnalyzeAccountSpinner) igAnalyzeAccountSpinner.classList.add('hidden');
      }
    });
  }

  // Apple Liquid Glass Micro-Interactions (Cursor Reflection & Light Ripple)
  const prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!prefersReducedMotion) {
    let rafPending = false;
    let lastPointerEvent = null;

    document.addEventListener(
      'pointermove',
      ev => {
        lastPointerEvent = ev;
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          if (!lastPointerEvent || !lastPointerEvent.target || !lastPointerEvent.target.closest) return;
          const glassEl = lastPointerEvent.target.closest(
            '.topbar-inner, .url-input-group, .segmented-control, .option-btn, .dock-glass-body'
          );
          if (!glassEl) return;
          const rect = glassEl.getBoundingClientRect();
          const x = Math.round(lastPointerEvent.clientX - rect.left);
          const y = Math.round(lastPointerEvent.clientY - rect.top);
          glassEl.style.setProperty('--mx', `${x}px`);
          glassEl.style.setProperty('--my', `${y}px`);
        });
      },
      { passive: true }
    );

    document.addEventListener('pointerdown', ev => {
      if (!ev.target || !ev.target.closest) return;
      const btn = ev.target.closest('.btn-primary, .btn-secondary, .option-btn');
      if (!btn || btn.disabled) return;
      const rect = btn.getBoundingClientRect();
      const ripple = document.createElement('span');
      ripple.className = 'liquid-ripple';
      ripple.style.left = `${ev.clientX - rect.left}px`;
      ripple.style.top = `${ev.clientY - rect.top}px`;
      btn.appendChild(ripple);
      setTimeout(() => {
        ripple.remove();
      }, 600);
    });
  }

  // Anti-Inspect Protection: Disable Right-Click and DevTools Shortcuts
  document.addEventListener('contextmenu', e => {
    e.preventDefault();
    return false;
  });

  document.addEventListener('keydown', e => {
    // F12
    if (e.key === 'F12' || e.keyCode === 123) {
      e.preventDefault();
      return false;
    }
    // Ctrl+Shift+I / J / C (DevTools, Console, Inspector)
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && ['I', 'i', 'J', 'j', 'C', 'c'].includes(e.key)) {
      e.preventDefault();
      return false;
    }
    // Ctrl+U / Cmd+Opt+U (View Source)
    if ((e.ctrlKey || (e.metaKey && e.altKey)) && (e.key === 'U' || e.key === 'u')) {
      e.preventDefault();
      return false;
    }
    // Ctrl+S / Cmd+S (Save Page)
    if ((e.ctrlKey || e.metaKey) && (e.key === 'S' || e.key === 's')) {
      e.preventDefault();
      return false;
    }
  });

  document.addEventListener('dragstart', e => {
    if (e.target && e.target.nodeName === 'IMG') {
      e.preventDefault();
    }
  });

  // Initialize
  applySettingsToDocument();
  updateHistoryBadge();


  // ==========================================
  // DOWNLOAER FETCH (Peachr.tv & Universal Sniffer)
  // ==========================================
  async function handleFetchSubmit(e) {
    if (e) e.preventDefault();
    const rawUrl = (els.fetchUrlInput && els.fetchUrlInput.value || '').trim();
    if (!rawUrl) {
      showFetchError('Please enter a media URL to fetch.');
      return;
    }

    showFetchError('');
    if (els.fetchVideoPlayer) {
      try { els.fetchVideoPlayer.pause(); els.fetchVideoPlayer.removeAttribute('src'); } catch (_) {}
    }
    if (els.fetchSubmitSpinner) els.fetchSubmitSpinner.classList.remove('hidden');
    if (els.fetchLoadingBox) els.fetchLoadingBox.classList.remove('hidden');
    if (els.fetchResultCard) els.fetchResultCard.classList.add('hidden');
    if (els.fetchSubmitBtn) els.fetchSubmitBtn.disabled = true;

    try {
      const res = await fetch('/api/v1/fetch/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: rawUrl }),
      });

      const body = await res.json();
      if (!res.ok || (body.status !== 'success' && !body.data)) {
        throw new Error((body.error && body.error.message) || body.message || 'Failed to fetch media from provider.');
      }

      const mediaData = body.data || body;
      renderFetchResult(mediaData, rawUrl);
    } catch (err) {
      showFetchError(err.message || 'An error occurred while fetching media.');
    } finally {
      if (els.fetchSubmitSpinner) els.fetchSubmitSpinner.classList.add('hidden');
      if (els.fetchLoadingBox) els.fetchLoadingBox.classList.add('hidden');
      if (els.fetchSubmitBtn) els.fetchSubmitBtn.disabled = false;
    }
  }

  function showFetchError(msg) {
    if (!els.fetchFormError) return;
    if (!msg) {
      els.fetchFormError.textContent = '';
      els.fetchFormError.classList.add('hidden');
    } else {
      els.fetchFormError.textContent = msg;
      els.fetchFormError.classList.remove('hidden');
    }
  }

  function renderFetchResult(data, sourceUrl) {
    if (!els.fetchResultCard) return;

    let variants = data.variants || [];
    if (variants.length === 0 && data.detectedMedia && data.detectedMedia.length > 0) {
      for (const item of data.detectedMedia) {
        variants.push({
          id: item.id,
          quality: item.format || 'MP4',
          label: `${item.format} (${item.formattedSize || item.kind})`,
          format: (item.format || 'mp4').toLowerCase(),
          url: item.url,
          filename: item.filename || 'media.mp4',
          size: item.formattedSize || '',
        });
      }
    }

    if (variants.length === 0) {
      showFetchError('No playable or downloadable video streams found for this URL. Please verify the link is an active video clip.');
      els.fetchResultCard.classList.add('hidden');
      return;
    }

    const isImageMedia = data.mediaType === 'image' || (variants[0] && ['jpg', 'jpeg', 'png', 'webp'].includes(String(variants[0].format || '').toLowerCase()));
    let imgPreview = document.getElementById('fetchImagePreview');

    if (isImageMedia) {
      if (els.fetchVideoPlayer) {
        try {
          els.fetchVideoPlayer.pause();
          els.fetchVideoPlayer.removeAttribute('src');
          els.fetchVideoPlayer.load();
        } catch (_) {}
        els.fetchVideoPlayer.style.display = 'none';
      }
      if (!imgPreview && els.fetchVideoWrapper) {
        imgPreview = document.createElement('img');
        imgPreview.id = 'fetchImagePreview';
        imgPreview.style.cssText = 'width: 100%; max-height: 440px; object-fit: contain; display: block; margin: 0 auto; border-radius: 12px; background: rgba(0,0,0,0.6);';
        els.fetchVideoWrapper.appendChild(imgPreview);
      }
      if (imgPreview) {
        imgPreview.src = data.thumbnail || (variants[0] && (variants[0].streamUrl || variants[0].url)) || '';
        imgPreview.style.display = 'block';
      }
      if (els.fetchVideoWrapper) els.fetchVideoWrapper.style.display = 'block';
    } else {
      if (imgPreview) imgPreview.style.display = 'none';
      if (els.fetchVideoPlayer) {
        els.fetchVideoPlayer.style.display = 'block';
        const previewSrc = data.previewUrl || (variants[0] && (variants[0].streamUrl || variants[0].url)) || '';
        if (previewSrc) {
          els.fetchVideoPlayer.setAttribute('playsinline', 'true');
          els.fetchVideoPlayer.setAttribute('webkit-playsinline', 'true');
          els.fetchVideoPlayer.src = previewSrc;
          const posterUrl = data.proxiedThumb || data.thumbnail || '';
          if (posterUrl) {
            els.fetchVideoPlayer.poster = posterUrl;
          }
          els.fetchVideoPlayer.load();
          if (els.fetchVideoWrapper) els.fetchVideoWrapper.style.display = 'block';
        } else {
          if (els.fetchVideoWrapper) els.fetchVideoWrapper.style.display = 'none';
        }
      }
    }

    if (els.fetchDurationBadge) {
      if (data.duration) {
        els.fetchDurationBadge.textContent = data.duration;
        els.fetchDurationBadge.style.display = 'inline-block';
      } else {
        els.fetchDurationBadge.style.display = 'none';
      }
    }

    if (els.fetchPlatformBadge) {
      const p = String(data.platform || 'UNIVERSAL').toUpperCase();
      els.fetchPlatformBadge.textContent = p === 'HTML5' ? 'HTML5 VIDEO' : p === 'PEACHR' ? 'PEACHR.TV' : p;
    }

    if (els.fetchAuthorBadge) {
      els.fetchAuthorBadge.textContent = data.author ? '@' + data.author : '';
      els.fetchAuthorBadge.style.display = data.author ? 'inline-block' : 'none';
    }

    if (els.fetchMediaTitle) {
      els.fetchMediaTitle.textContent = data.title || 'Media Video';
    }

    if (els.fetchVariantsContainer) {
      els.fetchVariantsContainer.innerHTML = '';

      const variantUpdaters = [];
      if (!isImageMedia) {
        const formatBar = buildFormatSelectorBar((newFmt) => {
          variantUpdaters.forEach((fn) => fn(newFmt));
        });
        els.fetchVariantsContainer.appendChild(formatBar);
      }

      for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        const itemEl = document.createElement('div');
        itemEl.className = 'variant-card-item';
        itemEl.style.animationDelay = `${(i + 1) * 0.08}s`;
        
        const qUpper = String(v.displayTag || v.quality || '').toUpperCase();
        let badgeStyle = 'background: rgba(236,72,153,0.18); border: 1px solid rgba(236,72,153,0.4); color: #ec4899;';
        if (qUpper.includes('ORIGINAL') || qUpper.includes('4K') || qUpper.includes('2160P') || v.id === 'original' || v.id === '2160p') {
          badgeStyle = 'background: linear-gradient(135deg, rgba(168,85,247,0.25), rgba(236,72,153,0.25)); border: 1px solid rgba(168,85,247,0.55); color: #c084fc;';
        } else if (qUpper.includes('HD') || qUpper.includes('2K') || qUpper.includes('1440P') || v.id === '1440p' || v.id === '1080p' || v.id === '720p') {
          badgeStyle = 'background: rgba(59,130,246,0.2); border: 1px solid rgba(59,130,246,0.45); color: #60a5fa;';
        } else if (qUpper.includes('SD') || v.id === '480p' || v.id === '360p' || v.id === '240p') {
          badgeStyle = 'background: rgba(52,211,153,0.2); border: 1px solid rgba(52,211,153,0.45); color: #34d399;';
        }

        const tagText = v.displayTag || (v.id === 'original' ? 'ORIGINAL' : v.quality) || 'MP4';

        const effectiveRef = sourceUrl.includes('filecoster.com')
          ? 'https://filecoster.com/'
          : (sourceUrl.includes('jwplyr.com') || (v.url && v.url.includes('overfetch.video')))
          ? 'https://jwplyr.com/'
          : (sourceUrl.includes('thxhub.com') || (v.url && (v.url.includes('obchat.co') || v.url.includes('tvthai.co'))))
          ? 'https://thxhub.com/'
          : (sourceUrl.includes('pinayflix') || (v.url && (v.url.includes('goostream.net') || v.url.includes('xtreamwatch'))))
          ? 'https://xtreamwatch.top/'
          : (sourceUrl.includes('vk.com') || sourceUrl.includes('vk.ru') || sourceUrl.includes('vkvideo.ru') || (v.url && v.url.includes('okcdn.ru')))
          ? 'https://vk.com/'
          : (sourceUrl.includes('camwhores') || (v.url && v.url.includes('camwhores')))
          ? 'https://www.camwhores.tv/'
          : (sourceUrl.includes('inwporn') || (v.url && (v.url.includes('upnerd.net') || v.url.includes('cdndlap'))))
          ? (v.url && v.url.includes('cdndlap') ? 'https://player.cdndlap.com/' : 'https://player.upnerd.net/')
          : (sourceUrl.includes('lumierecore') || (v.url && (v.url.includes('lumierecore') || v.url.includes('nexorvantasa'))))
          ? 'https://lumierecore.com/'
          : (sourceUrl.includes('cyberlumina') || (v.url && (v.url.includes('cyberlumina') || v.url.includes('ckthislk78'))))
          ? 'https://cyberlumina.com/'
          : (sourceUrl.includes('kantotin') || (v.url && v.url.includes('kantotin')))
          ? 'https://kantotin.cam/'
          : (sourceUrl.includes('naiwrap') || (v.url && (v.url.includes('naiwrap') || v.url.includes('server-cdn-streaming'))))
          ? 'https://naiwrap.com/'
          : (sourceUrl.includes('simpbun') || (v.url && (v.url.includes('simpbun') || v.url.includes('erocdn'))))
          ? 'https://simpbun.com/'
          : (sourceUrl.includes('notfans') || (v.url && v.url.includes('notfans')))
          ? 'https://notfans.com/'
          : (v.url && v.url.includes('canarycdn.lol'))
          ? ''
          : (sourceUrl.includes('1024tera') || sourceUrl.includes('terabox') || (v.url && (v.url.includes('1024tera') || v.url.includes('terabox') || v.url.includes('freeterabox'))))
          ? 'https://www.1024tera.com/'
          : (sourceUrl.includes('mypikpak') || (v.url && v.url.includes('mypikpak')))
          ? ''
          : sourceUrl;

        let baseOutName = (v.filename || `${data.title || 'media'}.mp4`)
          .replace(/[/\\?%*:|"<>]/g, '')
          .replace(/\.(m3u8|mpd|mkv|webm|ts)$/i, '.mp4')
          .trim();
        if (!/\.[a-zA-Z0-9]{2,5}$/.test(baseOutName)) baseOutName += '.mp4';
        if (baseOutName.length > 96) {
          const extM = baseOutName.match(/(\.[a-zA-Z0-9]{2,5})$/);
          const ePart = extM ? extM[1] : '.mp4';
          baseOutName = baseOutName.slice(0, 88).trim() + ePart;
        }

        const isHlsVariant = v.type === 'HLS' || isHlsMediaUrl(v.url, v.format);
        let currentFmt = isImageMedia ? (v.format || 'jpg') : (state.selectedContainerFormat || 'mp4');
        let currentOutName = isImageMedia ? baseOutName : applyFormatExtension(baseOutName, currentFmt);
        const baseDlUrl = v.downloadUrl || `/api/v1/fetch/download?url=${encodeURIComponent(v.url)}&filename=${encodeURIComponent(baseOutName)}&referer=${encodeURIComponent(effectiveRef)}`;
        let currentDlUrl = isImageMedia ? baseDlUrl : appendFormatToDownloadUrl(baseDlUrl, currentFmt, currentOutName);

        const infoLeft = document.createElement('div');
        const fmtSpanId = `fetchVariantFmt_${i}`;
        infoLeft.innerHTML = `
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <span style="${badgeStyle} font-weight: 700; font-size: 0.75rem; padding: 2px 7px; border-radius: 4px; letter-spacing: 0.3px;">${tagText}</span>
            <span style="font-size: 0.92rem; font-weight: 600; color: #fff;">${v.label || v.quality || 'Standard Video'}</span>
          </div>
          <div style="font-size: 0.8rem; color: rgba(255,255,255,0.65); margin-top: 4px;">
            ${v.size ? v.size + ' • ' : ''}${v.width && v.height ? v.width + 'x' + v.height + ' • ' : ''}<span class="variant-fmt-label" id="${fmtSpanId}">${currentFmt.toUpperCase()}${isHlsVariant ? ' (Progressive iOS Photos)' : ''}</span>
          </div>
        `;

        const actionsWrap = document.createElement('div');
        actionsWrap.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';

        const dlBtn = document.createElement('a');
        dlBtn.className = 'btn-primary';
        dlBtn.style.padding = '8px 16px';
        dlBtn.style.fontSize = '0.85rem';
        dlBtn.style.textDecoration = 'none';
        dlBtn.style.display = 'inline-flex';
        dlBtn.style.alignItems = 'center';
        dlBtn.style.gap = '6px';
        dlBtn.style.cursor = 'pointer';
        dlBtn.href = currentDlUrl;
        dlBtn.setAttribute('download', currentOutName);
        dlBtn.setAttribute('target', '_blank');
        dlBtn.setAttribute('rel', 'noopener noreferrer');
        dlBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg> Download .${currentFmt.toUpperCase()}`;

        dlBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const fmt = isImageMedia ? currentFmt : (state.selectedContainerFormat || 'mp4');
          const outName = isImageMedia ? baseOutName : applyFormatExtension(baseOutName, fmt);
          const dlUrl = isImageMedia ? baseDlUrl : appendFormatToDownloadUrl(baseDlUrl, fmt, outName);

          // Use progressive client-side converter for HLS streams or MOV/M4V containers so long streams never truncate and play natively in iOS Photos
          if (!isImageMedia && (isHlsVariant || fmt !== 'mp4')) {
            e.preventDefault();
            if (dlBtn.dataset.busy === '1') return;
            dlBtn.dataset.busy = '1';
            const origHtml = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg> Download .${fmt.toUpperCase()}`;
            try {
              dlBtn.innerHTML = `<svg width="14" height="14" class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/></svg> Converting .${fmt.toUpperCase()}...`;
              const prepared = await prepareProgressiveVideoBlob({
                rawMediaUrl: v.url,
                downloadUrl: dlUrl,
                refererUrl: effectiveRef,
                filename: outName,
                targetFormat: fmt,
                isHls: isHlsVariant,
                onProgress: (p) => {
                  const pct = typeof p === 'number' ? p : (p && typeof p.percent === 'number' ? p.percent : 0);
                  dlBtn.innerHTML = `<svg width="14" height="14" class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/></svg> ${pct > 0 ? pct + '%' : 'Muxing'} (.${fmt.toUpperCase()})`;
                },
              });
              triggerBlobDownload(prepared.blob, prepared.filename);
              dlBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#34d399" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg> Downloaded .${fmt.toUpperCase()}!`;
            } catch (convErr) {
              console.warn('[MDY Download Fallback]', convErr);
              window.open(dlUrl, '_blank', 'noopener,noreferrer');
            } finally {
              dlBtn.dataset.busy = '0';
              setTimeout(() => {
                const latestFmt = isImageMedia ? currentFmt : (state.selectedContainerFormat || 'mp4');
                dlBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg> Download .${latestFmt.toUpperCase()}`;
              }, 2600);
            }
            return;
          }

          const orig = dlBtn.innerHTML;
          dlBtn.innerHTML = `<svg width="14" height="14" class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/></svg> Downloading...`;
          setTimeout(() => { dlBtn.innerHTML = orig; }, 4000);
        });

        const shareBtn = document.createElement('button');
        shareBtn.type = 'button';
        shareBtn.className = 'btn-secondary';
        shareBtn.style.cssText = 'padding:8px 12px;font-size:0.85rem;border-radius:8px;white-space:nowrap;background:rgba(236,72,153,0.12);border:1px solid rgba(236,72,153,0.35);color:#f472b6;cursor:pointer;display:inline-flex;align-items:center;gap:6px;';
        shareBtn.title = 'Save to Photos (iOS) or Share Video';
        shareBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg> Save to Photos`;

        shareBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const fmt = isImageMedia ? currentFmt : (state.selectedContainerFormat || 'mp4');
          const outName = isImageMedia ? baseOutName : applyFormatExtension(baseOutName, fmt);
          const dlUrl = isImageMedia ? baseDlUrl : appendFormatToDownloadUrl(baseDlUrl, fmt, outName);
          shareVideoToPhotos(dlUrl, outName, shareBtn, {
            rawUrl: v.url,
            referer: effectiveRef,
            isHls: isHlsVariant,
            format: fmt,
          });
        });

        if (!isImageMedia) {
          variantUpdaters.push((newFmt) => {
            currentFmt = newFmt;
            currentOutName = applyFormatExtension(baseOutName, newFmt);
            currentDlUrl = appendFormatToDownloadUrl(baseDlUrl, newFmt, currentOutName);
            dlBtn.href = currentDlUrl;
            dlBtn.setAttribute('download', currentOutName);
            if (dlBtn.dataset.busy !== '1') {
              dlBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg> Download .${newFmt.toUpperCase()}`;
            }
            const fmtSpan = infoLeft.querySelector('.variant-fmt-label');
            if (fmtSpan) {
              fmtSpan.textContent = `${newFmt.toUpperCase()}${isHlsVariant ? ' (Progressive iOS Photos)' : ''}`;
            }
          });
        }

        actionsWrap.appendChild(dlBtn);
        actionsWrap.appendChild(shareBtn);

        itemEl.appendChild(infoLeft);
        itemEl.appendChild(actionsWrap);
        els.fetchVariantsContainer.appendChild(itemEl);
      }

      const iosGuide = document.createElement('div');
      iosGuide.style.cssText = 'margin-top: 14px; padding: 12px 14px; border-radius: 14px; background: linear-gradient(135deg, rgba(56, 189, 248, 0.1), rgba(168, 85, 247, 0.08)); border: 1px solid rgba(56, 189, 248, 0.28); font-size: 0.8rem; color: #cbd5e1; line-height: 1.45;';
      iosGuide.innerHTML = `
        <div style="display: flex; align-items: flex-start; gap: 8px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2" style="flex-shrink:0;margin-top:2px;"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
          <div>
            <strong style="color: #7dd3fc;">iPhone / iPad Photos Ready (.MP4 • .MOV • .M4V):</strong>
            Choose <strong style="color:#fff;">MP4</strong>, <strong style="color:#fff;">MOV</strong>, or <strong style="color:#fff;">M4V</strong> above. Tap <strong style="color:#fff;">Save to Photos</strong> to open the native iOS Share Sheet and select <em style="color:#7dd3fc;">"Save Video"</em>, or tap <strong style="color:#fff;">Download</strong> for a progressive H.264/AAC video playable directly in Apple Photos &amp; QuickTime.
          </div>
        </div>
      `;
      els.fetchVariantsContainer.appendChild(iosGuide);
    }

    els.fetchResultCard.classList.remove('hidden');
    setTimeout(() => {
      try {
        els.fetchResultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (_) {}
    }, 60);
  }

  // =========================================================================
  // TERAPIKPAK DOWNLOADER MODULE (Dedicated PikPak & TeraBox Integration)
  // =========================================================================
  const tpEls = {
    view: document.getElementById('viewTerapikpak'),
    tabPikPak: document.getElementById('tpTabPikPak'),
    tabTeraBox: document.getElementById('tpTabTeraBox'),
    form: document.getElementById('tpForm'),
    urlInput: document.getElementById('tpUrlInput'),
    pasteBtn: document.getElementById('tpPasteBtn'),
    clearBtn: document.getElementById('tpClearBtn'),
    submitBtn: document.getElementById('tpSubmitBtn'),
    submitSpinner: document.getElementById('tpSubmitSpinner'),
    passwordRow: document.getElementById('tpPasswordRow'),
    pwdInput: document.getElementById('tpPwdInput'),
    formError: document.getElementById('tpFormError'),
    loadingBox: document.getElementById('tpLoadingBox'),
    loadingText: document.getElementById('tpLoadingText'),
    browserCard: document.getElementById('tpBrowserCard'),
    headerBadge: document.getElementById('tpHeaderBadge'),
    shareTitle: document.getElementById('tpShareTitle'),
    itemCountBadge: document.getElementById('tpItemCountBadge'),
    selectAllBtn: document.getElementById('tpSelectAllBtn'),
    batchDownloadBtn: document.getElementById('tpBatchDownloadBtn'),
    backBtn: document.getElementById('tpBackBtn'),
    breadcrumbTrail: document.getElementById('tpBreadcrumbTrail'),
    previewBox: document.getElementById('tpPreviewBox'),
    previewTitle: document.getElementById('tpPreviewTitle'),
    previewQualityContainer: document.getElementById('tpPreviewQualityContainer'),
    closePreviewBtn: document.getElementById('tpClosePreviewBtn'),
    videoPlayer: document.getElementById('tpVideoPlayer'),
    searchInput: document.getElementById('tpSearchInput'),
    itemsContainer: document.getElementById('tpItemsContainer'),
    paginationBar: document.getElementById('tpPaginationBar'),
    prevPageBtn: document.getElementById('tpPrevPageBtn'),
    nextPageBtn: document.getElementById('tpNextPageBtn'),
    pageIndicator: document.getElementById('tpPageIndicator'),
  };

  const tpState = {
    provider: 'pikpak',
    currentUrl: '',
    shareId: '',
    surl: '',
    shareTitle: '',
    currentFolderId: '',
    currentDir: '',
    passCodeToken: '',
    navStack: [],
    folders: [],
    files: [],
    selectedFileIds: new Set(),
    currentPage: 1,
    hasMore: false,
    filterKeyword: '',
  };

  const isIOSDevice =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function setTpProvider(p) {
    tpState.provider = p;
    if (tpEls.tabPikPak && tpEls.tabTeraBox) {
      const isPik = p === 'pikpak';
      tpEls.tabPikPak.classList.toggle('active', isPik);
      tpEls.tabTeraBox.classList.toggle('active', !isPik);

      tpEls.tabPikPak.style.background = isPik ? 'rgba(59, 130, 246, 0.22)' : 'rgba(255, 255, 255, 0.05)';
      tpEls.tabPikPak.style.borderColor = isPik ? 'rgba(59, 130, 246, 0.45)' : 'rgba(255, 255, 255, 0.12)';
      tpEls.tabPikPak.style.color = isPik ? '#fff' : 'var(--color-text-secondary)';

      tpEls.tabTeraBox.style.background = !isPik ? 'rgba(16, 185, 129, 0.22)' : 'rgba(255, 255, 255, 0.05)';
      tpEls.tabTeraBox.style.borderColor = !isPik ? 'rgba(16, 185, 129, 0.45)' : 'rgba(255, 255, 255, 0.12)';
      tpEls.tabTeraBox.style.color = !isPik ? '#fff' : 'var(--color-text-secondary)';
    }

    if (tpEls.urlInput) {
      if (p === 'pikpak') {
        tpEls.urlInput.placeholder = 'Paste PikPak share link (e.g. https://mypikpak.com/s/...)';
      } else {
        tpEls.urlInput.placeholder = 'Paste TeraBox share link (e.g. https://1024tera.com/wap/share/... or https://terabox.com/s/...)';
      }
    }
  }

  function showTpError(msg) {
    if (!tpEls.formError) return;
    if (!msg) {
      tpEls.formError.textContent = '';
      tpEls.formError.classList.add('hidden');
    } else {
      tpEls.formError.textContent = msg;
      tpEls.formError.classList.remove('hidden');
    }
  }

  function setTpLoading(loading, message = 'Connecting to cloud storage and reading folder tree...') {
    if (tpEls.loadingBox) tpEls.loadingBox.classList.toggle('hidden', !loading);
    if (tpEls.loadingText) tpEls.loadingText.textContent = message;
    if (tpEls.submitSpinner) tpEls.submitSpinner.classList.toggle('hidden', !loading);
    if (tpEls.submitBtn) tpEls.submitBtn.disabled = loading;
  }

  async function handleTpSubmit(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    showTpError('');

    const rawUrl = (tpEls.urlInput ? tpEls.urlInput.value : '').trim();
    if (!rawUrl) {
      showTpError('Please paste a PikPak or TeraBox sharing link.');
      if (tpEls.urlInput) tpEls.urlInput.focus();
      return;
    }

    // Auto-detect provider if user pasted link for other tab
    const isPik = rawUrl.includes('pikpak');
    const isTera = rawUrl.includes('tera') || rawUrl.includes('dubox') || rawUrl.includes('nepho') || rawUrl.includes('4fun');
    if (isPik && tpState.provider !== 'pikpak') {
      setTpProvider('pikpak');
    } else if (isTera && tpState.provider !== 'terabox') {
      setTpProvider('terabox');
    }

    tpState.currentUrl = rawUrl;
    tpState.currentFolderId = '';
    tpState.currentDir = '';
    tpState.navStack = [];
    tpState.currentPage = 1;
    tpState.selectedFileIds.clear();

    await fetchTpFolderContent();
  }

  async function fetchTpFolderContent(targetFolderId = '', targetDir = '', page = 1) {
    setTpLoading(true, 'Accessing cloud storage directory...');
    showTpError('');

    try {
      const pwd = tpEls.pwdInput ? tpEls.pwdInput.value.trim() : '';
      const payload = {
        url: tpState.currentUrl,
        provider: tpState.provider,
        folderId: targetFolderId || tpState.currentFolderId,
        dir: targetDir || tpState.currentDir,
        page,
        pwd,
        shareId: tpState.shareId,
        surl: tpState.surl,
      };

      const resp = await fetch('/api/v1/terapikpak/browse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await resp.json();

      if (!resp.ok || !data.success) {
        if (data && data.requirePassword) {
          if (tpEls.passwordRow) tpEls.passwordRow.classList.remove('hidden');
          showTpError('This share requires a password. Please enter the password above and try again.');
          if (tpEls.pwdInput) tpEls.pwdInput.focus();
          return;
        }
        throw new Error(data.message || data.error || `Server returned ${resp.status}`);
      }

      // Update state
      tpState.shareId = data.shareId || tpState.shareId;
      tpState.surl = data.surl || tpState.surl;
      tpState.shareTitle = data.shareTitle || tpState.shareTitle || 'Shared Folder';
      tpState.currentFolderId = data.parentId || targetFolderId || '';
      tpState.currentDir = data.currentDir || targetDir || '';
      tpState.passCodeToken = data.passCodeToken || tpState.passCodeToken || '';
      tpState.folders = data.folders || [];
      tpState.files = data.files || [];
      tpState.currentPage = data.page || page || 1;
      tpState.hasMore = !!data.hasMore;

      renderTpBrowser();
    } catch (err) {
      showTpError(err.message || 'Failed to read shared folder contents.');
    } finally {
      setTpLoading(false);
    }
  }

  function renderTpBrowser() {
    if (!tpEls.browserCard) return;
    tpEls.browserCard.classList.remove('hidden');

    // Update Header
    if (tpEls.headerBadge) {
      const isPik = tpState.provider === 'pikpak';
      tpEls.headerBadge.textContent = isPik ? 'PIKPAK' : 'TERABOX';
      tpEls.headerBadge.style.background = isPik ? 'rgba(59, 130, 246, 0.2)' : 'rgba(16, 185, 129, 0.2)';
      tpEls.headerBadge.style.borderColor = isPik ? 'rgba(59, 130, 246, 0.4)' : 'rgba(16, 185, 129, 0.4)';
      tpEls.headerBadge.style.color = isPik ? '#60a5fa' : '#34d399';
    }

    if (tpEls.shareTitle) {
      tpEls.shareTitle.textContent = tpState.shareTitle;
    }

    const totalCount = tpState.folders.length + tpState.files.length;
    if (tpEls.itemCountBadge) {
      tpEls.itemCountBadge.textContent = `${totalCount} item${totalCount === 1 ? '' : 's'}`;
    }

    // Render Breadcrumbs
    renderTpBreadcrumbs();

    // Render Items
    renderTpItems();

    // Render Pagination if applicable
    if (tpEls.paginationBar) {
      const showPaging = tpState.hasMore || tpState.currentPage > 1;
      tpEls.paginationBar.classList.toggle('hidden', !showPaging);
      if (tpEls.pageIndicator) tpEls.pageIndicator.textContent = `Page ${tpState.currentPage}`;
      if (tpEls.prevPageBtn) tpEls.prevPageBtn.disabled = tpState.currentPage <= 1;
      if (tpEls.nextPageBtn) tpEls.nextPageBtn.disabled = !tpState.hasMore;
    }

    setTimeout(() => {
      try {
        tpEls.browserCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (_) {}
    }, 60);
  }

  function renderTpBreadcrumbs() {
    if (!tpEls.breadcrumbTrail) return;
    tpEls.breadcrumbTrail.innerHTML = '';

    // Root breadcrumb
    const rootLink = document.createElement('span');
    rootLink.textContent = 'Root';
    rootLink.style.cursor = 'pointer';
    rootLink.style.fontWeight = tpState.navStack.length === 0 ? '700' : '500';
    rootLink.style.color = tpState.navStack.length === 0 ? '#fff' : 'var(--color-text-secondary)';
    rootLink.addEventListener('click', async () => {
      if (tpState.navStack.length === 0) return;
      tpState.navStack = [];
      tpState.currentFolderId = '';
      tpState.currentDir = '';
      await fetchTpFolderContent('', '', 1);
    });
    tpEls.breadcrumbTrail.appendChild(rootLink);

    // Breadcrumb segments from navStack
    tpState.navStack.forEach((seg, index) => {
      const sep = document.createElement('span');
      sep.textContent = '/';
      sep.style.color = 'rgba(255,255,255,0.3)';
      tpEls.breadcrumbTrail.appendChild(sep);

      const isLast = index === tpState.navStack.length - 1;
      const segLink = document.createElement('span');
      segLink.textContent = seg.name;
      segLink.style.cursor = isLast ? 'default' : 'pointer';
      segLink.style.fontWeight = isLast ? '700' : '500';
      segLink.style.color = isLast ? '#fff' : 'var(--color-text-secondary)';
      if (!isLast) {
        segLink.addEventListener('click', async () => {
          tpState.navStack = tpState.navStack.slice(0, index + 1);
          tpState.currentFolderId = seg.id;
          tpState.currentDir = seg.dir;
          await fetchTpFolderContent(seg.id, seg.dir, 1);
        });
      }
      tpEls.breadcrumbTrail.appendChild(segLink);
    });

    if (tpEls.backBtn) {
      tpEls.backBtn.disabled = tpState.navStack.length === 0;
      tpEls.backBtn.style.opacity = tpState.navStack.length === 0 ? '0.4' : '1';
    }
  }

  function renderTpItems() {
    if (!tpEls.itemsContainer) return;
    tpEls.itemsContainer.innerHTML = '';

    const kw = (tpState.filterKeyword || '').toLowerCase().trim();
    const visibleFolders = kw
      ? tpState.folders.filter((f) => f.name.toLowerCase().includes(kw))
      : tpState.folders;
    const visibleFiles = kw
      ? tpState.files.filter((f) => f.name.toLowerCase().includes(kw))
      : tpState.files;

    if (visibleFolders.length === 0 && visibleFiles.length === 0) {
      const emptyDiv = document.createElement('div');
      emptyDiv.style.cssText = 'text-align: center; padding: 36px 16px; color: var(--color-text-secondary);';
      emptyDiv.innerHTML = kw
        ? `No items match "<em>${escapeHtml(kw)}</em>"`
        : 'This folder is empty.';
      tpEls.itemsContainer.appendChild(emptyDiv);
      return;
    }

    // Render Folders First
    visibleFolders.forEach((folder) => {
      const row = document.createElement('div');
      row.className = 'tp-item-row tp-folder-row';
      row.style.cssText =
        'display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; border-radius: 10px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07); cursor: pointer; transition: all 0.15s ease; gap: 12px;';

      row.addEventListener('mouseenter', () => {
        row.style.background = 'rgba(255,255,255,0.08)';
        row.style.borderColor = 'rgba(255,255,255,0.18)';
      });
      row.addEventListener('mouseleave', () => {
        row.style.background = 'rgba(255,255,255,0.03)';
        row.style.borderColor = 'rgba(255,255,255,0.07)';
      });

      row.addEventListener('click', async (ev) => {
        ev.preventDefault();
        tpState.navStack.push({
          id: folder.id,
          name: folder.name,
          dir: folder.path || (tpState.currentDir ? `${tpState.currentDir}/${folder.name}` : `/${folder.name}`),
        });
        tpState.currentFolderId = folder.id;
        tpState.currentDir = folder.path || (tpState.currentDir ? `${tpState.currentDir}/${folder.name}` : `/${folder.name}`);
        await fetchTpFolderContent(folder.id, tpState.currentDir, 1);
      });

      row.innerHTML = `
        <div style="display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1;">
          <div style="width: 38px; height: 38px; border-radius: 8px; background: rgba(59, 130, 246, 0.15); display: flex; align-items: center; justify-content: center; font-size: 1.25rem; flex-shrink: 0;">
            📁
          </div>
          <div style="min-width: 0; flex: 1;">
            <div style="font-weight: 600; color: #fff; font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(folder.name)}</div>
            <div style="font-size: 0.75rem; color: var(--color-text-secondary);">Folder</div>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 6px; color: var(--color-text-secondary); font-size: 0.82rem;">
          <span>Open</span>
          <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
        </div>
      `;

      tpEls.itemsContainer.appendChild(row);
    });

    const hasVideoFiles = visibleFiles.some((f) => f.mimeType.startsWith('video/') || /\.(mp4|mkv|mov|webm|avi|flv|m4v)$/i.test(f.name));
    const tpFormatUpdaters = [];
    if (hasVideoFiles) {
      const tpFormatBar = buildFormatSelectorBar((newFmt) => {
        tpFormatUpdaters.forEach((fn) => fn(newFmt));
      });
      tpEls.itemsContainer.appendChild(tpFormatBar);
    }

    // Render Files
    visibleFiles.forEach((file) => {
      const row = document.createElement('div');
      row.className = 'tp-item-row tp-file-row';
      row.style.cssText =
        'display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; border-radius: 10px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); transition: all 0.15s ease; gap: 12px; flex-wrap: wrap;';

      const isVideo = file.mimeType.startsWith('video/') || /\.(mp4|mkv|mov|webm|avi|flv|m4v)$/i.test(file.name);
      const isImage = file.mimeType.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|avif)$/i.test(file.name);
      const isAudio = file.mimeType.startsWith('audio/') || /\.(mp3|wav|m4a|flac|aac|ogg)$/i.test(file.name);

      let iconDisplay = '📄';
      if (isVideo) iconDisplay = '🎬';
      else if (isImage) iconDisplay = '🖼️';
      else if (isAudio) iconDisplay = '🎵';
      else if (/\.(zip|rar|7z|tar|gz)$/i.test(file.name)) iconDisplay = '📦';

      const thumbHtml = file.thumbnail
        ? `<img src="${escapeHtml(file.thumbnail)}" alt="" style="width: 44px; height: 44px; border-radius: 6px; object-fit: cover; background: #000; flex-shrink: 0;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><div style="display:none;width:44px;height:44px;border-radius:6px;background:rgba(255,255,255,0.08);align-items:center;justify-content:center;font-size:1.3rem;flex-shrink:0;">${iconDisplay}</div>`
        : `<div style="width: 44px; height: 44px; border-radius: 6px; background: rgba(255,255,255,0.08); display: flex; align-items: center; justify-content: center; font-size: 1.3rem; flex-shrink: 0;">${iconDisplay}</div>`;

      const isSelected = tpState.selectedFileIds.has(file.id);
      const currentFmt = (state.selectedContainerFormat || 'mp4').toUpperCase();

      row.innerHTML = `
        <div style="display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1;">
          <input type="checkbox" class="tp-file-checkbox" data-file-id="${escapeHtml(file.id)}" ${isSelected ? 'checked' : ''} style="cursor: pointer; width: 16px; height: 16px;" />
          ${thumbHtml}
          <div style="min-width: 0; flex: 1;">
            <div style="font-weight: 600; color: #fff; font-size: 0.9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</div>
            <div style="display: flex; align-items: center; gap: 8px; font-size: 0.75rem; color: var(--color-text-secondary); margin-top: 2px;">
              <span style="font-weight: 500;">${file.sizeFormatted}</span>
              ${file.extension ? `<span class="tp-ext-badge" style="background: rgba(255,255,255,0.08); padding: 1px 6px; border-radius: 4px; text-transform: uppercase;">${isVideo ? currentFmt : escapeHtml(file.extension.replace('.', ''))}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="tp-file-actions" style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
          ${isVideo || isAudio || isImage ? `<button type="button" class="btn-subtle tp-preview-btn" style="padding: 5px 10px; font-size: 0.78rem;">Preview</button>` : ''}
          <button type="button" class="btn-primary tp-download-btn" style="padding: 5px 12px; font-size: 0.78rem;">${isVideo ? `Download .${currentFmt}` : 'Download'}</button>
          ${isVideo ? `<button type="button" class="btn-primary tp-ios-save-btn" style="padding: 5px 11px; font-size: 0.78rem; background: linear-gradient(135deg, #ec4899, #8b5cf6); border: none;">Save to Photos</button>` : ''}
        </div>
      `;

      // Checkbox event
      const chk = row.querySelector('.tp-file-checkbox');
      if (chk) {
        chk.addEventListener('change', () => {
          if (chk.checked) tpState.selectedFileIds.add(file.id);
          else tpState.selectedFileIds.delete(file.id);
          updateTpBatchButton();
        });
      }

      // Preview button event
      const prevBtn = row.querySelector('.tp-preview-btn');
      if (prevBtn) {
        prevBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          handleTpPreview(file);
        });
      }

      // Download button event
      const dlBtn = row.querySelector('.tp-download-btn');
      if (dlBtn) {
        dlBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          handleTpDownload(file, dlBtn);
        });
      }

      // iOS Save to Photos button event
      const iosBtn = row.querySelector('.tp-ios-save-btn');
      if (iosBtn) {
        iosBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          handleTpIosSave(file, iosBtn);
        });
      }

      if (isVideo) {
        tpFormatUpdaters.push((newFmt) => {
          const upper = newFmt.toUpperCase();
          if (dlBtn && !dlBtn.disabled) dlBtn.textContent = `Download .${upper}`;
          const extBadge = row.querySelector('.tp-ext-badge');
          if (extBadge) extBadge.textContent = upper;
        });
      }

      tpEls.itemsContainer.appendChild(row);
    });

    updateTpBatchButton();
  }

  function updateTpBatchButton() {
    if (!tpEls.batchDownloadBtn) return;
    const count = tpState.selectedFileIds.size;
    tpEls.batchDownloadBtn.classList.toggle('hidden', count === 0);
    tpEls.batchDownloadBtn.textContent = `Download Selected (${count})`;
    if (tpEls.selectAllBtn) {
      tpEls.selectAllBtn.textContent = count === tpState.files.length && count > 0 ? 'Deselect All' : 'Select All';
    }
  }

  async function handleTpPreview(file) {
    if (!tpEls.previewBox || !tpEls.videoPlayer) return;

    try {
      tpEls.previewBox.classList.remove('hidden');
      if (tpEls.previewTitle) tpEls.previewTitle.textContent = file.name;
      if (tpEls.previewQualityContainer) tpEls.previewQualityContainer.innerHTML = '';

      let playUrl = file.streamUrl || file.downloadUrl;

      // If PikPak, fetch direct medias stream URLs
      if (tpState.provider === 'pikpak') {
        const fiResp = await fetch('/api/v1/terapikpak/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'pikpak',
            shareId: tpState.shareId,
            fileId: file.id,
            passCodeToken: tpState.passCodeToken,
          }),
        });
        const fiData = await fiResp.json();
        if (fiData.success && fiData.medias && fiData.medias.length > 0) {
          playUrl = fiData.medias[0].url;

          // Render quality buttons
          fiData.medias.forEach((m, idx) => {
            const qBtn = document.createElement('button');
            qBtn.type = 'button';
            qBtn.textContent = m.quality || m.resolution;
            qBtn.style.cssText =
              'font-size: 0.72rem; padding: 2px 8px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.2); background: ' +
              (idx === 0 ? 'rgba(59, 130, 246, 0.4)' : 'rgba(255,255,255,0.06)') +
              '; color: #fff; cursor: pointer;';

            qBtn.addEventListener('click', () => {
              Array.from(tpEls.previewQualityContainer.children).forEach((c) => {
                c.style.background = 'rgba(255,255,255,0.06)';
              });
              qBtn.style.background = 'rgba(59, 130, 246, 0.4)';
              tpEls.videoPlayer.src = m.url;
              tpEls.videoPlayer.play().catch(() => {});
            });

            tpEls.previewQualityContainer.appendChild(qBtn);
          });
        }
      }

      if (playUrl) {
        tpEls.videoPlayer.src = playUrl;
        tpEls.videoPlayer.poster = file.thumbnail || '';
        tpEls.videoPlayer.play().catch(() => {});
        tpEls.previewBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    } catch (err) {
      showTpError(`Could not load preview: ${err.message}`);
    }
  }

  async function handleTpDownload(file, btn) {
    const isVideo = file.mimeType.startsWith('video/') || /\.(mp4|mkv|mov|webm|avi|flv|m4v)$/i.test(file.name);
    const fmt = isVideo ? (state.selectedContainerFormat || 'mp4') : '';
    const originalText = btn ? btn.textContent : '';
    if (btn) {
      btn.textContent = 'Resolving...';
      btn.disabled = true;
    }

    try {
      let downloadUrl = file.downloadUrl;
      let rawStreamUrl = file.streamUrl || '';

      // For PikPak, fetch direct high-speed CDN URL
      if (tpState.provider === 'pikpak') {
        const fiResp = await fetch('/api/v1/terapikpak/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'pikpak',
            shareId: tpState.shareId,
            fileId: file.id,
            passCodeToken: tpState.passCodeToken,
          }),
        });
        const fiData = await fiResp.json();
        if (fiData.success && fiData.downloadUrl) {
          downloadUrl = fiData.downloadUrl;
          rawStreamUrl = fiData.downloadUrl;
        }
      }

      const outName = isVideo ? applyFormatExtension(file.name || 'video.mp4', fmt) : (file.name || 'download');
      if (!downloadUrl) {
        downloadUrl = `/api/v1/terapikpak/download?provider=${tpState.provider}&shareId=${encodeURIComponent(tpState.shareId)}&fileId=${encodeURIComponent(file.id)}&filename=${encodeURIComponent(outName)}${fmt ? `&format=${fmt}` : ''}`;
      } else if (isVideo) {
        downloadUrl = appendFormatToDownloadUrl(downloadUrl, fmt, outName);
      }

      const isHlsSource = isHlsMediaUrl(rawStreamUrl || downloadUrl);
      if (isVideo && (isHlsSource || fmt !== 'mp4')) {
        const prepared = await prepareProgressiveVideoBlob({
          rawMediaUrl: rawStreamUrl || downloadUrl,
          downloadUrl,
          refererUrl: tpState.provider === 'terabox' ? 'https://www.1024tera.com/' : '',
          filename: outName,
          targetFormat: fmt,
          isHls: isHlsSource,
          onProgress: (p) => {
            if (btn) {
              const pct = typeof p === 'number' ? p : (p && typeof p.percent === 'number' ? p.percent : 0);
              btn.textContent = pct > 0 ? `${pct}% (.${fmt.toUpperCase()})` : `Muxing .${fmt.toUpperCase()}...`;
            }
          },
        });
        triggerBlobDownload(prepared.blob, prepared.filename);
      } else {
        // Trigger browser download via anchor
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = outName;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }

      if (btn) btn.textContent = 'Downloaded!';
      setTimeout(() => {
        if (btn) {
          const latestFmt = (state.selectedContainerFormat || 'mp4').toUpperCase();
          btn.textContent = isVideo ? `Download .${latestFmt}` : originalText;
          btn.disabled = false;
        }
      }, 2500);
    } catch (err) {
      showTpError(`Download failed: ${err.message}`);
      if (btn) {
        btn.textContent = originalText;
        btn.disabled = false;
      }
    }
  }

  async function handleTpIosSave(file, btn) {
    const fmt = state.selectedContainerFormat || 'mp4';
    const originalText = btn ? btn.textContent : 'Save to Photos';
    if (btn) {
      btn.textContent = `Preparing .${fmt.toUpperCase()}...`;
      btn.disabled = true;
    }

    try {
      let sourceUrl = file.streamUrl || file.downloadUrl;
      if (tpState.provider === 'pikpak') {
        const fiResp = await fetch('/api/v1/terapikpak/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'pikpak',
            shareId: tpState.shareId,
            fileId: file.id,
            passCodeToken: tpState.passCodeToken,
          }),
        });
        const fiData = await fiResp.json();
        if (fiData.success && fiData.downloadUrl) {
          sourceUrl = fiData.downloadUrl;
        }
      }

      if (!sourceUrl) {
        throw new Error('Media URL unavailable for iOS Photos export.');
      }

      const outName = applyFormatExtension(file.name || 'video.mp4', fmt);
      const serverDlUrl = appendFormatToDownloadUrl(
        file.downloadUrl || `/api/v1/terapikpak/download?url=${encodeURIComponent(sourceUrl)}&filename=${encodeURIComponent(outName)}`,
        fmt,
        outName
      );

      const prepared = await prepareProgressiveVideoBlob({
        rawMediaUrl: sourceUrl,
        downloadUrl: serverDlUrl,
        refererUrl: tpState.provider === 'terabox' ? 'https://www.1024tera.com/' : '',
        filename: outName,
        targetFormat: fmt,
        isHls: isHlsMediaUrl(sourceUrl),
        onProgress: (p) => {
          if (btn) {
            const pct = typeof p === 'number' ? p : (p && typeof p.percent === 'number' ? p.percent : 0);
            btn.textContent = pct > 0 ? `Converting ${pct}%...` : `Preparing .${fmt.toUpperCase()}...`;
          }
        },
      });

      const shareFile = new File([prepared.blob], prepared.filename, {
        type: prepared.mime || prepared.mimeType || getContainerMime(fmt),
        lastModified: Date.now(),
      });

      if (navigator.canShare && navigator.canShare({ files: [shareFile] })) {
        await navigator.share({
          files: [shareFile],
          title: prepared.filename,
        });
        if (btn) btn.textContent = 'Saved!';
      } else {
        triggerBlobDownload(prepared.blob, prepared.filename);
        if (btn) btn.textContent = 'Downloaded!';
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        showTpError(`iOS Save: ${err.message}`);
      }
    } finally {
      setTimeout(() => {
        if (btn) {
          btn.textContent = originalText;
          btn.disabled = false;
        }
      }, 2500);
    }
  }

  // Batch download of selected files
  async function handleTpBatchDownload() {
    const selectedList = tpState.files.filter((f) => tpState.selectedFileIds.has(f.id));
    if (selectedList.length === 0) return;

    if (tpEls.batchDownloadBtn) {
      tpEls.batchDownloadBtn.disabled = true;
      tpEls.batchDownloadBtn.textContent = 'Downloading...';
    }

    for (let i = 0; i < selectedList.length; i++) {
      const f = selectedList[i];
      if (tpEls.batchDownloadBtn) {
        tpEls.batchDownloadBtn.textContent = `Downloading (${i + 1}/${selectedList.length})...`;
      }
      try {
        await handleTpDownload(f, null);
      } catch (_) {}
      // Small pause between file triggers
      await new Promise((r) => setTimeout(r, 600));
    }

    if (tpEls.batchDownloadBtn) {
      tpEls.batchDownloadBtn.textContent = 'Completed!';
      setTimeout(() => {
        updateTpBatchButton();
        if (tpEls.batchDownloadBtn) tpEls.batchDownloadBtn.disabled = false;
      }, 2000);
    }
  }

  function initTerapikPakEvents() {
    // Tab switching
    if (tpEls.tabPikPak) {
      tpEls.tabPikPak.addEventListener('click', () => setTpProvider('pikpak'));
    }
    if (tpEls.tabTeraBox) {
      tpEls.tabTeraBox.addEventListener('click', () => setTpProvider('terabox'));
    }

    // Form submit
    if (tpEls.form) {
      tpEls.form.addEventListener('submit', handleTpSubmit);
    }
    if (tpEls.submitBtn) {
      tpEls.submitBtn.addEventListener('click', handleTpSubmit);
    }

    // Input actions: paste, clear, enter
    if (tpEls.urlInput) {
      tpEls.urlInput.addEventListener('input', () => {
        if (tpEls.clearBtn) {
          tpEls.clearBtn.classList.toggle('hidden', !tpEls.urlInput.value);
        }
      });
      tpEls.urlInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleTpSubmit(e);
        }
      });
    }

    if (tpEls.pasteBtn) {
      tpEls.pasteBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
            const text = await navigator.clipboard.readText();
            if (text) {
              tpEls.urlInput.value = text.trim();
              if (tpEls.clearBtn) tpEls.clearBtn.classList.remove('hidden');
              tpEls.urlInput.dispatchEvent(new Event('input', { bubbles: true }));
              tpEls.urlInput.focus();
              return;
            }
          }
        } catch (_) {}
        if (tpEls.urlInput) tpEls.urlInput.focus();
      });
    }

    if (tpEls.clearBtn) {
      tpEls.clearBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (tpEls.urlInput) {
          tpEls.urlInput.value = '';
          tpEls.urlInput.dispatchEvent(new Event('input', { bubbles: true }));
          tpEls.urlInput.focus();
        }
        tpEls.clearBtn.classList.add('hidden');
      });
    }

    // Breadcrumb Back Button
    if (tpEls.backBtn) {
      tpEls.backBtn.addEventListener('click', async () => {
        if (tpState.navStack.length === 0) return;
        tpState.navStack.pop();
        const prev = tpState.navStack[tpState.navStack.length - 1];
        tpState.currentFolderId = prev ? prev.id : '';
        tpState.currentDir = prev ? prev.dir : '';
        await fetchTpFolderContent(tpState.currentFolderId, tpState.currentDir, 1);
      });
    }

    // In-folder search input
    if (tpEls.searchInput) {
      tpEls.searchInput.addEventListener('input', () => {
        tpState.filterKeyword = tpEls.searchInput.value;
        renderTpItems();
      });
    }

    // Select All / Deselect All
    if (tpEls.selectAllBtn) {
      tpEls.selectAllBtn.addEventListener('click', () => {
        if (tpState.selectedFileIds.size === tpState.files.length && tpState.files.length > 0) {
          tpState.selectedFileIds.clear();
        } else {
          tpState.files.forEach((f) => tpState.selectedFileIds.add(f.id));
        }
        renderTpItems();
      });
    }

    // Batch download button
    if (tpEls.batchDownloadBtn) {
      tpEls.batchDownloadBtn.addEventListener('click', handleTpBatchDownload);
    }

    // Close preview button
    if (tpEls.closePreviewBtn) {
      tpEls.closePreviewBtn.addEventListener('click', () => {
        if (tpEls.videoPlayer) {
          try {
            tpEls.videoPlayer.pause();
            tpEls.videoPlayer.removeAttribute('src');
            tpEls.videoPlayer.load();
          } catch (_) {}
        }
        if (tpEls.previewBox) tpEls.previewBox.classList.add('hidden');
      });
    }

    // Pagination buttons
    if (tpEls.prevPageBtn) {
      tpEls.prevPageBtn.addEventListener('click', async () => {
        if (tpState.currentPage > 1) {
          await fetchTpFolderContent(tpState.currentFolderId, tpState.currentDir, tpState.currentPage - 1);
        }
      });
    }
    if (tpEls.nextPageBtn) {
      tpEls.nextPageBtn.addEventListener('click', async () => {
        if (tpState.hasMore) {
          await fetchTpFolderContent(tpState.currentFolderId, tpState.currentDir, tpState.currentPage + 1);
        }
      });
    }
  }

  // Initialize TerapikPak Events
  initTerapikPakEvents();

  // Helper escape
  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Wire explicit listeners
  if (els.fetchForm) {
    els.fetchForm.addEventListener('submit', handleFetchSubmit);
  }
  if (els.fetchSubmitBtn) {
    els.fetchSubmitBtn.addEventListener('click', handleFetchSubmit);
  }
  if (els.fetchUrlInput) {
    els.fetchUrlInput.addEventListener('input', () => {
      if (els.fetchClearUrlBtn) {
        els.fetchClearUrlBtn.classList.toggle('hidden', !els.fetchUrlInput.value);
      }
    });
    els.fetchUrlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleFetchSubmit(e);
      }
    });
  }
  if (els.fetchPasteUrlBtn) {
    els.fetchPasteUrlBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      try {
        if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
          const text = await navigator.clipboard.readText();
          if (text) {
            els.fetchUrlInput.value = text.trim();
            if (els.fetchClearUrlBtn) els.fetchClearUrlBtn.classList.remove('hidden');
            els.fetchUrlInput.dispatchEvent(new Event('input', { bubbles: true }));
            els.fetchUrlInput.focus();
            return;
          }
        }
      } catch (_) {}
      els.fetchUrlInput.focus();
    });
  }
  if (els.fetchClearUrlBtn) {
    els.fetchClearUrlBtn.addEventListener('click', (e) => {
      e.preventDefault();
      els.fetchUrlInput.value = '';
      els.fetchClearUrlBtn.classList.add('hidden');
      els.fetchUrlInput.dispatchEvent(new Event('input', { bubbles: true }));
      els.fetchUrlInput.focus();
    });
  }

  // Spatial 3D Liquid Glass pointer tilt (Desktop fine-pointer only; disabled on mobile touch to keep phones cool)
  (function initSpatial3DGlass() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    const TILT_SELECTOR = '.glass-main-card, .home-cat-card, .studio-tool-card, .home-popular-item, .tp-browser-panel, .fetch-result-card';
    let activeCard = null;
    let rafId = 0;

    function resetCard(card) {
      if (!card) return;
      card.style.setProperty('--tilt-x', '0deg');
      card.style.setProperty('--tilt-y', '0deg');
      card.style.setProperty('--lift-z', '0px');
      card.style.removeProperty('--mx');
      card.style.removeProperty('--my');
    }

    function applyCardTilt(card, clientX, clientY) {
      const rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const py = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const isLargePanel = card.classList.contains('glass-main-card') || card.classList.contains('tp-browser-panel') || card.classList.contains('fetch-result-card');
      const maxDeg = isLargePanel ? 2.0 : 4.5;
      const rx = ((0.5 - py) * 2 * maxDeg).toFixed(2);
      const ry = ((px - 0.5) * 2 * maxDeg).toFixed(2);
      card.style.setProperty('--tilt-x', `${rx}deg`);
      card.style.setProperty('--tilt-y', `${ry}deg`);
      card.style.setProperty('--lift-z', isLargePanel ? '6px' : '10px');
      card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    }

    document.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const target = e.target && e.target.closest ? e.target.closest(TILT_SELECTOR) : null;
      if (activeCard && activeCard !== target) {
        resetCard(activeCard);
        activeCard = null;
      }
      if (!target) return;
      activeCard = target;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (!activeCard) return;
        applyCardTilt(activeCard, e.clientX, e.clientY);
      });
    }, { passive: true });

    document.addEventListener('pointerleave', () => {
      if (activeCard) {
        resetCard(activeCard);
        activeCard = null;
      }
    }, { passive: true });
  })();

})();


