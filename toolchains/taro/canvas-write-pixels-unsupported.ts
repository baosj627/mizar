import { MizarError } from '../../packages/core/src/errors.ts';
import { snapshotCanvasWritePixelWaitOptions } from '../../packages/core/src/canvas-pixel-contract.ts';
import type { CanvasPixelWriter, CanvasPixelWriterSource } from '../../packages/core/src/canvas-pixel-contract.ts';
/** Only this optional native overwrite leaf is replaced. Retained drawing and
 * actual official Canvas export remain the same shared implementation.
 */
export function createCanvasPixelWriter(source: CanvasPixelWriterSource): CanvasPixelWriter {
  return {
    confirmed: () => false,
    base: () => undefined,
    clear() {},
    dispose() {},
    async writePixels(input) {
      const started = Date.now(); source.mutable();
      const options = snapshotCanvasWritePixelWaitOptions(input, source.width, source.height);
      source.snapshot(options.timeout);
      let attached = false, cancelled = false, remove: AbortSignal['removeEventListener'] | undefined;
      const abort = () => { cancelled = true; };
      try {
        try { if (options.signal) { const add = options.signal.addEventListener; remove = options.signal.removeEventListener; attached = true; add.call(options.signal, 'abort', abort, { once: true }); } }
        catch { throw new MizarError('INVALID_ARGUMENT', 'Invalid Canvas overwrite signal'); }
        source.assertActive();
        if (cancelled || options.signal?.aborted) throw new MizarError('CANCELLED', 'Canvas overwrite cancelled');
        if (Date.now() >= started + options.timeout) throw new MizarError('TIMEOUT', 'Canvas overwrite timeout');
        throw new MizarError('UNSUPPORTED', 'No native Canvas RGBA overwrite on WeChat');
      } finally { if (attached) { try { remove!.call(options.signal, 'abort', abort); } catch {} } }
    },
  };
}
