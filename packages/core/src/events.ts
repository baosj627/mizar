import { MizarError } from './errors.ts';

export type EventListener<T = unknown> = (value: T) => void | Promise<void>;
export interface EventListenOptions { signal?: AbortSignal }
export type EventUnsubscribe = () => void;
interface Registration { listener: EventListener; once: boolean; active: boolean; remove(): void }

/** Runtime-local page/component messages. Not IPC, push, or a replay log. */
export function createEventBus() {
  const events = new Map<string, Set<Registration>>();
  let count = 0;
  let disposed = false;
  function assertOpen() { if (disposed) throw new MizarError('CANCELLED', 'Event bus was disposed', { operation: 'event' }); }
  function name(value: unknown): asserts value is string {
    if (typeof value !== 'string' || !value.trim() || value.length > 128) throw new MizarError('INVALID_ARGUMENT', 'Event name must contain 1–128 characters', { operation: 'event' });
  }
  function on<T>(event: string, listener: EventListener<T>, options: EventListenOptions = {}, once = false): EventUnsubscribe {
    assertOpen(); name(event);
    if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Event listener must be a function', { operation: 'on' });
    if (!options || typeof options !== 'object' || (options.signal && (typeof options.signal.addEventListener !== 'function' || typeof options.signal.removeEventListener !== 'function' || typeof options.signal.aborted !== 'boolean'))) throw new MizarError('INVALID_ARGUMENT', 'Invalid event options', { operation: 'on' });
    if (options.signal?.aborted) return () => {};
    if (count >= 1024) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many event listeners; release unused subscriptions', { operation: 'on' });
    const group = events.get(event) ?? new Set<Registration>();
    const entry: Registration = {
      listener: listener as EventListener, once, active: true,
      remove() {
        if (!entry.active) return;
        entry.active = false; count--; group.delete(entry);
        if (group.size === 0 && events.get(event) === group) events.delete(event);
        options.signal?.removeEventListener('abort', entry.remove);
      },
    };
    events.set(event, group); group.add(entry); count++;
    options.signal?.addEventListener('abort', entry.remove, { once: true });
    if (options.signal?.aborted) entry.remove();
    return entry.remove;
  }
  function off<T>(event?: string, listener?: EventListener<T>) {
    if (disposed) return;
    if (event !== undefined) name(event);
    if (listener !== undefined && (event === undefined || typeof listener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Removing a listener requires its event name and function', { operation: 'off' });
    for (const [key, group] of [...events]) {
      if (event !== undefined && key !== event) continue;
      for (const entry of [...group]) if (!listener || entry.listener === listener) entry.remove();
    }
  }
  async function emit<T>(event: string, value?: T): Promise<number> {
    assertOpen(); name(event);
    const snapshot = [...(events.get(event) ?? [])];
    const pending: Promise<void>[] = [];
    for (const entry of snapshot) {
      if (!entry.active || disposed) continue;
      if (entry.once) entry.remove(); // Remove before callback so recursive emit cannot repeat it.
      try { pending.push(Promise.resolve(entry.listener(value))); }
      catch (error) { pending.push(Promise.reject(error)); }
    }
    const results = await Promise.all(pending.map(promise => promise.then(
      value => ({ status: 'fulfilled' as const, value }),
      reason => ({ status: 'rejected' as const, reason }),
    )));
    assertOpen();
    const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failures.length) throw new MizarError('SYSTEM_ERROR', `${failures.length} event listener(s) failed`, { operation: 'emit', cause: failures.map(result => result.reason) });
    return results.length;
  }
  return { on, once: <T>(event: string, listener: EventListener<T>, options?: EventListenOptions) => on(event, listener, options, true), off, emit,
    dispose() { if (disposed) return; off(); disposed = true; } };
}
