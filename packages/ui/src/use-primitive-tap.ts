import { getCurrentInstance } from '@mizar/vue';
import type { PropType } from '@mizar/vue';
import { useForwardedTap } from './use-forwarded-tap.ts';
import { useNavigationEvent } from './use-navigation-event.ts';

type TapListener = ((event: any) => unknown) | ((event: any) => unknown)[];
export interface PrimitiveTapProps {
  onTap?: TapListener;
  onTapOnce?: TapListener;
}
export const primitiveTapPropOptions = {
  onTap: [Function, Array] as PropType<TapListener>,
  onTapOnce: [Function, Array] as PropType<TapListener>,
};

/** A native catch must be selected before JS dispatch. Keep the Vue listeners as
 * reactive props: Vue skips renders when only a declared emit listener changes.
 * Vue's own emit still handles arrays, .once, errors and devtools. */
export function usePrimitiveTap(props: Readonly<PrimitiveTapProps>, enabled?: () => boolean, onAccepted?: () => void) {
  const owner = getCurrentInstance()!;
  const navigationEvent = useNavigationEvent();
  function dispatch(event?: unknown) {
    if (enabled && !enabled()) return;
    navigationEvent(() => owner.emit('tap', event));
    onAccepted?.();
  }
  return useForwardedTap(props, dispatch);
}
