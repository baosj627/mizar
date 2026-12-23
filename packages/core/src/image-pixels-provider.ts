import { MizarError } from './errors.ts';
import { imagePixelInvalid as invalid, imagePixelFileId, snapshotReadImagePixels, snapshotWriteImagePixels, validateImagePixelCapabilities, validateReadImagePixels, validateWriteImagePixels } from './image-pixel-contract.ts';
import type { ImagePixelsAPI, ImagePixelsPort, ImagePixelsReadInput, ImagePixelsWriteInput, ImagePixelsRunner } from './image-pixel-contract.ts';
import type { MizarErrorCode } from './types.ts';
// Original eight actual-provider snapshots, shared across all App/H5 API owners.
const physical = new Set<object>();
async function provider(work: () => Promise<unknown>) { try { return await work(); } catch (error) { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; const code = d && 'value' in d && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'SYSTEM_ERROR'].includes(d.value) ? d.value as MizarErrorCode : 'MEDIA_ERROR'; throw new MizarError(code, 'Owned native pixel I/O did not complete'); } }


/** A raw plane is at most 2 MiB, not a promise that the whole process uses 2 MiB.
 * At most eight actual provider calls retain snapshots across all API instances.
 */
export function createImagePixelsProvider(port: ImagePixelsPort | undefined, run: ImagePixelsRunner, assertActive: () => void): ImagePixelsAPI {
  const unavailable = () => new MizarError('UNSUPPORTED', 'No actual registered owned pixel backend');
  async function invoke<T>(operation: 'readImagePixels' | 'writeImagePixels', options: ImagePixelsReadInput | ImagePixelsWriteInput, validate: (value: unknown) => T): Promise<T> {
    const deadline = Date.now() + options.timeout, token = {}; if (physical.size >= 8) throw new MizarError('RESOURCE_EXHAUSTED', 'Pending pixel-provider snapshots reached the process bound'); physical.add(token);
    let terminal = false, timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => { assertActive(); if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Pixel owner cancelled'); if (terminal || Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Pixel waiting deadline ended; native work still owns physical obligations'); };
    const late = async (value: unknown) => { if (operation !== 'writeImagePixels') return; const d = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'id') : undefined; const id = d && 'value' in d ? imagePixelFileId(d.value) : undefined; if (id) { try { await port?.releaseFiles?.({ ids: [id] }); } catch {} } };
    return new Promise<T>((resolve, reject) => {
      let attached = false, remove: AbortSignal['removeEventListener'] | undefined;
      const clearSnapshot = () => { physical.delete(token); if (operation === 'writeImagePixels') new Uint8Array((options as ImagePixelsWriteInput).data).fill(0); };
      const finish = (error?: unknown, value?: T) => { if (terminal) return; terminal = true; if (timer !== undefined) clearTimeout(timer); if (attached) { attached = false; try { remove!.call(options.signal, 'abort', abort); } catch {} } error ? reject(error) : resolve(value!); };
      const abort = () => finish(new MizarError('CANCELLED', 'Pixel waiting cancelled; native cleanup remains owned'));
      // Register cancellation before queuing hooks or any image provider. A
      // throwing/partially registered signal must not start a late PNG export.
      try {
        if (options.signal) { const add = options.signal.addEventListener; remove = options.signal.removeEventListener; if (typeof add !== 'function' || typeof remove !== 'function') throw invalid(); attached = true; add.call(options.signal, 'abort', abort, { once: true }); }
        if (options.signal?.aborted) abort();
      } catch { finish(invalid('Pixel cancellation boundary could not be installed')); clearSnapshot(); return; }
      if (terminal) { clearSnapshot(); return; }
      timer = setTimeout(() => { try { assertActive(); finish(new MizarError('TIMEOUT', 'Pixel waiting ended; native cleanup remains owned')); } catch (error) { finish(error); } }, options.timeout);
      const work = Promise.resolve().then(() => run(operation, 'MEDIA_ERROR', async () => {
        check(); if (!port?.[operation] || operation === 'writeImagePixels' && !port.releaseFiles) throw unavailable();
        const remaining = Math.max(1, deadline - Date.now());
        const raw = await provider(() => operation === 'readImagePixels' ? port.readImagePixels!({ ...(options as ImagePixelsReadInput), timeout: remaining }) : port.writeImagePixels!({ ...(options as ImagePixelsWriteInput), timeout: remaining }));
        try { check(); return validate(raw); } catch (error) { await late(raw); throw error; }
      })).finally(clearSnapshot);
      work.then(value => finish(undefined, value), error => finish(error));
    });
  }
  return {
    getImagePixelCapabilities: () => run('getImagePixelCapabilities', 'SYSTEM_ERROR', async () => { if (!port?.getImagePixelCapabilities) throw unavailable(); const value = await provider(() => port.getImagePixelCapabilities!()); assertActive(); return validateImagePixelCapabilities(value); }),
    async readImagePixels(input) { assertActive(); const options = snapshotReadImagePixels(input); return invoke('readImagePixels', options, value => validateReadImagePixels(value, options.rect)); },
    async writeImagePixels(input) { assertActive(); if (physical.size >= 8) throw new MizarError('RESOURCE_EXHAUSTED', 'Pending pixel-provider snapshots reached the process bound'); const options = snapshotWriteImagePixels(input); return invoke('writeImagePixels', options, value => validateWriteImagePixels(value, options.width, options.height)); },
  };
}
