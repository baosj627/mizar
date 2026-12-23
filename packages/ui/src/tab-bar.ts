import type { ComputedRef, InjectionKey } from '@mizar/vue';
import { shouldUseFullWidthSinglePane } from './fold-pane.ts';

/** Wide unfolded portrait uses the bottom edge, not the side Dock. Measurements are logical px,
 * shared with custom bottom-slot renderers so their reserved height matches the hit targets. */
const unfoldedBottomContentHeight = 62;
const compactBottomTabMetrics = {
  contentHeight: 50,
  rowStyle: { height: '50px' },
  iconStyle: { width: '25px', height: '25px' },
  labelStyle: { fontSize: '10.5px', lineHeight: '14px' },
} as const;
const unfoldedBottomTabMetrics = {
  contentHeight: unfoldedBottomContentHeight,
  rowStyle: { height: `${unfoldedBottomContentHeight}px` },
  iconStyle: { width: '34px', height: '34px' },
  labelStyle: { fontSize: '14px', lineHeight: '18px' },
} as const;

export function resolveWideBottomTabMetrics(window: Parameters<typeof shouldUseFullWidthSinglePane>[0]) {
  return window && window.windowWidth >= 540 && shouldUseFullWidthSinglePane(window) ? unfoldedBottomTabMetrics : null;
}

export const wideBottomTabMetricsKey: InjectionKey<ComputedRef<ReturnType<typeof resolveWideBottomTabMetrics>>> =
  Symbol('mizar.tab-bar.unfolded-bottom-metrics');

/** 手机主导航的内容高度与图文尺寸；嵌入页面与自绘底栏共用，不含底部系统避让。 */
export function resolveBottomTabMetrics(window?: Parameters<typeof shouldUseFullWidthSinglePane>[0]) {
  return resolveWideBottomTabMetrics(window) ?? compactBottomTabMetrics;
}

/** Tab bars select application state; they do not own the navigation stack. */
export interface MzTabBarItem {
  value: string;
  label: string;
  icon: string;
  activeIcon?: string;
  disabled?: boolean;
  badge?: string | number;
  redDot?: boolean;
}

export interface MzTabBarProps {
  /** 默认由窗口接管右侧栏；true/false 显式渲染为侧栏/底栏，不再注册。 */
  dock?: boolean;
  /** 仅用于侧栏：独立暖白面板、外层共享面板，或上下分离的玻璃胶囊。 */
  dockSurface?: 'panel' | 'joined' | 'split';
  /** 自绘路由壳的页面键；普通页面从框架上下文获得，无需传入。 */
  dockPageKey?: string;
  /** 仅供自行隔离可见性和输入的保活路由容器：遮挡时保留底栏布局，不保留交互权。 */
  retainBottom?: boolean;
  /** 右侧栏未选中图标的可选模板色，适用于透明底单色素材；默认保留图片原色。 */
  dockInactiveIconColor?: string;
  modelValue: string;
  items: readonly MzTabBarItem[];
  label?: string;
  backgroundColor?: string;
  color?: string;
  selectedColor?: string;
}

export function canSelectTab(item: MzTabBarItem, currentValue: string): boolean {
  return !item.disabled && item.value !== currentValue;
}

/** A zero/empty badge does not represent a pending item. Numeric badges cap at 99+. */
export function formatTabBadge(value: MzTabBarItem['badge']): string {
  if (value === undefined || value === '' || value === 0) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return '';
    return value > 99 ? '99+' : String(Math.floor(value));
  }
  return value;
}
