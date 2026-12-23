import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import { imageResult } from './image-processing.ts';
import type { ManagedImage, MizarAdapter, MizarErrorCode } from './types.ts';
export type ClipboardContentType = 'text' | 'html' | 'image' | 'uri' | 'other';
export type ClipboardSource = 'android-clipboard' | 'ios-pasteboard' | 'harmony-pasteboard';
export interface ClipboardImagesAPI {
  getClipboardTypes(): Promise<{ types: ClipboardContentType[]; source: ClipboardSource; metadataOnly: true }>;
  getClipboardImage(options?: { maxBytes?: number; timeout?: number }): Promise<{ image: ManagedImage | null; source: ClipboardSource }>;
  setClipboardImage(options: { fileId: string }): Promise<{ written: true; source: ClipboardSource }>;
}
export interface ClipboardImagesPort {
  getClipboardTypes?(): Promise<unknown>;
  getClipboardImage?(options: { maxBytes: number; timeout: number }): Promise<unknown>;
  setClipboardImage?(options: { fileId: string }): Promise<unknown>;
}
export const clipboardImageOperations = ['getClipboardTypes', 'getClipboardImage', 'setClipboardImage'] as const;
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
function fields(value: unknown, keys: string[], code: MizarErrorCode) { try { return sandboxFields(value, keys); } catch { throw new MizarError(code, 'Invalid clipboard fields'); } }
function source(value: unknown): ClipboardSource { if (typeof value !== 'string' || !['android-clipboard', 'ios-pasteboard', 'harmony-pasteboard'].includes(value)) throw new MizarError('SYSTEM_ERROR', 'Clipboard source is not a declared OS backend'); return value as ClipboardSource; }
export function clipboardFileId(value: unknown): string | undefined { try { const d = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'id') : undefined; const id = d && 'value' in d ? d.value : undefined; return typeof id === 'string' && id && sandboxUtf8Size(id) <= 256 && !/[\u0000-\u001f\u007f]/.test(id) ? id : undefined; } catch { return undefined; } }
export function validateClipboardTypes(input: unknown): { types: ClipboardContentType[]; source: ClipboardSource; metadataOnly: true } {
  const raw = fields(input, ['types', 'source', 'metadataOnly'], 'SYSTEM_ERROR'); if (raw.metadataOnly !== true || !Array.isArray(raw.types) || raw.types.length > 5) throw new MizarError('SYSTEM_ERROR', 'Clipboard type query must only report bounded metadata');
  const types: ClipboardContentType[] = []; for (let i = 0; i < raw.types.length; i++) { const descriptor = Object.getOwnPropertyDescriptor(raw.types, String(i)); const value = descriptor && 'value' in descriptor ? descriptor.value : undefined; if (typeof value !== 'string' || !['text', 'html', 'image', 'uri', 'other'].includes(value) || types.includes(value as ClipboardContentType)) throw new MizarError('SYSTEM_ERROR', 'Invalid clipboard content type'); types.push(value as ClipboardContentType); }
  return { types, source: source(raw.source), metadataOnly: true };
}
export function validateClipboardImage(input: unknown, maxBytes: number): { image: ManagedImage | null; source: ClipboardSource } {
  const raw = fields(input, ['image', 'source'], 'MEDIA_ERROR'), backend = source(raw.source);
  if (raw.image === null) return { image: null, source: backend };
  const image = fields(raw.image, ['id', 'path', 'size', 'type', 'mimeType', 'width', 'height', 'name'], 'MEDIA_ERROR');
  let valid = false; try { valid = !!clipboardFileId(image) && typeof image.path === 'string' && !!image.path && sandboxUtf8Size(image.path) <= 8192 && !/[\u0000-\u001f\u007f]/.test(image.path) && image.mimeType === 'image/png' && Number(image.size) <= maxBytes && (image.name === undefined || typeof image.name === 'string' && !!image.name && sandboxUtf8Size(image.name) <= 255 && !/[\u0000-\u001f\u007f]/.test(image.name)); } catch { /* Invalid Unicode is not accepted as a native receipt. */ }
  if (!valid) throw new MizarError('MEDIA_ERROR', 'Clipboard image must be a bounded canonical owned PNG');
  return { image: imageResult('compressImage', image) as ManagedImage, source: backend };
}
async function provider(work: () => Promise<unknown>) { try { return await work(); } catch (error) { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; const code = d && 'value' in d && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'PERMISSION_DENIED', 'SYSTEM_ERROR'].includes(d.value) ? d.value as MizarErrorCode : 'SYSTEM_ERROR'; throw new MizarError(code, 'The OS clipboard operation did not complete'); } }
export function createClipboardImagesAPI(adapter: MizarAdapter | undefined, run: Runner, assertActive: () => void): ClipboardImagesAPI {
  const unavailable = () => new MizarError('UNSUPPORTED', 'This target has no declared image clipboard backend');
  const release = async (input: unknown) => { const d = input && typeof input === 'object' ? Object.getOwnPropertyDescriptor(input, 'image') : undefined; const id = d && 'value' in d ? clipboardFileId(d.value) : undefined; if (id) { try { await adapter?.releaseFiles?.({ ids: [id] }); } catch { /* Native ownership retains physical cleanup obligations. */ } } };
  return {
    getClipboardTypes: () => run('getClipboardTypes', 'SYSTEM_ERROR', async () => { if (!adapter?.getClipboardTypes) throw unavailable(); const raw = await provider(() => adapter.getClipboardTypes!()); assertActive(); return validateClipboardTypes(raw); }),
    async getClipboardImage(input = {}) {
      assertActive(); const raw = fields(input, ['maxBytes', 'timeout'], 'INVALID_ARGUMENT'), maxBytes = raw.maxBytes === undefined ? 2097152 : raw.maxBytes, timeout = raw.timeout === undefined ? 30000 : raw.timeout;
      if (!Number.isSafeInteger(maxBytes) || Number(maxBytes) < 1 || Number(maxBytes) > 2097152 || !Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 120000) throw new MizarError('INVALID_ARGUMENT', 'Clipboard image budgets must be 1 to 2MiB and 1 to 120000ms');
      return run('getClipboardImage', 'MEDIA_ERROR', async () => {
        if (!adapter?.getClipboardImage || !adapter.releaseFiles) throw unavailable(); const value = await provider(() => adapter.getClipboardImage!({ maxBytes: maxBytes as number, timeout: timeout as number }));
        try { assertActive(); return validateClipboardImage(value, maxBytes as number); } catch (error) { await release(value); throw error; }
      });
    },
    async setClipboardImage(input) { assertActive(); const raw = fields(input, ['fileId'], 'INVALID_ARGUMENT'), fileId = clipboardFileId({ id: raw.fileId }); if (!fileId) throw new MizarError('INVALID_ARGUMENT', 'Clipboard writing requires an owned fileId');
      return run('setClipboardImage', 'SYSTEM_ERROR', async () => { if (!adapter?.setClipboardImage) throw unavailable(); const value = fields(await provider(() => adapter.setClipboardImage!({ fileId })), ['written', 'source'], 'SYSTEM_ERROR'); assertActive(); if (value.written !== true) throw new MizarError('SYSTEM_ERROR', 'The OS did not confirm clipboard writing'); return { written: true, source: source(value.source) }; }); },
  };
}
