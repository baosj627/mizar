import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import type { MizarAdapter, MizarErrorCode } from './types.ts';
export interface ManagedFileCacheInfo { scope: 'runtime'; representation: 'owned-handles'; files: { id: string; size: number }[]; fileCount: number; totalBytes: number }
export interface ManagedFileCacheClearResult { scope: 'runtime'; releasedIds: string[]; physicalDeletion: 'deferred-for-active-leases' }
export interface ManagedFileCacheAPI {
  getManagedFileCacheInfo(): Promise<ManagedFileCacheInfo>;
  /** Explicit owned IDs only. Neither a disk scan nor removal of every app cache. */
  clearManagedFileCache(options: { ids: string[] }): Promise<ManagedFileCacheClearResult>;
}
export interface ManagedFileCachePort { getManagedFileCacheInfo?(): Promise<unknown>; clearManagedFileCache?(options: { ids: string[] }): Promise<unknown> }
function fields(value: unknown, allowed: string[], code: MizarErrorCode) { try { return sandboxFields(value, allowed); } catch { throw new MizarError(code, 'Invalid managed cache fields'); } }
function id(value: unknown, code: MizarErrorCode): string { try { if (typeof value !== 'string' || !value || sandboxUtf8Size(value) > 256 || /[\u0000-\u001f\u007f]/.test(value)) throw 0; return value; } catch { throw new MizarError(code, 'Invalid owned cache identity'); } }
function array(value: unknown, code: MizarErrorCode): unknown[] {
  try {
    if (!Array.isArray(value)) throw 0;
    const descriptor = Object.getOwnPropertyDescriptor(value, 'length'), length = descriptor && 'value' in descriptor ? descriptor.value : undefined;
    if (!Number.isSafeInteger(length) || length < 0 || length > 256 || Reflect.ownKeys(value).some(key => key !== 'length' && (typeof key !== 'string' || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= length))) throw 0;
    const result: unknown[] = [];
    for (let i = 0; i < length; i++) { const d = Object.getOwnPropertyDescriptor(value, String(i)); if (!d || !('value' in d)) throw 0; result.push(d.value); }
    return result;
  } catch { throw new MizarError(code, 'Cache lists must be bounded dense own arrays without getters'); }
}
export function managedCacheIds(input: unknown): string[] {
  const raw = fields(input, ['ids'], 'INVALID_ARGUMENT'), ids = array(raw.ids, 'INVALID_ARGUMENT').map(value => id(value, 'INVALID_ARGUMENT'));
  if (new Set(ids).size !== ids.length) throw new MizarError('INVALID_ARGUMENT', 'Cache release identities must be unique'); return ids;
}
export function validateManagedCacheInfo(value: unknown): ManagedFileCacheInfo {
  const raw = fields(value, ['scope', 'representation', 'files', 'fileCount', 'totalBytes'], 'MEDIA_ERROR');
  const files = array(raw.files, 'MEDIA_ERROR').map(value => { const file = fields(value, ['id', 'size'], 'MEDIA_ERROR'); if (!Number.isSafeInteger(file.size) || Number(file.size) < 0 || Number(file.size) > 268435456) throw new MizarError('MEDIA_ERROR', 'Invalid bounded cache byte count'); return { id: id(file.id, 'MEDIA_ERROR'), size: file.size as number }; });
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (raw.scope !== 'runtime' || raw.representation !== 'owned-handles' || raw.fileCount !== files.length || raw.totalBytes !== totalBytes || new Set(files.map(file => file.id)).size !== files.length) throw new MizarError('MEDIA_ERROR', 'Cache identity/footprint did not match real owned metadata');
  return { scope: 'runtime', representation: 'owned-handles', files, fileCount: files.length, totalBytes };
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
export function createManagedFileCacheAPI(adapter: MizarAdapter | undefined, run: Runner, assertActive: () => void): ManagedFileCacheAPI {
  async function source<T>(work: () => Promise<T>): Promise<T> { try { return await work(); } catch (error) { let code: MizarErrorCode = 'MEDIA_ERROR'; try { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; if (d && 'value' in d && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR'].includes(d.value)) code = d.value; } catch { /* Never expose source paths or causes. */ } throw new MizarError(code, 'Owned managed cache operation did not complete'); } }
  return {
    async getManagedFileCacheInfo() { assertActive(); return run('getManagedFileCacheInfo', 'MEDIA_ERROR', async () => { if (!adapter?.getManagedFileCacheInfo) throw new MizarError('UNSUPPORTED', 'No owned managed-cache backend'); const value = await source(() => adapter.getManagedFileCacheInfo!()); assertActive(); return validateManagedCacheInfo(value); }); },
    async clearManagedFileCache(input) {
      assertActive(); const ids = managedCacheIds(input);
      return run('clearManagedFileCache', 'MEDIA_ERROR', async () => {
        if (!adapter?.clearManagedFileCache) throw new MizarError('UNSUPPORTED', 'No owned managed-cache backend');
        const raw = fields(await source(() => adapter.clearManagedFileCache!({ ids })), ['scope', 'releasedIds', 'physicalDeletion'], 'MEDIA_ERROR'); assertActive();
        const released = array(raw.releasedIds, 'MEDIA_ERROR').map(value => id(value, 'MEDIA_ERROR'));
        if (raw.scope !== 'runtime' || raw.physicalDeletion !== 'deferred-for-active-leases' || released.length !== ids.length || released.some((value, index) => value !== ids[index])) throw new MizarError('MEDIA_ERROR', 'Managed-cache release did not confirm the requested owned handles');
        return { scope: 'runtime', releasedIds: released, physicalDeletion: 'deferred-for-active-leases' };
      });
    },
  };
}
