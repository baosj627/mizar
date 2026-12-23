import { onScopeDispose, ref, watch } from '@mizar/vue';
import { mz } from '@mizar/core';
import { readCompatViewport } from './runtime.ts';
export type KeyboardInsetPlatform = 'ios' | 'android' | 'harmony';
export interface KeyboardInsetOptions { isActive(): boolean; platforms?: readonly KeyboardInsetPlatform[]; onKeyboardShow?(): void }
/** Preserves focus ownership; never raises content when the host already resizes its viewport. */
export function useKeyboardInset(options: KeyboardInsetOptions) {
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
