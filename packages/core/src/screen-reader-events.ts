import { MizarError, normalizeMizarError } from './errors.ts';
import { validateAccessibilityInfo } from './accessibility.ts';
import type { AccessibilityInfo } from './accessibility.ts';
export type ScreenReaderChangeListener = (value: AccessibilityInfo) => void | Promise<void>;
export interface ScreenReaderEventsPort {
  getAccessibilityInfo?(): Promise<unknown>;
  subscribeScreenReaderInvalidation?(notify: () => void): Promise<() => void | Promise<void>>;
  available?(): boolean;
}
export interface ScreenReaderEventsAPI { onScreenReaderChange(listener: ScreenReaderChangeListener): Promise<() => void> }
interface Entry { active: boolean; ready: boolean; listener: ScreenReaderChangeListener; cancel(error: MizarError): void }
interface Session { closed: boolean; connected: boolean; initialized: boolean; dirty: boolean; revision: number; entries: Set<Entry>; baseline?: AccessibilityInfo; stop?: () => void | Promise<void>; timer?: ReturnType<typeof setTimeout>; ready: Promise<void>; resolve(): void; reject(error: unknown): void }
const stateFields = ['screenReaderEnabled', 'accessibilityEnabled', 'touchExplorationEnabled', 'spokenFeedbackEnabled'] as const;
/** OS callbacks only invalidate. The original captured query owns the actual
 * snapshot; neither ARIA, callback payloads nor font scale identify a reader. */
export function createScreenReaderEventsAPI(port: ScreenReaderEventsPort | undefined) {
  let disposed = false, current: Session | undefined, querying: Session | undefined;
  const cancelled = () => new MizarError('CANCELLED', 'Screen-reader event owner retired');
  const active = () => { if (disposed) throw cancelled(); };
  function close(session: Session) {
    if (session.closed) return; session.closed = true; session.revision++; session.dirty = false;
    if (session.timer) clearTimeout(session.timer); if (current === session) current = undefined;
    const stop = session.stop; session.stop = undefined;
    try { void Promise.resolve(stop?.()).catch(() => {}); } catch { /* Original physical registration remains owned by its adapter. */ }
  }
  function fail(session: Session, error: unknown) { close(session); session.reject(normalizeMizarError(error, 'SYSTEM_ERROR', 'onScreenReaderChange')); }
  function confirm(session: Session, value: AccessibilityInfo) {
    const previous = session.baseline; session.baseline = value;
    if (!previous || previous.source !== value.source || !stateFields.some(key => typeof previous[key] === 'boolean' && typeof value[key] === 'boolean' && previous[key] !== value[key])) return;
    for (const entry of [...session.entries]) {
      if (disposed || session.closed) break; if (!entry.active || !entry.ready) continue;
      try { void Promise.resolve(entry.listener({ ...value })).catch(() => {}); } catch { /* One consumer cannot change peers or source state. */ }
    }
  }
  function query(session: Session) {
    if (disposed || session.closed || !session.connected || querying || !session.dirty || !session.entries.size) return;
    querying = session; session.dirty = false; let revision = session.revision;
    const actual = Promise.resolve().then(() => { if (disposed || session.closed || !session.entries.size) throw cancelled(); revision = session.revision; session.dirty = false; return port!.getAccessibilityInfo!(); });
    void actual.then(input => {
      if (disposed || session.closed || revision !== session.revision || !session.entries.size) return;
      confirm(session, validateAccessibilityInfo(input));
      if (!session.initialized) { session.initialized = true; if (session.timer) clearTimeout(session.timer); session.resolve(); }
    }).catch(error => { if (!disposed && !session.closed && revision === session.revision && !session.initialized) fail(session, error); })
      .finally(() => { if (querying === session) querying = undefined; if (current) query(current); });
  }
  function begin(): Session {
    let resolve = () => {}, reject: (error: unknown) => void = () => {};
    const ready = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    const session: Session = { closed: false, connected: false, initialized: false, dirty: true, revision: 0, entries: new Set(), ready, resolve, reject }; current = session;
    session.timer = setTimeout(() => { if (!session.closed && !session.initialized) fail(session, new MizarError('TIMEOUT', 'Initial actual accessibility query did not settle')); }, 6000);
    void Promise.resolve().then(() => {
      active(); if (session.closed) throw cancelled();
      if (!port?.getAccessibilityInfo || !port.subscribeScreenReaderInvalidation || port.available?.() === false) throw new MizarError('UNSUPPORTED', 'No actual screen-reader change source');
      return port.subscribeScreenReaderInvalidation(() => { if (disposed || session.closed) return; session.revision++; session.dirty = true; query(session); });
    }).then(stop => {
      if (typeof stop !== 'function') throw new MizarError('SYSTEM_ERROR', 'Original reader unsubscribe is missing');
      if (disposed || session.closed) { void Promise.resolve(stop()).catch(() => {}); return; } session.stop = stop; session.connected = true; query(session);
    }).catch(error => { if (!session.closed) fail(session, error); });
    return session;
  }
  return {
    async onScreenReaderChange(listener: ScreenReaderChangeListener): Promise<() => void> {
      active(); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Screen-reader change listener must be a function');
      if (current && current.entries.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Screen-reader listener quota exceeded');
      const session = current ?? begin(); let reject: (error: MizarError) => void = () => {};
      const cancelledRegistration = new Promise<never>((_yes, no) => { reject = no; });
      const entry: Entry = { active: true, ready: false, listener, cancel: reject }; session.entries.add(entry);
      const stop = () => { if (!entry.active) return; entry.active = false; session.entries.delete(entry); if (!session.entries.size) { close(session); if (!session.initialized) session.reject(cancelled()); } };
      try { await Promise.race([session.ready, cancelledRegistration]); active(); if (session.closed || !entry.active) throw cancelled(); entry.ready = true; return stop; }
      catch (error) { stop(); throw error; }
    },
    getCapabilities() { return { subscribe: !disposed && !!port?.getAccessibilityInfo && !!port.subscribeScreenReaderInvalidation && (port.available?.() ?? true) }; },
    dispose() { if (disposed) return; disposed = true; const session = current; if (!session) return; for (const entry of session.entries) { entry.active = false; entry.cancel(cancelled()); } session.entries.clear(); close(session); if (!session.initialized) session.reject(cancelled()); },
  };
}
