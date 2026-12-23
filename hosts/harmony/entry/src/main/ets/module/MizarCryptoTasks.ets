import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';
import { BusinessError, systemDateTime } from '@kit.BasicServicesKit';

export class MizarCryptoTaskError extends Error { code:string;constructor(code:string){super('Owned cryptographic work or cleanup did not complete.');this.code=code;} }
interface CryptoArgs { algorithm:string;data:string;size:number;requestId:string;timeout:number;key?:string;keySize?:number }
interface CryptoReceipt { algorithm:string;hash:string;size:number;source:string }
interface CancelReceipt { requested:boolean }
export interface CryptoTaskCapabilities { digest:string[];hmac:string[];source:string;maxMessageBytes:number;maxKeyBytes:number;maxPhysicalTasks:number }
class CryptoTask {
  args:CryptoArgs;deadline:number;cancelled:string='';unknown:boolean=false;input:Uint8Array|undefined=undefined;key:Uint8Array|undefined=undefined;output:Uint8Array|undefined=undefined;
  symKey:cryptoFramework.SymKey|undefined=undefined;mac:cryptoFramework.Mac|undefined=undefined;md:cryptoFramework.Md|undefined=undefined;
  constructor(args:CryptoArgs,deadline:number){this.args=args;this.deadline=deadline;}
}
function exact(value:Object,names:string[]):void{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new MizarCryptoTaskError('INVALID_ARGUMENT');
  const keys:string[]=Object.keys(value);
  if(keys.length!==names.length||keys.some((key:string):boolean=>!names.includes(key)))throw new MizarCryptoTaskError('INVALID_ARGUMENT');
}
function integer(value:number,min:number,max:number):void{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max)throw new MizarCryptoTaskError('INVALID_ARGUMENT');}
function identifier(value:string):void{if(typeof value!=='string'||!/^[A-Za-z0-9_.:-]{1,160}$/.test(value))throw new MizarCryptoTaskError('INVALID_ARGUMENT');}
function base64(value:string,size:number):void{
  if(typeof value!=='string'||value.length%4!==0||value.length!==4*Math.ceil(size/3))throw new MizarCryptoTaskError('INVALID_ARGUMENT');const length=value.length,padding=length===0?0:value.endsWith('==')?2:value.endsWith('=')?1:0;
  if(length/4*3-padding!==size)throw new MizarCryptoTaskError('INVALID_ARGUMENT');const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for(let i=0;i<length-padding;i++)if(alphabet.indexOf(value.charAt(i))<0)throw new MizarCryptoTaskError('INVALID_ARGUMENT');
  if(length>0){const last=alphabet.indexOf(value.charAt(length-padding-1));if(padding===2&&(last&15)!==0||padding===1&&(last&3)!==0)throw new MizarCryptoTaskError('INVALID_ARGUMENT');}
}
/** Real CryptoFramework asynchronous native work. Cancellation never ends the
 * original OS Promise; a SymKey clearMem exception keeps its exact native owner
 * and process-wide physical slot, without a speculative retry or key export. */
