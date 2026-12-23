import { MizarError } from '../../core/src/errors.ts';
import { imageOptions, imageResult, imageProducesFile, imageInputIds } from '../../core/src/image-processing.ts';
import type { ComposeImageOptions } from '../../core/src/types.ts';
import type { ImageOperation, ImageOptions, ImageResult } from '../../core/src/image-processing.ts';
import type { ImageInfoOptions, CompressImageOptions, CropImageOptions, ImageInfo, ManagedImage, ScanImageOptions, ScanCodeResult, SaveImageToPhotosAlbumOptions, SaveImageToPhotosAlbumResult } from '../../core/src/types.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
export function createLynxImages(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, owned: Set<string>) {
  let disposed = false, sequence = 0; const owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined; const cancels = new Set<() => void>();
  const detached = (operation: string, payload: object) => { try { bridge?.invoke?.(operation, JSON.stringify(payload), () => {}); } catch { /* Native destroy is the backstop. */ } };
  async function run(operation: ImageOperation, input: ImageOptions) {
    const options = imageOptions(operation, input); const started = Date.now(); await ready;
    if (disposed || options.signal?.aborted) throw new MizarError('CANCELLED', 'Image processing cancelled');
    const remaining = Math.min(options.timeout, options.timeout - (Date.now() - started));
    if (remaining <= 0) throw new MizarError('TIMEOUT', 'Image processing timed out before host dispatch');
    if (!operations.has(operation) || !operations.has('cancelImageProcess') || !operations.has('releaseFiles')) throw new MizarError('UNSUPPORTED', 'Host image processing contract is unavailable');
    const inputs = new Set(imageInputIds(operation, options));
    if ([...inputs].some(id => !owned.has(id))) throw new MizarError('INVALID_ARGUMENT', 'Image processing requires fileIds owned by this runtime');
    const late = (value: unknown) => { const id = (value as ManagedImage)?.id; if (imageProducesFile(operation) && typeof id === 'string' && id && !inputs.has(id) && !owned.has(id)) detached('releaseFiles', { ids: [id] }); };
    return new Promise<ImageResult>((resolve, reject) => {
      const requestId = `image-${owner}-${++sequence}`; let settled = false;
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
      const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); detached('cancelImageProcess', { requestId }); reject(error); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Image processing cancelled'));
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Image processing timed out')), remaining);
      cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) { cancel(); return; }
      const { signal: _signal, ...params } = options;
      caller!.call('invoke', [operation, JSON.stringify({ ...params, timeout: remaining, requestId })], remaining + 1000, late).then(value => {
        if (!settled && Date.now() - started >= options.timeout) fail(new MizarError('TIMEOUT', 'Image processing timed out'));
        if (settled) { late(value); return; }
        try { const result = imageResult(operation, value, options); if (imageProducesFile(operation)) { if (owned.has((result as ManagedImage).id) || inputs.has((result as ManagedImage).id)) throw new MizarError('MEDIA_ERROR', 'Host returned an existing image id'); owned.add((result as ManagedImage).id); } settled = true; cleanup(); resolve(result); }
        catch (error) { late(value); fail(error); }
      }, fail);
    });
  }
  return { composeImage: (options: ComposeImageOptions) => run('composeImage', options) as Promise<ManagedImage>, getImageInfo: (options: ImageInfoOptions) => run('getImageInfo', options) as Promise<ImageInfo>, scanImage: (options: ScanImageOptions) => run('scanImage', options) as Promise<ScanCodeResult>, saveImageToPhotosAlbum: (options: SaveImageToPhotosAlbumOptions) => run('saveImageToPhotosAlbum', options) as Promise<SaveImageToPhotosAlbumResult>, compressImage: (options: CompressImageOptions) => run('compressImage', options) as Promise<ManagedImage>, cropImage: (options: CropImageOptions) => run('cropImage', options) as Promise<ManagedImage>, dispose() { disposed = true; for (const cancel of [...cancels]) cancel(); caller?.dispose(); } };
}
