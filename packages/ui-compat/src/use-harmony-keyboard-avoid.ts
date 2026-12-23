import { computed, ref } from '@mizar/vue';
/** Mizar hosts report viewportResized through the keyboard API and own avoid mode.
 * No old MizarUiModule is assumed to exist in a new application identity. */
export function useHarmonyKeyboardAvoidOverride(_isActive: () => boolean) {
  return { supported: false, overridden: ref(false), settled: computed(() => true) };
}
