import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
export type PerformanceSnapshotSource = 'android-process' | 'ios-mach' | 'harmony-hidebug';
export type PerformanceFrameSource = 'android-choreographer' | 'ios-display-link' | 'harmony-display-sync';
export interface PerformanceCapabilities { version: 1; snapshot: boolean; frames: boolean; snapshotSource: PerformanceSnapshotSource | null; frameSource: PerformanceFrameSource | null; maxFrameSessions: 8; minIntervalMs: 500; maxIntervalMs: 10000 }
export interface PerformanceSnapshot { source: PerformanceSnapshotSource; timestamp: number; monotonicMs: number; cpuTimeMs: number | null; cpuUsageRatio: number | null; memory: { residentBytes: number | null; pssBytes: number | null; nativeHeapBytes: number | null } }
/** Counts actual OS display callbacks, not rendered Lynx/GPU/presented frames. */
export interface PerformanceFrameSample { source: PerformanceFrameSource; sequence: number; timestamp: number; windowStartMs: number; windowEndMs: number; intervals: number; callbackRate: number; lastIntervalMs: number }
export interface PerformanceContextOptions { timeout?: number; signal?: AbortSignal }
export interface PerformanceFrameOptions extends PerformanceContextOptions { intervalMs?: number }
export interface PerformanceCpuUsageOptions extends PerformanceContextOptions { intervalMs?: number }
/** Fresh cumulative self-process CPU readings divided by their original native
 * monotonic interval. A total multi-core process ratio can exceed one; this is
 * not a machine-wide percentage, rendered FPS or a precise atomic profiler. */
export interface PerformanceCpuUsageSample {
  method: 'process-cpu-time-delta'; source: PerformanceSnapshotSource; normalization: 'single-logical-core';
  timestamp: number; windowStartMs: number; windowEndMs: number; elapsedMs: number;
  cpuTimeStartMs: number; cpuTimeEndMs: number; cpuDeltaMs: number; cpuUsageRatio: number;
}
/** Existing OS lifecycle events delimit this original observation. Observed
 * inactive/background/unknown transitions must permanently retire the lease;
 * this does not promise detection of OS pauses outside that event delivery. */
