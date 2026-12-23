import {createGCMEncryptedRuntime} from './encrypted-storage-gcm.mjs';
export function createWebEncryptedStorage(browser,storage) {
  const webCrypto=browser?.crypto,subtle=webCrypto?.subtle;
  const available=storage&&typeof storage.key==='function'&&typeof storage.getItem==='function'&&typeof storage.setItem==='function'&&typeof storage.removeItem==='function'&&typeof subtle?.importKey==='function'&&typeof subtle?.encrypt==='function'&&typeof subtle?.decrypt==='function'&&typeof webCrypto.getRandomValues==='function';
  return createGCMEncryptedRuntime({backend:'local-storage',scopeId:'h5:'+(browser?.location?.origin??'local'),storage:available?{
    getItem:key=>storage.getItem(key),setItem:(key,value)=>storage.setItem(key,value),removeItem:key=>storage.removeItem(key),keys:()=>{const result=[];if(!Number.isSafeInteger(storage.length)||storage.length<0)throw Error('Invalid storage length');for(let index=0;index<storage.length;index++){const key=storage.key(index);if(typeof key!=='string')throw Error('Storage enumeration changed');result.push(key);}return result;},
  }:null,crypto:available?{
    random:async length=>webCrypto.getRandomValues(new Uint8Array(length)),
    async openKey(raw){let key;try{key=await subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);}finally{raw.fill(0);}return {encrypt:async(data,iv,additionalData)=>new Uint8Array(await subtle.encrypt({name:'AES-GCM',iv,additionalData,tagLength:128},key,data)),decrypt:async(data,iv,additionalData)=>new Uint8Array(await subtle.decrypt({name:'AES-GCM',iv,additionalData,tagLength:128},key,data)),dispose(){key=null;}};},
  }:null});
}
