import { computed, inject, provide } from '@mizar/vue';
import type { ComputedRef } from '@mizar/vue';
import { useWindowInfo } from './use-window-info.ts';
import type { SafeAreaInsets } from '@mizar/core';
export type SafeAreaEdge = keyof SafeAreaInsets;
const safeAreaConsumedKey = 'mizar.ui.safe-area-consumed';
export function useConsumedSafeArea(): ComputedRef<readonly SafeAreaEdge[]> { return inject<ComputedRef<readonly SafeAreaEdge[]>>(safeAreaConsumedKey, computed(() => [])); }
export function provideConsumedSafeArea(edges: () => readonly SafeAreaEdge[]) { provide(safeAreaConsumedKey, computed(edges)); }

/** Null is explicit unknown; zero CSS padding is not a fabricated measurement. */
export function useSafeArea(edges: readonly SafeAreaEdge[] = ['top', 'right', 'bottom', 'left']) {
  const info = useWindowInfo();
  const insets = computed(() => info.value?.safeAreaInsets ?? null);
  const known = computed(() => insets.value !== null);
  const style = computed(() => Object.fromEntries(edges.map(edge => [`padding${edge[0].toUpperCase()}${edge.slice(1)}`, `${insets.value?.[edge] ?? 0}px`])));
  return { insets, known, style };
}
