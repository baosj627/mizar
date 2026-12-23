import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
import { storageInspectionNamespace } from '../../packages/core/src/storage-inspection.mjs';
import type { EncryptedStorageMaintenanceAPI, EncryptedStorageMaintenanceOperation, EncryptedStorageMaintenancePort } from '../../packages/core/src/encrypted-storage-maintenance.ts';
import type { MizarErrorCode } from '../../packages/core/src/types.ts';
// Exact App-only maintenance leaf. Original encrypted CRUD, crypto/QR, regions
// and notices are not aliased or removed to make room in the WeChat main package.
export const encryptedStorageMaintenanceOperations = Object.freeze(['getEncryptedStorageMaintenanceCapabilities','getEncryptedStorageMaintenanceInfo','createEncryptedStorageBackup','restoreEncryptedStorageBackup','releaseEncryptedStorageBackup','rotateEncryptedStorageKey'] as const);
export function createEncryptedStorageMaintenanceAPI(_port: EncryptedStorageMaintenancePort | undefined, _namespace: string, run: <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>, assertActive: () => void): EncryptedStorageMaintenanceAPI & { available(operation: EncryptedStorageMaintenanceOperation): boolean; dispose(): void } {
  storageInspectionNamespace(_namespace);
  let disposed = false; const waiting = new Set<(code?: MizarErrorCode) => void>();
  const fail = (code: MizarErrorCode) => new MizarError(code,'No App maintenance provider');
  const active = () => { assertActive(); if (disposed) throw fail('CANCELLED'); };
  const normalize=(error:unknown):MizarErrorCode=>{try{const d=error&&typeof error==='object'?Object.getOwnPropertyDescriptor(error,'code'):undefined;if(d&&'value'in d&&['INVALID_ARGUMENT','UNSUPPORTED','CANCELLED','TIMEOUT','RESOURCE_EXHAUSTED'].includes(d.value))return d.value;}catch{}return 'STORAGE_ERROR';};
  function invoke<T>(index:number,input:unknown):Promise<T>{
    const entered=Date.now();try{active();if(waiting.size>=32)throw fail('RESOURCE_EXHAUSTED');}catch(error){return Promise.reject(fail(normalize(error)));}
    return new Promise<T>((resolve,reject)=>{
      let done=false,timer:ReturnType<typeof setTimeout>|undefined,remove=()=>{},deadline=0,signal:AbortSignal|undefined;
      const finish=(code?:MizarErrorCode)=>{if(done)return;done=true;if(timer!==undefined)clearTimeout(timer);remove();waiting.delete(finish);if(code)reject(fail(code));else resolve(null as T);};waiting.add(finish);
      const check=()=>{active();if(done)throw fail('CANCELLED');if(signal?.aborted)throw fail('CANCELLED');active();if(done)throw fail('CANCELLED');if(Date.now()>=deadline)throw fail('TIMEOUT');};
      try{
        const fields=['timeout','signal'];if(index)fields.push('id');if(index>1)fields.push('expectedRevision');if(index===2||index===3)fields.push('key');if(index===3)fields.push('currentKey');if(index===3||index===4)fields.push('token');if(index===5)fields.push('oldKey','newKey');
        const raw=sandboxFields(input??{},fields);
        if(index>0&&(typeof raw.id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(raw.id)))throw fail('INVALID_ARGUMENT');
        if((index===2||index===3)&&(typeof raw.key!=='string'||!/^[!-~]{16}$/.test(raw.key)))throw fail('INVALID_ARGUMENT');
        if(index===3&&raw.currentKey!==undefined&&(typeof raw.currentKey!=='string'||!/^[!-~]{16}$/.test(raw.currentKey)))throw fail('INVALID_ARGUMENT');
        if(index===5&&(typeof raw.oldKey!=='string'||!/^[!-~]{16}$/.test(raw.oldKey)||typeof raw.newKey!=='string'||!/^[!-~]{16}$/.test(raw.newKey)||raw.oldKey===raw.newKey))throw fail('INVALID_ARGUMENT');
        if((index===3||index===4)&&(typeof raw.token!=='string'||!/^eb1\.[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(raw.token)))throw fail('INVALID_ARGUMENT');
        if(index>1&&(typeof raw.expectedRevision!=='number'||!Number.isSafeInteger(raw.expectedRevision)||raw.expectedRevision<0||raw.expectedRevision>=Number.MAX_SAFE_INTEGER))throw fail('INVALID_ARGUMENT');
        const timeout=raw.timeout===undefined?30000:raw.timeout;if(typeof timeout!=='number'||!Number.isSafeInteger(timeout)||timeout<1||timeout>120000)throw fail('INVALID_ARGUMENT');deadline=entered+timeout;
        if(raw.signal!==undefined){signal=raw.signal as AbortSignal;if(!signal||typeof signal.aborted!=='boolean'||typeof signal.addEventListener!=='function'||typeof signal.removeEventListener!=='function')throw fail('INVALID_ARGUMENT');}
        // Absence retains timing only, not supplied key/id/token payloads.
        delete raw.key;delete raw.oldKey;delete raw.newKey;delete raw.currentKey;delete raw.id;delete raw.token;
        const abort=()=>finish('CANCELLED');if(signal){const captured=signal,add=signal.addEventListener,off=signal.removeEventListener;check();remove=()=>{try{off.call(captured,'abort',abort);}catch{}};add.call(captured,'abort',abort,{once:true});}
        check();timer=setTimeout(()=>finish('TIMEOUT'),Math.max(1,deadline-Date.now()));
        void Promise.resolve().then(()=>run(encryptedStorageMaintenanceOperations[index],'STORAGE_ERROR',()=>{check();if(index)throw fail('UNSUPPORTED');return null;})).then(()=>{try{check();finish(index?'UNSUPPORTED':undefined);}catch(error){finish(normalize(error));}},error=>finish(normalize(error)));
      }catch(error){finish(normalize(error));}
    });
  }
  const api: Partial<EncryptedStorageMaintenanceAPI> & { available():boolean;dispose():void } = {
    available: () => false,
    dispose() { disposed = true;waiting.forEach(finish=>finish('CANCELLED')); },
  };
  // Reuse this exact five-method catalog, not a spread of another target's
  // provider/available/dispose methods. Every public name remains callable.
  encryptedStorageMaintenanceOperations.forEach((name,index)=>{
    (api as Record<string,unknown>)[name]=(input:unknown)=>invoke(index,input);
  });
  return api as EncryptedStorageMaintenanceAPI & { available(operation:EncryptedStorageMaintenanceOperation):boolean;dispose():void };
}
