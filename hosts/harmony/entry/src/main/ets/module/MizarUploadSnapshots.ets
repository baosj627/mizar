import { fileIo } from '@kit.CoreFileKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { DocumentFileLease } from './MizarDocumentAccess';
import { MizarMediaOwner, MizarMediaRecovery } from './MizarMediaRecovery';

export interface UploadSnapshotFiles {
  active():boolean;
  acquireDocumentFileLease(id:string):DocumentFileLease|undefined;
  releaseDocumentFileLease(token:string):boolean;
}
interface SnapshotArgs {requestId?:string;fileId?:string;maxBytes?:number;timeout?:number;snapshotId?:string;offset?:number;length?:number}
interface PrepareReceipt {snapshotId:string;size:number;sha256:string}
interface ReadReceipt {offset:number;size:number;base64:string}
interface ReleaseReceipt {released:boolean}
interface CancelReceipt {requested:boolean}
export class MizarUploadSnapshotError extends Error {
  code:string;physicalPending:boolean;
  constructor(code:string,pending:boolean=false){super('Owned upload snapshot I/O or cleanup did not complete.');this.code=code;this.physicalPending=pending;}
}
class SnapshotJob {
  owner:MizarUploadSnapshots;files:UploadSnapshotFiles;media:MizarMediaOwner;
  requestId:string;id:string;path:string;deadline:number;
  source:DocumentFileLease|undefined;original:fileIo.Stat|undefined;identity:fileIo.Stat|undefined;
  input:fileIo.File|undefined;output:fileIo.File|undefined;inputCloseTaken:boolean=false;outputCloseTaken:boolean=false;
  size:number=0;sha256:string='';reserved:boolean=false;prepared:boolean=false;retired:boolean=false;cancelled:boolean=false;unknown:boolean=false;
  constructor(owner:MizarUploadSnapshots,files:UploadSnapshotFiles,media:MizarMediaOwner,requestId:string,timeout:number){this.owner=owner;this.files=files;this.media=media;this.requestId=requestId;this.id=util.generateRandomUUID(false).toLowerCase();this.path=media.directory+'/mizar-transfer-'+this.id+'.bin';this.deadline=Date.now()+timeout;}
}
/** No request/backend substitution. Immutable private bytes stay in the existing
 * 256MiB/128-resource managed ledger, and each native IO/hash is at most32KiB.
 */
