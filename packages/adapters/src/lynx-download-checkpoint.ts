import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { storageInspectionNamespace } from '../../core/src/storage-inspection.mjs';
import { checkpointOperations, checkpointRequestId, checkpointToken, checkpointBindingId, validateDownloadCheckpointCapabilities } from '../../core/src/download-checkpoint-contract.mjs';
import type { DownloadCheckpointCapabilities, DownloadCheckpointPort, SaveDownloadCheckpointWire, RestoreDownloadCheckpointWire, ReleaseDownloadCheckpointWire } from '../../core/src/download-checkpoint.ts';
import type { DownloadTaskSnapshot } from '../../core/src/download-task.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import type { createLynxDownloadTasks } from './lynx-download-task.ts';
let owners = 0;
const bad = (code: 'INVALID_ARGUMENT'|'UNSUPPORTED'|'CANCELLED'|'TIMEOUT'|'RESOURCE_EXHAUSTED'|'SYSTEM_ERROR'|'MEDIA_ERROR'|'STORAGE_ERROR'|'NETWORK_ERROR') => new MizarError(code, 'Owned checkpoint native work or exact cleanup did not complete');
type MetadataState = { generation: number; value?: DownloadCheckpointCapabilities };
/** New checkpoint callbacks represent actual native completion, not the
 * ordinary bridge's bounded logical wait. Unknown acceptance retains the raw
 * callback/slot; dispose requests cancellation without refunding that work. */
