import { common } from '@kit.AbilityKit';
import { huks } from '@kit.UniversalKeystoreKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { validateMizarStorageNamespace } from './MizarMmkvStore';
import { MizarCheckpointRecord,validateMizarCheckpointRecord } from './MizarMediaRecovery';

interface SecureArgs { namespace?: string; namespaceHash?: string; key?: string; valueJson?: string;expectedRevision?:number; expectedValueJson?:string|null }
interface SecureEntry { key: string; valueJson: string }
interface SecurePayload { format: string; namespace: string; entries: SecureEntry[] }
interface SecureReadReceipt { valueJson: string|null }
interface SecureRemoveReceipt { removed: boolean }
interface SecureClearReceipt { removedCount: number; scope: string }
interface CheckpointEntry { key: string; valueJson: string }
interface CheckpointListReceipt { purpose: string; namespaceHash: string; entries: CheckpointEntry[] }
interface CheckpointReadReceipt { purpose: string; namespaceHash: string; valueJson: string|null }
export class MizarSecureStorageError extends Error { code: string; constructor(code: string='STORAGE_ERROR') { super('Protected storage operation did not complete; no plaintext fallback.'); this.code=code; } }
class SecureTask {
  terminal: boolean=false;
  cancelRequested:boolean=false;physicalStarted:boolean=false;private waitPhysical:boolean;
  resolve: (value:Object|null)=>void; reject:(error:MizarSecureStorageError)=>void;
  constructor(resolve:(value:Object|null)=>void,reject:(error:MizarSecureStorageError)=>void,waitPhysical:boolean=false){this.resolve=resolve;this.reject=reject;this.waitPhysical=waitPhysical;}
  cancel():void{if(this.waitPhysical){this.cancelRequested=true;return;}if(!this.terminal){this.terminal=true;this.reject(new MizarSecureStorageError('CANCELLED'));}}
}
class CheckpointUnknownSession { owner:MizarSecureStorage;task:SecureTask;handle:number;alias:string;constructor(owner:MizarSecureStorage,task:SecureTask,handle:number,alias:string){this.owner=owner;this.task=task;this.handle=handle;this.alias=alias;} }
function strictBytes(value:string):Uint8Array {
  if(typeof value!=='string')throw new MizarSecureStorageError('INVALID_ARGUMENT');
  for(let i=0;i<value.length;i++){const c=value.charCodeAt(i);if(c>=0xD800&&c<=0xDBFF){const next=value.charCodeAt(++i);if(!(next>=0xDC00&&next<=0xDFFF))throw new MizarSecureStorageError('INVALID_ARGUMENT');}else if(c>=0xDC00&&c<=0xDFFF)throw new MizarSecureStorageError('INVALID_ARGUMENT');}
  return new util.TextEncoder().encodeInto(value);
}
function logicalKey(value:string|undefined):string { if(typeof value!=='string'||!value.trim()||value.length>256||strictBytes(value).byteLength>256)throw new MizarSecureStorageError('INVALID_ARGUMENT');return value; }
function jsonTree(value:Object|null,depth:number,nodes:number[]):void {
  if(depth>16||++nodes[0]>1024)throw new MizarSecureStorageError('INVALID_ARGUMENT');
  if(value===null||typeof value==='boolean')return;
  if(typeof value==='string'){strictBytes(value as string);return;}
  if(typeof value==='number'){if(!Number.isFinite(value as number))throw new MizarSecureStorageError('INVALID_ARGUMENT');return;}
  if(Array.isArray(value)){const items=value as (Object|null)[];for(const item of items)jsonTree(item,depth+1,nodes);return;}
  if(typeof value==='object'){for(const key of Object.keys(value!)){strictBytes(key);jsonTree((value as Record<string,Object|null>)[key],depth+1,nodes);}return;}
  throw new MizarSecureStorageError('INVALID_ARGUMENT');
}
function jsonValue(value:string|undefined,maximum:number=4096):string {
  if(typeof value!=='string'||value.length>maximum||strictBytes(value).byteLength>maximum)throw new MizarSecureStorageError('INVALID_ARGUMENT');
  try{jsonTree(JSON.parse(value) as Object|null,0,[0]);}catch(_){throw new MizarSecureStorageError('INVALID_ARGUMENT');}return value;
}
function exact(input:Object,keys:string[]):void { if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==keys.length||Object.keys(input).some((key:string):boolean=>!keys.includes(key)))throw new MizarSecureStorageError('INVALID_ARGUMENT'); }
function quota(entries:Map<string,string>,checkpoint:boolean=false,maintenance:boolean=false):void {
  if(entries.size>(maintenance?8:checkpoint?16:64))throw new MizarSecureStorageError('RESOURCE_EXHAUSTED');let total=0;
  for(const key of entries.keys()){logicalKey(key);total+=strictBytes(jsonValue(entries.get(key),maintenance?65536:checkpoint?16384:4096)).byteLength;}
  if(total>(maintenance?524288:262144))throw new MizarSecureStorageError('RESOURCE_EXHAUSTED');
}
function digest(value:string):string { const md=cryptoFramework.createMd('SHA256');md.updateSync({data:strictBytes(value)});return Array.from(md.digestSync().data).map((b:number):string=>b.toString(16).padStart(2,'0')).join(''); }
function payload(namespace:string,entries:Map<string,string>,checkpoint:boolean=false,maintenance:boolean=false):Uint8Array {
  quota(entries,checkpoint,maintenance);const items:SecureEntry[]=[];for(const key of entries.keys())items.push({key:key,valueJson:entries.get(key)!});
  const result:SecurePayload={format:maintenance?'MIZAR-HUKS-ENCRYPTED-MAINTENANCE-1':checkpoint?'MIZAR-HUKS-DOWNLOAD-CHECKPOINT-1':'MIZAR-HUKS-1',namespace:namespace,entries:items};const bytes=strictBytes(JSON.stringify(result));if(bytes.byteLength>1048544)throw new MizarSecureStorageError('RESOURCE_EXHAUSTED');return bytes;
}
function decode(namespace:string,bytes:Uint8Array,checkpoint:boolean=false,maintenance:boolean=false):Map<string,string> {
  try {
    if(bytes.byteLength>1048544)throw new Error();const text=new util.TextDecoder('utf-8').decodeToString(bytes);const roundTrip=strictBytes(text);if(roundTrip.length!==bytes.length||roundTrip.some((b:number,i:number):boolean=>b!==bytes[i]))throw new Error();
    const parsed=JSON.parse(text) as SecurePayload;exact(parsed,['format','namespace','entries']);if(parsed.format!==(maintenance?'MIZAR-HUKS-ENCRYPTED-MAINTENANCE-1':checkpoint?'MIZAR-HUKS-DOWNLOAD-CHECKPOINT-1':'MIZAR-HUKS-1')||parsed.namespace!==namespace||!Array.isArray(parsed.entries)||parsed.entries.length>(maintenance?8:checkpoint?16:64))throw new Error();
    const result=new Map<string,string>();for(const entry of parsed.entries){exact(entry,['key','valueJson']);const key=logicalKey(entry.key),value=jsonValue(entry.valueJson,maintenance?65536:checkpoint?16384:4096);if(result.has(key))throw new Error();result.set(key,value);}quota(result,checkpoint,maintenance);return result;
  }catch(_){throw new MizarSecureStorageError('STORAGE_ERROR');}
}
/** Whole namespace AEAD. Persistent aliases are managed by generateKeyItem;
 * deprecated KEY_STORAGE_FLAG is not a key-generation parameter on API20.
 * No MMKV migration/export, global key deletion or plaintext recovery. */
