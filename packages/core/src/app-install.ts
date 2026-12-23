import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { sandboxFields } from './sandbox-files.mjs';
export interface AppPackageOptions {fileId:string;sha256?:string;timeout?:number;signal?:AbortSignal}
export interface AppPackageWire extends AppPackageOptions {requestId:string;timeout:number}
export interface AppInstallCapabilities {platform:'android'|'unavailable';apkVerification:boolean;apkInstallation:boolean;requiresUnknownSourcesPermission:boolean;canRequestPackageInstalls:boolean|null;maxPackageBytes:number}
export interface AppPackageInfo {packageId:string;versionName:string|null;versionCode:string;size:number;sha256:string;signerPolicy:'exact'|'forward-lineage'}
export interface AppInstallResult {status:'handed-off';packageId:string;versionCode:string}
export interface AppInstallPort {getAppInstallCapabilities():Promise<unknown>;verifyAppPackage(input:AppPackageWire):Promise<unknown>;installAppPackage(input:AppPackageWire):Promise<unknown>;openAppInstallSettings():Promise<unknown>}
export interface AppInstallAPI {getAppInstallCapabilities():Promise<AppInstallCapabilities>;verifyAppPackage(input:AppPackageOptions):Promise<AppPackageInfo>;installAppPackage(input:AppPackageOptions):Promise<AppInstallResult>;openAppInstallSettings():Promise<{status:'handed-off'}>}
let sequence=0;const generation=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
export function createAppInstallAPI(port:Partial<AppInstallPort>|undefined) {
  const pending=new Set<()=>void>();let disposed=false;
  const unavailable=()=>{throw new MizarError('UNSUPPORTED','Native APK verification/installation is unavailable');};
  function active(){if(disposed)throw new MizarError('CANCELLED','Package update owner disposed');}
  function packageOptions(input:AppPackageOptions){const value=sandboxFields(input,['fileId','sha256','timeout','signal']);
    if(typeof value.fileId!=='string'||!/^[A-Za-z0-9_.:-]{1,160}$/.test(value.fileId)||value.sha256!==undefined&&(typeof value.sha256!=='string'||! /^[0-9a-f]{64}$/.test(value.sha256)))throw new MizarError('INVALID_ARGUMENT','Use a live owned file and optional lowercase SHA256');
    const timeout=value.timeout===undefined?120000:value.timeout;if(!Number.isInteger(timeout)||timeout<1||timeout>600000)throw new MizarError('INVALID_ARGUMENT','Package timeout must be 1..600000ms');
    if(value.signal!==undefined&&(!value.signal||typeof value.signal.aborted!=='boolean'||typeof value.signal.addEventListener!=='function'||typeof value.signal.removeEventListener!=='function'))throw new MizarError('INVALID_ARGUMENT','Invalid package signal');
    return {...value,timeout} as AppPackageOptions&{timeout:number};
  }
  async function perform(action:'verifyAppPackage'|'installAppPackage',input:AppPackageOptions){active();const value=packageOptions(input);if(!port?.[action])return unavailable();
    return new Promise<unknown>((resolve,reject)=>{const controller=createCancellationController();let settled=false;let timer:ReturnType<typeof setTimeout>;
      const cleanup=()=>{clearTimeout(timer);pending.delete(cancel);value.signal?.removeEventListener('abort',cancel);};
      const fail=(error:unknown)=>{if(settled)return;settled=true;cleanup();controller.abort();reject(normalizeMizarError(error,'SYSTEM_ERROR',action));};
      const cancel=()=>fail(new MizarError('CANCELLED','Package operation cancelled'));timer=setTimeout(()=>fail(new MizarError('TIMEOUT','Package deadline exceeded')),value.timeout);pending.add(cancel);value.signal?.addEventListener('abort',cancel,{once:true});if(value.signal?.aborted){cancel();return;}
      Promise.resolve().then(()=>{if(settled)return;return port[action]!({...value,requestId:'apk-'+generation+'-'+(++sequence),signal:controller.signal});}).then(result=>{if(settled)return;settled=true;cleanup();resolve(result);},fail);
    });
  }
  return {
    async getAppInstallCapabilities():Promise<AppInstallCapabilities>{active();if(!port?.getAppInstallCapabilities)return {platform:'unavailable',apkVerification:false,apkInstallation:false,requiresUnknownSourcesPermission:false,canRequestPackageInstalls:null,maxPackageBytes:0};
      let packet:unknown; try { packet=await port.getAppInstallCapabilities(); } catch(error) { active(); if((error as {code?:string})?.code==='UNSUPPORTED')return {platform:'unavailable',apkVerification:false,apkInstallation:false,requiresUnknownSourcesPermission:false,canRequestPackageInstalls:null,maxPackageBytes:0};throw error; }
      const value=sandboxFields(packet,['platform','apkVerification','apkInstallation','requiresUnknownSourcesPermission','canRequestPackageInstalls','maxPackageBytes']);active();
      if(value.platform!=='android'||typeof value.apkVerification!=='boolean'||typeof value.apkInstallation!=='boolean'||typeof value.requiresUnknownSourcesPermission!=='boolean'||value.canRequestPackageInstalls!==null&&typeof value.canRequestPackageInstalls!=='boolean'||value.maxPackageBytes!==268435456||value.apkInstallation&&!value.apkVerification)throw new MizarError('SYSTEM_ERROR','Invalid native install capabilities');return value as unknown as AppInstallCapabilities;
    },
    async verifyAppPackage(input:AppPackageOptions):Promise<AppPackageInfo>{const options=packageOptions(input),value=sandboxFields(await perform('verifyAppPackage',options),['packageId','versionName','versionCode','size','sha256','signerPolicy']);
      if(typeof value.packageId!=='string'||value.packageId.length>256||! /^[A-Za-z0-9_.]+$/.test(value.packageId)||value.versionName!==null&&typeof value.versionName!=='string'||typeof value.versionCode!=='string'||! /^\d{1,20}$/.test(value.versionCode)||!Number.isInteger(value.size)||value.size<1||value.size>268435456||typeof value.sha256!=='string'||! /^[0-9a-f]{64}$/.test(value.sha256)||!['exact','forward-lineage'].includes(value.signerPolicy as string)||options.sha256&&value.sha256!==options.sha256)throw new MizarError('SYSTEM_ERROR','Invalid verified package receipt');return value as unknown as AppPackageInfo;
    },
    async installAppPackage(input:AppPackageOptions):Promise<AppInstallResult>{const value=sandboxFields(await perform('installAppPackage',input),['status','packageId','versionCode']);if(value.status!=='handed-off'||typeof value.packageId!=='string'||value.packageId.length>256||! /^[A-Za-z0-9_.]+$/.test(value.packageId)||typeof value.versionCode!=='string'||! /^\d{1,20}$/.test(value.versionCode))throw new MizarError('SYSTEM_ERROR','Invalid installer handoff');return value as unknown as AppInstallResult;},
    async openAppInstallSettings():Promise<{status:'handed-off'}>{active();if(!port?.openAppInstallSettings)return unavailable();const value=sandboxFields(await port.openAppInstallSettings(),['status']);active();if(value.status!=='handed-off')throw new MizarError('SYSTEM_ERROR','Invalid install settings handoff');return {status:'handed-off'};},
    dispose(){if(disposed)return;disposed=true;for(const cancel of [...pending])cancel();},
  };
}
