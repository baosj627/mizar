import { computed } from '@mizar/vue';
import { innerDisplayPair, paneResponsiveStyle, unfoldedControlMaxWidth } from './pane-layout.ts';
import { usePaneMetrics, useResponsiveWindow } from './responsive.ts';
import { useWindowInfo } from './use-window-info.ts';

export interface AdaptiveSplitLayout {
  split: boolean;
  units: Record<string, string>;
  secondaryBodyHeight: number;
}

/** 页面内双栏，不改变路由栈；已有栏或小窗内不再把物理窗口二等分。 */
export function useAdaptiveSplit(options: {
  disabled?: () => boolean;
  minColumn?: number;
  secondaryHeader?: number;
  safeTop?: () => number;
} = {}) {
  const windowInfo = useWindowInfo();
  const host = useResponsiveWindow();
  const { width, ordinaryWidth } = usePaneMetrics();
  const layout = computed<AdaptiveSplitLayout>(() => {
    const info = windowInfo.value;
    // 标准 Shell 在局部页面窗口去掉了折叠姿态。只借宿主的展开信号，仍按本栏实测尺寸排版。
    const viewport = host?.value ?? info;
    const landscape = viewport && viewport.windowWidth > viewport.windowHeight;
    const pair = !options.disabled?.() && info && landscape && Math.abs(width.value - info.windowWidth) < 1
      ? innerDisplayPair({ windowWidth: info.windowWidth, windowHeight: info.windowHeight, foldPosture: viewport.foldPosture }, options.minColumn) : null;
    const column = pair?.primary.width;
    const safe = options.safeTop?.() ?? info?.safeAreaInsets?.top ?? 0;
    const header = Math.max(Math.max(0, safe) + Math.max(0, options.secondaryHeader ?? 0), info?.trailingBarRegion?.top ?? 0);
    return {
      split: !!pair,
      units: column ? paneResponsiveStyle(column, Math.min(unfoldedControlMaxWidth, column))
        : paneResponsiveStyle(width.value, ordinaryWidth.value),
      secondaryBodyHeight: pair ? Math.max(0, pair.secondary.height - header) : 0
    };
  });
  return { layout, split: computed(() => layout.value.split), windowInfo, ordinaryWidth };
}
