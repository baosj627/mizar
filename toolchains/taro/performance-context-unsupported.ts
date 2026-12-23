import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
import type { PerformanceContext, PerformanceContextOptions, PerformancePort, PerformanceContextOwner, CapturedPerformanceContext, PerformanceCapabilities, PerformanceSnapshot, PerformanceSnapshotSource, PerformanceFrameSample, PerformanceFrameSource } from '../../packages/core/src/performance-context.ts';
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Invalid bounded performance context options');
const unsupported = () => new MizarError('UNSUPPORTED', 'This WeChat target has no OS process/display performance provider');
// Preserve internal import names for unused cross-renderer modules, but never
// admit a claimed native receipt as a WeChat SDK metric or advertised source.
export function validatePerformanceCapabilities(_input: unknown): PerformanceCapabilities { throw unsupported(); }
export function validatePerformanceSnapshot(_input: unknown, _source: PerformanceSnapshotSource): PerformanceSnapshot { throw unsupported(); }
export function validatePerformanceFrameSample(_input: unknown, _source: PerformanceFrameSource): PerformanceFrameSample { throw unsupported(); }
export function snapshotPerformanceContextOptions(input: unknown = {}): PerformanceContextOptions & { timeout: number } {
  let raw: Record<string, unknown>;
  try { if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw invalid(); raw = sandboxFields(input, ['timeout', 'signal']); } catch { throw invalid(); }
  const timeout = raw.timeout === undefined ? 5000 : raw.timeout;
  if (typeof timeout !== 'number' || !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120000) throw invalid();
  const signal = raw.signal as AbortSignal | undefined;
  try { if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw invalid(); } catch { throw invalid(); }
  return Object.freeze({ timeout, ...(signal === undefined ? {} : { signal }) });
}
/** The WeChat SDK has no admitted source for this App-only OS process/display
 * contract. There is no fabricated context, metric, callback, source or slot. */
export function createOwnedPerformanceContextFactory(_port: PerformancePort | undefined, assertActive: () => void, ownerSource?: () => PerformanceContextOwner | undefined) {
  let retired = false;
  return {
    available: () => false,
    async createPerformanceContext(input: PerformanceContextOptions = {}, captured?: CapturedPerformanceContext): Promise<PerformanceContext> {
      assertActive(); if (retired) throw new MizarError('CANCELLED', 'The original performance owner retired');
      const options = snapshotPerformanceContextOptions(input), owner = captured ? captured.owner : ownerSource?.(), deadline = captured?.deadline ?? Date.now() + options.timeout;
      if (typeof deadline !== 'number' || !Number.isSafeInteger(deadline) || deadline < 0 || Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Performance preparation deadline expired');
      if (options.signal?.aborted || owner && !owner.active()) throw new MizarError('CANCELLED', 'The original performance owner retired');
      throw unsupported();
    },
    async dispose() { retired = true; },
  };
}
