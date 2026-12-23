import { rcp } from '@kit.RemoteCommunicationKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util, url } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import BuildProfile from 'BuildProfile';
import { TransferFiles, TransferFile, MizarTransferBudget } from './MizarTransfer';
import { MizarDownloadPolicy, MizarDownloadPolicyError } from './MizarDownloadPolicy';
import { common } from '@kit.AbilityKit';
import { MizarDownloadCheckpoints, CheckpointWork, CheckpointHandle, CheckpointWire, CheckpointRequest, CheckpointCapabilities, CheckpointReceipt, MizarCheckpointError } from './MizarDownloadCheckpoints';

export interface DownloadTaskSnapshot { state: string; receivedBytes: number; totalBytes: number | null; canResume: boolean; errorCode: string | null }
export interface DownloadTaskEvent extends DownloadTaskSnapshot { taskId: string }
interface DownloadArgs { taskId: string; url?: string; headers?: Record<string, string>; timeout?: number; maxBytes?: number; allowInsecureLocalhost?: boolean }
interface DownloadResult { statusCode: number; headers: Record<string, string>; file: TransferFile }
interface ResumeJournal { version: number; taskId: string; resourceId: string; attempt: number; receivedBytes: number; totalBytes: number | null; etag: string | null }
interface CheckpointCapEnvelope { requestId:string;capabilities:CheckpointCapabilities }
interface CheckpointSaveEnvelope { requestId:string;checkpoint:CheckpointReceipt }
interface CheckpointRestoreEnvelope { requestId:string;taskId:string;snapshot:DownloadTaskSnapshot;source:string }
interface CheckpointCancelReceipt { requested:boolean }
export interface ResumableDownloadFiles extends TransferFiles { finishDownloadCleanup(id: string): boolean }
export class MizarResumableDownloadError extends Error { code: string; constructor(code: string) { super('Owned download or its physical cleanup did not complete.'); this.code = code; } }
function missing(error: Object): boolean { return (error as BusinessError).code === 13900002; }
function failure(error: Error): MizarResumableDownloadError { if (error instanceof MizarResumableDownloadError) return error; if (error instanceof MizarDownloadPolicyError) return new MizarResumableDownloadError(error.code); return new MizarResumableDownloadError((error as BusinessError)?.code === 1007900028 ? 'TIMEOUT' : 'NETWORK_ERROR'); }
class DownloadRecord {
  id: string; address: string; headers: Record<string, string>; maximum: number; timeout: number;
  resource: string = ''; part: string = ''; journal: string = ''; stage: string = ''; destination: string = '';
  inode: bigint | undefined = undefined; journalInode: bigint | undefined = undefined; stageInode: bigint | undefined = undefined;
  reserved: boolean = false; registered: boolean = false; released: boolean = false; controlling: boolean = false;
  state: string = 'idle'; loaded: number = 0; total: number | null = null; etag: string | null = null; error: string | null = null; generation: number = 0;
  attempt: DownloadAttempt | undefined = undefined;
  stranded: DownloadAttempt | undefined = undefined;
  checkpointWork:CheckpointWork|undefined;checkpointClaim:CheckpointHandle|undefined;checkpointCleanup:Promise<void>|undefined;
  checkpointRetiring:boolean=false;
  constructor(args: DownloadArgs) { this.id = args.taskId; this.address = args.url!; this.headers = args.headers!; this.maximum = args.maxBytes!; this.timeout = args.timeout!; }
}
class DownloadAttempt {
  record: DownloadRecord; generation: number; offset: number; request: rcp.Request;
  file: fileIo.File | undefined = undefined; timer: number = -1;
  status: number | undefined = undefined; headers: Record<string, string> | undefined = undefined; validated: boolean = false;
  stopping: string = ''; error: MizarResumableDownloadError | undefined = undefined; finished: boolean = false;
  stopped: Promise<void>; acknowledge: () => void = (): void => {};
  resolve: (result: Object) => void; reject: (error: MizarResumableDownloadError) => void;
  constructor(record: DownloadRecord, request: rcp.Request, resolve: (result: Object) => void, reject: (error: MizarResumableDownloadError) => void) { this.record = record; this.generation = record.generation; this.offset = record.loaded; this.request = request; this.resolve = resolve; this.reject = reject; this.stopped = new Promise<void>((ack: () => void): void => { this.acknowledge = ack; }); }
}
/** Same-runtime, context-foreground GET only. A paused record is not a startup
 * recovery protocol: native taskId and exact record/journal are never adopted.
 */
