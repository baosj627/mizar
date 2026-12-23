import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
import type { MizarErrorCode } from '../../packages/core/src/types.ts';
import type { CryptoTaskPort, ExpandedDigestOptions, HmacOptions } from '../../packages/core/src/crypto-tasks.ts';
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
type Waiting = { done: boolean; deadline: number; reject(error: MizarError): void; finish(error: MizarError): void };
const fail = (code: MizarErrorCode) => new MizarError(code, 'This WeChat target has no registered advanced cryptographic provider');
function length(input: unknown, minimum: number, maximum: number) {
  let bytes: number;
  try { bytes = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!.call(input); }
  catch { throw fail('INVALID_ARGUMENT'); }
  if (bytes > maximum) throw fail('RESOURCE_EXHAUSTED'); if (bytes < minimum) throw fail('INVALID_ARGUMENT');
  try { new Uint8Array(input as ArrayBuffer); } catch { throw fail('INVALID_ARGUMENT'); }
}
function prepare(input: unknown, hmac: boolean) {
  let raw: Record<string, unknown>;
  try { raw = sandboxFields(input, hmac ? ['algorithm', 'key', 'data', 'timeout', 'signal'] : ['algorithm', 'data', 'timeout', 'signal']); }
  catch { throw fail('INVALID_ARGUMENT'); }
  if (!(hmac ? raw.algorithm === 'HMAC-SHA256' : ['SHA-384', 'SHA-512'].includes(raw.algorithm as string))) throw fail('UNSUPPORTED');
  const timeout = raw.timeout === undefined ? 30000 : raw.timeout;
  if (!Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 120000) throw fail('INVALID_ARGUMENT');
  const signal = raw.signal as AbortSignal | undefined;
  try { if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw fail('INVALID_ARGUMENT'); } catch { throw fail('INVALID_ARGUMENT'); }
  length(raw.data, 0, 2097152); if (hmac) length(raw.key, 1, 4096);
  // No provider exists in this target, so retain only validated timing/signal
  // metadata. Never copy, retain, encode, clear or dispatch the caller's secret.
  return { timeout: timeout as number, signal };
}
function normalize(error: unknown) { try { if (error instanceof MizarError) return error; const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; if (d && 'value' in d && ['UNSUPPORTED', 'INVALID_ARGUMENT', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED'].includes(d.value)) return fail(d.value as MizarErrorCode); } catch {} return fail('SYSTEM_ERROR'); }
/** Backend-specific absence, not a fake engine or removed mz method. Original
 * SHA-256 remains in core/crypto.ts; App/H5 never resolve this exact alias. */
export function createCryptoTaskAPI(_port: CryptoTaskPort | undefined, run: Runner, assertActive: () => void) {
  let disposed = false; const waiting = new Set<Waiting>();
  const active = () => { assertActive(); if (disposed) throw fail('CANCELLED'); };
  async function invoke(input: unknown, hmac: boolean): Promise<ArrayBuffer> {
    const entered = Date.now(); active(); if (waiting.size >= 32) throw fail('RESOURCE_EXHAUSTED'); const options = prepare(input, hmac);
    return new Promise<ArrayBuffer>((_resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined, remove = () => {};
      const job: Waiting = { done: false, deadline: entered + options.timeout, reject, finish(error) { if (job.done) return; job.done = true; if (timer !== undefined) clearTimeout(timer); remove(); waiting.delete(job); reject(error); } };
      const abort = () => job.finish(fail('CANCELLED'));
      const check = () => { active(); if (job.done) throw fail('CANCELLED'); if (Date.now() >= job.deadline) throw fail('TIMEOUT'); if (options.signal?.aborted) throw fail('CANCELLED'); };
      waiting.add(job);
      try {
        if (options.signal) { const signal = options.signal, add = signal.addEventListener, off = signal.removeEventListener; remove = () => { try { off.call(signal, 'abort', abort); } catch {} }; add.call(signal, 'abort', abort, { once: true }); }
        check(); timer = setTimeout(() => job.finish(fail('TIMEOUT')), Math.max(1, job.deadline - Date.now()));
        void Promise.resolve().then(() => run<ArrayBuffer>(hmac ? 'hmac' : 'digest', 'SYSTEM_ERROR', async () => { check(); throw fail('UNSUPPORTED'); })).then(() => job.finish(fail('SYSTEM_ERROR')), error => job.finish(normalize(error)));
      } catch (error) { job.finish(normalize(error)); }
    });
  }
  return { capabilities() { active(); return null; }, digest: (input: ExpandedDigestOptions) => invoke(input, false), hmac: (input: HmacOptions) => invoke(input, true), dispose() { if (disposed) return; disposed = true; for (const job of [...waiting]) job.finish(fail('CANCELLED')); } };
}
