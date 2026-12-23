import { MizarError } from '../../core/src/index.ts';
import type { SystemPreferencesSnapshot } from '../../core/src/index.ts';
import { validateSystemPreferences } from '../../core/src/system-preferences-validation.mjs';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
let sequence = 0;
export function createLynxSystemPreferences(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>) {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const stops = new Set<() => void>(); let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'System preferences adapter was disposed'); };
  const readable = () => !disposed && !!caller && typeof bridge?.invoke === 'function' && operations.has('getSystemPreferences');
  const subscribable = () => readable() && !!events?.addListener && !!events.removeListener && operations.has('startSystemPreferencesListener') && operations.has('stopSystemPreferencesListener');
  return {
    capabilities: () => ({ read: readable(), subscribe: subscribable() }),
    async getSystemPreferences() { active(); await ready; active(); if (!readable()) throw new MizarError('UNSUPPORTED', 'System preferences are not declared by this host'); const value = await caller!.call('invoke', ['getSystemPreferences', '{}']); active(); return validateSystemPreferences(value); },
    async subscribeSystemPreferences(publish: (value: SystemPreferencesSnapshot) => void) {
      active(); await ready; active(); if (!subscribable()) throw new MizarError('UNSUPPORTED', 'System preferences events are not declared by this host');
      const subscriptionId = `system-prefs-${Date.now().toString(36)}-${++sequence}`; let stopped = false;
      const detach = () => { try { bridge!.invoke!('stopSystemPreferencesListener', JSON.stringify({ subscriptionId }), () => {}); } catch { /* Native runtime destruction also detaches observers. */ } };
      const receive = (input?: unknown) => {
        const packet = Array.isArray(input) ? input[0] : input;
        if (!packet || typeof packet !== 'object' || stopped || disposed) return;
        const id = Object.getOwnPropertyDescriptor(packet, 'subscriptionId');
        if (!id || !Object.prototype.hasOwnProperty.call(id, 'value') || id.value !== subscriptionId) return;
        try { publish(validateSystemPreferences(packet)); } catch { /* Reject malformed receipts, isolate consumers. */ }
      };
      const stop = () => { if (stopped) return; stopped = true; stops.delete(stop); try { events!.removeListener('MizarSystemPreferencesChanged', receive); } finally { detach(); } };
      events!.addListener('MizarSystemPreferencesChanged', receive); stops.add(stop);
      try { const ack = await caller!.call('invoke', ['startSystemPreferencesListener', JSON.stringify({ subscriptionId })], 5000, detach); if (ack !== null) throw new MizarError('SYSTEM_ERROR', 'Invalid system preferences acknowledgement'); if (stopped || disposed) { stop(); detach(); active(); throw new MizarError('CANCELLED', 'System preferences registration ended'); } return stop; }
      catch (error) { stop(); throw error; }
    },
    dispose() { if (disposed) return; disposed = true; for (const stop of [...stops]) { try { stop(); } catch { /* One emitter failure cannot retain other owners. */ } } caller?.dispose(); },
  };
}
