import { MizarError } from './errors.ts';
import { sandboxBase64Size, sandboxDecodeBytes, sandboxUtf8Size } from './sandbox-files.mjs';
import { webViewFields } from './webview-context-validation.mjs';

export const MAX_EDITOR_IMAGE_BYTES = 16384;
export const MAX_EDITOR_IMAGES = 4;
export const MAX_EDITOR_IMAGE_EDGE = 256;
export interface EditorImageEmbedding { base64: string; width: number; height: number; alt: string }

const fail = (output: boolean): never => { throw new MizarError(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT', 'Invalid bounded embedded editor PNG'); };
function crc32(bytes: Uint8Array, start: number, end: number): number {
  let value = 0xffffffff;
  for (let at = start; at < end; at++) {
    value ^= bytes[at]!;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}

/** Structural admission before the actual WebView image decoder. This is not
 * an IDAT inflater or a claim that CRC-valid pixel data will decode. The fixed
 * editing document must still observe the exact image load and dimensions.
 * PNG signature/chunk CRC/order follow https://www.w3.org/TR/png-3/. */
export function editorImage(input: unknown, output = false): EditorImageEmbedding {
  try {
    const raw = webViewFields(input, ['base64', 'width', 'height', 'alt'], output);
    if (Object.keys(raw).length !== 4 || typeof raw.base64 !== 'string' || raw.base64.length > Math.ceil(MAX_EDITOR_IMAGE_BYTES / 3) * 4 ||
        typeof raw.alt !== 'string' || /[\u0000-\u001f\u007f-\u009f]/.test(raw.alt) || sandboxUtf8Size(raw.alt) > 256 ||
        !Number.isSafeInteger(raw.width) || !Number.isSafeInteger(raw.height) || Number(raw.width) < 1 || Number(raw.height) < 1 ||
        Number(raw.width) > MAX_EDITOR_IMAGE_EDGE || Number(raw.height) > MAX_EDITOR_IMAGE_EDGE) return fail(output);
    const size = sandboxBase64Size(raw.base64);
    if (size < 57 || size > MAX_EDITOR_IMAGE_BYTES) return fail(output);
    const bytes = new Uint8Array(sandboxDecodeBytes(raw.base64)), view = new DataView(bytes.buffer);
    if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) return fail(output);
    let at = 8, color = -1, palette = 0, header = false, transparency = false, imageData = false, dataEnded = false, compressedBytes = 0, ended = false;
    while (at + 12 <= bytes.length) {
      const length = view.getUint32(at), body = at + 8, end = body + length;
      if (length > bytes.length - at - 12 || crc32(bytes, at + 4, end) !== view.getUint32(end)) return fail(output);
      const name = String.fromCharCode(bytes[at + 4]!, bytes[at + 5]!, bytes[at + 6]!, bytes[at + 7]!);
      // All names are alphabetic and the PNG reserved bit stays unset. Reject
      // all animation chunks, not merely the optional animation declaration.
      if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(name) || ['acTL', 'fcTL', 'fdAT'].includes(name)) return fail(output);
      if (!header && name !== 'IHDR') return fail(output);
      if (name === 'IHDR') {
        if (header || at !== 8 || length !== 13 || view.getUint32(body) !== raw.width || view.getUint32(body + 4) !== raw.height ||
            bytes[body + 8] !== 8 || ![0, 2, 3, 4, 6].includes(bytes[body + 9]!) || bytes[body + 10] !== 0 || bytes[body + 11] !== 0 || ![0, 1].includes(bytes[body + 12]!)) return fail(output);
        color = bytes[body + 9]!; header = true;
      } else if (name === 'PLTE') {
        if (palette || imageData || transparency || [0, 4].includes(color) || length < 3 || length > 768 || length % 3) return fail(output);
        palette = length / 3;
      } else if (name === 'tRNS') {
        if (transparency || imageData || [4, 6].includes(color)) return fail(output);
        if (color === 3 ? !palette || length < 1 || length > palette : color === 0 ? length !== 2 || view.getUint16(body) > 255 :
            color === 2 ? length !== 6 || view.getUint16(body) > 255 || view.getUint16(body + 2) > 255 || view.getUint16(body + 4) > 255 : true) return fail(output);
        transparency = true;
      } else if (name === 'IDAT') {
        if (dataEnded || color === 3 && !palette) return fail(output);
        imageData = true; compressedBytes += length;
      } else if (name === 'IEND') {
        if (length !== 0 || !imageData || compressedBytes === 0 || end + 4 !== bytes.length) return fail(output);
        ended = true; at = end + 4; break;
      } else {
        if (name[0] === name[0]!.toUpperCase()) return fail(output);
      }
      if (imageData && name !== 'IDAT') dataEnded = true;
      at = end + 4;
    }
    if (!ended || at !== bytes.length) return fail(output);
    return Object.freeze({ base64: raw.base64, width: Number(raw.width), height: Number(raw.height), alt: raw.alt });
  } catch { return fail(output); }
}
