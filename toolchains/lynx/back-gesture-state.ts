import type { MizarRuntimeBridge } from '../../packages/adapters/src/shared.ts';
import type { ShellNavigation } from '../../packages/ui/src/navigation.ts';
import type { OverlayController } from '../../packages/ui/src/overlays.ts';
import { overlayBack } from '../../packages/ui/src/overlay-back.ts';

/** Internal host handshake. Old hosts keep their existing back behavior. */
export function syncNativeBackGestureState(options: {
  bridge?: MizarRuntimeBridge;
  navigation: Pick<ShellNavigation, 'getSnapshot' | 'subscribe' | 'setBackPreviewBlocked'>;
  overlays: Pick<OverlayController, 'getSnapshot' | 'subscribe'>;
  report?(error: unknown): void;
}): () => void {
  const { bridge, navigation, overlays } = options;
  let disposed = false, supported = false, probed = false, revision = 0;
  let previous: { enabled: boolean; pageKey: string } | undefined;
  const send = (enabled: boolean, pageKey: string) => {
    if (previous?.enabled === enabled && previous.pageKey === pageKey) return;
    previous = { enabled, pageKey };
    const currentRevision = ++revision;
    try {
      bridge!.invoke!('configureBackGesture', JSON.stringify({ enabled, pageKey, revision: currentRevision }), reply => {
        if (!disposed && currentRevision === revision && reply?.error) options.report?.(reply.error);
      });
    } catch (error) { if (!disposed) options.report?.(error); }
  };
  const update = () => {
    if (disposed) return;
    const overlay = overlays.getSnapshot();
    const overlayActive = overlayBack.getSnapshot().active || !!(overlay.modal || overlay.actionSheet || overlay.prompt
      || overlay.loading || overlay.launch || overlay.toast);
    navigation.setBackPreviewBlocked(overlayActive);
    if (!supported) return;
    const state = navigation.getSnapshot();
    // iOS's edge recognizer is also its back input: disabling it for a guard or
    // popup would make that surface impossible to close by swiping. The shell
    // withholds page preview; release still dispatches to the ordinary pipeline.
    const enabled = (state.stack.length > 1 || overlayActive) && !state.layout.dual && state.current.context.visible
      && !state.routeMotion;
    send(enabled, state.current.id);
  };
  const stopNavigation = navigation.subscribe(update);
  const stopOverlays = overlays.subscribe(update);
  const stopOverlayBack = overlayBack.subscribe(update);
  if (bridge?.getCapabilities && bridge.invoke) try {
    bridge.getCapabilities(reply => {
      if (disposed || probed) return;
      probed = true;
      supported = !reply?.error && Array.isArray(reply?.data?.operations)
        && reply.data.operations.includes('configureBackGesture');
      update();
    });
  } catch (error) { options.report?.(error); }
  return () => {
    if (disposed) return;
    disposed = true;
    stopNavigation(); stopOverlays(); stopOverlayBack();
    // A newer revision prevents a queued enable from resurrecting a retired
    // runtime. The native port additionally checks exact view ownership.
    if (supported && previous) send(false, previous.pageKey);
  };
}
