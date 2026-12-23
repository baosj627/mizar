// Prefix filtering and verified deletion reuse the original MMKV namespace
// boundary. Never call a backend's whole-store clear operation.
import { sandboxFields, sandboxFailure } from './sandbox-files.mjs';
import { storageInspectionOptions } from './storage-inspection.mjs';
const fail = () => { throw sandboxFailure('STORAGE_ERROR', 'Storage maintenance returned an invalid receipt'); };
export const storageMaintenanceOptions = input => storageInspectionOptions(input, false);
export function storageClearResult(input) {
  let value; try { value = sandboxFields(input, ['removedCount', 'scope']); } catch { return fail(); }
  if (value.scope !== 'namespace' || !Number.isSafeInteger(value.removedCount) || value.removedCount < 0 || value.removedCount > 4096) fail();
  return { removedCount: value.removedCount, scope: 'namespace' };
}
export function storageBackendResult(input) {
  let value; try { value = sandboxFields(input, ['backend', 'scope', 'totalBytes', 'actualBytes']); } catch { return fail(); }
  if (value.backend !== 'mmkv' || value.scope !== 'shared-store' || !Number.isSafeInteger(value.totalBytes) || value.totalBytes < 0 || !Number.isSafeInteger(value.actualBytes) || value.actualBytes < 0 || value.actualBytes > value.totalBytes) fail();
  return { backend: 'mmkv', scope: 'shared-store', totalBytes: value.totalBytes, actualBytes: value.actualBytes };
}
