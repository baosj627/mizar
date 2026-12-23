import { MizarError } from './errors.ts';
import { sandboxMizarError } from './sandbox.ts';
import { storageInspectionNamespace } from './storage-inspection.mjs';
import { storageClearResult, storageBackendResult } from './storage-maintenance.mjs';
import type { MizarErrorCode } from './types.ts';
type Port = {clearStorage?: (input:{namespace:string}) => Promise<unknown>; trimStorage?: (input:{namespace:string}) => Promise<unknown>; getStorageBackendInfo?: (input:{namespace:string}) => Promise<unknown>};
export function createStorageMaintenanceAPI(adapter: Port | undefined, namespace: string,
  run: <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>) {
  const call = (operation: keyof Port, validate: (input:unknown) => unknown) => run(operation, 'STORAGE_ERROR', async () => {
    if (!adapter?.[operation]) throw new MizarError('UNSUPPORTED', 'Storage maintenance is unavailable', {operation});
    try { storageInspectionNamespace(namespace); return validate(await adapter[operation]!({namespace})); }
    catch (error) { throw sandboxMizarError(error, operation); }
  });
  return {
    clearStorage: () => call('clearStorage', storageClearResult) as Promise<ReturnType<typeof storageClearResult>>,
    trimStorage: () => call('trimStorage', storageBackendResult) as Promise<ReturnType<typeof storageBackendResult>>,
    getStorageBackendInfo: () => call('getStorageBackendInfo', storageBackendResult) as Promise<ReturnType<typeof storageBackendResult>>,
  };
}
