import { wifiManager } from '@kit.ConnectivityKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';

interface JoinArgs { mode?:string;ssid?:string;security?:string;passphrase?:string;acknowledgeSystemStorage?:boolean;requestId?:string;timeout?:number }
interface JoinCapabilities { source:string;modes:string[];conditions:string[];appLocal:boolean;connectionVerification:boolean;defaultRequestRouting:string;securityTypes:string[] }
interface JoinReceipt { source:string;scope:string;configuration:string;persistence:string;connection:string;internet:string;defaultRequestRouting:string }
export interface WifiJoinSource {
  available():boolean;
  supportsWpa3():boolean;
  add(ssid:string,security:string,passphrase:string|undefined):Promise<number>;
  confirm(networkId:number):Promise<void>;
}
class HarmonyJoinSource implements WifiJoinSource {
  available():boolean{return canIUse('SystemCapability.Communication.WiFi.STA');}
  supportsWpa3():boolean{return typeof wifiManager.isFeatureSupported==='function'&&wifiManager.isFeatureSupported(0x08000000);}
  add(ssid:string,security:string,passphrase:string|undefined):Promise<number>{
    const configuration:wifiManager.WifiDeviceConfig={ssid:ssid,preSharedKey:passphrase??'',securityType:security==='open'?wifiManager.WifiSecurityType.WIFI_SEC_TYPE_OPEN:security==='wpa3-personal'?wifiManager.WifiSecurityType.WIFI_SEC_TYPE_SAE:wifiManager.WifiSecurityType.WIFI_SEC_TYPE_PSK};
    return wifiManager.addCandidateConfig(configuration);
  }
  confirm(networkId:number):Promise<void>{return wifiManager.connectToCandidateConfigWithUserAction(networkId);}
}
export class MizarWifiJoinError extends Error { code:string;constructor(code:string){super('Wi-Fi join did not complete.');this.code=code;} }
class JoinTask {
  owner:MizarWifiJoin;identifier:string;deadline:number;ended:string|undefined=undefined;timer:number=-1;finished:boolean=false;resultReceived:boolean=false;cleanupUnknown:boolean=false;
  resolve:(value:Object|null)=>void;reject:(error:MizarWifiJoinError)=>void;
  constructor(owner:MizarWifiJoin,id:string,timeout:number,resolve:(value:Object|null)=>void,reject:(error:MizarWifiJoinError)=>void){this.owner=owner;this.identifier=id;this.deadline=Date.now()+timeout;this.resolve=resolve;this.reject=reject;}
}
/** API20 ordinary candidate + user-action APIs. No scan/enableWifi/system permission, credential journal or rollback. */
export class MizarWifiJoin {
  static operations:string[]=['getWifiJoinCapabilities','requestWifiJoin','cancelWifiJoin'];
  private static physical:JoinTask|undefined=undefined;
  private task:JoinTask|undefined=undefined;private disposed:boolean=false;
  private source:WifiJoinSource;private foreground:()=>boolean;private alive:()=>boolean;
  constructor(foreground:()=>boolean,alive:()=>boolean,source?:WifiJoinSource){this.foreground=foreground;this.alive=alive;this.source=source??new HarmonyJoinSource();}
  static handles(action:string):boolean{return MizarWifiJoin.operations.includes(action);}
  private fields(raw:Object,allowed:string[]):void{if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some((key:string):boolean=>!allowed.includes(key)))throw new MizarWifiJoinError('INVALID_ARGUMENT');}
  private identifier(value:string|undefined):string{if(typeof value!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/.test(value))throw new MizarWifiJoinError('INVALID_ARGUMENT');return value;}
  private ssid(value:string|undefined):string{
    if(typeof value!=='string'||!value.length||value.length>32||/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value))throw new MizarWifiJoinError('INVALID_ARGUMENT');
    for(let index:number=0;index<value.length;index++){const c:number=value.charCodeAt(index);if(c>=0xd800&&c<=0xdbff){if(++index>=value.length||value.charCodeAt(index)<0xdc00||value.charCodeAt(index)>0xdfff)throw new MizarWifiJoinError('INVALID_ARGUMENT');}else if(c>=0xdc00&&c<=0xdfff)throw new MizarWifiJoinError('INVALID_ARGUMENT');}
    if(new util.TextEncoder().encodeInto(value).byteLength>32)throw new MizarWifiJoinError('INVALID_ARGUMENT');return value;
  }
  private normalize(raw:JoinArgs):JoinArgs{
    this.fields(raw,['mode','ssid','security','passphrase','acknowledgeSystemStorage','requestId','timeout']);
    const id:string=this.identifier(raw.requestId);if(typeof raw.mode!=='string'||!['device-configuration','temporary-device','app-local'].includes(raw.mode))throw new MizarWifiJoinError('INVALID_ARGUMENT');
    if(raw.mode!=='device-configuration')throw new MizarWifiJoinError('UNSUPPORTED');
    if(raw.acknowledgeSystemStorage!==true||typeof raw.timeout!=='number'||!Number.isInteger(raw.timeout)||raw.timeout<1||raw.timeout>300000)throw new MizarWifiJoinError('INVALID_ARGUMENT');
    const ssid:string=this.ssid(raw.ssid);if(!['open','wpa2-personal','wpa3-personal'].includes(raw.security??'')||raw.security==='open'&&raw.passphrase!==undefined||raw.security!=='open'&&(typeof raw.passphrase!=='string'||!/^[\x20-\x7e]{8,63}$/.test(raw.passphrase)))throw new MizarWifiJoinError('INVALID_ARGUMENT');
    const result:JoinArgs={mode:'device-configuration',ssid:ssid,security:raw.security,requestId:id,timeout:raw.timeout,acknowledgeSystemStorage:true};if(raw.passphrase!==undefined)result.passphrase=raw.passphrase;return result;
  }
  private error(error:BusinessError):string{if(error instanceof MizarWifiJoinError)return error.code;return error.code===201?'PERMISSION_DENIED':error.code===801?'UNSUPPORTED':error.code===2501006?'CANCELLED':error.code===2501005?'TIMEOUT':error.code===401||error.code===2501007?'INVALID_ARGUMENT':'NETWORK_ERROR';}
  private mark(task:JoinTask|undefined,code:string):void{if(task&&!task.finished&&task.ended===undefined)task.ended=code;}
  private finish(task:JoinTask,error:string|undefined):void{
    if(task.finished||task.resultReceived)return;task.resultReceived=true;
    if(task.ended===undefined&&Date.now()>=task.deadline)this.mark(task,'TIMEOUT');
    if(task.timer!==-1){const timer:number=task.timer;task.timer=-1;try{clearTimeout(timer);}catch(_){task.cleanupUnknown=true;this.mark(task,'NETWORK_ERROR');return;}}
    task.finished=true;if(MizarWifiJoin.physical===task)MizarWifiJoin.physical=undefined;if(this.task===task)this.task=undefined;
    const ended:string|undefined=task.ended??error;
    if(ended!==undefined||this.disposed||!this.alive()){task.reject(new MizarWifiJoinError(ended??'CANCELLED'));return;}
    const receipt:JoinReceipt={source:'harmony-wifi-candidate',scope:'device-configuration',configuration:'accepted',persistence:'os-managed',connection:'not-verified',internet:'not-verified',defaultRequestRouting:'unchanged'};task.resolve(receipt);
  }
  private async run(task:JoinTask,input:JoinArgs):Promise<void>{
    let error:string|undefined=undefined;
    try{
      let actual:Promise<number>;
      try{actual=this.source.add(input.ssid!,input.security!,input.passphrase);}
      catch(cause){const failure:BusinessError=cause as BusinessError;if(![201,401,801].includes(failure.code)){this.mark(task,'NETWORK_ERROR');return;}throw cause as Error;}
      finally{input.ssid=undefined;input.passphrase=undefined;input.security=undefined;}
      const networkId:number=await actual;
      if(!Number.isInteger(networkId)||networkId<0)throw new MizarWifiJoinError('NETWORK_ERROR');
      if(task.ended!==undefined||this.disposed||!this.alive()||!this.foreground())throw new MizarWifiJoinError(task.ended??'CANCELLED');
      if(Date.now()>=task.deadline)throw new MizarWifiJoinError('TIMEOUT');
      // Actual add ACK is not connection proof. Only explicit OS user-action is attempted; no read/match claim.
      let confirmation:Promise<void>;
      try{confirmation=this.source.confirm(networkId);}
      catch(cause){const failure:BusinessError=cause as BusinessError;if(![201,401,801].includes(failure.code)){this.mark(task,'NETWORK_ERROR');return;}throw cause as Error;}
      await confirmation;
    }catch(cause){error=this.error(cause as BusinessError);}
    this.finish(task,error);
  }
  invoke(action:string,serialized:string):Promise<Object|null>{
    try{
      if(typeof serialized!=='string'||serialized.length>4096)throw new MizarWifiJoinError('INVALID_ARGUMENT');let raw:JoinArgs;try{raw=JSON.parse(serialized) as JoinArgs;}catch(_){throw new MizarWifiJoinError('INVALID_ARGUMENT');}
      if(!MizarWifiJoin.handles(action))throw new MizarWifiJoinError('UNSUPPORTED');
      if(action==='getWifiJoinCapabilities'){this.fields(raw,[]);if(this.disposed||!this.alive())throw new MizarWifiJoinError('CANCELLED');const available:boolean=this.source.available();const securityTypes:string[]=available?['open','wpa2-personal']:[];if(available&&this.source.supportsWpa3())securityTypes.push('wpa3-personal');const receipt:JoinCapabilities={source:'harmony-wifi-candidate',modes:available?['device-configuration']:[],conditions:['requires-foreground','requires-set-wifi-info-permission','requires-system-user-confirmation','os-may-persist-credentials'],appLocal:false,connectionVerification:false,defaultRequestRouting:'unchanged',securityTypes:securityTypes};return Promise.resolve(receipt);}
      if(action==='cancelWifiJoin'){this.fields(raw,['requestId']);if(Object.keys(raw).length!==1)throw new MizarWifiJoinError('INVALID_ARGUMENT');const id:string=this.identifier(raw.requestId);if(this.task?.identifier===id)this.mark(this.task,'CANCELLED');return Promise.resolve(null);}
      const input:JoinArgs=this.normalize(raw);raw.ssid=undefined;raw.passphrase=undefined;
      if(this.disposed||!this.alive()||!this.foreground())throw new MizarWifiJoinError('CANCELLED');if(!this.source.available())throw new MizarWifiJoinError('UNSUPPORTED');if(MizarWifiJoin.physical)throw new MizarWifiJoinError('RESOURCE_EXHAUSTED');
      if(input.security==='wpa3-personal'&&!this.source.supportsWpa3())throw new MizarWifiJoinError('UNSUPPORTED');
      return new Promise<Object|null>((resolve:(value:Object|null)=>void,reject:(error:MizarWifiJoinError)=>void):void=>{
        const task:JoinTask=new JoinTask(this,input.requestId!,input.timeout!,resolve,reject);this.task=task;MizarWifiJoin.physical=task;
        try{task.timer=setTimeout(():void=>this.mark(task,'TIMEOUT'),input.timeout!);}
        catch(_){task.cleanupUnknown=true;this.mark(task,'NETWORK_ERROR');input.ssid=undefined;input.passphrase=undefined;return;}
        this.run(task,input);
      });
    }catch(error){return Promise.reject(error instanceof MizarWifiJoinError?error:new MizarWifiJoinError(this.error(error as BusinessError)));}
  }
  pendingSystemAction():boolean{return this.task!==undefined&&!this.task.resultReceived;}
  dispose():void{this.disposed=true;this.mark(this.task,'CANCELLED');}
}
