import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import type { MizarErrorCode } from './types.ts';

export type DocumentFileType = 'pdf' | 'text' | 'doc' | 'docx' | 'xls' | 'xlsx' | 'ppt' | 'pptx';
export type ShareFileType = DocumentFileType | 'zip' | 'mp4' | 'm4a';
export type DocumentSource = 'android-intent' | 'ios-quick-look' | 'harmony-preview-kit' | 'wechat-document';
export type ShareSource = 'android-sharesheet' | 'ios-activity' | 'harmony-share-kit' | 'web-share';
export interface OpenDocumentOptions { fileId: string; fileType: DocumentFileType; timeout?: number; signal?: AbortSignal }
export interface ShareOptions { text?: string; url?: string; imageFileId?: string; fileId?: string; fileType?: ShareFileType; title?: string; timeout?: number; signal?: AbortSignal }
export interface OpenDocumentReceipt { opened: true; source: DocumentSource; acknowledgement: 'system-opened' }
export interface ShareReceipt { handedOff: true; source: ShareSource; acknowledgement: 'system-presented' | 'system-completed' }
export interface DocumentShareAPI { openDocument(options: OpenDocumentOptions): Promise<OpenDocumentReceipt>; share(options: ShareOptions): Promise<ShareReceipt> }
export interface DocumentSharePort {
  openDocument?(options: OpenDocumentOptions & { timeout: number }): Promise<unknown>;
  share?(options: ShareOptions & { timeout: number }): Promise<unknown>;
}
export const documentShareOperations = ['openDocument', 'share'] as const;
export const documentFileTypes: readonly DocumentFileType[] = ['pdf', 'text', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'];
export const documentMIMEs: Record<DocumentFileType, string> = { pdf: 'application/pdf', text: 'text/plain', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
function fields(value: unknown, keys: string[], code: MizarErrorCode = 'INVALID_ARGUMENT') {
  try { return sandboxFields(value, keys); } catch { throw new MizarError(code, 'Invalid system document/share fields'); }
}
function text(value: unknown, maximum: number, allowLines = false): string {
  try { if (typeof value !== 'string' || !value.trim() || sandboxUtf8Size(value) > maximum || (allowLines ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(value)) throw 0; return value; }
  catch { throw new MizarError('INVALID_ARGUMENT', 'System document/share text is invalid'); }
}
function timing(raw: Record<string, unknown>) {
  const timeout = raw.timeout === undefined ? 120000 : raw.timeout;
  if (!Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 600000) throw new MizarError('INVALID_ARGUMENT', 'System document/share timeout must be 1 to 600000ms');
  const signal = raw.signal as AbortSignal | undefined;
  if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'A cancellation signal is required');
  return { timeout: timeout as number, ...(signal ? { signal } : {}) };
}
export function openDocumentOptions(input: unknown): OpenDocumentOptions & { timeout: number } {
  const raw = fields(input, ['fileId', 'fileType', 'timeout', 'signal']);
  if (typeof raw.fileType !== 'string' || !documentFileTypes.includes(raw.fileType as DocumentFileType)) throw new MizarError('INVALID_ARGUMENT', 'Choose a supported document type');
  return Object.freeze({ fileId: text(raw.fileId, 256), fileType: raw.fileType as DocumentFileType, ...timing(raw) });
}
export function shareOptions(input: unknown): ShareOptions & { timeout: number } {
  const raw = fields(input, ['text', 'url', 'imageFileId', 'fileId', 'fileType', 'title', 'timeout', 'signal']);
  const value: ShareOptions & { timeout: number } = { ...timing(raw) };
  if (raw.text !== undefined) value.text = text(raw.text, 16384, true);
  if (raw.title !== undefined) value.title = text(raw.title, 255);
  if (raw.imageFileId !== undefined) value.imageFileId = text(raw.imageFileId, 256);
  if (raw.fileId !== undefined) {
    value.fileId = text(raw.fileId, 256);
    if (raw.imageFileId !== undefined || typeof raw.fileType !== 'string' || ![...documentFileTypes, 'zip', 'mp4', 'm4a'].includes(raw.fileType)) throw new MizarError('INVALID_ARGUMENT', 'Share one owned file with its declared common type');
    value.fileType = raw.fileType as ShareFileType;
  } else if (raw.fileType !== undefined) throw new MizarError('INVALID_ARGUMENT', 'A file type requires an owned file');
  if (raw.url !== undefined) {
    const url = text(raw.url, 8192);
    // Keep parsing independent of URL globals in the Lynx background runtime.
    const match = /^https:\/\/([^/?#]+)(?:[/?#].*)?$/i.exec(url);
    if (!match || /[@\s\\]/.test(match[1]) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(url) || !/^(?:\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::[0-9]{1,5})?$/i.test(match[1])) throw new MizarError('INVALID_ARGUMENT', 'Sharing accepts a plain HTTPS URL without embedded credentials');
    value.url = url;
  }
  if (!value.text && !value.url && !value.imageFileId && !value.fileId) throw new MizarError('INVALID_ARGUMENT', 'Share text, a HTTPS URL, or an owned file');
  return Object.freeze(value);
}
export function documentShareReceipt(operation: 'openDocument' | 'share', input: unknown): OpenDocumentReceipt | ShareReceipt {
  const raw = fields(input, operation === 'openDocument' ? ['opened', 'source', 'acknowledgement'] : ['handedOff', 'source', 'acknowledgement'], 'SYSTEM_ERROR');
  if (operation === 'openDocument') {
    if (raw.opened !== true || raw.acknowledgement !== 'system-opened' || typeof raw.source !== 'string' || !['android-intent', 'ios-quick-look', 'harmony-preview-kit', 'wechat-document'].includes(raw.source)) throw new MizarError('SYSTEM_ERROR', 'Document preview requires a real OS open receipt');
    return { opened: true, source: raw.source as DocumentSource, acknowledgement: 'system-opened' };
  }
  if (raw.handedOff !== true || typeof raw.source !== 'string' || !['android-sharesheet', 'ios-activity', 'harmony-share-kit', 'web-share'].includes(raw.source) || typeof raw.acknowledgement !== 'string' || !['system-presented', 'system-completed'].includes(raw.acknowledgement)) throw new MizarError('SYSTEM_ERROR', 'Sharing requires a real OS presentation/completion receipt');
  return { handedOff: true, source: raw.source as ShareSource, acknowledgement: raw.acknowledgement as ShareReceipt['acknowledgement'] };
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
export function createDocumentShareAPI(adapter: DocumentSharePort | undefined, run: Runner, assertActive: () => void): DocumentShareAPI {
  const execute = <T>(operation: 'openDocument' | 'share', options: (OpenDocumentOptions | ShareOptions) & { timeout: number }): Promise<T> => run(operation, 'SYSTEM_ERROR', async () => {
    assertActive(); if (options.signal?.aborted) throw new MizarError('CANCELLED', 'System operation was cancelled');
    const method = adapter?.[operation]; if (!method) throw new MizarError('UNSUPPORTED', 'This target has no declared system document/share backend');
    try { const raw = await method.call(adapter, options as OpenDocumentOptions & ShareOptions & { timeout: number }); assertActive(); if (options.signal?.aborted) throw new MizarError('CANCELLED', 'System operation was cancelled'); return documentShareReceipt(operation, raw) as T; }
    catch (error) { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; const code = d && 'value' in d && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'PERMISSION_DENIED', 'SYSTEM_ERROR'].includes(d.value) ? d.value as MizarErrorCode : 'SYSTEM_ERROR'; throw new MizarError(code, 'The system document/share operation did not complete'); }
  });
  return { async openDocument(input) { assertActive(); return execute<OpenDocumentReceipt>('openDocument', openDocumentOptions(input)); }, async share(input) { assertActive(); return execute<ShareReceipt>('share', shareOptions(input)); } };
}
