import { MizarError } from '../../core/src/errors.ts';
import { downloadOptions, releaseFileOptions, transferProgress, transferResult, uploadOptions } from '../../core/src/transfer.ts';
import type { DownloadFileOptions, DownloadFileResult, ReleaseFilesOptions, UploadFileOptions, UploadFileResult } from '../../core/src/types.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';

export function createLynxTransfers(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>) {
  let disposed = false; let sequence = 0;
  const owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const cancels = new Set<() => void>();
  const released = new Set<string>();
  const detached = (action: string, payload: object) => { try { bridge?.invoke?.(action, JSON.stringify(payload), () => undefined); } catch { /* Native destroy is the final cleanup backstop. */ } };
  const late = (value: unknown) => { const id = (value as DownloadFileResult)?.file?.id; if (typeof id === 'string') detached('releaseFiles', { ids: [id] }); };
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Transfer adapter was disposed'); };
  async function run(input: DownloadFileOptions | UploadFileOptions, download: boolean) {
    active(); const options = download ? downloadOptions(input) : uploadOptions(input as UploadFileOptions);
    await ready; active();
    const operation = download ? 'downloadFile' : 'uploadFile';
    const legacyForm = !download && 'multipartFormat' in options && options.multipartFormat === 'uni-app-android';
    if (legacyForm && !operations.has('uploadFileUniAppAndroidV1'))
      throw new MizarError('UNSUPPORTED', '当前基座不支持经典 Android 上传格式，请更新基座');
    if (!operations.has(operation) || !operations.has('releaseFiles') || !events?.addListener || !events.removeListener) throw new MizarError('UNSUPPORTED', 'Transfer lifecycle and progress are not declared by this host');
    if (!download) {const upload=options as UploadFileOptions;for(const part of [{fileId:upload.fileId},...(upload.additionalFiles??[])]) if(!ownedFiles.has(part.fileId)||released.has(part.fileId))throw new MizarError('INVALID_ARGUMENT', 'Upload fileId is not owned by this adapter or was released');}
    return new Promise<DownloadFileResult | UploadFileResult>((resolve, reject) => {
      const taskId = `transfer-${owner}-${++sequence}`; let settled = false;
      const cancelNative = () => detached('cancelTransfer', { taskId });
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); events.removeListener('MizarTransferProgress', receive); };
      const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); cancelNative(); reject(error); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Transfer was cancelled'));
      const receive = (value?: unknown) => {
        const packet = (Array.isArray(value) ? value[0] : value) as { taskId?: string } | undefined;
        if (settled || packet?.taskId !== taskId) return;
        const event = transferProgress(packet); if (event) { try { Promise.resolve(options.onProgress?.(event)).catch(() => {}); } catch { /* Isolate application callbacks. */ } }
      };
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Transfer timed out')), options.timeout);
      cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) { cancel(); return; }
      events.addListener('MizarTransferProgress', receive);
      const { signal: _signal, onProgress: _progress, ...payload } = options;
      // JSONObject 的键顺序不属于桥契约：兼容模式显式携带已校验的文本字段顺序。
      const formFieldOrder = legacyForm ? Object.keys((options as UploadFileOptions).formData ?? {}) : undefined;
      caller!.call<DownloadFileResult | UploadFileResult>('invoke', [operation, JSON.stringify({ ...payload, ...(formFieldOrder ? { formFieldOrder } : {}), taskId })], options.timeout + 1000, download ? late : cancelNative).then(value => {
        if (settled) { if (download) late(value); cancelNative(); return; }
        try {
          const result = transferResult(value, download);
          if (download) ownedFiles.add((result as DownloadFileResult).file.id);
          settled = true; cleanup(); resolve(result);
        } catch (error) { if (download) late(value); fail(error); }
      }, fail);
    });
  }
  return {
    downloadFile: (input: DownloadFileOptions) => run(input, true) as Promise<DownloadFileResult>,
    uploadFile: (input: UploadFileOptions) => run(input, false) as Promise<UploadFileResult>,
    async releaseFiles(input: ReleaseFilesOptions) {
      active(); const options = releaseFileOptions(input); await ready; active();
      if (!operations.has('releaseFiles')) throw new MizarError('UNSUPPORTED', 'releaseFiles is not declared by this host');
      const ids = options.ids.filter(id => ownedFiles.has(id));
      if (!ids.length) return;
      // Tombstone before dispatch: a concurrent upload cannot revive released resources.
      for (const id of ids) released.add(id);
      const receipt = await caller!.call('invoke', ['releaseFiles', JSON.stringify({ ids })]);
      active();
      if (receipt !== null) throw new MizarError('MEDIA_ERROR', 'Native managed-file release did not return a confirmed receipt');
      for (const id of ids) { ownedFiles.delete(id); released.delete(id); }
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); detached('releaseFiles', { ids: [...ownedFiles] }); caller?.dispose(); },
  };
}
