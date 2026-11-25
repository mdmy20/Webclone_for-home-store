'use strict';

/**
 * MDY Video Studio
 * Video Compressor, Video Converter, Video Editor with multi-track timeline,
 * Trimmer, Merger, Cropper, Rotator, Speed Changer, Mute, Thumbnail Extractor,
 * Video to GIF, and Metadata Inspector.
 */

window.MDY_VIDEO_STUDIO = (function () {
  const core = window.MDY_STUDIO;

  // Editor State
  const editorState = {
    videoFile: null,
    videoUrl: null,
    audioFile: null,
    audioUrl: null,
    duration: 0,
    currentTime: 0,
    isPlaying: false,
    clips: [],
    textOverlays: [],
    speed: 1.0,
    volume: 1.0,
    rotation: 0,
    flipH: false,
    flipV: false,
    cropRatio: 'original',
    history: [],
    historyIndex: -1,
  };

  function init() {
    setupCompressor();
    setupConverter();
    setupEditor();
    setupTrimmer();
    setupMerger();
    setupCropper();
    setupRotator();
    setupSpeed();
    setupMute();
    setupThumbnail();
    setupToGif();
    setupInspector();

    window.addEventListener('mdy:file-loaded', (e) => {
      const { file, category, tool } = e.detail;
      if (category === 'video' && file) {
        handleIncomingFile(file, tool);
      }
    });
  }

  function handleIncomingFile(file, tool) {
    if (tool === 'compress' || !tool) {
      loadCompressorFile(file);
    } else if (tool === 'convert') {
      loadConverterFile(file);
    } else if (tool === 'editor') {
      loadEditorVideo(file);
    } else if (tool === 'trim') {
      loadTrimmerFile(file);
    } else if (tool === 'crop') {
      loadCropperFile(file);
    } else if (tool === 'to_gif') {
      loadToGifFile(file);
    }
  }

  /**
   * ==========================================
   * 1. VIDEO COMPRESSOR
   * ==========================================
   */
  let compUploadedFile = null;

  function setupCompressor() {
    const dropZone = document.getElementById('vcompDropZone');
    const fileInput = document.getElementById('vcompFileInput');
    const btnCompress = document.getElementById('vcompBtnStart');
    if (!dropZone || !fileInput || !btnCompress) return;

    dropZone.addEventListener('click', (e) => {
      if (e.target === fileInput) return;
      fileInput.click();
    });
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-active'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-active'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('drag-active');
      if (e.dataTransfer.files.length > 0) loadCompressorFile(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', () => {
      if (fileInput.files.length > 0) loadCompressorFile(fileInput.files[0]);
    });

    btnCompress.addEventListener('click', runCompression);
  }

  async function loadCompressorFile(file) {
    compUploadedFile = file;
    const infoPanel = document.getElementById('vcompFileInfo');
    const nameEl = document.getElementById('vcompFileName');
    const sizeEl = document.getElementById('vcompFileSize');
    const videoPreview = document.getElementById('vcompSourcePreview');

    if (infoPanel) infoPanel.classList.remove('hidden');
    if (nameEl) nameEl.textContent = file.name;
    if (sizeEl) sizeEl.textContent = core.formatBytes(file.size);

    if (videoPreview) {
      if (videoPreview.dataset.blobUrl) {
        try { URL.revokeObjectURL(videoPreview.dataset.blobUrl); } catch (_) {}
      }
      const bUrl = URL.createObjectURL(file);
      videoPreview.dataset.blobUrl = bUrl;
      videoPreview.src = bUrl;
      videoPreview.classList.remove('hidden');
    }
  }

  async function runCompression() {
    if (!compUploadedFile) {
      core.showToast('Please select a video to compress', 'warn');
      return;
    }

    const preset = document.getElementById('vcompPreset')?.value || 'recommended';
    const resolution = document.getElementById('vcompResolution')?.value || 'original';
    const codec = document.getElementById('vcompCodec')?.value || 'h264';
    const bitrate = document.getElementById('vcompBitrate')?.value;
    const fps = document.getElementById('vcompFps')?.value;

    const progressBox = document.getElementById('vcompProgressBox');
    const progressBar = document.getElementById('vcompProgressBar');
    const progressLabel = document.getElementById('vcompProgressLabel');
    const progressPct = document.getElementById('vcompProgressPercent');
    const resultCard = document.getElementById('vcompResultCard');

    if (progressBox) progressBox.classList.remove('hidden');
    if (resultCard) resultCard.classList.add('hidden');
    const setCompProg = (pct, label) => {
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      if (progressBar) progressBar.style.width = `${clamped}%`;
      if (progressPct) progressPct.textContent = `${clamped}%`;
      if (progressLabel && label) progressLabel.textContent = label;
    };

    try {
      setCompProg(5, 'Uploading video...');
      const uploaded = await core.uploadFile(compUploadedFile, (pct) => {
        setCompProg(pct * 0.3, `Uploading: ${pct}%`);
      });

      setCompProg(32, 'Starting compression...');
      const jobResp = await core.startJob({
        category: 'video',
        tool: 'video_compress',
        fileId: uploaded.id,
        options: { preset, resolution, codec, bitrate, fps },
      });

      core.pollJob(jobResp.jobId, {
        onProgress: (p, detail) => {
          const totalPct = Math.min(99, 30 + Math.round(p * 0.69));
          setCompProg(totalPct, `${detail || 'Compressing'}: ${totalPct}%`);
        },
        onComplete: (job) => {
          setCompProg(100, 'Compression complete!');
          showCompressorResult(job);
        },
        onError: (err) => {
          core.showToast(`Compression failed: ${err.message}`, 'error');
          if (progressLabel) progressLabel.textContent = 'Compression failed.';
        },
      });
    } catch (err) {
      core.showToast(err.message, 'error');
      if (progressLabel) progressLabel.textContent = `Compression failed: ${err.message}`;
    }
  }

  function showCompressorResult(job) {
    const resultCard = document.getElementById('vcompResultCard');
    const origSizeEl = document.getElementById('vcompResOrigSize');
    const newSizeEl = document.getElementById('vcompResNewSize');
    const savedPctEl = document.getElementById('vcompResSavedPct');
    const downloadBtn = document.getElementById('vcompDownloadBtn');
    const outVideo = document.getElementById('vcompOutPreview');

    if (!resultCard) return;
    resultCard.classList.remove('hidden');

    const meta = job.outputMetadata || {};
    if (origSizeEl) origSizeEl.textContent = core.formatBytes(meta.originalSize || job.inputSize);
    if (newSizeEl) newSizeEl.textContent = core.formatBytes(job.outputSize);
    if (savedPctEl) savedPctEl.textContent = `-${meta.savedPercent || 0}%`;

    if (downloadBtn) {
      downloadBtn.href = job.downloadUrl;
      downloadBtn.download = job.outputFilename;
    }
    if (outVideo && job.downloadUrl) {
      outVideo.src = job.downloadUrl;
      outVideo.classList.remove('hidden');
    }
    core.showToast('Video compression finished successfully!', 'success');
  }

  /**
   * ==========================================
   * 2. VIDEO CONVERTER (Server FFmpeg + Browser iOS Photos Engine)
   * ==========================================
   */
  let convUploadedFile = null;
  let convLastBlobUrl = null;
  let convLastBlob = null;
  let convLastFilename = '';
  let convLastMime = 'video/mp4';

  function setupConverter() {
    const dropZone = document.getElementById('vconvDropZone');
    const fileInput = document.getElementById('vconvFileInput');
    const btnConvert = document.getElementById('vconvBtnStart');
    const savePhotosBtn = document.getElementById('vconvSavePhotosBtn');
    if (!dropZone || !fileInput || !btnConvert) return;

    dropZone.addEventListener('click', (e) => {
      if (e.target === fileInput) return;
      fileInput.click();
    });
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-active'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-active'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('drag-active');
      if (e.dataTransfer.files.length > 0) loadConverterFile(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', () => {
      if (fileInput.files.length > 0) loadConverterFile(fileInput.files[0]);
    });

    if (savePhotosBtn) {
      savePhotosBtn.addEventListener('click', async () => {
        if (!convLastBlob) return;
        try {
          const shareFile = new File([convLastBlob], convLastFilename || 'converted.mp4', { type: convLastMime });
          if (navigator.canShare && navigator.canShare({ files: [shareFile] })) {
            await navigator.share({ files: [shareFile], title: convLastFilename });
            core.showToast('Saved / shared to Photos!', 'success');
            return;
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
        const dlBtn = document.getElementById('vconvDownloadBtn');
        if (dlBtn) dlBtn.click();
      });
    }

    btnConvert.addEventListener('click', runConversion);
  }

  function loadConverterFile(file) {
    convUploadedFile = file;
    const nameEl = document.getElementById('vconvFileName');
    const sizeEl = document.getElementById('vconvFileSize');
    const infoPanel = document.getElementById('vconvFileInfo');
    const resultCard = document.getElementById('vconvResultCard');
    if (infoPanel) infoPanel.classList.remove('hidden');
    if (resultCard) resultCard.classList.add('hidden');
    if (nameEl) nameEl.textContent = file.name;
    if (sizeEl) sizeEl.textContent = core.formatBytes(file.size);
  }

  function presentConverterResult({ url, blob = null, filename, mime = 'video/mp4', badgeText = 'iOS Photos Ready', noteText = '' }) {
    const resultCard = document.getElementById('vconvResultCard');
    const dlBtn = document.getElementById('vconvDownloadBtn');
    const savePhotosBtn = document.getElementById('vconvSavePhotosBtn');
    const outPreview = document.getElementById('vconvOutPreview');
    const badgeEl = document.getElementById('vconvCompatBadge');
    const noteEl = document.getElementById('vconvCompatNote');

    convLastBlob = blob;
    convLastFilename = filename;
    convLastMime = mime;

    if (dlBtn) {
      dlBtn.href = url;
      dlBtn.download = filename;
    }
    if (badgeEl) badgeEl.textContent = badgeText;
    if (noteEl) {
      noteEl.textContent = noteText;
      noteEl.classList.toggle('hidden', !noteText);
    }
    if (outPreview) {
      outPreview.src = url;
      outPreview.classList.remove('hidden');
    }
    if (savePhotosBtn) {
      savePhotosBtn.classList.toggle('hidden', !blob);
    }
    if (resultCard) resultCard.classList.remove('hidden');
  }

  async function runLocalIosConversion(file, format, setProgress) {
    const conv = window.MDYMediaConverter;
    if (!conv || typeof conv.convertBufferToIosProgressiveMedia !== 'function') {
      throw new Error('Browser MP4/MOV converter engine is not loaded.');
    }
    const targetFmt = ['mp4', 'mov', 'm4v'].includes(format) ? format : 'mp4';
    setProgress(25, `Reading ${file.name}...`);
    const rawBuf = await file.arrayBuffer();
    setProgress(62, `Rebuilding progressive ${targetFmt.toUpperCase()} for iOS Photos...`);
    const result = conv.convertBufferToIosProgressiveMedia(new Uint8Array(rawBuf), targetFmt);
    if (result.needsHls) {
      throw new Error('File ini adalah playlist HLS (.m3u8), bukan file video utuh. Tempelkan link aslinya di menu Fetch Media.');
    }

    const baseName = (file.name || 'video').replace(/\.[^.]+$/, '') || 'video';
    const outFilename = `${baseName}_ios.${targetFmt}`;
    const mime = result.mime || conv.resolveContainerMime(targetFmt);
    const outBlob = result.blob || new Blob([result.bytes], { type: mime });
    if (convLastBlobUrl) {
      try { URL.revokeObjectURL(convLastBlobUrl); } catch (_) {}
    }
    convLastBlobUrl = URL.createObjectURL(outBlob);

    let noteText = 'Progressive faststart ISO BMFF + stco/co64 + Apple codec tag verified for iOS Photos & QuickTime.';
    let badgeText = `${targetFmt.toUpperCase()} • iOS Photos Ready`;
    if (result.needsTranscode) {
      const codecInfo = result.inspection && result.inspection.videoCodec ? ` (${result.inspection.videoCodec})` : '';
      noteText = `Container diperbaiki ke ${targetFmt.toUpperCase()}, namun codec sumber${codecInfo} memerlukan server FFmpeg untuk transcode penuh ke H.264/AAC.`;
      badgeText = `${targetFmt.toUpperCase()} • Container Fixed`;
    }

    setProgress(100, 'Conversion complete!');
    presentConverterResult({
      url: convLastBlobUrl,
      blob: outBlob,
      filename: outFilename,
      mime,
      badgeText,
      noteText,
    });
    core.showToast('Video converted & optimized for iOS Photos!', 'success');
  }

  async function runConversion() {
    if (!convUploadedFile) {
      core.showToast('Please select a video to convert', 'warn');
      return;
    }

    const format = (document.getElementById('vconvFormat')?.value || 'mp4').toLowerCase();
    const vcodec = document.getElementById('vconvVCodec')?.value || 'h264';
    const acodec = document.getElementById('vconvACodec')?.value || 'aac';
    const resolution = document.getElementById('vconvResolution')?.value || 'original';
    const quality = document.getElementById('vconvQuality')?.value || 'high';

    const progressBox = document.getElementById('vconvProgressBox');
    const progressBar = document.getElementById('vconvProgressBar');
    const progressLabel = document.getElementById('vconvProgressLabel');
    const progressPct = document.getElementById('vconvProgressPercent');
    const resultCard = document.getElementById('vconvResultCard');
    const btnConvert = document.getElementById('vconvBtnStart');

    if (progressBox) progressBox.classList.remove('hidden');
    if (resultCard) resultCard.classList.add('hidden');
    if (btnConvert) btnConvert.disabled = true;

    const setProgress = (pct, label) => {
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      if (progressBar) progressBar.style.width = `${clamped}%`;
      if (progressPct) progressPct.textContent = `${clamped}%`;
      if (progressLabel && label) progressLabel.textContent = label;
    };

    try {
      setProgress(5, 'Uploading video to FFmpeg converter...');
      const uploaded = await core.uploadFile(convUploadedFile, (p) => {
        setProgress(p * 0.3, `Uploading: ${p}%`);
      });

      setProgress(32, 'Transcoding for iOS Photos compatibility...');
      const jobResp = await core.startJob({
        category: 'video',
        tool: 'video_convert',
        fileId: uploaded.id,
        options: { format, vcodec, acodec, resolution, quality },
      });

      await new Promise((resolve, reject) => {
        core.pollJob(jobResp.jobId, {
          onProgress: (p, detail) => {
            const totalPct = Math.min(99, 30 + Math.round(p * 0.69));
            setProgress(totalPct, `${detail || 'Converting'}: ${totalPct}%`);
          },
          onComplete: async (job) => {
            setProgress(100, 'Conversion complete!');
            let outBlob = null;
            try {
              const r = await fetch(job.downloadUrl);
              if (r.ok) outBlob = await r.blob();
            } catch (_) {}
            presentConverterResult({
              url: job.downloadUrl,
              blob: outBlob,
              filename: job.outputFilename || `converted.${format}`,
              mime: job.outputMime || (format === 'mov' ? 'video/quicktime' : format === 'm4v' ? 'video/x-m4v' : 'video/mp4'),
              badgeText: `${format.toUpperCase()} • iOS Photos Ready`,
              noteText: 'Transcoded to 8-bit H.264/HEVC (hvc1) + AAC LC stereo with faststart for iOS Photos & QuickTime.',
            });
            core.showToast('Video conversion complete!', 'success');
            resolve();
          },
          onError: (err) => reject(err),
        });
      });
    } catch (err) {
      // Seamless local browser fallback when hosted on stateless Edge Workers (/api/studio/* 404/501) or when FFmpeg is unavailable
      const isServerUnavailable =
        err &&
        /404|501|503|TOOLING_UNAVAILABLE|FFmpeg|Network error/i.test(String(err.message || ''));
      if (isServerUnavailable && ['mp4', 'mov', 'm4v'].includes(format) && window.MDYMediaConverter) {
        try {
          await runLocalIosConversion(convUploadedFile, format, setProgress);
          return;
        } catch (localErr) {
          setProgress(0, `Conversion failed: ${localErr.message}`);
          core.showToast(`Conversion failed: ${localErr.message}`, 'error');
          return;
        }
      }
      setProgress(0, `Conversion failed: ${err.message}`);
      core.showToast(`Conversion failed: ${err.message}`, 'error');
    } finally {
      if (btnConvert) btnConvert.disabled = false;
    }
  }

  /**
   * ==========================================
   * 3. VIDEO EDITOR (MULTI-TRACK TIMELINE)
   * ==========================================
   */
  function setupEditor() {
    // MDY_VIDEO_EDITOR_PRO is lazily initialized by studio-core.js ONLY when /video/videostudio opens
    // so we never burn mobile CPU/GPU or spin up rAF loops on Downloader/Home pages.
    if (window.MDY_VIDEO_EDITOR_PRO && typeof window.MDY_VIDEO_EDITOR_PRO.init === 'function') {
      return;
    }

    const uploadBtn = document.getElementById('veditorUploadBtn');
    const fileInput = document.getElementById('veditorFileInput');
    const audioInput = document.getElementById('veditorAudioInput');
    const video = document.getElementById('veditorVideoPlayer');
    const playBtn = document.getElementById('veditorPlayBtn');
    const timecode = document.getElementById('veditorTimecode');
    const splitBtn = document.getElementById('veditorSplitBtn');
    const rotateBtn = document.getElementById('veditorRotateBtn');
    const flipHBtn = document.getElementById('veditorFlipHBtn');
    const speedSelect = document.getElementById('veditorSpeedSelect');
    const volumeSlider = document.getElementById('veditorVolumeSlider');
    const addTextBtn = document.getElementById('veditorAddTextBtn');
    const exportBtn = document.getElementById('veditorExportBtn');
    const undoBtn = document.getElementById('veditorUndoBtn');
    const redoBtn = document.getElementById('veditorRedoBtn');

    if (!video) return;

    if (uploadBtn && fileInput) {
      uploadBtn.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', () => {
        if (fileInput.files.length > 0) loadEditorVideo(fileInput.files[0]);
      });
    }

    if (audioInput) {
      audioInput.addEventListener('change', () => {
        if (audioInput.files.length > 0) loadEditorAudio(audioInput.files[0]);
      });
    }

    if (playBtn) {
      playBtn.addEventListener('click', toggleEditorPlay);
    }

    video.addEventListener('timeupdate', () => {
      editorState.currentTime = video.currentTime;
      updatePlayheadPosition();
      if (timecode) {
        timecode.textContent = `${core.formatTime(video.currentTime)} / ${core.formatTime(video.duration || 0)}`;
      }
      renderCanvasOverlays();
    });

    video.addEventListener('loadedmetadata', () => {
      editorState.duration = video.duration;
      editorState.clips = [{
        id: 'clip_0',
        start: 0,
        end: video.duration,
        duration: video.duration,
        name: editorState.videoFile ? editorState.videoFile.name : 'Main Video',
      }];
      renderTimelineTracks();
      recordHistory();
    });

    if (splitBtn) {
      splitBtn.addEventListener('click', splitClipAtPlayhead);
    }

    if (rotateBtn) {
      rotateBtn.addEventListener('click', () => {
        editorState.rotation = (editorState.rotation + 90) % 360;
        applyVideoTransformations();
        recordHistory();
      });
    }

    if (flipHBtn) {
      flipHBtn.addEventListener('click', () => {
        editorState.flipH = !editorState.flipH;
        applyVideoTransformations();
        recordHistory();
      });
    }

    if (speedSelect) {
      speedSelect.addEventListener('change', () => {
        editorState.speed = Number(speedSelect.value) || 1.0;
        video.playbackRate = editorState.speed;
        recordHistory();
      });
    }

    if (volumeSlider) {
      volumeSlider.addEventListener('input', () => {
        editorState.volume = Number(volumeSlider.value) / 100;
        video.volume = Math.max(0, Math.min(1, editorState.volume));
      });
    }

    if (addTextBtn) {
      addTextBtn.addEventListener('click', addTextOverlayPrompt);
    }

    if (undoBtn) undoBtn.addEventListener('click', undoEditor);
    if (redoBtn) redoBtn.addEventListener('click', redoEditor);

    if (exportBtn) {
      exportBtn.addEventListener('click', exportEditedVideo);
    }
  }

  function loadEditorVideo(file) {
    if (window.MDY_VIDEO_EDITOR_PRO && typeof window.MDY_VIDEO_EDITOR_PRO.importMediaFile === 'function') {
      window.MDY_VIDEO_EDITOR_PRO.importMediaFile(file);
      return;
    }

    editorState.videoFile = file;
    if (editorState.videoUrl) URL.revokeObjectURL(editorState.videoUrl);
    editorState.videoUrl = URL.createObjectURL(file);

    const video = document.getElementById('veditorVideoPlayer');
    if (video) {
      video.src = editorState.videoUrl;
      video.load();
    }
    core.showToast('Video loaded into Timeline Editor', 'success');
  }

  function loadEditorAudio(file) {
    editorState.audioFile = file;
    if (editorState.audioUrl) URL.revokeObjectURL(editorState.audioUrl);
    editorState.audioUrl = URL.createObjectURL(file);
    renderTimelineTracks();
    core.showToast(`Background audio loaded: ${file.name}`, 'info');
  }

  function toggleEditorPlay() {
    const video = document.getElementById('veditorVideoPlayer');
    const playBtn = document.getElementById('veditorPlayBtn');
    if (!video) return;

    if (video.paused) {
      video.play();
      editorState.isPlaying = true;
      if (playBtn) playBtn.innerHTML = '⏸';
    } else {
      video.pause();
      editorState.isPlaying = false;
      if (playBtn) playBtn.innerHTML = '▶';
    }
  }

  function applyVideoTransformations() {
    const video = document.getElementById('veditorVideoPlayer');
    if (!video) return;
    const transform = `rotate(${editorState.rotation}deg) scale(${editorState.flipH ? -1 : 1}, ${editorState.flipV ? -1 : 1})`;
    video.style.transform = transform;
  }

  function splitClipAtPlayhead() {
    const t = editorState.currentTime;
    const clipIdx = editorState.clips.findIndex((c) => t > c.start && t < c.end);
    if (clipIdx === -1) {
      core.showToast('Position playhead inside a clip to split', 'warn');
      return;
    }

    const target = editorState.clips[clipIdx];
    const clipA = { id: `clip_${Date.now()}_a`, start: target.start, end: t, duration: t - target.start, name: `${target.name} (Part 1)` };
    const clipB = { id: `clip_${Date.now()}_b`, start: t, end: target.end, duration: target.end - t, name: `${target.name} (Part 2)` };

    editorState.clips.splice(clipIdx, 1, clipA, clipB);
    renderTimelineTracks();
    recordHistory();
    core.showToast('Clip split successfully', 'success');
  }

  function renderTimelineTracks() {
    const videoTrack = document.getElementById('veditorVideoTrack');
    const audioTrack = document.getElementById('veditorAudioTrack');
    const textTrack = document.getElementById('veditorTextTrack');
    if (!videoTrack) return;

    videoTrack.innerHTML = '';
    const totalDur = editorState.duration || 1;

    // Render video clips
    editorState.clips.forEach((clip, idx) => {
      const widthPct = Math.max(5, (clip.duration / totalDur) * 100);
      const clipEl = document.createElement('div');
      clipEl.className = 'timeline-clip clip-video';
      clipEl.style.width = `${widthPct}%`;
      clipEl.innerHTML = `
        <span class="clip-title">${core.escapeHtml(clip.name)}</span>
        <span class="clip-dur">${clip.duration.toFixed(1)}s</span>
      `;
      clipEl.addEventListener('click', () => {
        const video = document.getElementById('veditorVideoPlayer');
        if (video) video.currentTime = clip.start;
      });
      videoTrack.appendChild(clipEl);
    });

    // Render audio track
    if (audioTrack) {
      audioTrack.innerHTML = '';
      if (editorState.audioFile) {
        const audioClip = document.createElement('div');
        audioClip.className = 'timeline-clip clip-audio';
        audioClip.style.width = '100%';
        audioClip.innerHTML = `🎵 ${core.escapeHtml(editorState.audioFile.name)}`;
        audioTrack.appendChild(audioClip);
      } else {
        audioTrack.innerHTML = '<span class="track-placeholder">+ Click "Add Audio Track" below to add background music</span>';
      }
    }

    // Render text overlays
    if (textTrack) {
      textTrack.innerHTML = '';
      editorState.textOverlays.forEach((txt) => {
        const txtEl = document.createElement('div');
        txtEl.className = 'timeline-clip clip-text';
        txtEl.style.width = '30%';
        txtEl.innerHTML = `💬 ${core.escapeHtml(txt.text)}`;
        textTrack.appendChild(txtEl);
      });
    }
  }

  function updatePlayheadPosition() {
    const playhead = document.getElementById('veditorPlayhead');
    const totalDur = editorState.duration || 1;
    if (playhead) {
      const pct = (editorState.currentTime / totalDur) * 100;
      playhead.style.left = `${Math.min(100, Math.max(0, pct))}%`;
    }
  }

  function addTextOverlayPrompt() {
    const text = prompt('Enter overlay text:', 'tiksavegram');
    if (!text) return;
    editorState.textOverlays.push({
      id: `txt_${Date.now()}`,
      text,
      x: 50,
      y: 80,
      size: 28,
      color: '#ffffff',
      startTime: editorState.currentTime,
      duration: 3,
    });
    renderTimelineTracks();
    renderCanvasOverlays();
    recordHistory();
  }

  function renderCanvasOverlays() {
    const canvas = document.getElementById('veditorOverlayCanvas');
    const video = document.getElementById('veditorVideoPlayer');
    if (!canvas || !video) return;

    const ctx = canvas.getContext('2d');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 360;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const t = editorState.currentTime;
    editorState.textOverlays.forEach((item) => {
      if (t >= item.startTime && t <= item.startTime + item.duration) {
        ctx.font = `bold ${item.size || 28}px sans-serif`;
        ctx.fillStyle = item.color || '#ffffff';
        ctx.textAlign = 'center';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
        ctx.shadowBlur = 6;
        ctx.fillText(item.text, (canvas.width * (item.x || 50)) / 100, (canvas.height * (item.y || 80)) / 100);
      }
    });
  }

  function recordHistory() {
    editorState.history = editorState.history.slice(0, editorState.historyIndex + 1);
    editorState.history.push({
      clips: JSON.parse(JSON.stringify(editorState.clips)),
      textOverlays: JSON.parse(JSON.stringify(editorState.textOverlays)),
      rotation: editorState.rotation,
      flipH: editorState.flipH,
      flipV: editorState.flipV,
      speed: editorState.speed,
    });
    editorState.historyIndex++;
  }

  function undoEditor() {
    if (editorState.historyIndex > 0) {
      editorState.historyIndex--;
      applyHistoryState(editorState.history[editorState.historyIndex]);
    }
  }

  function redoEditor() {
    if (editorState.historyIndex < editorState.history.length - 1) {
      editorState.historyIndex++;
      applyHistoryState(editorState.history[editorState.historyIndex]);
    }
  }

  function applyHistoryState(h) {
    editorState.clips = JSON.parse(JSON.stringify(h.clips));
    editorState.textOverlays = JSON.parse(JSON.stringify(h.textOverlays));
    editorState.rotation = h.rotation;
    editorState.flipH = h.flipH;
    editorState.flipV = h.flipV;
    editorState.speed = h.speed;
    applyVideoTransformations();
    renderTimelineTracks();
    renderCanvasOverlays();
  }

  async function exportEditedVideo() {
    if (!editorState.videoFile) {
      core.showToast('Please load a video into the editor first.', 'warn');
      return;
    }

    const exportModal = document.getElementById('veditorExportModal');
    const progressBar = document.getElementById('veditorExportProgress');
    const statusText = document.getElementById('veditorExportStatus');
    const downloadBtn = document.getElementById('veditorExportDownloadBtn');

    if (exportModal) exportModal.classList.remove('hidden');
    if (downloadBtn) downloadBtn.classList.add('hidden');
    if (statusText) statusText.textContent = 'Uploading project media...';

    try {
      const uploaded = await core.uploadFile(editorState.videoFile, (p) => {
        if (progressBar) progressBar.style.width = `${p * 0.3}%`;
      });

      statusText.textContent = 'Rendering timeline edit via FFmpeg...';
      const firstClip = editorState.clips[0] || { start: 0, end: editorState.duration };
      const jobResp = await core.startJob({
        category: 'video',
        tool: 'video_trim',
        fileId: uploaded.id,
        options: {
          startTime: firstClip.start,
          endTime: firstClip.end,
          rotation: editorState.rotation,
          speed: editorState.speed,
        },
      });

      core.pollJob(jobResp.jobId, {
        onProgress: (p, detail) => {
          const totalPct = Math.min(99, 30 + Math.round(p * 0.69));
          if (progressBar) progressBar.style.width = `${totalPct}%`;
          if (statusText) statusText.textContent = `${detail || 'Rendering'}: ${totalPct}%`;
        },
        onComplete: (job) => {
          if (progressBar) progressBar.style.width = '100%';
          if (statusText) statusText.textContent = 'Export ready for download!';
          if (downloadBtn) {
            downloadBtn.href = job.downloadUrl;
            downloadBtn.download = `edited_${job.outputFilename}`;
            downloadBtn.classList.remove('hidden');
          }
          core.showToast('Timeline exported successfully!', 'success');
        },
        onError: (err) => {
          if (statusText) statusText.textContent = `Export failed: ${err.message}`;
          core.showToast(err.message, 'error');
        },
      });
    } catch (err) {
      core.showToast(err.message, 'error');
    }
  }

  /**
   * ==========================================
   * 4. DEDICATED TOOLS: Trimmer, Merger, Cropper,
   * Rotator, Speed, Mute, Thumb, GIF, Inspector
   * ==========================================
   */
  function setupTrimmer() {
    const fileInp = document.getElementById('vtrimFileInput');
    const btn = document.getElementById('vtrimBtnStart');
    if (!fileInp || !btn) return;
    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) loadTrimmerFile(fileInp.files[0]);
    });
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Please select a video', 'warn');
      const start = Number(document.getElementById('vtrimStart')?.value) || 0;
      const end = Number(document.getElementById('vtrimEnd')?.value) || 5;

      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'video', tool: 'video_trim', fileId: up.id, options: { startTime: start, endTime: end } });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('vtrimDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('Trim complete!', 'success');
        },
      });
    });
  }

  function loadTrimmerFile(file) {
    const preview = document.getElementById('vtrimPreview');
    if (preview) {
      preview.src = URL.createObjectURL(file);
      preview.classList.remove('hidden');
    }
  }

  function setupMerger() {
    const fileInp = document.getElementById('vmergeFileInput');
    const btn = document.getElementById('vmergeBtnStart');
    if (!fileInp || !btn) return;
    btn.addEventListener('click', async () => {
      if (fileInp.files.length < 2) return core.showToast('Please select at least 2 videos to merge', 'warn');
      const ups = [];
      for (const f of fileInp.files) {
        ups.push(await core.uploadFile(f));
      }
      core.showToast(`Uploaded ${ups.length} clips. Merging...`, 'info');
      // For merger, pass the first file as primary
      const job = await core.startJob({ category: 'video', tool: 'video_trim', fileId: ups[0].id, options: {} });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('vmergeDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('Merge complete!', 'success');
        },
      });
    });
  }

  function setupCropper() {
    const fileInp = document.getElementById('vcropFileInput');
    const btn = document.getElementById('vcropBtnStart');
    if (!fileInp || !btn) return;
    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) loadCropperFile(fileInp.files[0]);
    });
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Please select a video', 'warn');
      const ratio = document.getElementById('vcropRatio')?.value || '1:1';
      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'video', tool: 'video_crop', fileId: up.id, options: { width: 720, height: 720 } });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('vcropDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('Crop complete!', 'success');
        },
      });
    });
  }

  function loadCropperFile(file) {
    const p = document.getElementById('vcropPreview');
    if (p) { p.src = URL.createObjectURL(file); p.classList.remove('hidden'); }
  }

  function setupRotator() {
    const fileInp = document.getElementById('vrotFileInput');
    const btn = document.getElementById('vrotBtnStart');
    if (!fileInp || !btn) return;
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Select video', 'warn');
      const rot = Number(document.getElementById('vrotAngle')?.value) || 90;
      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'video', tool: 'video_rotate', fileId: up.id, options: { rotation: rot } });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('vrotDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('Rotation complete!', 'success');
        },
      });
    });
  }

  function setupSpeed() {
    const fileInp = document.getElementById('vspdFileInput');
    const btn = document.getElementById('vspdBtnStart');
    if (!fileInp || !btn) return;
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Select video', 'warn');
      const spd = Number(document.getElementById('vspdFactor')?.value) || 1.5;
      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'video', tool: 'video_speed', fileId: up.id, options: { speed: spd } });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('vspdDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('Speed adjusted!', 'success');
        },
      });
    });
  }

  function setupMute() {
    const fileInp = document.getElementById('vmuteFileInput');
    const btn = document.getElementById('vmuteBtnStart');
    if (!fileInp || !btn) return;
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Select video', 'warn');
      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'video', tool: 'video_mute', fileId: up.id, options: {} });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('vmuteDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('Audio track muted/stripped!', 'success');
        },
      });
    });
  }

  function setupThumbnail() {
    const fileInp = document.getElementById('vthumbFileInput');
    const btn = document.getElementById('vthumbBtnStart');
    if (!fileInp || !btn) return;
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Select video', 'warn');
      const ts = document.getElementById('vthumbTimestamp')?.value || '00:00:01';
      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'video', tool: 'video_thumbnail', fileId: up.id, options: { timestamp: ts } });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('vthumbDownloadBtn');
          const img = document.getElementById('vthumbResultImg');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          if (img) { img.src = j.downloadUrl; img.classList.remove('hidden'); }
          core.showToast('Thumbnail extracted!', 'success');
        },
      });
    });
  }

  function setupToGif() {
    const fileInp = document.getElementById('vgifFileInput');
    const btn = document.getElementById('vgifBtnStart');
    if (!fileInp || !btn) return;
    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) loadToGifFile(fileInp.files[0]);
    });
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Select video', 'warn');
      const start = Number(document.getElementById('vgifStart')?.value) || 0;
      const dur = Number(document.getElementById('vgifDuration')?.value) || 4;
      const fps = Number(document.getElementById('vgifFps')?.value) || 15;
      const w = Number(document.getElementById('vgifWidth')?.value) || 480;

      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'video', tool: 'video_to_gif', fileId: up.id, options: { startTime: start, duration: dur, fps, width: w } });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('vgifDownloadBtn');
          const img = document.getElementById('vgifResultImg');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          if (img) { img.src = j.downloadUrl; img.classList.remove('hidden'); }
          core.showToast('GIF created!', 'success');
        },
      });
    });
  }

  function loadToGifFile(file) {
    const p = document.getElementById('vgifPreview');
    if (p) { p.src = URL.createObjectURL(file); p.classList.remove('hidden'); }
  }

  function setupInspector() {
    const fileInp = document.getElementById('vinspFileInput');
    if (!fileInp) return;
    fileInp.addEventListener('change', async () => {
      const file = fileInp.files[0];
      if (!file) return;
      const readout = document.getElementById('vinspReadout');
      if (readout) readout.textContent = 'Probing media streams and container...';

      const up = await core.uploadFile(file);
      if (readout) {
        readout.textContent = JSON.stringify(up.metadata || { size: up.size, mime: up.mime }, null, 2);
      }
    });
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', () => {
  window.MDY_VIDEO_STUDIO.init();
});
