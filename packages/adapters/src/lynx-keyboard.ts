import { MizarError } from '../../core/src/errors.ts';
import type { KeyboardInfo } from '../../core/src/types.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
import { createKeyboardObservers } from './keyboard-observers.ts';

/** Existing card-scoped native event; no second host listener protocol or polling. */
export function createLynxKeyboard(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>) {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const observers = createKeyboardObservers(), stops = new Set<() => void>();
  let disposed = false, revision = 0, session = 0, observedSession: number | undefined;
  let initialRead: Promise<void> | undefined;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Keyboard adapter was disposed'); };
  const readable = () => !disposed && !!caller && typeof bridge?.invoke === 'function' && operations.has('getKeyboardInfo');
  const subscribable = () => readable() && typeof events?.addListener === 'function' && typeof events.removeListener === 'function';
  const readInitial = () => {
    if (disposed || !stops.size || initialRead) return;
    const epoch = session, before = revision;
    initialRead = caller!.call('invoke', ['getKeyboardInfo', '{}']).then(value => {
      if (!disposed && stops.size && session === epoch && before === revision && observers.publish(value)) { revision++; observedSession = epoch; }
    }).catch(() => { /* No measurement is unknown, not a hidden keyboard. */ }).finally(() => {
      initialRead = undefined;
      // A new live session may have started while an abandoned read was still
      // pending. Only now can its actual initial query take the single slot.
      if (!disposed && stops.size && session !== epoch && observedSession !== session) readInitial();
    });
  };
  return {
    capabilities: () => ({ read: readable(), subscribe: subscribable() }),
    async subscribeKeyboard(publish: (value: KeyboardInfo) => void) {
      active(); if (typeof publish !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Keyboard observer must be a function');
      await ready; active();
      if (!subscribable()) throw new MizarError('UNSUPPORTED', 'Real keyboard measurements and card events are unavailable');
      if (stops.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many keyboard event registrations');
      let stopped = false, releaseObserver = () => {};
      const receive = (input?: unknown) => {
        if (stopped || disposed) return;
        if (Array.isArray(input) && input.length !== 1) return;
        if (observers.publish(Array.isArray(input) ? input[0] : input)) { revision++; observedSession = session; }
      };
      const stop = () => {
        if (stopped) return; stopped = true; stops.delete(stop); releaseObserver();
        try { events!.removeListener('MizarKeyboardChanged', receive); } finally { if (!stops.size) { session++; observedSession = undefined; observers.resetSnapshot(); } }
      };
      stops.add(stop);
      try {
        events!.addListener('MizarKeyboardChanged', receive);
        if (disposed || stopped) { stop(); active(); throw new MizarError('CANCELLED', 'Keyboard registration ended'); }
        releaseObserver = observers.subscribe(publish);
        if (disposed || stopped) { releaseObserver(); active(); throw new MizarError('CANCELLED', 'Keyboard registration ended'); }
      } catch (error) { try { stop(); } catch {} throw error; }
      // Read an actual initial snapshot without blocking a real subscription.
      // An event, detach or disposal while it waits always wins over this read.
      readInitial();
      return stop;
    },
    dispose() { if (disposed) return; disposed = true; for (const stop of [...stops]) { try { stop(); } catch {} } observers.dispose(); caller?.dispose(); },
  };
}
