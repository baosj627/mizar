import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';

const LIMIT_BYTES: number = 268435456;
const LIMIT_COUNT: number = 128;
const MARKER: string = '.owner-v1';
interface MediaEntry { bytes: number; state: string; streaming?: boolean }
export interface MizarCheckpointRecord { format:string; checkpointId:string; namespaceHash:string; productHash:string; ownerId:string; resourceId:string; bindingHash:string; urlHash:string; headersHash:string; hadCredentials:boolean; maximumBytes:number; receivedBytes:number; totalBytes:number; strongETag:string; prefixHash:string; fileInode:string; fileDevice:string|null; createdAt:number; expiresAt:number; chargedBytes:number; tokenHash:string; state:string; claimEpoch:string|null; claimOwnerId:string|null; claimResourceId:string|null; revision:number }
export type MizarCheckpointAuthentication = (namespaceHash:string,checkpointId:string)=>Promise<MizarCheckpointRecord>;
const CHECKPOINT_FIELDS:string[]=['format','checkpointId','namespaceHash','productHash','ownerId','resourceId','bindingHash','urlHash','headersHash','hadCredentials','maximumBytes','receivedBytes','totalBytes','strongETag','prefixHash','fileInode','fileDevice','createdAt','expiresAt','chargedBytes','tokenHash','state','claimEpoch','claimOwnerId','claimResourceId','revision'];
function hash(value:string):boolean{return typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);}
function bounded(value:number,low:number,high:number):boolean{return typeof value==='number'&&Number.isSafeInteger(value)&&value>=low&&value<=high;}
function checkpointRecord(value:MizarCheckpointRecord,namespaceHash:string,checkpointId:string):void{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==26||Object.keys(value).some((key:string):boolean=>!CHECKPOINT_FIELDS.includes(key))||value.format!=='MIZAR-DOWNLOAD-CHECKPOINT-2'||value.namespaceHash!==namespaceHash||value.checkpointId!==checkpointId||value.resourceId!==checkpointId||!uuid(value.ownerId)||![value.namespaceHash,value.productHash,value.bindingHash,value.urlHash,value.headersHash,value.prefixHash,value.tokenHash].every((field:string):boolean=>hash(field))||typeof value.hadCredentials!=='boolean'||!bounded(value.maximumBytes,1,52428800)||!bounded(value.receivedBytes,1,value.maximumBytes-1)||!bounded(value.totalBytes,value.receivedBytes+1,value.maximumBytes)||value.chargedBytes!==value.maximumBytes+16384||!bounded(value.createdAt,1,Number.MAX_SAFE_INTEGER)||!bounded(value.expiresAt,value.createdAt+1000,Math.min(Number.MAX_SAFE_INTEGER,value.createdAt+3600000))||!bounded(value.revision,0,Number.MAX_SAFE_INTEGER)||typeof value.fileInode!=='string'||!/^[1-9][0-9]{0,19}$/.test(value.fileInode)||value.fileDevice!==null||typeof value.strongETag!=='string'||!/^"[^"\u0000-\u0020\u007f]*"$/.test(value.strongETag)||new util.TextEncoder().encodeInto(value.strongETag).byteLength>2048||!['preparing','ready','claimed','retiring'].includes(value.state))throw new Error('Invalid authenticated checkpoint record');
  const claims:(string|null)[]=[value.claimEpoch,value.claimOwnerId,value.claimResourceId],allNull=claims.every((field:string|null):boolean=>field===null),allUuid=claims.every((field:string|null):boolean=>typeof field==='string'&&uuid(field));if(value.state==='claimed'?!allUuid:value.state==='retiring'?!allNull&&!allUuid:!allNull)throw new Error('Invalid authenticated checkpoint claim');
}
/** Pure field policy, never an OS-vault authentication or file grant. */
export function validateMizarCheckpointRecord(value:MizarCheckpointRecord,namespaceHash:string,checkpointId:string):void{checkpointRecord(value,namespaceHash,checkpointId);}
export interface MediaUsage { bytes: number; count: number; blocked: boolean }
class MediaRecord {
  epoch: string; entries: Map<string, MediaEntry> = new Map(); creating: boolean = false;
  namespaceHash:string|undefined;
  constructor(epoch: string,namespaceHash?:string) { this.epoch = epoch; this.namespaceHash=namespaceHash; }
}
function uuid(value: string): boolean { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value); }
function fileID(name: string): string | undefined {
  const editor=/^mizar-editor-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.image$/.exec(name);if(editor&&uuid(editor[1]))return editor[1];
  const match = /^mizar-(?:camera|camera-photo|camera-video|image|pixels|media|document|transfer|upload|recording|frame|capture)-([0-9a-fA-F-]{36})\.[A-Za-z0-9]{1,10}(?:\.(?:part|partial))?$/.exec(name);
  return match && uuid(match[1].toLowerCase()) ? match[1].toLowerCase() : undefined;
}
function missing(error: Object): boolean { return (error as BusinessError).code === 13900002; }
/** Private metadata only: this registry never resolves public file IDs. */
export class MizarMediaOwner {
  identity: string = util.generateRandomUUID(false).toLowerCase(); directory: string;
  namespaceHash:string|undefined;
  private manager: MizarMediaRecovery; private retired: boolean = false;
  private pending: Map<string, string> = new Map();
  constructor(manager: MizarMediaRecovery,identity?:string,namespaceHash?:string) { this.manager = manager;if(identity)this.identity=identity;this.namespaceHash=namespaceHash; this.directory = `${manager.root}/${this.identity}`; }
  closeCheckpointLease():boolean{return this.manager.closeCheckpointLease(this);}
  reserve(id: string, bytes: number, streaming: boolean = false): boolean { return !this.retired && this.manager.reserve(this, id, bytes, streaming); }
  commit(id: string, path: string): boolean { return !this.retired && this.manager.commit(this, id, path); }
  release(id: string, path?: string): boolean { const done = this.manager.release(this, id, path); if (done) this.pending.delete(id); else if (path) { this.pending.set(id, path); this.manager.keepFailure(this); } this.manager.completeRetirement(this); return done; }
  cancel(id: string): void { this.manager.cancel(this, id); this.manager.completeRetirement(this); }
  retire(): void { if (!this.retired) { this.retired = true; this.manager.retire(this); } }
  retryFailed(): boolean { for (const id of Array.from(this.pending.keys())) this.release(id, this.pending.get(id)); return !this.pending.size; }
}
/** API9 filesystem/tryLock primitives; no timers, permission requests or cache-root sweep. */
export class MizarMediaRecovery {
  private static instances: Map<string, MizarMediaRecovery> = new Map();
  private static activeRoots: Set<string> = new Set();
  static shared(cacheDir: string): MizarMediaRecovery {
    let manager = MizarMediaRecovery.instances.get(cacheDir);
    if (!manager) { manager = new MizarMediaRecovery(cacheDir); MizarMediaRecovery.instances.set(cacheDir, manager); }
    return manager;
  }
  root: string; private legacy: string; private epoch: string = util.generateRandomUUID(false).toLowerCase();
  private records: Map<string, MediaRecord> = new Map(); private active: Set<string> = new Set();
  private receipts: Set<string> = new Set(); private lock: fileIo.File | undefined = undefined;
  private blocked: boolean = false;
  private recovering: boolean = false;
  private failedOwners: Map<string, MizarMediaOwner> = new Map(); private retiring: Set<string> = new Set();
  private checkpointHeld:Set<string>=new Set<string>();private checkpointInodes:Map<string,Map<string,string>>=new Map<string,Map<string,string>>();
  constructor(cacheDir: string) {
    this.root = `${cacheDir}/mizar-managed-media-v1`; this.legacy = cacheDir;
    try {
      if (!cacheDir.startsWith('/') || cacheDir.split('/').some((part: string): boolean => part === '.' || part === '..')) throw new Error('Unsafe root');
      this.directory(cacheDir);
      // A second same-process fd must not undo a POSIX process record lock
      // when closed. Refuse before opening the inode, not after tryLock.
      if (MizarMediaRecovery.activeRoots.has(this.root)) throw new Error('Root already held');
      if (!this.stat(this.root)) fileIo.mkdirSync(this.root);
      this.directory(this.root);
      const lock = fileIo.openSync(`${this.root}/.process-lock`, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.NOFOLLOW);
      try { if (!fileIo.statSync(lock.fd).isFile()) throw new Error('Unsafe lock'); lock.tryLock(true); }
      catch (error) { fileIo.closeSync(lock); throw error as Error; }
      this.lock = lock; MizarMediaRecovery.activeRoots.add(this.root);
      this.scan(); this.retry();
    } catch (_) { this.blocked = true; }
  }
  owner(): MizarMediaOwner { const owner = new MizarMediaOwner(this); this.active.add(owner.identity); return owner; }
  createCheckpointOwner(namespaceHash:string):MizarMediaOwner{if(!hash(namespaceHash)||this.blocked||!this.lock)throw new Error('Checkpoint registry unavailable');const used=this.usage(false);if(used.blocked||used.count>=LIMIT_COUNT||used.bytes>=LIMIT_BYTES)throw new Error('Checkpoint quota');const owner=new MizarMediaOwner(this,undefined,namespaceHash);this.active.add(owner.identity);this.checkpointHeld.add(owner.identity);return owner;}
  processEpoch():string{return this.epoch;}
  async adoptRetiringCheckpoint(namespaceHash:string,checkpointId:string,readProtected:MizarCheckpointAuthentication):Promise<MizarMediaOwner>{
    if(!hash(namespaceHash)||!uuid(checkpointId)||typeof readProtected!=='function'||this.blocked||!this.lock)throw new Error('Checkpoint authentication unavailable');const returned=await readProtected(namespaceHash,checkpointId),value=JSON.parse(JSON.stringify(returned)) as MizarCheckpointRecord;checkpointRecord(value,namespaceHash,checkpointId);if(value.state!=='retiring')throw new Error('Checkpoint is not retiring');const record=this.records.get(value.ownerId),entry=record?.entries.get(checkpointId);if(!record||record.namespaceHash!==namespaceHash||this.checkpointHeld.has(value.ownerId)||record.entries.size&&(record.entries.size!==1||!entry||entry.state!=='d'||entry.bytes!==value.chargedBytes))throw new Error('Checkpoint retirement owner mismatch');const directory=`${this.root}/${value.ownerId}`;this.directory(directory);for(const name of fileIo.listFileSync(directory))if(name!=='.owner-v2')throw new Error('Checkpoint retirement contains a payload');if(this.stat(`${directory}/mizar-transfer-${checkpointId}.part`))throw new Error('Checkpoint retirement source exists');const owner=new MizarMediaOwner(this,value.ownerId,namespaceHash);this.checkpointHeld.add(value.ownerId);this.active.add(value.ownerId);return owner;
  }
  checkpointNamespaceHashes():string[]{if(this.blocked||!this.lock)throw new Error('Checkpoint registry unavailable');const hashes=new Set<string>();for(const record of this.records.values())if(record.namespaceHash)hashes.add(record.namespaceHash);return Array.from(hashes).sort();}
  isOwnerFullyRetired(identity:string):boolean{try{return uuid(identity)&&!this.records.has(identity)&&!this.stat(`${this.root}/${identity}`)&&!this.stat(`${this.root}/.retired-${identity}`);}catch(_){return false;}}
  async adoptCheckpoint(namespaceHash:string,checkpointId:string,readProtected:MizarCheckpointAuthentication):Promise<MizarMediaOwner>{
    if(!hash(namespaceHash)||!uuid(checkpointId)||typeof readProtected!=='function'||this.blocked||!this.lock)throw new Error('Checkpoint authentication unavailable');
    // Authentication must be the engine's fixed native OS-vault closure. Until
    // it really completes, recovered v2 files stay isolated and fully charged.
    const returned=await readProtected(namespaceHash,checkpointId),value=JSON.parse(JSON.stringify(returned)) as MizarCheckpointRecord;checkpointRecord(value,namespaceHash,checkpointId);
    const record=this.records.get(value.ownerId);if(!record||record.namespaceHash!==namespaceHash||this.checkpointHeld.has(value.ownerId)||record.entries.size!==1||record.entries.get(checkpointId)?.bytes!==value.chargedBytes)throw new Error('Checkpoint owner mismatch');
    const directory=`${this.root}/${value.ownerId}`,part=`${directory}/mizar-transfer-${checkpointId}.part`;this.directory(directory);for(const name of fileIo.listFileSync(directory))if(name!=='.owner-v2'&&name!==`mizar-transfer-${checkpointId}.part`)throw new Error('Uncurated checkpoint payload');const info=this.regular(part);if(info.ino.toString()!==value.fileInode||info.size!==value.receivedBytes)throw new Error('Checkpoint inode mismatch');
    const owner=new MizarMediaOwner(this,value.ownerId,namespaceHash);let identities=this.checkpointInodes.get(value.ownerId);if(!identities){identities=new Map<string,string>();this.checkpointInodes.set(value.ownerId,identities);}identities.set(checkpointId,value.fileInode);this.checkpointHeld.add(value.ownerId);this.active.add(value.ownerId);return owner;
  }
  closeCheckpointLease(owner:MizarMediaOwner):boolean{
    if(!owner.namespaceHash||!this.checkpointHeld.has(owner.identity))return false;const record=this.records.get(owner.identity);if(!record){try{if(this.stat(owner.directory)||this.stat(`${this.root}/.retired-${owner.identity}`))return false;this.checkpointHeld.delete(owner.identity);this.active.delete(owner.identity);return true;}catch(_){return false;}}if(record.namespaceHash!==owner.namespaceHash)return false;
    if(!record.entries.size){try{this.directory(owner.directory);for(const name of fileIo.listFileSync(owner.directory))if(name!=='.owner-v2')return false;const receipt=`.retired-${owner.identity}`;if(!this.write(this.root,receipt,this.data(owner.identity)))return false;this.remove(`${owner.directory}/.owner-v2`);this.syncDirectory(owner.directory);fileIo.rmdirSync(owner.directory);this.syncDirectory(this.root);this.remove(`${this.root}/${receipt}`);this.syncDirectory(this.root);this.records.delete(owner.identity);}catch(_){return false;}}
    this.checkpointHeld.delete(owner.identity);this.active.delete(owner.identity);return true;
  }
  private stat(path: string): fileIo.Stat | undefined { try { return fileIo.lstatSync(path); } catch (error) { if (missing(error as Object)) return undefined; throw error as Error; } }
  private directory(path: string): void {
    const info = this.stat(path); if (!info || !info.isDirectory() || info.isSymbolicLink()) throw new Error('Unsafe directory');
    const opened = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.DIR | fileIo.OpenMode.NOFOLLOW);
    try { if (fileIo.statSync(opened.fd).ino !== info.ino) throw new Error('Directory changed'); } finally { fileIo.closeSync(opened); }
  }
  private regular(path: string): fileIo.Stat {
    const info = this.stat(path); if (!info || !info.isFile() || info.isSymbolicLink() || !Number.isSafeInteger(info.size) || info.size < 0) throw new Error('Unsafe media'); return info;
  }
  private syncDirectory(path: string): void {
    this.directory(path); const opened = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.DIR | fileIo.OpenMode.NOFOLLOW);
    try { fileIo.fsyncSync(opened.fd); } finally { fileIo.closeSync(opened); }
  }
  private text(path: string): string {
    const info = this.regular(path); if (info.size < 1 || info.size > 65536) throw new Error('Invalid journal');
    const opened = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
    try {
      if (fileIo.statSync(opened.fd).ino !== info.ino) throw new Error('Journal changed');
      const buffer = new Uint8Array(info.size); let total = 0;
      while (total < info.size) { const chunk = new ArrayBuffer(info.size - total), count = fileIo.readSync(opened.fd, chunk); if (count <= 0 || count > chunk.byteLength) throw new Error('Journal short read'); buffer.set(new Uint8Array(chunk, 0, count), total); total += count; }
      const value = new util.TextDecoder('utf-8').decodeToString(buffer);
      if (!/^[\x09\x0a\x20-\x7e]+$/.test(value)) throw new Error('Invalid journal encoding'); return value;
    } finally { fileIo.closeSync(opened); }
  }
  private parse(owner: string, value: string): MediaRecord {
    const lines = value.split('\n');
    const checkpoint=lines[0]==='MIZAR-MEDIA-OWNER-2';if (lines.length < (checkpoint?5:4) || lines[0] !== (checkpoint?'MIZAR-MEDIA-OWNER-2':'MIZAR-MEDIA-OWNER-1') || lines[1] !== owner || !uuid(lines[2]) || checkpoint&&!hash(lines[3]) || lines[lines.length - 1] !== '') throw new Error('Invalid owner marker');
    const record = new MediaRecord(lines[2],checkpoint?lines[3]:undefined);
    for (let index = checkpoint?4:3; index + 1 < lines.length; index++) {
      const fields = lines[index].split('\t');
      const streaming = fields.length === 4 && fields[3] === 'stream';
      if ((fields.length !== 3 && !streaming) || checkpoint && streaming || !uuid(fields[0]) || record.entries.has(fields[0]) || !/^(?:0|[1-9][0-9]{0,15})$/.test(fields[1]) || !Number.isSafeInteger(Number(fields[1])) || Number(fields[1]) > (checkpoint?52445184:streaming?Number.MAX_SAFE_INTEGER:LIMIT_BYTES) || !['r', 'c', 'd', 'a'].includes(fields[2]) || record.entries.size >= (checkpoint?1:LIMIT_COUNT)) throw new Error('Invalid resource marker');
      record.entries.set(fields[0], { bytes: Number(fields[1]), state: fields[2], streaming: streaming });
    }
    return record;
  }
  private data(owner: string): string {
    const record = this.records.get(owner)!; let value = `${record.namespaceHash?'MIZAR-MEDIA-OWNER-2':'MIZAR-MEDIA-OWNER-1'}\n${owner}\n${record.epoch}\n${record.namespaceHash?record.namespaceHash+'\n':''}`;
    for (const id of Array.from(record.entries.keys()).sort()) { const entry = record.entries.get(id)!; value += `${id}\t${entry.bytes}\t${entry.state}${entry.streaming?'\tstream':''}\n`; }
    return value;
  }
  private scan(): void {
    const names = fileIo.listFileSync(this.root).sort(); if (names.length > 4096) throw new Error('Excess metadata');
    for (const name of names) {
      if (name === '.process-lock') continue;
      if (/^\.journal-[0-9a-f-]{36}$/.test(name) && uuid(name.slice(9))) { this.remove(`${this.root}/${name}`); continue; }
      const receipt = name.startsWith('.retired-'), owner = receipt ? name.slice(9) : name;
      if (!uuid(owner)) throw new Error('Unknown owner');
      if (!receipt) this.directory(`${this.root}/${owner}`);
      const checkpoint=!receipt&&this.stat(`${this.root}/${owner}/.owner-v2`)!==undefined;if(checkpoint&&this.stat(`${this.root}/${owner}/${MARKER}`))throw new Error('Mixed media purposes');const path = receipt ? `${this.root}/${name}` : `${this.root}/${owner}/${checkpoint?'.owner-v2':MARKER}`;
      if (!this.stat(path) && !receipt && this.receipts.has(owner)) continue;
      const value = this.text(path), record = this.parse(owner, value), old = this.records.get(owner);
      if (old && this.data(owner) !== value) throw new Error('Inconsistent ownership');
      this.records.set(owner, record); if (receipt) this.receipts.add(owner);
    }
  }
  private write(directory: string, name: string, value: string): boolean {
    let opened: fileIo.File | undefined = undefined; const temporary = `${directory}/.journal-${util.generateRandomUUID(false).toLowerCase()}`;
    try {
      if (this.blocked || !this.lock || value.length > 65536) return false;
      this.directory(this.root); this.directory(directory);
      if (this.stat(temporary)) throw new Error('Temporary exists');
      opened = fileIo.openSync(temporary, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.NOFOLLOW);
      const bytes = new util.TextEncoder().encodeInto(value); let total = 0;
      while (total < bytes.length) { const count = fileIo.writeSync(opened.fd, bytes.buffer.slice(total)); if (count <= 0) throw new Error('Journal short write'); total += count; }
      fileIo.fsyncSync(opened.fd); fileIo.closeSync(opened); opened = undefined;
      const target = `${directory}/${name}`; if (this.stat(target)) this.regular(target);
      fileIo.renameSync(temporary, target); this.syncDirectory(directory); this.syncDirectory(this.root); return true;
    } catch (_) { return false; }
    finally { if (opened) { try { fileIo.closeSync(opened); } catch (_) {} } try { this.remove(temporary); } catch (_) {} }
  }
  private save(owner: string): boolean { return this.write(`${this.root}/${owner}`,this.records.get(owner)?.namespaceHash?'.owner-v2':MARKER, this.data(owner)); }
  private payloads(owner: string): Map<string, number> {
    const path = `${this.root}/${owner}`; this.directory(path); const names = fileIo.listFileSync(path), result = new Map<string, number>();
    if (names.length > LIMIT_COUNT * 4 + 16) throw new Error('Excess owner files');
    const inodes = new Set<string>();
    for (const name of names) {
      const record=this.records.get(owner);if (name === (record?.namespaceHash?'.owner-v2':MARKER) || /^\.journal-[0-9a-f-]{36}$/.test(name) && uuid(name.slice(9))) continue;
      if(record?.namespaceHash){const id=fileID(name);if(!id||!record.entries.has(id)||name!==`mizar-transfer-${id}.part`)throw new Error('Uncurated checkpoint owner');}
      if (name === '.' || name === '..' || name.includes('/')) throw new Error('Unsafe entry');
      const info = this.regular(`${path}/${name}`), inode = info.ino.toString(); if (inodes.has(inode)) throw new Error('Aliased payload'); inodes.add(inode);
      const id = fileID(name) ?? `orphan:${name}`; result.set(id, (result.get(id) ?? 0) + info.size);
    }
    return result;
  }
  usage(includeStreamingBytes: boolean = true): MediaUsage {
    const result: MediaUsage = { bytes: 0, count: 0, blocked: this.blocked || !this.lock };
    // Auth-pending durable reservations remain charged even if a later stat or
    // uncurated-child check fails. A blocked result is never a zero-quota reset.
    for(const record of this.records.values())if(record.namespaceHash){if(!record.entries.size){result.count++;result.bytes++;}else for(const entry of record.entries.values()){result.count++;result.bytes+=entry.bytes;}}
    try {
      for (const owner of this.records.keys()) {
        const record = this.records.get(owner)!;
        const absent = !this.stat(`${this.root}/${owner}`), payload = absent && (record.creating || this.receipts.has(owner)) ? new Map<string, number>() : this.payloads(owner);
        if(record.namespaceHash){for(const id of payload.keys()){const original=record.entries.get(id);if(!original)result.count++;result.bytes+=Math.max(0,(payload.get(id)??0)-(original?.bytes??0));}continue;}
        const ids = new Set<string>(record.entries.keys()); for (const id of payload.keys()) ids.add(id);
        for (const id of ids) { result.count++; if (includeStreamingBytes || !record.entries.get(id)?.streaming) result.bytes += Math.max(record.entries.get(id)?.bytes ?? 0, payload.get(id) ?? 0); }
        if (!ids.size && (record.namespaceHash!==undefined||!this.active.has(owner))) { result.count++; result.bytes++; }
      }
      const names = fileIo.listFileSync(this.legacy); if (names.length > 4096) throw new Error('Excess legacy files');
      for (const name of names) if (fileID(name)) { result.count++; result.bytes += this.regular(`${this.legacy}/${name}`).size; }
    } catch (_) { result.blocked = true; }
    return result;
  }
  private remove(path: string): void {
    const slash = path.lastIndexOf('/'), parent = path.slice(0, slash), name = path.slice(slash + 1);
    if (!name || name === '.' || name === '..' || path.split('/').some((part: string): boolean => part === '.' || part === '..') || (parent !== this.root && (!parent.startsWith(`${this.root}/`) || !uuid(parent.slice(this.root.length + 1))))) throw new Error('Unowned unlink');
    this.directory(this.root); this.directory(parent);
    try { fileIo.unlinkSync(path); } catch (error) { if (!missing(error as Object)) throw error as Error; }
  }
  retry(): void {
    if (this.blocked || !this.lock || this.recovering) return;
    this.recovering = true;
    for (const owner of Array.from(this.failedOwners.values())) if (owner.retryFailed()) this.failedOwners.delete(owner.identity);
    for (const owner of Array.from(this.records.keys())) {
      if(this.records.get(owner)?.namespaceHash)continue; // OS authentication remains pending; no plain-marker sweep.
      if (this.active.has(owner)) continue;
      const directory = `${this.root}/${owner}`, receipt = `${this.root}/.retired-${owner}`;
      try {
        if (!this.stat(directory) && this.receipts.has(owner)) { this.remove(receipt); this.syncDirectory(this.root); this.receipts.delete(owner); this.records.delete(owner); continue; }
        this.payloads(owner);
        if (!this.receipts.has(owner)) { if (!this.write(this.root, `.retired-${owner}`, this.data(owner))) continue; this.receipts.add(owner); }
        for (const name of fileIo.listFileSync(directory)) if (name !== MARKER) this.remove(`${directory}/${name}`);
        this.remove(`${directory}/${MARKER}`); if (fileIo.listFileSync(directory).length) continue;
        fileIo.rmdirSync(directory); this.syncDirectory(this.root); this.remove(receipt); this.syncDirectory(this.root); this.receipts.delete(owner); this.records.delete(owner);
      } catch (_) { /* Keep the actual record/receipt and byte budget for the next bounded retry. */ }
    }
    this.recovering = false;
  }
  reserve(owner: MizarMediaOwner, identifier: string, bytes: number, streaming: boolean = false): boolean {
    // 仅普通网络下载使用流式磁盘记录；图片、上传和断点下载保持各自原额度。
    const id = identifier.toLowerCase(); if (!uuid(id) || !Number.isSafeInteger(bytes) || bytes < 0 || (streaming ? bytes !== 0 || !!owner.namespaceHash : bytes > LIMIT_BYTES) || this.blocked) return false;
    if(owner.namespaceHash&&(!this.checkpointHeld.has(owner.identity)||bytes<1||bytes>52445184||this.records.get(owner.identity)?.entries.size&&!this.records.get(owner.identity)?.entries.has(id)))return false;
    this.retry(); let record = this.records.get(owner.identity);
    if (record?.creating) {
      if (!this.write(this.root, `.retired-${owner.identity}`, this.data(owner.identity))) return false;
      this.receipts.add(owner.identity);
      try { if (!this.stat(owner.directory)) fileIo.mkdirSync(owner.directory); this.directory(owner.directory); if (!this.save(owner.identity)) return false; this.remove(`${this.root}/.retired-${owner.identity}`); this.syncDirectory(this.root); }
      catch (_) { return false; }
      this.receipts.delete(owner.identity); record.creating = false;
      // Prior creation attempts never had permission to start payload IO.
      for (const id of record.entries.keys()) { const entry = record.entries.get(id)!; record.entries.set(id, { bytes: entry.bytes, state: 'a', streaming: entry.streaming }); }
    }
    if (record) {
      try { const payload = this.payloads(owner.identity); for (const key of Array.from(record.entries.keys())) { const entry = record.entries.get(key)!; if (entry.state === 'a' && !payload.has(key)) { record.entries.delete(key); if (!this.save(owner.identity)) record.entries.set(key, entry); } } } catch (_) { return false; }
    }
    const old = record?.entries.get(id), usage = this.usage(false);
    if (old && !!old.streaming !== streaming || usage.blocked || (!old && usage.count >= LIMIT_COUNT) || (!streaming && usage.bytes - (old?.bytes ?? 0) + bytes > LIMIT_BYTES)) return false;
    if (!record) { record = new MediaRecord(this.epoch,owner.namespaceHash); record.creating = true; record.entries.set(id, { bytes: bytes, state: 'r', streaming: streaming }); this.records.set(owner.identity, record); return this.reserve(owner, identifier, bytes, streaming); }
    record.entries.set(id, { bytes: bytes, state: 'r', streaming: streaming }); if (this.save(owner.identity)) return true;
    record.entries.set(id, old ?? { bytes: bytes, state: 'a', streaming: streaming }); return false;
  }
  private owns(owner: MizarMediaOwner, path: string): boolean {
    try { this.directory(this.root); this.directory(owner.directory); return path.slice(0, path.lastIndexOf('/')) === owner.directory && fileID(path.slice(path.lastIndexOf('/') + 1)) !== undefined && !path.split('/').some((part: string): boolean => part === '.' || part === '..'); } catch (_) { return false; }
  }
  commit(owner: MizarMediaOwner, identifier: string, path: string): boolean {
    const id = identifier.toLowerCase(), record = this.records.get(owner.identity), old = record?.entries.get(id); if (!old || !this.owns(owner, path) || fileID(path.slice(path.lastIndexOf('/') + 1)) !== id) return false;
    try {
      const stat = this.regular(path); if (!old.streaming && stat.size > old.bytes) return false;
      if(record?.namespaceHash){if(!this.checkpointHeld.has(owner.identity)||path!==`${owner.directory}/mizar-transfer-${id}.part`)return false;let identities=this.checkpointInodes.get(owner.identity);if(!identities){identities=new Map<string,string>();this.checkpointInodes.set(owner.identity,identities);}identities.set(id,stat.ino.toString());}
      const opened = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
      try { if (fileIo.statSync(opened.fd).ino !== stat.ino) return false; fileIo.fsyncSync(opened.fd); } finally { fileIo.closeSync(opened); }
      record!.entries.set(id, { bytes: record?.namespaceHash?old.bytes:stat.size, state: 'c', streaming: old.streaming }); if (this.save(owner.identity)) return true; record!.entries.set(id, old); return false;
    } catch (_) { return false; }
  }
  release(owner: MizarMediaOwner, identifier: string, path?: string): boolean {
    const id = identifier.toLowerCase(), record = this.records.get(owner.identity); if (!uuid(id)) return false; const old = record?.entries.get(id);
    if(record?.namespaceHash&&!this.checkpointHeld.has(owner.identity))return false;
    try { if (path) { if (!this.owns(owner, path)) return false;if(record?.namespaceHash){if(path!==`${owner.directory}/mizar-transfer-${id}.part`||this.regular(path).ino.toString()!==this.checkpointInodes.get(owner.identity)?.get(id))return false;} this.remove(path); }else if(record?.namespaceHash&&this.payloads(owner.identity).has(id))return false; }
    catch (_) { if (old) { record!.entries.set(id, { bytes: old.bytes, state: 'd', streaming: old.streaming }); this.save(owner.identity); } return false; }
    if (!record) return true; record.entries.delete(id); if (this.save(owner.identity)){this.checkpointInodes.get(owner.identity)?.delete(id);return true;} if (old) record.entries.set(id, old); return false;
  }
  cancel(owner: MizarMediaOwner, identifier: string): void {
    const id = identifier.toLowerCase(), record = this.records.get(owner.identity), old = record?.entries.get(id); if (!old) return;
    record!.entries.set(id, { bytes: old.bytes, state: 'a', streaming: old.streaming });
    try { if (!this.payloads(owner.identity).has(id)) { this.release(owner, id); return; } } catch (_) {}
    this.save(owner.identity);
  }
  keepFailure(owner: MizarMediaOwner): void { this.failedOwners.set(owner.identity, owner); }
  completeRetirement(owner: MizarMediaOwner): void {
    if (this.retiring.has(owner.identity) && !(this.records.get(owner.identity)?.entries.size ?? 0)) { this.active.delete(owner.identity); this.retiring.delete(owner.identity); this.retry(); }
  }
  retire(owner: MizarMediaOwner): void { this.retiring.add(owner.identity); this.completeRetirement(owner); }
}
