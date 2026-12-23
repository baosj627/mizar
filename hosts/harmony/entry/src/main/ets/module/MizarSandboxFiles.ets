import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { BusinessError } from '@kit.BasicServicesKit';

export interface SandboxArgs { namespace: string; path?: string; data?: string; encoding?: string; sourcePath?:string;destinationPath?:string;overwrite?:boolean }
interface SandboxInfo { path: string; size: number; lastModified: number }
interface SandboxRecord extends SandboxInfo { data: string }
interface SandboxRead extends SandboxRecord { encoding: string }
interface SandboxList { files: SandboxInfo[] }
interface SandboxRemoved { removed: boolean }
interface SandboxCreated { path: string; created: boolean }
interface SandboxExists { exists:boolean;type:string|null }
interface SandboxDirectoryEntry { path:string;kind:string;size:number|null;lastModified:number|null;explicit:boolean }
interface SandboxDirectoryList {entries:SandboxDirectoryEntry[]}
export class MizarSandboxError extends Error {
  code: string;
  constructor(code: string, message:string='Sandbox file operation failed.') { super(message); this.code = code; }
}
class SandboxTask {
  terminal: boolean = false;
  resolve: (value: Object) => void;
  reject: (error: MizarSandboxError) => void;
  constructor(resolve: (value: Object) => void, reject: (error: MizarSandboxError) => void) { this.resolve = resolve; this.reject = reject; }
  cancel(): void { if (!this.terminal) { this.terminal = true; this.reject(new MizarSandboxError('CANCELLED')); } }
}

/** Adapted from Mizar/lynx_explorer/src/main/ets/module/
 * MizarCoroutineModule.ets: writeFile/writeAll short-write loop + finally close,
 * executeDownload's exclusively owned mkdtemp staging + same-volume rename.
 * No legacy HTTP/DB, absolute paths or recursive delete API is migrated.
 * Append retains this record format and serial queue: read/merge/quota/atomic
 * replacement rather than direct appends to the JSON record file.
 */
