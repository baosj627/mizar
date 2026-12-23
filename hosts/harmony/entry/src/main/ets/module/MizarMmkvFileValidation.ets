// Adapted from Mizar/common/MizarMmkvFileValidation.ets.
// Preserve damaged data instead of letting a recovery strategy clear it.
import { fileIo as fs } from '@kit.CoreFileKit';

const META_SIZE: number = 112;
const CHUNK_SIZE: number = 64 * 1024;
function readExact(fd: number, length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let offset = 0;
  while (offset < length) {
    const part = new ArrayBuffer(length - offset);
    const read = fs.readSync(fd, part);
    if (read <= 0 || read > part.byteLength) throw new Error('MMKV validation short read');
    bytes.set(new Uint8Array(part, 0, read), offset); offset += read;
  }
  return bytes;
}
function readMetadata(path: string): Uint8Array {
  const file = fs.openSync(path, fs.OpenMode.READ_ONLY | fs.OpenMode.NOFOLLOW);
  try {
    if (fs.statSync(file.fd).size < META_SIZE) throw new Error('MMKV metadata truncated');
    return readExact(file.fd, META_SIZE);
  } finally { fs.closeSync(file); }
}
function crcTable(): number[] {
  const values: number[] = [];
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ ((value & 1) !== 0 ? 0xedb88320 : 0);
    values.push(value >>> 0);
  }
  return values;
}
/** MMKV 2.4.2 modern actualSize is in .crc offset 28, not the stale data header.
 * https://github.com/Tencent/MMKV/blob/v2.4.2/Core/MMKV_IO.cpp
 * Chunk-bounded, read-only validation; never repair or truncate either file.
 */
export function isMizarMmkvFileValid(path: string, validateLegacy: () => boolean): boolean {
  let file: fs.File | undefined;
  let valid = false;
  try {
    const metadata = readMetadata(path + '.crc');
    const view = new DataView(metadata.buffer);
    const version = view.getUint32(4, true);
    file = fs.openSync(path, fs.OpenMode.READ_ONLY | fs.OpenMode.NOFOLLOW);
    const fileSize = fs.statSync(file.fd).size;
    if (fileSize < 4 || version > 4) return false;
    if (version < 3) valid = validateLegacy();
    else {
      const actualSize = view.getUint32(28, true);
      if (actualSize > fileSize - 4) return false;
      readExact(file.fd, 4);
      const table = crcTable(); let remaining = actualSize; let crc = 0xffffffff;
      while (remaining > 0) {
        const bytes = readExact(file.fd, Math.min(CHUNK_SIZE, remaining));
        for (let index = 0; index < bytes.length; index += 1) crc = (crc >>> 8) ^ table[(crc ^ bytes[index]) & 0xff];
        remaining -= bytes.length;
      }
      if (((crc ^ 0xffffffff) >>> 0) !== view.getUint32(0, true)) return false;
      const after = readMetadata(path + '.crc');
      for (let index = 0; index < META_SIZE; index += 1) if (after[index] !== metadata[index]) return false;
      valid = fs.statSync(file.fd).size === fileSize;
    }
  } catch (_) { valid = false; }
  finally { try { if (file !== undefined) fs.closeSync(file); } catch (_) { valid = false; } }
  return valid;
}
