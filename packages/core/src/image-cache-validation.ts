import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { MizarErrorCode } from './types.ts';
export type ImageCacheSource = 'android-fresco' | 'ios-sdwebimage' | 'harmony-imageknife';
export type ImageCacheTarget = 'memory' | 'disk' | 'all';
export interface ImageCacheCapabilities { version: 1; source: ImageCacheSource; scope: 'renderer-process'; shared: true; memoryInfo: boolean; memoryClear: boolean; diskInfo: boolean; diskClear: boolean; reason: 'ready' | 'renderer-not-initialized' | 'custom-renderer-cache' | 'no-public-renderer-cache-port' }
/** SDK cache accounting, not process RSS, managed files or an atomic snapshot. */
export interface ImageCacheStats { supported: boolean; bytes: number | null; entries: number | null }
export interface ImageCacheInfo { version: 1; source: ImageCacheSource; scope: 'renderer-process'; shared: true; memory: ImageCacheStats; disk: ImageCacheStats; accounting: 'sdk-statistics'; timestamp: number }
export interface ClearImageCacheOptions { target: ImageCacheTarget; acceptSharedEffect: true }
/** Actual SDK completion does not revoke displayed references or prevent refill. */
export interface ClearImageCacheReceipt { version: 1; source: ImageCacheSource; scope: 'renderer-process'; shared: true; target: ImageCacheTarget; completion: 'sdk-completed'; concurrentRefillPossible: true }
export interface ImageCachePort { getImageCacheCapabilities?(): Promise<unknown>; getImageCacheInfo?(): Promise<unknown>; clearImageCache?(options: ClearImageCacheOptions): Promise<unknown> }
export interface ImageCacheAPI { getImageCacheCapabilities(): Promise<ImageCacheCapabilities>; getImageCacheInfo(): Promise<ImageCacheInfo>; clearImageCache(options: ClearImageCacheOptions): Promise<ClearImageCacheReceipt> }
export const imageCacheOperations = ['getImageCacheCapabilities', 'getImageCacheInfo', 'clearImageCache'] as const;
const issue = (code: MizarErrorCode, message = 'Invalid actual renderer image-cache receipt'): never => { throw new MizarError(code, message); };
function fields(input: unknown, allowed: string[], code: MizarErrorCode): Record<string, unknown> { try { if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw 0; return sandboxFields(input, allowed); } catch { return issue(code); } }
function common(raw: Record<string, unknown>, expected?: ImageCacheSource): ImageCacheSource { if (raw.version !== 1 || raw.scope !== 'renderer-process' || raw.shared !== true || !['android-fresco', 'ios-sdwebimage', 'harmony-imageknife'].includes(raw.source as string) || expected && raw.source !== expected) issue('SYSTEM_ERROR'); return raw.source as ImageCacheSource; }
export function validateImageCacheCapabilities(input: unknown): ImageCacheCapabilities {
  const raw = fields(input, ['version', 'source', 'scope', 'shared', 'memoryInfo', 'memoryClear', 'diskInfo', 'diskClear', 'reason'], 'SYSTEM_ERROR'), source = common(raw);
  for (const key of ['memoryInfo', 'memoryClear', 'diskInfo', 'diskClear']) if (typeof raw[key] !== 'boolean') issue('SYSTEM_ERROR');
  if (!['ready', 'renderer-not-initialized', 'custom-renderer-cache', 'no-public-renderer-cache-port'].includes(raw.reason as string) || raw.reason !== 'ready' && [raw.memoryInfo, raw.memoryClear, raw.diskInfo, raw.diskClear].some(Boolean)) issue('SYSTEM_ERROR');
  return { version: 1, source, scope: 'renderer-process', shared: true, memoryInfo: raw.memoryInfo as boolean, memoryClear: raw.memoryClear as boolean, diskInfo: raw.diskInfo as boolean, diskClear: raw.diskClear as boolean, reason: raw.reason as ImageCacheCapabilities['reason'] };
}
export function clearImageCacheOptions(input: unknown): Readonly<ClearImageCacheOptions> {
  const raw = fields(input, ['target', 'acceptSharedEffect'], 'INVALID_ARGUMENT');
  if (!['memory', 'disk', 'all'].includes(raw.target as string) || raw.acceptSharedEffect !== true) issue('INVALID_ARGUMENT', 'Explicit target and acceptSharedEffect:true are required for a process-shared renderer cache');
  return Object.freeze({ target: raw.target as ImageCacheTarget, acceptSharedEffect: true });
}
function stats(input: unknown, supported: boolean): ImageCacheStats {
  const raw = fields(input, ['supported', 'bytes', 'entries'], 'SYSTEM_ERROR');
  if (raw.supported !== supported || !supported && (raw.bytes !== null || raw.entries !== null)) issue('SYSTEM_ERROR');
  for (const key of ['bytes', 'entries']) if (raw[key] !== null && (!Number.isSafeInteger(raw[key]) || Number(raw[key]) < 0)) issue('SYSTEM_ERROR');
  return { supported, bytes: raw.bytes as number | null, entries: raw.entries as number | null };
}
export function validateImageCacheInfo(input: unknown, capabilities: ImageCacheCapabilities): ImageCacheInfo {
  const raw = fields(input, ['version', 'source', 'scope', 'shared', 'memory', 'disk', 'accounting', 'timestamp'], 'SYSTEM_ERROR'), source = common(raw, capabilities.source);
  if (raw.accounting !== 'sdk-statistics' || !Number.isSafeInteger(raw.timestamp) || Number(raw.timestamp) < 0) issue('SYSTEM_ERROR');
  return { version: 1, source, scope: 'renderer-process', shared: true, memory: stats(raw.memory, capabilities.memoryInfo), disk: stats(raw.disk, capabilities.diskInfo), accounting: 'sdk-statistics', timestamp: raw.timestamp as number };
}
export function validateImageCacheClear(input: unknown, expected: ClearImageCacheOptions, source?: ImageCacheSource): ClearImageCacheReceipt {
  const raw = fields(input, ['version', 'source', 'scope', 'shared', 'target', 'completion', 'concurrentRefillPossible'], 'SYSTEM_ERROR'), backend = common(raw, source);
  if (raw.target !== expected.target || raw.completion !== 'sdk-completed' || raw.concurrentRefillPossible !== true) issue('SYSTEM_ERROR', 'No actual requested SDK image-cache clear completion');
  return { version: 1, source: backend, scope: 'renderer-process', shared: true, target: expected.target, completion: 'sdk-completed', concurrentRefillPossible: true };
}
