import { common } from '@kit.AbilityKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { MizarSandboxFiles } from './MizarSandboxFiles';
import { DocumentFileLease } from './MizarDocumentAccess';

interface LocationArgs { namespace?: string; fileId?: string }
interface SandboxDirectory { directory:string;representation:string;scope:string;persistent:boolean;rootPath:null }
interface CacheDirectory { directory:string;representation:string;scope:string;persistent:boolean;rootPath:null }
interface AppDirectories { sandbox:SandboxDirectory;cache:CacheDirectory }
interface LocatedFile { id:string;path:string;size:number }
export interface LocationFiles {
  ownedMediaDirectory():string;
  acquireDocumentFileLease(id:string):DocumentFileLease|undefined;
  releaseDocumentFileLease(token:string):boolean;
}
export class MizarFileLocationError extends Error {
  code:string;
  constructor(code:string){super('Controlled application location is unavailable.');this.code=code;}
}
/** Locator metadata only, not an arbitrary byte filesystem or permanent URL.
 * No FD is opened and no directory/store is created. The same owned registry
 * supplies the exact lease; consumers still perform their original validation.
 */
export class MizarFileLocations {
  static operations:string[]=['getAppDirectories','resolveManagedFile'];
  private context:common.UIAbilityContext;
  private files:LocationFiles;
  private active:()=>boolean;
  private pending:Set<string>=new Set();
  constructor(context:common.UIAbilityContext,files:LocationFiles,active:()=>boolean){this.context=context;this.files=files;this.active=active;}
  static handles(action:string):boolean{return MizarFileLocations.operations.includes(action);}
  private retryCleanup():void{
    // Only exact previously-owned tokens retry. No FD exists, no timer/polling,
    // and a failed release never decrements a different owner's ordinary lease.
    for(const token of this.pending){try{if(this.files.releaseDocumentFileLease(token))this.pending.delete(token);}catch(_){/* Retain the exact phase until actual ACK. */}}
  }
  dispose():void{this.retryCleanup();}
  private path(value:string):boolean{return typeof value==='string'&&value.startsWith('/')&&value!=='/'&&!/[\u0000-\u001f\u007f\\]/.test(value)&&!value.split('/').slice(1).some((part:string):boolean=>!part||part==='.'||part==='..');}
  private base(value:string):boolean{if(!this.path(value))return false;const info=fileIo.lstatSync(value);return info.isDirectory()&&!info.isSymbolicLink();}
  private identifier(value:string|undefined):string{
    if(typeof value!=='string'||!value.length||/[\u0000-\u001f\u007f]/.test(value)||new util.TextEncoder().encodeInto(value).byteLength>256)throw new MizarFileLocationError('INVALID_ARGUMENT');
    for(let index=0;index<value.length;index++){const unit=value.charCodeAt(index);if(unit>=0xd800&&unit<=0xdbff){const next=value.charCodeAt(++index);if(!(next>=0xdc00&&next<=0xdfff))throw new MizarFileLocationError('INVALID_ARGUMENT');}else if(unit>=0xdc00&&unit<=0xdfff)throw new MizarFileLocationError('INVALID_ARGUMENT');}
    return value;
  }
  invoke(action:string,json:string):Object{
    let leased:DocumentFileLease|undefined=undefined,result:Object|undefined=undefined,failure:MizarFileLocationError|undefined=undefined;
    try{
      if(!MizarFileLocations.handles(action))throw new MizarFileLocationError('UNSUPPORTED');
      let args:LocationArgs;try{if(typeof json!=='string'||json.length>8192)throw new Error();args=JSON.parse(json) as LocationArgs;}catch(_){throw new MizarFileLocationError('INVALID_ARGUMENT');}
      const key=action==='getAppDirectories'?'namespace':'fileId';if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==1||Object.keys(args)[0]!==key)throw new MizarFileLocationError('INVALID_ARGUMENT');
      if(!this.active())throw new MizarFileLocationError('CANCELLED');this.retryCleanup();
      if(action==='getAppDirectories'){
        if(!MizarSandboxFiles.validNamespace(args.namespace))throw new MizarFileLocationError('INVALID_ARGUMENT');
        if(!this.base(this.context.filesDir)||!this.base(this.context.cacheDir))throw new MizarFileLocationError('STORAGE_ERROR');
        const sandbox:SandboxDirectory={directory:'sandbox',representation:'logical-records',scope:'namespace',persistent:true,rootPath:null};
        const cache:CacheDirectory={directory:'cache',representation:'managed-files',scope:'runtime',persistent:false,rootPath:null};
        const directories:AppDirectories={sandbox:sandbox,cache:cache};result=directories;
      }else{
        const id=this.identifier(args.fileId);if(this.pending.size>=8)throw new MizarFileLocationError('RESOURCE_EXHAUSTED');
        leased=this.files.acquireDocumentFileLease(id);if(!leased)throw new MizarFileLocationError('INVALID_ARGUMENT');
        const root=this.files.ownedMediaDirectory(),source=leased.path;
        if(!this.path(root)||!this.path(source)||source.substring(0,source.lastIndexOf('/'))!==root)throw new MizarFileLocationError('MEDIA_ERROR');
        const parent=fileIo.lstatSync(root),before=fileIo.lstatSync(source);
        if(!parent.isDirectory()||parent.isSymbolicLink()||!before.isFile()||before.isSymbolicLink()||!Number.isSafeInteger(before.size)||before.size<0)throw new MizarFileLocationError('MEDIA_ERROR');
        if(before.size>256*1024*1024)throw new MizarFileLocationError('RESOURCE_EXHAUSTED');
        const after=fileIo.lstatSync(source),parentAfter=fileIo.lstatSync(root);
        // SDK20 Stat exposes ino/size but not nlink/dev. Do not invent a native
        // hard-link or device check unavailable from this ordinary app API.
        if(after.ino!==before.ino||after.size!==before.size||!after.isFile()||after.isSymbolicLink()||parentAfter.ino!==parent.ino||!parentAfter.isDirectory()||parentAfter.isSymbolicLink())throw new MizarFileLocationError('MEDIA_ERROR');
        if(!this.active())throw new MizarFileLocationError('CANCELLED');
        const located:LocatedFile={id:id,path:fileUri.getUriFromPath(source),size:before.size};if(!located.path.startsWith('file://'))throw new MizarFileLocationError('MEDIA_ERROR');result=located;
      }
    }catch(error){failure=error instanceof MizarFileLocationError?error:new MizarFileLocationError(action==='getAppDirectories'?'STORAGE_ERROR':'MEDIA_ERROR');}
    finally{if(leased){let released=false;try{released=this.files.releaseDocumentFileLease(leased.token);}catch(_){}if(!released){this.pending.add(leased.token);failure=new MizarFileLocationError('MEDIA_ERROR');}}}
    if(failure)throw failure;if(!result)throw new MizarFileLocationError('MEDIA_ERROR');return result;
  }
}
