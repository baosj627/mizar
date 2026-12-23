import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import { storageInspectionNamespace } from './storage-inspection.mjs';
import { serializePortableJson } from './portable-json.ts';
import type { MizarAdapter, MizarErrorCode } from './types.ts';
export interface SecureStorageAPI {
  getSecureStorage<T = unknown>(key: string): Promise<T | null>;
  setSecureStorage(key: string, value: unknown): Promise<void>;
  removeSecureStorage(key: string): Promise<{ removed: boolean }>;
  clearSecureStorage(): Promise<{ removedCount: number; scope: 'namespace' }>;
}
export interface SecureStoragePort {
  getSecureStorage(options: { namespace: string; key: string }): Promise<{ valueJson: string | null }>;
  setSecureStorage(options: { namespace: string; key: string; valueJson: string }): Promise<null>;
  removeSecureStorage(options: { namespace: string; key: string }): Promise<{ removed: boolean }>;
  clearSecureStorage(options: { namespace: string }): Promise<{ removedCount: number; scope: 'namespace' }>;
}
export const secureStorageOperations = ['getSecureStorage', 'setSecureStorage', 'removeSecureStorage', 'clearSecureStorage'] as const;
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Secure storage needs a valid nonempty key of at most 256 UTF-8 bytes');
const bad = () => new MizarError('STORAGE_ERROR', 'Invalid protected storage receipt; existing data was not cleared');
function logicalKey(input: unknown): string {
  if (typeof input !== 'string' || !input.trim() || input.length > 256) throw invalid();
  try { if (sandboxUtf8Size(input) > 256) throw invalid(); } catch { throw invalid(); }
  return input;
}
function serialize(input: unknown) { return serializePortableJson(input, { bytes: 4096, nodes: 1024, depth: 16, operation: 'setSecureStorage' }); }
function receipt(input: unknown, fields: string[]) { try { return sandboxFields(input, fields); } catch { throw bad(); } }
async function protectedCall<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) {
    const field = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined;
    const allowed = ['INVALID_ARGUMENT', 'STORAGE_ERROR', 'SYSTEM_ERROR', 'RESOURCE_EXHAUSTED', 'TIMEOUT', 'CANCELLED', 'UNSUPPORTED', 'PERMISSION_DENIED'];
    const code = field && 'value' in field && allowed.includes(field.value) ? field.value as MizarErrorCode : 'STORAGE_ERROR';
    // Provider errors/cause/stack may carry plaintext or private OS paths.
    throw new MizarError(code, 'Protected storage operation did not complete; no plaintext fallback');
  }
}
export function createSecureStorageAPI(adapter: MizarAdapter | undefined, namespace: string, run: <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>): SecureStorageAPI {
  storageInspectionNamespace(namespace);
  const unavailable = () => new MizarError('UNSUPPORTED', 'OS-protected secure storage is unavailable; no plaintext fallback');
  return {
    async getSecureStorage<T>(input: string) {
      const key = logicalKey(input);
      return run('getSecureStorage', 'STORAGE_ERROR', async () => {
        if (!adapter?.getSecureStorage) throw unavailable();
        const data = receipt(await protectedCall(() => adapter.getSecureStorage!({ namespace, key })), ['valueJson']);
        if (data.valueJson === null) return null;
        if (typeof data.valueJson !== 'string' || data.valueJson.length > 4096) throw bad();
        let value: unknown;
        try { if (sandboxUtf8Size(data.valueJson) > 4096) throw bad(); value = JSON.parse(data.valueJson); serialize(value); } catch { throw bad(); }
        return value as T;
      });
    },
    async setSecureStorage(input, value) {
      const key = logicalKey(input), valueJson = serialize(value);
      return run('setSecureStorage', 'STORAGE_ERROR', async () => {
        if (!adapter?.setSecureStorage) throw unavailable();
        if (await protectedCall(() => adapter.setSecureStorage!({ namespace, key, valueJson })) !== null) throw bad();
      });
    },
    async removeSecureStorage(input) {
      const key = logicalKey(input);
      return run('removeSecureStorage', 'STORAGE_ERROR', async () => {
        if (!adapter?.removeSecureStorage) throw unavailable();
        const data = receipt(await protectedCall(() => adapter.removeSecureStorage!({ namespace, key })), ['removed']);
        if (typeof data.removed !== 'boolean') throw bad();
        return { removed: data.removed };
      });
    },
    clearSecureStorage: () => run('clearSecureStorage', 'STORAGE_ERROR', async () => {
      if (!adapter?.clearSecureStorage) throw unavailable();
      const data = receipt(await protectedCall(() => adapter.clearSecureStorage!({ namespace })), ['removedCount', 'scope']);
      if (data.scope !== 'namespace' || !Number.isInteger(data.removedCount) || Number(data.removedCount) < 0 || Number(data.removedCount) > 64) throw bad();
      return { removedCount: data.removedCount as number, scope: 'namespace' };
    }),
  };
}
