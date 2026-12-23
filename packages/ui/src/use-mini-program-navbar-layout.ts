import { computed, shallowRef } from '@mizar/vue';
import type { MiniProgramNavbarLayout } from './mini-program-navbar-layout.ts';
// #ifdef MP
import { onScopeDispose, useOptionalPageContext, watch } from '@mizar/vue';
import Taro from '@tarojs/taro';
import { useWindowInfo } from './use-window-info.ts';
import { resolveMiniProgramNavbarLayout, resolveAlipayNavbarLayout } from './mini-program-navbar-layout.ts';
// #endif

/** 自定义 MzNavbar 与小程序胶囊共用中线；平台无测量接口时不猜测尺寸。 */
export function useMiniProgramNavbarLayout() {
  const layout = shallowRef<MiniProgramNavbarLayout | null>(null);
  // #ifdef MP
  const windowInfo = useWindowInfo();
  let measuredWindow: { width: number; height: number } | null = null;
  function refresh() {
    try {
      // 胶囊与窗口必须来自同一原生坐标系，不能拿缓存或分栏尺寸校验新胶囊。
      const window = typeof Taro.getWindowInfo === 'function' ? Taro.getWindowInfo() : Taro.getSystemInfoSync();
      if (measuredWindow && (measuredWindow.width !== window.windowWidth || measuredWindow.height !== window.windowHeight)) {
        layout.value = null;
        measuredWindow = null;
      }
      const rectangle = Taro.getMenuButtonBoundingClientRect();
      const next = Taro.getEnv?.() === 'ALIPAY'
        ? resolveAlipayNavbarLayout(window.windowWidth, window.windowHeight, Taro.getSystemInfoSync(), rectangle)
        : resolveMiniProgramNavbarLayout(window.windowWidth, window.windowHeight, rectangle);
      if (next) {
        layout.value = next;
        measuredWindow = { width: window.windowWidth, height: window.windowHeight };
      }
    } catch { /* 同一窗口暂时读不到胶囊时保留有效位置，避免导航突然掉到胶囊下方。 */ }
  }
  watch(windowInfo, refresh, { immediate: true });
  const page = useOptionalPageContext();
  const stopShow = page?.on('show', refresh);
  const stopReady = page?.on('ready', refresh);
  onScopeDispose(() => { stopShow?.(); stopReady?.(); });
  // #endif
  return computed(() => layout.value);
}
