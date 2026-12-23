import { common } from '@kit.AbilityKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { filePreview } from '@kit.PreviewKit';
import { systemShare } from '@kit.ShareKit';
import { uniformTypeDescriptor } from '@kit.ArkData';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { MizarCaptureSession, CaptureOwner, MizarCaptureError } from './MizarCapture';
import { DocumentFiles, DocumentFileLease } from './MizarDocumentAccess';

interface HandoffArgs {requestId:string;timeout?:number;fileId?:string;fileType?:string;text?:string;url?:string;title?:string;imageFileId?:string}
interface HandoffReceipt {opened?:boolean;handedOff?:boolean;source:string;acknowledgement:string}
interface ImageSnapshot {id:string;path:string;size:number;mime:string;lease:DocumentFileLease;original?:boolean}
export class MizarDocumentShareError extends Error {code:string;constructor(code:string){super('System document/share operation did not complete.');this.code=code;}}
class HandoffTask {
  session:MizarCaptureSession;lease:DocumentFileLease|undefined=undefined;controller:systemShare.ShareController|undefined=undefined;snapshot:ImageSnapshot|undefined=undefined;
  preview:boolean=false;working:boolean=true;cancelled:boolean=false;handedOff:boolean=false;poll:number=-1;dismissed:boolean=false;
  constructor(session:MizarCaptureSession){this.session=session;}
}
/** Real PreviewKit/ShareKit UI, with the existing process-wide picker owner.
 * File paths stay in this native leaf. Sharing is OS presentation, not delivery. */
