import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

const fail = () => new Error('Invalid, unsupported or unbounded ZIP archive.');
const crcTable = new Uint32Array(256);
for (let index = 0; index < 256; index++) {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ value >>> 1 : value >>> 1;
  crcTable[index] = value >>> 0;
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const value of bytes) crc = crcTable[(crc ^ value) & 255] ^ crc >>> 8;
  return (crc ^ 0xffffffff) >>> 0;
}
function bounded(value, maximum) { return Number.isSafeInteger(value) && value >= 0 && value <= maximum; }
function read(fd, length, offset) {
  const bytes = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const count = readSync(fd, bytes, done, length - done, offset + done);
    if (!count) throw fail();
    done += count;
  }
  return bytes;
}
function extra(bytes) {
  let offset = 0;
  while (offset < bytes.length) {
    // Harmony's packager writes raw zero alignment padding, including a final
    // 1–3 bytes rather than a complete extra-field header.
    if (bytes.subarray(offset).every(value => value === 0)) return;
    if (offset + 4 > bytes.length) throw fail();
    const tag = bytes.readUInt16LE(offset), length = bytes.readUInt16LE(offset + 2);
    if (tag === 1 || offset + 4 + length > bytes.length) throw fail(); // No ZIP64.
    offset += 4 + length;
  }
}
function sameFile(a, b) { return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs; }

/** Read-only, bounded ZIP access for APK/AAR/HAP validation. Uses Node/zlib;
 * never extracts paths to disk and needs no external unzip command. */
export function openZipArchive(file, { maxArchiveBytes = 1073741824, maxEntries = 8192, maxDirectoryBytes = 4194304 } = {}) {
  if (!bounded(maxArchiveBytes, 1073741824) || !bounded(maxEntries, 65534) || !bounded(maxDirectoryBytes, 16777216)) throw fail();
  const fd = openSync(file, 'r');
  try {
    const identity = fstatSync(fd);
    if (!identity.isFile() || identity.size < 22 || identity.size > maxArchiveBytes) throw fail();
    const tailStart = Math.max(0, identity.size - 65557), tail = read(fd, identity.size - tailStart, tailStart);
    let at = tail.length - 22;
    for (; at >= 0; at--) if (tail.readUInt32LE(at) === 0x06054b50 && at + 22 + tail.readUInt16LE(at + 20) === tail.length) break;
    if (at < 0 || tail.readUInt16LE(at + 4) || tail.readUInt16LE(at + 6)) throw fail();
    const count = tail.readUInt16LE(at + 10), size = tail.readUInt32LE(at + 12), offset = tail.readUInt32LE(at + 16), end = tailStart + at;
    if (!count || count > maxEntries || count !== tail.readUInt16LE(at + 8) || size > maxDirectoryBytes || offset + size !== end) throw fail();
    const directory = read(fd, size, offset), members = new Map();
    let cursor = 0;
    for (let index = 0; index < count; index++) {
      if (cursor + 46 > size || directory.readUInt32LE(cursor) !== 0x02014b50) throw fail();
      const flags = directory.readUInt16LE(cursor + 8), method = directory.readUInt16LE(cursor + 10);
      const compressed = directory.readUInt32LE(cursor + 20), uncompressed = directory.readUInt32LE(cursor + 24);
      const nameLength = directory.readUInt16LE(cursor + 28), extraLength = directory.readUInt16LE(cursor + 30), commentLength = directory.readUInt16LE(cursor + 32);
      const local = directory.readUInt32LE(cursor + 42), next = cursor + 46 + nameLength + extraLength + commentLength;
      if (next > size || !nameLength || nameLength > 4096 || flags & (1 | 0x40 | 0x2000) || ![0, 8].includes(method)
          || [compressed, uncompressed, local].includes(0xffffffff) || local + 30 > offset || directory.readUInt16LE(cursor + 34)) throw fail();
      const nameBytes = directory.subarray(cursor + 46, cursor + 46 + nameLength), name = nameBytes.toString('utf8');
      if (!Buffer.from(name).equals(nameBytes) || name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.includes('\\')
          || /[\x00-\x1f\x7f]/.test(name) || name.split('/').some(part => part === '.' || part === '..') || members.has(name)) throw fail();
      extra(directory.subarray(cursor + 46 + nameLength, cursor + 46 + nameLength + extraLength));
      members.set(name, { nameBytes: Buffer.from(nameBytes), flags, method, compressed, uncompressed, local, crc: directory.readUInt32LE(cursor + 16) });
      cursor = next;
    }
    if (cursor !== size || !sameFile(identity, fstatSync(fd))) throw fail();
    const entries = Object.freeze([...members.keys()]);
    return {
      entries,
      read(name, { maxBytes = 134217728 } = {}) {
        if (!bounded(maxBytes, 1073741824)) throw fail();
        const member = members.get(name);
        if (!member || member.uncompressed > maxBytes || member.compressed > Math.max(maxBytes + 65536, 65536)) throw fail();
        // Reopen only the original path and reject replacement/modification.
        const current = openSync(file, 'r');
        try {
          if (!sameFile(identity, fstatSync(current))) throw fail();
          const local = read(current, 30, member.local), nameLength = local.readUInt16LE(26), extraLength = local.readUInt16LE(28);
          const dataOffset = member.local + 30 + nameLength + extraLength;
          if (local.readUInt32LE(0) !== 0x04034b50 || local.readUInt16LE(6) !== member.flags || local.readUInt16LE(8) !== member.method
              || dataOffset + member.compressed > offset || nameLength !== member.nameBytes.length) throw fail();
          const metadata = read(current, nameLength + extraLength, member.local + 30);
          if (!metadata.subarray(0, nameLength).equals(member.nameBytes)) throw fail();
          extra(metadata.subarray(nameLength));
          if (!(member.flags & 8) && (local.readUInt32LE(14) !== member.crc || local.readUInt32LE(18) !== member.compressed || local.readUInt32LE(22) !== member.uncompressed)) throw fail();
          const compressed = read(current, member.compressed, dataOffset);
          const bytes = member.method === 0 ? compressed : inflateRawSync(compressed, { maxOutputLength: Math.max(1, maxBytes) });
          if (bytes.length !== member.uncompressed || crc32(bytes) !== member.crc || !sameFile(identity, fstatSync(current))) throw fail();
          return bytes;
        } finally { closeSync(current); }
      },
    };
  } finally { closeSync(fd); }
}

export const listZipEntries = (file, options) => openZipArchive(file, options).entries;
export const readZipEntry = (file, name, { maxBytes = 134217728, ...options } = {}) => openZipArchive(file, options).read(name, { maxBytes });
