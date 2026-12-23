import {MizarError} from '../../packages/core/src/errors.ts';
/** Exact App-only fixture leaf, not replacement/removal of StorageAdvancedPanel,
 * existing encrypted CRUD, any public mz method or original capabilities. */
export async function runEncryptedStorageMaintenanceDemo(_api:unknown,active:()=>void):Promise<unknown>{active();throw new MizarError('UNSUPPORTED','此端没有原生本机认证备份恢复后端');}
export async function runEncryptedStorageRotationDemo(_api:unknown,active:()=>void,_onStep?:(step:'prepared'|'backed-up'|'rotated'|'verified'|'restored',value?:unknown)=>void):Promise<unknown>{active();throw new MizarError('UNSUPPORTED','此端没有原生本机密钥轮换后端');}
