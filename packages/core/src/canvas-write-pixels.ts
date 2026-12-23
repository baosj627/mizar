import { MizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { requiredImageCompositionFeatures } from './image-composition-features.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { IMAGE_PIXEL_ENCODED_BYTES, imagePixelFileId, validateImagePixelCapabilities, validateWriteImagePixels } from './image-pixels.ts';
import { snapshotCanvasWritePixelOptions } from './canvas-pixel-contract.ts';
import type { CanvasPixelWriter, CanvasPixelWriterSource } from './canvas-pixel-contract.ts';
import type { ImagePixelData, ImagePixelSource } from './image-pixels.ts';
import type { ManagedImage } from './types.ts';

const safeFailure = (error: unknown) => {
  try {
    const descriptor = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined;
    return !!descriptor && 'value' in descriptor && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED'].includes(descriptor.value);
  } catch { return false; }
};
function plane(input: unknown, width: number, height: number, source: ImagePixelSource): ImagePixelData {
  try {
    if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw 0;
    const raw = sandboxFields(input, ['data', 'width', 'height', 'rowStride', 'pixelFormat', 'alphaMode', 'colorSpace', 'origin', 'source']);
    if (!(raw.data instanceof ArrayBuffer) || raw.width !== width || raw.height !== height || raw.rowStride !== width * 4 || raw.data.byteLength !== width * height * 4 || raw.pixelFormat !== 'rgba8' || raw.alphaMode !== 'straight' || raw.colorSpace !== 'srgb' || raw.origin !== 'top-left' || raw.source !== source) throw 0;
    const bytes = new Uint8Array(raw.data);
    for (let index = 0; index < bytes.length; index += 4) if (bytes[index + 3] === 0 && (bytes[index] || bytes[index + 1] || bytes[index + 2])) throw 0;
    return raw as unknown as ImagePixelData;
  } catch { throw new MizarError('MEDIA_ERROR', 'Canvas overwrite source did not match its complete actual RGBA plane'); }
}
function wipe(data: ArrayBuffer | undefined) { if (data) try { new Uint8Array(data).fill(0); } catch { /* Detached owned planes no longer expose bytes. */ } }

/** True overwrite: rasterize the complete drawing, overwrite packed rows, then
 * encode a new actual private PNG. A transparent patch replaces old pixels;
 * it is never lowered to a source-over image overlay on the old background.
 */
export function createCanvasPixelWriter(source: CanvasPixelWriterSource): CanvasPixelWriter {
  const { ports, registry, width, height } = source;
  let confirmed = false, base: ManagedImage | undefined, job: object | undefined, cleanupPending: Promise<void> | undefined, heldPlane: ArrayBuffer | undefined;
  const register = (raw: unknown, excluded: Set<string>) => {
    let image: ManagedImage;
    try { image = validateWriteImagePixels(raw, width, height); }
    catch { throw new MizarError('MEDIA_ERROR', 'Canvas overwrite output returned invalid actual owned PNG metadata'); }
    if (!imagePixelFileId(image.id) || image.size > IMAGE_PIXEL_ENCODED_BYTES || excluded.has(image.id) || registry.owned.has(image.id) || registry.paths.has(image.path)) throw new MizarError('MEDIA_ERROR', 'Canvas overwrite requires a fresh exact private PNG');
    registry.owned.add(image.id); registry.paths.set(image.path, image.id); return image;
  };
  const release = async (image: ManagedImage) => {
    // Only fully admitted private IDs are released. A throwing/late ACK cannot
    // be treated as deletion; the original registry and quota stay occupied.
    await ports.releaseFiles({ ids: [image.id] });
    registry.owned.delete(image.id); registry.paths.delete(image.path);
  };
  const clear = () => {
    if (!base || job || cleanupPending) return;
    const image = base, controller = createCancellationController(); base = undefined; confirmed = false;
    source.begin(controller);
    cleanupPending = Promise.resolve().then(() => release(image)).then(() => { cleanupPending = undefined; source.finish(controller); }, () => { /* Keep the actual private image and context slot on unknown cleanup. */ });
  };
  return {
    confirmed: () => confirmed,
    base: () => base,
    clear,
    dispose: clear,
    async writePixels(input) {
      const started = Date.now(); source.mutable();
      // Reserve before touching compatible signal getters or Proxy traps. A
      // reentrant caller may try a second operation, dispose or change drawing;
      // that must not overwrite this context's controller/admission ownership.
      const controller = createCancellationController(); source.begin(controller);
      let options: ReturnType<typeof snapshotCanvasWritePixelOptions>, snapshot: ReturnType<CanvasPixelWriterSource['snapshot']>;
      try { options = snapshotCanvasWritePixelOptions(input, width, height); source.assertActive(); snapshot = source.snapshot(options.timeout); source.assertActive(); }
      catch (error) { wipe(options!?.data); source.finish(controller); throw error; }
      const sourceIds = new Set(snapshot.layers.filter(layer => layer.type === 'image').map(layer => layer.fileId));
      const deadline = started + options.timeout, token = {}; job = token;
      let terminal = false, uncertain = false, oldRetired = false, composed: ManagedImage | undefined, next: ManagedImage | undefined, pixels: ImagePixelData | undefined, timer: ReturnType<typeof setTimeout> | undefined, attached = false, remove: AbortSignal['removeEventListener'] | undefined;
      const guard = () => { source.assertActive(); if (controller.signal.aborted) throw new MizarError('CANCELLED', 'This exact Canvas overwrite owner retired'); if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Canvas overwrite consumed its original waiting budget'); };
      const remaining = () => Math.max(1, deadline - Date.now());
      const original = async <T>(work: () => Promise<T>): Promise<T> => { try { return await work(); } catch (error) { if (!safeFailure(error)) uncertain = true; throw error; } };
      const retireOwned = async (image: ManagedImage) => {
        try { await release(image); }
        catch (error) { uncertain = true; throw error; }
      };
      return new Promise<void>((resolve, reject) => {
        const cancel = () => controller.abort();
        const abort = () => finish(new MizarError('CANCELLED', 'Canvas overwrite waiting cancelled; physical work remains owned'));
        const finish = (error?: unknown) => {
          if (terminal) return; terminal = true;
          if (timer !== undefined) clearTimeout(timer); controller.signal.removeEventListener('abort', abort);
          if (attached) { attached = false; try { remove!.call(options.signal, 'abort', cancel); } catch {} }
          error ? reject(error) : resolve();
        };
        controller.signal.addEventListener('abort', abort, { once: true });
        try {
          if (options.signal) { const add = options.signal.addEventListener; remove = options.signal.removeEventListener; attached = true; add.call(options.signal, 'abort', cancel, { once: true }); if (options.signal.aborted) cancel(); }
        } catch { finish(new MizarError('INVALID_ARGUMENT', 'Canvas overwrite cancellation boundary could not be installed')); }
        if (terminal) { wipe(options.data); job = undefined; source.finish(controller); return; }
        timer = setTimeout(() => { finish(new MizarError('TIMEOUT', 'Canvas overwrite waiting ended; physical work remains owned')); controller.abort(); }, remaining());
        const actual = Promise.resolve().then(async () => {
          guard();
          if (!ports.getImagePixelCapabilities || !ports.readImagePixels || !ports.writeImagePixels) throw new MizarError('UNSUPPORTED', 'This exact Canvas lacks its original real native RGBA reader/writer');
          const caps = validateImagePixelCapabilities(await ports.getImagePixelCapabilities()); guard();
          if (!caps.available || !caps.read || !caps.write) throw new MizarError('UNSUPPORTED', 'The actual native backend cannot perform Canvas overwrite');
          const requires = requiredImageCompositionFeatures(snapshot.layers);
          if (Object.values(requires).some(Boolean)) {
            if (!ports.getImageCompositionCapabilities) throw new MizarError('UNSUPPORTED', 'No actual advanced compositor declaration');
            const known = await ports.getImageCompositionCapabilities(); guard();
            if (Object.entries(requires).some(([feature, needed]) => needed && known[feature as keyof typeof requires] !== true)) throw new MizarError('UNSUPPORTED', 'The actual compositor cannot rasterize this retained feature');
          }
          guard();
          const raster = await original(() => ports.composeImage({ ...snapshot, timeout: remaining(), signal: controller.signal }));
          try { composed = register(raster, sourceIds); } catch (error) { uncertain = true; throw error; }
          guard();
          const raw = await original(() => ports.readImagePixels!({ fileId: composed!.id, rect: { x: 0, y: 0, width, height }, timeout: remaining(), signal: controller.signal }));
          pixels = plane(raw, width, height, caps.source); guard();
          const rgba = new Uint8Array(pixels.data), patch = new Uint8Array(options.data);
          for (let y = 0; y < options.height; y++) rgba.set(patch.subarray(y * options.rowStride, y * options.rowStride + options.width * 4), ((options.y + y) * width + options.x) * 4);
          guard();
          const encoded = await original(() => ports.writeImagePixels!({ data: pixels!.data, width, height, rowStride: width * 4, timeout: remaining(), signal: controller.signal }));
          try { next = register(encoded, sourceIds); } catch (error) { uncertain = true; throw error; }
          guard(); await retireOwned(composed); composed = undefined; guard();
          if (base) { const previous = base; await retireOwned(previous); base = undefined; oldRetired = true; }
          // No asynchronous boundary between final guard and actual rebase.
          // If the old raster retired while waiting and the owner expired, the
          // context must retire too; a nonexistent old image is not rollback.
          guard(); source.replaceDrawing(); base = next; next = undefined; confirmed = true;
        }).catch(async error => {
          confirmed = false;
          if (oldRetired) source.retireDrawing();
          if (!uncertain) {
            try { if (next) { await retireOwned(next); next = undefined; } if (composed) { await retireOwned(composed); composed = undefined; } }
            catch { uncertain = true; }
          }
          throw error;
        }).finally(() => {
          wipe(options.data); if (uncertain) heldPlane = pixels?.data; else { wipe(pixels?.data); wipe(heldPlane); heldPlane = undefined; }
          if (job === token) job = undefined;
          if (!uncertain && !next && !composed) {
            source.finish(controller);
            // A disposal after commit still retires only the captured private
            // base. It cannot publish a late drawing into a replacement owner.
            try { source.assertActive(); } catch { clear(); }
          }
          source.clearCancellation(controller);
        });
        actual.then(() => { try { guard(); finish(); } catch (error) { finish(error); } }, error => finish(error instanceof MizarError ? error : new MizarError('MEDIA_ERROR', 'Owned Canvas overwrite did not complete')));
      });
    },
  };
}
