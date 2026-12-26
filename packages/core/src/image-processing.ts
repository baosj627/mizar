import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import type { ImageInfoOptions, CompressImageOptions, CropImageOptions, ImageInfo, ManagedImage, MizarAdapter, ScanImageOptions, ScanCodeResult, SaveImageToPhotosAlbumOptions, SaveImageToPhotosAlbumResult } from './types.ts';
import { scanCodeResult } from './capture.ts';
import type { ComposeImageOptions, RenderSignatureOptions } from './types.ts';
import { snapshotComposition, snapshotSignature, compositionInputIds } from './image-composition.mjs';
import { validateImageCompositionCapabilities, requiredImageCompositionFeatures } from './image-composition-features.ts';

// Public compositionOptions runs before interceptors. Keep its original clock
// outside the wire object so later re-snapshots cannot refund hook waiting.
const compositionStarted = new WeakMap<object, number>();

export type ImageOperation = 'getImageInfo' | 'compressImage' | 'cropImage' | 'scanImage' | 'saveImageToPhotosAlbum' | 'composeImage';
export type ImageOptions = ImageInfoOptions | CompressImageOptions | CropImageOptions | ScanImageOptions | SaveImageToPhotosAlbumOptions | ComposeImageOptions;
export type ImageResult = ImageInfo | ManagedImage | ScanCodeResult | SaveImageToPhotosAlbumResult;
export const imageProducesFile = (operation: ImageOperation) => operation === 'compressImage' || operation === 'cropImage' || operation === 'composeImage';
export const imageInputIds = (operation: ImageOperation, options: ImageOptions) => operation === 'composeImage' ? compositionInputIds(options as ComposeImageOptions) : [(options as ImageInfoOptions).fileId];
export function compositionOptions(input: ComposeImageOptions | RenderSignatureOptions, signature = false) {
  const started = input && typeof input === 'object' ? compositionStarted.get(input) ?? Date.now() : Date.now();
  try { const snapshot = signature ? snapshotSignature(input) : snapshotComposition(input); compositionStarted.set(snapshot, started); return snapshot; }
  catch (error) { throw new MizarError((error as { code?: string })?.code === 'RESOURCE_EXHAUSTED' ? 'RESOURCE_EXHAUSTED' : 'INVALID_ARGUMENT', error instanceof Error ? error.message : 'Invalid composition', { cause: error }); }
}
const invalid = (message: string): never => { throw new MizarError('INVALID_ARGUMENT', message); };
const size = (n: unknown) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= 8192;
export function imageOptions(operation: ImageOperation, input: ImageOptions) {
  if (operation === 'composeImage') return compositionOptions(input as ComposeImageOptions);
  const source = input as ImageInfoOptions;
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Image options must be an object');
  if (typeof source.fileId !== 'string' || !source.fileId || source.fileId.length > 256) invalid('fileId must identify an owned file');
  const timeout = input.timeout === undefined ? operation === 'saveImageToPhotosAlbum' ? 120000 : 30000 : input.timeout;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000) invalid('timeout must be an integer between 1 and 600000 milliseconds');
  if (input.signal !== undefined && (!input.signal || typeof input.signal.aborted !== 'boolean' || typeof input.signal.addEventListener !== 'function' || typeof input.signal.removeEventListener !== 'function')) invalid('signal must support cancellation events');
  const result = { fileId: source.fileId, timeout, ...(input.signal ? { signal: input.signal } : {}) };
  if (operation === 'getImageInfo' || operation === 'saveImageToPhotosAlbum') return result;
  if (operation === 'scanImage') {
    const scanType = (input as ScanImageOptions).scanType === undefined ? ['qrCode', 'barCode'] : (input as ScanImageOptions).scanType;
    if (!Array.isArray(scanType) || !scanType.length || scanType.some(type => type !== 'qrCode' && type !== 'barCode')) invalid('scanType must contain qrCode or barCode');
    return { ...result, scanType: [...new Set(scanType)] as ('qrCode' | 'barCode')[] };
  }
  const options = input as CropImageOptions;
  if (options.maxWidth !== undefined && !size(options.maxWidth) || options.maxHeight !== undefined && !size(options.maxHeight)) invalid('Image bounds must be integer pixels between 1 and 8192');
  const quality = options.quality ?? 80; const format = options.format ?? 'jpeg';
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) invalid('quality must be an integer between 1 and 100');
  if (format !== 'jpeg' && format !== 'png') invalid('format must be jpeg or png');
  let rect;
  if (operation === 'cropImage') {
    const value = options.rect;
    if (!value || !Number.isInteger(value.x) || !Number.isInteger(value.y) || value.x < 0 || value.y < 0 || value.x > 8192 || value.y > 8192 || !size(value.width) || !size(value.height)) invalid('rect must contain nonnegative integer x/y and positive bounded width/height');
    rect = { x: value.x, y: value.y, width: value.width, height: value.height };
  }
  return { ...result, quality, format, ...(options.maxWidth === undefined ? {} : { maxWidth: options.maxWidth }), ...(options.maxHeight === undefined ? {} : { maxHeight: options.maxHeight }), ...(rect ? { rect } : {}) };
}
export function imageResult(operation: ImageOperation, value: unknown, options?: ImageOptions): ImageResult {
  if (operation === 'scanImage') return scanCodeResult(value, { scanType: (options as ScanImageOptions)?.scanType ?? ['qrCode', 'barCode'] });
  if (operation === 'saveImageToPhotosAlbum') {
    if (!value || (value as SaveImageToPhotosAlbumResult).saved !== true) throw new MizarError('MEDIA_ERROR', 'Album save did not return a confirmed OS success');
    return { saved: true };
  }
  const result = value as ImageInfo & ManagedImage;
  if (!result || !size(result.width) || !size(result.height) || result.width * result.height > 24000000 || !Number.isInteger(result.size) || result.size < 1 || result.size > 50 * 1024 * 1024 || !['image/jpeg', 'image/png'].includes(result.mimeType)) throw new MizarError('MEDIA_ERROR', 'Invalid image result');
  if (operation === 'getImageInfo') {
    if (!size(result.encodedWidth) || !size(result.encodedHeight) || result.encodedWidth * result.encodedHeight > 24000000 || !Number.isInteger(result.orientation) || result.orientation < 1 || result.orientation > 8 || result.width !== (result.orientation >= 5 ? result.encodedHeight : result.encodedWidth) || result.height !== (result.orientation >= 5 ? result.encodedWidth : result.encodedHeight)) throw new MizarError('MEDIA_ERROR', 'Invalid image orientation/dimensions');
    return { width: result.width, height: result.height, encodedWidth: result.encodedWidth, encodedHeight: result.encodedHeight, orientation: result.orientation, mimeType: result.mimeType, size: result.size };
  }
  if (typeof result.id !== 'string' || !result.id || typeof result.path !== 'string' || !result.path || result.type !== 'image') throw new MizarError('MEDIA_ERROR', 'Invalid owned image result');
  if (operation === 'composeImage') {
    const composition = options as ComposeImageOptions;
    if (result.width !== composition.width || result.height !== composition.height || result.mimeType !== `image/${composition.format ?? 'png'}`) throw new MizarError('MEDIA_ERROR', 'Composition output dimensions or format differ from the request');
  }
  return { id: result.id, path: result.path, size: result.size, type: 'image', mimeType: result.mimeType, width: result.width, height: result.height, ...(typeof result.name === 'string' ? { name: result.name } : {}) };
}
export function createImageProcessingAPI(adapter: MizarAdapter | undefined) {
  let disposed = false; const cancels = new Set<() => void>();
  const release = (value: unknown) => { const id = (value as ManagedImage)?.id; if (typeof id === 'string' && id) { try { Promise.resolve(adapter?.releaseFiles?.({ ids: [id] })).catch(() => {}); } catch { /* Preserve processing error. */ } } };
  function run(operation: ImageOperation, input: ImageOptions): Promise<ImageResult> {
    const options = imageOptions(operation, input);
    const inputs = new Set(imageInputIds(operation, options));
    if (disposed || options.signal?.aborted) return Promise.reject(new MizarError('CANCELLED', 'Image processing cancelled'));
    if (!adapter?.[operation]) return Promise.reject(new MizarError('UNSUPPORTED', `${operation} is unavailable`));
    const controller = createCancellationController();
    const started = operation === 'composeImage' ? compositionStarted.get(options) ?? Date.now() : Date.now();
    const initialRemaining = Math.min(options.timeout, options.timeout - (Date.now() - started));
    if (initialRemaining <= 0) return Promise.reject(new MizarError('TIMEOUT', 'Image processing timed out'));
    const layers = operation === 'composeImage' ? (options as ComposeImageOptions).layers : [];
    const advanced = layers.some(layer => layer.type === 'qrMatrix' || layer.type === 'text' || layer.type === 'pathCommands' || layer.transform !== undefined || layer.opacity !== undefined || layer.type === 'path' && layer.strokeStyle !== undefined);
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
      const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); reject(normalizeMizarError(error, 'MEDIA_ERROR', operation)); controller.abort(error); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Image processing cancelled'));
      const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Image processing timed out')), initialRemaining);
      cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
      if (options.signal?.aborted) { cancel(); return; }
      const dispatch = () => {
        // Timers may be starved by synchronous work ahead of this microtask.
        // Never start an OS side effect after its waiting budget already ended.
        const remaining = Math.min(options.timeout, options.timeout - (Date.now() - started));
        if (!settled && (disposed || options.signal?.aborted)) cancel();
        if (!settled && remaining <= 0) fail(new MizarError('TIMEOUT', 'Image processing timed out'));
        if (settled) return undefined;
        return (adapter[operation] as (value: unknown) => Promise<unknown>)({ ...options, timeout: remaining, signal: controller.signal });
      };
      Promise.resolve().then(() => {
        if (!advanced) return dispatch();
        if (!settled && (disposed || options.signal?.aborted)) cancel();
        if (!settled && Date.now() - started >= options.timeout) fail(new MizarError('TIMEOUT', 'Image processing timed out'));
        if (settled) return undefined;
        if (!adapter.getImageCompositionCapabilities) throw new MizarError('UNSUPPORTED', 'Advanced composition requires a declared feature receipt');
        return Promise.resolve(adapter.getImageCompositionCapabilities()).then(raw => {
          // A late metadata reply must never acquire image inputs or start a codec.
          if (!settled && (disposed || options.signal?.aborted)) cancel();
          if (!settled && Date.now() - started >= options.timeout) fail(new MizarError('TIMEOUT', 'Image processing timed out'));
          if (settled) return undefined;
          const capabilities = validateImageCompositionCapabilities(raw);
          const required = requiredImageCompositionFeatures(layers);
          if (layers.some(layer => !capabilities[layer.type]) || Object.entries(required).some(([feature, needed]) => needed && capabilities[feature as keyof typeof required] !== true)) throw new MizarError('UNSUPPORTED', 'The requested composition feature is unavailable');
          return dispatch();
        });
      }).then(value => {
        if (!settled && Date.now() - started >= options.timeout) fail(new MizarError('TIMEOUT', 'Image processing timed out'));
        if (settled) { if (imageProducesFile(operation) && !inputs.has((value as ManagedImage)?.id)) release(value); return; }
        try { const result = imageResult(operation, value, options); if (imageProducesFile(operation) && inputs.has((result as ManagedImage).id)) throw new MizarError('MEDIA_ERROR', 'Image processing must not overwrite an input'); settled = true; cleanup(); resolve(result); }
        catch (error) { if (imageProducesFile(operation) && !inputs.has((value as ManagedImage)?.id)) release(value); fail(error); }
      }, fail);
    });
  }
  return { composeImage: (options: ComposeImageOptions) => run('composeImage', options) as Promise<ManagedImage>, getImageInfo: (options: ImageInfoOptions) => run('getImageInfo', options) as Promise<ImageInfo>, scanImage: (options: ScanImageOptions) => run('scanImage', options) as Promise<ScanCodeResult>, saveImageToPhotosAlbum: (options: SaveImageToPhotosAlbumOptions) => run('saveImageToPhotosAlbum', options) as Promise<SaveImageToPhotosAlbumResult>, compressImage: (options: CompressImageOptions) => run('compressImage', options) as Promise<ManagedImage>, cropImage: (options: CropImageOptions) => run('cropImage', options) as Promise<ManagedImage>, dispose() { disposed = true; for (const cancel of [...cancels]) cancel(); } };
}
