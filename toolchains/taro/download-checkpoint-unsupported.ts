import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
import { storageInspectionNamespace } from '../../packages/core/src/storage-inspection.mjs';
import { serializePortableJson } from '../../packages/core/src/portable-json.ts';
import { normalizeDownloadTaskOptions } from '../../packages/core/src/download-task.ts';
import { checkpointRestoreEnvelope, checkpointHasCredentials, checkpointSignal, snapshotSaveDownloadCheckpointOptions, snapshotReleaseDownloadCheckpointOptions } from '../../packages/core/src/download-checkpoint-options.mjs';
import type { DownloadCheckpointSourceConfiguration, DownloadCheckpointTaskOwner, ReadDownloadCheckpointCapabilitiesOptions, RestoreDownloadCheckpointOptions, SaveDownloadCheckpointOptions, ReleaseDownloadCheckpointOptions, DownloadCheckpointCapabilities, DownloadCheckpointReceipt } from '../../packages/core/src/download-checkpoint.ts';
import type { DownloadTask, DownloadTaskSession } from '../../packages/core/src/download-task.ts';
import type { DownloadFileOptions, MizarErrorCode } from '../../packages/core/src/types.ts';
export { snapshotSaveDownloadCheckpointOptions, snapshotReleaseDownloadCheckpointOptions } from '../../packages/core/src/download-checkpoint-options.mjs';
type Waiting = { done: boolean; finish(error?: MizarError): void };
const fail = (code: MizarErrorCode) => new MizarError(code, 'This WeChat target has no protected process-restart download checkpoint provider');
function normalize(input: unknown): MizarError {
  try { const d = input && typeof input === 'object' ? Object.getOwnPropertyDescriptor(input, 'code') : undefined; if (d && 'value' in d && ['INVALID_ARGUMENT','UNSUPPORTED','CANCELLED','TIMEOUT','RESOURCE_EXHAUSTED'].includes(d.value)) return fail(d.value as MizarErrorCode); } catch {}
  return fail('SYSTEM_ERROR');
}
export function snapshotReadDownloadCheckpointCapabilitiesOptions(input: unknown = {}): ReadDownloadCheckpointCapabilitiesOptions & { timeout: number } {
  let raw: Record<string, unknown>; try { raw = sandboxFields(input, ['timeout','signal']); } catch { throw fail('INVALID_ARGUMENT'); }
  const timeout = raw.timeout === undefined ? 5000 : raw.timeout;
  if (typeof timeout !== 'number' || !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120000) throw fail('INVALID_ARGUMENT');
  try { return Object.freeze({ timeout, ...(raw.signal === undefined ? {} : { signal: checkpointSignal(raw.signal) as AbortSignal }) }); } catch (error) { throw normalize(error); }
}
export function snapshotRestoreDownloadCheckpointOptions(input: unknown): RestoreDownloadCheckpointOptions & { refreshCredentials: boolean; timeout: number } {
  try {
    const raw = checkpointRestoreEnvelope(input), request = sandboxFields(raw.request, ['url','headers','timeout','maxBytes','allowInsecureLocalhost']);
    if (request.headers !== undefined) {
      const headers = JSON.parse(serializePortableJson(request.headers, { bytes: 16384, nodes: 256, depth: 2, operation: 'restoreDownloadTask' })) as Record<string, unknown>, names = new Set<string>();
      for (const name of Object.keys(headers)) { const lower = name.toLowerCase(); if (names.has(lower) || ['cookie','__proto__','prototype','constructor'].includes(lower)) throw fail('INVALID_ARGUMENT'); names.add(lower); }
    }
    const normalized = normalizeDownloadTaskOptions(request as DownloadFileOptions);
    if (!raw.refreshCredentials && checkpointHasCredentials(normalized.headers ?? {})) throw fail('INVALID_ARGUMENT');
    return Object.freeze({ ...raw, request: normalized });
  } catch (error) { throw normalize(error); }
}
/** Exact WeChat-only factory: no credential replay, token, restored session,
 * native I/O, quota or cleanup acknowledgement exists in this target. Existing
 * createDownloadTask/run/pause/resume/cancel keep their original implementation. */
