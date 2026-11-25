'use strict';

/**
 * MDY AI Clip Studio — Auto Subtitle, SRT/VTT, Word Highlighting & Silence Detection Engine
 */
(function (root) {
  const SUBTITLE_PRESETS = {
    editorial: {
      name: 'Clean Editorial',
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: 34,
      bgColor: 'rgba(24, 26, 32, 0.78)',
      textColor: '#FFFFFF',
      highlightColor: '#EBC6AD',
      positionY: 78,
    },
    boldTiktok: {
      name: 'Bold Vertical Pop',
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: 42,
      bgColor: 'rgba(0, 0, 0, 0.0)',
      textColor: '#FFFFFF',
      highlightColor: '#FDE047',
      positionY: 72,
    },
    watercolorPill: {
      name: 'Watercolor Pastel Pill',
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: 32,
      bgColor: 'rgba(247, 245, 240, 0.92)',
      textColor: '#292B32',
      highlightColor: '#6D5B97',
      positionY: 80,
    },
    minimalCaption: {
      name: 'Minimalist Lower',
      fontFamily: '"Inter", sans-serif',
      fontSize: 28,
      bgColor: 'rgba(20, 22, 27, 0.65)',
      textColor: '#F7F5F0',
      highlightColor: '#B9D5E9',
      positionY: 85,
    },
  };

  function pad2(n) { return String(Math.floor(n)).padStart(2, '0'); }
  function pad3(n) { return String(Math.floor(n)).padStart(3, '0'); }

  function formatSrtTime(sec) {
    const t = Math.max(0, Number(sec) || 0);
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = Math.floor(t % 60);
    const ms = Math.round((t - Math.floor(t)) * 1000) % 1000;
    return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
  }

  function formatVttTime(sec) {
    return formatSrtTime(sec).replace(',', '.');
  }

  function parseTimestamp(str) {
    const clean = String(str || '').trim().replace(',', '.');
    const parts = clean.split(':').map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return 0;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] || 0;
  }

  function ensureWordTimestamps(segment) {
    if (Array.isArray(segment.words) && segment.words.length > 0) return segment.words;
    const text = String(segment.text || '').trim();
    if (!text) return [];
    const tokens = text.split(/\s+/).filter(Boolean);
    const start = Number(segment.start) || 0;
    const end = Math.max(start + 0.1, Number(segment.end) || start + 2);
    const span = end - start;
    const totalChars = Math.max(1, tokens.reduce((acc, w) => acc + w.length, 0));
    let cursor = start;
    return tokens.map((word) => {
      const wDur = (word.length / totalChars) * span;
      const item = { word, start: Number(cursor.toFixed(3)), end: Number((cursor + wDur).toFixed(3)) };
      cursor += wDur;
      return item;
    });
  }

  function parseSrtOrVtt(rawText) {
    const normalized = String(rawText || '').replace(/\r\n/g, '\n').replace(/^WEBVTT[^\n]*\n+/i, '').trim();
    if (!normalized) return [];
    const blocks = normalized.split(/\n{2,}/);
    const segments = [];
    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const timeIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeIdx === -1) continue;
      const [rawStart, rawEnd] = lines[timeIdx].split('-->').map((s) => s.trim().split(/\s+/)[0]);
      const start = parseTimestamp(rawStart);
      const end = Math.max(start + 0.2, parseTimestamp(rawEnd));
      const text = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
      if (!text) continue;
      const speakerMatch = text.match(/^([A-Za-z0-9 _-]{2,20}):\s+(.+)$/);
      const seg = {
        id: `seg_${segments.length + 1}`,
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
        speaker: speakerMatch ? speakerMatch[1] : 'Speaker 1',
        text: speakerMatch ? speakerMatch[2] : text,
        words: [],
      };
      seg.words = ensureWordTimestamps(seg);
      segments.push(seg);
    }
    return segments;
  }

  function filterSegmentsForRange(segments, offsetStart = 0, offsetEnd = Infinity) {
    const list = Array.isArray(segments) ? segments : [];
    const out = [];
    for (const seg of list) {
      if (seg.end <= offsetStart || seg.start >= offsetEnd) continue;
      const relStart = Math.max(0, seg.start - offsetStart);
      const relEnd = Math.max(relStart + 0.15, Math.min(offsetEnd, seg.end) - offsetStart);
      out.push({
        ...seg,
        start: relStart,
        end: relEnd,
      });
    }
    return out;
  }

  function toSrt(segments, offsetStart = 0, offsetEnd = Infinity) {
    const list = offsetStart > 0 || Number.isFinite(offsetEnd)
      ? filterSegmentsForRange(segments, offsetStart, offsetEnd)
      : (segments || []);
    return list
      .map((seg, i) => `${i + 1}\n${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\n${String(seg.text || '').trim()}`)
      .join('\n\n') + (list.length ? '\n' : '');
  }

  function toVtt(segments, offsetStart = 0, offsetEnd = Infinity) {
    const list = offsetStart > 0 || Number.isFinite(offsetEnd)
      ? filterSegmentsForRange(segments, offsetStart, offsetEnd)
      : (segments || []);
    const body = list
      .map((seg) => `${formatVttTime(seg.start)} --> ${formatVttTime(seg.end)}\n${String(seg.text || '').trim()}`)
      .join('\n\n');
    return `WEBVTT\n\n${body}${body ? '\n' : ''}`;
  }

  /**
   * Local Web Audio RMS silence detector — finds silent intervals (e.g. > 0.6s)
   * so Silence Removal works deterministically without external servers.
   */
  async function detectSilenceFromVideoFile(file, { thresholdDb = -34, minSilenceSec = 0.65 } = {}) {
    if (!file || typeof AudioContext === 'undefined') return [];
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    try {
      const arrayBuf = await file.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
      const ch = audioBuf.getChannelData(0);
      const sr = audioBuf.sampleRate;
      const stepSamples = Math.max(1, Math.floor(sr * 0.05)); // 50ms windows
      const linearThresh = Math.pow(10, thresholdDb / 20);
      const silences = [];
      let silentStart = null;

      for (let i = 0; i < ch.length; i += stepSamples) {
        let sumSq = 0;
        const end = Math.min(ch.length, i + stepSamples);
        for (let j = i; j < end; j++) sumSq += ch[j] * ch[j];
        const rms = Math.sqrt(sumSq / Math.max(1, end - i));
        const t = i / sr;
        if (rms < linearThresh) {
          if (silentStart === null) silentStart = t;
        } else if (silentStart !== null) {
          if (t - silentStart >= minSilenceSec) {
            silences.push({ start: Number(silentStart.toFixed(2)), end: Number(t.toFixed(2)) });
          }
          silentStart = null;
        }
      }
      return silences;
    } catch (_) {
      return [];
    } finally {
      try { await ctx.close(); } catch (_) {}
    }
  }

  /**
   * Draws synchronized active subtitle cue with word-level highlight onto a 2D Canvas.
   */
  function drawSubtitleOnCanvas(ctx, width, height, segments, currentTime, style = {}) {
    const active = (segments || []).find((s) => currentTime >= s.start && currentTime <= s.end);
    if (!active || !active.text) return;

    const words = ensureWordTimestamps(active);
    const fontSize = Math.round((Number(style.fontSize) || 34) * (width / 1080));
    const fontFamily = style.fontFamily || '"Plus Jakarta Sans", sans-serif';
    const posY = Math.round(((Number(style.positionY) || 78) / 100) * height);
    const maxLineWidth = width * 0.84;

    ctx.save();
    ctx.font = `700 ${Math.max(16, fontSize)}px ${fontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    // Word wrap into max 2-3 lines
    const lines = [];
    let currentLine = [];
    let currentW = 0;
    const spaceW = ctx.measureText(' ').width;

    for (const wObj of words) {
      const wW = ctx.measureText(wObj.word).width;
      if (currentLine.length > 0 && currentW + spaceW + wW > maxLineWidth) {
        lines.push({ words: currentLine, width: currentW });
        currentLine = [{ ...wObj, width: wW }];
        currentW = wW;
      } else {
        if (currentLine.length > 0) currentW += spaceW;
        currentLine.push({ ...wObj, width: wW });
        currentW += wW;
      }
    }
    if (currentLine.length > 0) lines.push({ words: currentLine, width: currentW });

    const lineHeight = Math.max(22, fontSize * 1.32);
    const totalH = lines.length * lineHeight;
    const maxW = Math.max(...lines.map((l) => l.width));
    const padX = Math.round(fontSize * 0.55);
    const padY = Math.round(fontSize * 0.32);

    // Optional rounded pill background
    if (style.bgColor && style.bgColor !== 'transparent' && !style.bgColor.endsWith(', 0)') && !style.bgColor.endsWith(', 0.0)')) {
      const rx = (width - maxW) / 2 - padX;
      const ry = posY - totalH / 2 - padY;
      const rw = maxW + padX * 2;
      const rh = totalH + padY * 2;
      const rad = Math.min(18, rh / 3);
      ctx.fillStyle = style.bgColor;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(rx, ry, rw, rh, rad) : ctx.rect(rx, ry, rw, rh);
      ctx.fill();
    }

    lines.forEach((line, lIdx) => {
      let x = (width - line.width) / 2;
      const y = posY - totalH / 2 + lineHeight * (lIdx + 0.5);
      line.words.forEach((wObj) => {
        const isActiveWord = Boolean(style.highlightActiveWord !== false && currentTime >= wObj.start && currentTime <= wObj.end + 0.08);
        ctx.lineWidth = Math.max(2, fontSize * 0.1);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.strokeText(wObj.word, x, y);
        ctx.fillStyle = isActiveWord ? (style.highlightColor || '#EBC6AD') : (style.textColor || '#FFFFFF');
        ctx.fillText(wObj.word, x, y);
        x += wObj.width + spaceW;
      });
    });

    ctx.restore();
  }

  const api = {
    SUBTITLE_PRESETS,
    formatSrtTime,
    formatVttTime,
    parseTimestamp,
    ensureWordTimestamps,
    parseSrtOrVtt,
    toSrt,
    toVtt,
    detectSilenceFromVideoFile,
    drawSubtitleOnCanvas,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MDY_CLIP_SUBTITLES = api;
})(typeof window !== 'undefined' ? window : globalThis);
