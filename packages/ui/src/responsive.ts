import { computed, inject, onUnmounted, provide, shallowRef } from '@mizar/vue';
import type { InjectionKey, Ref } from '@mizar/vue';
import type { PaneFrame } from './pane-layout.ts';
import { useWindowContext } from './window-context.ts';
import type { WindowController } from './window.ts';
import type { WindowInfo } from '../../core/src/types.ts';
import { usePaneFrame } from './pane-context.ts';
import { resolvePaneControlWidth, shouldUseFullWidthSinglePane, unfoldedControlMaxWidth } from './fold-pane.ts';
import { responsiveUnitStyle } from './pane-units.ts';
import { rpxIncludeWidth } from './rpx-value.mjs';

/** Widths are logical px; the include value is in rpx. A design is 750 rpx wide. */
export interface MzResponsiveConfig {
  rpxCalcMaxDeviceWidth?: number;
  rpxCalcBaseDeviceWidth?: number;
  /** 0 disables the full-width exception. */
  rpxCalcIncludeWidth?: number;
}
export const defaultResponsiveConfig = Object.freeze({
  rpxCalcMaxDeviceWidth: 960,
  rpxCalcBaseDeviceWidth: 375,
  rpxCalcIncludeWidth: 750,
});
export function normalizeResponsiveConfig(options: MzResponsiveConfig = {}) {
  const result = { ...defaultResponsiveConfig, ...options };
  for (const key of ['rpxCalcMaxDeviceWidth', 'rpxCalcBaseDeviceWidth'] as const) {
    if (!Number.isFinite(result[key]) || result[key] <= 0) throw new TypeError(key + ' must be a positive logical-pixel width');
  }
  if (!Number.isFinite(result.rpxCalcIncludeWidth) || result.rpxCalcIncludeWidth < 0) throw new TypeError('rpxCalcIncludeWidth must be a non-negative rpx value');
  return Object.freeze(result);
}
const responsiveKey: InjectionKey<Readonly<Required<MzResponsiveConfig>>> = Symbol('mizar.responsive');
const responsiveStyleKey: InjectionKey<Readonly<Ref<Record<string, string>>>> = Symbol('mizar.responsive-style');
type ResponsiveWindow = Readonly<Ref<WindowInfo | null | undefined>>;
const responsiveWindowKey: InjectionKey<ResponsiveWindow> = Symbol('mizar.responsive-window');
/** 子页面和 Portal 使用壳层已接受的同一姿态快照，避免旋转时边算条边读另一块屏的尺寸。 */
export function provideResponsiveWindow(snapshot: ResponsiveWindow) { provide(responsiveWindowKey, snapshot); }
/** 同一份已接受的姿态快照；页面局部的安全区仍由 useWindowInfo 独立投影。 */
export function useResponsiveWindow() { return inject(responsiveWindowKey, undefined); }
export function provideResponsiveStyle(style: Readonly<Ref<Record<string, string>>>) { provide(responsiveStyleKey, style); }
export function useResponsiveContextStyle(): Readonly<Ref<Record<string, string>>> {
  const inherited = inject(responsiveStyleKey, undefined);
  return inherited ?? useResponsiveStyle(usePaneFrame());
}
export function provideResponsiveConfig(options?: MzResponsiveConfig) {
  const policy = normalizeResponsiveConfig(options);
  provide(responsiveKey, policy);
  return policy;
}
export function responsiveStyle(pageWidth: number | undefined, options: MzResponsiveConfig = {}, deviceWidth = pageWidth, expandedPortrait = false): Record<string, string> {
  const config = normalizeResponsiveConfig(options);
  const width = Number.isFinite(pageWidth) && pageWidth! > 0 ? pageWidth! : config.rpxCalcBaseDeviceWidth;
  const physicalWindow = Number.isFinite(deviceWidth) && deviceWidth! > 0 ? deviceWidth! : width;
  // 只有确认展开的竖向内屏才启用；有更窄上限的专用画布仍沿用自己的策略。
  const basis = expandedPortrait && config.rpxCalcMaxDeviceWidth >= unfoldedControlMaxWidth
    ? resolvePaneControlWidth(width, true)
    : physicalWindow > config.rpxCalcMaxDeviceWidth ? config.rpxCalcBaseDeviceWidth : width;
  // Keep precision through rotation/fold changes; never round individual lengths.
  return responsiveUnitStyle(width, basis);
}
/** Actual window subscriptions, not model heuristics or device pixel density. */
export function useResponsiveStyle(frame?: Readonly<Ref<Pick<PaneFrame, 'width'> | undefined>>, controller?: WindowController, policy?: MzResponsiveConfig, windowSnapshot?: ResponsiveWindow) {
  const config = policy ? normalizeResponsiveConfig(policy) : inject(responsiveKey, defaultResponsiveConfig);
  // Vue inject only looks at ancestors, never this setup's own provide calls.
  let info = windowSnapshot ?? inject(responsiveWindowKey, undefined);
  if (!info) {
    const windows = controller ?? useWindowContext();
    const current = shallowRef(windows?.getSnapshot() ?? null);
    const stop = windows?.subscribe(value => { current.value = value; });
    if (stop) onUnmounted(stop);
    info = current;
  }
  return computed(() => responsiveStyle(frame?.value?.width ?? info.value?.windowWidth, config,
    info.value?.windowWidth, shouldUseFullWidthSinglePane(info.value)));
}

/** JS 的几何量与样式表、Portal 和保活帧读取同一对单位；不要按物理屏宽再换算。 */
export function usePaneMetrics() {
  return paneMetricsFromStyle(useResponsiveContextStyle());
}
export function paneMetricsFromStyle(style: Readonly<Ref<Record<string, string>>>) {
  const unit = computed(() => Number.parseFloat(style.value['--mz-rpx-unit']));
  const fullUnit = computed(() => Number.parseFloat(style.value['--mz-rpx-full-unit']));
  const ordinaryWidth = computed(() => unit.value * 750);
  const width = computed(() => fullUnit.value * 750);
  const toOrdinaryPx = (rpx: number) => Number.isFinite(rpx) ? rpx * unit.value : 0;
  const toFullPx = (rpx: number) => Number.isFinite(rpx) ? rpx * fullUnit.value : 0;
  const include = rpxIncludeWidth();
  const toPx = (rpx: number) => include > 0 && Math.abs(rpx) === include ? toFullPx(rpx) : toOrdinaryPx(rpx);
  return { width, ordinaryWidth, unit, fullUnit, toPx, toOrdinaryPx, toFullPx };
}

/** 将 375 设计稿 px 换成当前页面／分栏的逻辑 px；750 基准 rpx 应先除以 2。 */
export function useDesignPx() {
  const style = useResponsiveContextStyle();
  return (designPixels: number) => designPixels * 2 * Number.parseFloat(style.value['--mz-rpx-unit']);
}
