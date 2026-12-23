import { worker, MessageEvents, ThreadWorkerGlobalScope } from '@kit.ArkTS';
import { MizarImageSourceCacheStore } from '../module/MizarImageSourceCacheStore';
import { ImageSourceCommand, ImageSourceReply, MizarImageSourceCacheError } from '../module/MizarImageSourceCache';

const port: ThreadWorkerGlobalScope = worker.workerPort;
const stores: Map<string, MizarImageSourceCacheStore> = new Map();
// No exports: Worker entrypoints must stay runtime scripts, not native modules.
port.onmessage = (event: MessageEvents): void => {
  const command = event.data as ImageSourceCommand;
  let store = stores.get(command.filesDir);
  if (!store) { store = new MizarImageSourceCacheStore(command.filesDir); stores.set(command.filesDir, store); }
  if (command.action === 'flushImageSourceCache') { store.flush(); return; }
  store.invoke(command.action, command.json).then((data: Object): void => {
    const result: ImageSourceReply = { id: command.id, data: data }; port.postMessage(result);
  }, (error: Error): void => {
    const result: ImageSourceReply = { id: command.id, data: null, error: error instanceof MizarImageSourceCacheError ? error.code : 'STORAGE_ERROR' }; port.postMessage(result);
  });
};
