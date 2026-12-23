import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import type { DownloadFileOptions, DownloadFileResult, MizarAdapter, ReleaseFilesOptions, TransferOptions, TransferProgress, UploadFileOptions, UploadFileResult } from './types.ts';

export const MAX_TRANSFER_BYTES = 50 * 1024 * 1024;
export const MAX_UPLOAD_RESPONSE_BYTES = 4 * 1024 * 1024;
function invalid(message: string): never { throw new MizarError('INVALID_ARGUMENT', message); }
/** Deliberately conservative absolute URL parsing, independent of DOM URL/polyfills. */
export function validateTransferUrl(value: unknown, allowInsecureLocalhost = false): string {
  if (typeof value !== 'string' || value.length > 8192 || /[\s\\\u0000-\u001f\u007f]/.test(value)) invalid('Transfer URL must be an absolute HTTPS URL');
  const match = /^(https?):\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?([/?][^#]*)?$/i.exec(value);
  if (!match) invalid('Transfer URL must not contain credentials, fragments or encoded authority');
  const [, scheme, authority, port, suffix = ''] = match!; const host = authority!.toLowerCase();
  if (port && (Number(port) < 1 || Number(port) > 65535)) invalid('Invalid transfer URL port');
  if (host.startsWith('[')) {
    const pieces = host.slice(1, -1).split('::');
    const fields = pieces.flatMap(piece => piece ? piece.split(':') : []);
    if (pieces.length > 2 || fields.some(field => !/^[0-9a-f]{1,4}$/.test(field)) || (pieces.length === 1 ? fields.length !== 8 : fields.length >= 8)) invalid('Invalid IPv6 transfer host');
  } else if (host.length > 253 || host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) invalid('Invalid transfer hostname');
  const protocol = scheme!.toLowerCase();
  if (protocol !== 'https' && !(allowInsecureLocalhost && ['localhost', '127.0.0.1', '[::1]'].includes(host))) invalid('Transfer requires HTTPS; only explicitly enabled loopback development fixtures may use HTTP');
  return `${protocol}://${host}${port ? `:${port}` : ''}${suffix}`;
}
export function transferOptions(input: TransferOptions, upload = false) {
  if (!input || typeof input !== 'object') invalid('Transfer options must be an object');
  const url = validateTransferUrl(input.url, input.allowInsecureLocalhost === true);
  const timeout = input.timeout ?? 60000;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000) invalid('Transfer timeout must be 1..600000ms');
  if (input.signal !== undefined && (typeof input.signal?.addEventListener !== 'function' || typeof input.signal.removeEventListener !== 'function')) invalid('Transfer signal must be an AbortSignal');
  if (input.onProgress !== undefined && typeof input.onProgress !== 'function') invalid('onProgress must be a function');
  const headers: Record<string, string> = {};
  if (input.headers !== undefined && (!input.headers || typeof input.headers !== 'object' || Array.isArray(input.headers))) invalid('Transfer headers must be an object');
  let headerBytes = 0; const entries = Object.entries(input.headers ?? {});
  if (entries.length > 64) invalid('At most 64 transfer headers are supported');
  for (const [key, value] of entries) {
    const lower = key.toLowerCase();
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || typeof value !== 'string' || /[\r\n\0]/.test(value)
      || ['host', 'content-length', 'cookie', 'referer', 'origin', 'connection', 'transfer-encoding'].includes(lower)
      || (upload && lower === 'content-type')) invalid('Invalid or transport-owned transfer header');
    headerBytes += (key.length + value.length) * 3; if (headerBytes > 16384) invalid('Transfer headers exceed 16KiB');
    headers[lower] = value;
  }
  return { url, headers, timeout, signal: input.signal, onProgress: input.onProgress, allowInsecureLocalhost: input.allowInsecureLocalhost === true };
}
export function downloadOptions(input: DownloadFileOptions) {
  const options = transferOptions(input); const maxBytes = downloadSizeLimit(input.maxBytes);
  return { ...options, maxBytes };
}
/** 字节上限由调用者决定；省略或 0 不设大小上限，仍保留超时、取消和所有权校验。 */
export function downloadSizeLimit(value: unknown = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) invalid('maxBytes must be a nonnegative safe integer; 0 means no size limit');
  return value as number;
}
export function uploadOptions(input: UploadFileOptions) {
  const options = transferOptions(input, true); const name = input.name ?? 'file';
  if (typeof input.fileId !== 'string' || !input.fileId || input.fileId.length > 256) invalid('Upload requires an owned fileId');
  if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(name)) invalid('Invalid multipart field name');
  if (input.additionalFiles !== undefined && (!Array.isArray(input.additionalFiles) || input.additionalFiles.length > 8)) invalid('At most nine multipart files are supported');
  const { multipartFormat, multipartFileName, maxVideoBytes } = input;
  if (maxVideoBytes !== undefined && (!Number.isSafeInteger(maxVideoBytes) || maxVideoBytes < 1 || maxVideoBytes > 100 * 1024 * 1024 || input.additionalFiles?.length || multipartFileName)) invalid('视频上传只接受单个受管视频，最大 100 MiB');
  if (multipartFormat !== undefined && multipartFormat !== 'uni-app-android') invalid('不支持的 multipart 编码格式');
  if (multipartFormat && Object.prototype.hasOwnProperty.call(options.headers, 'charset')) invalid('兼容上传的 Charset 由宿主管理');
  if (multipartFileName !== undefined && (!multipartFormat || input.additionalFiles?.length ||
    typeof multipartFileName !== 'string' || !/^[A-Za-z0-9_-]{1,64}\.jpe?g$/i.test(multipartFileName))) invalid('兼容上传只允许单张 JPEG 使用安全的文件名');
  const additionalFiles = (input.additionalFiles ?? []).map(part => {
    if (!part || typeof part !== 'object' || typeof part.fileId !== 'string' || !part.fileId || part.fileId.length > 256 || typeof part.name !== 'string' || !/^[a-zA-Z0-9_.-]{1,100}$/.test(part.name)) invalid('Invalid additional multipart file');
    return {fileId:part.fileId,name:part.name};
  });
  const fileNames = new Set([name,...additionalFiles.map(part=>part.name)]);
  if (input.formData !== undefined && (!input.formData || typeof input.formData !== 'object' || Array.isArray(input.formData))) invalid('formData must be a string record');
  const formData: Record<string, string> = {}; let size = 0;
  for (const [key, value] of Object.entries(input.formData ?? {})) {
    if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(key) || fileNames.has(key) || typeof value !== 'string') invalid('Invalid multipart text field');
    // Conservative UTF-8 upper bound, valid even in runtimes without TextEncoder.
    size += (key.length + value.length) * 3;
    if (size > 65536) invalid('Multipart text fields exceed 64KiB');
    formData[key] = value;
  }
  return { ...options, ...(maxVideoBytes === undefined ? {} : {maxVideoBytes}), fileId: input.fileId, name, formData, ...(additionalFiles.length ? {additionalFiles} : {}),
    ...(multipartFormat ? { multipartFormat } : {}), ...(multipartFileName ? { multipartFileName } : {}) };
}
export function releaseFileOptions(input: ReleaseFilesOptions) {
  if (!input || !Array.isArray(input.ids) || input.ids.length > 1000 || input.ids.some(id => typeof id !== 'string' || !id || id.length > 256)) invalid('Release requires up to 1000 owned file ids');
  return { ids: [...new Set(input.ids)] };
}
export function transferProgress(value: unknown): TransferProgress | undefined {
  const input = value as TransferProgress;
  if (!input || !Number.isSafeInteger(input.loaded) || input.loaded < 0) return;
  const total = Number.isSafeInteger(input.total) && input.total! > 0 && input.total! >= input.loaded ? input.total : null;
  return { loaded: input.loaded, total, progress: total === null ? null : Math.min(100, input.loaded / total * 100) };
}
export function transferResult<T extends DownloadFileResult | UploadFileResult>(value: T, download: boolean): T {
  if (!value || !Number.isInteger(value.statusCode) || value.statusCode < 100 || value.statusCode > 599
    || !value.headers || typeof value.headers !== 'object' || Array.isArray(value.headers) || Object.values(value.headers).some(v => typeof v !== 'string')) throw new MizarError('NETWORK_ERROR', 'Invalid transfer response');
  if (download) {
    const file = (value as DownloadFileResult).file;
    if (!file || typeof file.id !== 'string' || !file.id || typeof file.path !== 'string' || !file.path || !Number.isSafeInteger(file.size) || file.size < 0) throw new MizarError('MEDIA_ERROR', 'Invalid downloaded file');
    return { ...value, headers: { ...value.headers }, file: { ...file } };
  }
  if (typeof (value as UploadFileResult).data !== 'string') throw new MizarError('NETWORK_ERROR', 'Invalid upload response');
  return { ...value, headers: { ...value.headers } };
}
function safely(callback: () => unknown) { try { Promise.resolve(callback()).catch(() => {}); } catch { /* Consumer callbacks cannot change task state. */ } }
export function createTransferAPI(adapter: MizarAdapter | undefined, explicitDevelopment: boolean) {
  let disposed = false; const cancels = new Set<() => void>();
  const releaseLate = (result: unknown) => { const id = (result as DownloadFileResult)?.file?.id; if (typeof id === 'string') safely(() => adapter?.releaseFiles?.({ ids: [id] })); };
  async function run(input: DownloadFileOptions | UploadFileOptions, download: boolean): Promise<DownloadFileResult | UploadFileResult> {
    if (disposed) throw new MizarError('CANCELLED', 'Transfer owner was disposed');
    if (input?.allowInsecureLocalhost && !explicitDevelopment) invalid('Local HTTP requires explicitly configured development environment');
    const options = download ? downloadOptions(input) : uploadOptions(input as UploadFileOptions);
    if ('multipartFormat' in options && options.multipartFormat && adapter?.target !== 'lynx')
      throw new MizarError('UNSUPPORTED', '此 multipart 编码仅支持新版 Android 基座');
    const operation = download ? 'downloadFile' : 'uploadFile';
    const work = adapter?.[operation];
    if (!work) throw new MizarError('UNSUPPORTED', `${operation} is unavailable`);
    return new Promise((resolve, reject) => {
      let settled = false; let lastLoaded = -1;
      const controller = createCancellationController();
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
      const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); controller.abort(); reject(normalizeMizarError(error, 'NETWORK_ERROR', operation)); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Transfer was cancelled'));
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Transfer timed out')), options.timeout);
      cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) { cancel(); return; }
      const onProgress = (value: TransferProgress) => { if (settled) return; const event = transferProgress(value); if (!event || event.loaded < lastLoaded) return; lastLoaded = event.loaded; safely(() => options.onProgress?.(event)); };
      Promise.resolve().then<DownloadFileResult | UploadFileResult | undefined>(() => {
        if (settled) return;
        const forwarded = { ...options, signal: controller.signal, onProgress };
        return download ? adapter!.downloadFile!(forwarded) : adapter!.uploadFile!(forwarded as UploadFileOptions);
      }).then(value => {
        if (settled) { if (download) releaseLate(value); return; }
        try {
          const result = transferResult(value!, download);
          if (download && (options as ReturnType<typeof downloadOptions>).maxBytes > 0 && (result as DownloadFileResult).file.size > (options as ReturnType<typeof downloadOptions>).maxBytes) throw new MizarError('RESOURCE_EXHAUSTED', 'Downloaded file exceeds maxBytes');
          settled = true; cleanup(); resolve(result);
        } catch (error) { if (download) releaseLate(value); fail(error); }
      }, fail);
    });
  }
  return {
    downloadFile: (input: DownloadFileOptions) => run(input, true) as Promise<DownloadFileResult>,
    uploadFile: (input: UploadFileOptions) => run(input, false) as Promise<UploadFileResult>,
    async releaseFiles(input: ReleaseFilesOptions) { if (disposed) throw new MizarError('CANCELLED', 'Transfer owner was disposed'); const options = releaseFileOptions(input); if (!adapter?.releaseFiles) throw new MizarError('UNSUPPORTED', 'releaseFiles is unavailable'); await adapter.releaseFiles(options); },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); },
  };
}
