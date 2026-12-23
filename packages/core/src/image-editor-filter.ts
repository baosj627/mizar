import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { snapshotWriteImagePixels } from './image-pixels.ts';
import type { ImagePixelData } from './image-pixels.ts';

export const imageEditorFilterNames = ['grayscale', 'invert', 'sepia', 'brightness', 'contrast'] as const;
export type ImageEditorFilterName = typeof imageEditorFilterNames[number];
export interface ImageEditorFilterSpec { name: ImageEditorFilterName; amount?: number }
export function snapshotImageEditorFilter(input: unknown): ImageEditorFilterSpec {
  let raw: Record<string, unknown>;
  try { if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw 0; raw = sandboxFields(input, ['name', 'amount']); } catch { throw new MizarError('INVALID_ARGUMENT', 'Invalid image filter fields'); }
  if (!imageEditorFilterNames.includes(raw.name as ImageEditorFilterName)) throw new MizarError('UNSUPPORTED', 'This bounded raster filter is not implemented');
  const adjustable = raw.name === 'brightness' || raw.name === 'contrast';
  if (adjustable ? typeof raw.amount !== 'number' || !Number.isFinite(raw.amount) || raw.amount < -1 || raw.amount > 1 : raw.amount !== undefined) throw new MizarError('INVALID_ARGUMENT', 'Brightness/contrast require amount in -1..1; other filters take no amount');
  return Object.freeze({ name: raw.name as ImageEditorFilterName, ...(adjustable ? { amount: raw.amount as number } : {}) });
}
/** Deterministic byte-space sRGB effects, not color-managed/linear-light filters.
 * Copies the actual decoded plane. Never mutates the provider or caller buffer.
 */
export function filterOwnedImagePixels(input: ImagePixelData, spec: ImageEditorFilterSpec, width: number, height: number, check: () => void): ArrayBuffer {
  let raw: Record<string, unknown>;
  try { if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw 0; raw = sandboxFields(input, ['data', 'width', 'height', 'rowStride', 'pixelFormat', 'alphaMode', 'colorSpace', 'origin', 'source']); } catch { throw new MizarError('MEDIA_ERROR', 'Invalid decoded filter plane'); }
  if (raw.width !== width || raw.height !== height || raw.rowStride !== width * 4 || raw.pixelFormat !== 'rgba8' || raw.alphaMode !== 'straight' || raw.colorSpace !== 'srgb' || raw.origin !== 'top-left' || !['android-bitmap', 'ios-coregraphics', 'harmony-pixelmap'].includes(raw.source as string)) throw new MizarError('MEDIA_ERROR', 'Filter plane must match the actual normalized native raster');
  let plane: Uint8Array<ArrayBuffer>;
  try { plane = new Uint8Array(snapshotWriteImagePixels({ data: raw.data, width, height, rowStride: width * 4 }).data); } catch { throw new MizarError('MEDIA_ERROR', 'Filter plane exceeds its bounded RGBA contract'); }
  const byte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  try {
    for (let i = 0; i < plane.length; i += 4) {
      if ((i & 16383) === 0) check();
      if (!plane[i + 3]) continue;
      const r = plane[i], g = plane[i + 1], b = plane[i + 2];
      switch (spec.name) {
        case 'grayscale': { const gray = byte((54 * r + 183 * g + 19 * b) / 256); plane[i] = gray; plane[i + 1] = gray; plane[i + 2] = gray; break; }
        case 'invert': plane[i] = 255 - r; plane[i + 1] = 255 - g; plane[i + 2] = 255 - b; break;
        case 'sepia': plane[i] = byte(.393 * r + .769 * g + .189 * b); plane[i + 1] = byte(.349 * r + .686 * g + .168 * b); plane[i + 2] = byte(.272 * r + .534 * g + .131 * b); break;
        case 'brightness': { const shift = spec.amount! * 255; plane[i] = byte(r + shift); plane[i + 1] = byte(g + shift); plane[i + 2] = byte(b + shift); break; }
        case 'contrast': { const factor = 1 + spec.amount!; plane[i] = byte((r - 127.5) * factor + 127.5); plane[i + 1] = byte((g - 127.5) * factor + 127.5); plane[i + 2] = byte((b - 127.5) * factor + 127.5); break; }
      }
    }
    check(); return plane.buffer;
  } catch (error) { plane.fill(0); throw error; }
}
