import { sandboxOperations, sandboxWire, sandboxFailure, sandboxRecord, sandboxInfo, sandboxQuota, sandboxBase64Size, sandboxAppendBase64, sandboxFileExists, sandboxTransferRecord, SANDBOX_COUNT, SANDBOX_TOTAL_BYTES } from './sandbox-files.mjs';
import {sandboxDirectoryRecord,sandboxDirectoryListing,sandboxDirectoryEmpty} from './sandbox-directories.mjs';
/** One record commit, including quota reads, in a single serialized IDB transaction. */
export function createWebSandboxFiles(browser) {
  let indexedDB; try { indexedDB = browser?.indexedDB; } catch { /* Security/privacy restrictions are not file support. */ }
  const supported = typeof indexedDB?.open === 'function'; let opening, db, disposed = false;
  const failure = error => sandboxFailure(error?.name === 'QuotaExceededError' ? 'RESOURCE_EXHAUSTED' : 'STORAGE_ERROR', 'Sandbox IndexedDB operation failed');
  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      let done = false;
      const request = indexedDB.open('mizar-sandbox-files-v1', 1);
      request.onupgradeneeded = () => { const store = request.result.createObjectStore('files', { keyPath: ['namespace', 'path'] }); store.createIndex('namespace', 'namespace'); };
      request.onerror = () => { done = true; reject(failure(request.error)); };
      request.onblocked = () => { done = true; reject(sandboxFailure('STORAGE_ERROR', 'Sandbox database upgrade is blocked')); };
      request.onsuccess = () => {
        if (done || disposed) { request.result.close(); if (!done) reject(sandboxFailure('CANCELLED', 'Sandbox owner disposed')); return; }
        const connection = request.result; db = connection;
        connection.onversionchange = () => { connection.close(); if (db === connection) { db = undefined; opening = undefined; } }; resolve(connection);
      };
    });
    const pending = opening; void pending.catch(() => { if (opening === pending) opening = undefined; });
    return opening;
  }
  async function invoke(operation, input) {
    const value = sandboxWire(operation, input);
    if (!supported) throw sandboxFailure('UNSUPPORTED', 'IndexedDB is unavailable');
    if (disposed) throw sandboxFailure('CANCELLED', 'Sandbox owner disposed');
    const database = await open();
    if (disposed) throw sandboxFailure('CANCELLED', 'Sandbox owner disposed');
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('files', ['writeFile', 'appendFile', 'removeFile','createDirectory','removeDirectory','copyFile','renameFile'].includes(operation) ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('files'); let result, cause;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(cause ?? failure(transaction.error));
      transaction.onerror = event => { const error = event?.target?.error ?? transaction.error; if (error) cause ??= failure(error); };
      const request = store.index('namespace').getAll(value.namespace);
      request.onsuccess = () => {
        const directoryNamespace=value.namespace+'@directories:', directoryRequest=store.index('namespace').getAll(directoryNamespace);
        directoryRequest.onsuccess=()=>{
        try {
          const records = request.result.map(entry => { if (entry.namespace !== value.namespace) throw sandboxFailure('STORAGE_ERROR', 'Invalid sandbox namespace entry'); return sandboxRecord(entry); });
          if (records.length > SANDBOX_COUNT || new Set(records.map(file => file.path)).size !== records.length || records.reduce((sum, file) => sum + file.size, 0) > SANDBOX_TOTAL_BYTES) throw sandboxFailure('STORAGE_ERROR', 'Invalid sandbox namespace');
          const directories=directoryRequest.result.map(entry=>{if(entry.namespace!==directoryNamespace)throw sandboxFailure('STORAGE_ERROR','Invalid sandbox directory namespace');return sandboxDirectoryRecord(entry);});
          if(directories.length>128||new Set(directories.map(entry=>entry.path)).size!==directories.length)throw sandboxFailure('STORAGE_ERROR','Invalid sandbox directory quota');
          const oldDirectory=directories.find(entry=>entry.path===value.path);
          const previous = records.find(file => file.path === value.path);
          if(operation==='fileExists')result=sandboxFileExists(records,directories,value.path);
          else if(operation==='copyFile'||operation==='renameFile'){
            const record=sandboxTransferRecord(records,value,operation==='renameFile');
            store.put({namespace:value.namespace,...record});
            if(operation==='renameFile')store.delete([value.namespace,value.sourcePath]);
            result=sandboxInfo(record);
          }
          else if(operation==='listDirectory')result=sandboxDirectoryListing(records,directories,value.path);
          else if(operation==='createDirectory'){if(!oldDirectory&&directories.length>=128)throw sandboxFailure('RESOURCE_EXHAUSTED','Sandbox directory quota exceeded');if(!oldDirectory)store.put({namespace:directoryNamespace,path:value.path,size:0,lastModified:Date.now(),data:''});result={path:value.path,created:!oldDirectory};}
          else if(operation==='removeDirectory'){sandboxDirectoryEmpty(records,directories,value.path);if(oldDirectory)store.delete([directoryNamespace,value.path]);result={removed:!!oldDirectory};}
          else if (operation === 'listFiles') result = { files: records.map(sandboxInfo) };
          else if (operation === 'writeFile' || operation === 'appendFile') {
            const data = operation === 'appendFile' ? sandboxAppendBase64(previous?.data ?? '', value.data) : value.data;
            const size = sandboxBase64Size(data); sandboxQuota(records, value.path, size);
            const record = { path: value.path, size, lastModified: Date.now(), data };
            store.put({ namespace: value.namespace, ...record }); result = sandboxInfo(record);
          } else if (operation === 'removeFile') { if (previous) store.delete([value.namespace, value.path]); result = { removed: !!previous }; }
          else { if (!previous) throw sandboxFailure('STORAGE_ERROR', 'Sandbox file does not exist'); result = operation === 'readFile' ? { ...previous, encoding: 'base64' } : sandboxInfo(previous); }
        } catch (error) { cause = error; transaction.abort(); }
        };
      };
    });
  }
  return { supported: Object.fromEntries(sandboxOperations.map(name => [name, supported])), methods: Object.fromEntries(sandboxOperations.map(name => [name, input => invoke(name, input)])), dispose() { disposed = true; db?.close(); } };
}
