import { MizarError } from '../../packages/core/src/errors.ts';
import { snapshotCanvasReadPixelOptions } from '../../packages/core/src/canvas-pixel-contract.ts';
import type { CanvasPixelReader, CanvasPixelReaderSource } from '../../packages/core/src/canvas-pixel-contract.ts';
/** Exact optional native-reader leaf only. The shared Canvas/drawing/export
 * APIs stay real on WeChat; no OS RGBA provider is installed by this target.
 */
export function createCanvasPixelReader(source: CanvasPixelReaderSource): CanvasPixelReader {
  return {
    confirmed: () => false,
    async readPixels(input = {}) {
      const started = Date.now(); source.mutable();
      const options = snapshotCanvasReadPixelOptions(input, source.width, source.height);
      // Preserve the same retained-command validation and original deadline.
      // This neither starts an OS job nor fabricates a file/plane/quota token.
      source.snapshot(options.timeout);
      let attached = false, cancelled = false, remove: AbortSignal['removeEventListener'] | undefined;
      const abort = () => { cancelled = true; };
      try {
        try { if (options.signal) { const add = options.signal.addEventListener; remove = options.signal.removeEventListener; attached = true; add.call(options.signal, 'abort', abort, { once: true }); } }
        catch { throw new MizarError('INVALID_ARGUMENT', 'Invalid pixel signal'); }
        source.assertActive();
        if (cancelled || options.signal?.aborted) throw new MizarError('CANCELLED', 'Pixel cancelled');
        if (Date.now() >= started + options.timeout) throw new MizarError('TIMEOUT', 'Pixel timeout');
        throw new MizarError('UNSUPPORTED', 'No native Canvas RGBA on WeChat');
      } finally { if (attached) { try { remove!.call(options.signal, 'abort', abort); } catch {} } }
    },
  };
}
