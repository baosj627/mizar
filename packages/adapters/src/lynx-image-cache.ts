import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { clearImageCacheOptions, imageCacheOperations, validateImageCacheCapabilities, validateImageCacheClear } from '../../core/src/image-cache.ts';
import type { ImageCachePort } from '../../core/src/image-cache.ts';
import type { MizarRuntimeBridge } from './shared.ts';

// Tokens retire only on the physical native callback. Timeouts/disposal never
// permit another clear to race an unknown still-running SDK clear.
const pending = new Set<object>();
export function createLynxImageCache(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>): ImageCachePort & { capabilities(): Record<typeof imageCacheOperations[number], boolean>; dispose(): void } {
  let disposed = false;
  const declared = (operation: typeof imageCacheOperations[number]) => !disposed && typeof bridge?.invoke === 'function' && operations.has('getImageCacheCapabilities') && operations.has(operation);
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Original renderer image-cache port retired'); };
  const invoke = async (operation: typeof imageCacheOperations[number], input: object = {}): Promise<unknown> => {
    active(); let readyTimer: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([ready, new Promise<void>((_resolve, reject) => { readyTimer = setTimeout(() => reject(new MizarError('TIMEOUT', 'Renderer cache readiness timed out')), 5000); })]); } finally { clearTimeout(readyTimer); }
    active(); if (!declared(operation)) throw new MizarError('UNSUPPORTED', 'Old host has no exact renderer image-cache contract');
    if (pending.size >= 4) throw new MizarError('RESOURCE_EXHAUSTED', 'Physical renderer cache acknowledgments are exhausted');
    const token = {}; pending.add(token);
    return new Promise((resolve, reject) => {
      let delivered = false, physical = false;
      const timer = setTimeout(() => { if (delivered) return; delivered = true; reject(new MizarError('TIMEOUT', 'Actual renderer cache work may still be running; do not retry blindly')); }, 10000);
      try { bridge!.invoke!(operation, JSON.stringify(input), packet => {
        if (physical) return;
        let value: unknown, error: MizarError | undefined;
        try {
          const raw = sandboxFields(packet, ['data', 'error']);
          if (raw.error !== null && raw.error !== undefined) {
            const failure = sandboxFields(raw.error, ['code', 'message']);
            if (typeof failure.code !== 'string' || typeof failure.message !== 'string') throw 0;
            error = new MizarError(['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED'].includes(failure.code) ? failure.code as 'CANCELLED' : 'SYSTEM_ERROR', 'Actual renderer cache operation failed');
          } else {
            // Pinned PrimJS4.1.1 has the prototype intrinsic, not ES2022 Object.hasOwn.
            // This preserves the exact own-data contract without a polyfill.
            if (!Object.prototype.hasOwnProperty.call(raw, 'data')) throw 0;
            value = operation === 'getImageCacheCapabilities' ? validateImageCacheCapabilities(raw.data) : operation === 'clearImageCache' ? validateImageCacheClear(raw.data, clearImageCacheOptions(input)) : raw.data;
          }
          physical = true; pending.delete(token);
        } catch { error = new MizarError('SYSTEM_ERROR', 'Malformed renderer cache acknowledgment; physical state is unknown'); }
        if (delivered) return; delivered = true; clearTimeout(timer);
        try { active(); if (error) reject(error); else resolve(value); } catch (retired) { reject(retired); }
      }); } catch { if (!delivered) { delivered = true; clearTimeout(timer); reject(new MizarError('SYSTEM_ERROR', 'Renderer cache dispatch failed; physical completion is unknown')); } }
    });
  };
  return { capabilities: () => Object.fromEntries(imageCacheOperations.map(name => [name, declared(name)])) as Record<typeof imageCacheOperations[number], boolean>, getImageCacheCapabilities: () => invoke('getImageCacheCapabilities'), getImageCacheInfo: () => invoke('getImageCacheInfo'), clearImageCache: input => invoke('clearImageCache', clearImageCacheOptions(input)), dispose() { disposed = true; } };
}
