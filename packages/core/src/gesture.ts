import { MizarError } from './errors.ts';
import { navigationFields } from './navigation-bar.ts';
export interface GestureEvent { type: 'tap' | 'doubleTap' | 'longPress' | 'pan' | 'pinch' | 'rotate' | 'cancel'; phase: 'begin' | 'change' | 'end' | 'cancel'; position: { x: number; y: number }; translation: { x: number; y: number }; scale: number | null; rotation: number | null; pointers: 1 | 2; duration: number; timestamp: number }
export interface ObserveGestureOptions { gestureId: string; onError?: (error: MizarError) => void }
export interface GesturePort { gestureId: string; key: string; active(): boolean; available(): boolean; subscribe(listener: (value: GestureEvent) => void, onError: (error: unknown) => void): () => void; onRetire(listener: () => void): () => void }
export function gestureId(input: unknown) { if (typeof input !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(input)) throw new MizarError('INVALID_ARGUMENT', 'gestureId must be a portable logical identifier'); return input; }
function snapshot(input: unknown) { const value = navigationFields(input, ['gestureId', 'onError']); gestureId(value.gestureId); if (value.onError !== undefined && typeof value.onError !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Gesture onError must be a function'); return { gestureId: value.gestureId as string, onError: value.onError as ObserveGestureOptions['onError'] }; }
function safe(error: unknown) { return new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The bound gesture source did not complete'); }
function deliver<T>(listener: ((value: T) => void) | undefined, value: T) { try { if (listener) void Promise.resolve(listener(value)).catch(() => {}); } catch {} }
function copy(value: GestureEvent): GestureEvent {
  if (!value || !['tap', 'doubleTap', 'longPress', 'pan', 'pinch', 'rotate', 'cancel'].includes(value.type) || !['begin', 'change', 'end', 'cancel'].includes(value.phase) || !value.position || !value.translation || ![value.position.x, value.position.y, value.translation.x, value.translation.y, value.duration, value.timestamp].every(Number.isFinite) || value.duration < 0 || !Number.isSafeInteger(value.timestamp) || value.timestamp < 0 || value.pointers !== 1 && value.pointers !== 2 || value.scale !== null && (!Number.isFinite(value.scale) || value.scale < 0) || value.rotation !== null && !Number.isFinite(value.rotation)) throw new MizarError('SYSTEM_ERROR', 'The renderer returned invalid gesture geometry');
  return { type: value.type, phase: value.phase, position: { ...value.position }, translation: { ...value.translation }, scale: value.scale, rotation: value.rotation, pointers: value.pointers, duration: value.duration, timestamp: value.timestamp };
}
type Entry = { port: GesturePort; alive: boolean; retire: Set<() => void>; release(): void };
export function createGestureAPI() {
  const entries = new Set<Entry>(), observers = new Set<() => void>(); let disposed = false;
  function select(id: string) { if (disposed) throw new MizarError('CANCELLED', 'The gesture runtime is disposed'); const matches = [...entries].filter(entry => entry.alive && entry.port.gestureId === id && entry.port.active()); if (!matches.length) throw new MizarError('UNSUPPORTED', 'No visible MzGesture is bound to this gestureId'); if (matches.length !== 1) throw new MizarError('INVALID_ARGUMENT', 'gestureId is ambiguous across visible owners'); if (!matches[0]!.port.available()) throw new MizarError('UNSUPPORTED', 'The gesture renderer cannot measure actual input geometry'); return matches[0]!; }
  function prepareObserveGesture(input: ObserveGestureOptions, listener: (value: GestureEvent) => void) {
    const options = snapshot(input); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Gesture listener must be a function'); const entry = select(options.gestureId);
    return async () => {
      if (disposed || !entry.alive || !entry.port.active()) throw new MizarError('CANCELLED', 'The captured gesture owner was retired'); if (!entry.port.available()) throw new MizarError('UNSUPPORTED', 'The captured gesture renderer cannot measure input'); if (observers.size >= 64) throw new MizarError('RESOURCE_EXHAUSTED', 'The gesture observer quota is exhausted');
      let stopped = false, unsubscribe = () => {}; const stop = () => { if (stopped) return; stopped = true; unsubscribe(); observers.delete(stop); entry.retire.delete(retire); };
      const error = (value: unknown) => { if (stopped) return; stop(); deliver(options.onError, safe(value)); }, retire = () => error(new MizarError('CANCELLED', 'The gesture owner was hidden or unloaded'));
      observers.add(stop); entry.retire.add(retire); try { unsubscribe = entry.port.subscribe(value => { if (stopped) return; if (disposed || !entry.alive || !entry.port.active()) { retire(); return; } try { deliver(listener, copy(value)); } catch (value) { error(value); } }, error); } catch (value) { stop(); throw safe(value); } return stop;
    };
  }
  return { prepareObserveGesture, async observeGesture(input: ObserveGestureOptions, listener: (value: GestureEvent) => void) { return prepareObserveGesture(input, listener)(); },
    getCapabilities() { try { return { observe: !disposed && [...entries].some(entry => entry.alive && entry.port.active() && entry.port.available()) }; } catch { return { observe: false }; } },
    bind(port: GesturePort) { gestureId(port.gestureId); if (disposed) throw new MizarError('CANCELLED', 'The gesture runtime is disposed'); if (entries.size >= 128 || [...entries].some(entry => entry.alive && entry.port.key === port.key && entry.port.gestureId === port.gestureId)) throw new MizarError('RESOURCE_EXHAUSTED', 'The gesture binding is duplicate or exceeds its quota'); let stop = () => {}; const entry: Entry = { port, alive: true, retire: new Set(), release() {} }; const retire = () => { for (const listener of [...entry.retire]) listener(); }; entry.release = () => { if (!entry.alive) return; entry.alive = false; retire(); stop(); entries.delete(entry); }; entries.add(entry); try { stop = port.onRetire(retire); } catch (value) { entry.release(); throw safe(value); } return entry.release; },
    dispose() { if (disposed) return; disposed = true; for (const entry of [...entries]) entry.release(); for (const stop of [...observers]) stop(); entries.clear(); },
  };
}
