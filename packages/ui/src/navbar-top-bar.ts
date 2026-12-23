import { computed, inject, provide } from '@mizar/vue';
import type { ComputedRef, InjectionKey } from '@mizar/vue';
import type { WindowInfo, WindowTopBarRegion } from '../../core/src/types.ts';
import { projectNavbarScreenCenterX, projectPaneWindow, projectTopBarRegion } from './pane-layout.ts';
import type { PaneFrame } from './pane-layout.ts';
import { useDesignPx } from './responsive.ts';

const regionKey: InjectionKey<ComputedRef<WindowTopBarRegion | null>> = Symbol('mizar.navbar.top-bar');
const windowKey: InjectionKey<() => WindowInfo | null> = Symbol('mizar.navbar.host-window');
type NavbarTitleGeometry = { width: number; center?: number; occlusions?: WindowInfo['safeAreaOcclusions'] };
const titleGeometryKey: InjectionKey<(() => NavbarTitleGeometry) | null> = Symbol('mizar.navbar.title-geometry');
/** 自定义胶囊标题可复用与默认 Navbar 相同的栏内中线和遮挡坐标。 */
export function useNavbarTitleGeometry() {
  const read = inject(titleGeometryKey, null);
  return computed(() => read?.() ?? null);
}

/** Navigation only. Custom shells supply the measured, pane-local row; never publish it as a safe-area inset. */
export function provideNavbarTopBarRegion(read: () => WindowTopBarRegion | null | undefined, paneWidth?: () => number, screenCenterX?: () => number | undefined, occlusions?: () => WindowInfo['safeAreaOcclusions']) {
  // 弹层或其他没有整窗中线的独立上下文，不继承外层页面的位移。
  const clipped = occlusions && computed(occlusions);
  provide(titleGeometryKey, paneWidth && screenCenterX ? () => ({ width: paneWidth(), center: screenCenterX(), get occlusions() { return clipped?.value; } }) : null);
  provide(regionKey, computed(() => {
    const bar = read();
    if (!bar || ![bar.top, bar.left, bar.right, bar.extent].every(n => Number.isFinite(n) && n >= 0)
      || bar.extent < 44) return null;
    // Centered title + two accessible 44pt control slots must fit even after symmetric edge avoidance.
    if (paneWidth) {
      const width = paneWidth();
      if (!Number.isFinite(width) || width - 2 * Math.max(bar.left, bar.right) < 132) return null;
    }
    return bar;
  }));
}
export function useNavbarTopBarRegion() { return inject(regionKey, computed(() => null)); }

/** 调整对称操作槽之间的标题区内部留白，不平移整行或改变按钮的命中位置。 */
export function useNavbarTitleCenterStyle(readBar: () => WindowTopBarRegion | null) {
  const geometry = inject(titleGeometryKey, null);
  const designPx = geometry ? useDesignPx() : null;
  return (sideWidthRpx = 0, minTitleWidthRpx = 0, rowInsets?: Pick<WindowTopBarRegion, 'left' | 'right'>) => {
    const bar = readBar();
    if (!geometry || !designPx || !bar) return;
    const { width, center } = geometry();
    if (center === undefined || !Number.isFinite(center) || !Number.isFinite(width)) return;
    const edge = Math.max(bar.left, bar.right);
    const { left, right } = rowInsets ?? { left: edge, right: edge };
    const free = width - left - right - 2 * designPx(sideWidthRpx / 2);
    const delta = 2 * center - (width + left - right);
    const inset = Math.min(Math.abs(delta), free - Math.max(44, designPx(minTitleWidthRpx / 2)));
    if (inset > 0) return delta > 0 ? { paddingLeft: inset + 'px', boxSizing: 'border-box' as const }
      : { paddingRight: inset + 'px', boxSizing: 'border-box' as const };
  };
}

export function provideNavbarHostWindow(read: () => WindowInfo | null) { provide(windowKey, read); }
export function providePaneNavbarTopBar(frame: () => PaneFrame | undefined) {
  const read = inject(windowKey, undefined);
  provideNavbarTopBarRegion(() => {
    const w = read?.(), f = frame();
    return w && f ? projectTopBarRegion(w, f) : null;
  }, () => frame()?.width ?? 0, () => {
    const w = read?.(), f = frame();
    return w && f ? projectNavbarScreenCenterX(w, f) : undefined;
  }, () => {
    const w = read?.(), f = frame();
    return w && f ? projectPaneWindow(w, f).safeAreaOcclusions : undefined;
  });
}
