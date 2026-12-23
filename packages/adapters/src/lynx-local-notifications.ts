import { MizarError } from '../../core/src/errors.ts';
import type { LocalNotificationPort } from '../../core/src/local-notifications.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
interface Posting { token: number; abandoned: boolean }
export function createLynxLocalNotifications(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, emitter: RuntimeEventEmitter | undefined): LocalNotificationPort & { dispose(): void } {
  const callers = new Set<ReturnType<typeof createBridgeCaller>>(), posting = new Map<string, Posting>(), posted = new Set<string>(), subscriptions = new Set<() => void>();
  let disposed = false, sequence = 0;
  const caps = () => ({ show: !disposed && typeof bridge?.invoke === 'function' && operations.has('showLocalNotification'), cancel: !disposed && typeof bridge?.invoke === 'function' && operations.has('cancelLocalNotification'), click: !disposed && !!emitter && operations.has('showLocalNotification'), channels: !disposed && !!bridge?.invoke && operations.has('createLocalNotificationChannel'), actions: !disposed && !!emitter && operations.has('localNotificationActionEvents') });
  const detachedCancel = (id: string, expected?: Posting) => { try { bridge?.invoke?.('cancelLocalNotification', JSON.stringify({ id }), reply => { if (!reply?.error && reply?.data === null) { posted.delete(id); if (expected && posting.get(id) === expected) posting.delete(id); } }); } catch { /* Preserve an uncertain original post barrier. */ } };
  async function invoke(operation: string, payload: { id: string } & object): Promise<unknown> {
    await ready; if (disposed) throw new MizarError('CANCELLED', 'Notification adapter retired'); if (!bridge?.invoke || !operations.has(operation)) throw new MizarError('UNSUPPORTED', 'Host local notifications unavailable');
    const post = operation === 'showLocalNotification'; if (post && (posting.has(payload.id) || posting.size >= 32)) throw new MizarError('RESOURCE_EXHAUSTED', 'An original OS post remains pending');
    const record: Posting = { token: ++sequence, abandoned: false }; if (post) posting.set(payload.id, record);
    const observed: MizarRuntimeBridge = { invoke(action, json, callback) { try { bridge.invoke!(action, json, reply => {
      if (post && posting.get(payload.id) === record) {
        if ((disposed || record.abandoned) && !reply?.error) detachedCancel(payload.id, record);
        else posting.delete(payload.id);
      }
      callback(reply);
    }); } catch (error) { if (post && posting.get(payload.id) === record) posting.delete(payload.id); throw error; } } };
    const caller = createBridgeCaller(observed, 30000); callers.add(caller);
    try { const value = await caller.call('invoke', [operation, JSON.stringify(payload)]); if (post) posted.add(payload.id); else if (operation === 'cancelLocalNotification' && value === null) posted.delete(payload.id); return value; }
    catch (error) { record.abandoned = true; if (post) detachedCancel(payload.id); throw error; }
    finally { callers.delete(caller); caller.dispose(); }
  }
  return {
    prepare: () => ready, capabilities: caps,
    createLocalNotificationChannel: options => invoke('createLocalNotificationChannel', options),
    showLocalNotification: options => invoke('showLocalNotification', options),
    cancelLocalNotification: options => invoke('cancelLocalNotification', options),
    ...(emitter ? { subscribeLocalNotificationClick(listener: (event: unknown) => void) {
      if (disposed) throw new MizarError('CANCELLED', 'Notification adapter retired'); if (subscriptions.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many notification listeners');
      let stopped = false; const handler = (event?: unknown) => { if (disposed || stopped) return; try { listener(Array.isArray(event) ? event[0] : event); } catch { /* Listener failure cannot escape the native emitter. */ } };
      const stop = () => { if (stopped) return; stopped = true; subscriptions.delete(stop); emitter.removeListener('MizarLocalNotificationClick', handler); };
      emitter.addListener('MizarLocalNotificationClick', handler); subscriptions.add(stop); return stop;
    } } : {}),
    dispose() { if (disposed) return; disposed = true; for (const record of posting.values()) record.abandoned = true; for (const caller of [...callers]) caller.dispose(); for (const stop of [...subscriptions]) stop(); for (const id of new Set([...posted, ...posting.keys()])) detachedCancel(id); },
  };
}