export class MizarCryptoTasks {
  static readonly operations:string[]=['getCryptoTaskCapabilities','cryptoDigest','cryptoHmac','cancelCryptoTask'];
  private static physical:Set<CryptoTask>=new Set<CryptoTask>();
  private owned:Map<string,CryptoTask>=new Map<string,CryptoTask>();private disposed:boolean=false;
  private now():number{return systemDateTime.getUptime(systemDateTime.TimeType.STARTUP,false);}
  capabilities():CryptoTaskCapabilities {
    const digest:string[]=[],hmac:string[]=[];
    if(!this.disposed){for(const algorithm of ['SHA384','SHA512'])try{const md=cryptoFramework.createMd(algorithm);if(typeof md.update==='function'&&typeof md.digest==='function')digest.push(algorithm==='SHA384'?'SHA-384':'SHA-512');}catch(_){}
      try{const mac=cryptoFramework.createMac('SHA256'),generator=cryptoFramework.createSymKeyGenerator('HMAC');if(typeof mac.init==='function'&&typeof mac.update==='function'&&typeof mac.doFinal==='function'&&typeof generator.convertKey==='function')hmac.push('HMAC-SHA256');}catch(_){}
    }
    const result:CryptoTaskCapabilities={digest:digest,hmac:hmac,source:'harmony-crypto',maxMessageBytes:2097152,maxKeyBytes:4096,maxPhysicalTasks:4};return result;
  }
  private check(task:CryptoTask):void{if(this.disposed)throw new MizarCryptoTaskError('CANCELLED');if(task.cancelled)throw new MizarCryptoTaskError(task.cancelled);if(this.now()>=task.deadline)throw new MizarCryptoTaskError('TIMEOUT');}
  async invoke(action:string,json:string):Promise<Object>{
    const receivedAt=this.now();let args:CryptoArgs;
    try{
      if(typeof json!=='string'||json.length>2802688)throw new Error();args=JSON.parse(json) as CryptoArgs;
      const names=json.match(/"(?:[^"\\]|\\.)*"\s*:/g);if((names?names.length:0)!==Object.keys(args).length)throw new Error();
      if(action==='getCryptoTaskCapabilities'){exact(args,[]);return this.capabilities();}
      if(action==='cancelCryptoTask'){exact(args,['requestId']);identifier(args.requestId);const task=this.owned.get(args.requestId);if(task&&!task.unknown&&!task.cancelled)task.cancelled='CANCELLED';const receipt:CancelReceipt={requested:task!==undefined&&!task.unknown};return receipt;}
      const hmac=action==='cryptoHmac';if(!hmac&&action!=='cryptoDigest')throw new MizarCryptoTaskError('UNSUPPORTED');exact(args,hmac?['algorithm','key','keySize','data','size','requestId','timeout']:['algorithm','data','size','requestId','timeout']);
      if(hmac?args.algorithm!=='HMAC-SHA256':!['SHA-384','SHA-512'].includes(args.algorithm))throw new MizarCryptoTaskError('UNSUPPORTED');identifier(args.requestId);integer(args.timeout,1,120000);integer(args.size,0,2097152);base64(args.data,args.size);
      if(hmac){if(args.keySize===undefined||args.key===undefined)throw new Error();integer(args.keySize,1,4096);base64(args.key,args.keySize);}
    }catch(error){throw error instanceof MizarCryptoTaskError?error:new MizarCryptoTaskError('INVALID_ARGUMENT');}
    if(this.disposed)throw new MizarCryptoTaskError('CANCELLED');if(this.now()>=receivedAt+args.timeout)throw new MizarCryptoTaskError('TIMEOUT');if(this.owned.has(args.requestId))throw new MizarCryptoTaskError('INVALID_ARGUMENT');
    if(MizarCryptoTasks.physical.size>=4)throw new MizarCryptoTaskError('RESOURCE_EXHAUSTED');const capabilities=this.capabilities();if(!(args.algorithm==='HMAC-SHA256'?capabilities.hmac:capabilities.digest).includes(args.algorithm))throw new MizarCryptoTaskError('UNSUPPORTED');
    const task=new CryptoTask(args,receivedAt+args.timeout);this.owned.set(args.requestId,task);MizarCryptoTasks.physical.add(task);let receipt:CryptoReceipt|undefined=undefined,code:string='';
    try{
      this.check(task);task.input=new util.Base64Helper().decodeSync(args.data);if(!(task.input instanceof Uint8Array)||task.input.length!==args.size)throw new MizarCryptoTaskError('INVALID_ARGUMENT');args.data='';
      if(args.algorithm==='HMAC-SHA256'){
        const key=args.key,keySize=args.keySize;if(key===undefined||keySize===undefined)throw new MizarCryptoTaskError('INVALID_ARGUMENT');task.key=new util.Base64Helper().decodeSync(key);args.key='';if(!(task.key instanceof Uint8Array)||task.key.length!==keySize)throw new MizarCryptoTaskError('INVALID_ARGUMENT');
        this.check(task);const generator=cryptoFramework.createSymKeyGenerator('HMAC');task.symKey=await generator.convertKey({data:task.key});this.check(task);
        if(!task.symKey||typeof task.symKey.clearMem!=='function')throw new MizarCryptoTaskError('UNSUPPORTED');task.mac=cryptoFramework.createMac('SHA256');await task.mac.init(task.symKey);this.check(task);
      }else{task.md=cryptoFramework.createMd(args.algorithm==='SHA-384'?'SHA384':'SHA512');this.check(task);}
      for(let offset=0;offset<task.input.length;offset+=16384){this.check(task);const part=task.input.subarray(offset,Math.min(offset+16384,task.input.length));if(task.mac)await task.mac.update({data:part});else if(task.md)await task.md.update({data:part});else throw new MizarCryptoTaskError('SYSTEM_ERROR');this.check(task);}
      this.check(task);const blob=task.mac?await task.mac.doFinal():task.md?await task.md.digest():undefined;task.output=blob?.data;this.check(task);
      const expected=args.algorithm==='SHA-384'?48:args.algorithm==='SHA-512'?64:32;if(!(task.output instanceof Uint8Array)||task.output.length!==expected)throw new MizarCryptoTaskError('SYSTEM_ERROR');
      let hash='';for(const byte of task.output)hash+=byte.toString(16).padStart(2,'0');receipt={algorithm:args.algorithm,hash:hash,size:args.size,source:'harmony-crypto'};
    }catch(error){code=error instanceof MizarCryptoTaskError?error.code:(error as BusinessError).code===801?'UNSUPPORTED':'SYSTEM_ERROR';}
    finally{
      if(task.symKey)try{if(typeof task.symKey.clearMem!=='function')throw new Error();task.symKey.clearMem();task.symKey=undefined;}catch(_){task.unknown=true;code='SYSTEM_ERROR';}
      if(task.input)task.input.fill(0);if(task.key)task.key.fill(0);if(task.output)task.output.fill(0);args.data='';args.key='';
      if(!task.unknown){task.input=undefined;task.key=undefined;task.output=undefined;task.mac=undefined;task.md=undefined;this.owned.delete(args.requestId);MizarCryptoTasks.physical.delete(task);}
    }
    if(task.unknown)throw new MizarCryptoTaskError('SYSTEM_ERROR');if(this.disposed)throw new MizarCryptoTaskError('CANCELLED');if(task.cancelled)throw new MizarCryptoTaskError(task.cancelled);if(this.now()>=task.deadline)throw new MizarCryptoTaskError('TIMEOUT');if(code)throw new MizarCryptoTaskError(code);if(!receipt)throw new MizarCryptoTaskError('SYSTEM_ERROR');return receipt;
  }
  dispose():void{if(this.disposed)return;this.disposed=true;for(const task of this.owned.values())if(!task.cancelled)task.cancelled='CANCELLED';}
}