export class MizarResumableDownload {
  static operations: string[] = ['runDownloadTask', 'resumeDownloadTask', 'pauseDownloadTask', 'cancelDownloadTask', 'releaseDownloadTask'];
  static checkpointOperations:string[]=['getDownloadCheckpointCapabilities','saveDownloadCheckpoint','restoreDownloadCheckpoint','releaseDownloadCheckpoint','cancelDownloadCheckpointOperation'];
  private files: ResumableDownloadFiles; private directory: string; private budget: MizarTransferBudget;
  private publish: (event: DownloadTaskEvent) => void; private foreground: () => boolean;
  private records: Map<string, DownloadRecord> = new Map(); private session: rcp.Session | undefined = undefined;
  private disposed: boolean = false; private directoryInode: bigint | undefined = undefined;
  private metadataHandles: Map<fileIo.File, bigint> = new Map();
  private checkpoints:MizarDownloadCheckpoints|undefined;
  constructor(files: ResumableDownloadFiles, directory: string, budget: MizarTransferBudget, publish: (event: DownloadTaskEvent) => void, foreground: () => boolean) { this.files = files; this.directory = directory; this.budget = budget; this.publish = publish; this.foreground = foreground; }
  configureCheckpoints(context:common.UIAbilityContext):void{if(!this.checkpoints&&!this.disposed)this.checkpoints=new MizarDownloadCheckpoints(context);}
  checkpointAvailableOperations():string[]{return !this.disposed&&this.checkpoints?.available()?MizarResumableDownload.checkpointOperations.slice():[];}
  availableOperations(): string[] { return !this.disposed && typeof rcp.createSession === 'function' && typeof this.files.finishDownloadCleanup === 'function' ? [...MizarResumableDownload.operations] : []; }
  private active(attempt: DownloadAttempt): boolean { const record = attempt.record; return !this.disposed && !record.released && this.records.get(record.id) === record && record.attempt === attempt && record.generation === attempt.generation && !attempt.finished && !attempt.stopping; }
  private snapshot(record: DownloadRecord): DownloadTaskSnapshot { return { state: record.state, receivedBytes: record.loaded, totalBytes: record.total, canResume: (record.state === 'running' || record.state === 'paused') && (record.loaded === 0 || record.total !== null && record.total > record.loaded && record.etag !== null), errorCode: record.error }; }
  private emit(record: DownloadRecord): void { if (this.disposed || record.released || this.records.get(record.id) !== record) return; const value = this.snapshot(record); const event: DownloadTaskEvent = { taskId: record.id, state: value.state, receivedBytes: value.receivedBytes, totalBytes: value.totalBytes, canResume: value.canResume, errorCode: value.errorCode }; try { this.publish(event); } catch (_) { /* No network/file effect from consumer errors. */ } }
  private stat(path: string): fileIo.Stat | undefined { try { return fileIo.lstatSync(path); } catch (error) { if (missing(error as Object)) return undefined; throw error as Error; } }
  private checkDirectory(): void {
    if (this.metadataHandles.size >= 64) throw new MizarResumableDownloadError('RESOURCE_EXHAUSTED');
    if (!this.directory.startsWith('/') || this.directory.split('/').some((part: string): boolean => part === '.' || part === '..')) throw new MizarResumableDownloadError('MEDIA_ERROR');
    const info = this.stat(this.directory); if (!info || !info.isDirectory() || info.isSymbolicLink() || this.directoryInode !== undefined && info.ino !== this.directoryInode) throw new MizarResumableDownloadError('MEDIA_ERROR'); this.directoryInode = info.ino;
  }
  private closeMetadata(opened: fileIo.File, inode: bigint): void { try { if (fileIo.statSync(opened.fd).ino !== inode) throw new Error(); fileIo.closeSync(opened); this.metadataHandles.delete(opened); } catch (_) { this.metadataHandles.set(opened, inode); throw new MizarResumableDownloadError('MEDIA_ERROR'); } }
  private retryMetadata(): void { const opened: fileIo.File[] = []; this.metadataHandles.forEach((_inode: bigint, file: fileIo.File): void => { opened.push(file); }); for (const file of opened) { const inode = this.metadataHandles.get(file); if (inode !== undefined) this.closeMetadata(file, inode); } }
  private recordsSnapshot(): DownloadRecord[] { const records: DownloadRecord[] = []; this.records.forEach((record: DownloadRecord): void => { records.push(record); }); return records; }
  private syncDirectory(): void { this.checkDirectory(); const opened = fileIo.openSync(this.directory, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.DIR | fileIo.OpenMode.NOFOLLOW); try { if (fileIo.statSync(opened.fd).ino !== this.directoryInode) throw new Error(); fileIo.fsyncSync(opened.fd); } finally { this.closeMetadata(opened, this.directoryInode!); } }
  private regular(path: string, inode?: bigint, size?: number): fileIo.Stat { this.checkDirectory(); if (path.slice(0, path.lastIndexOf('/')) !== this.directory) throw new MizarResumableDownloadError('MEDIA_ERROR'); const info = this.stat(path); if (!info || !info.isFile() || info.isSymbolicLink() || !Number.isSafeInteger(info.size) || info.size < 0 || inode !== undefined && info.ino !== inode || size !== undefined && info.size !== size) throw new MizarResumableDownloadError('MEDIA_ERROR'); return info; }
  private unlink(path: string, inode?: bigint): void { if (!this.stat(path)) return; this.regular(path, inode); fileIo.unlinkSync(path); }
  private cleanup(record: DownloadRecord): void {
    if (record.registered || !record.reserved) return;
    this.retryMetadata();
    this.close(record.attempt, false); this.close(record.stranded, false); record.stranded = undefined;
    if (this.stat(record.part) && record.inode === undefined || this.stat(record.journal) && record.journalInode === undefined || this.stat(record.stage) && record.stageInode === undefined || this.stat(record.destination) && record.inode === undefined) throw new MizarResumableDownloadError('MEDIA_ERROR');
    this.unlink(record.part, record.inode); this.unlink(record.journal, record.journalInode); this.unlink(record.stage, record.stageInode); this.unlink(record.destination, record.inode); this.syncDirectory();
    if (!this.files.finishDownloadCleanup(record.resource)) throw new MizarResumableDownloadError('MEDIA_ERROR'); record.reserved = false;
  }
  private close(attempt: DownloadAttempt | undefined, sync: boolean): void { if (!attempt?.file) return; const file = attempt.file; if (attempt.record.inode !== undefined && fileIo.statSync(file.fd).ino !== attempt.record.inode) throw new MizarResumableDownloadError('MEDIA_ERROR'); try { if (sync) fileIo.fsyncSync(file.fd); } finally { fileIo.closeSync(file); attempt.file = undefined; } }
  private saveJournal(record: DownloadRecord): void {
    this.regular(record.part, record.inode, record.loaded); if (this.stat(record.stage)) throw new MizarResumableDownloadError('MEDIA_ERROR');
    const value: ResumeJournal = { version: 1, taskId: record.id, resourceId: record.resource, attempt: record.generation, receivedBytes: record.loaded, totalBytes: record.total, etag: record.etag };
    const bytes = new util.TextEncoder().encodeInto(JSON.stringify(value)); if (bytes.byteLength > 8192) throw new MizarResumableDownloadError('MEDIA_ERROR');
    const opened = fileIo.openSync(record.stage, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.NOFOLLOW);
    const stageInode = fileIo.statSync(opened.fd).ino;
    try { const info = this.regular(record.stage); if (info.size !== 0 || stageInode !== info.ino) throw new Error(); record.stageInode = info.ino; let offset = 0; while (offset < bytes.byteLength) { const count = fileIo.writeSync(opened.fd, bytes.buffer.slice(offset)); if (count <= 0 || count > bytes.byteLength - offset) throw new Error(); offset += count; } fileIo.fsyncSync(opened.fd); } finally { this.closeMetadata(opened, stageInode); }
    if (this.stat(record.journal)) this.regular(record.journal, record.journalInode);
    fileIo.renameSync(record.stage, record.journal); record.journalInode = record.stageInode; record.stageInode = undefined; this.syncDirectory();
  }
  private readJournal(record: DownloadRecord): void {
    this.regular(record.part, record.inode, record.loaded); const info = this.regular(record.journal, record.journalInode); if (info.size < 1 || info.size > 8192) throw new MizarResumableDownloadError('MEDIA_ERROR');
    const opened = fileIo.openSync(record.journal, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW); let value: ResumeJournal;
    try { if (fileIo.statSync(opened.fd).ino !== info.ino) throw new Error(); const buffer = new Uint8Array(info.size); let offset = 0; while (offset < info.size) { const chunk = new ArrayBuffer(info.size - offset), count = fileIo.readSync(opened.fd, chunk); if (count <= 0 || count > chunk.byteLength) throw new Error(); buffer.set(new Uint8Array(chunk, 0, count), offset); offset += count; } value = JSON.parse(new util.TextDecoder('utf-8').decodeToString(buffer)) as ResumeJournal; } finally { this.closeMetadata(opened, info.ino); }
    if (!value! || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 7 || Object.keys(value).some((key: string): boolean => !['version', 'taskId', 'resourceId', 'attempt', 'receivedBytes', 'totalBytes', 'etag'].includes(key)) || value.version !== 1 || value.taskId !== record.id || value.resourceId !== record.resource || value.attempt !== record.generation || value.receivedBytes !== record.loaded || value.totalBytes !== record.total || value.etag !== record.etag) throw new MizarResumableDownloadError('MEDIA_ERROR');
  }
  private headers(raw: rcp.ResponseHeaders): Record<string, string> {
    const result: Record<string, string> = {}; let size = 0;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length > 128) throw new MizarResumableDownloadError('NETWORK_ERROR');
    for (const name of Object.keys(raw).sort()) { const input = raw[name], lower = name.toLowerCase(); if (input === undefined || lower === 'set-cookie') continue; if (Array.isArray(input) && (['content-length', 'content-range', 'content-encoding', 'etag'].includes(lower) || input.some((value: string): boolean => typeof value !== 'string'))) throw new MizarResumableDownloadError('NETWORK_ERROR'); const value = Array.isArray(input) ? input.join(', ') : input; if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || result[lower] !== undefined || typeof value !== 'string' || /[\r\n\0]/.test(value)) throw new MizarResumableDownloadError('NETWORK_ERROR'); size += name.length + value.length; if (size > 32768) throw new MizarResumableDownloadError('NETWORK_ERROR'); result[lower] = value; } return result;
  }
  private validateResponse(attempt: DownloadAttempt): void {
    if (attempt.validated || attempt.status === undefined || attempt.headers === undefined) return;
    const record = attempt.record, total = MizarDownloadPolicy.total(attempt.status, attempt.headers, attempt.offset, record.total, record.etag, record.maximum);
    record.total = total; if (attempt.offset === 0) record.etag = MizarDownloadPolicy.strongETag(attempt.headers['etag']); attempt.validated = true; this.emit(record);
  }
  private stop(attempt: DownloadAttempt, mode: string, error?: MizarResumableDownloadError): void {
    if (attempt.finished || attempt.stopping) return; attempt.stopping = mode; attempt.error = error;
    try { this.session?.cancel(attempt.request); } catch (_) { attempt.stopping = 'failure'; attempt.error = new MizarResumableDownloadError('NETWORK_ERROR'); }
  }
  private receive(attempt: DownloadAttempt, chunk: ArrayBuffer): number {
    if (!this.active(attempt)) return 0;
    const record = attempt.record;
    try {
      if (!attempt.validated || !(chunk instanceof ArrayBuffer)) throw new MizarResumableDownloadError('NETWORK_ERROR');
      if (chunk.byteLength > record.maximum - record.loaded) throw new MizarResumableDownloadError('RESOURCE_EXHAUSTED');
      if (record.total !== null && chunk.byteLength > record.total - record.loaded) throw new MizarResumableDownloadError('NETWORK_ERROR');
      if (!attempt.file) throw new MizarResumableDownloadError('MEDIA_ERROR'); let offset = 0;
      while (offset < chunk.byteLength) { const count = fileIo.writeSync(attempt.file.fd, chunk.slice(offset)); if (count <= 0 || count > chunk.byteLength - offset) throw new MizarResumableDownloadError('MEDIA_ERROR'); record.loaded += count; offset += count; }
      this.emit(record); return chunk.byteLength;
    } catch (error) { this.stop(attempt, 'failure', error instanceof MizarResumableDownloadError ? error : new MizarResumableDownloadError('MEDIA_ERROR')); return 0; }
  }
  private async finish(attempt: DownloadAttempt, response?: rcp.Response, nativeError?: Error): Promise<void> {
    if (attempt.finished) return; attempt.finished = true; const record = attempt.record;
    if (attempt.timer !== -1) clearTimeout(attempt.timer);
    let completion: DownloadResult | undefined = undefined, error: MizarResumableDownloadError | undefined = undefined;
    try {
      if (this.disposed || record.released || !this.foreground() && !attempt.stopping) { attempt.stopping = 'cancel'; }
      if (attempt.stopping === 'pause') {
        this.close(attempt, true); this.saveJournal(record); record.state = 'paused'; record.error = null; error = new MizarResumableDownloadError('CANCELLED');
      } else if (attempt.stopping || nativeError) {
        this.close(attempt, false); error = attempt.error ?? (attempt.stopping === 'cancel' ? new MizarResumableDownloadError('CANCELLED') : failure(nativeError!)); this.cleanup(record); record.state = error.code === 'CANCELLED' ? 'cancelled' : 'failed'; record.error = error.code;
      } else {
        if (!response || !attempt.validated || response.statusCode !== attempt.status || record.total !== null && record.loaded !== record.total) throw new MizarResumableDownloadError('NETWORK_ERROR');
        const finalHeaders = this.headers(response.headers); if (JSON.stringify(finalHeaders) !== JSON.stringify(attempt.headers)) throw new MizarResumableDownloadError('NETWORK_ERROR');
        this.close(attempt, true); this.regular(record.part, record.inode, record.loaded); this.unlink(record.journal, record.journalInode); this.unlink(record.stage, record.stageInode); this.syncDirectory(); if (this.stat(record.destination)) throw new MizarResumableDownloadError('MEDIA_ERROR'); fileIo.renameSync(record.part, record.destination); this.syncDirectory();
        if (!this.files.registerDownload(record.resource, record.destination)) throw new MizarResumableDownloadError('MEDIA_ERROR'); record.registered = true; record.reserved = false; record.state = 'succeeded'; record.total = record.loaded; record.error = null;
        const file: TransferFile = { id: record.resource, path: fileUri.getUriFromPath(record.destination), size: record.loaded, name: record.destination.slice(record.destination.lastIndexOf('/') + 1), mimeType: finalHeaders['content-type'] ?? 'application/octet-stream' }; completion = { statusCode: response.statusCode, headers: finalHeaders, file };
      }
    } catch (cause) {
      error = cause instanceof MizarResumableDownloadError ? cause : new MizarResumableDownloadError('MEDIA_ERROR'); record.state = 'failed'; record.error = error.code;
      try { this.cleanup(record); } catch (_) { error = new MizarResumableDownloadError('MEDIA_ERROR'); record.error = error.code; }
    } finally {
      if(record.checkpointClaim&&(record.registered||!record.reserved))await this.finishCheckpointClaim(record,record.registered);
      this.budget.release(attempt); if (attempt.file) record.stranded = attempt; if (record.attempt === attempt) record.attempt = undefined;
      this.emit(record); if (completion) attempt.resolve(completion); else attempt.reject(error ?? new MizarResumableDownloadError('NETWORK_ERROR'));
      attempt.acknowledge(); if (record.released && !record.reserved) this.records.delete(record.id); if (this.disposed && !this.recordsSnapshot().some((value: DownloadRecord): boolean => value.attempt !== undefined)) { try { this.session?.close(); } catch (_) {} }
    }
  }
  private validate(action: string, json: string): DownloadArgs {
    let value: Object; try { if (!MizarResumableDownload.operations.includes(action) || typeof json !== 'string' || json.length > 32768) throw new Error(); value = JSON.parse(json) as Object; if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); } catch (_) { throw new MizarResumableDownloadError('INVALID_ARGUMENT'); }
    const fields = action === 'runDownloadTask' ? ['taskId', 'url', 'headers', 'timeout', 'maxBytes', 'allowInsecureLocalhost'] : ['taskId']; if (Object.keys(value).some((name: string): boolean => !fields.includes(name))) throw new MizarResumableDownloadError('INVALID_ARGUMENT');
    const args = value as DownloadArgs; if (typeof args.taskId !== 'string' || !/^[A-Za-z0-9._:-]{1,256}$/.test(args.taskId)) throw new MizarResumableDownloadError('INVALID_ARGUMENT');
    if (action !== 'runDownloadTask') return args;
    let parsed: url.URL; try { if (typeof args.url !== 'string' || args.url.length < 1 || args.url.length > 8192) throw new Error(); parsed = new url.URL(args.url); } catch (_) { throw new MizarResumableDownloadError('INVALID_ARGUMENT'); }
    const local = BuildProfile.DEBUG && args.allowInsecureLocalhost === true && parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname);
    if (parsed.protocol !== 'https:' && !local || parsed.username.length || parsed.password.length || parsed.hash.length || args.allowInsecureLocalhost !== undefined && typeof args.allowInsecureLocalhost !== 'boolean') throw new MizarResumableDownloadError('INVALID_ARGUMENT'); args.url = parsed.href;
    args.timeout = args.timeout ?? 60000; args.maxBytes = args.maxBytes ?? 52428800; if (!Number.isInteger(args.timeout) || args.timeout < 1 || args.timeout > 600000 || !Number.isInteger(args.maxBytes) || args.maxBytes < 1 || args.maxBytes > 52428800) throw new MizarResumableDownloadError('INVALID_ARGUMENT');
    const headers: Record<string, string> = {}; let size = 0;
    if (args.headers !== undefined && (!args.headers || typeof args.headers !== 'object' || Array.isArray(args.headers) || Object.keys(args.headers).length > 64)) throw new MizarResumableDownloadError('INVALID_ARGUMENT');
    const incoming: Record<string, string> = args.headers ?? headers;
    for (const name of Object.keys(incoming)) { const lower = name.toLowerCase(), content = incoming[name]; if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || typeof content !== 'string' || /[\r\n\0]/.test(content) || headers[lower] !== undefined || ['range', 'if-range', 'accept-encoding', 'host', 'content-length', 'cookie', 'referer', 'origin', 'connection', 'transfer-encoding'].includes(lower)) throw new MizarResumableDownloadError('INVALID_ARGUMENT'); size += name.length + content.length; if (size > 16384) throw new MizarResumableDownloadError('INVALID_ARGUMENT'); headers[lower] = content; } args.headers = headers; return args;
  }
  private start(record: DownloadRecord, resume: boolean): Promise<Object> {
    if (this.disposed || record.released || !this.foreground()) return Promise.reject(new MizarResumableDownloadError('CANCELLED'));
    if (record.attempt || record.controlling || (resume ? record.state !== 'paused' || !this.snapshot(record).canResume : record.state !== 'idle')) return Promise.reject(new MizarResumableDownloadError('INVALID_ARGUMENT'));
    return new Promise<Object>((resolve: (value: Object) => void, reject: (error: MizarResumableDownloadError) => void): void => {
      let attempt: DownloadAttempt | undefined = undefined;
      try {
        if (resume) this.readJournal(record);
        const headers: Record<string, string> = {}; for (const name of Object.keys(record.headers)) headers[name] = record.headers[name]; headers['accept-encoding'] = 'identity'; if (record.loaded > 0) { headers['range'] = `bytes=${record.loaded}-`; headers['if-range'] = record.etag!; }
        const request = new rcp.Request(record.address, 'GET', headers); record.generation++; attempt = new DownloadAttempt(record, request, resolve, reject);
        if (!this.budget.acquire(attempt)) throw new MizarResumableDownloadError('RESOURCE_EXHAUSTED');
        this.checkDirectory();
        if (!resume) {
          record.resource = util.generateRandomUUID(false).toLowerCase(); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(record.resource)) throw new MizarResumableDownloadError('MEDIA_ERROR');
          const prefix = `${this.directory}/mizar-transfer-${record.resource}`; record.part = prefix + '.part'; record.journal = prefix + '.resume'; record.stage = prefix + '.stage'; record.destination = prefix + '.bin'; if ([record.part, record.journal, record.stage, record.destination].some((path: string): boolean => this.stat(path) !== undefined)) throw new MizarResumableDownloadError('MEDIA_ERROR');
          if (!this.files.reserveDownload(record.resource, record.maximum + 16384)) throw new MizarResumableDownloadError('RESOURCE_EXHAUSTED'); record.reserved = true;
          attempt.file = fileIo.openSync(record.part, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.NOFOLLOW); const info = this.regular(record.part, undefined, 0); if (fileIo.statSync(attempt.file.fd).ino !== info.ino) throw new MizarResumableDownloadError('MEDIA_ERROR'); record.inode = info.ino;
        } else { attempt.file = fileIo.openSync(record.part, fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.APPEND | fileIo.OpenMode.NOFOLLOW); if (fileIo.statSync(attempt.file.fd).ino !== record.inode || fileIo.statSync(attempt.file.fd).size !== record.loaded) throw new MizarResumableDownloadError('MEDIA_ERROR'); }
        record.attempt = attempt; record.state = 'running'; record.error = null; this.emit(record); if (!this.session) { try { this.session = rcp.createSession(); } catch (_) { throw new MizarResumableDownloadError('NETWORK_ERROR'); } } const current = attempt;
        request.configuration = { transfer: { autoRedirect: false, timeout: { connectMs: record.timeout, transferMs: record.timeout } }, processing: { validateResponse: (_response: rcp.Response): boolean => true }, tracing: { httpEventsHandler: {
          onStatusCodeReceive: (status: number): void => { if (!this.active(current)) return; try { if (!Number.isInteger(status) || status < 200 || current.status !== undefined && current.status !== status) throw new MizarResumableDownloadError('NETWORK_ERROR'); current.status = status; this.validateResponse(current); } catch (error) { this.stop(current, 'failure', failure(error as Error)); } },
          onHeaderReceive: (headers: rcp.ResponseHeaders): void => { if (!this.active(current)) return; try { const value = this.headers(headers); if (current.headers !== undefined && JSON.stringify(current.headers) !== JSON.stringify(value)) throw new MizarResumableDownloadError('NETWORK_ERROR'); current.headers = value; this.validateResponse(current); } catch (error) { this.stop(current, 'failure', failure(error as Error)); } },
          onDataReceive: (chunk: ArrayBuffer): number => this.receive(current, chunk)
        } } };
        current.timer = setTimeout((): void => this.stop(current, 'failure', new MizarResumableDownloadError('TIMEOUT')), record.timeout);
        try { this.session.fetch(request).then((response: rcp.Response): void => { void this.finish(current, response); }, (error: Error): void => { void this.finish(current, undefined, error); }); }
        catch (_) { if (current.timer !== -1) clearTimeout(current.timer); throw new MizarResumableDownloadError('NETWORK_ERROR'); }
      } catch (error) {
        if (attempt) { this.budget.release(attempt); try { this.close(attempt, false); } catch (_) { record.stranded = attempt; } record.attempt = undefined; }
        const failed = error instanceof MizarResumableDownloadError ? error : new MizarResumableDownloadError('MEDIA_ERROR'); record.state = 'failed'; record.error = failed.code; try { this.cleanup(record); } catch (_) { record.error = 'MEDIA_ERROR'; } this.emit(record); reject(new MizarResumableDownloadError(record.error));
      }
    });
  }
  private finishCheckpointClaim(record:DownloadRecord,success:boolean):Promise<void>{
    if(!record.checkpointClaim)return Promise.resolve();if(record.checkpointCleanup)return record.checkpointCleanup;
    const old=record.checkpointClaim,store=this.checkpoints;if(!store)return Promise.reject(new MizarResumableDownloadError('UNSUPPORTED'));
    const args:CheckpointWire={namespace:old.namespace,requestId:'checkpoint-retire-'+util.generateRandomUUID(false),timeout:120000};
    record.checkpointCleanup=(async ():Promise<void>=>{
      let work:CheckpointWork|undefined;
      try{work=store.begin(args,true);work.retainer=this;record.checkpointWork=work;const handle=await store.read(work,old.token!);if(!handle||handle.record.state!=='claimed'||handle.record.claimOwnerId!==this.directory.slice(this.directory.lastIndexOf('/')+1).toLowerCase()||handle.record.claimResourceId!==record.resource)throw new MizarResumableDownloadError('STORAGE_ERROR');if(success)await store.release(work,handle);else await store.restoreClaim(work,handle);if(!store.finish(work))return await new Promise<void>(()=>{});record.checkpointWork=undefined;record.checkpointClaim=undefined;}
      catch(_){if(work){work.unknown=true;return await new Promise<void>(()=>{});}throw new MizarResumableDownloadError('RESOURCE_EXHAUSTED');}
    })();return record.checkpointCleanup;
  }
  async invokeCheckpoint(action:string,json:string):Promise<Object|null>{
    const store=this.checkpoints;if(!store||!MizarResumableDownload.checkpointOperations.includes(action))throw new MizarResumableDownloadError('UNSUPPORTED');
    let args:CheckpointWire;try{if(typeof json!=='string'||json.length>65536)throw new Error();args=JSON.parse(json) as CheckpointWire;const fields=action==='getDownloadCheckpointCapabilities'?['namespace','requestId','timeout']:action==='saveDownloadCheckpoint'?['namespace','requestId','timeout','bindingId','ttlMs','taskId']:action==='restoreDownloadCheckpoint'?['namespace','requestId','timeout','token','bindingId','request','refreshCredentials','taskId']:action==='releaseDownloadCheckpoint'?['namespace','requestId','timeout','token']:['namespace','requestId'];if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==fields.length||Object.keys(args).some((name:string):boolean=>!fields.includes(name)))throw new Error();}catch(_){throw new MizarResumableDownloadError('INVALID_ARGUMENT');}
    if(action==='cancelDownloadCheckpointOperation'){if(typeof args.namespace!=='string'||typeof args.requestId!=='string')throw new MizarResumableDownloadError('INVALID_ARGUMENT');const cancelled:CheckpointCancelReceipt={requested:store.cancel(args.namespace,args.requestId)};return cancelled;}
    if(this.disposed&&action!=='releaseDownloadCheckpoint')throw new MizarResumableDownloadError('CANCELLED');
    let source:DownloadRecord|undefined,fresh:DownloadRecord|undefined,work:CheckpointWork|undefined,oldRetired=false,budgeted=false,installed=false;
    try{
      if(action==='saveDownloadCheckpoint'){
        source=this.records.get(args.taskId!);if(!source||source.released||source.controlling||source.attempt||source.stranded||source.checkpointWork||source.checkpointClaim||source.state!=='paused'||!source.loaded||source.total===null||source.total<=source.loaded||source.etag===null)throw new MizarResumableDownloadError('INVALID_ARGUMENT');this.readJournal(source);
      }
      if(action==='restoreDownloadCheckpoint'){
        if(typeof args.refreshCredentials!=='boolean'||typeof args.taskId!=='string'||this.records.has(args.taskId)||this.records.size>=32||!args.request||Object.keys(args.request).length!==5||Object.keys(args.request).some((key:string):boolean=>!['url','headers','timeout','maxBytes','allowInsecureLocalhost'].includes(key)))throw new MizarResumableDownloadError('INVALID_ARGUMENT');
        const draft:DownloadArgs={taskId:args.taskId,url:args.request.url,headers:args.request.headers,timeout:args.request.timeout,maxBytes:args.request.maxBytes,allowInsecureLocalhost:args.request.allowInsecureLocalhost};fresh=new DownloadRecord(this.validate('runDownloadTask',JSON.stringify(draft)));fresh.resource=util.generateRandomUUID(false).toLowerCase();const prefix=`${this.directory}/mizar-transfer-${fresh.resource}`;fresh.part=prefix+'.part';fresh.journal=prefix+'.resume';fresh.stage=prefix+'.stage';fresh.destination=prefix+'.bin';
      }
      work=store.begin(args,this.disposed);work.retainer=this;if(!this.budget.acquire(work))throw new MizarResumableDownloadError('RESOURCE_EXHAUSTED');budgeted=true;if(source){source.controlling=true;source.checkpointWork=work;}
      store.check(work);
      if(action==='getDownloadCheckpointCapabilities'){const receipt:CheckpointCapEnvelope={requestId:args.requestId,capabilities:await store.capabilities(work)};return receipt;}
      if(action==='saveDownloadCheckpoint'){
        const original=source!;const request:CheckpointRequest={url:original.address,headers:original.headers,timeout:original.timeout,maxBytes:original.maximum,allowInsecureLocalhost:false};
        await store.prepareSave(work,args.bindingId!,args.ttlMs!,request,original.part,original.inode!,original.loaded,original.total!,original.etag!);
        this.cleanup(original);oldRetired=true;original.released=true;this.records.delete(original.id);
        const receipt:CheckpointSaveEnvelope={requestId:args.requestId,checkpoint:await store.commitSave(work)};return receipt;
      }
      if(action==='restoreDownloadCheckpoint'){
        const restored=fresh!,handle=await store.read(work,args.token!);if(!handle)throw new MizarResumableDownloadError('INVALID_ARGUMENT');const request:CheckpointRequest={url:restored.address,headers:restored.headers,timeout:restored.timeout,maxBytes:restored.maximum,allowInsecureLocalhost:args.request!.allowInsecureLocalhost};await store.verifyRestore(work,handle,args.bindingId!,request,args.refreshCredentials!);
        this.checkDirectory();for(const path of [restored.part,restored.journal,restored.stage,restored.destination])if(this.stat(path))throw new MizarResumableDownloadError('MEDIA_ERROR');if(!this.files.reserveDownload(restored.resource,restored.maximum+16384))throw new MizarResumableDownloadError('RESOURCE_EXHAUSTED');restored.reserved=true;restored.loaded=handle.record.receivedBytes;restored.total=handle.record.totalBytes;restored.etag=handle.record.strongETag;
        store.copy(work,handle.part,restored.part,restored.loaded,BigInt(handle.record.fileInode),handle.record.prefixHash);restored.inode=work.outputInode;this.saveJournal(restored);if(this.metadataHandles.size)throw new MizarResumableDownloadError('MEDIA_ERROR');
        await store.claim(work,handle,this.directory.slice(this.directory.lastIndexOf('/')+1).toLowerCase(),restored.resource);restored.checkpointClaim=handle;store.closeLease(work,handle);if(this.disposed||!this.foreground())throw new MizarResumableDownloadError('CANCELLED');restored.state='paused';this.records.set(restored.id,restored);installed=true;
        const receipt:CheckpointRestoreEnvelope={requestId:args.requestId,taskId:restored.id,snapshot:this.snapshot(restored),source:'harmony-owned-checkpoint'};return receipt;
      }
      const handle=await store.read(work,args.token!);if(!handle)throw new MizarResumableDownloadError('INVALID_ARGUMENT');if(handle.record.state==='claimed')throw new MizarResumableDownloadError('RESOURCE_EXHAUSTED');await store.release(work,handle);return null;
    }catch(error){
      if(work){
        if(action==='saveDownloadCheckpoint'&&!oldRetired&&!work.unknown){try{await store.abortFresh(work);}catch(_){work.unknown=true;}}
        if(fresh&&fresh.reserved&&!installed&&!work.unknown){try{if(work.createdOutput===fresh.part)fresh.inode=work.outputInode;this.cleanup(fresh);if(fresh.checkpointClaim)await store.restoreClaim(work,fresh.checkpointClaim);}catch(_){work.unknown=true;}}
      }
      throw error instanceof MizarCheckpointError?new MizarResumableDownloadError(error.code):error instanceof MizarResumableDownloadError?error:new MizarResumableDownloadError('STORAGE_ERROR');
    }finally{
      if(work){if(!store.finish(work))await new Promise<void>(()=>{});if(budgeted)this.budget.release(work);if(source){source.checkpointWork=undefined;source.controlling=false;if((source.released||source.checkpointRetiring)&&!oldRetired)this.retire(source);}}
    }
  }
  private async control(record: DownloadRecord, pause: boolean): Promise<Object> {
    if (record.controlling || record.state === 'succeeded' || pause && (record.state !== 'running' || !this.snapshot(record).canResume || !record.attempt)) throw new MizarResumableDownloadError('INVALID_ARGUMENT');
    record.controlling = true;
    try {
      if (record.attempt) { const attempt = record.attempt; this.stop(attempt, pause ? 'pause' : 'cancel'); await attempt.stopped; }
      else if (!pause) { this.cleanup(record);if(record.checkpointClaim)await this.finishCheckpointClaim(record,false); record.state = 'cancelled'; record.error = 'CANCELLED'; this.emit(record); }
      if (record.state !== (pause ? 'paused' : 'cancelled')) throw new MizarResumableDownloadError(record.error ?? 'MEDIA_ERROR'); return this.snapshot(record);
    } catch (error) { if (error instanceof MizarResumableDownloadError) throw error; record.state = 'failed'; record.error = 'MEDIA_ERROR'; this.emit(record); throw new MizarResumableDownloadError('MEDIA_ERROR'); }
    finally { record.controlling = false; }
  }
  async invoke(action: string, json: string): Promise<Object | null> {
    const args = this.validate(action, json); if (this.disposed&&action!=='releaseDownloadTask') throw new MizarResumableDownloadError('CANCELLED');
    let record = this.records.get(args.taskId);
    if (action === 'runDownloadTask') { if (record || this.records.size >= 32) throw new MizarResumableDownloadError(record ? 'INVALID_ARGUMENT' : 'RESOURCE_EXHAUSTED'); if (!this.foreground()) throw new MizarResumableDownloadError('CANCELLED'); record = new DownloadRecord(args); this.records.set(record.id, record); return this.start(record, false); }
    if (!record) { if (action === 'releaseDownloadTask') return null; throw new MizarResumableDownloadError('INVALID_ARGUMENT'); }
    if (action === 'resumeDownloadTask') return this.start(record, true);
    if (action === 'releaseDownloadTask') {
      const checkpointPending=record.checkpointWork;record.released = true;if(checkpointPending){this.retire(record);await checkpointPending.settled;}if (record.state === 'succeeded') { if(this.records.get(record.id)===record)this.records.delete(record.id); return null; }
      const attempt = record.attempt; this.retire(record); if (attempt) await attempt.stopped;
      try { this.cleanup(record); } catch (_) { throw new MizarResumableDownloadError('MEDIA_ERROR'); }
      if(record.checkpointClaim)await this.finishCheckpointClaim(record,false);if(this.records.get(record.id)===record)this.records.delete(record.id); return null;
    }
    return this.control(record, action === 'pauseDownloadTask');
  }
  private retire(record: DownloadRecord): void {
    if(record.checkpointWork){record.checkpointRetiring=true;record.checkpointWork.cancelled=true;return;}
    if (record.state === 'succeeded') { if (record.released) this.records.delete(record.id); return; }
    const attempt = record.attempt;
    if (attempt) {
      if (attempt.stopping === 'pause') attempt.stopping = 'cancel'; else this.stop(attempt, 'cancel');
      void attempt.stopped.then((): void => { try { this.cleanup(record); if (record.released) this.records.delete(record.id); } catch (_) { /* Retain exact physical cleanup obligation. */ } });
    } else { try { this.cleanup(record);if(record.checkpointClaim){void this.finishCheckpointClaim(record,false).then(():void=>{record.state='cancelled';record.error='CANCELLED';this.emit(record);if(record.released)this.records.delete(record.id);}).catch(():void=>{});return;} record.state = 'cancelled'; record.error = 'CANCELLED'; this.emit(record); if (record.released) this.records.delete(record.id); } catch (_) { record.state = 'failed'; record.error = 'MEDIA_ERROR'; this.emit(record); } }
  }
  background(): void { for (const record of this.recordsSnapshot()) this.retire(record); }
  dispose(): void { this.disposed = true;this.checkpoints?.dispose(); for (const record of this.recordsSnapshot()) { record.released = true; this.retire(record); } if (!this.recordsSnapshot().some((record: DownloadRecord): boolean => record.attempt !== undefined)) { try { this.session?.close(); } catch (_) {} } }
}
