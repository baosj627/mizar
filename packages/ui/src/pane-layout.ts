import type { SafeAreaInsets, WindowInfo, WindowOcclusionRect, WindowTopBarRegion } from '../../core/src/types.ts';
import { shouldUseFullWidthSinglePane, resolvePaneControlWidth, unfoldedControlMaxWidth } from './fold-pane.ts';
import { resolveTrailingDockLayout } from './trailing-dock-layout.ts';
export { shouldUseFullWidthSinglePane, paneControlWidthLimit, resolvePaneControlWidth, resolvePaneViewport, unfoldedControlMaxWidth, type PaneViewport } from './fold-pane.ts';
export { paneResponsiveStyle } from './pane-units.ts';
export interface PaneRoute { id: string; sourceKey?: string; pane?: 'auto' | 'single' | 'detail' }
export interface PaneOptions {
  enabled?: boolean; minWidth?: number; maxPaneWidth?: number; maxSingleWidth?: number; gap?: number;
  minHeight?: number; minPaneWidth?: number; minContentWidth?: number;
}
/** Mobile-first applications can keep their original single-column/tablet sizing outside the inner display. */
export const mobilePaneOptions: Readonly<PaneOptions> = Object.freeze({
  minWidth: 751, minHeight: 480, minPaneWidth: 320, minContentWidth: 280,
  maxPaneWidth: unfoldedControlMaxWidth, maxSingleWidth: unfoldedControlMaxWidth,
});
export interface PaneFrame { left: number; top: number; width: number; height: number }

/** A single immersive route with two local columns, never a second navigation stack. */
export function innerDisplayPair(window: Pick<WindowInfo, 'windowWidth' | 'windowHeight' | 'foldPosture'>, minColumn = 320) {
  const { windowWidth: w, windowHeight: h } = window;
  if (window.foldPosture !== 'fullyOpen' || !Number.isFinite(w) || !Number.isFinite(h)
    || w <= h || h < 400 || !(minColumn > 0) || w < 2 * minColumn) return null;
  return { primary: { left: 0, top: 0, width: w / 2, height: h },
    secondary: { left: w / 2, top: 0, width: w / 2, height: h } };
}

/** 逻辑 px。导航条、Dock 和系统安全区取并集，避免重复扣掉同一段空间。 */
export function floatingWindowBounds(viewport: { width: number; height: number }, options: {
  insets?: Partial<Record<keyof SafeAreaInsets, string | number>>;
  trailingRail?: number; tabBar?: string | number; header?: number; footer?: number; margin?: number;
} = {}): PaneFrame {
  const px = (value?: string | number) => {
    const n = typeof value === 'string' ? Number.parseFloat(value) : value;
    return n && Number.isFinite(n) && n > 0 ? n : 0;
  };
  const { insets, margin = 12, header = 48, footer = 60 } = options;
  const left = px(insets?.left) + px(margin), top = px(insets?.top) + px(header);
  const right = Math.max(px(insets?.right), px(options.trailingRail)) + px(margin);
  const bottom = Math.max(px(options.tabBar), px(insets?.bottom) + px(footer)) + px(margin);
  return { left, top, width: Math.max(1, px(viewport.width) - left - right), height: Math.max(1, px(viewport.height) - top - bottom) };
}

/** Position a draggable surface inside the caller's safe content bounds. */
export function floatingPaneFrame(bounds: PaneFrame, size: Pick<PaneFrame, 'width' | 'height'>,
  position?: { x: number; y: number }, snap = false): PaneFrame {
  const scale = Math.min(1, bounds.width / size.width, bounds.height / size.height);
  const width = size.width * scale, height = size.height * scale;
  const right = bounds.left + bounds.width - width, bottom = bounds.top + bounds.height - height;
  const x = Math.min(right, Math.max(bounds.left, position?.x ?? right));
  const top = Math.min(bottom, Math.max(bounds.top, position?.y ?? bottom));
  const left = snap ? (x - bounds.left < right - x ? bounds.left : right) : x;
  return { left, top, width, height };
}
export interface PaneLayout { dual: boolean; visibleKeys: string[]; frames: Record<string, PaneFrame>; window: WindowInfo | null; /** 空的详情面板不占路由、不分发生命周期。 */ companionFrame?: PaneFrame }

