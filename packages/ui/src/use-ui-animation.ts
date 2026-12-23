import { computed, onUnmounted, ref, useOptionalPageContext } from '@mizar/vue';
import { useReducedMotion } from './motion-preference.ts';

/** Keep looping UI motion explicit at the renderer boundary and pause cached pages. */
export function useUiAnimation(name: string, duration: number, easing = 'linear') {
  const page = useOptionalPageContext();
  const reduced = useReducedMotion();
  const visible = ref(page?.visible !== false);
  // Buttons also appear in application overlays and standalone previews, where
  // no page context exists. Their animation lifetime follows their own mount.
  const stopHide = page?.on('hide', () => { visible.value = false; });
  const stopShow = page?.on('show', () => { visible.value = true; });
  onUnmounted(() => { stopHide?.(); stopShow?.(); });
  return computed(() => ({
    animationName: name,
    animationDuration: `${duration}ms`,
    animationTimingFunction: easing,
    animationIterationCount: 'infinite',
    animationPlayState: visible.value && !reduced.value ? 'running' : 'paused',
  }));
}
