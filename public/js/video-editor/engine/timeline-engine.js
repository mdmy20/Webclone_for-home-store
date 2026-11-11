'use strict';

/**
 * MDY Video Editor Pro — Timeline Engine
 * Multi-track non-destructive editing engine with split, trim, ripple delete, snapping, and undo/redo
 */
const _tlScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_tlScope.MDY_TIMELINE_ENGINE = (function () {
  const tc = _tlScope.MDY_TIMECODE || (typeof require !== 'undefined' ? require('../utils/timecode') : null);

  let project = null;
  let selectedClipId = null;

  // History stack
  const history = [];
  let historyIndex = -1;
  const MAX_HISTORY = 50;

  const listeners = {
    change: new Set(),
    select: new Set(),
  };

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
      name,
      aspectRatio,
      width,
      height,
      fps: 30,
      duration: 10,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      mediaLibrary: [], // { id, name, type, duration, width, height, size, url, blob }
      tracks: [
        { id: 'track_v2', name: 'Overlay V2', type: 'video', visible: true, locked: false, muted: false, clips: [] },
        { id: 'track_v1', name: 'Main Video V1', type: 'video', visible: true, locked: false, muted: false, clips: [] },
        { id: 'track_t1', name: 'Text & Titles T1', type: 'text', visible: true, locked: false, muted: false, clips: [] },
        { id: 'track_a1', name: 'Audio A1', type: 'audio', visible: true, locked: false, muted: false, clips: [] },
        { id: 'track_a2', name: 'Music A2', type: 'audio', visible: true, locked: false, muted: false, clips: [] },
      ],
    };
  }

  function setProject(p) {
    project = p;
    selectedClipId = null;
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
      project = JSON.parse(JSON.stringify(history[historyIndex]));
      recalculateDuration();
      notifyChange();
      return true;
    }
    return false;
  }

  function redo() {
    if (historyIndex < history.length - 1) {
      historyIndex++;
      project = JSON.parse(JSON.stringify(history[historyIndex]));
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

  function selectClip(clipId) {
    selectedClipId = clipId;
    const clip = getSelectedClip();
    listeners.select.forEach((cb) => {
      try { cb(clip); } catch (_) {}
    });
  }

  function addClipToTrack(trackId, clipData) {
    if (!project) return null;
    const track = project.tracks.find(t => t.id === trackId);
    if (!track || track.locked) return null;

    const clip = {
      id: clipData.id || tc.generateId('clip'),
      mediaId: clipData.mediaId,
      name: clipData.name || 'New Clip',
      type: clipData.type || track.type,
      start: Number(clipData.start !== undefined ? clipData.start : (clipData.startTime !== undefined ? clipData.startTime : 0)),
      duration: Math.max(0.1, Number(clipData.duration || 3)),
      inPoint: Number(clipData.inPoint || 0),
      outPoint: Number(clipData.outPoint || (clipData.inPoint || 0) + (clipData.duration || 3)),
      speed: Number(clipData.speed || 1.0),
      volume: Number(clipData.volume !== undefined ? clipData.volume : 1.0),
      fadeIn: Number(clipData.fadeIn || 0),
      fadeOut: Number(clipData.fadeOut || 0),
      transform: {
        positionX: 0,
        positionY: 0,
        scale: 1.0,
        rotation: 0,
        opacity: 1.0,
        flipH: false,
        flipV: false,
        ...(clipData.transform || {}),
      },
      color: {
        exposure: 0,
        brightness: 0,
        contrast: 0,
        saturation: 0,
        temperature: 0,
        tint: 0,
        vignette: 0,
        ...(clipData.color || {}),
      },
      filterPreset: clipData.filterPreset || 'none',
      text: clipData.text || '',
      textStyle: {
        fontFamily: 'Inter, sans-serif',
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
        positionX: [],
        positionY: [],
        scale: [],
        rotation: [],
        opacity: [],
        volume: [],
        ...(clipData.keyframes || {}),
      },
    };

    track.clips.push(clip);
    track.clips.sort((a, b) => a.start - b.start);
    recalculateDuration();
    pushHistory();
    selectClip(clip.id);
    notifyChange();
    return clip;
  }

  function splitClipAtTime(clipId, splitTime) {
    const res = findClipAndTrack(clipId);
    if (!res) return false;
    const { clip, track } = res;
    if (track.locked) return false;

    if (splitTime <= clip.start + 0.05 || splitTime >= clip.start + clip.duration - 0.05) {
      return false; // Cannot split too close to edges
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

    recalculateDuration();
    pushHistory();
    selectClip(part2.id);
    notifyChange();
    return part2;
  }

  function removeClip(clipId) {
    const res = findClipAndTrack(clipId);
    if (!res) return false;
    const { clip, track } = res;
    if (track.locked) return false;

    track.clips = track.clips.filter(c => c.id !== clipId);
    if (selectedClipId === clipId) {
      selectedClipId = null;
      selectClip(null);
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

    // Shift all subsequent clips on this track to the left
    track.clips.forEach((c) => {
      if (c.start >= deletedStart) {
        c.start = Math.max(0, c.start - shiftAmount);
      }
    });

    if (selectedClipId === clipId) {
      selectedClipId = null;
      selectClip(null);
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

    track.clips.push(copy);
    track.clips.sort((a, b) => a.start - b.start);

    recalculateDuration();
    pushHistory();
    selectClip(copy.id);
    notifyChange();
    return copy;
  }

  function calculateSnapping(targetTime, activeClipId = null, threshold = 0.15) {
    if (!project) return targetTime;
    let closestTime = targetTime;
    let minDiff = threshold;

    // Snap to 0
    if (Math.abs(targetTime - 0) < minDiff) {
      closestTime = 0;
      minDiff = Math.abs(targetTime - 0);
    }

    // Snap to playhead
    const pb = _tlScope.MDY_PLAYBACK_ENGINE;
    const playheadTime = (pb && typeof pb.getCurrentTime === 'function') ? pb.getCurrentTime() : 0;
    if (Math.abs(targetTime - playheadTime) < minDiff) {
      closestTime = playheadTime;
      minDiff = Math.abs(targetTime - playheadTime);
    }

    // Snap to other clip boundaries
    project.tracks.forEach((track) => {
      track.clips.forEach((clip) => {
        if (clip.id === activeClipId) return;

        // Clip start
        const diffStart = Math.abs(targetTime - clip.start);
        if (diffStart < minDiff) {
          closestTime = clip.start;
          minDiff = diffStart;
        }

        // Clip end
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
    setProject,
    getProject,
    recalculateDuration,
    findClipAndTrack,
    getSelectedClip,
    selectClip,
    addClipToTrack,
    splitClipAtTime,
    removeClip,
    rippleDeleteClip,
    trimClip,
    duplicateClip,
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
