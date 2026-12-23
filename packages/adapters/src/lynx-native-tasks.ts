import { MizarError, normalizeMizarError } from '../../core/src/errors.ts';
import type { MizarErrorCode, NativeTaskAdapterAPI } from '../../core/src/types.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import { TASK_INPUT_BYTES } from '../../core/src/native-tasks-validation.mjs';
import { sandboxUtf8Size } from '../../core/src/sandbox-files.mjs';
const codes = new Set<MizarErrorCode>(['INVALID_ARGUMENT', 'STORAGE_ERROR', 'SYSTEM_ERROR', 'RESOURCE_EXHAUSTED', 'TIMEOUT', 'CANCELLED', 'UNSUPPORTED']);
let owners = 0;
export function createLynxNativeTasks(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>) {
  const owner = `task-${Date.now().toString(36)}-${++owners}-${Math.random().toString(36).slice(2)}`;
  const pending = new Set<() => void>(); let sequence = 0, disposed = false;
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  async function call(operation: 'executeDatabase' | 'getDatabaseVersion' | 'migrateDatabase' | 'runNativeTask', options: any): Promise<any> {
    const { signal, ...snapshot } = options;
    const taskId = `${owner}-${++sequence}`;
    return new Promise((resolve, reject) => {
      let settled = false, submitted = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => { if (timer !== undefined) clearTimeout(timer); signal?.removeEventListener('abort', cancel); pending.delete(cancel); };
      const stop = () => { if (submitted) { try { bridge?.invoke?.('cancelNativeTask', JSON.stringify({ taskId }), () => undefined); } catch { /* Host destruction also drains owned jobs. */ } } };
      const fail = (error: MizarError) => { if (settled) return; settled = true; cleanup(); reject(error); stop(); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Native task cancelled'));
      if (disposed || signal?.aborted) { cancel(); return; }
      pending.add(cancel); signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) { cancel(); return; }
      if (snapshot.timeout > 0) timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Native task deadline exceeded')), snapshot.timeout);
      void ready.then(() => {
        if (settled) return;
        if (disposed) { cancel(); return; }
        if (!operations.has(operation) || !operations.has('cancelNativeTask') || !bridge?.invoke) { fail(new MizarError('UNSUPPORTED', 'Native task implementation is unavailable')); return; }
        try {
          const wire = JSON.stringify({ taskId, ...snapshot });
          if (operation !== 'runNativeTask' && sandboxUtf8Size(wire) > TASK_INPUT_BYTES) { fail(new MizarError('RESOURCE_EXHAUSTED', 'Database wire input exceeds 1 MiB')); return; }
          submitted = true;
          bridge.invoke(operation, wire, reply => {
            if (settled) return;
            if (!reply || typeof reply !== 'object') { fail(new MizarError('SYSTEM_ERROR', 'Malformed native task reply')); return; }
            if (reply.error) { fail(new MizarError(codes.has(reply.error.code as MizarErrorCode) ? reply.error.code as MizarErrorCode : 'SYSTEM_ERROR', reply.error.message ?? 'Native task failed')); return; }
            settled = true; cleanup(); resolve(reply.data);
          });
        } catch (error) { fail(normalizeMizarError(error, 'SYSTEM_ERROR', operation)); }
      }).catch(error => fail(normalizeMizarError(error, 'UNSUPPORTED', operation)));
    });
  }
  return {
    available(operation: string) { return !disposed && operations.has(operation) && (operation === 'getNativeTaskStats' || operations.has('cancelNativeTask')) && typeof bridge?.invoke === 'function'; },
    executeDatabase: options => call('executeDatabase', options),
    getDatabaseVersion: options => call('getDatabaseVersion', options),
    migrateDatabase: options => call('migrateDatabase', options),
    runNativeTask: options => call('runNativeTask', options),
    async getNativeTaskStats() { await ready; if (disposed) throw new MizarError('CANCELLED', 'Native tasks disposed'); if (!operations.has('getNativeTaskStats') || !caller) throw new MizarError('UNSUPPORTED', 'Native statistics are unavailable'); return caller.call('invoke', ['getNativeTaskStats', '{}']); },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending]) cancel(); caller?.dispose(); },
  } as NativeTaskAdapterAPI & { available(operation: string): boolean; dispose(): void };
}
