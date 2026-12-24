import { inflate, deflate, constants } from 'node:zlib';
import { promisify } from 'node:util';

export const PNG_MAX_INPUT_BYTES = 32 * 1024 * 1024;
export const PNG_MAX_INFLATED_BYTES = 64 * 1024 * 1024;
const MAX_CHUNKS = 8192;
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const unzip = promisify(inflate), zip = promisify(deflate);
const crcTable = new Uint32Array(256);
for (let index = 0; index < 256; index++) {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ crc >>> 1 : crc >>> 1;
  crcTable[index] = crc >>> 0;
}
const crc32 = bytes => {
  let crc = 0xffffffff;
  for (const value of bytes) crc = crcTable[(crc ^ value) & 255] ^ crc >>> 8;
  return (crc ^ 0xffffffff) >>> 0;
};
const invalid = () => Object.assign(new Error('Invalid PNG structure'), { reason: 'invalid-png' });
const limited = () => Object.assign(new Error('PNG exceeds lossless compression budget'), { reason: 'limit' });

function scanlines(width, height, depth, color, interlace) {
  const bits = BigInt(depth * ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 })[color]);
  const passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
  let bytes = 0n;
  const rows = [];
  for (const [x, y, dx, dy] of passes) {
    const columns = Math.max(0, Math.ceil((width - x) / dx)), count = Math.max(0, Math.ceil((height - y) / dy));
    if (!columns || !count) continue;
    const stride = (BigInt(columns) * bits + 7n) / 8n + 1n;
    bytes += stride * BigInt(count);
    if (bytes > BigInt(PNG_MAX_INFLATED_BYTES)) throw limited();
    rows.push({ stride: Number(stride), count });
  }
  return { bytes: Number(bytes), rows };
}

export function parsePng(input) {
  if (input.length > PNG_MAX_INPUT_BYTES) throw limited();
  if (input.length < 8 || !input.subarray(0, 8).equals(SIGNATURE)) throw invalid();
  const chunks = [];
  let offset = 8, header, layout, dataStarted = false, dataEnded = false, end = false, palette = false, animated = false;
  let idatBytes = 0, idatEncodedBytes = 0;
  for (let count = 0; offset < input.length; count++) {
    if (count >= MAX_CHUNKS) throw limited();
    if (input.length - offset < 12) throw invalid();
    const length = input.readUInt32BE(offset);
    if (length > PNG_MAX_INPUT_BYTES || length > input.length - offset - 12) throw invalid();
    const typeBytes = input.subarray(offset + 4, offset + 8);
    const type = typeBytes.toString('ascii'), data = input.subarray(offset + 8, offset + 8 + length);
    if (!typeBytes.every(value => value >= 65 && value <= 90 || value >= 97 && value <= 122) || !/^[A-Z]$/.test(type[2])
        || crc32(input.subarray(offset + 4, offset + 8 + length)) !== input.readUInt32BE(offset + 8 + length)) throw invalid();
    const raw = input.subarray(offset, offset + length + 12);
    if (!count && type !== 'IHDR') throw invalid();
    if (type === 'IHDR') {
      if (count || length !== 13) throw invalid();
      const width = data.readUInt32BE(0), height = data.readUInt32BE(4), depth = data[8], color = data[9], interlace = data[12];
      const depths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
      if (!width || !height || width > 0x7fffffff || height > 0x7fffffff || !depths[color]?.includes(depth) || data[10] || data[11] || interlace > 1) throw invalid();
      header = { depth, color }; layout = scanlines(width, height, depth, color, interlace);
    } else if (type === 'PLTE') {
      if (palette || dataStarted || !length || length % 3 || length > 768 || [0, 4].includes(header.color)
          || header.color === 3 && length / 3 > 2 ** header.depth) throw invalid();
      palette = true;
    } else if (type === 'IDAT') {
      if (dataEnded || header.color === 3 && !palette) throw invalid();
      dataStarted = true; idatBytes += length; idatEncodedBytes += length + 12;
    } else {
      if (dataStarted) dataEnded = true;
      if (type === 'IEND') {
        if (length || !dataStarted || !idatBytes || offset + 12 !== input.length) throw invalid();
        end = true;
      } else if (/^[A-Z]/.test(type)) throw invalid();
      if (['acTL', 'fcTL', 'fdAT'].includes(type)) animated = true;
    }
    chunks.push({ type, data, raw }); offset += length + 12;
    if (end) break;
  }
  if (!end || !header || !layout) throw invalid();
  return { chunks, layout, idatBytes, idatEncodedBytes, animated };
}

export function pngChunk(type, data) {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length, 0); bytes.write(type, 4, 'ascii'); data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, bytes.length - 4)), bytes.length - 4);
  return bytes;
}

/** Optimize final PNG bytes, never pixels: the complete inflated IDAT stream
 * (including scanline filters) and every non-IDAT chunk remain byte-identical.
 * Invalid/large/APNG files are returned unchanged; there is no source-file I/O. */
export async function recompressPngLosslessly(input) {
  if (!Buffer.isBuffer(input)) throw new TypeError('PNG input must be a Buffer');
  const unchanged = reason => ({ bytes: input, changed: false, reason, savedBytes: 0 });
  let png;
  try { png = parsePng(input); }
  catch (error) { return unchanged(error.reason || 'invalid-png'); }
  // Do not change animation framing, sequence numbers or its default image.
  if (png.animated) return unchanged('animated');
  let raw;
  try {
    const compressed = Buffer.concat(png.chunks.filter(item => item.type === 'IDAT').map(item => item.data), png.idatBytes);
    const inflated = await unzip(compressed, { maxOutputLength: png.layout.bytes, info: true });
    raw = inflated.buffer;
    if (raw.length !== png.layout.bytes || inflated.engine.bytesWritten !== compressed.length) return unchanged('invalid-idat');
    let offset = 0;
    for (const pass of png.layout.rows) for (let index = 0; index < pass.count; index++, offset += pass.stride) {
      if (raw[offset] > 4) return unchanged('invalid-idat');
    }
  } catch { return unchanged('invalid-idat'); }
  let compressed;
  try {
    // Enough space to improve the original complete IDAT run, including chunk
    // framing. Abort a non-improving deflate instead of retaining a larger copy.
    const budget = png.idatEncodedBytes - 12 - 1;
    if (budget < 1) return unchanged('not-smaller');
    compressed = await zip(raw, { level: 9, strategy: constants.Z_DEFAULT_STRATEGY, maxOutputLength: budget });
  } catch (error) { return unchanged(error.code === 'ERR_BUFFER_TOO_LARGE' ? 'not-smaller' : 'compression-failed'); }
  const output = [SIGNATURE];
  let replaced = false;
  for (const item of png.chunks) {
    if (item.type !== 'IDAT') output.push(item.raw);
    else if (!replaced) { output.push(pngChunk('IDAT', compressed)); replaced = true; }
  }
  const bytes = Buffer.concat(output);
  if (bytes.length >= input.length) return unchanged('not-smaller');
  return { bytes, changed: true, reason: 'compressed', savedBytes: input.length - bytes.length };
}
