import { computed } from '@mizar/vue';
import type { PageContext } from '@mizar/vue';
import { usePaneFrame } from './pane-context.ts';
import { useWindowInfo } from './use-window-info.ts';
/** Physical viewport coordinates, projected to the current logical page/pane. */
export function useUiBounds(pageContext?: PageContext) {
  const pane = usePaneFrame(), info = useWindowInfo(pageContext);
  return computed(() => {
    const window = info.value; if (!window) return null;
    const safe = window.safeAreaInsets, left = pane?.value?.left ?? 0, top = pane?.value?.top ?? 0;
    return { left: left + (safe?.left ?? 0), top: top + (safe?.top ?? 0), width: Math.max(0, window.windowWidth - (safe?.left ?? 0) - (safe?.right ?? 0)), height: Math.max(0, window.windowHeight - (safe?.top ?? 0) - (safe?.bottom ?? 0)) };
  });
}
