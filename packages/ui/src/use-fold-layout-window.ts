import { onScopeDispose, shallowRef, watch } from '@mizar/vue';
import type { WindowInfo } from '../../core/src/types.ts';
import { createFoldLayoutWindow, type FoldPresentation } from './fold-layout-window.ts';
import { useKeyboardContext } from './keyboard-context.ts';

/** Presentation-only: never rewrite the platform's public fold posture or safe area. */
export function useFoldLayoutWindow<T extends WindowInfo>(read: () => T | null, expandedFoldRail: () => boolean = () => false,
  widePhoneRail: () => boolean = () => false) {
  const presentation = shallowRef<FoldPresentation<T>>({ window: null, openingSplit: false });
  const keyboard = useKeyboardContext();
  const owner = createFoldLayoutWindow<T>(value => { presentation.value = value; }, expandedFoldRail, widePhoneRail, keyboard);
  watch([read, expandedFoldRail, widePhoneRail], ([next]) => owner.accept(next), { immediate: true, flush: 'sync' });
  onScopeDispose(owner.dispose);
  return presentation;
}
