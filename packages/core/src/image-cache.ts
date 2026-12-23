import { MizarError } from './errors.ts';
import type { MizarErrorCode } from './types.ts';
import { clearImageCacheOptions, validateImageCacheCapabilities, validateImageCacheInfo, validateImageCacheClear } from './image-cache-validation.ts';
import type { ImageCacheAPI, ImageCachePort } from './image-cache-validation.ts';
export * from './image-cache-validation.ts';
const issue = (code: MizarErrorCode, message: string): never => { throw new MizarError(code, message); };
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
async function provider<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) {
    let code: MizarErrorCode = 'SYSTEM_ERROR';
    try { const descriptor = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; if (descriptor && 'value' in descriptor && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED', 'SYSTEM_ERROR'].includes(descriptor.value)) code = descriptor.value; } catch {}
    return issue(code, 'Renderer image-cache operation did not complete; a dispatched clear is not rolled back');
  }
}
/** No business-file scans, automatic clears, guessed browser cache or retries. */
export function createImageCacheAPI(port: ImageCachePort | undefined, run: Runner, assertActive: () => void): ImageCacheAPI {
  const capabilities = async () => { assertActive(); if (!port?.getImageCacheCapabilities) issue('UNSUPPORTED', 'No actual renderer image-cache port'); const raw = await provider(() => port!.getImageCacheCapabilities!()); assertActive(); return validateImageCacheCapabilities(raw); };
  return {
    getImageCacheCapabilities: () => run('getImageCacheCapabilities', 'SYSTEM_ERROR', capabilities),
    getImageCacheInfo: () => run('getImageCacheInfo', 'SYSTEM_ERROR', async () => { const caps = await capabilities(); if (!port?.getImageCacheInfo || !caps.memoryInfo && !caps.diskInfo) issue('UNSUPPORTED', 'Renderer exposes no public cache accounting'); const raw = await provider(() => port!.getImageCacheInfo!()); assertActive(); return validateImageCacheInfo(raw, caps); }),
    async clearImageCache(input) { assertActive(); const expected = clearImageCacheOptions(input); return run('clearImageCache', 'SYSTEM_ERROR', async () => { const caps = await capabilities(); if (!port?.clearImageCache || expected.target !== 'disk' && !caps.memoryClear || expected.target !== 'memory' && !caps.diskClear) issue('UNSUPPORTED', 'Requested renderer cache has no real clear port'); const raw = await provider(() => port!.clearImageCache!(expected)); assertActive(); return validateImageCacheClear(raw, expected, caps.source); }); },
  };
}