export function createLynxDownloadCheckpoints(bridge: MizarRuntimeBridge|null|undefined, ready: Promise<void>, operations: Set<string>, downloads: ReturnType<typeof createLynxDownloadTasks>): DownloadCheckpointPort & { dispose(): void } {
  const metadata = new Map<string, MetadataState>(), probes = new Map<string, Promise<void>>(), restoredNamespaces = new Map<string, string>(), pending = new Map<string, { namespace: string; cancel: boolean }>(), owner = ++owners;
  let sequence = 0, disposed = false;
  const supported = () => typeof bridge?.invoke === 'function' && checkpointOperations.every(name => operations.has(name)) && downloads.available();
  const active = () => { if (disposed) throw bad('CANCELLED'); };
  function invalidate(namespace: string, backend = false) {
    // Metadata is not a physical job, lease or authentication authority. A
    // vault/recovery failure can block the whole native instance; logical
    // timeout/cancellation invalidates only its captured namespace.
    if (backend) for (const state of metadata.values()) { state.value = undefined; state.generation++; }
    else { const state = metadata.get(namespace); if (state) { state.value = undefined; state.generation++; } }
  }
  function failedMetadata(namespace: string, code: string, close = false) {
    if (close || ['UNSUPPORTED','STORAGE_ERROR','MEDIA_ERROR','SYSTEM_ERROR'].includes(code)) invalidate(namespace, true);
    else if (['CANCELLED','TIMEOUT','NETWORK_ERROR'].includes(code)) invalidate(namespace);
  }
  function snapshot(namespace: string) { storageInspectionNamespace(namespace); if (disposed) return null; if (!supported()) { invalidate(namespace, true); return null; } return metadata.get(namespace)?.value ?? null; }
  function originalCall(action: string, input: Record<string, unknown>, requestId: string, cleanup = false): Promise<unknown> {
    if (!cleanup) active();
    const namespace = typeof input.namespace === 'string' ? input.namespace : typeof input.taskId === 'string' ? restoredNamespaces.get(input.taskId) ?? '' : '';
    const close = action === 'releaseDownloadTask';
    if (!bridge?.invoke || !operations.has(action)) { invalidate(namespace, true); return Promise.reject(bad('UNSUPPORTED')); }
    if (pending.has(requestId)) return Promise.reject(bad('INVALID_ARGUMENT'));
    if (pending.size >= 4 && !cleanup) return Promise.reject(bad('RESOURCE_EXHAUSTED'));
    if (cleanup && pending.size >= 8) return Promise.reject(bad('RESOURCE_EXHAUSTED'));
    let serialized = JSON.stringify(input); pending.set(requestId, { namespace, cancel: false });
    return new Promise((resolve, reject) => {
      let done = false;
      // This timer can only withdraw cached metadata. The original callback,
      // Promise and physical admission remain held until actual native work.
      const timeout = close ? 120000 : input.timeout;
      let deadline: number | undefined, timer: ReturnType<typeof setTimeout> | undefined;
      if (typeof timeout === 'number' && Number.isSafeInteger(timeout) && timeout >= 1 && timeout <= 120000) { deadline = Date.now() + timeout; timer = setTimeout(() => invalidate(namespace), timeout); }
      const settled = () => { done = true; if (timer !== undefined) clearTimeout(timer); pending.delete(requestId); };
      const callback = (reply: unknown) => {
        if (done) return;
        if (deadline !== undefined && Date.now() >= deadline) invalidate(namespace);
        let outer: Record<string, unknown>;
        try { outer = sandboxFields(reply, ['data','error']); } catch { invalidate(namespace, close); /* Malformed receipt is not an actual retirement proof. */ return; }
        if (outer.error !== undefined) {
          let receipt: Record<string, unknown>; try { receipt = sandboxFields(outer.error, ['code','message']); } catch { invalidate(namespace, close); return; }
          if (typeof receipt.code !== 'string' || !['INVALID_ARGUMENT','UNSUPPORTED','CANCELLED','TIMEOUT','RESOURCE_EXHAUSTED','SYSTEM_ERROR','MEDIA_ERROR','STORAGE_ERROR','NETWORK_ERROR'].includes(receipt.code)) { invalidate(namespace, close); return; }
          failedMetadata(namespace, receipt.code, close); settled(); reject(bad(receipt.code as Parameters<typeof bad>[0])); return;
        }
        if (!Object.prototype.hasOwnProperty.call(outer, 'data')) { invalidate(namespace, close); return; }
        settled(); resolve(outer.data);
      };
      try { bridge.invoke!(action, serialized, callback); } catch { invalidate(namespace, close); /* No early rejection/physical refund when invoke acceptance is unknown. */ }
      finally { serialized = ''; }
    });
  }
  async function cancel(wire: { namespace: string; requestId: string }) {
    storageInspectionNamespace(wire.namespace); checkpointRequestId(wire.requestId);
    if (!bridge?.invoke || !operations.has('cancelDownloadCheckpointOperation')) { invalidate(wire.namespace, true); throw bad('UNSUPPORTED'); }
    // Cancellation is an independent request, never the authority to close or
    // settle the original physical call. Bounded at one request per exact job.
    const original = pending.get(wire.requestId); if (original && original.namespace !== wire.namespace) throw bad('INVALID_ARGUMENT');
    invalidate(wire.namespace);
    if (original?.cancel) return { requested: true }; if (original) original.cancel = true;
    return new Promise<{ requested: boolean }>((resolve, reject) => {
      try { bridge.invoke!('cancelDownloadCheckpointOperation', JSON.stringify(wire), packet => { try { const outer = sandboxFields(packet, ['data','error']); if (outer.error !== undefined) { const failure = sandboxFields(outer.error, ['code','message']); if (typeof failure.code === 'string') failedMetadata(wire.namespace, failure.code); throw bad('SYSTEM_ERROR'); } const result = sandboxFields(outer.data, ['requested']); if (Object.keys(result).length !== 1 || typeof result.requested !== 'boolean') throw bad('SYSTEM_ERROR'); resolve({ requested: result.requested }); } catch { reject(bad('SYSTEM_ERROR')); } }); } catch { reject(bad('SYSTEM_ERROR')); }
    });
  }
  const closeRestored = async (taskId: string): Promise<null> => {
    const id = `checkpoint-close-${owner}-${++sequence}`;
    const value = await originalCall('releaseDownloadTask', { taskId }, id, true); if (value !== null) { invalidate(restoredNamespaces.get(taskId) ?? '', true); throw bad('MEDIA_ERROR'); } restoredNamespaces.delete(taskId); return null;
  };
  downloads.setCheckpointCalls({
    async save(taskId: string, wire: SaveDownloadCheckpointWire) { active(); await ready; active(); if (!snapshot(wire.namespace)?.save) throw bad('UNSUPPORTED'); checkpointBindingId(wire.bindingId); checkpointRequestId(wire.requestId); return originalCall('saveDownloadCheckpoint', { ...wire, taskId }, wire.requestId); },
    closeRestored,
  });
  return {
    getDownloadCheckpointCapabilitiesSnapshot: snapshot,
    async prepareDownloadCheckpoints(namespace: string) {
      active(); storageInspectionNamespace(namespace); await ready; active(); if (!supported()) { invalidate(namespace, true); return; }
      let state = metadata.get(namespace); if (state?.value) return;
      const existing = probes.get(namespace); if (existing) return existing;
      if (!state) { if (metadata.size >= 32) throw bad('RESOURCE_EXHAUSTED'); state = { generation: 0 }; metadata.set(namespace, state); }
      const captured = state, generation = captured.generation;
      const probe = (async () => {
        const requestId = `checkpoint-cap-${owner}-${++sequence}`;
        let value: DownloadCheckpointCapabilities;
        try {
          const raw = sandboxFields(await originalCall('getDownloadCheckpointCapabilities', { namespace, requestId, timeout: 5000 }, requestId), ['requestId','capabilities']);
          if (Object.keys(raw).length !== 2 || raw.requestId !== requestId) throw bad('SYSTEM_ERROR');
          value = validateDownloadCheckpointCapabilities(raw.capabilities);
        } catch (error) { if (!(error instanceof MizarError) || !['INVALID_ARGUMENT','RESOURCE_EXHAUSTED','CANCELLED','TIMEOUT'].includes(error.code)) invalidate(namespace, true); throw error; }
        active(); if (metadata.get(namespace) === captured && captured.generation === generation) captured.value = value;
      })();
      probes.set(namespace, probe);
      const completed = () => { if (probes.get(namespace) === probe) probes.delete(namespace); };
      void probe.then(completed, completed); return probe;
    },
    async restoreDownloadCheckpoint(wire: RestoreDownloadCheckpointWire) {
      active(); storageInspectionNamespace(wire.namespace); checkpointToken(wire.token); checkpointBindingId(wire.bindingId); checkpointRequestId(wire.requestId); await ready; active();
      const source = snapshot(wire.namespace); if (!source?.restore) throw bad('UNSUPPORTED'); const taskId = downloads.newRestoredTaskId();
      const response = await originalCall('restoreDownloadCheckpoint', { ...wire, taskId }, wire.requestId);
      restoredNamespaces.set(taskId, wire.namespace);
      try {
        const raw = sandboxFields(response, ['requestId','taskId','snapshot','source']);
        if (Object.keys(raw).length !== 4 || raw.requestId !== wire.requestId || raw.taskId !== taskId || raw.source !== source.source) throw bad('NETWORK_ERROR');
        return downloads.attachRestoredSession(wire.request, taskId, raw.snapshot as DownloadTaskSnapshot, source.source);
      }
      catch (failed) { invalidate(wire.namespace); await closeRestored(taskId); throw failed; }
    },
    async releaseDownloadCheckpoint(wire: ReleaseDownloadCheckpointWire) {
      storageInspectionNamespace(wire.namespace); checkpointToken(wire.token); checkpointRequestId(wire.requestId); await ready;
      const value = await originalCall('releaseDownloadCheckpoint', { ...wire }, wire.requestId, disposed); if (value !== null) { invalidate(wire.namespace, true); throw bad('MEDIA_ERROR'); } return null;
    },
    cancelDownloadCheckpointOperation: cancel,
    dispose() { if (disposed) return; disposed = true; metadata.clear(); for (const [requestId, job] of pending) if (job.namespace) void cancel({ namespace: job.namespace, requestId }).catch(() => {}); },
  };
}
