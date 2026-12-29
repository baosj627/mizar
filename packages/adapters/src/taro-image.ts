import { MizarError } from '../../core/src/errors.ts';
import { authorizationError } from './taro-authorization-error.ts';
import { imageOptions, imageResult, imageProducesFile } from '../../core/src/image-processing.ts';
import type { ImageOperation, ImageOptions } from '../../core/src/image-processing.ts';
import type { ImageInfoOptions, CompressImageOptions, CropImageOptions, ImageInfo, ManagedImage, ManagedFile, MizarErrorCode, ScanImageOptions, ScanCodeResult, SaveImageToPhotosAlbumOptions, SaveImageToPhotosAlbumResult } from '../../core/src/types.ts';
import { taroQrDecoderAvailable, loadTaroQrDecoder } from './taro-qr-decoder.ts';
import type { TaroQrDecoder } from './taro-qr-decoder.ts';
import type { TaroRuntime } from './taro.ts';
import { acquireTaroImageCanvas } from './taro-image-host.ts';
import { IMAGE_BYTES, inspectImage, imageLayout, paintImage } from './image-codec.mjs';
import { createImageTaskRuntime, acquireImageTaskLease } from './image-task.mjs';
import { imageScanTypes, readCanvasQRCode } from './image-scan.mjs';
import { compositionInputIds } from './image-composition.mjs';
import type { NormalizedComposition } from './image-composition.mjs';
import type { ComposeImageOptions } from '../../core/src/types.ts';
import { prepareCompositionCanvas, drawCompositionLayer, compositionCanvasCapabilities } from './image-composition-canvas.mjs';
import { validateImageCompositionCapabilities } from '../../core/src/image-composition-features.ts';

