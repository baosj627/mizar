import { image } from '@kit.ImageKit';
import { colorSpaceManager } from '@kit.ArkGraphics2D';
import { fileIo,fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { DocumentFileLease } from './MizarDocumentAccess';
import { MizarPixelFormat,MizarPixelFormatError,PixelRect } from './MizarPixelFormat';
import { PixelFiles } from './MizarMediaContracts';
interface PixelArgs {fileId?:string;requestId?:string;timeout?:number;rect?:PixelRect;width?:number;height?:number;rowStride?:number;pixelFormat?:string;alphaMode?:string;colorSpace?:string;origin?:string;filter?:string;amount?:number}
interface PixelReadReceipt {data:string;encoding:string;size:number;width:number;height:number;rowStride:number;pixelFormat:string;alphaMode:string;colorSpace:string;origin:string;source:string}
interface PixelImageReceipt {id:string;path:string;size:number;name:string;type:string;mimeType:string;width:number;height:number}
interface PixelCapabilities {available:boolean;read:boolean;write:boolean;supportedFormats:string[];maxBytes:number;maxEncodedBytes:number;maxSourcePixels:number;maxEdge:number;maxWorkingBytes:number;pixelFormat:string;alphaMode:string;colorSpace:string;origin:string;source:string}
interface PixelCancelReceipt {requested:boolean}
export class MizarImagePixelError extends Error {code:string;constructor(code:string){super('Owned native pixel I/O or cleanup did not complete.');this.code=code;}}
class PixelJob {
  owner:MizarImagePixels;files:PixelFiles;args:PixelArgs;action:string;lease:DocumentFileLease|undefined;identity:fileIo.Stat|undefined;
  outputIdentity:fileIo.Stat|undefined;outputId:string='';output:string='';reserved:boolean=false;discardStarted:boolean=false;
  deadline:number;cancelled:boolean=false;finished:boolean=false;unknown:boolean=false;timer:number=-1;
  input:fileIo.File|undefined;destination:fileIo.File|undefined;source:image.ImageSource|undefined;pixels:image.PixelMap|undefined;packer:image.ImagePacker|undefined;
  encoded:ArrayBuffer|undefined;raw:ArrayBuffer|undefined;decoded:ArrayBuffer|undefined;packed:ArrayBuffer|undefined;
  unknownFiles:fileIo.File[]=[];unknownSources:image.ImageSource[]=[];unknownPixels:image.PixelMap[]=[];unknownPackers:image.ImagePacker[]=[];
  resolve:(value:Object)=>void;reject:(error:MizarImagePixelError)=>void;
  constructor(owner:MizarImagePixels,files:PixelFiles,args:PixelArgs,action:string,resolve:(value:Object)=>void,reject:(error:MizarImagePixelError)=>void){this.owner=owner;this.files=files;this.args=args;this.action=action;this.deadline=Date.now()+(args.timeout??30000);this.resolve=resolve;this.reject=reject;}
}
/** One process-wide real codec job. Unknown close/release keeps the job, exact
 * source token, file owner, buffers and physical slot; no blind retry/unlink.
 */
export class MizarImagePixels {
  static readonly operations:string[]=['getImagePixelCapabilities','readImagePixels','writeImagePixels','cancelImagePixels'];
  private static physical:PixelJob|undefined=undefined;
  private files:PixelFiles;private disposed:boolean=false;
  constructor(files:PixelFiles){this.files=files;}
  static handles(action:string):boolean{return MizarImagePixels.operations.includes(action);}
  static available():boolean{return canIUse('SystemCapability.Multimedia.Image.Core')&&canIUse('SystemCapability.Multimedia.Image.ImageSource')&&typeof image.createImageSource==='function'&&typeof image.createImagePacker==='function'&&typeof image.createPixelMapUsingAllocator==='function';}
  private check(job?:PixelJob):void{if(job&&Date.now()>=job.deadline)throw new MizarImagePixelError('TIMEOUT');if(this.disposed||!this.files.active()||job?.cancelled)throw new MizarImagePixelError('CANCELLED');}
  private integer(value:number|undefined,low:number,high:number):number{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<low||value>high)throw new MizarImagePixelError('INVALID_ARGUMENT');return value;}
  private id(value:string|undefined):string{if(typeof value!=='string'||!/^[A-Za-z0-9_.:-]{1,256}$/.test(value))throw new MizarImagePixelError('INVALID_ARGUMENT');return value;}
  private keys(value:Object,allowed:string[]):void{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some((key:string):boolean=>!allowed.includes(key)))throw new MizarImagePixelError('INVALID_ARGUMENT');}
  private lease(job:PixelJob):boolean{if(!job.lease)return true;if(job.unknown)return false;try{if(job.files.releaseDocumentFileLease(job.lease.token)){job.lease=undefined;return true;}}catch(_){}return false;}
  private discard(job:PixelJob):boolean{if(!job.reserved)return true;if(job.unknown)return false;try{try{const current=fileIo.lstatSync(job.output);if(!job.outputIdentity||current.ino!==job.outputIdentity.ino||!current.isFile())return false;}catch(error){if((error as BusinessError).code!==13900002)return false;}if(!job.discardStarted){job.files.discardCaptureFile(job.outputId,job.output);job.discardStarted=true;}if(!job.files.releaseCapturedFile(job.outputId))return false;job.reserved=false;return true;}catch(_){return false;}}
  private retryKnown():void{const job=MizarImagePixels.physical;if(job?.owner===this&&job.finished&&!job.unknown&&this.lease(job)&&this.discard(job))MizarImagePixels.physical=undefined;}
  invoke(action:string,json:string):Promise<Object>{try{
    if(typeof json!=='string'||json.length>4096)throw new MizarImagePixelError('INVALID_ARGUMENT');const args=JSON.parse(json) as PixelArgs;
    if(action==='cancelImagePixels'){this.keys(args,['requestId']);const id=this.id(args.requestId),job=MizarImagePixels.physical,requested=job?.owner===this&&job.args.requestId===id;if(requested&&job)job.cancelled=true;const receipt:PixelCancelReceipt={requested:requested};return Promise.resolve(receipt);}
    this.check();if(action==='getImagePixelCapabilities'){this.keys(args,[]);const available=MizarImagePixels.available(),caps:PixelCapabilities={available:available,read:available,write:available,supportedFormats:available?['png','jpeg']:[],maxBytes:2097152,maxEncodedBytes:4194304,maxSourcePixels:524288,maxEdge:4096,maxWorkingBytes:16777216,pixelFormat:'rgba8',alphaMode:'straight',colorSpace:'srgb',origin:'top-left',source:'harmony-pixelmap'};return Promise.resolve(caps);}
    const write=action==='writeImagePixels',filter=action==='filterImagePixels';
    if(!MizarImagePixels.handles(action)||!MizarImagePixels.available())throw new MizarImagePixelError('UNSUPPORTED');
    this.keys(args,filter?['fileId','requestId','timeout','width','height','filter','amount']:write?['fileId','requestId','timeout','width','height','rowStride','pixelFormat','alphaMode','colorSpace','origin']:['fileId','requestId','timeout','rect']);
    const fileId=this.id(args.fileId);this.id(args.requestId);args.timeout=this.integer(args.timeout??30000,1,120000);
    if (filter) {
      MizarPixelFormat.dimensions(this.integer(args.width,1,4096),this.integer(args.height,1,4096));
      if (typeof args.filter !== 'string' || !['grayscale','invert','sepia','brightness','contrast'].includes(args.filter)) throw new MizarImagePixelError('UNSUPPORTED');
      const adjustable = args.filter === 'brightness' || args.filter === 'contrast';
      if (adjustable ? typeof args.amount !== 'number' || !Number.isFinite(args.amount) || args.amount < -1 || args.amount > 1 : args.amount !== undefined) throw new MizarImagePixelError('INVALID_ARGUMENT');
    }
    if(write){const width=this.integer(args.width,1,4096),height=this.integer(args.height,1,4096),stride=this.integer(args.rowStride,width*4,2097152);MizarPixelFormat.dimensions(width,height);if(stride%4||stride*height>2097152||args.pixelFormat!=='rgba8'||args.alphaMode!=='straight'||args.colorSpace!=='srgb'||args.origin!=='top-left')throw new MizarImagePixelError('INVALID_ARGUMENT');}
    else if(args.rect){this.keys(args.rect,['x','y','width','height']);this.integer(args.rect.x,0,4095);this.integer(args.rect.y,0,4095);MizarPixelFormat.dimensions(this.integer(args.rect.width,1,4096),this.integer(args.rect.height,1,4096));}
    this.retryKnown();if(MizarImagePixels.physical)throw new MizarImagePixelError('RESOURCE_EXHAUSTED');
    return new Promise<Object>((resolve:(value:Object)=>void,reject:(error:MizarImagePixelError)=>void):void=>{const job=new PixelJob(this,this.files,args,action,resolve,reject);MizarImagePixels.physical=job;try{job.lease=this.files.acquireDocumentFileLease(fileId);if(!job.lease)throw new MizarImagePixelError('INVALID_ARGUMENT');job.identity=fileIo.lstatSync(job.lease.path);if(!job.identity.isFile()||job.identity.isSymbolicLink()||job.identity.size<1||job.identity.size>(write?2097152:4194304))throw new MizarImagePixelError(job.identity.size>(write?2097152:4194304)?'RESOURCE_EXHAUSTED':'MEDIA_ERROR');if(write&&job.identity.size!==args.rowStride!*args.height!)throw new MizarImagePixelError('INVALID_ARGUMENT');job.timer=setTimeout(():void=>{job.cancelled=true;},args.timeout!);this.run(job,write);}catch(error){this.finish(job,undefined,this.error(error as Error));}});
  }catch(error){return Promise.reject(this.error(error as Error));}}
  private error(error:Error):MizarImagePixelError{return error instanceof MizarImagePixelError?error:error instanceof MizarPixelFormatError?new MizarImagePixelError(error.code):new MizarImagePixelError('MEDIA_ERROR');}
  private async readOwned(job:PixelJob):Promise<ArrayBuffer>{this.check(job);const lease=job.lease!,before=job.identity!;job.input=fileIo.openSync(lease.path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);const actual=fileIo.statSync(job.input.fd);if(!actual.isFile()||actual.ino!==before.ino||actual.size!==before.size)throw new MizarImagePixelError('MEDIA_ERROR');const bytes=new ArrayBuffer(actual.size);if(job.action==='writeImagePixels')job.raw=bytes;else job.encoded=bytes;let offset=0;while(offset<bytes.byteLength){this.check(job);const part=new ArrayBuffer(Math.min(65536,bytes.byteLength-offset));let count=0;try{count=await fileIo.read(job.input.fd,part);this.check(job);if(!Number.isSafeInteger(count)||count<=0||count>part.byteLength)throw new MizarImagePixelError('MEDIA_ERROR');new Uint8Array(bytes).set(new Uint8Array(part,0,count),offset);offset+=count;}finally{new Uint8Array(part).fill(0);}}const after=fileIo.statSync(job.input.fd),extra=new ArrayBuffer(1),count=await fileIo.read(job.input.fd,extra);this.check(job);if(count!==0||after.ino!==actual.ino||after.size!==actual.size)throw new MizarImagePixelError('MEDIA_ERROR');const input=job.input;job.input=undefined;try{fileIo.closeSync(input);}catch(_){job.unknown=true;job.unknownFiles.push(input);throw new MizarImagePixelError('MEDIA_ERROR');}return bytes;}
  private async releaseNative(job:PixelJob):Promise<void>{
    if(job.unknown)return;
    if(job.packer){const value=job.packer;job.packer=undefined;try{await value.release();}catch(_){job.unknown=true;job.unknownPackers.push(value);return;}}
    if(job.pixels){const value=job.pixels;job.pixels=undefined;try{await value.release();}catch(_){job.unknown=true;job.unknownPixels.push(value);return;}}
    if(job.source){const value=job.source;job.source=undefined;try{await value.release();}catch(_){job.unknown=true;job.unknownSources.push(value);return;}}
    if(job.destination){const value=job.destination;job.destination=undefined;try{fileIo.closeSync(value);}catch(_){job.unknown=true;job.unknownFiles.push(value);return;}}
    if(job.input){const value=job.input;job.input=undefined;try{fileIo.closeSync(value);}catch(_){job.unknown=true;job.unknownFiles.push(value);return;}}
  }
  private async read(job:PixelJob):Promise<PixelReadReceipt | PixelImageReceipt>{job.encoded=await this.readOwned(job);const mime=MizarPixelFormat.container(job.encoded);job.source=image.createImageSource(job.encoded);if(!job.source)throw new MizarImagePixelError('MEDIA_ERROR');const info=await job.source.getImageInfo();this.check(job);const width=info.size.width,height=info.size.height;MizarPixelFormat.dimensions(width,height);if(info.mimeType!==mime||await job.source.getFrameCount()!==1)throw new MizarImagePixelError('UNSUPPORTED');this.check(job);const orientation=MizarPixelFormat.orientation(await job.source.getImageProperty(image.PropertyKey.ORIENTATION,{defaultValue:'Top-left'}));this.check(job);
    const rect:PixelRect=job.args.rect??{x:0,y:0,width:orientation>=5?height:width,height:orientation>=5?width:height};if(rect.x>(orientation>=5?height:width)-rect.width||rect.y>(orientation>=5?width:height)-rect.height)throw new MizarImagePixelError('INVALID_ARGUMENT');
    if (job.action === 'filterImagePixels' && (rect.width !== job.args.width || rect.height !== job.args.height)) throw new MizarImagePixelError('MEDIA_ERROR');
    job.pixels=await job.source.createPixelMapUsingAllocator({editable:true,desiredPixelFormat:image.PixelMapFormat.RGBA_8888,desiredDynamicRange:image.DecodingDynamicRange.SDR,desiredSize:{width:width,height:height}},image.AllocatorType.SHARE_MEMORY);this.check(job);const actual=await job.pixels.getImageInfo();this.check(job);if(actual.size.width!==width||actual.size.height!==height||actual.pixelFormat!==image.PixelMapFormat.RGBA_8888)throw new MizarImagePixelError('MEDIA_ERROR');const stride=job.pixels.getBytesNumberPerRow(),size=job.pixels.getPixelBytesNumber();if(!Number.isSafeInteger(stride)||stride<width*4||stride*height>2097152||!Number.isSafeInteger(size)||size<stride*height||size>2097152)throw new MizarImagePixelError('RESOURCE_EXHAUSTED');
    await job.pixels.applyColorSpace(colorSpaceManager.create(colorSpaceManager.ColorSpace.SRGB));this.check(job);const srgb=await job.pixels.getImageInfo();this.check(job);if(srgb.pixelFormat!==image.PixelMapFormat.RGBA_8888||srgb.size.width!==width||srgb.size.height!==height||job.pixels.getBytesNumberPerRow()!==stride||job.pixels.getPixelBytesNumber()!==size)throw new MizarImagePixelError('MEDIA_ERROR');
    job.decoded=new ArrayBuffer(size);await job.pixels.readPixelsToBuffer(job.decoded);this.check(job);
    job.raw=new ArrayBuffer(rect.width * rect.height * 4);
    // MIZAR_PIXEL_FILTER
    {
      const data=MizarPixelFormat.rgba(new Uint8Array(job.decoded),width,height,stride,orientation,srgb.alphaType,rect);
      try{new Uint8Array(job.raw).set(data);}finally{data.fill(0);}
    }
    await this.releaseNative(job);if(job.unknown)throw new MizarImagePixelError('MEDIA_ERROR');new Uint8Array(job.decoded).fill(0);job.decoded=undefined;new Uint8Array(job.encoded).fill(0);job.encoded=undefined;this.check(job);
    if (job.action === 'filterImagePixels') return this.encode(job,rect.width,rect.height);
    return {data:new util.Base64Helper().encodeToStringSync(new Uint8Array(job.raw)),encoding:'base64',size:job.raw.byteLength,width:rect.width,height:rect.height,rowStride:rect.width*4,pixelFormat:'rgba8',alphaMode:'straight',colorSpace:'srgb',origin:'top-left',source:'harmony-pixelmap'};
  }
  private async write(job:PixelJob):Promise<PixelImageReceipt>{job.raw=await this.readOwned(job);const width=job.args.width!,height=job.args.height!,stride=job.args.rowStride!,source=new Uint8Array(job.raw),tightBuffer=new ArrayBuffer(width*height*4),tight=new Uint8Array(tightBuffer);for(let y=0;y<height;y++)tight.set(source.subarray(y*stride,y*stride+width*4),y*width*4);for(let n=0;n<tight.length;n+=4)if(tight[n+3]===0){tight[n]=0;tight[n+1]=0;tight[n+2]=0;}source.fill(0);job.raw=tightBuffer;
    return this.encode(job,width,height);
  }
  private async encode(job:PixelJob,width:number,height:number):Promise<PixelImageReceipt>{
    this.check(job);
    if (!job.raw || job.raw.byteLength !== width*height*4) throw new MizarImagePixelError('MEDIA_ERROR');
    job.pixels=await image.createPixelMapUsingAllocator(job.raw,{size:{width:width,height:height},pixelFormat:image.PixelMapFormat.RGBA_8888,alphaType:image.AlphaType.UNPREMUL,editable:true},image.AllocatorType.SHARE_MEMORY);this.check(job);const actual=await job.pixels.getImageInfo();this.check(job);if(actual.size.width!==width||actual.size.height!==height||actual.pixelFormat!==image.PixelMapFormat.RGBA_8888||actual.alphaType!==image.AlphaType.UNPREMUL||job.pixels.getPixelBytesNumber()>2097152)throw new MizarImagePixelError('MEDIA_ERROR');
    // Input is explicitly declared sRGB; setting its metadata is appropriate
    // here. Reads use applyColorSpace's real conversion instead.
    job.pixels.setColorSpace(colorSpaceManager.create(colorSpaceManager.ColorSpace.SRGB));job.packer=image.createImagePacker();job.packed=await job.packer.packToData(job.pixels,{format:'image/png',quality:100,bufferSize:4194304,needsPackProperties:false,desiredDynamicRange:image.PackingDynamicRange.SDR});this.check(job);if(job.packed.byteLength<1||job.packed.byteLength>4194304)throw new MizarImagePixelError('RESOURCE_EXHAUSTED');
    job.outputId=util.generateRandomUUID(false);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(job.outputId))throw new MizarImagePixelError('MEDIA_ERROR');job.output=job.files.ownedMediaDirectory()+'/mizar-pixels-'+job.outputId+'.png';try{fileIo.lstatSync(job.output);throw new MizarImagePixelError('MEDIA_ERROR');}catch(error){if(error instanceof MizarImagePixelError||(error as BusinessError).code!==13900002)throw error as Error;}if(!job.files.reserveDownload(job.outputId,4194304))throw new MizarImagePixelError('RESOURCE_EXHAUSTED');job.reserved=true;
    job.destination=fileIo.openSync(job.output,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY|fileIo.OpenMode.NOFOLLOW);job.outputIdentity=fileIo.statSync(job.destination.fd);if(!job.outputIdentity.isFile()||job.outputIdentity.size!==0)throw new MizarImagePixelError('MEDIA_ERROR');let offset=0;while(offset<job.packed.byteLength){this.check(job);const part=job.packed.slice(offset,Math.min(job.packed.byteLength,offset+65536)),count=await fileIo.write(job.destination.fd,part);this.check(job);if(!Number.isSafeInteger(count)||count<=0||count>part.byteLength)throw new MizarImagePixelError('MEDIA_ERROR');offset+=count;}fileIo.fsyncSync(job.destination.fd);const complete=fileIo.statSync(job.destination.fd);if(!complete.isFile()||complete.ino!==job.outputIdentity.ino||complete.size!==job.packed.byteLength)throw new MizarImagePixelError('MEDIA_ERROR');job.outputIdentity=complete;const output=job.destination;job.destination=undefined;try{fileIo.closeSync(output);}catch(_){job.unknown=true;job.unknownFiles.push(output);throw new MizarImagePixelError('MEDIA_ERROR');}this.check(job);const path=fileIo.lstatSync(job.output);if(path.ino!==complete.ino||path.size!==complete.size||!path.isFile()||path.isSymbolicLink())throw new MizarImagePixelError('MEDIA_ERROR');
    return {id:job.outputId,path:fileUri.getUriFromPath(job.output),size:complete.size,name:job.output.substring(job.output.lastIndexOf('/')+1),type:'image',mimeType:'image/png',width:width,height:height};
  }
  private async run(job:PixelJob,write:boolean):Promise<void>{let result:Object|undefined=undefined,failed:MizarImagePixelError|undefined=undefined;try{this.check(job);result=write?await this.write(job):await this.read(job);this.check(job);}catch(error){failed=this.error(error as Error);}finally{await this.releaseNative(job);if(!job.unknown){if(job.encoded)new Uint8Array(job.encoded).fill(0);if(job.raw)new Uint8Array(job.raw).fill(0);if(job.decoded)new Uint8Array(job.decoded).fill(0);if(job.packed)new Uint8Array(job.packed).fill(0);job.encoded=undefined;job.raw=undefined;job.decoded=undefined;job.packed=undefined;}this.finish(job,result,failed);}}
  private finish(job:PixelJob,result:Object|undefined,failed:MizarImagePixelError|undefined):void{if(job.finished)return;job.finished=true;if(job.timer!==-1)clearTimeout(job.timer);job.timer=-1;try{this.check(job);}catch(error){failed=this.error(error as Error);}let clean=this.lease(job);if(!clean)failed=new MizarImagePixelError('MEDIA_ERROR');if(clean&&!failed&&job.reserved){try{if(job.files.registerDownload(job.outputId,job.output))job.reserved=false;else failed=new MizarImagePixelError('MEDIA_ERROR');}catch(_){failed=new MizarImagePixelError('MEDIA_ERROR');}}if(job.reserved&&!this.discard(job)){clean=false;failed=new MizarImagePixelError('MEDIA_ERROR');}if(clean&&MizarImagePixels.physical===job)MizarImagePixels.physical=undefined;try{if(failed)job.reject(failed);else if(result)job.resolve(result);else job.reject(new MizarImagePixelError('MEDIA_ERROR'));}catch(_){} }
  dispose():void{this.disposed=true;const job=MizarImagePixels.physical;if(job?.owner===this)job.cancelled=true;this.retryKnown();}
}
