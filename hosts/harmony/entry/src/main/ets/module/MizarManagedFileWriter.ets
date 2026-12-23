import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
export class MizarManagedWriteError extends Error { code:string;readonly physicalPending:boolean;constructor(code:string,physicalPending:boolean=false){super('Managed file bytes could not be retained.');this.code=code;this.physicalPending=physicalPending;} }
export interface ManagedWriteFiles {
  ownedMediaDirectory():string;
  reserveDownload(id:string,maximum:number,streaming?:boolean):boolean;
  registerDownload(id:string,path:string):boolean;
  /** Writer-specific actual cleanup ACK; failure must throw, never silently refund. */
  discardCaptureFile(id:string,path:string):void;
}
interface WriteArgs { data:string;encoding:string }
interface ManagedWriteResult { id:string;path:string;size:number }
class ManagedWriteJob {
  writer:MizarManagedFileWriter;files:ManagedWriteFiles;directory:string;id:string='';path:string='';
  file:fileIo.File|undefined=undefined;reserved:boolean=false;closeTaken:boolean=false;unknown:boolean=false;
  constructor(writer:MizarManagedFileWriter,files:ManagedWriteFiles,directory:string){this.writer=writer;this.files=files;this.directory=directory;}
}
/** Existing managed reservation/commit/recovery owner is the only file owner. */
export class MizarManagedFileWriter {
  private static physical:Set<ManagedWriteJob>=new Set();
  private disposed:boolean=false;private running:number=0;private generation:number=0;
  private files:ManagedWriteFiles;private active:()=>boolean;
  constructor(files:ManagedWriteFiles,active:()=>boolean){this.files=files;this.active=active;}
  dispose():void{this.disposed=true;this.generation++;}
  private check(generation:number):void{if(this.disposed||generation!==this.generation||!this.active())throw new MizarManagedWriteError('CANCELLED');}
  private acquire(job:ManagedWriteJob):boolean{let same=0;MizarManagedFileWriter.physical.forEach((current:ManagedWriteJob):void=>{if(current.directory===job.directory)same++;});if(same>=4||MizarManagedFileWriter.physical.size>=32)return false;MizarManagedFileWriter.physical.add(job);return true;}
  private closeOnce(job:ManagedWriteJob):void{if(!job.file||job.closeTaken)return;job.closeTaken=true;try{fileIo.closeSync(job.file);job.file=undefined;}catch(_){job.unknown=true;}}
  private decode(json:string):Uint8Array{
    let args:WriteArgs;try{if(typeof json!=='string'||json.length>2800000)throw new Error();args=JSON.parse(json) as WriteArgs;if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==2||Object.keys(args).some((key:string):boolean=>key!=='data'&&key!=='encoding')||args.encoding!=='base64'||typeof args.data!=='string')throw new Error();}catch(_){throw new MizarManagedWriteError('INVALID_ARGUMENT');}
    if(args.data.length>2796204)throw new MizarManagedWriteError('RESOURCE_EXHAUSTED');
    const text=args.data;if(text.length%4!==0)throw new MizarManagedWriteError('INVALID_ARGUMENT');
    const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',padding=text.endsWith('==')?2:text.endsWith('=')?1:0;for(let index=0;index<text.length-padding;index++)if(alphabet.indexOf(text.charAt(index))<0)throw new MizarManagedWriteError('INVALID_ARGUMENT');if(padding===2&&(alphabet.indexOf(text.charAt(text.length-3))&15)!==0||padding===1&&(alphabet.indexOf(text.charAt(text.length-2))&3)!==0)throw new MizarManagedWriteError('INVALID_ARGUMENT');
    const size=text.length/4*3-padding;if(size>2097152)throw new MizarManagedWriteError('RESOURCE_EXHAUSTED');
    const bytes=text.length?new util.Base64Helper().decodeSync(text):new Uint8Array();if(!(bytes instanceof Uint8Array)||bytes.byteLength!==size)throw new MizarManagedWriteError('MEDIA_ERROR');return bytes;
  }
  async invoke(json:string):Promise<Object>{
    const bytes=this.decode(json),generation=this.generation;let job:ManagedWriteJob|undefined=undefined,slot=false,held=false,success=false;
    try{
      this.check(generation);if(this.running>=4)throw new MizarManagedWriteError('RESOURCE_EXHAUSTED');this.running++;slot=true;
      job=new ManagedWriteJob(this,this.files,this.files.ownedMediaDirectory());if(!this.acquire(job))throw new MizarManagedWriteError('RESOURCE_EXHAUSTED');held=true;
      job.id=util.generateRandomUUID(false);if(typeof job.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(job.id))throw new MizarManagedWriteError('MEDIA_ERROR');job.path=job.directory+'/mizar-document-'+job.id+'.bin';
      // API20 has no EXCL OpenMode. Refuse an existing leaf; same JS owner does
      // not yield between lstat/open, UUID and native journal guard collisions.
      try{fileIo.lstatSync(job.path);throw new MizarManagedWriteError('MEDIA_ERROR');}catch(error){if(error instanceof MizarManagedWriteError||(error as BusinessError).code!==13900002)throw error as Error;}
      if(!this.files.reserveDownload(job.id,bytes.byteLength))throw new MizarManagedWriteError(this.active()?'RESOURCE_EXHAUSTED':'CANCELLED');job.reserved=true;
      job.file=fileIo.openSync(job.path,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY|fileIo.OpenMode.NOFOLLOW);const created=fileIo.statSync(job.file.fd);if(!created.isFile()||created.size!==0)throw new MizarManagedWriteError('MEDIA_ERROR');
      let offset=0;while(offset<bytes.byteLength){this.check(generation);const buffer=bytes.buffer.slice(bytes.byteOffset+offset,bytes.byteOffset+Math.min(bytes.byteLength,offset+65536)),written=await fileIo.write(job.file.fd,buffer);if(!Number.isSafeInteger(written)||written<=0||written>buffer.byteLength)throw new MizarManagedWriteError('MEDIA_ERROR');offset+=written;}
      this.check(generation);fileIo.fsyncSync(job.file.fd);const final=fileIo.statSync(job.file.fd);if(!final.isFile()||final.ino!==created.ino||final.size!==bytes.byteLength)throw new MizarManagedWriteError('MEDIA_ERROR');this.closeOnce(job);if(job.unknown)throw new MizarManagedWriteError('MEDIA_ERROR',true);
      this.check(generation);if(!this.files.registerDownload(job.id,job.path))throw new MizarManagedWriteError(this.active()?'MEDIA_ERROR':'CANCELLED');this.check(generation);const result:ManagedWriteResult={id:job.id,path:fileUri.getUriFromPath(job.path),size:bytes.byteLength};success=true;return result;
    }catch(error){if(error instanceof MizarManagedWriteError)throw error;throw new MizarManagedWriteError(this.disposed||!this.active()?'CANCELLED':'MEDIA_ERROR');}
    finally{
      bytes.fill(0);
      if(job&&held){
        this.closeOnce(job);
        if(!job.unknown&&job.reserved&&!success)try{this.files.discardCaptureFile(job.id,job.path);}catch(_){job.unknown=true;}
        // No duplicate close/discard after unknown effects; the original File,
        // owner and reservation remain strong until process-level recovery.
        if(job.unknown)throw new MizarManagedWriteError('MEDIA_ERROR',true);
        MizarManagedFileWriter.physical.delete(job);
      }
      if(slot)this.running--;
    }
  }
}