export class MizarDocumentShare implements CaptureOwner {
  static operations:string[]=['openDocument','share','cancelDocumentShare'];
  private static snapshots:number=0;
  disposed:boolean=false;
  private context:common.UIAbilityContext;private files:DocumentFiles;private foreground:()=>boolean;private current:HandoffTask|undefined=undefined;
  constructor(context:common.UIAbilityContext,files:DocumentFiles,foreground:()=>boolean){this.context=context;this.files=files;this.foreground=foreground;}
  static handles(action:string):boolean{return MizarDocumentShare.operations.includes(action);}
  static availableOperations():string[]{const operations:string[]=['cancelDocumentShare'];if(canIUse('SystemCapability.FileManagement.FilePreview.Core')&&typeof filePreview.openPreview==='function'&&typeof filePreview.hasDisplayed==='function')operations.push('openDocument');if(canIUse('SystemCapability.Collaboration.SystemShare')&&typeof systemShare.ShareController==='function')operations.push('share');return operations;}
  private text(value:string|undefined,maximum:number,lines:boolean=false):string{if(typeof value!=='string'||!value.trim()||new util.TextEncoder().encodeInto(value).byteLength>maximum||(lines?/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/:/[\u0000-\u001f\u007f]/).test(value))throw new MizarDocumentShareError('INVALID_ARGUMENT');return value;}
  private check(task:HandoffTask):void{if(this.disposed||task.cancelled||!this.foreground())throw new MizarDocumentShareError('CANCELLED');}
  invoke(action:string,json:string):Promise<Object|null>{
    try{
      if(!MizarDocumentShare.handles(action))throw new MizarDocumentShareError('UNSUPPORTED');
      let args:HandoffArgs;try{args=JSON.parse(json) as HandoffArgs;}catch(_){throw new MizarDocumentShareError('INVALID_ARGUMENT');}
      const keys=action==='cancelDocumentShare'?['requestId']:action==='openDocument'?['requestId','timeout','fileId','fileType']:['requestId','timeout','text','url','title','imageFileId','fileId','fileType'];
      if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some((key:string):boolean=>!keys.includes(key)))throw new MizarDocumentShareError('INVALID_ARGUMENT');
      const requestId=this.text(args.requestId,160);
      if(action==='share'){
        if(args.fileId!==undefined){this.text(args.fileId,256);if(args.imageFileId!==undefined||!['pdf','text','doc','docx','xls','xlsx','ppt','pptx','zip','mp4','m4a'].includes(args.fileType??''))throw new MizarDocumentShareError('INVALID_ARGUMENT');}
        else if(args.fileType!==undefined)throw new MizarDocumentShareError('INVALID_ARGUMENT');
      }
      if(action==='cancelDocumentShare'){if(this.current?.session.id===requestId)this.cancel(this.current,'CANCELLED');return Promise.resolve(null);}
      if(!MizarDocumentShare.availableOperations().includes(action))throw new MizarDocumentShareError('UNSUPPORTED');
      if(!Number.isInteger(args.timeout)||args.timeout!<1||args.timeout!>600000)throw new MizarDocumentShareError('INVALID_ARGUMENT');
      if(action==='openDocument'){this.text(args.fileId,256);if(!['pdf','text','doc','docx','xls','xlsx','ppt','pptx'].includes(args.fileType??''))throw new MizarDocumentShareError('INVALID_ARGUMENT');}
      else{if(args.text!==undefined)this.text(args.text,16384,true);if(args.title!==undefined)this.text(args.title,255);if(args.imageFileId!==undefined)this.text(args.imageFileId,256);if(args.url!==undefined){const url=this.text(args.url,8192);if(!/^https:\/\/[A-Za-z0-9.\[\]:-]+(?:[\/?#].*)?$/.test(url)||/[@\s\\]/.test(url.split(/[/?#]/)[2]??'')||/\\/.test(url))throw new MizarDocumentShareError('INVALID_ARGUMENT');}if(!args.text&&!args.url&&!args.imageFileId&&!args.fileId)throw new MizarDocumentShareError('INVALID_ARGUMENT');}
      if(this.disposed||!this.foreground())throw new MizarDocumentShareError('CANCELLED');
      if(this.current||MizarCaptureSession.current||MizarCaptureSession.quarantined)throw new MizarDocumentShareError('RESOURCE_EXHAUSTED');
      return new Promise<Object>((resolve:(value:Object)=>void,reject:(error:MizarDocumentShareError)=>void):void=>{
        const session=new MizarCaptureSession(this,requestId,false,{requestId:requestId},resolve,(error:MizarCaptureError):void=>reject(new MizarDocumentShareError(error.code)));
        const task=new HandoffTask(session);this.current=task;session.pickerPending=true;MizarCaptureSession.current=session;session.timer=setTimeout(():void=>this.cancel(task,'TIMEOUT'),args.timeout!);
        void this.run(task,action,args);
      });
    }catch(error){return Promise.reject(error instanceof MizarDocumentShareError?error:new MizarDocumentShareError('SYSTEM_ERROR'));}
  }
  private mime(type:string):string{switch(type){case 'pdf':return 'application/pdf';case 'text':return 'text/plain';case 'doc':return 'application/msword';case 'docx':return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';case 'xls':return 'application/vnd.ms-excel';case 'xlsx':return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';case 'ppt':return 'application/vnd.ms-powerpoint';case 'pptx':return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';case 'zip':return 'application/zip';case 'mp4':return 'video/mp4';case 'm4a':return 'audio/mp4';default:throw new MizarDocumentShareError('INVALID_ARGUMENT');}}
  private sharedType(type:string):string{const kinds=uniformTypeDescriptor.UniformDataType;switch(type){case 'pdf':return kinds.PDF;case 'text':return kinds.PLAIN_TEXT;case 'doc':return kinds.WORD_DOC;case 'docx':return kinds.WORDPROCESSINGML_DOCUMENT;case 'xls':return kinds.EXCEL;case 'xlsx':return kinds.SPREADSHEETML_SHEET;case 'ppt':return kinds.PPT;case 'pptx':return kinds.PRESENTATIONML_PRESENTATION;case 'zip':return kinds.ZIP_ARCHIVE;case 'mp4':return kinds.MPEG4;case 'm4a':return kinds.MPEG_4_AUDIO;default:throw new MizarDocumentShareError('INVALID_ARGUMENT');}}
  private async run(task:HandoffTask,action:string,args:HandoffArgs):Promise<void>{
    try{
      this.check(task);
      if(action==='openDocument'){
        task.lease=this.files.acquireDocumentFileLease(args.fileId!);if(!task.lease)throw new MizarDocumentShareError('INVALID_ARGUMENT');
        const info=fileIo.lstatSync(task.lease.path);if(!info.isFile()||info.isSymbolicLink()||info.size<0)throw new MizarDocumentShareError('MEDIA_ERROR');if(info.size>52428800)throw new MizarDocumentShareError('RESOURCE_EXHAUSTED');
        const uri=fileUri.getUriFromPath(task.lease.path);if(!await filePreview.canPreview(this.context,uri))throw new MizarDocumentShareError('UNSUPPORTED');this.check(task);
        if(await filePreview.hasDisplayed(this.context))throw new MizarDocumentShareError('RESOURCE_EXHAUSTED');this.check(task);
        task.preview=true;await filePreview.openPreview(this.context,{uri:uri,mimeType:this.mime(args.fileType!)});this.check(task);
        if(!await filePreview.hasDisplayed(this.context))throw new MizarDocumentShareError('SYSTEM_ERROR');this.check(task);
        const receipt:HandoffReceipt={opened:true,source:'harmony-preview-kit',acknowledgement:'system-opened'};task.session.finish(receipt);task.working=false;this.pollPreview(task);
      }else{
        const records:systemShare.SharedRecord[]=[];
        if(args.text)records.push({utd:uniformTypeDescriptor.UniformDataType.PLAIN_TEXT,content:args.text,title:args.title});
        if(args.url)records.push({utd:uniformTypeDescriptor.UniformDataType.HYPERLINK,content:args.url,title:args.title});
        if(args.imageFileId){task.snapshot=await this.imageSnapshot(task,args.imageFileId);records.push({utd:task.snapshot.mime==='image/png'?uniformTypeDescriptor.UniformDataType.PNG:uniformTypeDescriptor.UniformDataType.JPEG,uri:fileUri.getUriFromPath(task.snapshot.path),title:args.title});}
        if(args.fileId){
          if(MizarDocumentShare.snapshots>=8)throw new MizarDocumentShareError('RESOURCE_EXHAUSTED');
          const lease=this.files.acquireDocumentFileLease(args.fileId);if(!lease)throw new MizarDocumentShareError('INVALID_ARGUMENT');
          task.lease=lease;const stat=fileIo.lstatSync(lease.path);if(!stat.isFile()||stat.isSymbolicLink()||!Number.isSafeInteger(stat.size)||stat.size<0)throw new MizarDocumentShareError('MEDIA_ERROR');if(stat.size>52428800)throw new MizarDocumentShareError('RESOURCE_EXHAUSTED');
          MizarDocumentShare.snapshots++;task.snapshot={id:args.fileId,path:lease.path,size:stat.size,mime:this.mime(args.fileType!),lease:lease,original:true};task.lease=undefined;
          records.push({utd:this.sharedType(args.fileType!),uri:fileUri.getUriFromPath(lease.path),title:args.title});
        }
        this.check(task);const data=new systemShare.SharedData(records[0]);for(let index=1;index<records.length;index++)data.addRecord(records[index]);
        task.controller=new systemShare.ShareController(data);const dismiss=():void=>{task.dismissed=true;task.controller?.off('dismiss',dismiss);if(!task.session.terminal)task.session.fail('CANCELLED','Share panel closed.');void this.end(task);};task.controller.on('dismiss',dismiss);
        await task.controller.show(this.context,{});this.check(task);task.handedOff=true;
        const receipt:HandoffReceipt={handedOff:true,source:'harmony-share-kit',acknowledgement:'system-presented'};task.session.finish(receipt);task.working=false;if(task.dismissed)await this.end(task);
      }
    }catch(error){task.working=false;const code=error instanceof MizarDocumentShareError?error.code:(error as BusinessError).code===801?'UNSUPPORTED':'SYSTEM_ERROR';task.session.fail(code,'System handoff did not complete.');if(task.preview){try{await filePreview.closePreview(this.context);}catch(_){}this.pollPreview(task);}else if(!task.controller||task.dismissed)await this.end(task);/* ShareKit has no dismiss command; retain its actual session until dismiss. */}
  }
  private async imageSnapshot(task:HandoffTask,fileId:string):Promise<ImageSnapshot>{
    if(MizarDocumentShare.snapshots>=8)throw new MizarDocumentShareError('RESOURCE_EXHAUSTED');MizarDocumentShare.snapshots++;
    let original:DocumentFileLease|undefined=undefined,input:fileIo.File|undefined=undefined,output:fileIo.File|undefined=undefined,reserved:boolean=false;
    const id=util.generateRandomUUID(false);let path='';
    try{
      original=this.files.acquireDocumentFileLease(fileId);if(!original)throw new MizarDocumentShareError('INVALID_ARGUMENT');input=fileIo.openSync(original.path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);const info=fileIo.statSync(input.fd);
      if(!info.isFile()||!Number.isSafeInteger(info.size)||info.size<1)throw new MizarDocumentShareError('MEDIA_ERROR');if(info.size>2097152)throw new MizarDocumentShareError('RESOURCE_EXHAUSTED');
      const buffer=new ArrayBuffer(info.size);const targetBytes=new Uint8Array(buffer);let offset=0;while(offset<info.size){this.check(task);const chunk=new ArrayBuffer(Math.min(65536,info.size-offset));const count=await fileIo.read(input.fd,chunk);if(count<1||count>chunk.byteLength)throw new MizarDocumentShareError('MEDIA_ERROR');targetBytes.set(new Uint8Array(chunk,0,count),offset);offset+=count;}
      const bytes=new Uint8Array(buffer);const png=bytes.length>=8&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10,jpeg=bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
      if(!png&&!jpeg)throw new MizarDocumentShareError('MEDIA_ERROR');const end=fileIo.statSync(input.fd);if(end.ino!==info.ino||end.size!==info.size)throw new MizarDocumentShareError('MEDIA_ERROR');
      path=this.files.ownedMediaDirectory()+'/mizar-document-'+id+(png?'.png':'.jpg');if(!this.files.reserveDownload(id,info.size))throw new MizarDocumentShareError('RESOURCE_EXHAUSTED');reserved=true;
      let exists=false;try{fileIo.lstatSync(path);exists=true;}catch(error){if((error as BusinessError).code!==13900002)throw new MizarDocumentShareError('MEDIA_ERROR');}if(exists)throw new MizarDocumentShareError('MEDIA_ERROR');
      output=fileIo.openSync(path,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY|fileIo.OpenMode.NOFOLLOW);const created=fileIo.statSync(output.fd);if(!created.isFile()||created.size!==0)throw new MizarDocumentShareError('MEDIA_ERROR');offset=0;while(offset<info.size){this.check(task);const count=await fileIo.write(output.fd,buffer.slice(offset));if(count<1||count>info.size-offset)throw new MizarDocumentShareError('MEDIA_ERROR');offset+=count;}const final=fileIo.statSync(output.fd);if(final.ino!==created.ino||final.size!==info.size||fileIo.lstatSync(path).ino!==created.ino)throw new MizarDocumentShareError('MEDIA_ERROR');fileIo.fsyncSync(output.fd);fileIo.closeSync(output);output=undefined;
      if(!this.files.registerDownload(id,path))throw new MizarDocumentShareError('MEDIA_ERROR');const lease=this.files.acquireDocumentFileLease(id);if(!lease)throw new MizarDocumentShareError('MEDIA_ERROR');return {id:id,path:path,size:info.size,mime:png?'image/png':'image/jpeg',lease:lease};
    }catch(error){if(reserved)this.files.discardCaptureFile(id,path);MizarDocumentShare.snapshots--;if(error instanceof MizarDocumentShareError)throw error;throw new MizarDocumentShareError('MEDIA_ERROR');}
    finally{let closed=true;if(output){try{fileIo.closeSync(output);}catch(_){closed=false;}}if(input){try{fileIo.closeSync(input);}catch(_){closed=false;}}if(!closed){MizarCaptureSession.quarantined=true;throw new MizarDocumentShareError('MEDIA_ERROR');}if(original&&!this.files.releaseDocumentFileLease(original.token)){MizarCaptureSession.quarantined=true;throw new MizarDocumentShareError('MEDIA_ERROR');}}
  }
  private pollPreview(task:HandoffTask):void{if(task.poll!==-1||this.current!==task)return;task.poll=setTimeout(async():Promise<void>=>{task.poll=-1;try{if(!await filePreview.hasDisplayed(this.context)){await this.end(task);return;}}catch(_){}this.pollPreview(task);},500);}
  private async end(task:HandoffTask):Promise<void>{if(task.working)return;if(task.poll!==-1){clearTimeout(task.poll);task.poll=-1;}if(task.lease){if(!this.files.releaseDocumentFileLease(task.lease.token)){this.pollPreview(task);return;}task.lease=undefined;}
    if(task.snapshot){const snapshot=task.snapshot;task.snapshot=undefined;let leaseEnded=false,released=false;const release=():void=>{if(released)return;try{if(!leaseEnded){if(!this.files.releaseDocumentFileLease(snapshot.lease.token)){setTimeout(release,5000);return;}leaseEnded=true;}if(!snapshot.original)this.files.discardCaptureFile(snapshot.id,snapshot.path);released=true;MizarDocumentShare.snapshots--;}catch(_){setTimeout(release,5000);}};if(task.handedOff)setTimeout(release,24*60*60*1000);else release();}
    task.session.pickerPending=false;task.session.cleanup();if(this.current===task)this.current=undefined;
  }
  private cancel(task:HandoffTask,code:string):void{task.cancelled=true;task.session.fail(code,'System handoff waiting cancelled.');if(task.preview)void filePreview.closePreview(this.context).then(():void=>this.pollPreview(task)).catch(():void=>this.pollPreview(task));}
  dispose():void{this.disposed=true;if(this.current)this.cancel(this.current,'CANCELLED');}
}
