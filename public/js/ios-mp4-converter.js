/**
 * MDY Pure-JS ISO BMFF Progressive Converter (.mp4 / .mov / .m4v)
 *
 * Converts HLS (MPEG-TS or fMP4) and fragmented MP4 (moof/mdat) into a genuine
 * non-fragmented progressive faststart ISO BMFF file (ftyp + moov[stbl] + single mdat)
 * compatible with iOS Photos (PHPhotoLibrary "Save Video"), QuickTime, and Android Galleries.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MDYMediaConverter = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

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

  /**
   * Find MPEG-TS sync byte (0x47 at 188-byte stride) after image/PNG/JPEG dummy header,
   * or preserve genuine ISO BMFF boxes cleanly.
   */
  function findTsSyncOffset(u8) {
    if (!u8 || u8.byteLength < 16) return 0;
    if (u8.byteLength >= 8) {
      const b4 = u8[4], b5 = u8[5], b6 = u8[6], b7 = u8[7];
      if (
        (b4 === 0x66 && b5 === 0x74 && b6 === 0x79 && b7 === 0x70) || // ftyp
        (b4 === 0x73 && b5 === 0x74 && b6 === 0x79 && b7 === 0x70) || // styp
        (b4 === 0x6d && b5 === 0x6f && b6 === 0x6f && b7 === 0x66) || // moof
        (b4 === 0x6d && b5 === 0x6f && b6 === 0x6f && b7 === 0x76) || // moov
        (b4 === 0x6d && b5 === 0x64 && b6 === 0x61 && b7 === 0x74)    // mdat
      ) {
        return 0;
      }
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
    return 0;
  }

  function buildFtypBox(format) {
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
    const payload = new Uint8Array(24);
    payload.set(enc('mp42'), 0);
    writeU32(payload, 4, 0);
    payload.set(enc('mp42'), 8);
    payload.set(enc('mp41'), 12);
    payload.set(enc('isom'), 16);
    payload.set(enc('avc1'), 20);
    return makeBox('ftyp', payload);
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
      const ntOff = ver === 1 ? mvhdBox.end - 4 : mvhdBox.end - 4;
      nextTrackId = readU32(u8, ntOff) || 3;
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
      for (const mk of minfKids) {
        if (mk.type === 'stbl') {
          const stblKids = parseBoxes(u8, mk.dataStart, mk.end);
          const stsd = findFirstBox(u8, stblKids, 'stsd');
          if (stsd) stsdCopy = u8.slice(stsd.start, stsd.end);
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
        defaults: mvexDefaults.get(trackId) || {
          defaultDescIndex: 1,
          defaultDuration: 0,
          defaultSize: 0,
          defaultFlags: 0,
        },
        samples: [], // { data: Uint8Array, duration, cto, isSync }
        chunks: [],  // { trackSamplesCount, mdatSliceList }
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

  function patchTrackHeaderDuration(tkhdRaw, durationInMvhdScale) {
    const out = new Uint8Array(tkhdRaw);
    const ver = out[8];
    // flags: enable + in_movie + in_preview (0x000007)
    out[9] = 0;
    out[10] = 0;
    out[11] = 7;
    if (ver === 1) {
      writeU64(out, 28, durationInMvhdScale);
    } else {
      writeU32(out, 28, durationInMvhdScale);
    }
    return out;
  }

  function patchMdhdDuration(mdhdRaw, durationInMdScale) {
    const out = new Uint8Array(mdhdRaw);
    const ver = out[8];
    if (ver === 1) {
      writeU64(out, 28, durationInMdScale);
    } else {
      writeU32(out, 24, durationInMdScale);
    }
    return out;
  }

  function patchMvhdDuration(mvhdRaw, timescale, maxDurationInMvhdScale, nextTrackId) {
    const out = new Uint8Array(mvhdRaw);
    const ver = out[8];
    if (ver === 1) {
      writeU32(out, 28, timescale);
      writeU64(out, 32, maxDurationInMvhdScale);
    } else {
      writeU32(out, 20, timescale);
      writeU32(out, 24, maxDurationInMvhdScale);
    }
    writeU32(out, out.byteLength - 4, nextTrackId);
    return out;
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
   * Convert an array of fragmented MP4 buffers (ftyp+moov + moof+mdat fragments)
   * into a classic non-fragmented progressive faststart MP4 / MOV / M4V Uint8Array.
   */
  function defragmentFmp4ToProgressiveIsoBmff(parts, outputFormat = 'mp4') {
    const rawCombined = Array.isArray(parts) ? concatU8(parts) : (parts instanceof Uint8Array ? parts : new Uint8Array(parts));
    const topBoxes = parseBoxes(rawCombined, 0, rawCombined.byteLength);
    const moovBox = findFirstBox(rawCombined, topBoxes, 'moov');
    if (!moovBox) {
      throw new Error('Cannot defragment MP4: missing moov box.');
    }

    const template = parseInitTrackTemplates(rawCombined, moovBox);
    if (template.tracks.size === 0) {
      throw new Error('Cannot defragment MP4: no valid tracks inside moov.');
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
      // Already progressive -> rewrite ftyp brand if requested (mp4/m4v/mov) & preserve rest cleanly
      const newFtyp = buildFtypBox(outputFormat);
      const rest = [];
      let moovBuf = null;
      const otherNonMdat = [];
      const mdatList = [];
      for (const b of topBoxes) {
        if (b.type === 'ftyp') continue;
        if (b.type === 'moov') moovBuf = rawCombined.slice(b.start, b.end);
        else if (b.type === 'mdat') mdatList.push(rawCombined.slice(b.start, b.end));
        else if (b.type !== 'free' && b.type !== 'skip') otherNonMdat.push(rawCombined.slice(b.start, b.end));
      }
      if (!moovBuf || mdatList.length === 0) return rawCombined;
      // Fast-path: if moov sits before mdat already & same brand family, swap ftyp safely
      rest.push(newFtyp, moovBuf, ...otherNonMdat, ...mdatList);
      return concatU8(rest);
    }

    // Parse every (moof, mdat) pair cleanly in stream order
    const mdatPayloadChunks = []; // { trackId, bytes: Uint8Array, sampleCount }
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

        const tfFlags = ((rawCombined[tfhd.dataStart + 1] << 16) | (rawCombined[tfhd.dataStart + 2] << 8) | rawCombined[tfhd.dataStart + 3]) >>> 0;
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
          const trFlags = ((rawCombined[trun.dataStart + 1] << 16) | (rawCombined[trun.dataStart + 2] << 8) | rawCombined[trun.dataStart + 3]) >>> 0;
          const sampleCount = readU32(rawCombined, trun.dataStart + 4);
          let p = trun.dataStart + 8;

          let sampleStartOffset = runningMdatOffset;
          if (trFlags & 0x000001) {
            const dataOffset = readI32(rawCombined, p);
            p += 4;
            const candidate = baseDataOffset + dataOffset;
            if (candidate >= pairedMdat.dataStart && candidate < pairedMdat.end) {
              sampleStartOffset = candidate;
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

            const isNonSync = Boolean(flags & 0x00010000);
            const isSync = track.handlerType === 'vide' ? !isNonSync : true;

            track.samples.push({
              duration: dur || (track.handlerType === 'vide' ? 3000 : 1024),
              size,
              cto,
              isSync,
            });

            chunkBytesTotal += size;
          }

          if (sampleCount > 0 && chunkBytesTotal > 0 && chunkStart + chunkBytesTotal <= pairedMdat.end) {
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

    // Drop tracks with zero samples
    const activeTracks = [];
    for (const track of template.tracks.values()) {
      if (track.samples.length > 0 && track.chunks.length > 0) {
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
    const needCo64 = totalMdatPayload > 0xE0000000; // >3.5GB safeguard

    const ftypBox = buildFtypBox(outputFormat);

    // Helper to build moov given base mdat offset
    function assembleMoov(baseMdatDataOffset) {
      // Assign final chunk offsets
      let cursor = baseMdatDataOffset;
      for (let i = 0; i < mdatPayloadChunks.length; i++) {
        mdatPayloadChunks[i].fileOffset = cursor;
        cursor += mdatPayloadChunks[i].bytes.byteLength;
      }

      const trakBoxes = [];
      for (const track of activeTracks) {
        const tkhdPatched = patchTrackHeaderDuration(track.tkhdCopy, track.durMvhd);
        const firstCto = track.samples[0]?.cto > 0 ? track.samples[0].cto : 0;
        const edtsBox = buildEdtsBox(track.durMvhd, firstCto);
        const mdhdPatched = patchMdhdDuration(track.mdhdCopy, track.totalMdDur);

        const sttsBox = buildSttsPayload(track.samples);
        const cttsBox = buildCttsBox(track.samples);
        const stssBox = track.handlerType === 'vide' ? buildStssBox(track.samples) : null;
        const stscBox = buildStscBox(track.chunks);
        const stszBox = buildStszBox(track.samples);
        const chunkOffsets = track.chunks.map(c => c.fileOffset);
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

      const mvhdPatched = template.mvhdCopy
        ? patchMvhdDuration(template.mvhdCopy, mvhdTimescale, maxDurMvhd, template.nextTrackId)
        : new Uint8Array(0);
      return makeBox('moov', mvhdPatched, ...trakBoxes);
    }

    // Two-pass exact offset calculation: pass 1 computes moov byte size, pass 2 stamps exact stco/co64!
    const mdatHeaderLen = totalMdatPayload + 8 > 0xFFFFFFFF ? 16 : 8;
    const dummyMoov = assembleMoov(0);
    const exactMdatDataStart = ftypBox.byteLength + dummyMoov.byteLength + mdatHeaderLen;
    const finalMoov = assembleMoov(exactMdatDataStart);

    const mdatHeader = new Uint8Array(mdatHeaderLen);
    if (mdatHeaderLen === 16) {
      writeU32(mdatHeader, 0, 1);
      mdatHeader[4] = 0x6d; mdatHeader[5] = 0x64; mdatHeader[6] = 0x61; mdatHeader[7] = 0x74;
      writeU64(mdatHeader, 8, totalMdatPayload + 16);
    } else {
      writeU32(mdatHeader, 0, totalMdatPayload + 8);
      mdatHeader[4] = 0x6d; mdatHeader[5] = 0x64; mdatHeader[6] = 0x61; mdatHeader[7] = 0x74;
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
    let playlistText = await (await fetch(`/api/v1/fetch/stream?url=${encodeURIComponent(hlsUrl)}&referer=${encodeURIComponent(refererUrl || '')}&raw=1`).catch(() => proxyFetch(hlsUrl))).text();

    // Note: /api/v1/fetch/stream rewrites sub-urls to /api/v1/fetch/stream?url=..., handle both!
    if (playlistText.includes('#EXT-X-STREAM-INF')) {
      const lines = playlistText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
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
      if (!chosen) chosen = lines.find(l => !l.startsWith('#')) || '';
      if (chosen) {
        const fetchTarget = chosen.startsWith('/api/') ? chosen : `/api/v1/fetch/stream?url=${encodeURIComponent(new URL(chosen, activePlUrl).toString())}&referer=${encodeURIComponent(refererUrl || '')}`;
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
    const lines = playlistText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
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
        const segUrl = line.startsWith('/api/') ? line : `/api/v1/fetch/stream?url=${encodeURIComponent(new URL(line, activePlUrl).toString())}&referer=${encodeURIComponent(refererUrl || '')}`;
        segments.push({ url: segUrl, key: currentKey, seq: seqIdx++ });
      }
    }

    if (segments.length === 0) {
      throw new Error('Playlist HLS kosong atau kedaluwarsa.');
    }

    const keyCache = new Map();
    async function getAesKey(uri) {
      if (keyCache.has(uri)) return keyCache.get(uri);
      const u = uri.startsWith('/api/') ? uri : `/api/v1/fetch/stream?url=${encodeURIComponent(uri)}&referer=${encodeURIComponent(refererUrl || '')}`;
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
      const u = mapUrl.startsWith('/api/') ? mapUrl : `/api/v1/fetch/stream?url=${encodeURIComponent(mapUrl)}&referer=${encodeURIComponent(refererUrl || '')}`;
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
    defragmentFmp4ToProgressiveIsoBmff,
    convertHlsToProgressiveMedia,
    resolveContainerMime,
    buildFtypBox,
  };
});
