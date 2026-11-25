/**
 * MDY Pure-JS ISO BMFF Progressive Converter (.mp4 / .mov / .m4v)
 *
 * Converts HLS (MPEG-TS or fMP4), raw MPEG-TS, fragmented MP4 (moof/mdat),
 * and non-faststart progressive MP4 (ftyp + mdat + moov) into a genuine
 * non-fragmented progressive faststart ISO BMFF file (ftyp + moov[stbl] + mdat)
 * with exact stco/co64 chunk offsets, Apple-compatible codec tags (avc1/hvc1),
 * verified stss keyframe table, and valid tkhd/mdhd headers for iOS Photos
 * (PHPhotoLibrary "Save Video"), QuickTime, Safari, and Android Galleries.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MDYMediaConverter = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function readU16(u8, off) {
    return ((u8[off] << 8) | u8[off + 1]) >>> 0;
  }

  function readU32(u8, off) {
    return (
      ((u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3]) >>> 0
    );
  }

  function readI32(u8, off) {
    return (u8[off] << 24) | (u8[off + 1] << 16) | (u8[off + 2] << 8) | u8[off + 3];
  }

  function readU64(u8, off) {
    const hi = readU32(u8, off);
    const lo = readU32(u8, off + 4);
    return hi * 4294967296 + lo;
  }

  function readType(u8, off) {
    return String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
  }

  function writeU32(u8, off, val) {
    const v = val >>> 0;
    u8[off] = (v >>> 24) & 0xff;
    u8[off + 1] = (v >>> 16) & 0xff;
    u8[off + 2] = (v >>> 8) & 0xff;
    u8[off + 3] = v & 0xff;
  }

  function writeU64(u8, off, val) {
    const hi = Math.floor(val / 4294967296) >>> 0;
    const lo = (val % 4294967296) >>> 0;
    writeU32(u8, off, hi);
    writeU32(u8, off + 4, lo);
  }

  function writeType(u8, off, typeStr) {
    u8[off] = typeStr.charCodeAt(0) & 0xff;
    u8[off + 1] = typeStr.charCodeAt(1) & 0xff;
    u8[off + 2] = typeStr.charCodeAt(2) & 0xff;
    u8[off + 3] = typeStr.charCodeAt(3) & 0xff;
  }

  function concatU8(chunks) {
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

  function makeBox(typeStr, ...payloads) {
    let payloadLen = 0;
    for (let i = 0; i < payloads.length; i++) {
      payloadLen += payloads[i].byteLength;
    }
    const totalLen = 8 + payloadLen;
    const box = new Uint8Array(totalLen);
    writeU32(box, 0, totalLen);
    writeType(box, 4, typeStr);
    let pos = 8;
    for (let i = 0; i < payloads.length; i++) {
      box.set(payloads[i], pos);
      pos += payloads[i].byteLength;
    }
    return box;
  }

  function makeFullBox(typeStr, version, flags, ...payloads) {
    const hdr = new Uint8Array(4);
    hdr[0] = version & 0xff;
    hdr[1] = (flags >>> 16) & 0xff;
    hdr[2] = (flags >>> 8) & 0xff;
    hdr[3] = flags & 0xff;
    return makeBox(typeStr, hdr, ...payloads);
  }

  function parseBoxes(u8, start, end) {
    const list = [];
    let pos = start;
    while (pos + 8 <= end) {
      let size = readU32(u8, pos);
      const type = readType(u8, pos + 4);
      let hdrLen = 8;
      if (size === 1) {
        if (pos + 16 > end) break;
        size = readU64(u8, pos + 8);
        hdrLen = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < hdrLen || pos + size > end) break;
      list.push({
        type,
        start: pos,
        headerLen: hdrLen,
        dataStart: pos + hdrLen,
        end: pos + size,
        size,
      });
      pos += size;
    }
    return list;
  }

  function findFirstBox(u8, boxes, type) {
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].type === type) return boxes[i];
    }
    return null;
  }

  function isIsoBmffTopTag(u8) {
    if (!u8 || u8.byteLength < 8) return false;
    const tag = readType(u8, 4);
    return (
      tag === 'ftyp' ||
      tag === 'styp' ||
      tag === 'moof' ||
      tag === 'moov' ||
      tag === 'mdat' ||
      tag === 'free' ||
      tag === 'wide' ||
      tag === 'skip'
    );
  }

  /**
   * Find MPEG-TS sync byte (0x47 at 188-byte stride) after image/PNG/JPEG dummy header,
   * or preserve genuine ISO BMFF boxes cleanly.
   * Returns -1 if not MPEG-TS when strict=true, or 0 when strict=false.
   */
  function findTsSyncOffset(u8, strict = false) {
    if (!u8 || u8.byteLength < 16) return strict ? -1 : 0;
    if (isIsoBmffTopTag(u8)) {
      return strict ? -1 : 0;
    }
    const maxScan = Math.min(u8.byteLength - 377, 16384);
    for (let i = 0; i <= maxScan; i++) {
      if (u8[i] === 0x47 && u8[i + 188] === 0x47 && u8[i + 376] === 0x47) {
        return i;
      }
    }
    const maxDouble = Math.min(u8.byteLength - 189, 16384);
    for (let i = 0; i <= maxDouble; i++) {
      if (u8[i] === 0x47 && u8[i + 188] === 0x47) {
        return i;
      }
    }
    return strict ? -1 : 0;
  }

  function buildFtypBox(format, opts = {}) {
    const fmt = String(format || 'mp4').toLowerCase().replace(/^\./, '');
    const enc = (s) => Uint8Array.from([
      s.charCodeAt(0) & 0xff,
      s.charCodeAt(1) & 0xff,
      s.charCodeAt(2) & 0xff,
      s.charCodeAt(3) & 0xff,
    ]);
    if (fmt === 'mov') {
      const payload = new Uint8Array(12);
      payload.set(enc('qt  '), 0);
      writeU32(payload, 4, 0x20050300);
      payload.set(enc('qt  '), 8);
      return makeBox('ftyp', payload);
    }
    if (fmt === 'm4v') {
      const payload = new Uint8Array(20);
      payload.set(enc('M4V '), 0);
      writeU32(payload, 4, 1);
      payload.set(enc('M4V '), 8);
      payload.set(enc('mp42'), 12);
      payload.set(enc('isom'), 16);
      return makeBox('ftyp', payload);
    }
    // Standard progressive MP4 for iOS Photos / QuickTime / Android Gallery
    const brands = opts.hasHevc
      ? ['mp42', 'mp41', 'isom', 'iso2', 'hvc1']
      : ['mp42', 'mp41', 'isom', 'iso2', 'avc1'];
    const payload = new Uint8Array(8 + brands.length * 4);
    payload.set(enc('mp42'), 0);
    writeU32(payload, 4, 0);
    for (let i = 0; i < brands.length; i++) {
      payload.set(enc(brands[i]), 8 + i * 4);
    }
    return makeBox('ftyp', payload);
  }

  /**
   * Normalize an stsd box copy for Apple iOS Photos / QuickTime compatibility:
   * - Rewrites `hev1` -> `hvc1` when `hvcC` configuration box is present.
   * - Rewrites `avc3` -> `avc1` when `avcC` configuration box is present.
   * - Extracts visual width/height, codec 4CC, and NAL length size (for IDR sync scan).
   */
  function normalizeStsdBox(stsdRaw) {
    const out = new Uint8Array(stsdRaw);
    const info = {
      codec: '',
      width: 0,
      height: 0,
      nalLengthSize: 4,
      isAvc: false,
      isHevc: false,
      isIosCompatibleCodec: true,
    };

    if (out.byteLength < 24) return { bytes: out, info };
    // stsd fullbox: 8-byte header + 4-byte ver/flags + 4-byte entry_count
    const entryCount = readU32(out, 12);
    let pos = 16;

    for (let i = 0; i < entryCount && pos + 8 <= out.byteLength; i++) {
      const entrySize = readU32(out, pos);
      if (entrySize < 8 || pos + entrySize > out.byteLength) break;
      let codecType = readType(out, pos + 4);
      const entryEnd = pos + entrySize;

      // Visual sample entry has 78 bytes of fixed fields after the 8-byte box header (total 86 bytes)
      if (
        codecType === 'avc1' ||
        codecType === 'avc3' ||
        codecType === 'hvc1' ||
        codecType === 'hev1' ||
        codecType === 'mp4v' ||
        codecType === 'vp09' ||
        codecType === 'vp08' ||
        codecType === 'av01'
      ) {
        if (pos + 36 <= entryEnd) {
          const w = readU16(out, pos + 32);
          const h = readU16(out, pos + 34);
          if (w > 0 && h > 0) {
            info.width = w;
            info.height = h;
          }
        }
        const childBoxes = pos + 86 <= entryEnd ? parseBoxes(out, pos + 86, entryEnd) : [];
        if (codecType === 'hev1') {
          const hvcC = findFirstBox(out, childBoxes, 'hvcC');
          if (hvcC) {
            writeType(out, pos + 4, 'hvc1');
            codecType = 'hvc1';
          }
        } else if (codecType === 'avc3') {
          const avcC = findFirstBox(out, childBoxes, 'avcC');
          if (avcC) {
            writeType(out, pos + 4, 'avc1');
            codecType = 'avc1';
          }
        }

        if (codecType === 'avc1' || codecType === 'avc3') {
          info.isAvc = true;
          const avcC = findFirstBox(out, childBoxes, 'avcC');
          if (avcC && avcC.dataStart + 4 < avcC.end) {
            info.nalLengthSize = (out[avcC.dataStart + 4] & 0x03) + 1;
          }
        } else if (codecType === 'hvc1' || codecType === 'hev1') {
          info.isHevc = true;
          const hvcC = findFirstBox(out, childBoxes, 'hvcC');
          if (hvcC && hvcC.dataStart + 21 < hvcC.end) {
            info.nalLengthSize = (out[hvcC.dataStart + 21] & 0x03) + 1;
          }
        } else if (codecType === 'vp09' || codecType === 'vp08' || codecType === 'av01' || codecType === 'mp4v') {
          info.isIosCompatibleCodec = false;
        }
      } else if (codecType === 'Opus' || codecType === 'fLaC' || codecType === 'vorb') {
        info.isIosCompatibleCodec = false;
      }

      if (!info.codec) info.codec = codecType;
      pos = entryEnd;
    }

    return { bytes: out, info };
  }

  /**
   * Scan length-prefixed NALUs inside a single video sample to determine if it contains an IDR keyframe.
   */
  function sampleContainsIdrNal(buf, offset, size, nalLengthSize, isAvc, isHevc) {
    if (!buf || size <= nalLengthSize || offset < 0 || offset + size > buf.byteLength) return false;
    const lenBytes = nalLengthSize >= 1 && nalLengthSize <= 4 ? nalLengthSize : 4;
    let p = offset;
    const end = offset + size;
    while (p + lenBytes < end) {
      let nalLen = 0;
      for (let b = 0; b < lenBytes; b++) {
        nalLen = (nalLen << 8) | buf[p + b];
      }
      p += lenBytes;
      if (nalLen <= 0 || p + nalLen > end) break;
      const firstByte = buf[p];
      if (isAvc) {
        const nalType = firstByte & 0x1f;
        if (nalType === 5) return true; // Coded slice of an IDR picture
      } else if (isHevc) {
        const nalType = (firstByte >>> 1) & 0x3f;
        if (nalType >= 16 && nalType <= 21) return true; // BLA / IDR / CRA IRAP picture
      }
      p += nalLen;
    }
    return false;
  }

  /**
   * Patch tkhd flags (enabled+in_movie+in_preview) and ensure video track dimensions are non-zero.
   * Note: ISO 14496-12 tkhd v0 duration is at byte 28 (4B), v1 duration is at byte 36 (8B).
   */
  function patchTrackHeader(tkhdRaw, durationInMvhdScale, fallbackWidth = 0, fallbackHeight = 0) {
    const out = new Uint8Array(tkhdRaw);
    const ver = out[8];
    // flags: enable + in_movie + in_preview (0x000007)
    out[9] = 0;
    out[10] = 0;
    out[11] = 7;
    if (durationInMvhdScale !== null && durationInMvhdScale !== undefined) {
      if (ver === 1 && out.byteLength >= 44) {
        writeU64(out, 36, durationInMvhdScale);
      } else if (ver === 0 && out.byteLength >= 32) {
        writeU32(out, 28, durationInMvhdScale);
      }
    }
    if (fallbackWidth > 0 && fallbackHeight > 0 && out.byteLength >= 92) {
      const wOff = out.byteLength - 8;
      const hOff = out.byteLength - 4;
      const curW = readU32(out, wOff);
      const curH = readU32(out, hOff);
      if (curW === 0 || curH === 0) {
        writeU32(out, wOff, (fallbackWidth & 0xffff) << 16);
        writeU32(out, hOff, (fallbackHeight & 0xffff) << 16);
      }
    }
    return out;
  }

  /**
   * ISO 14496-12 mdhd v0 duration is at byte 24 (4B), v1 duration is at byte 32 (8B).
   */
  function patchMdhdDuration(mdhdRaw, durationInMdScale) {
    const out = new Uint8Array(mdhdRaw);
    const ver = out[8];
    if (ver === 1 && out.byteLength >= 40) {
      writeU64(out, 32, durationInMdScale);
    } else if (ver === 0 && out.byteLength >= 28) {
      writeU32(out, 24, durationInMdScale);
    }
    return out;
  }

  function buildDefaultMvhdBox(timescale, duration, nextTrackId) {
    const payload = new Uint8Array(96);
    writeU32(payload, 8, timescale >>> 0);
    writeU32(payload, 12, duration >>> 0);
    writeU32(payload, 16, 0x00010000); // rate = 1.0
    payload[20] = 0x01; // volume = 1.0 (0x0100)
    // unity matrix at offset 32 (9 x 4 bytes)
    writeU32(payload, 32, 0x00010000);
    writeU32(payload, 48, 0x00010000);
    writeU32(payload, 64, 0x40000000);
    writeU32(payload, 92, nextTrackId >>> 0);
    return makeFullBox('mvhd', 0, 0, payload);
  }

  function patchMvhdDuration(mvhdRaw, timescale, maxDurationInMvhdScale, nextTrackId) {
    if (!mvhdRaw || mvhdRaw.byteLength < 108) {
      return buildDefaultMvhdBox(timescale, maxDurationInMvhdScale, nextTrackId);
    }
    const out = new Uint8Array(mvhdRaw);
    const ver = out[8];
    if (ver === 1 && out.byteLength >= 40) {
      writeU32(out, 28, timescale);
      writeU64(out, 32, maxDurationInMvhdScale);
    } else if (ver === 0 && out.byteLength >= 28) {
      writeU32(out, 20, timescale);
      writeU32(out, 24, maxDurationInMvhdScale);
    }
    writeU32(out, out.byteLength - 4, nextTrackId);
    return out;
  }

  function parseInitTrackTemplates(u8, moovBox) {
    const moovChildren = parseBoxes(u8, moovBox.dataStart, moovBox.end);
    const mvhdBox = findFirstBox(u8, moovChildren, 'mvhd');
    let mvhdTimescale = 1000;
    let nextTrackId = 3;
    if (mvhdBox) {
      const ver = u8[mvhdBox.dataStart];
      mvhdTimescale = ver === 1 ? readU32(u8, mvhdBox.dataStart + 20) : readU32(u8, mvhdBox.dataStart + 12);
      if (!mvhdTimescale) mvhdTimescale = 1000;
      nextTrackId = readU32(u8, mvhdBox.end - 4) || 3;
    }

    const mvexDefaults = new Map();
    const mvexBox = findFirstBox(u8, moovChildren, 'mvex');
    if (mvexBox) {
      const mvexKids = parseBoxes(u8, mvexBox.dataStart, mvexBox.end);
      for (const kb of mvexKids) {
        if (kb.type === 'trex') {
          const d = kb.dataStart;
          const tid = readU32(u8, d + 4);
          mvexDefaults.set(tid, {
            defaultDescIndex: readU32(u8, d + 8) || 1,
            defaultDuration: readU32(u8, d + 12),
            defaultSize: readU32(u8, d + 16),
            defaultFlags: readU32(u8, d + 20),
          });
        }
      }
    }

    const tracks = new Map();
    for (const box of moovChildren) {
      if (box.type !== 'trak') continue;
      const trakKids = parseBoxes(u8, box.dataStart, box.end);
      const tkhd = findFirstBox(u8, trakKids, 'tkhd');
      const mdia = findFirstBox(u8, trakKids, 'mdia');
      if (!tkhd || !mdia) continue;

      const tkVer = u8[tkhd.dataStart];
      const trackId = tkVer === 1 ? readU32(u8, tkhd.dataStart + 20) : readU32(u8, tkhd.dataStart + 12);
      const tkhdCopy = u8.slice(tkhd.start, tkhd.end);

      const mdiaKids = parseBoxes(u8, mdia.dataStart, mdia.end);
      const mdhd = findFirstBox(u8, mdiaKids, 'mdhd');
      const hdlr = findFirstBox(u8, mdiaKids, 'hdlr');
      const minf = findFirstBox(u8, mdiaKids, 'minf');
      if (!mdhd || !hdlr || !minf) continue;

      const mdVer = u8[mdhd.dataStart];
      const mdTimescale = mdVer === 1 ? readU32(u8, mdhd.dataStart + 20) : readU32(u8, mdhd.dataStart + 12);
      const mdhdCopy = u8.slice(mdhd.start, mdhd.end);
      const hdlrCopy = u8.slice(hdlr.start, hdlr.end);
      const handlerType = readType(u8, hdlr.dataStart + 8);

      const minfKids = parseBoxes(u8, minf.dataStart, minf.end);
      const minfHeaderRaw = [];
      let stsdCopy = null;
      let stsdInfo = null;
      for (const mk of minfKids) {
        if (mk.type === 'stbl') {
          const stblKids = parseBoxes(u8, mk.dataStart, mk.end);
          const stsd = findFirstBox(u8, stblKids, 'stsd');
          if (stsd) {
            const norm = normalizeStsdBox(u8.slice(stsd.start, stsd.end));
            stsdCopy = norm.bytes;
            stsdInfo = norm.info;
          }
        } else {
          minfHeaderRaw.push(u8.slice(mk.start, mk.end));
        }
      }
      if (!stsdCopy) continue;

      tracks.set(trackId, {
        trackId,
        handlerType,
        tkhdCopy,
        mdhdCopy,
        mdTimescale: mdTimescale || 90000,
        hdlrCopy,
        minfHeaderRaw,
        stsdCopy,
        stsdInfo: stsdInfo || { codec: '', width: 0, height: 0, nalLengthSize: 4, isAvc: false, isHevc: false, isIosCompatibleCodec: true },
        defaults: mvexDefaults.get(trackId) || {
          defaultDescIndex: 1,
          defaultDuration: 0,
          defaultSize: 0,
          defaultFlags: 0,
        },
        samples: [], // { duration, size, cto, isSync, rawOffset }
        chunks: [],  // { trackId, bytes, sampleCount, fileOffset }
      });
    }

    return {
      mvhdCopy: mvhdBox ? u8.slice(mvhdBox.start, mvhdBox.end) : null,
      mvhdTimescale,
      nextTrackId,
      tracks,
    };
  }

  function buildSttsPayload(samples) {
    const entries = [];
    for (let i = 0; i < samples.length; i++) {
      const dur = samples[i].duration >>> 0;
      if (entries.length > 0 && entries[entries.length - 1].delta === dur) {
        entries[entries.length - 1].count++;
      } else {
        entries.push({ count: 1, delta: dur });
      }
    }
    const buf = new Uint8Array(4 + entries.length * 8);
    writeU32(buf, 0, entries.length);
    for (let i = 0; i < entries.length; i++) {
      writeU32(buf, 4 + i * 8, entries[i].count);
      writeU32(buf, 8 + i * 8, entries[i].delta);
    }
    return makeFullBox('stts', 0, 0, buf);
  }

  function buildCttsBox(samples) {
    let hasNonZero = false;
    let hasNegative = false;
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].cto !== 0) hasNonZero = true;
      if (samples[i].cto < 0) hasNegative = true;
    }
    if (!hasNonZero) return null;

    const entries = [];
    for (let i = 0; i < samples.length; i++) {
      const cto = samples[i].cto | 0;
      if (entries.length > 0 && entries[entries.length - 1].cto === cto) {
        entries[entries.length - 1].count++;
      } else {
        entries.push({ count: 1, cto });
      }
    }
    const buf = new Uint8Array(4 + entries.length * 8);
    writeU32(buf, 0, entries.length);
    for (let i = 0; i < entries.length; i++) {
      writeU32(buf, 4 + i * 8, entries[i].count);
      writeU32(buf, 8 + i * 8, entries[i].cto);
    }
    return makeFullBox('ctts', hasNegative ? 1 : 0, 0, buf);
  }

  function buildStssBox(samples) {
    const syncIndices = [];
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].isSync) syncIndices.push(i + 1);
    }
    if (syncIndices.length === 0 || syncIndices.length === samples.length) {
      return null;
    }
    const buf = new Uint8Array(4 + syncIndices.length * 4);
    writeU32(buf, 0, syncIndices.length);
    for (let i = 0; i < syncIndices.length; i++) {
      writeU32(buf, 4 + i * 4, syncIndices[i]);
    }
    return makeFullBox('stss', 0, 0, buf);
  }

  function buildStscBox(chunks) {
    const runs = [];
    for (let i = 0; i < chunks.length; i++) {
      const spc = chunks[i].sampleCount;
      if (runs.length === 0 || runs[runs.length - 1].spc !== spc) {
        runs.push({ firstChunk: i + 1, spc });
      }
    }
    const buf = new Uint8Array(4 + runs.length * 12);
    writeU32(buf, 0, runs.length);
    for (let i = 0; i < runs.length; i++) {
      const off = 4 + i * 12;
      writeU32(buf, off, runs[i].firstChunk);
      writeU32(buf, off + 4, runs[i].spc);
      writeU32(buf, off + 8, 1); // sample_description_index
    }
    return makeFullBox('stsc', 0, 0, buf);
  }

  function buildStszBox(samples) {
    const buf = new Uint8Array(8 + samples.length * 4);
    writeU32(buf, 0, 0); // variable sample size
    writeU32(buf, 4, samples.length);
    for (let i = 0; i < samples.length; i++) {
      writeU32(buf, 8 + i * 4, samples[i].size);
    }
    return makeFullBox('stsz', 0, 0, buf);
  }

  function buildStcoOrCo64Box(chunkOffsets, useCo64) {
    if (useCo64) {
      const buf = new Uint8Array(4 + chunkOffsets.length * 8);
      writeU32(buf, 0, chunkOffsets.length);
      for (let i = 0; i < chunkOffsets.length; i++) {
        writeU64(buf, 4 + i * 8, chunkOffsets[i]);
      }
      return makeFullBox('co64', 0, 0, buf);
    }
    const buf = new Uint8Array(4 + chunkOffsets.length * 4);
    writeU32(buf, 0, chunkOffsets.length);
    for (let i = 0; i < chunkOffsets.length; i++) {
      writeU32(buf, 4 + i * 4, chunkOffsets[i]);
    }
    return makeFullBox('stco', 0, 0, buf);
  }

  function buildEdtsBox(segmentDurationMvhd, firstMediaTime) {
    const buf = new Uint8Array(16);
    writeU32(buf, 0, 1); // entry_count = 1
    writeU32(buf, 4, segmentDurationMvhd >>> 0);
    writeU32(buf, 8, Math.max(0, firstMediaTime | 0));
    writeU32(buf, 12, 0x00010000); // media_rate_integer=1, fraction=0
    return makeBox('edts', makeFullBox('elst', 0, 0, buf));
  }

  /**
   * Recursively rebuilds a progressive `moov` box:
   * - Normalizes `stsd` (`hev1`->`hvc1`, `avc3`->`avc1`) and repairs zeroed `tkhd` dimensions
   * - Updates EVERY `stco` / `co64` chunk offset accurately using `offsetMapper(oldOffset)`
   *   so moving `moov` before `mdat` (faststart) or changing `ftyp` size NEVER corrupts chunk pointers!
   */
  function rebuildProgressiveMoovBox(rawU8, moovBox, offsetMapper) {
    let hasHevc = false;
    let needsCo64Upgrade = false;

    function rebuildStbl(stblBox, trackVisualDims) {
      const kids = parseBoxes(rawU8, stblBox.dataStart, stblBox.end);
      const outKids = [];
      for (const kb of kids) {
        if (kb.type === 'stsd') {
          const norm = normalizeStsdBox(rawU8.slice(kb.start, kb.end));
          if (norm.info.isHevc) hasHevc = true;
          if (norm.info.width > 0 && norm.info.height > 0) {
            trackVisualDims.width = norm.info.width;
            trackVisualDims.height = norm.info.height;
          }
          outKids.push(norm.bytes);
        } else if (kb.type === 'stco') {
          const count = readU32(rawU8, kb.dataStart + 4);
          const offsets = new Array(count);
          let overflow = false;
          for (let i = 0; i < count; i++) {
            const oldOff = readU32(rawU8, kb.dataStart + 8 + i * 4);
            const newOff = offsetMapper ? offsetMapper(oldOff) : oldOff;
            if (newOff > 0xffffffff) overflow = true;
            offsets[i] = newOff;
          }
          if (overflow) needsCo64Upgrade = true;
          outKids.push(buildStcoOrCo64Box(offsets, overflow));
        } else if (kb.type === 'co64') {
          const count = readU32(rawU8, kb.dataStart + 4);
          const offsets = new Array(count);
          for (let i = 0; i < count; i++) {
            const oldOff = readU64(rawU8, kb.dataStart + 8 + i * 8);
            offsets[i] = offsetMapper ? offsetMapper(oldOff) : oldOff;
          }
          outKids.push(buildStcoOrCo64Box(offsets, true));
        } else {
          outKids.push(rawU8.slice(kb.start, kb.end));
        }
      }
      return makeBox('stbl', ...outKids);
    }

    function rebuildMinf(minfBox, trackVisualDims) {
      const kids = parseBoxes(rawU8, minfBox.dataStart, minfBox.end);
      const outKids = [];
      for (const kb of kids) {
        if (kb.type === 'stbl') outKids.push(rebuildStbl(kb, trackVisualDims));
        else outKids.push(rawU8.slice(kb.start, kb.end));
      }
      return makeBox('minf', ...outKids);
    }

    function rebuildMdia(mdiaBox, trackVisualDims) {
      const kids = parseBoxes(rawU8, mdiaBox.dataStart, mdiaBox.end);
      const outKids = [];
      for (const kb of kids) {
        if (kb.type === 'minf') outKids.push(rebuildMinf(kb, trackVisualDims));
        else outKids.push(rawU8.slice(kb.start, kb.end));
      }
      return makeBox('mdia', ...outKids);
    }

    function rebuildTrak(trakBox) {
      const kids = parseBoxes(rawU8, trakBox.dataStart, trakBox.end);
      const trackVisualDims = { width: 0, height: 0 };
      let rebuiltMdia = null;
      for (const kb of kids) {
        if (kb.type === 'mdia') {
          rebuiltMdia = rebuildMdia(kb, trackVisualDims);
        }
      }
      const outKids = [];
      for (const kb of kids) {
        if (kb.type === 'tkhd') {
          outKids.push(
            patchTrackHeader(
              rawU8.slice(kb.start, kb.end),
              null,
              trackVisualDims.width,
              trackVisualDims.height
            )
          );
        } else if (kb.type === 'mdia') {
          outKids.push(rebuiltMdia);
        } else {
          outKids.push(rawU8.slice(kb.start, kb.end));
        }
      }
      return makeBox('trak', ...outKids);
    }

    const moovKids = parseBoxes(rawU8, moovBox.dataStart, moovBox.end);
    const outMoovKids = [];
    for (const kb of moovKids) {
      if (kb.type === 'trak') {
        outMoovKids.push(rebuildTrak(kb));
      } else if (kb.type === 'mvex') {
        // Strip stale mvex from non-fragmented progressive files
        continue;
      } else {
        outMoovKids.push(rawU8.slice(kb.start, kb.end));
      }
    }

    return {
      bytes: makeBox('moov', ...outMoovKids),
      hasHevc,
      needsCo64Upgrade,
    };
  }

  /**
   * Re-package a classic progressive MP4 (no moof) into a faststart iOS Photos-compatible
   * MP4 / MOV / M4V with exact stco/co64 offset adjustment and normalized codec tags.
   */
  function normalizeProgressiveIsoBmff(rawCombined, topBoxes, moovBox, outputFormat) {
    const otherNonMdat = [];
    const mdatBoxes = [];
    for (const b of topBoxes) {
      if (b.type === 'ftyp' || b.type === 'moov' || b.type === 'free' || b.type === 'skip' || b.type === 'wide') {
        continue;
      }
      if (b.type === 'mdat') {
        mdatBoxes.push({
          oldStart: b.start,
          oldEnd: b.end,
          bytes: rawCombined.subarray(b.start, b.end),
          newStart: 0,
        });
      } else {
        otherNonMdat.push(rawCombined.subarray(b.start, b.end));
      }
    }
    if (mdatBoxes.length === 0) return rawCombined;

    // Pass 1: measure rebuilt moov and detect HEVC so ftyp size is exact
    const pass1 = rebuildProgressiveMoovBox(rawCombined, moovBox, null);
    const newFtyp = buildFtypBox(outputFormat, { hasHevc: pass1.hasHevc });

    let otherBytesLen = 0;
    for (let i = 0; i < otherNonMdat.length; i++) otherBytesLen += otherNonMdat[i].byteLength;

    function mapOffsetForMoovSize(moovSize) {
      let cursor = newFtyp.byteLength + moovSize + otherBytesLen;
      const ranges = mdatBoxes.map((m) => {
        const delta = cursor - m.oldStart;
        cursor += m.bytes.byteLength;
        return { oldStart: m.oldStart, oldEnd: m.oldEnd, delta };
      });
      const primaryDelta = ranges[0].delta;
      return (oldOff) => {
        for (let i = 0; i < ranges.length; i++) {
          if (oldOff >= ranges[i].oldStart && oldOff < ranges[i].oldEnd) {
            return oldOff + ranges[i].delta;
          }
        }
        return oldOff + primaryDelta;
      };
    }

    // Pass 2: stamp exact chunk offsets (and run a 3rd pass if stco->co64 expanded moov)
    let moovRebuilt = rebuildProgressiveMoovBox(rawCombined, moovBox, mapOffsetForMoovSize(pass1.bytes.byteLength));
    if (moovRebuilt.bytes.byteLength !== pass1.bytes.byteLength) {
      moovRebuilt = rebuildProgressiveMoovBox(rawCombined, moovBox, mapOffsetForMoovSize(moovRebuilt.bytes.byteLength));
    }

    const parts = [newFtyp, moovRebuilt.bytes, ...otherNonMdat, ...mdatBoxes.map((m) => m.bytes)];
    return concatU8(parts);
  }

  /**
   * Convert an array of fragmented MP4 buffers (ftyp+moov + moof+mdat fragments)
   * OR a progressive MP4 (ftyp + mdat + moov) into a classic non-fragmented progressive
   * faststart MP4 / MOV / M4V Uint8Array compatible with iOS Photos & QuickTime.
   */
  function defragmentFmp4ToProgressiveIsoBmff(parts, outputFormat = 'mp4') {
    const rawCombined = Array.isArray(parts)
      ? (parts.length === 1 && parts[0] instanceof Uint8Array ? parts[0] : concatU8(parts))
      : (parts instanceof Uint8Array ? parts : new Uint8Array(parts));
    const topBoxes = parseBoxes(rawCombined, 0, rawCombined.byteLength);
    const moovBox = findFirstBox(rawCombined, topBoxes, 'moov');
    if (!moovBox) {
      throw new Error('Cannot defragment MP4: missing moov box.');
    }

    // Detect if already classic progressive MP4 (no moof boxes)
    let hasMoof = false;
    for (let i = 0; i < topBoxes.length; i++) {
      if (topBoxes[i].type === 'moof') {
        hasMoof = true;
        break;
      }
    }
    if (!hasMoof) {
      return normalizeProgressiveIsoBmff(rawCombined, topBoxes, moovBox, outputFormat);
    }

    const template = parseInitTrackTemplates(rawCombined, moovBox);
    if (template.tracks.size === 0) {
      throw new Error('Cannot defragment MP4: no valid tracks inside moov.');
    }

    // Parse every (moof, mdat) pair cleanly in stream order
    const mdatPayloadChunks = []; // { trackId, bytes: Uint8Array, sampleCount, fileOffset }
    for (let bi = 0; bi < topBoxes.length; bi++) {
      const box = topBoxes[bi];
      if (box.type !== 'moof') continue;
      // Pair with next mdat
      let pairedMdat = null;
      for (let mj = bi + 1; mj < topBoxes.length; mj++) {
        if (topBoxes[mj].type === 'mdat') {
          pairedMdat = topBoxes[mj];
          break;
        }
        if (topBoxes[mj].type === 'moof') break;
      }
      if (!pairedMdat) continue;

      let runningMdatOffset = pairedMdat.dataStart;
      const moofKids = parseBoxes(rawCombined, box.dataStart, box.end);
      for (const traf of moofKids) {
        if (traf.type !== 'traf') continue;
        const trafKids = parseBoxes(rawCombined, traf.dataStart, traf.end);
        const tfhd = findFirstBox(rawCombined, trafKids, 'tfhd');
        if (!tfhd) continue;

        const tfFlags =
          ((rawCombined[tfhd.dataStart + 1] << 16) |
            (rawCombined[tfhd.dataStart + 2] << 8) |
            rawCombined[tfhd.dataStart + 3]) >>>
          0;
        const trackId = readU32(rawCombined, tfhd.dataStart + 4);
        const track = template.tracks.get(trackId);
        if (!track) continue;

        let tfPos = tfhd.dataStart + 8;
        let baseDataOffset = box.start;
        if (tfFlags & 0x000001) {
          baseDataOffset = readU64(rawCombined, tfPos);
          tfPos += 8;
        }
        if (tfFlags & 0x000002) tfPos += 4; // sample_description_index
        let defDuration = track.defaults.defaultDuration || 0;
        if (tfFlags & 0x000008) {
          defDuration = readU32(rawCombined, tfPos);
          tfPos += 4;
        }
        let defSize = track.defaults.defaultSize || 0;
        if (tfFlags & 0x000010) {
          defSize = readU32(rawCombined, tfPos);
          tfPos += 4;
        }
        let defFlags = track.defaults.defaultFlags || 0;
        if (tfFlags & 0x000020) {
          defFlags = readU32(rawCombined, tfPos);
          tfPos += 4;
        }

        // Process all trun boxes inside this traf
        for (const trun of trafKids) {
          if (trun.type !== 'trun') continue;
          const trVer = rawCombined[trun.dataStart];
          const trFlags =
            ((rawCombined[trun.dataStart + 1] << 16) |
              (rawCombined[trun.dataStart + 2] << 8) |
              rawCombined[trun.dataStart + 3]) >>>
            0;
          const sampleCount = readU32(rawCombined, trun.dataStart + 4);
          let p = trun.dataStart + 8;

          let sampleStartOffset = runningMdatOffset;
          if (trFlags & 0x000001) {
            const dataOffset = readI32(rawCombined, p);
            p += 4;
            const candidateBase = baseDataOffset + dataOffset;
            const candidateMoof = box.start + dataOffset;
            if (candidateBase >= pairedMdat.dataStart && candidateBase < pairedMdat.end) {
              sampleStartOffset = candidateBase;
            } else if (candidateMoof >= pairedMdat.dataStart && candidateMoof < pairedMdat.end) {
              sampleStartOffset = candidateMoof;
            }
          }
          let firstSampleFlags = defFlags;
          if (trFlags & 0x000004) {
            firstSampleFlags = readU32(rawCombined, p);
            p += 4;
          }

          const hasDur = Boolean(trFlags & 0x000100);
          const hasSize = Boolean(trFlags & 0x000200);
          const hasFlags = Boolean(trFlags & 0x000400);
          const hasCto = Boolean(trFlags & 0x000800);

          const chunkStart = sampleStartOffset;
          let chunkBytesTotal = 0;
          const trunSamples = [];

          for (let si = 0; si < sampleCount; si++) {
            const dur = hasDur ? readU32(rawCombined, p) : defDuration;
            if (hasDur) p += 4;
            const size = hasSize ? readU32(rawCombined, p) : defSize;
            if (hasSize) p += 4;
            const flags = hasFlags ? readU32(rawCombined, p) : (si === 0 ? firstSampleFlags : defFlags);
            if (hasFlags) p += 4;
            let cto = 0;
            if (hasCto) {
              cto = trVer === 0 ? readU32(rawCombined, p) : readI32(rawCombined, p);
              p += 4;
            }

            const dependsOn = (flags >>> 24) & 0x3;
            const isNonSync = Boolean(flags & 0x00010000) || dependsOn === 1;
            const isSync = track.handlerType === 'vide' ? !isNonSync : true;

            trunSamples.push({
              duration: dur || (track.handlerType === 'vide' ? 3000 : 1024),
              size,
              cto,
              isSync,
              rawOffset: chunkStart + chunkBytesTotal,
            });

            chunkBytesTotal += size;
          }

          if (sampleCount > 0 && chunkBytesTotal > 0 && chunkStart + chunkBytesTotal <= pairedMdat.end) {
            for (let si = 0; si < trunSamples.length; si++) {
              track.samples.push(trunSamples[si]);
            }
            const chunkBytes = rawCombined.subarray(chunkStart, chunkStart + chunkBytesTotal);
            const chunkEntry = {
              trackId,
              bytes: chunkBytes,
              sampleCount,
              fileOffset: 0,
            };
            mdatPayloadChunks.push(chunkEntry);
            track.chunks.push(chunkEntry);
            runningMdatOffset = chunkStart + chunkBytesTotal;
          }
        }
      }
    }

    // Drop tracks with zero samples and verify video IDR sync samples from actual NALUs if needed
    const activeTracks = [];
    let hasHevc = false;
    for (const track of template.tracks.values()) {
      if (track.samples.length > 0 && track.chunks.length > 0) {
        if (track.stsdInfo && track.stsdInfo.isHevc) hasHevc = true;

        if (track.handlerType === 'vide' && track.stsdInfo && (track.stsdInfo.isAvc || track.stsdInfo.isHevc)) {
          let syncCount = 0;
          for (let i = 0; i < track.samples.length; i++) {
            if (track.samples[i].isSync) syncCount++;
          }
          // If flags marked all frames or zero frames as sync, scan real IDR NAL units for accurate stss
          if (syncCount === 0 || syncCount === track.samples.length) {
            let foundAnyIdr = false;
            for (let i = 0; i < track.samples.length; i++) {
              const s = track.samples[i];
              const isIdr = sampleContainsIdrNal(
                rawCombined,
                s.rawOffset,
                s.size,
                track.stsdInfo.nalLengthSize,
                track.stsdInfo.isAvc,
                track.stsdInfo.isHevc
              );
              s.isSync = isIdr;
              if (isIdr) foundAnyIdr = true;
            }
            if (!foundAnyIdr && track.samples.length > 0) {
              track.samples[0].isSync = true;
            }
          }
        }

        activeTracks.push(track);
      }
    }
    if (activeTracks.length === 0) {
      throw new Error('Cannot defragment MP4: no media samples extracted from fragments.');
    }

    const mvhdTimescale = 1000;
    let maxDurMvhd = 0;
    for (const track of activeTracks) {
      let totalMdDur = 0;
      for (let i = 0; i < track.samples.length; i++) {
        totalMdDur += track.samples[i].duration;
      }
      track.totalMdDur = totalMdDur;
      track.durMvhd = Math.max(1, Math.round((totalMdDur * mvhdTimescale) / track.mdTimescale));
      if (track.durMvhd > maxDurMvhd) maxDurMvhd = track.durMvhd;
    }

    let totalMdatPayload = 0;
    for (let i = 0; i < mdatPayloadChunks.length; i++) {
      totalMdatPayload += mdatPayloadChunks[i].bytes.byteLength;
    }
    const needCo64 = totalMdatPayload > 0xe0000000; // >3.5GB safeguard

    const ftypBox = buildFtypBox(outputFormat, { hasHevc });

    // Helper to build moov given base mdat offset
    function assembleMoov(baseMdatDataOffset) {
      let cursor = baseMdatDataOffset;
      for (let i = 0; i < mdatPayloadChunks.length; i++) {
        mdatPayloadChunks[i].fileOffset = cursor;
        cursor += mdatPayloadChunks[i].bytes.byteLength;
      }

      const trakBoxes = [];
      for (const track of activeTracks) {
        const tkhdPatched = patchTrackHeader(
          track.tkhdCopy,
          track.durMvhd,
          track.handlerType === 'vide' ? (track.stsdInfo?.width || 0) : 0,
          track.handlerType === 'vide' ? (track.stsdInfo?.height || 0) : 0
        );
        const rawFirstCto = track.samples[0]?.cto || 0;
        const firstCto = rawFirstCto > 0 && rawFirstCto < track.mdTimescale * 10 ? rawFirstCto : 0;
        const edtsBox = buildEdtsBox(track.durMvhd, firstCto);
        const mdhdPatched = patchMdhdDuration(track.mdhdCopy, track.totalMdDur);

        const sttsBox = buildSttsPayload(track.samples);
        const cttsBox = buildCttsBox(track.samples);
        const stssBox = track.handlerType === 'vide' ? buildStssBox(track.samples) : null;
        const stscBox = buildStscBox(track.chunks);
        const stszBox = buildStszBox(track.samples);
        const chunkOffsets = track.chunks.map((c) => c.fileOffset);
        const stcoBox = buildStcoOrCo64Box(chunkOffsets, needCo64);

        const stblParts = [track.stsdCopy, sttsBox];
        if (cttsBox) stblParts.push(cttsBox);
        if (stssBox) stblParts.push(stssBox);
        stblParts.push(stscBox, stszBox, stcoBox);
        const stblBox = makeBox('stbl', ...stblParts);

        const minfBox = makeBox('minf', ...track.minfHeaderRaw, stblBox);
        const mdiaBox = makeBox('mdia', mdhdPatched, track.hdlrCopy, minfBox);
        const trakBox = makeBox('trak', tkhdPatched, edtsBox, mdiaBox);
        trakBoxes.push(trakBox);
      }

      const mvhdPatched = patchMvhdDuration(template.mvhdCopy, mvhdTimescale, maxDurMvhd, template.nextTrackId);
      return makeBox('moov', mvhdPatched, ...trakBoxes);
    }

    // Two-pass exact offset calculation: pass 1 computes moov byte size, pass 2 stamps exact stco/co64!
    const mdatHeaderLen = totalMdatPayload + 8 > 0xffffffff ? 16 : 8;
    const dummyMoov = assembleMoov(0);
    const exactMdatDataStart = ftypBox.byteLength + dummyMoov.byteLength + mdatHeaderLen;
    const finalMoov = assembleMoov(exactMdatDataStart);

    const mdatHeader = new Uint8Array(mdatHeaderLen);
    if (mdatHeaderLen === 16) {
      writeU32(mdatHeader, 0, 1);
      writeType(mdatHeader, 4, 'mdat');
      writeU64(mdatHeader, 8, totalMdatPayload + 16);
    } else {
      writeU32(mdatHeader, 0, totalMdatPayload + 8);
      writeType(mdatHeader, 4, 'mdat');
    }

    const totalFileBytes = exactMdatDataStart + totalMdatPayload;
    const output = new Uint8Array(totalFileBytes);
    let writePos = 0;
    output.set(ftypBox, writePos); writePos += ftypBox.byteLength;
    output.set(finalMoov, writePos); writePos += finalMoov.byteLength;
    output.set(mdatHeader, writePos); writePos += mdatHeader.byteLength;
    for (let i = 0; i < mdatPayloadChunks.length; i++) {
      output.set(mdatPayloadChunks[i].bytes, writePos);
      writePos += mdatPayloadChunks[i].bytes.byteLength;
    }
    return output;
  }

  /**
   * Inspect raw media bytes to identify container format, codec compatibility with iOS Photos,
   * fragmented MP4, non-faststart layout, disguised HLS playlist, MPEG-TS, or HTML errors.
   */
  function inspectMediaBytes(rawInput) {
    const u8 = rawInput instanceof Uint8Array ? rawInput : new Uint8Array(rawInput || 0);
    if (u8.byteLength < 8) {
      return { kind: 'unknown', iosCompatible: false, videoCodec: '', audioCodec: '' };
    }

    // Check text signatures (HTML / HLS M3U8)
    const headLen = Math.min(256, u8.byteLength);
    let headStr = '';
    for (let i = 0; i < headLen; i++) headStr += String.fromCharCode(u8[i]);
    const trimmedHead = headStr.trimStart();
    if (/^#EXTM3U/i.test(trimmedHead)) {
      return { kind: 'hls', iosCompatible: false, videoCodec: '', audioCodec: '' };
    }
    if (/^<!doctype\s+html|^<html\b/i.test(trimmedHead)) {
      return { kind: 'html', iosCompatible: false, videoCodec: '', audioCodec: '' };
    }

    // EBML (WebM / Matroska MKV)
    if (u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf && u8[3] === 0xa3) {
      return { kind: 'mkv_webm', iosCompatible: false, videoCodec: '', audioCodec: '' };
    }
    // FLV
    if (u8[0] === 0x46 && u8[1] === 0x4c && u8[2] === 0x56 && u8[3] === 0x01) {
      return { kind: 'flv', iosCompatible: false, videoCodec: '', audioCodec: '' };
    }
    // AVI
    if (u8.byteLength >= 12 && readType(u8, 0) === 'RIFF' && readType(u8, 8) === 'AVI ') {
      return { kind: 'avi', iosCompatible: false, videoCodec: '', audioCodec: '' };
    }

    // ISO BMFF (MP4 / MOV / M4V / fMP4)
    if (isIsoBmffTopTag(u8)) {
      const topBoxes = parseBoxes(u8, 0, u8.byteLength);
      const moov = findFirstBox(u8, topBoxes, 'moov');
      const mdat = findFirstBox(u8, topBoxes, 'mdat');
      const hasMoof = topBoxes.some((b) => b.type === 'moof');
      let videoCodec = '';
      let audioCodec = '';
      let iosCompatibleCodec = true;

      if (moov) {
        const moovKids = parseBoxes(u8, moov.dataStart, moov.end);
        for (const tr of moovKids) {
          if (tr.type !== 'trak') continue;
          const tKids = parseBoxes(u8, tr.dataStart, tr.end);
          const mdia = findFirstBox(u8, tKids, 'mdia');
          if (!mdia) continue;
          const mKids = parseBoxes(u8, mdia.dataStart, mdia.end);
          const hdlr = findFirstBox(u8, mKids, 'hdlr');
          const minf = findFirstBox(u8, mKids, 'minf');
          if (!hdlr || !minf) continue;
          const hType = readType(u8, hdlr.dataStart + 8);
          const stbl = findFirstBox(u8, parseBoxes(u8, minf.dataStart, minf.end), 'stbl');
          if (!stbl) continue;
          const stsd = findFirstBox(u8, parseBoxes(u8, stbl.dataStart, stbl.end), 'stsd');
          if (!stsd) continue;
          const norm = normalizeStsdBox(u8.subarray(stsd.start, stsd.end));
          if (hType === 'vide') videoCodec = norm.info.codec;
          else if (hType === 'soun') audioCodec = norm.info.codec;
          if (!norm.info.isIosCompatibleCodec) iosCompatibleCodec = false;
        }
      }

      const moovAfterMdat = Boolean(moov && mdat && moov.start > mdat.start);
      return {
        kind: 'isobmff',
        hasMoof,
        hasMoov: Boolean(moov),
        moovAfterMdat,
        videoCodec,
        audioCodec,
        iosCompatibleCodec,
        iosCompatible: Boolean(moov && !hasMoof && !moovAfterMdat && iosCompatibleCodec),
      };
    }

    // MPEG-TS (including dummy image prefix from filehosters)
    const tsOffset = findTsSyncOffset(u8, true);
    if (tsOffset >= 0) {
      return { kind: 'mpegts', tsOffset, iosCompatible: false, videoCodec: '', audioCodec: '' };
    }

    return { kind: 'unknown', iosCompatible: false, videoCodec: '', audioCodec: '' };
  }

  /**
   * Transmux raw MPEG-TS bytes (e.g. .ts or disguised .mp4 from filehosters)
   * into a genuine progressive faststart MP4 / MOV / M4V using mux.js + defragmenter.
   */
  function transmuxMpegTsToProgressiveIsoBmff(rawInput, outputFormat = 'mp4') {
    const u8 = rawInput instanceof Uint8Array ? rawInput : new Uint8Array(rawInput);
    const syncOffset = findTsSyncOffset(u8, true);
    const cleanTs = syncOffset > 0 ? u8.subarray(syncOffset) : u8;
    const mux = typeof muxjs !== 'undefined' ? muxjs : (typeof window !== 'undefined' ? window.muxjs : null);
    const TransmuxerClass = (mux && mux.mp4 && mux.mp4.Transmuxer) || (mux && mux.Transmuxer);
    if (!TransmuxerClass) {
      throw new Error('Transmuxer engine unavailable for MPEG-TS conversion.');
    }

    const fmp4Parts = [];
    const transmuxer = new TransmuxerClass({ remux: true, keepOriginalTimestamps: false });
    let initEmitted = false;
    transmuxer.on('data', (seg) => {
      if (seg.initSegment && !initEmitted) {
        initEmitted = true;
        fmp4Parts.push(new Uint8Array(seg.initSegment));
      }
      if (seg.data && seg.data.byteLength > 0) {
        fmp4Parts.push(new Uint8Array(seg.data));
      }
    });

    // Feed in 2MB slices so mux.js handles large TS streams cleanly without stack/buffer spikes
    const CHUNK_SIZE = 2 * 1024 * 1024;
    for (let pos = 0; pos < cleanTs.byteLength; pos += CHUNK_SIZE) {
      const slice = cleanTs.subarray(pos, Math.min(cleanTs.byteLength, pos + CHUNK_SIZE));
      transmuxer.push(slice);
    }
    transmuxer.flush();

    if (!initEmitted || fmp4Parts.length < 2) {
      throw new Error('Unable to transmux MPEG-TS stream to progressive MP4.');
    }
    return defragmentFmp4ToProgressiveIsoBmff(fmp4Parts, outputFormat);
  }

  /**
   * Unified client/worker media normalizer for iOS Photos compatibility:
   * - Detects & rejects HTML error pages
   * - Flags disguised HLS playlists
   * - Transmuxes MPEG-TS streams (even if saved/served as .mp4)
   * - Defragments fMP4 & rewrites non-faststart progressive MP4 with exact stco/co64 & hvc1/avc1 tags
   */
  function convertBufferToIosProgressiveMedia(rawInput, targetFormat = 'mp4') {
    const fmt = ['mp4', 'mov', 'm4v'].includes(String(targetFormat || '').toLowerCase())
      ? String(targetFormat).toLowerCase()
      : 'mp4';
    const mime = resolveContainerMime(fmt);
    const u8 = rawInput instanceof Uint8Array ? rawInput : new Uint8Array(rawInput);
    const inspection = inspectMediaBytes(u8);

    if (inspection.kind === 'html') {
      throw new Error('Upstream returned an HTML page instead of a playable video file.');
    }
    if (inspection.kind === 'hls') {
      return {
        needsHls: true,
        playlistText: new TextDecoder().decode(u8),
        inspection,
        format: fmt,
        mime,
      };
    }

    let finalBytes = u8;
    let converted = false;
    let needsTranscode = false;

    if (inspection.kind === 'mpegts') {
      finalBytes = transmuxMpegTsToProgressiveIsoBmff(u8, fmt);
      converted = true;
    } else if (inspection.kind === 'isobmff' && inspection.hasMoov) {
      finalBytes = defragmentFmp4ToProgressiveIsoBmff(u8, fmt);
      converted = true;
      if (!inspection.iosCompatibleCodec) {
        needsTranscode = true;
      }
    } else if (inspection.kind === 'mkv_webm' || inspection.kind === 'flv' || inspection.kind === 'avi') {
      needsTranscode = true;
    }

    return {
      bytes: finalBytes,
      blob: typeof Blob !== 'undefined' ? new Blob([finalBytes], { type: mime }) : null,
      mime,
      format: fmt,
      converted,
      needsTranscode,
      inspection,
    };
  }

  function resolveContainerMime(format) {
    const f = String(format || 'mp4').toLowerCase().replace(/^\./, '');
    if (f === 'mov') return 'video/quicktime';
    if (f === 'm4v') return 'video/x-m4v';
    return 'video/mp4';
  }

  /**
   * Browser-side HLS (.m3u8) downloader + MPEG-TS/fMP4 -> Classic Progressive MP4/MOV/M4V builder.
   * Uses /api/v1/fetch/stream for clean CORS-free segment fetches (avoids Worker 50-subrequest/128MB limits).
   */
  async function convertHlsToProgressiveMedia(hlsUrl, refererUrl, targetFormat = 'mp4', onProgress = null) {
    const fmt = ['mp4', 'mov', 'm4v'].includes(String(targetFormat || '').toLowerCase())
      ? String(targetFormat).toLowerCase()
      : 'mp4';

    const report = (pct, text) => {
      if (typeof onProgress === 'function') {
        try { onProgress(pct, text); } catch (_) {}
      }
    };

    const proxyFetch = async (targetUrl, refOverride) => {
      const ref = refOverride !== undefined ? refOverride : (refererUrl || '');
      const u = `/api/v1/fetch/stream?url=${encodeURIComponent(targetUrl)}&referer=${encodeURIComponent(ref)}`;
      const res = await fetch(u);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    };

    report(3, 'Reading HLS playlist...');
    let activePlUrl = hlsUrl;
    let playlistText = await (
      await fetch(`/api/v1/fetch/stream?url=${encodeURIComponent(hlsUrl)}&referer=${encodeURIComponent(refererUrl || '')}&raw=1`).catch(() => proxyFetch(hlsUrl))
    ).text();

    // Note: /api/v1/fetch/stream rewrites sub-urls to /api/v1/fetch/stream?url=..., handle both!
    if (playlistText.includes('#EXT-X-STREAM-INF')) {
      const lines = playlistText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      let chosen = '';
      let bestBw = -1;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
          const bwM = lines[i].match(/BANDWIDTH=(\d+)/i);
          const bw = bwM ? parseInt(bwM[1], 10) : 0;
          let nextUri = '';
          for (let k = i + 1; k < lines.length; k++) {
            if (!lines[k].startsWith('#')) { nextUri = lines[k]; break; }
          }
          if (nextUri && (!chosen || bw > bestBw)) {
            bestBw = bw;
            chosen = nextUri;
          }
        }
      }
      if (!chosen) chosen = lines.find((l) => !l.startsWith('#')) || '';
      if (chosen) {
        const fetchTarget = chosen.startsWith('/api/')
          ? chosen
          : `/api/v1/fetch/stream?url=${encodeURIComponent(new URL(chosen, activePlUrl).toString())}&referer=${encodeURIComponent(refererUrl || '')}`;
        if (!chosen.startsWith('/api/')) activePlUrl = new URL(chosen, activePlUrl).toString();
        const subRes = await fetch(fetchTarget);
        if (subRes.ok) playlistText = await subRes.text();
      }
    }

    let mapUrl = '';
    let currentKey = null;
    let seqIdx = 0;
    const seqMatch = playlistText.match(/#EXT-X-MEDIA-SEQUENCE:(\d+)/i);
    if (seqMatch) seqIdx = parseInt(seqMatch[1], 10) || 0;

    const segments = [];
    const lines = playlistText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      if (line.startsWith('#EXT-X-MAP:')) {
        const um = line.match(/URI="([^"]+)"/i);
        if (um) mapUrl = um[1].startsWith('/api/') ? um[1] : new URL(um[1], activePlUrl).toString();
      } else if (line.startsWith('#EXT-X-KEY:')) {
        const mm = line.match(/METHOD=([^,\s]+)/i);
        const method = mm ? mm[1].toUpperCase() : 'NONE';
        if (method === 'NONE') {
          currentKey = null;
        } else if (method === 'AES-128') {
          const um = line.match(/URI="([^"]+)"/i);
          const im = line.match(/IV=0x([0-9a-fA-F]+)/i);
          if (um) {
            currentKey = {
              uri: um[1].startsWith('/api/') ? um[1] : new URL(um[1], activePlUrl).toString(),
              ivHex: im ? im[1].padStart(32, '0') : null,
            };
          }
        }
      } else if (!line.startsWith('#')) {
        const segUrl = line.startsWith('/api/')
          ? line
          : `/api/v1/fetch/stream?url=${encodeURIComponent(new URL(line, activePlUrl).toString())}&referer=${encodeURIComponent(refererUrl || '')}`;
        segments.push({ url: segUrl, key: currentKey, seq: seqIdx++ });
      }
    }

    if (segments.length === 0) {
      throw new Error('Playlist HLS kosong atau kedaluwarsa.');
    }

    const keyCache = new Map();
    async function getAesKey(uri) {
      if (keyCache.has(uri)) return keyCache.get(uri);
      const u = uri.startsWith('/api/')
        ? uri
        : `/api/v1/fetch/stream?url=${encodeURIComponent(uri)}&referer=${encodeURIComponent(refererUrl || '')}`;
      const res = await fetch(u);
      if (!res.ok) return null;
      const raw = await res.arrayBuffer();
      const key = await crypto.subtle.importKey('raw', raw, { name: 'AES-CBC' }, false, ['decrypt']);
      keyCache.set(uri, key);
      return key;
    }

    async function downloadSegment(seg) {
      let lastErr;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const r = await fetch(seg.url);
          if (!r.ok) { lastErr = new Error(`HTTP ${r.status}`); continue; }
          let u8 = new Uint8Array(await r.arrayBuffer());
          if (seg.key) {
            const cKey = await getAesKey(seg.key.uri);
            if (cKey) {
              const iv = new Uint8Array(16);
              if (seg.key.ivHex) {
                for (let b = 0; b < 16; b++) iv[b] = parseInt(seg.key.ivHex.slice(b * 2, b * 2 + 2), 16) || 0;
              } else {
                new DataView(iv.buffer).setUint32(12, seg.seq >>> 0, false);
              }
              u8 = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, cKey, u8));
            }
          }
          const sync = findTsSyncOffset(u8);
          return sync > 0 ? u8.subarray(sync) : u8;
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr || new Error('Gagal mengunduh segmen video.');
    }

    const fmp4Parts = [];
    if (mapUrl) {
      report(8, 'Fetching init segment...');
      const u = mapUrl.startsWith('/api/')
        ? mapUrl
        : `/api/v1/fetch/stream?url=${encodeURIComponent(mapUrl)}&referer=${encodeURIComponent(refererUrl || '')}`;
      const initRes = await fetch(u);
      if (initRes.ok) {
        fmp4Parts.push(new Uint8Array(await initRes.arrayBuffer()));
      }
    }

    const downloadedChunks = new Array(segments.length);
    let completed = 0;
    const poolSize = 4;
    let nextIdx = 0;

    async function worker() {
      while (nextIdx < segments.length) {
        const i = nextIdx++;
        downloadedChunks[i] = await downloadSegment(segments[i]);
        completed++;
        const pct = 10 + Math.round((completed / segments.length) * 72);
        report(pct, `Downloading segments (${completed}/${segments.length})...`);
      }
    }
    await Promise.all(Array.from({ length: Math.min(poolSize, segments.length) }, () => worker()));

    if (mapUrl && fmp4Parts.length > 0) {
      report(85, `Building ${fmt.toUpperCase()} for Photos...`);
      for (const c of downloadedChunks) {
        if (c && c.byteLength > 0) fmp4Parts.push(c);
      }
    } else {
      const mux = typeof muxjs !== 'undefined' ? muxjs : (typeof window !== 'undefined' ? window.muxjs : null);
      const TransmuxerClass = (mux && mux.mp4 && mux.mp4.Transmuxer) || (mux && mux.Transmuxer);
      if (!TransmuxerClass) {
        throw new Error('Transmuxer engine unavailable.');
      }
      report(84, `Transmuxing to ${fmt.toUpperCase()}...`);
      const transmuxer = new TransmuxerClass({ remux: true, keepOriginalTimestamps: false });
      let initEmitted = false;
      transmuxer.on('data', (seg) => {
        if (seg.initSegment && !initEmitted) {
          initEmitted = true;
          fmp4Parts.push(new Uint8Array(seg.initSegment));
        }
        if (seg.data && seg.data.byteLength > 0) {
          fmp4Parts.push(new Uint8Array(seg.data));
        }
      });
      for (let i = 0; i < downloadedChunks.length; i++) {
        const c = downloadedChunks[i];
        if (!c || c.byteLength === 0) continue;
        try {
          transmuxer.push(c);
          transmuxer.flush();
        } catch (_) {}
        // Help GC
        downloadedChunks[i] = null;
      }
    }

    report(92, `Packaging progressive ${fmt.toUpperCase()}...`);
    const finalBytes = defragmentFmp4ToProgressiveIsoBmff(fmp4Parts, fmt);
    const mime = resolveContainerMime(fmt);
    report(100, 'Ready!');
    return {
      bytes: finalBytes,
      blob: typeof Blob !== 'undefined' ? new Blob([finalBytes], { type: mime }) : null,
      mime,
      format: fmt,
    };
  }

  return {
    findTsSyncOffset,
    inspectMediaBytes,
    normalizeStsdBox,
    defragmentFmp4ToProgressiveIsoBmff,
    transmuxMpegTsToProgressiveIsoBmff,
    convertBufferToIosProgressiveMedia,
    convertHlsToProgressiveMedia,
    resolveContainerMime,
    buildFtypBox,
  };
});
