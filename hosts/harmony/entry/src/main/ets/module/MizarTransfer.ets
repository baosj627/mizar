import { rcp } from '@kit.RemoteCommunicationKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util, url } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import BuildProfile from 'BuildProfile';

export interface TransferArgs {
  taskId: string; url?: string; headers?: Record<string, string>; timeout?: number; maxBytes?: number;
  allowInsecureLocalhost?: boolean; fileId?: string; name?: string; formData?: Record<string, string>;
  additionalFiles?: MultipartFile[]; maxVideoBytes?: number;
}
interface MultipartFile {fileId:string;name:string}
// 只识别宿主编码器以对应资源 ID 写出的图片，不按调用方传入的文件名猜类型。
function ownedUploadPartType(fileName: string, sourceId: string): string {
  if (fileName === 'mizar-image-' + sourceId + '.jpg') return 'image/jpeg';
  if (fileName === 'mizar-image-' + sourceId + '.png') return 'image/png';
  return 'application/octet-stream';
}
export interface TransferProgress { taskId: string; loaded: number; total: number | null; progress: number | null }
export interface TransferFile { id: string; path: string; size: number; name: string; mimeType: string }
interface DownloadResult { statusCode: number; headers: Record<string, string>; file: TransferFile }
interface UploadResult { statusCode: number; headers: Record<string, string>; data: string }
export interface TransferFiles {
  acquireTransferFile(id: string): string | undefined;
  releaseTransferFile(id: string): void;
  reserveDownload(id: string, maximum: number, streaming?: boolean): boolean;
  registerDownload(id: string, path: string): boolean;
  cancelDownloadReservation(id: string): void;
  discardCaptureFile(id: string, path: string): void;
}
/** A shared physical I/O quota; cancelled requests retain their slot until the
 * actual RCP fetch settles. Paused resumable records hold only media budget. */
export class MizarTransferBudget {
  private active: Set<Object> = new Set();
  acquire(owner: Object): boolean { if (this.active.has(owner) || this.active.size >= 4) return false; this.active.add(owner); return true; }
  release(owner: Object): void { this.active.delete(owner); }
}
export class MizarTransferError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
class TransferTask {
  id: string; request: rcp.Request; download: boolean; maximum: number;
  terminal: boolean = false; timer: number = -1; loaded: number = 0;
  registered: boolean = false;
  // RCP 等待接收 Promise；额外保留有界尾链，防止回调重入造成并行写和积压。
  ioTail: Promise<void> = Promise.resolve(); queuedBytes: number = 0; closeFailed: boolean = false;
  progressTimer: number = -1; pendingProgress: TransferProgress | undefined = undefined;
  lastProgressLoaded: number = -1; lastProgressTotal: number | null = null;
  resourceId: string = ''; sourceIds: string[] = []; temporary: string = ''; destination: string = '';
  file: fileIo.File | undefined = undefined; chunks: ArrayBuffer[] = [];
  resolve: (result: Object | null) => void; reject: (error: MizarTransferError) => void;
  constructor(id: string, request: rcp.Request, download: boolean, maximum: number,
    resolve: (result: Object | null) => void, reject: (error: MizarTransferError) => void) {
    this.id = id; this.request = request; this.download = download; this.maximum = maximum; this.resolve = resolve; this.reject = reject;
  }
}

