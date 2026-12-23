import { common, bundleManager } from '@kit.AbilityKit';
import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { systemDateTime } from '@kit.BasicServicesKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { MizarMediaRecovery, MizarMediaOwner, MizarCheckpointRecord,validateMizarCheckpointRecord } from './MizarMediaRecovery';
import { MizarSecureStorage } from './MizarSecureStorage';
export interface CheckpointWire { namespace:string;requestId:string;timeout:number;token?:string;bindingId?:string;ttlMs?:number;taskId?:string;request?:CheckpointRequest;refreshCredentials?:boolean }
export interface CheckpointRequest { url:string;headers:Record<string,string>;timeout:number;maxBytes:number;allowInsecureLocalhost:boolean }
interface VaultWire { namespace?:string;namespaceHash?:string;key?:string;valueJson?:string;expectedRevision?:number }
interface VaultEntry { key:string;valueJson:string }
interface VaultList { purpose:string;namespaceHash:string;entries:VaultEntry[] }
interface VaultRead { purpose:string;namespaceHash:string;valueJson:string|null }
interface VaultRemove { removed:boolean }
export interface CheckpointCapabilities { version:number;save:boolean;restore:boolean;release:boolean;source:string;scope:string;authentication:string;background:boolean;maxCheckpoints:number;maxFileBytes:number;metadataReservationBytes:number;defaultTtlMs:number;maxTtlMs:number;maxPhysicalTasks:number }
export interface CheckpointReceipt { token:string;expiresAt:number;receivedBytes:number;totalBytes:number;maxBytes:number;source:string }
export class MizarCheckpointError extends Error { code:string;constructor(code:string){super('Protected owned checkpoint work or exact cleanup did not complete.');this.code=code;} }
export class CheckpointHandle {
  owner:MizarMediaOwner|undefined;record:MizarCheckpointRecord;part:string;token:string|null;namespace:string;leaseClosed:boolean=false;fresh:boolean=false;hashed:boolean=false;retiredOwner:boolean=false;payloadRetired:boolean=false;
  constructor(owner:MizarMediaOwner|undefined,record:MizarCheckpointRecord,namespace:string,token:string|null){this.owner=owner;this.record=record;this.namespace=namespace;this.token=token;this.part=owner?`${owner.directory}/mizar-transfer-${record.checkpointId}.part`:'';this.hashed=record.namespaceHash!==hash(namespace);this.retiredOwner=owner===undefined;this.leaseClosed=this.retiredOwner;}
}
export class CheckpointWork {
  args:CheckpointWire;deadline:number;cancelled:boolean=false;unknown:boolean=false;cleanup:boolean;
  handle:CheckpointHandle|undefined;freshOwner:MizarMediaOwner|undefined;freshResource:string='';createdOutput:string='';outputInode:bigint|undefined;
  lockedKey:string='';unknownFiles:Map<fileIo.File,bigint>=new Map();retainer:Object|undefined;
  settled:Promise<void>;acknowledge:()=>void=():void=>{};
  constructor(args:CheckpointWire,cleanup:boolean){this.args=args;this.deadline=systemDateTime.getUptime(systemDateTime.TimeType.STARTUP,false)+args.timeout;this.cleanup=cleanup;this.settled=new Promise<void>((resolve:()=>void):void=>{this.acknowledge=resolve;});}
}
function fail(code:string):never{throw new MizarCheckpointError(code);}
function exact(value:Object,names:string[],count?:number):void{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some((key:string):boolean=>!names.includes(key))||count!==undefined&&Object.keys(value).length!==count)fail('INVALID_ARGUMENT');}
function bytes(value:string):Uint8Array{if(typeof value!=='string')fail('INVALID_ARGUMENT');for(let i=0;i<value.length;i++){const c=value.charCodeAt(i);if(c>=55296&&c<=56319){const d=value.charCodeAt(++i);if(!(d>=56320&&d<=57343))fail('INVALID_ARGUMENT');}else if(c>=56320&&c<=57343)fail('INVALID_ARGUMENT');}return new util.TextEncoder().encodeInto(value);}
function hash(value:string):string{const md=cryptoFramework.createMd('SHA256');md.updateSync({data:bytes(value)});return Array.from(md.digestSync().data).map((byte:number):string=>byte.toString(16).padStart(2,'0')).join('');}
function equal(left:string,right:string):boolean{if(typeof left!=='string'||typeof right!=='string'||left.length!==right.length)return false;let difference=0;for(let i=0;i<left.length;i++)difference|=left.charCodeAt(i)^right.charCodeAt(i);return difference===0;}
function binding(value:string):string{if(typeof value!=='string'||!value.trim()||/[\u0000-\u001f\u007f-\u009f]/.test(value)||bytes(value).byteLength>256)fail('INVALID_ARGUMENT');return value;}
function token(value:string):string{if(typeof value!=='string'||!/^dc1\.[A-Za-z0-9_-]{43}$/.test(value))fail('INVALID_ARGUMENT');const base=new util.Base64Helper(),canonical=value.slice(4).replace(/-/g,'+').replace(/_/g,'/')+'=',decoded=base.decodeSync(canonical);if(decoded.byteLength!==32||base.encodeToStringSync(decoded)!==canonical)fail('INVALID_ARGUMENT');decoded.fill(0);return value;}
function credentials(headers:Record<string,string>):boolean{return Object.keys(headers).some((name:string):boolean=>['authorization','proxy-authorization'].includes(name.toLowerCase()));}
function currentCredentials(headers:Record<string,string>):boolean{return Object.keys(headers).some((name:string):boolean=>['authorization','proxy-authorization'].includes(name.toLowerCase())&&headers[name].trim().length>0);}
function headerHash(headers:Record<string,string>):string{const normalized:Record<string,string>={};for(const name of Object.keys(headers)){const lower=name.toLowerCase();if(['authorization','proxy-authorization'].includes(lower))continue;if(normalized[lower]!==undefined)fail('INVALID_ARGUMENT');normalized[lower]=headers[name];}let canonical='';for(const name of Object.keys(normalized).sort()){const value=normalized[name];canonical+=`${bytes(name).byteLength}:${name}${bytes(value).byteLength}:${value}`;}return hash(canonical);}
function bounded(value:number,low:number,high:number):boolean{return typeof value==='number'&&Number.isSafeInteger(value)&&value>=low&&value<=high;}
function missing(error:Object):boolean{return (error as BusinessError).code===13900002;}
/** Native purpose only. Real HUKS promises and actual FD/owner-lease retirement
 * remain held after logical cancellation; no public secure clear reaches it. */
