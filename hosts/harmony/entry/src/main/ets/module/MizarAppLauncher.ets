import { common, bundleManager, Want } from '@kit.AbilityKit';
import { util, url } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
interface AppTarget { key:string;url?:string;bundleName?:string;abilityName?:string }
interface AppTable { schema:number;platform:string;keys:string[];targets:AppTarget[] }
interface AppArgs { target?:string }
interface AppTargetCapability { key:string;canQuery:boolean;canLaunch:boolean }
interface AppCapabilities { configured:boolean;targets:AppTargetCapability[];source:string }
interface AppQuery { target:string;available:boolean|null;reason:string;source:string }
interface AppAccepted { target:string;accepted:boolean;source:string }
export class MizarAppLauncherError extends Error { code:string;constructor(code:string){super('Configured app operation did not complete.');this.code=code;} }
class LaunchJob {
  owner:MizarAppLauncher;target:string;terminal:boolean=false;timer:number=-1;
  resolve:(value:Object)=>void;reject:(error:MizarAppLauncherError)=>void;
  constructor(owner:MizarAppLauncher,target:string,resolve:(value:Object)=>void,reject:(error:MizarAppLauncherError)=>void){this.owner=owner;this.target=target;this.resolve=resolve;this.reject=reject;}
  cancel(code:string):void{if(this.terminal)return;this.terminal=true;if(this.timer!==-1)clearTimeout(this.timer);this.timer=-1;const reject=this.reject;this.resolve=(_value:Object):void=>{};this.reject=(_error:MizarAppLauncherError):void=>{};reject(new MizarAppLauncherError(code));}
}
/** Manual foreground launch of compiled targets only. A direct Ability can be
 * launched without privileged bundle enumeration; its query status is unknown.
 */
