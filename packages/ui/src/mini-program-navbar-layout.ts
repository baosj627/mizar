/** 微信胶囊的窗口逻辑像素位置；只供导航排版，不改写状态栏安全区。 */
export interface MiniProgramNavbarLayout {
  top: number;
  height: number;
  /** 导航行右侧需留给系统胶囊及间距的宽度。 */
  rightInset: number;
  /** 原生宿主保留返回按钮；自定义返回不应再次绘制。 */
  nativeBack?: boolean;
  /** 为原生返回触区预留的布局宽度（不是返回按钮实测矩形）。 */
  leftInset?: number;
}

/** 支付宝透明标题栏：同原生标题共用一行，不把胶囊高度当作标题栏高度。 */
export function resolveAlipayNavbarLayout(width: number, height: number, system: unknown, rectangle: unknown): MiniProgramNavbarLayout | null {
  const capsule = resolveMiniProgramNavbarLayout(width, height, rectangle);
  if (!capsule || !system || typeof system !== 'object') return null;
  const info = system as Record<string, unknown>;
  const top = info.statusBarHeight, rowHeight = info.titleBarHeight;
  if (info.transparentTitle !== true || info.windowWidth !== width || info.windowHeight !== height
      || typeof top !== 'number' || !Number.isFinite(top) || top < 0
      || typeof rowHeight !== 'number' || !Number.isFinite(rowHeight) || rowHeight <= 0
      || top + rowHeight >= height || rowHeight + capsule.rightInset >= width) return null;
  return { top, height: rowHeight, rightInset: capsule.rightInset, nativeBack: true, leftInset: rowHeight };
}

export function resolveMiniProgramNavbarLayout(width: number, height: number, rectangle: unknown): MiniProgramNavbarLayout | null {
  if (!rectangle || typeof rectangle !== 'object') return null;
  const { left, right, top, bottom } = rectangle as Record<string, unknown>;
  if (![width, height, left, right, top, bottom].every(value => typeof value === 'number' && Number.isFinite(value))) return null;
  const x1 = left as number, x2 = right as number, y1 = top as number, y2 = bottom as number;
  if (width <= 0 || height <= 0 || x1 < 0 || x2 <= x1 || x2 > width || y1 < 0 || y2 <= y1 || y2 > height) return null;
  return { top: y1, height: y2 - y1, rightInset: width - x1 + 8 };
}
