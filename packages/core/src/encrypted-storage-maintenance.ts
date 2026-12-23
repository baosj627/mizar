import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { storageInspectionNamespace } from './storage-inspection.mjs';
import type { MizarErrorCode } from './types.ts';

/** App-only local snapshots. This is not encryption/authentication implemented
 * in JS: the original MMKV SDK and an isolated OS-protected native purpose own
 * files, installation binding, leases, candidate commits and recovery. */
export type EncryptedStorageMaintenanceSource = 'android-owned-encrypted-storage' | 'ios-owned-encrypted-storage' | 'harmony-owned-encrypted-storage';
export interface EncryptedStorageMaintenanceCapabilities {
  version: 1; backup: true; restore: true; release: true; keyRotation: boolean;
  source: EncryptedStorageMaintenanceSource; scope: 'same-install'; authentication: 'os-vault';
  maxBackups: 4; maxGenerations: 8; maxPairBytes: 67108864; maxPhysicalTasks: 4;
}
export interface EncryptedStorageBackupInfo { token: string; revision: number; bytes: number; createdAt: number }
export interface EncryptedStorageMaintenanceInfo { revision: number; generationCount: number; backups: EncryptedStorageBackupInfo[]; source: EncryptedStorageMaintenanceSource; scope: 'same-install'; authentication: 'os-vault' }
export interface EncryptedStorageMaintenanceWait { timeout?: number; signal?: AbortSignal }
export interface EncryptedStorageMaintenanceInfoOptions extends EncryptedStorageMaintenanceWait { id: string }
export interface CreateEncryptedStorageBackupOptions extends EncryptedStorageMaintenanceInfoOptions { key: string; expectedRevision: number }
export interface RestoreEncryptedStorageBackupOptions extends CreateEncryptedStorageBackupOptions { token: string; currentKey?: string }
export interface RotateEncryptedStorageKeyOptions extends EncryptedStorageMaintenanceInfoOptions { oldKey: string; newKey: string; expectedRevision: number }
export interface ReleaseEncryptedStorageBackupOptions extends EncryptedStorageMaintenanceInfoOptions { token: string; expectedRevision: number }
export interface EncryptedStorageBackupReceipt extends EncryptedStorageBackupInfo { source: EncryptedStorageMaintenanceSource; scope: 'same-install'; authentication: 'os-vault' }
export interface EncryptedStorageRestoreReceipt { restored: true; revision: number; source: EncryptedStorageMaintenanceSource; scope: 'same-install'; authentication: 'os-vault' }
export interface EncryptedStorageReleaseReceipt { released: true; revision: number; source: EncryptedStorageMaintenanceSource; scope: 'same-install'; authentication: 'os-vault' }
export interface EncryptedStorageRotationReceipt { rotated: true; revision: number; source: EncryptedStorageMaintenanceSource; scope: 'same-install'; authentication: 'os-vault' }
export interface EncryptedStorageMaintenanceAPI {
  getEncryptedStorageMaintenanceCapabilities(options?: EncryptedStorageMaintenanceWait): Promise<EncryptedStorageMaintenanceCapabilities | null>;
  getEncryptedStorageMaintenanceInfo(options: EncryptedStorageMaintenanceInfoOptions): Promise<EncryptedStorageMaintenanceInfo>;
  createEncryptedStorageBackup(options: CreateEncryptedStorageBackupOptions): Promise<EncryptedStorageBackupReceipt>;
  restoreEncryptedStorageBackup(options: RestoreEncryptedStorageBackupOptions): Promise<EncryptedStorageRestoreReceipt>;
  releaseEncryptedStorageBackup(options: ReleaseEncryptedStorageBackupOptions): Promise<EncryptedStorageReleaseReceipt>;
  rotateEncryptedStorageKey(options: RotateEncryptedStorageKeyOptions): Promise<EncryptedStorageRotationReceipt>;
}
export const encryptedStorageMaintenanceOperations = ['getEncryptedStorageMaintenanceCapabilities', 'getEncryptedStorageMaintenanceInfo', 'createEncryptedStorageBackup', 'restoreEncryptedStorageBackup', 'releaseEncryptedStorageBackup', 'rotateEncryptedStorageKey'] as const;
export type EncryptedStorageMaintenanceOperation = typeof encryptedStorageMaintenanceOperations[number];
/** Private dispatch fence. Never serialized, never a business cancellation ACK. */
export interface EncryptedStorageMaintenanceDispatchGuard {
  readonly deadline: number;
  active(): boolean;
  onRetire(listener: () => void): () => void;
}
export interface EncryptedStorageMaintenancePort {
  /** Settle after an explicit original native physical-completion ACK, or known
   * zero-physical-dispatch retirement. Once dispatched, a timeout/disposed
   * callback or unknown close keeps the promise pending. */
  invoke(operation: EncryptedStorageMaintenanceOperation, wire: Record<string, unknown>, guard?: EncryptedStorageMaintenanceDispatchGuard): Promise<unknown>;
  available(operation: EncryptedStorageMaintenanceOperation): boolean;
}
const sources = ['android-owned-encrypted-storage', 'ios-owned-encrypted-storage', 'harmony-owned-encrypted-storage'];
const codes = ['NOT_INITIALIZED','UNSUPPORTED','INVALID_ARGUMENT','TIMEOUT','CANCELLED','STORAGE_ERROR','SYSTEM_ERROR','PERMISSION_DENIED','RESOURCE_EXHAUSTED'];
const failure = (code: MizarErrorCode = 'STORAGE_ERROR') => new MizarError(code, 'Local protected storage maintenance did not complete; existing data was not cleared');
const redacted = (cause: unknown) => {
  const descriptor = cause && typeof cause === 'object' ? Object.getOwnPropertyDescriptor(cause, 'code') : undefined;
  return failure(descriptor && 'value' in descriptor && codes.includes(descriptor.value) ? descriptor.value : 'STORAGE_ERROR');
};
function fields(input: unknown, names: string[], exact = false, code: MizarErrorCode = 'INVALID_ARGUMENT'): Record<string, unknown> {
  try { const raw = sandboxFields(input, names); if (exact && Object.keys(raw).length !== names.length) throw failure(code); return raw; } catch { throw failure(code); }
}
function integer(value: unknown, maximum = Number.MAX_SAFE_INTEGER, code: MizarErrorCode = 'INVALID_ARGUMENT'): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > maximum) throw failure(code); return value;
}
function id(value: unknown): string { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw failure('INVALID_ARGUMENT'); return value; }
function token(value: unknown, code: MizarErrorCode = 'INVALID_ARGUMENT'): string { if (typeof value !== 'string' || !/^eb1\.[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)) throw failure(code); return value; }
function provenance(raw: Record<string, unknown>, expected?: string) {
  if (!sources.includes(raw.source as string) || expected !== undefined && raw.source !== expected || raw.scope !== 'same-install' || raw.authentication !== 'os-vault') throw failure();
}
export function validateEncryptedStorageMaintenanceCapabilities(input: unknown): EncryptedStorageMaintenanceCapabilities | null {
  if (input === null) return null;
  const raw = fields(input, ['version','backup','restore','release','keyRotation','source','scope','authentication','maxBackups','maxGenerations','maxPairBytes','maxPhysicalTasks'], true, 'STORAGE_ERROR'); provenance(raw);
  if (raw.version !== 1 || raw.backup !== true || raw.restore !== true || raw.release !== true || typeof raw.keyRotation !== 'boolean' || raw.maxBackups !== 4 || raw.maxGenerations !== 8 || raw.maxPairBytes !== 67108864 || raw.maxPhysicalTasks !== 4) throw failure();
  return Object.freeze({ ...raw }) as unknown as EncryptedStorageMaintenanceCapabilities;
}
function backupInfo(input: unknown): EncryptedStorageBackupInfo {
  const raw = fields(input, ['token','revision','bytes','createdAt'], true, 'STORAGE_ERROR'); token(raw.token, 'STORAGE_ERROR'); integer(raw.revision, Number.MAX_SAFE_INTEGER, 'STORAGE_ERROR');
  if (integer(raw.bytes, 67108864, 'STORAGE_ERROR') < 1 || integer(raw.createdAt, Number.MAX_SAFE_INTEGER, 'STORAGE_ERROR') < 1) throw failure();
  return Object.freeze({ ...raw }) as unknown as EncryptedStorageBackupInfo;
}
export function validateEncryptedStorageMaintenanceInfo(input: unknown): EncryptedStorageMaintenanceInfo {
  const raw = fields(input, ['revision','generationCount','backups','source','scope','authentication'], true, 'STORAGE_ERROR'); provenance(raw);
  const revision = integer(raw.revision, Number.MAX_SAFE_INTEGER, 'STORAGE_ERROR'); integer(raw.generationCount, 8, 'STORAGE_ERROR');
  if (!Array.isArray(raw.backups) || raw.backups.length > 4) throw failure();
  // Do not invoke a caller/port-controlled map or indexed getter. Native JSON
  // arrays are dense and contain only their own numbered values and length.
  const rows = raw.backups, count = rows.length;
  if (Reflect.ownKeys(rows).length !== count + 1) throw failure();
  const backups: EncryptedStorageBackupInfo[] = [], tokens = new Set<string>();
  for (let index = 0; index < count; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(rows, String(index));
    if (!descriptor || !('value' in descriptor)) throw failure();
    backups.push(backupInfo(descriptor.value));
  }
  for (const backup of backups) { if (tokens.has(backup.token) || backup.revision > revision) throw failure(); tokens.add(backup.token); }
  return Object.freeze({ ...raw, backups: Object.freeze(backups) }) as unknown as EncryptedStorageMaintenanceInfo;
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
type Job = { reject(cause: MizarError): void; stop?: MizarError; actual?: Promise<unknown>; dispatched: boolean; finished: boolean; detach(): void; clearSecret(): void; retireListeners: Set<() => void>; timer?: ReturnType<typeof setTimeout> };
// Shared raw-port replacement cannot multiply actual pending work. Raw native
// bridge helpers additionally share their ledger by the original bridge object.
const physical = new WeakMap<EncryptedStorageMaintenancePort, Set<Job>>();
const physicalSources = new WeakMap<EncryptedStorageMaintenancePort, string>();
let ownerSequence = 0;
export function createEncryptedStorageMaintenanceAPI(port: EncryptedStorageMaintenancePort | undefined, namespace: string, run: Runner, assertActive: () => void): EncryptedStorageMaintenanceAPI & { available(operation: EncryptedStorageMaintenanceOperation): boolean; dispose(): void } {
  storageInspectionNamespace(namespace);
  let disposed = false, sequence = 0; const ownerId = ++ownerSequence, jobs = new Set<Job>();
  let rawJobs = port ? physical.get(port) : undefined; if (port && !rawJobs) { rawJobs = new Set(); physical.set(port, rawJobs); }
  const active = () => { assertActive(); if (disposed) throw failure('CANCELLED'); };
  const available = (operation: EncryptedStorageMaintenanceOperation) => !disposed && !!port && typeof port.invoke === 'function' && typeof port.available === 'function' && port.available(operation);
  const stop = (job: Job, cause: MizarError) => {
    if (job.finished || job.stop) return; job.stop = cause;
    if (job.timer !== undefined) clearTimeout(job.timer); job.clearSecret(); job.detach();
    for (const retire of job.retireListeners) { try { retire(); } catch {} }
    job.retireListeners.clear(); job.reject(cause);
  };
  function operation<T>(name: EncryptedStorageMaintenanceOperation, input: unknown, work: (raw: unknown, options: Record<string, unknown>, requestId: string) => T): Promise<T> {
    const entered = Date.now(); try { active(); if (jobs.size >= 32) throw failure('RESOURCE_EXHAUSTED'); } catch (cause) { return Promise.reject(redacted(cause)); }
    // Admission precedes even caller-controlled signal getters/reentry.
    return new Promise<T>((resolve, reject) => {
      const job: Job = { reject, dispatched: false, finished: false, detach() {}, clearSecret() {}, retireListeners: new Set() }; jobs.add(job);
      const complete = (value?: T, cause?: unknown) => {
        if (job.finished) return; job.finished = true; if (job.timer !== undefined) clearTimeout(job.timer); job.clearSecret(); job.detach(); job.retireListeners.clear(); jobs.delete(job); rawJobs?.delete(job);
        if (job.stop) return; if (cause) reject(redacted(cause)); else resolve(value!);
      };
      let options: Record<string, unknown>, deadline: number, signal: AbortSignal | undefined;
      const check = () => {
        active(); if (job.stop) throw job.stop; if (job.finished) throw failure('CANCELLED');
        if (signal?.aborted) throw failure('CANCELLED');
        // Signal accessors may synchronously retire this owner or take time.
        active(); if (job.stop) throw job.stop; if (job.finished) throw failure('CANCELLED');
        if (Date.now() >= deadline) throw failure('TIMEOUT');
      };
      try {
        const names = name === 'getEncryptedStorageMaintenanceCapabilities' ? ['timeout','signal'] : name === 'getEncryptedStorageMaintenanceInfo' ? ['id','timeout','signal'] : name === 'releaseEncryptedStorageBackup' ? ['id','token','expectedRevision','timeout','signal'] : name === 'rotateEncryptedStorageKey' ? ['id','oldKey','newKey','expectedRevision','timeout','signal'] : ['id','key','expectedRevision','timeout','signal',...(name === 'restoreEncryptedStorageBackup' ? ['token','currentKey'] : [])];
        options = fields(input ?? {}, names); job.clearSecret = () => { delete options.key; delete options.oldKey; delete options.newKey; delete options.currentKey; };
        if (name !== 'getEncryptedStorageMaintenanceCapabilities') options.id = id(options.id);
        if (name === 'createEncryptedStorageBackup' || name === 'restoreEncryptedStorageBackup') { if (typeof options.key !== 'string' || !/^[!-~]{16}$/.test(options.key)) throw failure('INVALID_ARGUMENT'); }
        if (name === 'restoreEncryptedStorageBackup' && options.currentKey !== undefined && (typeof options.currentKey !== 'string' || !/^[!-~]{16}$/.test(options.currentKey))) throw failure('INVALID_ARGUMENT');
        if (name === 'rotateEncryptedStorageKey' && (typeof options.oldKey !== 'string' || !/^[!-~]{16}$/.test(options.oldKey) || typeof options.newKey !== 'string' || !/^[!-~]{16}$/.test(options.newKey) || options.oldKey === options.newKey)) throw failure('INVALID_ARGUMENT');
        if (name === 'restoreEncryptedStorageBackup' || name === 'releaseEncryptedStorageBackup') options.token = token(options.token);
        if (name.startsWith('create') || name.startsWith('restore') || name.startsWith('release') || name.startsWith('rotate')) options.expectedRevision = integer(options.expectedRevision, Number.MAX_SAFE_INTEGER - 1);
        const timeout = options.timeout === undefined ? 30000 : integer(options.timeout, 120000); if (timeout < 1) throw failure('INVALID_ARGUMENT'); deadline = entered + timeout;
        if (options.signal !== undefined) { signal = options.signal as AbortSignal; if (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function') throw failure('INVALID_ARGUMENT'); }
        const abort = () => stop(job, failure('CANCELLED'));
        if (signal) { const captured = signal, remove = signal.removeEventListener; job.detach = () => { try { remove.call(captured, 'abort', abort); } catch {} }; signal.addEventListener('abort', abort, { once: true }); }
        check(); job.timer = setTimeout(() => stop(job, failure('TIMEOUT')), Math.max(1, deadline - Date.now()));
        const requestId = `encrypted-maintenance-${ownerId}-${++sequence}`;
        void Promise.resolve().then(() => run(name, 'STORAGE_ERROR', () => {
          if (job.actual) return job.actual;
          if (job.dispatched) throw failure('CANCELLED');
          check(); if (!port || typeof port.invoke !== 'function') { if (name === 'getEncryptedStorageMaintenanceCapabilities') return Promise.resolve(null); throw failure('UNSUPPORTED'); }
          if (!available(name)) { if (name === 'getEncryptedStorageMaintenanceCapabilities') return Promise.resolve(null); throw failure('UNSUPPORTED'); }
          const invoke = port.invoke; check();
          if (rawJobs!.size >= 4) throw failure('RESOURCE_EXHAUSTED'); rawJobs!.add(job); job.dispatched = true;
          const wire: Record<string, unknown> = { ...options, namespace, requestId, timeout: Math.max(1, Math.ceil(deadline - Date.now())) }; delete wire.signal;
          // Raw port snapshots this bounded wire synchronously, before its
          // handshake. No supplied key is kept in a public returned closure.
          let actual: Promise<unknown>;
          const guard: EncryptedStorageMaintenanceDispatchGuard = {
            deadline,
            active() { try { check(); return true; } catch { return false; } },
            onRetire(listener) { if (job.stop || job.finished) { listener(); return () => {}; } job.retireListeners.add(listener); return () => job.retireListeners.delete(listener); },
          };
          try { actual = Promise.resolve(invoke.call(port, name, wire, guard)); }
          catch { actual = new Promise(() => {}); /* Possibly dispatched: unknown is not a physical-completion ACK. */ }
          for (const secret of ['key','oldKey','newKey','currentKey']) { delete wire[secret]; delete options[secret]; }
          job.actual = actual; return actual;
        })).then(async raw => {
          // run() may end logical waiting before its already-dispatched body.
          if (job.actual) { try { raw = await job.actual; } catch (cause) { complete(undefined, cause); return; } }
          try {
            check(); const value = work(raw, options, requestId);
            if (port && value !== null) {
              const confirmed = value as Record<string, unknown>;
              provenance(confirmed, physicalSources.get(port));
              physicalSources.set(port, confirmed.source as string);
            }
            complete(value);
          } catch (cause) { complete(undefined, cause); }
        }, async cause => { if (job.actual) { try { await job.actual; } catch {} } complete(undefined, cause); }).catch(() => {});
      } catch (cause) { complete(undefined, cause); }
    });
  }
  const envelope = (input: unknown, names: string[], requestId: string) => { const raw = fields(input, names, true, 'STORAGE_ERROR'); if (raw.requestId !== requestId) throw failure(); return raw; };
  return {
    available,
    getEncryptedStorageMaintenanceCapabilities: input => operation('getEncryptedStorageMaintenanceCapabilities', input, validateEncryptedStorageMaintenanceCapabilities),
    getEncryptedStorageMaintenanceInfo: input => operation('getEncryptedStorageMaintenanceInfo', input, validateEncryptedStorageMaintenanceInfo),
    createEncryptedStorageBackup: input => operation('createEncryptedStorageBackup', input, (value, options, requestId) => {
      const raw = envelope(value, ['requestId','backup'], requestId), backup = fields(raw.backup, ['token','revision','bytes','createdAt','source','scope','authentication'], true, 'STORAGE_ERROR'); provenance(backup);
      const { source, scope, authentication, ...detail } = backup; const confirmed = backupInfo(detail); if (confirmed.revision !== (options.expectedRevision as number) + 1) throw failure();
      return { ...confirmed, source, scope, authentication } as EncryptedStorageBackupReceipt;
    }),
    restoreEncryptedStorageBackup: input => operation('restoreEncryptedStorageBackup', input, (value, options, requestId) => {
      const raw = envelope(value, ['requestId','restored','revision','source','scope','authentication'], requestId); provenance(raw);
      if (raw.restored !== true || integer(raw.revision, Number.MAX_SAFE_INTEGER, 'STORAGE_ERROR') !== (options.expectedRevision as number) + 1) throw failure(); const { requestId: _id, ...receipt } = raw; return receipt as unknown as EncryptedStorageRestoreReceipt;
    }),
    releaseEncryptedStorageBackup: input => operation('releaseEncryptedStorageBackup', input, (value, options, requestId) => {
      const raw = envelope(value, ['requestId','released','revision','source','scope','authentication'], requestId); provenance(raw);
      if (raw.released !== true || integer(raw.revision, Number.MAX_SAFE_INTEGER, 'STORAGE_ERROR') !== (options.expectedRevision as number) + 1) throw failure(); const { requestId: _id, ...receipt } = raw; return receipt as unknown as EncryptedStorageReleaseReceipt;
    }),
    rotateEncryptedStorageKey: input => operation('rotateEncryptedStorageKey', input, (value, options, requestId) => {
      const raw = envelope(value, ['requestId','rotated','revision','source','scope','authentication'], requestId); provenance(raw);
      if (raw.rotated !== true || integer(raw.revision, Number.MAX_SAFE_INTEGER, 'STORAGE_ERROR') !== (options.expectedRevision as number) + 1) throw failure(); const { requestId: _id, ...receipt } = raw; return receipt as unknown as EncryptedStorageRotationReceipt;
    }),
    dispose() { if (disposed) return; disposed = true; for (const job of jobs) stop(job, failure('CANCELLED')); },
  };
}
