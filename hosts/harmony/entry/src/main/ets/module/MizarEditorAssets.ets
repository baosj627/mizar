import { fileIo } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { PixelFiles } from './MizarMediaContracts';
import { DocumentFileLease } from './MizarDocumentAccess';
import { MizarPixelFormat } from './MizarPixelFormat';

export class MizarEditorAssetError extends Error { code:string;constructor(code:string){super('Immutable editor image or cleanup did not complete.');this.code=code;} }
export interface EditorAssetMetadata {assetId:string;mimeType:string;size:number;width:number;height:number}
export interface EditorAssetResource {mimeType:string;bytes:ArrayBuffer}
class EditorAssetRecord {
  metadata:EditorAssetMetadata;resource:string;path:string;identity:fileIo.Stat;bytes:ArrayBuffer;
  lease:DocumentFileLease|undefined=undefined;unknown:boolean=false;
  constructor(metadata:EditorAssetMetadata,resource:string,path:string,identity:fileIo.Stat,bytes:ArrayBuffer){this.metadata=metadata;this.resource=resource;this.path=path;this.identity=identity;this.bytes=bytes;}
}
class EditorAssetJob {
  resource:string=util.generateRandomUUID(false);assetId:string='editor-asset-'+util.generateRandomUUID(false).replace(/-/g,'');
  path:string='';input:fileIo.File|undefined=undefined;destination:fileIo.File|undefined=undefined;decoder:image.ImageSource|undefined=undefined;
  sourceLease:DocumentFileLease|undefined=undefined;identity:fileIo.Stat|undefined=undefined;outputIdentity:fileIo.Stat|undefined=undefined;
  bytes:ArrayBuffer|undefined=undefined;reserved:boolean=false;unknown:boolean=false;discardStarted:boolean=false;
  inputCloseAttempted:boolean=false;destinationCloseAttempted:boolean=false;
  deadline:number=Date.now()+15000;exact:()=>boolean;
  constructor(exact:()=>boolean){this.exact=exact;}
}
/** Editor-private copies charged to the original media registry. ArkWeb's
 * binary resource response is outside the 64KiB document message transport;
 * one immutable cached buffer per snapshot, at most 8 / 32MiB per pool. No
 * arbitrary file/network permission or general resource loader is exposed. */
