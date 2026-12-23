import { MizarError } from './errors.ts';
import type { NetworkInfo, NetworkStatusListener, NetworkStatusUnsubscribe } from './types.ts';

interface ListenerEntry { listener: NetworkStatusListener; active: boolean; ready: boolean; key?: string; cancel(error: MizarError): void }
interface Session { listeners: Set<ListenerEntry>; ready: Promise<void>; latest?: NetworkInfo; stop?: NetworkStatusUnsubscribe; closed: boolean }

/** A lazy, shared event source. Neither timers nor reachability requests belong here. */
export function createNetworkSubscription(start: (publish: NetworkStatusListener) => NetworkStatusUnsubscribe | Promise<NetworkStatusUnsubscribe>) {
  let disposed = false;
  let current: Session | undefined;
  const cancelled = () => new MizarError('CANCELLED', 'Network subscription was disposed', { operation: 'onNetworkStatusChange' });
  const close = (session: Session) => {
    if (session.closed) return;
    session.closed = true;
    if (current === session) current = undefined;
    const stop = session.stop; session.stop = undefined;
    try { stop?.(); } catch { /* A failed host cleanup must not retain JS listeners. */ }
  };
  const deliver = (entry: ListenerEntry, value: NetworkInfo) => {
    if (!entry.active || !entry.ready || disposed) return;
    const key = `${value.networkType}:${value.isConnected}:${value.saveData === true}:${value.slowConnection === true}`;
    if (entry.key === key) return;
    entry.key = key;
    // A callback may throw, return a rejected Promise, mutate its packet, remove
    // another listener or dispose the runtime. None may corrupt its peers.
    try { Promise.resolve(entry.listener({ ...value })).catch(() => {}); } catch { /* Consumer-owned error. */ }
  };
  const begin = (): Session => {
    const session: Session = { listeners: new Set(), ready: Promise.resolve(), closed: false };
    current = session;
    session.ready = Promise.resolve().then(() => {
      if (session.closed) throw cancelled();
      return start(value => {
        if (session.closed || disposed || !value || !['wifi', 'cellular', 'ethernet', 'none', 'unknown'].includes(value.networkType)
          || (value.isConnected !== null && typeof value.isConnected !== 'boolean')) return;
        session.latest = { networkType: value.networkType, isConnected: value.isConnected };
        if (value.saveData === true) session.latest.saveData = true;
        if (value.slowConnection === true) session.latest.slowConnection = true;
        for (const entry of [...session.listeners]) deliver(entry, session.latest);
      });
    }).then(stop => {
      if (typeof stop !== 'function') throw new MizarError('SYSTEM_ERROR', 'Network adapter did not return an unsubscribe function', { operation: 'onNetworkStatusChange' });
      if (session.closed || disposed) { stop(); return; }
      session.stop = stop;
    }).catch(error => { close(session); throw error; });
    return session;
  };
  return {
    async subscribe(listener: NetworkStatusListener): Promise<NetworkStatusUnsubscribe> {
      if (disposed) throw cancelled();
      if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Network listener must be a function', { operation: 'onNetworkStatusChange' });
      const session = current ?? begin();
      let cancel!: (error: MizarError) => void;
      const cancellation = new Promise<never>((_, reject) => { cancel = reject; });
      const entry: ListenerEntry = { listener, active: true, ready: false, cancel };
      session.listeners.add(entry);
      const unsubscribe = () => {
        if (!entry.active) return;
        entry.active = false; session.listeners.delete(entry);
        if (!session.listeners.size) close(session);
      };
      try {
        await Promise.race([session.ready, cancellation]);
        if (disposed || session.closed || !entry.active) throw cancelled();
        entry.ready = true;
        if (session.latest) deliver(entry, session.latest);
        if (disposed || !entry.active) throw cancelled();
        return unsubscribe;
      } catch (error) { unsubscribe(); throw error; }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const session = current;
      if (!session) return;
      for (const entry of session.listeners) { entry.active = false; entry.cancel(cancelled()); }
      session.listeners.clear(); close(session);
    },
  };
}
