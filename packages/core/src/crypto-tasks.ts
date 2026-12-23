import { MizarError } from './errors.ts';
import { sandboxFields, sandboxEncodeBytes } from './sandbox-files.mjs';
import { validateCryptoTaskCapabilities, validateCryptoTaskReceipt, CRYPTO_MESSAGE_BYTES, CRYPTO_KEY_BYTES, CRYPTO_PHYSICAL_TASKS } from './crypto-task-contract.mjs';
import type { CryptoTaskCapabilities, CryptoDigestWire, CryptoHmacWire, ExpandedDigestAlgorithm } from './crypto-task-contract.mjs';
import type { MizarErrorCode } from './types.ts';
export type { CryptoTaskCapabilities, CryptoTaskSource, CryptoDigestWire, CryptoHmacWire, CryptoTaskReceipt, ExpandedDigestAlgorithm } from './crypto-task-contract.mjs';
export interface ExpandedDigestOptions { algorithm: ExpandedDigestAlgorithm; data: ArrayBuffer; timeout?: number; signal?: AbortSignal }
export interface HmacOptions { algorithm: 'HMAC-SHA256'; key: ArrayBuffer; data: ArrayBuffer; timeout?: number; signal?: AbortSignal }
export interface CryptoTaskPort {
  getCryptoTaskCapabilitiesSnapshot?(): CryptoTaskCapabilities | null;
  prepareCryptoTasks?(): Promise<void>;
  cryptoDigest?(wire: CryptoDigestWire): Promise<unknown>;
  cryptoHmac?(wire: CryptoHmacWire): Promise<unknown>;
  cancelCryptoTask?(wire: { requestId: string }): Promise<unknown>;
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
type Snapshot = { algorithm: ExpandedDigestAlgorithm | 'HMAC-SHA256'; data: ArrayBuffer; key?: ArrayBuffer; timeout: number; signal?: AbortSignal };
type Job = { requestId: string; deadline: number; snapshot?: Snapshot; terminal?: MizarError; started: boolean; finished: boolean; cancelSent: boolean; reject(error: MizarError): void; timer?: ReturnType<typeof setTimeout>; removeSignal(): void };
const physical = new Set<object>(); let generation = 0;
const error = (code: MizarErrorCode, message: string) => new MizarError(code, message);
function failure(input: unknown): MizarError { let code: MizarErrorCode = 'SYSTEM_ERROR'; try { if (input instanceof MizarError) return input; const d = input && typeof input === 'object' ? Object.getOwnPropertyDescriptor(input, 'code') : undefined; if (d && 'value' in d && ['UNSUPPORTED','INVALID_ARGUMENT','CANCELLED','TIMEOUT','RESOURCE_EXHAUSTED','SYSTEM_ERROR'].includes(d.value)) code = d.value as MizarErrorCode; } catch {} return error(code, 'The exact cryptographic provider did not complete'); }
function bytes(input: unknown, low: number, high: number): ArrayBuffer {
  let length: number; try { length = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!.call(input); } catch { throw error('INVALID_ARGUMENT', 'Crypto requires an ordinary ArrayBuffer'); }
  if (length > high) throw error('RESOURCE_EXHAUSTED', 'Crypto byte budget exceeded'); if (length < low) throw error('INVALID_ARGUMENT', 'Crypto key cannot be empty');
  const copy = new ArrayBuffer(length); try { new Uint8Array(copy).set(new Uint8Array(input as ArrayBuffer)); return copy; } catch { new Uint8Array(copy).fill(0); throw error('INVALID_ARGUMENT', 'Detached crypto buffer'); }
}
function snapshot(input: unknown, hmac: boolean): Snapshot {
  let raw: Record<string, unknown>; try { raw = sandboxFields(input, hmac ? ['algorithm','key','data','timeout','signal'] : ['algorithm','data','timeout','signal']); } catch { throw error('INVALID_ARGUMENT', 'Invalid own crypto options'); }
  if (!(hmac ? raw.algorithm === 'HMAC-SHA256' : ['SHA-384','SHA-512'].includes(raw.algorithm as string))) throw error('UNSUPPORTED', 'No registered crypto algorithm');
  const timeout = raw.timeout === undefined ? 30000 : raw.timeout; if (!Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 120000) throw error('INVALID_ARGUMENT', 'Crypto timeout must be 1..120000ms');
  const signal = raw.signal as AbortSignal | undefined; if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw error('INVALID_ARGUMENT', 'Invalid crypto cancellation signal');
  const data = bytes(raw.data, 0, CRYPTO_MESSAGE_BYTES); let key: ArrayBuffer | undefined;
  try { if (hmac) key = bytes(raw.key, 1, CRYPTO_KEY_BYTES); return { algorithm: raw.algorithm as Snapshot['algorithm'], data, key, timeout: timeout as number, signal }; }
  catch (cause) { new Uint8Array(data).fill(0); if (key) new Uint8Array(key).fill(0); throw cause; }
}
function clear(job: Job) { const value = job.snapshot; if (value) { new Uint8Array(value.data).fill(0); if (value.key) new Uint8Array(value.key).fill(0); value.data = new ArrayBuffer(0); value.key = undefined; job.snapshot = undefined; } }
/** Public cancellation is logical only. A dispatched job retains its copied
 * buffers and the physical admission token until the actual provider settles. */
export function createCryptoTaskAPI(port: CryptoTaskPort | undefined, run: Runner, assertActive: () => void) {
  const owner = ++generation, jobs = new Set<Job>(); let disposed = false, sequence = 0;
  const active = () => { assertActive(); if (disposed) throw error('CANCELLED', 'The original crypto owner retired'); };
  function capabilities(): CryptoTaskCapabilities | null { active(); const raw = port?.getCryptoTaskCapabilitiesSnapshot?.(); return raw == null ? null : validateCryptoTaskCapabilities(raw); }
  function stop(job: Job, cause: MizarError) { if (job.finished || job.terminal) return; job.terminal = cause; if (job.timer !== undefined) clearTimeout(job.timer); job.removeSignal(); job.reject(cause); if (job.started && !job.cancelSent) { job.cancelSent = true; try { void Promise.resolve(port?.cancelCryptoTask?.({ requestId: job.requestId })).catch(() => {}); } catch {} } else if (!job.started) { clear(job); jobs.delete(job); } }
  function check(job: Job) { active(); if (job.terminal) throw job.terminal; if (Date.now() >= job.deadline) throw error('TIMEOUT', 'Crypto original deadline exceeded'); if (job.snapshot?.signal?.aborted) throw error('CANCELLED', 'Crypto original signal aborted'); }
  async function invoke(input: unknown, hmac: boolean): Promise<ArrayBuffer> {
    const entered = Date.now(); active(); if (jobs.size >= 32) throw error('RESOURCE_EXHAUSTED', 'Crypto waiting quota exhausted'); const value = snapshot(input, hmac);
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const job: Job = { requestId: `crypto-${owner}-${++sequence}`, deadline: entered + value.timeout, snapshot: value, started: false, finished: false, cancelSent: false, reject, removeSignal() {} }; jobs.add(job);
      const abort = () => stop(job, error('CANCELLED', 'Crypto original signal aborted'));
      const finish = (result?: ArrayBuffer, cause?: unknown) => { if (job.finished) return; job.finished = true; if (job.timer !== undefined) clearTimeout(job.timer); job.removeSignal(); jobs.delete(job); if (!job.started) clear(job); if (job.terminal) return; if (cause) reject(failure(cause)); else resolve(result!); };
      try {
        if (value.signal) { job.removeSignal = () => { try { value.signal!.removeEventListener('abort', abort); } catch {} }; value.signal.addEventListener('abort', abort, { once: true }); }
        check(job); job.timer = setTimeout(() => stop(job, error('TIMEOUT', 'Crypto original deadline exceeded')), Math.max(1, job.deadline - Date.now()));
        void Promise.resolve().then(() => run(hmac ? 'hmac' : 'digest', 'SYSTEM_ERROR', async () => {
          try {
          check(job); if (port?.prepareCryptoTasks) await port.prepareCryptoTasks(); check(job);
          const declared = capabilities(), algorithm = job.snapshot!.algorithm;
          if (!declared || !(hmac ? declared.hmac.includes(algorithm as 'HMAC-SHA256') : declared.digest.includes(algorithm as ExpandedDigestAlgorithm)) || !(hmac ? port?.cryptoHmac : port?.cryptoDigest)) throw error('UNSUPPORTED', 'No exact cryptographic provider is declared');
          if (physical.size >= CRYPTO_PHYSICAL_TASKS) throw error('RESOURCE_EXHAUSTED', 'Actual crypto tasks are still pending');
          const held = job.snapshot!, wire = { algorithm, data: sandboxEncodeBytes(held.data), size: held.data.byteLength, requestId: job.requestId, timeout: 1 };
          const payload = hmac ? { ...wire, algorithm: 'HMAC-SHA256' as const, key: sandboxEncodeBytes(held.key!), keySize: held.key!.byteLength } : { ...wire, algorithm: algorithm as ExpandedDigestAlgorithm };
          check(job); payload.timeout = Math.min(held.timeout, Math.ceil(job.deadline - Date.now()));
          physical.add(job); job.started = true;
          try {
            const raw = await (hmac ? port!.cryptoHmac!(payload as CryptoHmacWire) : port!.cryptoDigest!(payload as CryptoDigestWire));
            check(job); const hash = validateCryptoTaskReceipt(raw, algorithm, wire.size, declared.source), output = new ArrayBuffer(hash.length / 2), bytes = new Uint8Array(output);
            for (let n = 0; n < bytes.length; n++) bytes[n] = parseInt(hash.slice(n * 2, n * 2 + 2), 16); check(job); return output;
          } finally { physical.delete(job); clear(job); }
          } catch (cause) { throw failure(cause); }
        })).then(result => finish(result), cause => finish(undefined, cause));
      } catch (cause) { stop(job, failure(cause)); finish(undefined, cause); }
    });
  }
  return { capabilities, digest: (options: ExpandedDigestOptions) => invoke(options, false), hmac: (options: HmacOptions) => invoke(options, true), dispose() { if (disposed) return; disposed = true; for (const job of [...jobs]) stop(job, error('CANCELLED', 'The original crypto owner retired')); } };
}
