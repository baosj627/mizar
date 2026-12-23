import { MizarError } from './errors.ts';
import { navigationFields } from './navigation-bar.ts';
export { motionId, snapshotMotionOptions } from './motion-options.ts';
export type { MotionKeyframe, MotionProperty, MotionCapabilities, MotionOptions, MotionContextOptions } from './motion-options.ts';
import { motionId, snapshotMotionOptions, legacyProperties, allProperties } from './motion-options.ts';
import type { MotionKeyframe, MotionProperty, MotionCapabilities, MotionOptions, MotionContextOptions } from './motion-options.ts';
export interface MotionReceipt { completed: true; direction: 'normal' | 'reverse'; timestamp: number }
export interface MotionCancelReceipt { cancelled: boolean; phase: 'pending' | 'renderer' | 'finished' | 'idle' }
export interface MotionContext { getCapabilities(): MotionCapabilities; play(options: MotionOptions): Promise<MotionReceipt>; cancel(): Promise<MotionCancelReceipt>; dispose(): void }
export interface MotionSignal { cancelled: boolean; onCancel(listener: () => void): () => void; didDispatch(): void }
export interface MotionEvent { id: string; type: 'start' | 'end' | 'cancel'; timestamp: number }
export interface MotionPort { motionId: string; key: string; active(): boolean; available(): boolean; properties?(): readonly MotionProperty[]; start(id: string, options: MotionOptions, signal: MotionSignal): Promise<void>; cancel(id: string): boolean; subscribe(listener: (event: MotionEvent) => void): () => void; onRetire(listener: () => void): () => void }
function properties(port: MotionPort): MotionProperty[] {
  const values = port.properties?.() ?? legacyProperties;
  if (!Array.isArray(values) || values.length > allProperties.length || values.some(value => !allProperties.includes(value)) || new Set(values).size !== values.length) throw new MizarError('SYSTEM_ERROR', 'Invalid renderer motion properties');
  return [...values];
}
type Run = { id: string; direction: 'normal' | 'reverse'; dispatched: boolean; signal: MotionSignal; abort(): void; finish(error?: MizarError, receipt?: MotionReceipt, confirmedCancel?: boolean): void; cancelWaiters: { resolve(value: MotionCancelReceipt): void; reject(error: MizarError): void }[] };
type Entry = { port: MotionPort; alive: boolean; run?: Run; retire: Set<() => void>; release(): void };
let sequence = 0;
const cancelled = () => new MizarError('CANCELLED', 'The motion owner or run was retired');
const safe = (error: unknown) => new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The renderer did not confirm the motion operation');
export function createMotionAPI() {
  const entries = new Set<Entry>(), contexts = new Set<MotionContext>(); let disposed = false;
  function active(entry: Entry) { if (disposed || !entry.alive || !entry.port.active()) throw cancelled(); if (!entry.port.available()) throw new MizarError('UNSUPPORTED', 'This renderer does not expose confirmed native motion'); }
  function select(id: string) { const matches = [...entries].filter(entry => entry.alive && entry.port.active() && entry.port.motionId === id); if (!matches.length) throw new MizarError('UNSUPPORTED', 'No supported visible MzMotion is bound to this motionId'); if (matches.length !== 1) throw new MizarError('INVALID_ARGUMENT', 'motionId is ambiguous across visible owners'); active(matches[0]!); return matches[0]!; }
  return {
    createMotionContext(input: MotionContextOptions): MotionContext {
      const value = navigationFields(input, ['motionId']), entry = select(motionId(value.motionId)); if (contexts.size >= 64) throw new MizarError('RESOURCE_EXHAUSTED', 'The motion context quota is exhausted'); let alive = true, owned: Run | undefined;
      const check = () => { if (!alive) throw cancelled(); active(entry); };
      const context: MotionContext = {
        getCapabilities() { check(); return { play: true, cancel: true, properties: properties(entry.port) }; },
        play(input) { let options: MotionOptions; try { options = snapshotMotionOptions(input); check(); const supported = properties(entry.port); if (Object.keys(options.keyframes[0]!).some(key => key !== 'offset' && !supported.includes(key as MotionProperty))) throw new MizarError('UNSUPPORTED', 'This renderer does not support the requested motion properties'); if (entry.run) throw new MizarError('RESOURCE_EXHAUSTED', 'Another animation owns the bound motion surface'); } catch (error) { return Promise.reject(safe(error)); }
          let dispatched = () => {}; const callbacks = new Set<() => void>(), signal: MotionSignal = { cancelled: false, didDispatch() { dispatched(); }, onCancel(listener) { callbacks.add(listener); if (signal.cancelled) listener(); return () => callbacks.delete(listener); } };
          return new Promise<MotionReceipt>((resolve, reject) => { let done = false; const run: Run = { id: 'mz-motion-' + ++sequence, direction: options.direction ?? 'normal', dispatched: false, signal, cancelWaiters: [], abort() { signal.cancelled = true; for (const callback of [...callbacks]) { try { callback(); } catch {} } callbacks.clear(); }, finish(error, receipt, confirmedCancel) { if (done) return; done = true; clearTimeout(timer); run.abort(); if (entry.run === run) entry.run = undefined; if (owned === run) owned = undefined; for (const waiter of run.cancelWaiters) { if (confirmedCancel) waiter.resolve({ cancelled: true, phase: 'renderer' }); else if (error) waiter.reject(error); else waiter.resolve({ cancelled: false, phase: 'finished' }); } run.cancelWaiters.length = 0; if (error) reject(safe(error)); else resolve(receipt!); } }; dispatched = () => { run.dispatched = true; };
            const timer = setTimeout(() => { try { if (run.dispatched) entry.port.cancel(run.id); } catch {} run.finish(new MizarError('TIMEOUT', 'The renderer did not emit a matching finish/cancel event')); }, options.duration * (options.iterations ?? 1) + 1800); entry.run = owned = run;
            void Promise.resolve().then(() => { check(); if (signal.cancelled) throw cancelled(); return entry.port.start(run.id, options, signal); }).then(() => { check(); if (signal.cancelled) return; run.dispatched = true; }).catch(error => run.finish(safe(error)));
          });
        },
        cancel() { try { check(); } catch (error) { return Promise.reject(safe(error)); } const run = owned; if (!run || entry.run !== run) return Promise.resolve({ cancelled: false, phase: 'idle' }); if (!run.dispatched) { run.finish(cancelled()); return Promise.resolve({ cancelled: true, phase: 'pending' }); } if (run.cancelWaiters.length >= 16) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', 'The motion cancel waiter quota is exhausted')); return new Promise<MotionCancelReceipt>((resolve, reject) => { const timer = setTimeout(() => { const index = run.cancelWaiters.indexOf(waiter); if (index >= 0) run.cancelWaiters.splice(index, 1); reject(new MizarError('TIMEOUT', 'The renderer did not acknowledge the cancel event')); }, 1500), waiter = { resolve(value: MotionCancelReceipt) { clearTimeout(timer); resolve(value); }, reject(error: MizarError) { clearTimeout(timer); reject(error); } }; run.cancelWaiters.push(waiter); try { if (!entry.port.cancel(run.id)) { run.cancelWaiters.pop(); waiter.reject(new MizarError('UNSUPPORTED', 'The native cancel command was not dispatched')); } } catch (error) { run.cancelWaiters.pop(); waiter.reject(safe(error)); } }); },
        dispose() { if (!alive) return; alive = false; entry.retire.delete(retire); if (owned) { try { if (owned.dispatched) entry.port.cancel(owned.id); } catch {} owned.finish(cancelled()); } contexts.delete(context); },
      }; const retire = () => context.dispose(); entry.retire.add(retire); contexts.add(context); return context;
    },
    getCapabilities() { try { const present = !disposed && [...entries].some(entry => entry.alive && entry.port.active() && entry.port.available()); return { play: present, cancel: present }; } catch { return { play: false, cancel: false }; } },
    bind(port: MotionPort) { motionId(port.motionId); if (disposed) throw cancelled(); if (entries.size >= 128 || [...entries].some(entry => entry.alive && entry.port.key === port.key && entry.port.motionId === port.motionId)) throw new MizarError('RESOURCE_EXHAUSTED', 'Motion binding is duplicate or exceeds quota'); let off = () => {}, offRetire = () => {}; const entry: Entry = { port, alive: true, retire: new Set(), release() {} };
      const retire = () => { for (const listener of [...entry.retire]) listener(); entry.run?.finish(cancelled()); };
      entry.release = () => { if (!entry.alive) return; entry.alive = false; retire(); off(); offRetire(); entries.delete(entry); }; entries.add(entry);
      try { offRetire = port.onRetire(retire); off = port.subscribe(event => { const run = entry.run; if (!run || event.id !== run.id) return; if (!entry.alive || !port.active() || disposed) { run.finish(cancelled()); return; } if (!Number.isSafeInteger(event.timestamp) || event.timestamp < 0) { run.finish(new MizarError('SYSTEM_ERROR', 'Invalid native motion event')); return; } if (event.type === 'end') run.finish(undefined, { completed: true, direction: run.direction, timestamp: event.timestamp }); else if (event.type === 'cancel') run.finish(cancelled(), undefined, true); }); } catch (error) { entry.release(); throw safe(error); } return entry.release;
    },
    dispose() { if (disposed) return; disposed = true; for (const context of [...contexts]) context.dispose(); for (const entry of [...entries]) entry.release(); },
  };
}
