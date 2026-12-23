import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { storageInspectionNamespace } from './storage-inspection.mjs';
import { serializePortableJson } from './portable-json.ts';
import { normalizeDownloadTaskOptions, downloadTaskSnapshot } from './download-task.ts';
import { checkpointRestoreEnvelope, checkpointHasCredentials, checkpointSignal, snapshotSaveDownloadCheckpointOptions, snapshotReleaseDownloadCheckpointOptions, validateDownloadCheckpointCapabilities, validateDownloadCheckpointReceipt, CHECKPOINT_PHYSICAL_TASKS } from './download-checkpoint-contract.mjs';
import type { SaveDownloadCheckpointOptions, ReleaseDownloadCheckpointOptions, DownloadCheckpointCapabilities, DownloadCheckpointReceipt } from './download-checkpoint-contract.mjs';
import type { DownloadTask, DownloadTaskSession, DownloadTaskSnapshot } from './download-task.ts';
import type { DownloadFileOptions, MizarErrorCode } from './types.ts';
export type { SaveDownloadCheckpointOptions, ReleaseDownloadCheckpointOptions, DownloadCheckpointCapabilities, DownloadCheckpointReceipt, DownloadCheckpointSource } from './download-checkpoint-contract.mjs';
export { snapshotSaveDownloadCheckpointOptions, snapshotReleaseDownloadCheckpointOptions } from './download-checkpoint-contract.mjs';
export interface ReadDownloadCheckpointCapabilitiesOptions { timeout?: number; signal?: AbortSignal }
export interface RestoreDownloadCheckpointOptions { token: string; bindingId: string; request: Omit<DownloadFileOptions, 'signal' | 'onProgress'>; refreshCredentials?: boolean; timeout?: number; signal?: AbortSignal; onProgress?: DownloadFileOptions['onProgress'] }
export interface SaveDownloadCheckpointWire { namespace: string; bindingId: string; ttlMs: number; timeout: number; requestId: string }
export interface RestoreDownloadCheckpointWire { namespace: string; token: string; bindingId: string; request: { url: string; headers: Record<string, string>; timeout: number; maxBytes: number; allowInsecureLocalhost: boolean }; refreshCredentials: boolean; timeout: number; requestId: string }
export interface ReleaseDownloadCheckpointWire { namespace: string; token: string; timeout: number; requestId: string }
export interface RestoredDownloadCheckpoint { session: DownloadTaskSession; snapshot: DownloadTaskSnapshot; source: DownloadCheckpointCapabilities['source']; attachPublisher(publish: (snapshot: DownloadTaskSnapshot) => void): void; release(): Promise<null> }
export interface DownloadCheckpointPort {
  getDownloadCheckpointCapabilitiesSnapshot?(namespace: string): DownloadCheckpointCapabilities | null;
  prepareDownloadCheckpoints?(namespace: string): Promise<void>;
  restoreDownloadCheckpoint?(wire: RestoreDownloadCheckpointWire): Promise<RestoredDownloadCheckpoint>;
  releaseDownloadCheckpoint?(wire: ReleaseDownloadCheckpointWire): Promise<null>;
  cancelDownloadCheckpointOperation?(wire: { namespace: string; requestId: string }): Promise<{ requested: boolean }>;
}
export interface DownloadCheckpointTaskOwner { assertActive(): void; snapshot(): DownloadTaskSnapshot; retire(): void; finishPhysical(): void }
export type DownloadCheckpointSaver = (session: DownloadTaskSession, input: SaveDownloadCheckpointOptions, owner: DownloadCheckpointTaskOwner) => Promise<DownloadCheckpointReceipt>;
export type RestoredDownloadTaskConstructor = (options: DownloadFileOptions, sessionFactory: (publish: (snapshot: DownloadTaskSnapshot) => void) => DownloadTaskSession, initial: DownloadTaskSnapshot) => DownloadTask;
export interface DownloadCheckpointAPI {
  getDownloadCheckpointCapabilities(options?: ReadDownloadCheckpointCapabilitiesOptions): Promise<DownloadCheckpointCapabilities | null>;
  restoreDownloadTask(options: RestoreDownloadCheckpointOptions): Promise<DownloadTask>;
  releaseDownloadCheckpoint(options: ReleaseDownloadCheckpointOptions): Promise<{ released: true }>;
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
export type DownloadCheckpointSourceConfiguration = { namespace: string; port?: DownloadCheckpointPort; run: Runner; assertActive(): void; createRestoredTask: RestoredDownloadTaskConstructor; development?: boolean };
type Job = { requestId: string; deadline: number; signal?: AbortSignal; terminal?: MizarError; started: boolean; dispatched: boolean; done: boolean; sourceRetired: boolean; cancelSent: boolean; unknown: boolean; ownerFinished: boolean; inputToken?: string; actualWork?: Promise<unknown>; preparedCleanup?: () => Promise<void>; delivered?: () => void; reject(error: MizarError): void; removeSignal(): void; timer?: ReturnType<typeof setTimeout>; owner?: DownloadCheckpointTaskOwner };
const physical = new Set<Job>(); let generation = 0;
const error = (code: MizarErrorCode) => new MizarError(code, 'Owned download checkpoint operation did not complete; no background execution or credential replay');
function failure(input: unknown): MizarError {
  try { const field = input && typeof input === 'object' ? Object.getOwnPropertyDescriptor(input, 'code') : undefined; if (field && 'value' in field && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'STORAGE_ERROR', 'MEDIA_ERROR', 'NETWORK_ERROR', 'SYSTEM_ERROR', 'NOT_INITIALIZED'].includes(field.value)) return error(field.value as MizarErrorCode); } catch { /* Do not inspect provider getters or leak its path/credential messages. */ }
  return error('SYSTEM_ERROR');
}
export function snapshotReadDownloadCheckpointCapabilitiesOptions(input: unknown = {}): ReadDownloadCheckpointCapabilitiesOptions & { timeout: number } {
  let raw: Record<string, unknown>; try { raw = sandboxFields(input, ['timeout', 'signal']); } catch { throw error('INVALID_ARGUMENT'); }
  const timeout = raw.timeout === undefined ? 5000 : raw.timeout;
  if (typeof timeout !== 'number' || !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120000) throw error('INVALID_ARGUMENT');
  return Object.freeze({ timeout, ...(raw.signal === undefined ? {} : { signal: checkpointSignal(raw.signal) as AbortSignal }) });
}
export function snapshotRestoreDownloadCheckpointOptions(input: unknown): RestoreDownloadCheckpointOptions & { refreshCredentials: boolean; timeout: number } {
  try {
    const raw = checkpointRestoreEnvelope(input), request = sandboxFields(raw.request, ['url', 'headers', 'timeout', 'maxBytes', 'allowInsecureLocalhost']);
    if (request.headers !== undefined) {
      const headers = JSON.parse(serializePortableJson(request.headers, { bytes: 16384, nodes: 256, depth: 2, operation: 'restoreDownloadTask' })) as Record<string, unknown>, names = new Set<string>();
      for (const name of Object.keys(headers)) { const lower = name.toLowerCase(); if (names.has(lower) || ['cookie', '__proto__', 'prototype', 'constructor'].includes(lower)) throw error('INVALID_ARGUMENT'); names.add(lower); }
    }
    const normalized = normalizeDownloadTaskOptions(request as DownloadFileOptions);
    if (!raw.refreshCredentials && checkpointHasCredentials(normalized.headers ?? {})) throw error('INVALID_ARGUMENT');
    return Object.freeze({ ...raw, request: normalized });
  } catch (cause) { throw failure(cause); }
}
function restoreValue(input: unknown, source: DownloadCheckpointCapabilities['source'], maximum: number): RestoredDownloadCheckpoint {
  let value: Record<string, unknown>; try { value = sandboxFields(input, ['session', 'snapshot', 'source', 'attachPublisher', 'release']); } catch { throw error('NETWORK_ERROR'); }
  if (Reflect.ownKeys(value).length !== 5 || value.source !== source || typeof value.attachPublisher !== 'function' || typeof value.release !== 'function' || !value.session || typeof value.session !== 'object') throw error('NETWORK_ERROR');
  const state = downloadTaskSnapshot(value.snapshot, maximum);
  if (state.state !== 'paused' || !state.canResume || !state.receivedBytes || state.totalBytes === null || state.totalBytes <= state.receivedBytes) throw error('NETWORK_ERROR');
  const session = value.session as DownloadTaskSession;
  for (const name of ['run', 'resume', 'pause', 'cancel', 'dispose'] as const) if (typeof session[name] !== 'function') throw error('NETWORK_ERROR');
  return { session, snapshot: state, source, attachPublisher: value.attachPublisher as RestoredDownloadCheckpoint['attachPublisher'], release: value.release as RestoredDownloadCheckpoint['release'] };
}
/** Captured original namespace/provider, hook-inclusive deadlines, and actual
 * provider/late-cleanup slots. Field validation is never OS authentication. */
