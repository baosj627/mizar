import { MizarError } from './errors.ts';
import { sandboxFields, sandboxPath, sandboxNamespace, sandboxEncodeUtf8, sandboxDecodeUtf8, sandboxBase64Size, sandboxInfo, sandboxRecord, sandboxTransferFields, sandboxExistsResult, SANDBOX_TOTAL_BYTES } from './sandbox-files.mjs';
import {sandboxDirectoryResult} from './sandbox-directories.mjs';
import type { MizarAdapter, MizarErrorCode, SandboxAPI, SandboxOperation, SandboxFileInfo } from './types.ts';
export function sandboxMizarError(error: unknown, operation: string) {
  if (error instanceof MizarError) return error;
  const value = error as {code?: string; message?: string; errMsg?: string} | undefined;
  const code = ['INVALID_ARGUMENT', 'RESOURCE_EXHAUSTED', 'STORAGE_ERROR', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT'].includes(value?.code ?? '') ? value!.code as MizarErrorCode : 'STORAGE_ERROR';
  return new MizarError(code, value?.message ?? value?.errMsg ?? 'Sandbox file operation failed', { operation, cause: error });
}
export function createSandboxAPI(adapter: MizarAdapter | undefined, namespace: string, run: <T>(operation: string, code: 'STORAGE_ERROR', work: () => Promise<T>) => Promise<T>): SandboxAPI {
  async function invoke(operation: SandboxOperation, input: unknown = {}) {
    try {
      const writing = operation === 'writeFile' || operation === 'appendFile';
      const transferring = operation === 'copyFile' || operation === 'renameFile';
      const value = sandboxFields(input, transferring ? ['sourcePath','destinationPath','overwrite'] : operation === 'listFiles' ? [] : writing ? ['path', 'data', 'encoding'] : operation === 'readFile' ? ['path', 'encoding'] : ['path']);
      const transfer = transferring ? sandboxTransferFields(value) : undefined;
      const path = transferring || operation === 'listFiles'||operation==='listDirectory'&&value.path===undefined ? undefined : sandboxPath(value.path);
      const encoding = value.encoding === undefined ? 'utf8' : value.encoding;
      if (!['utf8', 'base64'].includes(encoding)) throw new MizarError('INVALID_ARGUMENT', 'Invalid file encoding');
      let data: string | undefined;
      if (writing) { data = encoding === 'utf8' ? sandboxEncodeUtf8(value.data) : value.data; sandboxBase64Size(data); }
      const payload = { namespace: sandboxNamespace(namespace), ...(transfer ?? {}), ...(path === undefined ? {} : { path }), ...(writing || operation === 'readFile' ? { encoding: 'base64' as const } : {}), ...(data === undefined ? {} : { data }) };
      return await run(operation, 'STORAGE_ERROR', async () => {
        try {
        // Bridge adapters wait for their asynchronous explicit handshake inside
        // the method. A pre-handshake capability snapshot must not race calls.
        if (typeof adapter?.[operation] !== 'function') throw new MizarError('UNSUPPORTED', `${operation} is not supported`);
        const result = await (adapter[operation] as (payload: unknown) => Promise<any>)(payload);
        if(operation==='fileExists')return sandboxExistsResult(result);
        if(['createDirectory','listDirectory','removeDirectory'].includes(operation))return sandboxDirectoryResult(operation,result,path);
        if (operation === 'removeFile') { if (typeof result?.removed !== 'boolean') throw new MizarError('STORAGE_ERROR', 'Invalid removeFile receipt'); return { removed: result.removed }; }
        if (operation === 'listFiles') {
          if (!Array.isArray(result?.files) || result.files.length > 128) throw new MizarError('STORAGE_ERROR', 'Invalid sandbox listing');
          const files: SandboxFileInfo[] = result.files.map(sandboxInfo);
          if (new Set(files.map(file => file.path)).size !== files.length || files.reduce((sum, file) => sum + file.size, 0) > SANDBOX_TOTAL_BYTES) throw new MizarError('STORAGE_ERROR', 'Invalid sandbox listing quota');
          files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0); return { files };
        }
        const info = sandboxInfo(result);
        if (info.path !== (transfer?.destinationPath ?? path) || operation === 'writeFile' && info.size !== sandboxBase64Size(data) || operation === 'appendFile' && info.size < sandboxBase64Size(data)) throw new MizarError('STORAGE_ERROR', 'Sandbox receipt differs from request');
        if (operation === 'readFile') {
          const record = sandboxRecord(result);
          if (result.encoding !== 'base64') throw new MizarError('STORAGE_ERROR', 'Invalid sandbox wire encoding');
          return { ...info, data: encoding === 'utf8' ? sandboxDecodeUtf8(record.data) : record.data, encoding };
        }
        return info;
        } catch (error) { throw sandboxMizarError(error, operation); }
      });
    } catch (error) { throw sandboxMizarError(error, operation); }
  }
  return { writeFile: options => invoke('writeFile', options), appendFile: options => invoke('appendFile', options), readFile: options => invoke('readFile', options), getFileInfo: options => invoke('getFileInfo', options), listFiles: () => invoke('listFiles'), removeFile: options => invoke('removeFile', options),createDirectory: options=>invoke('createDirectory',options),listDirectory: options=>invoke('listDirectory',options),removeDirectory: options=>invoke('removeDirectory',options),fileExists: options=>invoke('fileExists',options),copyFile: options=>invoke('copyFile',options),renameFile: options=>invoke('renameFile',options) } as SandboxAPI;
}