type SinglePaneWindow = Pick<WindowInfo, 'windowWidth' | 'windowHeight' | 'trailingBarRegion'>
  & { safeAreaInsets?: Pick<SafeAreaInsets, 'left'> | null };

/** 展开的内屏带真实右栏时，保留主栏的左侧阅读起点。普通宽屏仍居中。
 * 只处理限宽单栏的位置，不参与主从路由、页宽或 Dock 是否正在显示的决策。 */
export function resolveSinglePaneLeft(window: SinglePaneWindow | null | undefined, contentWidth: number, paneWidth: number) {
  const slack = Math.max(0, contentWidth - paneWidth);
  if (!Number.isFinite(slack) || slack === 0) return 0;
  const region = window?.trailingBarRegion;
  if (!window || !region) return slack / 2;
  const { windowWidth: w, windowHeight: h } = window;
  // 横向沿用展开判定；内屏旋转后才使用更保守的短边门槛，外屏/普通手机不因此靠左。
  const expanded = w > h ? w >= 2 * 375 + 1 && h >= 480 : w >= 2 * 320 + 1 && h >= 2 * 375 + 1;
  if (!Number.isFinite(w) || !Number.isFinite(h) || !expanded
    || ![region.top, region.bottom, region.right].every(n => Number.isFinite(n) && n >= 0)
    || region.top + region.bottom >= window.windowHeight || region.right >= window.windowWidth
    || (region.extent !== undefined && (!Number.isFinite(region.extent) || region.extent <= 0 || region.extent + region.right > window.windowWidth)))
    return slack / 2;
  const inset = window.safeAreaInsets?.left ?? 0;
  return Math.min(slack, Number.isFinite(inset) ? Math.max(0, inset) : 0);
}

/** 实际占用的 Dock 在双栏之外。空态和详情复用同一右栏，切换时不挤压主栏。 */
export function resolveDockSplitColumns(window: Pick<WindowInfo, 'windowWidth' | 'windowHeight' | 'foldPosture' | 'trailingBarRegion'> | null | undefined, trailingRail: number, gap = 1, openingSplit = false): { left: PaneFrame; right: PaneFrame } | null {
  if (!window?.trailingBarRegion || !Number.isFinite(trailingRail) || trailingRail <= 0 || !Number.isFinite(gap) || gap < 0
    || (window.foldPosture !== undefined && window.foldPosture !== 'fullyOpen' && !(openingSplit && window.foldPosture === 'partiallyOpen'))) return null;
  const { windowWidth: w, windowHeight: h } = window;
  if (w <= h || w < 2 * 375 + 1 || h < 480 || !resolveTrailingDockLayout(window)) return null;
  const width = (w - trailingRail - gap) / 2;
  if (width < 320) return null;
  return { left: { left: 0, top: 0, width, height: h }, right: { left: width + gap, top: 0, width, height: h } };
}

