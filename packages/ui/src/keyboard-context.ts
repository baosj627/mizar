import { computed, inject, onUnmounted, provide, ref, shallowRef, usePageContext } from '@mizar/vue';
import type { InjectionKey } from '@mizar/vue';
import { useWindowInfo } from './use-window-info.ts';
import { keyboardInset } from './keyboard.ts';
import type { KeyboardController } from './keyboard.ts';
const keyboardKey: InjectionKey<KeyboardController> = Symbol('mizar.keyboard');
export function provideKeyboardContext(controller: KeyboardController) { provide(keyboardKey, controller); }
export function useKeyboardContext() { return inject(keyboardKey, undefined); }

/** Internal root-overlay geometry. No PageSlot context or stale page ownership. */
export function useOverlayKeyboardInset() {
  const controller = useKeyboardContext();
  const info = shallowRef(controller?.getSnapshot() ?? null);
  const stop = controller?.subscribe(value => { info.value = value; });
  onUnmounted(() => stop?.());
  return computed(() => keyboardInset(info.value, 0, true, true));
}

/** Wire onFocus/onBlur to the portable input; missing host evidence stays unknown. */
export function useKeyboardInset() {
  const controller = useKeyboardContext();
  const info = shallowRef(controller?.getSnapshot() ?? null);
  const page = usePageContext();
  const active = ref(page.visible);
  const focused = ref(false);
  const window = useWindowInfo();
  const stops = [
    page.on('show', () => { active.value = true; info.value = controller?.getSnapshot() ?? null; }),
    page.on('hide', () => { active.value = false; focused.value = false; }),
    page.on('unload', () => { active.value = false; focused.value = false; }),
  ];
  if (controller) stops.push(controller.subscribe(value => { info.value = value; }));
  onUnmounted(() => { for (const stop of stops) stop(); });
  const inset = computed(() => keyboardInset(info.value, window.value?.safeAreaInsets?.bottom ?? 0, active.value, focused.value));
  return {
    info: computed(() => info.value), known: computed(() => info.value !== null), inset,
    style: computed(() => ({ paddingBottom: `${inset.value}px` })),
    onFocus: () => { if (active.value) focused.value = true; },
    onBlur: () => { focused.value = false; },
  };
}
