import { MizarError } from '../../core/src/errors.ts';
import { validateKeyboardEvent } from '../../core/src/keyboard-events.ts';
import type { KeyboardInfo } from '../../core/src/types.ts';

/** Private fanout of observed measurements; never manufactures an initial zero. */
export function createKeyboardObservers() {
  type Entry = { active: boolean; listener: (value: KeyboardInfo) => void; key?: string };
  const listeners = new Set<Entry>();
  const pending: KeyboardInfo[] = [];
  let latest: KeyboardInfo | undefined, disposed = false, publishing = false;
  const deliver = (entry: Entry, value: KeyboardInfo) => {
    if (!entry.active || disposed) return;
    const key = `${value.height}:${value.duration}:${value.viewportResized}`;
    if (entry.key === key) return;
    entry.key = key;
    try { void Promise.resolve(entry.listener({ ...value })).catch(() => {}); } catch { /* Consumer-owned failure. */ }
  };
  return {
    publish(input: unknown) {
      if (disposed) return false;
      let value: KeyboardInfo; try { value = validateKeyboardEvent(input); } catch { return false; }
      latest = value;
      if (pending.length >= 32) return true; // Bound synchronous reentrant host bursts.
      pending.push(value);
      if (publishing) return true;
      publishing = true;
      try {
        while (pending.length && !disposed) {
          const next = pending.shift()!;
          for (const entry of [...listeners]) deliver(entry, next);
        }
      } finally { publishing = false; }
      return true;
    },
    subscribe(listener: (value: KeyboardInfo) => void) {
      if (disposed) throw new MizarError('CANCELLED', 'Keyboard observer owner was disposed');
      if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Keyboard observer must be a function');
      if (listeners.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many adapter keyboard observers');
      const entry: Entry = { active: true, listener }; listeners.add(entry);
      const stop = () => { if (!entry.active) return; entry.active = false; listeners.delete(entry); };
      if (latest) deliver(entry, latest);
      return stop;
    },
    resetSnapshot() { latest = undefined; },
    dispose() { if (disposed) return; disposed = true; latest = undefined; pending.length = 0; for (const entry of listeners) entry.active = false; listeners.clear(); },
  };
}
