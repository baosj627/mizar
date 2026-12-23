import { image } from '@kit.ImageKit';
import { util } from '@kit.ArkTS';
import { LynxContext } from '@lynx/lynx';
import { MizarManagedFileWriter, MizarManagedWriteError, ManagedWriteFiles } from './MizarManagedFileWriter';
import { MizarBundleSnapshotLedger } from './MizarBundleSnapshotLedger';

export interface ViewportSize { width:number;height:number }
export interface ViewportSnapshotSource { active:()=>boolean;geometry:()=>ViewportSize;privacy:()=>boolean;capture:()=>Promise<image.PixelMap> }
export class MizarViewportSources {
  private static sources:Map<LynxContext,ViewportSnapshotSource>=new Map();
  static bind(context:LynxContext,source:ViewportSnapshotSource):void{if(MizarViewportSources.sources.size<32||MizarViewportSources.sources.has(context))MizarViewportSources.sources.set(context,source);}
  static unbind(context:LynxContext):void{MizarViewportSources.sources.delete(context);}
  static get(context:LynxContext):ViewportSnapshotSource|undefined{return MizarViewportSources.sources.get(context);}
}
interface CaptureArgs {requestId:string;timeout?:number}
interface CaptureWriteArgs {data:string;encoding:string}
interface ManagedCaptureFile {id:string;path:string;size:number;type:string;mimeType:string;width:number;height:number}
interface CapturedViewport {image:ManagedCaptureFile;viewport:ViewportSize;scaleX:number;scaleY:number;source:string;scope:string;nativeSurfaces:string}
export interface ViewportCaptureFiles extends ManagedWriteFiles {releaseCapturedFile(id:string):boolean}
export class MizarViewportError extends Error {code:string;constructor(code:string){super('Viewport capture could not complete.');this.code=code;}}
class ViewportCaptureTask {
  id:string;owner:MizarViewportCapture;source:ViewportSnapshotSource;viewport:ViewportSize;
  pixels:image.PixelMap|undefined=undefined;packer:image.ImagePacker|undefined=undefined;image:ManagedCaptureFile|undefined=undefined;writer:MizarManagedFileWriter|undefined=undefined;
  cancelled:boolean=false;settled:boolean=false;timer:number=-1;
  resolve:(value:Object)=>void;reject:(error:MizarViewportError)=>void;
  constructor(id:string,owner:MizarViewportCapture,source:ViewportSnapshotSource,viewport:ViewportSize,resolve:(value:Object)=>void,reject:(error:MizarViewportError)=>void){this.id=id;this.owner=owner;this.source=source;this.viewport=viewport;this.resolve=resolve;this.reject=reject;}
  fail(code:string):void{this.cancelled=true;if(!this.settled){this.settled=true;this.reject(new MizarViewportError(code));}}
}
/** One physically pending owned subtree snapshot, including after logical timeout.
 * Unknown PixelMap/packer/file release preserves the slot until process teardown.
 */
