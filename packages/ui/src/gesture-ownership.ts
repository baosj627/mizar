import { inject, provide } from '@mizar/vue';
import type { InjectionKey } from '@mizar/vue';

// Touch handlers bubble child-first. A nested drag surface claims pointer-down
// before a containing Tabs surface sees it. This never locks native scrolling.
const ancestorInput = Symbol('mizar-gesture-ancestor-input') as InjectionKey<() => void>;
export function useGestureAncestor() { return inject(ancestorInput, undefined); }
export function provideGestureAncestor(claim: () => void) {
  const parent = useGestureAncestor();
  provide(ancestorInput, () => { parent?.(); claim(); });
}
