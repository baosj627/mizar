import { computed } from '@mizar/vue';
import { useWindowInfo } from '@mizar/ui';

/** Layout follows the shared window provider, including fold / resize events. */
export function useDemoLayout() {
  const info = useWindowInfo();
  const width = computed(() => info.value?.windowWidth ?? 390);
  return { compact: computed(() => width.value < 360), columns: computed(() => width.value < 360 ? 1 : 2) };
}
