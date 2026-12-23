import { worker, MessageEvents } from '@kit.ArkTS';

export interface ImageSourceCommand { id: string; filesDir: string; action: string; json: string }
export interface ImageSourceReply { id: string; data: Object | null; error?: string }
interface ImageSourceOptions { url: string; maxCount: number; maxAge: number }
export class MizarImageSourceCacheError extends Error {
  code: string;
  constructor(code: string) { super('Image source cache operation did not complete.'); this.code = code; }
}
class ImageSourcePending {
  resolve: (value: Object) => void; reject: (error: MizarImageSourceCacheError) => void;
  download: boolean;
  constructor(resolve: (value: Object) => void, reject: (error: MizarImageSourceCacheError) => void, download: boolean) { this.resolve = resolve; this.reject = reject; this.download = download; }
}

/** One worker is shared by all Lynx runtimes. Filesystem/hash/manifest work and
 * streaming network writes execute there, not on the app's UI event loop. */
export class MizarImageSourceCache {
  static readonly operations: string[] = ['lookupImageSourceCache', 'resolveImageSourceCache', 'removeImageSourceCache'];
  private static port: worker.ThreadWorker | undefined;
  private static failed: boolean = false;
  private static sequence: number = 0;
  private static callbacks: number = 0;
  private static pending: Map<string, ImageSourcePending> = new Map();
  private static flights: Map<string, Promise<Object>> = new Map();
  private filesDir: string; private active: () => boolean; private disposed: boolean = false;
  constructor(filesDir: string, active: () => boolean) { this.filesDir = filesDir; this.active = active; }
  static handles(action: string): boolean { return MizarImageSourceCache.operations.includes(action); }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // 共享 worker 不能因单个页面退出被销毁，只收口该应用的延迟元数据写入。
    if (MizarImageSourceCache.port && !MizarImageSourceCache.failed) {
      const command: ImageSourceCommand = { id: '', filesDir: this.filesDir, action: 'flushImageSourceCache', json: '{}' };
      try { MizarImageSourceCache.port.postMessage(command); } catch (_) {}
    }
  }
  private static failPending(): void {
    // 工作线程报错不一定退出：先结束页面等待，让图片回退原地址；仍隔离原线程，避免并发写缓存。
    MizarImageSourceCache.failed = true;
    const pending = Array.from<ImageSourcePending>(MizarImageSourceCache.pending.values());
    MizarImageSourceCache.pending.clear();
    for (const item of pending) item.reject(new MizarImageSourceCacheError('STORAGE_ERROR'));
  }
  private static connection(): worker.ThreadWorker {
    if (MizarImageSourceCache.failed) throw new MizarImageSourceCacheError('RESOURCE_EXHAUSTED');
    if (MizarImageSourceCache.port) return MizarImageSourceCache.port;
    const port = new worker.ThreadWorker('entry/ets/workers/MizarImageSourceCacheWorker.ets', { name: 'Mizar Image Source Cache' });
    MizarImageSourceCache.port = port;
    port.onmessage = (event: MessageEvents): void => {
      const reply = event.data as ImageSourceReply, pending = MizarImageSourceCache.pending.get(reply.id);
      if (!pending) return; MizarImageSourceCache.pending.delete(reply.id);
      if (reply.error) pending.reject(new MizarImageSourceCacheError(reply.error));
      else if (reply.data) pending.resolve(reply.data);
      else pending.reject(new MizarImageSourceCacheError('STORAGE_ERROR'));
    };
    port.onAllErrors = (): void => { MizarImageSourceCache.failPending(); };
    port.onmessageerror = (): void => { MizarImageSourceCache.failPending(); };
    port.onexit = (): void => {
      MizarImageSourceCache.port = undefined; MizarImageSourceCache.failed = false;
      for (const pending of MizarImageSourceCache.pending.values()) pending.reject(new MizarImageSourceCacheError('STORAGE_ERROR'));
      MizarImageSourceCache.pending.clear();
    };
    return port;
  }
  invoke(action: string, json: string): Promise<Object> {
    if (this.disposed || !this.active()) return Promise.reject(new MizarImageSourceCacheError('CANCELLED'));
    if (!MizarImageSourceCache.handles(action) || typeof json !== 'string' || json.length > 9000) return Promise.reject(new MizarImageSourceCacheError('INVALID_ARGUMENT'));
    if (MizarImageSourceCache.callbacks >= 64) return Promise.reject(new MizarImageSourceCacheError('RESOURCE_EXHAUSTED'));
    let options: ImageSourceOptions;
    try { options = JSON.parse(json) as ImageSourceOptions; if (!options || Object.keys(options).length !== 3 || typeof options.url !== 'string' || typeof options.maxCount !== 'number' || typeof options.maxAge !== 'number') throw new Error('Invalid options'); }
    catch (_) { return Promise.reject(new MizarImageSourceCacheError('INVALID_ARGUMENT')); }
    const normalized: ImageSourceOptions = { url: options.url, maxCount: options.maxCount, maxAge: options.maxAge }, payload = JSON.stringify(normalized);
    const key = this.filesDir + '/' + action + '/' + payload;
    if (action === 'removeImageSourceCache') {
      // remove 之后的新 resolve 不得复用即将被 worker 判定过期的下载。
      MizarImageSourceCache.flights.delete(this.filesDir + '/resolveImageSourceCache/' + payload);
    }
    let work = MizarImageSourceCache.flights.get(key);
    if (!work) {
      const download = action === 'resolveImageSourceCache';
      if (download && Array.from<ImageSourcePending>(MizarImageSourceCache.pending.values()).filter((item: ImageSourcePending): boolean => item.download).length >= 4) return Promise.reject(new MizarImageSourceCacheError('RESOURCE_EXHAUSTED'));
      const id = 'image-source-' + (++MizarImageSourceCache.sequence).toString();
      work = new Promise<Object>((resolve: (value: Object) => void, reject: (error: MizarImageSourceCacheError) => void): void => {
        try {
          const port = MizarImageSourceCache.connection(); MizarImageSourceCache.pending.set(id, new ImageSourcePending(resolve, reject, download));
          const command: ImageSourceCommand = { id: id, filesDir: this.filesDir, action: action, json: payload }; port.postMessage(command);
        } catch (_) { MizarImageSourceCache.pending.delete(id); reject(new MizarImageSourceCacheError('RESOURCE_EXHAUSTED')); }
      });
      MizarImageSourceCache.flights.set(key, work);
      const owned = work;
      void work.finally((): void => { if (MizarImageSourceCache.flights.get(key) === owned) MizarImageSourceCache.flights.delete(key); }).catch((_error: Error): void => {});
    }
    MizarImageSourceCache.callbacks++;
    return work.then((data: Object): Object => {
      if (this.disposed || !this.active()) throw new MizarImageSourceCacheError('CANCELLED'); return data;
    }).finally((): void => { MizarImageSourceCache.callbacks--; });
  }
}
