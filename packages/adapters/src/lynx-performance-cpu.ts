import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { validateAppState } from '../../core/src/app-state.ts';
import type { PerformanceCpuMeasurementLease, PerformanceSnapshotSource } from '../../core/src/performance-context.ts';
import type { RuntimeEventEmitter } from './shared.ts';

// Original app-state operations only. This observes delivered lifecycle events;
// it is not a native foreground epoch or a guarantee about all OS scheduling.
const physical = new Set<object>();
let sequence = 0;
type Invoke = (action: string, input: object) => Promise<unknown>;
export function createLynxCpuMeasurementSource(invoke: Invoke, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>, assertActive: () => void) {
  const owned = new Set<{ retire(): void; close(): Promise<void> }>();
  let disposed = false;
  const active = () => { assertActive(); if (disposed) throw new MizarError('CANCELLED', 'The original CPU observer retired'); };
  const available = () => !!events?.addListener && !!events.removeListener && ['getAppState', 'startAppStateListener', 'stopAppStateListener'].every(name => operations.has(name));
  const sources = { 'android-process': 'android-activity', 'ios-mach': 'ios-scene', 'harmony-hidebug': 'harmony-ability' } as const;
  return {
    async begin(source: PerformanceSnapshotSource): Promise<PerformanceCpuMeasurementLease> {
      await ready; active();
      if (!Object.prototype.hasOwnProperty.call(sources, source) || !available()) throw new MizarError('UNSUPPORTED', 'Actual CPU sampling requires the original application-state observer');
      if (physical.size >= 8) throw new MizarError('RESOURCE_EXHAUSTED', 'Original CPU lifecycle registrations remain owned');
      const subscriptionId = 'cpu-state-' + Date.now().toString(36) + '-' + ++sequence;
      let foreground = false, retired = false, closingRequested = false, attachAttempted = false, startAttempted = false;
      let started: Promise<unknown> | undefined, closing: Promise<void> | undefined;
      const listeners = new Set<() => void>();
      const retire = () => { if (retired) return; retired = true; foreground = false; for (const listener of [...listeners]) { try { listener(); } catch { /* Consumers do not own physical retirement. */ } } listeners.clear(); };
      const accept = (value: unknown) => {
        const state = validateAppState(value);
        if (state.source !== sources[source]) throw new MizarError('SYSTEM_ERROR', 'CPU and lifecycle sources belong to different native owners');
        if (state.state !== 'foreground') retire();
        else if (!retired) foreground = true;
      };
      const receive = (input?: unknown) => {
        try {
          if (Array.isArray(input)) { if (input.length !== 1) return; const item = Object.getOwnPropertyDescriptor(input, '0'); if (!item || !('value' in item)) return; input = item.value; }
          if (!input || typeof input !== 'object') return;
          const id = Object.getOwnPropertyDescriptor(input, 'subscriptionId');
          if (!id || !('value' in id) || id.value !== subscriptionId) return;
          try {
            const packet = sandboxFields(input, ['subscriptionId', 'state', 'source', 'timestamp']);
            if (Object.keys(packet).length !== 4) throw new MizarError('SYSTEM_ERROR', 'Malformed original lifecycle event');
            accept(packet);
          } catch { retire(); }
        } catch { /* Foreign or unreadable subscription IDs are never borrowed. */ }
      };
      const record = { retire, close: (): Promise<void> => {
        // Intentional end of the completed sampling window is not an external
        // lifecycle cancellation. Keep genuine events observable until ACK.
        closingRequested = true; foreground = false;
        if (closing) return closing;
        closing = Promise.resolve().then(async () => {
          await started?.catch(() => {});
          if (startAttempted && await invoke('stopAppStateListener', { subscriptionId }) !== null) throw new MizarError('SYSTEM_ERROR', 'Exact original CPU lifecycle stop was not acknowledged');
          if (attachAttempted) events!.removeListener('MizarAppStateChanged', receive);
          retired = true; listeners.clear();
          owned.delete(record); physical.delete(record);
        });
        return closing;
      } };
      physical.add(record); owned.add(record);
      try {
        attachAttempted = true; events!.addListener('MizarAppStateChanged', receive);
        startAttempted = true; started = invoke('startAppStateListener', { subscriptionId });
        if (await started !== null) throw new MizarError('SYSTEM_ERROR', 'Exact original CPU lifecycle start was not acknowledged');
        active();
        const initial = sandboxFields(await invoke('getAppState', {}), ['state', 'source', 'timestamp']);
        if (Object.keys(initial).length !== 3) throw new MizarError('SYSTEM_ERROR', 'Missing original foreground observation');
        accept(initial); active();
        if (retired || closingRequested || !foreground) throw new MizarError('CANCELLED', 'The CPU sampling window is no longer foreground');
        return Object.freeze({
          source,
          active: () => !disposed && !retired && !closingRequested && foreground,
          onRetire(listener: () => void) {
            if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'A CPU retirement observer is required');
            if (listeners.size >= 16) throw new MizarError('RESOURCE_EXHAUSTED', 'CPU retirement observers are bounded');
            if (disposed || retired || closingRequested) { listener(); return () => {}; }
            listeners.add(listener); return () => { listeners.delete(listener); };
          },
          close: record.close,
        });
      } catch (error) {
        try { await record.close(); }
        catch {
          const failure = new MizarError('SYSTEM_ERROR', 'Original CPU lifecycle retirement is unknown');
          Object.defineProperty(failure, 'physicalPending', { value: true });
          throw failure;
        }
        throw error;
      }
    },
    async dispose() { disposed = true; for (const record of owned) record.retire(); await Promise.all([...owned].map(record => record.close())); },
  };
}
