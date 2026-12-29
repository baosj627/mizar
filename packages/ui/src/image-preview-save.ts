import { MizarError } from '@mizar/core';
import type { Mizar, TaskHandle, TaskQueue } from '@mizar/core';

type SavePort = Pick<Mizar, 'canIUse' | 'createTaskQueue' | 'downloadFile' | 'saveImageToPhotosAlbum' | 'releaseFiles' | 'writeFile' | 'loadSandboxFile' | 'removeFile'>;
const SANDBOX_IMAGE_BYTES = 2 * 1024 * 1024;
let temporarySequence = 0;
function embeddedImage(url: string) {
  const prefix = /^data:image\/(png|jpeg|jpg);base64,/i.exec(url);
  if (!prefix) return undefined;
  const data = url.slice(prefix[0].length);
  if (data.length > Math.ceil(SANDBOX_IMAGE_BYTES / 3) * 4) throw new MizarError('RESOURCE_EXHAUSTED', '内嵌图片超过 2 MiB，请改用图片文件');
  if (!data.length) throw new MizarError('INVALID_ARGUMENT', '图片内容为空');
  return { data, extension: prefix[1]!.toLowerCase() === 'png' ? 'png' : 'jpg' };
}
/** Saving borrows caller-owned files; only this operation's download is released. */
export function createImagePreviewSaver(api: SavePort) {
  let queue: TaskQueue | undefined, pending: TaskHandle<void> | undefined;
  return {
    async save(url: string, fileId?: string) {
      if (pending) return pending.result;
      if (!api.canIUse('saveImageToPhotosAlbum')) throw new MizarError('UNSUPPORTED', '当前环境不支持保存到系统相册');
      const embedded = fileId ? undefined : embeddedImage(url);
      if (embedded && !['writeFile', 'loadSandboxFile', 'removeFile'].every(operation => api.canIUse(operation))) throw new MizarError('UNSUPPORTED', '当前环境不支持保存内嵌图片');
      if (!fileId && !embedded && !/^https:\/\//i.test(url)) throw new MizarError('UNSUPPORTED', '此图片仅供展示，请提供图片对应的受管文件以保存');
      queue ??= api.createTaskQueue({ concurrency: 1, maxPending: 0 });
      const task = queue.submit(async context => {
        let owned: string | undefined, sandboxPath: string | undefined;
        try {
          let source = fileId;
          if (!source && embedded) {
            // Exact per-operation paths only: never list or remove user files.
            sandboxPath = `mizar-preview/${Date.now().toString(36)}-${++temporarySequence}-${Math.random().toString(36).slice(2)}.${embedded.extension}`;
            // The existing sandbox facade validates bounded canonical base64.
            await api.writeFile({ path: sandboxPath, data: embedded.data, encoding: 'base64' });
            context.throwIfCancelled();
            const file = await api.loadSandboxFile({ path: sandboxPath });
            owned = file.id;
            context.throwIfCancelled();
            source = owned;
          } else if (!source) {
            const response = await api.downloadFile({ url, signal: context.signal, maxBytes: 20 * 1024 * 1024, timeout: 60000 });
            owned = response.file.id;
            context.throwIfCancelled();
            if (response.statusCode < 200 || response.statusCode >= 300) throw new MizarError('NETWORK_ERROR', '图片下载失败，请稍后重试');
            source = owned;
          }
          context.throwIfCancelled();
          const result = await api.saveImageToPhotosAlbum({ fileId: source, signal: context.signal, timeout: 120000 }).catch(error => {
            if (error?.code === 'PERMISSION_DENIED') {
              throw new MizarError('PERMISSION_DENIED', 'Album write denied', { operation: 'saveImageToPhotosAlbum', cause: error });
            }
            throw error;
          });
          context.throwIfCancelled();
          if (result.saved !== true) throw new MizarError('MEDIA_ERROR', '未收到保存成功的结果');
        } finally {
          // Import/download ownership is ours; a caller's fileId remains borrowed.
          // Always retire sandbox bytes too, even if owned-file cleanup fails.
          try { if (owned) await api.releaseFiles({ ids: [owned] }); }
          finally { if (sandboxPath) await api.removeFile({ path: sandboxPath }); }
        }
      });
      pending = task;
      try { await task.result; } finally { if (pending === task) pending = undefined; }
    },
    cancel() { pending?.cancel(); },
    dispose() { pending?.cancel(); queue?.dispose(); },
  };
}
