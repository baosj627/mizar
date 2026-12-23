import type { WindowInfo } from '../../core/src/types.ts';

export interface PaneViewport { width: number; height: number }
type PaneViewportHost = Partial<Pick<WindowInfo, 'windowWidth' | 'windowHeight' | 'foldPosture' | 'trailingBarRegion'>>;

const defaultViewport: Readonly<PaneViewport> = Object.freeze({ width: 375, height: 667 });
function validViewport(rect?: Partial<PaneViewport> | null): rect is PaneViewport {
  return typeof rect?.width === 'number' && Number.isFinite(rect.width) && rect.width > 0
    && typeof rect.height === 'number' && Number.isFinite(rect.height) && rect.height > 0;
}

/** Fold posture/Dock and dimensions must come from one receipt. Embedded non-fold shells follow their own measured bounds. */
export function resolvePaneViewport(host?: PaneViewportHost | null, measured?: Partial<PaneViewport> | null,
  fallback: Readonly<PaneViewport> = defaultViewport): Readonly<PaneViewport> {
  const native = { width: host?.windowWidth, height: host?.windowHeight };
  if (validViewport(native) && (host?.foldPosture || host?.trailingBarRegion || !validViewport(measured))) return native;
  return validViewport(measured) ? measured : validViewport(fallback) ? fallback : defaultViewport;
}

/** 展开内屏的正文可以铺满，移动端文字和控件不随内屏无限放大（逻辑点）。 */
export const unfoldedControlMaxWidth = 480;

/** No route or model allow-list: a confirmed wide portrait caps ordinary units for every page. */
export function paneControlWidthLimit(expandedPortrait: boolean, limitOutsideFold = false): number | undefined {
  return expandedPortrait || limitOutsideFold ? unfoldedControlMaxWidth : undefined;
}

export function resolvePaneControlWidth(width: number, expandedPortrait: boolean, limitOutsideFold = false): number {
  return Math.min(width, paneControlWidthLimit(expandedPortrait, limitOutsideFold) ?? width);
}

/** Use the confirmed open inner display; ordinary portrait phones and tablets are not evidence. */
export function shouldUseFullWidthSinglePane(window?: Pick<WindowInfo, 'foldPosture' | 'windowWidth' | 'windowHeight'> | null) {
  return window?.foldPosture === 'fullyOpen' && Number.isFinite(window.windowHeight)
    && window.windowWidth > 0 && window.windowHeight > window.windowWidth;
}