export type PaneGeometryWindow = SinglePaneWindow & Pick<WindowInfo, 'foldPosture'>;
/** Shells supply only route intent. Window/posture and Dock geometry are resolved together here. */
export interface PaneGeometryIntent {
  hasSource?: boolean;
  /** Whether the current master can present an empty companion when no source is displayed. */
  companion?: boolean;
  /** Immersive single pages can request the whole window or a centered mobile surface, without a Dock. */
  immersive?: 'window' | 'centered';
}
export interface PaneGeometry {
  expandedPortrait: boolean; ordinaryWidth: number; dual: boolean;
  primary: PaneFrame; secondary: PaneFrame; companionFrame?: PaneFrame;
}
export function resolvePaneGeometry(window: PaneGeometryWindow, intent: PaneGeometryIntent = {}, options: PaneOptions = {}, trailingBarWidth = 0, openingSplit = false): PaneGeometry {
  const width = window.windowWidth, height = window.windowHeight;
  const expandedPortrait = shouldUseFullWidthSinglePane(window);
  const rail = !expandedPortrait && !intent.immersive && Number.isFinite(trailingBarWidth) && trailingBarWidth > 0
    && width - trailingBarWidth >= (options.minContentWidth ?? 1) ? trailingBarWidth : 0;
  const contentWidth = width - rail;
  const gap = Math.max(0, options.gap ?? 1);
  const canSplit = options.enabled !== false && !intent.immersive && width > height && height >= (options.minHeight ?? 0)
    && contentWidth - gap >= 2 * (options.minPaneWidth ?? 0);
  const dockColumns = canSplit && width >= (options.minWidth ?? 0) && (intent.hasSource || intent.companion)
    ? resolveDockSplitColumns(window, rail, gap, openingSplit) : null;
  const dual = !!intent.hasSource && canSplit && (!!dockColumns || width >= Math.max(720, options.minWidth ?? 960));
  if (dockColumns) {
    return { dual, primary: dockColumns.left, secondary: dockColumns.right, expandedPortrait, ordinaryWidth: dockColumns.left.width,
      ...(!dual ? { companionFrame: dockColumns.right } : {}) };
  }
  const paneWidth = dual ? Math.min((contentWidth - gap) / 2, options.maxPaneWidth ?? 600)
    : expandedPortrait || intent.immersive === 'window' ? width : Math.min(contentWidth, options.maxSingleWidth ?? 860);
  const left = dual ? (contentWidth - paneWidth * 2 - gap) / 2
    : intent.immersive ? (contentWidth - paneWidth) / 2 : resolveSinglePaneLeft(window, contentWidth, paneWidth);
  const frame = (offset: number): PaneFrame => ({ left: offset, top: 0, width: paneWidth, height });
  return { dual, primary: frame(left), secondary: frame(left + paneWidth + gap), expandedPortrait,
    ordinaryWidth: resolvePaneControlWidth(paneWidth, expandedPortrait) };
}

/** Standard router and custom shells use the same geometry without sharing navigation lifecycles. */
export function resolvePaneLayout(stack: readonly PaneRoute[], window: WindowInfo | null, options: PaneOptions = {}, trailingBarWidth = 0, openingSplit = false): PaneLayout {
  const current = stack[stack.length - 1];
  if (!current) return { dual: false, visibleKeys: [], frames: {}, window };
  if (!window) return { dual: false, visibleKeys: [current.id], frames: {}, window: null };
  const source = current.pane !== 'single' && current.sourceKey ? stack.find(entry => entry.id === current.sourceKey && entry.pane !== 'single') : undefined;
  const geometry = resolvePaneGeometry(window, { hasSource: !!source,
    companion: stack.length === 1 && (current.pane ?? 'auto') === 'auto' && !current.sourceKey }, options, trailingBarWidth, openingSplit);
  const frames: Record<string, PaneFrame> = {};
  for (const entry of stack) frames[entry.id] = geometry.primary;
  if (geometry.dual) frames[current.id] = geometry.secondary;
  return { dual: geometry.dual, visibleKeys: geometry.dual && source ? [source.id, current.id] : [current.id], frames, window,
    ...(geometry.companionFrame ? { companionFrame: geometry.companionFrame } : {}) };
}

function validOcclusions(window: WindowInfo): WindowOcclusionRect[] | undefined {
  const rects = window.safeAreaOcclusions;
  if (!Array.isArray(rects) || !rects.every(r => r && [r.left, r.top, r.right, r.bottom].every(Number.isFinite)
    && r.left >= 0 && r.left < r.right && r.right <= window.windowWidth
    && r.top >= 0 && r.top < r.bottom && r.bottom <= window.windowHeight)) return;
  return rects;
}
function intersect(a: WindowOcclusionRect, b: WindowOcclusionRect): WindowOcclusionRect | null {
  const left = Math.max(a.left, b.left), top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right), bottom = Math.min(a.bottom, b.bottom);
  return left < right && top < bottom ? { left, top, right, bottom } : null;
}
function isPortraitContentPane(window: WindowInfo, frame: PaneFrame) {
  return shouldUseFullWidthSinglePane(window) && !!window.safeAreaInsets && frame.top === 0
    && frame.left >= 0 && frame.width > 0 && frame.left + frame.width <= window.windowWidth
    && frame.height === window.windowHeight;
}
/** True only when a reported top obstruction exists and does not intersect this content pane.
 * Geometric evidence alone is not permission to drop the ordinary page's corner inset. */
