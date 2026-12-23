import { MizarError, normalizeMizarError } from './errors.ts';
import { validateScreenOrientation } from './window-control.ts';
import type { ScreenOrientationState } from './window-control.ts';

export type ScreenOrientationChangeListener = (value: ScreenOrientationState) => void | Promise<void>;
/** Invalidations are hints only; their payload is never orientation authority. */
export interface ScreenOrientationEventsPort {
  getScreenOrientation?(): Promise<unknown>;
  subscribeOrientationInvalidation?(notify: () => void): Promise<() => void> | (() => void);
  available?(): boolean;
}
export interface ScreenOrientationEventsAPI {
  onScreenOrientationChange(listener: ScreenOrientationChangeListener): Promise<() => void>;
}
interface Entry { active: boolean; ready: boolean; listener: ScreenOrientationChangeListener; cancel(error: MizarError): void }
interface Session {
  closed: boolean; connected: boolean; revision: number; querying: boolean; dirty: boolean; initialized: boolean;
  entries: Set<Entry>; baseline?: ScreenOrientationState; stop?: () => void;
  ready: Promise<void>; resolve(): void; reject(error: unknown): void; timer?: ReturnType<typeof setTimeout>;
}
/** One captured OS source/query slot per runtime. Keyboard geometry and policy
 * changes never manufacture actual interface-orientation changes. */
export function createOrientationEventsAPI(port: ScreenOrientationEventsPort | undefined) {
  let disposed = false, current: Session | undefined, querying: Session | undefined;
  const cancelled = () => new MizarError('CANCELLED', 'Screen orientation owner retired');
  const active = () => { if (disposed) throw cancelled(); };
  function close(session: Session) {
    if (session.closed) return; session.closed = true; session.revision++; session.dirty = false;
    if (session.timer) clearTimeout(session.timer); if (current === session) current = undefined;
    const stop = session.stop; session.stop = undefined; try { stop?.(); } catch { /* Original host teardown remains authoritative. */ }
  }
  function fail(session: Session, error: unknown) { close(session); session.reject(normalizeMizarError(error, 'SYSTEM_ERROR', 'onScreenOrientationChange')); }
  function confirm(session: Session, value: ScreenOrientationState) {
    const previous = session.baseline;
    if (value.orientation !== null) session.baseline = value;
    // No initial callback; unknown/source replacement starts a real baseline.
    if (!previous || value.orientation === null || previous.source !== value.source || previous.orientation === value.orientation) return;
    for (const entry of [...session.entries]) {
      if (disposed || session.closed) break; if (!entry.active || !entry.ready) continue;
      try { void Promise.resolve(entry.listener({ ...value })).catch(() => {}); } catch { /* One consumer cannot mutate peers or native state. */ }
    }
  }
  function query(session: Session) {
    if (disposed || session.closed || !session.connected || querying || !session.dirty || !session.entries.size) return;
    session.querying = true; querying = session; session.dirty = false; let revision = session.revision;
    const actual = Promise.resolve().then(() => { if (disposed || session.closed || !session.entries.size) throw cancelled(); revision = session.revision; session.dirty = false; return port!.getScreenOrientation!(); });
    void actual.then(input => {
      if (disposed || session.closed || !session.entries.size || revision !== session.revision) return;
      const value = validateScreenOrientation(input); confirm(session, value);
      if (!session.initialized) { session.initialized = true; if (session.timer) clearTimeout(session.timer); session.resolve(); }
    }).catch(error => {
      if (!disposed && !session.closed && revision === session.revision && !session.initialized) fail(session, error);
      // A later failed/unknown query is not a rotation result. Retain the last
      // real baseline and permit the next real invalidation to query again.
    }).finally(() => { session.querying = false; if (querying === session) querying = undefined; if (current) query(current); });
  }
  function begin() {
    let resolve = () => {}, reject: (error: unknown) => void = () => {};
    const ready = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    const session: Session = { closed: false, connected: false, revision: 0, querying: false, dirty: true, initialized: false, entries: new Set(), ready, resolve, reject }; current = session;
    session.timer = setTimeout(() => { if (!session.initialized && !session.closed) fail(session, new MizarError('TIMEOUT', 'Initial actual screen orientation did not settle')); }, 6000);
    void Promise.resolve().then(() => {
      active(); if (session.closed) throw cancelled();
      if (!port?.getScreenOrientation || !port.subscribeOrientationInvalidation) throw new MizarError('UNSUPPORTED', 'Actual screen orientation events are unavailable');
      return port.subscribeOrientationInvalidation(() => { if (disposed || session.closed) return; session.revision++; session.dirty = true; query(session); });
    }).then(stop => {
      if (typeof stop !== 'function') throw new MizarError('SYSTEM_ERROR', 'Original orientation unsubscribe is missing');
      if (disposed || session.closed) { stop(); return; } session.stop = stop; session.connected = true; query(session);
    }).catch(error => { if (!session.closed) fail(session, error); });
    return session;
  }
  return {
    async onScreenOrientationChange(listener: ScreenOrientationChangeListener): Promise<() => void> {
      active(); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Screen orientation listener must be a function');
      if (current && current.entries.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Screen orientation listener limit exceeded');
      const session = current ?? begin(); let reject: (error: MizarError) => void = () => {};
      const cancelledRegistration = new Promise<never>((_yes, no) => { reject = no; });
      const entry: Entry = { active: true, ready: false, listener, cancel: reject }; session.entries.add(entry);
      const stop = () => { if (!entry.active) return; entry.active = false; session.entries.delete(entry); if (!session.entries.size) { close(session); if (!session.initialized) session.reject(cancelled()); } };
      try { await Promise.race([session.ready, cancelledRegistration]); active(); if (session.closed || !entry.active) throw cancelled(); entry.ready = true; return stop; }
      catch (error) { stop(); throw error; }
    },
    getCapabilities() { return { subscribe: !disposed && !!port?.getScreenOrientation && !!port.subscribeOrientationInvalidation && (port.available?.() ?? true) }; },
    dispose() { if (disposed) return; disposed = true; const session = current; if (!session) return; for (const entry of session.entries) { entry.active = false; entry.cancel(cancelled()); } session.entries.clear(); close(session); if (!session.initialized) session.reject(cancelled()); },
  };
}
