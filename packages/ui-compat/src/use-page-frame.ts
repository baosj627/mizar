import { computed, ref, watch, onMounted, onBeforeUnmount, nextTick, createPageContext, providePageContext } from '@mizar/vue';
import type { PageQuery } from '@mizar/vue';
import type { PaneFrame } from '../../ui/src/pane-layout.ts';
// #ifdef MP
import { usePageContext } from '@mizar/vue';
// #endif
// #ifndef MP
import { provideResponsiveStyle, useResponsiveStyle } from '../../ui/src/responsive.ts';
import { paneResponsiveStyle } from '../../ui/src/pane-units.ts';
import { providePagePortalHost } from '../../ui/src/portal-context.ts';
import { queryLynxRects } from '../../ui/src/primitives/scroll-query.ts';
import { bindWindowControlPage } from '../../core/src/window-control-binding.ts';
// #endif

/** A retained Lynx frame owns its query, visible lifetime and inline rpx basis. */
export function useCompatPageFrame(options: {
  key: string; path: string; query: PageQuery; frameId: string; width(): number; visible(): boolean;
  /** Absolute logical window bounds for page portals; nested retained tabs may inherit them. */
  frame?(): PaneFrame | undefined;
  /** Optional design width for controls; full-width rpx always uses the measured frame. */
  ordinaryWidth?(): number;
  /** A presentation shell is not a ready business page. */
  contentReady?(): boolean;
  /** Defer resuming visible work during a transition; hide/unload stay immediate. */
  activationReady?(): boolean;
  /** 仅由需要管理系统栏的最外层页面启用，不能与同一页面的 MzPage 重复绑定。 */
  windowControl?: boolean;
}) {
  // #ifdef MP
  // A physical Taro page already owns its measured responsive/lifecycle context.
  return usePageContext();
  // #endif
  // #ifndef MP
  const context = createPageContext({ key: options.key, path: options.path, query: options.query });
  providePageContext(context); context.emit('load');
  // Only floating surfaces need these coordinates. Regular page safe areas stay physical.
  if (options.frame) providePagePortalHost(computed(options.frame));
  // 默认由框架判定姿态；自定义路由壳也可传入被冻结的转场尺寸，不读另一帧的窗口。
  const ordinaryWidth = options.ordinaryWidth;
  provideResponsiveStyle(ordinaryWidth
    ? computed(() => paneResponsiveStyle(options.width(), ordinaryWidth()))
    : useResponsiveStyle(computed(() => ({ width: options.width() }))));
  const mounted = ref(false), shown = ref(false);
  watch(() => [options.visible(), options.activationReady?.() !== false] as const, ([visible, allowed]) => {
    if (!visible) context.emit('hide');
    else if (allowed) context.emit('show');
    shown.value = context.visible;
  }, { immediate: true });
  if (options.windowControl) {
    const unbind = bindWindowControlPage({
      key: context.key,
      active: () => mounted.value && context.visible && !context.unloaded,
      onRetire: listener => context.on('hide', listener),
    });
    onBeforeUnmount(unbind);
  }
  // 壳与正文常在同批挂载。一次可见期只启动一条测量链，隐藏或撤下正文即作废旧回执。
  const canMeasure = () => mounted.value && shown.value && !context.ready && options.contentReady?.() !== false;
  const stopMeasuring = watch(canMeasure, (enabled, _, cleanup) => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelQuery: (() => void) | undefined;
    const signal = {
      cancelled: false,
      onCancel(callback: () => void) {
        cancelQuery = callback;
        return () => { cancelQuery = undefined; };
      },
    };
    cleanup(() => { signal.cancelled = true; clearTimeout(timer); cancelQuery?.(); });
    const current = () => !signal.cancelled && canMeasure() && options.visible() && context.visible;
    async function measure(attempt = 0) {
      if (!current()) return;
      try {
        const [rect] = await queryLynxRects([options.frameId], signal);
        const bounds = rect as { width?: number; height?: number } | undefined;
        if (bounds && Number(bounds.width) > 0 && Number(bounds.height) > 0) {
          if (current()) {
            stopMeasuring();
            context.emit('ready');
          }
          return;
        }
      } catch { /* 未提交的节点可能暂时查不到。 */ }
      if (current() && attempt < 40) timer = setTimeout(() => void measure(attempt + 1), 120);
    }
    void nextTick(() => void measure());
  });
  onMounted(() => { mounted.value = true; });
  // 子组件卸载时会退订页面事件，必须在拆除子树前通知所有资源持有者。
  onBeforeUnmount(() => { mounted.value = false; context.emit('hide'); context.emit('unload'); });
  return context;
  // #endif
}
