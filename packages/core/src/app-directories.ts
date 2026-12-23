import { MizarError } from './errors.ts';
import { sandboxFields, sandboxPath, sandboxUtf8Size } from './sandbox-files.mjs';
import { storageInspectionNamespace } from './storage-inspection.mjs';
import type { MizarAdapter, MizarErrorCode, ManagedFile } from './types.ts';

export interface AppDirectories {
  sandbox: { directory: 'sandbox'; representation: 'logical-records'; scope: 'namespace'; persistent: true; rootPath: null };
  cache: { directory: 'cache'; representation: 'managed-files'; scope: 'runtime'; persistent: false; rootPath: null };
}
export type ResolveFilePathOptions = { directory: 'sandbox'; path: string } | { directory: 'cache'; fileId: string };
export type ResolvedFilePath = { directory: 'sandbox'; representation: 'logical-records'; path: string; byteUrl: null }
  | { directory: 'cache'; representation: 'managed-files'; file: ManagedFile };
export interface AppDirectoriesAPI {
  getAppDirectories(): Promise<AppDirectories>;
  resolveFilePath(options: ResolveFilePathOptions): Promise<ResolvedFilePath>;
}
export interface AppDirectoriesPort {
  getAppDirectories?(options: { namespace: string }): Promise<unknown>;
  /** Validates a borrowed runtime-owned file. Does not create another lease or file. */
  resolveManagedFile?(options: { fileId: string }): Promise<unknown>;
}
export const appDirectoryOperations = ['getAppDirectories', 'resolveFilePath'] as const;
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
function fields(value: unknown, keys: string[], code: MizarErrorCode) {
  try { return sandboxFields(value, keys); } catch { throw new MizarError(code, 'Invalid application directory fields'); }
}
function text(value: unknown, limit: number, code: MizarErrorCode): string {
  try { if (typeof value !== 'string' || !value || /[\u0000-\u001f\u007f]/.test(value) || sandboxUtf8Size(value) > limit) throw 0; return value; }
  catch { throw new MizarError(code, 'Invalid owned file locator'); }
}
export function validateAppDirectories(value: unknown): AppDirectories {
  const raw = fields(value, ['sandbox', 'cache'], 'STORAGE_ERROR');
  const sandbox = fields(raw.sandbox, ['directory', 'representation', 'scope', 'persistent', 'rootPath'], 'STORAGE_ERROR');
  const cache = fields(raw.cache, ['directory', 'representation', 'scope', 'persistent', 'rootPath'], 'STORAGE_ERROR');
  if (sandbox.directory !== 'sandbox' || sandbox.representation !== 'logical-records' || sandbox.scope !== 'namespace' || sandbox.persistent !== true || sandbox.rootPath !== null
    || cache.directory !== 'cache' || cache.representation !== 'managed-files' || cache.scope !== 'runtime' || cache.persistent !== false || cache.rootPath !== null) throw new MizarError('STORAGE_ERROR', 'Application directory provider changed its storage boundary');
  return { sandbox: { directory: 'sandbox', representation: 'logical-records', scope: 'namespace', persistent: true, rootPath: null }, cache: { directory: 'cache', representation: 'managed-files', scope: 'runtime', persistent: false, rootPath: null } };
}
export function validateResolvedManagedFile(value: unknown, expectedId: string): ManagedFile {
  const raw = fields(value, ['id', 'path', 'size'], 'MEDIA_ERROR');
  if (text(raw.id, 256, 'MEDIA_ERROR') !== expectedId || !Number.isSafeInteger(raw.size) || Number(raw.size) < 0 || Number(raw.size) > 268435456) throw new MizarError('MEDIA_ERROR', 'Owned file resolution changed identity or byte count');
  return { id: expectedId, path: text(raw.path, 8192, 'MEDIA_ERROR'), size: raw.size as number };
}
export function createAppDirectoriesAPI(adapter: MizarAdapter | undefined, namespace: string, run: Runner, assertActive: () => void): AppDirectoriesAPI {
  storageInspectionNamespace(namespace);
  const unavailable = () => new MizarError('UNSUPPORTED', 'This target has no verified application directory backend');
  const provider = async (work: () => Promise<unknown>) => { try { return await work(); } catch (error) { const d = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; const code = d && 'value' in d && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'STORAGE_ERROR'].includes(d.value) ? d.value as MizarErrorCode : 'STORAGE_ERROR'; throw new MizarError(code, 'Application directory resolution did not complete'); } };
  const read = async () => { if (!adapter?.getAppDirectories) throw unavailable(); const raw = await provider(() => adapter.getAppDirectories!({ namespace })); assertActive(); return validateAppDirectories(raw); };
  return {
    getAppDirectories: () => run('getAppDirectories', 'STORAGE_ERROR', read),
    async resolveFilePath(input) {
      assertActive(); const raw = fields(input, ['directory', 'path', 'fileId'], 'INVALID_ARGUMENT');
      let path: string | undefined, fileId: string | undefined;
      if (raw.directory === 'sandbox' && Object.keys(raw).length === 2 && Object.prototype.hasOwnProperty.call(raw, 'path')) {
        try { path = sandboxPath(raw.path); } catch { throw new MizarError('INVALID_ARGUMENT', 'Resolution requires a relative sandbox path'); }
      } else if (raw.directory === 'cache' && Object.keys(raw).length === 2 && Object.prototype.hasOwnProperty.call(raw, 'fileId')) fileId = text(raw.fileId, 256, 'INVALID_ARGUMENT');
      else throw new MizarError('INVALID_ARGUMENT', 'Choose one sandbox path or one owned cache file');
      return run('resolveFilePath', 'MEDIA_ERROR', async () => {
        // No physical .mzfile URL is exposed. A logical locator is not an existence receipt.
        await read(); assertActive();
        if (path !== undefined) return { directory: 'sandbox', representation: 'logical-records', path, byteUrl: null };
        if (!adapter?.resolveManagedFile) throw unavailable();
        const value = await provider(() => adapter.resolveManagedFile!({ fileId: fileId! })); assertActive();
        return { directory: 'cache', representation: 'managed-files', file: validateResolvedManagedFile(value, fileId!) };
      });
    },
  };
}
