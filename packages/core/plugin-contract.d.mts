export type PluginPermissionName='camera'|'microphone'|'photos'|'location'|'notifications'|'videos'|'photos-add-only'|'location-when-in-use'|'contacts'|'calendar'|'calendar-write-only'|'calendar-full-access'|'reminders'|'speech'|'app-tracking-transparency'|'bluetooth'|'bluetooth-scan'|'bluetooth-connect'|'bluetooth-advertise';
export interface PluginContract {
  readonly schema:1;
  readonly requires?:{readonly operations?:readonly string[];readonly plugins?:readonly {readonly name:string;readonly versions?:readonly string[]}[]};
  readonly permissions?:readonly {readonly name:PluginPermissionName;readonly scope:'system'|'browser'|'mini-program';readonly allowLimited?:boolean}[];
  readonly resources?:readonly {readonly key:string;readonly kind:'managed-file'|'listener'|'native-session';readonly scope:'runtime-owned'|'external-user-grant'|'app-installation'|'process-cache';readonly maxCount:number;readonly maxBytes?:number}[];
  readonly methods?:Readonly<Record<string,{readonly timeout?:number;readonly maxConcurrent?:number;readonly effect?:'read'|'write';readonly requires?:readonly string[];readonly permissions?:readonly PluginPermissionName[];readonly resources?:readonly string[]}>>;
  readonly native?:{readonly key:string;readonly bridgeVersion:'2';readonly version:string;readonly methods:readonly string[]};
}
export interface NativeModuleCatalog {readonly schema:1;readonly bridgeVersion:'2';readonly metadataOnly:true;readonly source:'android-native-registry'|'ios-native-registry'|'harmony-native-registry';readonly modules:readonly {readonly key:string;readonly version:string;readonly scope:'runtime';readonly operations:readonly string[]}[]}
export class PluginContractError extends TypeError {readonly code:string;constructor(code:string,message:string)}
export function validatePluginContract(input:unknown):PluginContract|undefined;
export function validateNativeModuleCatalog(input:unknown):NativeModuleCatalog;
export function permissionScopeForTarget(target:unknown):'system'|'browser'|'mini-program'|null;
export function assertPluginRequirements(contract:PluginContract|undefined,facts:{canIUse:(name:string)=>boolean;plugins:Readonly<Record<string,string>>},method?:string):void;
export function assertPluginNativeCatalog(contract:PluginContract|undefined,input:unknown):NativeModuleCatalog|undefined;
