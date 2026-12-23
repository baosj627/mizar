import { MizarError, normalizeMizarError } from './errors.ts';
import type { PermissionRequestCallback, PermissionRequestEvent, PermissionRequestPhase, RequestPermissionListener } from './types.ts';

interface Entry { active: boolean; callbacks: Record<PermissionRequestPhase, Set<PermissionRequestCallback>>; cancel(error: MizarError): void }
interface Session { closed: boolean; entries: Set<Entry>; ready: Promise<() => Promise<void>>; release?: Promise<void> }

/** Original uni-compat fanout, with runtime-owned, acknowledged native cleanup. */
export function createPermissionListenerFactory(start: (publish: (event: PermissionRequestEvent) => void) => Promise<() => Promise<void>>) {
  let disposed = false;
  let current: Session | undefined;
  const sessions = new Set<Session>();
  const cancelled = () => new MizarError('CANCELLED', 'Permission listener owner was disposed', { operation: 'createRequestPermissionListener' });
  const release = (session: Session): Promise<void> => {
    session.closed = true;
    if (current === session) current = undefined;
    if (!session.release) session.release = session.ready.then(stop => stop()).then(() => { sessions.delete(session); }).catch(error => {
      session.release = undefined; // Explicit repeated stop retries failed host cleanup.
      throw normalizeMizarError(error, 'SYSTEM_ERROR', 'permissionListener.stop');
    });
    return session.release;
  };
  const begin = (): Session => {
    if (sessions.size >= 16) throw new MizarError('RESOURCE_EXHAUSTED', 'Permission listener cleanup is still pending');
    const session: Session = { closed: false, entries: new Set(), ready: Promise.resolve(async () => {}) };
    current = session; sessions.add(session);
    session.ready = Promise.resolve().then(() => {
      if (disposed || session.closed) throw cancelled();
      return start(event => {
        if (disposed || session.closed || !event || !['request', 'confirm', 'complete'].includes(event.phase)
          || !Array.isArray(event.permissions) || event.permissions.length > 32
          || event.permissions.some(value => typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_.]{0,159}$/.test(value))) return;
        for (const entry of [...session.entries]) for (const callback of [...entry.callbacks[event.phase]]) {
          if (!entry.active || session.closed || disposed || !entry.callbacks[event.phase].has(callback)) continue;
          try { Promise.resolve(callback([...event.permissions])).catch(() => {}); } catch { /* Consumer-owned error cannot poison peers. */ }
        }
      });
    }).then(stop => {
      if (typeof stop !== 'function') throw new MizarError('SYSTEM_ERROR', 'Permission event source returned no cleanup');
      return stop;
    }).catch(error => {
      session.closed = true; if (current === session) current = undefined; sessions.delete(session);
      throw error;
    });
    return session;
  };
  return {
    async create(): Promise<RequestPermissionListener> {
      if (disposed) throw cancelled();
      const session = current ?? begin();
      if (session.entries.size >= 64) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many permission listeners');
      let cancel!: (error: MizarError) => void;
      const cancellation = new Promise<never>((_, reject) => { cancel = reject; });
      const entry: Entry = { active: true, callbacks: { request: new Set(), confirm: new Set(), complete: new Set() }, cancel };
      session.entries.add(entry);
      const stop = () => {
        if (entry.active) {
          entry.active = false; session.entries.delete(entry);
          for (const callbacks of Object.values(entry.callbacks)) callbacks.clear();
        }
        return !session.entries.size ? release(session) : Promise.resolve();
      };
      const add = (phase: PermissionRequestPhase, callback: PermissionRequestCallback) => {
        if (typeof callback !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Permission callback must be a function');
        if (!entry.active || disposed) throw cancelled();
        if (entry.callbacks[phase].size >= 64 && !entry.callbacks[phase].has(callback)) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many permission callbacks');
        entry.callbacks[phase].add(callback);
      };
      try {
        await Promise.race([session.ready, cancellation]);
        if (disposed || session.closed || !entry.active) throw cancelled();
        return { onRequest: callback => add('request', callback), onConfirm: callback => add('confirm', callback), onComplete: callback => add('complete', callback), stop };
      } catch (error) { void stop().catch(() => {}); throw error; }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const session of sessions) {
        for (const entry of session.entries) { entry.active = false; entry.cancel(cancelled()); for (const callbacks of Object.values(entry.callbacks)) callbacks.clear(); }
        session.entries.clear();
        void release(session).catch(() => {}); // Actual adapter/host destruction is the backstop.
      }
    },
  };
}