export class MizarSandboxFiles {
  static validNamespace(value: string | undefined): boolean {
    if(typeof value!=='string'||!value.length||value.length>1024)return false;
    for(let index=0;index<value.length;index++)if(value.charCodeAt(index)<32||value.charCodeAt(index)>126)return false;
    return true;
  }
  private static queue: Promise<void> = Promise.resolve();
  private root: string;
  private disposed: boolean = false;
  private pending: Set<SandboxTask> = new Set<SandboxTask>();
  constructor(filesDir: string) { this.root = filesDir + '/mizar-sandbox-v1'; }
  static handles(action: string): boolean { return ['writeFile', 'appendFile', 'readFile', 'getFileInfo', 'listFiles', 'removeFile','createDirectory','listDirectory','removeDirectory','fileExists','copyFile','renameFile'].includes(action); }
  invoke(action: string, input: SandboxArgs): Promise<Object> {
    let args: SandboxArgs;
    try { args = this.arguments(action, input); } catch (error) { return Promise.reject(error); }
    return new Promise<Object>((resolve: (value: Object) => void, reject: (error: MizarSandboxError) => void): void => {
      const task = new SandboxTask(resolve, reject); this.pending.add(task);
      const work = async (): Promise<void> => {
        try {
          this.check(); const result = await this.run(action, args);
          if (!task.terminal) { task.terminal = true; task.resolve(result); }
        } catch (error) {
          if (!task.terminal) { task.terminal = true; task.reject(error instanceof MizarSandboxError ? error : new MizarSandboxError('STORAGE_ERROR')); }
        } finally { this.pending.delete(task); }
      };
      // The queue follows actual I/O, never the immediately cancelled caller promise.
      MizarSandboxFiles.queue = MizarSandboxFiles.queue.then(work, work);
      if (this.disposed) task.cancel();
    });
  }
  dispose(): void { this.disposed = true; this.pending.forEach((task: SandboxTask): void => task.cancel()); }
  private check(): void { if (this.disposed) throw new MizarSandboxError('CANCELLED'); }
  private keys(value: Object, allowed: string[]): void {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MizarSandboxError('INVALID_ARGUMENT');
    for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new MizarSandboxError('INVALID_ARGUMENT');
  }
  private path(value: string | undefined): string {
    if (typeof value !== 'string' || !value.length || value.includes('\\') || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) throw new MizarSandboxError('INVALID_ARGUMENT');
    for (let index = 0; index < value.length; index++) {
      const c = value.charCodeAt(index); if (c <= 31 || (c >= 127 && c <= 159)) throw new MizarSandboxError('INVALID_ARGUMENT');
      if (c >= 0xD800 && c <= 0xDBFF) { const next = value.charCodeAt(++index); if (!(next >= 0xDC00 && next <= 0xDFFF)) throw new MizarSandboxError('INVALID_ARGUMENT'); }
      else if (c >= 0xDC00 && c <= 0xDFFF) throw new MizarSandboxError('INVALID_ARGUMENT');
    }
    const encoder = new util.TextEncoder();
    if (encoder.encodeInto(value).byteLength > 240) throw new MizarSandboxError('INVALID_ARGUMENT');
    for (const part of value.split('/')) if (!part.length || part === '.' || part === '..' || part.trim() !== part || encoder.encodeInto(part).byteLength > 80) throw new MizarSandboxError('INVALID_ARGUMENT');
    return value;
  }
  private base64Size(value: string | undefined): number {
    if (typeof value !== 'string') throw new MizarSandboxError('INVALID_ARGUMENT');
    if (value.length > 2796204) throw new MizarSandboxError('RESOURCE_EXHAUSTED');
    if (value.length % 4 !== 0) throw new MizarSandboxError('INVALID_ARGUMENT'); if (!value.length) return 0;
    const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    for (let index = 0; index < value.length - padding; index++) if (alphabet.indexOf(value.charAt(index)) < 0) throw new MizarSandboxError('INVALID_ARGUMENT');
    const last = alphabet.indexOf(value.charAt(value.length - padding - 1));
    if ((padding === 2 && (last & 15) !== 0) || (padding === 1 && (last & 3) !== 0)) throw new MizarSandboxError('INVALID_ARGUMENT');
    const size = value.length / 4 * 3 - padding; if (size > 2097152) throw new MizarSandboxError('RESOURCE_EXHAUSTED'); return size;
  }
  private arguments(action: string, input: SandboxArgs): SandboxArgs {
    if (!MizarSandboxFiles.handles(action)) throw new MizarSandboxError('UNSUPPORTED');
    const transfer=action==='copyFile'||action==='renameFile';
    this.keys(input, transfer?['namespace','sourcePath','destinationPath','overwrite']:action === 'writeFile' || action === 'appendFile' ? ['namespace', 'path', 'data', 'encoding'] : action === 'readFile' ? ['namespace', 'path', 'encoding'] : action === 'listFiles' ? ['namespace'] : ['namespace', 'path']);
    if (!MizarSandboxFiles.validNamespace(input.namespace)) throw new MizarSandboxError('INVALID_ARGUMENT');
    const result: SandboxArgs = { namespace: input.namespace };
    if(transfer){result.sourcePath=this.path(input.sourcePath);result.destinationPath=this.path(input.destinationPath);if(result.sourcePath===result.destinationPath||input.overwrite!==undefined&&typeof input.overwrite!=='boolean')throw new MizarSandboxError('INVALID_ARGUMENT');result.overwrite=input.overwrite===true;result.path=result.destinationPath;}
    else if (action !== 'listFiles' && !(action==='listDirectory'&&input.path===undefined)) result.path = this.path(input.path);
    if (action === 'readFile' || action === 'writeFile' || action === 'appendFile') { if (input.encoding !== 'base64') throw new MizarSandboxError('INVALID_ARGUMENT'); result.encoding = 'base64'; }
    if (action === 'writeFile' || action === 'appendFile') { this.base64Size(input.data); result.data = input.data; } return result;
  }
  private hash(value: string): string {
    const md = cryptoFramework.createMd('SHA256'); md.updateSync({ data: new util.TextEncoder().encodeInto(value) });
    let result = ''; for (const byte of md.digestSync().data) result += byte.toString(16).padStart(2, '0'); return result;
  }
  private stat(path: string): fileIo.Stat | undefined {
    try { return fileIo.lstatSync(path); } catch (error) { if ((error as BusinessError).code === 13900002) return undefined; throw error as Error; }
  }
  private directory(path: string): void {
    let stat = this.stat(path); if (!stat) { fileIo.mkdirSync(path); stat = fileIo.lstatSync(path); }
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new MizarSandboxError('STORAGE_ERROR');
  }
  private regular(path: string): fileIo.Stat {
    const stat = fileIo.lstatSync(path);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size < 0 || stat.size > 3145728) throw new MizarSandboxError('STORAGE_ERROR'); return stat;
  }
  private info(record: SandboxRecord): SandboxInfo { return { path: record.path, size: record.size, lastModified: record.lastModified }; }
  private async record(path: string): Promise<SandboxRecord> {
    try {
      const expected = this.regular(path), opened = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
      let bytes = new Uint8Array();
      try {
        const actual = fileIo.statSync(opened.fd);
        if (!actual.isFile() || actual.ino !== expected.ino || actual.size !== expected.size) throw new MizarSandboxError('STORAGE_ERROR');
        bytes = new Uint8Array(actual.size); let offset = 0;
        while (offset < bytes.byteLength) { const buffer = new ArrayBuffer(Math.min(65536, bytes.byteLength - offset)); const count = await fileIo.read(opened.fd, buffer); if (count <= 0 || count > buffer.byteLength) throw new MizarSandboxError('STORAGE_ERROR'); bytes.set(new Uint8Array(buffer, 0, count), offset); offset += count; }
        if (await fileIo.read(opened.fd, new ArrayBuffer(1)) !== 0) throw new MizarSandboxError('STORAGE_ERROR');
      } finally { fileIo.closeSync(opened); }
      const record = JSON.parse(util.TextDecoder.create('utf-8', { fatal: true }).decodeToString(bytes)) as SandboxRecord;
      this.keys(record, ['path', 'size', 'lastModified', 'data']); this.path(record.path);
      const directory=path.endsWith('.mzdir');
      if (!Number.isSafeInteger(record.size) || record.size < 0 || record.size !== this.base64Size(record.data) || !Number.isSafeInteger(record.lastModified) || record.lastModified < 0 || !path.endsWith('/' + this.hash(record.path) + (directory?'.mzdir':'.mzfile')) || directory&&(record.size!==0||record.data!=='')) throw new MizarSandboxError('STORAGE_ERROR');
      return record;
    } catch (_) { throw new MizarSandboxError('STORAGE_ERROR'); }
  }
  private cleanupStage(path: string): void {
    const status = this.stat(path); if (!status) return;
    if (!status.isDirectory() || status.isSymbolicLink()) throw new MizarSandboxError('STORAGE_ERROR');
    for (const name of fileIo.listFileSync(path)) { if (name !== 'record.part') throw new MizarSandboxError('STORAGE_ERROR'); this.regular(path + '/' + name); fileIo.unlinkSync(path + '/' + name); }
    fileIo.rmdirSync(path);
  }
  private async run(action: string, args: SandboxArgs): Promise<Object> {
    this.directory(this.root); const directory = this.root + '/' + this.hash(args.namespace); this.directory(directory);
    const infos = new Map<string, SandboxInfo>(),directories=new Map<string,SandboxInfo>(); let total = 0;
    for (const name of fileIo.listFileSync(directory)) {
      if (/^\.stage-[A-Za-z0-9]{6}$/.test(name)) { this.cleanupStage(directory + '/' + name); continue; }
      if (!/^[0-9a-f]{64}\.(?:mzfile|mzdir)$/.test(name)) throw new MizarSandboxError('STORAGE_ERROR');
      const record = await this.record(directory + '/' + name); this.check(); total += record.size;
      if(name.endsWith('.mzdir')){if(directories.has(record.path)||directories.size>=128)throw new MizarSandboxError('STORAGE_ERROR');directories.set(record.path,this.info(record));continue;}
      if (infos.has(record.path) || infos.size >= 128 || total > 33554432) throw new MizarSandboxError('STORAGE_ERROR'); infos.set(record.path, this.info(record));
    }
    if(action==='fileExists'){
      let kind:string|null=infos.has(args.path!)?'file':directories.has(args.path!)?'directory':null;
      if(kind===null){const prefix=args.path!+'/';for(const path of infos.keys())if(path.startsWith(prefix))kind='directory';for(const path of directories.keys())if(path.startsWith(prefix))kind='directory';}
      const result:SandboxExists={exists:kind!==null,type:kind};return result;
    }
    if(action==='listDirectory')return this.listDirectory(infos,directories,args.path);
    if (action === 'listFiles') { const result: SandboxList = { files: Array.from(infos.values()).sort((a: SandboxInfo, b: SandboxInfo): number => a.path < b.path ? -1 : a.path > b.path ? 1 : 0) }; return result; }
    const creating=action==='createDirectory',directoryOperation=creating||action==='removeDirectory',oldDirectory=directories.get(args.path!);
    const old = infos.get(args.path!), target = directory + '/' + this.hash(args.path!) + (directoryOperation?'.mzdir':'.mzfile');
    const transfer=action==='copyFile'||action==='renameFile';let transferredData:string|undefined;
    if(transfer){if(!infos.has(args.sourcePath!)||old&&!args.overwrite)throw new MizarSandboxError('STORAGE_ERROR');const original=await this.record(directory+'/'+this.hash(args.sourcePath!)+'.mzfile');this.check();transferredData=original.data;}
    if(action==='removeDirectory'){const prefix=args.path!+'/';for(const path of infos.keys())if(path.startsWith(prefix))throw new MizarSandboxError('STORAGE_ERROR');for(const path of directories.keys())if(path.startsWith(prefix))throw new MizarSandboxError('STORAGE_ERROR');if(oldDirectory){this.regular(target);this.check();fileIo.unlinkSync(target);}const result:SandboxRemoved={removed:oldDirectory!==undefined};return result;}
    if(creating&&oldDirectory){const result:SandboxCreated={path:args.path!,created:false};return result;}
    if(creating&&directories.size>=128)throw new MizarSandboxError('RESOURCE_EXHAUSTED');
    if (action === 'removeFile') { if (old) { this.regular(target); this.check(); fileIo.unlinkSync(target); } const result: SandboxRemoved = { removed: old !== undefined }; return result; }
    if (action !== 'writeFile' && action !== 'appendFile' && !creating && !transfer) {
      if (!old) throw new MizarSandboxError('STORAGE_ERROR'); if (action === 'getFileInfo') return old;
      const record = await this.record(target); this.check(); const result: SandboxRead = { path: record.path, size: record.size, lastModified: record.lastModified, data: record.data, encoding: 'base64' }; return result;
    }
    let data = creating?'':transfer?transferredData!:args.data!, size = this.base64Size(data);
    if (action === 'appendFile' && old) {
      if (old.size + size > 2097152) throw new MizarSandboxError('RESOURCE_EXHAUSTED');
      const record = await this.record(target); this.check();
      const before = new util.Base64Helper().decodeSync(record.data), after = new util.Base64Helper().decodeSync(data);
      const merged = new Uint8Array(before.byteLength + after.byteLength); merged.set(before, 0); merged.set(after, before.byteLength);
      data = new util.Base64Helper().encodeToStringSync(merged); size = merged.byteLength;
    }
    if (!creating&&((!old && infos.size >= 128) || total - (old?.size ?? 0) + size > 33554432)) throw new MizarSandboxError('RESOURCE_EXHAUSTED');
    const record: SandboxRecord = { path: args.path!, size: size, lastModified: Math.max(0, Date.now()), data: data };
    const bytes = new util.TextEncoder().encodeInto(JSON.stringify(record)); if (bytes.byteLength > 3145728) throw new MizarSandboxError('RESOURCE_EXHAUSTED');
    this.check(); const stage = fileIo.mkdtempSync(directory + '/.stage-XXXXXX'), partial = stage + '/record.part'; let committed = false;
    try {
      // Ported from MizarCoroutineModule.writeFile/writeAll: short writes are not success.
      const opened = fileIo.openSync(partial, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.NOFOLLOW);
      try {
        let offset = 0;
        while (offset < bytes.byteLength) {
          const chunk = bytes.slice(offset, Math.min(offset + 65536, bytes.byteLength));
          const count = await fileIo.write(opened.fd, chunk.buffer as ArrayBuffer); this.check();
          if (count <= 0 || count > chunk.byteLength) throw new MizarSandboxError('STORAGE_ERROR'); offset += count;
        }
        fileIo.fsyncSync(opened.fd);
      } finally { fileIo.closeSync(opened); }
      this.directory(directory); if (this.stat(target)) this.regular(target); this.check();
      // Ported executeDownload commit: same-volume rename, no pre-delete of old data.
      fileIo.renameSync(partial, target);
      committed = true;
    } finally {
      // A post-commit empty-stage cleanup error must not falsely report a failed
      // atomic write. A later serialized scan retries the owned stage cleanup.
      try { this.cleanupStage(stage); } catch (error) { if (!committed) throw error as Error; }
    }
    // Retire the source after destination commit, including after dispose. The
    // intermediate duplicate has already passed quota; this move is not atomic.
    if(action==='renameFile'){
      const source=directory+'/'+this.hash(args.sourcePath!)+'.mzfile';
      try{this.regular(source);fileIo.unlinkSync(source);}
      catch(_){throw new MizarSandboxError('STORAGE_ERROR','Sandbox destination committed; source retained. Inspect both paths before retrying.');}
    }
    if(creating){const result:SandboxCreated={path:args.path!,created:true};return result;}return this.info(record);
  }
  private listDirectory(files:Map<string,SandboxInfo>,directories:Map<string,SandboxInfo>,path:string|undefined):SandboxDirectoryList {
    const prefix=path?path+'/':'',found=new Map<string,SandboxDirectoryEntry>();
    this.directoryEntries(found,files,prefix,'file');this.directoryEntries(found,directories,prefix,'directory');
    if(path&&!directories.has(path)&&found.size===0)throw new MizarSandboxError('STORAGE_ERROR');
    return {entries:Array.from(found.values()).sort((left:SandboxDirectoryEntry,right:SandboxDirectoryEntry):number=>left.path<right.path?-1:left.path>right.path?1:left.kind<right.kind?-1:left.kind>right.kind?1:0)};
  }
  private directoryEntries(found:Map<string,SandboxDirectoryEntry>,records:Map<string,SandboxInfo>,prefix:string,kind:string):void {
    for(const record of records.values()){
      if(!record.path.startsWith(prefix))continue;const suffix=record.path.slice(prefix.length);if(!suffix.length)continue;
      const nested=suffix.includes('/'),entryPath=prefix+suffix.split('/')[0],entryKind=nested?'directory':kind,key=entryKind+':'+entryPath;
      if(found.has(key)&&nested)continue;
      const entry:SandboxDirectoryEntry={path:entryPath,kind:entryKind,size:entryKind==='file'?record.size:null,lastModified:nested?null:record.lastModified,explicit:!nested};found.set(key,entry);
    }
  }
}
