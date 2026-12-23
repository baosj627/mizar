// Taro-only current native protocol has no actual provider.
// Exact facade, input validation and owner retirement; no OS calls/permissions.
import { MizarError, normalizeMizarError } from '../../packages/core/src/errors.ts';
import { createCancellationController } from '../../packages/core/src/cancellation.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
export interface AppPackageOptions {fileId:string;sha256?:string;timeout?:number;signal?:AbortSignal}
export interface AppPackageWire extends AppPackageOptions {requestId:string;timeout:number}
export interface AppInstallCapabilities {platform:'android'|'unavailable';apkVerification:boolean;apkInstallation:boolean;requiresUnknownSourcesPermission:boolean;canRequestPackageInstalls:boolean|null;maxPackageBytes:number}
export interface AppPackageInfo {packageId:string;versionName:string|null;versionCode:string;size:number;sha256:string;signerPolicy:'exact'|'forward-lineage'}
export interface AppInstallResult {status:'handed-off';packageId:string;versionCode:string}
export interface AppInstallPort {getAppInstallCapabilities():Promise<unknown>;verifyAppPackage(input:AppPackageWire):Promise<unknown>;installAppPackage(input:AppPackageWire):Promise<unknown>;openAppInstallSettings():Promise<unknown>}
export interface AppInstallAPI {getAppInstallCapabilities():Promise<AppInstallCapabilities>;verifyAppPackage(input:AppPackageOptions):Promise<AppPackageInfo>;installAppPackage(input:AppPackageOptions):Promise<AppInstallResult>;openAppInstallSettings():Promise<{status:'handed-off'}>}
export function createAppInstallAPI(_port:Partial<AppInstallPort>|undefined){let disposed=false;const active=()=>{if(disposed)throw new MizarError('CANCELLED','Package owner retired');};const unavailable=()=>{throw new MizarError('UNSUPPORTED','Native package install is unavailable');};
  function packageOptions(input:AppPackageOptions){const value=sandboxFields(input,['fileId','sha256','timeout','signal']);
    if(typeof value.fileId!=='string'||!/^[A-Za-z0-9_.:-]{1,160}$/.test(value.fileId)||value.sha256!==undefined&&(typeof value.sha256!=='string'||! /^[0-9a-f]{64}$/.test(value.sha256)))throw new MizarError('INVALID_ARGUMENT','Use a live owned file and optional lowercase SHA256');
    const timeout=value.timeout===undefined?120000:value.timeout;if(!Number.isInteger(timeout)||timeout<1||timeout>600000)throw new MizarError('INVALID_ARGUMENT','Package timeout must be 1..600000ms');
    if(value.signal!==undefined&&(!value.signal||typeof value.signal.aborted!=='boolean'||typeof value.signal.addEventListener!=='function'||typeof value.signal.removeEventListener!=='function'))throw new MizarError('INVALID_ARGUMENT','Invalid package signal');
    return {...value,timeout} as AppPackageOptions&{timeout:number};
  }

return {async getAppInstallCapabilities():Promise<AppInstallCapabilities>{active();return{platform:'unavailable',apkVerification:false,apkInstallation:false,requiresUnknownSourcesPermission:false,canRequestPackageInstalls:null,maxPackageBytes:0};},async verifyAppPackage(input:AppPackageOptions):Promise<AppPackageInfo>{active();packageOptions(input);return unavailable();},async installAppPackage(input:AppPackageOptions):Promise<AppInstallResult>{active();packageOptions(input);return unavailable();},async openAppInstallSettings():Promise<{status:'handed-off'}>{active();return unavailable();},dispose(){disposed=true;}};}

