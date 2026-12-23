import { MizarError } from '../../core/src/index.ts';
import type { PermissionRequestEvent } from '../../core/src/index.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';

/** Native lifecycle only: neither subscription nor cleanup requests a permission. */
export function createLynxPermissionListener(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined,
  ready: Promise<void>, operations: Set<string>, timeout = 5000) {
  const caller = bridge ? createBridgeCaller(bridge, timeout) : undefined;
  const owned = new Set<() => Promise<void>>();
  const owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let sequence = 0, disposed = false;
  const available = () => !disposed && !!caller && typeof bridge?.invoke === 'function' && typeof events?.addListener === 'function'
    && typeof events.removeListener === 'function' && ['startPermissionRequestListener', 'stopPermissionRequestListener'].every(name => operations.has(name));
  return {
    available,
    async subscribe(publish: (event: PermissionRequestEvent) => void): Promise<() => Promise<void>> {
      if (disposed) throw new MizarError('CANCELLED', 'Permission listener adapter was disposed');
      await ready;
      if (disposed) throw new MizarError('CANCELLED', 'Permission listener adapter was disposed');
      if (!available()) throw new MizarError('UNSUPPORTED', 'Android permission request events are not declared by this host');
      if (owned.size >= 16) throw new MizarError('RESOURCE_EXHAUSTED', 'Permission event subscriptions exceed their owner budget');
      const subscriptionId = `permission-${owner}-${++sequence}`;
      let stopped = false, stopPromise: Promise<void> | undefined;
      const receive = (value?: unknown) => {
        const packet = (Array.isArray(value) ? value[0] : value) as Record<string, unknown> | undefined;
        if (stopped || disposed || !packet || typeof packet !== 'object' || packet.subscriptionId !== subscriptionId
          || Object.keys(packet).some(key => !['subscriptionId', 'requestId', 'phase', 'permissions'].includes(key))
          || typeof packet.requestId !== 'string' || !/^permission-request-[0-9]{1,20}$/.test(packet.requestId)
          || !['request', 'confirm', 'complete'].includes(String(packet.phase)) || !Array.isArray(packet.permissions)
          || packet.permissions.length > 32 || packet.permissions.some(value => typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_.]{0,159}$/.test(value))) return;
        publish({ phase: packet.phase as PermissionRequestEvent['phase'], permissions: [...packet.permissions] as string[] });
      };
      const stop = (): Promise<void> => {
        if (!stopped) { stopped = true; events!.removeListener('MizarPermissionRequestChanged', receive); }
        if (!stopPromise) stopPromise = caller!.call<{ stopped: true }>('invoke', ['stopPermissionRequestListener', JSON.stringify({ subscriptionId })], timeout)
          .then(receipt => {
            if (!receipt || receipt.stopped !== true) throw new MizarError('SYSTEM_ERROR', 'Permission listener stop was not acknowledged');
            owned.delete(stop);
          }).catch(error => { stopPromise = undefined; throw error; });
        return stopPromise;
      };
      events!.addListener('MizarPermissionRequestChanged', receive); owned.add(stop);
      try {
        const receipt = await caller!.call<{ subscribed: true }>('invoke', ['startPermissionRequestListener', JSON.stringify({ subscriptionId })], timeout,
          () => { void stop().catch(() => {}); });
        if (!receipt || receipt.subscribed !== true) throw new MizarError('SYSTEM_ERROR', 'Permission event source did not acknowledge registration');
        if (stopped || disposed) { void stop().catch(() => {}); throw new MizarError('CANCELLED', 'Permission listener adapter was disposed'); }
        return stop;
      } catch (error) { void stop().catch(() => {}); throw error; }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const stop of [...owned]) void stop().catch(() => {});
      caller?.dispose(); // Actual MizarRuntime disposal removes native subscriptions too.
    },
  };
}
