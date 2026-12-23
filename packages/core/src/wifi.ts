import { MizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import type { CaptureOptions, MizarErrorCode } from './types.ts';
export type WifiSource = 'android-wifi-manager' | 'ios-hotspot-network' | 'harmony-wifi-manager';
export type WifiSecurity = 'open' | 'wep' | 'personal' | 'enterprise' | 'enhanced-open' | 'unknown';
export interface WifiRecord { ssid:string|null;bssid:string|null;bssidKind:'hardware'|'randomized'|'redacted'|'unknown';security:WifiSecurity;rssiDbm:number|null;frequencyMHz:number|null }
export interface WifiFeature { supported:boolean;reason:string|null }
export interface WifiCapabilities { currentInfo:WifiFeature;cachedList:WifiFeature;activeScan:WifiFeature;connection:WifiFeature & {scopes:('app-local'|'device')[]};source:WifiSource }
export interface ConnectedWifi { enabled:boolean|null;connected:boolean|null;wifi:WifiRecord|null;metadata:'available'|'redacted'|'unknown';source:WifiSource }
export interface VerifyWifiConnectionOptions extends CaptureOptions { ssid:string;bssid?:string }
export type WifiConnectionVerificationStatus = 'matched'|'different-network'|'not-connected'|'unknown';
export interface WifiConnectionVerificationReceipt { source:WifiSource;observation:'single-os-observation';status:WifiConnectionVerificationStatus;internet:'not-verified';defaultRequestRouting:'unchanged' }
export interface WifiList { networks:WifiRecord[];source:'os-cache';observedAt:number;updatedAfterRequest:boolean }
export interface WifiListOptions extends CaptureOptions { limit?:number }
export interface WifiAPI { getWifiCapabilities():Promise<WifiCapabilities>;getConnectedWifi(options?:CaptureOptions):Promise<ConnectedWifi>;verifyWifiConnection(options:VerifyWifiConnectionOptions):Promise<WifiConnectionVerificationReceipt>;getWifiList(options?:WifiListOptions):Promise<WifiList>;scanWifi(options?:WifiListOptions):Promise<WifiList> }
export interface WifiPort { getWifiCapabilities?():Promise<unknown>;getConnectedWifi?(options:{timeout:number;signal?:AbortSignal}):Promise<unknown>;getWifiList?(options:{limit:number;timeout:number;signal?:AbortSignal}):Promise<unknown>;scanWifi?(options:{limit:number;timeout:number;signal?:AbortSignal}):Promise<unknown> }
type Runner=<T>(operation:string,code:MizarErrorCode,work:()=>T|Promise<T>)=>Promise<T>;
function fields(value:unknown,keys:string[],code:MizarErrorCode){try{return sandboxFields(value,keys);}catch{throw new MizarError(code,'Invalid Wi-Fi fields');}}
const source=(value:unknown):value is WifiSource=>typeof value==='string'&&['android-wifi-manager','ios-hotspot-network','harmony-wifi-manager'].includes(value);
function name(value:unknown,maximum:number,nullable=true):string|null {
  if(value===null&&nullable)return null;let valid=false;try{valid=typeof value==='string'&&!!value&&sandboxUtf8Size(value)<=maximum&&!/[\u0000-\u001f\u007f]/.test(value);}catch{/* Ill-formed UTF-16 must not become native SSID text. */}
  if(!valid)throw new MizarError('NETWORK_ERROR','Malformed Wi-Fi text');return value as string;
}
export function validateWifiRecord(value:unknown):WifiRecord {
  const raw=fields(value,['ssid','bssid','bssidKind','security','rssiDbm','frequencyMHz'],'NETWORK_ERROR');if(Object.keys(raw).length!==6)throw new MizarError('NETWORK_ERROR','Incomplete Wi-Fi metadata');
  const ssid=name(raw.ssid,32),bssid=name(raw.bssid,17);
  if(bssid!==null&&(!/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(bssid)||['02:00:00:00:00:00','00:00:00:00:00:00'].includes(bssid.toLowerCase()))||typeof raw.bssidKind!=='string'||!['hardware','randomized','redacted','unknown'].includes(raw.bssidKind)||typeof raw.security!=='string'||!['open','wep','personal','enterprise','enhanced-open','unknown'].includes(raw.security)
    ||raw.rssiDbm!==null&&(typeof raw.rssiDbm!=='number'||!Number.isFinite(raw.rssiDbm)||raw.rssiDbm<-200||raw.rssiDbm>0)||raw.frequencyMHz!==null&&(typeof raw.frequencyMHz!=='number'||!Number.isSafeInteger(raw.frequencyMHz)||raw.frequencyMHz<1||raw.frequencyMHz>100000)
    ||raw.bssidKind==='redacted'&&bssid!==null||bssid===null&&['hardware','randomized'].includes(raw.bssidKind))throw new MizarError('NETWORK_ERROR','Invalid Wi-Fi metadata');
  return {ssid,bssid,bssidKind:raw.bssidKind as WifiRecord['bssidKind'],security:raw.security as WifiSecurity,rssiDbm:raw.rssiDbm as number|null,frequencyMHz:raw.frequencyMHz as number|null};
}
export function validateConnectedWifi(value:unknown):ConnectedWifi {
  const raw=fields(value,['enabled','connected','wifi','metadata','source'],'NETWORK_ERROR');if(Object.keys(raw).length!==5||(raw.enabled!==null&&typeof raw.enabled!=='boolean')||(raw.connected!==null&&typeof raw.connected!=='boolean')||!source(raw.source)||typeof raw.metadata!=='string'||!['available','redacted','unknown'].includes(raw.metadata)||raw.enabled===false&&raw.connected===true)throw new MizarError('NETWORK_ERROR','Invalid connected Wi-Fi receipt');
  const wifi=raw.wifi===null?null:validateWifiRecord(raw.wifi);if(raw.connected===false&&wifi!==null||raw.metadata==='available'&&(!wifi||!wifi.ssid||raw.connected!==true)||raw.metadata==='redacted'&&wifi?.ssid!==null&&wifi!==null)throw new MizarError('NETWORK_ERROR','Inconsistent Wi-Fi visibility');return {enabled:raw.enabled as boolean|null,connected:raw.connected as boolean|null,wifi,metadata:raw.metadata as ConnectedWifi['metadata'],source:raw.source};
}
export function validateWifiList(value:unknown,limit:number,scan:boolean):WifiList {
  const raw=fields(value,['networks','source','observedAt','updatedAfterRequest'],'NETWORK_ERROR');if(Object.keys(raw).length!==4||!Array.isArray(raw.networks)||raw.networks.length>limit||raw.source!=='os-cache'||typeof raw.observedAt!=='number'||!Number.isSafeInteger(raw.observedAt)||raw.observedAt<0||raw.updatedAfterRequest!==scan)throw new MizarError('NETWORK_ERROR','Invalid Wi-Fi cache observation');
  const networks:WifiRecord[]=[];try{
    if(Reflect.ownKeys(raw.networks).some(key=>key!=='length'&&(typeof key!=='string'||!/^(0|[1-9]\d*)$/.test(key)||Number(key)>=raw.networks.length)))throw new Error();
    for(let index=0;index<raw.networks.length;index++){const item=Object.getOwnPropertyDescriptor(raw.networks,String(index));if(!item||!('value'in item))throw new Error();networks.push(validateWifiRecord(item.value));}
  }catch{throw new MizarError('NETWORK_ERROR','Invalid dense Wi-Fi cache records');}
  return {networks,source:'os-cache',observedAt:raw.observedAt,updatedAfterRequest:scan};
}
export function validateWifiCapabilities(value:unknown):WifiCapabilities {
  const raw=fields(value,['currentInfo','cachedList','activeScan','connection','source'],'NETWORK_ERROR');if(Object.keys(raw).length!==5||!source(raw.source))throw new MizarError('NETWORK_ERROR','Invalid Wi-Fi capability receipt');
  const feature=(value:unknown,connection=false):WifiFeature=>{const part=fields(value,connection?['supported','reason','scopes']:['supported','reason'],'NETWORK_ERROR');if(Object.keys(part).length!==(connection?3:2)||typeof part.supported!=='boolean'||part.reason!==null&&(typeof part.reason!=='string'||!part.reason||part.reason.length>128))throw new MizarError('NETWORK_ERROR','Invalid Wi-Fi support boundary');return {supported:part.supported,reason:part.reason as string|null};};
  const connection=fields(raw.connection,['supported','reason','scopes'],'NETWORK_ERROR'),declared=feature(connection,true);
  // Read/scan contract v1 has no connection lease API. A provider cannot turn
  // an unimplemented framework method into an advertised completed feature.
  if(declared.supported||declared.reason!=='not-implemented'||!Array.isArray(connection.scopes)||connection.scopes.length)throw new MizarError('NETWORK_ERROR','Wi-Fi connection is not implemented by this contract');return {currentInfo:feature(raw.currentInfo),cachedList:feature(raw.cachedList),activeScan:feature(raw.activeScan),connection:{...declared,scopes:[]},source:raw.source};
}
export function wifiOptions(input:CaptureOptions|WifiListOptions|undefined,list=false){const raw=fields(input===undefined?{}:input,list?['timeout','signal','limit']:['timeout','signal'],'INVALID_ARGUMENT'),timeout=raw.timeout===undefined?10000:raw.timeout,limit=raw.limit===undefined?32:raw.limit;if(!Number.isSafeInteger(timeout)||Number(timeout)<1||Number(timeout)>30000||list&&(!Number.isSafeInteger(limit)||Number(limit)<1||Number(limit)>64))throw new MizarError('INVALID_ARGUMENT','Wi-Fi timeout is 1..30000ms and list bound is 1..64');if(raw.signal!==undefined){try{const signal=raw.signal as AbortSignal;if(!signal||typeof signal.aborted!=='boolean'||typeof signal.addEventListener!=='function'||typeof signal.removeEventListener!=='function')throw new Error();}catch{throw new MizarError('INVALID_ARGUMENT','Wi-Fi signal must support cancellation');}}return {timeout:timeout as number,...(list?{limit:limit as number}:{}),...(raw.signal?{signal:raw.signal as AbortSignal}:{})};}
export function snapshotVerifyWifiConnectionOptions(input:unknown) {
  const raw=fields(input,['ssid','bssid','timeout','signal'],'INVALID_ARGUMENT');let ssid:string;
  try{ssid=name(raw.ssid,32,false)!;}catch{throw new MizarError('INVALID_ARGUMENT','Invalid Wi-Fi verification target');}
  let bssid:string|undefined;
  if(raw.bssid!==undefined){if(typeof raw.bssid!=='string'||!/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(raw.bssid))throw new MizarError('INVALID_ARGUMENT','Invalid Wi-Fi verification address');bssid=raw.bssid.toLowerCase();if((parseInt(bssid.slice(0,2),16)&1)!==0||bssid==='00:00:00:00:00:00'||bssid==='02:00:00:00:00:00')throw new MizarError('INVALID_ARGUMENT','Invalid Wi-Fi verification address');}
  const wait=wifiOptions({timeout:raw.timeout,signal:raw.signal});return Object.freeze({ssid,...(bssid===undefined?{}:{bssid}),wait:Object.freeze(wait)});
}
function verificationReceipt(current:ConnectedWifi,target:ReturnType<typeof snapshotVerifyWifiConnectionOptions>):WifiConnectionVerificationReceipt {
  let status:WifiConnectionVerificationStatus='unknown';
  if(current.enabled===false||current.connected===false)status='not-connected';
  else if(current.connected===true&&current.metadata==='available'&&current.wifi?.ssid){
    if(current.wifi.ssid!==target.ssid)status='different-network';
    else if(target.bssid===undefined)status='matched';
    else if(current.wifi.bssid&&(parseInt(current.wifi.bssid.slice(0,2),16)&1)===0&&['hardware','randomized'].includes(current.wifi.bssidKind))status=current.wifi.bssid.toLowerCase()===target.bssid?'matched':'different-network';
  }
  return Object.freeze({source:current.source,observation:'single-os-observation',status,internet:'not-verified',defaultRequestRouting:'unchanged'});
}
function failureCode(error:unknown):MizarErrorCode{try{const descriptor=error&&typeof error==='object'?Object.getOwnPropertyDescriptor(error,'code'):undefined;if(descriptor&&'value'in descriptor&&['INVALID_ARGUMENT','UNSUPPORTED','CANCELLED','TIMEOUT','RESOURCE_EXHAUSTED','PERMISSION_DENIED','NETWORK_ERROR','SYSTEM_ERROR'].includes(descriptor.value))return descriptor.value;}catch{/* Do not evaluate provider error getters/proxies. */}return 'NETWORK_ERROR';}
export function createWifiAPI(adapter:WifiPort|undefined,run:Runner,assertActive:()=>void):WifiAPI & {dispose():void} {
  let disposed=false,physical=0;const cancels=new Set<()=>void>();
  function invoke<T>(operation:keyof WifiPort,options:ReturnType<typeof wifiOptions>|undefined,started:number,validate:(value:unknown)=>T):Promise<T>{
    assertActive();const timeout=options?.timeout??5000,remaining=timeout-(Date.now()-started);if(disposed||options?.signal?.aborted)return Promise.reject(new MizarError('CANCELLED','Wi-Fi owner retired'));if(remaining<=0)return Promise.reject(new MizarError('TIMEOUT','Wi-Fi waiting budget ended'));const port=adapter?.[operation];if(!port)return Promise.reject(new MizarError('UNSUPPORTED','This target has no declared Wi-Fi backend'));if(physical>=32)return Promise.reject(new MizarError('RESOURCE_EXHAUSTED','Too many original Wi-Fi queries remain pending'));physical++;const controller=createCancellationController();
    return new Promise<T>((resolve,reject)=>{let settled=false;const cleanup=()=>{clearTimeout(timer);cancels.delete(cancel);try{options?.signal?.removeEventListener('abort',cancel);}catch{/* Caller-owned signal cannot prevent settlement. */}};const fail=(error:unknown)=>{if(settled)return;settled=true;cleanup();reject(new MizarError(failureCode(error),'Wi-Fi operation did not complete'));controller.abort();};const cancel=()=>fail(new MizarError('CANCELLED','Wi-Fi request cancelled'));const timer=setTimeout(()=>fail(new MizarError('TIMEOUT','Wi-Fi query timed out')),remaining);cancels.add(cancel);try{options?.signal?.addEventListener('abort',cancel,{once:true});}catch{fail(new MizarError('INVALID_ARGUMENT','Wi-Fi signal registration failed'));}
      const work=Promise.resolve().then(()=>{const budget=timeout-(Date.now()-started);if(!settled&&budget<=0)fail(new MizarError('TIMEOUT','Wi-Fi waiting budget ended'));if(settled||disposed||options?.signal?.aborted){cancel();return undefined;}return operation==='getWifiCapabilities'?(port as ()=>Promise<unknown>).call(adapter):(port as (value:unknown)=>Promise<unknown>).call(adapter,{...options,timeout:budget,signal:controller.signal});});
      work.then(value=>{if(!settled&&Date.now()-started>=timeout)fail(new MizarError('TIMEOUT','Wi-Fi waiting budget ended'));if(settled)return;try{assertActive();const result=validate(value);settled=true;cleanup();resolve(result);}catch(error){fail(error);}},fail).finally(()=>{physical--;});
    });
  }
  function execute<T>(operation:keyof WifiPort,options:ReturnType<typeof wifiOptions>|undefined,validate:(value:unknown)=>T,publicOperation:string=operation,started=Date.now()):Promise<T>{
    assertActive();const timeout=options?.timeout??5000,remaining=timeout-(Date.now()-started),controller=createCancellationController();
    if(remaining<=0)return Promise.reject(new MizarError('TIMEOUT','Wi-Fi deadline ended before hook dispatch'));
    return new Promise<T>((resolve,reject)=>{
      let settled=false;const cleanup=()=>{clearTimeout(timer);cancels.delete(cancel);try{options?.signal?.removeEventListener('abort',cancel);}catch{}};
      const fail=(error:unknown)=>{if(settled)return;settled=true;cleanup();controller.abort();reject(new MizarError(failureCode(error),'Wi-Fi operation did not complete'));};
      const cancel=()=>fail(new MizarError('CANCELLED','Wi-Fi original owner retired'));
      const timer=setTimeout(()=>fail(new MizarError('TIMEOUT','Wi-Fi deadline includes public hook waiting')),remaining);cancels.add(cancel);
      try{options?.signal?.addEventListener('abort',cancel,{once:true});}catch{fail(new MizarError('INVALID_ARGUMENT','Wi-Fi signal registration failed'));}
      if(disposed||options?.signal?.aborted)cancel();
      const actual=Promise.resolve().then(()=>run(publicOperation,'NETWORK_ERROR',()=>{
        if(settled||disposed||controller.signal.aborted)throw new MizarError('CANCELLED','Wi-Fi cancelled before provider dispatch');
        if(Date.now()-started>=timeout)throw new MizarError('TIMEOUT','Wi-Fi deadline expired before provider dispatch');
        return invoke(operation,options?{...options,signal:controller.signal}:undefined,started,validate);
      }));
      actual.then(value=>{if(settled)return;if(Date.now()-started>=timeout){fail(new MizarError('TIMEOUT','Wi-Fi deadline ended'));return;}settled=true;cleanup();resolve(value);},fail);
    });
  }
  return {async getWifiCapabilities(){return execute('getWifiCapabilities',undefined,validateWifiCapabilities);},async getConnectedWifi(input){return execute('getConnectedWifi',wifiOptions(input),validateConnectedWifi);},async verifyWifiConnection(input){const entered=Date.now();assertActive();const target=snapshotVerifyWifiConnectionOptions(input);return execute('getConnectedWifi',target.wait,value=>verificationReceipt(validateConnectedWifi(value),target),'verifyWifiConnection',entered);},async getWifiList(input){const options=wifiOptions(input,true);return execute('getWifiList',options,value=>validateWifiList(value,options.limit!,false));},async scanWifi(input){const options=wifiOptions(input,true);return execute('scanWifi',options,value=>validateWifiList(value,options.limit!,true));},dispose(){if(disposed)return;disposed=true;for(const cancel of [...cancels])cancel();}};
}
