import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import * as fontGlue from 'libmizarfontglue.so';
import { MizarFontFormat } from './MizarFontFormat';
import { DocumentFileLease } from './MizarDocumentAccess';
export interface FontFiles { acquireDocumentFileLease(id:string):DocumentFileLease|undefined;releaseDocumentFileLease(token:string):boolean }
interface FontArgs {fileId?:string;family?:string;timeout?:number}
interface FontReceipt {family:string;source:string;scope:string;physicalLifetime:string}
interface FontCapabilities {available:boolean;supportedFormats:string[];maxBytes:number;maxRuntimeFamilies:number;maxProcessFamilies:number;maxProcessBytes:number;source:string;scope:string;physicalLifetime:string}
export class MizarFontError extends Error {code:string;constructor(code:string){super('Owned font registration did not complete; physical caches may retain their budget.');this.code=code;}}
class FontJob {
  alias:string;lease:DocumentFileLease|undefined;size:number;deadline:number;terminal:boolean=false;pinned:boolean=false;attempted:boolean=false;timer:number=-1;owner:FontFiles|undefined;
  resolve:(result:Object)=>void;reject:(error:MizarFontError)=>void;
  constructor(alias:string,lease:DocumentFileLease,size:number,deadline:number,files:FontFiles,resolve:(result:Object)=>void,reject:(error:MizarFontError)=>void){this.alias=alias;this.lease=lease;this.size=size;this.deadline=deadline;this.owner=files;this.resolve=resolve;this.reject=reject;}
  cancel(code:string):void{if(this.terminal)return;this.terminal=true;const reject=this.reject;this.resolve=(_value:Object):void=>{};this.reject=(_error:MizarFontError):void=>{};reject(new MizarFontError(code));}
}
/** NAPI has the real OS ACK and its own global buffer budget. No ArkUI-only
 * registration, URL fetch, arbitrary path, font-name takeover or unsafe unload.
 */