export interface PerformanceCpuMeasurementLease {
  source: PerformanceSnapshotSource;
  active(): boolean;
  onRetire(listener: () => void): () => void;
  close(): Promise<void>;
}
export interface PerformanceContextState { disposed: boolean; listening: boolean; pending: boolean; cleanupUnknown: boolean }
export interface PerformanceContext {
  getCapabilities(): PerformanceCapabilities;
  getState(): PerformanceContextState;
  getSnapshot(options?: PerformanceContextOptions): Promise<PerformanceSnapshot>;
  measureCpuUsage(options?: PerformanceCpuUsageOptions): Promise<PerformanceCpuUsageSample>;
  start(listener: (sample: PerformanceFrameSample) => void, options?: PerformanceFrameOptions): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
}
export interface PerformancePort {
  getPerformanceCapabilities?(): Promise<unknown>;
  getPerformanceSnapshot?(): Promise<unknown>;
  /** A rejection may only release registration ownership after actual cleanup;
   * an unacknowledged registration/close must report own-data physicalPending. */
  beginCpuMeasurement?(source: PerformanceSnapshotSource): Promise<PerformanceCpuMeasurementLease>;
  subscribePerformanceFrames?(input: { intervalMs: number }, publish: (sample: PerformanceFrameSample) => void): Promise<() => Promise<void>>;
}
export interface PerformanceContextOwner { active(): boolean; onRetire(listener: () => void): () => void }
export interface CapturedPerformanceContext { deadline: number; owner?: PerformanceContextOwner }
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Invalid bounded performance context options');
function performanceFailure(error: unknown, operation: string): MizarError {
  let code: MizarError['code'] = 'SYSTEM_ERROR';
  try { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; if (d && 'value' in d && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED', 'SYSTEM_ERROR'].includes(d.value)) code = d.value; } catch { /* No provider getter/string/cause crosses this facade. */ }
  return new MizarError(code, 'Actual performance work or retirement did not complete', { operation });
}
function fields(input: unknown, allowed: string[], count?: number) {
  try { if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw 0; const raw = sandboxFields(input, allowed); if (count !== undefined && Object.keys(raw).length !== count) throw 0; return raw; }
  catch { throw new MizarError('SYSTEM_ERROR', 'Invalid actual performance receipt'); }
}
const safe = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
const nullable = (value: unknown, check = finite) => value === null || check(value);
export function validatePerformanceCapabilities(input: unknown): PerformanceCapabilities {
  const raw = fields(input, ['version', 'snapshot', 'frames', 'snapshotSource', 'frameSource', 'maxFrameSessions', 'minIntervalMs', 'maxIntervalMs'], 8);
  if (raw.version !== 1 || typeof raw.snapshot !== 'boolean' || typeof raw.frames !== 'boolean' || raw.maxFrameSessions !== 8 || raw.minIntervalMs !== 500 || raw.maxIntervalMs !== 10000 || (raw.snapshot ? !['android-process', 'ios-mach', 'harmony-hidebug'].includes(raw.snapshotSource as string) : raw.snapshotSource !== null) || (raw.frames ? !['android-choreographer', 'ios-display-link', 'harmony-display-sync'].includes(raw.frameSource as string) : raw.frameSource !== null)) throw new MizarError('SYSTEM_ERROR', 'Unknown performance source or real limit');
  if (raw.snapshot && raw.frames && ({ 'android-process': 'android-choreographer', 'ios-mach': 'ios-display-link', 'harmony-hidebug': 'harmony-display-sync' } as Record<string, string>)[raw.snapshotSource as string] !== raw.frameSource) throw new MizarError('SYSTEM_ERROR', 'Performance sources do not share an actual platform owner');
  return Object.freeze(raw) as unknown as PerformanceCapabilities;
}
export function validatePerformanceSnapshot(input: unknown, source: PerformanceSnapshotSource): PerformanceSnapshot {
  const raw = fields(input, ['source', 'timestamp', 'monotonicMs', 'cpuTimeMs', 'cpuUsageRatio', 'memory'], 6), memory = fields(raw.memory, ['residentBytes', 'pssBytes', 'nativeHeapBytes'], 3);
  if (raw.source !== source || !safe(raw.timestamp) || !finite(raw.monotonicMs) || !nullable(raw.cpuTimeMs) || !nullable(raw.cpuUsageRatio) || raw.cpuUsageRatio !== null && (raw.cpuUsageRatio as number) > 1024 || Object.values(memory).some(value => !nullable(value, safe)) || raw.cpuTimeMs === null && raw.cpuUsageRatio === null && Object.values(memory).every(value => value === null)) throw new MizarError('SYSTEM_ERROR', 'Process snapshot is empty, malformed or from another source');
  return Object.freeze({ ...raw, memory: Object.freeze({ ...memory }) }) as unknown as PerformanceSnapshot;
}
export function validatePerformanceFrameSample(input: unknown, source: PerformanceFrameSource): PerformanceFrameSample {
  const raw = fields(input, ['source', 'sequence', 'timestamp', 'windowStartMs', 'windowEndMs', 'intervals', 'callbackRate', 'lastIntervalMs'], 8);
  if (raw.source !== source || !safe(raw.sequence) || raw.sequence < 1 || !safe(raw.timestamp) || !finite(raw.windowStartMs) || !finite(raw.windowEndMs) || raw.windowEndMs <= raw.windowStartMs || !safe(raw.intervals) || raw.intervals < 1 || raw.intervals > 100000 || !finite(raw.callbackRate) || !finite(raw.lastIntervalMs) || raw.lastIntervalMs <= 0 || raw.lastIntervalMs > raw.windowEndMs - raw.windowStartMs || raw.windowEndMs - raw.windowStartMs > 60000) throw new MizarError('SYSTEM_ERROR', 'Invalid actual display-callback window');
  const expected = raw.intervals * 1000 / (raw.windowEndMs - raw.windowStartMs);
  if (expected > 1000 || Math.abs(raw.callbackRate - expected) > Math.max(1e-6, expected * 1e-9)) throw new MizarError('SYSTEM_ERROR', 'Callback rate does not match the real timestamps and interval count');
  return Object.freeze(raw) as unknown as PerformanceFrameSample;
}
export function snapshotPerformanceContextOptions(input: unknown = {}): PerformanceContextOptions & { timeout: number } {
  let raw: Record<string, unknown>; try { raw = fields(input, ['timeout', 'signal']); } catch { throw invalid(); }
  const timeout = raw.timeout === undefined ? 5000 : raw.timeout;
  if (!safe(timeout) || timeout < 1 || timeout > 120000) throw invalid();
  const signal = raw.signal as AbortSignal | undefined;
  try { if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw invalid(); } catch { throw invalid(); }
  return Object.freeze({ timeout, ...(signal === undefined ? {} : { signal }) });
}
export function snapshotPerformanceCpuUsageOptions(input: unknown = {}): PerformanceCpuUsageOptions & { timeout: number; intervalMs: number } {
  let raw: Record<string, unknown>; try { raw = fields(input, ['timeout', 'signal', 'intervalMs']); } catch { throw invalid(); }
  const intervalMs = raw.intervalMs === undefined ? 1000 : raw.intervalMs;
  if (!safe(intervalMs) || intervalMs < 500 || intervalMs > 10000) throw invalid();
  const settings = snapshotPerformanceContextOptions({ ...(raw.timeout === undefined ? {} : { timeout: raw.timeout }), ...(raw.signal === undefined ? {} : { signal: raw.signal }) });
  return Object.freeze({ ...settings, intervalMs });
}
function physicalPending(error: unknown): boolean {
  try { const field = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'physicalPending') : undefined; return !!field && (!('value' in field) || typeof field.value !== 'boolean' || field.value); } catch { return true; }
}
type Lease = { close(): Promise<void> };
const physicalContexts = new Set<Lease>();
/** Captured page/runtime owners; logical waiting never refunds an OS source. */
export function createOwnedPerformanceContextFactory(port: PerformancePort | undefined, assertActive: () => void, ownerSource?: () => PerformanceContextOwner | undefined) {
  let retired = false; const owned = new Set<Lease>();
  const cancelled = () => new MizarError('CANCELLED', 'The original performance owner retired');
  const outerActive = () => { assertActive(); if (retired) throw cancelled(); };
  return {
    available: () => !retired && typeof port?.getPerformanceCapabilities === 'function',
    async createPerformanceContext(input: PerformanceContextOptions = {}, captured?: CapturedPerformanceContext): Promise<PerformanceContext> {
      outerActive(); const options = snapshotPerformanceContextOptions(input), owner = captured ? captured.owner : ownerSource?.(), deadline = captured?.deadline ?? Date.now() + options.timeout;
      if (!safe(deadline) || Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Performance preparation deadline expired');
      if (options.signal?.aborted || owner && !owner.active()) throw cancelled();
      if (!port?.getPerformanceCapabilities) throw new MizarError('UNSUPPORTED', 'No actual performance backend is registered');
      if (physicalContexts.size >= 8) throw new MizarError('RESOURCE_EXHAUSTED', 'Original performance contexts or their cleanup remain owned');
      let dead = false, unknown = false, listening = false, latestSequence = 0;
      let stopSource: (() => Promise<void>) | undefined, pending: Promise<unknown> | undefined, closing: Promise<void> | undefined, stopping: Promise<void> | undefined, offOwner: (() => void) | undefined;
      let caps: PerformanceCapabilities;
      let cancelCpuMeasurement: ((reason: MizarError) => void) | undefined;
      const waiters = new Set<() => void>();
      const lease = { close }; physicalContexts.add(lease); owned.add(lease);
      const live = () => { outerActive(); if (dead || owner && !owner.active()) throw cancelled(); };
      const guard = (until: number, signal?: AbortSignal) => { live(); let aborted = false; try { if (signal) { const value = signal.aborted; if (typeof value !== 'boolean') throw invalid(); aborted = value; } } catch { throw invalid(); } if (aborted) throw cancelled(); if (Date.now() >= until) throw new MizarError('TIMEOUT', 'Original performance waiting deadline ended'); };
      function run<T>(settings: PerformanceContextOptions & { timeout: number }, until: number, work: () => Promise<T>, interruption?: { bind(cancel: (reason: MizarError) => void): void; cancelWork(reason: MizarError): void }): Promise<T> {
        guard(until, settings.signal); if (pending || unknown || stopping) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', 'Actual performance work or cleanup is still owned'));
        return new Promise<T>((resolve, reject) => {
          let done = false, attached = false, queued = false, timer: ReturnType<typeof setTimeout> | undefined;
          let remove: AbortSignal['removeEventListener'] | undefined;
          // Reserve before invoking a caller's cancellation installer. That
          // installer can reenter this same context synchronously, but it must
          // never replace or bypass the original single physical pending slot.
          let releaseReservation!: () => void;
          const reservation = new Promise<void>(yes => { releaseReservation = yes; }); pending = reservation;
          void reservation.then(() => { if (pending === reservation) pending = undefined; });
          const finish = (error?: unknown, value?: T) => { if (done) return; done = true; if (!queued) releaseReservation(); if (timer !== undefined) clearTimeout(timer); waiters.delete(abort); if (attached) { attached = false; try { remove!.call(settings.signal, 'abort', abort); } catch {} } if (error) { const failure = performanceFailure(error, 'performanceContext'); interruption?.cancelWork(failure); reject(failure); } else resolve(value!); };
          const abort = () => finish(cancelled()); waiters.add(abort);
          interruption?.bind(reason => finish(reason));
          // Installing the cancellation boundary may itself fail or synchronously
          // cancel. No provider microtask can be queued before this has settled.
          try {
            if (settings.signal) { const add = settings.signal.addEventListener; remove = settings.signal.removeEventListener; if (typeof add !== 'function' || typeof remove !== 'function') throw invalid(); attached = true; add.call(settings.signal, 'abort', abort, { once: true }); }
          } catch { finish(invalid()); return; }
          if (done) return;
          try { guard(until, settings.signal); } catch (error) { finish(error); return; }
          timer = setTimeout(() => finish(new MizarError('TIMEOUT', 'Performance waiting ended; actual source remains owned')), Math.max(1, until - Date.now()));
          queued = true;
          const actual = Promise.resolve().then(() => { if (done) throw cancelled(); guard(until, settings.signal); return work(); });
          void actual.finally(releaseReservation).catch(() => {});
          actual.then(value => { try { guard(until, settings.signal); finish(undefined, value); } catch (error) { finish(error); } }, error => finish(error));
        });
      }
      function stop(): Promise<void> {
        listening = false;
        cancelCpuMeasurement?.(cancelled());
        if (stopping) return stopping;
        stopping = Promise.resolve().then(async () => {
          await pending?.catch(() => {});
          if (unknown) throw new MizarError('SYSTEM_ERROR', 'Actual performance-source retirement is unknown');
          if (stopSource) { const capturedStop = stopSource; try { await capturedStop(); stopSource = undefined; listening = false; } catch { unknown = true; throw new MizarError('SYSTEM_ERROR', 'Actual display-callback stop was not acknowledged'); } }
        });
        void stopping.finally(() => { if (!unknown) stopping = undefined; }).catch(() => {}); return stopping;
      }
      function close(): Promise<void> {
        dead = true; listening = false; for (const abort of [...waiters]) abort(); try { offOwner?.(); } catch {} offOwner = undefined;
        if (closing) return closing;
        closing = stop().then(() => { owned.delete(lease); physicalContexts.delete(lease); }); return closing;
      }
      try {
        offOwner = owner?.onRetire(() => { void close().catch(() => {}); });
        caps = validatePerformanceCapabilities(await run(options, deadline, () => port.getPerformanceCapabilities!())); guard(deadline, options.signal);
        if (!caps.snapshot && !caps.frames || caps.snapshot && !port.getPerformanceSnapshot || caps.frames && !port.subscribePerformanceFrames) throw new MizarError('UNSUPPORTED', 'Actual process/display ports are unavailable');
        return Object.freeze({
          getCapabilities() { live(); return { ...caps }; },
          getState: () => ({ disposed: dead || retired, listening, pending: !!pending || !!stopping, cleanupUnknown: unknown }),
          getSnapshot(raw: PerformanceContextOptions = {}) {
            live(); const settings = snapshotPerformanceContextOptions(raw), until = Date.now() + settings.timeout;
            if (!caps.snapshot || !port.getPerformanceSnapshot) return Promise.reject(new MizarError('UNSUPPORTED', 'No actual self-process snapshot source'));
            return run(settings, until, async () => { const result = await port.getPerformanceSnapshot!(); guard(until, settings.signal); return validatePerformanceSnapshot(result, caps.snapshotSource!); });
          },
          measureCpuUsage(raw: PerformanceCpuUsageOptions = {}) {
            live(); const settings = snapshotPerformanceCpuUsageOptions(raw), until = Date.now() + settings.timeout;
            if (!caps.snapshot || !port.getPerformanceSnapshot || !port.beginCpuMeasurement) return Promise.reject(new MizarError('UNSUPPORTED', 'No actual CPU snapshot and lifecycle observation ports'));
            let failure: MizarError | undefined, cancelDelay: ((reason: MizarError) => void) | undefined, cancelLogical: ((reason: MizarError) => void) | undefined, dispatched = false;
            const interrupted = (reason: MizarError) => { failure ??= reason; cancelDelay?.(failure); };
            const measuring = run(settings, until, async () => {
              dispatched = true;
              let closeLease: (() => Promise<void>) | undefined, offRetire: (() => void) | undefined, leaseActive: (() => boolean) | undefined;
              const measurementGuard = () => {
                guard(until, settings.signal); if (failure) throw failure; if (stopping) throw cancelled();
                if (leaseActive) { const value = leaseActive(); if (typeof value !== 'boolean') throw new MizarError('SYSTEM_ERROR', 'Invalid actual CPU lifecycle observation'); if (!value) { cancelLogical?.(cancelled()); throw cancelled(); } }
              };
              try {
                measurementGuard();
                const original = await port.beginCpuMeasurement!(caps.snapshotSource!);
                // Capture only the original own-data close before validating the
                // rest, so a malformed lease can still physically retire.
                try { const close = original && typeof original === 'object' ? Object.getOwnPropertyDescriptor(original, 'close') : undefined; if (close && 'value' in close && typeof close.value === 'function') closeLease = () => close.value.call(original); } catch { /* Unknown source stays owned below. */ }
                if (!closeLease) { unknown = true; throw new MizarError('SYSTEM_ERROR', 'Missing actual CPU lifecycle retirement'); }
                const captured = fields(original, ['source', 'active', 'onRetire', 'close'], 4);
                if (captured.source !== caps.snapshotSource || typeof captured.active !== 'function' || typeof captured.onRetire !== 'function' || typeof captured.close !== 'function') throw new MizarError('SYSTEM_ERROR', 'CPU lifecycle and snapshot sources do not share an owner');
                leaseActive = () => captured.active.call(original);
                offRetire = captured.onRetire.call(original, () => cancelLogical?.(cancelled()));
                if (typeof offRetire !== 'function') throw new MizarError('SYSTEM_ERROR', 'Missing original CPU lifecycle observer detach');
                measurementGuard();
                const first = validatePerformanceSnapshot(await port.getPerformanceSnapshot!(), caps.snapshotSource!); measurementGuard();
                // Source labels are not CPU capability evidence. Even a known
                // App backend must supply an actual first cumulative CPU value.
                if (first.cpuTimeMs === null) throw new MizarError('UNSUPPORTED', 'The actual self-process snapshot has no cumulative CPU time');
                await new Promise<void>((resolve, reject) => {
                  let settled = false;
                  const finishDelay = (reason?: MizarError) => { if (settled) return; settled = true; clearTimeout(timer); cancelDelay = undefined; reason ? reject(reason) : resolve(); };
                  const timer = setTimeout(() => finishDelay(), settings.intervalMs);
                  cancelDelay = reason => finishDelay(reason);
                  if (failure) finishDelay(failure);
                });
                measurementGuard();
                const last = validatePerformanceSnapshot(await port.getPerformanceSnapshot!(), caps.snapshotSource!); measurementGuard();
                if (last.cpuTimeMs === null) throw new MizarError('UNSUPPORTED', 'The actual cumulative CPU time became unavailable');
                const elapsedMs = last.monotonicMs - first.monotonicMs, cpuDeltaMs = last.cpuTimeMs - first.cpuTimeMs, cpuUsageRatio = cpuDeltaMs / elapsedMs;
                if (!finite(elapsedMs) || elapsedMs <= 0 || !finite(cpuDeltaMs) || !finite(cpuUsageRatio)) throw new MizarError('SYSTEM_ERROR', 'The original native CPU time or clock window did not advance consistently');
                return Object.freeze({ method: 'process-cpu-time-delta', source: first.source, normalization: 'single-logical-core', timestamp: last.timestamp, windowStartMs: first.monotonicMs, windowEndMs: last.monotonicMs, elapsedMs, cpuTimeStartMs: first.cpuTimeMs, cpuTimeEndMs: last.cpuTimeMs, cpuDeltaMs, cpuUsageRatio }) as PerformanceCpuUsageSample;
              } catch (error) { if (physicalPending(error)) unknown = true; throw error; }
              finally {
                // Logical Abort/deadline/owner exit cannot refund either native
                // read or this original registration before its actual ACK.
                if (closeLease) { try { if (await closeLease() !== undefined) throw new MizarError('SYSTEM_ERROR', 'Invalid actual CPU lifecycle close result'); } catch { unknown = true; throw new MizarError('SYSTEM_ERROR', 'Actual CPU lifecycle retirement was not acknowledged'); } }
                try { offRetire?.(); } catch { /* Physical source has already retired. */ }
                if (cancelCpuMeasurement === cancelLogical) cancelCpuMeasurement = undefined;
              }
            }, { bind(cancel) { cancelLogical = cancel; cancelCpuMeasurement = cancel; }, cancelWork: interrupted });
            // Cancellation during signal-boundary installation may prevent the
            // provider microtask entirely; there is then no physical work.
            void measuring.finally(() => { if (!dispatched && cancelCpuMeasurement === cancelLogical) cancelCpuMeasurement = undefined; }).catch(() => {});
            return measuring;
          },
          start(listener: (sample: PerformanceFrameSample) => void, raw: PerformanceFrameOptions = {}) {
            live(); let args: Record<string, unknown>; try { args = fields(raw, ['timeout', 'signal', 'intervalMs']); } catch { throw invalid(); }
            const settings = snapshotPerformanceContextOptions({ ...(args.timeout === undefined ? {} : { timeout: args.timeout }), ...(args.signal === undefined ? {} : { signal: args.signal }) }), until = Date.now() + settings.timeout, intervalMs = args.intervalMs === undefined ? 1000 : args.intervalMs;
            if (typeof listener !== 'function' || !safe(intervalMs) || intervalMs < 500 || intervalMs > 10000) throw invalid();
            if (!caps.frames || !port.subscribePerformanceFrames) return Promise.reject(new MizarError('UNSUPPORTED', 'No actual owned display callback source'));
            if (stopSource || listening || stopping) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', 'An original display callback source remains owned'));
            let acknowledged = false, dispatched = false, retiredAcknowledged = false; latestSequence = 0;
            const startup = run(settings, until, async () => {
              dispatched = true;
              try {
                const off = await port.subscribePerformanceFrames!({ intervalMs }, rawSample => {
                  if (!acknowledged || !listening || dead || retired || unknown || owner && !owner.active()) return;
                  let sample: PerformanceFrameSample; try { sample = validatePerformanceFrameSample(rawSample, caps.frameSource!); } catch { return; }
                  if (sample.sequence <= latestSequence) return; latestSequence = sample.sequence;
                  try { void Promise.resolve(listener({ ...sample })).catch(() => {}); } catch { /* Consumer failure cannot stop/refund the source. */ }
                });
                if (typeof off !== 'function') { unknown = true; throw new MizarError('SYSTEM_ERROR', 'Missing actual display callback stop port'); }
                stopSource = off;
                try { guard(until, settings.signal); if (stopping) throw cancelled(); acknowledged = true; listening = true; }
                catch (error) { listening = false; try { await off(); stopSource = undefined; retiredAcknowledged = true; } catch { unknown = true; } throw error; }
              } catch (error) { const failure = performanceFailure(error, 'performanceContext.start'); if (!stopSource && !retiredAcknowledged && !['UNSUPPORTED', 'INVALID_ARGUMENT', 'RESOURCE_EXHAUSTED'].includes(failure.code)) unknown = true; throw failure; }
            });
            void startup.catch(() => { if (dispatched && stopSource && !listening) void stop().catch(() => {}); }); return startup;
          },
          stop,
          dispose: close,
        });
      } catch (error) { void close().catch(() => {}); throw performanceFailure(error, 'createPerformanceContext'); }
    },
    async dispose() { retired = true; const results = await Promise.all([...owned].map(lease => lease.close().then(() => true, () => false))); if (results.some(done => !done)) throw new MizarError('SYSTEM_ERROR', 'Some actual performance sources remain owned'); },
  };
}
