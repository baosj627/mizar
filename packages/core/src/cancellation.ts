/** Internal cancellation port. Non-DOM runtimes use the framework's signal subset. */
export function createCancellationController(): Pick<AbortController, 'signal' | 'abort'> {
  if (typeof globalThis.AbortController === 'function') return new AbortController();
  let aborted = false;
  let reason: unknown;
  const listeners = new Map<EventListenerOrEventListenerObject, boolean>();
  let onabort: ((event: Event) => void) | null = null;
  const signal = {
    get aborted() { return aborted; }, get reason() { return reason; },
    get onabort() { return onabort; }, set onabort(value: ((event: Event) => void) | null) { onabort = value; },
    throwIfAborted() { if (aborted) throw reason; },
    addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
      if (type === 'abort' && listener && !listeners.has(listener)) listeners.set(listener, typeof options === 'object' && options.once === true);
    },
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null) { if (type === 'abort' && listener) listeners.delete(listener); },
  } as AbortSignal;
  const safely = (work: () => unknown) => { try { Promise.resolve(work()).catch(() => {}); } catch { /* Cancellation must still reach other consumers. */ } };
  return { signal, abort(value?: unknown) {
    if (aborted) return;
    aborted = true; reason = value ?? Object.assign(new Error('Operation was aborted'), { name: 'AbortError' });
    const event = { type: 'abort', target: signal, currentTarget: signal } as unknown as Event;
    for (const [listener, once] of [...listeners]) {
      if (!listeners.has(listener)) continue;
      if (once) listeners.delete(listener);
      safely(() => typeof listener === 'function' ? listener.call(signal, event) : listener.handleEvent(event));
    }
    if (onabort) safely(() => onabort?.(event));
    listeners.clear();
  } };
}