export function paneAvoidsTopOcclusions(window: WindowInfo, frame: PaneFrame): boolean {
  if (!isPortraitContentPane(window, frame)) return false;
  const band = window.safeAreaInsets?.top;
  if (!band || !Number.isFinite(band) || band > window.windowHeight) return false;
  const topRects = validOcclusions(window)?.filter(r => r.top < band);
  return !!topRects?.length && topRects.every(r => r.left >= frame.left + frame.width || r.right <= frame.left);
}
/** Both page headers and full-window overlays must honor the measured row's lateral bounds. */
function clippedTopBar(window: WindowInfo, frame: PaneFrame): WindowTopBarRegion | null {
  const bar = window.topBarRegion;
  if (!bar || ![bar.left, bar.top, bar.right, bar.extent].every(Number.isFinite)
    || bar.left < 0 || bar.top < 0 || bar.right < 0 || bar.extent <= 0 || bar.top + bar.extent > frame.height) return null;
  const left = Math.max(frame.left, bar.left), right = Math.min(frame.left + frame.width, window.windowWidth - bar.right);
  if (right <= left) return null;
  if (window.safeAreaOcclusions !== undefined) {
    const rects = validOcclusions(window);
    if (!rects || rects.some(r => intersect(r, { left, top: bar.top, right, bottom: bar.top + bar.extent }))) return null;
  }
  return { left: left - frame.left, top: bar.top, right: frame.left + frame.width - right, extent: bar.extent };
}

export function projectTopBarRegion(window: WindowInfo, frame: PaneFrame): WindowTopBarRegion | null {
  return isPortraitContentPane(window, frame) ? clippedTopBar(window, frame) : null;
}

/** 整个竖屏由一页独占时，非对称的实测遮挡只移动按钮，不移动标题中线。 */
export function projectNavbarScreenCenterX(window: WindowInfo, frame: PaneFrame): number | undefined {
  if (shouldUseFullWidthSinglePane(window) && frame.left === 0 && frame.top === 0 && frame.height === window.windowHeight
    && frame.width === window.windowWidth) return window.windowWidth / 2;
}

/** Global overlays cover the Dock: use the actual full-window band, not a fictional page frame. */
export function windowTopBarRegion(window?: WindowInfo | null): WindowTopBarRegion | null {
  if (!window || !shouldUseFullWidthSinglePane(window)) return null;
  return clippedTopBar(window, { left: 0, top: 0, width: window.windowWidth, height: window.windowHeight });
}

/** Project physical-edge insets into a pane; centered panes do not reserve phantom edges. */
export function projectPaneWindow(window: WindowInfo, frame: PaneFrame): WindowInfo {
  const raw = window.safeAreaInsets;
  let safeAreaInsets: SafeAreaInsets | null = null;
  if (raw) safeAreaInsets = {
    top: Math.min(frame.height, Math.max(0, raw.top - frame.top)),
    left: Math.min(frame.width, Math.max(0, raw.left - frame.left)),
    right: Math.min(frame.width, Math.max(0, frame.left + frame.width - (window.windowWidth - raw.right))),
    bottom: Math.min(frame.height, Math.max(0, frame.top + frame.height - (window.windowHeight - raw.bottom))),
  };
  // Never clear a rounded-corner inset just because the status indicator is in the other column.
  if (safeAreaInsets && window.topBarRegion && window.safeAreaOcclusions?.length && paneAvoidsTopOcclusions(window, frame)) {
    const bar = projectTopBarRegion(window, frame);
    if (bar && bar.left === 0 && bar.right === 0) safeAreaInsets.top = Math.min(safeAreaInsets.top, bar.top);
  }
  const frameRect = { left: frame.left, top: frame.top, right: frame.left + frame.width, bottom: frame.top + frame.height };
  const rects = validOcclusions(window)?.flatMap(r => {
    const clipped = intersect(r, frameRect);
    return clipped ? [{ left: clipped.left - frame.left, top: clipped.top - frame.top,
      right: clipped.right - frame.left, bottom: clipped.bottom - frame.top }] : [];
  });
  // A scoped window cannot create its own physical Dock or reuse a host-coordinate top bar.
  const { trailingBarRegion: _dock, foldPosture: _hinge, topBarRegion: _bar, safeAreaOcclusions: _occlusions, ...rest } = window;
  return { ...rest, windowWidth: frame.width, windowHeight: frame.height, safeAreaInsets,
    ...(rects ? { safeAreaOcclusions: rects } : {}) };
}
