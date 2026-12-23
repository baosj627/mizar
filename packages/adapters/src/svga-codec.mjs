import { svgaInputBase64Size } from '../../core/src/sandbox-files.mjs';
// Large, validated payloads should not search the whole alphabet per byte.
const decodeTable = new Uint8Array(128);
for (let i = 0; i < 64; i++) decodeTable['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.charCodeAt(i)] = i;
export function svgaBytes(value) {
  const bytes = new Uint8Array(svgaInputBase64Size(value)); let offset = 0;
  for (let index = 0; index < value.length; index += 4) { const bits = (decodeTable[value.charCodeAt(index)] << 18) | (decodeTable[value.charCodeAt(index + 1)] << 12) | (decodeTable[value.charCodeAt(index + 2)] << 6) | decodeTable[value.charCodeAt(index + 3)]; if (offset < bytes.length) bytes[offset++] = bits >>> 16; if (offset < bytes.length) bytes[offset++] = bits >>> 8; if (offset < bytes.length) bytes[offset++] = bits; } return bytes;
}
export function svgaBase64(bytes) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const block = new Uint8Array(4096), chunks = []; let offset = 0;
  for (let index = 0; index < bytes.length; index += 3) {
    const bits = bytes[index] << 16 | (bytes[index + 1] ?? 0) << 8 | (bytes[index + 2] ?? 0);
    block[offset++] = alphabet.charCodeAt(bits >>> 18 & 63);
    block[offset++] = alphabet.charCodeAt(bits >>> 12 & 63);
    block[offset++] = index + 1 < bytes.length ? alphabet.charCodeAt(bits >>> 6 & 63) : 61;
    block[offset++] = index + 2 < bytes.length ? alphabet.charCodeAt(bits & 63) : 61;
    if (offset === block.length) { chunks.push(String.fromCharCode(...block)); offset = 0; }
  }
  if (offset) chunks.push(String.fromCharCode(...block.subarray(0, offset)));
  return chunks.join('');
}
