import { computed, ref, watch } from '@mizar/vue';
import { FLUID_MOTION } from './motion-profile.ts';
import { useLightMotion, useReducedMotion } from './motion-preference.ts';

const entry = (animationName: string, duration: number) => Object.freeze({
  animationName, animationDuration: duration + 'ms', animationTimingFunction: FLUID_MOTION.settle,
});
const icon = entry('mz-tab-select', FLUID_MOTION.tab);
const panel = entry('mz-tab-enter', FLUID_MOTION.tabContent);

/** Only a known ordinary tab behind a sliding surface can use a temporary Android layer. */
export function cacheSlidingTab(key: string, motion: {
  kind: string; fromKey: string; toKey: string; translationOnly?: boolean; sharedElement?: unknown;
} | null | undefined) {
  return !!motion?.translationOnly && !motion.sharedElement &&
    ((motion.kind === 'push' && motion.fromKey === key) || (motion.kind === 'pop' && motion.toKey === key));
}

export function useTabIconMotion() {
  const reduced = useReducedMotion(), light = useLightMotion();
  return computed(() => reduced.value || light.value ? undefined : icon);
}

/** Only reveal an already retained panel on a real selection change. Never animate
 * the outgoing subtree, first mount, app resume or return from a detail route. */
export function useTabPanelMotion(selected: () => boolean, eligible: () => boolean) {
  const reduced = useReducedMotion(), light = useLightMotion();
  const entering = ref(false);
  watch([selected, () => eligible() && !reduced.value && !light.value], ([active, allowed], [wasActive]) => {
    entering.value = active && !wasActive && allowed;
  });
  return computed(() => entering.value ? panel : undefined);
}
