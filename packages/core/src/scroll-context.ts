import { MizarError } from './errors.ts';
import { navigationFields } from './navigation-bar.ts';
import type { NodeRect } from './ui-geometry.ts';
export interface ScrollContextOptions { scrollId: string }
export interface ScrollPosition { scrollTop: number; maxScrollTop: number; viewport: NodeRect; timestamp: number }
export interface ScrollToOptions { top: number; animated?: boolean; timeout?: number }
export interface ScrollReceipt { requestedTop: number; targetTop: number; scrollTop: number; clamped: boolean; reachedTarget: true }
export interface ScrollObserveOptions { onError?: (error: MizarError) => void }
export interface ScrollContext { getPosition(): Promise<ScrollPosition>; scrollTo(options: ScrollToOptions): Promise<ScrollReceipt>; onScroll(listener: (position: ScrollPosition) => void, options?: ScrollObserveOptions): Promise<() => void>; dispose(): void }
export interface ScrollContextSignal { cancelled: boolean; onCancel(listener: () => void): () => void }
/** Package-private: every result must come from the bound, live scroll renderer. */
export interface ScrollContextPort { scrollId: string; key: string; active(): boolean; available(): boolean; measure(signal: ScrollContextSignal): Promise<Omit<ScrollPosition, 'timestamp'>>; scrollTo(options: { top: number; animated?: boolean }): boolean; subscribe(listener: () => void): () => void; onRetire(listener: () => void): () => void }
export function scrollContextId(input: unknown) { if (typeof input !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(input)) throw new MizarError('INVALID_ARGUMENT', 'scrollId must be a portable logical identifier'); return input; }
export function snapshotScrollContextOptions(input: unknown) { const value = navigationFields(input, ['scrollId']); return { scrollId: scrollContextId(value.scrollId) }; }
type Entry = { port: ScrollContextPort; alive: boolean; commands: boolean; pending: Set<() => void>; retire: Set<() => void>; release(): void };
function failure(error: unknown) { return new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The bound scroll operation did not complete', { operation: 'createScrollContext' }); }
function cancelled() { return new MizarError('CANCELLED', 'The scroll context owner was hidden or disposed'); }
function copy(value: ScrollPosition): ScrollPosition { return { ...value, viewport: { ...value.viewport } }; }
function deliver<T>(listener: ((value: T) => void) | undefined, value: T) { try { if (listener) void Promise.resolve(listener(value)).catch(() => {}); } catch {} }
function position(value: Omit<ScrollPosition, 'timestamp'>): ScrollPosition {
  const box = value?.viewport;
  if (!box || ![box.left, box.top, box.width, box.height, value.scrollTop, value.maxScrollTop].every(Number.isFinite) || box.width <= 0 || box.height <= 0 || value.scrollTop < 0 || value.maxScrollTop < 0 || value.maxScrollTop > 4_000_000 || value.scrollTop > value.maxScrollTop + 2) throw new MizarError('UNSUPPORTED', 'The renderer did not provide a finite current scroll range');
  return { scrollTop: value.scrollTop, maxScrollTop: value.maxScrollTop, viewport: { ...box }, timestamp: Date.now() };
}
export function createScrollContextAPI() {
  const entries = new Set<Entry>(), contexts = new Set<ScrollContext>(); let disposed = false, flights = 0, observers = 0;
  function active(entry: Entry) { if (disposed || !entry.alive || !entry.port.active()) throw cancelled(); if (!entry.port.available()) throw new MizarError('UNSUPPORTED', 'The bound scroll renderer cannot measure current geometry'); }
  function select(id: string) { if (disposed) throw cancelled(); const matches = [...entries].filter(entry => entry.alive && entry.port.scrollId === id && entry.port.active()); if (!matches.length) throw new MizarError('UNSUPPORTED', 'No visible MzScroll is bound to this scrollId'); if (matches.length !== 1) throw new MizarError('INVALID_ARGUMENT', 'scrollId is ambiguous across visible page owners'); active(matches[0]!); return matches[0]!; }
  return {
    createScrollContext(input: ScrollContextOptions): ScrollContext {
      const { scrollId } = snapshotScrollContextOptions(input), entry = select(scrollId); if (contexts.size >= 64) throw new MizarError('RESOURCE_EXHAUSTED', 'The scroll context quota is exhausted');
      const cancels = new Set<() => void>(), stops = new Set<() => void>(); let alive = true;
      function check() { if (!alive) throw cancelled(); active(entry); }
      function task<T>(work: (signal: ScrollContextSignal) => Promise<T>, timeout = 1800) {
        try { check(); if (flights >= 64) throw new MizarError('RESOURCE_EXHAUSTED', 'The scroll query quota is exhausted'); } catch (error) { return Promise.reject(failure(error)); }
        flights++; const listeners = new Set<() => void>(); let finished = false, rejectAbort!: (error: MizarError) => void;
        const signal: ScrollContextSignal = { cancelled: false, onCancel(listener) { listeners.add(listener); if (signal.cancelled) listener(); return () => listeners.delete(listener); } };
        const abort = new Promise<never>((_, reject) => { rejectAbort = reject; });
        function cancel(error = cancelled()) { if (finished || signal.cancelled) return; signal.cancelled = true; for (const listener of [...listeners]) { try { listener(); } catch {} } rejectAbort(error); }
        const timer = setTimeout(() => cancel(new MizarError('TIMEOUT', 'The scroll operation did not acknowledge its real position in time')), timeout); cancels.add(cancel); entry.pending.add(cancel);
        const running = Promise.resolve().then(() => { check(); if (signal.cancelled) throw cancelled(); return work(signal); }).then(value => { check(); if (signal.cancelled) throw cancelled(); return value; });
        return Promise.race([running, abort]).catch(error => { throw failure(error); }).finally(() => { finished = true; flights--; clearTimeout(timer); cancels.delete(cancel); entry.pending.delete(cancel); listeners.clear(); });
      }
      const read = (signal: ScrollContextSignal) => entry.port.measure(signal).then(value => { check(); if (signal.cancelled) throw cancelled(); return position(value); });
      const context: ScrollContext = {
        getPosition() { return task(read).then(copy); },
        scrollTo(input) {
          let value: Record<string, unknown>;
          try { value = navigationFields(input, ['top', 'animated', 'timeout']); if (typeof value.top !== 'number' || !Number.isFinite(value.top) || value.top < 0 || value.top > 4_000_000 || value.animated !== undefined && typeof value.animated !== 'boolean' || value.timeout !== undefined && (!Number.isInteger(value.timeout) || (value.timeout as number) < 100 || (value.timeout as number) > 5000)) throw new MizarError('INVALID_ARGUMENT', 'Scroll top must be finite and bounded; timeout must be 100..5000 ms'); check(); if (entry.commands) throw new MizarError('RESOURCE_EXHAUSTED', 'Another command owns this scroll renderer'); }
          catch (error) { return Promise.reject(failure(error)); }
          entry.commands = true; const requestedTop = value.top as number, animated = value.animated as boolean | undefined;
          return task(async signal => {
            const initial = await read(signal), targetTop = Math.min(requestedTop, initial.maxScrollTop); check();
            if (!entry.port.scrollTo({ top: targetTop, animated })) throw new MizarError('UNSUPPORTED', 'The native scroll command was not dispatched');
            while (true) {
              const current = await read(signal);
              if (Math.abs(current.scrollTop - targetTop) <= 1) return { requestedTop, targetTop, scrollTop: current.scrollTop, clamped: targetTop !== requestedTop, reachedTarget: true as const };
              await new Promise<void>((resolve, reject) => { if (signal.cancelled) { reject(cancelled()); return; } const timer = setTimeout(() => { release(); resolve(); }, 64), release = signal.onCancel(() => { clearTimeout(timer); release(); reject(cancelled()); }); });
            }
          }, value.timeout as number | undefined ?? 3500).finally(() => { entry.commands = false; });
        },
        async onScroll(listener, input = {}) {
          const options = navigationFields(input, ['onError']); if (typeof listener !== 'function' || options.onError !== undefined && typeof options.onError !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Scroll listeners must be functions'); check(); if (observers >= 64) throw new MizarError('RESOURCE_EXHAUSTED', 'The scroll observer quota is exhausted'); observers++;
          let stopped = false, reading = false, dirty = false, stopSource = () => {}, last: ScrollPosition | undefined; const local = new Set<() => void>();
          const stop = () => { if (stopped) return; stopped = true; observers--; stopSource(); stops.delete(stop); entry.retire.delete(retire); for (const cancel of [...local]) cancel(); local.clear(); };
          const report = (error: unknown) => { stop(); deliver(options.onError as ScrollObserveOptions['onError'], failure(error)); };
          const retire = () => report(cancelled());
          async function update(initial = false) { if (stopped) return; if (reading) { dirty = true; return; } reading = true; try {
            const before = new Set(cancels); const pending = task(read); for (const cancel of cancels) if (!before.has(cancel)) local.add(cancel);
            const current = await pending; for (const cancel of [...local]) if (!cancels.has(cancel)) local.delete(cancel); if (stopped) return;
            if (!last || current.scrollTop !== last.scrollTop || current.maxScrollTop !== last.maxScrollTop || JSON.stringify(current.viewport) !== JSON.stringify(last.viewport)) { last = current; deliver(listener, copy(current)); }
          } catch (error) { if (initial) { stop(); throw error; } report(error); } finally { reading = false; if (dirty && !stopped) { dirty = false; void update(); } } }
          stops.add(stop); entry.retire.add(retire); try { stopSource = entry.port.subscribe(() => { void update(); }); await update(true); } catch (error) { stop(); throw failure(error); } return stop;
        },
        dispose() { if (!alive) return; alive = false; entry.retire.delete(retireContext); for (const stop of [...stops]) stop(); for (const cancel of [...cancels]) cancel(); contexts.delete(context); },
      }; const retireContext = () => context.dispose(); entry.retire.add(retireContext); contexts.add(context); return context;
    },
    getCapabilities() { try { const present = !disposed && [...entries].some(entry => entry.alive && entry.port.active() && entry.port.available()); return { read: present, command: present, subscribe: present }; } catch { return { read: false, command: false, subscribe: false }; } },
    bind(port: ScrollContextPort) {
      scrollContextId(port.scrollId); if (disposed) throw cancelled(); if (entries.size >= 128 || [...entries].some(entry => entry.alive && entry.port.key === port.key && entry.port.scrollId === port.scrollId)) throw new MizarError('RESOURCE_EXHAUSTED', 'The scroll binding is duplicate or exceeds its quota');
      let stop = () => {}; const entry: Entry = { port, alive: true, commands: false, pending: new Set(), retire: new Set(), release() {} };
      const retire = () => { for (const cancel of [...entry.pending]) cancel(); for (const listener of [...entry.retire]) listener(); };
      entry.release = () => { if (!entry.alive) return; entry.alive = false; retire(); stop(); entries.delete(entry); }; entries.add(entry); try { stop = port.onRetire(retire); } catch (error) { entry.release(); throw failure(error); } return entry.release;
    },
    dispose() { if (disposed) return; disposed = true; for (const context of [...contexts]) context.dispose(); for (const entry of [...entries]) entry.release(); entries.clear(); },
  };
}
