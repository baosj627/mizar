import {MizarError} from '../../core/src/errors.ts';
import type {EncryptedStoragePort} from '../../core/src/encrypted-storage.ts';
/** All three hosts use actual MMKV cryptKey slots; key only crosses explicit open. */
export function createLynxEncryptedStorage(invoke:(action:string,input:unknown)=>Promise<unknown>) {
  return async (input:{namespace:string;id:string;key:string}):Promise<EncryptedStoragePort>=>{
    const packet=await invoke('encryptedStorageOpen',input) as {handle?:unknown};
    if(!packet||typeof packet.handle!=='string'||!/^[a-f0-9-]{1,128}$/i.test(packet.handle))throw new MizarError('STORAGE_ERROR','Invalid encrypted storage handle');
    const handle=packet.handle;let closed=false,closing:Promise<void>|undefined;
    const call=async (operation:string,args:Record<string,unknown>={})=>{if(closed)throw new MizarError('CANCELLED','Encrypted storage disposed');return invoke('encryptedStorageInvoke',{handle,namespace:input.namespace,operation,...args});};
    // Never retain the supplied cryptKey in the returned JS closure.
    const namespace=input.namespace;input={namespace,id:input.id,key:''};
    return {
      getStorage:async key=>{const result=await call('getStorage',{key});if(result!==null&&typeof result!=='string')throw new MizarError('STORAGE_ERROR','Invalid encrypted storage receipt');return result;},
      setStorage:async(key,value)=>{if(await call('setStorage',{key,value})!==null)throw new MizarError('STORAGE_ERROR','Invalid encrypted storage receipt');},
      removeStorage:async key=>{if(await call('removeStorage',{key})!==null)throw new MizarError('STORAGE_ERROR','Invalid encrypted storage receipt');},
      inspectStorage:args=>call('inspectStorage',{includeValues:args.includeValues}),
      clearStorage:()=>call('clearStorage'),
      dispose(){if(closing)return closing;closed=true;closing=invoke('encryptedStorageClose',{handle}).then(result=>{if(result!==null)throw new MizarError('STORAGE_ERROR','Invalid encrypted storage close receipt');});return closing;},
    };
  };
}
