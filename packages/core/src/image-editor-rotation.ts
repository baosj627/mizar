import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { CompositionAffine } from './image-composition-features.ts';

export interface ImageEditorRotationGeometry {
  width: number; height: number;
  compositionWidth: number; compositionHeight: number;
  transform: CompositionAffine;
  copy: boolean; crop: boolean;
}
const boundedCanvas = (width: number, height: number) => {
  if (width > 4096 || height > 4096 || width * height > 8000000) throw new MizarError('RESOURCE_EXHAUSTED', 'Rotation requires an explicit crop into the existing 4096-edge/8MP compositor budget');
};
/** Clockwise image-edge geometry. Exact quarters never go through trig; other
 * angles use a complete transparent, integer-pixel bounding box. A padded
 * intermediate preserves the existing untransformed-layer admission rule.
 * This is geometry only, not a new raster/codec or ownership authority.
 */
export function imageEditorRotationGeometry(input: unknown): Readonly<ImageEditorRotationGeometry> {
  let raw: Record<string, unknown>;
  try { raw = sandboxFields(input, ['width', 'height', 'degrees']); } catch { throw new MizarError('INVALID_ARGUMENT', 'Invalid rotation geometry fields'); }
  const width = raw.width, height = raw.height, degrees = raw.degrees;
  if (typeof width !== 'number' || !Number.isSafeInteger(width) || width < 1 || typeof height !== 'number' || !Number.isSafeInteger(height) || height < 1 || typeof degrees !== 'number' || !Number.isFinite(degrees) || degrees < -360 || degrees > 360) throw new MizarError('INVALID_ARGUMENT', 'Rotation requires positive integer dimensions and finite degrees in -360..360');
  boundedCanvas(width, height);
  const quarter = ((degrees % 360) + 360) % 360;
  let outputWidth = width, outputHeight = height, transform: CompositionAffine;
  const copy = degrees === 0 || degrees === 360 || degrees === -360;
  let exact = true;
  if (copy) transform = [1, 0, 0, 1, 0, 0];
  else if (degrees % 90 === 0 && quarter === 90) { outputWidth = height; outputHeight = width; transform = [0, 1, -1, 0, height, 0]; }
  else if (degrees % 90 === 0 && quarter === 180) transform = [-1, 0, 0, -1, width, height];
  else if (degrees % 90 === 0 && quarter === 270) { outputWidth = height; outputHeight = width; transform = [0, -1, 1, 0, 0, width]; }
  else {
    exact = false;
    // Use the original signed angle: modulo addition could round a tiny
    // negative angle to zero and silently turn it into an identity copy.
    const radians = degrees * Math.PI / 180, cosine = Math.cos(radians), sine = Math.sin(radians);
    const xs = [0, cosine * width, -sine * height, cosine * width - sine * height], ys = [0, sine * width, cosine * height, sine * width + cosine * height];
    const minimumX = Math.min(...xs), minimumY = Math.min(...ys);
    outputWidth = Math.ceil(Math.max(...xs) - minimumX); outputHeight = Math.ceil(Math.max(...ys) - minimumY);
    transform = [cosine, sine, -sine, cosine, minimumX === 0 ? 0 : -minimumX, minimumY === 0 ? 0 : -minimumY];
  }
  boundedCanvas(outputWidth, outputHeight);
  const compositionWidth = exact ? outputWidth : Math.max(width, outputWidth), compositionHeight = exact ? outputHeight : Math.max(height, outputHeight);
  boundedCanvas(compositionWidth, compositionHeight);
  return Object.freeze({ width: outputWidth, height: outputHeight, compositionWidth, compositionHeight, transform: Object.freeze(transform), copy, crop: compositionWidth !== outputWidth || compositionHeight !== outputHeight });
}
