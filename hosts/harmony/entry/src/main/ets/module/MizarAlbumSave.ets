import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { media } from '@kit.MediaKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { DocumentFileLease } from './MizarDocumentAccess';

interface AlbumArgs { fileId?:string;requestId?:string;timeout?:number;maxBytes?:number }
interface AlbumResult { saved:boolean }
export interface AlbumFiles {
  ownedMediaDirectory():string;
  acquireDocumentFileLease(id:string):DocumentFileLease|undefined;
  releaseDocumentFileLease(token:string):boolean;
}
export class MizarAlbumError extends Error { code:string;constructor(code:string){super('Owned video album save did not complete.');this.code=code;} }
class AlbumTask {
  owner:MizarAlbumSave;id:string;lease:DocumentFileLease;deadline:number;maximum:number;terminal:boolean=false;timer:number=-1;
  source:fileIo.File|undefined=undefined;destination:fileIo.File|undefined=undefined;
  extractor:media.AVMetadataExtractor|undefined=undefined;helper:photoAccessHelper.PhotoAccessHelper|undefined=undefined;
  unknown:boolean=false;sourceCloseAttempted:boolean=false;destinationCloseAttempted:boolean=false;
  resolve:(value:Object|null)=>void;reject:(error:MizarAlbumError)=>void;
  constructor(owner:MizarAlbumSave,id:string,lease:DocumentFileLease,timeout:number,maximum:number,resolve:(value:Object|null)=>void,reject:(error:MizarAlbumError)=>void){this.owner=owner;this.id=id;this.lease=lease;this.deadline=Date.now()+timeout;this.maximum=maximum;this.resolve=resolve;this.reject=reject;}
  check():void{if(this.terminal)throw new MizarAlbumError('CANCELLED');if(Date.now()>=this.deadline)throw new MizarAlbumError('TIMEOUT');}
  cancel(code:string):void{if(this.terminal)return;this.terminal=true;if(this.timer!==-1)clearTimeout(this.timer);this.timer=-1;this.reject(new MizarAlbumError(code));}
}
/** Separate cancellation namespace from image processing. One physical operation
 * remains owned through extractor/dialog/copy and actual cleanup, not JS timeout.
 * The original managed lease, library save dialog and byte writer are reused;
 * no user-library read permission, new cache store, re-encoding or silent save.
 */
