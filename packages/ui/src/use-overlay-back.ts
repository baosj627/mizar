import { inject, onUnmounted, provide, ref, usePageContext, watch } from '@mizar/vue';
import { overlayBack } from './overlay-back.ts';
import { useTabVisibility } from './tab-visibility.ts';

const priorityKey = 'mizar.ui.private.overlay-back-priority';
export function provideOverlayBackPriority(priority: () => number) { provide(priorityKey, priority); }

/** Visible page surfaces register independently of navigation's asynchronous guard transaction. */
export function useOverlayBack(options: {
  enabled(): boolean;
  dismiss(): void | Promise<void>;
  priority?: () => number;
  onError?: (error: unknown) => void;
}) {
  const page = usePageContext(), tab = useTabVisibility();
  const shown = ref(page.visible), inherited = inject<(() => number) | undefined>(priorityKey, undefined);
  let release: (() => void) | undefined;
  const stop = () => { release?.(); release = undefined; };
  const stopShow = page.on('show', () => { shown.value = true; });
  const stopHide = page.on('hide', () => { shown.value = false; stop(); });
  const stopUnload = page.on('unload', () => { shown.value = false; stop(); });
  const stopWatch = watch(() => options.enabled() && shown.value && (!tab || tab.value), enabled => {
    stop();
    if (enabled) release = overlayBack.register({ dismiss: options.dismiss, priority: options.priority ?? inherited ?? (() => 700), onError: options.onError });
  }, { immediate: true, flush: 'sync' });
  onUnmounted(() => { stop(); stopWatch(); stopShow(); stopHide(); stopUnload(); });
  return stop;
}
