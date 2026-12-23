import { MizarError } from '../../core/src/index.ts';
import { validateAppState } from '../../core/src/app-state.ts';
import type { AppStateSnapshot } from '../../core/src/index.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
let sequence = 0;
export function createLynxAppState(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>) {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const stops = new Set<() => void>(); let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Application state adapter was disposed'); };
  const readable = () => !!caller && typeof bridge?.invoke === 'function' && operations.has('getAppState');
  const subscribable = () => readable() && !!events?.addListener && !!events.removeListener && operations.has('startAppStateListener') && operations.has('stopAppStateListener');
  return {
    capabilities: () => ({ read: readable(), subscribe: subscribable() }),
    async getAppState() { active(); await ready; active(); if (!readable()) throw new MizarError('UNSUPPORTED', 'Application state is not declared by this host'); const value = await caller!.call('invoke', ['getAppState', '{}']); active(); return validateAppState(value); },
    async subscribeAppState(publish: (value: AppStateSnapshot) => void) {
      active(); await ready; active(); if (!subscribable()) throw new MizarError('UNSUPPORTED', 'Application lifecycle events are not declared by this host');
      const subscriptionId = `app-state-${Date.now().toString(36)}-${++sequence}`; let stopped = false;
      const detach = () => { try { bridge!.invoke!('stopAppStateListener', JSON.stringify({ subscriptionId }), () => {}); } catch { /* Native owner teardown is the final fallback. */ } };
      const receive = (input?: unknown) => { const packet = (Array.isArray(input) ? input[0] : input) as AppStateSnapshot & { subscriptionId?: string }; if (!stopped && !disposed && packet?.subscriptionId === subscriptionId) { try { publish(validateAppState(packet)); } catch { /* Invalid source packets are never fabricated into foreground. */ } } };
      const stop = () => { if (stopped) return; stopped = true; stops.delete(stop); try { events!.removeListener('MizarAppStateChanged', receive); } finally { detach(); } };
      events!.addListener('MizarAppStateChanged', receive); stops.add(stop);
      try { const ack = await caller!.call('invoke', ['startAppStateListener', JSON.stringify({ subscriptionId })], 5000, detach); if (ack !== null && ack !== undefined) throw new MizarError('SYSTEM_ERROR', 'Invalid application state acknowledgement'); if (stopped || disposed) { stop(); detach(); active(); throw new MizarError('CANCELLED', 'Application state registration ended'); } return stop; }
      catch (error) { stop(); throw error; }
    },
    dispose() { if (disposed) return; disposed = true; for (const stop of [...stops]) stop(); caller?.dispose(); },
  };
}
