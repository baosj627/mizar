import type { MizarAdapter, StorageInspectionAPI, MizarErrorCode } from './types.ts';
import { MizarError } from './errors.ts';
import { sandboxMizarError } from './sandbox.ts';
import { storageInspectionNamespace, storageInspectionResult } from './storage-inspection.mjs';
export function createStorageInspectionAPI(adapter: MizarAdapter | undefined, namespace: string,
  run: <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>): Pick<StorageInspectionAPI, 'getStorageKeys' | 'getStorageInfo' | 'flushStorage'> {
  const inspect = (operation: 'getStorageKeys' | 'getStorageInfo', includeValues: boolean) => run(operation, 'STORAGE_ERROR', async () => {
    if (!adapter?.inspectStorage) throw new MizarError('UNSUPPORTED', 'Storage inspection is unavailable', { operation });
    try {
      storageInspectionNamespace(namespace);
      const result = await adapter.inspectStorage({ namespace, includeValues });
      return storageInspectionResult(result, namespace, includeValues);
    } catch (error) { throw sandboxMizarError(error, operation); }
  });
  return {
    async getStorageKeys() { const { keys } = await inspect('getStorageKeys', false); return { keys }; },
    getStorageInfo() { return inspect('getStorageInfo', true); },
    flushStorage() { return run('flushStorage', 'STORAGE_ERROR', async () => {
      if (!adapter?.flushStorage) throw new MizarError('UNSUPPORTED', 'Storage sync is unavailable');
      try { storageInspectionNamespace(namespace); await adapter.flushStorage({ namespace }); }
      catch (error) { throw sandboxMizarError(error, 'flushStorage'); }
    }); },
  };
}