export class MizarDownloadCheckpoints {
  private static physical:Set<CheckpointWork>=new Set();private static keys:Set<string>=new Set();
  private recovery:MizarMediaRecovery;private vault:MizarSecureStorage;private productHash:string;private disposed:boolean=false;private owned:Set<CheckpointWork>=new Set();
  constructor(context:common.UIAbilityContext){this.recovery=MizarMediaRecovery.shared(context.cacheDir);this.vault=MizarSecureStorage.downloadCheckpoints(context);const product=bundleManager.getBundleInfoForSelfSync(0).name;if(typeof product!=='string'||!product.length)fail('NOT_INITIALIZED');this.productHash=hash(product);}
  available():boolean{return !this.disposed&&this.vault.checkpointAvailable()&&!this.recovery.usage().blocked;}
  activeCount():number{return this.owned.size;}
  begin(args:CheckpointWire,cleanup:boolean=false):CheckpointWork{if(this.disposed&&!cleanup)fail('CANCELLED');if(typeof args.namespace!=='string'||args.namespace.length>1024||!/^mizar:[^:]+:[^:]+:$/.test(args.namespace)||typeof args.requestId!=='string'||!/^[A-Za-z0-9_.:-]{1,160}$/.test(args.requestId)||!bounded(args.timeout,1,120000))fail('INVALID_ARGUMENT');if(MizarDownloadCheckpoints.physical.size>=4)fail('RESOURCE_EXHAUSTED');for(const old of MizarDownloadCheckpoints.physical)if(old.args.requestId===args.requestId)fail('INVALID_ARGUMENT');const work=new CheckpointWork(args,cleanup);work.retainer=this;this.owned.add(work);MizarDownloadCheckpoints.physical.add(work);return work;}
  cancel(namespace:string,requestId:string):boolean{for(const work of this.owned)if(work.args.namespace===namespace&&work.args.requestId===requestId){work.cancelled=true;return true;}return false;}
  check(work:CheckpointWork):void{if(work.unknown)fail('MEDIA_ERROR');if(!work.cleanup&&(this.disposed||work.cancelled))fail('CANCELLED');if(systemDateTime.getUptime(systemDateTime.TimeType.STARTUP,false)>=work.deadline)fail('TIMEOUT');}
  private stat(path:string):fileIo.Stat|undefined{try{return fileIo.lstatSync(path);}catch(error){if(missing(error as Object))return undefined;throw error as Error;}}
  private regular(path:string,inode?:bigint,size?:number):fileIo.Stat{const info=this.stat(path);if(!info||!info.isFile()||info.isSymbolicLink()||!Number.isSafeInteger(info.size)||info.size<0||inode!==undefined&&info.ino!==inode||size!==undefined&&info.size!==size)fail('MEDIA_ERROR');return info;}
  private closeFile(work:CheckpointWork,file:fileIo.File,inode:bigint):void{try{if(fileIo.statSync(file.fd).ino!==inode)throw new Error();fileIo.closeSync(file);work.unknownFiles.delete(file);}catch(_){work.unknownFiles.set(file,inode);work.unknown=true;fail('MEDIA_ERROR');}}
  private async value(action:string,args:VaultWire):Promise<Object|null>{return args.namespaceHash!==undefined?this.vault.checkpointPerformHash(action,JSON.stringify(args)):this.vault.checkpointPerform(action,JSON.stringify(args));}
  private async list(work:CheckpointWork):Promise<VaultEntry[]>{const args:VaultWire={namespace:work.args.namespace},value=await this.value('list',args) as VaultList;exact(value,['purpose','namespaceHash','entries'],3);if(value.purpose!=='download-checkpoint-v1'||value.namespaceHash!==hash(work.args.namespace)||!Array.isArray(value.entries)||value.entries.length>16)fail('STORAGE_ERROR');return value.entries;}
  private async protectedRead(work:CheckpointWork,id:string):Promise<MizarCheckpointRecord>{const args:VaultWire={namespace:work.args.namespace,key:id},receipt=await this.value('get',args) as VaultRead;exact(receipt,['purpose','namespaceHash','valueJson'],3);if(receipt.purpose!=='download-checkpoint-v1'||receipt.namespaceHash!==hash(work.args.namespace)||typeof receipt.valueJson!=='string'||bytes(receipt.valueJson).byteLength>16384)fail('STORAGE_ERROR');return JSON.parse(receipt.valueJson) as MizarCheckpointRecord;}
  private async put(handle:CheckpointHandle):Promise<void>{const json=JSON.stringify(handle.record);if(bytes(json).byteLength>16384)fail('STORAGE_ERROR');const args:VaultWire={namespace:handle.namespace,key:handle.record.checkpointId,valueJson:json};if(await this.value('put',args)!==null)fail('STORAGE_ERROR');}
  private lock(work:CheckpointWork,id:string):void{const key=hash(work.args.namespace)+id;if(MizarDownloadCheckpoints.keys.has(key))fail('RESOURCE_EXHAUSTED');MizarDownloadCheckpoints.keys.add(key);work.lockedKey=key;}
  async capabilities(work:CheckpointWork):Promise<CheckpointCapabilities>{this.check(work);if(!this.available())fail('UNSUPPORTED');await this.list(work);await this.maintain(work);this.check(work);const result:CheckpointCapabilities={version:1,save:true,restore:true,release:true,source:'harmony-owned-checkpoint',scope:'process-restart',authentication:'os-vault',background:false,maxCheckpoints:16,maxFileBytes:52428800,metadataReservationBytes:16384,defaultTtlMs:900000,maxTtlMs:3600000,maxPhysicalTasks:4};return result;}
  copy(work:CheckpointWork,source:string,target:string,size:number,inode:bigint,expected?:string):string{
    this.regular(source,inode,size);if(this.stat(target))fail('MEDIA_ERROR');const input=fileIo.openSync(source,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);work.unknownFiles.set(input,inode);let inputKnown=false;let output:fileIo.File|undefined;let outputIdentity:bigint|undefined;let result='';
    try{const opened=fileIo.statSync(input.fd);if(opened.ino!==inode||!opened.isFile()||opened.size!==size)fail('MEDIA_ERROR');inputKnown=true;const digest=cryptoFramework.createMd('SHA256');output=fileIo.openSync(target,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY|fileIo.OpenMode.NOFOLLOW);work.unknownFiles.set(output,0n);const actual=fileIo.statSync(output.fd),original=this.regular(target,undefined,0);if(!actual.isFile()||actual.size!==0||original.ino!==actual.ino)fail('MEDIA_ERROR');outputIdentity=actual.ino;work.unknownFiles.set(output,outputIdentity);work.createdOutput=target;work.outputInode=outputIdentity;let offset=0;while(offset<size){this.check(work);const chunk=new ArrayBuffer(Math.min(32768,size-offset)),read=fileIo.readSync(input.fd,chunk);if(!bounded(read,1,chunk.byteLength))fail('MEDIA_ERROR');const consumed=new Uint8Array(chunk,0,read);digest.updateSync({data:consumed});let written=0;while(written<read){const count=fileIo.writeSync(output.fd,chunk.slice(written,read));if(!bounded(count,1,read-written))fail('MEDIA_ERROR');written+=count;}offset+=read;}if(fileIo.readSync(input.fd,new ArrayBuffer(1))!==0)fail('MEDIA_ERROR');fileIo.fsyncSync(output.fd);result=Array.from(digest.digestSync().data).map((byte:number):string=>byte.toString(16).padStart(2,'0')).join('');if(expected!==undefined&&!equal(result,expected))fail('MEDIA_ERROR');}
    finally{try{if(output&&outputIdentity!==undefined)this.closeFile(work,output,outputIdentity);else if(output)work.unknown=true;}finally{if(inputKnown)this.closeFile(work,input,inode);else work.unknown=true;}}
    if(work.unknown)fail('MEDIA_ERROR');
    this.regular(source,inode,size);this.regular(target,outputIdentity,size);return result;
  }
  async prepareSave(work:CheckpointWork,bindingId:string,ttlMs:number,request:CheckpointRequest,part:string,inode:bigint,received:number,total:number,etag:string):Promise<CheckpointHandle>{
    this.check(work);binding(bindingId);await this.maintain(work);if(!bounded(ttlMs,1000,3600000)||!bounded(request.maxBytes,1,52428800)||!bounded(received,1,request.maxBytes-1)||!bounded(total,received+1,request.maxBytes)||typeof etag!=='string'||!/^"[^"\u0000-\u0020\u007f]*"$/.test(etag)||bytes(etag).byteLength>2048)fail('INVALID_ARGUMENT');if((await this.list(work)).length>=16)fail('RESOURCE_EXHAUSTED');this.check(work);
    const id=util.generateRandomUUID(false).toLowerCase();this.lock(work,id);work.freshResource=id;const owner=this.recovery.createCheckpointOwner(hash(work.args.namespace));work.freshOwner=owner;if(!owner.reserve(id,request.maxBytes+16384))fail('RESOURCE_EXHAUSTED');const target=`${owner.directory}/mizar-transfer-${id}.part`,prefix=this.copy(work,part,target,received,inode);if(!owner.commit(id,target))fail('MEDIA_ERROR');const info=this.regular(target,work.outputInode,received),random=cryptoFramework.createRandom().generateRandomSync(32).data;if(!(random instanceof Uint8Array)||random.byteLength!==32)fail('SYSTEM_ERROR');const bearer='dc1.'+new util.Base64Helper().encodeToStringSync(random).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');random.fill(0);token(bearer);const now=Date.now();
    const record:MizarCheckpointRecord={format:'MIZAR-DOWNLOAD-CHECKPOINT-2',checkpointId:id,namespaceHash:hash(work.args.namespace),productHash:this.productHash,ownerId:owner.identity,resourceId:id,bindingHash:hash(bindingId),urlHash:hash(request.url),headersHash:headerHash(request.headers),hadCredentials:credentials(request.headers),maximumBytes:request.maxBytes,receivedBytes:received,totalBytes:total,strongETag:etag,prefixHash:prefix,fileInode:info.ino.toString(),fileDevice:null,createdAt:now,expiresAt:now+ttlMs,chargedBytes:request.maxBytes+16384,tokenHash:hash(bearer),state:'preparing',claimEpoch:null,claimOwnerId:null,claimResourceId:null,revision:0};
    const handle=new CheckpointHandle(owner,record,work.args.namespace,bearer);handle.fresh=true;work.handle=handle;await this.put(handle);this.check(work);return handle;
  }
  async commitSave(work:CheckpointWork):Promise<CheckpointReceipt>{const handle=work.handle;if(!handle||handle.record.state!=='preparing'||handle.token===null)fail('STORAGE_ERROR');handle.record.state='ready';handle.record.revision++;await this.put(handle);this.closeLease(work,handle);const result:CheckpointReceipt={token:handle.token,expiresAt:handle.record.expiresAt,receivedBytes:handle.record.receivedBytes,totalBytes:handle.record.totalBytes,maxBytes:handle.record.maximumBytes,source:'harmony-owned-checkpoint'};return result;}
  private async authenticatedAt(work:CheckpointWork,namespaceHash:string,id:string):Promise<MizarCheckpointRecord>{
    const args:VaultWire=namespaceHash===hash(work.args.namespace)?{namespace:work.args.namespace,key:id}:{namespaceHash:namespaceHash,key:id};
    const receipt=await this.value('get',args) as VaultRead;exact(receipt,['purpose','namespaceHash','valueJson'],3);if(receipt.purpose!=='download-checkpoint-v1'||receipt.namespaceHash!==namespaceHash||typeof receipt.valueJson!=='string'||bytes(receipt.valueJson).byteLength>16384)fail('STORAGE_ERROR');
    const record=JSON.parse(receipt.valueJson) as MizarCheckpointRecord;validateMizarCheckpointRecord(record,namespaceHash,id);if(record.productHash!==this.productHash)fail('STORAGE_ERROR');return record;
  }
  private async adopt(work:CheckpointWork,namespaceHash:string,id:string,bearer:string|null):Promise<CheckpointHandle>{
    const key=namespaceHash+id;if(MizarDownloadCheckpoints.keys.has(key))fail('RESOURCE_EXHAUSTED');MizarDownloadCheckpoints.keys.add(key);work.lockedKey=key;
    let record=await this.authenticatedAt(work,namespaceHash,id);
    if(record.state==='retiring'&&this.recovery.isOwnerFullyRetired(record.ownerId)){const retired=new CheckpointHandle(undefined,record,work.args.namespace,bearer);work.handle=retired;return retired;}
    const read=async(ns:string,checkpointId:string):Promise<MizarCheckpointRecord>=>{if(ns!==namespaceHash)fail('STORAGE_ERROR');record=await this.authenticatedAt(work,ns,checkpointId);return record;};
    let owner:MizarMediaOwner;let payloadRetired=false;
    try{owner=await this.recovery.adoptCheckpoint(namespaceHash,id,read);}
    catch(error){if(record.state!=='retiring')throw error as Error;owner=await this.recovery.adoptRetiringCheckpoint(namespaceHash,id,read);payloadRetired=true;}
    const handle=new CheckpointHandle(owner,record,work.args.namespace,bearer);handle.payloadRetired=payloadRetired;if(payloadRetired)handle.part='';work.handle=handle;return handle;
  }
  async read(work:CheckpointWork,bearer:string):Promise<CheckpointHandle|undefined>{
    token(bearer);this.check(work);const secretHash=hash(bearer);let id='';
    for(const entry of await this.list(work)){exact(entry,['key','valueJson'],2);if(typeof entry.key!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(entry.key)||typeof entry.valueJson!=='string')fail('STORAGE_ERROR');const record=JSON.parse(entry.valueJson) as MizarCheckpointRecord;if(equal(record.tokenHash,secretHash)){if(id)fail('STORAGE_ERROR');id=entry.key;}}
    if(!id)return undefined;const handle=await this.adopt(work,hash(work.args.namespace),id,bearer);
    // The late acquired owner is remembered before any logical cancellation.
    if(!equal(handle.record.tokenHash,secretHash))fail('INVALID_ARGUMENT');this.check(work);return handle;
  }
  async maintain(work:CheckpointWork):Promise<void>{
    const discovered=this.recovery.checkpointNamespaceHashes(),names=new Set<string>(discovered);names.add(hash(work.args.namespace));if(names.size>128)fail('STORAGE_ERROR');let inspected=0;
    for(const namespaceHash of Array.from(names).sort()){
      this.check(work);const query:VaultWire={namespaceHash:namespaceHash},list=await this.value('list',query) as VaultList;exact(list,['purpose','namespaceHash','entries'],3);if(list.purpose!=='download-checkpoint-v1'||list.namespaceHash!==namespaceHash||!Array.isArray(list.entries)||list.entries.length>16)fail('STORAGE_ERROR');
      for(const entry of list.entries){
        if(++inspected>2048)fail('RESOURCE_EXHAUSTED');this.check(work);exact(entry,['key','valueJson'],2);if(typeof entry.valueJson!=='string')fail('STORAGE_ERROR');const record=JSON.parse(entry.valueJson) as MizarCheckpointRecord;validateMizarCheckpointRecord(record,namespaceHash,entry.key);if(record.productHash!==this.productHash)fail('STORAGE_ERROR');
        const now=Date.now();if(record.state!=='retiring'&&(now<record.createdAt||now<record.expiresAt))continue;
        if(record.state==='claimed'&&(record.claimEpoch===this.recovery.processEpoch()||!record.claimOwnerId||!this.recovery.isOwnerFullyRetired(record.claimOwnerId)))continue;
        if(MizarDownloadCheckpoints.keys.has(namespaceHash+entry.key))continue;
        const handle=await this.adopt(work,namespaceHash,entry.key,null);await this.release(work,handle);this.closeLease(work,handle);
        MizarDownloadCheckpoints.keys.delete(work.lockedKey);work.lockedKey='';work.handle=undefined;
      }
    }
  }
  async verifyRestore(work:CheckpointWork,handle:CheckpointHandle,bindingId:string,request:CheckpointRequest,refresh:boolean):Promise<void>{this.check(work);binding(bindingId);const record=handle.record,now=Date.now();if(record.bindingHash!==hash(bindingId)||record.urlHash!==hash(request.url)||record.headersHash!==headerHash(request.headers)||record.maximumBytes!==request.maxBytes||now<record.createdAt||now>=record.expiresAt||!refresh&&credentials(request.headers)||record.hadCredentials&&(!refresh||!currentCredentials(request.headers)))fail('INVALID_ARGUMENT');if(record.state==='claimed'){if(record.claimEpoch===this.recovery.processEpoch()||!record.claimOwnerId||!this.recovery.isOwnerFullyRetired(record.claimOwnerId))fail('RESOURCE_EXHAUSTED');await this.restoreClaim(work,handle);}if(handle.record.state!=='ready')fail('INVALID_ARGUMENT');}
  async claim(work:CheckpointWork,handle:CheckpointHandle,owner:string,resource:string):Promise<void>{this.check(work);if(![owner,resource].every((id:string):boolean=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)))fail('MEDIA_ERROR');handle.record.state='claimed';handle.record.claimEpoch=this.recovery.processEpoch();handle.record.claimOwnerId=owner;handle.record.claimResourceId=resource;handle.record.revision++;await this.put(handle);}
  async restoreClaim(work:CheckpointWork,handle:CheckpointHandle):Promise<void>{handle.record.state='ready';handle.record.claimEpoch=null;handle.record.claimOwnerId=null;handle.record.claimResourceId=null;handle.record.revision++;await this.put(handle);}
  async release(work:CheckpointWork,handle:CheckpointHandle):Promise<void>{
    if(handle.record.state!=='retiring'){
      if(handle.record.revision>=Number.MAX_SAFE_INTEGER)fail('STORAGE_ERROR');
      const transition:VaultWire={namespaceHash:handle.record.namespaceHash,key:handle.record.checkpointId,expectedRevision:handle.record.revision};
      if(await this.value('markRetiring',transition)!==null)fail('STORAGE_ERROR');handle.record.state='retiring';handle.record.revision++;
    }
    if(!handle.retiredOwner&&(!handle.owner||!handle.owner.release(handle.record.checkpointId,handle.payloadRetired?undefined:handle.part))){work.unknown=true;fail('MEDIA_ERROR');}
    const args:VaultWire=handle.hashed?{namespaceHash:handle.record.namespaceHash,key:handle.record.checkpointId}:{namespace:handle.namespace,key:handle.record.checkpointId},receipt=await this.value('remove',args) as VaultRemove;exact(receipt,['removed'],1);if(receipt.removed!==true){work.unknown=true;fail('STORAGE_ERROR');}this.closeLease(work,handle);
  }
  closeLease(work:CheckpointWork,handle:CheckpointHandle):void{if(handle.leaseClosed)return;if(!handle.owner||!handle.owner.closeCheckpointLease()){work.unknown=true;fail('MEDIA_ERROR');}handle.leaseClosed=true;}
  async abortFresh(work:CheckpointWork):Promise<void>{if(work.unknown||!work.freshOwner)return;const owner=work.freshOwner,id=work.freshResource,part=`${owner.directory}/mizar-transfer-${id}.part`;let payload:string|undefined;const info=this.stat(part);if(info){if(work.createdOutput!==part||work.outputInode===undefined)fail('MEDIA_ERROR');this.regular(part,work.outputInode);if(!owner.commit(id,part))fail('MEDIA_ERROR');payload=part;}if(!owner.release(id,payload))fail('MEDIA_ERROR');if(work.handle){const args:VaultWire={namespace:work.args.namespace,key:id};await this.value('remove',args);}if(!owner.closeCheckpointLease())fail('MEDIA_ERROR');if(work.handle)work.handle.leaseClosed=true;work.freshOwner=undefined;}
finish(work:CheckpointWork):boolean{if(work.unknown)return false;try{if(work.handle&&!work.handle.leaseClosed)this.closeLease(work,work.handle);else if(work.freshOwner&&!work.handle){if(!work.freshOwner.closeCheckpointLease())fail('MEDIA_ERROR');}}catch(_){work.unknown=true;return false;}if(work.lockedKey)MizarDownloadCheckpoints.keys.delete(work.lockedKey);MizarDownloadCheckpoints.physical.delete(work);this.owned.delete(work);work.retainer=undefined;work.acknowledge();return true;}
  dispose():void{this.disposed=true;for(const work of this.owned)work.cancelled=true;/* The original private Vault remains alive for actual/late cleanup. */}
}
