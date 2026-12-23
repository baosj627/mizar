import type { TaroRuntime } from './taro.ts';
import type { SandboxAdapterAPI, SandboxOperation } from '../../core/src/types.ts';
import { sandboxMizarError } from '../../core/src/sandbox.ts';
import { MizarError } from '../../core/src/errors.ts';
import { sandboxOperations, sandboxWire, sandboxFailure, sandboxRecord, sandboxInfo, sandboxQuota, sandboxBase64Size, sandboxAppendBase64, sandboxFields, sandboxFileExists, sandboxTransferRecord, SANDBOX_COUNT, SANDBOX_TOTAL_BYTES } from './sandbox-files.mjs';
import { sandboxHash } from './sandbox-hash.mjs';
import {sandboxDirectoryRecord,sandboxDirectoryListing,sandboxDirectoryEmpty} from './sandbox-directories.mjs';
// Shared across adapters, keyed by the actual private namespace directory.
const queues = new Map<string, Promise<unknown>>(); let sequence = 0;
export function createTaroSandboxFiles(taro: TaroRuntime) {
  const fs = taro.getFileSystemManager?.(), root = taro.env?.USER_DATA_PATH;
  const supported = !!root && !!fs && ['mkdir', 'readdir', 'stat', 'readFile', 'writeFile', 'rename', 'unlink'].every(name => typeof fs[name as keyof typeof fs] === 'function') && taro.canIUse?.('getFileSystemManager') === true;
  let disposed = false;
  const active = () => { if (disposed) throw sandboxFailure('CANCELLED', 'Sandbox owner disposed'); };
  function call(method: string, options: Record<string, unknown>): Promise<any> {
    return new Promise((resolve, reject) => (fs![method as keyof typeof fs] as Function).call(fs, { ...options, success: resolve, fail: reject }));
  }
  const missing = (error: any) => /(?:no such file|not exist|ENOENT)/i.test(String(error?.errMsg ?? error?.message ?? ''));
  async function directory(path: string) {
    try { const result = await call('stat', { path }); if (!result.stats?.isDirectory()) throw sandboxFailure('STORAGE_ERROR', 'Sandbox namespace is not a directory'); }
    catch (error) { if (!missing(error)) throw error; await call('mkdir', { dirPath: path, recursive: true }); }
  }
  async function records(directory: string) {
    const result = await call('readdir', { dirPath: directory });
    if (!Array.isArray(result.files) || result.files.length > 512) throw sandboxFailure('STORAGE_ERROR', 'Invalid sandbox directory');
    const entries: {path:string;size:number;lastModified:number;data:string}[] = [], directories: {path:string;size:number;lastModified:number;data:string}[] = [];
    for (const name of result.files) {
      if (typeof name !== 'string' || !/^(?:[a-f0-9]{64}\.(?:mzfile|mzdir)|\.tmp-[a-f0-9-]+)$/.test(name)) throw sandboxFailure('STORAGE_ERROR', 'Unexpected sandbox directory entry');
      const path = `${directory}/${name}`, stat = (await call('stat', { path })).stats;
      if (!stat?.isFile() || !Number.isSafeInteger(stat.size) || stat.size < 0 || stat.size > 3 * 1024 * 1024) throw sandboxFailure('STORAGE_ERROR', 'Invalid sandbox record file');
      if (name.startsWith('.tmp-')) { await call('unlink', { filePath: path }); continue; }
      const content = await call('readFile', { filePath: path, encoding: 'utf8' });
      if (typeof content.data !== 'string' || content.data.length > 3 * 1024 * 1024) throw sandboxFailure('STORAGE_ERROR', 'Invalid sandbox record content');
      let record;
      const isDirectory = name.endsWith('.mzdir');
      try { record = (isDirectory?sandboxDirectoryRecord:sandboxRecord)(sandboxFields(JSON.parse(content.data), ['path', 'size', 'lastModified', 'data'])); }
      catch { throw sandboxFailure('STORAGE_ERROR', 'Invalid sandbox record content'); }
      if (`${sandboxHash(record.path)}.${isDirectory?'mzdir':'mzfile'}` !== name) throw sandboxFailure('STORAGE_ERROR', 'Sandbox path identity mismatch');
      (isDirectory?directories:entries).push(record);
    }
    if (entries.length > SANDBOX_COUNT || entries.reduce((sum, file) => sum + file.size, 0) > SANDBOX_TOTAL_BYTES) throw sandboxFailure('STORAGE_ERROR', 'Invalid sandbox namespace quota');
    if(directories.length>128||new Set(directories.map(entry=>entry.path)).size!==directories.length)throw sandboxFailure('STORAGE_ERROR','Invalid sandbox directory quota');
    return {entries,directories};
  }
  async function invoke(operation: SandboxOperation, input: unknown) {
    try {
      const value = sandboxWire(operation, input); active();
      if (!supported) throw sandboxFailure('UNSUPPORTED', 'Private filesystem APIs are unavailable');
      const directoryPath = `${root}/mizar-sandbox-v1/${sandboxHash(value.namespace)}`;
      const previous = queues.get(directoryPath) ?? Promise.resolve();
      const task = previous.catch(() => {}).then(async () => {
        active(); await directory(directoryPath); active();
        const {entries,directories} = await records(directoryPath); active();
        if(operation==='fileExists')return sandboxFileExists(entries,directories,value.path!);
        if(operation==='copyFile'||operation==='renameFile'){
          const record=sandboxTransferRecord(entries,value);
          const target=`${directoryPath}/${sandboxHash(value.destinationPath!)}.mzfile`;
          const temporary=`${directoryPath}/.tmp-${Date.now().toString(16)}-${(++sequence).toString(16)}-${Math.random().toString(16).slice(2)}`;
          let committed=false;
          try{
            await call('writeFile',{filePath:temporary,data:JSON.stringify(record),encoding:'utf8'});active();
            await call('rename',{oldPath:temporary,newPath:target});committed=true;
            // The destination record is atomic; this two-record move is NOT.
            // Finish source retirement even if dispose occurred after commit.
            if(operation==='renameFile'){
              try{await call('unlink',{filePath:`${directoryPath}/${sandboxHash(value.sourcePath!)}.mzfile`});}
              catch{throw sandboxFailure('STORAGE_ERROR','Sandbox destination committed; source retained. Inspect both paths before retrying');}
            }
            return sandboxInfo(record);
          }finally{if(!committed){try{await call('unlink',{filePath:temporary});}catch{/* Exact owned staging is reclaimed by the next validated scan. */}}}
        }
        const existing = entries.find(file => file.path === value.path);
        if(operation==='listDirectory')return sandboxDirectoryListing(entries,directories,value.path);
        if (operation === 'listFiles') return { files: entries.map(sandboxInfo) };
        const directoryOperation=operation==='createDirectory'||operation==='removeDirectory', existingDirectory=directories.find(directory=>directory.path===value.path);
        const target = `${directoryPath}/${sandboxHash(value.path!)}.${directoryOperation?'mzdir':'mzfile'}`;
        if(operation==='removeDirectory'){sandboxDirectoryEmpty(entries,directories,value.path!);if(existingDirectory)await call('unlink',{filePath:target});return {removed:!!existingDirectory};}
        if(operation==='createDirectory'&&existingDirectory)return {path:value.path!,created:false};
        if(operation==='createDirectory'&&directories.length>=128)throw sandboxFailure('RESOURCE_EXHAUSTED','Sandbox directory quota exceeded');
        if (operation === 'removeFile') { if (existing) await call('unlink', { filePath: target }); return { removed: !!existing }; }
        if (operation !== 'writeFile' && operation !== 'appendFile' && operation!=='createDirectory') {
          if (!existing) throw sandboxFailure('STORAGE_ERROR', 'Sandbox file does not exist');
          return operation === 'readFile' ? { ...existing, encoding: 'base64' } : sandboxInfo(existing);
        }
        const data = operation==='createDirectory'?'':operation === 'appendFile' ? sandboxAppendBase64(existing?.data ?? '', value.data!) : value.data!;
        const size = sandboxBase64Size(data); if(operation!=='createDirectory')sandboxQuota(entries, value.path!, size);
        const record = { path: value.path!, size, lastModified: Date.now(), data };
        const temporary = `${directoryPath}/.tmp-${Date.now().toString(16)}-${(++sequence).toString(16)}-${Math.random().toString(16).slice(2)}`;
        let committed = false;
        try {
          await call('writeFile', { filePath: temporary, data: JSON.stringify(record), encoding: 'utf8' }); active();
          // Never unlink the previous destination before rename. If replacement
          // is unsupported or fails, preserve it and report failure.
          await call('rename', { oldPath: temporary, newPath: target }); committed = true; return operation==='createDirectory'?{path:value.path!,created:true}:sandboxInfo(record);
        } finally {
          if (!committed) { try { await call('unlink', { filePath: temporary }); } catch (error) { if (!missing(error)) { /* Exact stale temp is retried on the next namespace scan. */ } } }
        }
      });
      queues.set(directoryPath, task);
      try { return await task; } finally { if (queues.get(directoryPath) === task) queues.delete(directoryPath); }
    } catch (error) {
      const packet = error as { code?: string; errMsg?: string };
      if (/quota|maximum size|no space|ENOSPC/i.test(packet.errMsg ?? '')) throw new MizarError('RESOURCE_EXHAUSTED', 'Platform filesystem quota exceeded', { operation });
      if (['INVALID_ARGUMENT', 'RESOURCE_EXHAUSTED', 'STORAGE_ERROR', 'UNSUPPORTED', 'CANCELLED'].includes(packet.code ?? '')) throw sandboxMizarError(error, operation);
      // OS errors can embed the private path in errMsg/cause. Do not expose it.
      throw new MizarError('STORAGE_ERROR', 'Private sandbox filesystem operation failed', { operation });
    }
  }
  return { supported: Object.fromEntries(sandboxOperations.map(name => [name, supported])), methods: Object.fromEntries(sandboxOperations.map(name => [name, (value: unknown) => invoke(name as SandboxOperation, value)])) as unknown as SandboxAdapterAPI, dispose() { disposed = true; } };
}