export class MizarAlbumSave {
  static operations:string[]=['saveVideoToPhotosAlbum','cancelAlbumSave'];
  private static physical:AlbumTask|undefined=undefined;
  private context:common.UIAbilityContext;private files:AlbumFiles;private foreground:()=>boolean;private disposed:boolean=false;
  constructor(context:common.UIAbilityContext,files:AlbumFiles,foreground:()=>boolean){this.context=context;this.files=files;this.foreground=foreground;}
  static handles(action:string):boolean{return MizarAlbumSave.operations.includes(action);}
  private id(value:string|undefined):string{if(typeof value!=='string'||!value.length||value.length>256||/[\u0000-\u001f\u007f]/.test(value))throw new MizarAlbumError('INVALID_ARGUMENT');return value;}
  invoke(action:string,json:string):Promise<Object|null>{
    try{
      let args:AlbumArgs;try{if(typeof json!=='string'||json.length>4096)throw new Error();args=JSON.parse(json) as AlbumArgs;}catch(_){throw new MizarAlbumError('INVALID_ARGUMENT');}
      if(!args||typeof args!=='object'||Array.isArray(args))throw new MizarAlbumError('INVALID_ARGUMENT');
      const cancel=action==='cancelAlbumSave',allowed=cancel?['requestId']:['fileId','requestId','timeout','maxBytes'];
      if(!MizarAlbumSave.handles(action)||(cancel?Object.keys(args).length!==1:Object.keys(args).length<3||Object.keys(args).length>4)||Object.keys(args).some((key:string):boolean=>!allowed.includes(key)))throw new MizarAlbumError('INVALID_ARGUMENT');
      const id=this.id(args.requestId),active=MizarAlbumSave.physical;
      if(cancel){if(active?.owner===this&&active.id===id)active.cancel('CANCELLED');return Promise.resolve(null);}
      const fileId=this.id(args.fileId),timeout=args.timeout;
      if(typeof timeout!=='number'||!Number.isSafeInteger(timeout)||timeout<1||timeout>600000)throw new MizarAlbumError('INVALID_ARGUMENT');
      const maximum=args.maxBytes===undefined?0:args.maxBytes;
      if(!Number.isSafeInteger(maximum)||maximum<0)throw new MizarAlbumError('INVALID_ARGUMENT');
      if(this.disposed||!this.foreground())throw new MizarAlbumError('CANCELLED');
      if(!canIUse('SystemCapability.Multimedia.Media.AVMetadataExtractor')||!canIUse('SystemCapability.FileManagement.PhotoAccessHelper.Core'))throw new MizarAlbumError('UNSUPPORTED');
      if(active)throw new MizarAlbumError('RESOURCE_EXHAUSTED');
      const lease=this.files.acquireDocumentFileLease(fileId);if(!lease)throw new MizarAlbumError('INVALID_ARGUMENT');
      return new Promise<Object|null>((resolve:(value:Object|null)=>void,reject:(error:MizarAlbumError)=>void):void=>{
        const task=new AlbumTask(this,id,lease,timeout,maximum,resolve,reject);MizarAlbumSave.physical=task;task.timer=setTimeout(():void=>task.cancel('TIMEOUT'),timeout);this.run(task);
      });
    }catch(error){return Promise.reject(error as Error);}
  }
  dispose():void{this.disposed=true;const task=MizarAlbumSave.physical;if(task?.owner===this)task.cancel('CANCELLED');}
  private async read(task:AlbumTask,offset:number,length:number):Promise<DataView>{
    task.check();fileIo.lseek(task.source!.fd,offset,fileIo.WhenceType.SEEK_SET);const bytes=new Uint8Array(length);let loaded=0;
    while(loaded<length){const part=new ArrayBuffer(length-loaded),count=await fileIo.read(task.source!.fd,part);task.check();if(!Number.isSafeInteger(count)||count<=0||count>part.byteLength)throw new MizarAlbumError('MEDIA_ERROR');bytes.set(new Uint8Array(part,0,count),loaded);loaded+=count;}return new DataView(bytes.buffer as ArrayBuffer);
  }
  private async container(task:AlbumTask,size:number):Promise<string>{
    let offset=0,boxes=0,brand:string|undefined=undefined,moov=false,mdat=false;
    while(offset<size){if(++boxes>65536||size-offset<8)throw new MizarAlbumError('MEDIA_ERROR');const header=await this.read(task,offset,8);let length=header.getUint32(0),minimum=8;const type=header.getUint32(4);
      if(length===1){if(size-offset<16)throw new MizarAlbumError('MEDIA_ERROR');const wide=await this.read(task,offset+8,8);length=wide.getUint32(0)*4294967296+wide.getUint32(4);minimum=16;}else if(length===0)length=size-offset;
      if(!Number.isSafeInteger(length)||length<minimum||length>size-offset)throw new MizarAlbumError('MEDIA_ERROR');
      if(type===0x66747970){if(brand!==undefined||length<minimum+8||length>4096)throw new MizarAlbumError('MEDIA_ERROR');const bytes=await this.read(task,offset+minimum,4);brand=String.fromCharCode(bytes.getUint8(0),bytes.getUint8(1),bytes.getUint8(2),bytes.getUint8(3));if(!['isom','iso2','iso3','iso4','iso5','iso6','mp41','mp42','avc1','M4V ','MSNV','qt  '].includes(brand))throw new MizarAlbumError('UNSUPPORTED');}
      if(type===0x6d6f6f76)moov=length>minimum;if(type===0x6d646174)mdat=length>minimum;offset+=length;
    }
    if(!brand)throw new MizarAlbumError('UNSUPPORTED');if(!moov||!mdat)throw new MizarAlbumError('MEDIA_ERROR');return brand==='qt  '?'mov':'mp4';
  }
  private close(task:AlbumTask,which:string):void{
    const file=which==='source'?task.source:task.destination;if(!file)return;
    if(which==='source'){if(task.sourceCloseAttempted)return;task.sourceCloseAttempted=true;}else{if(task.destinationCloseAttempted)return;task.destinationCloseAttempted=true;}
    try{fileIo.closeSync(file);if(which==='source')task.source=undefined;else task.destination=undefined;}
    catch(_){task.unknown=true;/* Never retry an fd that may have been consumed/reused. */}
  }
  private async releaseExtractor(task:AlbumTask):Promise<void>{if(!task.extractor)return;try{await task.extractor.release();task.extractor=undefined;}catch(_){task.unknown=true;throw new MizarAlbumError('MEDIA_ERROR');}}
  private async run(task:AlbumTask):Promise<void>{
    let failed:MizarAlbumError|undefined=undefined,saved=false,albumAccess=false;
    try{
      task.check();const root=this.files.ownedMediaDirectory(),path=task.lease.path,parent=fileIo.lstatSync(root),before=fileIo.lstatSync(path);
      if(!path.startsWith('/')||path.substring(0,path.lastIndexOf('/'))!==root||!parent.isDirectory()||parent.isSymbolicLink()||!before.isFile()||before.isSymbolicLink()||!Number.isSafeInteger(before.size)||before.size<=0)throw new MizarAlbumError('MEDIA_ERROR');
      if(task.maximum>0&&before.size>task.maximum)throw new MizarAlbumError('RESOURCE_EXHAUSTED');
      task.source=fileIo.openSync(path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);const bound=fileIo.statSync(task.source.fd);
      if(!bound.isFile()||bound.ino!==before.ino||bound.size!==before.size)throw new MizarAlbumError('MEDIA_ERROR');
      const extension=await this.container(task,bound.size);task.check();fileIo.lseek(task.source.fd,0,fileIo.WhenceType.SEEK_SET);
      task.extractor=await media.createAVMetadataExtractor();task.check();task.extractor.fdSrc={fd:task.source.fd,offset:0,length:bound.size};const metadata=await task.extractor.fetchMetadata();task.check();
      const width=Number(metadata.videoWidth),height=Number(metadata.videoHeight),duration=Number(metadata.duration);
      if(metadata.hasVideo===undefined||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||!Number.isFinite(duration)||duration<=0)throw new MizarAlbumError('MEDIA_ERROR');
      // SDK explicitly forbids simultaneous fd reads while extractor owns it.
      await this.releaseExtractor(task);task.check();
      const current=fileIo.lstatSync(path),currentParent=fileIo.lstatSync(root),descriptor=fileIo.statSync(task.source.fd);
      if(!current.isFile()||current.isSymbolicLink()||current.ino!==before.ino||current.size!==before.size||descriptor.ino!==before.ino||descriptor.size!==before.size||currentParent.ino!==parent.ino||!currentParent.isDirectory()||currentParent.isSymbolicLink())throw new MizarAlbumError('MEDIA_ERROR');
      const uri = fileUri.getUriFromPath(path);
      albumAccess = true;
      task.helper=photoAccessHelper.getPhotoAccessHelper(this.context);const config:photoAccessHelper.PhotoCreationConfig={fileNameExtension:extension,photoType:photoAccessHelper.PhotoType.VIDEO};
      const targets=await task.helper.showAssetsCreationDialog([uri],[config]);task.check();
      if(targets.length===0)throw new MizarAlbumError('CANCELLED');if(targets.length!==1||typeof targets[0]!=='string'||!targets[0])throw new MizarAlbumError('MEDIA_ERROR');
      // Rebind source identity after user interaction, before opening any target.
      albumAccess = false;
      const selected=fileIo.lstatSync(path),still=fileIo.statSync(task.source.fd);if(selected.ino!==before.ino||selected.size!==before.size||selected.isSymbolicLink()||!selected.isFile()||still.ino!==before.ino||still.size!==before.size)throw new MizarAlbumError('MEDIA_ERROR');
      fileIo.lseek(task.source.fd,0,fileIo.WhenceType.SEEK_SET);
      albumAccess = true;
      task.destination=fileIo.openSync(targets[0],fileIo.OpenMode.WRITE_ONLY);
      let total=0;
      while(total<bound.size){
        albumAccess = false;
        task.check();const buffer=new ArrayBuffer(Math.min(65536,bound.size-total)),count=await fileIo.read(task.source.fd,buffer);task.check();
        if(!Number.isSafeInteger(count)||count<=0||count>buffer.byteLength)throw new MizarAlbumError('MEDIA_ERROR');
        albumAccess = true;
        let written=0;
        while(written<count){task.check();const part=buffer.slice(written,count),amount=await fileIo.write(task.destination.fd,part);task.check();if(!Number.isSafeInteger(amount)||amount<=0||amount>part.byteLength)throw new MizarAlbumError('MEDIA_ERROR');written+=amount;}
        total+=count;
      }
      albumAccess = false;
      if(await fileIo.read(task.source.fd,new ArrayBuffer(1))!==0||fileIo.statSync(task.source.fd).size!==bound.size)throw new MizarAlbumError('MEDIA_ERROR');
      albumAccess = true;
      await fileIo.fsync(task.destination.fd);this.close(task,'destination');if(task.unknown)throw new MizarAlbumError('MEDIA_ERROR');task.check();saved=true;
    }catch(error){
      const code = (error as BusinessError)?.code;
      const denied = albumAccess && (code === 201 || code === 13900012);
      failed = error instanceof MizarAlbumError ? error : new MizarAlbumError(denied ? 'PERMISSION_DENIED' : 'MEDIA_ERROR');
    }
    finally{
      if(task.extractor&&!task.unknown)try{await this.releaseExtractor(task);}catch(_){failed=new MizarAlbumError('MEDIA_ERROR');}
      // Unknown extractor release keeps its source descriptor alive; never read,
      // close or give it to another owner while native use is unacknowledged.
      if(!task.extractor)this.close(task,'source');this.close(task,'destination');
      if(task.helper)try{await task.helper.release();task.helper=undefined;}catch(_){task.unknown=true;}
      if(!task.unknown){let released=false;try{released=this.files.releaseDocumentFileLease(task.lease.token);}catch(_){}if(!released)task.unknown=true;}
      if(task.unknown)failed=new MizarAlbumError('MEDIA_ERROR');
      if(task.timer!==-1)clearTimeout(task.timer);task.timer=-1;
      if(!task.unknown&&MizarAlbumSave.physical===task)MizarAlbumSave.physical=undefined;
      if(!task.terminal){task.terminal=true;if(failed||this.disposed||!saved)task.reject(failed??new MizarAlbumError('CANCELLED'));else{const result:AlbumResult={saved:true};task.resolve(result);}}
      // OS target URIs are not owned scratch files. Cancellation never claims
      // rollback of an already visible partial/completed user-library asset.
    }
  }
}