/** No task-agent/background ownership: every received chunk is checked before writing. */
export class MizarTransfer {
  private files: TransferFiles; private cacheDir: string; private emit: (event: TransferProgress) => void;
  private tasks: Map<string, TransferTask> = new Map(); private session: rcp.Session | undefined = undefined;
  private disposed: boolean = false;
  private budget: MizarTransferBudget;
  constructor(files: TransferFiles, cacheDir: string, emit: (event: TransferProgress) => void, budget: MizarTransferBudget = new MizarTransferBudget()) { this.files = files; this.cacheDir = cacheDir; this.emit = emit; this.budget = budget; }
  static handles(action: string): boolean { return action === 'downloadFile' || action === 'uploadFile' || action === 'cancelTransfer'; }
  private active(task: TransferTask): boolean { return !this.disposed && !task.terminal && this.tasks.get(task.id) === task; }
  private validateString(value: string | undefined, label: string, maximum: number): string {
    if (typeof value !== 'string' || !value.length || value.length > maximum) throw new MizarTransferError('INVALID_ARGUMENT', `Invalid ${label}.`);
    return value;
  }
  private validateInteger(value: number, maximum: number): number {
    if (!Number.isInteger(value) || value < 1 || value > maximum) throw new MizarTransferError('INVALID_ARGUMENT', 'Invalid transfer timeout or byte limit.');
    return value;
  }
  invoke(action: string, args: TransferArgs): Promise<Object | null> {
    try {
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new MizarTransferError('INVALID_ARGUMENT', 'Transfer requires an object.');
      const id = this.validateString(args.taskId, 'taskId', 256);
      if (action === 'cancelTransfer') { const task = this.tasks.get(id); if (task) this.cancel(task, 'CANCELLED', 'Transfer cancelled.'); return Promise.resolve(null); }
      if (this.disposed) throw new MizarTransferError('CANCELLED', 'Runtime disposed.');
      if (this.tasks.has(id)) throw new MizarTransferError('INVALID_ARGUMENT', 'Transfer id is already active.');
      if (this.tasks.size >= 4) throw new MizarTransferError('RESOURCE_EXHAUSTED', 'At most four transfers may run concurrently.');
      const download = action === 'downloadFile';
      const videoLimit = args.maxVideoBytes;
      if (videoLimit !== undefined && (download || !Number.isSafeInteger(videoLimit) || videoLimit < 1 || videoLimit > 100 * 1024 * 1024 ||
        (args.additionalFiles !== undefined && (!Array.isArray(args.additionalFiles) || args.additionalFiles.length !== 0))))
        throw new MizarTransferError('INVALID_ARGUMENT', 'Invalid single-video upload limit.');
      let parsed: url.URL;
      try { parsed = new url.URL(this.validateString(args.url, 'url', 8192)); }
      catch (_) { throw new MizarTransferError('INVALID_ARGUMENT', 'Invalid transfer URL.'); }
      const local = BuildProfile.DEBUG && args.allowInsecureLocalhost === true && parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname);
      if ((parsed.protocol !== 'https:' && !local) || parsed.username.length || parsed.password.length || parsed.hash.length) throw new MizarTransferError('INVALID_ARGUMENT', 'Transfer requires HTTPS (or explicitly allowed debug localhost).');
      const timeout = this.validateInteger(args.timeout ?? 60000, 600000);
      // 普通下载默认不设体积上限；上传的独立请求/响应限制保持不变。
      const maximum = download ? (args.maxBytes === undefined ? 0 : args.maxBytes) : this.validateInteger(args.maxBytes ?? 52428800, 52428800);
      if (download && (!Number.isSafeInteger(maximum) || maximum < 0)) throw new MizarTransferError('INVALID_ARGUMENT', 'maxBytes must be zero or a positive safe integer.');
      const headers: Record<string, string> = {};
      if (args.headers !== undefined && (!args.headers || typeof args.headers !== 'object' || Array.isArray(args.headers))) throw new MizarTransferError('INVALID_ARGUMENT', 'Invalid headers.');
      const inputHeaders: Record<string, string> = args.headers ?? {};
      for (const key of Object.keys(inputHeaders)) {
        const value = inputHeaders[key]; const lower = key.toLowerCase();
        if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || typeof value !== 'string' || /[\r\n\0]/.test(value) ||
          ['host', 'content-length', 'cookie', 'referer', 'origin', 'connection', 'transfer-encoding'].includes(lower) || (!download && lower === 'content-type')) throw new MizarTransferError('INVALID_ARGUMENT', 'Invalid or transport-owned header.');
        headers[lower] = value;
      }
      if (!this.session) this.session = rcp.createSession();
      const request = new rcp.Request(parsed.href, download ? 'GET' : 'POST', headers);
      return new Promise<Object | null>((resolve: (result: Object | null) => void, reject: (error: MizarTransferError) => void): void => {
        const task = new TransferTask(id, request, download, download ? maximum : 4194304, resolve, reject);
        try {
          if (!this.budget.acquire(task)) throw new MizarTransferError('RESOURCE_EXHAUSTED', 'At most four owned transfers may hold actual I/O.');
          if (download) {
            task.resourceId = util.generateRandomUUID(false);
            if (!this.files.reserveDownload(task.resourceId, 0, true)) throw new MizarTransferError('RESOURCE_EXHAUSTED', 'Owned download resource slots are exhausted.');
            task.temporary = `${this.cacheDir}/mizar-transfer-${task.resourceId}.part`;
            task.destination = `${this.cacheDir}/mizar-transfer-${task.resourceId}.bin`;
            task.ioTail = fileIo.open(task.temporary, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW).then((file: fileIo.File): void => { task.file = file; });
          } else {
            const sourceId = this.validateString(args.fileId, 'fileId', 256); const name = args.name ?? 'file';
            if(args.additionalFiles!==undefined&&(!Array.isArray(args.additionalFiles)||args.additionalFiles.length>8))throw new MizarTransferError('INVALID_ARGUMENT','At most nine multipart files are supported.');
            const parts:MultipartFile[]=[{fileId:sourceId,name:name},...(args.additionalFiles??[])];const sources:string[]=[];let bytes=0;
            for(const part of parts){if(!part||typeof part.name!=='string'||!/^[a-zA-Z0-9_.-]{1,100}$/.test(part.name))throw new MizarTransferError('INVALID_ARGUMENT','Invalid multipart name.');const id=this.validateString(part.fileId,'fileId',256);const source=this.files.acquireTransferFile(id);if(!source)throw new MizarTransferError('INVALID_ARGUMENT','Upload file is not owned or was released.');task.sourceIds.push(id);sources.push(source);}
            task.ioTail = (async (): Promise<void> => {
              for (const source of sources) {
                // 只有选片/录制宿主管理的本地视频可使用单视频限额，表单字段和调用方文件名不参与判断。
                if (videoLimit !== undefined && !/^mizar-(media|camera)-[a-zA-Z0-9-]+\.(mp4|mov|m4v|webm|3gp|mkv|avi|rmvb|wmv|asf)$/i.test(source.substring(source.lastIndexOf('/') + 1)))
                  throw new MizarTransferError('INVALID_ARGUMENT', 'A managed video is required.');
                bytes += (await fileIo.stat(source)).size;
                if (bytes > (videoLimit ?? 52428800)) throw new MizarTransferError('RESOURCE_EXHAUSTED', 'Upload exceeds the configured size limit.');
              }
            })();
            const fields: rcp.MultipartFormFields = {}; let size = 0;
            if (args.formData !== undefined && (!args.formData || typeof args.formData !== 'object' || Array.isArray(args.formData))) throw new MizarTransferError('INVALID_ARGUMENT', 'Invalid multipart fields.');
            const inputFields: Record<string, string> = args.formData ?? {};
            for (const key of Object.keys(inputFields)) {
              const value = inputFields[key];
              if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(key) || parts.some((part:MultipartFile):boolean=>part.name===key) || typeof value !== 'string') throw new MizarTransferError('INVALID_ARGUMENT', 'Invalid multipart field.');
              size += new util.TextEncoder().encodeInto(key + value).length;
              if (size > 65536) throw new MizarTransferError('INVALID_ARGUMENT', 'Multipart fields exceed 64 KiB.');
              fields[key] = value;
            }
            for (let index = 0; index < parts.length; index++) {
              const source = sources[index], fileName = source.substring(source.lastIndexOf('/') + 1);
              const part: rcp.FormFieldFileValue = { contentOrPath: source, contentType: ownedUploadPartType(fileName, parts[index].fileId), remoteFileName: fileName };
              const field = parts[index].name, previous = fields[field];
              if (previous === undefined) fields[field] = part;
              else if (Array.isArray(previous)) fields[field] = [...previous, part];
              else fields[field] = [previous, part];
            }
            request.content = new rcp.MultipartForm(fields);
          }
          request.configuration = {
            transfer: { autoRedirect: false, timeout: { connectMs: timeout, transferMs: timeout } },
            processing: { validateResponse: (_response: rcp.Response): boolean => true },
            tracing: { httpEventsHandler: {
              onDataReceive: (chunk: ArrayBuffer): Promise<void> => this.receive(task, chunk),
              onUploadProgress: (total: number, loaded: number): void => { if (!download) this.progress(task, loaded, total); },
              onDownloadProgress: (total: number, loaded: number): void => { if (download) this.progress(task, loaded, total); }
            } }
          };
          this.tasks.set(id, task);
          task.timer = setTimeout((): void => { this.cancel(task, 'TIMEOUT', 'Transfer timed out.'); }, timeout);
          task.ioTail.then(async (): Promise<void> => {
            if (!this.active(task)) return;
            const response = await this.session!.fetch(request);
            await task.ioTail;
            if (!this.active(task)) return;
            await this.closeFile(task);
            if (!this.active(task)) return;
            const responseHeaders: Record<string, string> = {};
            for (const key of Object.keys(response.headers)) {
              const value = response.headers[key];
              if (value !== undefined && key.toLowerCase() !== 'set-cookie') responseHeaders[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
            }
            if (download) {
              await fileIo.rename(task.temporary, task.destination);
              if (!this.active(task)) return;
              if (!this.files.registerDownload(task.resourceId, task.destination)) throw new MizarTransferError('MEDIA_ERROR', 'Downloaded file could not be committed.');
              task.registered = true;
              const result: DownloadResult = { statusCode: response.statusCode, headers: responseHeaders, file: { id: task.resourceId, path: fileUri.getUriFromPath(task.destination), size: task.loaded, name: task.destination.substring(task.destination.lastIndexOf('/') + 1), mimeType: responseHeaders['content-type'] ?? 'application/octet-stream' } };
              this.progress(task, task.loaded, task.loaded, true); this.complete(task, result);
            } else {
              const body = new Uint8Array(task.loaded); let offset = 0;
              for (const chunk of task.chunks) { body.set(new Uint8Array(chunk), offset); offset += chunk.byteLength; }
              const result: UploadResult = { statusCode: response.statusCode, headers: responseHeaders, data: new util.TextDecoder('utf-8').decodeToString(body) };
              this.complete(task, result);
            }
          }).catch((error: Error): void => {
            if (!task.terminal) {
              task.terminal = true;
              const code = error instanceof MizarTransferError ? error.code : (error as BusinessError).code === 1007900028 ? 'TIMEOUT' : 'NETWORK_ERROR';
              task.reject(new MizarTransferError(code, error instanceof MizarTransferError ? error.message : 'Transfer failed.'));
            }
          }).finally((): void => { void this.cleanup(task); });
        } catch (error) {
          task.terminal = true; void this.cleanup(task);
          task.reject(error instanceof MizarTransferError ? error : new MizarTransferError('NETWORK_ERROR', 'Unable to start transfer.'));
        }
      });
    } catch (error) { return Promise.reject(error instanceof MizarTransferError ? error : new MizarTransferError('INVALID_ARGUMENT', 'Invalid transfer arguments.')); }
  }
  private receive(task: TransferTask, chunk: ArrayBuffer): Promise<void> {
    if (!this.active(task)) return Promise.resolve();
    if (chunk.byteLength > Number.MAX_SAFE_INTEGER - task.loaded || (task.maximum > 0 && chunk.byteLength > task.maximum - task.loaded) || chunk.byteLength > 4194304 - task.queuedBytes) {
      this.cancel(task, 'RESOURCE_EXHAUSTED', 'Transfer response or pending I/O exceeds its byte limit.'); return Promise.resolve();
    }
    task.loaded += chunk.byteLength; task.queuedBytes += chunk.byteLength;
    const work = task.ioTail.then(async (): Promise<void> => {
      if (!this.active(task)) return;
      if (task.download) {
        if (!task.file) throw new Error('Closed destination');
        let offset = 0;
        while (offset < chunk.byteLength && this.active(task)) {
          // 每次最多复制/写入 32 KiB，短写重试依然保持文件指针顺序。
          const end = Math.min(chunk.byteLength, offset + 32768);
          const written = await fileIo.write(task.file.fd, chunk.slice(offset, end));
          if (!Number.isInteger(written) || written <= 0 || written > end - offset) throw new Error('Short write');
          offset += written;
        }
      } else task.chunks.push(chunk.slice(0));
    }).catch((): void => { this.cancel(task, 'MEDIA_ERROR', 'Unable to write transfer cache.'); }).finally((): void => { task.queuedBytes -= chunk.byteLength; });
    task.ioTail = work; return work;
  }
  private progress(task: TransferTask, loaded: number, expected: number, pendingOnly: boolean = false): void {
    if (!this.active(task) || !Number.isSafeInteger(loaded) || loaded < 0) return;
    const total = Number.isSafeInteger(expected) && expected > 0 && expected >= loaded ? expected : null;
    const event: TransferProgress = { taskId: task.id, loaded: loaded, total: total, progress: total === null ? null : Math.min(100, loaded / total * 100) };
    if (loaded < task.lastProgressLoaded || loaded === task.lastProgressLoaded && total === task.lastProgressTotal) return;
    task.pendingProgress = event;
    if (!pendingOnly && task.progressTimer === -1) this.flushProgress(task, true);
  }
  private flushProgress(task: TransferTask, schedule: boolean = false): void {
    if (task.progressTimer !== -1) clearTimeout(task.progressTimer); task.progressTimer = -1;
    const event = task.pendingProgress; task.pendingProgress = undefined;
    if (!this.active(task) || !event) return;
    task.lastProgressLoaded = event.loaded; task.lastProgressTotal = event.total;
    try { this.emit(event); } catch (_) {}
    if (schedule && this.active(task)) task.progressTimer = setTimeout((): void => { task.progressTimer = -1; this.flushProgress(task, true); }, 100);
  }
  private stopProgress(task: TransferTask): void {
    if (task.progressTimer !== -1) clearTimeout(task.progressTimer); task.progressTimer = -1; task.pendingProgress = undefined;
  }
  private complete(task: TransferTask, result: Object): void {
    if (!this.active(task)) return;
    const event = task.pendingProgress; this.stopProgress(task);
    // 先固定成功终态，再发最后进度，避免事件回调重入取消已提交的文件。
    task.terminal = true;
    if (event) { try { this.emit(event); } catch (_) {} }
    task.resolve(result);
  }
  private cancel(task: TransferTask, code: string, message: string): void {
    if (task.terminal) return;
    task.terminal = true; if (task.timer !== -1) clearTimeout(task.timer);
    try { this.session?.cancel(task.request); } catch (_) {}
    this.stopProgress(task); task.reject(new MizarTransferError(code, message));
  }
  private async closeFile(task: TransferTask): Promise<void> {
    const file = task.file; if (!file || task.closeFailed) return;
    task.file = undefined;
    try { await fileIo.close(file); }
    catch (_) { task.file = file; task.closeFailed = true; throw new MizarTransferError('MEDIA_ERROR', 'Unable to finalize transfer cache.'); }
  }
  private async cleanup(task: TransferTask): Promise<void> {
    this.stopProgress(task);
    if (task.timer !== -1) clearTimeout(task.timer); task.timer = -1;
    // 取消只结束业务回调；实际打开/写入结束前，不关闭 fd、不删临时文件、不归还额度。
    try { await task.ioTail; } catch (_) {}
    try { await this.closeFile(task); } catch (_) {}
    if (task.closeFailed) return; // 关闭结果不确定时保留额度，禁止重复关闭可能已复用的 fd。
    this.budget.release(task);
    if (this.tasks.get(task.id) === task) this.tasks.delete(task.id);
    if (task.timer !== -1) clearTimeout(task.timer);
    task.chunks = [];
    // Network finalization is the cleanup boundary. Never drop a partial path
    // or refund reservation merely because unlink threw.
    if (task.resourceId.length) {
      if (!task.registered) {
        let path = task.temporary;
        try { if (task.destination.length && fileIo.accessSync(task.destination)) path = task.destination; }
        catch (_) { path = task.destination; } // Unknown stat keeps the destination ledger; never refund silently.
        if (path.length) this.files.discardCaptureFile(task.resourceId, path);
        else this.files.cancelDownloadReservation(task.resourceId);
      }
    }
    for(const sourceId of task.sourceIds)this.files.releaseTransferFile(sourceId);task.sourceIds=[];
  }
  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    for (const task of this.tasks.values()) this.cancel(task, 'CANCELLED', 'Runtime disposed.');
    try { this.session?.close(); } catch (_) {} this.session = undefined;
  }
}