type Registry = { supported: boolean; acquire(id: string): { file: ManagedFile; release(): void }; reserve(size: number): object; unreserve(token: object): void; temporary(data: ArrayBuffer, extension: string, check: () => void): Promise<string>; register(file: Omit<ManagedImage, 'id'>, token: object, check: () => void): Promise<ManagedImage>; discard(paths: string[]): Promise<void>; release(ids: string[]): Promise<void> };
export function createTaroImages(taro: TaroRuntime, registry: Registry) {
  let disposed = false;
  const filesystem = taro.getFileSystemManager?.();
  const canInspect = !!filesystem?.getFileInfo && !!filesystem?.readFile;
  const canEncode = canInspect && registry.supported && !!filesystem?.writeFile && !!taro.canvasToTempFilePath;
  const supported = { getImageInfo: canInspect, compressImage: canEncode, cropImage: canEncode, composeImage: canEncode && taro.canIUse?.('canvasToTempFilePath') === true,
    getImageCompositionCapabilities: canEncode && taro.canIUse?.('canvasToTempFilePath') === true,
    scanImage: canInspect && registry.supported && !!filesystem?.writeFile && taroQrDecoderAvailable(),
    saveImageToPhotosAlbum: canInspect && registry.supported && typeof taro.saveImageToPhotosAlbum === 'function' && taro.canIUse?.('saveImageToPhotosAlbum') === true };
  async function getImageCompositionCapabilities() {
    if (disposed) throw new MizarError('CANCELLED', 'The exact mini-program compositor retired');
    if (!supported.getImageCompositionCapabilities) throw new MizarError('UNSUPPORTED', 'No actual mini-program compositor is registered');
    const lease = acquireImageTaskLease(taro);
    try {
      // Keep physical ownership through hung/late host.get. Never change state
      // or dispose this page-owned Canvas while reading its actual context.
      const acquired = await acquireTaroImageCanvas(taro);
      if (disposed) throw new MizarError('CANCELLED', 'The exact mini-program compositor retired');
      acquired.check(); const context = acquired.canvas.getContext('2d');
      if (!context) throw new MizarError('UNSUPPORTED', 'No actual page-owned 2D compositor context');
      const value = validateImageCompositionCapabilities(compositionCanvasCapabilities(context));
      acquired.check(); if (disposed) throw new MizarError('CANCELLED', 'The exact mini-program compositor retired');
      return value;
    } finally { lease.release(); }
  }
  async function compose(options: NormalizedComposition, check: () => void) {
    const leases = new Map<string, ReturnType<Registry['acquire']>>();
    let reserve: object | undefined, canvas: Awaited<ReturnType<typeof acquireTaroImageCanvas>> | undefined, scratch: string | undefined, output: string | undefined, committed: ManagedImage | undefined;
    const fs = taro.getFileSystemManager!();
    const stat = (filePath: string) => new Promise<number>((resolve, reject) => fs.getFileInfo({ filePath, success: value => resolve(value.size), fail: reject }));
    const read = (filePath: string) => new Promise<ArrayBuffer>((resolve, reject) => fs.readFile({ filePath, success: value => typeof value.data === 'string' ? reject(new MizarError('MEDIA_ERROR', 'Image read must be binary')) : resolve(value.data), fail: reject }));
    const guard = () => { check(); canvas?.check(); };
    try {
      for (const id of compositionInputIds(options)) leases.set(id, registry.acquire(id));
      reserve = registry.reserve(IMAGE_BYTES); guard();
      canvas = await acquireTaroImageCanvas(taro); guard();
      const context = prepareCompositionCanvas(canvas.canvas, options); guard();
      for (const layer of options.layers) {
        guard();
        if (layer.type !== 'image') { drawCompositionLayer(context, layer); continue; }
        const sourceFile = leases.get(layer.fileId)!.file;
        const bytes = await stat(sourceFile.path); guard();
        if (!bytes || bytes > IMAGE_BYTES) throw new MizarError('RESOURCE_EXHAUSTED', 'Input image exceeds 50 MiB');
        const parsed = inspectImage(await read(sourceFile.path)); guard();
        scratch = await registry.temporary(new Uint8Array(parsed.stripped()).buffer, parsed.info.mimeType === 'image/png' ? 'png' : 'jpg', guard); guard();
        const image = canvas.canvas.createImage();
        try {
          await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new MizarError('MEDIA_ERROR', 'Image decode failed')); image.src = scratch!; });
          guard();
          if (image.width !== parsed.info.encodedWidth || image.height !== parsed.info.encodedHeight) throw new MizarError('MEDIA_ERROR', 'Decoded dimensions disagree with metadata');
          drawCompositionLayer(context, layer, image, parsed.info); guard();
        } finally { image.onload = () => {}; image.onerror = () => {}; }
        await registry.discard([scratch]); scratch = undefined; guard();
      }
      guard();
      const encoded = await taro.canvasToTempFilePath!({ canvas: canvas.canvas, x: 0, y: 0, width: options.width, height: options.height, destWidth: options.width, destHeight: options.height, fileType: options.format === 'png' ? 'png' : 'jpg', quality: options.quality / 100 });
      output = encoded.tempFilePath; guard();
      if (!output || [...leases.values()].some(lease => lease.file.path === output)) throw new MizarError('MEDIA_ERROR', 'Encoder must create a new image');
      const length = await stat(output); guard();
      if (!length || length > IMAGE_BYTES) throw new MizarError('RESOURCE_EXHAUSTED', 'Encoded image exceeds 50 MiB');
      const parsedOutput = inspectImage(await read(output)); guard();
      if (parsedOutput.info.width !== options.width || parsedOutput.info.height !== options.height || parsedOutput.info.orientation !== 1 || parsedOutput.info.mimeType !== `image/${options.format}`) throw new MizarError('MEDIA_ERROR', 'Composition output differs from the request');
      committed = await registry.register({ path: output, size: length, type: 'image', mimeType: parsedOutput.info.mimeType, width: options.width, height: options.height }, reserve, guard); reserve = undefined; output = undefined; return committed;
    } finally {
      try { if (canvas) { canvas.canvas.width = 1; canvas.canvas.height = 1; } } catch { /* Continue all ownership cleanup. */ }
      try { await registry.discard([scratch, output].filter((path): path is string => !!path && ![...leases.values()].some(lease => lease.file.path === path))); }
      catch (error) { if (committed) await registry.release([committed.id]).catch(() => {}); throw error; }
      finally { if (reserve) registry.unreserve(reserve); for (const lease of leases.values()) lease.release(); }
    }
  }
  const task = createImageTaskRuntime(taro, async (operation: ImageOperation, options: CropImageOptions & ScanImageOptions, check) => {
    if (!supported[operation]) throw new MizarError('UNSUPPORTED', 'Mini-program image processing APIs are unavailable');
    if (operation === 'composeImage') return compose(options as unknown as NormalizedComposition, check);
    if (operation === 'scanImage' && !imageScanTypes(options).includes('qrCode')) throw new MizarError('UNSUPPORTED', 'Mini-program local image decoding currently supports QR only');
    const lease = registry.acquire(options.fileId); const fs = taro.getFileSystemManager!(); let reserve: object | undefined, temporary: string | undefined, output: string | undefined, committed: ManagedImage | undefined, canvas: Awaited<ReturnType<typeof acquireTaroImageCanvas>> | undefined;
    const read = (filePath: string) => new Promise<ArrayBuffer>((resolve, reject) => fs.readFile({ filePath, success: value => typeof value.data === 'string' ? reject(new MizarError('MEDIA_ERROR', 'Image read must be binary')) : resolve(value.data), fail: reject }));
    const stat = (filePath: string) => new Promise<number>((resolve, reject) => fs.getFileInfo({ filePath, success: value => resolve(value.size), fail: reject }));
    try {
      // Loading a fixed packaged module is part of the existing image task.
      // Its real lock, deadline/owner check and managed-source lease remain
      // held until the actual Promise settles, including a late native load.
      let decoder:TaroQrDecoder|undefined;
      if(operation==='scanImage'){decoder=await loadTaroQrDecoder(check);check();}
      const bytes = await stat(lease.file.path); check();
      if (!bytes || bytes > IMAGE_BYTES) throw new MizarError('RESOURCE_EXHAUSTED', 'Input image exceeds 50 MiB');
      if (imageProducesFile(operation)) reserve = registry.reserve(IMAGE_BYTES);
      const parsed = inspectImage(await read(lease.file.path)); check();
      if (operation === 'getImageInfo') return parsed.info;
      if (operation === 'saveImageToPhotosAlbum') {
        // Preserve source bytes/EXIF. Success is only the official save receipt;
        // aborting the JS waiter does not roll back an OS album write.
        const receipt = await taro.saveImageToPhotosAlbum!({ filePath: lease.file.path }); check();
        if (!receipt || typeof receipt.errMsg !== 'string' || !/:ok(?:\s|$)/.test(receipt.errMsg)) throw new MizarError('MEDIA_ERROR', 'Album save has no successful system receipt');
        return { saved: true };
      }
      const layout = imageLayout(parsed.info, operation === 'scanImage' ? { fileId: options.fileId, maxWidth: 1600, maxHeight: 1600 } : options); canvas = await acquireTaroImageCanvas(taro); check();
      // Decode a private metadata-stripped copy: Canvas image EXIF behavior must
      // not apply a second rotation on top of the explicit eight-way matrix.
      const data = new Uint8Array(parsed.stripped()).buffer;
      temporary = await registry.temporary(data, parsed.info.mimeType === 'image/png' ? 'png' : 'jpg', () => { check(); canvas?.check(); }); check(); canvas.check();
      const source = canvas.canvas.createImage();
      await new Promise<void>((resolve, reject) => { source.onload = () => resolve(); source.onerror = () => reject(new MizarError('MEDIA_ERROR', 'Image decode failed')); source.src = temporary!; });
      check(); canvas.check();
      if (source.width !== parsed.info.encodedWidth || source.height !== parsed.info.encodedHeight) throw new MizarError('MEDIA_ERROR', 'Decoded dimensions disagree with image metadata');
      paintImage(canvas.canvas, source, layout, operation === 'scanImage' ? 'jpeg' : options.format!); check(); canvas.check();
      if (operation === 'scanImage') {
        if(typeof decoder!=='function')throw new MizarError('SYSTEM_ERROR','Packaged QR decoder did not become available');
        const result = readCanvasQRCode(canvas.canvas, decoder); check(); canvas.check();
        if (!result) throw new MizarError('MEDIA_ERROR', 'No requested code was found in the image');
        return result;
      }
      const result = await taro.canvasToTempFilePath!({ canvas: canvas.canvas, x: 0, y: 0, width: layout.width, height: layout.height, destWidth: layout.width, destHeight: layout.height, fileType: options.format === 'png' ? 'png' : 'jpg', quality: options.quality! / 100 });
      output = result.tempFilePath; check(); canvas.check();
      if (!output || output === lease.file.path || output === temporary) throw new MizarError('MEDIA_ERROR', 'Encoder must create a new image file');
      const length = await stat(output); check(); if (!length || length > IMAGE_BYTES) throw new MizarError('RESOURCE_EXHAUSTED', 'Encoded image exceeds 50 MiB');
      const encoded = inspectImage(await read(output)); check();
      if (encoded.info.orientation !== 1 || encoded.info.width !== layout.width || encoded.info.height !== layout.height || encoded.info.mimeType !== `image/${options.format}`) throw new MizarError('MEDIA_ERROR', 'Encoder result does not match requested image');
      committed = await registry.register({ path: output, size: length, mimeType: encoded.info.mimeType, type: 'image', width: layout.width, height: layout.height }, reserve!, () => { check(); canvas?.check(); }); reserve = undefined; output = undefined; return committed;
    } finally {
      try { if (canvas) { canvas.canvas.width = 1; canvas.canvas.height = 1; } } catch { /* Detached page canvas does not own the file cleanup. */ }
      finally {
        try { await registry.discard([temporary, output].filter((value): value is string => !!value && value !== lease.file.path)); }
        catch (error) { if (committed) await registry.release([committed.id]).catch(() => {}); throw error; }
        finally { if (reserve) registry.unreserve(reserve); lease.release(); }
      }
    }
  }, async value => { if (value?.id) await registry.release([value.id]); });
  async function run(operation: ImageOperation, input: ImageOptions) {
    try { const options = imageOptions(operation, input); return imageResult(operation, await task.run(operation, options), options); }
    catch (error) {
      if (error instanceof MizarError) throw error;
      const value = error as { code?: MizarErrorCode; message?: string; errMsg?: string };
      const message = value?.message ?? value?.errMsg ?? 'Image processing failed';
      const code = authorizationError(message);
      // A failed sandbox read before the save is not a write-album denial.
      const inputError = operation === 'saveImageToPhotosAlbum' && /^(?:readFile|getFileInfo|stat):/i.test(message);
      throw new MizarError(inputError ? 'MEDIA_ERROR' : value?.code ?? code ?? 'MEDIA_ERROR', message, { operation, cause: error });
    }
  }
  return { supported, getImageCompositionCapabilities, composeImage: (options: ComposeImageOptions) => run('composeImage', options) as Promise<ManagedImage>, getImageInfo: (options: ImageInfoOptions) => run('getImageInfo', options) as Promise<ImageInfo>, scanImage: (options: ScanImageOptions) => run('scanImage', options) as Promise<ScanCodeResult>, saveImageToPhotosAlbum: (options: SaveImageToPhotosAlbumOptions) => run('saveImageToPhotosAlbum', options) as Promise<SaveImageToPhotosAlbumResult>, compressImage: (options: CompressImageOptions) => run('compressImage', options) as Promise<ManagedImage>, cropImage: (options: CropImageOptions) => run('cropImage', options) as Promise<ManagedImage>, dispose() { if (disposed) return; disposed = true; task.dispose(); } };
}
