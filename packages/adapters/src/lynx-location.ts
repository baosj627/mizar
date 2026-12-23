import { MizarError, normalizeMizarError } from '../../core/src/index.ts';
import { locationOptions, validateLocation } from '../../core/src/location.ts';
import type { LocationInfo, LocationOptions, LocationListener, LocationWatchOptions, LocationUnsubscribe } from '../../core/src/index.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';

export function createLynxLocation(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>) {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const owned = new Set<() => void>();
  const owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let sequence = 0; let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Location adapter was disposed'); };
  const detached = (action: string, payload: object) => { try { bridge?.invoke?.(action, JSON.stringify(payload), () => undefined); } catch { /* Native lifecycle cleanup remains authoritative. */ } };
  const errorPacket = (value: { code?: string; message?: string }) => new MizarError(['CANCELLED', 'TIMEOUT', 'PERMISSION_DENIED', 'UNSUPPORTED'].includes(value.code ?? '') ? value.code as 'CANCELLED' | 'TIMEOUT' | 'PERMISSION_DENIED' | 'UNSUPPORTED' : 'SYSTEM_ERROR', value.message ?? 'Location failed');
  return {
    async getLocation(input: LocationOptions = {}): Promise<LocationInfo> {
      active(); const options = locationOptions(input); await ready; active();
      if (!operations.has('getLocation')) throw new MizarError('UNSUPPORTED', 'getLocation is not declared by this host');
      return new Promise<LocationInfo>((resolve, reject) => {
        const requestId = `location-${owner}-${++sequence}`; let settled = false;
        const release = () => detached('cancelLocationRequest', { requestId });
        const cleanup = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', cancel); owned.delete(cancel); };
        const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); release(); reject(normalizeMizarError(error, 'SYSTEM_ERROR', 'getLocation')); };
        const cancel = () => fail(new MizarError('CANCELLED', 'Location acquisition was cancelled'));
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Location acquisition timed out')), options.timeout);
        owned.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); return; }
        caller!.call<LocationInfo>('invoke', ['getLocation', JSON.stringify({ requestId, accuracy: options.accuracy, timeout: options.timeout })], options.timeout + 1000, release).then(value => {
          if (settled) { release(); return; }
          try { const result = validateLocation(value); settled = true; cleanup(); resolve(result); } catch (error) { fail(error); }
        }, fail);
      });
    },
    async watchLocation(listener: LocationListener, input: LocationWatchOptions = {}): Promise<LocationUnsubscribe> {
      active(); const options = locationOptions(input); await ready; active();
      if (!operations.has('watchLocation') || !events?.addListener || !events.removeListener) throw new MizarError('UNSUPPORTED', 'Location events are not declared by this host');
      return new Promise<LocationUnsubscribe>((resolve, reject) => {
        const subscriptionId = `location-${owner}-${++sequence}`;
        let stopped = false; let acknowledged = false; let established = false; let registrationResolved = false; let first: LocationInfo | undefined;
        const release = () => detached('unwatchLocation', { subscriptionId });
        const stop = () => {
          if (stopped) return;
          stopped = true; clearTimeout(timer); owned.delete(cancel); options.signal?.removeEventListener('abort', cancel);
          events.removeListener('MizarLocationChanged', receive); release();
        };
        const fail = (cause: unknown) => {
          if (stopped) return;
          const error = normalizeMizarError(cause, 'SYSTEM_ERROR', 'watchLocation'); stop();
          if (!registrationResolved) reject(error); else { try { Promise.resolve(input.onError?.(error)).catch(() => {}); } catch { /* Isolate consumer callback errors. */ } }
        };
        const cancel = () => fail(new MizarError('CANCELLED', 'Location watch was cancelled'));
        const deliver = (value: LocationInfo) => { try { Promise.resolve(listener({ ...value })).catch(() => {}); } catch { /* Isolate consumer callback errors. */ } };
        const establish = () => {
          if (stopped || established || !acknowledged || !first) return;
          established = true; clearTimeout(timer); deliver(first);
          if (stopped) reject(new MizarError('CANCELLED', 'Location watch was cancelled')); else { registrationResolved = true; resolve(stop); }
        };
        const receive = (value?: unknown) => {
          const packet = (Array.isArray(value) ? value[0] : value) as { subscriptionId?: string; location?: LocationInfo; error?: { code?: string; message?: string } } | undefined;
          if (stopped || packet?.subscriptionId !== subscriptionId) return;
          if (packet.error) { fail(errorPacket(packet.error)); return; }
          try { const location = validateLocation(packet.location); if (established) deliver(location); else { first = location; establish(); } } catch (error) { fail(error); }
        };
        const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Initial location acquisition timed out')), options.timeout);
        owned.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        if (options.signal?.aborted) { cancel(); return; }
        events.addListener('MizarLocationChanged', receive);
        caller!.call('invoke', ['watchLocation', JSON.stringify({ subscriptionId, accuracy: options.accuracy, timeout: options.timeout })], options.timeout + 1000, release).then(() => {
          if (stopped) { release(); return; }
          acknowledged = true; establish();
        }, fail);
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...owned]) cancel(); caller?.dispose(); },
  };
}
