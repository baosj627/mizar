import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import type { ScreenReaderEventsPort } from '../../core/src/screen-reader-events.ts';
import type { MizarErrorCode } from '../../core/src/types.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
let ids = 0;
export function createLynxScreenReaderEvents(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>): ScreenReaderEventsPort & { dispose(): Promise<void> } {
  const records = new Set<{ stop(): Promise<void> }>(); let disposed = false, querying = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Original reader event adapter retired'); };
  const available = () => !disposed && typeof bridge?.invoke === 'function' && typeof events?.addListener === 'function' && typeof events.removeListener === 'function' && ['getAccessibilityInfo', 'startScreenReaderListener', 'stopScreenReaderListener'].every(name => operations.has(name));
  const result = (packet: unknown) => { const raw = sandboxFields(packet, ['data', 'error']); if (raw.error !== undefined) { const error = sandboxFields(raw.error, ['code', 'message']); throw new MizarError(typeof error.code === 'string' && ['CANCELLED', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'INVALID_ARGUMENT', 'PERMISSION_DENIED'].includes(error.code) ? error.code as MizarErrorCode : 'SYSTEM_ERROR', 'Reader source did not complete'); } if (!Object.prototype.hasOwnProperty.call(raw, 'data')) throw new MizarError('SYSTEM_ERROR', 'Original reader reply is missing'); return raw.data; };
  const invoke = (action: string, input: object) => new Promise<unknown>((resolve, reject) => {
    try { bridge!.invoke!(action, JSON.stringify(input), packet => {
      try { resolve(result(packet)); }
      catch (error) { reject(error); }
    }); } catch (error) { reject(error); }
  });
  return {
    available,
    async getAccessibilityInfo() {
      await ready; active(); if (!available()) throw new MizarError('UNSUPPORTED', 'Reader query source is not registered'); if (querying) throw new MizarError('RESOURCE_EXHAUSTED', 'Original actual reader query is still in flight');
      querying = true;
      // No logical timeout refunds this native query slot. Only its exact
      // callback confirms settlement, including a callback after disposal.
      return new Promise<unknown>((resolve, reject) => {
        let settled = false;
        try { bridge!.invoke!('getAccessibilityInfo', '{}', packet => {
          if (settled) return; settled = true; querying = false;
          try { active(); resolve(result(packet)); } catch (error) { reject(error); }
        }); } catch (error) { reject(error); /* Invocation may have physically applied: keep slot until actual callback. */ }
      });
    },
    async subscribeScreenReaderInvalidation(notify: () => void) {
      active(); if (typeof notify !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Reader invalidation listener required'); await ready; active(); if (!available()) throw new MizarError('UNSUPPORTED', 'Original reader event operations are missing');
      if (records.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Physical reader subscription quota exceeded');
      const subscriptionId = `reader-${Date.now().toString(36)}-${++ids}`; let stopped = false, sequence = 0, removing: Promise<void> | undefined, started: Promise<unknown> | undefined;
      const receive = (input?: unknown) => {
        if (stopped || disposed) return;
        try { if (Array.isArray(input)) { if (input.length !== 1) return; input = Object.getOwnPropertyDescriptor(input, '0')?.value; } const raw = sandboxFields(input, ['subscriptionId', 'source', 'sequence', 'timestamp']); if (Object.keys(raw).length !== 4 || raw.subscriptionId !== subscriptionId || !['android-accessibility', 'ios-accessibility', 'harmony-accessibility'].includes(raw.source as string) || !Number.isSafeInteger(raw.sequence) || Number(raw.sequence) <= sequence || !Number.isSafeInteger(raw.timestamp) || Number(raw.timestamp) < 0) return; sequence = Number(raw.sequence); notify(); } catch { /* Payloads, including getters, are never reader-state authority. */ }
      };
      const record = { stop: async () => {} };
      const stop = () => {
        stopped = true; if (removing) return removing;
        removing = Promise.resolve().then(async () => { try { await started; } catch {} const raw = await invoke('stopScreenReaderListener', { subscriptionId }); if (raw !== null) throw new MizarError('SYSTEM_ERROR', 'Reader stop needs its actual null acknowledgement'); events!.removeListener('MizarScreenReaderChanged', receive); records.delete(record); });
        return removing;
      };
      record.stop = stop; records.add(record);
      try { events!.addListener('MizarScreenReaderChanged', receive); started = invoke('startScreenReaderListener', { subscriptionId }); const raw = await started; if (raw !== null) throw new MizarError('SYSTEM_ERROR', 'Reader start needs its actual null acknowledgement'); if (disposed || stopped) { void stop().catch(() => {}); throw new MizarError('CANCELLED', 'Reader registration retired'); } return stop; }
      catch (error) { void stop().catch(() => {}); throw error; }
    },
    async dispose() { disposed = true; await Promise.all([...records].map(record => record.stop())); },
  };
}
