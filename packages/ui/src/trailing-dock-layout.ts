import type { WindowInfo } from '../../core/src/types.ts';
import type { ComputedRef, InjectionKey } from '@mizar/vue';
import { shouldUseFullWidthSinglePane } from './fold-pane.ts';

export interface TrailingDockLayout {
  /** 内容可避开的总宽；其余字段用于将 Dock 直接定位在根窗口中，无需再加页面安全距。 */
  railWidth: number; controlWidth: number; top: number; bottom: number; right: number;
  /** 顶部操作组、状态栏与两组间距已预留；旧的手绘布局省略时继续使用紧凑尺寸。 */
  tabRowHeight?: number;
  actionRowHeight?: number;
  /** 同一安全带的可用高度。两组跨越系统遮挡时不提供，不能用底板连接。 */
  continuousHeight?: number;
}
export const dockTabRowHeightKey: InjectionKey<ComputedRef<number>> = Symbol('mizar.dock.tab-row-height');
type MeasuredWindow = Pick<WindowInfo, 'windowWidth' | 'windowHeight' | 'trailingBarRegion' | 'foldPosture'>
  & Partial<Pick<WindowInfo, 'safeAreaInsets' | 'safeAreaOcclusions'>>;
// 布局预算与实际控件复用同一组逻辑尺寸，尤其不要因多了文字而误判短屏可容纳的页签数。
export const trailingDockMetrics = { controlWidth: 58, tabHeight: 56, minTabHeight: 52, maxTabHeight: 62, actionHeight: 48, minActionHeight: 44, groupInset: 4, groupGap: 12 } as const;
const edgeGap = 8;
type Band = { start: number; end: number };

// 使用窗口坐标做区间差集：同一系统占位即使同时出现在边距和矩形里，也只避让一次。
function freeBands(info: MeasuredWindow, left: number, right: number, start: number, end: number): Band[] {
  const rects = info.safeAreaOcclusions;
  if (end <= start) return [];
  if (rects === undefined) return [{ start, end }];
  if (!Array.isArray(rects)) return [];
  const blocked: Band[] = [];
  for (const rect of rects) {
    if (!rect || ![rect.left, rect.top, rect.right, rect.bottom].every(Number.isFinite)
      || rect.left < 0 || rect.top < 0 || rect.right > info.windowWidth || rect.bottom > info.windowHeight
      || rect.left >= rect.right || rect.top >= rect.bottom) return [];
    if (rect.left >= right || rect.right <= left) continue;
    const from = Math.max(start, Math.floor(rect.top) - edgeGap), to = Math.min(end, Math.ceil(rect.bottom) + edgeGap);
    if (from < to) blocked.push({ start: from, end: to });
  }
  blocked.sort((a, b) => a.start - b.start);
  const free: Band[] = [];
  let cursor = start;
  for (const band of blocked) {
    if (band.start > cursor) free.push({ start: cursor, end: band.start });
    cursor = Math.max(cursor, band.end);
  }
  if (cursor < end) free.push({ start: cursor, end });
  return free;
}
/** The open portrait inner display uses horizontal navigation, even on hosts
 * that still publish a right bar during rotation. Other poses require a measured rail. */
export function resolveTrailingDockRegion(info: MeasuredWindow | null | undefined): WindowInfo['trailingBarRegion'] {
  return shouldUseFullWidthSinglePane(info) ? undefined : info?.trailingBarRegion;
}
/** 每个操作至少占 44pt；空间不足时保留底栏/页内操作，绝不与系统和软键盘抢空间。 */
export function resolveTrailingDockLayout(info: MeasuredWindow | null | undefined, options: { tabCount?: number; actionCount?: number; keyboardHeight?: number } = {}): TrailingDockLayout | null {
  const region = resolveTrailingDockRegion(info);
  if (!info || !region) return null;
  const { windowWidth: w, windowHeight: h } = info;
  const { tabCount = 0, actionCount = 0 } = options;
  if (![w, h, region.top, region.bottom, region.right].every(n => Number.isFinite(n) && n >= 0)
    || ![tabCount, actionCount].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
  const { controlWidth, tabHeight, minTabHeight, maxTabHeight, actionHeight, minActionHeight, groupInset, groupGap } = trailingDockMetrics;
  // UIKit 已把这一带定位在系统状态图标正下方。额外叠加边距会把整条轴向左推移。
  // 第一版 iOS 基座测量的是 48pt bar；几何中心不变，套新版胶囊时只调整半个宽差。
  // Android/Harmony 未报告系统竖栏宽度且 right=0 时，保留外边距，不贴物理边缘。
  const extent = region.extent ?? 48;
  if (!Number.isFinite(extent) || extent <= 0 || extent > w) return null;
  const right = region.extent === undefined
    ? Math.max(8, region.right + (extent - controlWidth) / 2)
    : Math.max(0, region.right + (extent - controlWidth) / 2);
  const keyboard = options.keyboardHeight;
  const start = Math.ceil(region.top) + edgeGap, end = h - Math.ceil(Math.max(region.bottom, Number.isFinite(keyboard) ? keyboard! : 0)) - edgeGap;
  const railWidth = right + controlWidth + edgeGap;
  if (w - railWidth < 280) return null;
  const bands = freeBands(info, w - right - controlWidth, w - right, start, end);
  if (!bands.length) return null;
  // 工具组靠上、页签组靠下；系统占位可以位于两个胶囊之间，但每个胶囊自身必须完整可用。
  for (let actionRowHeight: number = actionHeight; actionRowHeight >= (actionCount ? minActionHeight : actionHeight); actionRowHeight--) {
    const toolsHeight = actionCount ? actionCount * actionRowHeight + 2 * groupInset : 0;
    const first = bands.find(b => b.end - b.start >= (toolsHeight || minActionHeight));
    if (!first) continue;
    const top = first.start;
    if (!tabCount) return { railWidth, controlWidth, right, top, bottom: h - bands[bands.length - 1]!.end, tabRowHeight: tabHeight, actionRowHeight };
    const afterTools = top + toolsHeight + (actionCount ? groupGap : 0);
    let bestHeight = 0, bestEnd = 0;
    for (const band of bands) {
      const room = band.end - Math.max(band.start, afterTools) - 2 * groupInset;
      const row = Math.min(maxTabHeight, Math.floor(room / tabCount));
      if (row >= minTabHeight && row >= bestHeight) { bestHeight = row; bestEnd = band.end; }
    }
    if (bestHeight) {
      const result: TrailingDockLayout = { railWidth, controlWidth, right, top, bottom: h - bestEnd, tabRowHeight: bestHeight, actionRowHeight };
      if (bestEnd === first.end) result.continuousHeight = bestEnd - top;
      return result;
    }
  }
  return null;
}