export class MizarUploadSnapshots {
  static readonly operations:string[]=['prepareUploadSnapshot','readUploadSnapshot','releaseUploadSnapshot','cancelUploadSnapshotPrepare'];
  private static physical:Set<SnapshotJob>=new Set();
  private files:UploadSnapshotFiles;private media:MizarMediaOwner;private disposed:boolean=false;
  private owned:Map<string,SnapshotJob>=new Map();private released:Set<string>=new Set();
  private tail:Promise<void>=Promise.resolve();
  constructor(cacheDir:string,files:UploadSnapshotFiles){this.files=files;this.media=MizarMediaRecovery.shared(cacheDir).owner();}
  static handles(action:string):boolean{return MizarUploadSnapshots.operations.includes(action);}
  private failure(code:string,pending:boolean=false):MizarUploadSnapshotError{return new MizarUploadSnapshotError(code,pending);}
  private check(job:SnapshotJob):void{if(Date.now()>=job.deadline)throw this.failure('TIMEOUT');if(this.disposed||!this.files.active()||job.cancelled)throw this.failure('CANCELLED');}
  private fields(value:Object,names:string[]):void{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==names.length||Object.keys(value).some((key:string):boolean=>!names.includes(key)))throw this.failure('INVALID_ARGUMENT');}
  private id(value:string|undefined):string{if(typeof value!=='string'||!/^[A-Za-z0-9._:-]{1,256}$/.test(value))throw this.failure('INVALID_ARGUMENT');return value;}
  private number(value:number|undefined,low:number,high:number):number{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<low||value>high)throw this.failure('INVALID_ARGUMENT');return value;}
  private same(left:fileIo.Stat,right:fileIo.Stat):boolean{return left.ino===right.ino&&left.size===right.size&&left.mtime===right.mtime&&left.ctime===right.ctime&&left.mtimeNs===right.mtimeNs&&left.ctimeNs===right.ctimeNs;}
  private regular(path:string):fileIo.Stat{const value=fileIo.lstatSync(path);if(!value.isFile()||value.isSymbolicLink()||!Number.isSafeInteger(value.size)||value.size<0)throw this.failure('MEDIA_ERROR');if(value.size>52428800)throw this.failure('RESOURCE_EXHAUSTED');return value;}
  private enqueue(work:()=>Promise<Object>):Promise<Object>{const result=this.tail.then(work);this.tail=result.then(():void=>{},():void=>{});return result;}
  private close(job:SnapshotJob,input:boolean):boolean{const file=input?job.input:job.output;if(!file||(input?job.inputCloseTaken:job.outputCloseTaken))return !job.unknown;if(input)job.inputCloseTaken=true;else job.outputCloseTaken=true;try{fileIo.closeSync(file);if(input)job.input=undefined;else job.output=undefined;return true;}catch(_){job.unknown=true;return false;}}
  private releaseSource(job:SnapshotJob):boolean{if(!job.source)return true;if(job.unknown)return false;try{if(job.files.releaseDocumentFileLease(job.source.token)){job.source=undefined;return true;}}catch(_){}return false;}
  private cleanup(job:SnapshotJob):boolean{
    if(job.unknown)return false;
    try{if(!this.close(job,true)||!this.close(job,false)||!this.releaseSource(job))return false;if(job.reserved){let present=false;try{const actual=fileIo.lstatSync(job.path);if(!job.identity||actual.ino!==job.identity.ino||!actual.isFile()||actual.isSymbolicLink())return false;present=true;}catch(error){if((error as BusinessError).code!==13900002)return false;}if(!job.media.release(job.id,present?job.path:undefined))return false;job.reserved=false;}this.owned.delete(job.id);this.released.add(job.id);MizarUploadSnapshots.physical.delete(job);return true;}catch(_){job.unknown=true;return false;}
  }
  invoke(action:string,json:string):Promise<Object>{
    try{
      if(typeof json!=='string'||json.length>4096)throw this.failure('INVALID_ARGUMENT');const args=JSON.parse(json) as SnapshotArgs;
      if(action==='cancelUploadSnapshotPrepare'){this.fields(args,['requestId']);const requestId=this.id(args.requestId);for(const job of this.owned.values())if(job.requestId===requestId&&!job.prepared)job.cancelled=true;const receipt:CancelReceipt={requested:true};return Promise.resolve(receipt);}
      if(action==='releaseUploadSnapshot'){this.fields(args,['snapshotId']);const snapshotId=this.id(args.snapshotId),job=this.owned.get(snapshotId);if(!job){if(this.released.has(snapshotId)){const receipt:ReleaseReceipt={released:true};return Promise.resolve(receipt);}throw this.failure('INVALID_ARGUMENT');}job.retired=true;job.cancelled=true;return this.enqueue(async():Promise<Object>=>{if(!this.cleanup(job))throw this.failure('MEDIA_ERROR',true);const receipt:ReleaseReceipt={released:true};return receipt;});}
      if(this.disposed||!this.files.active())throw this.failure('CANCELLED');
      if(action==='readUploadSnapshot'){this.fields(args,['snapshotId','offset','length']);const snapshotId=this.id(args.snapshotId),offset=this.number(args.offset,0,52428800),length=this.number(args.length,1,65536),job=this.owned.get(snapshotId);if(!job||!job.prepared||job.retired||job.unknown||offset>job.size-length)throw this.failure('INVALID_ARGUMENT');return this.enqueue(async():Promise<Object>=>this.read(job,offset,length));}
      if(action!=='prepareUploadSnapshot')throw this.failure('UNSUPPORTED');this.fields(args,['requestId','fileId','maxBytes','timeout']);const requestId=this.id(args.requestId),fileId=this.id(args.fileId),timeout=this.number(args.timeout,1,120000);this.number(args.maxBytes,52428800,52428800);
      if(MizarUploadSnapshots.physical.size>=4||this.owned.size+this.released.size>=256)throw this.failure('RESOURCE_EXHAUSTED');for(const old of MizarUploadSnapshots.physical)if(old.owner===this&&old.requestId===requestId)throw this.failure('INVALID_ARGUMENT');
      const job=new SnapshotJob(this,this.files,this.media,requestId,timeout);MizarUploadSnapshots.physical.add(job);this.owned.set(job.id,job);
      try{job.source=this.files.acquireDocumentFileLease(fileId);if(!job.source)throw this.failure('INVALID_ARGUMENT');job.original=this.regular(job.source.path);job.size=job.original.size;if(!this.media.reserve(job.id,job.size))throw this.failure('RESOURCE_EXHAUSTED');job.reserved=true;}
      catch(error){if(!this.cleanup(job))throw this.failure('MEDIA_ERROR',true);throw error as Error;}
      return this.enqueue(async():Promise<Object>=>this.prepare(job));
    }catch(error){return Promise.reject(error instanceof MizarUploadSnapshotError?error:this.failure('MEDIA_ERROR'));}
  }
  private async prepare(job:SnapshotJob):Promise<PrepareReceipt>{let failed:MizarUploadSnapshotError|undefined;
    const digest=cryptoFramework.createMd('SHA256'),buffer=new ArrayBuffer(32768);
    try{
      this.check(job);job.input=fileIo.openSync(job.source!.path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);const opened=fileIo.statSync(job.input.fd);if(!this.same(opened,job.original!)||!opened.isFile())throw this.failure('MEDIA_ERROR');
      try{fileIo.lstatSync(job.path);throw this.failure('MEDIA_ERROR');}catch(error){if(error instanceof MizarUploadSnapshotError||(error as BusinessError).code!==13900002)throw error as Error;}
      // API20 has no EXCL OpenMode. The private UUID leaf and journal have no
      // intervening yield between lstat/open; verify created FD and inode.
      job.output=fileIo.openSync(job.path,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY|fileIo.OpenMode.NOFOLLOW);job.identity=fileIo.statSync(job.output.fd);if(!job.identity.isFile()||job.identity.size!==0||this.regular(job.path).ino!==job.identity.ino)throw this.failure('MEDIA_ERROR');
      let offset=0;while(offset<job.size){this.check(job);const part=job.size-offset<32768?new ArrayBuffer(job.size-offset):buffer;const count=await fileIo.read(job.input.fd,part);this.check(job);if(!Number.isSafeInteger(count)||count<=0||count>part.byteLength)throw this.failure('MEDIA_ERROR');digest.updateSync({data:new Uint8Array(part,0,count)});let written=0;while(written<count){const n=await fileIo.write(job.output.fd,part.slice(written,count));this.check(job);if(!Number.isSafeInteger(n)||n<=0||n>count-written)throw this.failure('MEDIA_ERROR');written+=n;}new Uint8Array(part).fill(0);offset+=count;}
      if(await fileIo.read(job.input.fd,new ArrayBuffer(1))!==0||!this.same(fileIo.statSync(job.input.fd),opened)||!this.same(this.regular(job.source!.path),opened))throw this.failure('MEDIA_ERROR');fileIo.fsyncSync(job.output.fd);const complete=fileIo.statSync(job.output.fd);if(complete.ino!==job.identity.ino||complete.size!==job.size)throw this.failure('MEDIA_ERROR');job.identity=complete;job.sha256=Array.from(digest.digestSync().data).map((byte:number):string=>byte.toString(16).padStart(2,'0')).join('');
    }catch(error){failed=error instanceof MizarUploadSnapshotError?error:this.failure('MEDIA_ERROR');}
    finally{new Uint8Array(buffer).fill(0);if(!this.close(job,true)||!this.close(job,false))failed=this.failure('MEDIA_ERROR',true);}
    if(!failed)try{this.check(job);if(!this.same(this.regular(job.path),job.identity!)||!job.media.commit(job.id,job.path))throw this.failure('MEDIA_ERROR');}catch(error){failed=error instanceof MizarUploadSnapshotError?error:this.failure('MEDIA_ERROR');}
    if(!this.releaseSource(job)){job.unknown=true;failed=this.failure('MEDIA_ERROR',true);}
    if(failed){if(!this.cleanup(job))throw this.failure('MEDIA_ERROR',true);throw failed;}
    job.prepared=true;return {snapshotId:job.id,size:job.size,sha256:job.sha256};
  }
  private async read(job:SnapshotJob,offset:number,length:number):Promise<ReadReceipt>{const buffer=new ArrayBuffer(length);let input:fileIo.File|undefined;let failed:MizarUploadSnapshotError|undefined;
    try{if(this.disposed||job.retired||job.unknown)throw this.failure('CANCELLED');if(!this.same(this.regular(job.path),job.identity!))throw this.failure('MEDIA_ERROR');input=fileIo.openSync(job.path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);if(!this.same(fileIo.statSync(input.fd),job.identity!))throw this.failure('MEDIA_ERROR');let consumed=0;while(consumed<length){
      // SDK ReadOptions.offset is relative to the current file pointer. An
      // absolute offset on every short read would skip bytes after the first.
      // This FD is private to the serialized read; seek and verify SEEK_SET,
      // then use ordinary sequential async IO in at most32KiB working blocks.
      const position=offset+consumed;if(fileIo.lseek(input.fd,position,fileIo.WhenceType.SEEK_SET)!==position)throw this.failure('MEDIA_ERROR');
      const part=new ArrayBuffer(Math.min(32768,length-consumed));let count=0;
      try{count=await fileIo.read(input.fd,part,{length:part.byteLength});if(!Number.isSafeInteger(count)||count<=0||count>part.byteLength)throw this.failure('MEDIA_ERROR');new Uint8Array(buffer).set(new Uint8Array(part,0,count),consumed);}
      finally{new Uint8Array(part).fill(0);}consumed+=count;
    }if(!this.same(fileIo.statSync(input.fd),job.identity!))throw this.failure('MEDIA_ERROR');}
    catch(error){failed=error instanceof MizarUploadSnapshotError?error:this.failure('MEDIA_ERROR');}
    finally{if(input)try{fileIo.closeSync(input);}catch(_){job.input=input;job.inputCloseTaken=true;job.unknown=true;failed=this.failure('MEDIA_ERROR',true);}}
    try{if(failed)throw failed;if(this.disposed||job.retired)throw this.failure('CANCELLED');return {offset:offset,size:length,base64:new util.Base64Helper().encodeToStringSync(new Uint8Array(buffer))};}finally{new Uint8Array(buffer).fill(0);}
  }
  dispose():void{if(this.disposed)return;this.disposed=true;for(const job of this.owned.values()){job.retired=true;job.cancelled=true;void this.enqueue(async():Promise<Object>=>{if(!this.cleanup(job))throw this.failure('MEDIA_ERROR',true);const receipt:ReleaseReceipt={released:true};return receipt;}).catch(()=>{});}this.media.retire();/* The original journal is only physically retired after its entries' actual cleanup; unknown FD/owner charges remain held. */}
}
