// In-memory ZIP admission; no filesystem extraction, SDK filename fallback,
// encryption, symlinks, ZIP64 or unchecked whole-buffer decompression.
import * as pako from 'pako';
import { SVGA_LIMITS } from './svga-render-limits.mjs';
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const crcTable = Array.from({ length: 256 }, (_, value) => { for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ value >>> 1 : value >>> 1; return value >>> 0; });
export function svgaCrc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ crc >>> 8;
  return (crc ^ 0xffffffff) >>> 0;
}
export function readSvgaZip(bytes, limit = SVGA_LIMITS.inflatedBytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), entries = new Map(), ranges = []; let expanded = 0;
  const check = (offset, length) => { if (!Number.isSafeInteger(offset) || offset < 0 || length < 0 || offset + length > bytes.length) fail('MEDIA_ERROR', 'Truncated SVGA ZIP'); };
  const u16 = offset => { check(offset, 2); return view.getUint16(offset, true); }, u32 = offset => { check(offset, 4); return view.getUint32(offset, true); };
  let end = -1; for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65557); index--) if (u32(index) === 0x06054b50 && index + 22 + u16(index + 20) === bytes.length) { end = index; break; }
  if (end < 0 || u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) fail('UNSUPPORTED', 'SVGA ZIP must be one complete non-split archive');
  const count = u16(end + 10), directorySize = u32(end + 12), directory = u32(end + 16);
  if (!count || count > SVGA_LIMITS.images + 16 || directory + directorySize !== end || directory > end) fail('RESOURCE_EXHAUSTED', 'SVGA ZIP entry/directory budget exceeded');
  const name = data => { if (!data.length || data.length > 256 || data.some(byte => byte < 32 || byte > 126)) fail('UNSUPPORTED', 'Invalid SVGA ZIP entry name'); const text = String.fromCharCode(...data); if (!/^[A-Za-z0-9_.\/-]+$/.test(text) || text.startsWith('/') || text.split('/').some(part => part === '.' || part === '..') || text.includes('//')) fail('UNSUPPORTED', 'SVGA ZIP entry paths must be bounded archive-relative names'); return text; };
  const extras = (start, length) => { const end = start + length; while (start < end) { if (start + 4 > end) fail('MEDIA_ERROR', 'Truncated ZIP extra field'); const id = u16(start), size = u16(start + 2); if (id === 1) fail('UNSUPPORTED', 'ZIP64 extras are not accepted'); start += 4 + size; if (start > end) fail('MEDIA_ERROR', 'Truncated ZIP extra data'); } };
  let cursor = directory;
  for (let index = 0; index < count; index++) {
    check(cursor, 46); if (u32(cursor) !== 0x02014b50) fail('MEDIA_ERROR', 'Invalid ZIP central directory');
    const flags = u16(cursor + 8), method = u16(cursor + 10), crc = u32(cursor + 16), compressed = u32(cursor + 20), size = u32(cursor + 24), length = u16(cursor + 28), extra = u16(cursor + 30), comment = u16(cursor + 32), local = u32(cursor + 42), mode = u32(cursor + 38) >>> 16;
    check(cursor + 46, length + extra + comment); const path = name(bytes.subarray(cursor + 46, cursor + 46 + length));
    extras(cursor + 46 + length, extra);
    if (flags & ~0x0808 || ![0, 8].includes(method) || compressed === 0xffffffff || size === 0xffffffff || local === 0xffffffff || ![0,0x4000,0x8000].includes(mode & 0xf000) || u16(cursor + 34)) fail('UNSUPPORTED', 'Encrypted, linked, split or unsupported ZIP entries are forbidden');
    if (entries.has(path) || size > limit || expanded + size > limit) fail('RESOURCE_EXHAUSTED', 'Duplicate or oversized SVGA ZIP entry');
    check(local, 30); if (u32(local) !== 0x04034b50 || u16(local + 6) !== flags || u16(local + 8) !== method) fail('MEDIA_ERROR', 'ZIP local header differs from central directory');
    const localLength = u16(local + 26), localExtra = u16(local + 28), start = local + 30 + localLength + localExtra;
    check(local + 30, localLength + localExtra); if (name(bytes.subarray(local + 30, local + 30 + localLength)) !== path || start + compressed > directory) fail('MEDIA_ERROR', 'ZIP entry range/name mismatch');
    extras(local + 30 + localLength, localExtra);
    if (!(flags & 8) && (u32(local + 14) !== crc || u32(local + 18) !== compressed || u32(local + 22) !== size)) fail('MEDIA_ERROR', 'ZIP local size/CRC mismatch');
    let stop = start + compressed;
    if (flags & 8) { const signed = u32(stop) === 0x08074b50; const descriptor = stop + (signed ? 4 : 0); if (u32(descriptor) !== crc || u32(descriptor + 4) !== compressed || u32(descriptor + 8) !== size) fail('MEDIA_ERROR', 'ZIP data descriptor mismatch'); stop = descriptor + 12; }
    if (stop > directory || ranges.some(range => local < range[1] && stop > range[0])) fail('MEDIA_ERROR', 'Overlapping ZIP entry ranges'); ranges.push([local, stop]);
    let data;
    if (method === 0) { if (size !== compressed) fail('MEDIA_ERROR', 'Stored ZIP size mismatch'); data = bytes.slice(start, start + compressed); }
    else {
      const inflater = new pako.Inflate({ raw: true, chunkSize: 16384 }), chunks = []; let total = 0;
      inflater.onData = chunk => { total += chunk.length; if (total > size || expanded + total > limit) fail('RESOURCE_EXHAUSTED', 'SVGA ZIP inflated budget exceeded'); chunks.push(chunk); };
      try { inflater.push(bytes.subarray(start, start + compressed), true); } catch (error) { if (error.code) throw error; fail('MEDIA_ERROR', 'SVGA ZIP inflate failed'); }
      if (inflater.err || !inflater.ended || inflater.strm.avail_in || total !== size) fail('MEDIA_ERROR', 'Invalid compressed ZIP entry'); data = new Uint8Array(total); let offset = 0; for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
    }
    if (svgaCrc32(data) !== crc) fail('MEDIA_ERROR', 'SVGA ZIP CRC mismatch'); expanded += data.length; entries.set(path, data);
    if (path.endsWith('/') && data.length) fail('MEDIA_ERROR', 'ZIP directories may not contain data'); cursor += 46 + length + extra + comment;
  }
  if (cursor !== end) fail('MEDIA_ERROR', 'ZIP directory size mismatch');
  ranges.sort((a,b) => a[0] - b[0]); if (ranges[0][0] || ranges.some((range,index) => range[1] !== (ranges[index + 1]?.[0] ?? directory))) fail('MEDIA_ERROR', 'Hidden ZIP entries, prefixes or gaps are not accepted');
  return entries;
}
