import { MizarError } from './errors.ts';
import { createEventBus } from './events.ts';
import type { EventListener, EventListenOptions, EventUnsubscribe } from './events.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';

/** Paired page-scoped messages, not global bus, IPC, persisted data or replay. */
export interface EventChannel {
  on<T = unknown>(event: string, listener: EventListener<T>, options?: EventListenOptions): EventUnsubscribe;
  once<T = unknown>(event: string, listener: EventListener<T>, options?: EventListenOptions): EventUnsubscribe;
  off<T = unknown>(event?: string, listener?: EventListener<T>): void;
  emit<T = unknown>(event: string, value?: T): Promise<number>;
  /** Closes both endpoints and releases their listeners. Idempotent. */
  close(): void;
}
export interface OpenPageOptions { url: string; pane?: 'auto' | 'single' | 'detail'; sourceKey?: string; events?: Record<string, EventListener> }
export interface OpenPageResult { eventChannel: EventChannel }
export interface GetOpenerEventChannelOptions { pageKey?: string }
export interface EventChannelNavigationPort {
  openPage?(options: OpenPageOptions): Promise<OpenPageResult>;
  getOpenerEventChannel?(options?: GetOpenerEventChannelOptions): EventChannel | null;
}
type Pair = { id: string; opener: EventChannel; target: EventChannel; close(): void };
type Registration = { original: EventListener; event: string; active: boolean; remove(): void };
type RecordState = { pair: Pair; openerKey: string; targetKey?: string; closed: boolean };
const CHANNELS = 32, LISTENERS = 128, PENDING = 32, DATA_BYTES = 256 * 1024;
const invalid = (message = 'Invalid page event channel input') => new MizarError('INVALID_ARGUMENT', message, { operation: 'eventChannel' });
const cancelled = () => new MizarError('CANCELLED', 'Page event channel was closed', { operation: 'eventChannel' });
function name(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 128 || /[\x00-\x1f\x7f]/.test(value)) throw invalid('Event name must contain 1..128 visible characters');
}
function pageKey(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value || value.length > 128 || /[\x00-\x1f\x7f]/.test(value)) throw invalid('A live page owner key is required');
}
/** Snapshots public route/callback drafts before any asynchronous interceptor wait. */
export function normalizeOpenPageOptions(input: OpenPageOptions): OpenPageOptions {
  let value: Record<string, unknown>;
  try { value = sandboxFields(input, ['url', 'pane', 'sourceKey', 'events']); }
  catch { throw invalid('openPage requires supported data options'); }
  if (typeof value.url !== 'string' || value.url.length > 8192) throw invalid('Invalid openPage route');
  try { if (sandboxUtf8Size(value.url) > 8192) throw invalid('Invalid openPage route'); }
  catch { throw invalid('Invalid openPage route'); }
  if (value.pane !== undefined && !['auto', 'single', 'detail'].includes(value.pane as string)) throw invalid('Invalid openPage pane');
  if (value.sourceKey !== undefined) pageKey(value.sourceKey);
  let events: Record<string, EventListener> | undefined;
  if (value.events !== undefined) {
    if (!value.events || typeof value.events !== 'object' || Array.isArray(value.events)) throw invalid('Page events must be data callbacks');
    const names = Reflect.ownKeys(value.events);
    if (names.length > 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many initial page events', { operation: 'openPage' });
    events = Object.create(null) as Record<string, EventListener>;
    for (const event of names) {
      if (typeof event !== 'string') throw invalid('Page event keys must be strings');
      name(event);
      const listener = own(value.events, event);
      if (typeof listener !== 'function') throw invalid('Page events must be data callbacks');
      events[event] = listener as EventListener;
    }
    Object.freeze(events);
  }
  return Object.freeze({ url: value.url, ...(value.pane === undefined ? {} : { pane: value.pane as OpenPageOptions['pane'] }),
    ...(value.sourceKey === undefined ? {} : { sourceKey: value.sourceKey as string }), ...(events === undefined ? {} : { events }) });
}
function own(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) throw invalid('Event data must not contain getters or sparse values');
  return descriptor.value;
}
/** JSON portable payloads only; snapshot before callbacks and isolate recipients. */
function snapshot(input: unknown): string | undefined {
  if (input === undefined) return undefined;
  const seen = new Set<object>(); let nodes = 0, textBytes = 0;
  function copy(value: unknown, depth: number): unknown {
    if (++nodes > 4096 || depth > 16) throw new MizarError('RESOURCE_EXHAUSTED', 'Page event data exceeds its structure quota', { operation: 'eventChannel' });
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') { if (!Number.isFinite(value)) throw invalid('Event numbers must be finite'); return value; }
    if (typeof value === 'string') {
      if (value.length > DATA_BYTES) throw new MizarError('RESOURCE_EXHAUSTED', 'Page event data exceeds 256 KiB', { operation: 'eventChannel' });
      try { textBytes += sandboxUtf8Size(value); } catch { throw invalid('Event strings require valid Unicode'); }
      if (textBytes > DATA_BYTES) throw new MizarError('RESOURCE_EXHAUSTED', 'Page event data exceeds 256 KiB', { operation: 'eventChannel' });
      return value;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) throw invalid('Event values must be acyclic portable JSON');
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > 4096 || Reflect.ownKeys(value).some(key => key !== 'length' && (typeof key !== 'string' || !/^\d+$/.test(key) || String(Number(key)) !== key || Number(key) >= value.length))) throw invalid('Event arrays must contain dense data elements only');
        return Array.from({ length: value.length }, (_, index) => copy(own(value, String(index)), depth + 1));
      }
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== null && Object.getPrototypeOf(prototype) !== null) throw invalid('Event values must be plain JSON records');
      const keys = Reflect.ownKeys(value); if (keys.length > 4096) throw invalid('Too many event record fields');
      const result = Object.create(null) as Record<string, unknown>;
      for (const key of keys) {
        if (typeof key !== 'string') throw invalid('Event record keys must be strings');
        try { textBytes += sandboxUtf8Size(key); } catch { throw invalid('Event record keys require valid Unicode'); }
        if (textBytes > DATA_BYTES) throw new MizarError('RESOURCE_EXHAUSTED', 'Page event data exceeds 256 KiB', { operation: 'eventChannel' });
        result[key] = copy(own(value, key), depth + 1);
      }
      return result;
    } finally { seen.delete(value); }
  }
  const text = JSON.stringify(copy(input, 0));
  if (sandboxUtf8Size(text) > DATA_BYTES) throw new MizarError('RESOURCE_EXHAUSTED', 'Page event data exceeds 256 KiB', { operation: 'eventChannel' });
  return text;
}
const decode = (text: string | undefined): unknown => text === undefined ? undefined : JSON.parse(text);

