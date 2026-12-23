import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { transferOptions } from './transfer.ts';
import type { ResumableUploadOptions, ResumableUploadCheckpoint } from './resumable-upload.ts';
export const RESUMABLE_UPLOAD_PROTOCOL = 'mizar-upload-v1' as const;
export const MAX_RESUMABLE_UPLOAD_BYTES = 52428800;
export const MAX_MEMORY_RESUMABLE_UPLOAD_BYTES = 2097152;
export function invalid(message = 'Invalid resumable upload options'): never { throw new MizarError('INVALID_ARGUMENT', message); }
function text(value: unknown, maximum = 128): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]+$/.test(value) || value.length > maximum) invalid(); return value;
}
function fields(value: unknown, allowed: string[]) { try { return sandboxFields(value, allowed); } catch { return invalid(); } }
function signal(value: unknown): AbortSignal | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || typeof (value as AbortSignal).aborted !== 'boolean' || typeof (value as AbortSignal).addEventListener !== 'function' || typeof (value as AbortSignal).removeEventListener !== 'function') invalid(); return value as AbortSignal;
}
function checkpoint(input: unknown): ResumableUploadCheckpoint {
  const v = fields(input, ['version','protocol','endpoint','bindingId','uploadId','sha256','size','chunkBytes','offset']);
  if (v.version !== 1 || v.protocol !== RESUMABLE_UPLOAD_PROTOCOL || typeof v.endpoint !== 'string' || typeof v.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(v.sha256) || !Number.isInteger(v.size) || Number(v.size) < 0 || Number(v.size) > MAX_RESUMABLE_UPLOAD_BYTES || !Number.isInteger(v.chunkBytes) || Number(v.chunkBytes) < 1 || Number(v.chunkBytes) > 65536 || !Number.isInteger(v.offset) || Number(v.offset) < 0 || Number(v.offset) > Number(v.size) || Number(v.offset) !== v.size && Number(v.offset) % Number(v.chunkBytes) !== 0) invalid();
  return { version: 1, protocol: RESUMABLE_UPLOAD_PROTOCOL, endpoint: v.endpoint, bindingId: text(v.bindingId), uploadId: text(v.uploadId,256), sha256: v.sha256, size: v.size as number, chunkBytes: v.chunkBytes as number, offset: v.offset as number };
}
/** Snapshot before an asynchronous interceptor can mutate the caller's options. */
export function snapshotResumableUploadOptions(input: ResumableUploadOptions, development: boolean) {
  const v = fields(input, ['url','fileId','bindingId','headers','chunkBytes','timeout','signal','allowInsecureLocalhost','checkpoint','onProgress']);
  if (v.allowInsecureLocalhost !== undefined && typeof v.allowInsecureLocalhost !== 'boolean' || v.allowInsecureLocalhost && !development) invalid('Local upload fixtures require development');
  const headerValue = v.headers === undefined ? undefined : fields(v.headers, Object.keys(v.headers as object));
  const transport = transferOptions({ url: v.url as string, headers: headerValue as Record<string,string>, timeout: v.timeout as number | undefined, signal: signal(v.signal), allowInsecureLocalhost: v.allowInsecureLocalhost === true, onProgress: v.onProgress as ResumableUploadOptions['onProgress'] }, true);
  const chunkBytes = v.chunkBytes ?? 65536;
  if (!Number.isInteger(chunkBytes) || Number(chunkBytes) < 1 || Number(chunkBytes) > 65536) invalid('chunkBytes must be 1..65536');
  return { ...transport, fileId: text(v.fileId,256), bindingId: text(v.bindingId), chunkBytes: chunkBytes as number, checkpoint: v.checkpoint === undefined ? undefined : checkpoint(v.checkpoint) };
}

