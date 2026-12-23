import type { MzAvatarCropRect } from './avatar-cropper.ts';
import { touchCenter, touchSpan } from './interactive-geometry.ts';
import type { UiTouch } from './interactive-geometry.ts';
import type { UiRect } from './use-ui-measurement.ts';
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export function centeredCrop(width: number, height: number, aspectRatio = 1): MzAvatarCropRect {
  const ratio = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const cropWidth = Math.max(1, Math.floor(Math.min(width, height * ratio)));
  const cropHeight = Math.max(1, Math.floor(Math.min(height, width / ratio)));
  return { x: Math.floor((width - cropWidth) / 2), y: Math.floor((height - cropHeight) / 2), width: cropWidth, height: cropHeight };
}
export function moveCrop(rect: MzAvatarCropRect, width: number, height: number, dx: number, dy: number): MzAvatarCropRect {
  const stepX = Math.max(1, Math.round(rect.width / 10)), stepY = Math.max(1, Math.round(rect.height / 10));
  return { ...rect, x: clamp(rect.x + Math.sign(dx) * stepX, 0, width - rect.width), y: clamp(rect.y + Math.sign(dy) * stepY, 0, height - rect.height) };
}
export function zoomCrop(rect: MzAvatarCropRect, width: number, height: number, inward: boolean, maxZoom = 8, aspectRatio = 1): MzAvatarCropRect {
  const limit = Number.isFinite(maxZoom) ? clamp(maxZoom, 1, 16) : 8;
  const maximum = centeredCrop(width, height, aspectRatio);
  const nextWidth = clamp(inward ? Math.floor(rect.width / 1.25) : Math.ceil(rect.width * 1.25), Math.ceil(maximum.width / limit), maximum.width);
  const nextHeight = clamp(Math.round(nextWidth * maximum.height / maximum.width), Math.ceil(maximum.height / limit), maximum.height);
  return { x: clamp(Math.round(rect.x + (rect.width - nextWidth) / 2), 0, width - nextWidth), y: clamp(Math.round(rect.y + (rect.height - nextHeight) / 2), 0, height - nextHeight), width: nextWidth, height: nextHeight };
}
export function checkedCrop(rect: MzAvatarCropRect, width: number, height: number, maxZoom = 8, aspectRatio = 1): MzAvatarCropRect | null {
  if (!rect || ![rect.x, rect.y, rect.width, rect.height, width, height, aspectRatio].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0 || width <= 0 || height <= 0 || aspectRatio <= 0) return null;
  const maximum = centeredCrop(width, height, aspectRatio), limit = Number.isFinite(maxZoom) ? clamp(maxZoom, 1, 16) : 8;
  // Square callers retain strict legacy validation. Other fixed ratios allow
  // the unavoidable one-pixel rounding of an integer original-image region.
  if (aspectRatio === 1 ? rect.width !== rect.height : Math.abs(rect.width * maximum.height - rect.height * maximum.width) > Math.max(maximum.width, maximum.height)) return null;
  const cropWidth = clamp(Math.round(rect.width), Math.ceil(maximum.width / limit), maximum.width);
  const cropHeight = clamp(Math.round(cropWidth * maximum.height / maximum.width), Math.ceil(maximum.height / limit), maximum.height);
  return { x: clamp(Math.round(rect.x), 0, width - cropWidth), y: clamp(Math.round(rect.y), 0, height - cropHeight), width: cropWidth, height: cropHeight };
}
/** Pan moves the image, so original-image crop coordinates move in reverse. */
export function gestureCrop(rect: MzAvatarCropRect, width: number, height: number, box: UiRect, start: UiTouch[], points: UiTouch[], maxZoom = 8, aspectRatio = 1) {
  if (!(box.width > 0) || !(box.height > 0) || start.length !== points.length || !start.length) return null;
  const before = touchCenter(start), now = touchCenter(points), span = touchSpan(start), ratio = span > 0 ? touchSpan(points) / span : 1;
  if (!(ratio > 0) || !Number.isFinite(ratio)) return null;
  const scaled = checkedCrop({ ...rect, width: rect.width / ratio, height: rect.height / ratio }, width, height, maxZoom, aspectRatio); if (!scaled) return null;
  const anchorX = rect.x + (before.x - box.left) / box.width * rect.width, anchorY = rect.y + (before.y - box.top) / box.height * rect.height;
  return checkedCrop({ ...scaled, x: anchorX - (now.x - box.left) / box.width * scaled.width, y: anchorY - (now.y - box.top) / box.height * scaled.height }, width, height, maxZoom, aspectRatio);
}