export class MizarSecureStorage {
  static operations:string[]=['setSecureStorage','getSecureStorage','removeSecureStorage','clearSecureStorage'];
  private static queue:Promise<void>=Promise.resolve();
  private static checkpointUnknown:Set<CheckpointUnknownSession>=new Set<CheckpointUnknownSession>();
  private static maintenanceUnknown:Set<CheckpointUnknownSession>=new Set<CheckpointUnknownSession>();
  private root:string;private checkpoint:boolean;private maintenance:boolean;private disposed:boolean=false;private pending:Set<SecureTask>=new Set();
  private unknownFiles:Set<fileIo.File>=new Set();private unknownObserver:(()=>void)|undefined=undefined;
  private unknownHandle:number|undefined=undefined;private unknownAlias:string='';
  constructor(context:common.UIAbilityContext,checkpoint:boolean=false,maintenance:boolean=false){this.checkpoint=checkpoint;this.maintenance=maintenance;const base=context?.filesDir;this.root=typeof base==='string'&&base.startsWith('/')&&!base.includes('\u0000')&&!base.split('/').some((part:string):boolean=>part==='.'||part==='..')?base+(maintenance?'/mizar-encrypted-maintenance-vault-v1':checkpoint?'/mizar-download-checkpoints-v1':'/mizar-secure-v1'):'';}
  static downloadCheckpoints(context:common.UIAbilityContext):MizarSecureStorage{return new MizarSecureStorage(context,true);}
  static encryptedMaintenance(context:common.UIAbilityContext):MizarSecureStorage{return new MizarSecureStorage(context,true,true);}
  private privateUnknown():Set<CheckpointUnknownSession>{return this.maintenance?MizarSecureStorage.maintenanceUnknown:MizarSecureStorage.checkpointUnknown;}
  maintenanceAvailable():boolean{return this.maintenance&&this.available();}
  maintenanceHasKey(namespace:string):Promise<boolean>{
    try{if(!this.maintenance||typeof huks.isKeyItemExist!=='function')throw new MizarSecureStorageError('UNSUPPORTED');validateMizarStorageNamespace(namespace);this.check();}catch(error){return Promise.reject(error as Error);}
    return new Promise<boolean>((resolve:(value:boolean)=>void,reject:(error:MizarSecureStorageError)=>void):void=>{const work=async():Promise<void>=>{try{this.check();const alias=digest('MIZAR-ENCRYPTED-MAINTENANCE-HUKS-1\n'+digest(namespace)),exists=await this.keyExists(alias);this.check();resolve(exists);}catch(error){reject(error instanceof MizarSecureStorageError?error:new MizarSecureStorageError());}};MizarSecureStorage.queue=MizarSecureStorage.queue.then(work,work);});
  }
  maintenanceObserveUnknown(observer:()=>void):void{if(!this.maintenance)throw new MizarSecureStorageError('UNSUPPORTED');this.unknownObserver=observer;}
  private available():boolean{return !this.disposed&&(!this.checkpoint||this.privateUnknown().size===0)&&!!this.root&&typeof huks.generateKeyItem==='function'&&typeof huks.isKeyItemExist==='function'&&typeof huks.initSession==='function'&&typeof huks.updateSession==='function'&&typeof huks.finishSession==='function'&&typeof huks.abortSession==='function'&&typeof cryptoFramework.createRandom==='function';}
  availableOperations():string[]{return !this.checkpoint&&this.available()?MizarSecureStorage.operations.slice():[];}
  checkpointAvailable():boolean{return this.checkpoint&&!this.maintenance&&this.available();}
  dispose():void{this.disposed=true;for(const task of this.pending)task.cancel();}
  private check():void{if(this.disposed)throw new MizarSecureStorageError('CANCELLED');if(this.checkpoint&&this.privateUnknown().size)throw new MizarSecureStorageError('STORAGE_ERROR');}
  private async keyExists(alias:string):Promise<boolean>{
    let exists:boolean;
    try{exists=await huks.isKeyItemExist(alias,{properties:[]});}
    catch(error){
      // isKeyItemExist rejects for a missing alias; only hasKeyItem returns
      // false directly. Never interpret IPC, permission or engine errors as
      // absence, and never apply this exception handling to other HUKS calls.
      if((error as BusinessError)?.code===12000011)return false;
      throw error as Error;
    }
    if(typeof exists!=='boolean')throw new MizarSecureStorageError();
    return exists;
  }
  invoke(action:string,json:string):Promise<Object|null>{
    if(this.checkpoint)return Promise.reject(new MizarSecureStorageError('UNSUPPORTED'));
    return this.perform(action,json,false);
  }
  /** Reserved native purpose; no public capability/clear/JS action registration. */
  checkpointPerform(action:string,json:string):Promise<Object|null>{
    if(!this.checkpoint||this.maintenance)return Promise.reject(new MizarSecureStorageError('UNSUPPORTED'));
    return this.perform(action,json,true);
  }
  checkpointPerformHash(action:string,json:string):Promise<Object|null>{
    if(!this.checkpoint||this.maintenance||!['list','get','remove','markRetiring'].includes(action))return Promise.reject(new MizarSecureStorageError('UNSUPPORTED'));
    return this.perform(action,json,true,true);
  }
  /** Native-only single-slot CAS in the isolated maintenance AEAD table. */
  maintenancePerform(action:string,json:string):Promise<Object|null>{if(!this.maintenance||!['get','replace'].includes(action))return Promise.reject(new MizarSecureStorageError('UNSUPPORTED'));return this.perform(action,json,true);}
  private perform(action:string,json:string,checkpoint:boolean,hashed:boolean=false):Promise<Object|null>{
    let args:SecureArgs;
    try {
      const list=checkpoint&&!this.maintenance&&action==='list',set=this.maintenance?action==='replace':checkpoint?action==='put':action==='setSecureStorage',mark=checkpoint&&!this.maintenance&&hashed&&action==='markRetiring';
      if(typeof json!=='string'||json.length>(this.maintenance?196608:checkpoint?65536:32768)||!(this.maintenance?['get','replace']:checkpoint?(hashed?['list','get','remove','markRetiring']:['list','get','put','remove']):MizarSecureStorage.operations).includes(action))throw new MizarSecureStorageError('INVALID_ARGUMENT');args=JSON.parse(json) as SecureArgs;
      const namespaceField=hashed?'namespaceHash':'namespace';exact(args,list||action==='clearSecureStorage'?[namespaceField]:this.maintenance&&set?[namespaceField,'key','valueJson','expectedValueJson']:mark?[namespaceField,'key','expectedRevision']:set?[namespaceField,'key','valueJson']:[namespaceField,'key']);
      if(hashed){if(typeof args.namespaceHash!=='string'||!/^[0-9a-f]{64}$/.test(args.namespaceHash))throw new MizarSecureStorageError('INVALID_ARGUMENT');}else validateMizarStorageNamespace(args.namespace!);
      if(!list&&action!=='clearSecureStorage')logicalKey(args.key);if(set)jsonValue(args.valueJson,this.maintenance?65536:checkpoint?16384:4096);if(this.maintenance&&set&&args.expectedValueJson!==null)jsonValue(args.expectedValueJson!,65536);this.check();
      if(mark&&(typeof args.expectedRevision!=='number'||!Number.isSafeInteger(args.expectedRevision)||args.expectedRevision<0||args.expectedRevision>=Number.MAX_SAFE_INTEGER))throw new MizarSecureStorageError('INVALID_ARGUMENT');
      if(!this.available())throw new MizarSecureStorageError('UNSUPPORTED');if(this.pending.size>=32)throw new MizarSecureStorageError('RESOURCE_EXHAUSTED');
    }catch(error){return Promise.reject(error instanceof MizarSecureStorageError?error:new MizarSecureStorageError('INVALID_ARGUMENT'));}
    return new Promise<Object|null>((resolve:(value:Object|null)=>void,reject:(error:MizarSecureStorageError)=>void):void=>{
      const task=new SecureTask(resolve,reject,checkpoint);this.pending.add(task);
      const work=async():Promise<void>=>{let unknown=false;try{this.check();task.physicalStarted=true;const value=await this.run(action,args,hashed);if(!task.terminal){task.terminal=true;if(task.cancelRequested)task.reject(new MizarSecureStorageError('CANCELLED'));else task.resolve(value);}}catch(error){
        if(checkpoint&&task.physicalStarted&&(this.unknownHandle!==undefined||this.maintenance&&this.unknownFiles.size>0)){unknown=true;this.privateUnknown().add(new CheckpointUnknownSession(this,task,this.unknownHandle??-1,this.unknownAlias));if(this.maintenance)try{this.unknownObserver?.();}catch(_){};}
        else if(!task.terminal){task.terminal=true;task.reject(error instanceof MizarSecureStorageError?error:new MizarSecureStorageError((error as BusinessError).code===801?'UNSUPPORTED':'STORAGE_ERROR'));}
      }finally{if(!unknown)this.pending.delete(task);}};
      // Physical OS work, including failed-session abort, owns the serial slot.
      MizarSecureStorage.queue=MizarSecureStorage.queue.then(work,work);
    });
  }
  private stat(path:string):fileIo.Stat|undefined{try{return fileIo.lstatSync(path);}catch(error){if((error as BusinessError).code===13900002)return undefined;throw new MizarSecureStorageError();}}
  private closeOwned(file:fileIo.File):void{try{fileIo.closeSync(file);}catch(error){if(this.maintenance)this.unknownFiles.add(file);throw error as Error;}}
  private directory(path:string):void{
    if(!this.stat(path))fileIo.mkdirSync(path);const info=this.stat(path);if(!info||!info.isDirectory()||info.isSymbolicLink()||(info.mode&0o002)!==0)throw new MizarSecureStorageError();
    const opened=fileIo.openSync(path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.DIR|fileIo.OpenMode.NOFOLLOW);try{if(fileIo.statSync(opened.fd).ino!==info.ino)throw new MizarSecureStorageError();}finally{this.closeOwned(opened);}
  }
  // API20 fileIo has neither chmodSync nor a Stat.nlink field. Privacy comes
  // from the OS app-private filesDir (no external paths), not invented modes.
  // Reject world-writable entries and bind the whole namespace with AEAD.
  private regular(path:string):fileIo.Stat{const info=this.stat(path);if(!info||!info.isFile()||info.isSymbolicLink()||(info.mode&0o002)!==0||!Number.isSafeInteger(info.size)||info.size<0||info.size>1048576)throw new MizarSecureStorageError();return info;}
  private read(path:string):Uint8Array{
    const before=this.regular(path);if(before.size<33)throw new MizarSecureStorageError();const opened=fileIo.openSync(path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.NOFOLLOW);
    try{const actual=fileIo.statSync(opened.fd);if(!actual.isFile()||actual.ino!==before.ino||actual.size!==before.size)throw new MizarSecureStorageError();const bytes=new Uint8Array(before.size);let offset=0;while(offset<bytes.length){const chunk=new ArrayBuffer(bytes.length-offset),count=fileIo.readSync(opened.fd,chunk);if(count<=0||count>chunk.byteLength)throw new MizarSecureStorageError();bytes.set(new Uint8Array(chunk,0,count),offset);offset+=count;}const extra=new ArrayBuffer(1);if(fileIo.readSync(opened.fd,extra)!==0)throw new MizarSecureStorageError();return bytes;}finally{this.closeOwned(opened);}
  }
  private syncDirectory(path:string):void{this.directory(path);const opened=fileIo.openSync(path,fileIo.OpenMode.READ_ONLY|fileIo.OpenMode.DIR|fileIo.OpenMode.NOFOLLOW);try{fileIo.fsyncSync(opened.fd);}finally{this.closeOwned(opened);}}
  private atomic(directory:string,target:string,bytes:Uint8Array):void{
    if(bytes.length>1048576)throw new MizarSecureStorageError();const stage=fileIo.mkdtempSync(directory+'/.stage-XXXXXX'),partial=stage+'/record.part';let committed=false;
    try{const opened=fileIo.openSync(partial,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY|fileIo.OpenMode.NOFOLLOW);
      try{let offset=0;while(offset<bytes.length){const chunk=bytes.slice(offset,Math.min(offset+32768,bytes.length));const count=fileIo.writeSync(opened.fd,chunk.buffer as ArrayBuffer);if(count<=0||count>chunk.length)throw new MizarSecureStorageError();offset+=count;}fileIo.fsyncSync(opened.fd);}finally{this.closeOwned(opened);}
      this.directory(directory);if(this.stat(target))this.regular(target);fileIo.renameSync(partial,target);committed=true;this.syncDirectory(directory);
    }finally{
      // Only this operation's exact new stage is ever removed. Crash stages
      // are fail-closed on the next call, never swept or interpreted as new.
      if(this.maintenance&&this.unknownFiles.size)throw new MizarSecureStorageError();
      if(!committed&&this.stat(partial)){this.regular(partial);fileIo.unlinkSync(partial);}if(this.stat(stage)){const info=this.stat(stage)!;if(!info.isDirectory()||info.isSymbolicLink()||fileIo.listFileSync(stage).length)throw new MizarSecureStorageError();fileIo.rmdirSync(stage);}
    }
  }
  private parameters(encrypt:boolean,nonce?:Uint8Array,aad?:Uint8Array,tag?:Uint8Array):huks.HuksParam[]{
    const t=huks.HuksTag;const items:huks.HuksParam[]=[{tag:t.HUKS_TAG_ALGORITHM,value:huks.HuksKeyAlg.HUKS_ALG_AES},{tag:t.HUKS_TAG_KEY_SIZE,value:256},{tag:t.HUKS_TAG_PURPOSE,value:encrypt?huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_ENCRYPT:huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_DECRYPT},{tag:t.HUKS_TAG_BLOCK_MODE,value:huks.HuksCipherMode.HUKS_MODE_GCM},{tag:t.HUKS_TAG_PADDING,value:huks.HuksKeyPadding.HUKS_PADDING_NONE}];
    if(nonce)items.push({tag:t.HUKS_TAG_NONCE,value:nonce});if(aad)items.push({tag:t.HUKS_TAG_ASSOCIATED_DATA,value:aad});if(tag)items.push({tag:t.HUKS_TAG_AE_TAG,value:tag});return items;
  }
  private async crypt(alias:string,encrypt:boolean,input:Uint8Array,nonce:Uint8Array,aad:Uint8Array):Promise<Uint8Array>{
    const cipher=encrypt?input:input.slice(0,-16),tag=encrypt?undefined:input.slice(-16);const properties=this.parameters(encrypt,nonce,aad,tag);let handle:number|undefined=undefined;const parts:Uint8Array[]=[];let total=0,finished=false;
    try{
      const session=await huks.initSession(alias,{properties:properties});handle=session.handle;if(!Number.isSafeInteger(handle))throw new MizarSecureStorageError();
      let sent=0;while(cipher.length-sent>32768){const result=await huks.updateSession(handle,{properties:properties,inData:cipher.slice(sent,sent+32768)});sent+=32768;if(result.outData){if(!(result.outData instanceof Uint8Array))throw new MizarSecureStorageError();total+=result.outData.length;if(total>1048576)throw new MizarSecureStorageError();parts.push(result.outData);}}
      const final=await huks.finishSession(handle,{properties:properties,inData:cipher.slice(sent)});finished=true;if(final.outData){if(!(final.outData instanceof Uint8Array))throw new MizarSecureStorageError();total+=final.outData.length;if(total>1048576)throw new MizarSecureStorageError();parts.push(final.outData);}const bytes=new Uint8Array(total);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;part.fill(0);}return bytes;
    }finally{if(handle!==undefined&&!finished)try{await huks.abortSession(handle,{properties:properties});}catch(_){if(this.checkpoint){this.unknownHandle=handle;this.unknownAlias=alias;}/* Public legacy stays unchanged. Private uncertain retirement retains its original physical promise/slot and exact handle; no second abort. */}for(const part of parts)part.fill(0);if(!encrypt){cipher.fill(0);tag?.fill(0);}}
  }
  private async run(action:string,args:SecureArgs,hashed:boolean=false):Promise<Object|null>{
    this.directory(this.root);const hash=hashed?args.namespaceHash!:digest(args.namespace!),directory=this.root+'/'+hash;this.directory(directory);const target=directory+'/namespace.store',lockPath=directory+'/.lock';
    const lock=fileIo.openSync(lockPath,fileIo.OpenMode.CREATE|fileIo.OpenMode.READ_WRITE|fileIo.OpenMode.NOFOLLOW);let locked=false;
    try{
      const lockInfo=fileIo.statSync(lock.fd);if(!lockInfo.isFile()||(lockInfo.mode&0o002)!==0||lockInfo.size!==0)throw new MizarSecureStorageError();lock.tryLock(true);locked=true;
      this.directory(directory);for(const name of fileIo.listFileSync(directory))if(name!=='.lock'&&name!=='namespace.store')throw new MizarSecureStorageError();
      const namespaceHash=hash,boundNamespace=this.checkpoint?namespaceHash:args.namespace!,alias=digest((this.maintenance?'MIZAR-ENCRYPTED-MAINTENANCE-HUKS-1\n':this.checkpoint?'MIZAR-DOWNLOAD-CHECKPOINT-HUKS-1\n':'MIZAR-SECURE-HUKS-1\n')+boundNamespace),exists=this.stat(target)!==undefined,keyExists=await this.keyExists(alias);this.check();if(exists!==keyExists)throw new MizarSecureStorageError();
      let entries=new Map<string,string>();const aad=strictBytes((this.maintenance?'MIZAR-ENCRYPTED-MAINTENANCE-AEAD-1\n':this.checkpoint?'MIZAR-DOWNLOAD-CHECKPOINT-AEAD-1\n':'MIZAR-SECURE-AEAD-1\n')+boundNamespace);
      if(exists){const packet=this.read(target);let clear:Uint8Array|undefined=undefined;try{if(packet[0]!==1)throw new MizarSecureStorageError();clear=await this.crypt(alias,false,packet.slice(13),packet.slice(1,13),aad);this.check();entries=decode(boundNamespace,clear,this.checkpoint,this.maintenance);}finally{packet.fill(0);clear?.fill(0);}}
      if(this.checkpoint&&action==='list'){const list:CheckpointListReceipt={purpose:'download-checkpoint-v1',namespaceHash:namespaceHash,entries:[]};for(const key of entries.keys())list.entries.push({key:key,valueJson:entries.get(key)!});return list;}
      const get=this.checkpoint?action==='get':action==='getSecureStorage',set=this.maintenance?action==='replace':this.checkpoint?action==='put':action==='setSecureStorage',remove=this.checkpoint?action==='remove':action==='removeSecureStorage';
      if(get){if(this.checkpoint){const read:CheckpointReadReceipt={purpose:this.maintenance?'encrypted-maintenance-v1':'download-checkpoint-v1',namespaceHash:namespaceHash,valueJson:entries.get(args.key!)??null};return read;}const readReceipt:SecureReadReceipt={valueJson:entries.get(args.key!)??null};return readReceipt;}if(remove&&!entries.has(args.key!)){const removeReceipt:SecureRemoveReceipt={removed:false};return removeReceipt;}
      if(this.maintenance&&(entries.get(args.key!)??null)!==args.expectedValueJson)throw new MizarSecureStorageError('STORAGE_ERROR');
      const mark=this.checkpoint&&hashed&&action==='markRetiring';
      const oldCount=entries.size;let removed=false;
      if(mark){const saved=entries.get(args.key!);if(typeof saved!=='string')throw new MizarSecureStorageError('STORAGE_ERROR');const record=JSON.parse(saved) as MizarCheckpointRecord;validateMizarCheckpointRecord(record,namespaceHash,args.key!);if(record.revision!==args.expectedRevision)throw new MizarSecureStorageError('STORAGE_ERROR');if(record.state==='retiring')return null;if(!['preparing','ready','claimed'].includes(record.state)||record.revision>=Number.MAX_SAFE_INTEGER)throw new MizarSecureStorageError('STORAGE_ERROR');record.state='retiring';record.revision++;const json=JSON.stringify(record);jsonValue(json,16384);entries.set(args.key!,json);}
      else if(set)entries.set(args.key!,args.valueJson!);else if(remove)removed=entries.delete(args.key!);else entries.clear();quota(entries,this.checkpoint,this.maintenance);
      if(!exists&&!set){const emptyReceipt:SecureClearReceipt={removedCount:0,scope:'namespace'};return emptyReceipt;}
      const clear=payload(boundNamespace,entries,this.checkpoint,this.maintenance);let encrypted:Uint8Array|undefined=undefined,packet:Uint8Array|undefined=undefined;
      try{
        this.check();if(!keyExists){const properties=this.parameters(true).slice(0,3);properties[2]={tag:huks.HuksTag.HUKS_TAG_PURPOSE,value:huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_ENCRYPT|huks.HuksKeyPurpose.HUKS_KEY_PURPOSE_DECRYPT};await huks.generateKeyItem(alias,{properties:properties});if(!await this.keyExists(alias))throw new MizarSecureStorageError();}
        const nonce=cryptoFramework.createRandom().generateRandomSync(12).data;if(!(nonce instanceof Uint8Array)||nonce.length!==12)throw new MizarSecureStorageError();encrypted=await this.crypt(alias,true,clear,nonce,aad);if(encrypted.length!==clear.length+16)throw new MizarSecureStorageError();packet=new Uint8Array(13+encrypted.length);packet[0]=1;packet.set(nonce,1);packet.set(encrypted,13);
        // Finish the initial paired commit once a persistent key was created,
        // even if JS retires; later owned callbacks remain cancelled. Old stores
        // can cancel before rename without leaving an asymmetric key/store.
        if(keyExists)this.check();this.atomic(directory,target,packet);
      }finally{clear.fill(0);encrypted?.fill(0);packet?.fill(0);}
      if(set||mark)return null;
      if(remove){const removeReceipt:SecureRemoveReceipt={removed:removed};return removeReceipt;}
      const clearReceipt:SecureClearReceipt={removedCount:oldCount,scope:'namespace'};return clearReceipt;
    }finally{try{if(locked)lock.unlock();}finally{this.closeOwned(lock);}}
  }
}
