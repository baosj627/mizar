import {MizarError} from './errors.ts';
import {sandboxFields,sandboxUtf8Size} from './sandbox-files.mjs';
import {storageInspectionNamespace,storageInspectionResult} from './storage-inspection.mjs';
import {storageClearResult} from './storage-maintenance.mjs';
export interface EncryptedStorageOptions {id:string;key:string}
export interface EncryptedStorage {
  getStorage<T=unknown>(key:string):Promise<T|null>;
  setStorage(key:string,value:unknown):Promise<void>;
  removeStorage(key:string):Promise<void>;
  getStorageKeys():Promise<{keys:string[]}>;
  getStorageInfo():Promise<ReturnType<typeof storageInspectionResult>>;
  clearStorage():Promise<ReturnType<typeof storageClearResult>>;
  dispose():Promise<void>;
}
export interface EncryptedStoragePort {
  getStorage(key:string):Promise<string|null>;
  setStorage(key:string,value:string):Promise<void>;
  removeStorage(key:string):Promise<void>;
  inspectStorage(input:{namespace:string;includeValues:boolean}):Promise<unknown>;
  clearStorage(input:{namespace:string}):Promise<unknown>;
  dispose():Promise<void>;
}
type Adapter={createEncryptedStorage?:(input:{namespace:string;id:string;key:string})=>Promise<EncryptedStoragePort>};
export function createEncryptedStorageFactory(adapter:Adapter|undefined,namespace:string,run:<T>(operation:string,code:'STORAGE_ERROR',work:()=>Promise<T>)=>Promise<T>) {
  const owners=new Set<EncryptedStorage>(),closures=new WeakMap<EncryptedStoragePort,Promise<void>>();let disposed=false;
  const close=(port:EncryptedStoragePort)=>{let pending=closures.get(port);if(!pending){pending=Promise.resolve().then(()=>port.dispose());closures.set(port,pending);}return pending;};
  async function create(input:EncryptedStorageOptions):Promise<EncryptedStorage>{
    const options=sandboxFields(input,['id','key']);storageInspectionNamespace(namespace);
    if(typeof options.id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(options.id)||typeof options.key!=='string'||!/^[\x21-\x7e]{16}$/.test(options.key))throw new MizarError('INVALID_ARGUMENT','Encrypted storage requires an ID and an explicitly supplied 16-byte printable ASCII SDK key');
    if(disposed)throw new MizarError('CANCELLED','Encrypted storage factory disposed');
    if(!adapter?.createEncryptedStorage)throw new MizarError('UNSUPPORTED','Encrypted storage is unavailable');
    const opening=Promise.resolve(adapter.createEncryptedStorage({namespace,id:options.id,key:options.key}));
    void opening.then(port=>{if(disposed)void close(port).catch(()=>{});},()=>{});
    const port=await run('createEncryptedStorage','STORAGE_ERROR',()=>opening);
    // Drop our option-key reference after dispatch; SDK/native retains its key
    // until actual handle closure. JS immutable-string memory cannot be zeroized.
    options.key='';let closed=false,closing:Promise<void>|undefined;
    const active=()=>{if(disposed||closed)throw new MizarError('CANCELLED','Encrypted storage disposed');};
    const key=(value:string)=>{if(typeof value!=='string'||!value.trim()||sandboxUtf8Size(value)>4096)throw new MizarError('INVALID_ARGUMENT','Invalid encrypted storage key');return namespace+encodeURIComponent(value);};
    const execute=<T>(operation:string,work:()=>Promise<T>)=>run(operation,'STORAGE_ERROR',async()=>{active();const result=await work();active();return result;});
    const store:EncryptedStorage={
      async getStorage(value){const physical=key(value);return execute('encrypted.getStorage',async()=>{const result=await port.getStorage(physical);if(result===null)return null;if(typeof result!=='string'||sandboxUtf8Size(result)>2097152)throw new MizarError('STORAGE_ERROR','Invalid encrypted storage value');return JSON.parse(result);});},
      async setStorage(value,input){const physical=key(value);let json:string|undefined;try{json=JSON.stringify(input);}catch{throw new MizarError('INVALID_ARGUMENT','Encrypted storage values must be JSON serializable');}if(json===undefined)throw new MizarError('INVALID_ARGUMENT','Encrypted storage values must be JSON serializable');if(sandboxUtf8Size(json)>2097152)throw new MizarError('RESOURCE_EXHAUSTED','Encrypted storage value exceeds 2 MiB');await execute('encrypted.setStorage',()=>port.setStorage(physical,json!));},
      async removeStorage(value){const physical=key(value);return execute('encrypted.removeStorage',()=>port.removeStorage(physical));},
      getStorageKeys(){return execute('encrypted.getStorageKeys',async()=>({keys:storageInspectionResult(await port.inspectStorage({namespace,includeValues:false}),namespace,false).keys}));},
      getStorageInfo(){return execute('encrypted.getStorageInfo',async()=>storageInspectionResult(await port.inspectStorage({namespace,includeValues:true}),namespace,true));},
      clearStorage(){return execute('encrypted.clearStorage',async()=>storageClearResult(await port.clearStorage({namespace})));},
      dispose(){if(closing)return closing;closed=true;owners.delete(store);closing=close(port);return closing;},
    };
    if(disposed){await store.dispose();throw new MizarError('CANCELLED','Encrypted storage factory disposed');}owners.add(store);return store;
  }
  return {create,dispose(){if(disposed)return;disposed=true;for(const store of [...owners])void store.dispose().catch(()=>{});owners.clear();}};
}
