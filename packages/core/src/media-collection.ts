import { MizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { downloadSizeLimit } from './transfer.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import type { CaptureOptions, MizarAdapter, MizarErrorCode } from './types.ts';
export interface SaveVideoToPhotosAlbumOptions extends CaptureOptions {
  fileId: string;
  /** 最大字节数；省略或 0 不设大小上限，正值须为安全整数。 */
  maxBytes?: number;
}
export interface MediaCollectionAPI {
  closePreviewImage(): Promise<void>;
  saveVideoToPhotosAlbum(options: SaveVideoToPhotosAlbumOptions): Promise<{ saved: true }>;
}
export interface MediaCollectionPort {
  closePreviewImage?(): Promise<unknown>;
  saveVideoToPhotosAlbum?(options: { fileId: string; maxBytes?: number; timeout: number; signal?: AbortSignal }): Promise<unknown>;
}
export function videoAlbumOptions(input: SaveVideoToPhotosAlbumOptions) {
  let raw: Record<string, unknown>;
  try { raw = sandboxFields(input, ['fileId', 'maxBytes', 'timeout', 'signal']); }
  catch { throw new MizarError('INVALID_ARGUMENT', 'Video album options must contain only owned fileId, maxBytes, timeout and signal'); }
  const maxBytes = downloadSizeLimit(raw.maxBytes);
  let idValid = false;
  try { idValid = typeof raw.fileId === 'string' && !!raw.fileId && sandboxUtf8Size(raw.fileId) <= 256 && !/[\u0000-\u001f\u007f]/.test(raw.fileId); } catch { /* Invalid Unicode cannot identify an owned file. */ }
  const timeout = raw.timeout === undefined ? 120000 : raw.timeout;
  if (!idValid || !Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 600000) throw new MizarError('INVALID_ARGUMENT', 'Video album save requires an owned fileId and a 1..600000ms timeout');
  if (raw.signal !== undefined) {
    try { const s = raw.signal as AbortSignal; if (!s || typeof s.aborted !== 'boolean' || typeof s.addEventListener !== 'function' || typeof s.removeEventListener !== 'function') throw new Error(); }
    catch { throw new MizarError('INVALID_ARGUMENT', 'Video album signal must support cancellation events'); }
  }
  return { fileId: raw.fileId as string, maxBytes, timeout: timeout as number, ...(raw.signal ? { signal: raw.signal as AbortSignal } : {}) };
}
function errorCode(error: unknown): MizarErrorCode {
  try { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined;
    if (d && 'value' in d && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'PERMISSION_DENIED', 'SYSTEM_ERROR'].includes(d.value)) return d.value;
  } catch { /* Private provider values are never surfaced. */ }
  return 'MEDIA_ERROR';
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
export function createMediaCollectionAPI(adapter: MizarAdapter | undefined, run: Runner, assertActive: () => void) {
  let disposed = false, physical = 0; const cancels = new Set<() => void>();
  function invoke<T>(operation: 'closePreviewImage' | 'saveVideoToPhotosAlbum', options: ReturnType<typeof videoAlbumOptions> | undefined, started: number, validate: (value: unknown) => T): Promise<T> {
    assertActive(); const timeout = options?.timeout ?? 5000, remaining = timeout - (Date.now() - started);
    if (disposed || options?.signal?.aborted) return Promise.reject(new MizarError('CANCELLED', 'Media collection request cancelled'));
    if (remaining <= 0) return Promise.reject(new MizarError('TIMEOUT', 'Media collection request exceeded its waiting budget'));
    if (!adapter?.[operation]) return Promise.reject(new MizarError('UNSUPPORTED', 'This host has no media collection backend'));
    if (physical >= 32) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', 'Too many media collection requests are physically pending'));
    physical++; const controller = createCancellationController();
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); try { options?.signal?.removeEventListener('abort', cancel); } catch { /* A caller-owned signal cannot block settlement. */ } };
      const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); reject(new MizarError(errorCode(error), 'Media collection request did not complete')); controller.abort(); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Media collection request cancelled'));
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Media collection request timed out')), remaining);
      cancels.add(cancel); try { options?.signal?.addEventListener('abort', cancel, { once: true }); } catch { fail(new MizarError('INVALID_ARGUMENT', 'Signal registration failed')); }
      const physicalWork = Promise.resolve().then(() => {
        const budget = timeout - (Date.now() - started);
        if (!settled && budget <= 0) fail(new MizarError('TIMEOUT', 'Waiting budget ended'));
        if (settled || disposed || options?.signal?.aborted) { cancel(); return undefined; }
        return operation === 'closePreviewImage' ? adapter.closePreviewImage!() : adapter.saveVideoToPhotosAlbum!({ fileId: options!.fileId, maxBytes: options!.maxBytes, timeout: budget, signal: controller.signal });
      });
      physicalWork.then(value => {
        if (!settled && Date.now() - started >= timeout) fail(new MizarError('TIMEOUT', 'Waiting budget ended'));
        if (settled) return;
        try { assertActive(); const result = validate(value); settled = true; cleanup(); resolve(result); } catch (error) { fail(error); }
      }, fail).finally(() => { physical--; });
    });
  }
  return {
    async closePreviewImage() { assertActive(); const started = Date.now(); return run('closePreviewImage', 'MEDIA_ERROR', () => invoke('closePreviewImage', undefined, started, value => { if (value !== null) throw new MizarError('MEDIA_ERROR', 'Close preview requires a real completion receipt'); })); },
    async saveVideoToPhotosAlbum(input: SaveVideoToPhotosAlbumOptions) {
      assertActive(); const options = videoAlbumOptions(input), started = Date.now();
      return run('saveVideoToPhotosAlbum', 'MEDIA_ERROR', () => invoke('saveVideoToPhotosAlbum', options, started, value => {
        let raw; try { raw = sandboxFields(value, ['saved']); } catch { throw new MizarError('MEDIA_ERROR', 'Invalid album publication receipt'); }
        if (raw.saved !== true) throw new MizarError('MEDIA_ERROR', 'Video was not confirmed published by the OS'); return { saved: true as const };
      }));
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); },
  };
}
