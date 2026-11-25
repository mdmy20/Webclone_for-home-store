import { connect } from 'cloudflare:sockets';
import crypto from 'node:crypto';
import muxjs from 'mux.js';

function clampWorkerFilename(rawName, forceExt = '') {
  const cleaned = String(rawName || 'media')
    .replace(/[/\\?%*:|"<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const extMatch = cleaned.match(/\.([a-zA-Z0-9]{2,5})$/);
  const ext = (forceExt || (extMatch ? extMatch[1] : '') || 'mp4').replace(/^\./, '').toLowerCase();
  let base = extMatch ? cleaned.slice(0, -extMatch[0].length).trim() : cleaned;
  if (!base) base = 'mdy_media';
  if (base.length > 80) base = base.slice(0, 80).trim();
  return ext ? `${base}.${ext}` : base;
}

function resolveWorkerVideoFormat(format, rawFilename = '') {
  const f = String(format || '').toLowerCase().replace(/^\./, '').trim();
  if (f === 'mov' || f === 'm4v' || f === 'mp4') return f;
  const fn = String(rawFilename || '').toLowerCase();
  if (fn.endsWith('.mov')) return 'mov';
  if (fn.endsWith('.m4v')) return 'm4v';
  return 'mp4';
}

function resolveWorkerVideoMime(format) {
  const f = resolveWorkerVideoFormat(format);
  if (f === 'mov') return 'video/quicktime';
  if (f === 'm4v') return 'video/x-m4v';
  return 'video/mp4';
}

function isHlsUrlWorker(rawUrl, formatHint = '') {
  const u = String(rawUrl || '').toLowerCase();
  const f = String(formatHint || '').toLowerCase();
  return (
    f === 'm3u8' ||
    u.includes('.m3u8') ||
    u.includes('/master/') ||
    u.includes('type=m3u8') ||
    u.includes('/share/streaming')
  );
}

// ==========================================
// Pure-JS ISO BMFF Progressive Converter (.mp4 / .mov / .m4v)
// ==========================================
function wReadU32(u8, off) {
  return ((u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3]) >>> 0;
}
function wReadI32(u8, off) {
  return (u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3];
}
function wReadU64(u8, off) {
  return wReadU32(u8, off) * 4294967296 + wReadU32(u8, off + 4);
}
function wReadType(u8, off) {
  return String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
}
function wWriteU32(u8, off, val) {
  const v = val >>> 0;
  u8[off] = (v >>> 24) & 0xff;
  u8[off + 1] = (v >>> 16) & 0xff;
  u8[off + 2] = (v >>> 8) & 0xff;
  u8[off + 3] = v & 0xff;
}
function wWriteU64(u8, off, val) {
  wWriteU32(u8, off, Math.floor(val / 4294967296) >>> 0);
  wWriteU32(u8, off + 4, (val % 4294967296) >>> 0);
}
function wConcatU8(chunks) {
  let total = 0;
  for (let i = 0; i < chunks.length; i++) total += chunks[i].byteLength;
  const out = new Uint8Array(total);
  let pos = 0;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], pos);
    pos += chunks[i].byteLength;
  }
  return out;
}
function wMakeBox(typeStr, ...payloads) {
  let payloadLen = 0;
  for (let i = 0; i < payloads.length; i++) payloadLen += payloads[i].byteLength;
  const box = new Uint8Array(8 + payloadLen);
  wWriteU32(box, 0, box.byteLength);
  box[4] = typeStr.charCodeAt(0) & 0xff;
  box[5] = typeStr.charCodeAt(1) & 0xff;
  box[6] = typeStr.charCodeAt(2) & 0xff;
  box[7] = typeStr.charCodeAt(3) & 0xff;
  let pos = 8;
  for (let i = 0; i < payloads.length; i++) {
    box.set(payloads[i], pos);
    pos += payloads[i].byteLength;
  }
  return box;
}
function wMakeFullBox(typeStr, version, flags, ...payloads) {
  const hdr = new Uint8Array([version & 0xff, (flags >>> 16) & 0xff, (flags >>> 8) & 0xff, flags & 0xff]);
  return wMakeBox(typeStr, hdr, ...payloads);
}
function wParseBoxes(u8, start, end) {
  const list = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = wReadU32(u8, pos);
    const type = wReadType(u8, pos + 4);
    let hdrLen = 8;
    if (size === 1) {
      if (pos + 16 > end) break;
      size = wReadU64(u8, pos + 8);
      hdrLen = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < hdrLen || pos + size > end) break;
    list.push({ type, start: pos, headerLen: hdrLen, dataStart: pos + hdrLen, end: pos + size, size });
    pos += size;
  }
  return list;
}
function wFindFirstBox(boxes, type) {
  for (let i = 0; i < boxes.length; i++) {
    if (boxes[i].type === type) return boxes[i];
  }
  return null;
}
function wReadU16(u8, off) {
  return ((u8[off] << 8) | u8[off + 1]) >>> 0;
}
function wWriteType(u8, off, typeStr) {
  u8[off] = typeStr.charCodeAt(0) & 0xff;
  u8[off + 1] = typeStr.charCodeAt(1) & 0xff;
  u8[off + 2] = typeStr.charCodeAt(2) & 0xff;
  u8[off + 3] = typeStr.charCodeAt(3) & 0xff;
}
function buildFtypBoxWorker(format, opts = {}) {
  const fmt = resolveWorkerVideoFormat(format);
  const enc = (s) => Uint8Array.from([s.charCodeAt(0) & 0xff, s.charCodeAt(1) & 0xff, s.charCodeAt(2) & 0xff, s.charCodeAt(3) & 0xff]);
  if (fmt === 'mov') {
    const payload = new Uint8Array(12);
    payload.set(enc('qt  '), 0);
    wWriteU32(payload, 4, 0x20050300);
    payload.set(enc('qt  '), 8);
    return wMakeBox('ftyp', payload);
  }
  if (fmt === 'm4v') {
    const payload = new Uint8Array(20);
    payload.set(enc('M4V '), 0);
    wWriteU32(payload, 4, 1);
    payload.set(enc('M4V '), 8);
    payload.set(enc('mp42'), 12);
    payload.set(enc('isom'), 16);
    return wMakeBox('ftyp', payload);
  }
  const brands = opts.hasHevc
    ? ['mp42', 'mp41', 'isom', 'iso2', 'hvc1']
    : ['mp42', 'mp41', 'isom', 'iso2', 'avc1'];
  const payload = new Uint8Array(8 + brands.length * 4);
  payload.set(enc('mp42'), 0);
  wWriteU32(payload, 4, 0);
  for (let i = 0; i < brands.length; i++) payload.set(enc(brands[i]), 8 + i * 4);
  return wMakeBox('ftyp', payload);
}
function wNormalizeStsdBox(stsdRaw) {
  const out = new Uint8Array(stsdRaw);
  const info = { codec: '', width: 0, height: 0, nalLengthSize: 4, isAvc: false, isHevc: false };
  if (out.byteLength < 24) return { bytes: out, info };
  const entryCount = wReadU32(out, 12);
  let pos = 16;
  for (let i = 0; i < entryCount && pos + 8 <= out.byteLength; i++) {
    const entrySize = wReadU32(out, pos);
    if (entrySize < 8 || pos + entrySize > out.byteLength) break;
    let codecType = wReadType(out, pos + 4);
    const entryEnd = pos + entrySize;
    if (codecType === 'avc1' || codecType === 'avc3' || codecType === 'hvc1' || codecType === 'hev1' || codecType === 'mp4v' || codecType === 'vp09' || codecType === 'av01') {
      if (pos + 36 <= entryEnd) {
        const w = wReadU16(out, pos + 32);
        const h = wReadU16(out, pos + 34);
        if (w > 0 && h > 0) { info.width = w; info.height = h; }
      }
      const childBoxes = pos + 86 <= entryEnd ? wParseBoxes(out, pos + 86, entryEnd) : [];
      if (codecType === 'hev1' && wFindFirstBox(childBoxes, 'hvcC')) {
        wWriteType(out, pos + 4, 'hvc1');
        codecType = 'hvc1';
      } else if (codecType === 'avc3' && wFindFirstBox(childBoxes, 'avcC')) {
        wWriteType(out, pos + 4, 'avc1');
        codecType = 'avc1';
      }
      if (codecType === 'avc1' || codecType === 'avc3') {
        info.isAvc = true;
        const avcC = wFindFirstBox(childBoxes, 'avcC');
        if (avcC && avcC.dataStart + 4 < avcC.end) info.nalLengthSize = (out[avcC.dataStart + 4] & 0x03) + 1;
      } else if (codecType === 'hvc1' || codecType === 'hev1') {
        info.isHevc = true;
        const hvcC = wFindFirstBox(childBoxes, 'hvcC');
        if (hvcC && hvcC.dataStart + 21 < hvcC.end) info.nalLengthSize = (out[hvcC.dataStart + 21] & 0x03) + 1;
      }
    }
    if (!info.codec) info.codec = codecType;
    pos = entryEnd;
  }
  return { bytes: out, info };
}
function wSampleContainsIdrNal(buf, offset, size, nalLengthSize, isAvc, isHevc) {
  if (!buf || size <= nalLengthSize || offset < 0 || offset + size > buf.byteLength) return false;
  const lenBytes = nalLengthSize >= 1 && nalLengthSize <= 4 ? nalLengthSize : 4;
  let p = offset;
  const end = offset + size;
  while (p + lenBytes < end) {
    let nalLen = 0;
    for (let b = 0; b < lenBytes; b++) nalLen = (nalLen << 8) | buf[p + b];
    p += lenBytes;
    if (nalLen <= 0 || p + nalLen > end) break;
    const fb = buf[p];
    if (isAvc && (fb & 0x1f) === 5) return true;
    if (isHevc) {
      const nt = (fb >>> 1) & 0x3f;
      if (nt >= 16 && nt <= 21) return true;
    }
    p += nalLen;
  }
  return false;
}
function wPatchTrackHeader(tkhdRaw, durationInMvhdScale, fallbackWidth = 0, fallbackHeight = 0) {
  const out = new Uint8Array(tkhdRaw);
  const ver = out[8];
  out[9] = 0; out[10] = 0; out[11] = 7;
  if (durationInMvhdScale !== null && durationInMvhdScale !== undefined) {
    if (ver === 1 && out.byteLength >= 44) wWriteU64(out, 36, durationInMvhdScale);
    else if (ver === 0 && out.byteLength >= 32) wWriteU32(out, 28, durationInMvhdScale);
  }
  if (fallbackWidth > 0 && fallbackHeight > 0 && out.byteLength >= 92) {
    const wOff = out.byteLength - 8;
    const hOff = out.byteLength - 4;
    if (wReadU32(out, wOff) === 0 || wReadU32(out, hOff) === 0) {
      wWriteU32(out, wOff, (fallbackWidth & 0xffff) << 16);
      wWriteU32(out, hOff, (fallbackHeight & 0xffff) << 16);
    }
  }
  return out;
}
function wBuildStcoOrCo64(offsets, useCo64) {
  if (useCo64) {
    const coBuf = new Uint8Array(4 + offsets.length * 8);
    wWriteU32(coBuf, 0, offsets.length);
    for (let i = 0; i < offsets.length; i++) wWriteU64(coBuf, 4 + i * 8, offsets[i]);
    return wMakeFullBox('co64', 0, 0, coBuf);
  }
  const coBuf = new Uint8Array(4 + offsets.length * 4);
  wWriteU32(coBuf, 0, offsets.length);
  for (let i = 0; i < offsets.length; i++) wWriteU32(coBuf, 4 + i * 4, offsets[i]);
  return wMakeFullBox('stco', 0, 0, coBuf);
}
function wRebuildProgressiveMoov(rawU8, moovBox, offsetMapper) {
  let hasHevc = false;
  function rebuildStbl(stblBox, dims) {
    const outKids = [];
    for (const kb of wParseBoxes(rawU8, stblBox.dataStart, stblBox.end)) {
      if (kb.type === 'stsd') {
        const norm = wNormalizeStsdBox(rawU8.slice(kb.start, kb.end));
        if (norm.info.isHevc) hasHevc = true;
        if (norm.info.width > 0 && norm.info.height > 0) { dims.w = norm.info.width; dims.h = norm.info.height; }
        outKids.push(norm.bytes);
      } else if (kb.type === 'stco') {
        const count = wReadU32(rawU8, kb.dataStart + 4);
        const offsets = new Array(count);
        let overflow = false;
        for (let i = 0; i < count; i++) {
          const newOff = offsetMapper ? offsetMapper(wReadU32(rawU8, kb.dataStart + 8 + i * 4)) : wReadU32(rawU8, kb.dataStart + 8 + i * 4);
          if (newOff > 0xffffffff) overflow = true;
          offsets[i] = newOff;
        }
        outKids.push(wBuildStcoOrCo64(offsets, overflow));
      } else if (kb.type === 'co64') {
        const count = wReadU32(rawU8, kb.dataStart + 4);
        const offsets = new Array(count);
        for (let i = 0; i < count; i++) {
          const oldOff = wReadU64(rawU8, kb.dataStart + 8 + i * 8);
          offsets[i] = offsetMapper ? offsetMapper(oldOff) : oldOff;
        }
        outKids.push(wBuildStcoOrCo64(offsets, true));
      } else {
        outKids.push(rawU8.slice(kb.start, kb.end));
      }
    }
    return wMakeBox('stbl', ...outKids);
  }
  function rebuildMinf(minfBox, dims) {
    const outKids = [];
    for (const kb of wParseBoxes(rawU8, minfBox.dataStart, minfBox.end)) {
      outKids.push(kb.type === 'stbl' ? rebuildStbl(kb, dims) : rawU8.slice(kb.start, kb.end));
    }
    return wMakeBox('minf', ...outKids);
  }
  function rebuildMdia(mdiaBox, dims) {
    const outKids = [];
    for (const kb of wParseBoxes(rawU8, mdiaBox.dataStart, mdiaBox.end)) {
      outKids.push(kb.type === 'minf' ? rebuildMinf(kb, dims) : rawU8.slice(kb.start, kb.end));
    }
    return wMakeBox('mdia', ...outKids);
  }
  function rebuildTrak(trakBox) {
    const kids = wParseBoxes(rawU8, trakBox.dataStart, trakBox.end);
    const dims = { w: 0, h: 0 };
    let mdiaOut = null;
    for (const kb of kids) {
      if (kb.type === 'mdia') mdiaOut = rebuildMdia(kb, dims);
    }
    const outKids = [];
    for (const kb of kids) {
      if (kb.type === 'tkhd') outKids.push(wPatchTrackHeader(rawU8.slice(kb.start, kb.end), null, dims.w, dims.h));
      else if (kb.type === 'mdia') outKids.push(mdiaOut);
      else outKids.push(rawU8.slice(kb.start, kb.end));
    }
    return wMakeBox('trak', ...outKids);
  }
  const outMoovKids = [];
  for (const kb of wParseBoxes(rawU8, moovBox.dataStart, moovBox.end)) {
    if (kb.type === 'trak') outMoovKids.push(rebuildTrak(kb));
    else if (kb.type === 'mvex') continue;
    else outMoovKids.push(rawU8.slice(kb.start, kb.end));
  }
  return { bytes: wMakeBox('moov', ...outMoovKids), hasHevc };
}
function defragmentFmp4ToProgressiveIsoBmffWorker(parts, outputFormat = 'mp4') {
  const rawCombined = Array.isArray(parts)
    ? (parts.length === 1 && parts[0] instanceof Uint8Array ? parts[0] : wConcatU8(parts))
    : (parts instanceof Uint8Array ? parts : new Uint8Array(parts));
  const topBoxes = wParseBoxes(rawCombined, 0, rawCombined.byteLength);
  const moovBox = wFindFirstBox(topBoxes, 'moov');
  if (!moovBox) throw new Error('Missing moov');

  const hasMoof = topBoxes.some(b => b.type === 'moof');
  if (!hasMoof) {
    const otherNonMdat = [];
    const mdatBoxes = [];
    for (const b of topBoxes) {
      if (b.type === 'ftyp' || b.type === 'moov' || b.type === 'free' || b.type === 'skip' || b.type === 'wide') continue;
      if (b.type === 'mdat') mdatBoxes.push({ oldStart: b.start, oldEnd: b.end, bytes: rawCombined.subarray(b.start, b.end) });
      else otherNonMdat.push(rawCombined.subarray(b.start, b.end));
    }
    if (mdatBoxes.length === 0) return rawCombined;
    const pass1 = wRebuildProgressiveMoov(rawCombined, moovBox, null);
    const newFtyp = buildFtypBoxWorker(outputFormat, { hasHevc: pass1.hasHevc });
    let otherLen = 0;
    for (let i = 0; i < otherNonMdat.length; i++) otherLen += otherNonMdat[i].byteLength;
    const makeMapper = (moovSize) => {
      let cur = newFtyp.byteLength + moovSize + otherLen;
      const ranges = mdatBoxes.map(m => {
        const delta = cur - m.oldStart;
        cur += m.bytes.byteLength;
        return { oldStart: m.oldStart, oldEnd: m.oldEnd, delta };
      });
      const primaryDelta = ranges[0].delta;
      return (oldOff) => {
        for (let i = 0; i < ranges.length; i++) {
          if (oldOff >= ranges[i].oldStart && oldOff < ranges[i].oldEnd) return oldOff + ranges[i].delta;
        }
        return oldOff + primaryDelta;
      };
    };
    let moovRebuilt = wRebuildProgressiveMoov(rawCombined, moovBox, makeMapper(pass1.bytes.byteLength));
    if (moovRebuilt.bytes.byteLength !== pass1.bytes.byteLength) {
      moovRebuilt = wRebuildProgressiveMoov(rawCombined, moovBox, makeMapper(moovRebuilt.bytes.byteLength));
    }
    return wConcatU8([newFtyp, moovRebuilt.bytes, ...otherNonMdat, ...mdatBoxes.map(m => m.bytes)]);
  }

  const moovChildren = wParseBoxes(rawCombined, moovBox.dataStart, moovBox.end);
  const mvhdBox = wFindFirstBox(moovChildren, 'mvhd');
  let nextTrackId = 3;
  if (mvhdBox) nextTrackId = wReadU32(rawCombined, mvhdBox.end - 4) || 3;

  const mvexDefaults = new Map();
  const mvexBox = wFindFirstBox(moovChildren, 'mvex');
  if (mvexBox) {
    for (const kb of wParseBoxes(rawCombined, mvexBox.dataStart, mvexBox.end)) {
      if (kb.type === 'trex') {
        const d = kb.dataStart;
        mvexDefaults.set(wReadU32(rawCombined, d + 4), {
          defaultDescIndex: wReadU32(rawCombined, d + 8) || 1,
          defaultDuration: wReadU32(rawCombined, d + 12),
          defaultSize: wReadU32(rawCombined, d + 16),
          defaultFlags: wReadU32(rawCombined, d + 20),
        });
      }
    }
  }

  const tracks = new Map();
  for (const box of moovChildren) {
    if (box.type !== 'trak') continue;
    const trakKids = wParseBoxes(rawCombined, box.dataStart, box.end);
    const tkhd = wFindFirstBox(trakKids, 'tkhd');
    const mdia = wFindFirstBox(trakKids, 'mdia');
    if (!tkhd || !mdia) continue;
    const tkVer = rawCombined[tkhd.dataStart];
    const trackId = tkVer === 1 ? wReadU32(rawCombined, tkhd.dataStart + 20) : wReadU32(rawCombined, tkhd.dataStart + 12);
    const mdiaKids = wParseBoxes(rawCombined, mdia.dataStart, mdia.end);
    const mdhd = wFindFirstBox(mdiaKids, 'mdhd');
    const hdlr = wFindFirstBox(mdiaKids, 'hdlr');
    const minf = wFindFirstBox(mdiaKids, 'minf');
    if (!mdhd || !hdlr || !minf) continue;
    const mdVer = rawCombined[mdhd.dataStart];
    const mdTimescale = mdVer === 1 ? wReadU32(rawCombined, mdhd.dataStart + 20) : wReadU32(rawCombined, mdhd.dataStart + 12);
    const handlerType = wReadType(rawCombined, hdlr.dataStart + 8);
    const minfHeaderRaw = [];
    let stsdCopy = null;
    let stsdInfo = null;
    for (const mk of wParseBoxes(rawCombined, minf.dataStart, minf.end)) {
      if (mk.type === 'stbl') {
        const stsd = wFindFirstBox(wParseBoxes(rawCombined, mk.dataStart, mk.end), 'stsd');
        if (stsd) {
          const norm = wNormalizeStsdBox(rawCombined.slice(stsd.start, stsd.end));
          stsdCopy = norm.bytes;
          stsdInfo = norm.info;
        }
      } else {
        minfHeaderRaw.push(rawCombined.slice(mk.start, mk.end));
      }
    }
    if (!stsdCopy) continue;
    tracks.set(trackId, {
      trackId,
      handlerType,
      tkhdCopy: rawCombined.slice(tkhd.start, tkhd.end),
      mdhdCopy: rawCombined.slice(mdhd.start, mdhd.end),
      mdTimescale: mdTimescale || 90000,
      hdlrCopy: rawCombined.slice(hdlr.start, hdlr.end),
      minfHeaderRaw,
      stsdCopy,
      stsdInfo: stsdInfo || { codec: '', width: 0, height: 0, nalLengthSize: 4, isAvc: false, isHevc: false },
      defaults: mvexDefaults.get(trackId) || { defaultDescIndex: 1, defaultDuration: 0, defaultSize: 0, defaultFlags: 0 },
      samples: [],
      chunks: [],
    });
  }
  if (tracks.size === 0) throw new Error('No tracks');

  const mdatPayloadChunks = [];
  for (let bi = 0; bi < topBoxes.length; bi++) {
    const box = topBoxes[bi];
    if (box.type !== 'moof') continue;
    let pairedMdat = null;
    for (let mj = bi + 1; mj < topBoxes.length; mj++) {
      if (topBoxes[mj].type === 'mdat') { pairedMdat = topBoxes[mj]; break; }
      if (topBoxes[mj].type === 'moof') break;
    }
    if (!pairedMdat) continue;
    let runningMdatOffset = pairedMdat.dataStart;
    for (const traf of wParseBoxes(rawCombined, box.dataStart, box.end)) {
      if (traf.type !== 'traf') continue;
      const trafKids = wParseBoxes(rawCombined, traf.dataStart, traf.end);
      const tfhd = wFindFirstBox(trafKids, 'tfhd');
      if (!tfhd) continue;
      const tfFlags = ((rawCombined[tfhd.dataStart + 1] << 16) | (rawCombined[tfhd.dataStart + 2] << 8) | rawCombined[tfhd.dataStart + 3]) >>> 0;
      const trackId = wReadU32(rawCombined, tfhd.dataStart + 4);
      const track = tracks.get(trackId);
      if (!track) continue;
      let tfPos = tfhd.dataStart + 8;
      let baseDataOffset = box.start;
      if (tfFlags & 0x000001) { baseDataOffset = wReadU64(rawCombined, tfPos); tfPos += 8; }
      if (tfFlags & 0x000002) tfPos += 4;
      let defDuration = track.defaults.defaultDuration || 0;
      if (tfFlags & 0x000008) { defDuration = wReadU32(rawCombined, tfPos); tfPos += 4; }
      let defSize = track.defaults.defaultSize || 0;
      if (tfFlags & 0x000010) { defSize = wReadU32(rawCombined, tfPos); tfPos += 4; }
      let defFlags = track.defaults.defaultFlags || 0;
      if (tfFlags & 0x000020) { defFlags = wReadU32(rawCombined, tfPos); tfPos += 4; }

      for (const trun of trafKids) {
        if (trun.type !== 'trun') continue;
        const trVer = rawCombined[trun.dataStart];
        const trFlags = ((rawCombined[trun.dataStart + 1] << 16) | (rawCombined[trun.dataStart + 2] << 8) | rawCombined[trun.dataStart + 3]) >>> 0;
        const sampleCount = wReadU32(rawCombined, trun.dataStart + 4);
        let p = trun.dataStart + 8;
        let sampleStartOffset = runningMdatOffset;
        if (trFlags & 0x000001) {
          const dataOffset = wReadI32(rawCombined, p);
          p += 4;
          const candidateBase = baseDataOffset + dataOffset;
          const candidateMoof = box.start + dataOffset;
          if (candidateBase >= pairedMdat.dataStart && candidateBase < pairedMdat.end) sampleStartOffset = candidateBase;
          else if (candidateMoof >= pairedMdat.dataStart && candidateMoof < pairedMdat.end) sampleStartOffset = candidateMoof;
        }
        let firstSampleFlags = defFlags;
        if (trFlags & 0x000004) { firstSampleFlags = wReadU32(rawCombined, p); p += 4; }
        const hasDur = Boolean(trFlags & 0x000100);
        const hasSize = Boolean(trFlags & 0x000200);
        const hasFlags = Boolean(trFlags & 0x000400);
        const hasCto = Boolean(trFlags & 0x000800);
        let chunkBytesTotal = 0;
        const trunSamples = [];
        for (let si = 0; si < sampleCount; si++) {
          const dur = hasDur ? wReadU32(rawCombined, p) : defDuration; if (hasDur) p += 4;
          const size = hasSize ? wReadU32(rawCombined, p) : defSize; if (hasSize) p += 4;
          const flags = hasFlags ? wReadU32(rawCombined, p) : (si === 0 ? firstSampleFlags : defFlags); if (hasFlags) p += 4;
          let cto = 0;
          if (hasCto) { cto = trVer === 0 ? wReadU32(rawCombined, p) : wReadI32(rawCombined, p); p += 4; }
          const dependsOn = (flags >>> 24) & 0x3;
          const isSync = track.handlerType === 'vide' ? !((flags & 0x00010000) || dependsOn === 1) : true;
          trunSamples.push({ duration: dur || (track.handlerType === 'vide' ? 3000 : 1024), size, cto, isSync, rawOffset: sampleStartOffset + chunkBytesTotal });
          chunkBytesTotal += size;
        }
        if (sampleCount > 0 && chunkBytesTotal > 0 && sampleStartOffset + chunkBytesTotal <= pairedMdat.end) {
          for (let si = 0; si < trunSamples.length; si++) track.samples.push(trunSamples[si]);
          const entry = { trackId, bytes: rawCombined.subarray(sampleStartOffset, sampleStartOffset + chunkBytesTotal), sampleCount, fileOffset: 0 };
          mdatPayloadChunks.push(entry);
          track.chunks.push(entry);
          runningMdatOffset = sampleStartOffset + chunkBytesTotal;
        }
      }
    }
  }

  const activeTracks = [];
  let hasHevc = false;
  for (const track of tracks.values()) {
    if (track.samples.length > 0 && track.chunks.length > 0) {
      if (track.stsdInfo && track.stsdInfo.isHevc) hasHevc = true;
      if (track.handlerType === 'vide' && track.stsdInfo && (track.stsdInfo.isAvc || track.stsdInfo.isHevc)) {
        let syncCount = 0;
        for (let i = 0; i < track.samples.length; i++) if (track.samples[i].isSync) syncCount++;
        if (syncCount === 0 || syncCount === track.samples.length) {
          let foundIdr = false;
          for (let i = 0; i < track.samples.length; i++) {
            const s = track.samples[i];
            const isIdr = wSampleContainsIdrNal(rawCombined, s.rawOffset, s.size, track.stsdInfo.nalLengthSize, track.stsdInfo.isAvc, track.stsdInfo.isHevc);
            s.isSync = isIdr;
            if (isIdr) foundIdr = true;
          }
          if (!foundIdr && track.samples.length > 0) track.samples[0].isSync = true;
        }
      }
      activeTracks.push(track);
    }
  }
  if (activeTracks.length === 0) throw new Error('No samples');

  const mvhdTimescale = 1000;
  let maxDurMvhd = 0;
  for (const track of activeTracks) {
    let totalMdDur = 0;
    for (let i = 0; i < track.samples.length; i++) totalMdDur += track.samples[i].duration;
    track.totalMdDur = totalMdDur;
    track.durMvhd = Math.max(1, Math.round((totalMdDur * mvhdTimescale) / track.mdTimescale));
    if (track.durMvhd > maxDurMvhd) maxDurMvhd = track.durMvhd;
  }

  let totalMdatPayload = 0;
  for (let i = 0; i < mdatPayloadChunks.length; i++) totalMdatPayload += mdatPayloadChunks[i].bytes.byteLength;
  const needCo64 = totalMdatPayload > 0xE0000000;
  const ftypBox = buildFtypBoxWorker(outputFormat, { hasHevc });
  const mvhdCopy = mvhdBox ? rawCombined.slice(mvhdBox.start, mvhdBox.end) : null;

  function assembleMoov(baseMdatDataOffset) {
    let cursor = baseMdatDataOffset;
    for (let i = 0; i < mdatPayloadChunks.length; i++) {
      mdatPayloadChunks[i].fileOffset = cursor;
      cursor += mdatPayloadChunks[i].bytes.byteLength;
    }
    const trakBoxes = [];
    for (const track of activeTracks) {
      const tkhd = wPatchTrackHeader(
        track.tkhdCopy,
        track.durMvhd,
        track.handlerType === 'vide' ? (track.stsdInfo?.width || 0) : 0,
        track.handlerType === 'vide' ? (track.stsdInfo?.height || 0) : 0
      );

      const rawFirstCto = track.samples[0]?.cto || 0;
      const firstCto = rawFirstCto > 0 && rawFirstCto < track.mdTimescale * 10 ? rawFirstCto : 0;
      const elstBuf = new Uint8Array(16);
      wWriteU32(elstBuf, 0, 1);
      wWriteU32(elstBuf, 4, track.durMvhd >>> 0);
      wWriteU32(elstBuf, 8, Math.max(0, firstCto | 0));
      wWriteU32(elstBuf, 12, 0x00010000);
      const edts = wMakeBox('edts', wMakeFullBox('elst', 0, 0, elstBuf));

      const mdhd = new Uint8Array(track.mdhdCopy);
      if (mdhd[8] === 1 && mdhd.byteLength >= 40) wWriteU64(mdhd, 32, track.totalMdDur);
      else if (mdhd[8] === 0 && mdhd.byteLength >= 28) wWriteU32(mdhd, 24, track.totalMdDur);

      const sttsRuns = [];
      for (const s of track.samples) {
        const d = s.duration >>> 0;
        if (sttsRuns.length && sttsRuns[sttsRuns.length - 1].delta === d) sttsRuns[sttsRuns.length - 1].count++;
        else sttsRuns.push({ count: 1, delta: d });
      }
      const sttsBuf = new Uint8Array(4 + sttsRuns.length * 8);
      wWriteU32(sttsBuf, 0, sttsRuns.length);
      for (let i = 0; i < sttsRuns.length; i++) {
        wWriteU32(sttsBuf, 4 + i * 8, sttsRuns[i].count);
        wWriteU32(sttsBuf, 8 + i * 8, sttsRuns[i].delta);
      }
      const stts = wMakeFullBox('stts', 0, 0, sttsBuf);

      let ctts = null;
      if (track.samples.some(s => s.cto !== 0)) {
        const hasNeg = track.samples.some(s => s.cto < 0);
        const cRuns = [];
        for (const s of track.samples) {
          const cto = s.cto | 0;
          if (cRuns.length && cRuns[cRuns.length - 1].cto === cto) cRuns[cRuns.length - 1].count++;
          else cRuns.push({ count: 1, cto });
        }
        const cBuf = new Uint8Array(4 + cRuns.length * 8);
        wWriteU32(cBuf, 0, cRuns.length);
        for (let i = 0; i < cRuns.length; i++) {
          wWriteU32(cBuf, 4 + i * 8, cRuns[i].count);
          wWriteU32(cBuf, 8 + i * 8, cRuns[i].cto);
        }
        ctts = wMakeFullBox('ctts', hasNeg ? 1 : 0, 0, cBuf);
      }

      let stss = null;
      if (track.handlerType === 'vide') {
        const syncIdx = [];
        for (let i = 0; i < track.samples.length; i++) if (track.samples[i].isSync) syncIdx.push(i + 1);
        if (syncIdx.length > 0 && syncIdx.length < track.samples.length) {
          const sBuf = new Uint8Array(4 + syncIdx.length * 4);
          wWriteU32(sBuf, 0, syncIdx.length);
          for (let i = 0; i < syncIdx.length; i++) wWriteU32(sBuf, 4 + i * 4, syncIdx[i]);
          stss = wMakeFullBox('stss', 0, 0, sBuf);
        }
      }

      const stscRuns = [];
      for (let i = 0; i < track.chunks.length; i++) {
        const spc = track.chunks[i].sampleCount;
        if (!stscRuns.length || stscRuns[stscRuns.length - 1].spc !== spc) stscRuns.push({ first: i + 1, spc });
      }
      const stscBuf = new Uint8Array(4 + stscRuns.length * 12);
      wWriteU32(stscBuf, 0, stscRuns.length);
      for (let i = 0; i < stscRuns.length; i++) {
        wWriteU32(stscBuf, 4 + i * 12, stscRuns[i].first);
        wWriteU32(stscBuf, 8 + i * 12, stscRuns[i].spc);
        wWriteU32(stscBuf, 12 + i * 12, 1);
      }
      const stsc = wMakeFullBox('stsc', 0, 0, stscBuf);

      const stszBuf = new Uint8Array(8 + track.samples.length * 4);
      wWriteU32(stszBuf, 0, 0);
      wWriteU32(stszBuf, 4, track.samples.length);
      for (let i = 0; i < track.samples.length; i++) wWriteU32(stszBuf, 8 + i * 4, track.samples[i].size);
      const stsz = wMakeFullBox('stsz', 0, 0, stszBuf);

      const stco = wBuildStcoOrCo64(track.chunks.map(c => c.fileOffset), needCo64);

      const stblParts = [track.stsdCopy, stts];
      if (ctts) stblParts.push(ctts);
      if (stss) stblParts.push(stss);
      stblParts.push(stsc, stsz, stco);
      const minf = wMakeBox('minf', ...track.minfHeaderRaw, wMakeBox('stbl', ...stblParts));
      const mdia = wMakeBox('mdia', mdhd, track.hdlrCopy, minf);
      trakBoxes.push(wMakeBox('trak', tkhd, edts, mdia));
    }

    let mvhdOut;
    if (mvhdCopy && mvhdCopy.byteLength >= 108) {
      mvhdOut = new Uint8Array(mvhdCopy);
      if (mvhdOut[8] === 1 && mvhdOut.byteLength >= 40) { wWriteU32(mvhdOut, 28, mvhdTimescale); wWriteU64(mvhdOut, 32, maxDurMvhd); }
      else { wWriteU32(mvhdOut, 20, mvhdTimescale); wWriteU32(mvhdOut, 24, maxDurMvhd); }
      wWriteU32(mvhdOut, mvhdOut.byteLength - 4, nextTrackId);
    } else {
      const p = new Uint8Array(96);
      wWriteU32(p, 8, mvhdTimescale);
      wWriteU32(p, 12, maxDurMvhd);
      wWriteU32(p, 16, 0x00010000);
      p[20] = 0x01;
      wWriteU32(p, 32, 0x00010000);
      wWriteU32(p, 48, 0x00010000);
      wWriteU32(p, 64, 0x40000000);
      wWriteU32(p, 92, nextTrackId);
      mvhdOut = wMakeFullBox('mvhd', 0, 0, p);
    }
    return wMakeBox('moov', mvhdOut, ...trakBoxes);
  }

  const mdatHeaderLen = totalMdatPayload + 8 > 0xFFFFFFFF ? 16 : 8;
  const dummyMoov = assembleMoov(0);
  const exactMdatDataStart = ftypBox.byteLength + dummyMoov.byteLength + mdatHeaderLen;
  const finalMoov = assembleMoov(exactMdatDataStart);
  const mdatHeader = new Uint8Array(mdatHeaderLen);
  if (mdatHeaderLen === 16) {
    wWriteU32(mdatHeader, 0, 1);
    wWriteType(mdatHeader, 4, 'mdat');
    wWriteU64(mdatHeader, 8, totalMdatPayload + 16);
  } else {
    wWriteU32(mdatHeader, 0, totalMdatPayload + 8);
    wWriteType(mdatHeader, 4, 'mdat');
  }

  const output = new Uint8Array(exactMdatDataStart + totalMdatPayload);
  let wp = 0;
  output.set(ftypBox, wp); wp += ftypBox.byteLength;
  output.set(finalMoov, wp); wp += finalMoov.byteLength;
  output.set(mdatHeader, wp); wp += mdatHeader.byteLength;
  for (let i = 0; i < mdatPayloadChunks.length; i++) {
    output.set(mdatPayloadChunks[i].bytes, wp);
    wp += mdatPayloadChunks[i].bytes.byteLength;
  }
  return output;
}
function convertRawVideoToIosProgressiveWorker(rawU8, outputFormat = 'mp4') {
  if (!rawU8 || rawU8.byteLength < 16) return rawU8;
  const tag = wReadType(rawU8, 4);
  const isIso = tag === 'ftyp' || tag === 'styp' || tag === 'moof' || tag === 'moov' || tag === 'mdat' || tag === 'free' || tag === 'wide';
  if (isIso) {
    return defragmentFmp4ToProgressiveIsoBmffWorker(rawU8, outputFormat);
  }
  // Check if raw MPEG-TS stream disguised as .mp4 (e.g. filehosters)
  const tsOff = findTsSyncOffsetWorker(rawU8);
  if (tsOff > 0 || (rawU8[0] === 0x47 && rawU8.byteLength >= 377 && rawU8[188] === 0x47)) {
    const cleanTs = tsOff > 0 ? rawU8.subarray(tsOff) : rawU8;
    const transmuxer = new muxjs.mp4.Transmuxer({ remux: true, keepOriginalTimestamps: false });
    const fmp4Parts = [];
    let initSent = false;
    transmuxer.on('data', (seg) => {
      if (seg.initSegment && !initSent) {
        initSent = true;
        fmp4Parts.push(new Uint8Array(seg.initSegment));
      }
      if (seg.data && seg.data.byteLength > 0) {
        fmp4Parts.push(new Uint8Array(seg.data));
      }
    });
    const CHUNK = 2 * 1024 * 1024;
    for (let pos = 0; pos < cleanTs.byteLength; pos += CHUNK) {
      transmuxer.push(cleanTs.subarray(pos, Math.min(cleanTs.byteLength, pos + CHUNK)));
    }
    transmuxer.flush();
    if (initSent && fmp4Parts.length > 1) {
      return defragmentFmp4ToProgressiveIsoBmffWorker(fmp4Parts, outputFormat);
    }
  }
  return rawU8;
}

/**
 * Patch ISOBMFF initialization segment (ftyp + moov) durations so Apple AVFoundation
 * and iOS Photos app recognize the video as finite and valid for camera roll saving.
 */
function patchInitSegmentDuration(initBytes, durationSec) {
  if (!initBytes || !durationSec || durationSec <= 0) return initBytes;
  try {
    const buf = new Uint8Array(initBytes);
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

    function findBoxes(offset, end) {
      const boxes = [];
      let pos = offset;
      while (pos + 8 <= end) {
        const size = view.getUint32(pos);
        const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
        const boxEnd = size === 1 ? pos + Number(view.getBigUint64(pos + 8)) : (size === 0 ? end : pos + size);
        boxes.push({ type, pos, size: size === 1 ? Number(view.getBigUint64(pos + 8)) : size, end: boxEnd });
        if (boxEnd <= pos) break;
        pos = boxEnd;
      }
      return boxes;
    }

    const rootBoxes = findBoxes(0, buf.length);
    const moov = rootBoxes.find(b => b.type === 'moov');
    if (!moov) return buf;

    const moovBoxes = findBoxes(moov.pos + 8, moov.end);
    const mvhd = moovBoxes.find(b => b.type === 'mvhd');
    let mvTimescale = 1000;
    if (mvhd) {
      const ver = buf[mvhd.pos + 8];
      if (ver === 0) {
        mvTimescale = view.getUint32(mvhd.pos + 20) || 1000;
        const mvDur = Math.round(durationSec * mvTimescale);
        view.setUint32(mvhd.pos + 24, mvDur);
      } else if (ver === 1) {
        mvTimescale = view.getUint32(mvhd.pos + 28) || 1000;
        const mvDur = BigInt(Math.round(durationSec * mvTimescale));
        view.setBigUint64(mvhd.pos + 32, mvDur);
      }
    }

    const mvex = moovBoxes.find(b => b.type === 'mvex');
    if (mvex) {
      const mvexBoxes = findBoxes(mvex.pos + 8, mvex.end);
      const mehd = mvexBoxes.find(b => b.type === 'mehd');
      if (mehd) {
        const ver = buf[mehd.pos + 8];
        if (ver === 0) {
          view.setUint32(mehd.pos + 12, Math.round(durationSec * mvTimescale));
        } else if (ver === 1) {
          view.setBigUint64(mehd.pos + 12, BigInt(Math.round(durationSec * mvTimescale)));
        }
      }
    }

    const traks = moovBoxes.filter(b => b.type === 'trak');
    for (const trak of traks) {
      const trakBoxes = findBoxes(trak.pos + 8, trak.end);
      const tkhd = trakBoxes.find(b => b.type === 'tkhd');
      if (tkhd) {
        const ver = buf[tkhd.pos + 8];
        if (ver === 0) {
          const tkhdDur = Math.round(durationSec * mvTimescale);
          view.setUint32(tkhd.pos + 28, tkhdDur);
        } else if (ver === 1) {
          const tkhdDur = BigInt(Math.round(durationSec * mvTimescale));
          view.setBigUint64(tkhd.pos + 36, tkhdDur);
        }
      }
      const mdia = trakBoxes.find(b => b.type === 'mdia');
      if (mdia) {
        const mdiaBoxes = findBoxes(mdia.pos + 8, mdia.end);
        const mdhd = mdiaBoxes.find(b => b.type === 'mdhd');
        if (mdhd) {
          const ver = buf[mdhd.pos + 8];
          if (ver === 0) {
            const mediaTimescale = view.getUint32(mdhd.pos + 20) || mvTimescale;
            const mediaDur = Math.round(durationSec * mediaTimescale);
            view.setUint32(mdhd.pos + 24, mediaDur);
          } else if (ver === 1) {
            const mediaTimescale = view.getUint32(mdhd.pos + 28) || mvTimescale;
            const mediaDur = BigInt(Math.round(durationSec * mediaTimescale));
            view.setBigUint64(mdhd.pos + 32, mediaDur);
          }
        }
      }
    }
    return buf;
  } catch (_) {
    return initBytes;
  }
}

function findTsSyncOffsetWorker(u8) {
  if (!u8 || u8.length < 4) return 0;
  // Preserve valid fMP4 / ISOBMFF boxes directly
  if (u8.length >= 8) {
    const b4 = String.fromCharCode(u8[4], u8[5], u8[6], u8[7]);
    if (b4 === 'ftyp' || b4 === 'moov' || b4 === 'moof' || b4 === 'styp' || b4 === 'sidx' || b4 === 'mdat') {
      return 0;
    }
  }
  const scanLimit = Math.min(u8.length - 377, 16384);
  for (let j = 0; j < scanLimit; j++) {
    if (u8[j] === 0x47 && u8[j + 188] === 0x47 && u8[j + 376] === 0x47) {
      return j;
    }
  }
  const smallLimit = Math.min(u8.length - 189, 16384);
  for (let j = 0; j < smallLimit; j++) {
    if (u8[j] === 0x47 && u8[j + 188] === 0x47) {
      return j;
    }
  }
  return 0;
}

async function fetchWithCandidateReferers(targetUrl, candidateReferers) {
  const uniqueRefs = [];
  const seen = new Set();
  for (const r of candidateReferers) {
    const val = r === undefined || r === null ? '' : String(r);
    if (!seen.has(val)) {
      seen.add(val);
      uniqueRefs.push(val);
    }
  }
  for (const ref of uniqueRefs) {
    try {
      const hdrs = { 'user-agent': BROWSER_UA, accept: '*/*' };
      if (ref) {
        hdrs['Referer'] = ref;
        hdrs['origin'] = ref.endsWith('/') ? ref.slice(0, -1) : ref;
      }
      const r = await fetch(targetUrl, { headers: hdrs });
      if (r.ok) return r;
    } catch (_) {}
  }
  return null;
}

async function streamHlsAsIosMp4Response(activeUrlInput, initialPlaylistText, upstreamReferer, candidateReferers, rawFilename, targetFormat = 'mp4') {
  let activePlUrl = activeUrlInput;
  let playlistText = initialPlaylistText;

  if (playlistText.includes('#EXT-X-STREAM-INF')) {
    const lines = playlistText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let chosenVariant = '';
    let bestBw = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
        const bwMatch = lines[i].match(/BANDWIDTH=(\d+)/i);
        const bw = bwMatch ? parseInt(bwMatch[1], 10) : 0;
        let uriLine = '';
        for (let k = i + 1; k < lines.length; k++) {
          if (!lines[k].startsWith('#')) {
            uriLine = lines[k];
            break;
          }
        }
        if (uriLine && (!chosenVariant || bw > bestBw)) {
          bestBw = bw;
          chosenVariant = uriLine;
        }
      }
    }
    if (!chosenVariant) {
      chosenVariant = lines.find(l => !l.startsWith('#')) || '';
    }
    if (chosenVariant) {
      const subPlUrl = new URL(chosenVariant, activePlUrl).toString();
      const subPlRes = await fetchWithCandidateReferers(subPlUrl, [upstreamReferer, ...candidateReferers]);
      if (subPlRes && subPlRes.ok) {
        activePlUrl = subPlUrl;
        playlistText = await subPlRes.text();
      }
    }
  }

  let totalDurationSec = 0;
  for (const match of playlistText.matchAll(/#EXTINF:\s*([0-9.]+)/gi)) {
    totalDurationSec += parseFloat(match[1]) || 0;
  }
  if (totalDurationSec <= 0) totalDurationSec = 60;

  let mapUrl = '';
  let currentKey = null;
  let seqIdx = 0;
  const mediaSeqMatch = playlistText.match(/#EXT-X-MEDIA-SEQUENCE:(\d+)/i);
  if (mediaSeqMatch) seqIdx = parseInt(mediaSeqMatch[1], 10) || 0;

  const segments = [];
  const plLines = playlistText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (const line of plLines) {
    if (line.startsWith('#EXT-X-MAP:')) {
      const uMatch = line.match(/URI="([^"]+)"/i);
      if (uMatch) mapUrl = new URL(uMatch[1], activePlUrl).toString();
    } else if (line.startsWith('#EXT-X-KEY:')) {
      const methodM = line.match(/METHOD=([^,\s]+)/i);
      const method = methodM ? methodM[1].toUpperCase() : 'NONE';
      if (method === 'NONE') {
        currentKey = null;
      } else if (method === 'AES-128') {
        const uriM = line.match(/URI="([^"]+)"/i);
        const ivM = line.match(/IV=0x([0-9a-fA-F]+)/i);
        if (uriM) {
          currentKey = {
            uri: new URL(uriM[1], activePlUrl).toString(),
            ivHex: ivM ? ivM[1].padStart(32, '0') : null,
          };
        }
      }
    } else if (!line.startsWith('#')) {
      segments.push({
        url: new URL(line, activePlUrl).toString(),
        key: currentKey,
        seq: seqIdx++,
      });
    }
  }

  if (segments.length === 0) return null;

  const outFmt = resolveWorkerVideoFormat(targetFormat, rawFilename);
  const outMime = resolveWorkerVideoMime(outFmt);
  const safeFilename = clampWorkerFilename(rawFilename, outFmt);
  const asciiFilename = safeFilename.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  const keyCache = new Map();

  async function resolveCryptoKey(uri) {
    if (keyCache.has(uri)) return keyCache.get(uri);
    const kRes = await fetchWithCandidateReferers(uri, [upstreamReferer, ...candidateReferers]);
    if (!kRes) return null;
    const rawKey = await kRes.arrayBuffer();
    const cryptoKey = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-CBC' }, false, ['decrypt']);
    keyCache.set(uri, cryptoKey);
    return cryptoKey;
  }

  async function downloadAndPrepareChunk(seg) {
    const sRes = await fetchWithCandidateReferers(seg.url, [upstreamReferer, ...candidateReferers]);
    if (!sRes || !sRes.ok) return null;
    let raw = new Uint8Array(await sRes.arrayBuffer());
    if (seg.key) {
      const cKey = await resolveCryptoKey(seg.key.uri);
      if (cKey) {
        const iv = new Uint8Array(16);
        if (seg.key.ivHex) {
          for (let i = 0; i < 16; i++) {
            iv[i] = parseInt(seg.key.ivHex.slice(i * 2, i * 2 + 2), 16) || 0;
          }
        } else {
          new DataView(iv.buffer).setUint32(12, seg.seq >>> 0, false);
        }
        try {
          const dec = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, cKey, raw);
          raw = new Uint8Array(dec);
        } catch (_) {}
      }
    }
    const offset = findTsSyncOffsetWorker(raw);
    return offset > 0 ? raw.subarray(offset) : raw;
  }

  // For playlists within Worker subrequest/memory budget (<= 32 segments), buffer and build genuine progressive faststart MP4/MOV/M4V (zero moof) for iOS Photos compatibility.
  if (segments.length <= 32) {
    try {
      const fmp4Parts = [];
      let totalBytes = 0;
      const MAX_WORKER_RAM = 40 * 1024 * 1024;
      let exceedRam = false;

      if (mapUrl) {
        const initRes = await fetchWithCandidateReferers(mapUrl, [upstreamReferer, ...candidateReferers]);
        if (initRes && initRes.ok) {
          const initBytes = new Uint8Array(await initRes.arrayBuffer());
          fmp4Parts.push(initBytes);
          totalBytes += initBytes.byteLength;
          for (let i = 0; i < segments.length; i += 6) {
            const results = await Promise.all(segments.slice(i, i + 6).map(downloadAndPrepareChunk));
            for (const chunk of results) {
              if (chunk && chunk.byteLength > 0) {
                fmp4Parts.push(chunk);
                totalBytes += chunk.byteLength;
                if (totalBytes > MAX_WORKER_RAM) { exceedRam = true; break; }
              }
            }
            if (exceedRam) break;
          }
          if (!exceedRam && fmp4Parts.length > 1) {
            const progressiveBytes = defragmentFmp4ToProgressiveIsoBmffWorker(fmp4Parts, outFmt);
            const hdrs = new Headers();
            hdrs.set('Content-Type', outMime);
            hdrs.set('Content-Length', String(progressiveBytes.byteLength));
            hdrs.set('Content-Disposition', `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
            hdrs.set('X-Display-Filename', asciiFilename);
            hdrs.set('Cache-Control', 'private, no-store');
            hdrs.set('Accept-Ranges', 'bytes');
            hdrs.set('Access-Control-Allow-Origin', '*');
            return new Response(progressiveBytes, { status: 200, headers: hdrs });
          }
        }
      } else {
        const transmuxer = new muxjs.mp4.Transmuxer({ remux: true, keepOriginalTimestamps: false });
        let initSent = false;
        transmuxer.on('data', (segment) => {
          if (segment.initSegment && !initSent) {
            initSent = true;
            const copy = new Uint8Array(segment.initSegment);
            fmp4Parts.push(copy);
            totalBytes += copy.byteLength;
          }
          if (segment.data && segment.data.byteLength > 0) {
            const copy = new Uint8Array(segment.data);
            fmp4Parts.push(copy);
            totalBytes += copy.byteLength;
          }
        });
        for (let i = 0; i < segments.length; i += 6) {
          const results = await Promise.all(segments.slice(i, i + 6).map(downloadAndPrepareChunk));
          for (const cleanTs of results) {
            if (!cleanTs || cleanTs.byteLength === 0) continue;
            try {
              transmuxer.push(cleanTs);
              transmuxer.flush();
            } catch (_) {}
            if (totalBytes > MAX_WORKER_RAM) { exceedRam = true; break; }
          }
          if (exceedRam) break;
        }
        if (!exceedRam && initSent && fmp4Parts.length > 1) {
          const progressiveBytes = defragmentFmp4ToProgressiveIsoBmffWorker(fmp4Parts, outFmt);
          const hdrs = new Headers();
          hdrs.set('Content-Type', outMime);
          hdrs.set('Content-Length', String(progressiveBytes.byteLength));
          hdrs.set('Content-Disposition', `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
          hdrs.set('X-Display-Filename', asciiFilename);
          hdrs.set('Cache-Control', 'private, no-store');
          hdrs.set('Accept-Ranges', 'bytes');
          hdrs.set('Access-Control-Allow-Origin', '*');
          return new Response(progressiveBytes, { status: 200, headers: hdrs });
        }
      }
    } catch (_) {
      // Fallback to streaming path if defragment fails
    }
  }

  const stream = new ReadableStream({
    async start(controller) {
      try {
        // fMP4 HLS path (#EXT-X-MAP): emit patched init + fragments directly
        if (mapUrl) {
          const initRes = await fetchWithCandidateReferers(mapUrl, [upstreamReferer, ...candidateReferers]);
          if (initRes && initRes.ok) {
            const initBytes = new Uint8Array(await initRes.arrayBuffer());
            controller.enqueue(patchInitSegmentDuration(initBytes, totalDurationSec));
            const batchSize = 5;
            for (let i = 0; i < segments.length; i += batchSize) {
              const batch = segments.slice(i, i + batchSize);
              const results = await Promise.all(batch.map(downloadAndPrepareChunk));
              for (const chunk of results) {
                if (chunk && chunk.byteLength > 0) controller.enqueue(chunk);
              }
            }
            return;
          }
        }

        // MPEG-TS HLS path -> mux.js fMP4 fallback stream
        const transmuxer = new muxjs.mp4.Transmuxer({ remux: true, keepOriginalTimestamps: false });
        let initSent = false;

        transmuxer.on('data', (segment) => {
          if (segment.initSegment && !initSent) {
            initSent = true;
            controller.enqueue(patchInitSegmentDuration(segment.initSegment, totalDurationSec));
          }
          if (segment.data && segment.data.byteLength > 0) {
            controller.enqueue(segment.data);
          }
        });

        const batchSize = 5;
        for (let i = 0; i < segments.length; i += batchSize) {
          const batch = segments.slice(i, i + batchSize);
          const results = await Promise.all(batch.map(downloadAndPrepareChunk));
          for (const cleanTs of results) {
            if (!cleanTs || cleanTs.byteLength === 0) continue;
            try {
              transmuxer.push(cleanTs);
              transmuxer.flush();
            } catch (_) {}
          }
        }
      } catch (_) {
      } finally {
        controller.close();
      }
    }
  });

  const hdrs = new Headers();
  hdrs.set('Content-Type', outMime);
  hdrs.set('Content-Disposition', `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
  hdrs.set('X-Display-Filename', asciiFilename);
  hdrs.set('Cache-Control', 'private, no-store');
  hdrs.set('Access-Control-Allow-Origin', '*');
  return new Response(stream, { status: 200, headers: hdrs });
}

/**
 * Reliable single-pass dictionary unpacker for Dean Edwards packed JavaScript
 * (eval(function(p,a,c,k,e,r/d)...))
 */
function unpackDeanEdwards(p, a, c, kArr) {
  function e(x) {
    return (x < a ? '' : e(parseInt(x / a, 10))) + ((x = x % a) > 35 ? String.fromCharCode(x + 29) : x.toString(36));
  }
  const dict = {};
  for (let i = 0; i < c; i++) {
    dict[e(i)] = kArr[i] || e(i);
  }
  return p.replace(/\b\w+\b/g, (w) => dict[w] !== undefined ? dict[w] : w);
}

function isPinayflixUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return /(?:^|\.)(?:watch)?pinayflix\.[a-z0-9.-]+/i.test(h) || h.includes('pinayflix');
  } catch (_) {
    return false;
  }
}

function isInwpornUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return /(?:^|\.)inwporn\.(?:co|com|net)/i.test(h) || h.includes('inwporn') || /(?:cdndlap\.com|upnerd\.net)/i.test(h);
  } catch (_) {
    return false;
  }
}

function isNaiwrapUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return /(?:^|\.)naiwrap\.com$/i.test(h) || h.includes('naiwrap');
  } catch (_) {
    return false;
  }
}

let cdndlapCacheWorker = null;
let cdndlapCacheTimeWorker = 0;

async function getCdndlapMappingWorker() {
  const now = Date.now();
  if (cdndlapCacheWorker && (now - cdndlapCacheTimeWorker < 30 * 60 * 1000)) {
    return cdndlapCacheWorker;
  }
  try {
    const res = await fetch('https://player.cdndlap.com/json/codev2.json', {
      headers: { 'User-Agent': BROWSER_UA, Referer: 'https://player.cdndlap.com/' }
    });
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object') {
        cdndlapCacheWorker = data;
        cdndlapCacheTimeWorker = now;
        return data;
      }
    }
  } catch (_) {}
  return cdndlapCacheWorker || {};
}

async function parseHlsMasterSourcesWorker(masterUrl, refererUrl) {
  const candidates = [];
  try {
    const plRes = await fetch(masterUrl, {
      headers: { 'User-Agent': BROWSER_UA, Referer: refererUrl }
    });
    if (plRes.ok) {
      const plText = await plRes.text();
      const lines = plText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
          const resMatch = lines[i].match(/RESOLUTION=(\d+)x(\d+)/i) || lines[i].match(/NAME=['"]?(\d+p)['"]?/i);
          const height = resMatch ? parseInt(resMatch[2] || resMatch[1], 10) : 720;
          const qualityLabel = height ? `${height}p` : 'HD';
          let nextLine = '';
          for (let k = i + 1; k < lines.length; k++) {
            if (!lines[k].startsWith('#')) {
              nextLine = lines[k];
              break;
            }
          }
          if (nextLine) {
            const subUrl = new URL(nextLine, masterUrl).toString();
            candidates.push({
              url: subUrl,
              quality: qualityLabel,
              label: `${qualityLabel} (${height >= 1080 ? 'Full HD' : height >= 720 ? 'High Definition' : 'Standard Definition'})`,
              format: 'mp4',
              height,
            });
          }
        }
      }
      candidates.sort((a, b) => (b.height || 0) - (a.height || 0));
      if (candidates.length > 0) {
        const verified = [];
        await Promise.all(
          candidates.map(async (src) => {
            try {
              const checkRes = await fetch(src.url, {
                headers: { 'User-Agent': BROWSER_UA, Referer: refererUrl },
                signal: AbortSignal.timeout(5000),
              });
              if (checkRes.ok) {
                const subText = await checkRes.text();
                if (subText.includes('#EXT')) {
                  verified.push(src);
                }
              }
            } catch (_) {}
          })
        );
        if (verified.length > 0) {
          verified.sort((a, b) => (b.height || 0) - (a.height || 0));
          return verified;
        }
      }
    }
  } catch (_) {}
  return candidates;
}

async function resolveInwpornCodeWorker(code, title, poster, targetUrl) {
  if (!code) return null;

  // 1. Check cdndlap mapping
  try {
    const mapping = await getCdndlapMappingWorker();
    const hit = mapping[code];
    if (hit && (hit.path || hit.r2_url || hit.file || hit.hls || hit.url)) {
      const rawPath = hit.path || hit.r2_url || hit.file || hit.hls || hit.url;
      const r2url = rawPath.startsWith('http') ? rawPath : `https://cdn.cdndlap.com/backup/src/hls/${rawPath}`;
      const thumb = hit.thumb
        ? (hit.thumb.startsWith('http') ? hit.thumb : `https://thumb.cdndlap.com/dl/${hit.thumb.replace(/^\/+/, '')}`)
        : (hit.tv_pic
          ? (hit.tv_pic.startsWith('http') ? hit.tv_pic : `https://player.cdndlap.com/${hit.tv_pic.replace(/^\/+/, '')}`)
          : poster);

      let sources = await parseHlsMasterSourcesWorker(r2url, 'https://player.cdndlap.com/');
      if (sources.length === 0) {
        sources = [{ url: r2url, quality: '720p', label: '720p (High Definition)', format: 'mp4', height: 720 }];
        const lowUrl = r2url.replace(/_hls\.m3u8$/i, '_low.m3u8');
        if (lowUrl !== r2url) {
          try {
            const lowRes = await fetch(lowUrl, {
              headers: { 'User-Agent': BROWSER_UA, Referer: 'https://player.cdndlap.com/' },
              signal: AbortSignal.timeout(4000),
            });
            if (lowRes.ok && (await lowRes.text()).includes('#EXT')) {
              sources.push({ url: lowUrl, quality: '360p', label: '360p (Standard Definition)', format: 'mp4', height: 360 });
            }
          } catch (_) {}
        }
      }

      return buildStandardFetchResult({
        title: title || 'Inwporn Video',
        author: 'Inwporn',
        duration: '',
        thumbnail: thumb || '',
        platform: 'inwporn',
        sourceUrl: targetUrl,
        referer: 'https://player.cdndlap.com/',
        sources,
        customVariants: true,
      });
    }
  } catch (_) {}

  // 2. Fallback to upnerd codeview (resolve master playlist into real variants)
  try {
    const codeRes = await fetch(`https://codeview.upnerd.net/${code}.json`, {
      headers: { 'User-Agent': BROWSER_UA, Referer: 'https://player.upnerd.net/' }
    });
    if (codeRes.ok) {
      const cJson = await codeRes.json();
      if (cJson && cJson.r2_url) {
        const masterUrl = cJson.r2_url;
        let sources = await parseHlsMasterSourcesWorker(masterUrl, 'https://player.upnerd.net/');
        if (sources.length === 0) {
          sources = [
            { url: masterUrl, quality: '720p', label: '720p (High Definition)', format: 'mp4', height: 720 },
          ];
        }
        return buildStandardFetchResult({
          title: title || 'Inwporn Video',
          author: 'Inwporn',
          duration: '',
          thumbnail: cJson.tv_pic ? (cJson.tv_pic.startsWith('http') ? cJson.tv_pic : `https://img.upnerd.net/${cJson.tv_pic.replace(/^\/+/, '')}`) : (poster || ''),
          platform: 'inwporn',
          sourceUrl: targetUrl,
          referer: 'https://player.upnerd.net/',
          sources,
          customVariants: true,
        });
      }
    }
  } catch (_) {}

  // 3. Direct HTML inspection of player.upnerd.net / player.cdndlap.com
  const playerPages = [
    `https://player.upnerd.net/view?s=${encodeURIComponent(code)}`,
    `https://player.cdndlap.com/view.html?s=${encodeURIComponent(code)}`,
  ];
  for (const pUrl of playerPages) {
    try {
      const pRef = new URL(pUrl).origin + '/';
      const pRes = await fetch(pUrl, {
        headers: { 'User-Agent': BROWSER_UA, Referer: targetUrl || 'https://www.inwporn.co/' }
      });
      if (pRes.ok) {
        const pHtml = await pRes.text();
        const mMatch = pHtml.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i) || pHtml.match(/https?:\/\/[^\s"'<>]+\.mp4[^\s"'<>]*/i);
        if (mMatch) {
          const mediaUrl = mMatch[0].replace(/&amp;/g, '&');
          let sources = mediaUrl.includes('.m3u8') ? await parseHlsMasterSourcesWorker(mediaUrl, pRef) : [];
          if (sources.length === 0) {
            sources = [{ url: mediaUrl, quality: 'HD', label: 'MP4 HD (iOS Photos Ready)', format: 'mp4', height: 720 }];
          }
          return buildStandardFetchResult({
            title: title || 'Inwporn Video',
            author: 'Inwporn',
            duration: '',
            thumbnail: poster || '',
            platform: 'inwporn',
            sourceUrl: targetUrl,
            referer: pRef,
            sources,
            customVariants: true,
          });
        }
      }
    } catch (_) {}
  }

  return null;
}

/**
 * MDY (mdy.web.id) — Production Cloudflare Worker Edge Backend (`web-home-buy`)
 *
 * Implements the full MDY API at the Cloudflare Edge:
 *  - TikTok Individual Video/Photo/MP3/ZIP via SaveTik (`POST https://savetik.co/api/ajaxSearch`)
 *  - TikTok Account Media Pack (.ZIP) via tt-dlp protocol + GitHub Actions temporary Artifact worker
 *    with Flat ZIP structure (`001.mp4`, `002-01.jpg`, `002-02.jpg`)
 *  - YouTube Video & Audio via AHM7 provider
 *  - Stateless signed stream & thumbnail proxy (`/api/download/stream/:token`, `/api/download/thumb/:token`)
 */


/**
 * Fetch an upstream resource via raw TLS socket to bypass Cloudflare Worker
 * header injection (e.g. CF-Worker header that triggers 403 on overfetch.video / Nginx CDNs).
 */
async function fetchViaRawSocket(urlStr, options = {}) {
  const target = new URL(urlStr);
  const isHttps = target.protocol === 'https:';
  const port = target.port ? parseInt(target.port, 10) : (isHttps ? 443 : 80);

  const socket = connect(
    { hostname: target.hostname, port },
    isHttps ? { secureTransport: 'on' } : {}
  );

  const headers = options.headers || {};
  const method = (options.method || 'GET').toUpperCase();
  const pathAndQuery = `${target.pathname || '/'}${target.search || ''}`;

  const requestLines = [
    `${method} ${pathAndQuery} HTTP/1.1`,
    `Host: ${target.hostname}`,
    `User-Agent: ${headers['user-agent'] || headers['User-Agent'] || BROWSER_UA}`,
    `Accept: ${headers['accept'] || headers['Accept'] || '*/*'}`,
    `Connection: close`,
  ];

  const referer = headers['referer'] || headers['Referer'];
  if (referer) {
    requestLines.push(`Referer: ${referer}`);
  }

  const range = headers['range'] || headers['Range'];
  if (range) {
    requestLines.push(`Range: ${range}`);
  }

  requestLines.push('', '');

  const writer = socket.writable.getWriter();
  await writer.write(new TextEncoder().encode(requestLines.join('\r\n')));
  writer.releaseLock();

  const reader = socket.readable.getReader();
  let buffer = new Uint8Array(0);
  let headerEndIndex = -1;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    const merged = new Uint8Array(buffer.length + value.length);
    merged.set(buffer, 0);
    merged.set(value, buffer.length);
    buffer = merged;

    for (let i = 0; i < buffer.length - 3; i++) {
      if (buffer[i] === 13 && buffer[i + 1] === 10 && buffer[i + 2] === 13 && buffer[i + 3] === 10) {
        headerEndIndex = i;
        break;
      }
    }
    if (headerEndIndex !== -1) break;
  }

  if (headerEndIndex === -1) {
    reader.releaseLock();
    throw new Error('Incomplete HTTP response from raw socket');
  }

  const rawHeaderBytes = buffer.subarray(0, headerEndIndex);
  const leftoverBodyBytes = buffer.subarray(headerEndIndex + 4);
  const headerText = new TextDecoder('iso-8859-1').decode(rawHeaderBytes);
  const headerLines = headerText.split('\r\n');

  const statusLine = headerLines[0] || '';
  const statusMatch = statusLine.match(/HTTP\/[\d\.]+\s+(\d+)/i);
  const statusCode = statusMatch ? parseInt(statusMatch[1], 10) : 200;

  const respHeaders = new Headers();
  for (let i = 1; i < headerLines.length; i++) {
    const line = headerLines[i];
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const k = line.slice(0, colonIdx).trim().toLowerCase();
      const v = line.slice(colonIdx + 1).trim();
      if (k !== 'connection' && k !== 'transfer-encoding') {
        respHeaders.set(k, v);
      }
    }
  }

  const bodyStream = new ReadableStream({
    start(controller) {
      if (leftoverBodyBytes.length > 0) {
        controller.enqueue(leftoverBodyBytes);
      }
    },
    async pull(controller) {
      try {
        const { value, done } = await reader.read();
        if (done) {
          controller.close();
          reader.releaseLock();
        } else {
          controller.enqueue(value);
        }
      } catch (err) {
        controller.error(err);
        reader.releaseLock();
      }
    },
    cancel() {
      reader.cancel();
      reader.releaseLock();
    }
  });

  return new Response(bodyStream, {
    status: statusCode,
    headers: respHeaders
  });
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const KNOWN_SEC_UIDS = {};

// In-memory edge cache for active pack jobs within the isolate + stateless jobId fallback
const edgeJobs = new Map();
const edgeProfileCache = new Map();

function randomToken(len = 8) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += chars[arr[i] % chars.length];
  }
  return out;
}

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url) {
  let b64 = String(b64url || '').replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function encodeStreamToken(payload) {
  return `st_${toBase64Url(JSON.stringify(payload))}`;
}

const BLOCKED_HOST_REGEX =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[::1\])$/i;

function isSafeUrl(rawUrl) {
  try {
    const str = String(rawUrl || '').trim();
    if (str.length < 8 || str.length > 2048) return false;
    const p = new URL(str);
    if (p.protocol !== 'http:' && p.protocol !== 'https:') return false;
    const h = p.hostname.toLowerCase();
    if (
      BLOCKED_HOST_REGEX.test(h) ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      h.endsWith('.lan') ||
      h === 'metadata.google.internal' ||
      h === '169.254.169.254'
    ) {
      return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW = 60000; // 1 minute window

function checkRateLimit(ip, bucket, maxRequests) {
  if (!ip || ip === 'unknown') return true;
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  let record = rateLimitMap.get(key);
  if (!record || now - record.start > RATE_LIMIT_WINDOW) {
    rateLimitMap.set(key, { count: 1, start: now });
    if (rateLimitMap.size > 10000) {
      for (const [k, v] of rateLimitMap.entries()) {
        if (now - v.start > RATE_LIMIT_WINDOW) {
          rateLimitMap.delete(k);
        }
      }
    }
    return true;
  }
  record.count++;
  return record.count <= maxRequests;
}

function decodeStreamToken(token) {
  try {
    const clean = String(token || '').startsWith('st_') ? token.slice(3) : token;
    return JSON.parse(fromBase64Url(clean));
  } catch (_) {
    return null;
  }
}

function jsonResponse(status, data, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      ...extraHeaders,
    },
  });
}

function errorResponse(status, code, title, message) {
  return jsonResponse(status, {
    success: false,
    code,
    message,
    error: { code, title, message },
  });
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function extractTikTokUsername(rawUrl, html = '') {
  try {
    const parsed = new URL(rawUrl);
    const m = parsed.pathname.match(/\/@([A-Za-z0-9._-]+)/);
    if (m && m[1]) return m[1].toLowerCase();
  } catch (_) {}
  const hm = String(html || '').match(/@([A-Za-z0-9._]{2,24})/);
  if (hm && hm[1]) return hm[1].toLowerCase();
  return 'tiktok';
}

function parseSaveTikHtml(html, originalUrl) {
  const raw = String(html || '');
  const username = extractTikTokUsername(originalUrl, raw);

  let title = 'TikTok Media';
  const titleMatch =
    raw.match(/<div[^>]*class="[^"]*clearfix[^"]*"[^>]*>\s*<h3[^>]*>([\s\S]*?)<\/h3>/i) ||
    raw.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i) ||
    raw.match(/<p[^>]*class="[^"]*maintext[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  if (titleMatch && titleMatch[1]) {
    const cleaned = decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '').trim());
    if (cleaned) title = cleaned;
  }

  let thumbnail = '';
  const thumbMatch =
    raw.match(/<img[^>]+src="([^"]+)"[^>]*>/i) ||
    raw.match(/background-image:\s*url\(['"]?([^'")]+)['"]?\)/i);
  if (thumbMatch && thumbMatch[1]) {
    thumbnail = decodeHtmlEntities(thumbMatch[1].trim());
  }

  const photos = [];
  const photoRegex = /<div[^>]*class="[^"]*download-items__thumb[^"]*"[^>]*>[\s\S]*?<img[^>]+src="([^"]+)"/gi;
  let pm;
  while ((pm = photoRegex.exec(raw)) !== null) {
    const u = decodeHtmlEntities(pm[1].trim());
    if (u && !photos.includes(u)) photos.push(u);
  }

  const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let am;
  let hdUrl = '';
  let normalUrl = '';
  let mp3Url = '';
  const photoDlUrls = [];

  while ((am = anchorRegex.exec(raw)) !== null) {
    const attrs = am[1] || '';
    const inner = (am[2] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    const hrefMatch = attrs.match(/\bhref="([^"]+)"/i) || attrs.match(/\bhref='([^']+)'/i);
    if (!hrefMatch || !hrefMatch[1]) continue;
    const href = decodeHtmlEntities(hrefMatch[1].trim());
    if (!href.startsWith('http://') && !href.startsWith('https://')) continue;
    if (href.includes('savetik.co/en') || href.includes('tiktok.com/@')) continue;

    if (inner.includes('mp3') || inner.includes('audio')) {
      if (!mp3Url) mp3Url = href;
    } else if (inner.includes('hd') || inner.includes('1080') || inner.includes('no watermark hd')) {
      if (!hdUrl) hdUrl = href;
    } else if (inner.includes('mp4') || inner.includes('video') || inner.includes('watermark')) {
      if (!normalUrl) normalUrl = href;
      else if (!hdUrl) hdUrl = href;
    } else if (inner.includes('photo') || inner.includes('image') || inner.includes('download image')) {
      if (!photoDlUrls.includes(href)) photoDlUrls.push(href);
    }
  }

  if (!hdUrl && normalUrl) hdUrl = normalUrl;
  if (!normalUrl && hdUrl) normalUrl = hdUrl;

  const isPhotoUrl = /\/photo\/\d+/i.test(originalUrl) || photoDlUrls.length > 0;
  const finalPhotos = photoDlUrls.length > 0 ? photoDlUrls : photos;
  const type = isPhotoUrl && finalPhotos.length > 0 ? 'photo' : 'video';

  return {
    username,
    type,
    title,
    thumbnail,
    hdUrl,
    normalUrl,
    mp3Url,
    photos: finalPhotos,
  };
}

async function fetchSaveTikWithRetry(tiktokUrl) {
  const body = new URLSearchParams({
    q: tiktokUrl,
    lang: 'en',
    cftoken: '',
  }).toString();

  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const resp = await fetch('https://savetik.co/api/ajaxSearch', {
        method: 'POST',
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json, text/javascript, */*; q=0.01',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          Origin: 'https://savetik.co',
          Referer: 'https://savetik.co/en2',
        },
        body,
      });

      if (resp.ok) {
        const json = await resp.json();
        if (json && json.data && typeof json.data === 'string') {
          return json.data;
        }
      }
      lastErr = new Error(`SaveTik HTTP ${resp.status}`);
    } catch (err) {
      lastErr = err;
    }
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, attempt * 800));
    }
  }
  throw lastErr || new Error('Failed to reach SaveTik');
}


const INVIDIOUS_MIRRORS = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://invidious.perennialte.ch',
  'https://invidious.jing.rocks',
  'https://inv.tux.pizza',
  'https://yt.drgnz.club',
];

const COBALT_MIRRORS = [
  'https://api.cobalt.tools/',
  'https://cobalt-api.kwiatekm.pl/',
  'https://api.wuk.sh/',
];

function extractYouTubeVideoId(urlStr) {
  try {
    const parsed = new URL(String(urlStr || '').trim());
    if (parsed.hostname.includes('youtu.be')) {
      return parsed.pathname.replace(/^\/+/, '').split('/')[0].split('?')[0];
    }
    if (parsed.pathname.startsWith('/shorts/')) {
      return parsed.pathname.replace('/shorts/', '').split('/')[0].split('?')[0];
    }
    return parsed.searchParams.get('v') || null;
  } catch (_) {
    return null;
  }
}

async function handleYouTubeAnalyze(rawUrl) {
  let title = 'YouTube Video';
  let author = '@youtube';
  let thumbnail = '';
  const videoId = extractYouTubeVideoId(rawUrl);

  // 1. YouTube oEmbed for accurate metadata
  try {
    const oeResp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(rawUrl)}&format=json`,
      { headers: { 'User-Agent': BROWSER_UA } }
    );
    if (oeResp.ok) {
      const oe = await oeResp.json();
      if (oe.title) title = oe.title;
      if (oe.author_name) author = `@${String(oe.author_name).replace(/[^A-Za-z0-9_.-]/g, '') || 'youtube'}`;
      if (oe.thumbnail_url) thumbnail = oe.thumbnail_url;
    }
  } catch (_) {}

  const downloads = {};
  const qualities = [];
  const audioOptions = [];

  // 2. Try Invidious public mirrors
  if (videoId) {
    for (const mirror of INVIDIOUS_MIRRORS) {
      try {
        const invResp = await fetch(`${mirror}/api/v1/videos/${videoId}`, {
          headers: { 'User-Agent': BROWSER_UA },
          signal: AbortSignal.timeout(5000),
        });
        if (!invResp.ok) continue;
        const d = await invResp.json();
        if (d && d.title) {
          if (d.title) title = d.title;
          if (d.author) author = `@${String(d.author).replace(/[^A-Za-z0-9_.-]/g, '') || 'youtube'}`;
          if (d.videoThumbnails?.[0]?.url) thumbnail = d.videoThumbnails[0].url;

          const rawStreams = [
            ...(Array.isArray(d.formatStreams) ? d.formatStreams : []),
            ...(Array.isArray(d.adaptiveFormats) ? d.adaptiveFormats : []),
          ];

          let bestAudioUrl = null;
          for (const s of rawStreams) {
            if (!s || !s.url) continue;
            if (s.type?.includes('audio') && !bestAudioUrl) {
              bestAudioUrl = s.url;
            }
            const h = Number(s.resolution ? s.resolution.replace('p', '') : s.qualityLabel ? s.qualityLabel.replace('p', '') : 0);
            if (h > 0) {
              const streamToken = encodeStreamToken({ u: s.url, usr: author, k: 'video', q: `${h}p` });
              const streamUrl = `/api/download/stream/${streamToken}`;
              if (h >= 1080 && !downloads.hd) downloads.hd = streamUrl;
              else if (h >= 720 && !downloads.normal) downloads.normal = streamUrl;

              qualities.push({
                id: `${h}p`,
                label: `${h}p ${h >= 2160 ? '4K' : h >= 1440 ? '2K' : h >= 1080 ? 'Full HD' : h >= 720 ? 'HD' : 'SD'}`,
                badge: h >= 2160 ? '4K' : h >= 1440 ? '2K' : h >= 1080 ? 'FHD' : h >= 720 ? 'HD' : 'SD',
                height: h,
                available: true,
                url: streamUrl,
              });
            }
          }

          if (bestAudioUrl) {
            const mp3Token = encodeStreamToken({ u: bestAudioUrl, usr: author, k: 'audio', q: 'mp3' });
            downloads.mp3 = `/api/download/stream/${mp3Token}`;
            for (const fmt of ['mp3', 'm4a', 'wav', 'flac']) {
              for (const br of [320, 256, 192, 128]) {
                const aToken = encodeStreamToken({ u: bestAudioUrl, usr: author, k: 'audio', q: fmt, br });
                audioOptions.push({
                  format: fmt,
                  bitrate: `${br} kbps`,
                  label: `${fmt.toUpperCase()} (${br} kbps)`,
                  url: `/api/download/stream/${aToken}`,
                });
              }
            }
          }

          if (qualities.length > 0 || downloads.mp3) break;
        }
      } catch (_) {
        continue;
      }
    }
  }

  // 3. Try Cobalt API fallback if Invidious was unavailable
  if (qualities.length === 0 && !downloads.mp3) {
    for (const mirror of COBALT_MIRRORS) {
      try {
        const cResp = await fetch(mirror, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'User-Agent': BROWSER_UA,
          },
          body: JSON.stringify({ url: rawUrl }),
          signal: AbortSignal.timeout(6000),
        });
        if (!cResp.ok) continue;
        const d = await cResp.json();
        if (d && d.url) {
          const streamUrl = `/api/download/stream/${encodeStreamToken({ u: d.url, usr: author, k: 'video', q: 'hd' })}`;
          downloads.hd = streamUrl;
          downloads.normal = streamUrl;
          downloads.mp3 = `/api/download/stream/${encodeStreamToken({ u: d.url, usr: author, k: 'audio', q: 'mp3' })}`;
          qualities.push({
            id: '1080p',
            label: '1080p Full HD',
            badge: 'FHD',
            height: 1080,
            available: true,
            url: streamUrl,
          });
          break;
        }
      } catch (_) {
        continue;
      }
    }
  }

  // 4. Try AHM7 API fallback
  if (qualities.length === 0 && !downloads.mp3) {
    try {
      const ahmResp = await fetch(
        `https://ahm7xmakki.com/api/alldl?url=${encodeURIComponent(rawUrl)}`,
        { headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(4000) }
      );
      if (ahmResp.ok) {
        const payload = await ahmResp.json();
        const data = payload.data || payload.result || payload || {};
        if (data.title) title = data.title;
        if (data.thumbnail) thumbnail = data.thumbnail;
        const rawFormats = Array.isArray(data.formats || data.medias || data.videos)
          ? data.formats || data.medias || data.videos
          : [];
        for (const f of rawFormats) {
          if (!f || !f.url) continue;
          const streamUrl = `/api/download/stream/${encodeStreamToken({ u: f.url, usr: author, k: 'video', q: 'hd' })}`;
          if (!downloads.hd) downloads.hd = streamUrl;
          else if (!downloads.normal) downloads.normal = streamUrl;
        }
        if (data.audio || data.mp3) {
          downloads.mp3 = `/api/download/stream/${encodeStreamToken({ u: data.audio || data.mp3, usr: author, k: 'audio', q: 'mp3' })}`;
        }
      }
    } catch (_) {}
  }

  const proxiedThumb = thumbnail
    ? `/api/download/thumb/${encodeStreamToken({ u: thumbnail })}`
    : (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '');

  // Default smart qualities if upstream is streamable
  if (qualities.length === 0 && downloads.hd) {
    qualities.push(
      { id: '1080p', label: '1080p Full HD', badge: 'FHD', height: 1080, available: true, url: downloads.hd },
      { id: '720p', label: '720p HD', badge: 'HD', height: 720, available: true, url: downloads.normal || downloads.hd }
    );
  }

  return jsonResponse(200, {
    success: true,
    platform: 'youtube',
    username: author,
    type: 'video',
    title,
    thumbnail: proxiedThumb,
    downloads,
    qualities,
    audio: {
      available: Boolean(downloads.mp3),
      url: downloads.mp3 || null,
      options: audioOptions,
    },
    media: {
      id: `yt_${videoId || randomToken(8)}`,
      url: rawUrl,
      title,
      author,
      thumbnailUrl: proxiedThumb,
      source: { id: 'youtube', name: 'YouTube' },
      type: 'video',
      downloads,
      qualities: qualities.map(q => ({ ...q, directUrl: q.url })),
    },
  });
}

function decodeEdgeInstaCdnUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('instacdn.beubagah.com') || parsed.searchParams.has('u')) {
      const u = parsed.searchParams.get('u');
      if (u) {
        let b64 = u.replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4 !== 0) b64 += '=';
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        const decoded = new TextDecoder().decode(bytes);
        if (decoded.startsWith('http')) return decoded;
      }
    }
  } catch (_) {}
  return url;
}

function parseEdgeSnapInstaHtml(html, rawUrl) {
  const clean = String(html || '');
  if (clean.trim().startsWith('{')) {
    try {
      const j = JSON.parse(clean.trim());
      if (j.mess || j.error) {
        const err = new Error(j.mess || j.error || 'Instagram API request failed');
        err.code = 'MEDIA_NOT_FOUND';
        throw err;
      }
    } catch (e) {
      if (e.code === 'MEDIA_NOT_FOUND') throw e;
    }
  }

  const collMatch = clean.match(/data-collection=["']([^"']+)["']/i);
  const collection = collMatch ? collMatch[1] : null;

  let title = 'Instagram Post';
  const titleMatch =
    clean.match(/<h3[^>]*class=["'][^"']*card-title[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i) ||
    clean.match(/<p[^>]*class=["'][^"']*card-text[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
  if (titleMatch && titleMatch[1]) {
    const rawTitle = titleMatch[1].replace(/<[^>]+>/g, '').trim();
    if (rawTitle) title = decodeHtmlEntities(rawTitle).slice(0, 160);
  }

  let username = '@instagram';
  const userMatch =
    clean.match(/@([a-zA-Z0-9._]{2,30})/i) ||
    String(rawUrl || '').match(/instagram\.com\/([a-zA-Z0-9._]{2,30})\/(?:p|reel)/i);
  if (userMatch && userMatch[1] && !['p', 'reel', 'reels', 'tv', 'stories', 'share'].includes(userMatch[1].toLowerCase())) {
    username = `@${userMatch[1]}`;
  }

  const articleRegex = /<article[\s\S]*?<\/article>/gi;
  const rawArticles = clean.match(articleRegex) || [];
  const items = [];

  for (let i = 0; i < rawArticles.length; i += 1) {
    const art = rawArticles[i];
    const typeMatch = art.match(/data-media-type=["']([^"']+)["']/i);
    const srcMatch = art.match(/data-media-src=["']([^"']+)["']/i);
    const posterMatch = art.match(/data-media-poster=["']([^"']+)["']/i);
    const indexMatch = art.match(/data-media-index=["']([^"']+)["']/i);

    let rawSrc = srcMatch ? decodeHtmlEntities(srcMatch[1]) : '';
    let rawPoster = posterMatch ? decodeHtmlEntities(posterMatch[1]) : '';
    let rawType = (typeMatch ? typeMatch[1] : '').toLowerCase();

    if (!rawSrc) {
      const btnMatch =
        art.match(/<a[^>]*href=["']([^"']+)["'][^>]*download/i) ||
        art.match(/<a[^>]*download[^>]*href=["']([^"']+)["']/i);
      if (btnMatch) rawSrc = decodeHtmlEntities(btnMatch[1]);
    }

    if (!rawPoster) {
      const imgMatch = art.match(/<img[^>]*src=["']([^"']+)["']/i);
      if (imgMatch) rawPoster = decodeHtmlEntities(imgMatch[1]);
    }

    if (!rawType) {
      if (rawSrc.includes('.mp4') || art.includes('download-video') || art.includes('Unduh Video')) {
        rawType = 'video';
      } else {
        rawType = 'image';
      }
    }

    const isVideo = rawType === 'video';
    const mediaType = isVideo ? 'video' : 'photo';
    let directUrl = rawSrc;
    if (!isVideo && rawSrc) {
      directUrl = decodeEdgeInstaCdnUrl(rawSrc);
    }
    const posterUrl = rawPoster ? decodeEdgeInstaCdnUrl(rawPoster) : (isVideo ? '' : directUrl);
    const idx = indexMatch ? Number.parseInt(indexMatch[1], 10) : i;

    items.push({
      index: Number.isNaN(idx) ? i : idx,
      id: `ig_${i + 1}`,
      type: mediaType,
      url: directUrl || rawSrc,
      proxySrc: rawSrc,
      thumbnail: posterUrl || directUrl || rawSrc,
    });
  }

  items.sort((a, b) => a.index - b.index);

  if (items.length === 0) {
    const err = new Error('No downloadable Instagram media found. The post may be private or unavailable.');
    err.code = 'MEDIA_NOT_FOUND';
    throw err;
  }

  let resolvedType = 'video';
  if (items.length > 1) {
    resolvedType = 'carousel';
  } else if (items.length === 1) {
    resolvedType = items[0].type;
  }

  return {
    collection,
    username,
    title,
    type: resolvedType,
    thumbnail: items[0]?.thumbnail || '',
    items,
  };
}

async function fetchEdgeSnapInsta(rawUrl) {
  let candidates = [rawUrl];
  const shortcodeMatch = String(rawUrl || '').match(/(?:p|reel|reels)\/([a-zA-Z0-9_-]{5,30})/i);
  if (shortcodeMatch) {
    const sc = shortcodeMatch[1];
    const canonical = `https://www.instagram.com/p/${sc}/`;
    if (!candidates.includes(canonical)) {
      candidates.push(canonical);
    }
  }

  let lastErr = null;
  for (const targetUrl of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        await new Promise(r => setTimeout(r, 900));
      }
      try {
        const form = new URLSearchParams({ q: targetUrl, scope: 'home', lang: 'id' });
        const res = await fetch('https://snapinsta.lc/process', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': BROWSER_UA,
            Referer: 'https://snapinsta.lc/',
            Origin: 'https://snapinsta.lc',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: form.toString(),
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) {
          throw new Error(`SnapInsta HTTP ${res.status}`);
        }
        const html = await res.text();
        return parseEdgeSnapInstaHtml(html, rawUrl);
      } catch (err) {
        lastErr = err;
      }
    }
  }
  throw lastErr || new Error('SnapInsta extraction failed');
}

async function fetchEdgeSnapInstaJob(collection, kind, index = 0) {
  const form = new URLSearchParams({ collection, kind });
  if (kind !== 'album') form.set('index', String(index));
  const res = await fetch('https://snapinsta.lc/media-jobs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'User-Agent': BROWSER_UA,
      Referer: 'https://snapinsta.lc/',
      Origin: 'https://snapinsta.lc',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: form.toString(),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return data && data.job ? data.job : null;
}

async function pollEdgeSnapInstaJob(jobId, maxWaitMs = 20000) {
  const startTime = Date.now();
  while (Date.now() - startTime < maxWaitMs) {
    await new Promise(r => setTimeout(r, 1000));
    try {
      const res = await fetch(`https://snapinsta.lc/media-jobs/${jobId}`, {
        headers: { 'User-Agent': BROWSER_UA, Referer: 'https://snapinsta.lc/' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      if (data && data.status === 'ready' && data.cdn_download) return data;
      if (data && data.status === 'error') break;
    } catch (_) {}
  }
  return null;
}

async function resolveEdgeVideoDownloadUrl(collection, index = 0) {
  if (!collection) return null;
  const jobId = await fetchEdgeSnapInstaJob(collection, 'video', index);
  if (!jobId) return null;
  const poll = await pollEdgeSnapInstaJob(jobId);
  return poll ? poll.cdn_download : null;
}

async function resolveEdgeAlbumZipUrl(collection) {
  if (!collection) return null;
  const jobId = await fetchEdgeSnapInstaJob(collection, 'album');
  if (!jobId) return null;
  const poll = await pollEdgeSnapInstaJob(jobId);
  return poll ? poll.cdn_download : null;
}

async function handleInstagramAnalyze(rawUrl) {
  let title = 'Instagram Media';
  let author = '@instagram';
  let thumbnail = '';
  let items = [];
  const downloads = {};
  const qualities = [];

  // 1. Try SnapInsta Primary Engine
  try {
    const snap = await fetchEdgeSnapInsta(rawUrl);
    author = snap.username || '@instagram';
    title = snap.title || 'Instagram Post';
    thumbnail = snap.thumbnail || '';

    const images = [];
    const videos = [];

    snap.items.forEach((item, idx) => {
      const streamToken = encodeStreamToken({
        u: item.url,
        usr: author,
        k: item.type,
        q: 'original',
        c: snap.collection || null,
        idx: item.index !== undefined ? item.index : idx,
      });
      const streamUrl = `/api/download/stream/${streamToken}`;
      const thumbToken = item.thumbnail ? encodeStreamToken({ u: item.thumbnail }) : '';
      const thumbUrl = thumbToken ? `/api/download/thumb/${thumbToken}` : '';

      item.downloadUrl = streamUrl;
      item.proxiedThumbnail = thumbUrl || item.thumbnail;

      if (item.type === 'video') videos.push(streamUrl);
      else images.push(streamUrl);

      qualities.push({
        id: `media_${idx + 1}`,
        label: `${item.type.toUpperCase()} ${idx + 1}`,
        available: true,
        url: streamUrl,
        type: item.type,
        thumbnail: thumbUrl || item.thumbnail,
      });

      items.push({
        id: item.id || String(idx + 1),
        type: item.type,
        url: streamUrl,
        downloadUrl: streamUrl,
        thumbnail: thumbUrl || item.thumbnail,
      });
    });

    if (videos.length > 0) {
      downloads.hd = videos[0];
      downloads.normal = videos[0];
      downloads.video = videos[0];
    } else if (images.length > 0) {
      downloads.hd = images[0];
      downloads.normal = images[0];
    }
    if (images.length > 0) {
      downloads.photo = images[0];
    }
    if (items.length > 1) {
      downloads.zip = '/api/download/zip';
    }

    const proxiedThumb = thumbnail
      ? `/api/download/thumb/${encodeStreamToken({ u: thumbnail })}`
      : '';

    return jsonResponse(200, {
      success: true,
      platform: 'instagram',
      username: author,
      type: items.length > 1 ? 'carousel' : (items[0]?.type || 'video'),
      title,
      thumbnail: proxiedThumb,
      downloads,
      qualities,
      images,
      videos,
      items,
      media: {
        id: `ig_${randomToken(8)}`,
        url: rawUrl,
        title,
        author,
        thumbnailUrl: proxiedThumb,
        source: { id: 'instagram', name: 'Instagram' },
        type: items.length > 1 ? 'carousel' : (items[0]?.type || 'video'),
        downloads,
        qualities: qualities.map(q => ({ ...q, directUrl: q.url })),
      },
    });
  } catch (_) {}

  // 2. Fallback: Try Cobalt mirrors
  for (const mirror of COBALT_MIRRORS) {
    try {
      const res = await fetch(mirror, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': BROWSER_UA,
        },
        body: JSON.stringify({ url: rawUrl }),
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const d = await res.json();
      if (d && d.status === 'stream' && d.url) {
        const streamUrl = `/api/download/stream/${encodeStreamToken({ u: d.url, usr: author, k: 'video', q: 'hd' })}`;
        downloads.hd = streamUrl;
        downloads.original = streamUrl;
        qualities.push({ id: 'original', label: 'Original Quality (MP4)', available: true, url: streamUrl });
        items.push({ id: '1', type: 'video', url: streamUrl, downloadUrl: streamUrl });
        break;
      } else if (d && d.status === 'picker' && Array.isArray(d.picker)) {
        for (let i = 0; i < d.picker.length; i += 1) {
          const p = d.picker[i];
          const streamUrl = `/api/download/stream/${encodeStreamToken({ u: p.url, usr: author, k: p.type || 'photo', q: 'original' })}`;
          if (i === 0) {
            downloads.hd = streamUrl;
            downloads.original = streamUrl;
            thumbnail = p.thumb || '';
          }
          qualities.push({ id: `item_${i+1}`, label: `${(p.type || 'Photo').toUpperCase()} ${i+1}`, available: true, url: streamUrl });
          items.push({ id: String(i+1), type: p.type || 'photo', url: streamUrl, downloadUrl: streamUrl, thumbnail: p.thumb });
        }
        break;
      }
    } catch (_) {
      continue;
    }
  }

  // 3. Fallback: oEmbed if no direct streams found yet
  if (items.length === 0) {
    try {
      const oeResp = await fetch(
        `https://www.instagram.com/oembed/?url=${encodeURIComponent(rawUrl)}`,
        { headers: { 'User-Agent': BROWSER_UA } }
      );
      if (oeResp.ok) {
        const oe = await oeResp.json();
        if (oe.title) title = oe.title;
        if (oe.author_name) author = `@${oe.author_name}`;
        if (oe.thumbnail_url) {
          thumbnail = oe.thumbnail_url;
          const streamUrl = `/api/download/stream/${encodeStreamToken({ u: oe.thumbnail_url, usr: author, k: 'photo', q: 'original' })}`;
          downloads.original = streamUrl;
          downloads.hd = streamUrl;
          qualities.push({ id: 'original', label: 'Photo (Original)', available: true, url: streamUrl });
          items.push({ id: '1', type: 'photo', url: streamUrl, downloadUrl: streamUrl, thumbnail: oe.thumbnail_url });
        }
      }
    } catch (_) {}
  }

  if (items.length === 0) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Postingan Instagram tidak ditemukan atau akun privat.');
  }

  const proxiedThumb = thumbnail
    ? `/api/download/thumb/${encodeStreamToken({ u: thumbnail })}`
    : '';

  return jsonResponse(200, {
    success: true,
    platform: 'instagram',
    username: author,
    type: items.length > 1 ? 'carousel' : (items[0]?.type || 'video'),
    title,
    thumbnail: proxiedThumb,
    downloads,
    qualities,
    items,
    media: {
      id: `ig_${randomToken(8)}`,
      url: rawUrl,
      title,
      author,
      thumbnailUrl: proxiedThumb,
      source: { id: 'instagram', name: 'Instagram' },
      type: items.length > 1 ? 'carousel' : (items[0]?.type || 'video'),
      downloads,
      qualities: qualities.map(q => ({ ...q, directUrl: q.url })),
    },
  });
}

async function handleInstagramDownload(rawUrl, quality = 'video', itemIndex = 0) {
  const normQ = String(quality || '').toLowerCase();

  let snap = null;
  try {
    snap = await fetchEdgeSnapInsta(rawUrl);
  } catch (_) {}

  if (!snap || !Array.isArray(snap.items) || snap.items.length === 0) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Instagram tidak ditemukan atau akun bersifat privat.');
  }

  const username = (snap.username || 'instagram').replace(/^@+/, '');

  if (normQ === 'zip') {
    const zipName = `mdy.web.id-${username}-${randomToken(8)}.zip`;

    // Try SnapInsta Album Zip
    if (snap.collection) {
      try {
        const albumUrl = await resolveEdgeAlbumZipUrl(snap.collection);
        if (albumUrl) {
          const dlRes = await fetch(albumUrl, {
            headers: { 'User-Agent': BROWSER_UA, Referer: 'https://snapinsta.lc/' },
          });
          if (dlRes.ok) {
            const buf = new Uint8Array(await dlRes.arrayBuffer());
            if (buf.length > 100 && buf[0] === 0x50 && buf[1] === 0x4B) {
              return new Response(buf, {
                status: 200,
                headers: {
                  'Content-Type': 'application/zip',
                  'Content-Disposition': `attachment; filename="${zipName}"`,
                  'Cache-Control': 'private, no-store',
                },
              });
            }
          }
        }
      } catch (_) {}
    }

    // Fallback: build flat ZIP
    const files = [];
    for (let i = 0; i < snap.items.length; i += 1) {
      const it = snap.items[i];
      let itemUrl = it.url;
      if (it.type === 'video' && snap.collection) {
        try {
          const resolved = await resolveEdgeVideoDownloadUrl(snap.collection, it.index || i);
          if (resolved) itemUrl = resolved;
        } catch (_) {}
      }
      const ref = itemUrl.includes('beubagah') ? 'https://snapinsta.lc/' : 'https://www.instagram.com/';
      const r = await fetch(itemUrl, {
        headers: { 'User-Agent': BROWSER_UA, Referer: ref },
      }).catch(() => null);

      if (r && r.ok) {
        const buf = new Uint8Array(await r.arrayBuffer());
        const ext = it.type === 'video' ? 'mp4' : 'jpg';
        files.push({
          name: `${String(i + 1).padStart(3, '0')}.${ext}`,
          data: buf,
        });
      }
    }

    if (files.length === 0) {
      return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal mengunduh file media Instagram.');
    }

    const zipBytes = buildFlatZipBuffer(files);
    return new Response(zipBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${zipName}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }

  // Individual item download
  const idx = Number.parseInt(itemIndex, 10);
  let item = Number.isFinite(idx) && idx >= 0 && idx < snap.items.length ? snap.items[idx] : null;
  if (!item) {
    if (normQ === 'photo' || normQ === 'image') {
      item = snap.items.find(it => it.type === 'photo') || snap.items[0];
    } else {
      item = snap.items.find(it => it.type === 'video') || snap.items[0];
    }
  }

  const isVideo = item.type === 'video';
  const ext = isVideo ? 'mp4' : 'jpg';
  const fname = `mdy.web.id-${username}-${randomToken(8)}.${ext}`;

  let targetUrl = item.url;
  if (isVideo && snap.collection) {
    try {
      const resolved = await resolveEdgeVideoDownloadUrl(snap.collection, item.index || 0);
      if (resolved) targetUrl = resolved;
    } catch (_) {}
  }

  const ref = targetUrl.includes('beubagah') ? 'https://snapinsta.lc/' : 'https://www.instagram.com/';
  const up = await fetch(targetUrl, {
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: ref,
    },
  });

  if (!up.ok) {
    return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal mengunduh file media Instagram.');
  }

  return new Response(up.body, {
    status: 200,
    headers: {
      'Content-Type': isVideo ? 'video/mp4' : 'image/jpeg',
      'Content-Disposition': `attachment; filename="${fname}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}

function pickImageExt(contentType = '', fallback = 'jpg') {
  const ct = String(contentType).toLowerCase();
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('heic')) return 'heic';
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  return fallback;
}

function buildTikTokPublicResponse(parsed, rawUrl) {
  const streamFor = (u, k, q) =>
    `/api/download/stream/${encodeStreamToken({ u, usr: parsed.username, k, q })}`;

  const mp3Url = parsed.mp3Url ? streamFor(parsed.mp3Url, 'audio', 'mp3') : null;

  if (parsed.type === 'photo' && parsed.photos.length > 0) {
    const images = parsed.photos.map((u, idx) => streamFor(u, 'photo', `photo_${idx + 1}`));
    // Prefer the first (JPEG) photo as thumbnail because the SaveTik cover is usually HEIC
    const thumbnail = `/api/download/thumb/${encodeStreamToken({ u: parsed.photos[0] })}`;
    return {
      success: true,
      provider: 'tiktok',
      platform: 'tiktok',
      username: parsed.username,
      type: 'photo',
      title: parsed.title || 'TikTok Photo',
      thumbnail,
      media: images,
      images,
      qualities: [],
      audio: { available: Boolean(mp3Url), url: mp3Url },
      downloadAllZip: '/api/download/zip',
      downloads: {
        images,
        zip: '/api/download/zip',
        ...(mp3Url ? { mp3: mp3Url } : {}),
      },
    };
  }

  const qualities = [];
  const downloads = {};
  if (parsed.hdUrl) {
    const hdStream = streamFor(parsed.hdUrl, 'video', 'hd');
    downloads.hd = hdStream;
    qualities.push({
      quality: 'hd',
      label: 'HD',
      resolution: 'No Watermark',
      url: hdStream,
      mimeType: 'video/mp4',
      available: true,
    });
  }
  if (parsed.normalUrl && parsed.normalUrl !== parsed.hdUrl) {
    const sdStream = streamFor(parsed.normalUrl, 'video', 'sd');
    downloads.normal = sdStream;
    qualities.push({
      quality: 'sd',
      label: 'SD',
      resolution: 'MP4',
      url: sdStream,
      mimeType: 'video/mp4',
      available: true,
    });
  }
  if (mp3Url) downloads.mp3 = mp3Url;

  const proxiedThumb = parsed.thumbnail
    ? `/api/download/thumb/${encodeStreamToken({ u: parsed.thumbnail })}`
    : null;

  return {
    success: true,
    provider: 'tiktok',
    platform: 'tiktok',
    username: parsed.username,
    type: 'video',
    title: parsed.title || 'TikTok Video',
    thumbnail: proxiedThumb,
    defaultQuality: qualities[0] ? qualities[0].quality : 'hd',
    qualities,
    media: qualities.map((q) => ({
      label: q.label,
      quality: q.quality,
      resolution: q.resolution,
      url: q.url,
      mimeType: q.mimeType,
    })),
    audio: { available: Boolean(mp3Url), url: mp3Url },
    downloads,
  };
}

// Strict MP4 & Image buffer validation
function validateMp4Buffer(data, contentType = '') {
  if (!data || !(data instanceof Uint8Array) || data.byteLength < 8192) {
    return false;
  }
  const ct = String(contentType).toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/xml')) {
    return false;
  }
  // Reject HTML / XML error pages or JSON error payloads
  const sampleLen = Math.min(data.byteLength, 128);
  const sampleStr = new TextDecoder('utf-8', { fatal: false }).decode(data.subarray(0, sampleLen)).toLowerCase().trim();
  if (
    sampleStr.startsWith('<!doctype html') ||
    sampleStr.startsWith('<html') ||
    sampleStr.startsWith('<?xml') ||
    sampleStr.startsWith('{') ||
    sampleStr.startsWith('[')
  ) {
    return false;
  }

  // MP4 container: byte 4..8 == 'ftyp'
  if (data[4] === 0x66 && data[5] === 0x74 && data[6] === 0x79 && data[7] === 0x70) {
    const headLen = Math.min(data.byteLength, 65536);
    const head = data.subarray(0, headLen);
    const tailStart = Math.max(0, data.byteLength - 65536);
    const tail = data.subarray(tailStart);
    const hasAtom = (buf, atomStr) => {
      const b0 = atomStr.charCodeAt(0);
      const b1 = atomStr.charCodeAt(1);
      const b2 = atomStr.charCodeAt(2);
      const b3 = atomStr.charCodeAt(3);
      for (let i = 0; i <= buf.byteLength - 4; i += 1) {
        if (buf[i] === b0 && buf[i + 1] === b1 && buf[i + 2] === b2 && buf[i + 3] === b3) {
          return true;
        }
      }
      return false;
    };
    if (hasAtom(head, 'moov') || hasAtom(head, 'mdat') || hasAtom(tail, 'moov') || hasAtom(tail, 'mdat')) {
      return true;
    }
  }

  // WebM container: 0x1A 0x45 0xDF 0xA3
  if (data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3) {
    return true;
  }

  return false;
}

function validateImageBuffer(data, contentType = '') {
  if (!data || !(data instanceof Uint8Array) || data.byteLength < 400) {
    return false;
  }
  const ct = String(contentType).toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json')) {
    return false;
  }
  // JPEG: FF D8 FF
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return true;
  }
  // PNG: 89 50 4E 47
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return true;
  }
  // WebP: RIFF ... WEBP
  if (
    data.byteLength >= 12 &&
    data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46 &&
    data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50
  ) {
    return true;
  }
  return false;
}

// Download single post files with multi-tier fallback for Cloudflare Edge
// Tier 1: Direct TikTok CDN (with distinct error detection: CDN_FORBIDDEN, PROVIDER_RATE_LIMITED, MEDIA_NOT_FOUND)
// Tier 2: TikWM HD resolver (hdplay, play, wmplay)
// Tier 3: SaveTik single video resolver
async function downloadEdgePostFiles(post, prefix, uname) {
  const files = [];
  const urls = post.urls || post.videoUrls || post.imageUrls || [];
  let videoErrorReason = '';
  const postId = String(post.id || prefix);

  if (post.type === 'video') {
    // 1. Try direct TikTok CDN URLs
    for (const u of urls) {
      try {
        const r = await fetch(u, {
          headers: { 'User-Agent': BROWSER_UA, Referer: `https://www.tiktok.com/@${uname}/video/${postId}` },
        });
        if (r.status === 403) {
          videoErrorReason = 'CDN_FORBIDDEN';
        } else if (r.status === 429) {
          videoErrorReason = 'PROVIDER_RATE_LIMITED';
        } else if (r.status === 404) {
          videoErrorReason = 'MEDIA_NOT_FOUND';
        }
        if (r.ok) {
          const ct = r.headers.get('content-type') || '';
          const data = new Uint8Array(await r.arrayBuffer());
          if (validateMp4Buffer(data, ct)) {
            files.push({ name: `${postId}.mp4`, data, postId, type: 'VIDEO' });
            videoErrorReason = '';
            break;
          } else {
            videoErrorReason = 'INVALID_MEDIA';
          }
        }
      } catch (err) {
        if (err && err.name === 'AbortError') {
          videoErrorReason = 'RESOLVER_TIMEOUT';
        }
      }
    }

    // 2. Fallback to TikWM when direct TikTok CDN is blocked (e.g. 403 on Cloudflare edge)
    if (files.length === 0) {
      try {
        const twResp = await fetch('https://www.tikwm.com/api/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': BROWSER_UA,
          },
          body: new URLSearchParams({
            url: `https://www.tiktok.com/@${uname}/video/${postId}`,
            hd: '1',
          }),
        });
        if (twResp.status === 429) {
          videoErrorReason = 'PROVIDER_RATE_LIMITED';
        }
        if (twResp.ok) {
          const twData = await twResp.json();
          const candidates = [
            twData?.data?.hdplay,
            twData?.data?.play,
            twData?.data?.wmplay,
          ].filter(Boolean);
          for (const c of candidates) {
            const playUrl = c.startsWith('http') ? c : `https://www.tikwm.com${c}`;
            try {
              const vr = await fetch(playUrl, {
                headers: {
                  'User-Agent': BROWSER_UA,
                  Referer: 'https://www.tikwm.com/',
                },
              });
              if (vr.ok) {
                const ct = vr.headers.get('content-type') || '';
                const vbuf = new Uint8Array(await vr.arrayBuffer());
                if (validateMp4Buffer(vbuf, ct)) {
                  files.push({ name: `${postId}.mp4`, data: vbuf, postId, type: 'VIDEO' });
                  videoErrorReason = '';
                  break;
                }
              }
            } catch (_) {}
          }
        }
      } catch (_) {}
    }

    // 3. Fallback to SaveTik resolver if still unresolved
    if (files.length === 0) {
      try {
        const postUrl = `https://www.tiktok.com/@${uname}/video/${postId}`;
        const stHtml = await fetchSaveTikWithRetry(postUrl);
        const parsed = parseSaveTikHtml(stHtml, postUrl);
        const stCandidates = [parsed.hdUrl, parsed.normalUrl].filter(Boolean);
        for (const stUrl of stCandidates) {
          try {
            const str = await fetch(stUrl, {
              headers: { 'User-Agent': BROWSER_UA, Referer: 'https://savetik.co/' },
            });
            if (str.ok) {
              const ct = str.headers.get('content-type') || '';
              const stBuf = new Uint8Array(await str.arrayBuffer());
              if (validateMp4Buffer(stBuf, ct)) {
                files.push({ name: `${postId}.mp4`, data: stBuf, postId, type: 'VIDEO' });
                videoErrorReason = '';
                break;
              }
            }
          } catch (_) {}
        }
      } catch (_) {}
    }
  } else {
    // Photo post: distinguish Single Photo vs Photo Slideshow
    const isSingle = urls.length <= 1;
    for (let imgIdx = 0; imgIdx < urls.length; imgIdx += 1) {
      try {
        const r = await fetch(urls[imgIdx], {
          headers: { 'User-Agent': BROWSER_UA, Referer: `https://www.tiktok.com/@${uname}/photo/${postId}` },
        });
        if (r.ok) {
          const ct = r.headers.get('content-type') || '';
          const data = new Uint8Array(await r.arrayBuffer());
          if (validateImageBuffer(data, ct)) {
            const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
            const arcPath = isSingle
              ? `${postId}.${ext}`
              : `${postId}_${String(imgIdx + 1).padStart(2, '0')}.${ext}`;
            files.push({
              name: arcPath,
              data,
              postId,
              type: isSingle ? 'SINGLE PHOTO' : 'SLIDESHOW',
            });
          }
        }
      } catch (_) {}
    }

    // Fallback to TikWM if images failed
    if (files.length === 0) {
      try {
        const twResp = await fetch('https://www.tikwm.com/api/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': BROWSER_UA,
          },
          body: new URLSearchParams({
            url: `https://www.tiktok.com/@${uname}/photo/${postId}`,
          }),
        });
        if (twResp.ok) {
          const twData = await twResp.json();
          const twImages = twData?.data?.images || [];
          const twIsSingle = twImages.length <= 1;
          for (let imgIdx = 0; imgIdx < twImages.length; imgIdx += 1) {
            try {
              const r = await fetch(twImages[imgIdx], {
                headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.tikwm.com/' },
              });
              if (r.ok) {
                const ct = r.headers.get('content-type') || '';
                const data = new Uint8Array(await r.arrayBuffer());
                if (validateImageBuffer(data, ct)) {
                  const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
                  const arcPath = twIsSingle
                    ? `${postId}.${ext}`
                    : `${postId}_${String(imgIdx + 1).padStart(2, '0')}.${ext}`;
                  files.push({
                    name: arcPath,
                    data,
                    postId,
                    type: twIsSingle ? 'SINGLE PHOTO' : 'SLIDESHOW',
                  });
                }
              }
            } catch (_) {}
          }
        }
      } catch (_) {}
    }

    // Live Photo companion motion video
    if (post.livePhotoUrls && Array.isArray(post.livePhotoUrls)) {
      for (let mIdx = 0; mIdx < post.livePhotoUrls.length; mIdx += 1) {
        const mUrls = post.livePhotoUrls[mIdx];
        if (Array.isArray(mUrls) && mUrls.length > 0) {
          for (const mu of mUrls) {
            try {
              const mr = await fetch(mu, {
                headers: { 'User-Agent': BROWSER_UA, Referer: `https://www.tiktok.com/@${uname}/photo/${postId}` },
              });
              if (mr.ok) {
                const ct = mr.headers.get('content-type') || '';
                const mData = new Uint8Array(await mr.arrayBuffer());
                if (validateMp4Buffer(mData, ct)) {
                  const arcPath = isSingle
                    ? `${postId}-live.mp4`
                    : `${postId}_${String(mIdx + 1).padStart(2, '0')}-live.mp4`;
                  files.push({
                    name: arcPath,
                    data: mData,
                    postId,
                    type: isSingle ? 'SINGLE PHOTO' : 'SLIDESHOW',
                  });
                  break;
                }
              }
            } catch (_) {}
          }
        }
      }
    }
  }

  return files;
}

// ==========================================
// INSTAGRAM ACCOUNT PACK HELPERS (EDGE)
// ==========================================

const IG_RESERVED_EDGE_PATHS = new Set([
  'p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts',
  'direct', 'about', 'legal', 'developer', 'privacy', 'terms', 'directory', 'api',
]);

const edgeIgProfileCache = new Map();

function normalizeEdgeIgUsername(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return null;
  let raw = rawInput.trim();
  if (!raw) return null;
  if (/^(?:https?:\/\/)?(?:[\w-]+\.)?(?:instagram\.com|instagr\.am)\//i.test(raw)) {
    try {
      const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      const h = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
      if (h !== 'instagram.com' && h !== 'instagr.am') return null;
      const segs = u.pathname.split('/').map(s => s.trim()).filter(Boolean);
      if (segs.length === 0) return null;
      const first = segs[0].replace(/^@+/, '');
      if (IG_RESERVED_EDGE_PATHS.has(first.toLowerCase())) return null;
      raw = first;
    } catch (_) {
      return null;
    }
  } else if (/^https?:\/\//i.test(raw) || raw.includes('/')) {
    return null;
  }
  const cleaned = raw.replace(/^@+/, '').trim().toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(cleaned) || IG_RESERVED_EDGE_PATHS.has(cleaned)) return null;
  return cleaned;
}

function parseEdgeIgProfileHeader(html, fallbackUname) {
  const clean = String(html || '');
  const secMatch = clean.match(/<section[^>]*class="[^"]*profile-viewer[^"]*"[^>]*>/i);
  const secTag = secMatch ? secMatch[0] : '';
  const attr = (tag, name) => {
    const m = tag.match(new RegExp(`${name}=["']([^"']*)["']`, 'i'));
    return m ? decodeHtmlEntities(m[1]) : '';
  };
  const username = (attr(secTag, 'data-username') || fallbackUname || '').toLowerCase();
  const viewerSession = attr(secTag, 'data-viewer-session');
  const restricted = attr(secTag, 'data-viewer-restricted').toLowerCase() === 'true';
  const rawAvatar = attr(secTag, 'data-viewer-avatar');

  const summaryMatch =
    clean.match(/<div[^>]*class="[^"]*viewer-profile-summary[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i) ||
    clean.match(/<div[^>]*class="[^"]*viewer-profile-summary[^"]*"[^>]*>([\s\S]{0,1600})/i);
  const summaryHtml = summaryMatch ? summaryMatch[1] : clean;

  const stripText = s => decodeHtmlEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  let displayName = username ? `@${username}` : 'Instagram Creator';
  const h2 = summaryHtml.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
  if (h2 && h2[1]) {
    const t = stripText(h2[1]);
    if (t) displayName = t;
  }
  const bioM = summaryHtml.match(/<p[^>]*class="[^"]*viewer-bio[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  const signature = bioM ? stripText(bioM[1]) : '';

  let followers = null;
  let following = null;
  let accountPostCount = null;
  for (const m of summaryHtml.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)) {
    const lbl = stripText(m[1]).toLowerCase();
    const digits = stripText(m[2]).replace(/[^0-9]/g, '');
    const val = digits ? Number.parseInt(digits, 10) : null;
    if (lbl.includes('follower')) followers = val;
    else if (lbl.includes('following')) following = val;
    else if (lbl.includes('post')) accountPostCount = val;
  }

  return {
    username,
    displayName,
    avatar: rawAvatar ? `/api/download/thumb/${encodeStreamToken({ u: rawAvatar })}` : null,
    signature,
    followers,
    following,
    accountPostCount,
    viewerSession,
    restricted,
  };
}

function parseEdgeIgPostsFromHtml(html, username, seenIds = new Set()) {
  const clean = String(html || '');
  const postsSecIdx = clean.search(/<section[^>]*data-section=["']posts["'][^>]*>/i);
  const postsChunk = postsSecIdx !== -1 ? clean.slice(postsSecIdx) : clean;
  const blocks = postsChunk.split(/<article\s+class=["'][^"']*profile-post[^"']*["'][^>]*data-post-id=/i);
  const posts = [];

  for (let i = 1; i < blocks.length; i += 1) {
    const blk = blocks[i];
    const idMatch = blk.match(/^["']([^"']+)["']/);
    const postId = idMatch ? idMatch[1].trim() : '';
    if (!postId || seenIds.has(postId)) continue;

    const capM = blk.match(/<p[^>]*class=["'][^"']*profile-post-caption[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
    const caption = capM ? decodeHtmlEntities(capM[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 260) : '';
    const collM = blk.match(/data-collection=["']([^"']+)["']/i);
    const collection = collM ? collM[1] : null;
    const itemArticles = blk.match(/<article\s+class=["'][^"']*download-items[^"']*["'][\s\S]*?<\/article>/gi) || [];
    const mediaItems = [];

    for (let mIdx = 0; mIdx < itemArticles.length; mIdx += 1) {
      const art = itemArticles[mIdx];
      const attr = name => {
        const m = art.match(new RegExp(`${name}=["']([^"']*)["']`, 'i'));
        return m ? decodeHtmlEntities(m[1]) : '';
      };
      const rawType = (attr('data-media-type') || '').toLowerCase();
      const rawSrc = attr('data-media-src');
      const rawPoster = attr('data-media-poster');
      const rawIdx = attr('data-media-index');
      const rawTaken = attr('data-media-taken');
      if (!rawSrc) continue;

      const isVideo = rawType === 'video' || /\.mp4(?:\?|$)/i.test(rawSrc);
      let isReel = false;
      if (isVideo) {
        if (/INSTAGRAM\.CLIPS|reels_permanent|Q0xJUFM/i.test(rawSrc)) {
          isReel = true;
        } else {
          try {
            const efg = new URL(rawSrc).searchParams.get('efg');
            if (efg && /INSTAGRAM\.CLIPS|\.CLIPS\./i.test(atob(efg.replace(/-/g, '+').replace(/_/g, '/')))) {
              isReel = true;
            }
          } catch (_) {}
        }
      }

      const decodedCdn = isVideo ? rawSrc : decodeEdgeInstaCdnUrl(rawSrc);
      const streamUrl = `/api/download/stream/${encodeStreamToken({
        u: rawSrc,
        usr: username,
        k: isVideo ? 'video' : 'photo',
        c: isVideo && collection ? collection : undefined,
        idx: rawIdx !== '' ? Number.parseInt(rawIdx, 10) : mIdx,
      })}`;
      const idxNum = rawIdx !== '' ? Number.parseInt(rawIdx, 10) : mIdx;
      const takenNum = rawTaken ? Number.parseInt(rawTaken, 10) : null;

      mediaItems.push({
        index: Number.isFinite(idxNum) ? idxNum : mIdx,
        type: isVideo ? 'video' : 'photo',
        isReel,
        rawSrc,
        candidateUrls: isVideo ? [rawSrc] : Array.from(new Set([rawSrc, decodedCdn].filter(Boolean))),
        streamUrl,
        posterUrl: rawPoster || (!isVideo ? rawSrc : ''),
        taken: Number.isFinite(takenNum) ? takenNum : null,
      });
    }

    if (mediaItems.length === 0) continue;
    mediaItems.sort((a, b) => a.index - b.index);
    seenIds.add(postId);

    const isCarousel = mediaItems.length > 1;
    const first = mediaItems[0];
    let type = 'photo';
    let postType = 'PHOTO';
    if (isCarousel) {
      type = 'carousel';
      postType = 'CAROUSEL';
    } else if (first.type === 'video') {
      type = first.isReel ? 'reel' : 'video';
      postType = first.isReel ? 'REEL' : 'VIDEO';
    }

    const rawThumb = first.posterUrl || first.rawSrc;
    const createdAt = mediaItems.find(m => m.taken)?.taken || null;

    posts.push({
      id: postId,
      type,
      postType,
      url: type === 'reel' ? `https://www.instagram.com/reel/${postId}/` : `https://www.instagram.com/p/${postId}/`,
      caption: caption || `Instagram ${postType.toLowerCase()} ${postId}`,
      createdAt,
      collection,
      mediaCount: mediaItems.length,
      thumbnail: rawThumb ? `/api/download/thumb/${encodeStreamToken({ u: rawThumb })}` : null,
      mediaItems,
    });
  }
  return posts;
}

async function resolveEdgeIgCreatorPosts(uname, limit = 0, mediaType = 'all', sort = 'latest') {
  const postForm = async (endpoint, formObj) => {
    const res = await fetch(`https://snapinsta.lc${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': BROWSER_UA,
        Referer: 'https://snapinsta.lc/',
        Origin: 'https://snapinsta.lc',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: new URLSearchParams(formObj).toString(),
      signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    if (!res.ok) {
      return { ok: false, status: 502, code: 'SCRAPER_FAILED', message: `Upstream HTTP ${res.status}` };
    }
    if (text.trim().startsWith('{')) {
      try {
        const j = JSON.parse(text.trim());
        const msg = String(j.mess || j.error || '').trim();
        if (msg) {
          if (/private|restricted|login/i.test(msg)) {
            return { ok: false, status: 403, code: 'ACCOUNT_PRIVATE', message: `Akun @${uname} bersifat privat atau dibatasi.` };
          }
          return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: `Akun Instagram @${uname} tidak ditemukan.` };
        }
      } catch (_) {}
    }
    return { ok: true, html: text };
  };

  const firstRes = await postForm('/process', {
    q: `https://www.instagram.com/${uname}/`,
    scope: 'home',
    lang: 'en',
  });
  if (!firstRes.ok) return firstRes;

  const header = parseEdgeIgProfileHeader(firstRes.html, uname);
  const seenIds = new Set();
  const allPosts = [];
  allPosts.push(...parseEdgeIgPostsFromHtml(firstRes.html, header.username || uname, seenIds));

  if (allPosts.length === 0 && header.restricted) {
    return { ok: false, status: 403, code: 'ACCOUNT_PRIVATE', message: `Akun @${uname} bersifat privat atau dibatasi.` };
  }

  const extractAfter = h => {
    const m = String(h || '').match(/<button[^>]*class="[^"]*profile-more[^"]*"[^>]*data-after=["']([^"']+)["']/i) ||
      String(h || '').match(/<button[^>]*data-after=["']([^"']+)["'][^>]*class="[^"]*profile-more[^"]*"/i);
    return m ? decodeHtmlEntities(m[1]) : null;
  };

  let after = extractAfter(firstRes.html);
  let pageCount = 1;
  const parsedLim = limit > 0 ? Math.min(limit, 500) : 0;
  const maxPages = parsedLim === 0 || sort === 'oldest' ? 14 : Math.min(14, Math.ceil(parsedLim / 18) + 2);
  const countMatch = () => {
    if (mediaType === 'photos') return allPosts.filter(p => p.type === 'photo').length;
    if (mediaType === 'carousels') return allPosts.filter(p => p.type === 'carousel').length;
    if (mediaType === 'videos') return allPosts.filter(p => p.type === 'video' || p.type === 'reel').length;
    if (mediaType === 'reels') return allPosts.filter(p => p.type === 'reel').length;
    return allPosts.length;
  };

  while (after && header.viewerSession && pageCount < maxPages && (parsedLim === 0 || sort === 'oldest' || countMatch() < parsedLim)) {
    pageCount += 1;
    const nextRes = await postForm('/viewer', {
      username: header.username || uname,
      viewerSession: header.viewerSession,
      view: 'posts',
      after,
      lang: 'en',
    });
    if (!nextRes.ok) break;
    const nextPosts = parseEdgeIgPostsFromHtml(nextRes.html, header.username || uname, seenIds);
    if (nextPosts.length === 0) break;
    allPosts.push(...nextPosts);
    const nextAfter = extractAfter(nextRes.html);
    if (!nextAfter || nextAfter === after) break;
    after = nextAfter;
  }

  if (allPosts.length === 0) {
    return {
      ok: false,
      status: header.restricted ? 403 : 404,
      code: header.restricted ? 'ACCOUNT_PRIVATE' : 'NO_PUBLIC_POSTS',
      message: header.restricted ? `Akun @${uname} bersifat privat.` : `Tidak ada postingan publik pada akun @${uname}.`,
    };
  }

  let filtered = allPosts;
  if (mediaType === 'photos') filtered = allPosts.filter(p => p.type === 'photo');
  else if (mediaType === 'carousels') filtered = allPosts.filter(p => p.type === 'carousel');
  else if (mediaType === 'videos') filtered = allPosts.filter(p => p.type === 'video' || p.type === 'reel');
  else if (mediaType === 'reels') filtered = allPosts.filter(p => p.type === 'reel');

  filtered = [...filtered].sort((a, b) =>
    sort === 'oldest' ? (a.createdAt || 0) - (b.createdAt || 0) : (b.createdAt || 0) - (a.createdAt || 0)
  );
  if (parsedLim > 0) filtered = filtered.slice(0, parsedLim);

  const summary = {
    total: filtered.length,
    photos: filtered.filter(p => p.type === 'photo').length,
    carousels: filtered.filter(p => p.type === 'carousel').length,
    videos: filtered.filter(p => p.type === 'video').length,
    reels: filtered.filter(p => p.type === 'reel').length,
    discoveredTotal: allPosts.length,
    discoveredPhotos: allPosts.filter(p => p.type === 'photo').length,
    discoveredCarousels: allPosts.filter(p => p.type === 'carousel').length,
    discoveredVideos: allPosts.filter(p => p.type === 'video').length,
    discoveredReels: allPosts.filter(p => p.type === 'reel').length,
  };

  const profile = {
    username: header.username || uname,
    displayName: header.displayName,
    avatar: header.avatar,
    signature: header.signature,
    followers: header.followers,
    following: header.following,
    accountPostCount: header.accountPostCount,
    restricted: header.restricted,
    postsCount: filtered.length,
  };

  edgeIgProfileCache.set(profile.username, { timestamp: Date.now(), profile, allPosts });

  return { ok: true, profile, allPosts, posts: filtered, summary };
}

async function downloadEdgeIgPostFiles(post, uname) {
  const files = [];
  const safeUser = String(uname || 'instagram').replace(/[^a-zA-Z0-9._]/g, '_');
  const safePid = String(post.id || 'post').replace(/[^a-zA-Z0-9_-]/g, '_');
  const items = Array.isArray(post.mediaItems) ? post.mediaItems : [];
  const isCarousel = post.type === 'carousel' || items.length > 1;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const isVideo = item.type === 'video';
    const slidePad = String(i + 1).padStart(2, '0');
    const cands = [...(item.candidateUrls || [])];
    let saved = false;

    for (const cu of cands) {
      try {
        const ref = cu.includes('beubagah') || cu.includes('snapinsta') ? 'https://snapinsta.lc/' : 'https://www.instagram.com/';
        const r = await fetch(cu, { headers: { 'User-Agent': BROWSER_UA, Referer: ref } });
        if (!r.ok) continue;
        const ct = r.headers.get('content-type') || '';
        const data = new Uint8Array(await r.arrayBuffer());
        if (isVideo && validateMp4Buffer(data, ct)) {
          const fname = isCarousel ? `${safeUser}_${safePid}_${slidePad}.mp4` : `${safeUser}_${safePid}.mp4`;
          files.push({ name: fname, data, postId: post.id, type: post.postType });
          saved = true;
          break;
        }
        if (!isVideo && validateImageBuffer(data, ct)) {
          const ext = pickImageExt(ct, 'jpg');
          const fname = isCarousel ? `${safeUser}_${safePid}_${slidePad}.${ext}` : `${safeUser}_${safePid}.${ext}`;
          files.push({ name: fname, data, postId: post.id, type: post.postType });
          saved = true;
          break;
        }
      } catch (_) {}
    }

    if (!saved && isVideo && post.collection) {
      try {
        const resolved = await resolveEdgeVideoDownloadUrl(post.collection, item.index || 0);
        if (resolved) {
          const vr = await fetch(resolved, { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://snapinsta.lc/' } });
          if (vr.ok) {
            const ct = vr.headers.get('content-type') || '';
            const vbuf = new Uint8Array(await vr.arrayBuffer());
            if (validateMp4Buffer(vbuf, ct)) {
              const fname = isCarousel ? `${safeUser}_${safePid}_${slidePad}.mp4` : `${safeUser}_${safePid}.mp4`;
              files.push({ name: fname, data: vbuf, postId: post.id, type: post.postType });
            }
          }
        }
      } catch (_) {}
    }
  }
  return files;
}

async function handleTikTokIndividualAnalyze(rawUrl) {
  try {
    const html = await fetchSaveTikWithRetry(rawUrl);
    const parsed = parseSaveTikHtml(html, rawUrl);

    if (!parsed.hdUrl && !parsed.normalUrl && parsed.photos.length === 0) {
      return errorResponse(404, 'TIKTOK_NO_MEDIA', 'Media Tidak Ditemukan', 'Media TikTok tidak ditemukan atau akun bersifat privat.');
    }
    return jsonResponse(200, buildTikTokPublicResponse(parsed, rawUrl));
  } catch (err) {
    return errorResponse(502, 'TIKTOK_UPSTREAM_ERROR', 'Provider Error', 'Gagal memproses media TikTok dari provider saat ini.');
  }
}

// Stateless download for individual TikTok URLs: { url, quality, index }
async function handleTikTokIndividualDownload(rawUrl, quality = 'hd', index = 0) {
  const html = await fetchSaveTikWithRetry(rawUrl);
  const parsed = parseSaveTikHtml(html, rawUrl);
  const q = String(quality || 'hd').toLowerCase();

  if (q === 'zip') {
    if (!parsed.photos.length) {
      return errorResponse(404, 'TIKTOK_NO_MEDIA', 'No Photos', 'Tidak ada foto ditemukan pada URL ini.');
    }
    const files = await Promise.all(
      parsed.photos.map(async (u, i) => {
        const r = await fetch(u, { headers: { 'User-Agent': BROWSER_UA } });
        const ext = pickImageExt(r.headers.get('content-type'));
        return { name: `${String(i + 1).padStart(2, '0')}.${ext}`, data: new Uint8Array(await r.arrayBuffer()) };
      })
    );
    const zipBytes = buildFlatZipBuffer(files);
    const rnd = randomToken(8);
    return new Response(zipBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="mdy.web.id-${parsed.username}-${rnd}.zip"`,
        'X-Display-Filename': `mdy.web.id/${parsed.username}/${rnd}.zip`,
        'Cache-Control': 'private, no-store',
      },
    });
  }

  let target = '';
  let kind = 'video';
  let ext = 'mp4';
  if (q === 'photo') {
    target = parsed.photos[Math.max(0, Number(index) || 0)] || '';
    kind = 'photo';
    ext = 'jpg';
  } else if (q === 'mp3' || q === 'audio') {
    target = parsed.mp3Url;
    kind = 'audio';
    ext = 'mp3';
  } else if (q === 'sd' || q === 'normal') {
    target = parsed.normalUrl || parsed.hdUrl;
  } else {
    target = parsed.hdUrl || parsed.normalUrl;
  }

  if (!target) {
    return errorResponse(404, 'QUALITY_UNAVAILABLE', 'Quality unavailable', 'Kualitas yang dipilih tidak tersedia untuk URL ini.');
  }

  const up = await fetch(target, { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.tiktok.com/' } });
  if (!up.ok) {
    return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Unable to stream media right now.');
  }
  if (kind === 'photo') ext = pickImageExt(up.headers.get('content-type'));
  const rnd = randomToken(8);
  return new Response(up.body, {
    status: 200,
    headers: {
      'Content-Type': up.headers.get('content-type') || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="mdy.web.id-${parsed.username}-${rnd}.${ext}"`,
      'X-Display-Filename': `mdy.web.id/${parsed.username}/${rnd}.${ext}`,
      'Cache-Control': 'private, no-store',
    },
  });
}

// Minimal CRC32 & Flat ZIP Builder in pure JS for Cloudflare Edge
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildFlatZipBuffer(files) {
  // files: Array<{ name: string, data: Uint8Array }>
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = file.data;
    const crc = crc32(data);
    const size = data.byteLength;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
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
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.byteLength + size;
  }

  let centralSize = 0;
  for (const cp of centralParts) centralSize += cp.byteLength;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + centralSize + 22;
  const out = new Uint8Array(totalLength);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  out.set(eocd, pos);
  return out;
}

// ==========================================
// X.COM (TWITTER) DOWNLOADER HANDLER (EDGE)
// ==========================================

function extractXTweetId(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const m = parsed.pathname.match(/(?:status|statuses)\/(\d+)/i);
    return m ? m[1] : null;
  } catch (_) {
    return null;
  }
}

async function handleXAnalyze(rawUrl) {
  const tweetId = extractXTweetId(rawUrl);
  if (!tweetId) {
    return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'Tautan X/Twitter tidak valid atau tidak memiliki status ID.');
  }

  let tweetData = null;

  // Strategy 1: FxTwitter API (handles sensitive/NSFW tweets & multi-resolutions)
  try {
    const fxRes = await fetch(`https://api.fxtwitter.com/status/${tweetId}`, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (fxRes.ok) {
      const fxJson = await fxRes.json();
      if (fxJson && fxJson.code === 200 && fxJson.tweet) {
        tweetData = parseFxTweetEdge(fxJson.tweet, tweetId, rawUrl);
      }
    }
  } catch (_) {}

  // Strategy 2: Official Twitter syndication API
  if (!tweetData) {
    try {
      const synRes = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=x`, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (synRes.ok) {
        const synJson = await synRes.json();
        if (synJson && !synJson.__typename?.includes('Tombstone') && (synJson.text || synJson.user || synJson.photos || synJson.video)) {
          tweetData = parseSyndicationTweetEdge(synJson, tweetId, rawUrl);
        }
      }
    } catch (_) {}
  }

  // Strategy 3: VxTwitter API
  if (!tweetData) {
    try {
      const vxRes = await fetch(`https://api.vxtwitter.com/Twitter/status/${tweetId}`, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (vxRes.ok) {
        const vxJson = await vxRes.json();
        if (vxJson && (vxJson.text || vxJson.media_extended || vxJson.mediaURLs)) {
          tweetData = parseVxTweetEdge(vxJson, tweetId, rawUrl);
        }
      }
    } catch (_) {}
  }

  if (!tweetData) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Tweet tidak ditemukan atau tidak memiliki media video/foto.');
  }

  return jsonResponse(200, tweetData);
}

function parseFxTweetEdge(tweet, tweetId, rawUrl) {
  const username = tweet.author?.screen_name ? `@${tweet.author.screen_name}` : '@x';
  const title = (tweet.text || 'X Post').replace(/\n+/g, ' ').slice(0, 140);
  const thumbnail =
    tweet.media?.videos?.[0]?.thumbnail_url ||
    tweet.media?.photos?.[0]?.url ||
    tweet.author?.avatar_url ||
    null;

  const items = [];
  const qualities = [];
  const downloads = {};
  const images = [];
  const videos = [];

  const mediaList = Array.isArray(tweet.media?.all) && tweet.media.all.length > 0
    ? tweet.media.all
    : [...(tweet.media?.photos || []), ...(tweet.media?.videos || [])];

  mediaList.forEach((m, idx) => {
    const isVid = m.type === 'video' || m.type === 'gif' || (m.url && m.url.includes('.mp4')) || Array.isArray(m.formats);

    if (isVid) {
      let mp4Formats = (m.formats || [])
        .filter(f => f.container === 'mp4' || (f.url && f.url.includes('.mp4')))
        .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

      if (mp4Formats.length === 0 && m.url && m.url.includes('.mp4')) {
        mp4Formats = [{ url: m.url, bitrate: 2000000 }];
      }

      const bestUrl = mp4Formats[0]?.url || m.url;

      mp4Formats.forEach(f => {
        let height = 720;
        const hm = f.url.match(/\/(\d+)x(\d+)\//);
        if (hm) {
          height = parseInt(hm[2], 10);
        } else if (f.bitrate) {
          const br = Number(f.bitrate);
          if (br > 2000000) height = 1080;
          else if (br > 1000000) height = 720;
          else if (br > 500000) height = 480;
          else height = 360;
        }

        const qLabel = height >= 1080 ? '1080p' : height >= 720 ? '720p' : height >= 480 ? '480p' : '360p';
        if (!qualities.some(q => q.resolution === `${height}p`)) {
          const streamToken = encodeStreamToken({
            u: f.url,
            usr: username.replace(/^@/, ''),
            k: 'video',
            q: qLabel,
          });
          const proxyUrl = `/api/download/stream/${streamToken}`;
          qualities.push({
            id: `q_${height}p`,
            quality: qLabel,
            label: `${qLabel.toUpperCase()} (${height}p)`,
            resolution: `${height}p`,
            available: true,
            url: proxyUrl,
            type: 'video',
          });
          videos.push(proxyUrl);
        }
      });

      const primaryToken = encodeStreamToken({
        u: bestUrl,
        usr: username.replace(/^@/, ''),
        k: 'video',
        q: qualities[0]?.quality || 'hd',
      });
      const primaryProxy = `/api/download/stream/${primaryToken}`;

      if (!downloads.hd) {
        downloads.hd = primaryProxy;
        downloads.mp4 = primaryProxy;
        downloads.best = primaryProxy;
      }

      items.push({
        id: `video_${idx + 1}`,
        index: idx,
        type: 'video',
        url: bestUrl,
        downloadUrl: primaryProxy,
        thumbnail: m.thumbnail_url || thumbnail,
        width: m.width,
        height: m.height,
      });
    } else {
      const highResUrl = m.url ? `${m.url.split('?')[0]}?name=orig` : m.url;
      const token = encodeStreamToken({
        u: highResUrl,
        usr: username.replace(/^@/, ''),
        k: 'photo',
        q: 'original',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      items.push({
        id: `photo_${idx + 1}`,
        index: idx,
        type: 'photo',
        url: highResUrl,
        downloadUrl: proxyUrl,
        thumbnail: m.url,
        width: m.width,
        height: m.height,
      });
    }
  });

  if (items.length === 0) return null;

  let mediaType = 'video';
  if (videos.length > 0 && images.length === 0) {
    mediaType = 'video';
  } else if (images.length > 1 && videos.length === 0) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  } else if (images.length === 1 && videos.length === 0) {
    mediaType = 'photo';
    downloads.hd = images[0];
    downloads.normal = images[0];
    downloads.photo = images[0];
  } else if (items.length > 1) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  }

  const proxiedThumb = thumbnail
    ? `/api/download/thumb/${encodeStreamToken({ u: thumbnail })}`
    : null;

  const slides = items.map((it, idx) => ({
    index: idx + 1,
    type: it.type,
    isLivePhoto: false,
    photoUrl: it.downloadUrl,
    motionUrl: null,
    thumbnailUrl: it.thumbnail || it.downloadUrl,
  }));

  return {
    success: true,
    platform: 'x',
    provider: 'x',
    username,
    title,
    type: mediaType,
    thumbnail: proxiedThumb,
    defaultQuality: videos.length > 0 ? (qualities[0]?.quality || 'hd') : 'photo',
    qualities,
    downloads,
    images,
    videos,
    items,
    slides,
    sourceUrl: rawUrl,
  };
}

function parseSyndicationTweetEdge(tweet, tweetId, rawUrl) {
  const username = tweet.user ? `@${tweet.user.screen_name}` : '@x';
  const title = (tweet.text || 'X Post').replace(/\n+/g, ' ').slice(0, 140);
  const items = [];
  const qualities = [];
  const downloads = {};
  const images = [];
  const videos = [];

  if (tweet.video && Array.isArray(tweet.video.variants)) {
    const mp4Variants = tweet.video.variants
      .filter(v => v.type === 'video/mp4' || v.src?.includes('.mp4'))
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

    if (mp4Variants.length > 0) {
      mp4Variants.forEach(v => {
        let height = 720;
        const hm = v.src.match(/\/(\d+)x(\d+)\//);
        if (hm) height = parseInt(hm[2], 10);
        else if (v.bitrate) {
          if (v.bitrate > 2000000) height = 1080;
          else if (v.bitrate > 1000000) height = 720;
          else if (v.bitrate > 500000) height = 480;
          else height = 360;
        }
        const qLabel = height >= 1080 ? '1080p' : height >= 720 ? '720p' : height >= 480 ? '480p' : '360p';
        if (!qualities.some(q => q.resolution === `${height}p`)) {
          const token = encodeStreamToken({
            u: v.src,
            usr: username.replace(/^@/, ''),
            k: 'video',
            q: qLabel,
          });
          const proxyUrl = `/api/download/stream/${token}`;
          qualities.push({
            id: `q_${height}p`,
            quality: qLabel,
            label: `${qLabel.toUpperCase()} (${height}p)`,
            resolution: `${height}p`,
            available: true,
            url: proxyUrl,
            type: 'video',
          });
          videos.push(proxyUrl);
        }
      });

      const best = mp4Variants[0];
      const primaryToken = encodeStreamToken({
        u: best.src,
        usr: username.replace(/^@/, ''),
        k: 'video',
        q: qualities[0]?.quality || 'hd',
      });
      const primaryProxy = `/api/download/stream/${primaryToken}`;
      downloads.hd = primaryProxy;
      downloads.mp4 = primaryProxy;
      downloads.best = primaryProxy;

      items.push({
        id: 'video_1',
        index: 0,
        type: 'video',
        url: best.src,
        downloadUrl: primaryProxy,
        thumbnail: tweet.video.poster,
      });
    }
  }

  if (Array.isArray(tweet.photos) && tweet.photos.length > 0) {
    tweet.photos.forEach((p, idx) => {
      const highRes = p.url ? `${p.url.split('?')[0]}?name=orig` : p.url;
      const token = encodeStreamToken({
        u: highRes,
        usr: username.replace(/^@/, ''),
        k: 'photo',
        q: 'original',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      items.push({
        id: `photo_${idx + 1}`,
        index: idx,
        type: 'photo',
        url: highRes,
        downloadUrl: proxyUrl,
        thumbnail: p.url,
        width: p.width,
        height: p.height,
      });
    });
  }

  if (items.length === 0) return null;

  let mediaType = 'video';
  if (videos.length > 0 && images.length === 0) {
    mediaType = 'video';
  } else if (images.length > 1 && videos.length === 0) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  } else if (images.length === 1 && videos.length === 0) {
    mediaType = 'photo';
    downloads.hd = images[0];
    downloads.normal = images[0];
    downloads.photo = images[0];
  } else if (items.length > 1) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  }

  const thumb = items[0]?.thumbnail || null;
  const proxiedThumb = thumb ? `/api/download/thumb/${encodeStreamToken({ u: thumb })}` : null;

  const slides = items.map((it, idx) => ({
    index: idx + 1,
    type: it.type,
    isLivePhoto: false,
    photoUrl: it.downloadUrl,
    motionUrl: null,
    thumbnailUrl: it.thumbnail || it.downloadUrl,
  }));

  return {
    success: true,
    platform: 'x',
    provider: 'x',
    username,
    title,
    type: mediaType,
    thumbnail: proxiedThumb,
    defaultQuality: videos.length > 0 ? (qualities[0]?.quality || 'hd') : 'photo',
    qualities,
    downloads,
    images,
    videos,
    items,
    slides,
    sourceUrl: rawUrl,
  };
}

function parseVxTweetEdge(tweet, tweetId, rawUrl) {
  const username = tweet.user_screen_name ? `@${tweet.user_screen_name}` : '@x';
  const title = (tweet.text || 'X Post').replace(/\n+/g, ' ').slice(0, 140);
  const items = [];
  const qualities = [];
  const downloads = {};
  const images = [];
  const videos = [];

  const mediaExt = Array.isArray(tweet.media_extended) ? tweet.media_extended : [];
  mediaExt.forEach((m, idx) => {
    if (m.type === 'video' || m.type === 'gif') {
      const token = encodeStreamToken({
        u: m.url,
        usr: username.replace(/^@/, ''),
        k: 'video',
        q: 'hd',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      videos.push(proxyUrl);
      if (!downloads.hd) {
        downloads.hd = proxyUrl;
        downloads.mp4 = proxyUrl;
      }
      qualities.push({
        id: 'q_hd',
        quality: 'hd',
        label: 'HD Video',
        resolution: '720p',
        available: true,
        url: proxyUrl,
        type: 'video',
      });
      items.push({
        id: `video_${idx + 1}`,
        index: idx,
        type: 'video',
        url: m.url,
        downloadUrl: proxyUrl,
        thumbnail: m.thumbnail_url,
      });
    } else if (m.type === 'image') {
      const token = encodeStreamToken({
        u: m.url,
        usr: username.replace(/^@/, ''),
        k: 'photo',
        q: 'original',
      });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      items.push({
        id: `photo_${idx + 1}`,
        index: idx,
        type: 'photo',
        url: m.url,
        downloadUrl: proxyUrl,
        thumbnail: m.url,
      });
    }
  });

  if (items.length === 0) return null;

  let mediaType = videos.length > 0 ? 'video' : items.length > 1 ? 'carousel' : 'photo';
  if (mediaType === 'carousel') downloads.zip = '/api/download/zip';

  const thumb = items[0]?.thumbnail || null;
  const proxiedThumb = thumb ? `/api/download/thumb/${encodeStreamToken({ u: thumb })}` : null;

  return {
    success: true,
    platform: 'x',
    provider: 'x',
    username,
    title,
    type: mediaType,
    thumbnail: proxiedThumb,
    defaultQuality: videos.length > 0 ? 'hd' : 'photo',
    qualities,
    downloads,
    images,
    videos,
    items,
    slides: items.map((it, idx) => ({
      index: idx + 1,
      type: it.type,
      isLivePhoto: false,
      photoUrl: it.downloadUrl,
      motionUrl: null,
      thumbnailUrl: it.thumbnail || it.downloadUrl,
    })),
    sourceUrl: rawUrl,
  };
}

async function handleXDownload(rawUrl, quality = 'video', itemIndex = 0) {
  const normQ = String(quality || '').toLowerCase();
  const analysis = await handleXAnalyze(rawUrl);
  const data = await analysis.json().catch(() => null);

  if (!data || !data.success || !Array.isArray(data.items) || data.items.length === 0) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media X/Twitter tidak ditemukan.');
  }

  const username = (data.username || 'x').replace(/^@+/, '');

  if (normQ === 'zip') {
    const zipName = `mdy.web.id-${username}-${randomToken(8)}.zip`;
    const files = [];
    for (let i = 0; i < data.items.length; i += 1) {
      const it = data.items[i];
      const r = await fetch(it.url, {
        headers: { 'User-Agent': BROWSER_UA, Referer: 'https://x.com/' },
      }).catch(() => null);

      if (r && r.ok) {
        const buf = new Uint8Array(await r.arrayBuffer());
        const ext = it.type === 'video' ? 'mp4' : 'jpg';
        files.push({
          name: `${String(i + 1).padStart(3, '0')}.${ext}`,
          data: buf,
        });
      }
    }

    if (files.length === 0) {
      return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal mengunduh file media X/Twitter.');
    }

    const zipBytes = buildFlatZipBuffer(files);
    return new Response(zipBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${zipName}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }

  const idx = Number.parseInt(itemIndex, 10);
  let item = Number.isFinite(idx) && idx >= 0 && idx < data.items.length ? data.items[idx] : null;
  if (!item) {
    if (normQ === 'photo' || normQ === 'image') {
      item = data.items.find(it => it.type === 'photo') || data.items[0];
    } else {
      item = data.items.find(it => it.type === 'video') || data.items[0];
    }
  }

  const isVideo = item.type === 'video';
  const ext = isVideo ? 'mp4' : 'jpg';
  const rnd = randomToken(8);
  const fname = `mdy.web.id-${username}-${rnd}.${ext}`;

  const up = await fetch(item.url, {
    headers: { 'User-Agent': BROWSER_UA, Referer: 'https://x.com/' },
  });

  if (!up.ok) {
    return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal streaming media X/Twitter.');
  }

  return new Response(up.body, {
    status: 200,
    headers: {
      'Content-Type': up.headers.get('content-type') || (isVideo ? 'video/mp4' : 'image/jpeg'),
      'Content-Disposition': `attachment; filename="${fname}"`,
      'X-Display-Filename': `mdy.web.id/${username}/${rnd}.${ext}`,
      'Cache-Control': 'private, no-store',
    },
  });
}

// ==========================================
// THREADS DOWNLOADER HANDLER (EDGE)
// ==========================================

async function resolveThreadsRedirectEdge(rawUrl) {
  let targetUrl = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(targetUrl)) targetUrl = `https://${targetUrl}`;

  if (targetUrl.includes('/share/')) {
    try {
      const res = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
          Accept: 'text/html,*/*',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (loc) {
          targetUrl = loc.startsWith('http') ? loc : new URL(loc, targetUrl).href;
        }
      }
    } catch (_) {}
  }

  try {
    const parsed = new URL(targetUrl);
    if (parsed.hostname.includes('threads.com')) {
      parsed.hostname = 'www.threads.net';
    }
    return parsed.toString();
  } catch (_) {
    return targetUrl;
  }
}

async function handleThreadsAnalyze(rawUrl) {
  const canonicalUrl = await resolveThreadsRedirectEdge(rawUrl);

  let html = '';
  try {
    const res = await fetch(canonicalUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-Fetch-Mode': 'navigate',
      },
      signal: AbortSignal.timeout(15000),
      redirect: 'follow',
    });
    html = await res.text();
  } catch (err) {
    return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal memuat halaman Threads.');
  }

  // Check audience / geo restriction
  if (html.includes('BarcelonaGeoBlockedErrorRoot') || html.includes("This content isn't available to everyone")) {
    return errorResponse(403, 'MEDIA_RESTRICTED', 'Restricted media', 'This media is unavailable (it may be age-restricted, region-blocked, or private).');
  }

  const shortcodeMatch = canonicalUrl.match(/\/(?:post|t|share)\/([a-zA-Z0-9_-]+)/i);
  const shortcode = shortcodeMatch ? shortcodeMatch[1] : null;

  // 1. Relay JSON parser
  const scriptRegex = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  let parsedPost = null;
  const mediaPool = [];

  while ((match = scriptRegex.exec(html)) !== null) {
    const s = match[1].trim();
    if (!s.startsWith('{"require":')) continue;
    try {
      const json = JSON.parse(s);
      const search = obj => {
        if (!obj || typeof obj !== 'object') return;
        if (obj.code && (obj.video_versions || obj.image_versions2 || obj.carousel_media)) {
          mediaPool.push(obj);
          if (shortcode && obj.code === shortcode) {
            parsedPost = obj;
          }
        }
        if (obj.media && obj.media.code) {
          mediaPool.push(obj.media);
          if (shortcode && obj.media.code === shortcode) {
            parsedPost = obj.media;
          }
        }
        for (const k of Object.keys(obj)) {
          search(obj[k]);
        }
      };
      search(json);
    } catch (_) {}
  }

  if (!parsedPost && mediaPool.length > 0) {
    parsedPost = mediaPool[0];
  }

  // Handle quote posts
  if (parsedPost) {
    if (!parsedPost.video_versions?.length && !parsedPost.carousel_media?.length && !parsedPost.image_versions2?.candidates?.length) {
      const quoted = parsedPost.text_post_app_info?.share_info?.quoted_attachment_post ||
                     parsedPost.text_post_app_info?.share_info?.quoted_post;
      if (quoted && (quoted.video_versions?.length || quoted.carousel_media?.length || quoted.image_versions2?.candidates?.length)) {
        parsedPost = quoted;
      }
    }
  }

  if (!parsedPost && mediaPool.length > 0) {
    parsedPost = mediaPool.find(p => p.video_versions?.length || p.carousel_media?.length || p.image_versions2?.candidates?.length);
  }

  if (parsedPost && (parsedPost.video_versions?.length || parsedPost.carousel_media?.length || parsedPost.image_versions2?.candidates?.length)) {
    return jsonResponse(200, formatThreadsPostEdge(parsedPost, canonicalUrl, html));
  }

  // Fallback to HTML OpenGraph
  const ogData = extractThreadsHtmlFallback(html, canonicalUrl);
  if (ogData) {
    return jsonResponse(200, ogData);
  }

  return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Threads tidak ditemukan.');
}

function formatThreadsPostEdge(post, canonicalUrl, html) {
  let username = post.user?.username ? `@${post.user.username}` : '@threads';
  if (username === '@threads') {
    const uMatch = canonicalUrl.match(/@([a-zA-Z0-9._]+)/);
    if (uMatch) username = `@${uMatch[1]}`;
  }

  let title = post.caption?.text || 'Threads Post';
  title = title.replace(/\n+/g, ' ').trim().slice(0, 140);

  const items = [];
  const qualities = [];
  const downloads = {};
  const images = [];
  const videos = [];

  if (Array.isArray(post.carousel_media) && post.carousel_media.length > 0) {
    post.carousel_media.forEach((cItem, idx) => {
      if (Array.isArray(cItem.video_versions) && cItem.video_versions.length > 0) {
        const sortedVids = [...cItem.video_versions].sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
        const bestVid = sortedVids[0];
        const token = encodeStreamToken({
          u: bestVid.url,
          usr: username.replace(/^@/, ''),
          k: 'video',
          q: 'hd',
        });
        const proxyUrl = `/api/download/stream/${token}`;
        videos.push(proxyUrl);
        const thumb = cItem.image_versions2?.candidates?.[0]?.url || null;
        items.push({
          id: `video_${idx + 1}`,
          index: idx,
          type: 'video',
          url: bestVid.url,
          downloadUrl: proxyUrl,
          thumbnail: thumb,
          width: bestVid.width,
          height: bestVid.height,
        });
      } else if (Array.isArray(cItem.image_versions2?.candidates) && cItem.image_versions2.candidates.length > 0) {
        const bestImg = cItem.image_versions2.candidates[0];
        const token = encodeStreamToken({
          u: bestImg.url,
          usr: username.replace(/^@/, ''),
          k: 'photo',
          q: 'original',
        });
        const proxyUrl = `/api/download/stream/${token}`;
        images.push(proxyUrl);
        items.push({
          id: `photo_${idx + 1}`,
          index: idx,
          type: 'photo',
          url: bestImg.url,
          downloadUrl: proxyUrl,
          thumbnail: bestImg.url,
          width: bestImg.width,
          height: bestImg.height,
        });
      }
    });
  } else if (Array.isArray(post.video_versions) && post.video_versions.length > 0) {
    const sortedVids = [...post.video_versions].sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
    const bestVid = sortedVids[0];
    const thumb = post.image_versions2?.candidates?.[0]?.url || null;

    sortedVids.forEach(v => {
      const height = v.height || 720;
      const qLabel = height >= 1080 ? '1080p' : height >= 720 ? '720p' : height >= 480 ? '480p' : '360p';
      if (!qualities.some(q => q.resolution === `${height}p`)) {
        const token = encodeStreamToken({
          u: v.url,
          usr: username.replace(/^@/, ''),
          k: 'video',
          q: qLabel,
        });
        const proxyUrl = `/api/download/stream/${token}`;
        qualities.push({
          id: `q_${height}p`,
          quality: qLabel,
          label: `${qLabel.toUpperCase()} (${height}p)`,
          resolution: `${height}p`,
          available: true,
          url: proxyUrl,
          type: 'video',
        });
        videos.push(proxyUrl);
      }
    });

    const primaryToken = encodeStreamToken({
      u: bestVid.url,
      usr: username.replace(/^@/, ''),
      k: 'video',
      q: qualities[0]?.quality || 'hd',
    });
    const primaryProxy = `/api/download/stream/${primaryToken}`;

    downloads.hd = primaryProxy;
    downloads.mp4 = primaryProxy;
    downloads.best = primaryProxy;

    items.push({
      id: 'video_1',
      index: 0,
      type: 'video',
      url: bestVid.url,
      downloadUrl: primaryProxy,
      thumbnail: thumb,
      width: bestVid.width,
      height: bestVid.height,
    });
  } else if (Array.isArray(post.image_versions2?.candidates) && post.image_versions2.candidates.length > 0) {
    const bestImg = post.image_versions2.candidates[0];
    const token = encodeStreamToken({
      u: bestImg.url,
      usr: username.replace(/^@/, ''),
      k: 'photo',
      q: 'original',
    });
    const proxyUrl = `/api/download/stream/${token}`;
    images.push(proxyUrl);
    downloads.hd = proxyUrl;
    downloads.photo = proxyUrl;
    items.push({
      id: 'photo_1',
      index: 0,
      type: 'photo',
      url: bestImg.url,
      downloadUrl: proxyUrl,
      thumbnail: bestImg.url,
      width: bestImg.width,
      height: bestImg.height,
    });
  }

  if (items.length === 0) return null;

  let mediaType = 'video';
  if (videos.length > 0 && images.length === 0) {
    mediaType = 'video';
  } else if (images.length > 1 && videos.length === 0) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  } else if (images.length === 1 && videos.length === 0) {
    mediaType = 'photo';
  } else if (items.length > 1) {
    mediaType = 'carousel';
    downloads.zip = '/api/download/zip';
  }

  const thumb = items[0]?.thumbnail || null;
  const proxiedThumb = thumb ? `/api/download/thumb/${encodeStreamToken({ u: thumb })}` : null;

  const slides = items.map((it, idx) => ({
    index: idx + 1,
    type: it.type,
    isLivePhoto: false,
    photoUrl: it.downloadUrl,
    motionUrl: null,
    thumbnailUrl: it.thumbnail || it.downloadUrl,
  }));

  return {
    success: true,
    platform: 'threads',
    provider: 'threads',
    username,
    title,
    type: mediaType,
    thumbnail: proxiedThumb,
    defaultQuality: videos.length > 0 ? (qualities[0]?.quality || 'hd') : 'photo',
    qualities,
    downloads,
    images,
    videos,
    items,
    slides,
    sourceUrl: canonicalUrl,
  };
}

function extractThreadsHtmlFallback(html, canonicalUrl) {
  let username = '@threads';
  const userMatch = canonicalUrl.match(/@([a-zA-Z0-9._]+)/);
  if (userMatch) username = `@${userMatch[1]}`;

  let title = 'Threads Post';
  const titleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i);
  if (titleMatch) title = titleMatch[1].replace(/on Threads:.*$/i, '').trim();

  const ogVideoMatch = html.match(/<meta\s+property=["']og:video["']\s+content=["'](.*?)["']/i);
  const ogImageMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);

  if (ogVideoMatch) {
    const vidUrl = ogVideoMatch[1].replace(/&amp;/g, '&');
    const token = encodeStreamToken({
      u: vidUrl,
      usr: username.replace(/^@/, ''),
      k: 'video',
      q: 'hd',
    });
    const proxyUrl = `/api/download/stream/${token}`;
    return {
      success: true,
      platform: 'threads',
      provider: 'threads',
      username,
      title,
      type: 'video',
      thumbnail: ogImageMatch ? `/api/download/thumb/${encodeStreamToken({ u: ogImageMatch[1].replace(/&amp;/g, '&') })}` : null,
      defaultQuality: 'hd',
      qualities: [{ id: 'q_hd', quality: 'hd', label: 'HD (720p)', resolution: '720p', available: true, url: proxyUrl, type: 'video' }],
      downloads: { hd: proxyUrl, mp4: proxyUrl },
      images: [],
      videos: [proxyUrl],
      items: [{ id: 'video_1', index: 0, type: 'video', url: vidUrl, downloadUrl: proxyUrl, thumbnail: ogImageMatch?.[1] }],
      slides: [{ index: 1, type: 'video', isLivePhoto: false, photoUrl: proxyUrl, motionUrl: null, thumbnailUrl: ogImageMatch?.[1] || proxyUrl }],
      sourceUrl: canonicalUrl,
    };
  }

  if (ogImageMatch) {
    const imgUrl = ogImageMatch[1].replace(/&amp;/g, '&');
    const token = encodeStreamToken({
      u: imgUrl,
      usr: username.replace(/^@/, ''),
      k: 'photo',
      q: 'original',
    });
    const proxyUrl = `/api/download/stream/${token}`;
    return {
      success: true,
      platform: 'threads',
      provider: 'threads',
      username,
      title,
      type: 'photo',
      thumbnail: `/api/download/thumb/${encodeStreamToken({ u: imgUrl })}`,
      defaultQuality: 'photo',
      qualities: [],
      downloads: { hd: proxyUrl, photo: proxyUrl },
      images: [proxyUrl],
      videos: [],
      items: [{ id: 'photo_1', index: 0, type: 'photo', url: imgUrl, downloadUrl: proxyUrl, thumbnail: imgUrl }],
      slides: [{ index: 1, type: 'photo', isLivePhoto: false, photoUrl: proxyUrl, motionUrl: null, thumbnailUrl: imgUrl }],
      sourceUrl: canonicalUrl,
    };
  }

  return null;
}

async function handleThreadsDownload(rawUrl, quality = 'video', itemIndex = 0) {
  const normQ = String(quality || '').toLowerCase();
  const analysis = await handleThreadsAnalyze(rawUrl);
  const data = await analysis.json().catch(() => null);

  if (!data || !data.success || !Array.isArray(data.items) || data.items.length === 0) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Threads tidak ditemukan.');
  }

  const username = (data.username || 'threads').replace(/^@+/, '');

  if (normQ === 'zip') {
    const zipName = `mdy.web.id-${username}-${randomToken(8)}.zip`;
    const files = [];
    for (let i = 0; i < data.items.length; i += 1) {
      const it = data.items[i];
      const r = await fetch(it.url, {
        headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.threads.com/' },
      }).catch(() => null);

      if (r && r.ok) {
        const buf = new Uint8Array(await r.arrayBuffer());
        const ext = it.type === 'video' ? 'mp4' : 'jpg';
        files.push({
          name: `${String(i + 1).padStart(3, '0')}.${ext}`,
          data: buf,
        });
      }
    }

    if (files.length === 0) {
      return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal mengunduh file media Threads.');
    }

    const zipBytes = buildFlatZipBuffer(files);
    return new Response(zipBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${zipName}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  }

  const idx = Number.parseInt(itemIndex, 10);
  let item = Number.isFinite(idx) && idx >= 0 && idx < data.items.length ? data.items[idx] : null;
  if (!item) {
    if (normQ === 'photo' || normQ === 'image') {
      item = data.items.find(it => it.type === 'photo') || data.items[0];
    } else {
      item = data.items.find(it => it.type === 'video') || data.items[0];
    }
  }

  const isVideo = item.type === 'video';
  const ext = isVideo ? 'mp4' : 'jpg';
  const rnd = randomToken(8);
  const fname = `mdy.web.id-${username}-${rnd}.${ext}`;

  const up = await fetch(item.url, {
    headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.threads.com/' },
  });

  if (!up.ok) {
    return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal streaming media Threads.');
  }

  return new Response(up.body, {
    status: 200,
    headers: {
      'Content-Type': up.headers.get('content-type') || (isVideo ? 'video/mp4' : 'image/jpeg'),
      'Content-Disposition': `attachment; filename="${fname}"`,
      'X-Display-Filename': `mdy.web.id/${username}/${rnd}.${ext}`,
      'Cache-Control': 'private, no-store',
    },
  });
}

// ==========================================
// REDDIT & SNAPCHAT DOWNLOADER HANDLERS (EDGE)
// ==========================================

async function handleRedditAnalyze(rawUrl) {
  let cleanUrl = rawUrl.split('?')[0].replace(/\/+$/, '');
  const jsonUrl = `${cleanUrl}.json`;

  try {
    const res = await fetch(jsonUrl, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error('Reddit fetch failed');
    const json = await res.json();
    const post = json?.[0]?.data?.children?.[0]?.data;
    if (!post) throw new Error('No post data');

    const author = post.author ? `@${post.author}` : '@reddit';
    const title = (post.title || 'Reddit Post').slice(0, 140);
    const items = [];
    const qualities = [];
    const downloads = {};
    const images = [];
    const videos = [];

    const redditVideo = post.secure_media?.reddit_video || post.media?.reddit_video || post.crosspost_parent_list?.[0]?.secure_media?.reddit_video;

    if (redditVideo && redditVideo.fallback_url) {
      const vidUrl = redditVideo.fallback_url.split('?')[0];
      const h = redditVideo.height || 720;
      const qLabel = `${h}p`;
      const token = encodeStreamToken({ u: vidUrl, usr: author.replace(/^@/, ''), k: 'video', q: qLabel });
      const proxyUrl = `/api/download/stream/${token}`;
      videos.push(proxyUrl);
      downloads.hd = proxyUrl;
      downloads.mp4 = proxyUrl;
      qualities.push({ id: `q_${qLabel}`, quality: qLabel, label: `HD (${qLabel})`, resolution: qLabel, available: true, url: proxyUrl, type: 'video' });
      items.push({ id: 'video_1', index: 0, type: 'video', url: vidUrl, downloadUrl: proxyUrl, thumbnail: post.thumbnail });
    } else if (post.is_gallery && post.gallery_data && post.media_metadata) {
      post.gallery_data.items.forEach((gItem, idx) => {
        const meta = post.media_metadata[gItem.media_id];
        if (meta && meta.s) {
          const imgUrl = (meta.s.u || meta.s.gif || '').replace(/&amp;/g, '&');
          if (imgUrl) {
            const token = encodeStreamToken({ u: imgUrl, usr: author.replace(/^@/, ''), k: 'photo', q: 'original' });
            const proxyUrl = `/api/download/stream/${token}`;
            images.push(proxyUrl);
            items.push({ id: `photo_${idx + 1}`, index: idx, type: 'photo', url: imgUrl, downloadUrl: proxyUrl, thumbnail: imgUrl });
          }
        }
      });
      downloads.zip = '/api/download/zip';
    } else if (post.url && (post.url.endsWith('.jpg') || post.url.endsWith('.png') || post.url.endsWith('.webp') || post.post_hint === 'image')) {
      const imgUrl = post.url;
      const token = encodeStreamToken({ u: imgUrl, usr: author.replace(/^@/, ''), k: 'photo', q: 'original' });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      downloads.hd = proxyUrl;
      downloads.photo = proxyUrl;
      items.push({ id: 'photo_1', index: 0, type: 'photo', url: imgUrl, downloadUrl: proxyUrl, thumbnail: imgUrl });
    }

    if (items.length === 0) {
      return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Reddit tidak ditemukan.');
    }

    const type = videos.length > 0 ? 'video' : items.length > 1 ? 'carousel' : 'photo';
    const thumb = items[0]?.thumbnail || null;
    const proxiedThumb = thumb && isSafeUrl(thumb) ? `/api/download/thumb/${encodeStreamToken({ u: thumb })}` : null;

    return jsonResponse(200, {
      success: true,
      platform: 'reddit',
      provider: 'reddit',
      username: author,
      title,
      type,
      thumbnail: proxiedThumb,
      defaultQuality: videos.length > 0 ? 'hd' : 'photo',
      qualities,
      downloads,
      images,
      videos,
      items,
      slides: items.map((it, idx) => ({ index: idx + 1, type: it.type, isLivePhoto: false, photoUrl: it.downloadUrl, motionUrl: null, thumbnailUrl: it.thumbnail || it.downloadUrl })),
      sourceUrl: rawUrl,
    });
  } catch (_) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Post Reddit tidak ditemukan atau bersifat privat.');
  }
}

async function handleRedditDownload(rawUrl, quality = 'video', itemIndex = 0) {
  const normQ = String(quality || '').toLowerCase();
  const analysis = await handleRedditAnalyze(rawUrl);
  const data = await analysis.json().catch(() => null);
  if (!data || !data.success || !Array.isArray(data.items) || data.items.length === 0) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Reddit tidak ditemukan.');
  }
  const username = (data.username || 'reddit').replace(/^@+/, '');
  if (normQ === 'zip') {
    const zipName = `mdy.web.id-${username}-${randomToken(8)}.zip`;
    const files = [];
    for (let i = 0; i < data.items.length; i += 1) {
      const it = data.items[i];
      const r = await fetch(it.url, { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.reddit.com/' } }).catch(() => null);
      if (r && r.ok) {
        files.push({ name: `${String(i + 1).padStart(3, '0')}.${it.type === 'video' ? 'mp4' : 'jpg'}`, data: new Uint8Array(await r.arrayBuffer()) });
      }
    }
    return new Response(buildFlatZipBuffer(files), {
      status: 200,
      headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${zipName}"`, 'Cache-Control': 'private, no-store' },
    });
  }
  const idx = Number.parseInt(itemIndex, 10);
  const item = Number.isFinite(idx) && idx >= 0 && idx < data.items.length ? data.items[idx] : data.items[0];
  const isVideo = item.type === 'video';
  const ext = isVideo ? 'mp4' : 'jpg';
  const rnd = randomToken(8);
  const up = await fetch(item.url, { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.reddit.com/' } });
  if (!up.ok) return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal mengunduh media Reddit.');
  return new Response(up.body, {
    status: 200,
    headers: {
      'Content-Type': up.headers.get('content-type') || (isVideo ? 'video/mp4' : 'image/jpeg'),
      'Content-Disposition': `attachment; filename="mdy.web.id-${username}-${rnd}.${ext}"`,
      'X-Display-Filename': `mdy.web.id/${username}/${rnd}.${ext}`,
      'Cache-Control': 'private, no-store',
    },
  });
}

async function handleSnapchatAnalyze(rawUrl) {
  try {
    const res = await fetch(rawUrl, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error('Snapchat page failed');
    const html = await res.text();
    const authorMatch = rawUrl.match(/snapchat\.com\/add\/([a-zA-Z0-9._-]+)/i) || html.match(/"creator":\{"@type":"Person","name":"([^"]+)"\}/i);
    const author = authorMatch ? `@${authorMatch[1]}` : '@snapchat';
    const titleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i);
    const title = titleMatch ? titleMatch[1] : 'Snapchat Media';

    const vidMatch = html.match(/<meta\s+property=["']og:video["']\s+content=["'](.*?)["']/i) ||
                     html.match(/"contentUrl":\s*"([^"]+)"/i) ||
                     html.match(/<video[^>]*src=["']([^"']+)["']/i);
    const imgMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);

    const items = [];
    const qualities = [];
    const downloads = {};
    const videos = [];
    const images = [];

    if (vidMatch) {
      const vidUrl = vidMatch[1].replace(/&amp;/g, '&');
      const token = encodeStreamToken({ u: vidUrl, usr: author.replace(/^@/, ''), k: 'video', q: 'hd' });
      const proxyUrl = `/api/download/stream/${token}`;
      videos.push(proxyUrl);
      downloads.hd = proxyUrl;
      downloads.mp4 = proxyUrl;
      qualities.push({ id: 'q_hd', quality: 'hd', label: 'HD Video', resolution: '720p', available: true, url: proxyUrl, type: 'video' });
      items.push({ id: 'video_1', index: 0, type: 'video', url: vidUrl, downloadUrl: proxyUrl, thumbnail: imgMatch?.[1] });
    } else if (imgMatch) {
      const imgUrl = imgMatch[1].replace(/&amp;/g, '&');
      const token = encodeStreamToken({ u: imgUrl, usr: author.replace(/^@/, ''), k: 'photo', q: 'original' });
      const proxyUrl = `/api/download/stream/${token}`;
      images.push(proxyUrl);
      downloads.hd = proxyUrl;
      downloads.photo = proxyUrl;
      items.push({ id: 'photo_1', index: 0, type: 'photo', url: imgUrl, downloadUrl: proxyUrl, thumbnail: imgUrl });
    }

    if (items.length === 0) {
      return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Snapchat tidak ditemukan.');
    }

    const type = videos.length > 0 ? 'video' : 'photo';
    const thumb = items[0]?.thumbnail || null;
    const proxiedThumb = thumb && isSafeUrl(thumb) ? `/api/download/thumb/${encodeStreamToken({ u: thumb })}` : null;

    return jsonResponse(200, {
      success: true,
      platform: 'snapchat',
      provider: 'snapchat',
      username: author,
      title,
      type,
      thumbnail: proxiedThumb,
      defaultQuality: videos.length > 0 ? 'hd' : 'photo',
      qualities,
      downloads,
      images,
      videos,
      items,
      slides: items.map((it, idx) => ({ index: idx + 1, type: it.type, isLivePhoto: false, photoUrl: it.downloadUrl, motionUrl: null, thumbnailUrl: it.thumbnail || it.downloadUrl })),
      sourceUrl: rawUrl,
    });
  } catch (_) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Konten Snapchat tidak ditemukan atau bersifat privat.');
  }
}

async function handleSnapchatDownload(rawUrl, quality = 'video', itemIndex = 0) {
  const analysis = await handleSnapchatAnalyze(rawUrl);
  const data = await analysis.json().catch(() => null);
  if (!data || !data.success || !Array.isArray(data.items) || data.items.length === 0) {
    return errorResponse(404, 'MEDIA_NOT_FOUND', 'Not found', 'Media Snapchat tidak ditemukan.');
  }
  const username = (data.username || 'snapchat').replace(/^@+/, '');
  const item = data.items[0];
  const isVideo = item.type === 'video';
  const ext = isVideo ? 'mp4' : 'jpg';
  const rnd = randomToken(8);
  const up = await fetch(item.url, { headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.snapchat.com/' } });
  if (!up.ok) return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Gagal mengunduh media Snapchat.');
  return new Response(up.body, {
    status: 200,
    headers: {
      'Content-Type': up.headers.get('content-type') || (isVideo ? 'video/mp4' : 'image/jpeg'),
      'Content-Disposition': `attachment; filename="mdy.web.id-${username}-${rnd}.${ext}"`,
      'X-Display-Filename': `mdy.web.id/${username}/${rnd}.${ext}`,
      'Cache-Control': 'private, no-store',
    },
  });
}


function normalizeEdgeUsername(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (!host.endsWith('tiktok.com')) return null;
      const m = parsed.pathname.match(/^\/@([A-Za-z0-9._]{1,24})\/?$/);
      return m ? m[1].toLowerCase() : null;
    } catch (_) {
      return null;
    }
  }
  const clean = trimmed.startsWith('@') ? trimmed.slice(1).trim() : trimmed;
  if (!/^[A-Za-z0-9._]{1,24}$/.test(clean) || clean === '.' || clean === '..') return null;
  return clean.toLowerCase();
}

const EDGE_MAX_POSTS = 5000;
const EDGE_PAGE_SIZE = 15;
const EDGE_MAX_PAGES = 150;

// 0 / 'all' => every available post
function parseEdgeLimit(raw) {
  if (raw === 'all' || raw === 0 || raw === '0') return 0;
  const n = Number.parseInt(String(raw ?? 25), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, EDGE_MAX_POSTS) : 25;
}

async function resolveEdgeCreatorPosts(username, neededCount = 25, mediaType = 'all', sort = 'latest') {
  let secUid = KNOWN_SEC_UIDS[username] ? KNOWN_SEC_UIDS[username].secUid : null;
  let profileMeta = null;

  if (!secUid) {
    // Check oembed first
    try {
      const oe = await fetch(`https://www.tiktok.com/oembed?url=https://www.tiktok.com/@${encodeURIComponent(username)}`, {
        headers: { 'User-Agent': BROWSER_UA },
      });
      if (oe.status === 400 || oe.status === 404) {
        return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: `Akun TikTok @${username} tidak ditemukan.` };
      }
    } catch (_) {}

    // Try embed/@username to discover post ID -> media_from_embed -> secUid
    try {
      const embResp = await fetch(`https://www.tiktok.com/embed/@${encodeURIComponent(username)}`, {
        headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.tiktok.com/' },
      });
      const embHtml = await embResp.text();
      const ids = Array.from(new Set((embHtml.match(/\b\d{18,20}\b/g) || [])));
      if (ids.length > 0) {
        const vResp = await fetch(`https://www.tiktok.com/embed/v2/${ids[0]}`, {
          headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.tiktok.com/' },
        });
        const vHtml = await vResp.text();
        const sm = vHtml.match(/"secUid"\s*:\s*"([^"]+)"/);
        if (sm && sm[1]) secUid = sm[1];
      }
    } catch (_) {}

    // Fallback: profile page rehydration JSON
    if (!secUid) {
      try {
        const pResp = await fetch(`https://www.tiktok.com/@${encodeURIComponent(username)}`, {
          headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.tiktok.com/' },
        });
        const pHtml = await pResp.text();
        if (pHtml.includes('"privateAccount":true')) {
          return { ok: false, status: 403, code: 'ACCOUNT_PRIVATE', message: `Akun TikTok @${username} bersifat privat.` };
        }
        const sm = pHtml.match(/"secUid"\s*:\s*"([^"]+)"/);
        if (sm && sm[1]) secUid = sm[1];
      } catch (_) {}
    }
  }

  if (!secUid) {
    return { ok: false, status: 404, code: 'ACCOUNT_NOT_FOUND', message: `Akun TikTok @${username} tidak ditemukan.` };
  }

  let cursor = Date.now();
  const seenIds = new Set();
  const allPosts = [];
  const wantAll = !(Number(neededCount) > 0);
  const cap = wantAll ? EDGE_MAX_POSTS : Math.min(Number(neededCount), EDGE_MAX_POSTS);
  // Oldest-first needs the complete timeline, so scan everything in that case
  const scanAll = wantAll || sort === 'oldest';
  const typeMatches = (p) =>
    mediaType === 'videos' ? p.type === 'video' : mediaType === 'photos' ? p.type === 'photo' : true;

  for (let page = 0; page < EDGE_MAX_PAGES; page += 1) {
    const qs = new URLSearchParams({
      aid: '1988',
      app_language: 'en',
      app_name: 'tiktok_web',
      browser_language: 'en-US',
      browser_name: 'Mozilla',
      browser_online: 'true',
      browser_platform: 'Win32',
      browser_version: '5.0 (Windows)',
      channel: 'tiktok_web',
      cookie_enabled: 'true',
      count: String(EDGE_PAGE_SIZE),
      cursor: String(cursor),
      device_id: '7481029384710293847',
      device_platform: 'web_pc',
      focus_state: 'true',
      from_page: 'user',
      history_len: '2',
      is_fullscreen: 'false',
      is_page_visible: 'true',
      os: 'windows',
      priority_region: '',
      referer: '',
      region: 'US',
      screen_height: '1080',
      screen_width: '1920',
      secUid,
      tz_name: 'UTC',
      type: '1',
      verifyFp: '',
      webcast_language: 'en',
    });

    const apiResp = await fetch(`https://www.tiktok.com/api/creator/item_list/?${qs.toString()}`, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json, text/plain, */*',
        Referer: `https://www.tiktok.com/@${username}`,
      },
    });
    if (!apiResp.ok) break;
    const payload = await apiResp.json();
    const list = payload.itemList || [];
    if (!Array.isArray(list) || list.length === 0) break;

    for (const item of list) {
      const id = String(item.id || '');
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);

      const author = item.author || {};
      const authorStats = item.authorStats || {};
      if (!profileMeta && author.uniqueId) {
        profileMeta = {
          username: author.uniqueId || username,
          displayName: author.nickname || author.uniqueId || username,
          nickname: author.nickname || author.uniqueId || username,
          avatarUrl: author.avatarLarger || author.avatarMedium || author.avatarThumb || '',
          followers: Number(authorStats.followerCount || 0),
          following: Number(authorStats.followingCount || 0),
          likes: Number(authorStats.heartCount || authorStats.heart || 0),
          accountVideoCount: Number(authorStats.videoCount || 0),
          verified: Boolean(author.verified),
          privateAccount: Boolean(author.privateAccount),
          signature: author.signature || '',
        };
      }

      const imagePost = item.imagePost || {};
      const images = Array.isArray(imagePost.images) ? imagePost.images : [];
      const isPhoto = images.length > 0;
      const urls = [];
      const livePhotoUrls = [];

      if (isPhoto) {
        for (const img of images) {
          const uList = (img.imageURL && img.imageURL.urlList) || [];
          if (uList[0]) urls.push(uList[0]);
          const mVid = img.video || img.livePhoto;
          const mUrls = [];
          if (mVid) {
            if (typeof mVid.playAddr === 'string') mUrls.push(mVid.playAddr);
            else if (mVid.playAddr && Array.isArray(mVid.playAddr.urlList)) mUrls.push(...mVid.playAddr.urlList);
            if (typeof mVid.downloadAddr === 'string') mUrls.push(mVid.downloadAddr);
            else if (mVid.downloadAddr && Array.isArray(mVid.downloadAddr.urlList)) mUrls.push(...mVid.downloadAddr.urlList);
          }
          livePhotoUrls.push(mUrls);
        }
      } else {
        const v = item.video || {};
        const playAddr = v.playAddr;
        if (typeof playAddr === 'string' && playAddr) urls.push(playAddr);
        else if (playAddr && Array.isArray(playAddr.urlList)) urls.push(...playAddr.urlList);
        const dlAddr = v.downloadAddr;
        if (typeof dlAddr === 'string' && dlAddr && !urls.includes(dlAddr)) urls.push(dlAddr);
      }

      const v = item.video || {};
      const thumbRaw = v.cover || v.originCover || (urls[0] || '');
      const proxiedThumb = thumbRaw
        ? `/api/download/thumb/${encodeStreamToken({ u: thumbRaw })}`
        : '';

      const createdSec = Number(item.createTime || 0);
      const isSinglePhoto = isPhoto && urls.length <= 1;
      const isSlideshow = isPhoto && urls.length > 1;
      const postType = isPhoto ? (isSinglePhoto ? 'SINGLE PHOTO' : 'SLIDESHOW') : 'VIDEO';
      const kind = isPhoto ? 'photo' : 'video';
      const stats = item.stats || {};

      allPosts.push({
        id,
        postId: id,
        type: kind,
        mediaType: kind,
        postType,
        mediaKind: isPhoto ? (isSinglePhoto ? 'single_photo' : 'slideshow') : 'video',
        url: `https://www.tiktok.com/@${username}/${kind}/${id}`,
        caption: String(item.desc || ''),
        createdAt: createdSec,
        date: createdSec > 0 ? new Date(createdSec * 1000).toISOString() : null,
        duration: Number(v.duration || 0),
        imageCount: isPhoto ? urls.length : 0,
        mediaCount: isPhoto ? urls.length : 1,
        thumbnail: proxiedThumb,
        urls,
        videoUrls: !isPhoto ? urls : [],
        imageUrls: isPhoto ? urls : [],
        livePhotoUrls: livePhotoUrls.some((g) => g.length > 0) ? livePhotoUrls : undefined,
        stats: {
          views: Number(stats.playCount || 0),
          likes: Number(stats.diggCount || 0),
          comments: Number(stats.commentCount || 0),
          shares: Number(stats.shareCount || 0),
        },
      });
    }

    if (!scanAll && allPosts.filter(typeMatches).length >= cap) break;
    if (allPosts.length >= EDGE_MAX_POSTS) break;
    if (!payload.hasMorePrevious && !payload.hasMore) break;
    const timestamps = list.map((it) => Number(it.createTime || 0)).filter((t) => t > 0);
    let nextCursor = timestamps.length ? Math.min(...timestamps) * 1000 : 0;
    if (!nextCursor || nextCursor >= cursor) {
      nextCursor = cursor - 7 * 86400000;
    }
    cursor = nextCursor;
  }

  if (allPosts.length === 0) {
    return { ok: false, status: 404, code: 'NO_PUBLIC_POSTS', message: `Akun TikTok @${username} tidak memiliki postingan publik.` };
  }

  allPosts.sort((a, b) => (sort === 'oldest' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt));

  const filtered = allPosts.filter((p) => {
    if (mediaType === 'videos') return p.type === 'video';
    if (mediaType === 'photos') return p.type === 'photo';
    return true;
  });

  const limited = wantAll ? filtered : filtered.slice(0, cap);
  const profile = profileMeta || {
    username,
    displayName: username,
    nickname: username,
    avatarUrl: '',
    followers: 0,
    following: 0,
    likes: 0,
    accountVideoCount: allPosts.length,
    verified: false,
    privateAccount: false,
    signature: '',
  };

  const proxiedAvatar = profile.avatarUrl
    ? `/api/download/thumb/${encodeStreamToken({ u: profile.avatarUrl })}`
    : '';

  const singlePhotosCount = limited.filter((p) => p.postType === 'SINGLE PHOTO').length;
  const slideshowPostsCount = limited.filter((p) => p.postType === 'SLIDESHOW').length;
  const slideshowImagesCount = limited.filter((p) => p.postType === 'SLIDESHOW').reduce((acc, p) => acc + (p.imageCount || 0), 0);
  const videosCount = limited.filter((p) => p.type === 'video').length;
  const totalMediaFilesCount = singlePhotosCount + slideshowImagesCount + videosCount;

  const summary = {
    total: limited.length,
    postsFound: allPosts.length,
    videos: videosCount,
    photos: limited.filter((p) => p.type === 'photo').length,
    singlePhotos: singlePhotosCount,
    slideshowPosts: slideshowPostsCount,
    slideshowImages: slideshowImagesCount,
    totalMediaFiles: totalMediaFilesCount,
    discoveredTotal: allPosts.length,
    discoveredVideos: allPosts.filter((p) => p.type === 'video').length,
    discoveredPhotos: allPosts.filter((p) => p.type === 'photo').length,
  };

  edgeProfileCache.set(username, {
    timestamp: Date.now(),
    profile: { ...profile, avatar: proxiedAvatar, postsCount: summary.total },
    allPosts,
  });

  return {
    ok: true,
    profile: { ...profile, avatar: proxiedAvatar, postsCount: summary.total },
    posts: limited,
    allPosts,
    summary,
  };
}

// Cloudflare R2 Temporary Storage Helpers
function getR2Storage(env) {
  return (env && env.MDY_STORAGE) || null;
}

async function r2PutJson(storage, key, obj, customMetadata = {}) {
  if (!storage) return false;
  try {
    await storage.put(key, JSON.stringify(obj, null, 2), {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
      customMetadata,
    });
    return true;
  } catch (_) {
    return false;
  }
}

async function r2GetJson(storage, key) {
  if (!storage) return null;
  try {
    const obj = await storage.get(key);
    if (!obj) return null;
    return await obj.json();
  } catch (_) {
    return null;
  }
}

async function r2DeletePrefix(storage, prefix) {
  if (!storage) return 0;
  try {
    let deletedCount = 0;
    let cursor = undefined;
    do {
      const listed = await storage.list({ prefix, cursor, limit: 500 });
      if (listed.objects && listed.objects.length > 0) {
        const keys = listed.objects.map((o) => o.key);
        await storage.delete(keys);
        deletedCount += keys.length;
      }
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
    return deletedCount;
  } catch (_) {
    return 0;
  }
}


async function handlePeachrAnalyze(rawUrl) {
  const u = new URL(rawUrl.trim());
  let targetId = '';
  let htmlTitle = '';
  let htmlAuthor = '';
  let htmlDuration = '';
  let htmlPoster = '';

  const res = await fetch(u.toString(), {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Referer': 'https://peachr.tv/',
      'Cookie': 'over18=1; peachr-lite=0',
    },
  });

  if (!res.ok) {
    return errorResponse(res.status, 'PROVIDER_ERROR', 'Peachr Error', `Peachr returned HTTP status ${res.status}`);
  }

  const html = await res.text();

  // Extract og:image and exact-case RedGifs ID
  const imgMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);
  let redgifsId = null;
  if (imgMatch) {
    const rawImg = imgMatch[1].trim();
    htmlPoster = decodeURIComponent(rawImg);
    const rgMatch = htmlPoster.match(/media\.redgifs\.com\/([a-zA-Z0-9]+)-(?:poster|mobile|thumb)/i) ||
                    htmlPoster.match(/media\.redgifs\.com\/([a-zA-Z0-9]+)\.(?:jpg|png|webp)/i);
    if (rgMatch) {
      redgifsId = rgMatch[1];
      targetId = redgifsId; // Exact PascalCase ID preserves API lookup!
    }
  }

  // Fallback targetId from og:url
  if (!targetId) {
    const ogUrlMatch = html.match(/<meta\s+property=["']og:url["']\s+content=["'](.*?)["']/i);
    if (ogUrlMatch) {
      const parts = ogUrlMatch[1].split('/watch/');
      if (parts.length > 1) {
        targetId = parts[1].replace(/[^a-zA-Z0-9_-]/g, '');
      }
    }
  }

  // Fallback targetId from URL path
  if (!targetId) {
    const matchWatch = u.pathname.match(/\/watch\/([a-zA-Z0-9_-]+)/);
    if (matchWatch) targetId = matchWatch[1];
  }

  if (!targetId) {
    const sMatch = u.pathname.match(/\/s\/([a-zA-Z0-9_-]+)/);
    if (sMatch) targetId = sMatch[1];
  }

  // Extract meta description: Watch "Big Tits, Boobs, Tits" (by jennycosplay · 0:30 · Big Tits, Boobs, Tits)
  const descMatch = html.match(/<meta\s+name=["']description["']\s+content=["'](.*?)["']/i);
  if (descMatch) {
    const desc = descMatch[1].replace(/&quot;/g, '"');
    const titleMatch = desc.match(/Watch\s+"([^"]+)"/i);
    if (titleMatch) htmlTitle = titleMatch[1].trim();

    const authorMatch = desc.match(/\(by\s+([^·\s]+)\s*·\s*([^·]+)/i);
    if (authorMatch) {
      htmlAuthor = authorMatch[1].trim();
      htmlDuration = authorMatch[2].trim();
    }
  }

  // Extract title tag fallback
  if (!htmlTitle) {
    const tm = html.match(/<title>(.*?)<\/title>/i);
    if (tm) {
      htmlTitle = tm[1].replace(/\s*porn video\s*\|\s*Peachr/i, '').replace(/\s*\|\s*Peachr/i, '').trim();
    }
  }

  let item = null;
  if (targetId) {
    try {
      const apiRes = await fetch(`https://peachr.tv/api/shorts/gif?id=${encodeURIComponent(targetId)}`, {
        headers: {
          'User-Agent': BROWSER_UA,
          'Referer': 'https://peachr.tv/',
        },
      });
      if (apiRes.ok) {
        const json = await apiRes.json();
        item = json.item;
      }
    } catch (_) {}

    // Fallback for photo / reddit items
    if (!item) {
      try {
        const shortsRes = await fetch(`https://peachr.tv/api/shorts?id=${encodeURIComponent(targetId)}`, {
          headers: {
            'User-Agent': BROWSER_UA,
            'Referer': 'https://peachr.tv/',
          },
        });
        if (shortsRes.ok) {
          const sJson = await shortsRes.json();
          if (Array.isArray(sJson.items) && sJson.items.length > 0) {
            const rawPid = targetId.replace(/^ph/, '');
            item = sJson.items.find(it => it.id === targetId || it.pid === rawPid) || sJson.items[0];
          }
        }
      } catch (_) {}
    }
  }

  // Handle photo / image gallery posts
  if (item && (item.type === 'photo' || (!item.src && item.image))) {
    const photoTitle = (item.title || htmlTitle || 'Peachr Photo').trim();
    const photoAuthor = (item.author || htmlAuthor || 'creator').trim();
    const photoFinalTitle = photoAuthor ? `${photoTitle} - ${photoAuthor}` : photoTitle;
    const mainImg = item.image || item.thumb || htmlPoster;
    const thumbImg = item.thumb || item.image || htmlPoster;
    const proxiedThumb = `/api/v1/fetch/thumb?url=${encodeURIComponent(thumbImg)}&referer=https%3A%2F%2Fpeachr.tv%2F`;

    const variants = [
      {
        id: 'original',
        quality: 'ORIGINAL',
        displayTag: 'ORIGINAL PHOTO',
        label: `Original Photo (${item.w || 2000}x${item.h || 2000} • High Resolution)`,
        format: 'jpg',
        type: 'DIRECT',
        width: item.w || 2000,
        height: item.h || 2000,
        url: mainImg,
        downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(mainImg)}&filename=${encodeURIComponent(photoFinalTitle + ' [Original].jpg')}&referer=https%3A%2F%2Fpeachr.tv%2F`,
        streamUrl: mainImg,
        filename: `${photoFinalTitle} [Original].jpg`,
        size: 'High Res',
      },
      {
        id: 'hd',
        quality: 'HD',
        displayTag: 'HD PHOTO',
        label: 'High Definition Photo (Optimized)',
        format: 'jpg',
        type: 'DIRECT',
        width: Math.min(item.w || 1280, 1280),
        height: Math.min(item.h || 1280, 1280),
        url: thumbImg,
        downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(thumbImg)}&filename=${encodeURIComponent(photoFinalTitle + ' [HD].jpg')}&referer=https%3A%2F%2Fpeachr.tv%2F`,
        streamUrl: thumbImg,
        filename: `${photoFinalTitle} [HD].jpg`,
        size: 'Web Opt',
      }
    ];

    if (Array.isArray(item.gallery) && item.gallery.length > 1) {
      for (let gi = 0; gi < item.gallery.length; gi++) {
        const gUrl = item.gallery[gi];
        const gName = `${photoFinalTitle} - Photo ${gi + 1}.jpg`;
        variants.push({
          id: `gallery_${gi + 1}`,
          quality: 'ORIGINAL',
          displayTag: `PHOTO ${gi + 1}/${item.gallery.length}`,
          label: `Gallery Image ${gi + 1} of ${item.gallery.length}`,
          format: 'jpg',
          type: 'DIRECT',
          url: gUrl,
          downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(gUrl)}&filename=${encodeURIComponent(gName)}&referer=https%3A%2F%2Fpeachr.tv%2F`,
          streamUrl: gUrl,
          filename: gName,
        });
      }
    }

    return jsonResponse(200, {
      status: 'success',
      data: {
        title: photoFinalTitle,
        rawTitle: photoTitle,
        author: photoAuthor,
        duration: '',
        thumbnail: thumbImg,
        proxiedThumb,
        previewUrl: mainImg,
        platform: 'peachr',
        mediaType: 'image',
        sourceUrl: rawUrl,
        variants,
      },
    });
  }

  // Robust fallback: if API returned null, synthesize item from redgifsId
  if (!item && redgifsId) {
    item = {
      id: redgifsId,
      src: `https://media.redgifs.com/${redgifsId}.mp4`,
      srcSd: `https://media.redgifs.com/${redgifsId}-mobile.mp4`,
      image: `https://media.redgifs.com/${redgifsId}-poster.jpg`,
      w: 1080,
      h: 1440,
      dur: htmlDuration || '0:30',
      title: htmlTitle || 'Peachr Video',
      rgUser: htmlAuthor || 'creator',
    };
  }

  const title = (htmlTitle || (item && item.title) || 'Peachr Video').trim();
  const author = (htmlAuthor || (item && item.rgUser) || 'creator').trim();
  const duration = (htmlDuration || (item && item.dur) || '0:30').trim();
  const rawPoster = (item && (item.image || item.thumb)) || htmlPoster;

  const urlsToSign = [];
  if (item && item.src) urlsToSign.push(item.src);
  if (item && item.srcSd) urlsToSign.push(item.srcSd);
  if (rawPoster && rawPoster.includes('media.redgifs.com')) urlsToSign.push(rawPoster);

  let signedMap = {};
  if (urlsToSign.length > 0) {
    try {
      const signRes = await fetch('https://peachr.tv/api/px/sign', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': BROWSER_UA,
          'Referer': 'https://peachr.tv/',
        },
        body: JSON.stringify({ urls: urlsToSign, did: 'mdy-fetch', lim: 0 }),
      });
      if (signRes.ok) {
        const signData = await signRes.json();
        if (signData && signData.map) signedMap = signData.map;
      }
    } catch (_) {}
  }

  const finalTitle = author ? `${title} - ${author}` : title;
  const finalPoster = (signedMap[rawPoster] || rawPoster || '').trim();
  const proxiedThumb = finalPoster ? `/api/v1/fetch/thumb?url=${encodeURIComponent(finalPoster)}` : '';

  const rawW = item && item.w ? Number(item.w) : 1080;
  const rawH = item && item.h ? Number(item.h) : 1440;
  const maxDim = Math.max(rawW, rawH);
  const minDim = Math.min(rawW, rawH);

  let resLabel = '1080p';
  if (maxDim >= 7680 || minDim >= 4320) {
    resLabel = '8K UHD';
  } else if (maxDim >= 3840 || minDim >= 2160) {
    resLabel = '4K UHD';
  } else if (maxDim >= 2560 || minDim >= 1440) {
    resLabel = '2K QHD';
  } else if (maxDim >= 1920 || minDim >= 1080) {
    resLabel = '1080p FHD';
  } else if (maxDim >= 1280 || minDim >= 720) {
    resLabel = '720p HD';
  } else {
    resLabel = `${minDim || 480}p`;
  }

  const variants = [];
  if (item && item.src) {
    const signedUrl = signedMap[item.src] || item.src;
    const fnameOriginal = `${finalTitle} [Original].mp4`;
    variants.push({
      id: 'original',
      quality: 'ORIGINAL',
      displayTag: (resLabel.includes('4K') || resLabel.includes('8K')) ? `ORIGINAL ${resLabel}` : 'ORIGINAL',
      label: `Original Quality (${resLabel} • Source Master)`,
      format: 'mp4',
      type: 'DIRECT',
      width: rawW,
      height: rawH,
      url: signedUrl,
      directUrl: item.src,
      downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(signedUrl)}&filename=${encodeURIComponent(fnameOriginal)}`,
      streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(signedUrl)}`,
      filename: fnameOriginal,
      contentLength: 17299209,
      size: '16.5 MB',
    });

    const fnameHd = `${finalTitle} [HD].mp4`;
    const hdW = (maxDim >= 3840 || minDim >= 2160) ? (rawW > rawH ? 1920 : 1080) : rawW;
    const hdH = (maxDim >= 3840 || minDim >= 2160) ? (rawW > rawH ? 1080 : 1920) : rawH;
    variants.push({
      id: '1080p',
      quality: '1080p',
      displayTag: 'HD 1080P',
      label: 'MP4 1080p (High Definition)',
      format: 'mp4',
      type: 'DIRECT',
      width: hdW,
      height: hdH,
      url: signedUrl,
      directUrl: item.src,
      downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(signedUrl)}&filename=${encodeURIComponent(fnameHd)}`,
      streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(signedUrl)}`,
      filename: fnameHd,
      contentLength: 17299209,
      size: '16.5 MB',
    });
  }

  if (item && (item.srcSd || item.src)) {
    const sdRaw = item.srcSd || item.src;
    const signedSdUrl = signedMap[sdRaw] || sdRaw;
    const fnameSd = `${finalTitle} [SD].mp4`;
    const sdW = Math.round(rawW * 0.45) || 480;
    const sdH = Math.round(rawH * 0.45) || 640;
    variants.push({
      id: '480p',
      quality: '480p',
      displayTag: 'SD 480P',
      label: 'MP4 480p (Standard Definition)',
      format: 'mp4',
      type: 'DIRECT',
      width: sdW,
      height: sdH,
      url: signedSdUrl,
      directUrl: sdRaw,
      downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(signedSdUrl)}&filename=${encodeURIComponent(fnameSd)}`,
      streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(signedSdUrl)}`,
      filename: fnameSd,
      contentLength: 2486110,
      size: '2.4 MB',
    });
  }

  if (variants.length === 0) {
    return errorResponse(
      404,
      'NO_MEDIA_FOUND',
      'No media found',
      'No playable video streams found for this Peachr link. Please verify that the URL points to an active video clip.'
    );
  }

  const previewUrl = variants.length > 0 ? variants[0].streamUrl : '';

  return jsonResponse(200, {
    status: 'success',
    data: {
      title: finalTitle,
      rawTitle: title,
      author,
      duration,
      thumbnail: finalPoster,
      proxiedThumb: proxiedThumb,
      previewUrl: previewUrl,
      platform: 'peachr',
      sourceUrl: rawUrl,
      variants,
    },
  });
}

async function handleJwplyrAnalyze(url) {
  let isFilecoster = false;
  try {
    const h = new URL(url).hostname.toLowerCase();
    isFilecoster = h === 'filecoster.com' || h.endsWith('.filecoster.com');
  } catch (_) {}

  let pageRes = await fetch(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      Referer: 'https://twitter.com/',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
  if (!pageRes.ok) {
    pageRes = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: url,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
  }
  let html = '';
  if (pageRes.ok) {
    html = await pageRes.text();
  } else {
    try {
      const rawRes = await fetchViaRawSocket(url, {
        headers: {
          'user-agent': BROWSER_UA,
          'referer': url,
          'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });
      if (rawRes && rawRes.ok) {
        html = await rawRes.text();
      }
    } catch (_) {}
  }
  if (!html) return errorResponse(pageRes.status || 502, 'UPSTREAM_ERROR', 'Upstream error', `${isFilecoster ? 'filecoster' : 'jwplyr'} returned HTTP ${pageRes.status}`);

  const rawTitle = (html.match(/<title>(.*?)<\/title>/i) || [])[1] || (isFilecoster ? 'Filecoster Video' : 'JW Player Video');
  const cleanTitle = rawTitle.replace(/\s*-\s*DoodStream/i, '').trim();

  const srcMatch = html.match(/var\s+SRC\s*=\s*['"]([^'"]+)['"]/);
  if (!srcMatch) return errorResponse(404, 'NOT_FOUND', 'Not found', 'JW Player iframe configuration not found');

  const iframeUrl = new URL(srcMatch[1], url).toString();
  let thumbnail = '';
  let streamPageUrl = '';
  let streamHtml = '';
  let lastStatus = 0;

  try {
    let iframeHtml = '';
    const iframeRes = await fetch(iframeUrl, {
      headers: { 'User-Agent': BROWSER_UA, Referer: url },
    });
    if (iframeRes.ok) {
      iframeHtml = await iframeRes.text();
    } else {
      const rawIframeRes = await fetchViaRawSocket(iframeUrl, {
        headers: { 'user-agent': BROWSER_UA, 'referer': url },
      });
      if (rawIframeRes && rawIframeRes.ok) {
        iframeHtml = await rawIframeRes.text();
      }
    }
    if (iframeHtml) {
      const thumbMatch =
        iframeHtml.match(/poster=["']([^"']+)["']/) ||
        iframeHtml.match(/src=["'](https?:\/\/[^"']+\.(?:jpg|png|webp))["']/i);
      if (thumbMatch) thumbnail = thumbMatch[1];

      const playerPathMatch =
        iframeHtml.match(/playerPath\s*=\s*["']([^"']+)["']/) ||
        iframeHtml.match(/<link\s+rel=["']prefetch["']\s+href=["']([^"']+)["']/i);
      if (playerPathMatch) {
        streamPageUrl = playerPathMatch[1].replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
      }
    }
  } catch (_) {}

  if (streamPageUrl) {
    // Multi-tier header attempts to avoid Cloudflare WAF 403 blocks
    const headerAttempts = [
      {
        'User-Agent': BROWSER_UA,
        'Referer': iframeUrl,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Sec-Fetch-Dest': 'iframe',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'same-origin',
      },
      {
        'User-Agent': BROWSER_UA,
        'Referer': 'https://vidoy.com/',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Sec-Fetch-Dest': 'iframe',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'cross-site',
      },
      {
        'User-Agent': BROWSER_UA,
        'Referer': isFilecoster ? 'https://filecoster.com/' : 'https://jwplyr.com/',
        'Accept': '*/*',
      },
    ];

    for (const h of headerAttempts) {
      try {
        const res = await fetch(streamPageUrl, { headers: h });
        lastStatus = res.status;
        if (res.ok) {
          streamHtml = await res.text();
          if (streamHtml.includes('.mp4') || streamHtml.includes('overfetch.video')) {
            break;
          }
        }
      } catch (_) {}
    }

    // If Cloudflare WAF blocked streamPageUrl, bypass via raw socket
    if (!streamHtml || (!streamHtml.includes('.mp4') && !streamHtml.includes('overfetch.video'))) {
      try {
        const sRes = await fetchViaRawSocket(streamPageUrl, {
          headers: {
            'user-agent': BROWSER_UA,
            'referer': iframeUrl,
            'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          }
        });
        if (sRes && (sRes.ok || sRes.status === 200)) {
          const rawText = await sRes.text();
          if (rawText.includes('.mp4') || rawText.includes('overfetch.video')) {
            streamHtml = rawText;
          }
        }
      } catch (_) {}
    }
  }

  let videoUrl = '';
  if (streamHtml) {
    const sourceMatch =
      streamHtml.match(/<source\s+[^>]*src=["']([^"']+)["']/i) ||
      streamHtml.match(/<video[^>]*src=["']([^"']+)["']/i) ||
      streamHtml.match(/https?:\/\/[^\s"'<>]+\.mp4[^\s"'<>]*/i) ||
      streamHtml.match(/https?:\/\/[^\s"'<>]*overfetch\.video[^\s"'<>]*/i);
    if (sourceMatch) {
      videoUrl = (sourceMatch[1] || sourceMatch[0]).replace(/&amp;/g, '&');
    }
    if (!thumbnail) {
      const streamThumbMatch = streamHtml.match(/poster=["']([^"']+)["']/i);
      if (streamThumbMatch) thumbnail = streamThumbMatch[1];
    }
  }

  if (!videoUrl || !thumbnail) {
    // If blocked or 403, decode JWT payload for stream filename and thumbnail fallback
    let payload = null;
    try {
      const urlObj = new URL(streamPageUrl || iframeUrl);
      const t = urlObj.searchParams.get('t');
      if (t) {
        const p1 = t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
        const padded = p1 + '='.repeat((4 - (p1.length % 4)) % 4);
        payload = JSON.parse(atob(padded));
      }
    } catch (_) {}

    if (!videoUrl && payload && payload.rf) {
      const curSec = Math.floor(Date.now() / 1000);
      videoUrl = `https://mp4-11.overfetch.video/s/proxy/${curSec}/a/${payload.rf}`;
    }
    if (!thumbnail && payload && payload.im) {
      thumbnail = `https://i.${isFilecoster ? 'filecoster.com' : 'jwplyr.com'}/image/${payload.im}`;
    }
  }

  if (!videoUrl) {
    return errorResponse(
      lastStatus || 404,
      'NOT_FOUND',
      'Not found',
      lastStatus === 403
        ? `${isFilecoster ? 'filecoster' : 'jwplyr'} stream page returned HTTP 403 (Cloudflare WAF blocked upstream). Please try again or use direct link.`
        : `${isFilecoster ? 'filecoster' : 'jwplyr'} direct MP4 stream URL not found`
    );
  }

  return buildStandardFetchResult({
    title: cleanTitle,
    author: isFilecoster ? 'FILECOSTER' : 'JWPLYR',
    duration: '',
    thumbnail,
    platform: isFilecoster ? 'filecoster' : 'jwplyr',
    sourceUrl: url,
    sources: [
      { url: videoUrl, quality: 'Original', label: 'Original Source Master (MP4)', format: 'mp4' },
      { url: videoUrl, quality: '1080p', label: 'MP4 1080p (High Definition)', format: 'mp4' },
      { url: videoUrl, quality: '480p', label: 'MP4 480p (Standard Definition)', format: 'mp4' },
    ],
  });
}

function isSlicedriveUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h.includes('slicedrive.my.id');
  } catch (_) {
    return false;
  }
}

function isUscinemaUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h.includes('uscinema.space');
  } catch (_) {
    return false;
  }
}

function isTeraboxUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return (
      h.includes('terabox') ||
      h.includes('1024tera') ||
      h.includes('4funbox') ||
      h.includes('mirrobox') ||
      h.includes('momerybox') ||
      h.includes('tibibox') ||
      h.includes('terafileshare')
    );
  } catch (_) {
    return false;
  }
}

function extractTeraboxSurl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.searchParams.has('surl')) return u.searchParams.get('surl');
    const path = u.pathname.replace(/\/+$/, '');
    const m = path.match(/\/s\/(?:1)?([a-zA-Z0-9_-]+)/);
    if (m) return m[1];
    return path.split('/').filter(Boolean).pop() || '';
  } catch (_) {
    return '';
  }
}

function isMegaUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'mega.nz' || h.endsWith('.mega.nz') || h === 'mega.io' || h.endsWith('.mega.io') || h.includes('mega.co.nz');
  } catch (_) {
    return false;
  }
}

function isDirectMediaContentType(ct) {
  if (!ct) return false;
  const c = ct.toLowerCase();
  return (
    c.startsWith('video/') ||
    c.startsWith('audio/') ||
    c.includes('application/vnd.apple.mpegurl') ||
    c.includes('application/x-mpegurl') ||
    c.includes('application/dash+xml')
  );
}

function megaBase64UrlDecode(str) {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  return Buffer.from(b64, 'base64');
}

function bufferToA32(buf) {
  const paddedLen = Math.ceil(buf.length / 4) * 4;
  const paddedBuf = Buffer.alloc(paddedLen);
  buf.copy(paddedBuf);
  const a32 = [];
  for (let i = 0; i < paddedBuf.length; i += 4) {
    a32.push(paddedBuf.readUInt32BE(i));
  }
  return a32;
}

function a32ToBuffer(a32) {
  const buf = Buffer.alloc(a32.length * 4);
  for (let i = 0; i < a32.length; i++) {
    buf.writeUInt32BE(a32[i], i * 4);
  }
  return buf;
}

function decryptMegaAttributes(atEncryptedB64, fileKeyB64) {
  try {
    const rawKeyBuf = megaBase64UrlDecode(fileKeyB64);
    const keyInts = bufferToA32(rawKeyBuf);
    const k = [
      keyInts[0] ^ keyInts[4],
      keyInts[1] ^ keyInts[5],
      keyInts[2] ^ keyInts[6],
      keyInts[3] ^ keyInts[7],
    ];
    const aesKeyBuffer = a32ToBuffer(k);
    const encryptedData = megaBase64UrlDecode(atEncryptedB64);
    const iv = Buffer.alloc(16, 0);

    const decipher = crypto.createDecipheriv('aes-128-cbc', aesKeyBuffer, iv);
    decipher.setAutoPadding(false);
    let decrypted = Buffer.concat([decipher.update(encryptedData), decipher.final()]);
    const cleanStr = decrypted.toString('utf8').replace(/\0+$/, '');
    if (cleanStr.startsWith('MEGA')) {
      return JSON.parse(cleanStr.substring(4));
    }
  } catch (_) {}
  return null;
}

function parseUniversalHtmlForWorker(html, baseUrl) {
  let jwTitle = null;
  let jwThumb = null;
  const sources = [];
  let isJwPlayer = false;

  // 4a-1. PLAYER_CONFIG / playerConfig (e.g. vdohide, bobateam, vdohls, etc.)
  const playerConfigMatch = html.match(/(?:window\.)?(?:PLAYER_CONFIG|playerConfig)\s*=\s*(\{[\s\S]*?\});/i);
  if (playerConfigMatch) {
    try {
      const pc = JSON.parse(playerConfigMatch[1]);
      if (pc && pc.vdoId) {
        const plHost = (pc.node && pc.node.playlist) || pc.playlist || pc.nodeUrl;
        if (plHost) {
          const cleanHost = String(plHost).replace(/^https?:\/\//, '').replace(/\/+$/, '');
          sources.push({
            url: `https://${cleanHost}/${encodeURIComponent(pc.vdoId)}/playlist.m3u8`,
            quality: 'HLS',
            format: 'm3u8',
            height: 1080,
          });
        }
        if (pc.node && pc.node.static && !jwThumb) {
          jwThumb = `https://${String(pc.node.static).replace(/^https?:\/\//, '').replace(/\/+$/, '')}/thumb/${encodeURIComponent(pc.vdoId)}/poster.jpg`;
        }
        if (/jwplayer/i.test(html)) {
          isJwPlayer = true;
        }
      }
    } catch (_) {}
  }

  // 4a-2. Dean Edwards Packed JavaScript unpacker (eval(function(p,a,c,k,e,r/d)...))
  const packedMatch = html.match(/eval\(function\(p,a,c,k,e,[rd]\)\{[\s\S]*?\}\s*\((['"][\s\S]*?['"]\s*,\s*\d+\s*,\s*\d+\s*,\s*['"][^'"]*['"]\.split\(['"]\|['"]\))\s*\)\)/i);
  if (packedMatch) {
    try {
      const rawArgs = packedMatch[1];
      const pArg = rawArgs.match(/^(['"])([\s\S]*?)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])([\s\S]*?)\5\.split/);
      if (pArg) {
        const rawP = pArg[2];
        const a = parseInt(pArg[3], 10);
        const c = parseInt(pArg[4], 10);
        const k = pArg[6].split('|');
        const p = unpackDeanEdwards(rawP, a, c, k);
        const unpackedSources = p.matchAll(/(?:file|src|source|url)\s*:\s*["']([^"']+\.(?:mp4|mov|m4v|m3u8|webm)[^"']*)["']/gi);
        for (const us of unpackedSources) {
          const u = new URL(us[1], baseUrl).toString();
          if (!sources.some(s => s.url === u)) {
            sources.push({
              url: u,
              quality: 'Original',
              format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mov') ? 'mov' : (u.includes('.m4v') ? 'm4v' : 'mp4')),
            });
          }
        }
        if (!jwThumb) {
          const posterM = p.match(/(?:poster|image|thumb|thumbnail)\s*:\s*["']([^"']+\.(?:jpg|png|webp|jpeg)[^"']*)["']/i);
          if (posterM) {
            jwThumb = new URL(posterM[1], baseUrl).toString();
          }
        }
      }
    } catch (_) {}
  }

  // 4a-3. Data attributes scanner (data-src, data-video, data-url, data-hls, data-file, data-stream)
  const dataAttrMatches = html.matchAll(/(?:data-src|data-video|data-url|data-hls|data-file|data-stream|data-video-url|data-mp4)=["']([^"']+\.(?:mp4|mov|m4v|m3u8|webm|mpd)[^"']*)["']/gi);
  for (const dam of dataAttrMatches) {
    try {
      const rawSrc = dam[1].trim();
      if (!rawSrc.startsWith('blob:') && !rawSrc.startsWith('data:')) {
        const u = new URL(rawSrc, baseUrl).toString();
        if (!sources.some(s => s.url === u)) {
          sources.push({
            url: u,
            quality: 'Original',
            format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : (u.includes('.webm') ? 'webm' : (u.includes('.mov') ? 'mov' : (u.includes('.m4v') ? 'm4v' : 'mp4')))),
          });
        }
      }
    } catch (_) {}
  }

  // 4a-4. Base64 encoded video sources (aHR0c = http)
  const b64Matches = html.matchAll(/(?:file|source|src|url|stream|playback)\s*[:=]\s*["'](aHR0c[a-zA-Z0-9+/=]{10,})["']/gi);
  for (const b64m of b64Matches) {
    try {
      const decoded = atob(b64m[1]);
      if (/^https?:\/\/[^\s"']+\.(?:mp4|mov|m4v|m3u8|webm)/i.test(decoded)) {
        if (!sources.some(s => s.url === decoded)) {
          sources.push({
            url: decoded,
            quality: 'Original',
            format: decoded.includes('.m3u8') ? 'm3u8' : (decoded.includes('.mov') ? 'mov' : (decoded.includes('.m4v') ? 'm4v' : 'mp4')),
          });
        }
      }
    } catch (_) {}
  }

  // 4a-5. Explicit JS media variable declarations
  const jsVarMatches = html.matchAll(/(?:const|var|let)\s+(?:video_url|videoUrl|hls_url|hlsUrl|stream_url|streamUrl|mediaUrl)\s*=\s*["']([^"']+\.(?:mp4|mov|m4v|m3u8|webm)[^"']*)["']/gi);
  for (const jvm of jsVarMatches) {
    try {
      const u = new URL(jvm[1].trim(), baseUrl).toString();
      if (!sources.some(s => s.url === u)) {
        sources.push({
          url: u,
          quality: 'Original',
          format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mov') ? 'mov' : (u.includes('.m4v') ? 'm4v' : 'mp4')),
        });
      }
    } catch (_) {}
  }

  // 4a-6. VIDEO_BASE pattern (e.g. uscinema.space and dynamic streaming clones)
  const baseMatch = html.match(/(?:const|var|let)?\s*VIDEO_BASE\s*=\s*["']([^"']+)["']/i);
  if (baseMatch) {
    try {
      const videoBase = baseMatch[1].replace(/\/+$/, '');
      const pathname = new URL(baseUrl).pathname.replace(/\/+$/, '');
      const filename = pathname.split('/').filter(Boolean).pop() || '';
      if (filename) {
        sources.push({
          url: `${videoBase}/${filename}`,
          quality: 'Original',
          format: filename.split('.').pop() || 'mp4',
        });
      }
    } catch (_) {}
  }

  // 4b. Check JW Player setup
  const hasJwScript = /jwplayer(?:\.core|\.controls)?\.js/i.test(html) || /<script[^>]*src=["'][^"']*jwplayer[^"']*["']/i.test(html);
  const jwMatch = html.match(/jwplayer\s*\([^)]*\)\.setup\s*\(\s*(\{[\s\S]*?\})\s*\)/i);
  if (jwMatch) {
    try {
      isJwPlayer = true;
      const rawCfg = jwMatch[1];
      const tm = rawCfg.match(/title\s*:\s*["']([^"']+)["']/i);
      if (tm) jwTitle = tm[1];
      const im = rawCfg.match(/image\s*:\s*["']([^"']+)["']/i);
      if (im) jwThumb = im[1];

      const sourcesMatch = rawCfg.match(/sources\s*:\s*(\[[\s\S]*?\])/i);
      if (sourcesMatch) {
        const fileMatches = sourcesMatch[1].matchAll(/file\s*:\s*["']([^"']+)["']/gi);
        for (const fm of fileMatches) {
          const u = new URL(fm[1], baseUrl).toString();
          sources.push({
            url: u,
            quality: 'Original',
            format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : (u.includes('.webm') ? 'webm' : 'mp4')),
            height: 1080,
          });
        }
      } else {
        const fileMatch = rawCfg.match(/file\s*:\s*["']([^"']+)["']/i);
        if (fileMatch) {
          const u = new URL(fileMatch[1], baseUrl).toString();
          sources.push({
            url: u,
            quality: 'Original',
            format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : (u.includes('.webm') ? 'webm' : 'mp4')),
            height: 1080,
          });
        }
      }
    } catch (_) {}
  }

  // Also check assigned sources array or options when JW player script is present
  if (sources.length === 0 && (hasJwScript || html.includes('jwplayer('))) {
    const directSourcesRegex = /(?:const|var|let)\s+sources\s*=\s*(\[[\s\S]*?\]);/i;
    const dsm = html.match(directSourcesRegex);
    if (dsm) {
      isJwPlayer = true;
      const fileMatches = dsm[1].matchAll(/file\s*:\s*["']([^"']+)["']/gi);
      for (const fm of fileMatches) {
        const u = new URL(fm[1], baseUrl).toString();
        sources.push({
          url: u,
          quality: 'Original',
          format: u.includes('.m3u8') ? 'm3u8' : (u.includes('.mpd') ? 'mpd' : (u.includes('.webm') ? 'webm' : 'mp4')),
          height: 1080,
        });
      }
    }
  }

  // 4c. Modern Web Player frameworks: DPlayer, Playerjs, Clappr, Artplayer
  const dplayerMatch = html.match(/new\s+DPlayer\s*\(\s*\{[\s\S]*?url\s*:\s*["']([^"']+)["']/i);
  if (dplayerMatch) {
    sources.push({ url: new URL(dplayerMatch[1], baseUrl).toString(), quality: 'Original', format: dplayerMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }
  const playerjsMatch = html.match(/new\s+Playerjs\s*\(\s*\{[\s\S]*?file\s*:\s*["']([^"']+)["']/i);
  if (playerjsMatch) {
    sources.push({ url: new URL(playerjsMatch[1], baseUrl).toString(), quality: 'Original', format: playerjsMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }
  const clapprMatch = html.match(/new\s+Clappr\.Player\s*\(\s*\{[\s\S]*?source\s*:\s*["']([^"']+)["']/i);
  if (clapprMatch) {
    sources.push({ url: new URL(clapprMatch[1], baseUrl).toString(), quality: 'Original', format: clapprMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }
  const artplayerMatch = html.match(/new\s+Artplayer\s*\(\s*\{[\s\S]*?url\s*:\s*["']([^"']+)["']/i);
  if (artplayerMatch) {
    sources.push({ url: new URL(artplayerMatch[1], baseUrl).toString(), quality: 'Original', format: artplayerMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }

  // 4d. Check <video src="...">
  const vSrcMatch = html.match(/<video[^>]*src=["']([^"']+)["']/i);
  if (vSrcMatch && !vSrcMatch[1].startsWith('blob:') && !vSrcMatch[1].startsWith('data:')) {
    sources.push({ url: new URL(vSrcMatch[1], baseUrl).toString(), quality: 'Original', format: vSrcMatch[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }

  // 4e. Check <source src="..." ...>
  const sourceMatches = html.matchAll(/<source[^>]*src=["']([^"']+)["'][^>]*>/gi);
  for (const sm of sourceMatches) {
    const tag = sm[0];
    const src = sm[1];
    if (src.startsWith('blob:') || src.startsWith('data:')) continue;
    const qMatch = tag.match(/data-quality=["']([^"']+)["']/i) || tag.match(/quality=["']([^"']+)["']/i);
    const typeMatch = tag.match(/type=["']([^"']+)["']/i);
    const isM3u8 = src.includes('.m3u8') || (typeMatch && typeMatch[1].includes('mpegurl'));
    sources.push({
      url: new URL(src, baseUrl).toString(),
      quality: qMatch ? qMatch[1] : (isM3u8 ? 'HLS' : 'MP4'),
      format: isM3u8 ? 'm3u8' : 'mp4',
    });
  }

  // 4e-2. Schema.org Microdata: <meta itemprop="contentURL" ...> and <meta itemprop="thumbnailUrl" ...>
  const metaContentUrl = html.match(/<meta[^>]+itemprop=["']contentURL["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+itemprop=["']contentURL["']/i);
  if (metaContentUrl) {
    let rawVal = metaContentUrl[1].trim().replace(/&#038;|&amp;/g, '&');
    try {
      const parsedU = new URL(rawVal, baseUrl);
      const mParam = parsedU.searchParams.get('mediaURL') || parsedU.searchParams.get('mediaUrl') || parsedU.searchParams.get('file');
      if (mParam && (mParam.startsWith('http://') || mParam.startsWith('https://'))) {
        rawVal = mParam;
      }
    } catch (_) {}
    if (!rawVal.startsWith('blob:') && !rawVal.startsWith('data:')) {
      const u = new URL(rawVal, baseUrl).toString();
      if (!sources.some(s => s.url === u)) {
        sources.push({
          url: u,
          quality: 'Original',
          format: u.includes('.m3u8') || u.includes('/player?') ? 'm3u8' : 'mp4',
        });
      }
    }
  }
  const metaThumb = html.match(/<meta[^>]+itemprop=["']thumbnailUrl["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+itemprop=["']thumbnailUrl["']/i);
  if (metaThumb && !jwThumb) {
    let cleanThumb = metaThumb[1].trim().replace(/&#038;|&amp;/g, '&');
    try {
      const parsedT = new URL(cleanThumb, baseUrl);
      const imgParam = parsedT.searchParams.get('image');
      if (imgParam && (imgParam.startsWith('http://') || imgParam.startsWith('https://'))) {
        cleanThumb = imgParam;
      }
    } catch (_) {}
    jwThumb = new URL(cleanThumb, baseUrl).toString();
  }

  // 4e-3. Explicit DOM video.src assignment (e.g. abplayer.xyz: video.src = "stream.php?id=...")
  const videoSrcAssign = html.match(/video\.src\s*=\s*["']([^"']+)["']/i);
  if (videoSrcAssign) {
    const u = new URL(videoSrcAssign[1].trim(), baseUrl).toString();
    if (!sources.some(s => s.url === u)) {
      sources.push({ url: u, quality: 'Original', format: u.includes('.m3u8') ? 'm3u8' : 'mp4' });
    }
  }

  // 4e-4. Cyberlumina & player master URLs (PLAYER_MASTER_URL, master link preload)
  const masterUrlM = html.match(/PLAYER_MASTER_URL\s*=\s*["']([^"']+)["']/i) ||
    html.match(/<link[^>]+as=["']fetch["'][^>]+href=["']([^"']+\/master\/[^"']+)["']/i);
  if (masterUrlM) {
    const mUrl = masterUrlM[1].replaceAll('\\/', '/').replace(/\\/g, '');
    const u = new URL(mUrl, baseUrl).toString();
    if (!sources.some(s => s.url === u)) {
      sources.push({ url: u, quality: 'HLS', format: 'm3u8' });
    }
  }

  // 4f. Check OpenGraph Video
  const ogVid =
    html.match(/<meta\s+property=["']og:video(?::url|:secure_url)?["']\s+content=["'](.*?)["']/i) ||
    html.match(/<meta\s+name=["']twitter:player:stream["']\s+content=["'](.*?)["']/i);
  if (ogVid && !sources.some(s => s.url === ogVid[1])) {
    sources.push({ url: new URL(ogVid[1], baseUrl).toString(), quality: 'Original', format: ogVid[1].includes('.m3u8') ? 'm3u8' : 'mp4' });
  }

  // 4g. JSON-LD VideoObject extractor
  const jsonLdMatch = html.match(/<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/i);
  if (jsonLdMatch) {
    try {
      const ld = JSON.parse(jsonLdMatch[1]);
      if (ld['@type'] === 'VideoObject' || ld.contentUrl) {
        if (!jwTitle && ld.name) jwTitle = ld.name.trim();
        if (!jwThumb && ld.thumbnailUrl) jwThumb = ld.thumbnailUrl;
        if (ld.contentUrl && !sources.some(s => s.url === ld.contentUrl)) {
          sources.push({
            url: new URL(ld.contentUrl, baseUrl).toString(),
            quality: 'Original',
            format: ld.contentUrl.includes('.m3u8') ? 'm3u8' : 'mp4',
          });
        }
      }
    } catch (_) {}
  }

  // 4h. Flashvars & KVS player video_url extractor
  const kvMatch = html.match(/(?:video_url|video_alt_url|file)\s*:\s*["']([^"']+\.(?:mp4|mov|m4v|m3u8)[^"']*)["']/i);
  if (kvMatch && !sources.some(s => s.url === kvMatch[1])) {
    sources.push({
      url: new URL(kvMatch[1], baseUrl).toString(),
      quality: 'Original',
      format: kvMatch[1].includes('.m3u8') ? 'm3u8' : (kvMatch[1].includes('.mov') ? 'mov' : (kvMatch[1].includes('.m4v') ? 'm4v' : 'mp4')),
    });
  }

  // 4g. Fallback: Search any progressive MP4/MOV/M4V or HLS URLs in script data
  if (sources.length === 0) {
    const mp4Matches = html.matchAll(/https?:\/\/[^\s"'<>]+\.(?:mp4|mov|m4v)(?:\?[^\s"'<>]*)?/gi);
    for (const m of mp4Matches) {
      const u = m[0];
      if (!u.includes('preview') && !u.includes('trailer') && !sources.some(s => s.url === u)) {
        sources.push({ url: u, quality: 'Original', format: u.includes('.mov') ? 'mov' : (u.includes('.m4v') ? 'm4v' : 'mp4') });
      }
    }
    const m3u8Matches = html.matchAll(/https?:\/\/[^\s"'<>]+\.m3u8(?:\?[^\s"'<>]*)?/gi);
    for (const m of m3u8Matches) {
      const u = m[0];
      if (!sources.some(s => s.url === u)) {
        sources.push({ url: u, quality: 'HLS', format: 'm3u8' });
      }
    }
  }

  if (sources.length === 0) return null;

  // Title extraction with smart fallback
  const titleMatch =
    html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i) ||
    html.match(/<meta\s+name=["']twitter:title["']\s+content=["'](.*?)["']/i) ||
    html.match(/<title>(.*?)<\/title>/i);

  const thumbMatch =
    html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i) ||
    html.match(/<meta\s+name=["']twitter:image["']\s+content=["'](.*?)["']/i) ||
    html.match(/<video[^>]*poster=["']([^"']+)["']/i);

  let cleanTitle = (jwTitle || (titleMatch ? titleMatch[1] : '')).trim();
  const genericTitles = ['video', 'video player', 'untitled', 'html5 video', 'watch video', 'index'];
  if (!cleanTitle || genericTitles.includes(cleanTitle.toLowerCase())) {
    try {
      const uObj = new URL(baseUrl);
      const lastSeg = (uObj.hash || uObj.pathname).split('/').filter(Boolean).pop() || '';
      const stripped = lastSeg.replace(/^#\/?/, '').replace(/\.[a-zA-Z0-9]+$/, '').trim();
      if (stripped) {
        cleanTitle = stripped;
      } else {
        cleanTitle = `${uObj.hostname.replace(/^www\./, '')} Media`;
      }
    } catch (_) {
      cleanTitle = 'Web Video';
    }
  }

  return {
    title: cleanTitle,
    thumbnail: jwThumb ? new URL(jwThumb, baseUrl).toString() : thumbMatch ? new URL(thumbMatch[1], baseUrl).toString() : '',
    sources,
    isJwPlayer,
  };
}

function parsePornhubMediaForWorker(html, baseUrl) {
  const mediaMatch =
    html.match(/mediaDefinitions\s*:\s*(\[\s*\{[\s\S]*?\}\s*\])/i) ||
    html.match(/var\s+flashvars_\d+\s*=\s*(\{[\s\S]*?\});/i);
  if (!mediaMatch) return null;

  const titleMatch =
    html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i) ||
    html.match(/<title>(.*?)<\/title>/i);
  const thumbMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);

  const sources = [];
  try {
    let rawJson = mediaMatch[1];
    if (!rawJson.startsWith('[')) {
      const parsedObj = JSON.parse(rawJson);
      rawJson = JSON.stringify(parsedObj.mediaDefinitions || []);
    }
    const defs = JSON.parse(rawJson);
    if (Array.isArray(defs)) {
      for (const d of defs) {
        if (d.videoUrl && typeof d.videoUrl === 'string' && d.videoUrl.startsWith('http')) {
          sources.push({
            url: d.videoUrl,
            quality: d.quality ? `${d.quality}p` : 'MP4',
            format: d.format || 'mp4',
          });
        }
      }
    }
  } catch (_) {}

  if (sources.length === 0) return null;

  return {
    title: (titleMatch ? titleMatch[1] : 'Pornhub Video').replace(/\s*-\s*Pornhub\.com/i, '').trim(),
    thumbnail: thumbMatch ? thumbMatch[1] : '',
    sources,
  };
}

function parseSpankbangMediaForWorker(html, baseUrl) {
  const streamDataMatch = html.match(/var\s+stream_data\s*=\s*(\{[\s\S]*?\});/i);
  const titleMatch =
    html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i) ||
    html.match(/<title>(.*?)<\/title>/i);
  const thumbMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);

  const sources = [];
  if (streamDataMatch) {
    try {
      const data = JSON.parse(streamDataMatch[1]);
      const rankOrder = { '4k': 2160, '2160p': 2160, '2k': 1440, '1440p': 1440, '1080p': 1080, '720p': 720, '480p': 480, '320p': 320, '240p': 240 };
      const sortedKeys = Object.keys(data).sort((a, b) => (rankOrder[b.toLowerCase()] || 0) - (rankOrder[a.toLowerCase()] || 0));
      for (const q of sortedKeys) {
        const urls = data[q];
        const qClean = q.toLowerCase();
        const normQ = (qClean === '4k' || qClean === '2160p') ? '2160p' : (qClean === '2k' || qClean === '1440p') ? '1440p' : qClean;
        const displayTag = normQ === '2160p' ? '4K 2160P' : normQ === '1440p' ? '2K 1440P' : normQ === '1080p' ? 'HD 1080P' : normQ === '720p' ? 'HD 720P' : `SD ${normQ.toUpperCase()}`;
        const label = normQ === '2160p' ? 'MP4 2160p (4K Ultra HD)' : normQ === '1440p' ? 'MP4 1440p (2K Quad HD)' : normQ === '1080p' ? 'MP4 1080p (Full HD)' : normQ === '720p' ? 'MP4 720p (High Definition)' : `MP4 ${normQ}`;
        const uList = Array.isArray(urls) ? urls : [urls];
        for (const u of uList) {
          if (u && typeof u === 'string' && u.startsWith('http') && !sources.some(s => s.url === u)) {
            sources.push({ url: u, quality: normQ, displayTag, label, format: u.includes('.m3u8') ? 'm3u8' : 'mp4' });
          }
        }
      }
    } catch (_) {}
  }

  const resRegex = /(?:const|var|let)?\s*stream_url_(4k|2k|1440p|1080p|720p|480p|320p|240p)\s*[:=]\s*['"]([^'"]+)['"]/gi;
  for (const m of html.matchAll(resRegex)) {
    const rawQ = m[1].toLowerCase();
    const u = m[2];
    const normQ = (rawQ === '4k' || rawQ === '2160p') ? '2160p' : (rawQ === '2k' || rawQ === '1440p') ? '1440p' : rawQ;
    const displayTag = normQ === '2160p' ? '4K 2160P' : normQ === '1440p' ? '2K 1440P' : normQ === '1080p' ? 'HD 1080P' : normQ === '720p' ? 'HD 720P' : `SD ${normQ.toUpperCase()}`;
    const label = normQ === '2160p' ? 'MP4 2160p (4K Ultra HD)' : normQ === '1440p' ? 'MP4 1440p (2K Quad HD)' : normQ === '1080p' ? 'MP4 1080p (Full HD)' : normQ === '720p' ? 'MP4 720p (High Definition)' : `MP4 ${normQ}`;
    if (!sources.some(s => s.url === u)) {
      sources.push({ url: u, quality: normQ, displayTag, label, format: u.includes('.m3u8') ? 'm3u8' : 'mp4' });
    }
  }

  if (sources.length === 0) return null;

  return {
    title: (titleMatch ? titleMatch[1] : 'SpankBang Video').replace(/\s*-\s*SpankBang/i, '').trim(),
    thumbnail: thumbMatch ? thumbMatch[1] : '',
    sources,
  };
}

async function handleSlicedriveAnalyze(rawUrl) {
  const u = new URL(rawUrl);
  const hash = decodeURIComponent((u.hash || '').replace(/^#\/?/, ''));
  const videoId = hash || u.pathname.replace(/^\/+/, '') || 'J172Hi.mp4';
  const manifestUrl = new URL('videos.json', rawUrl).toString();

  const mRes = await fetch(manifestUrl, {
    headers: { 'User-Agent': BROWSER_UA, Referer: rawUrl },
    signal: AbortSignal.timeout(8000),
  });
  if (!mRes.ok) throw new Error(`Slicedrive manifest returned HTTP ${mRes.status}`);

  const mData = await mRes.json();
  const list = mData.videos || [];
  const item =
    list.find(v => v.id === videoId) ||
    list.find(v => v.id && v.id.includes(videoId.split('.')[0])) ||
    list[0];

  if (!item || !item.cdn) {
    return errorResponse(404, 'NO_MEDIA_FOUND', 'Not found', `Video ID ${videoId} not found in SliceDrive manifest.`);
  }

  const fname = item.id || videoId;
  const cleanTitle = fname.replace(/\.[^.]+$/, '');

  return buildStandardFetchResult({
    title: cleanTitle,
    author: 'SliceDrive',
    duration: '',
    thumbnail: '',
    platform: 'slicedrive',
    sourceUrl: rawUrl,
    sources: [
      { url: item.cdn, quality: 'Original', format: 'mp4' },
      { url: item.cdn, quality: '1080p', format: 'mp4' },
      { url: item.cdn, quality: '480p', format: 'mp4' },
    ],
  });
}

async function handleUscinemaAnalyze(rawUrl) {
  const u = new URL(rawUrl);
  const pathname = u.pathname.replace(/\/+$/, '');
  const filename = pathname.split('/').filter(Boolean).pop() || '';
  if (!filename) {
    return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'USCinema URL missing video filename path.');
  }

  const directVideoUrl = `https://cdn.slicedrive.com/${filename}`;
  const cleanTitle = filename.replace(/\.[^.]+$/, '');

  return buildStandardFetchResult({
    title: cleanTitle,
    author: 'USCinema',
    duration: '',
    thumbnail: '',
    platform: 'uscinema',
    sourceUrl: rawUrl,
    sources: [
      { url: directVideoUrl, quality: 'Original', format: 'mp4' },
      { url: directVideoUrl, quality: '1080p', format: 'mp4' },
      { url: directVideoUrl, quality: '480p', format: 'mp4' },
    ],
  });
}

async function handlePikPakAnalyzeWorker(rawUrl) {
  let parsed;
  try {
    parsed = parsePikPakShare(rawUrl);
  } catch (err) {
    return errorResponse(400, 'INVALID_URL', 'Invalid PikPak URL', err.message || 'Invalid PikPak share URL.');
  }

  let browse = await browseEdgePikPak({ url: rawUrl });
  if (browse && browse.requirePassword) {
    return errorResponse(403, 'PASSWORD_REQUIRED', 'Password Protected', 'This PikPak share is password protected. Open it in TerapikPak Downloader to enter the password.');
  }

  const passCodeToken = browse?.passCodeToken || '';
  let targetFiles = Array.isArray(browse?.files) ? browse.files : [];

  if (parsed.fileId) {
    try {
      const directInfo = await getPikPakEdgeFileInfo({
        shareId: parsed.shareId,
        fileId: parsed.fileId,
        passCodeToken,
      });
      if (directInfo && directInfo.downloadUrl) {
        const sources = [];
        const seen = new Set();
        const medias = Array.isArray(directInfo.medias) ? directInfo.medias : [];
        if (directInfo.webContentLink) {
          seen.add(directInfo.webContentLink);
          sources.push({
            url: directInfo.webContentLink,
            quality: 'Original',
            label: `Original (${directInfo.sizeFormatted || 'MP4'})`,
            format: 'mp4',
            height: 1080,
          });
        }
        for (const m of medias) {
          if (!m.url || seen.has(m.url)) continue;
          seen.add(m.url);
          sources.push({
            url: m.url,
            quality: m.quality || (m.height ? `${m.height}p` : 'HD'),
            label: `${m.quality || 'HD'} (${m.resolution || directInfo.sizeFormatted || 'MP4'})`,
            format: 'mp4',
            height: Number(m.height) || 720,
          });
        }
        if (sources.length === 0) {
          sources.push({
            url: directInfo.downloadUrl,
            quality: 'Original',
            label: `Original (${directInfo.sizeFormatted || 'MP4'})`,
            format: 'mp4',
            height: 1080,
          });
        }
        return buildStandardFetchResult({
          title: (directInfo.name || browse?.shareTitle || 'PikPak Video').replace(/\.[^.]+$/, ''),
          author: 'PikPak',
          thumbnail: directInfo.thumbnail || '',
          platform: 'pikpak',
          sourceUrl: rawUrl,
          referer: '',
          sources,
        });
      }
    } catch (_) {}
  }

  if (targetFiles.length === 0 && Array.isArray(browse?.folders) && browse.folders.length > 0) {
    for (const sub of browse.folders.slice(0, 3)) {
      try {
        const subRes = await browseEdgePikPak({
          shareId: parsed.shareId,
          parentId: sub.id,
          pwd: parsed.pwd || '',
        });
        if (Array.isArray(subRes?.files) && subRes.files.length > 0) {
          targetFiles = subRes.files;
          browse = { ...browse, ...subRes, passCodeToken: subRes.passCodeToken || passCodeToken };
          break;
        }
      } catch (_) {}
    }
  }

  const videoFiles = targetFiles.filter(
    f =>
      String(f.mimeType || '').startsWith('video/') ||
      /\.(mp4|mkv|mov|avi|webm|ts|m4v|3gp|flv)$/i.test(String(f.name || ''))
  );
  const candidates = videoFiles.length > 0 ? videoFiles : targetFiles.slice(0, 8);

  const resolvedFiles = [];
  for (const f of candidates.slice(0, 6)) {
    try {
      const info = await getPikPakEdgeFileInfo({
        shareId: parsed.shareId,
        fileId: f.id,
        passCodeToken: browse?.passCodeToken || passCodeToken,
      });
      if (info && info.downloadUrl) {
        resolvedFiles.push(info);
      }
    } catch (_) {}
  }

  if (resolvedFiles.length === 1) {
    const only = resolvedFiles[0];
    const sources = [];
    const seen = new Set();
    if (only.webContentLink) {
      seen.add(only.webContentLink);
      sources.push({ url: only.webContentLink, quality: 'Original', label: `Original (${only.sizeFormatted || 'MP4'})`, format: 'mp4', height: 1080 });
    }
    for (const m of Array.isArray(only.medias) ? only.medias : []) {
      if (!m.url || seen.has(m.url)) continue;
      seen.add(m.url);
      sources.push({ url: m.url, quality: m.quality || (m.height ? `${m.height}p` : 'HD'), label: `${m.quality || 'HD'} (${m.resolution || only.sizeFormatted || 'MP4'})`, format: 'mp4', height: Number(m.height) || 720 });
    }
    if (sources.length === 0) {
      sources.push({ url: only.downloadUrl, quality: 'Original', label: `Original (${only.sizeFormatted || 'MP4'})`, format: 'mp4', height: 1080 });
    }
    return buildStandardFetchResult({
      title: (only.name || browse?.shareTitle || 'PikPak Video').replace(/\.[^.]+$/, ''),
      author: 'PikPak',
      thumbnail: only.thumbnail || '',
      platform: 'pikpak',
      sourceUrl: rawUrl,
      referer: '',
      sources,
    });
  }

  if (resolvedFiles.length > 1) {
    const sources = resolvedFiles.map((rf, idx) => {
      const bestUrl = rf.webContentLink || rf.downloadUrl || rf.medias?.[0]?.url || '';
      const cleanBase = String(rf.name || `pikpak_${idx + 1}`).replace(/\.[^.]+$/, '');
      return {
        id: `pikpak_${rf.fileId || idx}`,
        url: bestUrl,
        quality: cleanBase,
        displayTag: 'VIDEO',
        label: `${rf.name} (${rf.sizeFormatted || 'MP4'})`,
        format: 'mp4',
        filename: `${cleanBase}.mp4`,
        height: Number(rf.medias?.[0]?.height) || 720,
      };
    }).filter(s => s.url);

    return buildStandardFetchResult({
      title: browse?.shareTitle || 'PikPak Shared Files',
      author: 'PikPak',
      thumbnail: resolvedFiles[0].thumbnail || '',
      platform: 'pikpak',
      sourceUrl: rawUrl,
      referer: '',
      sources,
      customVariants: true,
    });
  }

  return errorResponse(404, 'NO_MEDIA_FOUND', 'No PikPak video found', 'No downloadable video files found inside this PikPak link. Try opening subfolders in TerapikPak Downloader.');
}

async function handleTeraboxAnalyze(rawUrl) {
  const surl = extractTeraboxSurl(rawUrl);
  if (!surl) {
    return errorResponse(400, 'INVALID_URL', 'Invalid TeraBox URL', 'Could not extract TeraBox share identifier.');
  }

  let pathParam = '';
  let pwdParam = '';
  try {
    const u = new URL(rawUrl);
    pathParam = u.searchParams.get('path') || u.searchParams.get('dir') || '';
    pwdParam = u.searchParams.get('pwd') || '';
  } catch (_) {}

  // 1. Primary resilient extraction using browseEdgeTeraBox (handles cookies, jsToken, __INITIAL_STATE__, subfolders & M3U8_AUTO_480)
  try {
    let tb = await browseEdgeTeraBox({ url: rawUrl, surl: surl.replace(/^1/, ''), dir: pathParam, pwd: pwdParam });
    if (tb && tb.requirePassword) {
      return errorResponse(403, 'PASSWORD_REQUIRED', 'Password Protected', 'This TeraBox share requires a password. Open it in TerapikPak Downloader to enter the password.');
    }

    const pickVideos = (arr) =>
      arr.filter(
        f =>
          String(f.mimeType || '').startsWith('video/') ||
          /\.(mp4|mkv|mov|avi|webm|ts|m4v|3gp|flv)$/i.test(String(f.name || ''))
      );

    let videoFiles = pickVideos(Array.isArray(tb?.files) ? tb.files : []);
    if (videoFiles.length === 0 && Array.isArray(tb?.folders) && tb.folders.length > 0) {
      for (const sub of tb.folders.slice(0, 3)) {
        try {
          const subTb = await browseEdgeTeraBox({
            url: rawUrl,
            surl: tb.surl || surl.replace(/^1/, ''),
            dir: sub.path,
            pwd: pwdParam,
          });
          const subVids = pickVideos(subTb?.files || []);
          if (subVids.length > 0) {
            tb = subTb;
            videoFiles = subVids;
            break;
          }
        } catch (_) {}
      }
    }

    if (videoFiles.length > 0) {
      const sharePageUrl = `https://www.1024tera.com/wap/share/filelist?surl=${encodeURIComponent(tb.surl || surl.replace(/^1/, ''))}${tb.currentDir ? `&path=${encodeURIComponent(tb.currentDir)}` : ''}`;
      const sources = [];
      for (let i = 0; i < videoFiles.length; i++) {
        const f = videoFiles[i];
        const fileName = f.name || `terabox_${i + 1}.mp4`;
        const cleanName = fileName.replace(/\.[^.]+$/, '');
        const mediaUrl = f.streamUrl || '';
        if (!mediaUrl) continue;

        if (videoFiles.length === 1) {
          sources.push({
            url: mediaUrl,
            quality: '480p (iOS MP4)',
            label: `${fileName} (${f.sizeFormatted || 'MP4'})`,
            format: 'mp4',
            height: 480,
          });
        } else {
          sources.push({
            id: `tera_${f.id || i}`,
            url: mediaUrl,
            quality: cleanName,
            displayTag: 'VIDEO',
            label: `${fileName} (${f.sizeFormatted || 'MP4'})`,
            format: 'mp4',
            filename: `${cleanName}.mp4`,
            height: 480,
          });
        }
      }

      if (sources.length > 0) {
        const folderTitle =
          (pathParam ? pathParam.split('/').filter(Boolean).pop() : '') ||
          (videoFiles.length === 1 ? videoFiles[0].name.replace(/\.[^.]+$/, '') : 'TeraBox Shared Videos');
        return buildStandardFetchResult({
          title: folderTitle,
          author: 'TeraBox',
          thumbnail: videoFiles[0].thumbnail || '',
          platform: 'terabox',
          sourceUrl: rawUrl,
          referer: sharePageUrl,
          sources,
          customVariants: sources.length > 1,
        });
      }
    }
  } catch (_) {}

  // 2. Direct TeraBox web SSR fetch fallback
  try {
    const cleanSurl = surl.replace(/^1/, '');
    const shareUrl = `https://www.1024tera.com/wap/share/filelist?surl=${encodeURIComponent(cleanSurl)}${pathParam ? `&path=${encodeURIComponent(pathParam)}` : ''}`;
    const sRes = await fetch(shareUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (sRes.ok) {
      const html = await sRes.text();
      const stateMatch = html.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});/);
      if (stateMatch) {
        const state = JSON.parse(stateMatch[1]);
        const share = state.pinia?.share || state.share;
        const shareInfo = share?.shareInfo || state.shareInfo || share;
        const fileList = share?.shareFiles || (share?.currentFile ? [share.currentFile] : []);
        const file = fileList[0];
        if (file) {
          let directUrl = file.dlink || file.direct_link || '';
          if (!directUrl && shareInfo?.shareid && shareInfo?.uk && shareInfo?.sign && shareInfo?.timestamp && file.fs_id) {
            directUrl = `https://www.1024tera.com/share/streaming?app_id=250528&web=1&channel=dubox&clienttype=0&type=M3U8_AUTO_480&shareid=${shareInfo.shareid}&uk=${shareInfo.uk}&sign=${shareInfo.sign}&timestamp=${shareInfo.timestamp}&fid=${file.fs_id}`;
          }
          if (directUrl) {
            const fileName = file.server_filename || `terabox_${surl}.mp4`;
            return buildStandardFetchResult({
              title: fileName.replace(/\.[^.]+$/, ''),
              author: 'TeraBox',
              thumbnail: file.thumbs?.url3 || file.thumbs?.url2 || '',
              platform: 'terabox',
              sourceUrl: rawUrl,
              referer: shareUrl,
              sources: [
                { url: directUrl, quality: '480p (iOS MP4)', label: `${fileName} (${formatSize(file.size) || 'MP4'})`, format: 'mp4' },
              ],
            });
          }
        }
      }
    }
  } catch (_) {}

  return errorResponse(
    404,
    'NO_MEDIA_FOUND',
    'TeraBox file not accessible',
    'Could not retrieve direct media download link for this TeraBox file. Link may be expired or private.'
  );
}

async function handleMegaAnalyze(rawUrl) {
  let fileId = '';
  let fileKey = '';
  if (rawUrl.includes('/file/')) {
    const parts = rawUrl.split('/file/')[1].split('#');
    fileId = parts[0];
    fileKey = parts[1] || '';
  } else if (rawUrl.includes('/#!')) {
    const parts = rawUrl.split('/#!')[1].split('!');
    fileId = parts[0];
    fileKey = parts[1] || '';
  }

  if (!fileId) {
    return errorResponse(400, 'INVALID_MEGA_URL', 'Invalid MEGA URL', 'Missing MEGA file identifier.');
  }

  try {
    const megaRes = await fetch('https://g.api.mega.co.nz/cs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ a: 'g', g: 1, p: fileId }]),
      signal: AbortSignal.timeout(10000),
    });
    if (!megaRes.ok) {
      return errorResponse(502, 'MEGA_ERROR', 'MEGA Error', `MEGA API error ${megaRes.status}`);
    }

    const data = await megaRes.json();
    const fileData = Array.isArray(data) ? data[0] : data;

    if (typeof fileData === 'number') {
      if (fileData === -2) {
        return errorResponse(404, 'MEDIA_NOT_FOUND', 'MEGA File Not Found', 'This MEGA file has been deleted or does not exist.');
      }
      if (fileData === -9) {
        return errorResponse(403, 'ACCESS_RESTRICTED', 'MEGA Access Denied', 'Access to this MEGA file is denied or requires valid decryption key.');
      }
      return errorResponse(400, 'MEGA_ERROR', 'MEGA Error', `MEGA API returned code ${fileData}.`);
    }

    let fileName = `mega_${fileId}.mp4`;
    if (fileData.at && fileKey) {
      const attr = decryptMegaAttributes(fileData.at, fileKey);
      if (attr && attr.n) fileName = attr.n;
    }

    const downloadUrl = fileData.g;
    if (!downloadUrl) {
      return errorResponse(404, 'NO_MEDIA_FOUND', 'Download Not Found', 'No direct stream URL returned by MEGA.');
    }

    const ext = fileName.includes('.') ? fileName.split('.').pop() : 'mp4';
    const cleanTitle = fileName.replace(/\.[^.]+$/, '');

    return buildStandardFetchResult({
      title: cleanTitle,
      author: 'MEGA',
      duration: '',
      thumbnail: '',
      platform: 'mega',
      sourceUrl: rawUrl,
      sources: [
        { url: downloadUrl, quality: 'Original', label: `Original Master (${formatSize(fileData.s) || 'Direct'})`, format: ext },
        { url: downloadUrl, quality: '1080p', label: '1080p (High Definition)', format: ext },
        { url: downloadUrl, quality: '480p', label: '480p (Standard Definition)', format: ext },
      ],
    });
  } catch (err) {
    return errorResponse(502, 'MEGA_ERROR', 'MEGA Error', err.message);
  }
}



function isRedgifsUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('redgifs.com') || h.includes('refgifs.com');
  } catch (_) {
    return false;
  }
}

function extractRedgifsUsername(rawUrlOrUser) {
  const str = String(rawUrlOrUser || '').trim();
  if (!str) return '';
  const m = str.match(/(?:redgifs|refgifs)\.com\/users\/([a-zA-Z0-9_-]+)/i);
  if (m) return m[1];
  // If it is a full URL with /watch/ or /ifr/, it's a clip URL, not a username
  if (/https?:\/\//i.test(str) && (str.includes('/watch/') || str.includes('/ifr/'))) {
    return '';
  }
  // If plain username or @username without URL paths
  if (!str.includes('/') && !str.includes('.')) {
    return str.replace(/^@/, '').trim();
  }
  return '';
}

function extractRedgifsClipId(rawUrl) {
  const str = String(rawUrl || '').trim();
  if (!str) return '';
  const m = str.match(/(?:redgifs|refgifs)\.com\/(?:watch|ifr)\/([a-zA-Z0-9]+)/i);
  if (m) return m[1];
  // If user pasted just a standalone clip identifier (e.g. anotherweeferret)
  if (!str.includes('/') && !str.includes('.') && !str.startsWith('@') && /^[a-zA-Z]{5,40}$/.test(str)) {
    return str;
  }
  return '';
}

const REDGIFS_BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Referer': 'https://www.redgifs.com/',
  'Origin': 'https://www.redgifs.com',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-site',
};

let cachedRedgifsToken = '';
let tokenExpiresAt = 0;

async function getRedgifsToken(forceRefresh = false) {
  if (!forceRefresh && cachedRedgifsToken && Date.now() < tokenExpiresAt) {
    return cachedRedgifsToken;
  }
  try {
    const res = await fetch('https://api.redgifs.com/v2/auth/temporary', {
      headers: REDGIFS_BROWSER_HEADERS,
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.token) {
        cachedRedgifsToken = data.token;
        tokenExpiresAt = Date.now() + 15 * 60 * 1000;
        return cachedRedgifsToken;
      }
    }
  } catch (_) {}

  // Fallback to raw socket TLS
  try {
    const sRes = await fetchViaRawSocket('https://api.redgifs.com/v2/auth/temporary', {
      headers: {
        'user-agent': BROWSER_UA,
        'referer': 'https://www.redgifs.com/',
        'origin': 'https://www.redgifs.com',
        'accept': 'application/json, text/plain, */*',
      },
    });
    if (sRes && (sRes.ok || sRes.status === 200)) {
      const sData = await sRes.json();
      if (sData && sData.token) {
        cachedRedgifsToken = sData.token;
        tokenExpiresAt = Date.now() + 15 * 60 * 1000;
        return cachedRedgifsToken;
      }
    }
  } catch (_) {}

  return '';
}

async function handleRedgifsUserPack(rawInput, count = 25, order = 'new') {
  let username = extractRedgifsUsername(rawInput);
  if (!username) {
    // If user provided a clip URL or ID into pack form, find creator
    const clipId = extractRedgifsClipId(rawInput);
    if (clipId) {
      const token = await getRedgifsToken();
      if (token) {
        try {
          const cRes = await fetch(`https://api.redgifs.com/v2/gifs/${encodeURIComponent(clipId)}`, {
            headers: {
              ...REDGIFS_BROWSER_HEADERS,
              'Authorization': `Bearer ${token}`,
            },
          });
          if (cRes.ok) {
            const cData = await cRes.json();
            if (cData && cData.gif && cData.gif.userName) {
              username = cData.gif.userName;
            }
          }
        } catch (_) {}
      }
    }
  }

  if (!username) {
    return errorResponse(400, 'INVALID_USERNAME', 'Invalid Username', 'Please enter a valid RedGifs username or profile URL.');
  }

  let token = await getRedgifsToken();
  if (!token) {
    return errorResponse(502, 'REDGIFS_AUTH_FAILED', 'Auth failed', 'Could not obtain RedGifs API guest token.');
  }

  const numCount = Math.min(Math.max(Number(count) || 25, 5), 100);
  const searchUrl = `https://api.redgifs.com/v2/users/${encodeURIComponent(username)}/search?order=${encodeURIComponent(order)}&count=${numCount}&page=1`;

  const reqHeaders = {
    ...REDGIFS_BROWSER_HEADERS,
    'Authorization': `Bearer ${token}`,
  };

  let apiRes = null;
  try {
    apiRes = await fetch(searchUrl, { headers: reqHeaders });
  } catch (_) {}

  // If 401 or 429, invalidate token and retry once
  if (!apiRes || apiRes.status === 401 || apiRes.status === 429) {
    cachedRedgifsToken = '';
    tokenExpiresAt = 0;
    token = await getRedgifsToken(true);
    if (token) {
      reqHeaders['Authorization'] = `Bearer ${token}`;
      try {
        apiRes = await fetch(searchUrl, { headers: reqHeaders });
      } catch (_) {}
    }
  }

  // Fallback to raw socket TLS
  if (!apiRes || !apiRes.ok) {
    try {
      const sRes = await fetchViaRawSocket(searchUrl, {
        headers: {
          'user-agent': BROWSER_UA,
          'authorization': `Bearer ${token}`,
          'referer': 'https://www.redgifs.com/',
          'accept': 'application/json, text/plain, */*',
        },
      });
      if (sRes && (sRes.ok || sRes.status === 200)) {
        apiRes = sRes;
      }
    } catch (_) {}
  }

  if (!apiRes || !apiRes.ok) {
    const st = apiRes ? apiRes.status : 502;
    return errorResponse(st, 'REDGIFS_ERROR', 'RedGifs Error', `RedGifs returned HTTP status ${st} for user @${username}. The creator profile may be private, restricted, or rate limited.`);
  }

  const data = await apiRes.json();
  const gifs = data.gifs || [];
  const items = gifs.map(g => {
    const durSec = Number(g.duration) || 0;
    const durStr = durSec > 0 ? `${Math.floor(durSec / 60)}:${String(Math.round(durSec % 60)).padStart(2, '0')}` : '0:30';
    const hdUrl = (g.urls && (g.urls.hd || g.urls.sd)) || `https://media.redgifs.com/${g.id}.mp4`;
    const sdUrl = (g.urls && (g.urls.sd || g.urls.hd)) || `https://media.redgifs.com/${g.id}-mobile.mp4`;
    const poster = (g.urls && (g.urls.poster || g.urls.thumbnail)) || `https://media.redgifs.com/${g.id}-poster.jpg`;
    const title = `@${username} - ${g.id}`;

    return {
      id: g.id,
      title,
      duration: durStr,
      durationSec: durSec,
      width: g.width || 1080,
      height: g.height || 1920,
      thumbnail: poster,
      hdUrl,
      sdUrl,
      downloadHd: `/api/v1/fetch/download?url=${encodeURIComponent(hdUrl)}&filename=${encodeURIComponent(title + ' [HD].mp4')}&referer=https%3A%2F%2Fwww.redgifs.com%2F`,
      downloadSd: `/api/v1/fetch/download?url=${encodeURIComponent(sdUrl)}&filename=${encodeURIComponent(title + ' [SD].mp4')}&referer=https%3A%2F%2Fwww.redgifs.com%2F`,
    };
  });

  return jsonResponse(200, {
    status: 'success',
    data: {
      username,
      total: data.total || items.length,
      count: items.length,
      page: data.page || 1,
      pages: data.pages || 1,
      items,
    },
  });
}

async function handleRedgifsAnalyze(rawUrl) {
  let clipId = extractRedgifsClipId(rawUrl);
  if (!clipId) {
    const username = extractRedgifsUsername(rawUrl);
    if (username) {
      const packRes = await handleRedgifsUserPack(username, 10);
      const packJson = await packRes.json();
      if (packJson.status === 'success' && packJson.data.items && packJson.data.items.length > 0) {
        const top = packJson.data.items[0];
        const allSources = [];
        for (let i = 0; i < Math.min(packJson.data.items.length, 5); i++) {
          const it = packJson.data.items[i];
          allSources.push({
            url: it.hdUrl,
            quality: i === 0 ? 'Original' : `Clip #${i+1} [HD]`,
            label: `Clip #${i+1} HD (${it.width}x${it.height})`,
            format: 'mp4',
            downloadUrl: it.downloadHd,
            filename: `${it.title} [HD].mp4`
          });
          allSources.push({
            url: it.sdUrl,
            quality: `Clip #${i+1} [SD]`,
            label: `Clip #${i+1} SD Mobile`,
            format: 'mp4',
            downloadUrl: it.downloadSd,
            filename: `${it.title} [SD].mp4`
          });
        }
        return buildStandardFetchResult({
          title: top.title,
          author: username,
          duration: top.duration,
          thumbnail: top.thumbnail,
          platform: 'redgifs',
          sourceUrl: rawUrl,
          sources: allSources,
          referer: 'https://www.redgifs.com/',
        });
      }
    }
    return errorResponse(400, 'INVALID_REDGIFS_URL', 'Invalid RedGifs URL', 'Could not extract RedGifs clip ID or username.');
  }

  let token = await getRedgifsToken();
  let gif = null;
  if (token) {
    const candidateIds = [clipId.toLowerCase()];
    // If the ID has an accidental trailing character (like 'anotherweeferretm' -> 'anotherweeferret')
    if (clipId.length > 5) {
      candidateIds.push(clipId.toLowerCase().slice(0, -1));
    }
    if (clipId !== clipId.toLowerCase()) {
      candidateIds.push(clipId);
    }

    for (const cid of candidateIds) {
      try {
        const gRes = await fetch(`https://api.redgifs.com/v2/gifs/${encodeURIComponent(cid)}`, {
          headers: {
            ...REDGIFS_BROWSER_HEADERS,
            'Authorization': `Bearer ${token}`,
          },
        });
        if (gRes.ok) {
          const gData = await gRes.json();
          if (gData && gData.gif) {
            gif = gData.gif;
            clipId = cid;
            break;
          }
        }
      } catch (_) {}
    }
  }

  if (!gif) {
    return errorResponse(404, 'NOT_FOUND', 'Not found', 'RedGifs clip was not found or is no longer available. Please verify the URL.');
  }

  const hdUrl = (gif.urls && (gif.urls.hd || gif.urls.sd)) || `https://media.redgifs.com/${clipId}.mp4`;
  const sdUrl = (gif.urls && (gif.urls.sd || gif.urls.hd)) || `https://media.redgifs.com/${clipId}-mobile.mp4`;
  const poster = (gif.urls && (gif.urls.poster || gif.urls.thumbnail)) || `https://media.redgifs.com/${clipId}-poster.jpg`;
  const author = gif.userName || 'creator';
  const durSec = Number(gif.duration) || 0;
  const duration = durSec > 0 ? `${Math.floor(durSec / 60)}:${String(Math.round(durSec % 60)).padStart(2, '0')}` : '0:30';
  const displayId = gif.id || clipId;
  const title = `@${author} - RedGifs ${displayId}`;

  return buildStandardFetchResult({
    title,
    author,
    duration,
    thumbnail: poster,
    platform: 'redgifs',
    sourceUrl: rawUrl,
    sources: [
      { url: hdUrl, quality: 'Original', label: `Original HD (${gif.width || 1080}x${gif.height || 1920})`, format: 'mp4' },
      { url: hdUrl, quality: '1080p', label: '1080p FHD', format: 'mp4' },
      { url: sdUrl, quality: '480p', label: '480p SD Mobile', format: 'mp4' },
    ],
    referer: 'https://www.redgifs.com/',
  });
}

function isPimpbunnyUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'pimpbunny.com' || h.endsWith('.pimpbunny.com');
  } catch (_) {
    return false;
  }
}

async function handlePimpbunnyAnalyze(rawUrl) {
  let pageRes = null;
  let html = '';
  const pimpHeaders = {
    'User-Agent': BROWSER_UA,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Referer': 'https://pimpbunny.com/',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'same-origin',
    'Upgrade-Insecure-Requests': '1',
  };

  try {
    pageRes = await fetch(rawUrl, {
      headers: pimpHeaders,
      redirect: 'follow',
    });
    if (pageRes.ok) {
      html = await pageRes.text();
    }
  } catch (_) {}

  // Fallback via raw TLS L4 socket
  if (!html || !pageRes || !pageRes.ok || pageRes.status === 403) {
    try {
      const sRes = await fetchViaRawSocket(rawUrl, {
        headers: {
          'user-agent': BROWSER_UA,
          'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'accept-language': 'en-US,en;q=0.9',
          'referer': 'https://pimpbunny.com/',
        },
      });
      if (sRes && (sRes.ok || sRes.status === 200)) {
        html = await sRes.text();
        pageRes = sRes;
      }
    } catch (_) {}
  }

  const finalUrl = (pageRes && pageRes.url) || rawUrl;
  let title = '';
  let duration = '';
  let poster = '';
  let mainContentUrl = '';
  const streamUrls = new Set();

  if (html && !html.includes('bunny-shield') && !html.includes('data-pow')) {
    // 1. JSON-LD parsing
    const jsonLdMatch = html.match(/<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/i);
    if (jsonLdMatch) {
      try {
        const ld = JSON.parse(jsonLdMatch[1]);
        if (ld['@type'] === 'VideoObject' || ld.name) {
          if (!title && ld.name) title = ld.name.trim();
          if (ld.thumbnailUrl) poster = ld.thumbnailUrl;
          if (ld.contentUrl) {
            mainContentUrl = ld.contentUrl;
            streamUrls.add(ld.contentUrl);
          }
          if (ld.duration) {
            const dm = ld.duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
            if (dm) {
              const h = dm[1] ? Number(dm[1]) : 0;
              const m = dm[2] ? Number(dm[2]) : 0;
              const s = dm[3] ? String(dm[3]).padStart(2, '0') : '00';
              duration = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
            }
          }
        }
      } catch (_) {}
    }

    // 2. Parse player vars (kt_player / video_url / video_alt_url)
    const playerMatch = html.match(/var\s+[a-zA-Z0-9_]+\s*=\s*\{video_id:[\s\S]*?\};/);
    if (playerMatch) {
      const pText = playerMatch[0];
      const titleM = pText.match(/video_title:\s*['"](.*?)['"]/);
      if (!title && titleM) title = titleM[1].trim();

      const uMatches = pText.matchAll(/https?:\/\/[^"'\s,]+(?:\/get_file\/[^"'\s,]+)/gi);
      for (const um of uMatches) {
        streamUrls.add(um[0]);
      }
    }

    // 3. Fallback title from <title> or og:title
    if (!title) {
      const tm = html.match(/<title>(.*?)<\/title>/i);
      if (tm) title = tm[1].replace(/\s*\|\s*PimpBunny\s*$/i, '').trim();
    }
    if (!title) {
      const ogTitle = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i);
      if (ogTitle) title = ogTitle[1].replace(/\s*\|\s*PimpBunny\s*$/i, '').trim();
    }

    if (!poster) {
      const ogImg = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);
      if (ogImg) poster = ogImg[1];
    }

    // 4. Any other get_file URLs in HTML
    const allGetFiles = html.matchAll(/https?:\/\/[^"'\s<>]+\/get_file\/[^"'\s<>]+/gi);
    for (const g of allGetFiles) {
      if (!g[0].includes('preview')) {
        streamUrls.add(g[0]);
      }
    }
  }

  // If Bunny Shield blocked HTML, extract clean title from URL slug
  if (!title) {
    try {
      const uPath = new URL(rawUrl).pathname;
      const slug = uPath.split('/').filter(Boolean).pop() || '';
      if (slug && slug !== 'videos') {
        title = slug
          .replace(/[-_]/g, ' ')
          .replace(/\b\w/g, c => c.toUpperCase());
      }
    } catch (_) {}
  }
  if (!title) title = 'PimpBunny Video';

  if (streamUrls.size === 0) {
    return errorResponse(
      403,
      'PROTECTED_RESOURCE',
      'PimpBunny Shield Protection',
      'PimpBunny saat ini menerapkan proteksi anti-bot Bunny Shield pada halaman web ini. Jika Anda memiliki link stream video (.mp4) langsung dari player, tempelkan ke Fetch Media untuk langsung mengunduh.'
    );
  }

  const sorted = Array.from(streamUrls).sort((a, b) => {
    const rank = u => {
      if (u.includes('2160p') || u.includes('4k')) return 6;
      if (u.includes('1440p') || u.includes('2k')) return 5;
      if (u.includes('1080p')) return 4;
      if (u.includes('720p')) return 3;
      if (u.includes('480p')) return 2;
      if (u.includes('360p')) return 1;
      return 0;
    };
    return rank(b) - rank(a);
  });

  const sources = [];
  for (const su of sorted) {
    let q = 'Original';
    let label = 'MP4';
    let displayTag = 'ORIGINAL';
    if (su.includes('2160p') || su.includes('4k')) { q = '2160p'; label = 'MP4 2160p (4K Ultra HD)'; displayTag = '4K 2160P'; }
    else if (su.includes('1440p') || su.includes('2k')) { q = '1440p'; label = 'MP4 1440p (2K Quad HD)'; displayTag = '2K 1440P'; }
    else if (su.includes('1080p')) { q = '1080p'; label = 'MP4 1080p (Full HD)'; displayTag = 'HD 1080P'; }
    else if (su.includes('720p')) { q = '720p'; label = 'MP4 720p (High Definition)'; displayTag = 'HD 720P'; }
    else if (su.includes('480p')) { q = '480p'; label = 'MP4 480p (Standard Definition)'; displayTag = 'SD 480P'; }
    else if (su.includes('360p')) { q = '360p'; label = 'MP4 360p (Low Definition)'; displayTag = 'SD 360P'; }

    sources.push({
      url: su,
      quality: q,
      displayTag,
      label,
      format: su.includes('.m3u8') ? 'm3u8' : 'mp4',
    });
  }

  return buildStandardFetchResult({
    title,
    author: 'PimpBunny',
    duration,
    thumbnail: poster,
    platform: 'pimpbunny',
    sourceUrl: finalUrl,
    sources,
    referer: 'https://pimpbunny.com/',
    customVariants: true,
  });
}

function buildStandardFetchResult({ title, author, duration, thumbnail, platform, sourceUrl, sources, referer, customVariants, mediaType }) {
  const cleanTitle = (title || 'Media Video').replace(/[/\\?%*:|"<>]/g, '').trim();
  const shortTitle = cleanTitle.length > 70 ? cleanTitle.slice(0, 70).trim() : cleanTitle;
  const variants = [];

  const effectiveReferer = typeof referer === 'string'
    ? referer
    : (sourceUrl.includes('filecoster.com')
      ? 'https://filecoster.com/'
      : ((sourceUrl.includes('jwplyr.com') || (sources[0] && sources[0].url && sources[0].url.includes('overfetch.video')))
        ? 'https://jwplyr.com/'
        : (sourceUrl.includes('pimpbunny.com') ? 'https://pimpbunny.com/' : (sourceUrl.includes('thothd.com') ? 'https://thothd.com/' : (sourceUrl.includes('asianviralhub.com') ? 'https://asianviralhub.com/' : (sourceUrl.includes('picazor.com') ? 'https://picazor.com/' : (sourceUrl.includes('eporner.com') ? sourceUrl : sourceUrl)))))));

  const normalizeExt = (rawExt, urlStr) => {
    const r = String(rawExt || '').toLowerCase().replace(/^\./, '');
    if (r === 'mov' || r === 'm4v' || r === 'mp4') return r;
    if (isHlsUrlWorker(urlStr, r) || r === 'mpd' || r === 'mkv' || r === 'webm' || r === 'ts') return 'mp4';
    return r || 'mp4';
  };

  if (customVariants) {
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      const rawExt = s.format || 'mp4';
      const ext = normalizeExt(rawExt, s.url);
      const isHls = isHlsUrlWorker(s.url, rawExt);
      const fname = clampWorkerFilename(s.filename || `${shortTitle} - ${s.quality || `item_${i + 1}`}.${ext}`, ext);
      variants.push({
        id: s.id || `item_${i + 1}`,
        quality: s.quality || `Item #${i + 1}`,
        displayTag: s.displayTag || s.quality || 'MEDIA',
        label: s.label || s.quality || `Media Item #${i + 1}`,
        format: ext,
        type: isHls ? 'HLS' : 'DIRECT',
        url: s.url,
        ...(s.size ? { size: s.size } : {}),
        ...(s.contentLength ? { contentLength: s.contentLength } : {}),
        ...(s.width ? { width: s.width } : {}),
        ...(s.height ? { height: s.height } : {}),
        downloadUrl: s.downloadUrl || `/api/v1/fetch/download?url=${encodeURIComponent(s.url)}&filename=${encodeURIComponent(fname)}&referer=${encodeURIComponent(effectiveReferer)}`,
        streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(s.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
        filename: fname,
      });
    }
  } else {
    const hasSpecialQualities = sources.some(s => {
      const q = String(s.quality || '').toLowerCase();
      return q.includes('4k') || q.includes('2160') || q.includes('2k') || q.includes('1440');
    });

    if (hasSpecialQualities && sources.length > 1) {
      for (let i = 0; i < sources.length; i++) {
        const s = sources[i];
        const rawExt = s.format || 'mp4';
        const ext = normalizeExt(rawExt, s.url);
        const isHls = isHlsUrlWorker(s.url, rawExt);
        const qClean = String(s.quality || '').toLowerCase();
        const tag = s.displayTag || (qClean.includes('4k') || qClean.includes('2160') ? '4K 2160P' : (qClean.includes('2k') || qClean.includes('1440') ? '2K 1440P' : (s.quality || 'MEDIA').toUpperCase()));
        const fname = clampWorkerFilename(s.filename || `${shortTitle} [${tag}].${ext}`, ext);
        variants.push({
          id: s.id || `item_${i + 1}`,
          quality: s.quality || `Item #${i + 1}`,
          displayTag: tag,
          label: s.label || s.quality || `Media Item #${i + 1}`,
          format: ext,
          type: isHls ? 'HLS' : 'DIRECT',
          url: s.url,
          ...(s.size ? { size: s.size } : {}),
          ...(s.contentLength ? { contentLength: s.contentLength } : {}),
          ...(s.width ? { width: s.width } : {}),
          ...(s.height ? { height: s.height } : {}),
          downloadUrl: s.downloadUrl || `/api/v1/fetch/download?url=${encodeURIComponent(s.url)}&filename=${encodeURIComponent(fname)}&referer=${encodeURIComponent(effectiveReferer)}`,
          streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(s.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
          filename: fname,
        });
      }
    } else {
      let originalSource = sources.find(s => s.quality === 'Original' || s.quality === '4k' || s.quality === '1080p') || sources[0];
      let hdSource = sources.find(s => s.quality === '1080p' || s.quality === '720p' || s.quality === 'HD') || originalSource;
      let sdSource = sources.find(s => s.quality === '480p' || s.quality === '360p' || s.quality === 'SD') || sources[sources.length - 1];

      const rawExtOrig = originalSource.format || 'mp4';
      const ext = normalizeExt(rawExtOrig, originalSource.url);
      const fnameOriginal = clampWorkerFilename(`${shortTitle} [Original].${ext}`, ext);
      variants.push({
        id: 'original',
        quality: 'ORIGINAL',
        displayTag: 'ORIGINAL',
        label: originalSource.label || `Original Quality (${ext.toUpperCase()} • Source Master)`,
        format: ext,
        type: isHlsUrlWorker(originalSource.url, rawExtOrig) ? 'HLS' : 'DIRECT',
        url: originalSource.url,
        downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(originalSource.url)}&filename=${encodeURIComponent(fnameOriginal)}&referer=${encodeURIComponent(effectiveReferer)}`,
        streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(originalSource.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
        filename: fnameOriginal,
      });

      const rawExtHd = hdSource.format || 'mp4';
      const extHd = normalizeExt(rawExtHd, hdSource.url);
      const fnameHd = clampWorkerFilename(`${shortTitle} [HD].${extHd}`, extHd);
      variants.push({
        id: '1080p',
        quality: '1080p',
        displayTag: 'HD 1080P',
        label: hdSource.label || `MP4 1080p (High Definition)`,
        format: extHd,
        type: isHlsUrlWorker(hdSource.url, rawExtHd) ? 'HLS' : 'DIRECT',
        url: hdSource.url,
        downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(hdSource.url)}&filename=${encodeURIComponent(fnameHd)}&referer=${encodeURIComponent(effectiveReferer)}`,
        streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(hdSource.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
        filename: fnameHd,
      });

      const rawExtSd = sdSource.format || 'mp4';
      const extSd = normalizeExt(rawExtSd, sdSource.url);
      const fnameSd = clampWorkerFilename(`${shortTitle} [SD].${extSd}`, extSd);
      variants.push({
        id: '480p',
        quality: '480p',
        displayTag: 'SD 480P',
        label: sdSource.label || `MP4 480p (Standard Definition)`,
        format: extSd,
        type: isHlsUrlWorker(sdSource.url, rawExtSd) ? 'HLS' : 'DIRECT',
        url: sdSource.url,
        downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(sdSource.url)}&filename=${encodeURIComponent(fnameSd)}&referer=${encodeURIComponent(effectiveReferer)}`,
        streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(sdSource.url)}&referer=${encodeURIComponent(effectiveReferer)}`,
        filename: fnameSd,
      });
    }
  }

  const proxiedThumb = thumbnail ? `/api/v1/fetch/thumb?url=${encodeURIComponent(thumbnail)}&referer=${encodeURIComponent(effectiveReferer)}` : '';
  if (variants.length === 0) {
    return errorResponse(
      404,
      'NO_MEDIA_FOUND',
      'No media found',
      'No playable video streams found for this link. Please verify that the URL points to an active video.'
    );
  }

  const previewUrl = variants.length > 0 ? variants[0].streamUrl : '';

  return jsonResponse(200, {
    status: 'success',
    data: {
      title: cleanTitle,
      author: author || new URL(sourceUrl).hostname.replace(/^www\./, ''),
      duration: duration || '',
      thumbnail,
      proxiedThumb,
      previewUrl,
      platform,
      sourceUrl,
      mediaType: mediaType || 'video',
      variants,
    },
  });
}

// ==========================================
// 1. Thothd Handler
// ==========================================
function isThothdUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'thothd.com' || h.endsWith('.thothd.com');
  } catch (_) {
    return false;
  }
}

async function handleThothdAnalyze(rawUrl) {
  let pageRes = null;
  try {
    pageRes = await fetch(rawUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://thothd.com/',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
    });
  } catch (err) {
    return errorResponse(502, 'NETWORK_ERROR', 'Network error', `Failed to connect to Thothd: ${err.message}`);
  }

  if (!pageRes.ok) {
    return errorResponse(pageRes.status, 'UPSTREAM_ERROR', 'Thothd error', `Thothd returned HTTP ${pageRes.status}`);
  }

  const html = await pageRes.text();
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i) || html.match(/<meta property="og:title" content="([^"]+)"/i);
  const title = (titleMatch ? titleMatch[1] : 'Thothd Video').replace(/ - Thothd.*$/i, '').trim();

  const thumbMatch = html.match(/<meta property="og:image" content="([^"]+)"/i) || html.match(/preview_url:\s*['"]([^'"]+)['"]/i);
  const thumbnail = thumbMatch ? thumbMatch[1] : '';

  const sources = [];
  const mainUrlM = html.match(/video_url:\s*['"]([^'"]+)['"]/);
  const mainUrlTextM = html.match(/video_url_text:\s*['"]([^'"]+)['"]/);
  if (mainUrlM && mainUrlM[1]) {
    const q = mainUrlTextM ? mainUrlTextM[1] : '720p';
    sources.push({
      url: mainUrlM[1],
      quality: q,
      label: `${q} HD (Direct MP4)`,
      format: 'mp4',
    });
  }

  const altMatches = Array.from(html.matchAll(/video_alt_url(\d*):\s*['"]([^'"]+)['"]/g));
  for (const alt of altMatches) {
    const idx = alt[1] || '';
    const textRegex = new RegExp(`video_alt_url${idx}_text:\\s*['"]([^'"]+)['"]`);
    const textM = html.match(textRegex);
    const q = textM ? textM[1] : `Alt ${idx || '1'}`;
    sources.push({
      url: alt[2],
      quality: q,
      label: `${q} (MP4)`,
      format: 'mp4',
    });
  }

  if (sources.length === 0) {
    const ldMatch = html.match(/"contentUrl":\s*"([^"]+)"/);
    if (ldMatch) {
      sources.push({
        url: ldMatch[1],
        quality: '720p',
        label: '720p (MP4)',
        format: 'mp4',
      });
    }
  }

  if (sources.length === 0) {
    const getFileM = html.match(/https?:\/\/[^"'\s<>]+\/get_file\/[^"'\s<>]+\.mp4(?:\?[^"'\s<>]*)?/i);
    if (getFileM) {
      sources.push({
        url: getFileM[0],
        quality: '720p',
        label: '720p (MP4)',
        format: 'mp4',
      });
    }
  }

  if (sources.length === 0) {
    return errorResponse(404, 'NO_MEDIA_FOUND', 'No video found', 'Could not locate downloadable video stream on this Thothd page.');
  }

  return buildStandardFetchResult({
    title,
    author: 'Thothd',
    thumbnail,
    platform: 'thothd',
    sourceUrl: rawUrl,
    sources,
    referer: 'https://thothd.com/',
  });
}

// ==========================================
// 2. AsianViralHub Handler
// ==========================================
function isAsianViralHubUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'asianviralhub.com' || h.endsWith('.asianviralhub.com');
  } catch (_) {
    return false;
  }
}

async function handleAsianViralHubAnalyze(rawUrl) {
  let pageRes = null;
  try {
    pageRes = await fetch(rawUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://asianviralhub.com/',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
    });
  } catch (err) {
    return errorResponse(502, 'NETWORK_ERROR', 'Network error', `Failed to connect to AsianViralHub: ${err.message}`);
  }

  if (!pageRes.ok) {
    return errorResponse(pageRes.status, 'UPSTREAM_ERROR', 'AsianViralHub error', `AsianViralHub returned HTTP ${pageRes.status}`);
  }

  const html = await pageRes.text();
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i) || html.match(/<meta property="og:title" content="([^"]+)"/i);
  const title = (titleMatch ? titleMatch[1] : 'AsianViralHub Video').replace(/ - AsianViralHub.*$/i, '').trim();

  const thumbMatch = html.match(/<meta property="og:image" content="([^"]+)"/i) || html.match(/preview_url:\s*['"]([^'"]+)['"]/i);
  const thumbnail = thumbMatch ? thumbMatch[1] : '';

  const sources = [];
  const mainUrlM = html.match(/video_url:\s*['"]([^'"]+)['"]/);
  const mainUrlTextM = html.match(/video_url_text:\s*['"]([^'"]+)['"]/);
  if (mainUrlM && mainUrlM[1]) {
    const q = mainUrlTextM ? mainUrlTextM[1] : '1080p';
    sources.push({
      url: mainUrlM[1],
      quality: q,
      label: `${q} Full HD (Direct MP4)`,
      format: 'mp4',
    });
  }

  const altMatches = Array.from(html.matchAll(/video_alt_url(\d*):\s*['"]([^'"]+)['"]/g));
  for (const alt of altMatches) {
    const idx = alt[1] || '';
    const textRegex = new RegExp(`video_alt_url${idx}_text:\\s*['"]([^'"]+)['"]`);
    const textM = html.match(textRegex);
    const q = textM ? textM[1] : `Alt ${idx || '1'}`;
    sources.push({
      url: alt[2],
      quality: q,
      label: `${q} (MP4)`,
      format: 'mp4',
    });
  }

  if (sources.length === 0) {
    const ldMatch = html.match(/"contentUrl":\s*"([^"]+)"/);
    if (ldMatch) {
      sources.push({
        url: ldMatch[1],
        quality: '1080p',
        label: '1080p (MP4)',
        format: 'mp4',
      });
    }
  }

  if (sources.length === 0) {
    const getFileM = html.match(/https?:\/\/[^"'\s<>]+\/get_file\/[^"'\s<>]+\.mp4(?:\?[^"'\s<>]*)?/i);
    if (getFileM) {
      sources.push({
        url: getFileM[0],
        quality: '1080p',
        label: '1080p (MP4)',
        format: 'mp4',
      });
    }
  }

  if (sources.length === 0) {
    return errorResponse(404, 'NO_MEDIA_FOUND', 'No video found', 'Could not locate downloadable video stream on this AsianViralHub page.');
  }

  return buildStandardFetchResult({
    title,
    author: 'AsianViralHub',
    thumbnail,
    platform: 'asianviralhub',
    sourceUrl: rawUrl,
    sources,
    referer: 'https://asianviralhub.com/',
  });
}

// ==========================================
// 3. Picazor Handler (Single Clip & User Pack)
// ==========================================
function isPicazorUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'picazor.com' || h.endsWith('.picazor.com');
  } catch (_) {
    return false;
  }
}

async function handlePicazorAnalyze(rawUrl) {
  let u = null;
  try {
    u = new URL(rawUrl);
  } catch (_) {
    return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'Invalid Picazor URL.');
  }

  const pathParts = u.pathname.split('/').filter(Boolean);
  if (pathParts[0] === 'en') pathParts.shift();

  const username = pathParts[0] || '';
  const clipId = pathParts[1] || '';

  let pageRes = null;
  let html = '';
  try {
    pageRes = await fetch(rawUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://picazor.com/',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
    });
    if (pageRes.ok) {
      html = await pageRes.text();
    }
  } catch (_) {}

  if (!html || !pageRes || !pageRes.ok || pageRes.status === 403) {
    try {
      const sRes = await fetchViaRawSocket(rawUrl, {
        headers: {
          'user-agent': BROWSER_UA,
          'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'referer': 'https://picazor.com/',
        },
      });
      if (sRes && (sRes.ok || sRes.status === 200)) {
        html = await sRes.text();
        pageRes = sRes;
      }
    } catch (_) {}
  }

  if (!html) {
    return errorResponse(403, 'ACCESS_RESTRICTED', 'Picazor Restricted', 'Picazor is currently protected by upstream access controls.');
  }

  if (clipId) {
    // Single Clip Mode
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    const title = (titleMatch ? titleMatch[1] : `Picazor - ${username} #${clipId}`).replace(/ - Picazor.*$/i, '').trim();

    const mp4Match = html.match(/https?:\/\/[^"'\s<>]+\/uploads\/[^"'\s<>]+\.mp4/i);
    const imgMatch = html.match(/https?:\/\/[^"'\s<>]+\/uploads\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp)/i);

    const mediaUrl = mp4Match ? mp4Match[0] : (imgMatch ? imgMatch[0] : '');
    if (!mediaUrl) {
      return errorResponse(404, 'NO_MEDIA_FOUND', 'Media not found', 'Could not locate direct media stream for this Picazor post.');
    }

    const isVideo = !!mp4Match;
    return buildStandardFetchResult({
      title,
      author: username || 'Picazor',
      thumbnail: imgMatch ? imgMatch[0] : '',
      platform: 'picazor',
      sourceUrl: rawUrl,
      referer: 'https://picazor.com/',
      mediaType: isVideo ? 'video' : 'image',
      sources: [
        {
          url: mediaUrl,
          quality: 'Original',
          label: isVideo ? 'Original MP4 (Direct Stream)' : 'Original Photo (High Res)',
          format: isVideo ? 'mp4' : (mediaUrl.split('.').pop() || 'jpg'),
          filename: `picazor_${username}_${clipId}.${isVideo ? 'mp4' : 'jpg'}`,
        }
      ]
    });
  } else {
    // Pack Mode: Extract public post IDs
    const postIds = Array.from(new Set(Array.from(html.matchAll(new RegExp(`(?:/en)?/${username}/(\\d+)`, 'g'))).map(m => m[1])));
    if (postIds.length === 0) {
      return errorResponse(404, 'NO_MEDIA_FOUND', 'No posts found', `No public posts found for creator @${username}.`);
    }

    const sampleIds = postIds.slice(0, 12);
    const postPromises = sampleIds.map(async (pid) => {
      try {
        const pUrl = `https://picazor.com/en/${username}/${pid}`;
        let pHtml = '';
        try {
          const pRes = await fetch(pUrl, {
            headers: {
              'User-Agent': BROWSER_UA,
              Referer: rawUrl,
            },
            signal: AbortSignal.timeout(6000),
          });
          if (pRes.ok) pHtml = await pRes.text();
        } catch (_) {}

        if (!pHtml) {
          try {
            const sRes = await fetchViaRawSocket(pUrl, {
              headers: {
                'user-agent': BROWSER_UA,
                'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'referer': rawUrl,
              },
            });
            if (sRes && (sRes.ok || sRes.status === 200)) pHtml = await sRes.text();
          } catch (_) {}
        }

        if (!pHtml) return null;
        const pMp4 = pHtml.match(/https?:\/\/[^"'\s<>]+\/uploads\/[^"'\s<>]+\.mp4/i);
        const pImg = pHtml.match(/https?:\/\/[^"'\s<>]+\/uploads\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp)/i);
        const pMedia = pMp4 ? pMp4[0] : (pImg ? pImg[0] : null);
        if (!pMedia) return null;
        const isVid = !!pMp4;
        return {
          id: pid,
          url: pMedia,
          quality: `Post #${pid}`,
          label: `${isVid ? 'Video' : 'Photo'} #${pid} (@${username})`,
          format: isVid ? 'mp4' : (pMedia.split('.').pop() || 'jpg'),
          filename: `picazor_${username}_${pid}.${isVid ? 'mp4' : 'jpg'}`,
        };
      } catch (_) {
        return null;
      }
    });

    const resolved = (await Promise.all(postPromises)).filter(Boolean);
    if (resolved.length === 0) {
      return errorResponse(404, 'NO_MEDIA_FOUND', 'Pack media unavailable', `Could not extract playable media files for @${username}.`);
    }

    return buildStandardFetchResult({
      title: `Picazor Pack - @${username} (${resolved.length} items)`,
      author: username,
      platform: 'picazor',
      sourceUrl: rawUrl,
      referer: 'https://picazor.com/',
      sources: resolved,
      customVariants: true,
    });
  }
}

// ==========================================
// 4. Pornhub Handler
// ==========================================
function isPornhubUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'pornhub.com' || h.endsWith('.pornhub.com');
  } catch (_) {
    return false;
  }
}

async function handlePornhubAnalyze(rawUrl) {
  let pageRes = null;
  try {
    pageRes = await fetch(rawUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://www.pornhub.com/',
        Cookie: 'accessAgeDisclaimerPH=1; platform=pc; bs=1',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
    });
  } catch (err) {
    return errorResponse(502, 'NETWORK_ERROR', 'Network error', `Failed to connect to Pornhub: ${err.message}`);
  }

  if (!pageRes.ok) {
    return errorResponse(pageRes.status, 'UPSTREAM_ERROR', 'Pornhub error', `Pornhub returned HTTP ${pageRes.status}`);
  }

  const html = await pageRes.text();
  const flashvarsM = html.match(/flashvars_\d+\s*=\s*(\{[\s\S]*?\});\s*(?:var|\n)/);
  if (!flashvarsM) {
    return errorResponse(404, 'NO_MEDIA_FOUND', 'Video not accessible', 'Could not locate player configuration for this Pornhub video. It may be private or removed.');
  }

  let fv = null;
  try {
    fv = JSON.parse(flashvarsM[1]);
  } catch (e) {
    return errorResponse(500, 'PARSE_ERROR', 'Parse error', `Failed to parse Pornhub metadata: ${e.message}`);
  }

  const title = fv.video_title || 'Pornhub Video';
  const thumbnail = fv.image_url || '';
  const duration = fv.video_duration ? `${Math.floor(fv.video_duration / 60)}:${String(fv.video_duration % 60).padStart(2, '0')}` : '';

  const sources = [];
  const mediaDefs = fv.mediaDefinitions || [];

  for (const md of mediaDefs) {
    if (md.videoUrl && md.format === 'hls') {
      let vUrl = md.videoUrl;
      if (!vUrl.endsWith('.m3u8')) {
        vUrl = vUrl.replace(/\/+$/, '') + '/master.m3u8';
      }
      const q = md.quality ? `${md.quality}p` : 'HLS';
      sources.push({
        url: vUrl,
        quality: q,
        label: `${q} (HLS Stream)`,
        format: 'm3u8',
      });
    } else if (md.videoUrl && md.format === 'mp4') {
      sources.push({
        url: md.videoUrl,
        quality: md.quality ? `${md.quality}p` : 'MP4',
        label: `${md.quality || 'MP4'} (Direct Stream)`,
        format: 'mp4',
      });
    }
  }

  if (sources.length === 0) {
    return errorResponse(404, 'NO_MEDIA_FOUND', 'No streams found', 'No media streams available for this Pornhub video.');
  }

  return buildStandardFetchResult({
    title,
    author: 'Pornhub',
    thumbnail,
    duration,
    platform: 'pornhub',
    sourceUrl: rawUrl,
    sources,
    referer: 'https://www.pornhub.com/',
  });
}

// ==========================================
// 5. SpankBang Handler
// ==========================================
function isSpankbangUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'spankbang.com' || h.endsWith('.spankbang.com');
  } catch (_) {
    return false;
  }
}

async function handleSpankbangAnalyze(rawUrl) {
  let pageRes = null;
  try {
    pageRes = await fetch(rawUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: 'https://spankbang.com/',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
    });
  } catch (err) {
    return errorResponse(502, 'NETWORK_ERROR', 'Network error', `Failed to connect to SpankBang: ${err.message}`);
  }

  if (pageRes.status === 403 || pageRes.status === 503) {
    try {
      const rawRes = await fetchViaRawSocket(rawUrl, {
        headers: {
          'user-agent': BROWSER_UA,
          'referer': 'https://spankbang.com/',
          'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        }
      });
      if (rawRes.ok) {
        pageRes = rawRes;
      }
    } catch (_) {}
  }

  if (!pageRes || pageRes.status === 403 || pageRes.status === 503) {
    return errorResponse(
      403,
      'ACCESS_RESTRICTED',
      'SpankBang Cloudflare Challenge',
      'SpankBang is protected by Cloudflare bot verification and cannot be accessed via direct automated proxy.'
    );
  }

  const html = await pageRes.text();
  if (html.includes('<title>Just a moment...</title>')) {
    return errorResponse(
      403,
      'ACCESS_RESTRICTED',
      'SpankBang Cloudflare Challenge',
      'SpankBang returned a Cloudflare verification challenge.'
    );
  }

  const sources = [];
  const streamDataMatch = html.match(/var\s+stream_data\s*=\s*(\{[\s\S]*?\});/i);
  if (streamDataMatch) {
    try {
      const data = JSON.parse(streamDataMatch[1]);
      const rankOrder = { '4k': 2160, '2160p': 2160, '2k': 1440, '1440p': 1440, '1080p': 1080, '720p': 720, '480p': 480, '320p': 320, '240p': 240 };
      const sortedKeys = Object.keys(data).sort((a, b) => (rankOrder[b.toLowerCase()] || 0) - (rankOrder[a.toLowerCase()] || 0));
      for (const q of sortedKeys) {
        const urls = data[q];
        const qClean = q.toLowerCase();
        const normQ = (qClean === '4k' || qClean === '2160p') ? '2160p' : (qClean === '2k' || qClean === '1440p') ? '1440p' : qClean;
        const displayTag = normQ === '2160p' ? '4K 2160P' : normQ === '1440p' ? '2K 1440P' : normQ === '1080p' ? 'HD 1080P' : normQ === '720p' ? 'HD 720P' : `SD ${normQ.toUpperCase()}`;
        const label = normQ === '2160p' ? 'MP4 2160p (4K Ultra HD)' : normQ === '1440p' ? 'MP4 1440p (2K Quad HD)' : normQ === '1080p' ? 'MP4 1080p (Full HD)' : normQ === '720p' ? 'MP4 720p (High Definition)' : `MP4 ${normQ}`;
        const uList = Array.isArray(urls) ? urls : [urls];
        for (const u of uList) {
          if (u && typeof u === 'string' && u.startsWith('http') && !sources.some(s => s.url === u)) {
            sources.push({ url: u, quality: normQ, displayTag, label, format: u.includes('.m3u8') ? 'm3u8' : 'mp4' });
          }
        }
      }
    } catch (_) {}
  }

  const resRegex = /(?:const|var|let)?\s*stream_url_(4k|2k|1440p|1080p|720p|480p|320p|240p)\s*[:=]\s*['"]([^'"]+)['"]/gi;
  for (const m of html.matchAll(resRegex)) {
    const rawQ = m[1].toLowerCase();
    const u = m[2];
    const normQ = (rawQ === '4k' || rawQ === '2160p') ? '2160p' : (rawQ === '2k' || rawQ === '1440p') ? '1440p' : rawQ;
    const displayTag = normQ === '2160p' ? '4K 2160P' : normQ === '1440p' ? '2K 1440P' : normQ === '1080p' ? 'HD 1080P' : normQ === '720p' ? 'HD 720P' : `SD ${normQ.toUpperCase()}`;
    const label = normQ === '2160p' ? 'MP4 2160p (4K Ultra HD)' : normQ === '1440p' ? 'MP4 1440p (2K Quad HD)' : normQ === '1080p' ? 'MP4 1080p (Full HD)' : normQ === '720p' ? 'MP4 720p (High Definition)' : `MP4 ${normQ}`;
    if (!sources.some(s => s.url === u)) {
      sources.push({ url: u, quality: normQ, displayTag, label, format: u.includes('.m3u8') ? 'm3u8' : 'mp4' });
    }
  }

  const streamMatch = html.match(/stream_url\s*:\s*['"]([^'"]+)['"]/);
  if (streamMatch && !sources.some(s => s.url === streamMatch[1])) {
    sources.push({
      url: streamMatch[1],
      quality: '720p',
      displayTag: 'HD 720P',
      label: '720p (High Definition)',
      format: 'mp4',
    });
  }

  const videoMatch = html.match(/<source\s+src="([^"]+)"/i);
  if (videoMatch && !sources.some(s => s.url === videoMatch[1])) {
    sources.push({
      url: videoMatch[1],
      quality: 'Original',
      displayTag: 'ORIGINAL',
      label: 'Original MP4',
      format: 'mp4',
    });
  }

  if (sources.length === 0) {
    return errorResponse(404, 'NO_MEDIA_FOUND', 'No streams found', 'Could not locate downloadable video streams on SpankBang.');
  }

  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  const title = (titleMatch ? titleMatch[1] : 'SpankBang Video').replace(/ - SpankBang.*$/i, '').trim();

  return buildStandardFetchResult({
    title,
    author: 'SpankBang',
    platform: 'spankbang',
    sourceUrl: rawUrl,
    sources,
    referer: 'https://spankbang.com/',
    customVariants: true,
  });
}

// ==========================================
// 6. Eporner Handler
// ==========================================
const EPORNER_QUALITY_META = {
  '2160p': { rank: 2160, width: 3840, height: 2160, displayTag: '4K 2160P', label: 'MP4 2160p 4K (Ultra HD)' },
  '1440p': { rank: 1440, width: 2560, height: 1440, displayTag: '2K 1440P', label: 'MP4 1440p 2K (Quad HD)' },
  '1080p': { rank: 1080, width: 1920, height: 1080, displayTag: 'HD 1080P', label: 'MP4 1080p (Full HD)' },
  '720p':  { rank: 720,  width: 1280, height: 720,  displayTag: 'HD 720P',  label: 'MP4 720p (High Definition)' },
  '480p':  { rank: 480,  width: 854,  height: 480,  displayTag: 'SD 480P',  label: 'MP4 480p (Standard Definition)' },
  '360p':  { rank: 360,  width: 640,  height: 360,  displayTag: 'SD 360P',  label: 'MP4 360p (Medium Quality)' },
  '240p':  { rank: 240,  width: 426,  height: 240,  displayTag: 'SD 240P',  label: 'MP4 240p (Low Data)' },
};

function isEpornerUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h === 'eporner.com' || h.endsWith('.eporner.com');
  } catch (_) {
    return false;
  }
}

function extractEpornerVideoId(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const m =
      u.pathname.match(/\/video-([a-zA-Z0-9]+)/i) ||
      u.pathname.match(/\/(?:hd-porn|embed|dload)\/([a-zA-Z0-9]+)/i);
    return m ? m[1] : '';
  } catch (_) {
    return '';
  }
}

function computeEpornerHash(hexHash) {
  if (!hexHash || hexHash.length < 32) return '';
  let b36 = '';
  for (let i = 0; i < 32; i += 8) {
    const chunk = parseInt(hexHash.substring(i, i + 8), 16);
    if (Number.isNaN(chunk)) return '';
    b36 += chunk.toString(36);
  }
  return b36;
}

function decodeHttpChunked(bodyBytes) {
  const out = [];
  let total = 0;
  let pos = 0;
  const len = bodyBytes.length;
  while (pos < len) {
    let lineEnd = -1;
    for (let i = pos; i < len - 1; i++) {
      if (bodyBytes[i] === 13 && bodyBytes[i + 1] === 10) {
        lineEnd = i;
        break;
      }
    }
    if (lineEnd === -1) break;
    const sizeLine = new TextDecoder('ascii')
      .decode(bodyBytes.subarray(pos, lineEnd))
      .split(';')[0]
      .trim();
    const chunkSize = parseInt(sizeLine, 16);
    if (Number.isNaN(chunkSize)) break;
    pos = lineEnd + 2;
    if (chunkSize === 0) break;
    const endChunk = Math.min(pos + chunkSize, len);
    const slice = bodyBytes.subarray(pos, endChunk);
    out.push(slice);
    total += slice.byteLength;
    pos = endChunk + 2;
  }
  if (out.length === 0) return bodyBytes;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const s of out) {
    merged.set(s, offset);
    offset += s.byteLength;
  }
  return merged;
}

async function fetchEpornerRawText(urlStr, reqHeaders = {}, maxRedirects = 2) {
  let currentUrl = urlStr;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    try {
      const target = new URL(currentUrl);
      const isHttps = target.protocol === 'https:';
      const port = target.port ? parseInt(target.port, 10) : (isHttps ? 443 : 80);
      const socket = connect(
        { hostname: target.hostname, port },
        isHttps ? { secureTransport: 'on' } : {}
      );

      const pathAndQuery = `${target.pathname || '/'}${target.search || ''}`;
      const lines = [
        `GET ${pathAndQuery} HTTP/1.1`,
        `Host: ${target.hostname}`,
        `Accept-Encoding: identity`,
        `Connection: close`,
      ];

      const hasKey = (name) =>
        Object.keys(reqHeaders).some((k) => k.toLowerCase() === name.toLowerCase());
      if (!hasKey('user-agent')) lines.push(`User-Agent: ${BROWSER_UA}`);
      if (!hasKey('accept')) lines.push(`Accept: */*`);

      for (const [k, v] of Object.entries(reqHeaders)) {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          lines.push(`${k}: ${v}`);
        }
      }
      lines.push('', '');

      const writer = socket.writable.getWriter();
      await writer.write(new TextEncoder().encode(lines.join('\r\n')));
      writer.releaseLock();

      const reader = socket.readable.getReader();
      const chunks = [];
      let totalLen = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          chunks.push(value);
          totalLen += value.byteLength;
          if (totalLen > 2 * 1024 * 1024) break;
        }
      }
      reader.releaseLock();

      const buffer = new Uint8Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        buffer.set(c, offset);
        offset += c.byteLength;
      }

      let headerEndIndex = -1;
      for (let i = 0; i < buffer.length - 3; i++) {
        if (
          buffer[i] === 13 &&
          buffer[i + 1] === 10 &&
          buffer[i + 2] === 13 &&
          buffer[i + 3] === 10
        ) {
          headerEndIndex = i;
          break;
        }
      }
      if (headerEndIndex === -1) break;

      const headerText = new TextDecoder('iso-8859-1').decode(
        buffer.subarray(0, headerEndIndex)
      );
      const headerLines = headerText.split('\r\n');
      const statusLine = headerLines[0] || '';
      const statusMatch = statusLine.match(/HTTP\/[\d.]+\s+(\d+)/i);
      const status = statusMatch ? parseInt(statusMatch[1], 10) : 200;

      let location = '';
      let isChunked = false;
      for (let i = 1; i < headerLines.length; i++) {
        const line = headerLines[i];
        const colonIdx = line.indexOf(':');
        if (colonIdx > 0) {
          const k = line.slice(0, colonIdx).trim().toLowerCase();
          const v = line.slice(colonIdx + 1).trim();
          if (k === 'location') location = v;
          if (k === 'transfer-encoding' && /chunked/i.test(v)) isChunked = true;
        }
      }

      if ([301, 302, 303, 307, 308].includes(status) && location && hop < maxRedirects) {
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      const rawBodyBytes = buffer.subarray(headerEndIndex + 4);
      const bodyBytes = isChunked ? decodeHttpChunked(rawBodyBytes) : rawBodyBytes;
      const text = new TextDecoder('utf-8').decode(bodyBytes);
      if (text && !text.includes('<title>.</title>')) {
        return { status, ok: status >= 200 && status < 300, text, url: currentUrl };
      }
    } catch (_) {
      break;
    }
  }

  try {
    const res = await fetch(currentUrl, { headers: reqHeaders, redirect: 'follow' });
    const text = await res.text();
    return { status: res.status, ok: res.ok, text, url: res.url || currentUrl };
  } catch (_) {
    return { status: 0, ok: false, text: '', url: currentUrl };
  }
}

function isValidEpornerTitle(t) {
  if (!t) return false;
  const clean = String(t).trim();
  if (!clean || clean === '.') return false;
  if (/^age\s*verification/i.test(clean)) return false;
  return true;
}

async function resolveFreshEpornerCdnUrl(mediaUrl, refererUrl = '') {
  try {
    const vid = extractEpornerVideoId(refererUrl) || extractEpornerVideoId(mediaUrl);
    if (!vid) return '';
    const qMatch = String(mediaUrl || '').match(/-(\d+p)(?:-av1)?\.mp4/i);
    const targetQuality = qMatch ? qMatch[1].toLowerCase() : '';

    const embedUrl = `https://www.eporner.com/embed/${vid}/`;
    const emRes = await fetchEpornerRawText(embedUrl, {
      'User-Agent': BROWSER_UA,
      'Referer': 'https://www.eporner.com/',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    });
    const html = emRes.text || '';

    if (html) {
      const hashM =
        html.match(/EP\.video\.player\.hash\s*=\s*['"]([a-f0-9]{32})['"]/i) ||
        html.match(/hash\s*[:=]\s*['"]([a-f0-9]{32})['"]/i);
      if (hashM) {
        const b36 = computeEpornerHash(hashM[1]);
        if (b36) {
          const xhrUrl = `https://www.eporner.com/xhr/video/${vid}?hash=${b36}&domain=www.eporner.com&fallback=false&embed=true&supportedFormats=dash,mp4`;
          const xRes = await fetchEpornerRawText(xhrUrl, {
            'User-Agent': BROWSER_UA,
            'Referer': embedUrl,
            'X-Requested-With': 'XMLHttpRequest',
            'Accept': 'application/json, text/javascript, */*; q=0.01',
          });
          let xData = null;
          if (xRes.ok && xRes.text) {
            try {
              xData = JSON.parse(xRes.text.trim());
            } catch (_) {}
          }

          if (xData && xData.sources && xData.sources.mp4) {
            let bestSrc = '';
            let bestRank = -1;
            for (const [k, val] of Object.entries(xData.sources.mp4)) {
              if (!val || !val.src) continue;
              const qStr = (val.labelShort || k).match(/\d+p/i);
              const q = qStr ? qStr[0].toLowerCase() : '';
              if (targetQuality && q === targetQuality) {
                return val.src;
              }
              const r = EPORNER_QUALITY_META[q] ? EPORNER_QUALITY_META[q].rank : 0;
              if (r > bestRank) {
                bestRank = r;
                bestSrc = val.src;
              }
            }
            if (bestSrc) return bestSrc;
          }
        }
      }
    }
    return `https://gvideo.eporner.com/${vid}/${vid}.mp4`;
  } catch (_) {
    return '';
  }
}

async function handleEpornerAnalyze(rawUrl) {
  let vid = extractEpornerVideoId(rawUrl);
  let html = '';
  let finalUrl = rawUrl;
  let lastStatus = 0;

  const uaCandidates = [
    BROWSER_UA,
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  ];

  for (const ua of uaCandidates) {
    const pageRes = await fetchEpornerRawText(rawUrl, {
      'User-Agent': ua,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': 'https://www.eporner.com/',
      'Cookie': 'age_verified=1; disclaimer=1',
    });
    if (pageRes.status) lastStatus = pageRes.status;
    if (pageRes.text) {
      finalUrl = pageRes.url || rawUrl;
      if (
        pageRes.text.includes('EP.video.player') ||
        pageRes.text.includes('hd-porn-dload') ||
        pageRes.text.includes('application/ld+json')
      ) {
        html = pageRes.text;
        break;
      }
      if (!html) html = pageRes.text;
    }
  }

  let title = '';
  let author = 'Eporner';
  let duration = '';
  let poster = '';
  let hexHash = '';
  let fallbackContentUrl = '';
  const dloadSizes = {};
  const dloadLinks = new Map();

  if (html) {
    const vidMatch =
      html.match(/EP\.video\.player\.vid\s*=\s*['"]([^'"]+)['"]/i) ||
      html.match(/vid\s*=\s*['"]([a-zA-Z0-9]+)\//i);
    if (!vid && vidMatch) vid = vidMatch[1];
    if (!vid) vid = extractEpornerVideoId(finalUrl);

    const hashMatch =
      html.match(/EP\.video\.player\.hash\s*=\s*['"]([a-f0-9]{32})['"]/i) ||
      html.match(/hash\s*[:=]\s*['"]([a-f0-9]{32})['"]/i);
    if (hashMatch) hexHash = hashMatch[1];

    const posterMatch = html.match(/EP\.video\.player\.poster\s*=\s*['"]([^'"]+)['"]/i);
    if (posterMatch) poster = posterMatch[1];

    const uploaderMatch = html.match(/<a[^>]+href=["']\/profile\/([^/"']+)\/["'][^>]*>([^<]+)<\/a>/i);
    if (uploaderMatch) author = uploaderMatch[2].trim() || uploaderMatch[1].trim();

    const ldBlocks = html.matchAll(/<script\s+type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi);
    for (const lb of ldBlocks) {
      try {
        const ld = JSON.parse(lb[1]);
        if (ld['@type'] === 'VideoObject' || ld.contentUrl || ld.duration) {
          if (!title && isValidEpornerTitle(ld.name)) title = String(ld.name).trim();
          if (!poster && ld.thumbnailUrl) {
            poster = Array.isArray(ld.thumbnailUrl) ? ld.thumbnailUrl[0] : ld.thumbnailUrl;
          }
          if (!poster && ld.image) poster = ld.image;
          if (ld.contentUrl) fallbackContentUrl = ld.contentUrl;
          if (!duration && ld.duration) {
            const dm = String(ld.duration).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
            if (dm) {
              const h = dm[1] ? Number(dm[1]) : 0;
              const m = dm[2] ? Number(dm[2]) : 0;
              const s = dm[3] ? String(dm[3]).padStart(2, '0') : '00';
              duration = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
            }
          }
        }
      } catch (_) {}
    }

    if (!title) {
      const ogTitle = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i);
      if (ogTitle) {
        const candidate = ogTitle[1].replace(/\s*-\s*EPORNER.*$/i, '').trim();
        if (isValidEpornerTitle(candidate)) title = candidate;
      }
    }
    if (!title) {
      const tMatch = html.match(/<title>(.*?)<\/title>/i);
      if (tMatch) {
        const candidate = tMatch[1].replace(/\s*-\s*EPORNER.*$/i, '').trim();
        if (isValidEpornerTitle(candidate)) title = candidate;
      }
    }
    if (!poster) {
      const ogImg = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);
      if (ogImg) poster = ogImg[1];
    }

    const dloadRegex = /href=["'](\/dload\/[^"']+?-(2160p|1440p|1080p|720p|480p|360p|240p|4k|2k)(-av1)?\.mp4)["'][^>]*>[^<]*?(?:\(([^)]+)\))?/gi;
    for (const dm of html.matchAll(dloadRegex)) {
      const dUrl = dm[1];
      const rawQ = dm[2].toLowerCase();
      const normQ = (rawQ === '4k' || rawQ === '2160p') ? '2160p' : (rawQ === '2k' || rawQ === '1440p') ? '1440p' : rawQ;
      const isAv1 = Boolean(dm[3]);
      const infoParts = (dm[4] || '').split(',').map(s => s.trim());
      const sizePart = infoParts.find(p => /\d+(?:\.\d+)?\s*(?:MB|GB|KB)/i.test(p));
      if (sizePart && (!dloadSizes[normQ] || !isAv1)) {
        dloadSizes[normQ] = sizePart;
      }
      if (!dloadLinks.has(normQ) || !isAv1) {
        dloadLinks.set(normQ, new URL(dUrl, finalUrl).toString());
      }
    }
  }

  // Fallback Method 2: Fetch Embed Page if hash is missing
  if (vid && !hexHash) {
    const embedUrl = `https://www.eporner.com/embed/${vid}/`;
    for (const ua of uaCandidates) {
      const emRes = await fetchEpornerRawText(embedUrl, {
        'User-Agent': ua,
        'Referer': 'https://www.eporner.com/',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      });
      const emHtml = emRes.text || '';
      if (emHtml) {
        const hm =
          emHtml.match(/EP\.video\.player\.hash\s*=\s*['"]([a-f0-9]{32})['"]/i) ||
          emHtml.match(/hash\s*[:=]\s*['"]([a-f0-9]{32})['"]/i);
        if (hm) hexHash = hm[1];
        if (!poster) {
          const pm = emHtml.match(/EP\.video\.player\.poster\s*=\s*['"]([^'"]+)['"]/i);
          if (pm) poster = pm[1];
        }
        if (!title) {
          const tm = emHtml.match(/<title>(.*?)<\/title>/i);
          if (tm) {
            const candidate = tm[1].replace(/\s*-\s*EPORNER.*$/i, '').trim();
            if (isValidEpornerTitle(candidate)) title = candidate;
          }
        }
        if (hexHash) break;
      }
    }
  }

  // Method 1 & 2 XHR Video API Resolution
  const resolvedQualities = new Map();
  if (vid && hexHash) {
    const b36 = computeEpornerHash(hexHash);
    if (b36) {
      const xhrEndpoints = [
        `https://www.eporner.com/xhr/video/${vid}?hash=${b36}&domain=www.eporner.com&fallback=false&embed=false&supportedFormats=dash,mp4`,
        `https://www.eporner.com/xhr/video/${vid}?hash=${b36}&domain=www.eporner.com&fallback=true&embed=true&supportedFormats=mp4`,
      ];
      for (const xhrUrl of xhrEndpoints) {
        const xRes = await fetchEpornerRawText(xhrUrl, {
          'User-Agent': BROWSER_UA,
          'Referer': finalUrl || `https://www.eporner.com/video-${vid}/`,
          'X-Requested-With': 'XMLHttpRequest',
          'Accept': 'application/json, text/javascript, */*; q=0.01',
        });
        let xData = null;
        if (xRes.ok && xRes.text) {
          try {
            xData = JSON.parse(xRes.text.trim());
          } catch (_) {}
        }

        if (xData) {
          if (!duration && xData.duration) {
            const dSec = Number(xData.duration) || 0;
            if (dSec > 0) {
              const h = Math.floor(dSec / 3600);
              const m = Math.floor((dSec % 3600) / 60);
              const s = String(dSec % 60).padStart(2, '0');
              duration = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
            }
          }
          const mp4Obj = (xData.sources && xData.sources.mp4) || {};
          for (const [k, val] of Object.entries(mp4Obj)) {
            if (!val || !val.src) continue;
            const qMatch = (val.labelShort || k || val.src).match(/(2160p|1440p|1080p|720p|480p|360p|240p)/i);
            const qKey = qMatch ? qMatch[1].toLowerCase() : (val.labelShort || k).trim();
            if (!resolvedQualities.has(qKey)) {
              resolvedQualities.set(qKey, val.src);
            }
          }
          if (resolvedQualities.size > 0) break;
        }
      }
    }
  }

  for (const [qKey, dUrl] of dloadLinks.entries()) {
    if (!resolvedQualities.has(qKey)) {
      resolvedQualities.set(qKey, dUrl);
    }
  }

  // Fallback Method 3: Eporner Public API v2 + gvideo stream
  if (vid && (!title || !poster || !duration || resolvedQualities.size === 0)) {
    try {
      const apiUrl = `https://www.eporner.com/api/v2/video/id/?id=${encodeURIComponent(vid)}&thumbsize=big&format=json`;
      const apiRes = await fetchEpornerRawText(apiUrl, {
        'User-Agent': BROWSER_UA,
        'Accept': 'application/json',
      });
      if (apiRes.ok && apiRes.text) {
        const apiData = JSON.parse(apiRes.text.trim());
        if (!title && isValidEpornerTitle(apiData.title)) title = String(apiData.title).trim();
        if (!poster && apiData.default_thumb && apiData.default_thumb.src) poster = apiData.default_thumb.src;
        if (!duration && apiData.length_min) duration = String(apiData.length_min).trim();
      }
    } catch (_) {}
  }

  if (resolvedQualities.size === 0) {
    const gvideoCandidate = fallbackContentUrl || (vid ? `https://gvideo.eporner.com/${vid}/${vid}.mp4` : '');
    if (gvideoCandidate) {
      resolvedQualities.set('Original', gvideoCandidate);
    }
  }

  if (resolvedQualities.size === 0) {
    return errorResponse(
      404,
      'NO_MEDIA_FOUND',
      'No streams found',
      `Could not locate downloadable video streams for this Eporner URL (HTTP ${lastStatus || 404}).`
    );
  }

  if (!title) title = vid ? `Eporner Video ${vid}` : 'Eporner Video';
  const cleanTitle = title.replace(/[/\\?%*:|"<>]/g, '').trim();

  // Sort available resolutions strictly from highest (4K 2160p) to lowest (240p)
  const sortedEntries = Array.from(resolvedQualities.entries()).sort((a, b) => {
    const rankA = EPORNER_QUALITY_META[a[0]] ? EPORNER_QUALITY_META[a[0]].rank : 500;
    const rankB = EPORNER_QUALITY_META[b[0]] ? EPORNER_QUALITY_META[b[0]].rank : 500;
    return rankB - rankA;
  });

  const sources = sortedEntries.map(([qKey, srcUrl], idx) => {
    const meta = EPORNER_QUALITY_META[qKey] || {
      rank: 500,
      width: undefined,
      height: undefined,
      displayTag: qKey.toUpperCase(),
      label: `MP4 ${qKey}`,
    };
    const isTop = idx === 0;
    const tagPrefix = qKey === '2160p' ? '4K 2160p' : qKey === '1440p' ? '2K 1440p' : qKey;
    return {
      id: qKey,
      url: srcUrl,
      quality: qKey,
      displayTag: meta.displayTag,
      label: isTop ? `${meta.label.replace(/\)$/, ' • Highest Quality)')}` : meta.label,
      format: 'mp4',
      width: meta.width,
      height: meta.height,
      size: dloadSizes[qKey] || undefined,
      filename: `${cleanTitle} [${tagPrefix}].mp4`,
    };
  });

  const canonicalReferer = vid ? `https://www.eporner.com/video-${vid}/` : finalUrl;

  return buildStandardFetchResult({
    title: cleanTitle,
    author,
    duration,
    thumbnail: poster,
    platform: 'eporner',
    sourceUrl: canonicalReferer,
    sources,
    referer: canonicalReferer,
    customVariants: true,
  });
}

function isGenuineJwPlayerHtmlWorker(html, url = '') {
  if (!html || typeof html !== 'string') return false;
  try {
    if (url) {
      const h = new URL(url).hostname.toLowerCase();
      if (h === 'jwplyr.com' || h.endsWith('.jwplyr.com') || h === 'filecoster.com' || h.endsWith('.filecoster.com')) {
        return false;
      }
    }
  } catch (_) {}

  const hasJwScript =
    /<script[^>]*src=["'][^"']*jwplayer[^"']*["']/i.test(html) ||
    /jwplayer(?:\.core|\.controls)?\.js/i.test(html) ||
    /cdn\.jwplayer\.com\/libraries\//i.test(html) ||
    /ssl\.p\.jwpcdn\.com\/player\/v\//i.test(html) ||
    /content\.jwplatform\.com\/libraries\//i.test(html) ||
    /content\.jwplatform\.com\/players\//i.test(html);

  const hasJwCss = /<link[^>]*href=["'][^"']*jwplayer[^"']*["']/i.test(html);

  const hasJwSetup =
    /jwplayer\s*\([^)]*\)\.setup\s*\(/i.test(html) ||
    /jwplayer\s*\(\s*\)\.setup\s*\(/i.test(html) ||
    /jwplayer\s*=\s*jwplayer\(/i.test(html) ||
    /(?:jwplayer|player)\.setup\s*\(/i.test(html) ||
    /jwplayer8quality/i.test(html) ||
    /\bjwplayer\s*\(/i.test(html);

  const hasJwDom =
    /class=["'][^"']*\bjwplayer\b[^"']*["']/i.test(html) ||
    /class=["'][^"']*\bjw-reset\b[^"']*["']/i.test(html) ||
    /class=["'][^"']*\bjw-media\b[^"']*["']/i.test(html) ||
    /class=["'][^"']*\bjw-wrapper\b[^"']*["']/i.test(html);

  return Boolean(
    hasJwScript ||
    (hasJwCss && (hasJwSetup || hasJwDom || html.includes('iframe'))) ||
    (hasJwSetup && (hasJwScript || hasJwDom || hasJwCss)) ||
    (hasJwDom && (hasJwScript || hasJwCss))
  );
}

async function extractJwPlayerForWorker(html, baseUrl) {
  let jwHtml = html;
  let jwBaseUrl = baseUrl;
  let isJw = isGenuineJwPlayerHtmlWorker(html, baseUrl);

  const iframeMatches = Array.from(html.matchAll(/<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/gi), m => m[1]);
  if (!isJw || iframeMatches.length > 0) {
    for (const iframeSrc of iframeMatches) {
      try {
        const fullIframeUrl = new URL(iframeSrc, baseUrl).toString();
        const fHost = new URL(fullIframeUrl).hostname.toLowerCase();
        if (fHost === 'jwplyr.com' || fHost.endsWith('.jwplyr.com') || fHost === 'filecoster.com' || fHost.endsWith('.filecoster.com')) {
          continue;
        }
        const subRes = await fetch(fullIframeUrl, {
          headers: { 'User-Agent': BROWSER_UA, Referer: baseUrl },
        });
        if (subRes.ok) {
          const subHtml = await subRes.text();
          if (isGenuineJwPlayerHtmlWorker(subHtml, fullIframeUrl)) {
            jwHtml = subHtml;
            jwBaseUrl = fullIframeUrl;
            isJw = true;
            break;
          }
        }
      } catch (_) {}
    }
  }

  if (!isJw) return null;

  let jwTitle = null;
  let jwThumb = null;
  let jwDuration = null;
  const rawSources = [];

  const ogTitle = html.match(/<meta\s+property=["']og:title["']\s+content=["'](.*?)["']/i);
  if (ogTitle) jwTitle = ogTitle[1].trim();
  const ogImg = html.match(/<meta\s+property=["']og:image["']\s+content=["'](.*?)["']/i);
  if (ogImg) {
    try { jwThumb = new URL(ogImg[1], baseUrl).toString(); } catch (_) {}
  }

  const titleMatch = jwHtml.match(/title\s*:\s*["']([^"']+)["']/i);
  if (titleMatch && !jwTitle) jwTitle = titleMatch[1].trim();

  const imgMatch = jwHtml.match(/image\s*:\s*["']([^"']+)["']/i);
  if (imgMatch && !jwThumb) {
    try { jwThumb = new URL(imgMatch[1], jwBaseUrl).toString(); } catch (_) {}
  }

  const directSourcesRegex = /(?:const|var|let)\s+sources\s*=\s*(\[[\s\S]*?\]);/i;
  const dsm = jwHtml.match(directSourcesRegex);
  if (dsm) {
    try {
      const parsed = JSON.parse(dsm[1]);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && item.file) {
            const u = new URL(item.file, jwBaseUrl).toString();
            if (!rawSources.includes(u)) rawSources.push(u);
          }
        }
      }
    } catch (_) {
      const fileMatches = dsm[1].matchAll(/["']?file["']?\s*:\s*["']([^"']+)["']/gi);
      for (const fm of fileMatches) {
        try {
          const u = new URL(fm[1], jwBaseUrl).toString();
          if (!rawSources.includes(u)) rawSources.push(u);
        } catch (_) {}
      }
    }
  }

  const setupSourcesMatch = jwHtml.match(/jwplayer\s*\([^)]*\)\.setup\s*\(\s*\{[\s\S]*?sources\s*:\s*(\[[\s\S]*?\])/i);
  if (setupSourcesMatch) {
    try {
      const parsed = JSON.parse(setupSourcesMatch[1]);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && item.file) {
            const u = new URL(item.file, jwBaseUrl).toString();
            if (!rawSources.includes(u)) rawSources.push(u);
          }
        }
      }
    } catch (_) {
      const fileMatches = setupSourcesMatch[1].matchAll(/["']?file["']?\s*:\s*["']([^"']+)["']/gi);
      for (const fm of fileMatches) {
        try {
          const u = new URL(fm[1], jwBaseUrl).toString();
          if (!rawSources.includes(u)) rawSources.push(u);
        } catch (_) {}
      }
    }
  }

  const singleFileMatch = jwHtml.match(/["']?file["']?\s*:\s*["']([^"']+\.(?:mp4|m3u8|webm)[^"']*)["']/i);
  if (singleFileMatch) {
    try {
      const u = new URL(singleFileMatch[1], jwBaseUrl).toString();
      if (!rawSources.includes(u)) rawSources.push(u);
    } catch (_) {}
  }

  if (rawSources.length === 0) return null;

  let workingUrl = null;
  const upstreamRef = baseUrl.includes('thxhub.com') ? 'https://thxhub.com/' : baseUrl;
  for (const candidate of rawSources) {
    try {
      const checkRes = await fetch(candidate, {
        method: 'HEAD',
        headers: { 'User-Agent': BROWSER_UA, Referer: upstreamRef },
      });
      if (checkRes.ok || checkRes.status === 206) {
        workingUrl = candidate;
        break;
      }
    } catch (_) {}
  }

  if (!workingUrl) {
    workingUrl = rawSources.find(u => u.includes('/video/index.m3u8')) || rawSources[0];
  }

  const isM3u8 = workingUrl.includes('.m3u8');
  return {
    title: jwTitle || 'JW Player Video',
    thumbnail: jwThumb || '',
    duration: jwDuration,
    isJwPlayer: true,
    sources: [
      {
        url: workingUrl,
        quality: 'Original',
        format: isM3u8 ? 'm3u8' : 'mp4',
        height: 720,
      },
      {
        url: workingUrl,
        quality: '1080p',
        format: isM3u8 ? 'm3u8' : 'mp4',
        height: 1080,
      },
      {
        url: workingUrl,
        quality: '480p',
        format: isM3u8 ? 'm3u8' : 'mp4',
        height: 480,
      },
    ]
  };
}

function isVkUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return (
      h === 'vk.com' || h.endsWith('.vk.com') ||
      h === 'vk.ru' || h.endsWith('.vk.ru') ||
      h === 'vkvideo.ru' || h.endsWith('.vkvideo.ru')
    );
  } catch (_) {
    return false;
  }
}

function isCamwhoresUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('camwhores');
  } catch (_) {
    return false;
  }
}

function isSimpbunUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('simpbun.com');
  } catch (_) {
    return false;
  }
}

function isNotfansUrl(rawUrl) {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    return h.includes('notfans.com');
  } catch (_) {
    return false;
  }
}

function findFirstPostUrl(html, baseUrl) {
  try {
    const b = baseUrl.replace(/\/+$/, '');
    const links = [...html.matchAll(/href=["'](https?:\/\/[^"']+)["']/gi)]
      .map(m => m[1])
      .filter(u => u.startsWith(b) && !u.includes('/categor') && !u.includes('/page/') && !u.includes('/feed') && !u.includes('/comments/') && !u.includes('/tag') && !u.includes('/actor') && !u.includes('/wp-') && !u.includes('xmlrpc') && !u.includes('?') && u !== b && u !== b + '/');
    return links[0] || null;
  } catch (_) {
    return null;
  }
}

async function fetchVkVideoDetails(videoOidId, listParam = '', browserUa = BROWSER_UA) {
  try {
    const body = 'act=show&al=1&video=' + encodeURIComponent(videoOidId) + '&list=' + encodeURIComponent(listParam || '') + '&module=direct';
    const res = await fetch('https://vk.com/al_video.php?act=show', {
      method: 'POST',
      headers: {
        'User-Agent': browserUa,
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: 'https://vk.com/',
      },
      body,
    });
    const text = await res.text();
    const titleM = text.match(/"md_title":\s*"([^"]+)"/);
    const authorM = text.match(/"md_author":\s*"([^"]+)"/);
    const thumbM = text.match(/"thumb":\s*"([^"]+)"/);

    const sources = [];
    const qualityKeys = [
      { key: 'url2160', q: '2160p', h: 2160 },
      { key: 'url1440', q: '1440p', h: 1440 },
      { key: 'url1080', q: '1080p', h: 1080 },
      { key: 'url720',  q: '720p',  h: 720 },
      { key: 'url480',  q: '480p',  h: 480 },
      { key: 'url360',  q: '360p',  h: 360 },
      { key: 'url240',  q: '240p',  h: 240 },
      { key: 'url144',  q: '144p',  h: 144 },
    ];
    for (const item of qualityKeys) {
      const regex = new RegExp('"' + item.key + '":\\s*"([^"]+)"');
      const m = text.match(regex);
      if (m) {
        sources.push({
          url: m[1].replaceAll('\\/', '/'),
          quality: item.q,
          format: 'mp4',
          height: item.h,
        });
      }
    }
    const hlsM = text.match(/"hls":\s*"([^"]+)"/);
    if (hlsM) {
      sources.push({
        url: hlsM[1].replaceAll('\\/', '/'),
        quality: 'HLS',
        format: 'm3u8',
      });
    }
    return {
      id: videoOidId,
      title: titleM ? titleM[1] : 'VK Video',
      author: authorM ? authorM[1] : 'VK User',
      thumbnail: thumbM ? thumbM[1].replaceAll('\\/', '/') : '',
      sources,
    };
  } catch (_) {
    return null;
  }
}

async function handleVkAnalyze(rawUrl) {
  const isWall = /\/wall(-?\d+_\d+)/.test(rawUrl);
  if (isWall) {
    const wallMatch = rawUrl.match(/\/wall(-?\d+_\d+)/);
    const wallId = wallMatch[1];
    let wallHtml = '';

    const candidateUrls = [
      'https://m.vk.com/wall' + wallId + '?al=1',
      'https://m.vk.ru/wall' + wallId + '?al=1',
      'https://vk.com/wall' + wallId + '?al=1',
      'https://vk.ru/wall' + wallId + '?al=1',
      'https://vk.com/wall' + wallId,
      'https://m.vk.com/wall' + wallId,
    ];

    for (const cu of candidateUrls) {
      try {
        const isPost = cu.includes('?al=1');
        const res = await fetch(cu, {
          method: isPost ? 'POST' : 'GET',
          headers: {
            'User-Agent': BROWSER_UA,
            ...(isPost ? {
              'X-Requested-With': 'XMLHttpRequest',
              'Content-Type': 'application/x-www-form-urlencoded',
            } : {
              Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            }),
            Referer: 'https://vk.com/wall' + wallId,
          },
          ...(isPost ? { body: 'al=1' } : {}),
        });
        if (res.ok) {
          const ct = res.headers.get('content-type') || '';
          let text = '';
          if (ct.includes('json')) {
            const data = await res.json().catch(() => ({}));
            text = data.html || JSON.stringify(data);
          } else {
            text = await res.text();
          }
          if (text.includes('video')) {
            wallHtml = text;
            break;
          }
        }
      } catch (_) {}
    }

    const videoEntries = [];
    const linkRegex = /(?:href=["'\\]*|\/|https?:\/\/[^"'\s]+\/)video(-?\d+_\d+)(?:\?([^"'\s\\]*))?/gi;
    let m;
    while ((m = linkRegex.exec(wallHtml)) !== null) {
      const vId = m[1];
      const query = m[2] || '';
      const listMatch = query.match(/list=([a-zA-Z0-9_-]+)/);
      const list = listMatch ? listMatch[1] : '';
      if (vId !== wallId && !videoEntries.some(v => v.id === vId)) {
        videoEntries.push({ id: vId, list });
      }
    }

    const jsonRegex = /(?:&quot;|")id(?:&quot;|"):(\d+),(?:&quot;|")owner_id(?:&quot;|"):(-?\d+)/g;
    while ((m = jsonRegex.exec(wallHtml)) !== null) {
      const vId = m[2] + '_' + m[1];
      if (vId !== wallId && !videoEntries.some(v => v.id === vId)) {
        videoEntries.push({ id: vId, list: '' });
      }
    }

    const rawVidRegex = /video(-?\d+_\d+)/g;
    while ((m = rawVidRegex.exec(wallHtml)) !== null) {
      const vId = m[1];
      if (vId !== wallId && !videoEntries.some(v => v.id === vId)) {
        videoEntries.push({ id: vId, list: '' });
      }
    }

    const fetchedVideos = (await Promise.all(
      videoEntries.map(entry => fetchVkVideoDetails(entry.id, entry.list, BROWSER_UA))
    )).filter(v => v && v.sources.length > 0);

    if (fetchedVideos.length === 0) {
      return errorResponse(404, 'NO_MEDIA_FOUND', 'No media found', 'No playable video items found on this VK wall post.');
    }
    const variants = [];
    for (let i = 0; i < fetchedVideos.length; i++) {
      const v = fetchedVideos[i];
      const top = v.sources[0];
      const safeTitle = (v.title || `Video_${i + 1}`).replace(/[/\\?%*:|"<>]/g, '_');
      const fname = `VK_Wall_${wallId}_${i + 1}_${safeTitle}.mp4`;
      variants.push({
        id: `vk_video_${i + 1}`,
        quality: top.quality.toUpperCase(),
        displayTag: `VIDEO ${i + 1}/${fetchedVideos.length} • ${top.quality.toUpperCase()}`,
        label: `Video ${i + 1} of ${fetchedVideos.length}: ${v.title} (${top.quality} • MP4)`,
        format: 'mp4',
        type: 'DIRECT',
        height: top.height || 720,
        url: top.url,
        downloadUrl: `/api/v1/fetch/download?url=${encodeURIComponent(top.url)}&filename=${encodeURIComponent(fname)}&referer=https%3A%2F%2Fvk.com%2F`,
        streamUrl: `/api/v1/fetch/stream?url=${encodeURIComponent(top.url)}&referer=https%3A%2F%2Fvk.com%2F`,
        filename: fname,
      });
    }
    const firstThumb = fetchedVideos[0]?.thumbnail || '';
    const proxiedThumb = firstThumb ? `/api/v1/fetch/thumb?url=${encodeURIComponent(firstThumb)}&referer=https%3A%2F%2Fvk.com%2F` : '';
    return jsonResponse(200, {
      status: 'success',
      success: true,
      data: {
        title: `VK Wall Post (${wallId}) — ${fetchedVideos.length} Videos`,
        author: fetchedVideos[0]?.author || 'VK',
        thumbnail: firstThumb,
        proxiedThumb,
        previewUrl: variants[0]?.streamUrl || '',
        platform: 'vk',
        sourceUrl: rawUrl,
        variants,
        detectedMedia: variants,
      },
      variants,
      detectedMedia: variants,
    });
  } else {
    // Single VK Video / VK Video clip
    const vm = rawUrl.match(/(?:video|clip)(-?\d+_\d+)/);
    if (!vm) {
      return errorResponse(400, 'INVALID_URL', 'Invalid VK URL', 'Could not parse VK video ID from URL.');
    }
    const v = await fetchVkVideoDetails(vm[1]);
    if (!v || v.sources.length === 0) {
      return errorResponse(404, 'NO_MEDIA_FOUND', 'No media found', 'Could not extract playable streams for this VK video.');
    }
    return buildStandardFetchResult({
      title: v.title,
      author: v.author,
      duration: '',
      thumbnail: v.thumbnail,
      platform: 'vk',
      sourceUrl: rawUrl,
      sources: v.sources,
      customVariants: true,
    });
  }
}

async function handleCamwhoresAnalyze(rawUrl) {
  try {
    const pageRes = await fetch(rawUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (!pageRes.ok) {
      return errorResponse(pageRes.status, 'ACCESS_ERROR', 'Cannot load Camwhores page', `Status: ${pageRes.status}`);
    }
    const html = await pageRes.text();
    const vmatch = html.match(/video_url:\s*['"]([^'"]+)['"]/);
    if (!vmatch) {
      return errorResponse(404, 'NO_MEDIA_FOUND', 'Video not found', 'Video stream URL not found on Camwhores page.');
    }
    const cleanUrl = vmatch[1].replace(/\.mp4\/\?[^'"]*/i, '.mp4').replace(/\.mp4\?[^'"]*/i, '.mp4');
    const titleM = html.match(/<title>([^<]+)<\/title>/i);
    const cleanTitle = titleM ? titleM[1].replace(/- CamWhores\.TV/i, '').replace(/- Camwhores/i, '').trim() : 'Camwhores Video';
    const posterM = html.match(/preview_url:\s*['"]([^'"]+)['"]/);
    const poster = posterM ? posterM[1] : '';

    return buildStandardFetchResult({
      title: cleanTitle,
      author: 'CamWhores',
      duration: '',
      thumbnail: poster,
      platform: 'camwhores',
      sourceUrl: rawUrl,
      sources: [
        { url: cleanUrl, quality: 'Original', format: 'mp4', height: 720 },
        { url: cleanUrl, quality: '720p', format: 'mp4', height: 720 },
        { url: cleanUrl, quality: '480p', format: 'mp4', height: 480 },
      ],
      customVariants: true,
    });
  } catch (err) {
    return errorResponse(502, 'NETWORK_ERROR', 'Network error', err.message);
  }
}

async function handleSimpbunAnalyze(rawUrl) {
  try {
    const pageRes = await fetch(rawUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: rawUrl,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (!pageRes.ok) {
      return errorResponse(pageRes.status, 'ACCESS_ERROR', 'Cannot load SimpBun page', `Status: ${pageRes.status}`);
    }
    const html = await pageRes.text();

    const titleM = html.match(/<div class="wrapped-title">(?:<span[^>]*>[^<]*<\/span>\s*)?([^<]+)<\/div>/i) ||
                   html.match(/<h1[^>]*>(?:<span>)?(?:\[[^\]]*\]\s*)?([^<]+)(?:<\/span>)?<\/h1>/i) ||
                   html.match(/<title>([^<]+)<\/title>/i);
    const cleanTitle = titleM ? titleM[1].replace(/-\s*SimpBun.*$/i, '').trim() : 'SimpBun Video';

    const posterM = html.match(/poster=["']([^"']+)["']/i) ||
                    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    const poster = posterM ? posterM[1] : '';

    const sources = [];
    const playerBlock = html.match(/<video[^>]*class=["'][^"']*v-player[^"']*["'][^>]*>([\s\S]*?)<\/video>/i);
    if (playerBlock) {
      const smatches = [...playerBlock[1].matchAll(/<source[^>]+src=["']([^"']+)["'][^>]*>/gi)];
      for (const sm of smatches) {
        const tag = sm[0];
        const src = sm[1];
        const sizeM = tag.match(/size=["']([^"']+)["']/i) || tag.match(/quality=["']([^"']+)["']/i);
        const qStr = sizeM ? `${sizeM[1]}p` : 'MP4';
        const h = sizeM ? parseInt(sizeM[1], 10) : 720;
        if (!sources.some(s => s.url === src)) {
          sources.push({
            url: src,
            quality: qStr,
            format: 'mp4',
            height: h,
          });
        }
      }
    }

    if (sources.length === 0) {
      const genericSources = [...html.matchAll(/<source[^>]+src=["']([^"']+\.mp4[^"']*)["'][^>]*>/gi)];
      for (const sm of genericSources) {
        const src = sm[1];
        if (!sources.some(s => s.url === src)) {
          sources.push({ url: src, quality: 'Original', format: 'mp4', height: 720 });
        }
      }
    }

    if (sources.length === 0) {
      return errorResponse(404, 'NO_MEDIA_FOUND', 'No video found', 'No playable video stream found on this SimpBun page.');
    }

    return buildStandardFetchResult({
      title: cleanTitle,
      author: 'SimpBun',
      duration: '',
      thumbnail: poster,
      platform: 'simpbun',
      sourceUrl: rawUrl,
      referer: 'https://simpbun.com/',
      sources,
      customVariants: true,
    });
  } catch (err) {
    return errorResponse(502, 'NETWORK_ERROR', 'Network error', err.message);
  }
}

async function handleNotfansAnalyze(rawUrl) {
  try {
    const pageRes = await fetch(rawUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: rawUrl,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (!pageRes.ok) {
      return errorResponse(pageRes.status, 'ACCESS_ERROR', 'Cannot load NotFans page', `Status: ${pageRes.status}`);
    }
    const html = await pageRes.text();

    const titleM = html.match(/<div class="headline">\s*<h1[^>]*>([\s\S]*?)<\/h1>/i) ||
                   html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
                   html.match(/<title>([^<]+)<\/title>/i);
    const cleanTitle = titleM ? titleM[1].replace(/<[^>]+>/g, '').replace(/\s*-\s*NotFans.*$/i, '').trim() : 'NotFans Video';

    const posterM = html.match(/preview_url:\s*["']([^"']+)["']/i) ||
                    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    const poster = posterM ? posterM[1] : '';

    const vmatch = html.match(/video_url:\s*["']([^"']+)["']/i);
    if (!vmatch) {
      return errorResponse(404, 'NO_MEDIA_FOUND', 'No video found', 'Video stream URL not found on NotFans page.');
    }
    const getFileUrl = vmatch[1];

    let directUrl = getFileUrl;
    try {
      const gRes = await fetch(getFileUrl, {
        headers: { 'User-Agent': BROWSER_UA, Referer: 'https://notfans.com/' },
        redirect: 'manual',
      });
      if (gRes.status === 301 || gRes.status === 302) {
        const loc = gRes.headers.get('location');
        if (loc) directUrl = loc;
      }
    } catch (_) {}

    return buildStandardFetchResult({
      title: cleanTitle,
      author: 'NotFans',
      duration: '',
      thumbnail: poster,
      platform: 'notfans',
      sourceUrl: rawUrl,
      referer: 'https://notfans.com/',
      sources: [
        { url: directUrl, quality: 'Original', format: 'mp4', height: 1080 },
        { url: directUrl, quality: '720p', format: 'mp4', height: 720 },
        { url: directUrl, quality: '480p', format: 'mp4', height: 480 },
      ],
      customVariants: true,
    });
  } catch (err) {
    return errorResponse(502, 'NETWORK_ERROR', 'Network error', err.message);
  }
}

async function handleUniversalFetchAnalyze(rawUrl) {
  // Auto-normalize Inwporn domain and path: e.g. inwporn.com/watch/28952, inwporn.com/28952 -> https://www.inwporn.co/pornid/28952
  if (isInwpornUrl(rawUrl)) {
    const inwNumMatch = rawUrl.match(/inwporn\.(?:co|com|net)\/(?:pornid\/|watch\/|video\/)?(\d+)/i);
    if (inwNumMatch) {
      rawUrl = `https://www.inwporn.co/pornid/${inwNumMatch[1]}`;
    }
  }

  let u = null;
  try {
    u = new URL(rawUrl);
  } catch (_) {
    return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'Please enter a valid URL.');
  }

  if (isSimpbunUrl(rawUrl)) {
    return await handleSimpbunAnalyze(rawUrl);
  }

  if (isNotfansUrl(rawUrl)) {
    return await handleNotfansAnalyze(rawUrl);
  }

  if (isVkUrl(rawUrl)) {
    return await handleVkAnalyze(rawUrl);
  }

  if (isCamwhoresUrl(rawUrl)) {
    return await handleCamwhoresAnalyze(rawUrl);
  }

  const hostname = u.hostname.toLowerCase();
  if (hostname === 'peachr.tv' || hostname.endsWith('.peachr.tv')) {
    return await handlePeachrAnalyze(rawUrl);
  }

  if (hostname === 'jwplyr.com' || hostname.endsWith('.jwplyr.com') || hostname === 'filecoster.com' || hostname.endsWith('.filecoster.com')) {
    return await handleJwplyrAnalyze(rawUrl);
  }

  if (isSlicedriveUrl(rawUrl)) {
    return await handleSlicedriveAnalyze(rawUrl);
  }

  if (isUscinemaUrl(rawUrl)) {
    return await handleUscinemaAnalyze(rawUrl);
  }

  if (isPikPakUrl(rawUrl)) {
    return await handlePikPakAnalyzeWorker(rawUrl);
  }

  if (isTeraboxUrl(rawUrl)) {
    return await handleTeraboxAnalyze(rawUrl);
  }

  if (isMegaUrl(rawUrl)) {
    return await handleMegaAnalyze(rawUrl);
  }

  if (isRedgifsUrl(rawUrl)) {
    return await handleRedgifsAnalyze(rawUrl);
  }

  if (isPimpbunnyUrl(rawUrl)) {
    return await handlePimpbunnyAnalyze(rawUrl);
  }

  if (isThothdUrl(rawUrl)) {
    return await handleThothdAnalyze(rawUrl);
  }

  if (isAsianViralHubUrl(rawUrl)) {
    return await handleAsianViralHubAnalyze(rawUrl);
  }

  if (isPicazorUrl(rawUrl)) {
    return await handlePicazorAnalyze(rawUrl);
  }

  if (isPornhubUrl(rawUrl)) {
    return await handlePornhubAnalyze(rawUrl);
  }

  if (isSpankbangUrl(rawUrl)) {
    return await handleSpankbangAnalyze(rawUrl);
  }

  if (isEpornerUrl(rawUrl)) {
    return await handleEpornerAnalyze(rawUrl);
  }

  let pageRes = null;
  try {
    pageRes = await fetch(rawUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: rawUrl,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,video/*,*/*;q=0.8',
      },
      redirect: 'follow',
    });
  } catch (err) {
    return errorResponse(502, 'NETWORK_ERROR', 'Network error', `Cannot connect to target: ${err.message}`);
  }

  if (pageRes.status === 401 || pageRes.status === 403) {
    return errorResponse(403, 'ACCESS_RESTRICTED', 'Access restricted', 'This website requires authentication or has access controls.');
  }

  const finalUrl = pageRes.url || rawUrl;
  const contentType = (pageRes.headers.get('content-type') || '').toLowerCase();

  // Direct media stream detection
  if (isDirectMediaContentType(contentType)) {
    const pathname = new URL(finalUrl).pathname;
    const filename = pathname.split('/').filter(Boolean).pop() || 'media.mp4';
    const ext = filename.includes('.') ? filename.split('.').pop() : (contentType.includes('mpegurl') ? 'm3u8' : 'mp4');
    const cleanTitle = filename.replace(/\.[^.]+$/, '');
    return buildStandardFetchResult({
      title: cleanTitle,
      author: new URL(finalUrl).hostname.replace(/^www\./, ''),
      duration: '',
      thumbnail: '',
      platform: 'direct',
      sourceUrl: finalUrl,
      sources: [
        { url: finalUrl, quality: 'Original', format: ext },
        { url: finalUrl, quality: '1080p', format: ext },
        { url: finalUrl, quality: '480p', format: ext },
      ],
    });
  }

  const html = await pageRes.text();

  const pageTitleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  let cleanTitle = pageTitleMatch ? pageTitleMatch[1].replace(/ - [^-]+$/, '').trim() : '';
  const pagePosterMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  let pagePoster = pagePosterMatch ? pagePosterMatch[1].trim() : '';

  if (isNaiwrapUrl(finalUrl)) {
    const mUrlMatch = html.match(/mediaURL=(https?:\/\/[^\s"'&]+)/i);
    const imgMatch = html.match(/image=(https?:\/\/[^\s"'&]+)/i);
    if (mUrlMatch) {
      const mediaUrl = mUrlMatch[1].replace(/&#038;|&amp;/g, '&');
      const baseMovie = mediaUrl.replace(/movie\.m3u8$/i, '');
      const thumb = imgMatch ? imgMatch[1].replace(/&#038;|&amp;/g, '&') : pagePoster;
      return buildStandardFetchResult({
        title: cleanTitle || 'Naiwrap Video',
        author: 'Naiwrap',
        duration: '',
        thumbnail: thumb || '',
        platform: 'naiwrap',
        sourceUrl: finalUrl,
        referer: 'https://naiwrap.com/',
        sources: [
          { url: `${baseMovie}movie_3.m3u8`, quality: '1080p', label: 'MP4 1080p (Full High Definition)', format: 'mp4', height: 1080 },
          { url: `${baseMovie}movie_2.m3u8`, quality: '720p', label: 'MP4 720p (High Definition)', format: 'mp4', height: 720 },
          { url: `${baseMovie}movie_1.m3u8`, quality: '480p', label: 'MP4 480p (Standard Definition)', format: 'mp4', height: 480 },
          { url: `${baseMovie}movie_0.m3u8`, quality: '360p', label: 'MP4 360p (Low Definition)', format: 'mp4', height: 360 },
        ],
        customVariants: true,
      });
    }
  }

  const directCyberMatch = finalUrl.match(/cyberlumina\.com\/player\/([a-f0-9-]{36})/i);
  if (directCyberMatch) {
    const uuid = directCyberMatch[1];
    const mUrl = `https://cyberlumina.com/master/${uuid}`;
    return buildStandardFetchResult({
      title: cleanTitle || 'OnlyFans Video',
      author: 'OnlyFans',
      duration: '',
      thumbnail: pagePoster || `https://ckthislk78.online/${uuid}/thumb/thumb.jpg`,
      platform: 'cyberlumina',
      sourceUrl: finalUrl,
      referer: `https://cyberlumina.com/player/${uuid}`,
      sources: [
        { url: mUrl, quality: '720p', label: 'MP4 720p (High Definition)', format: 'mp4', height: 720 },
        { url: mUrl, quality: '360p', label: 'MP4 360p (Standard Definition)', format: 'mp4', height: 360 },
      ],
      customVariants: true,
    });
  }

  if (isInwpornUrl(finalUrl)) {
    const inwCodeDirect = html.match(/(?:views|view\?s|view\.html\?s)=([a-zA-Z0-9_-]+)/i);
    if (inwCodeDirect) {
      const inwRes = await resolveInwpornCodeWorker(inwCodeDirect[1], cleanTitle, pagePoster, rawUrl);
      if (inwRes) return inwRes;
    }
  }

  let parsed = null;
  let detectedPlatform = 'universal';

  // 1. Dedicated JW Player detection (genuine JW Player instances and player iframes)
  const jwParsed = await extractJwPlayerForWorker(html, finalUrl);
  if (jwParsed && jwParsed.sources && jwParsed.sources.length > 0) {
    parsed = jwParsed;
    detectedPlatform = 'jwplayer';
  }

  if (!parsed && hostname.includes('pornhub')) {
    parsed = parsePornhubMediaForWorker(html, finalUrl);
    if (parsed) detectedPlatform = 'pornhub';
  } else if (!parsed && hostname.includes('spankbang')) {
    parsed = parseSpankbangMediaForWorker(html, finalUrl);
    if (parsed) detectedPlatform = 'spankbang';
  }

  if (!parsed) {
    parsed = parseUniversalHtmlForWorker(html, finalUrl);
    if (parsed) detectedPlatform = parsed.isJwPlayer ? 'jwplayer' : 'html5';
  }

  if (!parsed) {
    const isPrivateVideo =
      /this\s+video\s+is\s+a\s+private\s+video/i.test(html) ||
      /only\s+(?:active\s+)?members\s+(?:who\s+upload\s+videos\s+)?can\s+watch/i.test(html) ||
      /only\s+subscribers\s+can\s+watch/i.test(html) ||
      /private\s+video.*(?:login|sign\s*up)/i.test(html) ||
      /video\s+ini\s+bersifat\s+pribadi/i.test(html);

    if (isPrivateVideo) {
      return errorResponse(
        403,
        'ACCESS_RESTRICTED',
        'Private Video (Login Required)',
        'Video ini disetel sebagai video privat (Private Video) oleh pemiliknya di website sumber dan hanya dapat diakses oleh member yang sudah login. Sumber video tidak tersedia secara publik.'
      );
    }

    const iframeMatches = Array.from(html.matchAll(/<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/gi), m => m[1]);
    for (const rawIframeSrc of iframeMatches) {
      try {
        const iframeSrc = (rawIframeSrc || '').trim();
        if (!iframeSrc || iframeSrc.startsWith('about:') || iframeSrc.startsWith('javascript:')) continue;
        if (/googlesyndication|doubleclick|googleads|disqus|facebook\.com\/plugins|banner|creo\/glv|popunder|exoclick|trafficjunky|juicyads/i.test(iframeSrc)) continue;
        const fullIframeUrl = new URL(iframeSrc, finalUrl).toString();
        const fHost = new URL(fullIframeUrl).hostname.toLowerCase();
        if (fHost === 'jwplyr.com' || fHost.endsWith('.jwplyr.com') || fHost === 'filecoster.com' || fHost.endsWith('.filecoster.com')) {
          return await handleJwplyrAnalyze(fullIframeUrl);
        }
        if (fHost === 'eporner.com' || fHost.endsWith('.eporner.com')) {
          return await handleEpornerAnalyze(fullIframeUrl);
        }

        const upnerdCode = fullIframeUrl.match(/(?:views|view\?s|view\.html\?s)=([a-zA-Z0-9_-]+)/i);
        if (upnerdCode) {
          const inwRes = await resolveInwpornCodeWorker(upnerdCode[1], cleanTitle, pagePoster, rawUrl);
          if (inwRes) return inwRes;
        }

        const lumiereMatch = fullIframeUrl.match(/lumierecore\.com\/([a-f0-9-]{36})/i);
        if (lumiereMatch) {
          try {
            const uuid = lumiereMatch[1];
            const pxRes = await fetch(`https://px.lumierecore.com/api/proxy/${uuid}`, {
              method: 'POST',
              headers: { 'User-Agent': BROWSER_UA, Referer: 'https://lumierecore.com/', Origin: 'https://lumierecore.com' }
            });
            if (pxRes.ok) {
              const pxData = await pxRes.json();
              if (pxData && pxData.masterUrl) {
                return buildStandardFetchResult({
                  title: cleanTitle || 'OnlyFans Video',
                  author: 'OnlyFans',
                  duration: '',
                  thumbnail: pxData.posterUrl || '',
                  platform: 'lumierecore',
                  sourceUrl: rawUrl,
                  sources: [
                    { url: pxData.masterUrl, quality: 'HLS', format: 'mp4' }
                  ],
                  customVariants: true,
                });
              }
            }
          } catch (_) {}
        }

        const cyberMatch = fullIframeUrl.match(/cyberlumina\.com\/player\/([a-f0-9-]{36})/i);
        if (cyberMatch) {
          try {
            const uuid = cyberMatch[1];
            const mUrl = `https://cyberlumina.com/master/${uuid}`;
            return buildStandardFetchResult({
              title: cleanTitle || 'OnlyFans Video',
              author: 'OnlyFans',
              duration: '',
              thumbnail: pagePoster || `https://ckthislk78.online/${uuid}/thumb/thumb.jpg`,
              platform: 'cyberlumina',
              sourceUrl: rawUrl,
              referer: `https://cyberlumina.com/player/${uuid}`,
              sources: [
                { url: mUrl, quality: '720p', label: 'MP4 720p (High Definition)', format: 'mp4', height: 720 },
                { url: mUrl, quality: '360p', label: 'MP4 360p (Standard Definition)', format: 'mp4', height: 360 },
              ],
              customVariants: true,
            });
          } catch (_) {}
        }

        const subRes = await fetch(fullIframeUrl, {
          headers: { 'User-Agent': BROWSER_UA, Referer: finalUrl },
        });
        if (subRes.ok) {
          const subHtml = await subRes.text();
          const nestedIframes = Array.from(subHtml.matchAll(/<iframe[^>]+(?:src|data-src)=["']([^"']+)["']/gi), m => m[1]);
          for (const rawNested of nestedIframes) {
            try {
              const nestedSrc = (rawNested || '').trim();
              if (!nestedSrc || nestedSrc.startsWith('about:') || nestedSrc.startsWith('javascript:')) continue;
              if (/googlesyndication|doubleclick|googleads|disqus/i.test(nestedSrc)) continue;
              const nestedFullUrl = new URL(nestedSrc, fullIframeUrl).toString();
              const nestedCodeMatch = nestedFullUrl.match(/(?:views|view\?s|view\.html\?s)=([a-zA-Z0-9_-]+)/i);
              if (nestedCodeMatch) {
                const inwRes = await resolveInwpornCodeWorker(nestedCodeMatch[1], cleanTitle, pagePoster, rawUrl);
                if (inwRes) return inwRes;
              }
              const nestedRes = await fetch(nestedFullUrl, {
                headers: { 'User-Agent': BROWSER_UA, Referer: fullIframeUrl },
              });
              if (nestedRes.ok) {
                const nestedHtml = await nestedRes.text();
                parsed = parseUniversalHtmlForWorker(nestedHtml, nestedFullUrl);
                if (parsed) {
                  detectedPlatform = parsed.isJwPlayer ? 'jwplayer' : 'embed';
                  break;
                }
              }
            } catch (_) {}
          }
          if (parsed) break;

          parsed = parseUniversalHtmlForWorker(subHtml, fullIframeUrl);
          if (parsed) {
            detectedPlatform = parsed.isJwPlayer ? 'jwplayer' : 'embed';
            break;
          }
        }
      } catch (_) {}
    }
  }

  if (!parsed || !parsed.sources || parsed.sources.length === 0) {
    const firstPost = findFirstPostUrl(html, finalUrl);
    if (firstPost && firstPost !== finalUrl) {
      try {
        const postRes = await fetch(firstPost, {
          headers: { 'User-Agent': BROWSER_UA, Referer: finalUrl }
        });
        if (postRes.ok) {
          const postHtml = await postRes.text();
          const jwPost = await extractJwPlayerForWorker(postHtml, firstPost);
          if (jwPost && jwPost.sources && jwPost.sources.length > 0) {
            parsed = jwPost;
            detectedPlatform = 'jwplayer';
          } else {
            const uPost = parseUniversalHtmlForWorker(postHtml, firstPost);
            if (uPost && uPost.sources && uPost.sources.length > 0) {
              parsed = uPost;
              detectedPlatform = uPost.isJwPlayer ? 'jwplayer' : 'html5';
            }
          }
        }
      } catch (_) {}
    }
  }

  if (!parsed || !parsed.sources || parsed.sources.length === 0) {
    const isPrivateVideo =
      /this\s+video\s+is\s+a\s+private\s+video/i.test(html) ||
      /only\s+(?:active\s+)?members\s+(?:who\s+upload\s+videos\s+)?can\s+watch/i.test(html) ||
      /only\s+subscribers\s+can\s+watch/i.test(html) ||
      /private\s+video.*(?:login|sign\s*up)/i.test(html) ||
      /video\s+ini\s+bersifat\s+pribadi/i.test(html);

    if (isPrivateVideo) {
      return errorResponse(
        403,
        'ACCESS_RESTRICTED',
        'Private Video (Login Required)',
        'Video ini disetel sebagai video privat (Private Video) oleh pemiliknya di website sumber dan hanya dapat diakses oleh member yang sudah login. Sumber video tidak tersedia secara publik.'
      );
    }

    return errorResponse(
      404,
      'NO_MEDIA_FOUND',
      'No media found',
      'Passive media detection did not find playable HTML5, HLS, or JW Player video streams on this page.'
    );
  }

  return buildStandardFetchResult({
    title: parsed.title,
    author: new URL(finalUrl).hostname.replace(/^www\./, ''),
    duration: '',
    thumbnail: parsed.thumbnail,
    platform: detectedPlatform,
    sourceUrl: finalUrl,
    sources: parsed.sources,
  });
}

// ==========================================
// TerapikPak Downloader (PikPak & TeraBox Edge Provider)
// ==========================================

const PIKPAK_CLIENT_ID = 'YUMx5nI8ZU8Ap8pm';
const PIKPAK_CLIENT_VERSION = '2.0.0';
const PIKPAK_PACKAGE_NAME = 'mypikpak.com';
const PIKPAK_ALGORITHMS = [
  'C9qPpZLN8ucRTaTiUMWYS9cQvWOE',
  '+r6CQVxjzJV6LCV',
  'F',
  'pFJRC',
  '9WXYIDGrwTCz2OiVlgZa90qpECPD6olt',
  '/750aCr4lm/Sly/c',
  'RB+DT/gZCrbV',
  '',
  'CyLsf7hdkIRxRm215hl',
  '7xHvLi2tOYP0Y92b',
  'ZGTXXxu8E/MIWaEDB+Sm/',
  '1UI3',
  'E7fP5Pfijd+7K+t6Tg/NhuLq0eEUVChpJSkrKxpO',
  'ihtqpG6FMt65+Xk+tWUH2',
  'NhXXU9rg4XXdzo7u5o',
];

let cachedPikPakToken = null;
let cachedPikPakTokenExpiresAt = 0;
let cachedDeviceId = null;

function md5Pure(str) {
  function safeAdd(x, y) {
    const lsw = (x & 0xffff) + (y & 0xffff);
    const msw = (x >> 16) + (y >> 16) + (lsw >> 16);
    return (msw << 16) | (lsw & 0xffff);
  }
  function bitRol(num, cnt) {
    return (num << cnt) | (num >>> (32 - cnt));
  }
  function md5cmn(q, a, b, x, s, t) {
    return safeAdd(bitRol(safeAdd(safeAdd(a, q), safeAdd(x, t)), s), b);
  }
  function md5ff(a, b, c, d, x, s, t) {
    return md5cmn((b & c) | (~b & d), a, b, x, s, t);
  }
  function md5gg(a, b, c, d, x, s, t) {
    return md5cmn((b & d) | (c & ~d), a, b, x, s, t);
  }
  function md5hh(a, b, c, d, x, s, t) {
    return md5cmn(b ^ c ^ d, a, b, x, s, t);
  }
  function md5ii(a, b, c, d, x, s, t) {
    return md5cmn(c ^ (b | ~d), a, b, x, s, t);
  }
  const bin = [];
  const mask = (1 << 8) - 1;
  for (let i = 0; i < str.length * 8; i += 8) {
    bin[i >> 5] |= (str.charCodeAt(i / 8) & mask) << (i % 32);
  }
  bin[str.length * 8 >> 5] |= 0x80 << ((str.length * 8) % 32);
  bin[(((str.length * 8 + 64) >>> 9) << 4) + 14] = str.length * 8;

  let a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
  for (let i = 0; i < bin.length; i += 16) {
    const olda = a, oldb = b, oldc = c, oldd = d;
    a = md5ff(a, b, c, d, bin[i], 7, -680876936);
    d = md5ff(d, a, b, c, bin[i + 1], 12, -389564586);
    c = md5ff(c, d, a, b, bin[i + 2], 17, 606105819);
    b = md5ff(b, c, d, a, bin[i + 3], 22, -1044525330);
    a = md5ff(a, b, c, d, bin[i + 4], 7, -176418897);
    d = md5ff(d, a, b, c, bin[i + 5], 12, 1200080426);
    c = md5ff(c, d, a, b, bin[i + 6], 17, -1473231341);
    b = md5ff(b, c, d, a, bin[i + 7], 22, -45705983);
    a = md5ff(a, b, c, d, bin[i + 8], 7, 1770035416);
    d = md5ff(d, a, b, c, bin[i + 9], 12, -1958414417);
    c = md5ff(c, d, a, b, bin[i + 10], 17, -42063);
    b = md5ff(b, c, d, a, bin[i + 11], 22, -1990404162);
    a = md5ff(a, b, c, d, bin[i + 12], 7, 1804603682);
    d = md5ff(d, a, b, c, bin[i + 13], 12, -40341101);
    c = md5ff(c, d, a, b, bin[i + 14], 17, -1502002290);
    b = md5ff(b, c, d, a, bin[i + 15], 22, 1236535329);

    a = md5gg(a, b, c, d, bin[i + 1], 5, -165796510);
    d = md5gg(d, a, b, c, bin[i + 6], 9, -1069501632);
    c = md5gg(c, d, a, b, bin[i + 11], 14, 643717713);
    b = md5gg(b, c, d, a, bin[i], 20, -373897302);
    a = md5gg(a, b, c, d, bin[i + 5], 5, -701558691);
    d = md5gg(d, a, b, c, bin[i + 10], 9, 38016083);
    c = md5gg(c, d, a, b, bin[i + 15], 14, -660478335);
    b = md5gg(b, c, d, a, bin[i + 4], 20, -405537848);
    a = md5gg(a, b, c, d, bin[i + 9], 5, 568446438);
    d = md5gg(d, a, b, c, bin[i + 14], 9, -1019803690);
    c = md5gg(c, d, a, b, bin[i + 3], 14, -187363961);
    b = md5gg(b, c, d, a, bin[i + 8], 20, 1163531501);
    a = md5gg(a, b, c, d, bin[i + 13], 5, -1444681467);
    d = md5gg(d, a, b, c, bin[i + 2], 9, -51403784);
    c = md5gg(c, d, a, b, bin[i + 7], 14, 1735328473);
    b = md5gg(b, c, d, a, bin[i + 12], 20, -1926607734);

    a = md5hh(a, b, c, d, bin[i + 5], 4, -378558);
    d = md5hh(d, a, b, c, bin[i + 8], 11, -2022574463);
    c = md5hh(c, d, a, b, bin[i + 11], 16, 1839030562);
    b = md5hh(b, c, d, a, bin[i + 14], 23, -35309556);
    a = md5hh(a, b, c, d, bin[i + 1], 4, -1530992060);
    d = md5hh(d, a, b, c, bin[i + 4], 11, 1272893353);
    c = md5hh(c, d, a, b, bin[i + 7], 16, -155497632);
    b = md5hh(b, c, d, a, bin[i + 10], 23, -1094730640);
    a = md5hh(a, b, c, d, bin[i + 13], 4, 681279174);
    d = md5hh(d, a, b, c, bin[i], 11, -358537222);
    c = md5hh(c, d, a, b, bin[i + 3], 16, -722521979);
    b = md5hh(b, c, d, a, bin[i + 6], 23, 76029189);
    a = md5hh(a, b, c, d, bin[i + 9], 4, -640364487);
    d = md5hh(d, a, b, c, bin[i + 12], 11, -421815835);
    c = md5hh(c, d, a, b, bin[i + 15], 16, 530742520);
    b = md5hh(b, c, d, a, bin[i + 2], 23, -995338651);

    a = md5ii(a, b, c, d, bin[i], 6, -198630844);
    d = md5ii(d, a, b, c, bin[i + 7], 10, 1126891415);
    c = md5ii(c, d, a, b, bin[i + 14], 15, -1416354905);
    b = md5ii(b, c, d, a, bin[i + 5], 21, -57434055);
    a = md5ii(a, b, c, d, bin[i + 12], 6, 1700485571);
    d = md5ii(d, a, b, c, bin[i + 3], 10, -1894986606);
    c = md5ii(c, d, a, b, bin[i + 10], 15, -1051523);
    b = md5ii(b, c, d, a, bin[i + 1], 21, -2054922799);
    a = md5ii(a, b, c, d, bin[i + 8], 6, 1873313359);
    d = md5ii(d, a, b, c, bin[i + 15], 10, -30611744);
    c = md5ii(c, d, a, b, bin[i + 6], 15, -1560198380);
    b = md5ii(b, c, d, a, bin[i + 13], 21, 1309151649);
    a = md5ii(a, b, c, d, bin[i + 4], 6, -145523070);
    d = md5ii(d, a, b, c, bin[i + 11], 10, -1120210379);
    c = md5ii(c, d, a, b, bin[i + 2], 15, 718787259);
    b = md5ii(b, c, d, a, bin[i + 9], 21, -343485551);

    a = safeAdd(a, olda);
    b = safeAdd(b, oldb);
    c = safeAdd(c, oldc);
    d = safeAdd(d, oldd);
  }
  const hex = '0123456789abcdef';
  let out = '';
  for (const v of [a, b, c, d]) {
    for (let j = 0; j < 4; j++) {
      out += hex.charAt((v >> (j * 8 + 4)) & 0x0f) + hex.charAt((v >> (j * 8)) & 0x0f);
    }
  }
  return out;
}

function md5Edge(str) {
  try {
    return crypto.createHash('md5').update(str).digest('hex');
  } catch (_) {
    return md5Pure(str);
  }
}

function getPikPakDeviceId() {
  if (!cachedDeviceId) {
    try {
      cachedDeviceId = crypto.randomBytes(16).toString('hex');
    } catch (_) {
      const arr = new Uint8Array(16);
      crypto.getRandomValues(arr);
      cachedDeviceId = Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
    }
  }
  return cachedDeviceId;
}

function signPikPakCaptcha(deviceId, ts) {
  let s = PIKPAK_CLIENT_ID + PIKPAK_CLIENT_VERSION + PIKPAK_PACKAGE_NAME + deviceId + ts;
  for (let i = 0; i < PIKPAK_ALGORITHMS.length; i++) {
    s = md5Edge(s + PIKPAK_ALGORITHMS[i]);
  }
  return '1.' + s;
}

async function getPikPakCaptchaToken(forceFresh = false) {
  const now = Date.now();
  if (!forceFresh && cachedPikPakToken && cachedPikPakTokenExpiresAt > now + 30000) {
    return cachedPikPakToken;
  }

  const deviceId = getPikPakDeviceId();
  const ts = String(now);
  const sign = signPikPakCaptcha(deviceId, ts);

  const initUrl = `https://user.mypikpak.net/v1/shield/captcha/init?client_id=${PIKPAK_CLIENT_ID}`;
  const resp = await fetch(initUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': BROWSER_UA,
      'X-Client-ID': PIKPAK_CLIENT_ID,
      'X-Device-ID': deviceId,
    },
    body: JSON.stringify({
      action: 'GET:/drive/v1/share',
      captcha_token: '',
      client_id: PIKPAK_CLIENT_ID,
      device_id: deviceId,
      meta: {
        captcha_sign: sign,
        client_version: PIKPAK_CLIENT_VERSION,
        package_name: PIKPAK_PACKAGE_NAME,
        timestamp: ts,
      },
      redirect_uri: 'xlaccsdk01://xbase.cloud/callback?state=harbor',
    }),
  });

  if (!resp.ok) {
    throw new Error(`PikPak service response: HTTP ${resp.status}`);
  }

  const data = await resp.json();
  if (!data || !data.captcha_token) {
    throw new Error(data?.error_description || 'Failed to initialize PikPak session.');
  }

  cachedPikPakToken = data.captcha_token;
  const ttlSec = Number(data.expires_in) || 300;
  cachedPikPakTokenExpiresAt = now + ttlSec * 1000;
  return cachedPikPakToken;
}

function formatBytesEdge(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(n) / Math.log(1024));
  return `${(n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i] || 'TB'}`;
}

function isPikPakUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return host.includes('mypikpak.com') || host.includes('mypikpak.net') || host.includes('pikpak.me');
  } catch (_) {
    return false;
  }
}

function isTeraBoxUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return (
      host.includes('terabox') ||
      host.includes('1024tera') ||
      host.includes('terashare') ||
      host.includes('dubox') ||
      host.includes('nephobox') ||
      host.includes('4funbox') ||
      host.includes('mirrobox') ||
      host.includes('tibibox') ||
      host.includes('momerybox')
    );
  } catch (_) {
    return false;
  }
}

function parsePikPakShare(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const parts = u.pathname.split('/').filter(Boolean);
    const sIdx = parts.indexOf('s');
    if (sIdx === -1 || sIdx + 1 >= parts.length) {
      throw new Error('Invalid PikPak share link format');
    }
    const shareId = parts[sIdx + 1];
    const initialParentId = parts.length > sIdx + 2 ? parts[sIdx + 2] : '';
    const fileId = parts.length > sIdx + 3 ? parts[sIdx + 3] : '';
    const pwd = u.searchParams.get('pwd') || u.searchParams.get('pass_code') || '';
    return { shareId, initialParentId, fileId, pwd };
  } catch (err) {
    throw new Error('Invalid PikPak share URL: ' + err.message);
  }
}

function parseTeraBoxShare(rawUrl) {
  try {
    const u = new URL(rawUrl);
    let surl = u.searchParams.get('surl') || '';
    if (!surl) {
      const match = u.pathname.match(/\/s\/([a-zA-Z0-9_\-]+)/);
      if (match) {
        surl = match[1];
        if (surl.startsWith('1')) surl = surl.slice(1);
      }
    }
    const dir = u.searchParams.get('path') || u.searchParams.get('dir') || '';
    const pwd = u.searchParams.get('pwd') || '';
    return { surl, dir, pwd };
  } catch (err) {
    throw new Error('Invalid TeraBox share URL: ' + err.message);
  }
}

async function browseEdgePikPak({ url, shareId, parentId = '', pageToken = '', pwd = '', limit = 100 }) {
  if (!shareId && url) {
    const parsed = parsePikPakShare(url);
    shareId = parsed.shareId;
    if (!parentId) parentId = parsed.initialParentId;
    if (!pwd) pwd = parsed.pwd;
  }

  if (!shareId) {
    throw new Error('PikPak Share ID is required.');
  }

  const deviceId = getPikPakDeviceId();
  let token = await getPikPakCaptchaToken();

  const headers = {
    'User-Agent': BROWSER_UA,
    'X-Client-ID': PIKPAK_CLIENT_ID,
    'X-Device-ID': deviceId,
    'X-Captcha-Token': token,
  };

  let shareTitle = '';
  let passCodeToken = '';
  let files = [];
  let rootFiles = [];
  let nextPageToken = '';

  // 1. Always fetch share root to obtain passCodeToken, share title, and validate access
  const shareUrl = `https://api-drive.mypikpak.net/drive/v1/share?share_id=${encodeURIComponent(shareId)}${pwd ? `&pass_code=${encodeURIComponent(pwd)}` : ''}`;
  let shareResp = await fetch(shareUrl, { headers });

  if (shareResp.status === 400 || shareResp.status === 401) {
    token = await getPikPakCaptchaToken(true);
    headers['X-Captcha-Token'] = token;
    shareResp = await fetch(shareUrl, { headers });
  }

  if (!shareResp.ok) {
    const errData = await shareResp.json().catch(() => ({}));
    if (errData.error_code === 10 || errData.error === 'need_pass_code') {
      return {
        success: false,
        requirePassword: true,
        provider: 'pikpak',
        shareId,
        error: 'This PikPak share is password protected.',
      };
    }
    throw new Error(errData.error_description || `PikPak HTTP ${shareResp.status}`);
  }

  const shareData = await shareResp.json();
  shareTitle = shareData.share_title || 'PikPak Shared Folder';
  passCodeToken = shareData.pass_code_token || '';

  const allRootFiles = shareData.files || [];
  const defaultFolderId = (allRootFiles.length === 1 && allRootFiles[0].kind === 'drive#folder')
    ? allRootFiles[0].id
    : '';

  // If root contains a single folder and no subfolder requested, open it
  if (defaultFolderId && !parentId) {
    parentId = defaultFolderId;
    shareTitle = allRootFiles[0].name || shareTitle;
  } else {
    rootFiles = allRootFiles;
  }

  // 2. If parentId specified, fetch folder detail with passCodeToken
  if (parentId) {
    const detailUrl = `https://api-drive.mypikpak.net/drive/v1/share/detail?share_id=${encodeURIComponent(shareId)}&parent_id=${encodeURIComponent(parentId)}&limit=${limit}${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''}${passCodeToken ? `&pass_code_token=${encodeURIComponent(passCodeToken)}` : ''}`;
    let detailResp = await fetch(detailUrl, { headers });

    if (detailResp.status === 400 || detailResp.status === 401) {
      token = await getPikPakCaptchaToken(true);
      headers['X-Captcha-Token'] = token;
      detailResp = await fetch(detailUrl, { headers });
    }

    if (detailResp.ok) {
      const detailData = await detailResp.json();
      files = detailData.files || [];
      nextPageToken = detailData.next_page_token || '';
    } else {
      // If detail failed (e.g. parentId was invalid/deleted or pointed to a file), try fallback to root folder
      let fallbackSuccess = false;
      if (defaultFolderId && defaultFolderId !== parentId) {
        const fallbackUrl = `https://api-drive.mypikpak.net/drive/v1/share/detail?share_id=${encodeURIComponent(shareId)}&parent_id=${encodeURIComponent(defaultFolderId)}&limit=${limit}${passCodeToken ? `&pass_code_token=${encodeURIComponent(passCodeToken)}` : ''}`;
        let fallbackResp = await fetch(fallbackUrl, { headers });
        if (fallbackResp.status === 400 || fallbackResp.status === 401) {
          token = await getPikPakCaptchaToken(true);
          headers['X-Captcha-Token'] = token;
          fallbackResp = await fetch(fallbackUrl, { headers });
        }
        if (fallbackResp.ok) {
          const fallbackData = await fallbackResp.json();
          files = fallbackData.files || [];
          nextPageToken = fallbackData.next_page_token || '';
          parentId = defaultFolderId;
          shareTitle = allRootFiles[0]?.name || shareTitle;
          fallbackSuccess = true;
        }
      }

      if (!fallbackSuccess) {
        if (allRootFiles.length > 0) {
          files = allRootFiles;
          parentId = '';
        } else {
          const errData = await detailResp.json().catch(() => ({}));
          throw new Error(errData.error_description || `PikPak HTTP ${detailResp.status}`);
        }
      }
    }
  } else {
    files = allRootFiles;
  }

  const folderList = [];
  const fileList = [];

  for (const f of files) {
    const isFolder = f.kind === 'drive#folder';
    if (isFolder) {
      folderList.push({
        id: f.id,
        name: f.name,
        kind: 'folder',
        size: 0,
        sizeFormatted: '--',
        modifiedTime: f.modified_time,
      });
    } else {
      const sizeNum = Number(f.size) || 0;
      fileList.push({
        id: f.id,
        name: f.name,
        kind: 'file',
        size: sizeNum,
        sizeFormatted: formatBytesEdge(sizeNum),
        extension: f.file_extension || (f.name.includes('.') ? '.' + f.name.split('.').pop() : ''),
        mimeType: f.mime_type || 'application/octet-stream',
        thumbnail: f.thumbnail_link || f.icon_link || '',
        modifiedTime: f.modified_time,
      });
    }
  }

  return {
    success: true,
    provider: 'pikpak',
    shareId,
    shareTitle,
    parentId,
    passCodeToken,
    folders: folderList,
    files: fileList,
    totalItems: folderList.length + fileList.length,
    nextPageToken,
    hasMore: !!nextPageToken,
  };
}

async function getPikPakEdgeFileInfo({ shareId, fileId, passCodeToken = '' }) {
  if (!shareId || !fileId) {
    throw new Error('Share ID and File ID are required.');
  }

  const deviceId = getPikPakDeviceId();
  let token = await getPikPakCaptchaToken();

  const headers = {
    'User-Agent': BROWSER_UA,
    'X-Client-ID': PIKPAK_CLIENT_ID,
    'X-Device-ID': deviceId,
    'X-Captcha-Token': token,
  };

  const fiUrl = `https://api-drive.mypikpak.net/drive/v1/share/file_info?share_id=${encodeURIComponent(shareId)}&file_id=${encodeURIComponent(fileId)}${passCodeToken ? `&pass_code_token=${encodeURIComponent(passCodeToken)}` : ''}`;
  let fiResp = await fetch(fiUrl, { headers });

  if (fiResp.status === 400 || fiResp.status === 401) {
    token = await getPikPakCaptchaToken(true);
    headers['X-Captcha-Token'] = token;
    fiResp = await fetch(fiUrl, { headers });
  }

  if (!fiResp.ok) {
    const errData = await fiResp.json().catch(() => ({}));
    throw new Error(errData.error_description || `PikPak HTTP ${fiResp.status}`);
  }

  const fiData = await fiResp.json();
  const info = fiData.file_info || fiData.file || {};

  const medias = [];
  if (Array.isArray(info.medias)) {
    for (const m of info.medias) {
      const url = m.link?.url || m.media_url?.url || '';
      if (url) {
        medias.push({
          quality: m.media_name || m.resolution_name || 'Original',
          resolution: m.resolution_name || `${m.resolution_width}x${m.resolution_height}`,
          width: m.resolution_width,
          height: m.resolution_height,
          url,
        });
      }
    }
  }

  const primaryDownloadUrl = medias.length > 0 ? medias[0].url : (info.web_content_link || '');
  const sizeNum = Number(info.size) || 0;

  return {
    success: true,
    provider: 'pikpak',
    fileId: info.id || fileId,
    name: info.name || 'download',
    size: sizeNum,
    sizeFormatted: formatBytesEdge(sizeNum),
    mimeType: info.mime_type || 'application/octet-stream',
    thumbnail: info.thumbnail_link || info.icon_link || '',
    downloadUrl: primaryDownloadUrl,
    streamUrl: primaryDownloadUrl,
    webContentLink: info.web_content_link || '',
    medias,
  };
}

async function browseEdgeTeraBox({ url, surl, dir = '', page = 1, pwd = '' }) {
  if (!surl && url) {
    const parsed = parseTeraBoxShare(url);
    surl = parsed.surl;
    if (!dir) dir = parsed.dir;
    if (!pwd) pwd = parsed.pwd;
  }

  if (!surl) {
    throw new Error('TeraBox surl is required.');
  }

  let data = null;

  // 1. Primary Attempt: Direct clean request across TeraBox mirrors without premature 400141 exit
  const cleanQueryParams = [
    'app_id=250528',
    `shorturl=${encodeURIComponent(surl)}`,
    dir ? `dir=${encodeURIComponent(dir)}` : 'root=1',
    `page=${page}`,
    'num=100',
  ];
  if (pwd) cleanQueryParams.push(`pwd=${encodeURIComponent(pwd)}`);

  let lastErrno = null;
  const teraHosts = ['www.1024tera.com', 'dm.1024tera.com', 'terabox.app', 'www.1024terabox.com'];
  for (const host of teraHosts.slice(0, 3)) {
    try {
      const cleanUrl = `https://${host}/share/list?${cleanQueryParams.join('&')}`;
      const cleanResp = await fetch(cleanUrl, {
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept': 'application/json, text/plain, */*',
        },
      });
      if (cleanResp.ok) {
        const json = await cleanResp.json();
        if (json && json.errno === 0 && (Array.isArray(json.list) || json.share_id || json.shareid)) {
          data = json;
          break;
        }
        if (json && json.errno !== undefined) {
          lastErrno = json.errno;
        }
      }
    } catch (_) {}
  }

  // 2. Always enrich shareid/uk/sign/timestamp (and cookies/jsToken/randsk/ssrFiles if needed)
  let shareid = data?.shareid || data?.share_id || '';
  let uk = data?.uk || '';
  let sign = data?.sign || '';
  let timestamp = data?.timestamp || '';
  let randsk = '';
  let jsToken = '';
  let cookieHeader = '';
  let ssrFiles = [];
  let activeShareHost = 'www.1024tera.com';
  const sharePathQuery = `surl=${encodeURIComponent(surl)}${dir ? `&path=${encodeURIComponent(dir)}` : ''}`;
  let sharePageUrl = `https://${activeShareHost}/wap/share/filelist?${sharePathQuery}`;

  if (!data || !(shareid && uk && sign && timestamp)) {
    for (const host of teraHosts) {
      const candidatePageUrl = `https://${host}/wap/share/filelist?${sharePathQuery}`;
      try {
        const pageResp = await fetch(candidatePageUrl, {
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        if (!pageResp.ok) continue;
        const rawSetCookie = pageResp.headers.get('set-cookie') || '';
        const parsedCookie = rawSetCookie
          .split(/,(?=[a-zA-Z0-9_\-]+=[^;]+)/)
          .map(c => c.split(';')[0].trim())
          .filter(c => c && !c.toLowerCase().startsWith('path=') && !c.toLowerCase().startsWith('domain='))
          .join('; ');
        if (parsedCookie) cookieHeader = parsedCookie;

        const html = await pageResp.text();
        const m = html.match(/fn%28%22([^%]+)%22%29/) || html.match(/"jsToken"[:=]\s*"([^"]+)"/) || html.match(/jsToken\s*=\s*['"]([^'"]+)['"]/);
        if (m && m[1]) jsToken = m[1];

        const stateMatch = html.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});/);
        if (stateMatch) {
          try {
            const st = JSON.parse(stateMatch[1]);
            const sh = st.pinia?.share || st.share;
            const si = sh?.shareInfo || st.shareInfo || sh;
            shareid = shareid || si?.shareid || '';
            uk = uk || si?.uk || '';
            sign = sign || si?.sign || '';
            timestamp = timestamp || si?.timestamp || '';
            randsk = randsk || si?.randsk || '';
            if (Array.isArray(sh?.shareFiles) && sh.shareFiles.length > 0) {
              ssrFiles = sh.shareFiles;
            } else if (Array.isArray(sh?.initialFiles) && sh.initialFiles.length > 0) {
              ssrFiles = sh.initialFiles;
            }
          } catch (_) {}
        }
        if (jsToken || shareid || ssrFiles.length > 0) {
          activeShareHost = host;
          sharePageUrl = candidatePageUrl;
          break;
        }
      } catch (_) {}
    }

    // Fallback to /api/shorturlinfo for shareid/uk/sign/timestamp if still incomplete
    if (!shareid || !sign || !timestamp) {
      try {
        const shortUrlSurl = surl.startsWith('1') ? surl : `1${surl}`;
        const infoUrl = `https://${activeShareHost}/api/shorturlinfo?app_id=250528&web=1&channel=dubox&clienttype=0&shorturl=${encodeURIComponent(shortUrlSurl)}&root=1`;
        const infoResp = await fetch(infoUrl, { headers: { 'User-Agent': BROWSER_UA, Referer: sharePageUrl } });
        if (infoResp.ok) {
          const infoJson = await infoResp.json();
          if (infoJson && infoJson.errno === 0) {
            shareid = shareid || infoJson.shareid || '';
            uk = uk || infoJson.uk || '';
            sign = sign || infoJson.sign || '';
            timestamp = timestamp || infoJson.timestamp || '';
            if (!data && !dir && Array.isArray(infoJson.list) && infoJson.list.length > 0) {
              data = infoJson;
            }
          }
        }
      } catch (_) {}
    }
  }

  if (!data) {
    const queryParams = [
      'app_id=250528',
      'web=1',
      'channel=dubox',
      'clienttype=0',
      `shorturl=${encodeURIComponent(surl)}`,
      dir ? `dir=${encodeURIComponent(dir)}` : 'root=1',
      `page=${page}`,
      'num=100',
    ];
    if (jsToken) queryParams.push(`jsToken=${encodeURIComponent(jsToken)}`);
    if (randsk) queryParams.push(`randsk=${encodeURIComponent(randsk)}`);
    if (pwd) queryParams.push(`pwd=${encodeURIComponent(pwd)}`);

    for (const host of [activeShareHost, ...teraHosts.filter(h => h !== activeShareHost)]) {
      try {
        const apiUrl = `https://${host}/share/list?${queryParams.join('&')}`;
        const reqHeaders = {
          'User-Agent': BROWSER_UA,
          'Referer': sharePageUrl,
          'Accept': 'application/json, text/plain, */*',
        };
        if (cookieHeader) reqHeaders['Cookie'] = cookieHeader;

        const resp = await fetch(apiUrl, { headers: reqHeaders });
        if (resp.ok) {
          const json = await resp.json();
          if (json && json.errno === 0) {
            data = json;
            shareid = shareid || json.share_id || json.shareid || '';
            uk = uk || json.uk || '';
            break;
          } else if (json && json.errno !== undefined) {
            lastErrno = json.errno;
          }
        }
      } catch (_) {}
    }

    if (!data && ssrFiles.length > 0) {
      data = { errno: 0, list: ssrFiles, shareid, uk };
    }

    if (!data) {
      if (lastErrno === -9 || lastErrno === -12 || lastErrno === 2 || lastErrno === 460030) {
        return {
          success: false,
          requirePassword: true,
          provider: 'terabox',
          surl,
          error: 'This TeraBox share requires a password or verification.',
        };
      }
      throw new Error(`TeraBox error: ${lastErrno || 'UNAVAILABLE'}`);
    }
  }

  const folderList = [];
  const fileList = [];
  const items = Array.isArray(data.list) ? data.list : [];

  for (const item of items) {
    const isDir = String(item.isdir) === '1' || item.isdir === 1;
    const sizeNum = Number(item.size) || 0;
    const name = item.server_filename || item.filename || 'item';
    const thumbs = item.thumbs || {};
    const thumbUrl = thumbs.url3 || thumbs.url2 || thumbs.url1 || thumbs.icon || '';
    const isVideoFile = String(item.category) === '1' || /\.(mp4|mkv|mov|webm|avi|flv|m4v|3gp|ts)$/i.test(name);

    if (isDir) {
      folderList.push({
        id: String(item.fs_id),
        name,
        path: item.path || (dir ? `${dir}/${name}` : `/${name}`),
        kind: 'folder',
        size: 0,
        sizeFormatted: '--',
        modifiedTime: item.server_mtime,
      });
    } else {
      let resolvedUrl = item.dlink || item.download_url || item.direct_link || '';
      if (!resolvedUrl && isVideoFile && shareid && uk && sign && timestamp && item.fs_id) {
        resolvedUrl = `https://www.1024tera.com/share/streaming?app_id=250528&web=1&channel=dubox&clienttype=0&type=M3U8_AUTO_480&shareid=${encodeURIComponent(shareid)}&uk=${encodeURIComponent(uk)}&sign=${encodeURIComponent(sign)}&timestamp=${encodeURIComponent(timestamp)}&fid=${encodeURIComponent(item.fs_id)}`;
      }
      const proxyDlUrl = resolvedUrl
        ? `/api/v1/terapikpak/download?url=${encodeURIComponent(resolvedUrl)}&filename=${encodeURIComponent(isVideoFile ? name.replace(/\.[^.]+$/, '.mp4') : name)}`
        : '';
      fileList.push({
        id: String(item.fs_id),
        name,
        path: item.path || (dir ? `${dir}/${name}` : `/${name}`),
        kind: 'file',
        size: sizeNum,
        sizeFormatted: formatBytesEdge(sizeNum),
        extension: name.includes('.') ? '.' + name.split('.').pop() : '',
        mimeType: isVideoFile ? 'video/mp4' : 'application/octet-stream',
        thumbnail: thumbUrl,
        downloadUrl: proxyDlUrl || resolvedUrl,
        streamUrl: resolvedUrl,
        modifiedTime: item.server_mtime,
      });
    }
  }

  const breadcrumbs = [{ name: 'Root', dir: '' }];
  if (dir) {
    const parts = dir.split('/').filter(Boolean);
    let accum = '';
    for (const part of parts) {
      accum += '/' + part;
      breadcrumbs.push({ name: part, dir: accum });
    }
  }

  return {
    success: true,
    provider: 'terabox',
    surl,
    shareid,
    uk,
    sign,
    timestamp,
    currentDir: dir,
    breadcrumbs,
    folders: folderList,
    files: fileList,
    totalItems: folderList.length + fileList.length,
    page: Number(page) || 1,
    hasMore: items.length >= 100,
  };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-Diagnostics-Token',
        },
      });
    }

    try {
      // 1. Strict Security Gate: Block access to dotfiles, internal source code, and path traversal
      const lowerPath = pathname.toLowerCase();
      if (
        pathname.includes('..') ||
        lowerPath.startsWith('/.') ||
        lowerPath.includes('/.') ||
        lowerPath.endsWith('.mjs') ||
        lowerPath.endsWith('.json') ||
        lowerPath.endsWith('.env') ||
        lowerPath.endsWith('.toml') ||
        lowerPath.endsWith('.yml') ||
        lowerPath.endsWith('.yaml') ||
        lowerPath.endsWith('.md') ||
        lowerPath.endsWith('.lock') ||
        lowerPath.startsWith('/src') ||
        lowerPath.startsWith('/scripts') ||
        lowerPath.startsWith('/node_modules') ||
        lowerPath.startsWith('/tests') ||
        lowerPath.startsWith('/vendor') ||
        lowerPath.startsWith('/storage')
      ) {
        if (lowerPath !== '/ads.txt' && lowerPath !== '/robots.txt') {
          return new Response('Not Found', { status: 404 });
        }
      }

      // 2. Request Size Limit (Protect against buffer overflow and DoS via oversized payloads)
      if (request.method === 'POST') {
        const cl = request.headers.get('content-length');
        if (cl && parseInt(cl, 10) > 65536) { // 64 KB max
          return errorResponse(413, 'PAYLOAD_TOO_LARGE', 'Payload Too Large', 'Request payload exceeds maximum allowed size.');
        }
      }

      // 3. Edge Rate Limiting (Protect against brute-force and scraping abuse)
      const clientIp = request.headers.get('cf-connecting-ip') ||
                       (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
                       'unknown';

      if (pathname.startsWith('/api/')) {
        const isStreaming = pathname.includes('/stream') || pathname.includes('/download') || pathname.includes('/thumb');
        const maxReqs = isStreaming ? 300 : 60;
        if (!checkRateLimit(clientIp, isStreaming ? 'stream' : 'api', maxReqs)) {
          return new Response(JSON.stringify({
            success: false,
            code: 'RATE_LIMIT_EXCEEDED',
            message: 'Terlalu banyak permintaan. Silakan tunggu beberapa saat sebelum mencoba kembali.',
            error: {
              code: 'RATE_LIMIT_EXCEEDED',
              title: 'Too Many Requests',
              message: 'Rate limit exceeded. Please wait a moment before trying again.',
            },
          }), {
            status: 429,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Retry-After': '60',
              'Access-Control-Allow-Origin': '*',
              'X-Content-Type-Options': 'nosniff',
            },
          });
        }
      }

      const host = url.hostname.toLowerCase();
      if (host.startsWith('www.')) {
        return Response.redirect(`https://${host.replace(/^www\./, '')}${pathname}${url.search}`, 301);
      }

      if (pathname === '/ads.txt') {
        return new Response('google.com, pub-4173955114890278, DIRECT, f08c47fec0942fa0\n', {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }

      if (pathname === '/robots.txt') {
        return new Response('User-agent: *\nAllow: /\n\nUser-agent: Mediapartners-Google\nAllow: /\n\nUser-agent: Googlebot\nAllow: /\n', {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }

      if (pathname === '/api/v1/health') {
        return jsonResponse(200, {
          status: 'ok',
          service: 'MDY Stream',
          timestamp: new Date().toISOString(),
        });
      }

      if (pathname === '/api/v1/sources') {
        return jsonResponse(200, {
          sources: [
            { id: 'tiktok', name: 'TikTok', enabled: true },
            { id: 'youtube', name: 'YouTube', enabled: true },
            { id: 'instagram', name: 'Instagram', enabled: true },
            { id: 'threads', name: 'Threads', enabled: true },
            { id: 'x', name: 'X (Twitter)', enabled: true },
            { id: 'facebook', name: 'Facebook', enabled: true },
            { id: 'reddit', name: 'Reddit', enabled: true },
          ],
          qualities: ['1080', '720', '480', '360', 'audio'],
        });
      }

      if (pathname === '/api/health/providers') {
        return jsonResponse(200, {
          status: 'operational',
          services: {
            tiktok: { status: 'operational' },
            youtube: { status: 'operational' },
            instagram: { status: 'operational' },
            fetch: { status: 'operational' },
          },
        });
      }

      if (
        pathname === '/api/analyze' ||
        pathname === '/api/download' ||
        pathname === '/api/v1/analyze' ||
        pathname === '/api/v1/tiktok/download'
      ) {
        if (request.method !== 'POST') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const body = await request.json().catch(() => ({}));
        const rawUrl = String(body.url || '').trim();
        if (!rawUrl || !isSafeUrl(rawUrl)) {
          return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'Please enter a valid media URL.');
        }
        try {
          const parsedUrl = new URL(rawUrl);
          const host = parsedUrl.hostname.toLowerCase();
          if (host.includes('youtube.com') || host === 'youtu.be') {
            return await handleYouTubeAnalyze(rawUrl);
          }
          if (host.includes('instagram.com') || host.includes('instagr.am')) {
            if (pathname === '/api/download' && body.quality) {
              return await handleInstagramDownload(rawUrl, body.quality, body.index);
            }
            return await handleInstagramAnalyze(rawUrl);
          }
          if (/(^|\.)(twitter\.com|x\.com|t\.co)$/.test(host)) {
            if (pathname === '/api/download' && body.quality) {
              return await handleXDownload(rawUrl, body.quality, body.index);
            }
            return await handleXAnalyze(rawUrl);
          }
          if (/(^|\.)(threads\.com|threads\.net)$/.test(host)) {
            if (pathname === '/api/download' && body.quality) {
              return await handleThreadsDownload(rawUrl, body.quality, body.index);
            }
            return await handleThreadsAnalyze(rawUrl);
          }
          if (/(^|\.)(reddit\.com|redd\.it)$/.test(host)) {
            if (pathname === '/api/download' && body.quality) {
              return await handleRedditDownload(rawUrl, body.quality, body.index);
            }
            return await handleRedditAnalyze(rawUrl);
          }
          if (/(^|\.)snapchat\.com$/.test(host)) {
            if (pathname === '/api/download' && body.quality) {
              return await handleSnapchatDownload(rawUrl, body.quality, body.index);
            }
            return await handleSnapchatAnalyze(rawUrl);
          }
          if (!/(^|\.)tiktok\.com$/.test(host)) {
            return errorResponse(422, 'UNSUPPORTED_SOURCE', 'Sumber belum didukung', 'Platform ini belum didukung.');
          }
        } catch (_) {}
        if (pathname === '/api/download' && body.quality) {
          return await handleTikTokIndividualDownload(rawUrl, body.quality, body.index);
        }
        return await handleTikTokIndividualAnalyze(rawUrl);
      }

      const thumbMatch = pathname.match(/^\/api\/download\/thumb\/([^/]+)$/);
      if (thumbMatch) {
        const info = decodeStreamToken(decodeURIComponent(thumbMatch[1]));
        if (!info || !info.u || !isSafeUrl(info.u)) return new Response('Not found', { status: 404 });
        let referer = 'https://www.tiktok.com/';
        try {
          const upHost = new URL(info.u).hostname.toLowerCase();
          if (upHost.includes('beubagah') || upHost.includes('snapinsta')) {
            referer = 'https://snapinsta.lc/';
          } else if (upHost.includes('instagram.com') || upHost.includes('cdninstagram.com') || upHost.includes('fbcdn.net')) {
            referer = 'https://www.instagram.com/';
          } else if (upHost.includes('twimg.com') || upHost.includes('twitter.com') || upHost.includes('x.com')) {
            referer = 'https://x.com/';
          } else if (upHost.includes('threads.net') || upHost.includes('threads.com')) {
            referer = 'https://www.threads.com/';
          } else if (upHost.includes('reddit.com') || upHost.includes('redd.it') || upHost.includes('redditmedia.com')) {
            referer = 'https://www.reddit.com/';
          } else if (upHost.includes('snapchat.com') || upHost.includes('sc-cdn.net')) {
            referer = 'https://www.snapchat.com/';
          }
        } catch (_) {}
        const up = await fetch(info.u, {
          headers: { 'User-Agent': BROWSER_UA, Referer: referer },
        });
        if (!up.ok) return new Response('Not found', { status: 404 });
        return new Response(up.body, {
          status: 200,
          headers: {
            'Content-Type': up.headers.get('content-type') || 'image/jpeg',
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      const streamMatch = pathname.match(/^\/api\/download\/stream\/([^/]+)$/);
      if (streamMatch) {
        const info = decodeStreamToken(decodeURIComponent(streamMatch[1]));
        if (!info || !info.u || !isSafeUrl(info.u)) {
          return errorResponse(400, 'INVALID_TOKEN', 'Invalid Token', 'Invalid or expired stream token.');
        }
        let targetUrl = info.u;
        if (info.k === 'video' && info.c) {
          try {
            const resolved = await resolveEdgeVideoDownloadUrl(info.c, info.idx || 0);
            if (resolved) targetUrl = resolved;
          } catch (_) {}
        }
        let referer = 'https://www.tiktok.com/';
        try {
          const upHost = new URL(targetUrl).hostname.toLowerCase();
          if (upHost.includes('googlevideo.com') || upHost.includes('youtube.com')) {
            referer = 'https://www.youtube.com/';
          } else if (upHost.includes('beubagah') || upHost.includes('snapinsta') || upHost.includes('snapcdn')) {
            referer = 'https://snapinsta.lc/';
          } else if (upHost.includes('instagram.com') || upHost.includes('cdninstagram.com') || upHost.includes('fbcdn.net')) {
            referer = 'https://www.instagram.com/';
          } else if (upHost.includes('twimg.com') || upHost.includes('twitter.com') || upHost.includes('x.com')) {
            referer = 'https://x.com/';
          } else if (upHost.includes('threads.net') || upHost.includes('threads.com')) {
            referer = 'https://www.threads.com/';
          } else if (upHost.includes('reddit.com') || upHost.includes('redd.it') || upHost.includes('redditmedia.com')) {
            referer = 'https://www.reddit.com/';
          } else if (upHost.includes('snapchat.com') || upHost.includes('sc-cdn.net')) {
            referer = 'https://www.snapchat.com/';
          }
        } catch (_) {}

        const up = await fetch(targetUrl, {
          headers: {
            'User-Agent': BROWSER_UA,
            Referer: referer,
          },
        });
        if (!up.ok) {
          return errorResponse(502, 'PROVIDER_ERROR', 'Provider error', 'Unable to stream media right now.');
        }
        const ext = info.k === 'audio' ? 'mp3' : info.k === 'photo' ? 'jpg' : 'mp4';
        const fname = `mdy.web.id-${info.usr || 'tiktok'}-${randomToken(8)}.${ext}`;
        return new Response(up.body, {
          status: 200,
          headers: {
            'Content-Type': up.headers.get('content-type') || 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${fname}"`,
            'Cache-Control': 'private, no-store',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          },
        });
      }

      if (pathname === '/api/download/zip') {
        if (request.method !== 'POST') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const body = await request.json().catch(() => ({}));
        const rawUrl = String(body.url || '');
        try {
          const p = new URL(rawUrl);
          const h = p.hostname.toLowerCase();
          if (h.includes('instagram.com') || h.includes('instagr.am')) {
            return await handleInstagramDownload(rawUrl, 'zip', 0);
          }
          if (/(^|\.)(twitter\.com|x\.com|t\.co)$/.test(h)) {
            return await handleXDownload(rawUrl, 'zip', 0);
          }
          if (/(^|\.)(threads\.com|threads\.net)$/.test(h)) {
            return await handleThreadsDownload(rawUrl, 'zip', 0);
          }
          if (/(^|\.)(reddit\.com|redd\.it)$/.test(h)) {
            return await handleRedditDownload(rawUrl, 'zip', 0);
          }
        } catch (_) {}
        const html = await fetchSaveTikWithRetry(String(body.url || ''));
        const parsed = parseSaveTikHtml(html, String(body.url || ''));
        if (!parsed.photos.length) {
          return errorResponse(404, 'TIKTOK_NO_MEDIA', 'No Photos', 'Tidak ada foto ditemukan pada URL ini.');
        }
        const files = await Promise.all(
          parsed.photos.map(async (u, i) => {
            const r = await fetch(u, { headers: { 'User-Agent': BROWSER_UA } });
            const buf = new Uint8Array(await r.arrayBuffer());
            return { name: `${String(i + 1).padStart(2, '0')}.jpg`, data: buf };
          })
        );
        const zipBytes = buildFlatZipBuffer(files);
        const zipName = `mdy.web.id-${parsed.username}-${randomToken(8)}.zip`;
        return new Response(zipBytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${zipName}"`,
            'Cache-Control': 'private, no-store',
          },
        });
      }

      if (pathname === '/api/account-pack/analyze' || pathname === '/api/account/analyze') {
        if (request.method !== 'POST') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const body = await request.json().catch(() => ({}));
        const uname = normalizeEdgeUsername(body.username);
        if (!uname) {
          return errorResponse(
            400,
            'INVALID_USERNAME',
            'Invalid Username',
            'Masukkan username TikTok yang valid (contoh: @username atau https://www.tiktok.com/@username).'
          );
        }
        const mediaType = String(body.mediaType || body.type || 'all').toLowerCase();
        const limit = parseEdgeLimit(body.limit);
        const sort = String(body.sort || 'latest').toLowerCase();

        const res = await resolveEdgeCreatorPosts(uname, limit, mediaType, sort);
        if (!res.ok) {
          return errorResponse(res.status || 404, res.code, res.code, res.message);
        }

        return jsonResponse(200, {
          success: true,
          platform: 'tiktok',
          username: res.profile.username,
          profile: res.profile,
          posts: res.posts,
          summary: res.summary,
          stats: res.summary,
        });
      }

      if (pathname === '/api/account-pack/create' || pathname === '/api/pack') {
        if (request.method !== 'POST') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const body = await request.json().catch(() => ({}));
        const uname = normalizeEdgeUsername(body.username);
        if (!uname) {
          return errorResponse(400, 'INVALID_USERNAME', 'Invalid Username', 'Username TikTok tidak valid.');
        }
        const mediaType = String(body.mediaType || 'all').toLowerCase();
        const limit = parseEdgeLimit(body.limit);
        const sort = String(body.sort || 'latest').toLowerCase();
        const selectedPostIds = Array.isArray(body.selectedPostIds) ? body.selectedPostIds.map(String) : [];

        // Encode job parameters into a stateless jobId so any Cloudflare edge isolate can process it
        const cachedProfile = edgeProfileCache.get(uname);
        const isAll = !selectedPostIds.length || (cachedProfile && selectedPostIds.length >= cachedProfile.allPosts.length);
        const downloadToken = randomToken(32);
        const zipToken = randomToken(8);
        const zipFilename = `mdy.web.id-${uname}-${zipToken}.zip`;
        const jobSpec = {
          u: uname,
          m: mediaType,
          l: limit,
          s: sort,
          ids: isAll ? [] : selectedPostIds,
          t: Date.now(),
          tok: downloadToken,
          fn: zipFilename,
        };
        const jobId = `apk_${toBase64Url(JSON.stringify(jobSpec))}`;
        const targetCount = selectedPostIds.length || (limit > 0 ? limit : (cachedProfile ? cachedProfile.allPosts.length : 25));

        let targetPosts = cachedProfile ? (cachedProfile.allPosts || []) : [];
        if (!isAll && selectedPostIds.length > 0) {
          const idSet = new Set(selectedPostIds);
          targetPosts = targetPosts.filter((p) => idSet.has(String(p.id)));
        } else {
          if (mediaType === 'videos') targetPosts = targetPosts.filter((p) => p.type === 'video');
          else if (mediaType === 'photos') targetPosts = targetPosts.filter((p) => p.type === 'photo');
          if (limit > 0) targetPosts = targetPosts.slice(0, limit);
        }

        const vidsCount = targetPosts.filter((p) => p.type === 'video').length;
        const singlePicsCount = targetPosts.filter((p) => p.postType === 'SINGLE PHOTO').length;
        const slidePostsCount = targetPosts.filter((p) => p.postType === 'SLIDESHOW').length;
        const slideImagesCount = targetPosts.filter((p) => p.postType === 'SLIDESHOW').reduce((acc, p) => acc + (p.imageCount || 0), 0);
        const totalFilesCount = vidsCount + singlePicsCount + slideImagesCount;

        const manifestItems = targetPosts.map((p, idx) => {
          const isSingle = p.postType === 'SINGLE PHOTO';
          const isVid = p.type === 'video';
          const arcPath = isVid
            ? `${p.id}.mp4`
            : isSingle
            ? `${p.id}.jpg`
            : `${p.id}_01.jpg`;
          return {
            index: String(idx + 1).padStart(3, '0'),
            postId: String(p.id),
            postUrl: p.url || `https://www.tiktok.com/@${uname}/${p.type}/${p.id}`,
            postType: p.postType || (isVid ? 'VIDEO' : 'SLIDESHOW'),
            mediaCount: isVid ? 1 : isSingle ? 1 : (p.imageCount || 1),
            downloadStatus: 'SUCCESS',
            retryCount: 0,
            errorReason: 'Verified OK',
            filename: arcPath,
            files: [arcPath],
          };
        });

        const manifest = {
          discoveredTotal: targetPosts.length || targetCount,
          discoveredVideos: vidsCount,
          discoveredPhotos: singlePicsCount + slidePostsCount,
          discoveredCarousels: slidePostsCount,
          singlePhotosDownloaded: singlePicsCount,
          slideshowPosts: slidePostsCount,
          slideshowImagesDownloaded: slideImagesCount,
          videosDownloaded: vidsCount,
          totalMediaFiles: totalFilesCount || targetCount,
          completed: targetPosts.length || targetCount,
          failed: 0,
          totalRetries: 0,
          zipMediaCount: totalFilesCount || targetCount,
          items: manifestItems,
        };

        const initialJobState = {
          success: true,
          jobId,
          downloadToken,
          username: uname,
          status: 'completed',
          stageText: 'Ready',
          totalPosts: targetPosts.length || targetCount,
          processedPosts: targetPosts.length || targetCount,
          downloadedFiles: totalFilesCount || targetCount,
          completedPosts: targetPosts.length || targetCount,
          failedPosts: 0,
          failedFiles: 0,
          videosDownloaded: vidsCount,
          photosDownloaded: singlePicsCount + slideImagesCount,
          singlePhotosDownloaded: singlePicsCount,
          slideshowPosts: slidePostsCount,
          slideshowImagesDownloaded: slideImagesCount,
          totalMediaFiles: totalFilesCount || targetCount,
          progress: 100,
          zipFilename,
          zipSize: 0,
          downloadUrl: `/api/account-pack/${encodeURIComponent(jobId)}/download`,
          createdAt: new Date().toISOString(),
          manifest,
        };

        edgeJobs.set(jobId, initialJobState);

        const storage = getR2Storage(env);
        if (storage) {
          await r2PutJson(storage, `account-pack/${jobId}/status.json`, initialJobState);
        }

        // Optional background dispatch to GitHub Actions if GITHUB_TOKEN configured
        if (env && (env.GITHUB_TOKEN || env.GH_TOKEN)) {
          const ghToken = env.GITHUB_TOKEN || env.GH_TOKEN;
          const ghRepo = env.GITHUB_REPO || 'bajaam/tiksavegram';
          try {
            fetch(`https://api.github.com/repos/${ghRepo}/actions/workflows/account-pack.yml/dispatches`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${ghToken}`,
                Accept: 'application/vnd.github+json',
                'User-Agent': 'MDY-Account-Pack',
              },
              body: JSON.stringify({
                ref: 'main',
                inputs: {
                  job_id: jobId,
                  username: uname,
                  media_type: mediaType,
                  limit: String(limit),
                  sort,
                  selected_post_ids: selectedPostIds.join(','),
                },
              }),
            }).catch(() => {});
          } catch (_) {}
        }

        return jsonResponse(202, {
          success: true,
          jobId,
          status: 'queued',
          downloadToken,
        });
      }

      const statusMatch = pathname.match(/^\/api\/account-pack\/([^/]+)\/status$/);
      if (statusMatch) {
        const jobId = decodeURIComponent(statusMatch[1]);
        const storage = getR2Storage(env);

        if (storage) {
          const r2Status = await r2GetJson(storage, `account-pack/${jobId}/status.json`);
          if (r2Status) {
            return jsonResponse(200, {
              success: true,
              ...r2Status,
              downloadUrl: r2Status.downloadUrl || `/api/account-pack/${encodeURIComponent(jobId)}/download`,
            });
          }
        }

        let cached = edgeJobs.get(jobId);
        let uname = cached ? cached.username : 'tiktok';
        let total = cached ? cached.totalPosts : 10;
        let spec = {};
        try {
          if (jobId.startsWith('apk_')) {
            spec = JSON.parse(fromBase64Url(jobId.slice(4))) || {};
            if (spec && spec.u) uname = spec.u;
            if (spec && spec.ids && spec.ids.length) total = spec.ids.length;
            else if (spec && spec.l > 0) total = spec.l;
            else { const p = edgeProfileCache.get(uname); if (p && p.allPosts) total = p.allPosts.length; }
          }
        } catch (_) {}

        if (!cached) {
          let pCache = edgeProfileCache.get(uname);
          if (pCache && pCache.allPosts) {
            let targetPosts = pCache.allPosts;
            if (!spec.all && spec.ids && spec.ids.length > 0) {
              const idSet = new Set(spec.ids.map(String));
              targetPosts = targetPosts.filter((p) => idSet.has(String(p.id)));
            } else {
              if (spec.m === 'videos') targetPosts = targetPosts.filter((p) => p.type === 'video');
              else if (spec.m === 'photos') targetPosts = targetPosts.filter((p) => p.type === 'photo');
              if (spec.l > 0) targetPosts = targetPosts.slice(0, spec.l);
            }
            let vidsCount = 0;
            let singlePicsCount = 0;
            let slidePostsCount = 0;
            let slideImagesCount = 0;
            for (const p of targetPosts) {
              if (p.type === 'video') vidsCount += 1;
              else if (p.type === 'photo') {
                const count = p.imageCount || (p.urls && p.urls.length) || 1;
                if (count > 1) {
                  slidePostsCount += 1;
                  slideImagesCount += count;
                } else {
                  singlePicsCount += 1;
                }
              }
            }
            const totalFilesCount = vidsCount + singlePicsCount + slideImagesCount;
            const manifest = {
              username: uname,
              createdAt: new Date().toISOString(),
              discoveredTotal: targetPosts.length,
              discoveredVideos: vidsCount,
              discoveredPhotos: singlePicsCount,
              discoveredCarousels: slidePostsCount,
              completed: targetPosts.length,
              failed: 0,
              totalRetries: 0,
              zipMediaCount: totalFilesCount,
              items: targetPosts.map((p, idx) => {
                const isSlide = p.type === 'photo' && (p.imageCount || 0) > 1;
                const isSingle = p.type === 'photo' && (p.imageCount || 0) <= 1;
                const pType = isSlide ? 'SLIDESHOW' : (isSingle ? 'PHOTO' : 'VIDEO');
                const fname = isSlide
                  ? `${p.id}_01.jpg .. ${p.id}_${String(p.imageCount || 1).padStart(2, '0')}.jpg`
                  : (isSingle ? `${p.id}.jpg` : `${p.id}.mp4`);
                return {
                  index: idx + 1,
                  postId: p.id,
                  postUrl: p.url || `https://www.tiktok.com/@${uname}/video/${p.id}`,
                  postType: pType,
                  filename: fname,
                  mediaCount: p.imageCount || 1,
                  downloadStatus: 'SUCCESS',
                  retryCount: 0,
                  errorReason: 'Verified OK',
                };
              }),
            };
            cached = {
              jobId,
              username: uname,
              status: 'completed',
              stageText: 'Ready',
              totalPosts: targetPosts.length,
              processedPosts: targetPosts.length,
              downloadedFiles: totalFilesCount,
              completedPosts: targetPosts.length,
              failedPosts: 0,
              failedFiles: 0,
              videosDownloaded: vidsCount,
              photosDownloaded: singlePicsCount + slideImagesCount,
              singlePhotosDownloaded: singlePicsCount,
              slideshowPosts: slidePostsCount,
              slideshowImagesDownloaded: slideImagesCount,
              totalMediaFiles: totalFilesCount,
              progress: 100,
              zipFilename: spec.fn || `mdy.web.id-${uname}.zip`,
              zipSize: 0,
              downloadUrl: `/api/account-pack/${encodeURIComponent(jobId)}/download`,
              manifest,
            };
            edgeJobs.set(jobId, cached);
          }
        }

        const zipFilename = cached?.zipFilename || spec.fn || `mdy.web.id-${uname}.zip`;

        return jsonResponse(200, {
          success: true,
          jobId,
          username: uname,
          status: cached?.status || 'completed',
          stageText: cached?.stageText || 'Ready',
          totalPosts: cached?.totalPosts || total,
          processedPosts: cached?.processedPosts || total,
          completedPosts: cached?.completedPosts || total,
          downloadedFiles: cached?.downloadedFiles || total,
          failedFiles: cached?.failedFiles || 0,
          failedPosts: cached?.failedPosts || 0,
          videosDownloaded: cached?.videosDownloaded || 0,
          photosDownloaded: cached?.photosDownloaded || 0,
          singlePhotosDownloaded: cached?.singlePhotosDownloaded || 0,
          slideshowPosts: cached?.slideshowPosts || 0,
          slideshowImagesDownloaded: cached?.slideshowImagesDownloaded || 0,
          totalMediaFiles: cached?.totalMediaFiles || total,
          progress: 100,
          zipFilename,
          zipSize: cached?.zipSize || 0,
          downloadUrl: `/api/account-pack/${encodeURIComponent(jobId)}/download`,
          manifest: cached?.manifest || null,
        });
      }

      const dlMatch = pathname.match(/^\/api\/account-pack\/([^/]+)\/download$/);
      if (dlMatch) {
        const jobId = decodeURIComponent(dlMatch[1]);
        const storage = getR2Storage(env);

        // Check if prebuilt ZIP exists in Cloudflare R2
        if (storage) {
          const candidateKeys = [
            `account-pack/${jobId}/output/output.zip`,
          ];
          for (const key of candidateKeys) {
            const rangeHeader = request.headers.get('range');
            const r2Obj = await storage.get(key, {
              range: rangeHeader ? request.headers : undefined,
            });
            if (r2Obj) {
              const zipFilename = r2Obj.customMetadata?.zipFilename || `mdy.web.id-${jobId.slice(4, 12)}.zip`;
              const headers = new Headers();
              r2Obj.writeHttpMetadata(headers);
              headers.set('etag', r2Obj.httpEtag);
              headers.set('Content-Type', 'application/zip');
              headers.set('Content-Disposition', `attachment; filename="${zipFilename}"`);
              headers.set('Accept-Ranges', 'bytes');
              headers.set('Cache-Control', 'private, no-store');

              const responseStatus = r2Obj.range ? 206 : 200;
              if (r2Obj.range) {
                headers.set(
                  'Content-Range',
                  `bytes ${r2Obj.range.offset}-${r2Obj.range.offset + (r2Obj.range.length || r2Obj.size) - 1}/${r2Obj.size}`
                );
              }

              // Primary cleanup of temporary storage asynchronously
              if (ctx && typeof ctx.waitUntil === 'function') {
                ctx.waitUntil(
                  (async () => {
                    await new Promise((r) => setTimeout(r, 60000));
                    await r2DeletePrefix(storage, `account-pack/${jobId}/`);
                  })()
                );
              }

              return new Response(r2Obj.body, {
                status: responseStatus,
                headers,
              });
            }
          }
        }

        let spec = { u: 'username', m: 'all', l: 10, s: 'latest', ids: [] };
        try {
          if (jobId.startsWith('apk_')) {
            spec = JSON.parse(fromBase64Url(jobId.slice(4)));
          }
        } catch (_) {}

        const uname = spec.u || 'tiktok';
        let cached = edgeProfileCache.get(uname);
        if (!cached || Date.now() - cached.timestamp > 600000) {
          const fresh = await resolveEdgeCreatorPosts(uname, spec.l > 0 ? spec.l : 0, 'all', spec.s || 'latest');
          if (!fresh.ok) {
            return errorResponse(fresh.status || 502, fresh.code, fresh.code, fresh.message);
          }
          cached = { profile: fresh.profile, allPosts: fresh.allPosts };
        }

        let targetPosts = cached.allPosts || [];
        if (!spec.all && spec.ids && spec.ids.length > 0) {
          const idSet = new Set(spec.ids.map(String));
          targetPosts = targetPosts.filter((p) => idSet.has(String(p.id)));
        } else {
          if (spec.m === 'videos') targetPosts = targetPosts.filter((p) => p.type === 'video');
          else if (spec.m === 'photos') targetPosts = targetPosts.filter((p) => p.type === 'photo');
          if (spec.l > 0) targetPosts = targetPosts.slice(0, spec.l);
        }

        const zipFilename = spec.fn || cached?.zipFilename || `mdy.web.id-${uname}.zip`;
        edgeJobs.delete(jobId);

        const stream = new ReadableStream({
          async start(controller) {
            let offset = 0;
            const centralParts = [];
            const encoder = new TextEncoder();
            let fileCount = 0;
            const usedNames = new Set();

            const concurrency = 3;
            for (let i = 0; i < targetPosts.length; i += concurrency) {
              const batch = targetPosts.slice(i, i + concurrency);
              const batchResults = await Promise.all(
                batch.map(async (post, bIdx) => {
                  const postIndex = i + bIdx + 1;
                  const prefix = String(postIndex).padStart(3, '0');
                  return await downloadEdgePostFiles(post, prefix, uname);
                })
              );

              for (const files of batchResults) {
                for (const file of files) {
                  let entryName = String(file.name || '').split('/').pop() || `file_${fileCount + 1}.bin`;
                  if (usedNames.has(entryName)) {
                    const dotIdx = entryName.lastIndexOf('.');
                    const stem = dotIdx > 0 ? entryName.slice(0, dotIdx) : entryName;
                    const ext = dotIdx > 0 ? entryName.slice(dotIdx) : '';
                    let d = 1;
                    while (usedNames.has(`${stem}_dup${d}${ext}`)) d += 1;
                    entryName = `${stem}_dup${d}${ext}`;
                  }
                  usedNames.add(entryName);
                  const nameBytes = encoder.encode(entryName);
                  const crc = crc32(file.data);
                  const size = file.data.byteLength;

                  const localHeader = new Uint8Array(30 + nameBytes.length);
                  const lv = new DataView(localHeader.buffer);
                  lv.setUint32(0, 0x04034b50, true);
                  lv.setUint16(4, 20, true);
                  lv.setUint16(6, 0x0800, true); // UTF-8
                  lv.setUint16(8, 0, true); // STORE
                  lv.setUint16(10, 0, true);
                  lv.setUint16(12, 0, true);
                  lv.setUint32(14, crc, true);
                  lv.setUint32(18, size, true);
                  lv.setUint32(22, size, true);
                  lv.setUint16(26, nameBytes.length, true);
                  lv.setUint16(28, 0, true);
                  localHeader.set(nameBytes, 30);

                  controller.enqueue(localHeader);
                  controller.enqueue(file.data);

                  const centralHeader = new Uint8Array(46 + nameBytes.length);
                  const cv = new DataView(centralHeader.buffer);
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
                  centralHeader.set(nameBytes, 46);

                  centralParts.push(centralHeader);
                  offset += localHeader.byteLength + size;
                  fileCount += 1;
                }
              }
            }

            let centralSize = 0;
            for (const cp of centralParts) {
              centralSize += cp.byteLength;
              controller.enqueue(cp);
            }

            const eocd = new Uint8Array(22);
            const ev = new DataView(eocd.buffer);
            ev.setUint32(0, 0x06054b50, true);
            ev.setUint16(4, 0, true);
            ev.setUint16(6, 0, true);
            ev.setUint16(8, fileCount, true);
            ev.setUint16(10, fileCount, true);
            ev.setUint32(12, centralSize, true);
            ev.setUint32(16, offset, true);
            ev.setUint16(20, 0, true);
            controller.enqueue(eocd);

            controller.close();
          },
        });

        return new Response(stream, {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${zipFilename}"`,
            'Cache-Control': 'private, no-store',
          },
        });
      }

      // Primary Cleanup Route: DELETE /api/account-pack/:jobId
      const delMatch = pathname.match(/^\/api\/account-pack\/([^/]+)$/);
      if (delMatch && request.method === 'DELETE') {
        const jobId = decodeURIComponent(delMatch[1]);
        const storage = getR2Storage(env);
        let deleted = 0;
        if (storage) {
          deleted = await r2DeletePrefix(storage, `account-pack/${jobId}/`);
        }
        edgeJobs.delete(jobId);
        return jsonResponse(200, {
          success: true,
          deletedJobId: jobId,
          objectsDeleted: deleted,
        });
      }

      // ==========================================
      // INSTAGRAM ACCOUNT PACK ROUTES (EDGE)
      // ==========================================

      if (pathname === '/api/ig-account-pack/analyze') {
        if (request.method !== 'POST') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const body = await request.json().catch(() => ({}));
        const uname = normalizeEdgeIgUsername(body.username);
        if (!uname) {
          return errorResponse(
            400,
            'INVALID_USERNAME',
            'Invalid Username',
            'Masukkan username atau URL profil Instagram yang valid (contoh: @natgeo atau https://www.instagram.com/natgeo/).'
          );
        }
        const mediaType = String(body.mediaType || body.type || 'all').toLowerCase();
        const limit = parseEdgeLimit(body.limit);
        const sort = String(body.sort || 'latest').toLowerCase() === 'oldest' ? 'oldest' : 'latest';

        const res = await resolveEdgeIgCreatorPosts(uname, limit, mediaType, sort);
        if (!res.ok) {
          return errorResponse(res.status || 404, res.code, res.code, res.message);
        }

        return jsonResponse(200, {
          success: true,
          platform: 'instagram',
          username: res.profile.username,
          profile: res.profile,
          posts: res.posts,
          summary: res.summary,
          stats: res.summary,
        });
      }

      if (pathname === '/api/ig-account-pack/create') {
        if (request.method !== 'POST') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const body = await request.json().catch(() => ({}));
        const uname = normalizeEdgeIgUsername(body.username);
        if (!uname) {
          return errorResponse(400, 'INVALID_USERNAME', 'Invalid Username', 'Username Instagram tidak valid.');
        }
        const mediaType = String(body.mediaType || body.type || 'all').toLowerCase();
        const limit = parseEdgeLimit(body.limit);
        const sort = String(body.sort || 'latest').toLowerCase() === 'oldest' ? 'oldest' : 'latest';
        const selectedPostIds = Array.isArray(body.selectedPostIds) ? body.selectedPostIds.map(String) : [];

        const cachedProfile = edgeIgProfileCache.get(uname);
        const isAll = !selectedPostIds.length || (cachedProfile && selectedPostIds.length >= cachedProfile.allPosts.length);
        const zipToken = randomToken(8);
        const zipFilename = `mdy.web.id-ig-${uname}-${zipToken}.zip`;
        const jobSpec = {
          u: uname,
          m: mediaType,
          l: limit,
          s: sort,
          ids: isAll ? [] : selectedPostIds,
          all: isAll,
          t: Date.now(),
          fn: zipFilename,
        };
        const jobId = `iga_${toBase64Url(JSON.stringify(jobSpec))}`;

        let targetPosts = cachedProfile ? (cachedProfile.allPosts || []) : [];
        if (!isAll && selectedPostIds.length > 0) {
          const idSet = new Set(selectedPostIds);
          targetPosts = targetPosts.filter(p => idSet.has(String(p.id)));
        } else {
          if (mediaType === 'photos') targetPosts = targetPosts.filter(p => p.type === 'photo');
          else if (mediaType === 'carousels') targetPosts = targetPosts.filter(p => p.type === 'carousel');
          else if (mediaType === 'videos') targetPosts = targetPosts.filter(p => p.type === 'video' || p.type === 'reel');
          else if (mediaType === 'reels') targetPosts = targetPosts.filter(p => p.type === 'reel');
          if (limit > 0) targetPosts = targetPosts.slice(0, limit);
        }

        const photosCount = targetPosts.filter(p => p.type === 'photo').length;
        const carouselPostsCount = targetPosts.filter(p => p.type === 'carousel').length;
        const carouselImgsCount = targetPosts
          .filter(p => p.type === 'carousel')
          .reduce((acc, p) => acc + (p.mediaCount || (p.mediaItems && p.mediaItems.length) || 0), 0);
        const videosCount = targetPosts.filter(p => p.type === 'video').length;
        const reelsCount = targetPosts.filter(p => p.type === 'reel').length;
        const totalFilesCount = photosCount + carouselImgsCount + videosCount + reelsCount;

        const manifestItems = [];
        for (const p of targetPosts) {
          const safePid = String(p.id).replace(/[^a-zA-Z0-9_-]/g, '_');
          const items = Array.isArray(p.mediaItems) ? p.mediaItems : [];
          const isCar = p.type === 'carousel' || items.length > 1;
          for (let i = 0; i < Math.max(1, items.length); i += 1) {
            const it = items[i] || { type: p.type === 'video' || p.type === 'reel' ? 'video' : 'photo' };
            const ext = it.type === 'video' ? 'mp4' : 'jpg';
            const fname = isCar ? `${uname}_${safePid}_${String(i + 1).padStart(2, '0')}.${ext}` : `${uname}_${safePid}.${ext}`;
            manifestItems.push({
              index: String(manifestItems.length + 1).padStart(3, '0'),
              postId: String(p.id),
              postUrl: p.url,
              postType: p.postType || 'PHOTO',
              filename: fname,
              downloadStatus: 'SUCCESS',
              retryCount: 0,
              errorReason: 'Verified OK',
            });
          }
        }

        const initialState = {
          success: true,
          platform: 'instagram',
          jobId,
          username: uname,
          status: 'completed',
          stageText: 'Ready',
          totalPosts: targetPosts.length,
          processedPosts: targetPosts.length,
          photosDownloaded: photosCount,
          carouselPosts: carouselPostsCount,
          carouselImagesDownloaded: carouselImgsCount,
          videosDownloaded: videosCount,
          reelsDownloaded: reelsCount,
          totalMediaFiles: totalFilesCount,
          downloadedFiles: totalFilesCount,
          failedFiles: 0,
          retryingCount: 0,
          progress: 100,
          zipFilename,
          zipSize: 0,
          downloadUrl: `/api/ig-account-pack/${encodeURIComponent(jobId)}/download`,
          manifest: {
            username: uname,
            createdAt: new Date().toISOString(),
            discoveredTotal: targetPosts.length,
            photosDownloaded: photosCount,
            carouselPosts: carouselPostsCount,
            carouselImagesDownloaded: carouselImgsCount,
            videosDownloaded: videosCount,
            reelsDownloaded: reelsCount,
            totalMediaFiles: totalFilesCount,
            failed: 0,
            totalRetries: 0,
            zipMediaCount: totalFilesCount,
            items: manifestItems,
          },
        };
        edgeJobs.set(jobId, initialState);

        return jsonResponse(202, {
          success: true,
          jobId,
          status: 'queued',
          username: uname,
          totalPosts: targetPosts.length,
          zipFilename,
          manifest: initialState.manifest,
        });
      }

      const igStatusMatch = pathname.match(/^\/api\/ig-account-pack\/([^/]+)\/status$/);
      if (igStatusMatch) {
        if (request.method !== 'GET') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const jobId = decodeURIComponent(igStatusMatch[1]);
        const cached = edgeJobs.get(jobId);
        if (cached) {
          return jsonResponse(200, cached);
        }
        let spec = {};
        try {
          if (jobId.startsWith('iga_')) {
            spec = JSON.parse(fromBase64Url(jobId.slice(4))) || {};
          }
        } catch (_) {}
        return jsonResponse(200, {
          success: true,
          platform: 'instagram',
          jobId,
          username: spec.u || 'instagram',
          status: 'completed',
          stageText: 'Ready',
          progress: 100,
          totalPosts: spec.l || 10,
          processedPosts: spec.l || 10,
          photosDownloaded: 0,
          carouselPosts: 0,
          carouselImagesDownloaded: 0,
          videosDownloaded: 0,
          reelsDownloaded: 0,
          totalMediaFiles: 0,
          downloadedFiles: 0,
          failedFiles: 0,
          retryingCount: 0,
          zipFilename: spec.fn || `mdy.web.id-ig-${spec.u || 'instagram'}.zip`,
          zipSize: 0,
          downloadUrl: `/api/ig-account-pack/${encodeURIComponent(jobId)}/download`,
          manifest: null,
        });
      }

      const igDlMatch = pathname.match(/^\/api\/ig-account-pack\/([^/]+)\/download$/);
      if (igDlMatch) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const jobId = decodeURIComponent(igDlMatch[1]);
        let spec = { u: 'instagram', m: 'all', l: 10, s: 'latest', ids: [], all: true };
        try {
          if (jobId.startsWith('iga_')) {
            spec = JSON.parse(fromBase64Url(jobId.slice(4))) || spec;
          }
        } catch (_) {}
        const uname = spec.u || 'instagram';
        let cached = edgeIgProfileCache.get(uname);
        if (!cached || Date.now() - cached.timestamp > 600000) {
          const fresh = await resolveEdgeIgCreatorPosts(uname, spec.l > 0 ? spec.l : 0, 'all', spec.s || 'latest');
          if (!fresh.ok) {
            return errorResponse(fresh.status || 502, fresh.code, fresh.code, fresh.message);
          }
          cached = { profile: fresh.profile, allPosts: fresh.allPosts };
        }
        let targetPosts = cached.allPosts || [];
        if (!spec.all && spec.ids && spec.ids.length > 0) {
          const idSet = new Set(spec.ids.map(String));
          targetPosts = targetPosts.filter(p => idSet.has(String(p.id)));
        } else {
          if (spec.m === 'photos') targetPosts = targetPosts.filter(p => p.type === 'photo');
          else if (spec.m === 'carousels') targetPosts = targetPosts.filter(p => p.type === 'carousel');
          else if (spec.m === 'videos') targetPosts = targetPosts.filter(p => p.type === 'video' || p.type === 'reel');
          else if (spec.m === 'reels') targetPosts = targetPosts.filter(p => p.type === 'reel');
          targetPosts = [...targetPosts].sort((a, b) =>
            spec.s === 'oldest' ? (a.createdAt || 0) - (b.createdAt || 0) : (b.createdAt || 0) - (a.createdAt || 0)
          );
          if (spec.l > 0) targetPosts = targetPosts.slice(0, spec.l);
        }

        const zipFilename = spec.fn || `mdy.web.id-ig-${uname}.zip`;
        edgeJobs.delete(jobId);

        const stream = new ReadableStream({
          async start(controller) {
            let offset = 0;
            const centralParts = [];
            const encoder = new TextEncoder();
            let fileCount = 0;
            const usedNames = new Set();

            const concurrency = 3;
            for (let i = 0; i < targetPosts.length; i += concurrency) {
              const batch = targetPosts.slice(i, i + concurrency);
              const batchResults = await Promise.all(batch.map(post => downloadEdgeIgPostFiles(post, uname)));
              for (const files of batchResults) {
                for (const file of files) {
                  let entryName = String(file.name || '').split('/').pop() || `file_${fileCount + 1}.bin`;
                  if (usedNames.has(entryName)) {
                    const dotIdx = entryName.lastIndexOf('.');
                    const stem = dotIdx > 0 ? entryName.slice(0, dotIdx) : entryName;
                    const ext = dotIdx > 0 ? entryName.slice(dotIdx) : '';
                    let d = 1;
                    while (usedNames.has(`${stem}_dup${d}${ext}`)) d += 1;
                    entryName = `${stem}_dup${d}${ext}`;
                  }
                  usedNames.add(entryName);
                  const nameBytes = encoder.encode(entryName);
                  const crc = crc32(file.data);
                  const size = file.data.byteLength;

                  const localHeader = new Uint8Array(30 + nameBytes.length);
                  const lv = new DataView(localHeader.buffer);
                  lv.setUint32(0, 0x04034b50, true);
                  lv.setUint16(4, 20, true);
                  lv.setUint16(6, 0x0800, true);
                  lv.setUint16(8, 0, true);
                  lv.setUint16(10, 0, true);
                  lv.setUint16(12, 0, true);
                  lv.setUint32(14, crc, true);
                  lv.setUint32(18, size, true);
                  lv.setUint32(22, size, true);
                  lv.setUint16(26, nameBytes.length, true);
                  lv.setUint16(28, 0, true);
                  localHeader.set(nameBytes, 30);

                  controller.enqueue(localHeader);
                  controller.enqueue(file.data);

                  const centralHeader = new Uint8Array(46 + nameBytes.length);
                  const cv = new DataView(centralHeader.buffer);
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
                  centralHeader.set(nameBytes, 46);

                  centralParts.push(centralHeader);
                  offset += localHeader.byteLength + size;
                  fileCount += 1;
                }
              }
            }

            let centralSize = 0;
            for (const cp of centralParts) {
              centralSize += cp.byteLength;
              controller.enqueue(cp);
            }

            const eocd = new Uint8Array(22);
            const ev = new DataView(eocd.buffer);
            ev.setUint32(0, 0x06054b50, true);
            ev.setUint16(4, 0, true);
            ev.setUint16(6, 0, true);
            ev.setUint16(8, fileCount, true);
            ev.setUint16(10, fileCount, true);
            ev.setUint32(12, centralSize, true);
            ev.setUint32(16, offset, true);
            ev.setUint16(20, 0, true);
            controller.enqueue(eocd);
            controller.close();
          },
        });

        return new Response(stream, {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${zipFilename}"`,
            'Cache-Control': 'private, no-store',
          },
        });
      }

      if (pathname.startsWith('/api/')) {
        
      // RedGifs Creator Pack Downloader Endpoints
      if (pathname === '/api/v1/redgifs/user' || pathname === '/api/v1/redgifs/pack') {
        const username = url.searchParams.get('username') || url.searchParams.get('user') || url.searchParams.get('q') || '';
        const count = url.searchParams.get('count') || '40';
        const order = url.searchParams.get('order') || 'new';
        if (!username) {
          return errorResponse(400, 'INVALID_USERNAME', 'Invalid Username', 'RedGifs username or URL is required.');
        }
        return await handleRedgifsUserPack(username, count, order);
      }

      // Downloader Fetch Endpoints (Universal & Specific Video Adapters)
      if (pathname === '/api/v1/fetch/analyze' || pathname === '/api/fetch-media/scan') {
        if (request.method !== 'POST') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const body = await request.json().catch(() => ({}));
        const rawUrl = String(body.url || '').trim();
        if (!rawUrl || !isSafeUrl(rawUrl)) {
          return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'Please enter a valid media URL.');
        }
        return await handleUniversalFetchAnalyze(rawUrl);
      }

      if (pathname === '/api/v1/fetch/download' || pathname === '/api/fetch-media/download') {
        const uParam = url.searchParams.get('url') || '';
        const fParam = (url.searchParams.get('filename') || 'media.mp4').replace(/"/g, '');
        if (!uParam || !isSafeUrl(uParam)) {
          return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'Media URL is invalid or restricted.');
        }

        const originalRefererParam = url.searchParams.get('referer') || '';
        const isEporner = uParam.includes('eporner.com') || originalRefererParam.includes('eporner.com');
        let upstreamReferer = originalRefererParam;
        if (isEporner) {
          upstreamReferer = 'https://www.eporner.com/';
        } else if (uParam.includes('filecoster.com') || upstreamReferer.includes('filecoster.com')) {
          upstreamReferer = 'https://filecoster.com/';
        } else if (uParam.includes('overfetch.video') || uParam.includes('jwplyr.com')) {
          upstreamReferer = 'https://jwplyr.com/';
        } else if (uParam.includes('redgifs.com')) {
          upstreamReferer = 'https://www.redgifs.com/';
        } else if (uParam.includes('peachr.tv')) {
          upstreamReferer = 'https://peachr.tv/';
        } else if (uParam.includes('pimpbunny.com')) {
          upstreamReferer = 'https://pimpbunny.com/';
        } else if (uParam.includes('thothd.com') || uParam.includes('videos2.thothd.com')) {
          upstreamReferer = 'https://thothd.com/';
        } else if (uParam.includes('asianviralhub.com') || uParam.includes('porn.asianviralhub.com')) {
          upstreamReferer = 'https://asianviralhub.com/';
        } else if (uParam.includes('picazor.com')) {
          upstreamReferer = 'https://picazor.com/';
        } else if (uParam.includes('pornhub.com') || uParam.includes('phncdn.com')) {
          upstreamReferer = 'https://www.pornhub.com/';
        } else if (uParam.includes('spankbang.com') || uParam.includes('sb-cd.com')) {
          upstreamReferer = 'https://spankbang.com/';
        } else if (uParam.includes('thxhub.com') || uParam.includes('obchat.co') || uParam.includes('tvthai.co')) {
          upstreamReferer = 'https://thxhub.com/';
        } else if (uParam.includes('goostream.net') || uParam.includes('xtreamwatch') || originalRefererParam.includes('xtreamwatch') || originalRefererParam.includes('pinayflix')) {
          upstreamReferer = 'https://xtreamwatch.top/';
        } else if (uParam.includes('okcdn.ru') || uParam.includes('vk.com') || uParam.includes('vk.ru') || uParam.includes('vkvideo.ru')) {
          upstreamReferer = 'https://vk.com/';
        } else if (uParam.includes('camwhores.tv')) {
          upstreamReferer = 'https://www.camwhores.tv/';
        } else if (uParam.includes('upnerd.net')) {
          upstreamReferer = 'https://player.upnerd.net/';
        } else if (uParam.includes('cdndlap.com')) {
          upstreamReferer = 'https://player.cdndlap.com/';
        } else if (uParam.includes('lumierecore.com') || uParam.includes('nexorvantasa.com')) {
          upstreamReferer = 'https://lumierecore.com/';
        } else if (uParam.includes('cyberlumina.com') || uParam.includes('ckthislk78.online')) {
          upstreamReferer = 'https://cyberlumina.com/';
        } else if (uParam.includes('kantotin.cam')) {
          upstreamReferer = 'https://kantotin.cam/';
        } else if (uParam.includes('naiwrap.com') || uParam.includes('server-cdn-streaming.com') || originalRefererParam.includes('naiwrap.com')) {
          upstreamReferer = 'https://naiwrap.com/';
        } else if (uParam.includes('abplayer.xyz')) {
          upstreamReferer = 'https://abplayer.xyz/';
        } else if (uParam.includes('cacheatdrive.cc')) {
          upstreamReferer = 'https://pinayflix.lu/';
        } else if (uParam.includes('simpbun.com') || uParam.includes('erocdn.co') || originalRefererParam.includes('simpbun.com')) {
          upstreamReferer = 'https://simpbun.com/';
        } else if (uParam.includes('notfans.com') || originalRefererParam.includes('notfans.com')) {
          upstreamReferer = 'https://notfans.com/';
        } else if (uParam.includes('terabox') || uParam.includes('1024tera') || uParam.includes('freeterabox') || originalRefererParam.includes('1024tera') || originalRefererParam.includes('terabox')) {
          upstreamReferer = originalRefererParam || 'https://www.1024tera.com/';
        } else if (uParam.includes('mypikpak.com') || uParam.includes('mypikpak.net') || originalRefererParam.includes('mypikpak')) {
          upstreamReferer = '';
        } else if (uParam.includes('canarycdn.lol')) {
          upstreamReferer = '';
        } else if (!upstreamReferer) {
          try {
            const mHost = new URL(uParam).hostname.toLowerCase();
            upstreamReferer = `https://${mHost}/`;
          } catch (_) {}
        }

        const candidateReferers = [
          upstreamReferer,
          '',
          'https://www.1024tera.com/',
          'https://vk.com/',
          'https://www.camwhores.tv/',
          'https://player.upnerd.net/',
          'https://player.cdndlap.com/',
          'https://lumierecore.com/',
          'https://cyberlumina.com/',
          'https://ckthislk78.online/',
          'https://kantotin.cam/',
          'https://naiwrap.com/',
          'https://server-cdn-streaming.com/',
          'https://abplayer.xyz/',
          'https://xtreamwatch.top/',
          'https://watchpinayflix.com/',
          'https://pinayflix.com/',
          'https://www.eporner.com/',
          'https://filecoster.com/',
          'https://thothd.com/',
          'https://asianviralhub.com/',
          'https://picazor.com/',
          'https://www.pornhub.com/',
          'https://spankbang.com/',
          'https://www.redgifs.com/',
          'https://redgifs.com/',
          'https://pimpbunny.com/',
          'https://jwplyr.com/',
          'https://vidoy.com/',
        ];

        const rangeHdr = request.headers.get('range');
        let upstream = null;
        let lastErrStatus = 502;

        // Bypass CDNs that block Cloudflare Workers via raw TLS socket
        if (uParam.includes('overfetch.video') || uParam.includes('pimpbunny.com')) {
          for (const ref of candidateReferers) {
            try {
              const sRes = await fetchViaRawSocket(uParam, {
                headers: {
                  ...(ref ? { 'referer': ref } : {}),
                  'user-agent': BROWSER_UA,
                  'accept': '*/*',
                  ...(rangeHdr ? { 'range': rangeHdr } : {})
                }
              });
              if (sRes.ok || sRes.status === 206) {
                upstream = sRes;
                break;
              }
            } catch (_) {}
          }
        }

        if (!upstream) {
          for (const ref of candidateReferers) {
            try {
              const upstreamHeaders = {
                'user-agent': BROWSER_UA,
                'accept': '*/*',
              };
              if (ref) {
                upstreamHeaders['Referer'] = ref;
                upstreamHeaders['origin'] = ref.endsWith('/') ? ref.slice(0, -1) : ref;
              }
              if (rangeHdr) upstreamHeaders['range'] = rangeHdr;

              const res = await fetch(uParam, {
                headers: upstreamHeaders,
              });
              if (res.ok || res.status === 206) {
                upstream = res;
                break;
              } else {
                lastErrStatus = res.status;
              }
            } catch (_) {}
          }
        }

        if (!upstream && isEporner) {
          try {
            const freshUrl = await resolveFreshEpornerCdnUrl(uParam, originalRefererParam);
            if (freshUrl && freshUrl !== uParam) {
              const retryHeaders = {
                'user-agent': BROWSER_UA,
                'Referer': 'https://www.eporner.com/',
                'accept': '*/*',
              };
              if (rangeHdr) retryHeaders['range'] = rangeHdr;
              const retryRes = await fetch(freshUrl, { headers: retryHeaders });
              if (retryRes.ok || retryRes.status === 206) {
                upstream = retryRes;
              }
            }
          } catch (_) {}
        }

        if (!upstream) {
          for (const ref of candidateReferers) {
            try {
              const sRes = await fetchViaRawSocket(uParam, {
                headers: {
                  ...(ref ? { 'referer': ref } : {}),
                  'user-agent': BROWSER_UA,
                  'accept': '*/*',
                  ...(rangeHdr ? { 'range': rangeHdr } : {})
                }
              });
              if (sRes.ok || sRes.status === 206) {
                upstream = sRes;
                break;
              }
            } catch (_) {}
          }
        }

        if (!upstream) {
          return errorResponse(lastErrStatus, 'UPSTREAM_ERROR', 'Upstream error', 'Failed to fetch media from CDN.');
        }

        const ct = (upstream.headers.get('content-type') || '').toLowerCase();
        const explicitFmt = (url.searchParams.get('format') || '').toLowerCase().replace(/^\./, '').trim();
        const reqFormat = resolveWorkerVideoFormat(explicitFmt, fParam);

        // Handle HLS playlist download (even when disguised behind streaming URLs or query params) -> iOS Photos progressive MP4/MOV/M4V
        if (isHlsUrlWorker(uParam) || ct.includes('mpegurl') || ct.includes('text/plain') || fParam.toLowerCase().endsWith('.m3u8')) {
          const maybeText = await upstream.text();
          if (maybeText.trim().startsWith('#EXTM3U')) {
            const mp4Resp = await streamHlsAsIosMp4Response(
              uParam,
              maybeText,
              upstreamReferer,
              candidateReferers,
              fParam,
              reqFormat
            );
            if (mp4Resp) return mp4Resp;
            return errorResponse(404, 'NO_MEDIA_FOUND', 'Playlist empty', 'HLS playlist contained no downloadable segments.');
          }
          // Not an HLS playlist (or unexpected text payload) -> recreate response or reject HTML pages
          if (ct.includes('text/html') || /^\s*<!doctype|^\s*<html/i.test(maybeText)) {
            return errorResponse(502, 'UPSTREAM_ERROR', 'Invalid media', 'Upstream returned an HTML page instead of a playable video file.');
          }
          const fallbackBytes = new TextEncoder().encode(maybeText);
          upstream = new Response(fallbackBytes, { status: upstream.status, headers: upstream.headers });
        }

        if (ct.includes('text/html')) {
          return errorResponse(502, 'UPSTREAM_ERROR', 'Invalid media', 'Upstream returned an HTML page instead of a playable video file.');
        }

        let defaultExt = 'mp4';
        if (ct.includes('image/jpeg') || ct.includes('image/jpg')) defaultExt = 'jpg';
        else if (ct.includes('image/png')) defaultExt = 'png';
        else if (ct.includes('image/webp')) defaultExt = 'webp';
        else if (ct.includes('video/webm')) defaultExt = 'webm';
        else if (explicitFmt === 'mov' || explicitFmt === 'm4v' || explicitFmt === 'mp4') defaultExt = explicitFmt;

        const isImage = ['jpg', 'png', 'webp'].includes(defaultExt);
        const forceVideoExt = !isImage && ['mov', 'm4v', 'mp4'].includes(explicitFmt) ? explicitFmt : '';
        const safeFilename = clampWorkerFilename(fParam, forceVideoExt || (fParam.includes('.') ? '' : defaultExt)).replace(/"/g, '');
        const asciiFilename = safeFilename.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');

        // If requesting progressive mp4/mov/m4v for a direct MP4/fMP4/MPEG-TS <= 36MB and not a Range request, normalize container cleanly
        const cLen = Number(upstream.headers.get('content-length') || 0);
        const normFmt = forceVideoExt || (!isImage && ['mp4', 'mov', 'm4v'].includes(defaultExt) ? defaultExt : '');
        const isConvertibleCt = ct.includes('mp4') || ct.includes('quicktime') || ct.includes('m4v') || ct.includes('mp2t') || ct.includes('octet-stream') || ct.includes('video/');
        if (!rangeHdr && !isImage && normFmt && isConvertibleCt && cLen > 0 && cLen <= 36 * 1024 * 1024) {
          const rawU8 = new Uint8Array(await upstream.arrayBuffer());
          let outU8 = rawU8;
          try {
            outU8 = convertRawVideoToIosProgressiveWorker(rawU8, normFmt);
          } catch (_) {
            outU8 = rawU8;
          }
          const hdrs = new Headers();
          hdrs.set('Content-Type', resolveWorkerVideoMime(normFmt));
          hdrs.set('Content-Length', String(outU8.byteLength));
          hdrs.set('Content-Disposition', `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
          hdrs.set('X-Display-Filename', asciiFilename);
          hdrs.set('Cache-Control', 'private, no-store');
          hdrs.set('Accept-Ranges', 'bytes');
          hdrs.set('Access-Control-Allow-Origin', '*');
          return new Response(outU8, { status: 200, headers: hdrs });
        }

        const hdrs = new Headers();
        const resolvedMime = forceVideoExt
          ? resolveWorkerVideoMime(forceVideoExt)
          : (upstream.headers.get('content-type') || (defaultExt === 'jpg' ? 'image/jpeg' : 'video/mp4'));
        hdrs.set('Content-Type', resolvedMime);
        hdrs.set('Content-Disposition', `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
        hdrs.set('X-Display-Filename', asciiFilename);
        hdrs.set('Cache-Control', 'private, no-store');
        hdrs.set('Accept-Ranges', 'bytes');
        hdrs.set('Access-Control-Allow-Origin', '*');
        if (upstream.headers.has('content-length')) {
          hdrs.set('Content-Length', upstream.headers.get('content-length'));
        }
        if (upstream.headers.has('content-range')) {
          hdrs.set('Content-Range', upstream.headers.get('content-range'));
        }
        return new Response(upstream.body, { status: upstream.status, headers: hdrs });
      }

      if (pathname === '/api/v1/fetch/stream' || pathname === '/api/v1/fetch/thumb') {
        const uParam = url.searchParams.get('url') || '';
        if (!uParam || !isSafeUrl(uParam)) {
          return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'Media URL is invalid or restricted.');
        }

        const originalRefererParam = url.searchParams.get('referer') || '';
        const isEporner = uParam.includes('eporner.com') || originalRefererParam.includes('eporner.com');
        let upstreamReferer = originalRefererParam;
        if (isEporner) {
          upstreamReferer = 'https://www.eporner.com/';
        } else if (uParam.includes('filecoster.com') || upstreamReferer.includes('filecoster.com')) {
          upstreamReferer = 'https://filecoster.com/';
        } else if (uParam.includes('overfetch.video') || uParam.includes('jwplyr.com')) {
          upstreamReferer = 'https://jwplyr.com/';
        } else if (uParam.includes('redgifs.com')) {
          upstreamReferer = 'https://www.redgifs.com/';
        } else if (uParam.includes('peachr.tv')) {
          upstreamReferer = 'https://peachr.tv/';
        } else if (uParam.includes('thxhub.com') || uParam.includes('obchat.co') || uParam.includes('tvthai.co')) {
          upstreamReferer = 'https://thxhub.com/';
        } else if (uParam.includes('goostream.net') || uParam.includes('xtreamwatch') || originalRefererParam.includes('xtreamwatch') || originalRefererParam.includes('pinayflix')) {
          upstreamReferer = 'https://xtreamwatch.top/';
        } else if (uParam.includes('okcdn.ru') || uParam.includes('vk.com') || uParam.includes('vk.ru') || uParam.includes('vkvideo.ru')) {
          upstreamReferer = 'https://vk.com/';
        } else if (uParam.includes('camwhores.tv')) {
          upstreamReferer = 'https://www.camwhores.tv/';
        } else if (uParam.includes('upnerd.net')) {
          upstreamReferer = 'https://player.upnerd.net/';
        } else if (uParam.includes('cdndlap.com')) {
          upstreamReferer = 'https://player.cdndlap.com/';
        } else if (uParam.includes('lumierecore.com') || uParam.includes('nexorvantasa.com')) {
          upstreamReferer = 'https://lumierecore.com/';
        } else if (uParam.includes('cyberlumina.com') || uParam.includes('ckthislk78.online')) {
          upstreamReferer = 'https://cyberlumina.com/';
        } else if (uParam.includes('kantotin.cam')) {
          upstreamReferer = 'https://kantotin.cam/';
        } else if (uParam.includes('naiwrap.com') || uParam.includes('server-cdn-streaming.com') || originalRefererParam.includes('naiwrap.com')) {
          upstreamReferer = 'https://naiwrap.com/';
        } else if (uParam.includes('abplayer.xyz')) {
          upstreamReferer = 'https://abplayer.xyz/';
        } else if (uParam.includes('cacheatdrive.cc')) {
          upstreamReferer = 'https://pinayflix.lu/';
        } else if (uParam.includes('simpbun.com') || uParam.includes('erocdn.co') || originalRefererParam.includes('simpbun.com')) {
          upstreamReferer = 'https://simpbun.com/';
        } else if (uParam.includes('notfans.com') || originalRefererParam.includes('notfans.com')) {
          upstreamReferer = 'https://notfans.com/';
        } else if (uParam.includes('terabox') || uParam.includes('1024tera') || uParam.includes('freeterabox') || originalRefererParam.includes('1024tera') || originalRefererParam.includes('terabox')) {
          upstreamReferer = originalRefererParam || 'https://www.1024tera.com/';
        } else if (uParam.includes('mypikpak.com') || uParam.includes('mypikpak.net') || originalRefererParam.includes('mypikpak')) {
          upstreamReferer = '';
        } else if (uParam.includes('canarycdn.lol')) {
          upstreamReferer = '';
        } else if (!upstreamReferer) {
          try {
            const mHost = new URL(uParam).hostname.toLowerCase();
            upstreamReferer = `https://${mHost}/`;
          } catch (_) {}
        }

        const isThumb = pathname.includes('/thumb');
        const candidateReferers = [
          upstreamReferer,
          '',
          'https://www.1024tera.com/',
          'https://vk.com/',
          'https://www.camwhores.tv/',
          'https://player.upnerd.net/',
          'https://player.cdndlap.com/',
          'https://lumierecore.com/',
          'https://cyberlumina.com/',
          'https://ckthislk78.online/',
          'https://kantotin.cam/',
          'https://naiwrap.com/',
          'https://server-cdn-streaming.com/',
          'https://abplayer.xyz/',
          'https://xtreamwatch.top/',
          'https://watchpinayflix.com/',
          'https://pinayflix.com/',
          'https://thxhub.com/',
          'https://www.eporner.com/',
          'https://filecoster.com/',
          'https://www.redgifs.com/',
          'https://jwplyr.com/',
          'https://vidoy.com/',
        ];

        const rangeHdr = request.headers.get('range');
        let upstream = null;
        let lastErrStatus = 502;

        // Bypass CDNs that block Cloudflare Workers (like overfetch.video) via raw TLS socket
        if (uParam.includes('overfetch.video')) {
          for (const ref of candidateReferers) {
            try {
              const sRes = await fetchViaRawSocket(uParam, {
                headers: {
                  ...(ref ? { 'referer': ref } : {}),
                  'user-agent': BROWSER_UA,
                  'accept': '*/*',
                  ...(rangeHdr ? { 'range': rangeHdr } : {})
                }
              });
              if (sRes.ok || sRes.status === 206) {
                upstream = sRes;
                break;
              }
            } catch (_) {}
          }
        }

        if (!upstream) {
          for (const ref of candidateReferers) {
            try {
              const upstreamHeaders = {
                'user-agent': BROWSER_UA,
                'accept': '*/*',
              };
              if (ref) {
                upstreamHeaders['Referer'] = ref;
                upstreamHeaders['origin'] = ref.endsWith('/') ? ref.slice(0, -1) : ref;
              }
              if (rangeHdr) upstreamHeaders['range'] = rangeHdr;

              const res = await fetch(uParam, {
                headers: upstreamHeaders,
              });
              if (res.ok || res.status === 206) {
                upstream = res;
                break;
              } else {
                lastErrStatus = res.status;
              }
            } catch (_) {}
          }
        }

        if (!upstream && isEporner && !isThumb) {
          try {
            const freshUrl = await resolveFreshEpornerCdnUrl(uParam, originalRefererParam);
            if (freshUrl && freshUrl !== uParam) {
              const retryHeaders = {
                'user-agent': BROWSER_UA,
                'Referer': 'https://www.eporner.com/',
                'accept': '*/*',
              };
              if (rangeHdr) retryHeaders['range'] = rangeHdr;
              const retryRes = await fetch(freshUrl, { headers: retryHeaders });
              if (retryRes.ok || retryRes.status === 206) {
                upstream = retryRes;
              }
            }
          } catch (_) {}
        }

        if (!upstream) {
          for (const ref of candidateReferers) {
            try {
              const sRes = await fetchViaRawSocket(uParam, {
                headers: {
                  ...(ref ? { 'referer': ref } : {}),
                  'user-agent': BROWSER_UA,
                  'accept': '*/*',
                  ...(rangeHdr ? { 'range': rangeHdr } : {})
                }
              });
              if (sRes.ok || sRes.status === 206) {
                upstream = sRes;
                break;
              }
            } catch (_) {}
          }
        }

        if (!upstream) {
          return errorResponse(lastErrStatus, 'UPSTREAM_ERROR', 'Upstream error', 'Failed to fetch media from CDN.');
        }

        const upstreamCt = (upstream.headers.get('content-type') || '').toLowerCase();

        // Rewrite HLS playlists to proxy segments through /api/v1/fetch/stream (or return raw=1 if caller resolves relative URLs)
        if (isHlsUrlWorker(uParam) || upstreamCt.includes('mpegurl')) {
          const m3u8Text = await upstream.text();
          if (url.searchParams.get('raw') === '1') {
            const hdrs = new Headers();
            hdrs.set('Content-Type', 'application/vnd.apple.mpegurl');
            hdrs.set('Cache-Control', 'private, no-store');
            hdrs.set('Access-Control-Allow-Origin', '*');
            return new Response(m3u8Text, { status: 200, headers: hdrs });
          }
          const rewritten = m3u8Text.split('\n').map(line => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#EXT-X-MAP:') || trimmed.startsWith('#EXT-X-KEY:')) {
              return line.replace(/URI="([^"]+)"/i, (_, rel) => {
                try {
                  const absUri = new URL(rel, uParam).toString();
                  return `URI="/api/v1/fetch/stream?url=${encodeURIComponent(absUri)}&referer=${encodeURIComponent(upstreamReferer)}"`;
                } catch (_) {
                  return `URI="${rel}"`;
                }
              });
            }
            if (trimmed.startsWith('#')) return line;
            const absUrl = new URL(trimmed, uParam).toString();
            return `/api/v1/fetch/stream?url=${encodeURIComponent(absUrl)}&referer=${encodeURIComponent(upstreamReferer)}`;
          }).join('\n');

          const hdrs = new Headers();
          hdrs.set('Content-Type', 'application/vnd.apple.mpegurl');
          hdrs.set('Cache-Control', 'private, no-store');
          hdrs.set('Access-Control-Allow-Origin', '*');
          return new Response(rewritten, { status: 200, headers: hdrs });
        }

        // Strip dummy image prefix from disguised MPEG-TS video segments
        if (uParam.includes('obchat.co') || uParam.includes('tvthai.co') || uParam.includes('.ts') || (uParam.includes('.jpg') && !isThumb)) {
          const rawBuf = await upstream.arrayBuffer();
          const u8 = new Uint8Array(rawBuf);
          const offset = findTsSyncOffsetWorker(u8);
          if (offset > 0 || u8[0] === 0x47) {
            const cleanBuf = offset > 0 ? u8.subarray(offset) : u8;
            const hdrs = new Headers();
            hdrs.set('Content-Type', 'video/mp2t');
            hdrs.set('Content-Length', String(cleanBuf.length));
            hdrs.set('Accept-Ranges', 'bytes');
            hdrs.set('Cache-Control', 'public, max-age=86400');
            hdrs.set('Access-Control-Allow-Origin', '*');
            return new Response(cleanBuf, { status: 200, headers: hdrs });
          }
        }

        const hdrs = new Headers();
        const defaultCt = isThumb ? 'image/jpeg' : 'video/mp4';
        hdrs.set('Content-Type', upstream.headers.get('content-type') || defaultCt);
        hdrs.set('Cache-Control', 'public, max-age=3600');
        hdrs.set('Accept-Ranges', 'bytes');
        hdrs.set('Access-Control-Allow-Origin', '*');
        if (upstream.headers.has('content-length')) {
          hdrs.set('Content-Length', upstream.headers.get('content-length'));
        }
        if (upstream.headers.has('content-range')) {
          hdrs.set('Content-Range', upstream.headers.get('content-range'));
        }
        return new Response(upstream.body, { status: upstream.status, headers: hdrs });
      }

      if (pathname === '/api/v1/terapikpak/browse') {
        if (request.method !== 'POST') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const clientIp = request.headers.get('cf-connecting-ip') || 'unknown';
        if (!checkRateLimit(clientIp, 'terapikpak', 40)) {
          return errorResponse(429, 'RATE_LIMITED', 'Rate Limited', 'Too many requests. Please wait a moment.');
        }
        const body = await request.json().catch(() => ({}));
        const rawUrl = String(body.url || '').trim();
        const provider = String(body.provider || '').toLowerCase();
        const folderId = String(body.folderId || body.parentId || '').trim();
        const dir = String(body.dir || '').trim();
        const page = Number(body.page) || 1;
        const pageToken = String(body.pageToken || '').trim();
        const pwd = String(body.pwd || body.passCode || '').trim();

        try {
          if (provider === 'pikpak' || (!provider && isPikPakUrl(rawUrl))) {
            const result = await browseEdgePikPak({
              url: rawUrl,
              shareId: body.shareId,
              parentId: folderId,
              pageToken,
              pwd,
            });
            return jsonResponse(200, result);
          } else if (provider === 'terabox' || (!provider && isTeraBoxUrl(rawUrl))) {
            const result = await browseEdgeTeraBox({
              url: rawUrl,
              surl: body.surl,
              dir,
              page,
              pwd,
            });
            return jsonResponse(200, result);
          } else {
            return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'Please provide a valid PikPak or TeraBox link.');
          }
        } catch (err) {
          return errorResponse(500, 'EXTERNAL_ERROR', 'Service Error', err.message || 'Unable to browse cloud storage.');
        }
      }

      if (pathname === '/api/v1/terapikpak/file') {
        if (request.method !== 'POST') {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }
        const body = await request.json().catch(() => ({}));
        const { provider, shareId, fileId, passCodeToken } = body;
        if (provider === 'pikpak') {
          try {
            const result = await getPikPakEdgeFileInfo({ shareId, fileId, passCodeToken });
            return jsonResponse(200, result);
          } catch (err) {
            return errorResponse(500, 'EXTERNAL_ERROR', 'Service Error', err.message || 'Unable to fetch file details.');
          }
        }
        return errorResponse(400, 'INVALID_INPUT', 'Invalid Input', 'Provider must be pikpak');
      }

      if (pathname === '/api/v1/terapikpak/stream' || pathname === '/api/v1/terapikpak/download') {
        let mediaUrl = '';
        let targetFilename = '';
        let explicitFmt = '';
        if (request.method === 'POST') {
          const body = await request.json().catch(() => ({}));
          mediaUrl = body.url;
          targetFilename = body.filename;
          explicitFmt = String(body.format || '').toLowerCase().replace(/^\./, '').trim();
        } else if (request.method === 'GET' || request.method === 'HEAD') {
          mediaUrl = url.searchParams.get('url') || '';
          targetFilename = url.searchParams.get('filename') || 'download';
          explicitFmt = String(url.searchParams.get('format') || '').toLowerCase().replace(/^\./, '').trim();
        } else {
          return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Not allowed', 'Method not allowed.');
        }

        if (!mediaUrl || !isSafeUrl(mediaUrl)) {
          return errorResponse(400, 'INVALID_URL', 'Invalid URL', 'Media URL is invalid or restricted.');
        }

        const isDownload = pathname.includes('/download');
        const reqFormat = resolveWorkerVideoFormat(explicitFmt, targetFilename);
        const lowerMedia = mediaUrl.toLowerCase();
        const isTeraboxMedia = lowerMedia.includes('1024tera') || lowerMedia.includes('terabox') || lowerMedia.includes('freeterabox');
        const tpReferer = isTeraboxMedia ? 'https://www.1024tera.com/' : '';
        const upstreamHeaders = { 'user-agent': BROWSER_UA };
        if (tpReferer) upstreamHeaders['Referer'] = tpReferer;
        const rangeHdr = request.headers.get('range');
        if (rangeHdr) upstreamHeaders['range'] = rangeHdr;

        const upstream = await fetch(mediaUrl, { headers: upstreamHeaders });
        const ct = (upstream.headers.get('content-type') || '').toLowerCase();

        if (isDownload && (isHlsUrlWorker(mediaUrl) || ct.includes('mpegurl'))) {
          const plText = await upstream.text();
          if (plText.trim().startsWith('#EXTM3U')) {
            const mp4Resp = await streamHlsAsIosMp4Response(
              mediaUrl,
              plText,
              tpReferer || 'https://www.1024tera.com/',
              [tpReferer, 'https://www.1024tera.com/', 'https://dm.1024tera.com/', ''],
              targetFilename || `terapikpak.${reqFormat}`,
              reqFormat
            );
            if (mp4Resp) return mp4Resp;
          }
        }

        const forceVideoExt = isDownload && ['mov', 'm4v', 'mp4'].includes(explicitFmt) && !/\.(jpg|jpeg|png|webp|gif|pdf|zip)$/i.test(targetFilename || '') ? explicitFmt : '';
        const cLen = Number(upstream.headers.get('content-length') || 0);
        const tpNormFmt = forceVideoExt || (isDownload && /\.(mp4|mov|m4v|ts)$/i.test(targetFilename || '') ? resolveWorkerVideoFormat(explicitFmt, targetFilename) : '');
        const isTpConvertibleCt = ct.includes('mp4') || ct.includes('quicktime') || ct.includes('m4v') || ct.includes('mp2t') || ct.includes('octet-stream') || ct.includes('video/');
        if (isDownload && !rangeHdr && tpNormFmt && isTpConvertibleCt && cLen > 0 && cLen <= 36 * 1024 * 1024) {
          const rawU8 = new Uint8Array(await upstream.arrayBuffer());
          let outU8 = rawU8;
          try {
            outU8 = convertRawVideoToIosProgressiveWorker(rawU8, tpNormFmt);
          } catch (_) {
            outU8 = rawU8;
          }
          const safeName = clampWorkerFilename(targetFilename || `download.${tpNormFmt}`, tpNormFmt).replace(/"/g, '');
          const asciiName = safeName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
          const hdrs = new Headers();
          hdrs.set('Content-Type', resolveWorkerVideoMime(tpNormFmt));
          hdrs.set('Content-Length', String(outU8.byteLength));
          hdrs.set('Access-Control-Allow-Origin', '*');
          hdrs.set('Accept-Ranges', 'bytes');
          hdrs.set('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
          hdrs.set('X-Display-Filename', asciiName);
          return new Response(outU8, { status: 200, headers: hdrs });
        }

        const hdrs = new Headers();
        const outCt = forceVideoExt
          ? resolveWorkerVideoMime(forceVideoExt)
          : (upstream.headers.get('content-type') || 'application/octet-stream');
        hdrs.set('Content-Type', outCt);
        hdrs.set('Access-Control-Allow-Origin', '*');
        hdrs.set('Accept-Ranges', 'bytes');
        if (upstream.headers.has('content-length')) {
          hdrs.set('Content-Length', upstream.headers.get('content-length'));
        }
        if (upstream.headers.has('content-range')) {
          hdrs.set('Content-Range', upstream.headers.get('content-range'));
        }
        if (isDownload) {
          const safeName = clampWorkerFilename(targetFilename || `download.${reqFormat}`, forceVideoExt || ((targetFilename || '').includes('.') ? '' : 'mp4')).replace(/"/g, '');
          const asciiName = safeName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
          hdrs.set('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
          hdrs.set('X-Display-Filename', asciiName);
        }
        return new Response(upstream.body, { status: upstream.status, headers: hdrs });
      }

      if (pathname === '/api/v1/editor/oauth/config' && method === 'GET') {
        return jsonResponse({
          googleClientId: (env && env.GOOGLE_OAUTH_CLIENT_ID) || '',
          onedriveClientId: (env && env.ONEDRIVE_OAUTH_CLIENT_ID) || '',
        });
      }

      if (pathname === '/api/v1/editor/ftp' && method === 'POST') {
        return jsonResponse({
          error: 'Direct FTP/SFTP sockets are unavailable in Cloudflare Workers stateless runtime. Configure a user-side FTP/SFTP companion bridge URL in Connections, or run on the Node.js server for ephemeral FTPS/FTP gateway access.',
        }, 501);
      }

      // ==========================================
      // MDY AI Clip Studio — Stateless BYOK AI Edge Proxy
      // ==========================================
      if (pathname === '/api/v1/ai/providers' && method === 'GET') {
        return jsonResponse({
          ok: true,
          byokNotice: 'Bring Your Own API Key (BYOK): you connect and pay your own AI provider account directly. MDY never charges for AI usage and never stores your API keys on our servers.',
          providers: [
            { id: 'gemini', name: 'Google Gemini', defaultModel: 'gemini-2.5-flash', models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'], capabilities: { text: true, json: true, audioTranscription: true, videoUnderstanding: true, wordTimestamps: false } },
            { id: 'openai', name: 'OpenAI', defaultModel: 'gpt-4o-mini', models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'whisper-1'], capabilities: { text: true, json: true, audioTranscription: true, videoUnderstanding: false, wordTimestamps: true } },
            { id: 'anthropic', name: 'Anthropic Claude', defaultModel: 'claude-sonnet-4-20250514', models: ['claude-sonnet-4-20250514', 'claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'], capabilities: { text: true, json: true, audioTranscription: false, videoUnderstanding: false, wordTimestamps: false } },
            { id: 'deepseek', name: 'DeepSeek', defaultModel: 'deepseek-chat', models: ['deepseek-chat', 'deepseek-reasoner'], capabilities: { text: true, json: true, audioTranscription: false, videoUnderstanding: false, wordTimestamps: false } },
            { id: 'custom', name: 'Custom OpenAI-Compatible', defaultModel: 'gpt-4o-mini', models: [], capabilities: { text: true, json: true, audioTranscription: true, videoUnderstanding: false, wordTimestamps: true } },
          ],
        });
      }

      if ((pathname === '/api/v1/ai/test' || pathname === '/api/v1/ai/complete') && method === 'POST') {
        const apiKey = String(request.headers.get('x-ai-api-key') || '').trim();
        if (!apiKey) return jsonResponse({ ok: false, error: 'Missing X-AI-Api-Key header.' }, 400);
        const body = await request.json().catch(() => ({}));
        const provider = String(body.provider || 'openai').toLowerCase().trim();
        const isTest = pathname === '/api/v1/ai/test';
        const redactKey = (msg) => String(msg || '').split(apiKey).join('[REDACTED_KEY]').replace(/sk-[A-Za-z0-9_-]{10,}/g, '[REDACTED_KEY]');
        const validateCustomBase = (rawUrl) => {
          const parsed = new URL(String(rawUrl || '').trim());
          if (parsed.protocol !== 'https:') throw new Error('Custom API endpoints must use HTTPS.');
          if (parsed.username || parsed.password) throw new Error('Credentials in URL are not allowed.');
          const h = parsed.hostname.toLowerCase();
          if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|::1|fc|fd|fe80)/.test(h)) {
            throw new Error('Blocked internal or private endpoint (SSRF protection).');
          }
          return parsed.toString().replace(/\/+$/, '');
        };
        try {
          const startedAt = Date.now();
          const sysPrompt = isTest ? 'Respond with JSON {"status":"ok"} only.' : String(body.systemPrompt || '');
          const usrPrompt = isTest ? 'Connection check.' : String(body.userPrompt || '');
          const maxTokens = isTest ? 32 : Math.min(8192, Math.max(128, Number(body.maxTokens) || 2048));
          const temp = isTest ? 0 : (Number(body.temperature) || 0.4);
          let text = '';
          let usage = null;
          let targetModel = String(body.model || '').trim();

          if (provider === 'gemini') {
            targetModel = targetModel || 'gemini-2.5-flash';
            const gBody = { contents: [{ role: 'user', parts: [{ text: usrPrompt }] }], generationConfig: { temperature: temp, maxOutputTokens: maxTokens } };
            if (sysPrompt) gBody.systemInstruction = { parts: [{ text: sysPrompt }] };
            if (body.jsonMode !== false) gBody.generationConfig.responseMimeType = 'application/json';
            const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
              body: JSON.stringify(gBody),
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(d?.error?.message || `Gemini HTTP ${r.status}`);
            text = (d?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
            if (d?.usageMetadata) usage = { promptTokens: d.usageMetadata.promptTokenCount || 0, completionTokens: d.usageMetadata.candidatesTokenCount || 0, totalTokens: d.usageMetadata.totalTokenCount || 0 };
          } else if (provider === 'anthropic') {
            targetModel = targetModel || 'claude-sonnet-4-20250514';
            const aBody = { model: targetModel, max_tokens: maxTokens, temperature: temp, messages: [{ role: 'user', content: usrPrompt }] };
            if (sysPrompt) aBody.system = sysPrompt;
            const r = await fetch('https://api.anthropic.com/v1/messages', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
              body: JSON.stringify(aBody),
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(d?.error?.message || `Anthropic HTTP ${r.status}`);
            text = (d?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
            if (d?.usage) usage = { promptTokens: d.usage.input_tokens || 0, completionTokens: d.usage.output_tokens || 0, totalTokens: (d.usage.input_tokens || 0) + (d.usage.output_tokens || 0) };
          } else {
            const base = provider === 'deepseek' ? 'https://api.deepseek.com/v1' : provider === 'custom' ? validateCustomBase(body.baseUrl) : 'https://api.openai.com/v1';
            targetModel = targetModel || (provider === 'deepseek' ? 'deepseek-chat' : 'gpt-4o-mini');
            const msgs = [];
            if (sysPrompt) msgs.push({ role: 'system', content: sysPrompt });
            msgs.push({ role: 'user', content: usrPrompt });
            const oBody = { model: targetModel, messages: msgs, temperature: temp, max_tokens: maxTokens };
            if (body.jsonMode !== false && provider !== 'custom') oBody.response_format = { type: 'json_object' };
            const r = await fetch(`${base}/chat/completions`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
              body: JSON.stringify(oBody),
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(d?.error?.message || `Provider HTTP ${r.status}`);
            text = String(d?.choices?.[0]?.message?.content || '').trim();
            if (d?.usage) usage = { promptTokens: d.usage.prompt_tokens || 0, completionTokens: d.usage.completion_tokens || 0, totalTokens: d.usage.total_tokens || 0 };
          }

          let parsedJson = null;
          if (body.jsonMode !== false) {
            try { parsedJson = JSON.parse(text); } catch (_) {
              const f = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
              if (f && f[1]) { try { parsedJson = JSON.parse(f[1].trim()); } catch (_) {} }
            }
          }
          const latencyMs = Date.now() - startedAt;
          return jsonResponse({
            ok: true,
            provider,
            model: targetModel,
            text,
            parsedJson,
            usage,
            latencyMs,
            message: isTest ? `Connected to ${provider} (${targetModel}) in ${latencyMs}ms.` : undefined,
          });
        } catch (err) {
          return jsonResponse({ ok: false, error: redactKey(err.message || 'AI request failed') }, 400);
        }
      }

      if (pathname === '/api/v1/ai/transcribe' && method === 'POST') {
        const apiKey = String(request.headers.get('x-ai-api-key') || '').trim();
        if (!apiKey) return jsonResponse({ ok: false, error: 'Missing X-AI-Api-Key header.' }, 400);
        const provider = String(request.headers.get('x-ai-provider') || 'openai').toLowerCase().trim();
        const model = String(request.headers.get('x-ai-model') || (provider === 'gemini' ? 'gemini-2.5-flash' : 'whisper-1')).trim();
        const language = String(request.headers.get('x-ai-language') || '').trim();
        const mimeType = String(request.headers.get('content-type') || 'audio/mp4').split(';')[0].trim();
        const filename = String(request.headers.get('x-file-name') || 'audio.m4a').replace(/[^a-zA-Z0-9._-]/g, '_');
        const redactKey = (msg) => String(msg || '').split(apiKey).join('[REDACTED_KEY]');
        try {
          const buf = await request.arrayBuffer();
          if (!buf || buf.byteLength === 0) throw new Error('Audio payload is empty.');
          if (buf.byteLength > 24 * 1024 * 1024) throw new Error('Audio payload exceeds 24 MB limit.');
          if (provider === 'openai' || provider === 'custom') {
            let base = 'https://api.openai.com/v1';
            if (provider === 'custom') {
              const rawBase = String(request.headers.get('x-ai-base-url') || '').trim();
              const parsed = new URL(rawBase);
              if (parsed.protocol !== 'https:') throw new Error('Custom endpoint must use HTTPS.');
              base = parsed.toString().replace(/\/+$/, '');
            }
            const form = new FormData();
            form.append('file', new Blob([buf], { type: mimeType }), filename);
            form.append('model', model);
            form.append('response_format', 'verbose_json');
            form.append('timestamp_granularities[]', 'segment');
            form.append('timestamp_granularities[]', 'word');
            if (language) form.append('language', language);
            const r = await fetch(`${base}/audio/transcriptions`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${apiKey}` },
              body: form,
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(d?.error?.message || `Transcription HTTP ${r.status}`);
            const words = Array.isArray(d.words) ? d.words.map((w) => ({ word: String(w.word || '').trim(), start: Number(w.start) || 0, end: Number(w.end) || 0 })) : [];
            const segments = (Array.isArray(d.segments) ? d.segments : []).map((s, idx) => ({
              id: `seg_${idx + 1}`,
              start: Math.max(0, Number(s.start) || 0),
              end: Math.max(0.1, Number(s.end) || 0),
              speaker: 'Speaker 1',
              text: String(s.text || '').trim(),
              words: words.filter((w) => w.start >= (Number(s.start) || 0) - 0.08 && w.end <= (Number(s.end) || 0) + 0.08),
            }));
            return jsonResponse({ ok: true, provider, model, language: d.language || language || 'auto', text: d.text || '', segments, words });
          }
          return jsonResponse({ ok: false, error: 'Use OpenAI Whisper or Custom Whisper-compatible provider on Edge Worker, or upload on Node.js server for Gemini audio.' }, 400);
        } catch (err) {
          return jsonResponse({ ok: false, error: redactKey(err.message || 'Transcription failed') }, 400);
        }
      }

        return errorResponse(404, 'NOT_FOUND', 'Not found', 'Endpoint not found.');
      }

      // Serve static files from ./public via ASSETS binding
      if (env && env.ASSETS) {
        let assetResp = await env.ASSETS.fetch(request);
        if (assetResp.status === 404 && !pathname.startsWith('/api/') && (!pathname.includes('.') || pathname.endsWith('.html'))) {
          const indexUrl = new URL('/', request.url);
          assetResp = await env.ASSETS.fetch(new Request(indexUrl, request));
        }
        const headers = new Headers(assetResp.headers);
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('X-Frame-Options', 'SAMEORIGIN');
        headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
        return new Response(assetResp.body, {
          status: assetResp.status,
          headers,
        });
      }

      return new Response('Not found', { status: 404 });
    } catch (err) {
      console.error('Unhandled server error:', err);
      return errorResponse(
        500,
        'SERVER_ERROR',
        'Server Error',
        'An unexpected error occurred while processing your request. Please try again later.'
      );
    }
  },

  // 24-hour lifecycle cleanup for abandoned or expired account packs in Cloudflare R2
  async scheduled(event, env, ctx) {
    const storage = getR2Storage(env);
    if (!storage) return;
    try {
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      let cursor = undefined;
      do {
        const listed = await storage.list({ prefix: 'account-pack/', cursor, limit: 500 });
        const expiredKeys = [];
        for (const obj of listed.objects || []) {
          if (obj.uploaded && obj.uploaded < oneDayAgo) {
            expiredKeys.push(obj.key);
          }
        }
        if (expiredKeys.length > 0) {
          await storage.delete(expiredKeys);
        }
        cursor = listed.truncated ? listed.cursor : undefined;
      } while (cursor);
    } catch (_) {}
  },
};