export class MizarAppLauncher {
  static operations:string[]=['getAppLauncherCapabilities','canOpenApp','launchApp'];
  private static jobs:Set<LaunchJob>=new Set<LaunchJob>();
  private context:common.UIAbilityContext;private foreground:()=>boolean;private keys:string[]=[];private targets:Map<string,AppTarget>=new Map<string,AppTarget>();private disposed:boolean=false;private invalid:boolean=false;
  constructor(context:common.UIAbilityContext,foreground:()=>boolean){this.context=context;this.foreground=foreground;try{this.load();}catch(_){this.invalid=true;}}
  static handles(action:string):boolean{return MizarAppLauncher.operations.includes(action);}
  private fields(value:Object,allowed:string[]):void{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some((key:string):boolean=>!allowed.includes(key)))throw new Error('Invalid packaged app-launcher fields.');}
  private match(value:string,expression:RegExp,maximum:number):boolean{return typeof value==='string'&&value.length>0&&value.length<=maximum&&expression.test(value);}
  private scheme(value:string):string{
    if(typeof value!=='string'||!value.length||new util.TextEncoder().encodeInto(value).byteLength>2048||/[\s\p{Z}\p{Cc}\p{Cf}\\"<>^`{}|]/u.test(value))throw new Error('Invalid fixed app URL.');
    for(let index:number=0;index<value.length;index++){const unit:number=value.charCodeAt(index);if(unit>=0xd800&&unit<=0xdbff){if(++index>=value.length||value.charCodeAt(index)<0xdc00||value.charCodeAt(index)>0xdfff)throw new Error('Invalid URL Unicode.');}else if(unit>=0xdc00&&unit<=0xdfff)throw new Error('Invalid URL Unicode.');}
    const parsed=url.URL.parseURL(value),scheme=parsed.protocol.slice(0,-1),decoded=decodeURIComponent(value);
    if(!this.match(scheme,/^[a-z][a-z0-9+.-]{0,63}$/,64)||parsed.username||parsed.password||/[\p{Cc}\p{Cf}\\]/u.test(decoded)||['http','https','file','content','intent','data','javascript','about','blob','tel','telprompt','sms','smsto','mms','mmsto','mailto','facetime','facetime-audio','app-settings','prefs','app-prefs'].includes(scheme))throw new Error('Custom app scheme required.');return scheme;
  }
  private load():void{
    const bytes=this.context.resourceManager.getRawFileContentSync('mizar-app-launcher.json');if(bytes.byteLength<1||bytes.byteLength>65536)throw new Error('Bounded packaged app-launcher table required.');
    const value=JSON.parse(new util.TextDecoder('utf-8',{fatal:true}).decodeWithStream(bytes)) as AppTable;this.fields(value,['schema','platform','keys','targets']);if(value.schema!==1||value.platform!=='harmony'||!Array.isArray(value.keys)||!Array.isArray(value.targets)||value.keys.length>16||value.targets.length>16)throw new Error('Invalid app-launcher schema/platform.');
    const keys:string[]=[];for(const key of value.keys){if(!this.match(key,/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/,64)||keys.includes(key))throw new Error('Invalid declared app key.');keys.push(key);}
    for(const target of value.targets){this.fields(target,['key','url','bundleName','abilityName']);if(!keys.includes(target.key)||this.targets.has(target.key))throw new Error('Undeclared native target.');
      if(target.url!==undefined){if(Object.keys(target).length!==2)throw new Error('Expected one fixed URL.');this.scheme(target.url);}
      else if(Object.keys(target).length!==3||!this.match(target.bundleName!,/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/,255)||!this.match(target.abilityName!,/^[A-Za-z][A-Za-z0-9_.]{0,126}$/,127))throw new Error('Expected a fixed visible Ability.');this.targets.set(target.key,target);
    }this.keys=keys;
  }
  async invoke(action:string,json:string):Promise<Object>{
    if(this.disposed)throw new MizarAppLauncherError('CANCELLED');if(this.invalid)throw new MizarAppLauncherError('SYSTEM_ERROR');if(!MizarAppLauncher.handles(action))throw new MizarAppLauncherError('UNSUPPORTED');let args:AppArgs;
    try{args=JSON.parse(json) as AppArgs;this.fields(args,action==='getAppLauncherCapabilities'?[]:['target']);}catch(_){throw new MizarAppLauncherError('INVALID_ARGUMENT');}
    if(action==='getAppLauncherCapabilities'){const targets:AppTargetCapability[]=[];for(const key of this.keys){const target=this.targets.get(key);targets.push({key:key,canQuery:target?.url!==undefined&&canIUse('SystemCapability.BundleManager.BundleFramework.Core'),canLaunch:target!==undefined});}const result:AppCapabilities={configured:this.targets.size>0,targets:targets,source:'harmony-app-launcher'};return result;}
    if(Object.keys(args).length!==1||!this.match(args.target!,/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/,64))throw new MizarAppLauncherError('INVALID_ARGUMENT');if(!this.keys.length)throw new MizarAppLauncherError('UNSUPPORTED');if(!this.keys.includes(args.target!))throw new MizarAppLauncherError('INVALID_ARGUMENT');const target=this.targets.get(args.target!);if(!target)throw new MizarAppLauncherError('UNSUPPORTED');if(!this.foreground())throw new MizarAppLauncherError('CANCELLED');
    if(action==='canOpenApp'){let available:boolean|null=null;if(target.url!==undefined&&canIUse('SystemCapability.BundleManager.BundleFramework.Core')){try{available=bundleManager.canOpenLink(target.url);}catch(error){const code=(error as BusinessError).code;if(code!==17700056&&code!==201)throw new MizarAppLauncherError('SYSTEM_ERROR');}}if(this.disposed||!this.foreground())throw new MizarAppLauncherError('CANCELLED');const result:AppQuery={target:target.key,available:available,reason:available===null?'query-unavailable':available?'handler':'no-handler',source:'harmony-app-launcher'};return result;}
    if(MizarAppLauncher.jobs.size>=4)throw new MizarAppLauncherError('RESOURCE_EXHAUSTED');return new Promise<Object>((resolve:(value:Object)=>void,reject:(error:MizarAppLauncherError)=>void):void=>{const job=new LaunchJob(this,target.key,resolve,reject);MizarAppLauncher.jobs.add(job);job.timer=setTimeout(():void=>job.cancel('TIMEOUT'),15000);this.launch(job,target);});
  }
  private async launch(job:LaunchJob,target:AppTarget):Promise<void>{
    let code:string='';try{const want:Want=target.url!==undefined?{action:'ohos.want.action.viewData',entities:['entity.system.browsable'],uri:target.url}:{bundleName:target.bundleName,abilityName:target.abilityName};await this.context.startAbility(want);}catch(error){const status=(error as BusinessError).code;code=status===201||status===16000004||status===16000005?'PERMISSION_DENIED':status===16000001||status===16000019?'UNSUPPORTED':'SYSTEM_ERROR';}
    MizarAppLauncher.jobs.delete(job);if(job.timer!==-1)clearTimeout(job.timer);job.timer=-1;if(job.terminal)return;if(this.disposed){job.cancel('CANCELLED');return;}job.terminal=true;if(code)job.reject(new MizarAppLauncherError(code));else{const result:AppAccepted={target:job.target,accepted:true,source:'harmony-app-launcher'};job.resolve(result);}
  }
  dispose():void{this.disposed=true;MizarAppLauncher.jobs.forEach((job:LaunchJob):void=>{if(job.owner===this)job.cancel('CANCELLED');});}
}
