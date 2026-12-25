import {gcm} from '@noble/ciphers/aes.js';
import {createGCMEncryptedRuntime} from './encrypted-storage-gcm.mjs';
import {MizarError} from '../../core/src/errors.ts';
import type {TaroRuntime} from './taro.ts';
export function createTaroEncryptedStorage(taro:TaroRuntime) {
  const available=typeof taro.getRandomValues==='function'&&taro.canIUse?.('getRandomValues')===true&&typeof taro.getStorageInfo==='function'&&typeof taro.getStorage==='function'&&typeof taro.setStorage==='function'&&typeof taro.removeStorage==='function';
  const keys=async()=>{const result=await taro.getStorageInfo!() as unknown as {keys?:unknown};if(!Array.isArray(result.keys)||result.keys.some(key=>typeof key!=='string'))throw new MizarError('STORAGE_ERROR','Invalid platform storage enumeration');return result.keys as string[];};
  return createGCMEncryptedRuntime({backend:'taro-storage',scopeId:'taro:'+(taro.env?.USER_DATA_PATH??'private'),storage:available?{
    async getItem(key:string){const names=await keys();if(!names.includes(key))return null;const result=await taro.getStorage!({key});if(typeof result.data!=='string')throw new MizarError('STORAGE_ERROR','Invalid encrypted record');return result.data;},
    setItem:async(key:string,data:string)=>{await taro.setStorage!({key,data});},removeItem:async(key:string)=>{if((await keys()).includes(key))await taro.removeStorage!({key});},keys,
  }:null,crypto:available?{
    async random(length:number){const result=await taro.getRandomValues!({length});if(!(result.randomValues instanceof ArrayBuffer)||result.randomValues.byteLength!==length)throw new MizarError('STORAGE_ERROR','Platform CSPRNG returned invalid bytes');return new Uint8Array(result.randomValues);},
    async openKey(raw:Uint8Array){const key=new Uint8Array(raw);raw.fill(0);return {encrypt:async(data:Uint8Array,nonce:Uint8Array,aad:Uint8Array)=>gcm(key,nonce,aad).encrypt(data),decrypt:async(data:Uint8Array,nonce:Uint8Array,aad:Uint8Array)=>gcm(key,nonce,aad).decrypt(data),dispose(){key.fill(0);}};},
  }:null});
}
