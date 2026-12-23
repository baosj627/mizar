import type { ManagedMedia } from '@mizar/core';
/** A manual, fixed-aspect crop region over a borrowed current-runtime image. */
export interface MzImageCropperProps {
  /** The caller keeps the source alive and retains its ownership. */
  source: ManagedMedia;
  /** Width divided by height. Defaults to a square. */
  aspectRatio?: number;
  /** Final image width in pixels; smaller source regions are never enlarged. */
  outputWidth?: number;
  quality?: number;
  format?: 'jpeg' | 'png';
  disabled?: boolean;
  showConfirm?: boolean;
  /** Keep keyboard-accessible direction and zoom controls visible by default. */
  controls?: boolean;
  maxZoom?: number;
  gestures?: boolean;
  timeout?: number;
}
export type { MzAvatarCropRect as MzImageCropRect, MzAvatarCropSnapshot as MzImageCropSnapshot, MzAvatarCropReceipt as MzImageCropReceipt, MzAvatarCropError as MzImageCropError } from './avatar-cropper.ts';
