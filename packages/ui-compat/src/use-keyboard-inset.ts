import { onScopeDispose, ref, watch } from '@mizar/vue';
import { mz } from '@mizar/core';
import { readCompatViewport } from './runtime.ts';
// #ifdef MP-WEIXIN
import { computed } from '@mizar/vue';
import { useKeyboardInset as usePageKeyboard } from '@mizar/ui';
// #endif
export type KeyboardInsetPlatform = 'ios' | 'android' | 'harmony' | 'mp-weixin';
export interface KeyboardInsetOptions { isActive(): boolean; platforms?: readonly KeyboardInsetPlatform[]; onKeyboardShow?(): void }
/** Preserves focus ownership; never raises content when the host already resizes its viewport. */
export function useKeyboardInset(options: KeyboardInsetOptions) {
  // #ifdef MP-WEIXIN
  if (options.platforms?.includes('mp-weixin')) {
    // 微信高度事件可能早于 focus，也可能随后缩窗。复用页面快照，不再按设备 OS 订阅一次。
    const keyboard = usePageKeyboard();
    watch(options.isActive, active => { if (!active) keyboard.onBlur(); }, { flush: 'sync' });
    // 页面使用完整遮挡高度，同时移除自己的底部安全区。已缩窗时 inset 为 0。
    const inset = computed(() => options.isActive() && keyboard.inset.value > 0 ? keyboard.info.value?.height ?? 0 : 0);
    watch(inset, (height, previous) => { if (height > 0 && !previous) options.onKeyboardShow?.(); });
    const onFocus = () => { if (options.isActive()) keyboard.onFocus(); };
    return { inset, onFocus, onBlur: keyboard.onBlur, coversSafeArea: true };
  }
  // #endif
  const inset = ref(0); let focused = false, disposed = false, visible = false; let stop: (() => void) | undefined;
  const allowed: readonly string[] = options.platforms ?? ['ios'];
  const clear = () => { focused = false; visible = false; inset.value = 0; };
  const onFocus = () => { if (!disposed && options.isActive()) focused = true; };
  watch(options.isActive, active => { if (!active) clear(); }, { flush: 'sync' });
  onScopeDispose(() => { disposed = true; clear(); stop?.(); });
  void mz.onKeyboardHeightChange(info => {
    if (disposed || !options.isActive()) { clear(); return; }
    if (!allowed.includes(readCompatViewport().platform.toLowerCase())) return;
    if (!info.height) { inset.value = 0; visible = false; return; }
    if (focused) inset.value = info.viewportResized ? 0 : info.height;
    if (!visible) { visible = true; options.onKeyboardShow?.(); }
  }).then(off => { if (disposed) off(); else stop = off; }).catch(() => {});
  return { inset, onFocus, onBlur: clear, coversSafeArea: true };
}
