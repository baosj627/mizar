import { MizarError } from '../../core/src/errors.ts';
import { validateAppEnter } from '../../core/src/app-enter-validation.mjs';
import type { AppEnterSnapshot } from '../../core/src/app-enter.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
let sequence = 0;
export function createLynxAppEnter(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>) {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const stops = new Set<() => void>(); let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Application entry adapter was disposed'); };
  const canRead = (name: string) => !!caller && typeof bridge?.invoke === 'function' && operations.has(name);
  const canSubscribe = () => canRead('getEnterOptions') && !!events?.addListener && !!events.removeListener && operations.has('startAppEnterListener') && operations.has('stopAppEnterListener');
  const read = async (name: 'getLaunchOptions' | 'getEnterOptions') => {
    active(); await ready; active(); if (!canRead(name)) throw new MizarError('UNSUPPORTED', 'Application entry query is not declared by this host');
    const result = await caller!.call('invoke', [name, '{}']); active();
    try { const value = validateAppEnter(result); if (name === 'getLaunchOptions' && value.kind !== 'launch') throw new Error(); return value; }
    catch { throw new MizarError('SYSTEM_ERROR', 'Invalid application entry receipt', { operation: name }); }
  };
  return {
    capabilities: () => ({ launch: canRead('getLaunchOptions') && !disposed, enter: canRead('getEnterOptions') && !disposed, subscribe: canSubscribe() && !disposed }),
    getLaunchOptions: () => read('getLaunchOptions'), getEnterOptions: () => read('getEnterOptions'),
    async subscribeAppEnter(publish: (value: AppEnterSnapshot) => void) {
      active(); await ready; active(); if (!canSubscribe()) throw new MizarError('UNSUPPORTED', 'Application entry events are not declared by this host');
      if (typeof publish !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Application entry listener must be a function');
      if (stops.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many application entry subscriptions');
      const subscriptionId = `app-enter-${Date.now().toString(36)}-${++sequence}`; let stopped = false;
      const detach = () => { try { bridge!.invoke!('stopAppEnterListener', JSON.stringify({ subscriptionId }), () => {}); } catch { /* Native owner teardown is the final fallback. */ } };
      const receive = (input?: unknown) => {
        if (stopped || disposed) return;
        const packet = Array.isArray(input) ? Object.getOwnPropertyDescriptor(input, '0')?.value : input;
        if (!packet || typeof packet !== 'object' || Array.isArray(packet)) return;
        const owner = Object.getOwnPropertyDescriptor(packet, 'subscriptionId');
        if (!owner || !Object.prototype.hasOwnProperty.call(owner, 'value') || owner.value !== subscriptionId) return;
        try {
          const copy = Object.create(null) as Record<string, unknown>;
          for (const key of Reflect.ownKeys(packet)) {
            if (key === 'subscriptionId') continue;
            const descriptor = Object.getOwnPropertyDescriptor(packet, key);
            if (typeof key !== 'string' || !descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return;
            copy[key] = descriptor.value;
          }
          publish(validateAppEnter(copy));
        } catch { /* No corrupt packet, getter or consumer error leaks entry payloads. */ }
      };
      const stop = () => { if (stopped) return; stopped = true; stops.delete(stop); try { events!.removeListener('MizarAppEntered', receive); } finally { detach(); } };
      try { events!.addListener('MizarAppEntered', receive); stops.add(stop); }
      catch (error) { stop(); throw error; }
      try {
        const result = await caller!.call('invoke', ['startAppEnterListener', JSON.stringify({ subscriptionId })], 5000, detach);
        if (result !== null) throw new MizarError('SYSTEM_ERROR', 'Application entry registration requires its null acknowledgement');
        if (stopped || disposed) { detach(); active(); throw new MizarError('CANCELLED', 'Application entry registration ended'); }
        return stop;
      } catch (error) { stop(); throw error; }
    },
    dispose() { if (disposed) return; disposed = true; for (const stop of [...stops]) { try { stop(); } catch {} } caller?.dispose(); },
  };
}
