/** Visual-only scanner geometry. The Scan Kit still receives the entire 3:4 surface. */
export interface MizarScannerLayout {
  headerHeight: number;
  footerHeight: number;
  previewWidth: number;
  previewHeight: number;
  frameSize: number;
  verticalMask: number;
  horizontalMask: number;
  cornerLength: number;
}

export function scannerLayout(width: number, height: number): MizarScannerLayout {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 0;
  const headerHeight = Math.min(56, safeHeight);
  const footerHeight = Math.min(safeHeight <= 420 ? 120 : 148, Math.max(0, safeHeight - headerHeight));
  const availableHeight = Math.max(0, safeHeight - headerHeight - footerHeight);
  const previewWidth = Math.min(safeWidth, availableHeight * 3 / 4);
  const previewHeight = previewWidth * 4 / 3;
  const frameSize = Math.max(0, Math.min(248, previewWidth - 32, previewHeight - 32));
  return {
    headerHeight: headerHeight,
    footerHeight: footerHeight,
    previewWidth: previewWidth,
    previewHeight: previewHeight,
    frameSize: frameSize,
    verticalMask: (previewHeight - frameSize) / 2,
    horizontalMask: (previewWidth - frameSize) / 2,
    cornerLength: Math.min(25, frameSize / 3)
  };
}
