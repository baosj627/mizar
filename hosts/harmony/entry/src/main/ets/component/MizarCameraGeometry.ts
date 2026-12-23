export interface CameraFitSize { width: number; height: number }
/** Contain the real oriented camera stream; do not stretch it to the UI box. */
export function fitCameraPreview(width: number, height: number, streamWidth: number, streamHeight: number): CameraFitSize {
  if (![width, height, streamWidth, streamHeight].every((value: number): boolean => Number.isFinite(value) && value > 0)) return { width: 0, height: 0 };
  const scale = Math.min(width / streamWidth, height / streamHeight);
  return { width: Math.min(width, streamWidth * scale), height: Math.min(height, streamHeight * scale) };
}
