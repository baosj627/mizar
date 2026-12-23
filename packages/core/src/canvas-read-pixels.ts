import { MizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { requiredImageCompositionFeatures } from './image-composition-features.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { imageResult } from './image-processing.ts';
import { IMAGE_PIXEL_ENCODED_BYTES, imagePixelFileId, validateImagePixelCapabilities } from './image-pixels.ts';
import type { ImagePixelData, ImagePixelRect, ImagePixelSource } from './image-pixels.ts';
import type { ManagedImage } from './types.ts';
import { snapshotCanvasReadPixelOptions } from './canvas-pixel-contract.ts';
import type { CanvasPixelReader, CanvasPixelReaderSource } from './canvas-pixel-contract.ts';
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Invalid bounded offscreen drawing command');
const fields = (input: unknown, keys: string[]) => { try { return sandboxFields(input, keys); } catch { throw invalid(); } };
function pixelData(input: unknown, rect: ImagePixelRect, source: ImagePixelSource): ImagePixelData {
  try {
    if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw invalid();
    const raw = fields(input, ['data', 'width', 'height', 'rowStride', 'pixelFormat', 'alphaMode', 'colorSpace', 'origin', 'source']);
    if (!(raw.data instanceof ArrayBuffer) || raw.width !== rect.width || raw.height !== rect.height || raw.rowStride !== rect.width * 4 || raw.data.byteLength !== rect.width * rect.height * 4 || raw.pixelFormat !== 'rgba8' || raw.alphaMode !== 'straight' || raw.colorSpace !== 'srgb' || raw.origin !== 'top-left' || raw.source !== source) throw invalid();
    const bytes = new Uint8Array(raw.data);
    for (let index = 0; index < bytes.length; index += 4) if (bytes[index + 3] === 0 && (bytes[index] || bytes[index + 1] || bytes[index + 2])) throw invalid();
    return Object.freeze({ data: raw.data, width: rect.width, height: rect.height, rowStride: rect.width * 4, pixelFormat: 'rgba8', alphaMode: 'straight', colorSpace: 'srgb', origin: 'top-left', source });
  } catch { throw new MizarError('MEDIA_ERROR', 'Native Canvas pixel receipt did not match its exact bounded rectangle and format'); }
}
/** Optional real native read-only backend, shared by App/H5 source. Taro's
 * exact compiler alias admits no native reader; it never aliases the Canvas.
 */
export function createCanvasPixelReader(source: CanvasPixelReaderSource): CanvasPixelReader {
  const { width, height, ports, registry } = source, pixelOwned = registry.owned, pixelPaths = registry.paths;
  let pixelReadConfirmed = false;
  return {
    confirmed: () => pixelReadConfirmed,
    async readPixels(input = {}) {
          const started = Date.now(); source.mutable(); const options = snapshotCanvasReadPixelOptions(input, width, height);
          const snapshot = source.snapshot(options.timeout);
          const sourceIds = new Set(snapshot.layers.filter(layer => layer.type === 'image').map(layer => layer.fileId));
          const deadline = started + options.timeout, controller = createCancellationController(); source.begin(controller);
          let terminal = false, uncertain = false, dispatched = false, temporary: ManagedImage | undefined, pixels: ImagePixelData | undefined, retirement: Promise<void> | undefined, timer: ReturnType<typeof setTimeout> | undefined, attached = false, remove: AbortSignal['removeEventListener'] | undefined;
          const guard = () => { source.assertActive(); if (controller.signal.aborted) throw new MizarError('CANCELLED', 'The exact Canvas pixel consumer retired'); if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Canvas pixel work consumed its original waiting budget'); };
          const remaining = () => Math.max(1, deadline - Date.now());
          const retire = async () => { if (!temporary) return; if (!retirement) { const image = temporary; retirement = Promise.resolve().then(async () => { await ports.releaseFiles({ ids: [image.id] }); pixelOwned.delete(image.id); pixelPaths.delete(image.path); temporary = undefined; }); } await retirement; };
          const wipe = (value: ImagePixelData) => { try { new Uint8Array(value.data).fill(0); } catch { /* A detached JS plane no longer exposes bytes to this owner. */ } };
          const original = async <T>(work: () => Promise<T>): Promise<T> => { try { return await work(); } catch (error) { const code = error instanceof MizarError ? error.code : undefined; if (!code || !['INVALID_ARGUMENT', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED'].includes(code)) uncertain = true; throw error; } };
          return new Promise<ImagePixelData>((resolve, reject) => {
            const finish = (error?: unknown, value?: ImagePixelData) => {
              if (terminal) return; terminal = true; if (timer !== undefined) clearTimeout(timer); controller.signal.removeEventListener('abort', abort);
              if (attached) { attached = false; try { remove!.call(options.signal, 'abort', cancel); } catch {} }
              error ? reject(error) : resolve(value!);
            };
            const abort = () => finish(new MizarError('CANCELLED', 'Canvas pixel waiting cancelled; original physical obligations remain owned'));
            const cancel = () => controller.abort(); controller.signal.addEventListener('abort', abort, { once: true });
            try {
              if (options.signal) { const add = options.signal.addEventListener; remove = options.signal.removeEventListener; attached = true; add.call(options.signal, 'abort', cancel, { once: true }); if (options.signal.aborted) cancel(); }
            } catch { finish(invalid()); }
            if (terminal) { source.finish(controller); return; }
            timer = setTimeout(() => { finish(new MizarError('TIMEOUT', 'Canvas pixel waiting ended; original physical obligations remain owned')); controller.abort(); }, remaining());
            const actual = Promise.resolve().then(async () => {
              guard(); if (!ports.getImagePixelCapabilities || !ports.readImagePixels) throw new MizarError('UNSUPPORTED', 'This exact Canvas has no registered native pixel reader');
              const caps = validateImagePixelCapabilities(await ports.getImagePixelCapabilities()); guard();
              if (!caps.available || !caps.read) throw new MizarError('UNSUPPORTED', 'The actual native pixel backend cannot read this Canvas');
              const requires = requiredImageCompositionFeatures(snapshot.layers);
              if (Object.values(requires).some(Boolean)) { if (!ports.getImageCompositionCapabilities) throw new MizarError('UNSUPPORTED', 'No actual advanced compositor declaration'); const known = await ports.getImageCompositionCapabilities(); guard(); if (Object.entries(requires).some(([feature, needed]) => needed && known[feature as keyof typeof requires] !== true)) throw new MizarError('UNSUPPORTED', 'The actual compositor cannot rasterize this retained feature'); }
              guard(); dispatched = true; const raw = await original(() => ports.composeImage({ ...snapshot, timeout: remaining(), signal: controller.signal }));
              let image: ManagedImage;
              try { image = imageResult('compressImage', fields(raw, ['id', 'path', 'size', 'name', 'type', 'mimeType', 'width', 'height'])) as ManagedImage; }
              catch { uncertain = true; throw new MizarError('MEDIA_ERROR', 'Canvas temporary raster returned malformed owned metadata'); }
              if (!imagePixelFileId(image.id) || image.width !== width || image.height !== height || image.mimeType !== 'image/png' || image.size > IMAGE_PIXEL_ENCODED_BYTES || sourceIds.has(image.id) || pixelOwned.has(image.id) || pixelPaths.has(image.path)) { uncertain = true; throw new MizarError('MEDIA_ERROR', 'Canvas temporary raster must be a new bounded owned PNG'); }
              temporary = image; pixelOwned.add(image.id); pixelPaths.set(image.path, image.id); guard();
              const rawPixels = await original(() => ports.readImagePixels!({ fileId: image.id, rect: options.rect, timeout: remaining(), signal: controller.signal }));
              pixels = pixelData(rawPixels, options.rect, caps.source); guard(); await retire(); guard(); return pixels;
            }).catch(async error => {
              pixelReadConfirmed = false;
              // A logical error after dispatch is not a native cleanup ACK.
              // Keep the temporary input and exact context registry when the
              // provider may still own an FD/decoder/lease. No blind retry.
              if (!uncertain) { try { await retire(); } catch { uncertain = true; } }
              throw error;
            }).finally(() => {
              if (!uncertain && !temporary) source.finish(controller);
              source.clearCancellation(controller);
            });
            actual.then(value => {
              try { guard(); if (terminal) throw new MizarError('CANCELLED', 'Late Canvas pixel result is not deliverable'); const result = pixelData(value, options.rect, value.source); guard(); pixelReadConfirmed = true; finish(undefined, result); }
              catch (error) { pixelReadConfirmed = false; wipe(value); finish(error); }
            }, error => { if (pixels) wipe(pixels); if (!dispatched || !uncertain && !temporary) source.finish(controller); finish(error instanceof MizarError ? error : new MizarError('MEDIA_ERROR', 'Owned Canvas pixel work did not complete')); });
          });
        },
  };
}
