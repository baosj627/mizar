import { MizarError } from '../../core/src/errors.ts';
import { createCancellationController } from '../../core/src/cancellation.ts';
import { downloadOptions, MAX_TRANSFER_BYTES, MAX_UPLOAD_RESPONSE_BYTES, transferProgress, uploadOptions } from '../../core/src/transfer.ts';
import type { DownloadFileOptions, DownloadFileResult, ManagedFile, TransferProgress, UploadFileOptions, UploadFileResult } from '../../core/src/types.ts';
import type { TaroRuntime } from './taro.ts';
import type Taro from '@tarojs/taro';
import {uploadTaroMultipart} from './taro-multipart.ts';

interface Resources {
  supported: boolean;
  acquire(id: string): { file: ManagedFile; release(): void };
  register(path: string, size: number, check: () => void): Promise<ManagedFile>;
  release(ids: string[]): Promise<void>;
}
const headersOf = (value?: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(value ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
function utf8Length(value: string) { let size = 0; for (const char of value) { const point = char.codePointAt(0)!; size += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4; } return size; }
export function createTaroTransfers(taro: TaroRuntime, resources: Resources) {
  let disposed = false; const cancels = new Set<() => void>(); const inFlight = new Set<object>();
  const filesystem = taro.getFileSystemManager?.();
  const supported = { downloadFile: !!taro.downloadFile && !!filesystem?.stat && resources.supported,
    uploadFile: !!taro.uploadFile && resources.supported, releaseFiles: resources.supported };
  const sizeOf = (path: string) => new Promise<number>((resolve, reject) => filesystem!.stat({ path, recursive: false, success: result => {
    const size: unknown = result.stats.size;
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) reject(new MizarError('MEDIA_ERROR', 'Invalid downloaded file size')); else resolve(size);
  }, fail: reject }));
  async function run(input: DownloadFileOptions | UploadFileOptions, download: boolean): Promise<DownloadFileResult | UploadFileResult> {
    if (disposed) throw new MizarError('CANCELLED', 'Transfer runtime was disposed');
    const options = download ? downloadOptions(input) : uploadOptions(input as UploadFileOptions);
    if (!supported[download ? 'downloadFile' : 'uploadFile']) throw new MizarError('UNSUPPORTED', 'Taro transfer lifecycle APIs are unavailable');
    if (inFlight.size >= 4) throw new MizarError('RESOURCE_EXHAUSTED', 'At most four transfers may run concurrently');
    const slot = {}; inFlight.add(slot);
    if(!download&&(options as UploadFileOptions).additionalFiles?.length){
      const controller=createCancellationController();const cancel=()=>controller.abort();cancels.add(cancel);options.signal?.addEventListener('abort',cancel,{once:true});if(options.signal?.aborted)cancel();
      try{return await uploadTaroMultipart(taro,resources,{...options as UploadFileOptions,signal:controller.signal});}
      finally{cancels.delete(cancel);options.signal?.removeEventListener('abort',cancel);inFlight.delete(slot);}
    }
    return new Promise((resolve, reject) => {
      let settled = false; let completing = false; let copying = false;
      let task: Taro.DownloadTask.DownloadTaskPromise | Taro.UploadTask.UploadTaskPromise | undefined;
      let removeProgress: (() => void) | undefined; let removeHeaders: (() => void) | undefined;
      let releaseLease: (() => void) | undefined; let finalHeaders: Record<string, string> = {};
      const terminal = () => { if (copying) return; inFlight.delete(slot); releaseLease?.(); releaseLease = undefined; };
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); removeProgress?.(); removeHeaders?.(); };
      const fail = (error: unknown, ended = false) => {
        if (ended) terminal(); if (settled) return; settled = true; cleanup();
        const message = String((error as { errMsg?: string; message?: string })?.errMsg ?? (error as Error)?.message ?? 'Transfer failed');
        reject(error instanceof MizarError ? error : new MizarError(/timeout/i.test(message) ? 'TIMEOUT' : /abort|cancel/i.test(message) ? 'CANCELLED' : 'NETWORK_ERROR', message));
        if (!ended) { try { task?.abort(); } catch { terminal(); } }
      };
      const cancel = () => fail(new MizarError('CANCELLED', 'Transfer was cancelled'));
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Transfer timed out')), options.timeout);
      cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) { cancel(); terminal(); return; }
      const progress = (event: TransferProgress) => { if (settled) return; try { Promise.resolve(options.onProgress?.(event)).catch(() => {}); } catch { /* Isolate callbacks. */ } };
      const received = (packet: { header: Record<string, unknown> }) => {
        if (settled) return; finalHeaders = headersOf(packet.header);
        const max = download ? (options as ReturnType<typeof downloadOptions>).maxBytes : MAX_UPLOAD_RESPONSE_BYTES;
        if (max > 0 && Number(finalHeaders['content-length']) > max) fail(new MizarError('RESOURCE_EXHAUSTED', 'Transfer response exceeds its limit'));
      };
      const successDownload = (response: Taro.downloadFile.FileSuccessCallbackResult) => {
        if (completing) return; completing = true;
        const path = response.tempFilePath;
        if (settled) { terminal(); return; } // Unadopted platform tmp remains managed by WeChat.
        if (typeof path !== 'string' || !path) { fail(new MizarError('MEDIA_ERROR', 'Taro did not return a temporary file'), true); return; }
        copying = true;
        void sizeOf(path).then(async size => {
          if (settled) return;
          if ((options as ReturnType<typeof downloadOptions>).maxBytes > 0 && size > (options as ReturnType<typeof downloadOptions>).maxBytes) { fail(new MizarError('RESOURCE_EXHAUSTED', 'Download exceeds maxBytes'), true); return; }
          try {
            const file = await resources.register(path, size, () => { if (settled) throw new MizarError('CANCELLED', 'Download ownership copy was cancelled'); });
            if (settled) { await resources.release([file.id]); return; }
            settled = true; cleanup();
            resolve({ file, statusCode: response.statusCode, headers: { ...finalHeaders, ...headersOf(response.header) } });
          } catch (error) { fail(error, true); }
        }, error => { fail(error, true); }).finally(() => { copying = false; terminal(); });
      };
      const successUpload = (response: Taro.uploadFile.SuccessCallbackResult) => {
        terminal(); if (settled) return;
        // The platform only exposes the final upload response body (no body-stream callback).
        if (typeof response.data !== 'string' || response.data.length > MAX_UPLOAD_RESPONSE_BYTES || utf8Length(response.data) > MAX_UPLOAD_RESPONSE_BYTES) { fail(new MizarError('RESOURCE_EXHAUSTED', 'Upload response exceeds 4MiB'), true); return; }
        settled = true; cleanup(); resolve({ data: response.data, statusCode: response.statusCode, headers: { ...finalHeaders, ...headersOf(response.header) } });
      };
      try {
        if (download) {
          const downloadTask = taro.downloadFile!({ url: options.url, header: options.headers, timeout: options.timeout, success: successDownload, fail: error => fail(error, true) }); task = downloadTask;
          const changed: Taro.DownloadTask.OnProgressUpdateCallback = packet => {
            if (settled) return;
            const limit = (options as ReturnType<typeof downloadOptions>).maxBytes;
            if (limit > 0 && (packet.totalBytesWritten > limit || packet.totalBytesExpectedToWrite > limit)) { fail(new MizarError('RESOURCE_EXHAUSTED', 'Download exceeds maxBytes')); return; }
            const event = transferProgress({ loaded: packet.totalBytesWritten, total: packet.totalBytesExpectedToWrite }); if (event) progress(event);
          };
          if (typeof downloadTask.abort !== 'function' || typeof downloadTask.onProgressUpdate !== 'function' || typeof downloadTask.offProgressUpdate !== 'function') throw new MizarError('UNSUPPORTED', 'Taro download task lacks progress/cancel lifecycle');
          removeProgress = () => downloadTask.offProgressUpdate(changed); removeHeaders = () => downloadTask.offHeadersReceived?.(received);
          if (!settled) { downloadTask.onProgressUpdate(changed); downloadTask.onHeadersReceived?.(received); }
          if (typeof downloadTask.then === 'function') Promise.resolve(downloadTask).then(successDownload, error => fail(error, true));
        } else {
          const upload = options as ReturnType<typeof uploadOptions>; const lease = resources.acquire(upload.fileId); releaseLease = lease.release;
          if (upload.maxVideoBytes !== undefined && !('type' in lease.file && lease.file.type === 'video')) throw new MizarError('INVALID_ARGUMENT', '单视频预算需要受管视频');
          if (lease.file.size > (upload.maxVideoBytes ?? MAX_TRANSFER_BYTES)) throw new MizarError('RESOURCE_EXHAUSTED', 'Upload exceeds its byte budget');
          const uploadTask = taro.uploadFile!({ url: upload.url, filePath: lease.file.path, name: upload.name, formData: upload.formData, header: upload.headers, timeout: upload.timeout, success: successUpload, fail: error => fail(error, true), complete: terminal }); task = uploadTask;
          const changed: Taro.UploadTask.OnProgressUpdateCallback = packet => { const event = transferProgress({ loaded: packet.totalBytesSent, total: packet.totalBytesExpectedToSend }); if (event) progress(event); };
          if (typeof uploadTask.abort !== 'function' || typeof uploadTask.onProgressUpdate !== 'function' || typeof uploadTask.offProgressUpdate !== 'function') throw new MizarError('UNSUPPORTED', 'Taro upload task lacks progress/cancel lifecycle');
          removeProgress = () => uploadTask.offProgressUpdate(changed); removeHeaders = () => uploadTask.offHeadersReceived?.(received);
          if (!settled) { uploadTask.onProgressUpdate(changed); uploadTask.onHeadersReceived?.(received); }
          if (typeof uploadTask.then === 'function') Promise.resolve(uploadTask).then(successUpload, error => fail(error, true));
        }
        // Handles synchronous callback cancellation before the task handle is returned.
        if (settled && !completing) task?.abort();
      } catch (error) { fail(error, !task); }
    });
  }
  return {
    supported,
    downloadFile: (input: DownloadFileOptions) => run(input, true) as Promise<DownloadFileResult>,
    uploadFile: (input: UploadFileOptions) => run(input, false) as Promise<UploadFileResult>,
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); },
  };
}
