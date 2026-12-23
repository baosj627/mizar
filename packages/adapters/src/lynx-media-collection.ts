import { MizarError } from '../../core/src/errors.ts';
import { videoAlbumOptions } from '../../core/src/media-collection.ts';
import type { SaveVideoToPhotosAlbumOptions } from '../../core/src/media-collection.ts';
import type { MizarErrorCode } from '../../core/src/types.ts';
import type { MizarRuntimeBridge } from './shared.ts';
export function createLynxMediaCollection(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, owned: Set<string>) {
  let disposed = false, sequence = 0, physical = 0;
  const owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, cancels = new Set<() => void>();
  const detach = (requestId: string) => { try { bridge?.invoke?.('cancelAlbumSave', JSON.stringify({ requestId }), () => {}); } catch { /* The original native owner retains physical cleanup obligations. */ } };
  const available = (operation: string) => !disposed && typeof bridge?.invoke === 'function' && operations.has(operation) && (operation !== 'saveVideoToPhotosAlbum' || operations.has('cancelAlbumSave') && operations.has('releaseFiles'));
  async function invoke(operation: 'closePreviewImage' | 'saveVideoToPhotosAlbum', input?: SaveVideoToPhotosAlbumOptions) {
    const options = input ? videoAlbumOptions(input) : undefined, timeout = options?.timeout ?? 5000, started = Date.now();
    await ready;
    if (disposed || options?.signal?.aborted) throw new MizarError('CANCELLED', 'Media collection request cancelled');
    const budget = timeout - (Date.now() - started);
    if (budget <= 0) throw new MizarError('TIMEOUT', 'Waiting budget ended before host dispatch');
    if (!available(operation)) throw new MizarError('UNSUPPORTED', 'Host media collection contract is absent');
    if (options && !owned.has(options.fileId)) throw new MizarError('INVALID_ARGUMENT', 'Video must belong to this runtime');
    if (physical >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many original native requests remain pending');
    physical++; const requestId = `album-${owner}-${++sequence}`;
    return new Promise<unknown>((resolve, reject) => {
      let settled = false, received = false, dispatched = false;
      const physicalDone = () => { if (received) return; received = true; physical--; };
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); try { options?.signal?.removeEventListener('abort', cancel); } catch { /* Caller-owned signal cannot block settlement. */ } };
      const fail = (code: MizarErrorCode) => { if (settled) return; settled = true; cleanup(); if (dispatched && options) detach(requestId); reject(new MizarError(code, 'Native media collection request did not complete')); };
      const cancel = () => fail('CANCELLED');
      const timer = setTimeout(() => fail('TIMEOUT'), budget);
      cancels.add(cancel); try { options?.signal?.addEventListener('abort', cancel, { once: true }); } catch { fail('INVALID_ARGUMENT'); physicalDone(); return; }
      if (disposed || options?.signal?.aborted) { cancel(); physicalDone(); return; }
      try {
        dispatched = true;
        bridge!.invoke!(operation, JSON.stringify(options ? { fileId: options.fileId, maxBytes: options.maxBytes, requestId, timeout: budget } : {}), reply => {
          physicalDone(); if (settled) return;
          try {
          if (Date.now() - started >= timeout) { fail('TIMEOUT'); return; }
          const error = reply && typeof reply === 'object' ? Object.getOwnPropertyDescriptor(reply, 'error') : undefined;
          if (error && 'value' in error && error.value) {
            const code = typeof error.value === 'object' ? Object.getOwnPropertyDescriptor(error.value, 'code') : undefined;
            const value = code && 'value' in code ? code.value : undefined;
            fail(['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'PERMISSION_DENIED', 'SYSTEM_ERROR'].includes(value) ? value : 'MEDIA_ERROR'); return;
          }
          const data = reply && typeof reply === 'object' ? Object.getOwnPropertyDescriptor(reply, 'data') : undefined;
          if (!data || !('value' in data)) { fail('MEDIA_ERROR'); return; }
          settled = true; cleanup(); resolve(data.value);
          } catch { fail('MEDIA_ERROR'); }
        });
      } catch { physicalDone(); fail('MEDIA_ERROR'); }
    });
  }
  return {
    closePreviewImage: () => invoke('closePreviewImage'),
    saveVideoToPhotosAlbum: (options: SaveVideoToPhotosAlbumOptions) => invoke('saveVideoToPhotosAlbum', options),
    capabilities: () => ({ closePreviewImage: available('closePreviewImage'), saveVideoToPhotosAlbum: available('saveVideoToPhotosAlbum') }),
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); },
  };
}
