'use strict';

/**
 * MDY Video Editor Pro — Multi-Layer Non-Linear Timeline Engine
 * Premiere Pro-inspired timeline: unlimited V/A/Overlay/Text/Adjustment/Effects tracks,
 * insert/overwrite editing, ripple delete, multi-select, copy/paste, group/ungroup,
 * audio/video linking, track solo/mute/lock/rename/height, snapping, and undo/redo.
 */
const _tlScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_tlScope.MDY_TIMELINE_ENGINE = (function () {
  const tc = _tlScope.MDY_TIMECODE || (typeof require !== 'undefined' ? require('../utils/timecode') : null);
  const kf = _tlScope.MDY_KEYFRAME_ENGINE || (typeof require !== 'undefined' ? require('./keyframe-engine') : null);
  const cg = _tlScope.MDY_COLOR_GRADING || (typeof require !== 'undefined' ? require('./color-grading-engine') : null);

  let project = null;
  let selectedClipId = null;
  let selectedClipIds = new Set();
  let clipboardClips = [];

  // History stack
  const history = [];
  let historyIndex = -1;
  const MAX_HISTORY = 60;

  const listeners = {
    change: new Set(),
    select: new Set(),
  };

  function createDefaultColorObject() {
    if (cg && typeof cg.createDefaultGrading === 'function') {
      return cg.createDefaultGrading();
    }
    return {
      exposure: 0,
      brightness: 0,
      contrast: 0,
      highlights: 0,
      shadows: 0,
      whites: 0,
      blacks: 0,
      temperature: 0,
      tint: 0,
      saturation: 0,
      vibrance: 0,
      hue: 0,
      masterGamma: 1.0,
      lift: { r: 0, g: 0, b: 0, luma: 0 },
      gamma: { r: 0, g: 0, b: 0, luma: 0 },
      gain: { r: 0, g: 0, b: 0, luma: 0 },
      rgbGain: { r: 1, g: 1, b: 1 },
      curves: {
        master: [[0, 0], [0.5, 0.5], [1, 1]],
        r: [[0, 0], [1, 1]],
        g: [[0, 0], [1, 1]],
        b: [[0, 0], [1, 1]],
      },
      hslSecondary: {
        enabled: false,
        hueCenter: 30,
        hueWidth: 35,
        satMin: 15,
        lumaMin: 10,
        hueShift: 0,
        satShift: 0,
        lumaShift: 0,
        showMask: false,
      },
      vignette: 0,
      intensity: 100,
      lutId: null,
      lutIntensity: 100,
    };
  }

  function createDefaultProject(name = 'Untitled Project', aspectRatio = '16:9') {
    let width = 1920;
    let height = 1080;

    if (aspectRatio === '9:16') {
      width = 1080;
      height = 1920;
    } else if (aspectRatio === '1:1') {
      width = 1080;
      height = 1080;
    } else if (aspectRatio === '4:5') {
      width = 1080;
      height = 1350;
    } else if (aspectRatio === '21:9') {
      width = 2560;
      height = 1080;
    }

    return {
      id: tc.generateId('proj'),
      version: '1.0.0',
      name,
      aspectRatio,
      width,
      height,
      fps: 30,
      duration: 15,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      mediaLibrary: [], // { id, name, type, duration, width, height, size, url, source: { type, location, mode, remoteId } }
      luts: [],         // Imported .cube LUT definitions { id, name, size, domainMin, domainMax, table }
      customPresets: [], // Saved custom color grading presets
      preferences: {
        snapping: true,
        autoRipple: false,
        safeMargins: false,
      },
      tracks: [
        { id: 'track_adj1', name: 'Adjustment ADJ1', type: 'adjustment', visible: true, locked: false, muted: false, solo: false, height: 34, clips: [] },
        { id: 'track_t1', name: 'Text & Titles T1', type: 'text', visible: true, locked: false, muted: false, solo: false, height: 36, clips: [] },
        { id: 'track_v4', name: 'Overlay V4', type: 'video', visible: true, locked: false, muted: false, solo: false, height: 42, clips: [] },
        { id: 'track_v3', name: 'Video V3', type: 'video', visible: true, locked: false, muted: false, solo: false, height: 42, clips: [] },
        { id: 'track_v2', name: 'Video V2', type: 'video', visible: true, locked: false, muted: false, solo: false, height: 44, clips: [] },
        { id: 'track_v1', name: 'Video V1', type: 'video', visible: true, locked: false, muted: false, solo: false, height: 48, clips: [] },
        { id: 'track_a1', name: 'Audio A1', type: 'audio', visible: true, locked: false, muted: false, solo: false, height: 44, clips: [] },
        { id: 'track_a2', name: 'Music A2', type: 'audio', visible: true, locked: false, muted: false, solo: false, height: 42, clips: [] },
        { id: 'track_a3', name: 'SFX A3', type: 'audio', visible: true, locked: false, muted: false, solo: false, height: 40, clips: [] },
        { id: 'track_a4', name: 'Dialogue A4', type: 'audio', visible: true, locked: false, muted: false, solo: false, height: 40, clips: [] },
      ],
    };
  }

  function ensureProjectNormalized(p) {
    if (!p) return p;
    if (!Array.isArray(p.tracks)) p.tracks = [];
    if (!Array.isArray(p.mediaLibrary)) p.mediaLibrary = [];
    if (!Array.isArray(p.luts)) p.luts = [];
    if (!Array.isArray(p.customPresets)) p.customPresets = [];
    p.tracks.forEach((track) => {
      if (track.visible === undefined) track.visible = true;
      if (track.locked === undefined) track.locked = false;
      if (track.muted === undefined) track.muted = false;
      if (track.solo === undefined) track.solo = false;
      if (!track.height) track.height = 54;
      if (!Array.isArray(track.clips)) track.clips = [];
      track.clips.forEach((clip) => {
        if (!clip.crop) clip.crop = { top: 0, bottom: 0, left: 0, right: 0 };
        if (!Array.isArray(clip.masks)) clip.masks = [];
        if (!clip.color) clip.color = createDefaultColorObject();
        if (!clip.keyframes) clip.keyframes = kf ? kf.createEmptyKeyframes() : {};
      });
    });
    return p;
  }

  function setProject(p) {
    project = ensureProjectNormalized(p);
    selectedClipId = null;
    selectedClipIds.clear();
    history.length = 0;
    historyIndex = -1;
    pushHistory();
    notifyChange();
  }

  function getProject() {
    return project;
  }

  function pushHistory() {
    if (!project) return;
    if (historyIndex < history.length - 1) {
      history.splice(historyIndex + 1);
    }
    history.push(JSON.parse(JSON.stringify(project)));
    if (history.length > MAX_HISTORY) {
      history.shift();
    } else {
      historyIndex++;
    }
  }

  function undo() {
    if (historyIndex > 0) {
      historyIndex--;
      project = ensureProjectNormalized(JSON.parse(JSON.stringify(history[historyIndex])));
      recalculateDuration();
      notifyChange();
      return true;
    }
    return false;
  }

  function redo() {
    if (historyIndex < history.length - 1) {
      historyIndex++;
      project = ensureProjectNormalized(JSON.parse(JSON.stringify(history[historyIndex])));
      recalculateDuration();
      notifyChange();
      return true;
    }
    return false;
  }

  function recalculateDuration() {
    if (!project) return;
    let maxEnd = 5;
    project.tracks.forEach((track) => {
      track.clips.forEach((clip) => {
        const end = clip.start + clip.duration;
        if (end > maxEnd) maxEnd = end;
      });
    });
    project.duration = Math.max(5, Math.ceil(maxEnd * 10) / 10);
  }

  /**
   * ========================================================================
   * MULTI-TRACK MANAGEMENT (Add, Remove, Rename, Height, Solo, Mute, Lock)
   * ========================================================================
   */
  function addTrack(type = 'video', customName = null) {
    if (!project) return null;
    const countOfType = project.tracks.filter(t => t.type === type).length + 1;
    const prefixMap = {
      video: 'Video V',
      audio: 'Audio A',
      text: 'Text T',
      overlay: 'Overlay O',
      adjustment: 'Adjustment ADJ',
      effects: 'Effects FX',
    };
    const name = customName || `${prefixMap[type] || 'Track '}${countOfType}`;
    const newTrack = {
      id: tc.generateId(`track_${type.slice(0, 3)}`),
      name,
      type,
      visible: true,
      locked: false,
      muted: false,
      solo: false,
      height: type === 'audio' ? 48 : 54,
      clips: [],
    };

    if (type === 'audio') {
      project.tracks.push(newTrack);
    } else {
      // Visual / overlay / adjustment layers insert above video tracks (or at top)
      const firstAudioIdx = project.tracks.findIndex(t => t.type === 'audio');
      if (type === 'adjustment' || type === 'effects' || type === 'text') {
        project.tracks.unshift(newTrack);
      } else if (firstAudioIdx !== -1) {
        project.tracks.splice(firstAudioIdx, 0, newTrack);
      } else {
        project.tracks.unshift(newTrack);
      }
    }

    pushHistory();
    notifyChange();
    return newTrack;
  }

  function removeTrack(trackId) {
    if (!project || project.tracks.length <= 2) return false;
    const idx = project.tracks.findIndex(t => t.id === trackId);
    if (idx === -1) return false;
    const removed = project.tracks[idx];
    removed.clips.forEach(c => selectedClipIds.delete(c.id));
    if (removed.clips.some(c => c.id === selectedClipId)) {
      selectedClipId = Array.from(selectedClipIds)[0] || null;
    }
    project.tracks.splice(idx, 1);
    recalculateDuration();
    pushHistory();
    notifyChange();
    return true;
  }

  function renameTrack(trackId, newName) {
    if (!project) return false;
    const track = project.tracks.find(t => t.id === trackId);
    if (!track || !newName || !newName.trim()) return false;
    track.name = newName.trim().slice(0, 40);
    pushHistory();
    notifyChange();
    return true;
  }

  function setTrackHeight(trackId, heightPx) {
    if (!project) return false;
    const track = project.tracks.find(t => t.id === trackId);
    if (!track) return false;
    track.height = Math.max(36, Math.min(140, Math.round(Number(heightPx) || 54)));
    notifyChange();
    return true;
  }

  function toggleTrackSolo(trackId) {
    if (!project) return false;
    const track = project.tracks.find(t => t.id === trackId);
    if (!track) return false;
    track.solo = !track.solo;
    notifyChange();
    return track.solo;
  }

  function isTrackAudible(track) {
    if (!project || !track) return false;
    if (track.muted) return false;
    const anyAudioSolo = project.tracks.some(t => t.type === 'audio' && t.solo);
    const anyVideoSolo = project.tracks.some(t => t.type !== 'audio' && t.solo);
    if (track.type === 'audio' && anyAudioSolo) return Boolean(track.solo);
    if (track.type !== 'audio' && anyVideoSolo) return Boolean(track.solo);
    return true;
  }

  function isTrackVisible(track) {
    if (!project || !track) return false;
    if (!track.visible) return false;
    const anyVisualSolo = project.tracks.some(t => t.type !== 'audio' && t.solo);
    if (track.type !== 'audio' && anyVisualSolo) return Boolean(track.solo);
    return true;
  }

  /**
   * ========================================================================
   * CLIP LOOKUP & MULTI-CLIP SELECTION
   * ========================================================================
   */
  function findClipAndTrack(clipId) {
    if (!project) return null;
    for (const track of project.tracks) {
      const clip = track.clips.find(c => c.id === clipId);
      if (clip) return { clip, track };
    }
    return null;
  }

  function getSelectedClip() {
    if (!selectedClipId) return null;
    const res = findClipAndTrack(selectedClipId);
    return res ? res.clip : null;
  }

  function getSelectedClips() {
    const out = [];
    selectedClipIds.forEach((id) => {
      const res = findClipAndTrack(id);
      if (res) out.push(res.clip);
    });
    return out;
  }

  function getSelectedClipIds() {
    return Array.from(selectedClipIds);
  }

  function selectClip(clipId, additive = false) {
    if (!clipId) {
      selectedClipId = null;
      selectedClipIds.clear();
    } else if (additive) {
      if (selectedClipIds.has(clipId)) {
        selectedClipIds.delete(clipId);
        selectedClipId = Array.from(selectedClipIds)[0] || null;
      } else {
        selectedClipIds.add(clipId);
        selectedClipId = clipId;
      }
    } else {
      selectedClipIds.clear();
      selectedClipIds.add(clipId);
      selectedClipId = clipId;
    }

    const clip = getSelectedClip();
    listeners.select.forEach((cb) => {
      try { cb(clip, getSelectedClips()); } catch (_) {}
    });
  }

  function selectMultipleClips(ids = []) {
    selectedClipIds.clear();
    ids.forEach(id => {
      if (findClipAndTrack(id)) selectedClipIds.add(id);
    });
    selectedClipId = Array.from(selectedClipIds)[0] || null;
    const clip = getSelectedClip();
    listeners.select.forEach((cb) => {
      try { cb(clip, getSelectedClips()); } catch (_) {}
    });
  }

  /**
   * ========================================================================
   * CLIP CREATION, INSERT, OVERWRITE, MOVE, GROUP, LINK
   * ========================================================================
   */
  function buildNormalizedClip(track, clipData) {
    const baseColor = createDefaultColorObject();
    return {
      id: clipData.id || tc.generateId('clip'),
      mediaId: clipData.mediaId || null,
      name: clipData.name || 'New Clip',
      type: clipData.type || track.type,
      start: Number(clipData.start !== undefined ? clipData.start : (clipData.startTime !== undefined ? clipData.startTime : 0)),
      duration: Math.max(0.1, Number(clipData.duration || 3)),
      inPoint: Number(clipData.inPoint || 0),
      outPoint: Number(clipData.outPoint || (clipData.inPoint || 0) + (clipData.duration || 3)),
      speed: Number(clipData.speed || 1.0),
      reversed: Boolean(clipData.reversed),
      volume: Number(clipData.volume !== undefined ? clipData.volume : 1.0),
      pan: Number(clipData.pan || 0),
      fadeIn: Number(clipData.fadeIn || 0),
      fadeOut: Number(clipData.fadeOut || 0),
      groupId: clipData.groupId || null,
      linkedClipId: clipData.linkedClipId || null,
      attachedToTrackId: clipData.attachedToTrackId || null,
      transform: {
        anchorX: 0,
        anchorY: 0,
        positionX: 0,
        positionY: 0,
        scale: 1.0,
        rotation: 0,
        opacity: 1.0,
        flipH: false,
        flipV: false,
        ...(clipData.transform || {}),
      },
      crop: {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        ...(clipData.crop || {}),
      },
      color: {
        ...baseColor,
        ...(clipData.color || {}),
      },
      filterPreset: clipData.filterPreset || 'none',
      masks: Array.isArray(clipData.masks) ? JSON.parse(JSON.stringify(clipData.masks)) : [],
      tracking: clipData.tracking ? JSON.parse(JSON.stringify(clipData.tracking)) : null,
      stabilization: clipData.stabilization ? JSON.parse(JSON.stringify(clipData.stabilization)) : null,
      colorMatchProfile: clipData.colorMatchProfile ? JSON.parse(JSON.stringify(clipData.colorMatchProfile)) : null,
      text: clipData.text || '',
      textStyle: {
        fontFamily: '"Open Sans", sans-serif',
        fontSize: 48,
        fontWeight: '700',
        color: '#ffffff',
        backgroundColor: 'transparent',
        strokeColor: '',
        strokeWidth: 0,
        shadowColor: 'rgba(0, 0, 0, 0.7)',
        shadowBlur: 6,
        textAlign: 'center',
        animation: 'none',
        ...(clipData.textStyle || {}),
      },
      transition: {
        in: 'none',
        out: 'none',
        duration: 0.5,
        ...(clipData.transition || {}),
      },
      keyframes: {
        ...(kf ? kf.createEmptyKeyframes() : {}),
        ...(clipData.keyframes || {}),
      },
    };
  }

  function addClipToTrack(trackId, clipData) {
    if (!project) return null;
    const track = project.tracks.find(t => t.id === trackId);
    if (!track || track.locked) return null;

    const clip = buildNormalizedClip(track, clipData);
    track.clips.push(clip);
    track.clips.sort((a, b) => a.start - b.start);
    recalculateDuration();
    pushHistory();
    selectClip(clip.id);
    notifyChange();
    return clip;
  }

  /**
   * Premiere-style INSERT Edit: inserts clip at `start`, shifting all subsequent/overlapping clips right.
   */
  function insertClipAt(trackId, clipData) {
    if (!project) return null;
    const track = project.tracks.find(t => t.id === trackId);
    if (!track || track.locked) return null;

    const clip = buildNormalizedClip(track, clipData);
    const insStart = clip.start;
    const insDur = clip.duration;

    // Split any clip spanning across insStart
    const toSplit = track.clips.find(c => c.start < insStart - 0.05 && c.start + c.duration > insStart + 0.05);
    if (toSplit) {
      const part1Dur = insStart - toSplit.start;
      const part2Dur = toSplit.duration - part1Dur;
      const part2 = JSON.parse(JSON.stringify(toSplit));
      part2.id = tc.generateId('clip');
      part2.name = `${toSplit.name} (Part 2)`;
      part2.start = insStart;
      part2.duration = part2Dur;
      part2.inPoint = toSplit.inPoint + part1Dur * (toSplit.speed || 1.0);
      toSplit.duration = part1Dur;
      toSplit.outPoint = part2.inPoint;
      track.clips.push(part2);
    }

    // Shift all clips starting >= insStart - 0.02 right by insDur
    track.clips.forEach((c) => {
      if (c.start >= insStart - 0.02) {
        c.start += insDur;
      }
    });

    track.clips.push(clip);
    track.clips.sort((a, b) => a.start - b.start);
    recalculateDuration();
    pushHistory();
    selectClip(clip.id);
    notifyChange();
    return clip;
  }

  /**
   * Premiere-style OVERWRITE Edit: places clip at `start` and trims/removes overlapped regions on that track.
   */
  function overwriteClipAt(trackId, clipData) {
    if (!project) return null;
    const track = project.tracks.find(t => t.id === trackId);
    if (!track || track.locked) return null;

    const clip = buildNormalizedClip(track, clipData);
    const ovStart = clip.start;
    const ovEnd = clip.start + clip.duration;

    const nextClips = [];
    track.clips.forEach((existing) => {
      const exStart = existing.start;
      const exEnd = existing.start + existing.duration;

      if (exEnd <= ovStart + 0.01 || exStart >= ovEnd - 0.01) {
        // Non-overlapping
        nextClips.push(existing);
      } else if (exStart < ovStart && exEnd > ovEnd) {
        // Existing clip encompasses overwrite range: split into left and right pieces
        const leftPart = JSON.parse(JSON.stringify(existing));
        leftPart.duration = ovStart - exStart;
        leftPart.outPoint = leftPart.inPoint + leftPart.duration * (leftPart.speed || 1.0);

        const rightPart = JSON.parse(JSON.stringify(existing));
        rightPart.id = tc.generateId('clip');
        rightPart.start = ovEnd;
        rightPart.duration = exEnd - ovEnd;
        rightPart.inPoint = existing.inPoint + (ovEnd - exStart) * (existing.speed || 1.0);
        rightPart.outPoint = rightPart.inPoint + rightPart.duration * (rightPart.speed || 1.0);

        if (leftPart.duration >= 0.05) nextClips.push(leftPart);
        if (rightPart.duration >= 0.05) nextClips.push(rightPart);
      } else if (exStart < ovStart) {
        // Trim tail
        existing.duration = Math.max(0.05, ovStart - exStart);
        existing.outPoint = existing.inPoint + existing.duration * (existing.speed || 1.0);
        nextClips.push(existing);
      } else if (exEnd > ovEnd) {
        // Trim head
        const delta = ovEnd - exStart;
        existing.start = ovEnd;
        existing.duration = Math.max(0.05, exEnd - ovEnd);
        existing.inPoint += delta * (existing.speed || 1.0);
        nextClips.push(existing);
      }
      // Else completely covered -> dropped
    });

    nextClips.push(clip);
    nextClips.sort((a, b) => a.start - b.start);
    track.clips = nextClips;

    recalculateDuration();
    pushHistory();
    selectClip(clip.id);
    notifyChange();
    return clip;
  }

  function moveClipToTrack(clipId, targetTrackId, newStart = null) {
    if (!project) return false;
    const found = findClipAndTrack(clipId);
    const targetTrack = project.tracks.find(t => t.id === targetTrackId);
    if (!found || !targetTrack) return false;
    const { clip, track: sourceTrack } = found;
    if (sourceTrack.locked || targetTrack.locked) return false;

    // Enforce audio vs visual compatibility
    const isSourceAudio = sourceTrack.type === 'audio' || clip.type === 'audio';
    const isTargetAudio = targetTrack.type === 'audio';
    if (isSourceAudio !== isTargetAudio) return false;

    if (sourceTrack.id !== targetTrack.id) {
      sourceTrack.clips = sourceTrack.clips.filter(c => c.id !== clip.id);
      targetTrack.clips.push(clip);
    }

    if (newStart !== null && !Number.isNaN(Number(newStart))) {
      clip.start = Math.max(0, Number(newStart));
    }

    targetTrack.clips.sort((a, b) => a.start - b.start);
    recalculateDuration();
    pushHistory();
    notifyChange();
    return true;
  }

  function splitClipAtTime(clipId, splitTime) {
    const res = findClipAndTrack(clipId);
    if (!res) return false;
    const { clip, track } = res;
    if (track.locked) return false;

    if (splitTime <= clip.start + 0.05 || splitTime >= clip.start + clip.duration - 0.05) {
      return false;
    }

    const durationPart1 = splitTime - clip.start;
    const durationPart2 = clip.duration - durationPart1;
    const inPointPart2 = clip.inPoint + durationPart1 * (clip.speed || 1.0);

    const part2 = JSON.parse(JSON.stringify(clip));
    part2.id = tc.generateId('clip');
    part2.name = `${clip.name} (Part 2)`;
    part2.start = splitTime;
    part2.duration = durationPart2;
    part2.inPoint = inPointPart2;

    clip.duration = durationPart1;
    clip.outPoint = inPointPart2;

    track.clips.push(part2);
    track.clips.sort((a, b) => a.start - b.start);

    // Split linked clip if present and overlaps splitTime
    if (clip.linkedClipId) {
      const linked = findClipAndTrack(clip.linkedClipId);
      if (linked && !linked.track.locked && splitTime > linked.clip.start + 0.05 && splitTime < linked.clip.start + linked.clip.duration - 0.05) {
        const lClip = linked.clip;
        const lDur1 = splitTime - lClip.start;
        const lDur2 = lClip.duration - lDur1;
        const lPart2 = JSON.parse(JSON.stringify(lClip));
        lPart2.id = tc.generateId('clip');
        lPart2.name = `${lClip.name} (Part 2)`;
        lPart2.start = splitTime;
        lPart2.duration = lDur2;
        lPart2.inPoint = lClip.inPoint + lDur1 * (lClip.speed || 1.0);
        lPart2.linkedClipId = part2.id;
        part2.linkedClipId = lPart2.id;
        lClip.duration = lDur1;
        lClip.outPoint = lPart2.inPoint;
        linked.track.clips.push(lPart2);
        linked.track.clips.sort((a, b) => a.start - b.start);
      }
    }

    recalculateDuration();
    pushHistory();
    selectClip(part2.id);
    notifyChange();
    return part2;
  }

  function removeClip(clipId) {
    const res = findClipAndTrack(clipId);
    if (!res) return false;
    const { track } = res;
    if (track.locked) return false;

    track.clips = track.clips.filter(c => c.id !== clipId);
    selectedClipIds.delete(clipId);
    if (selectedClipId === clipId) {
      selectedClipId = Array.from(selectedClipIds)[0] || null;
      selectClip(selectedClipId);
    }

    recalculateDuration();
    pushHistory();
    notifyChange();
    return true;
  }

  function rippleDeleteClip(clipId) {
    const res = findClipAndTrack(clipId);
    if (!res) return false;
    const { clip, track } = res;
    if (track.locked) return false;

    const shiftAmount = clip.duration;
    const deletedStart = clip.start;

    track.clips = track.clips.filter(c => c.id !== clipId);
    track.clips.forEach((c) => {
      if (c.start >= deletedStart) {
        c.start = Math.max(0, c.start - shiftAmount);
      }
    });

    selectedClipIds.delete(clipId);
    if (selectedClipId === clipId) {
      selectedClipId = Array.from(selectedClipIds)[0] || null;
      selectClip(selectedClipId);
    }

    recalculateDuration();
    pushHistory();
    notifyChange();
    return true;
  }

  function trimClip(clipId, newStart, newDuration, newInPoint) {
    const res = findClipAndTrack(clipId);
    if (!res) return false;
    const { clip, track } = res;
    if (track.locked) return false;

    clip.start = Math.max(0, newStart);
    clip.duration = Math.max(0.1, newDuration);
    if (newInPoint !== undefined) {
      clip.inPoint = Math.max(0, newInPoint);
    }
    clip.outPoint = clip.inPoint + clip.duration * (clip.speed || 1.0);

    track.clips.sort((a, b) => a.start - b.start);
    recalculateDuration();
    pushHistory();
    notifyChange();
    return true;
  }

  function duplicateClip(clipId) {
    const res = findClipAndTrack(clipId);
    if (!res) return null;
    const { clip, track } = res;
    if (track.locked) return null;

    const copy = JSON.parse(JSON.stringify(clip));
    copy.id = tc.generateId('clip');
    copy.name = `${clip.name} (Copy)`;
    copy.start = clip.start + clip.duration;
    copy.linkedClipId = null;

    track.clips.push(copy);
    track.clips.sort((a, b) => a.start - b.start);

    recalculateDuration();
    pushHistory();
    selectClip(copy.id);
    notifyChange();
    return copy;
  }

  function copySelectedClips() {
    const clips = getSelectedClips();
    if (clips.length === 0) return 0;
    const minStart = Math.min(...clips.map(c => c.start));
    clipboardClips = clips.map((c) => {
      const found = findClipAndTrack(c.id);
      return {
        clip: JSON.parse(JSON.stringify(c)),
        trackId: found ? found.track.id : null,
        relativeOffset: c.start - minStart,
      };
    });
    return clipboardClips.length;
  }

  function pasteClipsAt(pasteTime = 0, targetTrackId = null) {
    if (!project || clipboardClips.length === 0) return [];
    const pasted = [];
    clipboardClips.forEach((entry) => {
      const targetTrack = (targetTrackId && project.tracks.find(t => t.id === targetTrackId))
        || project.tracks.find(t => t.id === entry.trackId)
        || project.tracks.find(t => t.type === entry.clip.type)
        || project.tracks[0];
      if (!targetTrack || targetTrack.locked) return;

      const copy = JSON.parse(JSON.stringify(entry.clip));
      copy.id = tc.generateId('clip');
      copy.name = `${entry.clip.name} (Paste)`;
      copy.start = Math.max(0, pasteTime + entry.relativeOffset);
      copy.linkedClipId = null;
      targetTrack.clips.push(copy);
      targetTrack.clips.sort((a, b) => a.start - b.start);
      pasted.push(copy);
    });

    if (pasted.length > 0) {
      recalculateDuration();
      pushHistory();
      selectMultipleClips(pasted.map(c => c.id));
      notifyChange();
    }
    return pasted;
  }

  function groupSelectedClips() {
    const clips = getSelectedClips();
    if (clips.length < 2) return null;
    const groupId = tc.generateId('grp');
    clips.forEach((c) => { c.groupId = groupId; });
    pushHistory();
    notifyChange();
    return groupId;
  }

  function ungroupSelectedClips() {
    const clips = getSelectedClips();
    if (clips.length === 0) return false;
    const groupIds = new Set(clips.map(c => c.groupId).filter(Boolean));
    if (groupIds.size === 0) return false;
    project.tracks.forEach((t) => {
      t.clips.forEach((c) => {
        if (groupIds.has(c.groupId)) c.groupId = null;
      });
    });
    pushHistory();
    notifyChange();
    return true;
  }

  function linkClips(clipAId, clipBId) {
    const resA = findClipAndTrack(clipAId);
    const resB = findClipAndTrack(clipBId);
    if (!resA || !resB || clipAId === clipBId) return false;
    resA.clip.linkedClipId = resB.clip.id;
    resB.clip.linkedClipId = resA.clip.id;
    pushHistory();
    notifyChange();
    return true;
  }

  function unlinkClip(clipId) {
    const res = findClipAndTrack(clipId);
    if (!res || !res.clip.linkedClipId) return false;
    const other = findClipAndTrack(res.clip.linkedClipId);
    res.clip.linkedClipId = null;
    if (other) other.clip.linkedClipId = null;
    pushHistory();
    notifyChange();
    return true;
  }

  function getGroupAndLinkedMates(clipId) {
    const mates = new Set([clipId]);
    const res = findClipAndTrack(clipId);
    if (!res || !project) return mates;
    const { clip } = res;
    if (clip.linkedClipId) mates.add(clip.linkedClipId);
    if (clip.groupId) {
      project.tracks.forEach((t) => {
        t.clips.forEach((c) => {
          if (c.groupId === clip.groupId) {
            mates.add(c.id);
            if (c.linkedClipId) mates.add(c.linkedClipId);
          }
        });
      });
    }
    return mates;
  }

  function calculateSnapping(targetTime, activeClipId = null, threshold = 0.15) {
    if (!project) return targetTime;
    let closestTime = targetTime;
    let minDiff = threshold;

    if (Math.abs(targetTime - 0) < minDiff) {
      closestTime = 0;
      minDiff = Math.abs(targetTime - 0);
    }

    const pb = _tlScope.MDY_PLAYBACK_ENGINE;
    const playheadTime = (pb && typeof pb.getCurrentTime === 'function') ? pb.getCurrentTime() : 0;
    if (Math.abs(targetTime - playheadTime) < minDiff) {
      closestTime = playheadTime;
      minDiff = Math.abs(targetTime - playheadTime);
    }

    project.tracks.forEach((track) => {
      track.clips.forEach((clip) => {
        if (clip.id === activeClipId) return;

        const diffStart = Math.abs(targetTime - clip.start);
        if (diffStart < minDiff) {
          closestTime = clip.start;
          minDiff = diffStart;
        }

        const clipEnd = clip.start + clip.duration;
        const diffEnd = Math.abs(targetTime - clipEnd);
        if (diffEnd < minDiff) {
          closestTime = clipEnd;
          minDiff = diffEnd;
        }
      });
    });

    return closestTime;
  }

  function on(event, cb) {
    if (listeners[event]) listeners[event].add(cb);
  }

  function off(event, cb) {
    if (listeners[event]) listeners[event].delete(cb);
  }

  function notifyChange() {
    listeners.change.forEach((cb) => {
      try { cb(project); } catch (_) {}
    });
  }

  return {
    createDefaultProject,
    createDefaultColorObject,
    setProject,
    getProject,
    recalculateDuration,
    addTrack,
    removeTrack,
    renameTrack,
    setTrackHeight,
    toggleTrackSolo,
    isTrackAudible,
    isTrackVisible,
    findClipAndTrack,
    getSelectedClip,
    getSelectedClips,
    getSelectedClipIds,
    selectClip,
    selectMultipleClips,
    addClipToTrack,
    insertClipAt,
    overwriteClipAt,
    moveClipToTrack,
    splitClipAtTime,
    removeClip,
    rippleDeleteClip,
    trimClip,
    duplicateClip,
    copySelectedClips,
    pasteClipsAt,
    groupSelectedClips,
    ungroupSelectedClips,
    linkClips,
    unlinkClip,
    getGroupAndLinkedMates,
    calculateSnapping,
    pushHistory,
    undo,
    redo,
    canUndo: () => historyIndex > 0,
    canRedo: () => historyIndex < history.length - 1,
    on,
    off,
    notifyChange,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _tlScope.MDY_TIMELINE_ENGINE;
}
