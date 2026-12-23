import type { MizarRuntimeBridge, RuntimeReply } from '../../packages/adapters/src/shared.ts';
import type { OverlayController } from '../../packages/ui/src/overlays.ts';

/** Internal first-content handshake; no business API or OTA boot confirmation. */
export function createStartupHandoff(options: {
  native: boolean;
  overlays: Pick<OverlayController, 'subscribe' | 'isLaunchReady' | 'releaseLaunchPresentation'>;
  bridge(): MizarRuntimeBridge | undefined;
  active(): boolean;
  warn(code: string): void;
}) {
  let disposed = false, layoutReady = false, dispatched = false, acknowledged = false, released = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let stop: (() => void) | undefined;
  const clear = () => { if (timeout !== undefined) clearTimeout(timeout); timeout = undefined; };
  function check() {
    if (disposed || released || !layoutReady || !options.active() || !options.overlays.isLaunchReady()) return;
    if (acknowledged) {
      released = true;
      clear(); stop?.(); stop = undefined;
      options.overlays.releaseLaunchPresentation();
      return;
    }
    if (dispatched) return;
    dispatched = true;
    const bridge = options.native ? options.bridge() : undefined;
    if (!bridge?.invoke) { acknowledged = true; check(); return; }
    let replied = false;
    const finish = (reply: RuntimeReply) => {
      if (disposed || replied) return;
      replied = true; clear();
      // Older bases do not have this internal handshake. Keep them usable;
      // only a rebuilt host can prevent their native empty-frame interval.
      const code = reply?.error?.code;
      if (code && code !== 'UNSUPPORTED' && code !== 'CANCELLED') options.warn(code);
      acknowledged = true;
      check();
    };
    timeout = setTimeout(() => finish({ error: { code: 'TIMEOUT' } }), 12000);
    try { bridge.invoke('reportStartupReady', '{}', finish); }
    catch (error) { finish({ error: { code: (error as { code?: string })?.code ?? 'SYSTEM_ERROR' } }); }
  }
  stop = options.overlays.subscribe(check);
  return {
    ready() { if (!disposed) { layoutReady = true; check(); } },
    visibilityChanged: check,
    dispose() { if (disposed) return; disposed = true; clear(); stop?.(); stop = undefined; },
  };
}
