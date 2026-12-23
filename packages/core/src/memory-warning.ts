import { MizarError, normalizeMizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
export type MemoryWarningSource = 'android-component-callbacks' | 'ios-uikit' | 'harmony-ability';
export type MemoryWarningLevel = 'moderate' | 'low' | 'critical';
export interface MemoryWarning { source: MemoryWarningSource; level: MemoryWarningLevel | null; rawLevel: number | null; sequence: number; timestamp: number }
export interface MemoryWarningCapabilities { subscribe: boolean; source: MemoryWarningSource | null }
export type MemoryWarningUnsubscribe = () => Promise<void>;
/** Private root-wrapper capture. Not an extra public business argument. */
export interface CapturedMemoryWarning { deadline: number; signal?: AbortSignal }
export interface MemoryWarningPort {
  getMemoryWarningCapabilities?(): Promise<MemoryWarningCapabilities> | MemoryWarningCapabilities;
  subscribeMemoryWarning?(publish: (value: MemoryWarning) => void): Promise<MemoryWarningUnsubscribe> | MemoryWarningUnsubscribe;
}
const sources = ['android-component-callbacks', 'ios-uikit', 'harmony-ability'];
function fields(value: unknown, allowed: string[], count: number): Record<string, unknown> {
  try { const raw = sandboxFields(value, allowed); if (Object.keys(raw).length !== count) throw new Error(); return raw; }
  catch { throw new MizarError('SYSTEM_ERROR', 'Invalid memory-warning receipt'); }
}
export function validateMemoryWarningCapabilities(value: unknown): MemoryWarningCapabilities {
  const raw = fields(value, ['subscribe', 'source'], 2);
  if (typeof raw.subscribe !== 'boolean' || (raw.subscribe ? typeof raw.source !== 'string' || !sources.includes(raw.source) : raw.source !== null)) throw new MizarError('SYSTEM_ERROR', 'Unknown memory-warning source');
  return Object.freeze({ subscribe: raw.subscribe, source: raw.source as MemoryWarningSource | null });
}
export function validateMemoryWarning(value: unknown): MemoryWarning {
  const raw = fields(value, ['source', 'level', 'rawLevel', 'sequence', 'timestamp'], 5);
  if (typeof raw.source !== 'string' || !sources.includes(raw.source) || !Number.isSafeInteger(raw.sequence) || (raw.sequence as number) < 1 || !Number.isSafeInteger(raw.timestamp) || (raw.timestamp as number) < 0) throw new MizarError('SYSTEM_ERROR', 'Invalid memory-warning identity');
  let expected: MemoryWarningLevel | null = null;
  if (raw.source === 'ios-uikit') { if (raw.rawLevel !== null) throw new MizarError('SYSTEM_ERROR', 'UIKit does not report a trim level'); }
  else if (raw.source === 'android-component-callbacks') {
    if (raw.rawLevel !== null) {
      if (typeof raw.rawLevel !== 'number' || !Number.isSafeInteger(raw.rawLevel) || raw.rawLevel < 5 || raw.rawLevel >= 20) throw new MizarError('SYSTEM_ERROR', 'Background transitions are not memory warnings');
      expected = raw.rawLevel >= 15 ? 'critical' : raw.rawLevel >= 10 ? 'low' : 'moderate';
    }
  } else {
    if (raw.rawLevel !== 0 && raw.rawLevel !== 1 && raw.rawLevel !== 2) throw new MizarError('SYSTEM_ERROR', 'Unknown Ability memory level');
    expected = raw.rawLevel === 2 ? 'critical' : raw.rawLevel === 1 ? 'low' : 'moderate';
  }
  if (raw.level !== expected) throw new MizarError('SYSTEM_ERROR', 'Memory warning level does not match its real source');
  return Object.freeze({ source: raw.source as MemoryWarningSource, level: expected, rawLevel: raw.rawLevel as number | null, sequence: raw.sequence as number, timestamp: raw.timestamp as number });
}
type Consumer = { active: boolean; waiting: boolean; failure?: MizarError; listener: (value: MemoryWarning) => void | Promise<void>; cancel(error: MizarError): void; check(): boolean; cleanup(): void };
type Event = { value: MemoryWarning; recipients: Consumer[] };
type Session = { entries: Set<Consumer>; ready: Promise<void>; stop?: MemoryWarningUnsubscribe; closing?: Promise<void>; failure?: MizarError; started: boolean; dead: boolean; acknowledged: boolean; publishing: boolean; queue: Event[]; sequence: number; source?: MemoryWarningSource };
/** A warning is an event, not a replayable snapshot. Logical disposal must not
 * repay the original asynchronous registration/OS observer retirement slot. */
export function createMemoryWarningAPI(port: MemoryWarningPort | undefined) {
  let disposed = false, session: Session | undefined;
  const cancelled = () => new MizarError('CANCELLED', 'Memory-warning owner retired');
  const active = () => { if (disposed) throw cancelled(); };
  const invalidCapture = () => new MizarError('INVALID_ARGUMENT', 'Invalid captured memory-warning startup boundary');
  function capturedBoundary(input: CapturedMemoryWarning | undefined) {
    if (input === undefined) return {};
    try {
      const raw = sandboxFields(input, ['deadline', 'signal']);
      if (typeof raw.deadline !== 'number' || !Number.isSafeInteger(raw.deadline) || raw.deadline < 0) throw invalidCapture();
      const signal = raw.signal as AbortSignal | undefined;
      if (signal === undefined) return { deadline: raw.deadline };
      if (!signal || typeof signal !== 'object' || typeof signal.aborted !== 'boolean') throw invalidCapture();
      const add = signal.addEventListener, remove = signal.removeEventListener;
      if (typeof add !== 'function' || typeof remove !== 'function') throw invalidCapture();
      return { deadline: raw.deadline, signal, add, remove };
    } catch { throw invalidCapture(); }
  }
  function checkConsumers(current: Session) {
    for (const entry of [...current.entries]) entry.check();
    return !current.dead && !disposed && current.entries.size > 0;
  }
  async function capabilities(): Promise<MemoryWarningCapabilities> {
    active(); if (!port?.getMemoryWarningCapabilities || !port.subscribeMemoryWarning) return { subscribe: false, source: null };
    const raw = await port.getMemoryWarningCapabilities(); active(); return validateMemoryWarningCapabilities(raw);
  }
  function deliver(current: Session) {
    if (current.publishing || !current.acknowledged || current.dead || disposed) return;
    current.publishing = true;
    try {
      while (current.queue.length && !current.dead && !disposed) {
        const next = current.queue.shift()!;
        for (const entry of next.recipients) if (entry.active && entry.check()) try { void Promise.resolve(entry.listener({ ...next.value })).catch(() => {}); } catch { /* Consumer-owned failure. */ }
      }
    } finally { current.publishing = false; }
  }
  function begin(): Session {
    const current: Session = { entries: new Set(), ready: Promise.resolve(), started: false, dead: false, acknowledged: false, publishing: false, queue: [], sequence: 0 }; session = current;
    current.ready = Promise.resolve().then(async () => {
      if (!checkConsumers(current)) throw cancelled();
      const caps = await capabilities(); if (!checkConsumers(current)) throw cancelled();
      if (!caps.subscribe || !port?.subscribeMemoryWarning) throw new MizarError('UNSUPPORTED', 'Real memory-warning source is unavailable');
      current.source = caps.source!;
      current.started = true;
      const stop = await port.subscribeMemoryWarning(input => {
        if (current.dead || disposed) return;
        let value: MemoryWarning; try { value = validateMemoryWarning(input); } catch { return; }
        if (value.source !== current.source || value.sequence <= current.sequence) return;
        current.sequence = value.sequence;
        if (current.queue.length >= 32) return;
        current.queue.push({ value, recipients: [...current.entries] }); deliver(current);
      });
      if (typeof stop !== 'function') throw new MizarError('SYSTEM_ERROR', 'Missing actual memory-warning retirement port');
      current.stop = stop; current.acknowledged = true;
    }).catch(error => {
      const failure = normalizeMizarError(error, 'SYSTEM_ERROR', 'onMemoryWarning');
      if (!current.stop) {
        if (current.started && !['UNSUPPORTED', 'INVALID_ARGUMENT', 'RESOURCE_EXHAUSTED'].includes(failure.code)) { current.failure = failure; current.dead = true; }
        else if (session === current) session = undefined;
      }
      throw failure;
    });
    return current;
  }
  function close(current: Session): Promise<void> {
    current.dead = true; current.queue.length = 0;
    if (current.closing) return current.closing;
    current.closing = Promise.resolve().then(async () => {
      try { await current.ready; } catch { if (!current.stop) { if (current.failure) throw current.failure; return; } }
      if (current.stop) await current.stop();
      current.stop = undefined; if (session === current) session = undefined;
    }).catch(error => { throw normalizeMizarError(error, 'SYSTEM_ERROR', 'onMemoryWarning'); });
    return current.closing;
  }
  return {
    getMemoryWarningCapabilities: capabilities,
    async onMemoryWarning(listener: (value: MemoryWarning) => void | Promise<void>, captured?: CapturedMemoryWarning): Promise<MemoryWarningUnsubscribe> {
      active(); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Memory-warning listener must be a function');
      const boundary = capturedBoundary(captured);
      const aborted = () => { if (!boundary.signal) return false; try { const value = boundary.signal.aborted; if (typeof value !== 'boolean') throw invalidCapture(); return value; } catch { throw invalidCapture(); } };
      if (aborted()) throw cancelled();
      if (boundary.deadline !== undefined && Date.now() >= boundary.deadline) throw new MizarError('TIMEOUT', 'Memory-warning startup deadline expired');
      if (session?.dead || session && session.entries.size >= 64) throw new MizarError('RESOURCE_EXHAUSTED', 'Original memory observer is still owned or listener quota is full');
      const current = session ?? begin(); let reject!: (error: MizarError) => void;
      const cancellation = new Promise<never>((_, fail) => { reject = fail; });
      let timer: ReturnType<typeof setTimeout> | undefined, attached = false;
      const removeTimer = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
      const abort = () => entry.cancel(cancelled());
      const cleanup = () => { removeTimer(); if (attached) { attached = false; try { boundary.remove!.call(boundary.signal, 'abort', abort); } catch { /* Logical consumer stays dead even if exact signal detach throws. */ } } };
      const stop = async () => { if (entry.active) { entry.active = false; entry.cleanup(); current.entries.delete(entry); } if (!current.entries.size) await close(current); };
      const entry: Consumer = {
        active: true, waiting: true, listener, cleanup,
        cancel(error) { if (!entry.active) return; entry.failure = error; reject(error); void stop().catch(() => {}); },
        check() {
          if (!entry.active) return false;
          try { if (aborted()) { entry.cancel(cancelled()); return false; } }
          catch { entry.cancel(invalidCapture()); return false; }
          if (entry.waiting && boundary.deadline !== undefined && Date.now() >= boundary.deadline) { entry.cancel(new MizarError('TIMEOUT', 'Memory-warning startup deadline expired')); return false; }
          return true;
        },
      };
      current.entries.add(entry);
      const original = Promise.race([current.ready, cancellation]); void original.catch(() => {});
      const arm = () => {
        if (!entry.active || !entry.waiting || boundary.deadline === undefined) return;
        const remaining = boundary.deadline - Date.now();
        if (remaining <= 0) { entry.check(); return; }
        timer = setTimeout(() => { timer = undefined; if (entry.check()) arm(); }, Math.min(remaining, 2147483647));
      };
      try {
        if (boundary.signal) { attached = true; try { boundary.add!.call(boundary.signal, 'abort', abort, { once: true }); } catch { entry.cancel(invalidCapture()); throw invalidCapture(); } }
        if (!entry.check()) throw entry.failure ?? cancelled(); arm();
        await original; active(); if (!entry.check() || current.dead) throw entry.failure ?? cancelled();
        entry.waiting = false; removeTimer(); deliver(current); return stop;
      }
      catch (error) { void stop().catch(() => {}); throw error; }
    },
    async dispose(): Promise<void> {
      disposed = true; const current = session; if (!current) return;
      for (const entry of [...current.entries]) entry.cancel(cancelled()); current.entries.clear(); await close(current);
    },
  };
}
