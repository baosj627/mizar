import { MizarError } from '@mizar/core';
import type { Mizar, EncryptedStorage } from '@mizar/core';
type API=Pick<Mizar,'getEncryptedStorageMaintenanceCapabilities'|'getEncryptedStorageMaintenanceInfo'|'createEncryptedStorageBackup'|'restoreEncryptedStorageBackup'|'releaseEncryptedStorageBackup'|'createEncryptedStorage'>;
const id='mizar_demo_maintenance_v1',key='MizarDemoKey1234',owner='Mizar non-secret local maintenance fixture v1';
/** Stable dedicated fixture slot: never a new random id per tap, never an
 * existing business store, unknown backup token or supplied user credential. */
export async function runEncryptedStorageMaintenanceDemo(api:API,active:()=>void):Promise<unknown>{
  active();const capabilities=await api.getEncryptedStorageMaintenanceCapabilities();active();
  if(!capabilities)throw new MizarError('UNSUPPORTED','此端没有原生本机认证备份恢复后端');
  async function opened<T>(body:(store:EncryptedStorage)=>Promise<T>):Promise<T>{active();const store=await api.createEncryptedStorage({id,key});try{active();return await body(store);}finally{await store.dispose();}}
  const before={message:'Mizar 虚构备份内容',version:1},changed={message:'Mizar 虚构恢复前内容',version:2};
  await opened(async store=>{const marker=await store.getStorage('owner'),keys=await store.getStorageKeys();active();if(marker!==null&&marker!==owner||marker!==owner&&keys.keys.length||keys.keys.some(item=>!['owner','value'].includes(item)))throw new MizarError('STORAGE_ERROR','演示 slot 含非演示内容，拒绝修改');await store.setStorage('owner',owner);await store.setStorage('value',before);});
  // Every handle is really closed before native maintenance is requested.
  const info=await api.getEncryptedStorageMaintenanceInfo({id});active();
  if(info.generationCount>=capabilities.maxGenerations||info.backups.length>=capabilities.maxBackups)throw new MizarError('RESOURCE_EXHAUSTED','演示达到保留代或备份上限；不自动删除已有代或备份');
  const backup=await api.createEncryptedStorageBackup({id,key,expectedRevision:info.revision});active();
  await opened(async store=>{await store.setStorage('value',changed);active();const value=await store.getStorage('value');if(JSON.stringify(value)!==JSON.stringify(changed))throw new MizarError('STORAGE_ERROR','原始加密库的演示改写未确认');});
  const latest=await api.getEncryptedStorageMaintenanceInfo({id});active();
  const restore=await api.restoreEncryptedStorageBackup({id,key,token:backup.token,expectedRevision:latest.revision});active();
  const readBack=await opened(async store=>{const value=await store.getStorage('value');active();if(JSON.stringify(value)!==JSON.stringify(before))throw new MizarError('STORAGE_ERROR','恢复后原始加密库回读不匹配');return value;});
  const restoredInfo=await api.getEncryptedStorageMaintenanceInfo({id});active();
  const release=await api.releaseEncryptedStorageBackup({id,token:backup.token,expectedRevision:restoredInfo.revision});active();
  const after=await api.getEncryptedStorageMaintenanceInfo({id});active();
  return {fixture:'stable non-secret demo slot only',capabilities,backup,restore,readBack,release,after};
}
