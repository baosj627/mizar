import { MizarError } from '../../packages/core/src/errors.ts';
import { clearImageCacheOptions } from '../../packages/core/src/image-cache-validation.ts';
import type { ImageCacheAPI, ImageCachePort } from '../../packages/core/src/image-cache-validation.ts';
import type { MizarErrorCode } from '../../packages/core/src/types.ts';
export * from '../../packages/core/src/image-cache-validation.ts';
const unavailable = (): never => { throw new MizarError('UNSUPPORTED', 'WeChat does not expose its renderer image-cache accounting or clear port'); };
/** Never replace native renderer cache with storage, files or wx request cache. */
export function createTaroImageCacheUnsupported(): ImageCachePort { return { getImageCacheCapabilities: async () => unavailable(), getImageCacheInfo: async () => unavailable(), clearImageCache: async input => { clearImageCacheOptions(input); return unavailable(); } }; }
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
/** Exact aliased factory; never consumes a fake mini-program/native provider. */
export function createImageCacheAPI(_port: ImageCachePort | undefined, run: Runner, assertActive: () => void): ImageCacheAPI { return {
  getImageCacheCapabilities: () => run('getImageCacheCapabilities', 'SYSTEM_ERROR', () => { assertActive(); return unavailable(); }),
  getImageCacheInfo: () => run('getImageCacheInfo', 'SYSTEM_ERROR', () => { assertActive(); return unavailable(); }),
  async clearImageCache(input) { assertActive(); clearImageCacheOptions(input); return run('clearImageCache', 'SYSTEM_ERROR', () => { assertActive(); return unavailable(); }); },
}; }