export function createDownloadCheckpointAPI(source: DownloadCheckpointSourceConfiguration) {
  const namespace = storageInspectionNamespace(source.namespace), port = source.port, ownerId = ++generation;
  const run = source.run, assertActive = source.assertActive, createRestoredTask = source.createRestoredTask, development = source.development === true;
  const readSnapshot = port?.getDownloadCheckpointCapabilitiesSnapshot, prepare = port?.prepareDownloadCheckpoints,
    restore = port?.restoreDownloadCheckpoint, release = port?.releaseDownloadCheckpoint, cancel = port?.cancelDownloadCheckpointOperation;
  const jobs = new Set<Job>(), knownTokens = new Map<string, number>(); let sequence = 0, disposed = false;
  const active = () => { assertActive(); if (disposed) throw error('CANCELLED'); };
  const pruneTokens = () => { const now = Date.now(); for (const [token, expires] of knownTokens) if (expires <= now) knownTokens.delete(token); };
  const tokenInUse = (token: string) => { pruneTokens(); return knownTokens.has(token) || [...jobs].some(job => job.inputToken === token); };
  const capabilities = (): DownloadCheckpointCapabilities | null => { active(); const value = readSnapshot?.call(port, namespace); return value == null ? null : validateDownloadCheckpointCapabilities(value); };
  const remaining = (job: Job) => Math.max(1, Math.min(120000, Math.ceil(job.deadline - Date.now())));
  function check(job: Job) { active(); if (job.terminal) throw job.terminal; if (Date.now() >= job.deadline) throw error('TIMEOUT'); if (job.signal?.aborted) throw error('CANCELLED'); if (job.owner && !job.sourceRetired) job.owner.assertActive(); }
  function stop(job: Job, cause: MizarError) {
    if (job.done || job.terminal) return; job.terminal = cause; if (job.timer !== undefined) clearTimeout(job.timer); job.removeSignal(); job.reject(cause);
    // No provider work exists before the guarded middleware body starts. A
    // permanently held user hook must not pin an otherwise untouched task.
    if (!job.started && !job.ownerFinished) { job.ownerFinished = true; job.owner?.finishPhysical(); }
    if (job.dispatched && !job.cancelSent) { job.cancelSent = true; try { void Promise.resolve(cancel?.call(port, { namespace, requestId: job.requestId })).catch(() => {}); } catch { /* No physical refund from logical cancel. */ } }
  }
  async function cleanupToken(token: string) {
    if (!release) throw error('UNSUPPORTED');
    const raw = await release.call(port, { namespace, token, timeout: 120000, requestId: `checkpoint-${ownerId}-cleanup-${++sequence}` });
    if (raw !== null) throw error('MEDIA_ERROR'); knownTokens.delete(token);
  }
  function operation<T>(name: string, entered: number, options: { timeout: number; signal?: AbortSignal }, work: (job: Job, caps: DownloadCheckpointCapabilities | null) => Promise<T>, owner?: DownloadCheckpointTaskOwner, inputToken?: string): Promise<T> {
    try { active(); } catch (cause) { owner?.finishPhysical(); return Promise.reject(failure(cause)); }
    if (jobs.size >= 32) { owner?.finishPhysical(); return Promise.reject(error('RESOURCE_EXHAUSTED')); }
    return new Promise<T>((resolve, reject) => {
      const job: Job = { requestId: `checkpoint-${ownerId}-${++sequence}`, deadline: entered + options.timeout, signal: options.signal, started: false, dispatched: false, done: false, sourceRetired: false, cancelSent: false, unknown: false, ownerFinished: false, reject, removeSignal() {}, owner, inputToken }; jobs.add(job);
      const abort = () => stop(job, error('CANCELLED'));
      const finish = async (value?: T, cause?: unknown) => {
        if (job.done) return;
        let actualFailure = cause;
        if (!actualFailure) { try { check(job); } catch (failed) { actualFailure = failed; } }
        if (actualFailure && !job.terminal) stop(job, failure(actualFailure));
        // The runtime run() boundary may cancel its *waiting* while its guarded
        // body is already in actual native work. Keep that body and every late
        // prepared authority until the original provider physically settles.
        if (job.actualWork) { try { await job.actualWork; } catch (failed) { if (!actualFailure) actualFailure = failed; } }
        if (actualFailure || job.terminal) {
          if (job.preparedCleanup) {
            try { await job.preparedCleanup(); job.preparedCleanup = undefined; }
            catch { job.unknown = true; actualFailure = error('MEDIA_ERROR'); }
          }
        } else {
          try { job.delivered?.(); job.preparedCleanup = undefined; }
          catch (failed) { actualFailure = failed; if (job.preparedCleanup) { try { await job.preparedCleanup(); job.preparedCleanup = undefined; } catch { job.unknown = true; } } }
        }
        if (job.timer !== undefined) clearTimeout(job.timer); job.removeSignal();
        // Unknown retirement keeps the exact provider/prepared closure and
        // physical slot. It cannot be refunded by logical timeout/dispose.
        if (!job.unknown) {
          job.done = true; jobs.delete(job); physical.delete(job);
          if (!job.ownerFinished) { job.ownerFinished = true; owner?.finishPhysical(); }
        }
        if (job.terminal) return;
        if (actualFailure) reject(failure(actualFailure)); else resolve(value!);
      };
      try {
        if (job.signal) { const signal = job.signal, add = signal.addEventListener, remove = signal.removeEventListener; job.removeSignal = () => { try { remove.call(signal, 'abort', abort); } catch { /* A detach failure cannot reopen the original task. */ } }; add.call(signal, 'abort', abort, { once: true }); }
        check(job); job.timer = setTimeout(() => stop(job, error('TIMEOUT')), Math.max(1, job.deadline - Date.now()));
        if (job.terminal) { void finish(); return; }
        void Promise.resolve().then(() => run(name, 'NETWORK_ERROR', () => {
          check(job);
          if (!prepare && !readSnapshot) return work(job, null);
          if (physical.size >= CHECKPOINT_PHYSICAL_TASKS) throw error('RESOURCE_EXHAUSTED');
          physical.add(job); job.started = true;
          const actual = Promise.resolve().then(async () => { if (prepare) await prepare.call(port, namespace); check(job); return await work(job, capabilities()); });
          job.actualWork = actual; return actual;
        })).then(value => finish(value), cause => finish(undefined, cause)).catch(() => {});
      } catch (cause) { stop(job, failure(cause)); void finish(undefined, cause); }
    });
  }
  const api = {
    capabilities,
    readCapabilities(input: ReadDownloadCheckpointCapabilitiesOptions = {}): Promise<DownloadCheckpointCapabilities | null> { const entered = Date.now(); let options; try { active(); options = snapshotReadDownloadCheckpointCapabilitiesOptions(input); } catch (cause) { return Promise.reject(failure(cause)); } return operation('getDownloadCheckpointCapabilities', entered, options, async job => { check(job); return capabilities(); }); },
    saveCheckpoint(session: DownloadTaskSession, input: SaveDownloadCheckpointOptions, owner: DownloadCheckpointTaskOwner): Promise<DownloadCheckpointReceipt> {
      const entered = Date.now(); let options; try { active(); options = snapshotSaveDownloadCheckpointOptions(input); const state = owner.snapshot(); if (state.state !== 'paused' || !state.canResume || !state.receivedBytes || state.totalBytes === null || state.totalBytes <= state.receivedBytes) throw error('INVALID_ARGUMENT'); } catch (cause) { owner.finishPhysical(); return Promise.reject(failure(cause)); }
      return operation('saveDownloadCheckpoint', entered, options, async (job, caps) => {
        if (!caps?.save || !session.saveCheckpoint) throw error('UNSUPPORTED'); check(job); pruneTokens(); if (knownTokens.size >= 128) throw error('RESOURCE_EXHAUSTED'); job.dispatched = true;
        const raw = await session.saveCheckpoint({ namespace, bindingId: options.bindingId, ttlMs: options.ttlMs, timeout: remaining(job), requestId: job.requestId });
        let receipt: DownloadCheckpointReceipt;
        try {
          const envelope = sandboxFields(raw, ['requestId', 'checkpoint']);
          if (Reflect.ownKeys(envelope).length !== 2 || envelope.requestId !== job.requestId) throw error('NETWORK_ERROR');
          receipt = validateDownloadCheckpointReceipt(envelope.checkpoint, caps.source);
          if (tokenInUse(receipt.token)) throw error('NETWORK_ERROR');
        } catch (failed) { job.unknown = true; throw failed; }
        // The original paused copy has already physically retired in a valid
        // save ACK. Keep only this fresh token's undelivered cleanup authority.
        job.preparedCleanup = () => cleanupToken(receipt.token);
        job.delivered = () => { if(receipt.expiresAt<=Date.now())throw error('TIMEOUT');validateDownloadCheckpointReceipt(receipt,caps.source);pruneTokens(); knownTokens.set(receipt.token, receipt.expiresAt); };
        job.sourceRetired = true; owner.retire(); check(job); return receipt;
      }, owner);
    },
    restoreDownloadTask(input: RestoreDownloadCheckpointOptions): Promise<DownloadTask> {
      const entered = Date.now(); let options; try { active(); options = snapshotRestoreDownloadCheckpointOptions(input); if (options.request.allowInsecureLocalhost && !development) throw error('INVALID_ARGUMENT'); } catch (cause) { return Promise.reject(failure(cause)); }
      return operation('restoreDownloadTask', entered, options, async (job, caps) => {
        if (!caps?.restore || !restore) throw error('UNSUPPORTED'); check(job); job.dispatched = true;
        const request = options.request;
        const raw = await restore.call(port, { namespace, token: options.token, bindingId: options.bindingId, refreshCredentials: options.refreshCredentials, request: { url: request.url, headers: { ...request.headers }, timeout: request.timeout!, maxBytes: request.maxBytes!, allowInsecureLocalhost: request.allowInsecureLocalhost === true }, timeout: remaining(job), requestId: job.requestId });
        let restored: RestoredDownloadCheckpoint;
        try { restored = restoreValue(raw, caps.source, request.maxBytes!); } catch (failed) { job.unknown = true; throw failed; }
        let task: DownloadTask | undefined;
        job.preparedCleanup = async () => { task?.dispose(); const result = await restored.release(); if (result !== null) throw error('MEDIA_ERROR'); };
        check(job);
        task = createRestoredTask({ ...request, signal: options.signal, onProgress: options.onProgress }, publish => { restored.attachPublisher(publish); return restored.session; }, restored.snapshot);
        check(job); return task;
      }, undefined, options.token);
    },
    releaseDownloadCheckpoint(input: ReleaseDownloadCheckpointOptions): Promise<{ released: true }> {
      const entered = Date.now(); let options; try { active(); options = snapshotReleaseDownloadCheckpointOptions(input); } catch (cause) { return Promise.reject(failure(cause)); }
      return operation('releaseDownloadCheckpoint', entered, options, async (job, caps) => {
        if (!caps?.release || !release) throw error('UNSUPPORTED'); check(job); job.dispatched = true;
        const raw = await release.call(port, { namespace, token: options.token, timeout: remaining(job), requestId: job.requestId }); if (raw !== null) { job.unknown = true; throw error('MEDIA_ERROR'); }
        knownTokens.delete(options.token); check(job); return { released: true };
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const job of [...jobs]) stop(job, error('CANCELLED')); },
  };
  return api;
}
