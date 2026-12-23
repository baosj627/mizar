import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
export interface ARContextOptions { timeout?: number; signal?: AbortSignal }
export function snapshotAROptions(input: unknown = {}): ARContextOptions & { timeout: number } {
  try { const raw = sandboxFields(input, ['timeout','signal']), timeout = raw.timeout === undefined ? 5000 : raw.timeout, signal = raw.signal as AbortSignal | undefined;
    if (!Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 120000 || signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw 0;
    return Object.freeze({ timeout: Number(timeout), ...(signal === undefined ? {} : { signal }) });
  } catch { throw new MizarError('INVALID_ARGUMENT', 'Invalid bounded AR options'); }
}