export class MizarFontFace {
  static operations:string[]=['getFontCapabilities','loadFontFace'];private static process:Map<string,FontJob>=new Map<string,FontJob>();private static bytes:number=0;private static unknown:Set<FontJob>=new Set<FontJob>();
  private files:FontFiles;private active:()=>boolean;private disposed:boolean=false;private families:number=0;private jobs:Set<FontJob>=new Set<FontJob>();
  constructor(files:FontFiles,active:()=>boolean){this.files=files;this.active=active;}
  static handles(action:string):boolean{return MizarFontFace.operations.includes(action);}
  private check(job?:FontJob):void{if(this.disposed||!this.active())throw new MizarFontError('CANCELLED');if(job&&(job.terminal||Date.now()>=job.deadline))throw new MizarFontError(job.terminal?'CANCELLED':'TIMEOUT');}
  private available():boolean{try{return canIUse('SystemCapability.Graphics.Drawing')&&fontGlue.available();}catch(_){return false;}}
  private fields(value:Object,allowed:string[]):void{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some((key:string):boolean=>!allowed.includes(key)))throw new MizarFontError('INVALID_ARGUMENT');}
  async invoke(action:string,json:string):Promise<Object>{this.check();let args:FontArgs;try{if(json.length>2048)throw new Error();args=JSON.parse(json) as FontArgs;this.fields(args,action==='getFontCapabilities'?[]:['fileId','family','timeout']);}catch(_){throw new MizarFontError('INVALID_ARGUMENT');}
    if(action==='getFontCapabilities'){const available=this.available();const value:FontCapabilities={available:available,supportedFormats:available?['ttf','otf']:[],maxBytes:2097152,maxRuntimeFamilies:8,maxProcessFamilies:32,maxProcessBytes:67108864,source:'harmony-lynx-font',scope:'runtime-family',physicalLifetime:'process-cache'};return value;}
    if(action!=='loadFontFace'||!this.available())throw new MizarFontError('UNSUPPORTED');if(typeof args.fileId!=='string'||!/^[A-Za-z0-9_.:-]{1,256}$/.test(args.fileId)||typeof args.family!=='string'||!/^[A-Za-z0-9][A-Za-z0-9-]{0,47}$/.test(args.family)||args.timeout!==undefined&&(!Number.isSafeInteger(args.timeout)||args.timeout<1||args.timeout>120000))throw new MizarFontError('INVALID_ARGUMENT');if(MizarFontFace.unknown.size>=32||this.families>=8||MizarFontFace.process.size>=32)throw new MizarFontError('RESOURCE_EXHAUSTED');
    const lease=this.files.acquireDocumentFileLease(args.fileId);if(!lease)throw new MizarFontError('INVALID_ARGUMENT');let info:fileIo.Stat;try{info=fileIo.lstatSync(lease.path);if(!info.isFile()||info.isSymbolicLink()||!Number.isSafeInteger(info.size)||info.size<1||info.size>2097152||info.size>67108864-MizarFontFace.bytes)throw new MizarFontError(info.size>2097152||info.size>67108864-MizarFontFace.bytes?'RESOURCE_EXHAUSTED':'MEDIA_ERROR');}catch(error){if(!this.files.releaseDocumentFileLease(lease.token)){const pending=new FontJob('',lease,0,0,this.files,(_value:Object):void=>{},(_error:MizarFontError):void=>{});pending.pinned=true;MizarFontFace.unknown.add(pending);}throw this.failure(error as Error);}
    let alias:string='';for(let index:number=0;index<8;index++){const candidate='mzfont_'+util.generateRandomUUID(false).slice(0,8)+'_'+args.family;if(/^mzfont_[0-9a-f]{8}_[A-Za-z0-9][A-Za-z0-9-]{0,47}$/.test(candidate)&&!MizarFontFace.process.has(candidate)){alias=candidate;break;}}if(!alias){if(!this.files.releaseDocumentFileLease(lease.token)){const pending=new FontJob('',lease,0,0,this.files,(_value:Object):void=>{},(_error:MizarFontError):void=>{});pending.pinned=true;MizarFontFace.unknown.add(pending);throw new MizarFontError('MEDIA_ERROR');}throw new MizarFontError('RESOURCE_EXHAUSTED');}
    return new Promise<Object>((resolve:(result:Object)=>void,reject:(error:MizarFontError)=>void):void=>{const timeout=args.timeout??30000,job=new FontJob(alias,lease,info.size,Date.now()+timeout,this.files,resolve,reject);MizarFontFace.process.set(alias,job);MizarFontFace.bytes+=job.size;this.families++;this.jobs.add(job);job.timer=setTimeout(():void=>job.cancel('TIMEOUT'),timeout);this.load(job,info);});
  }
  private failure(error:Error):MizarFontError{return error instanceof MizarFontError?error:new MizarFontError('MEDIA_ERROR');}
  private async load(job:FontJob,before:fileIo.Stat):Promise<void>{let bytes:Uint8Array|undefined=undefined,file:fileIo.File|undefined=undefined,error:MizarFontError|undefined=undefined;
    try{this.check(job);file=fileIo.openSync(job.lease!.path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);const actual=fileIo.statSync(file.fd);if(!actual.isFile()||actual.ino!==before.ino||actual.size!==before.size)throw new MizarFontError('MEDIA_ERROR');bytes=new Uint8Array(job.size);let offset:number=0;while(offset<bytes.byteLength){this.check(job);const part=new ArrayBuffer(Math.min(65536,bytes.byteLength-offset));let count:number=0;try{count=await fileIo.read(file.fd,part);if(!Number.isSafeInteger(count)||count<=0||count>part.byteLength)throw new MizarFontError('MEDIA_ERROR');bytes.set(new Uint8Array(part,0,count),offset);}finally{new Uint8Array(part).fill(0);}offset+=count;}if(await fileIo.read(file.fd,new ArrayBuffer(1))!==0||fileIo.statSync(file.fd).ino!==actual.ino||fileIo.statSync(file.fd).size!==actual.size)throw new MizarFontError('MEDIA_ERROR');MizarFontFormat.validate(bytes);
    }catch(failure){error=this.failure(failure as Error);}finally{if(file){const closing=file;file=undefined;try{fileIo.closeSync(closing);}catch(_){job.pinned=true;error=new MizarFontError('MEDIA_ERROR');}}}
    try{if(!error){this.check(job);if(!this.files.releaseDocumentFileLease(job.lease!.token)){job.pinned=true;throw new MizarFontError('MEDIA_ERROR');}job.lease=undefined;this.check(job);job.attempted=true;const status=fontGlue.registerFont(job.alias,bytes!.buffer as ArrayBuffer);if(!Number.isSafeInteger(status))throw new MizarFontError('MEDIA_ERROR');job.attempted=status>=0;if(status!==0)throw new MizarFontError(status===-1?'UNSUPPORTED':status===-2?'RESOURCE_EXHAUSTED':'MEDIA_ERROR');}}
    catch(failure){error=this.failure(failure as Error);}finally{bytes?.fill(0);bytes=undefined;}
    if(job.lease){try{if(job.pinned||!this.files.releaseDocumentFileLease(job.lease.token)){job.pinned=true;error=new MizarFontError('MEDIA_ERROR');}else job.lease=undefined;}catch(_){job.pinned=true;error=new MizarFontError('MEDIA_ERROR');}}
    if(job.timer!==-1)clearTimeout(job.timer);job.timer=-1;this.jobs.delete(job);if(job.pinned)MizarFontFace.unknown.add(job);else job.owner=undefined;if(!job.attempted&&!job.pinned&&MizarFontFace.process.delete(job.alias)){MizarFontFace.bytes-=job.size;this.families--;}
    if(job.terminal)return;try{this.check(job);}catch(failure){error=this.failure(failure as Error);}job.terminal=true;const resolve=job.resolve,reject=job.reject;job.resolve=(_value:Object):void=>{};job.reject=(_failure:MizarFontError):void=>{};if(error)reject(error);else{const receipt:FontReceipt={family:job.alias,source:'harmony-lynx-font',scope:'runtime-family',physicalLifetime:'process-cache'};resolve(receipt);}
  }
  dispose():void{this.disposed=true;this.jobs.forEach((job:FontJob):void=>job.cancel('CANCELLED'));}
}