export class MizarEditorAssets {
  private files:PixelFiles;private assets:Map<string,EditorAssetRecord>=new Map<string,EditorAssetRecord>();
  private bindings:Map<string,Set<string>>=new Map<string,Set<string>>();private unknown:EditorAssetJob[]=[];
  private charged:number=0;private preparing:boolean=false;private disposed:boolean=false;
  constructor(files:PixelFiles){this.files=files;}
  private check(job:EditorAssetJob):void{if(this.disposed||!job.exact())throw new MizarEditorAssetError('CANCELLED');if(Date.now()>=job.deadline)throw new MizarEditorAssetError('TIMEOUT');}
  private same(a:fileIo.Stat,b:fileIo.Stat):boolean{return a.isFile()&&b.isFile()&&!a.isSymbolicLink()&&!b.isSymbolicLink()&&a.ino===b.ino&&a.size===b.size;}
  private close(job:EditorAssetJob,key:string):void{const input=key==='input',file=input?job.input:job.destination;if(!file||input&&job.inputCloseAttempted||!input&&job.destinationCloseAttempted)return;if(input)job.inputCloseAttempted=true;else job.destinationCloseAttempted=true;try{fileIo.closeSync(file);if(input)job.input=undefined;else job.destination=undefined;}catch(_){job.unknown=true;}}
  private discard(job:EditorAssetJob):boolean{if(!job.reserved)return true;if(job.unknown)return false;try{try{const info=fileIo.lstatSync(job.path);if(!job.outputIdentity||!info.isFile()||info.isSymbolicLink()||info.ino!==job.outputIdentity.ino||info.size<0||info.size>8388608)return false;}catch(error){if((error as BusinessError).code!==13900002)return false;}if(!job.discardStarted){this.files.discardCaptureFile(job.resource,job.path);job.discardStarted=true;}if(!this.files.releaseCapturedFile(job.resource))return false;job.reserved=false;return true;}catch(_){return false;}}
  private staticContainer(bytes:ArrayBuffer):void{if(bytes.byteLength<8)throw new MizarEditorAssetError('UNSUPPORTED');const view=new DataView(bytes);if(view.getUint16(0)===0xffd8)return;if(view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a)throw new MizarEditorAssetError('UNSUPPORTED');let offset=8,end=false;while(offset+12<=bytes.byteLength){const count=view.getUint32(offset),kind=view.getUint32(offset+4);if(count>bytes.byteLength-offset-12)throw new MizarEditorAssetError('MEDIA_ERROR');if([0x6163544c,0x6663544c,0x66644154].includes(kind))throw new MizarEditorAssetError('UNSUPPORTED');offset+=count+12;if(kind===0x49454e44){end=count===0&&offset===bytes.byteLength;break;}}if(!end)throw new MizarEditorAssetError('MEDIA_ERROR');}
  async prepare(fileId:string,exact:()=>boolean):Promise<EditorAssetMetadata>{
    if(this.disposed||!this.files.active()||!exact())throw new MizarEditorAssetError('CANCELLED');
    if(this.preparing||this.assets.size+this.unknown.length>=8||this.charged+8388608>33554432)throw new MizarEditorAssetError('RESOURCE_EXHAUSTED');
    const job=new EditorAssetJob(exact);job.sourceLease=this.files.acquireDocumentFileLease(fileId);if(!job.sourceLease)throw new MizarEditorAssetError('INVALID_ARGUMENT');
    this.preparing=true;this.charged+=8388608;let record:EditorAssetRecord|undefined=undefined,failure:MizarEditorAssetError|undefined=undefined;
    try{
      job.path=this.files.ownedMediaDirectory()+'/mizar-editor-'+job.resource+'.image';
      this.check(job);job.identity=fileIo.lstatSync(job.sourceLease.path);if(!job.identity.isFile()||job.identity.isSymbolicLink()||job.identity.size<1||job.identity.size>8388608)throw new MizarEditorAssetError(job.identity.size>8388608?'RESOURCE_EXHAUSTED':'MEDIA_ERROR');
      if(!this.files.reserveDownload(job.resource,8388608))throw new MizarEditorAssetError('RESOURCE_EXHAUSTED');job.reserved=true;
      job.input=fileIo.openSync(job.sourceLease.path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);if(!this.same(fileIo.statSync(job.input.fd),job.identity))throw new MizarEditorAssetError('MEDIA_ERROR');
      try{fileIo.lstatSync(job.path);throw new MizarEditorAssetError('MEDIA_ERROR');}catch(error){if(error instanceof MizarEditorAssetError||(error as BusinessError).code!==13900002)throw error as Error;}
      job.destination=fileIo.openSync(job.path,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY|fileIo.OpenMode.NOFOLLOW);job.outputIdentity=fileIo.statSync(job.destination.fd);if(!job.outputIdentity.isFile()||job.outputIdentity.size!==0)throw new MizarEditorAssetError('MEDIA_ERROR');
      job.bytes=new ArrayBuffer(job.identity.size);let offset=0;
      while(offset<job.bytes.byteLength){this.check(job);const part=new ArrayBuffer(Math.min(32768,job.bytes.byteLength-offset));try{const count=await fileIo.read(job.input.fd,part);this.check(job);if(!Number.isSafeInteger(count)||count<=0||count>part.byteLength)throw new MizarEditorAssetError('MEDIA_ERROR');new Uint8Array(job.bytes).set(new Uint8Array(part,0,count),offset);let written=0;while(written<count){const chunk=part.slice(written,count),amount=await fileIo.write(job.destination.fd,chunk);this.check(job);if(!Number.isSafeInteger(amount)||amount<=0||amount>chunk.byteLength)throw new MizarEditorAssetError('MEDIA_ERROR');written+=amount;}offset+=count;}finally{new Uint8Array(part).fill(0);}}
      const tail=new ArrayBuffer(1);if(await fileIo.read(job.input.fd,tail)!==0||!this.same(fileIo.statSync(job.input.fd),job.identity))throw new MizarEditorAssetError('MEDIA_ERROR');fileIo.fsyncSync(job.destination.fd);const completed=fileIo.statSync(job.destination.fd);if(completed.ino!==job.outputIdentity.ino||completed.size!==job.identity.size||!completed.isFile())throw new MizarEditorAssetError('MEDIA_ERROR');job.outputIdentity=completed;
      this.close(job,'input');this.close(job,'destination');if(job.unknown)throw new MizarEditorAssetError('MEDIA_ERROR');this.staticContainer(job.bytes);
      job.decoder=image.createImageSource(job.bytes);const info=await job.decoder.getImageInfo();this.check(job);if(!['image/png','image/jpeg'].includes(info.mimeType)||await job.decoder.getFrameCount()!==1)throw new MizarEditorAssetError('UNSUPPORTED');this.check(job);
      const width=info.size.width,height=info.size.height;if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>4096||height>4096||width*height>16777216)throw new MizarEditorAssetError('RESOURCE_EXHAUSTED');
      const orientation=MizarPixelFormat.orientation(await job.decoder.getImageProperty(image.PropertyKey.ORIENTATION,{defaultValue:'Top-left'}));this.check(job);
      const decoder=job.decoder;try{await decoder.release();job.decoder=undefined;}catch(_){job.unknown=true;throw new MizarEditorAssetError('MEDIA_ERROR');}
      if(!this.same(fileIo.lstatSync(job.path),completed))throw new MizarEditorAssetError('MEDIA_ERROR');this.check(job);
      const metadata:EditorAssetMetadata={assetId:job.assetId,mimeType:info.mimeType,size:completed.size,width:orientation>=5?height:width,height:orientation>=5?width:height};record=new EditorAssetRecord(metadata,job.resource,job.path,completed,job.bytes);
    }catch(error){failure=error instanceof MizarEditorAssetError?error:new MizarEditorAssetError('MEDIA_ERROR');}
    this.close(job,'input');this.close(job,'destination');if(job.decoder&&!job.unknown){try{await job.decoder.release();job.decoder=undefined;}catch(_){job.unknown=true;}}
    if(job.sourceLease&&!job.unknown){try{if(this.files.releaseDocumentFileLease(job.sourceLease.token))job.sourceLease=undefined;else job.unknown=true;}catch(_){job.unknown=true;}}
    if(!failure&&!job.unknown&&record){try{this.check(job);if(!this.files.registerDownload(job.resource,job.path))throw new MizarEditorAssetError('MEDIA_ERROR');record.lease=this.files.acquireDocumentFileLease(job.resource);if(!record.lease){job.unknown=true;throw new MizarEditorAssetError('MEDIA_ERROR');}}catch(error){failure=error instanceof MizarEditorAssetError?error:new MizarEditorAssetError('MEDIA_ERROR');}}
    if(failure||job.unknown||!record){if(!this.discard(job))job.unknown=true;if(job.unknown)this.unknown.push(job);else{this.charged-=8388608;this.preparing=false;if(job.bytes)new Uint8Array(job.bytes).fill(0);}throw job.unknown?new MizarEditorAssetError('MEDIA_ERROR'):failure??new MizarEditorAssetError('MEDIA_ERROR');}
    this.charged-=8388608-record.metadata.size;this.assets.set(record.metadata.assetId,record);this.preparing=false;return record.metadata;
  }
  bind(request:string,ids:string[]):void{if(this.disposed)throw new MizarEditorAssetError('CANCELLED');for(const id of ids){const asset=this.assets.get(id);if(!asset||asset.unknown)throw new MizarEditorAssetError('INVALID_ARGUMENT');}let bound=this.bindings.get(request);if(!bound){bound=new Set<string>();this.bindings.set(request,bound);}ids.forEach((id:string):void=>{bound!.add(id);});}
  unbind(request:string):void{this.bindings.delete(request);if(this.disposed)this.retireAll();}
  resource(request:string,id:string):EditorAssetResource|undefined{const asset=this.assets.get(id);if(this.disposed||!asset||asset.unknown||!this.bindings.get(request)?.has(id))return undefined;const result:EditorAssetResource={mimeType:asset.metadata.mimeType,bytes:asset.bytes};return result;}
  private bound(id:string):boolean{for(const set of this.bindings.values())if(set.has(id))return true;return false;}
  private retire(id:string):boolean{const asset=this.assets.get(id);if(!asset)return true;if(asset.unknown||this.bound(id))return false;try{const current=fileIo.lstatSync(asset.path);if(!this.same(current,asset.identity)){asset.unknown=true;return false;}if(asset.lease){if(!this.files.releaseDocumentFileLease(asset.lease.token)){asset.unknown=true;return false;}asset.lease=undefined;}this.files.discardCaptureFile(asset.resource,asset.path);if(!this.files.releaseCapturedFile(asset.resource)){asset.unknown=true;return false;}this.assets.delete(id);this.charged-=asset.metadata.size;return true;}catch(_){asset.unknown=true;return false;}}
  release(ids:string[]):boolean{for(const id of ids){const asset=this.assets.get(id);if(asset&&(asset.unknown||this.bound(id)))return false;}let settled=true;for(const id of ids)settled=this.retire(id)&&settled;return settled;}
  private retireAll():void{for(const id of Array.from(this.assets.keys()))this.retire(id);}
  dispose():void{this.disposed=true;this.retireAll();}
}
