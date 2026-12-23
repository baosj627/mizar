import type { Mizar, NavigationProvider } from '../packages/core/src/types.ts';
import type { OverlayController } from '../packages/ui/src/overlays.ts';
import { bindOverlayControllerBack, overlayBack } from '../packages/ui/src/overlay-back.ts';

/** Runtime-wide overlays precede page guards, including a pending confirmation. */
export function withOverlayBackNavigation<T extends NavigationProvider>(navigation: T, registry = overlayBack): T {
  return {
    ...navigation,
    navigateBack(options) {
      if (registry.dismissTop()) return;
      return navigation.navigateBack(options);
    },
  };
}

/** The loaded Bundle owns both the controller and component dismissal entries. */
export function bindRuntimeOverlayBack(overlays: OverlayController, runtime: Pick<Mizar, 'hideLoading'>, registry = overlayBack): () => void {
  let disposed = false;
  const stop = bindOverlayControllerBack(overlays, { hideLoading: leaseId => runtime.hideLoading(leaseId) }, registry);
  return () => {
    if (disposed) return;
    disposed = true; stop(); registry.clear();
  };
}