/** A navigation-owned registry; pair handles can only be attached by their own registry. */
export function createEventChannelRegistry() {
  const records = new Map<Pair, RecordState>();
  const targets = new Map<string, RecordState>();
  let disposed = false, sequence = 0;
  const active = () => { if (disposed) throw cancelled(); };
  function prepare(openerKey: string): Pair {
    active(); pageKey(openerKey);
    if (records.size >= CHANNELS) throw new MizarError('RESOURCE_EXHAUSTED', 'Release unused page event channels before opening another', { operation: 'eventChannel' });
    const buses = [createEventBus(), createEventBus()];
    const registrations = [new Set<Registration>(), new Set<Registration>()];
    const pending = new Set<(error: MizarError) => void>();
    let closed = false, listeners = 0;
    let pair!: Pair;
    const usable = () => { active(); if (closed) throw cancelled(); };
    function close() {
      if (closed) return; closed = true;
      const record = records.get(pair);
      records.delete(pair);
      if (record?.targetKey && targets.get(record.targetKey) === record) targets.delete(record.targetKey);
      if (record) record.closed = true;
      for (const values of registrations) for (const registration of [...values]) registration.remove();
      for (const bus of buses) bus.dispose();
      for (const reject of pending) reject(cancelled()); pending.clear();
    }
    function endpoint(index: 0 | 1): EventChannel {
      const register = <T>(event: string, listener: EventListener<T>, options: EventListenOptions = {}, once = false): EventUnsubscribe => {
        usable(); name(event);
        if (typeof listener !== 'function' || !options || typeof options !== 'object' || Array.isArray(options)) throw invalid();
        const keys = Reflect.ownKeys(options);
        if (keys.some(key => key !== 'signal')) throw invalid();
        let signal: AbortSignal | undefined;
        if (keys.length) {
          signal = own(options, 'signal') as AbortSignal | undefined;
          if (signal !== undefined && (!signal || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function' || typeof signal.aborted !== 'boolean')) throw invalid();
        }
        if (signal?.aborted) return () => {};
        if (listeners >= LISTENERS) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many page channel listeners', { operation: 'eventChannel' });
        let stopBus: () => void = () => {};
        const registration: Registration = { event, original: listener as EventListener, active: true,
          remove() {
            if (!registration.active) return;
            registration.active = false; registrations[index].delete(registration); listeners--; stopBus();
            signal?.removeEventListener('abort', registration.remove);
          },
        };
        const callback = (text: unknown) => {
          if (!registration.active || closed || disposed) return;
          if (once) registration.remove();
          return listener(decode(text as string | undefined) as T);
        };
        registrations[index].add(registration); listeners++;
        try { stopBus = buses[index].on(event, callback); signal?.addEventListener('abort', registration.remove, { once: true }); }
        catch (error) { registration.remove(); throw error; }
        if (signal?.aborted) registration.remove();
        return registration.remove;
      };
      return Object.freeze({
        on: <T>(event: string, listener: EventListener<T>, options?: EventListenOptions) => register(event, listener, options),
        once: <T>(event: string, listener: EventListener<T>, options?: EventListenOptions) => register(event, listener, options, true),
        off<T>(event?: string, listener?: EventListener<T>) {
          if (closed || disposed) return;
          if (event !== undefined) name(event);
          if (listener !== undefined && (event === undefined || typeof listener !== 'function')) throw invalid();
          for (const registration of [...registrations[index]]) if ((event === undefined || event === registration.event) && (listener === undefined || listener === registration.original)) registration.remove();
        },
        async emit<T>(event: string, value?: T): Promise<number> {
          usable(); name(event);
          if (!records.get(pair)?.targetKey) throw new MizarError('NOT_INITIALIZED', 'Page event channel is not attached to its target', { operation: 'eventChannel' });
          if (pending.size >= PENDING) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many pending page channel messages', { operation: 'eventChannel' });
          const text = snapshot(value);
          let rejectClosed!: (error: MizarError) => void;
          const cancellation = new Promise<never>((_, reject) => { rejectClosed = reject; });
          pending.add(rejectClosed);
          try {
            const count = await Promise.race([buses[index === 0 ? 1 : 0].emit(event, text), cancellation]);
            usable(); return count;
          } catch (error) {
            if (closed || disposed) throw cancelled();
            if (error instanceof MizarError && error.code !== 'SYSTEM_ERROR') throw error;
            throw new MizarError('SYSTEM_ERROR', 'A page channel listener failed', { operation: 'eventChannel' });
          } finally { pending.delete(rejectClosed); }
        }, close,
      });
    }
    pair = Object.freeze({ id: `channel:${++sequence}`, opener: endpoint(0), target: endpoint(1), close });
    records.set(pair, { pair, openerKey, closed: false });
    return pair;
  }
  return { prepare,
    attach(pair: Pair, targetKey: string): EventChannel {
      active(); pageKey(targetKey);
      const record = records.get(pair);
      if (!record || record.closed) throw cancelled();
      if (record.targetKey || targets.has(targetKey) || record.openerKey === targetKey) throw invalid('Target page is already attached or is its own opener');
      record.targetKey = targetKey; targets.set(targetKey, record);
      return pair.target;
    },
    getOpenerEventChannel(key: string): EventChannel | null { active(); pageKey(key); return targets.get(key)?.pair.target ?? null; },
    releasePage(key: string): void {
      if (disposed) return;
      pageKey(key);
      for (const record of [...records.values()]) if (record.openerKey === key || record.targetKey === key) record.pair.close();
    },
    dispose() { if (disposed) return; disposed = true; for (const record of [...records.values()]) record.pair.close(); records.clear(); targets.clear(); },
  };
}
