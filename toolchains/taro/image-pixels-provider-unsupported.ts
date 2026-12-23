import { MizarError } from '../../packages/core/src/errors.ts';
import { snapshotReadImagePixels, snapshotWriteImagePixelWaitOptions } from '../../packages/core/src/image-pixel-contract.ts';
import type { ImagePixelsAPI, ImagePixelsPort, ImagePixelsRunner } from '../../packages/core/src/image-pixel-contract.ts';
/** No native ImagePixels provider is registered by this WeChat target. Keep
 * the shared shape/byte bounds and real interceptor waiting contract, without
 * cloning caller pixel bytes, producing a PNG or inventing an OS physical slot.
 */
export function createImagePixelsProvider(_port: ImagePixelsPort | undefined, run: ImagePixelsRunner, assertActive: () => void): ImagePixelsAPI {
  const unavailable = () => new MizarError('UNSUPPORTED', 'No native pixel I/O on WeChat');
  function invoke(operation: 'readImagePixels' | 'writeImagePixels', options: { timeout: number; signal?: AbortSignal }, deadline: number): Promise<never> {
    let terminal = false, timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => { assertActive(); if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Pixel cancelled'); if (Date.now() >= deadline) throw new MizarError('TIMEOUT', 'Pixel timeout'); };
    return new Promise((resolve, reject) => {
      let attached = false, remove: AbortSignal['removeEventListener'] | undefined;
      const finish = (error: unknown) => { if (terminal) return; terminal = true; if (timer !== undefined) clearTimeout(timer); if (attached) { attached = false; try { remove!.call(options.signal, 'abort', abort); } catch {} } reject(error); };
      const abort = () => finish(new MizarError('CANCELLED', 'Pixel cancelled'));
      try { if (options.signal) { const add = options.signal.addEventListener; remove = options.signal.removeEventListener; attached = true; add.call(options.signal, 'abort', abort, { once: true }); } check(); }
      catch (error) { finish(error instanceof MizarError ? error : new MizarError('INVALID_ARGUMENT', 'Invalid pixel signal')); return; }
      if (terminal) return;
      timer = setTimeout(() => { try { assertActive(); finish(new MizarError('TIMEOUT', 'Pixel timeout')); } catch (error) { finish(error); } }, Math.max(1, deadline - Date.now()));
      const actual = Promise.resolve().then(() => run(operation, 'MEDIA_ERROR', async () => { check(); throw unavailable(); }));
      actual.then(() => { try { check(); finish(unavailable()); } catch (error) { finish(error); } }, finish);
    });
  }
  return {
    getImagePixelCapabilities: () => run('getImagePixelCapabilities', 'SYSTEM_ERROR', async () => { assertActive(); throw unavailable(); }),
    readImagePixels(input) { try { const started = Date.now(); assertActive(); const options = snapshotReadImagePixels(input); return invoke('readImagePixels', options, started + options.timeout); } catch (error) { return Promise.reject(error); } },
    writeImagePixels(input) { try { const started = Date.now(); assertActive(); const options = snapshotWriteImagePixelWaitOptions(input); return invoke('writeImagePixels', options, started + options.timeout); } catch (error) { return Promise.reject(error); } },
  };
}
