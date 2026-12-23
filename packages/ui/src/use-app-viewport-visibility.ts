import { computed } from '@mizar/vue';
import { useNativeViewport } from './native-viewport.ts';

declare const __MIZAR_TARGET__: string;

/**
 * App 中暂停常驻区块的离屏动画，不控制组件挂载或业务数据请求。
 * 非 App 直通 visible=true / attrs={}，不声称观察了 H5/小程序可见性。
 * attrs 绑定到一个已有的、具有真实尺寸的 View；不要绑定到每张图片。
 */
export function useAppViewportVisibility(active: () => boolean = () => true,
    options: { resumeAtRetainedPosition?(): boolean } = {}) {
  const native = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx';
  const viewport = native ? useNativeViewport(active, options) : undefined;
  return {
    visible: computed(() => viewport ? viewport.visible.value : true),
    attrs: computed(() => viewport ? {
      ...viewport.attrs.value,
      // 曝光同时考虑 list/scroll-view 等祖先的裁剪，不能只看页面矩形。
      'enable-exposure-ui-clip': true,
      flatten: false,
    } : {}),
  };
}
