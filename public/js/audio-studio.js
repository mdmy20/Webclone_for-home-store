'use strict';

/**
 * MDY Audio Studio
 * Audio Converter, Compressor, Audio Editor with Web Audio API waveform visualizer,
 * Trimmer, Merger, Extractor from Video, Volume Changer, Speed Changer, and Inspector.
 */

window.MDY_AUDIO_STUDIO = (function () {
  const core = window.MDY_STUDIO;

  let audioCtx = null;
  function getAudioContext() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  // Audio Editor State
  const editor = {
    audioBuffer: null,
    sourceNode: null,
    isPlaying: false,
    startTime: 0,
    pausedAt: 0,
    playbackStartedAt: 0,
    selectionStart: 0,
    selectionEnd: 0,
    duration: 0,
    gainValue: 1.0,
    fadeInSec: 0,
    fadeOutSec: 0,
    history: [],
  };

  function init() {
    setupConverter();
    setupCompressor();
    setupEditor();
    setupTrimmer();
    setupExtractor();
    setupVolume();
    setupSpeed();

    window.addEventListener('mdy:file-loaded', (e) => {
      const { file, category, tool } = e.detail;
      if (category === 'audio' && file) {
        if (tool === 'editor' || !tool) loadEditorAudioFile(file);
      }
    });
  }

  /**
   * ==========================================
   * 1. AUDIO CONVERTER
   * ==========================================
   */
  let convFile = null;

  function setupConverter() {
    const fileInp = document.getElementById('aconvFileInput');
    const btn = document.getElementById('aconvBtnStart');
    if (!fileInp || !btn) return;

    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) {
        convFile = fileInp.files[0];
        const nameEl = document.getElementById('aconvFileName');
        if (nameEl) nameEl.textContent = `${convFile.name} (${core.formatBytes(convFile.size)})`;
        document.getElementById('aconvFileInfo')?.classList.remove('hidden');
      }
    });

    btn.addEventListener('click', async () => {
      if (!convFile) return core.showToast('Please select an audio file', 'warn');
      const format = document.getElementById('aconvFormat')?.value || 'mp3';
      const bitrate = document.getElementById('aconvBitrate')?.value || '192k';

      const progressBox = document.getElementById('aconvProgressBox');
      const progressBar = document.getElementById('aconvProgressBar');
      const resultCard = document.getElementById('aconvResultCard');

      if (progressBox) progressBox.classList.remove('hidden');
      if (resultCard) resultCard.classList.add('hidden');

      try {
        const up = await core.uploadFile(convFile, (p) => {
          if (progressBar) progressBar.style.width = `${p * 0.4}%`;
        });

        const job = await core.startJob({
          category: 'audio',
          tool: 'audio_convert',
          fileId: up.id,
          options: { format, bitrate },
        });

        core.pollJob(job.jobId, {
          onProgress: (p) => {
            if (progressBar) progressBar.style.width = `${40 + p * 0.59}%`;
          },
          onComplete: (j) => {
            if (progressBar) progressBar.style.width = '100%';
            const dl = document.getElementById('aconvDownloadBtn');
            if (dl) {
              dl.href = j.downloadUrl;
              dl.download = j.outputFilename;
            }
            if (resultCard) resultCard.classList.remove('hidden');
            core.showToast('Audio conversion complete!', 'success');
          },
          onError: (err) => core.showToast(err.message, 'error'),
        });
      } catch (err) {
        core.showToast(err.message, 'error');
      }
    });
  }

  /**
   * ==========================================
   * 2. AUDIO COMPRESSOR
   * ==========================================
   */
  let compFile = null;

  function setupCompressor() {
    const fileInp = document.getElementById('acompFileInput');
    const btn = document.getElementById('acompBtnStart');
    if (!fileInp || !btn) return;

    fileInp.addEventListener('change', () => {
      if (fileInp.files.length > 0) {
        compFile = fileInp.files[0];
        document.getElementById('acompFileName').textContent = `${compFile.name} (${core.formatBytes(compFile.size)})`;
        document.getElementById('acompFileInfo')?.classList.remove('hidden');
      }
    });

    btn.addEventListener('click', async () => {
      if (!compFile) return core.showToast('Please select an audio file', 'warn');
      const bitrate = document.getElementById('acompBitrate')?.value || '128k';

      const progressBox = document.getElementById('acompProgressBox');
      const progressBar = document.getElementById('acompProgressBar');
      const resultCard = document.getElementById('acompResultCard');
      if (progressBox) progressBox.classList.remove('hidden');

      try {
        const up = await core.uploadFile(compFile);
        const job = await core.startJob({
          category: 'audio',
          tool: 'audio_compress',
          fileId: up.id,
          options: { bitrate },
        });

        core.pollJob(job.jobId, {
          onComplete: (j) => {
            if (progressBar) progressBar.style.width = '100%';
            const dl = document.getElementById('acompDownloadBtn');
            if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; }
            if (resultCard) resultCard.classList.remove('hidden');
            core.showToast('Audio compression complete!', 'success');
          },
        });
      } catch (err) {
        core.showToast(err.message, 'error');
      }
    });
  }

  /**
   * ==========================================
   * 3. AUDIO EDITOR WITH WAVEFORM VISUALIZER
   * ==========================================
   */
  function setupEditor() {
    const fileInp = document.getElementById('aeditFileInput');
    const playBtn = document.getElementById('aeditPlayBtn');
    const trimBtn = document.getElementById('aeditTrimBtn');
    const normBtn = document.getElementById('aeditNormBtn');
    const gainSlider = document.getElementById('aeditGainSlider');
    const fadeInInp = document.getElementById('aeditFadeIn');
    const fadeOutInp = document.getElementById('aeditFadeOut');
    const exportBtn = document.getElementById('aeditExportBtn');

    if (fileInp) {
      fileInp.addEventListener('change', () => {
        if (fileInp.files.length > 0) loadEditorAudioFile(fileInp.files[0]);
      });
    }

    if (playBtn) playBtn.addEventListener('click', toggleEditorPlay);
    if (trimBtn) trimBtn.addEventListener('click', trimToSelection);
    if (normBtn) normBtn.addEventListener('click', normalizeEditorAudio);

    if (gainSlider) {
      gainSlider.addEventListener('input', () => {
        editor.gainValue = Number(gainSlider.value) / 100;
        document.getElementById('aeditGainVal').textContent = `${gainSlider.value}%`;
      });
    }

    if (fadeInInp) fadeInInp.addEventListener('change', () => { editor.fadeInSec = Number(fadeInInp.value) || 0; });
    if (fadeOutInp) fadeOutInp.addEventListener('change', () => { editor.fadeOutSec = Number(fadeOutInp.value) || 0; });

    if (exportBtn) exportBtn.addEventListener('click', exportEditorAudio);
  }

  async function loadEditorAudioFile(file) {
    const ctx = getAudioContext();
    core.showToast(`Decoding waveform: ${file.name}...`, 'info');

    const arrayBuffer = await file.arrayBuffer();
    try {
      editor.audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      editor.duration = editor.audioBuffer.duration;
      editor.selectionStart = 0;
      editor.selectionEnd = editor.duration;
      editor.pausedAt = 0;

      document.getElementById('aeditDuration').textContent = core.formatTime(editor.duration);
      document.getElementById('aeditWorkspace')?.classList.remove('hidden');

      drawWaveform();
      core.showToast('Audio waveform ready for editing', 'success');
    } catch (err) {
      core.showToast(`Audio decode failed: ${err.message}`, 'error');
    }
  }

  function drawWaveform() {
    const canvas = document.getElementById('aeditWaveformCanvas');
    if (!canvas || !editor.audioBuffer) return;

    const ctx = canvas.getContext('2d');
    const width = canvas.width = canvas.parentElement.clientWidth || 800;
    const height = canvas.height = 140;

    ctx.clearRect(0, 0, width, height);

    // Draw background grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    const channelData = editor.audioBuffer.getChannelData(0);
    const step = Math.ceil(channelData.length / width);
    const amp = height / 2;

    // Draw waveform bars
    ctx.fillStyle = '#818cf8';
    for (let i = 0; i < width; i++) {
      let min = 1.0;
      let max = -1.0;
      for (let j = 0; j < step; j++) {
        const datum = channelData[i * step + j];
        if (datum < min) min = datum;
        if (datum > max) max = datum;
      }
      const y1 = (1 + min) * amp;
      const y2 = Math.max(1, (max - min) * amp);
      ctx.fillRect(i, y1, 1, y2);
    }

    // Draw selection overlay
    if (editor.duration > 0) {
      const selX1 = (editor.selectionStart / editor.duration) * width;
      const selX2 = (editor.selectionEnd / editor.duration) * width;
      ctx.fillStyle = 'rgba(236, 72, 153, 0.22)';
      ctx.fillRect(selX1, 0, selX2 - selX1, height);
      ctx.strokeStyle = '#ec4899';
      ctx.lineWidth = 2;
      ctx.strokeRect(selX1, 0, selX2 - selX1, height);
    }
  }

  function toggleEditorPlay() {
    const ctx = getAudioContext();
    const btn = document.getElementById('aeditPlayBtn');
    if (editor.isPlaying) {
      if (editor.sourceNode) {
        editor.sourceNode.stop();
        editor.sourceNode.disconnect();
      }
      editor.pausedAt = ctx.currentTime - editor.playbackStartedAt;
      editor.isPlaying = false;
      if (btn) btn.textContent = '▶ Play';
    } else {
      if (!editor.audioBuffer) return;
      editor.sourceNode = ctx.createBufferSource();
      editor.sourceNode.buffer = editor.audioBuffer;

      const gainNode = ctx.createGain();
      gainNode.gain.value = editor.gainValue;

      editor.sourceNode.connect(gainNode);
      gainNode.connect(ctx.destination);

      const offset = editor.pausedAt % editor.duration;
      editor.sourceNode.start(0, offset);
      editor.playbackStartedAt = ctx.currentTime - offset;
      editor.isPlaying = true;
      if (btn) btn.textContent = '⏸ Pause';

      editor.sourceNode.onended = () => {
        editor.isPlaying = false;
        if (btn) btn.textContent = '▶ Play';
      };
    }
  }

  function trimToSelection() {
    if (!editor.audioBuffer) return;
    const ctx = getAudioContext();
    const startOffset = Math.floor(editor.selectionStart * editor.audioBuffer.sampleRate);
    const endOffset = Math.floor(editor.selectionEnd * editor.audioBuffer.sampleRate);
    const frameCount = Math.max(1, endOffset - startOffset);

    const newBuffer = ctx.createBuffer(
      editor.audioBuffer.numberOfChannels,
      frameCount,
      editor.audioBuffer.sampleRate
    );

    for (let c = 0; c < editor.audioBuffer.numberOfChannels; c++) {
      const sourceData = editor.audioBuffer.getChannelData(c);
      const targetData = newBuffer.getChannelData(c);
      for (let i = 0; i < frameCount; i++) {
        targetData[i] = sourceData[startOffset + i];
      }
    }

    editor.audioBuffer = newBuffer;
    editor.duration = newBuffer.duration;
    editor.selectionStart = 0;
    editor.selectionEnd = editor.duration;
    drawWaveform();
    core.showToast('Trimmed audio to selection', 'success');
  }

  function normalizeEditorAudio() {
    if (!editor.audioBuffer) return;
    let peak = 0;
    for (let c = 0; c < editor.audioBuffer.numberOfChannels; c++) {
      const data = editor.audioBuffer.getChannelData(c);
      for (let i = 0; i < data.length; i++) {
        const abs = Math.abs(data[i]);
        if (abs > peak) peak = abs;
      }
    }

    if (peak > 0 && peak < 0.99) {
      const mult = 0.99 / peak;
      for (let c = 0; c < editor.audioBuffer.numberOfChannels; c++) {
        const data = editor.audioBuffer.getChannelData(c);
        for (let i = 0; i < data.length; i++) {
          data[i] *= mult;
        }
      }
      drawWaveform();
      core.showToast(`Normalized audio peaks (+${(20 * Math.log10(mult)).toFixed(1)} dB)`, 'success');
    } else {
      core.showToast('Audio peaks already near maximum', 'info');
    }
  }

  /**
   * Convert AudioBuffer to WAV Blob for immediate client-side download or server processing.
   */
  function audioBufferToWavBlob(abuffer) {
    const numOfChan = abuffer.numberOfChannels;
    const length = abuffer.length * numOfChan * 2 + 44;
    const out = new DataView(new ArrayBuffer(length));
    const channels = [];
    let sampleRate = abuffer.sampleRate;
    let offset = 0;
    let pos = 0;

    function setUint16(data) { out.setUint16(pos, data, true); pos += 2; }
    function setUint32(data) { out.setUint32(pos, data, true); pos += 4; }

    // RIFF chunk descriptor
    setUint32(0x46464952); // "RIFF"
    setUint32(length - 8);
    setUint32(0x45564157); // "WAVE"
    // FMT sub-chunk
    setUint32(0x20746d66); // "fmt "
    setUint32(16); // 16 for PCM
    setUint16(1); // PCM
    setUint16(numOfChan);
    setUint32(sampleRate);
    setUint32(sampleRate * 2 * numOfChan);
    setUint16(numOfChan * 2);
    setUint16(16);
    // Data sub-chunk
    setUint32(0x61746164); // "data"
    setUint32(length - pos - 4);

    for (let i = 0; i < abuffer.numberOfChannels; i++) {
      channels.push(abuffer.getChannelData(i));
    }

    while (pos < length) {
      for (let i = 0; i < numOfChan; i++) {
        let sample = Math.max(-1, Math.min(1, channels[i][offset]));
        sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767) | 0;
        out.setInt16(pos, sample, true);
        pos += 2;
      }
      offset++;
    }

    return new Blob([out.buffer], { type: 'audio/wav' });
  }

  function exportEditorAudio() {
    if (!editor.audioBuffer) return core.showToast('No audio loaded in editor', 'warn');
    const wavBlob = audioBufferToWavBlob(editor.audioBuffer);
    const url = URL.createObjectURL(wavBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `edited_audio_${Date.now()}.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    core.showToast('Exported WAV audio successfully!', 'success');
  }

  /**
   * ==========================================
   * 4. DEDICATED TOOLS: Trimmer, Extractor, Volume, Speed
   * ==========================================
   */
  function setupTrimmer() {
    const fileInp = document.getElementById('atrimFileInput');
    const btn = document.getElementById('atrimBtnStart');
    if (!fileInp || !btn) return;
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Select an audio file', 'warn');
      const start = Number(document.getElementById('atrimStart')?.value) || 0;
      const end = Number(document.getElementById('atrimEnd')?.value) || 30;
      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'audio', tool: 'audio_trim', fileId: up.id, options: { startTime: start, endTime: end } });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('atrimDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('Audio trim complete!', 'success');
        },
      });
    });
  }

  function setupExtractor() {
    const fileInp = document.getElementById('aextFileInput');
    const btn = document.getElementById('aextBtnStart');
    if (!fileInp || !btn) return;
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Select a video file to extract audio from', 'warn');
      const format = document.getElementById('aextFormat')?.value || 'mp3';
      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'audio', tool: 'audio_extract', fileId: up.id, options: { format } });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('aextDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('Audio extracted from video!', 'success');
        },
      });
    });
  }

  function setupVolume() {
    const fileInp = document.getElementById('avolFileInput');
    const btn = document.getElementById('avolBtnStart');
    if (!fileInp || !btn) return;
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Select an audio file', 'warn');
      const vol = Number(document.getElementById('avolFactor')?.value) || 1.5;
      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'audio', tool: 'audio_volume', fileId: up.id, options: { volume: vol } });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('avolDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('Audio volume updated!', 'success');
        },
      });
    });
  }

  function setupSpeed() {
    const fileInp = document.getElementById('aspdFileInput');
    const btn = document.getElementById('aspdBtnStart');
    if (!fileInp || !btn) return;
    btn.addEventListener('click', async () => {
      const file = fileInp.files[0];
      if (!file) return core.showToast('Select an audio file', 'warn');
      const spd = Number(document.getElementById('aspdFactor')?.value) || 1.25;
      const up = await core.uploadFile(file);
      const job = await core.startJob({ category: 'audio', tool: 'audio_speed', fileId: up.id, options: { speed: spd } });
      core.pollJob(job.jobId, {
        onComplete: (j) => {
          const dl = document.getElementById('aspdDownloadBtn');
          if (dl) { dl.href = j.downloadUrl; dl.download = j.outputFilename; dl.classList.remove('hidden'); }
          core.showToast('Audio tempo adjusted!', 'success');
        },
      });
    });
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', () => {
  window.MDY_AUDIO_STUDIO.init();
});
