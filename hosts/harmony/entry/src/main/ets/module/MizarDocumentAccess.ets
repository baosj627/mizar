import { common } from '@kit.AbilityKit';
import { fileIo, fileUri, fileShare, picker } from '@kit.CoreFileKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { MizarCaptureSession, MizarCaptureError, CaptureOwner, CaptureFiles } from './MizarCapture';
import { TransferFiles } from './MizarTransfer';
export class MizarDocumentError extends Error { code:string;constructor(code:string){super('Document access could not complete.');this.code=code;} }
interface DocumentArgs { namespace?:string;requestId?:string;timeout?:number;extensions?:string[];grantId?:string;maxBytes?:number;fileId?:string;suggestedName?:string;mimeType?:string }
interface GrantRecord {id:string;uri:string;name?:string;mimeType?:string}
interface GrantTable {records:GrantRecord[]}
interface PublicGrant {id:string;scope:string;mode:string;persistent:boolean;source:string;name?:string;mimeType?:string}
interface SelectedGrant {grant:PublicGrant}
interface GrantList {grants:PublicGrant[]}
interface GrantReleased {released:boolean;scope:string;osPermissionRevoked:boolean}
interface ManagedDocument {id:string;path:string;size:number}
interface ExportedDocument {saved:boolean;source:string}
export interface DocumentFileLease {token:string;path:string}
export interface DocumentFiles extends CaptureFiles,TransferFiles {
  acquireDocumentFileLease(id:string):DocumentFileLease|undefined;
  releaseDocumentFileLease(token:string):boolean;
  finishDownloadCleanup(id:string,path:string):boolean;
}
interface UnknownDescriptor {file:fileIo.File;inode:bigint|undefined}
interface DocumentPartial {id:string;path:string;inode:bigint|undefined}
interface PendingDocumentEnd {session:MizarCaptureSession;lease:DocumentFileLease|undefined}
/** API20 ordinary permission + actual provider persistence. No broad path/tree access. */
export class MizarDocumentAccess implements CaptureOwner {
  static operations:string[]=['exportManagedFile','chooseFileAccess','cancelFileAccess','listFileAccess','importFileAccess','releaseFileAccess'];
  private static queue:Promise<void>=Promise.resolve();
  private static queued:number=0;
  disposed:boolean=false;
  private context:common.UIAbilityContext;private files:DocumentFiles;private foreground:()=>boolean;
  private current:MizarCaptureSession|undefined=undefined;private root:string;private importing:number=0;
  private unknownDescriptors:UnknownDescriptor[]=[];
  private pendingPartials:DocumentPartial[]=[];
  private pendingEnds:PendingDocumentEnd[]=[];
  private cleanupTimer:number=-1;
  constructor(context:common.UIAbilityContext,files:DocumentFiles,foreground:()=>boolean){this.context=context;this.files=files;this.foreground=foreground;this.root=context.filesDir+'/mizar-document-grants-v1';}
  static handles(action:string):boolean{return MizarDocumentAccess.operations.includes(action);}
  static persistentAvailable():boolean{return canIUse('SystemCapability.FileManagement.AppFileService.FolderAuthorization')&&typeof fileShare.persistPermission==='function'&&typeof fileShare.activatePermission==='function'&&typeof fileShare.checkPersistentPermission==='function';}
  static availableOperations():string[]{return MizarDocumentAccess.operations.filter((action:string):boolean=>action==='exportManagedFile'||action==='cancelFileAccess'||MizarDocumentAccess.persistentAvailable());}
  private check():void{if(this.disposed)throw new MizarDocumentError('CANCELLED');}
  private closeOwned(file:fileIo.File,inode?:bigint):boolean{
    try{fileIo.closeSync(file);return true;}catch(_){
      // close may have consumed the descriptor before reporting an error. Never
      // retry close: fd and even inode may now belong to a different owner.
      this.unknownDescriptors.push({file:file,inode:inode});this.scheduleCleanup();return false;
    }
  }
  private scheduleCleanup():void{if(this.cleanupTimer!==-1||this.disposed&&this.unknownDescriptors.length)return;this.cleanupTimer=setTimeout(():void=>{this.cleanupTimer=-1;this.retryDeferredCleanup();},5000);}
  private retryDeferredCleanup():void{
    this.unknownDescriptors=this.unknownDescriptors.filter((record:UnknownDescriptor):boolean=>{
      try{const current=fileIo.statSync(record.file.fd);return record.inode===undefined||current.ino===record.inode;}
      catch(error){return (error as BusinessError).code!==13900008;} // SDK20: bad descriptor, not a generic failure.
    });
    if(this.unknownDescriptors.length){this.scheduleCleanup();return;}
    this.pendingPartials=this.pendingPartials.filter((record:DocumentPartial):boolean=>{
      try{const current=this.stat(record.path);if(current&&(record.inode===undefined||current.ino!==record.inode))return true;return !this.files.finishDownloadCleanup(record.id,record.path);}catch(_){return true;}
    });
    if(this.pendingPartials.length){this.scheduleCleanup();return;}
    this.pendingEnds=this.pendingEnds.filter((end:PendingDocumentEnd):boolean=>{
      try{if(end.lease&&!this.files.releaseDocumentFileLease(end.lease.token))return true;}catch(_){return true;}
      end.session.pickerPending=false;end.session.cleanup();if(this.current===end.session)this.current=undefined;return false;
    });
    if(this.pendingEnds.length)this.scheduleCleanup();
  }
  private text(value:string|undefined,max:number):string{if(typeof value!=='string'||!value.length||new util.TextEncoder().encodeInto(value).byteLength>max||/[\u0000-\u001f\u007f-\u009f]/.test(value))throw new MizarDocumentError('INVALID_ARGUMENT');return value;}
  private keys(args:DocumentArgs,allowed:string[]):void{if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some((key:string):boolean=>!allowed.includes(key)))throw new MizarDocumentError('INVALID_ARGUMENT');}
  private namespace(value:string|undefined):string{const text=this.text(value,1024);if(!/^[ -~]+$/.test(text))throw new MizarDocumentError('INVALID_ARGUMENT');return text;}
  private identifier(value:string|undefined):string{const text=this.text(value,160);if(!/^[A-Za-z0-9_.:-]+$/.test(text))throw new MizarDocumentError('INVALID_ARGUMENT');return text;}
  private integer(value:number|undefined,fallback:number,max:number):number{const result=value===undefined?fallback:value;if(typeof result!=='number'||!Number.isSafeInteger(result)||result<1||result>max)throw new MizarDocumentError('INVALID_ARGUMENT');return result;}
  private hash(value:string):string{const md=cryptoFramework.createMd('SHA256');md.updateSync({data:new util.TextEncoder().encodeInto(value)});let result='';for(const byte of md.digestSync().data)result+=byte.toString(16).padStart(2,'0');return result;}
  private stat(path:string):fileIo.Stat|undefined{try{return fileIo.lstatSync(path);}catch(error){if((error as BusinessError).code===13900002)return undefined;throw error as Error;}}
  private directory():void{let info=this.stat(this.root);if(!info){fileIo.mkdirSync(this.root);info=fileIo.lstatSync(this.root);}if(!info.isDirectory()||info.isSymbolicLink())throw new MizarDocumentError('MEDIA_ERROR');}
  private regular(path:string):fileIo.Stat{const info=fileIo.lstatSync(path);if(!info.isFile()||info.isSymbolicLink()||!Number.isSafeInteger(info.size)||info.size<0||info.size>1048576)throw new MizarDocumentError('MEDIA_ERROR');return info;}
  private async read(namespace:string):Promise<GrantTable>{
    this.directory();const path=this.root+'/'+this.hash(namespace)+'.json';if(!this.stat(path))return {records:[]};const before=this.regular(path),file=fileIo.openSync(path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);let bytes:Uint8Array;
    try{const actual=fileIo.statSync(file.fd);if(!actual.isFile()||actual.ino!==before.ino||actual.size!==before.size)throw new MizarDocumentError('MEDIA_ERROR');bytes=new Uint8Array(actual.size);let offset=0;while(offset<bytes.byteLength){const buffer=new ArrayBuffer(Math.min(8192,bytes.byteLength-offset)),count=await fileIo.read(file.fd,buffer);if(!Number.isSafeInteger(count)||count<=0||count>buffer.byteLength)throw new MizarDocumentError('MEDIA_ERROR');bytes.set(new Uint8Array(buffer,0,count),offset);offset+=count;}if(await fileIo.read(file.fd,new ArrayBuffer(1))!==0)throw new MizarDocumentError('MEDIA_ERROR');}finally{fileIo.closeSync(file);}
    let table:GrantTable;try{table=JSON.parse(util.TextDecoder.create('utf-8',{fatal:true}).decodeToString(bytes)) as GrantTable;}catch(_){throw new MizarDocumentError('MEDIA_ERROR');}
    if(!table||typeof table!=='object'||Array.isArray(table)||Object.keys(table).length!==1||!Array.isArray(table.records)||table.records.length>64)throw new MizarDocumentError('MEDIA_ERROR');const ids:Set<string>=new Set();
    for(const record of table.records){if(!record||typeof record!=='object'||Array.isArray(record)||Object.keys(record).some((key:string):boolean=>!['id','uri','name','mimeType'].includes(key))||typeof record.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(record.id)||ids.has(record.id)||typeof record.uri!=='string'||new util.TextEncoder().encodeInto(record.uri).byteLength>8192||!/^file:\/\//.test(record.uri)||/[\u0000-\u001f\u007f-\u009f]/.test(record.uri))throw new MizarDocumentError('MEDIA_ERROR');ids.add(record.id);try{if(record.name!==undefined)this.text(record.name,1024);if(record.mimeType!==undefined)this.text(record.mimeType,127);}catch(_){throw new MizarDocumentError('MEDIA_ERROR');}}
    return table;
  }
  private async write(namespace:string,table:GrantTable):Promise<void>{
    this.directory();const bytes=new util.TextEncoder().encodeInto(JSON.stringify(table));if(bytes.byteLength>1048576)throw new MizarDocumentError('RESOURCE_EXHAUSTED');const target=this.root+'/'+this.hash(namespace)+'.json',stage=fileIo.mkdtempSync(this.root+'/.stage-XXXXXX'),partial=stage+'/record.part';let file:fileIo.File|undefined=undefined;
    try{file=fileIo.openSync(partial,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY|fileIo.OpenMode.NOFOLLOW);let offset=0;while(offset<bytes.byteLength){const chunk=bytes.slice(offset,Math.min(offset+65536,bytes.byteLength)),count=await fileIo.write(file.fd,chunk.buffer as ArrayBuffer);if(!Number.isSafeInteger(count)||count<=0||count>chunk.byteLength)throw new MizarDocumentError('MEDIA_ERROR');offset+=count;}fileIo.fsyncSync(file.fd);fileIo.closeSync(file);file=undefined;this.directory();if(this.stat(target))this.regular(target);fileIo.renameSync(partial,target);const parent=fileIo.openSync(this.root,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.DIR|fileIo.OpenMode.NOFOLLOW);try{if(!fileIo.statSync(parent.fd).isDirectory())throw new MizarDocumentError('MEDIA_ERROR');fileIo.fsyncSync(parent.fd);}finally{fileIo.closeSync(parent);}}finally{if(file)fileIo.closeSync(file);if(this.stat(partial)){this.regular(partial);fileIo.unlinkSync(partial);}fileIo.rmdirSync(stage);}
  }
  private publicGrant(record:GrantRecord):PublicGrant{const grant:PublicGrant={id:record.id,scope:'external-document',mode:'read',persistent:true,source:'harmony-fileshare'};if(record.name!==undefined&&new util.TextEncoder().encodeInto(record.name).byteLength<=255)grant.name=record.name;if(record.mimeType!==undefined)grant.mimeType=record.mimeType;return grant;}
  private serial(work:()=>Promise<Object>):Promise<Object>{if(MizarDocumentAccess.queued>=128)return Promise.reject(new MizarDocumentError('RESOURCE_EXHAUSTED'));MizarDocumentAccess.queued++;const result=MizarDocumentAccess.queue.then(work);MizarDocumentAccess.queue=result.then(():void=>{},():void=>{});return result.finally(():void=>{MizarDocumentAccess.queued--;});}
  invoke(action:string,json:string):Promise<Object|null>{
    let args:DocumentArgs;try{if(typeof json!=='string'||json.length>16384)throw new MizarDocumentError('INVALID_ARGUMENT');args=JSON.parse(json) as DocumentArgs;this.check();if(action==='cancelFileAccess'){this.keys(args,['requestId']);const id=this.identifier(args.requestId);if(Object.keys(args).length!==1)throw new MizarDocumentError('INVALID_ARGUMENT');if(this.current?.id===id)this.current.fail('CANCELLED','Document selection cancelled.');return Promise.resolve(null);}this.retryDeferredCleanup();if(this.unknownDescriptors.length||this.pendingPartials.length||this.pendingEnds.length)throw new MizarDocumentError('RESOURCE_EXHAUSTED');if(action==='chooseFileAccess'||action==='exportManagedFile')return this.choose(action,args);
      this.keys(args,['namespace','grantId','maxBytes']);const namespace=this.namespace(args.namespace),listing=action==='listFileAccess',removing=action==='releaseFileAccess';if(!listing&&!removing&&action!=='importFileAccess')throw new MizarDocumentError('UNSUPPORTED');if(Object.keys(args).length!==(listing?1:removing?2:3))throw new MizarDocumentError('INVALID_ARGUMENT');const id=listing?'':this.identifier(args.grantId),maximum=action==='importFileAccess'?this.integer(args.maxBytes,50*1024*1024,50*1024*1024):0;
      if(!MizarDocumentAccess.persistentAvailable())throw new MizarDocumentError('UNSUPPORTED');if(action==='importFileAccess'&&this.importing>=4)throw new MizarDocumentError('RESOURCE_EXHAUSTED');if(action==='importFileAccess')this.importing++;
      return this.serial(async():Promise<Object>=>{this.check();const table=await this.read(namespace);this.check();if(listing){const result:GrantList={grants:table.records.map((record:GrantRecord):PublicGrant=>this.publicGrant(record))};return result;}const index=table.records.findIndex((record:GrantRecord):boolean=>record.id===id);if(removing){if(index>=0){table.records.splice(index,1);await this.write(namespace,table);}const result:GrantReleased={released:index>=0,scope:'namespace',osPermissionRevoked:false};this.check();return result;}if(index<0)throw new MizarDocumentError('PERMISSION_DENIED');return this.importGrant(table.records[index],maximum);}).catch((error:Error):never=>{throw this.failure(error);}).finally(():void=>{if(action==='importFileAccess')this.importing--;});
    }catch(error){return Promise.reject(this.failure(error as Error));}
  }
  private failure(error:Error):MizarDocumentError{if(error instanceof MizarDocumentError)return error;if(error instanceof MizarCaptureError)return new MizarDocumentError(error.code);const code=(error as BusinessError).code;return new MizarDocumentError(this.disposed?'CANCELLED':code===201||code===13900001?'PERMISSION_DENIED':code===801?'UNSUPPORTED':'MEDIA_ERROR');}
  private choose(action:string,args:DocumentArgs):Promise<Object>{
    this.keys(args,action==='chooseFileAccess'?['namespace','requestId','timeout','extensions']:['fileId','suggestedName','mimeType','requestId','timeout']);const id=this.identifier(args.requestId),timeout=this.integer(args.timeout,120000,600000);let namespace='',source='';let lease:DocumentFileLease|undefined=undefined;
    if(action==='chooseFileAccess'){namespace=this.namespace(args.namespace);if(!MizarDocumentAccess.persistentAvailable())throw new MizarDocumentError('UNSUPPORTED');if(args.extensions!==undefined&&(!Array.isArray(args.extensions)||args.extensions.length<1||args.extensions.length>20||args.extensions.some((value:string):boolean=>typeof value!=='string'||!/^[a-z0-9]{1,16}$/.test(value))))throw new MizarDocumentError('INVALID_ARGUMENT');}
    else{if(Object.keys(args).length!==5)throw new MizarDocumentError('INVALID_ARGUMENT');this.text(args.fileId,256);const name=this.text(args.suggestedName,255),mime=this.text(args.mimeType,127);if(name==='.'||name==='..'||/[\/\\]/.test(name)||!/^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/.test(mime))throw new MizarDocumentError('INVALID_ARGUMENT');}
    if(!this.foreground())throw new MizarDocumentError('CANCELLED');if(MizarCaptureSession.current||MizarCaptureSession.quarantined||this.current)throw new MizarDocumentError('RESOURCE_EXHAUSTED');
    if(action==='exportManagedFile'){lease=this.files.acquireDocumentFileLease(args.fileId as string);source=lease?.path??'';if(!source)throw new MizarDocumentError('INVALID_ARGUMENT');}
    return new Promise<Object>((resolve:(result:Object)=>void,reject:(error:MizarDocumentError)=>void):void=>{const session=new MizarCaptureSession(this,id,false,{requestId:id},resolve,(error:MizarCaptureError):void=>reject(new MizarDocumentError(error.code)));this.current=session;MizarCaptureSession.current=session;session.pickerPending=true;session.timer=setTimeout(():void=>session.fail('TIMEOUT','Document selection timed out.'),timeout);
      const run=async():Promise<void>=>{let created='';let outcome:Object|undefined=undefined;let failure:MizarDocumentError|undefined=undefined;try{
        if(action==='chooseFileAccess'){const options=new picker.DocumentSelectOptions();options.maxSelectNumber=1;if(args.extensions?.length)options.fileSuffixFilters=['Documents|'+args.extensions.map((value:string):string=>'.'+value).join(',')];const uris=await new picker.DocumentViewPicker(this.context).select(options);if(!session.active()||!this.foreground())throw new MizarDocumentError('CANCELLED');if(uris.length!==1)throw new MizarDocumentError(uris.length?'MEDIA_ERROR':'CANCELLED');const uri=uris[0];if(typeof uri!=='string'||new util.TextEncoder().encodeInto(uri).byteLength>8192||!/^file:\/\//.test(uri)||/[\u0000-\u001f\u007f-\u009f]/.test(uri))throw new MizarDocumentError('MEDIA_ERROR');let name='';try{name=new fileUri.FileUri(uri).name;}catch(_){}if(name)this.text(name,1024);if(args.extensions?.length&&(!name||!args.extensions.includes(name.substring(name.lastIndexOf('.')+1).toLowerCase())))throw new MizarDocumentError('MEDIA_ERROR');
          const selected=fileIo.openSync(uri,fileIo.OpenMode.READ_ONLY);let selectedInode:bigint|undefined=undefined;try{const info=fileIo.statSync(selected.fd);selectedInode=info.ino;if(!info.isFile())throw new MizarDocumentError('MEDIA_ERROR');}finally{if(!this.closeOwned(selected,selectedInode))throw new MizarDocumentError('MEDIA_ERROR');}
          const policies:fileShare.PolicyInfo[]=[{uri:uri,operationMode:fileShare.OperationMode.READ_MODE}];await fileShare.persistPermission(policies);if(!session.active()||!this.foreground())throw new MizarDocumentError('CANCELLED');const persisted=await fileShare.checkPersistentPermission(policies);if(persisted.length!==1||persisted[0]!==true)throw new MizarDocumentError('PERMISSION_DENIED');
          outcome=await this.serial(async():Promise<Object>=>{if(!session.active()||!this.foreground())throw new MizarDocumentError('CANCELLED');const table=await this.read(namespace);if(table.records.length>=64)throw new MizarDocumentError('RESOURCE_EXHAUSTED');if(!session.active())throw new MizarDocumentError('CANCELLED');const record:GrantRecord={id:util.generateRandomUUID(false),uri:uri};if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(record.id))throw new MizarDocumentError('MEDIA_ERROR');if(name)record.name=name;table.records.push(record);created=record.id;await this.write(namespace,table);if(!session.active()||!this.foreground()){table.records=table.records.filter((item:GrantRecord):boolean=>item.id!==created);await this.write(namespace,table);created='';throw new MizarDocumentError('CANCELLED');}const result:SelectedGrant={grant:this.publicGrant(record)};return result;});
        }else{const before=fileIo.lstatSync(source);if(!before.isFile()||before.isSymbolicLink()||!Number.isSafeInteger(before.size)||before.size<0)throw new MizarDocumentError('MEDIA_ERROR');if(before.size>50*1024*1024)throw new MizarDocumentError('RESOURCE_EXHAUSTED');const options=new picker.DocumentSaveOptions();options.newFileNames=[args.suggestedName as string];const uris=await new picker.DocumentViewPicker(this.context).save(options);if(!session.active()||!this.foreground())throw new MizarDocumentError('CANCELLED');if(uris.length!==1)throw new MizarDocumentError(uris.length?'MEDIA_ERROR':'CANCELLED');if(typeof uris[0]!=='string'||!/^file:\/\//.test(uris[0])||new util.TextEncoder().encodeInto(uris[0]).byteLength>8192||/[\u0000-\u001f\u007f-\u009f]/.test(uris[0]))throw new MizarDocumentError('MEDIA_ERROR');await this.copy(source,uris[0],before.size,():void=>{if(!session.active()||!this.foreground())throw new MizarDocumentError('CANCELLED');},false,before.ino);const result:ExportedDocument={saved:true,source:'harmony-document-picker'};outcome=result;}
      }catch(error){if(created){await this.serial(async():Promise<Object>=>{const table=await this.read(namespace);table.records=table.records.filter((record:GrantRecord):boolean=>record.id!==created);await this.write(namespace,table);return table;}).catch(():void=>{/* Fail closed: durable record remains listable/releasable, no OS permission is revoked. */});}failure=this.failure(error as Error);}
      finally{
        let pending=this.unknownDescriptors.length>0||this.pendingPartials.length>0;
        if(!pending&&lease){try{pending=!this.files.releaseDocumentFileLease(lease.token);}catch(_){pending=true;}}
        if(pending){this.pendingEnds.push({session:session,lease:lease});this.scheduleCleanup();session.fail('MEDIA_ERROR','Document physical cleanup is unresolved; owner teardown or app restart may be required.');}
        else{session.pickerPending=false;if(failure)session.fail(failure.code,failure.message);else if(outcome)session.finish(outcome);session.cleanup();if(this.current===session)this.current=undefined;}
      }};run();
    });
  }
  private async copy(source:string,target:string,size:number,check:()=>void,privateTarget:boolean,expectedInode?:bigint):Promise<void>{
    let input:fileIo.File|undefined=undefined,output:fileIo.File|undefined=undefined,inputInode:bigint|undefined=undefined,outputInode:bigint|undefined=undefined;try{input=fileIo.openSync(source,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);const before=fileIo.statSync(input.fd);inputInode=before.ino;if(!before.isFile()||before.size!==size||expectedInode!==undefined&&before.ino!==expectedInode)throw new MizarDocumentError('MEDIA_ERROR');if(privateTarget&&this.stat(target))throw new MizarDocumentError('MEDIA_ERROR');output=fileIo.openSync(target,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY|fileIo.OpenMode.TRUNC|fileIo.OpenMode.NOFOLLOW);const created=fileIo.statSync(output.fd);outputInode=created.ino;if(!created.isFile())throw new MizarDocumentError('MEDIA_ERROR');let total=0;const buffer=new ArrayBuffer(65536);
      while(true){check();const count=await fileIo.read(input.fd,buffer);check();if(!Number.isSafeInteger(count)||count<0||count>buffer.byteLength||count>size-total)throw new MizarDocumentError('MEDIA_ERROR');if(count===0)break;let offset=0;while(offset<count){check();const written=await fileIo.write(output.fd,buffer.slice(offset,count));if(!Number.isSafeInteger(written)||written<=0||written>count-offset)throw new MizarDocumentError('MEDIA_ERROR');offset+=written;}total+=count;}
      const end=fileIo.statSync(input.fd),result=fileIo.statSync(output.fd);if(total!==size||end.ino!==before.ino||end.size!==size||result.ino!==created.ino||result.size!==size)throw new MizarDocumentError('MEDIA_ERROR');check();fileIo.fsyncSync(output.fd);
    }finally{let closed=true;if(output&&!this.closeOwned(output,outputInode))closed=false;if(input&&!this.closeOwned(input,inputInode))closed=false;if(!closed)throw new MizarDocumentError('MEDIA_ERROR');}
  }
  private async importGrant(record:GrantRecord,max:number):Promise<ManagedDocument>{
    this.check();if(!this.foreground())throw new MizarDocumentError('CANCELLED');const policies:fileShare.PolicyInfo[]=[{uri:record.uri,operationMode:fileShare.OperationMode.READ_MODE}],persisted=await fileShare.checkPersistentPermission(policies);if(persisted.length!==1||persisted[0]!==true)throw new MizarDocumentError('PERMISSION_DENIED');await fileShare.activatePermission(policies);this.check();
    const input=fileIo.openSync(record.uri,fileIo.OpenMode.READ_ONLY);let size=0,inputInode:bigint|undefined=undefined;try{const stat=fileIo.statSync(input.fd);inputInode=stat.ino;size=stat.size;if(!stat.isFile()||!Number.isSafeInteger(size)||size<0)throw new MizarDocumentError('MEDIA_ERROR');if(size>max)throw new MizarDocumentError('RESOURCE_EXHAUSTED');}finally{if(!this.closeOwned(input,inputInode))throw new MizarDocumentError('MEDIA_ERROR');}
    const id=util.generateRandomUUID(false),path=this.files.ownedMediaDirectory()+'/mizar-document-'+id+'.bin';let reserved=false,success=false;try{if(!this.files.reserveDownload(id,size))throw new MizarDocumentError(this.disposed?'CANCELLED':'RESOURCE_EXHAUSTED');reserved=true;await this.copy(record.uri,path,size,():void=>{this.check();if(!this.foreground())throw new MizarDocumentError('CANCELLED');},true);this.check();if(!this.files.registerDownload(id,path))throw new MizarDocumentError('MEDIA_ERROR');success=true;return {id:id,path:fileUri.getUriFromPath(path),size:size};}finally{if(reserved&&!success){if(this.unknownDescriptors.length){this.pendingPartials.push({id:id,path:path,inode:this.stat(path)?.ino});this.scheduleCleanup();}else this.files.discardCaptureFile(id,path);}/* URI activation/persistence is installation shared; only our descriptors close. */}
  }
  background():void{this.current?.fail('CANCELLED','Document owner backgrounded.');}
  dispose():void{this.disposed=true;this.current?.fail('CANCELLED','Document owner retired.');if(this.cleanupTimer!==-1){clearTimeout(this.cleanupTimer);this.cleanupTimer=-1;}this.retryDeferredCleanup();}
}