export class MizarViewportCapture {
  static operations:string[]=['captureViewport','cancelViewportCapture'];
  private static physical:ViewportCaptureTask|undefined=undefined;
  private context:LynxContext;private files:ViewportCaptureFiles;private active:()=>boolean;private disposed:boolean=false;private current:ViewportCaptureTask|undefined=undefined;
  constructor(context:LynxContext,files:ViewportCaptureFiles,active:()=>boolean){this.context=context;this.files=files;this.active=active;}
  available():boolean{return !this.disposed&&MizarViewportSources.get(this.context)!==undefined;}
  private check(task:ViewportCaptureTask):void{if(this.disposed||task.cancelled||!this.active()||MizarViewportSources.get(this.context)!==task.source||!task.source.active())throw new MizarViewportError('CANCELLED');if(task.source.privacy())throw new MizarViewportError('PERMISSION_DENIED');const bounds=task.source.geometry();if(bounds.width!==task.viewport.width||bounds.height!==task.viewport.height)throw new MizarViewportError('CANCELLED');}
  private dimensions(width:number,height:number):void{if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)throw new MizarViewportError('MEDIA_ERROR');if(width>8192||height>8192||width*height>24000000)throw new MizarViewportError('RESOURCE_EXHAUSTED');}
  invoke(action:string,json:string):Promise<Object|null>{
    try{
      let args:CaptureArgs;try{if(typeof json!=='string'||json.length>1024)throw new Error();args=JSON.parse(json) as CaptureArgs;}catch(_){throw new MizarViewportError('INVALID_ARGUMENT');}
      const cancel=action==='cancelViewportCapture',keys=cancel?['requestId']:['requestId','timeout'];if(!MizarViewportCapture.operations.includes(action))throw new MizarViewportError('UNSUPPORTED');if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==keys.length||Object.keys(args).some((key:string):boolean=>!keys.includes(key))||typeof args.requestId!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/.test(args.requestId))throw new MizarViewportError('INVALID_ARGUMENT');
      if(cancel){if(this.current?.id===args.requestId)this.current.fail('CANCELLED');return Promise.resolve(null);}
      if(!Number.isInteger(args.timeout)||args.timeout!<1||args.timeout!>30000)throw new MizarViewportError('INVALID_ARGUMENT');
      const source=MizarViewportSources.get(this.context);if(!source)throw new MizarViewportError('UNSUPPORTED');if(this.disposed||!this.active()||!source.active())throw new MizarViewportError('CANCELLED');if(source.privacy())throw new MizarViewportError('PERMISSION_DENIED');
      if(this.current||MizarViewportCapture.physical||MizarBundleSnapshotLedger.busy())throw new MizarViewportError('RESOURCE_EXHAUSTED');const viewport=source.geometry();if(!Number.isFinite(viewport.width)||!Number.isFinite(viewport.height)||viewport.width<=0||viewport.height<=0)throw new MizarViewportError('MEDIA_ERROR');
      return new Promise<Object>((resolve:(value:Object)=>void,reject:(error:MizarViewportError)=>void):void=>{const task=new ViewportCaptureTask(args.requestId,this,source,viewport,resolve,reject);this.current=task;MizarViewportCapture.physical=task;task.timer=setTimeout(():void=>task.fail('TIMEOUT'),args.timeout!);void this.run(task);});
    }catch(error){return Promise.reject(error instanceof MizarViewportError?error:new MizarViewportError('MEDIA_ERROR'));}
  }
  private async run(task:ViewportCaptureTask):Promise<void>{
    let result:CapturedViewport|undefined=undefined,failure:MizarViewportError|undefined=undefined,uncertain:boolean=false,writerStarted:boolean=false;
    try{
      this.check(task);task.pixels=await task.source.capture();this.check(task);const info=await task.pixels.getImageInfo();this.check(task);this.dimensions(info.size.width,info.size.height);
      task.packer=image.createImagePacker();const data=await task.packer.packToData(task.pixels,{format:'image/png',quality:100,bufferSize:2097152,needsPackProperties:false,desiredDynamicRange:image.PackingDynamicRange.SDR});this.check(task);if(data.byteLength<1||data.byteLength>2097152)throw new MizarViewportError('RESOURCE_EXHAUSTED');
      task.writer=new MizarManagedFileWriter(this.files,():boolean=>!this.disposed&&!task.cancelled&&this.active()&&MizarViewportSources.get(this.context)===task.source&&task.source.active());writerStarted=true;
      const payload:CaptureWriteArgs={data:new util.Base64Helper().encodeToStringSync(new Uint8Array(data)),encoding:'base64'};
      const file=await task.writer.invoke(JSON.stringify(payload)) as ManagedCaptureFile;
      task.image={id:file.id,path:file.path,size:file.size,type:'image',mimeType:'image/png',width:info.size.width,height:info.size.height};this.check(task);
      result={image:task.image,viewport:task.viewport,scaleX:info.size.width/task.viewport.width,scaleY:info.size.height/task.viewport.height,source:'harmony-component-snapshot',scope:'framework-viewport',nativeSurfaces:'not-guaranteed'};
    }catch(error){failure=error instanceof MizarViewportError?error:new MizarViewportError(error instanceof MizarManagedWriteError?error.code:'MEDIA_ERROR');if(writerStarted&&error instanceof MizarManagedWriteError&&error.code==='MEDIA_ERROR')uncertain=true;}
    finally{
      if(task.packer){try{await task.packer.release();task.packer=undefined;}catch(_){uncertain=true;}}
      if(task.pixels){await MizarBundleSnapshotLedger.release(task.pixels);if(MizarBundleSnapshotLedger.retained(task.pixels))uncertain=true;else task.pixels=undefined;}
      if(task.cancelled||this.disposed){result=undefined;if(!failure)failure=new MizarViewportError('CANCELLED');}
      if((failure||uncertain)&&task.image){try{if(this.files.releaseCapturedFile(task.image.id))task.image=undefined;else uncertain=true;}catch(_){uncertain=true;}}
      if(task.timer>=0)clearTimeout(task.timer);task.timer=-1;
      if(uncertain){task.fail('MEDIA_ERROR');/* Retain all unknown physical identities; never reuse their slot. */}
      else{task.writer?.dispose();task.writer=undefined;if(this.current===task)this.current=undefined;if(MizarViewportCapture.physical===task)MizarViewportCapture.physical=undefined;if(!task.settled){task.settled=true;if(failure)task.reject(failure);else if(result)task.resolve(result);else task.reject(new MizarViewportError('MEDIA_ERROR'));}}
    }
  }
  background():void{this.current?.fail('CANCELLED');}
  dispose():void{this.disposed=true;this.current?.fail('CANCELLED');}
}
