import { MizarError } from './errors.ts';
import { sandboxFields, sandboxPath, sandboxBase64Size, sandboxUtf8Size } from './sandbox-files.mjs';
import type { AdapterCapabilities, MizarAdapter, MizarErrorCode, SandboxAPI, SandboxFileInfo, ManagedFile } from './types.ts';
export interface ManagedFileWritePort { writeManagedFile?(options: { data: string; encoding: 'base64' }): Promise<unknown> }
export interface SaveManagedFileOptions { fileId: string; path: string }
export interface FileConversionAPI {
  /** Copies owned bytes into this app's persistent logical sandbox path, replacing that path. */
  saveManagedFile(options: SaveManagedFileOptions): Promise<SandboxFileInfo>;
  loadSandboxFile(options: { path: string }): Promise<ManagedFile>;
  getFileConversionCapabilities(): { saveManagedFile: boolean; loadSandboxFile: boolean; maxBytes: number | null };
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
const LIMIT = 2097152;
export function createFileConversionAPI(adapter: MizarAdapter | undefined, sandbox: SandboxAPI, run: Runner, assertActive: () => void,
  readCapabilities: () => AdapterCapabilities | undefined = () => adapter?.getCapabilities?.()): FileConversionAPI {
  return {
    getFileConversionCapabilities() { assertActive(); const declared = readCapabilities()?.fileConversion; const save = typeof adapter?.readManagedFile === 'function' && typeof adapter?.writeFile === 'function' && declared?.saveManagedFile === true, load = typeof adapter?.writeManagedFile === 'function' && typeof adapter?.readFile === 'function' && typeof adapter?.releaseFiles === 'function' && declared?.loadSandboxFile === true; return { saveManagedFile: save, loadSandboxFile: load, maxBytes: save || load ? LIMIT : null }; },
    async loadSandboxFile(input) {
      assertActive(); let path: string; try { path = sandboxPath(sandboxFields(input, ['path']).path); } catch { throw new MizarError('INVALID_ARGUMENT', 'Loading requires a relative sandbox path'); }
      return run('loadSandboxFile', 'MEDIA_ERROR', async () => {
        if (!adapter?.writeManagedFile || !adapter.readFile || !adapter.releaseFiles) throw new MizarError('UNSUPPORTED', 'This target cannot register sandbox bytes as an owned temporary file');
        const source = await sandbox.readFile({ path, encoding: 'base64' }); assertActive();
        let raw: unknown = await adapter.writeManagedFile({ data: source.data, encoding: 'base64' });
        try {
          assertActive(); const value = sandboxFields(raw, ['id', 'path', 'size']);
          if (typeof value.id !== 'string' || !value.id || sandboxUtf8Size(value.id) > 256 || typeof value.path !== 'string' || !value.path || sandboxUtf8Size(value.path) > 8192 || /[\u0000-\u001f\u007f]/.test(value.id + value.path) || value.size !== source.size) throw new MizarError('MEDIA_ERROR', 'The registered file receipt disagrees with sandbox bytes');
          return { id: value.id, path: value.path, size: source.size };
        } catch (error) {
          const id = raw && typeof raw === 'object' ? Object.getOwnPropertyDescriptor(raw, 'id') : undefined;
          if (id && 'value' in id && typeof id.value === 'string' && id.value && id.value.length <= 256) { try { await adapter.releaseFiles({ ids: [id.value] }); } catch { /* Native owner teardown also retains cleanup obligations. */ } }
          throw error;
        }
      });
    },
    async saveManagedFile(input) {
      assertActive(); let fileId: string, path: string;
      try { const value = sandboxFields(input, ['fileId', 'path']); if (typeof value.fileId !== 'string' || !value.fileId || sandboxUtf8Size(value.fileId) > 256 || /[\u0000-\u001f\u007f]/.test(value.fileId)) throw new Error(); fileId = value.fileId; path = sandboxPath(value.path); } catch { throw new MizarError('INVALID_ARGUMENT', 'Saving requires an owned fileId and a relative sandbox path'); }
      return run('saveManagedFile', 'STORAGE_ERROR', async () => {
        if (typeof adapter?.readManagedFile !== 'function' || typeof adapter.writeFile !== 'function') throw new MizarError('UNSUPPORTED', 'This target has no owned-file to sandbox conversion');
        let raw: unknown;
        try { raw = await adapter.readManagedFile({ fileId, maxBytes: LIMIT }); }
        catch (error) { const code = error instanceof MizarError ? error.code : (error as { code?: string })?.code; throw new MizarError(['UNSUPPORTED', 'CANCELLED', 'RESOURCE_EXHAUSTED', 'INVALID_ARGUMENT', 'TIMEOUT', 'PERMISSION_DENIED'].includes(code ?? '') ? code as MizarErrorCode : 'MEDIA_ERROR', 'The owned source file could not be read'); }
        assertActive(); let base64: string, size: number;
        try { const value = sandboxFields(raw, ['base64', 'size']); if (typeof value.base64 !== 'string' || !Number.isSafeInteger(value.size) || Number(value.size) < 0 || Number(value.size) > LIMIT || sandboxBase64Size(value.base64) !== value.size) throw new Error(); base64 = value.base64; size = value.size as number; } catch { throw new MizarError('MEDIA_ERROR', 'The owned-file read returned invalid bounded bytes'); }
        // Original namespaced writer/coordinator and quota. The source stays
        // borrowed; this copy does not release it or grant external access.
        const result = await sandbox.writeFile({ path, data: base64, encoding: 'base64' }); assertActive();
        if (result.size !== size || result.path !== path) throw new MizarError('STORAGE_ERROR', 'The saved sandbox receipt disagrees with source bytes');
        return result;
      });
    },
  };
}
