import { MizarError } from '../../core/src/errors.ts';
import type { WindowControlPort } from '../../core/src/window-control.ts';
import type { RuntimeEventEmitter } from './shared.ts';

/** Existing card event is only an invalidation. The captured native query is
 * the authority; no second bridge caller, geometric inference or sensor. */
export function createLynxOrientationEvents(windowControl: WindowControlPort | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>) {
  let disposed = false; const stops = new Set<() => void>();
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Orientation event adapter retired'); };
  const available = () => !disposed && typeof windowControl?.getScreenOrientation === 'function' && operations.has('getScreenOrientation') && operations.has('subscribeScreenOrientation') && typeof events?.addListener === 'function' && typeof events.removeListener === 'function';
  return {
    available,
    async getScreenOrientation() { active(); await ready; active(); if (!available()) throw new MizarError('UNSUPPORTED', 'Captured orientation event protocol is unavailable'); const value = await windowControl!.getScreenOrientation!({}); active(); return value; },
    async subscribeOrientationInvalidation(notify: () => void): Promise<() => void> {
      active(); if (typeof notify !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Orientation invalidation listener required'); await ready; active();
      if (!available()) throw new MizarError('UNSUPPORTED', 'Captured orientation event protocol is unavailable'); if (stops.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Orientation invalidation limit exceeded');
      let stopped = false;
      const receive = () => { if (!stopped && !disposed) notify(); };
      const stop = () => { if (stopped) return; stopped = true; events!.removeListener('MizarWindowChanged', receive); stops.delete(stop); };
      stops.add(stop); try { events!.addListener('MizarWindowChanged', receive); if (disposed || stopped) { stop(); active(); throw new MizarError('CANCELLED', 'Orientation invalidation registration retired'); } } catch (error) { try { stop(); } catch {} throw error; }
      return stop;
    },
    dispose() { if (disposed) return; disposed = true; for (const stop of [...stops]) try { stop(); } catch { /* Exact original emitter, never a replacement. */ } },
  };
}
