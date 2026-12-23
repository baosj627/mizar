import { MizarError } from '../../core/src/errors.ts';
import type { AppPackageWire } from '../../core/src/app-install.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
export function createLynxAppInstall(bridge:MizarRuntimeBridge|null|undefined,ready:Promise<void>,operations:Set<string>,ownedFiles:Set<string>) {
  let disposed=false;const caller=bridge?createBridgeCaller(bridge,120000):undefined,requests=new Set<string>();
  const active=()=>{if(disposed)throw new MizarError('CANCELLED','Installer owner disposed');};
  const cancel=(requestId:string)=>{try{bridge?.invoke?.('cancelAppInstall',JSON.stringify({requestId}),()=>undefined);}catch{/* Native ownership remains authoritative. */}};
  async function call(action:string,input:AppPackageWire|object={}){active();await ready;active();if(!caller||!operations.has(action))throw new MizarError('UNSUPPORTED','APK update operation is not declared by this host');
    if(action==='getAppInstallCapabilities'||action==='openAppInstallSettings')return caller.call('invoke',[action,'{}']);
    const value=input as AppPackageWire,{signal,...wire}=value;if(!operations.has('cancelAppInstall')||!ownedFiles.has(value.fileId))throw new MizarError('INVALID_ARGUMENT','APK must be a live file owned by this runtime');
    if(signal?.aborted)throw new MizarError('CANCELLED','Package operation cancelled');const abort=()=>cancel(value.requestId);requests.add(value.requestId);signal?.addEventListener('abort',abort,{once:true});
    try{if(signal?.aborted){abort();throw new MizarError('CANCELLED','Package operation cancelled');}const result=await caller.call('invoke',[action,JSON.stringify(wire)],value.timeout+1000);active();return result;}
    catch(error){cancel(value.requestId);throw error;}finally{requests.delete(value.requestId);signal?.removeEventListener('abort',abort);}
  }
  return {getAppInstallCapabilities:()=>call('getAppInstallCapabilities'),verifyAppPackage:(input:AppPackageWire)=>call('verifyAppPackage',input),installAppPackage:(input:AppPackageWire)=>call('installAppPackage',input),openAppInstallSettings:()=>call('openAppInstallSettings'),verificationAvailable:()=>['getAppInstallCapabilities','verifyAppPackage','cancelAppInstall'].every(op=>operations.has(op)),installationAvailable:()=>['getAppInstallCapabilities','verifyAppPackage','installAppPackage','cancelAppInstall'].every(op=>operations.has(op)),dispose(){if(disposed)return;disposed=true;for(const id of requests)cancel(id);requests.clear();caller?.dispose();}};
}
