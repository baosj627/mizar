import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { validateMemoryWarning, validateMemoryWarningCapabilities } from '../../core/src/memory-warning.ts';
import type { MemoryWarning, MemoryWarningPort, MemoryWarningUnsubscribe } from '../../core/src/memory-warning.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
let ids = 0;
export function createLynxMemoryWarning(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>): MemoryWarningPort & { dispose(): Promise<void> } {
  const records = new Set<{ stop: MemoryWarningUnsubscribe }>(); let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Memory-warning adapter retired'); };
  const available = () => typeof bridge?.invoke === 'function' && typeof events?.addListener === 'function' && typeof events.removeListener === 'function' && ['getMemoryWarningCapabilities', 'startMemoryWarningListener', 'stopMemoryWarningListener'].every(name => operations.has(name));
  const invoke = (action: string, input: object) => new Promise<unknown>((resolve, reject) => {
    try { bridge!.invoke!(action, JSON.stringify(input), packet => {
      try { const raw = sandboxFields(packet, ['data', 'error']); if (raw.error !== undefined) { const error = sandboxFields(raw.error, ['code', 'message']); throw new MizarError(typeof error.code === 'string' && ['CANCELLED', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'INVALID_ARGUMENT'].includes(error.code) ? error.code as 'CANCELLED' | 'UNSUPPORTED' | 'RESOURCE_EXHAUSTED' | 'INVALID_ARGUMENT' : 'SYSTEM_ERROR', 'Memory-warning source did not complete'); } if (!Object.prototype.hasOwnProperty.call(raw, 'data')) throw new Error(); resolve(raw.data); }
      catch (error) { reject(error); }
    }); } catch (error) { reject(error); }
  });
  async function capabilities() { await ready; active(); if (!available()) return { subscribe: false, source: null } as const; const raw = await invoke('getMemoryWarningCapabilities', {}); active(); return validateMemoryWarningCapabilities(raw); }
  return {
    getMemoryWarningCapabilities: capabilities,
    async subscribeMemoryWarning(publish: (value: MemoryWarning) => void) {
      active(); if (typeof publish !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Memory-warning observer must be a function');
      await ready; active(); if (!available()) throw new MizarError('UNSUPPORTED', 'Registered memory-warning operations/emitter are required');
      if (records.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many physically owned memory-warning registrations');
      const subscriptionId = `memory-${Date.now().toString(36)}-${++ids}`; let stopped = false, sequence = 0, removing: Promise<void> | undefined;
      let started!: Promise<unknown>;
      const receive = (input?: unknown) => {
        if (stopped || disposed) return;
        try {
          if (Array.isArray(input)) { if (input.length !== 1) return; input = Object.getOwnPropertyDescriptor(input, '0')?.value; }
          const raw = sandboxFields(input, ['subscriptionId', 'source', 'level', 'rawLevel', 'sequence', 'timestamp']);
          if (Object.keys(raw).length !== 6 || raw.subscriptionId !== subscriptionId) return;
          const value = validateMemoryWarning({ source: raw.source, level: raw.level, rawLevel: raw.rawLevel, sequence: raw.sequence, timestamp: raw.timestamp });
          if (value.sequence <= sequence) return; sequence = value.sequence;
          try { void Promise.resolve(publish({ ...value })).catch(() => {}); } catch { /* Consumer-owned failure. */ }
        } catch { /* No getter/coercion or background transition becomes a warning. */ }
      };
      const record = { stop: async () => {} };
      const stop = () => {
        stopped = true;
        if (removing) return removing;
        // The exact OS stop is ordered after its original start callback. No
        // timeout or logical disposal can make a late start leak a new observer.
        removing = Promise.resolve().then(async () => {
          try { await started; } catch { /* Even a failed/unknown start needs exact cleanup. */ }
          const raw = await invoke('stopMemoryWarningListener', { subscriptionId });
          if (raw !== null) throw new MizarError('SYSTEM_ERROR', 'Memory-warning stop requires actual null acknowledgement');
          events!.removeListener('MizarMemoryWarning', receive); records.delete(record);
        });
        return removing;
      };
      record.stop = stop; records.add(record);
      try {
        events!.addListener('MizarMemoryWarning', receive);
        started = invoke('startMemoryWarningListener', { subscriptionId });
        const raw = await started;
        if (raw !== null) throw new MizarError('SYSTEM_ERROR', 'Memory-warning start requires actual null acknowledgement');
        if (disposed || stopped) { void stop().catch(() => {}); throw new MizarError('CANCELLED', 'Memory-warning registration retired'); }
        return stop;
      } catch (error) { void stop().catch(() => {}); throw error; }
    },
    async dispose() { disposed = true; await Promise.all([...records].map(record => record.stop())); },
  };
}