export function createDownloadCheckpointAPI(source: DownloadCheckpointSourceConfiguration) {
  storageInspectionNamespace(source.namespace);
  const run = source.run, assertActive = source.assertActive, development = source.development === true;
  const waiting = new Set<Waiting>(); let disposed = false;
  const active = () => { assertActive(); if (disposed) throw fail('CANCELLED'); };
  function operation(name: string, entered: number, options: { timeout: number; signal?: AbortSignal }, absent: false, owner?: DownloadCheckpointTaskOwner): Promise<null>;
  function operation(name: string, entered: number, options: { timeout: number; signal?: AbortSignal }, absent: true, owner?: DownloadCheckpointTaskOwner): Promise<never>;
  function operation(name: string, entered: number, options: { timeout: number; signal?: AbortSignal }, absent: boolean, owner?: DownloadCheckpointTaskOwner): Promise<null> {
    // No backend work exists: retain timing/cancellation only, not the already
    // validated URL/header/token/binding payload while middleware is waiting.
    const timeout = options.timeout, signal = options.signal;
    let ownerFinished = false;
    const finishOwner = () => { if (!ownerFinished) { ownerFinished = true; owner?.finishPhysical(); } };
    try { active(); if (waiting.size >= 32) throw fail('RESOURCE_EXHAUSTED'); } catch (error) { finishOwner(); return Promise.reject(normalize(error)); }
    return new Promise<null>((resolve, reject) => {
      const deadline = entered + timeout; let timer: ReturnType<typeof setTimeout> | undefined, remove = () => {}, enteredBody = false;
      const job: Waiting = { done: false, finish(error) { if (job.done) return; job.done = true; if (timer !== undefined) clearTimeout(timer); remove(); waiting.delete(job); try { finishOwner(); } catch (cause) { error = normalize(cause); } if (error) reject(error); else resolve(null); } };
      const abort = () => job.finish(fail('CANCELLED'));
      const check = () => { active(); if (job.done) throw fail('CANCELLED'); if (Date.now() >= deadline) throw fail('TIMEOUT'); if (signal?.aborted) throw fail('CANCELLED'); owner?.assertActive(); };
      waiting.add(job);
      try {
        if (signal) { const add = signal.addEventListener, off = signal.removeEventListener; remove = () => { try { off.call(signal,'abort',abort); } catch {} }; add.call(signal,'abort',abort,{once:true}); }
        check(); timer = setTimeout(() => job.finish(fail('TIMEOUT')), Math.max(1,deadline-Date.now()));
        void Promise.resolve().then(() => run(name,'NETWORK_ERROR',async () => { check(); enteredBody = true; if (absent) throw fail('UNSUPPORTED'); return null; })).then(() => { try { check(); if (!enteredBody) throw fail('SYSTEM_ERROR'); job.finish(absent ? fail('UNSUPPORTED') : undefined); } catch (error) { job.finish(normalize(error)); } }, error => job.finish(normalize(error)));
      } catch (error) { job.finish(normalize(error)); }
    });
  }
  return {
    capabilities(): DownloadCheckpointCapabilities | null { active(); return null; },
    readCapabilities(input: ReadDownloadCheckpointCapabilitiesOptions = {}): Promise<DownloadCheckpointCapabilities | null> { const entered = Date.now(); let options; try { active(); options = snapshotReadDownloadCheckpointCapabilitiesOptions(input); } catch (error) { return Promise.reject(normalize(error)); } return operation('getDownloadCheckpointCapabilities',entered,options,false); },
    saveCheckpoint(_session: DownloadTaskSession, input: SaveDownloadCheckpointOptions, owner: DownloadCheckpointTaskOwner): Promise<DownloadCheckpointReceipt> {
      const entered = Date.now(); let options; try { active(); options = snapshotSaveDownloadCheckpointOptions(input); const state = owner.snapshot(); if (state.state !== 'paused' || !state.canResume || !state.receivedBytes || state.totalBytes === null || state.totalBytes <= state.receivedBytes) throw fail('INVALID_ARGUMENT'); } catch (error) { owner.finishPhysical(); return Promise.reject(normalize(error)); }
      return operation('saveDownloadCheckpoint',entered,options,true,owner);
    },
    restoreDownloadTask(input: RestoreDownloadCheckpointOptions): Promise<DownloadTask> { const entered = Date.now(); let options; try { active(); options = snapshotRestoreDownloadCheckpointOptions(input); if (options.request.allowInsecureLocalhost && !development) throw fail('INVALID_ARGUMENT'); } catch (error) { return Promise.reject(normalize(error)); } return operation('restoreDownloadTask',entered,options,true); },
    releaseDownloadCheckpoint(input: ReleaseDownloadCheckpointOptions): Promise<{ released: true }> { const entered = Date.now(); let options; try { active(); options = snapshotReleaseDownloadCheckpointOptions(input); } catch (error) { return Promise.reject(normalize(error)); } return operation('releaseDownloadCheckpoint',entered,options,true); },
    dispose() { if (disposed) return; disposed = true; for (const job of [...waiting]) job.finish(fail('CANCELLED')); },
  };
}
