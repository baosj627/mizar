import type { ChooseMediaOptions, ManagedImage, ManagedMedia } from '@mizar/core';
export interface MzAvatarCropperProps {
  /** Borrowed current-runtime image. Caller retains ownership and keeps it alive. */
  source?: ManagedMedia;
  choose?: Pick<ChooseMediaOptions, 'sourceType' | 'timeout'>;
  outputSize?: number;
  format?: 'jpeg' | 'png';
  quality?: number;
  maxZoom?: number;
  timeout?: number;
  disabled?: boolean;
  /** Drag and two-finger pinch enhance, but never replace, the accessible buttons. */
  gestures?: boolean;
}
export interface MzAvatarCropRect { x: number; y: number; width: number; height: number }
export type MzAvatarCropStatus = 'idle' | 'choosing' | 'selected' | 'reading' | 'ready' | 'cropping' | 'error';
export interface MzAvatarCropSnapshot {
  source: ManagedMedia | null;
  info: { width: number; height: number } | null;
  preview: ManagedImage | null;
  rect: MzAvatarCropRect | null;
  result: ManagedImage | null;
  status: MzAvatarCropStatus;
  hidden: boolean;
  disposed: boolean;
  cleanupPending: number;
  /** Present only for the framework's interactive full-screen image editor. */
  rotation?: 0 | 90 | 180 | 270;
  canUndo?: boolean;
  canRotate?: boolean;
}
export interface MzAvatarCropReceipt {
  /** Borrowed until take() succeeds; do not release or retain this snapshot. */
  image: ManagedImage;
  /** Atomically transfer this particular output. Null after transfer/invalidation. */
  take(): ManagedImage | null;
}
export interface MzAvatarCropError { operation: 'choose' | 'read' | 'crop' | 'rotate' | 'release'; error: unknown }
