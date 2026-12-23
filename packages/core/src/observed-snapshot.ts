import { MizarError, normalizeMizarError } from './errors.ts';
interface Entry<T> { active: boolean; ready: boolean; listener: (value: T) => void | Promise<void>; key?: string; cancel(error: MizarError): void }
interface Session<T> { entries: Set<Entry<T>>; ready: Promise<void>; latest?: T; stop?: () => void; closed: boolean; publishing: boolean; pending: T[] }
/** Shared OS snapshot ownership, not a runtime-local event bus or page lifecycle. */
export function createObservedSnapshotAPI<T extends object>(options: { name: string; operation: string; read?: () => Promise<T>; subscribe?: (publish: (value: T) => void) => Promise<() => void> | (() => void); validate(value: unknown): T; key(value: T): string; copy?(value: T): T; maxListeners?: number; readInitial?: boolean }) {
  let disposed = false, current: Session<T> | undefined;
  const cancelled = () => new MizarError('CANCELLED', `${options.name} owner was disposed`);
  const active = () => { if (disposed) throw cancelled(); };
  async function read() { active(); if (!options.read) throw new MizarError('UNSUPPORTED', `${options.name} is unavailable`); const value = await options.read(); active(); try { return options.validate(value); } catch (error) { throw normalizeMizarError(error, 'SYSTEM_ERROR', options.operation); } }
  function close(session: Session<T>) { if (session.closed) return; session.closed = true; session.pending.length = 0; if (current === session) current = undefined; try { session.stop?.(); } catch { /* Host destruction also owns observer cleanup. */ } session.stop = undefined; }
  function deliver(entry: Entry<T>, value: T) {
    if (!entry.active || !entry.ready || disposed) return;
    const key = options.key(value); if (entry.key === key) return; entry.key = key;
    try { void Promise.resolve(entry.listener(options.copy ? options.copy(value) : { ...value })).catch(() => {}); } catch { /* Consumers cannot change peers or the OS. */ }
  }
  function publish(session: Session<T>, input: T) {
    if (session.closed || disposed) return;
    let value: T; try { value = options.validate(input); } catch { return; }
    session.latest = value; session.pending.push(value);
    if (session.publishing) return;
    session.publishing = true;
    try {
      // Consumers may synchronously cause a newer OS snapshot. Finish this
      // snapshot for every peer before broadcasting the next one.
      while (session.pending.length && !session.closed && !disposed) {
        const next = session.pending.shift()!;
        for (const entry of [...session.entries]) deliver(entry, next);
      }
    } finally { session.publishing = false; }
  }
  function begin() {
    const session: Session<T> = { entries: new Set(), ready: Promise.resolve(), closed: false, publishing: false, pending: [] }; current = session;
    session.ready = Promise.resolve().then(() => {
      active(); if (session.closed) throw cancelled();
      if (!options.subscribe) throw new MizarError('UNSUPPORTED', `${options.name} events are unavailable`);
      return options.subscribe(value => publish(session, value));
    }).then(async stop => {
      if (typeof stop !== 'function') throw new MizarError('SYSTEM_ERROR', `Missing ${options.name} unsubscribe`);
      if (session.closed || disposed) { stop(); return; } session.stop = stop;
      // A delayed query must not replace an event observed while the query waits.
      if (!session.latest && options.readInitial !== false) { const value = await read(); if (!session.latest) session.latest = value; }
    }).catch(error => { close(session); throw normalizeMizarError(error, 'SYSTEM_ERROR', options.operation); });
    return session;
  }
  return {
    read,
    async subscribe(listener: (value: T) => void | Promise<void>) {
      active(); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', `${options.name} listener must be a function`);
      if (current && current.entries.size >= (options.maxListeners ?? 256)) throw new MizarError('RESOURCE_EXHAUSTED', `Too many ${options.name} listeners`);
      const session = current ?? begin(); let reject!: (error: MizarError) => void;
      const cancellation = new Promise<never>((_, fail) => { reject = fail; });
      const entry: Entry<T> = { active: true, ready: false, listener, cancel: reject }; session.entries.add(entry);
      const stop = () => { if (!entry.active) return; entry.active = false; session.entries.delete(entry); if (!session.entries.size) close(session); };
      try { await Promise.race([session.ready, cancellation]); active(); if (session.closed || !entry.active) throw cancelled(); entry.ready = true; if (session.latest) deliver(entry, session.latest); active(); if (!entry.active) throw cancelled(); return stop; }
      catch (error) { stop(); throw error; }
    },
    dispose() { if (disposed) return; disposed = true; if (!current) return; for (const entry of current.entries) { entry.active = false; entry.cancel(cancelled()); } current.entries.clear(); close(current); },
  };
}
