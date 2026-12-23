import { onScopeDispose } from '@mizar/vue';
import { getRuntimeEventEmitter, type RuntimeEventEmitter } from '../../../adapters/src/shared.ts';
import { compatNativeListEvent } from './native-list.ts';

type Listener = (value: unknown) => void;
type Channel = { owners: Map<string, Listener>; receive: Listener };
const channels = new WeakMap<RuntimeEventEmitter, Channel>();

/** 引擎按卡片隔离；同一引擎内行生命周期只投递给所属列表，包括保活但暂时隐藏的列表。 */
export function useNativeListLifecycle(listToken: string, listener: Listener) {
  const emitter = getRuntimeEventEmitter();
  if (!emitter) return;
  let channel = channels.get(emitter);
  if (!channel) {
    const owners = new Map([[listToken, listener]]);
    const receive: Listener = value => {
      const packet = Array.isArray(value) ? value[0] : value;
      const token = (packet as { listToken?: unknown } | null)?.listToken;
      if (typeof token === 'string') owners.get(token)?.(value);
    };
    channel = { owners, receive };
    channels.set(emitter, channel);
    emitter.addListener(compatNativeListEvent, receive);
  } else channel.owners.set(listToken, listener);
  onScopeDispose(() => {
    if (channel.owners.get(listToken) !== listener) return;
    channel.owners.delete(listToken);
    if (!channel.owners.size) {
      channels.delete(emitter);
      emitter.removeListener(compatNativeListEvent, channel.receive);
    }
  });
}

/** 旧兼容入口是显式全局订阅，仍转发完整原始事件。 */
export function useNativeListEvent(name: string, listener: (value: unknown) => void) {
  const emitter = getRuntimeEventEmitter();
  let alive = true;
  const receive = (value?: unknown) => { if (alive) listener(value); };
  emitter?.addListener(name, receive);
  onScopeDispose(() => { alive = false; emitter?.removeListener(name, receive); });
}
