import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { sandboxFields, sandboxBase64Size, sandboxDecodeBytes, sandboxEncodeBytes } from './sandbox-files.mjs';
import { RESUMABLE_UPLOAD_PROTOCOL, MAX_RESUMABLE_UPLOAD_BYTES, MAX_MEMORY_RESUMABLE_UPLOAD_BYTES, snapshotResumableUploadOptions, invalid } from './resumable-upload-options.ts';
import { uploadSnapshotAvailable, prepareUploadSnapshotSource, uploadSnapshotRequestId } from './upload-snapshot.ts';
import type { UploadSnapshotPort, UploadSnapshotSource } from './upload-snapshot.ts';
export { RESUMABLE_UPLOAD_PROTOCOL, MAX_RESUMABLE_UPLOAD_BYTES, snapshotResumableUploadOptions } from './resumable-upload-options.ts';
import type { RequestOptions, RequestResponse, TransferProgress } from './types.ts';

export interface ResumableUploadCheckpoint {
  version: 1; protocol: typeof RESUMABLE_UPLOAD_PROTOCOL; endpoint: string; bindingId: string;
  uploadId: string; sha256: string; size: number; chunkBytes: number; offset: number;
}
export interface ResumableUploadOptions {
  url: string; fileId: string; bindingId: string; headers?: Record<string, string>;
  chunkBytes?: number; timeout?: number; signal?: AbortSignal; allowInsecureLocalhost?: boolean;
  checkpoint?: ResumableUploadCheckpoint; onProgress?: (progress: TransferProgress) => void;
}
export interface ResumableUploadState {
  state: 'prepared' | 'uploading' | 'paused' | 'failed' | 'completed' | 'closed';
  confirmedBytes: number; totalBytes: number; sha256: string; resumable: boolean;
}
export interface ResumableUploadResult { protocol: typeof RESUMABLE_UPLOAD_PROTOCOL; bindingId: string; size: number; sha256: string; committed: true }
export interface ResumableUploadContext {
  getState(): ResumableUploadState;
  /** Local reference only; does not persist credentials or automatically send requests. */
  getCheckpoint(): ResumableUploadCheckpoint;
  start(): Promise<ResumableUploadResult>;
  pause(): void;
  /** Explicitly probes actual remote offset before sending any more chunks. */
  resume(): Promise<ResumableUploadResult>;
  /** Local retirement, not deletion of partial data on the application server. */
  close(): void;
}
export interface ResumableUploadCapabilities { create: boolean; protocol: typeof RESUMABLE_UPLOAD_PROTOCOL; maxBytes: number; maxChunkBytes: number; maxContexts: number; background: false; requiresApplicationServer: true; source: 'owned-disk-snapshot' | 'bounded-memory'; nativeStreamingHash: boolean }
export interface ResumableUploadAPI {
  getResumableUploadCapabilities(): ResumableUploadCapabilities;
  createResumableUpload(options: ResumableUploadOptions): Promise<ResumableUploadContext>;
}
export interface ResumableUploadPort {
  available(): boolean;
  readOwned(fileId: string): Promise<unknown>;
  digest(data: ArrayBuffer): Promise<ArrayBuffer>;
  request(options: RequestOptions): Promise<RequestResponse>;
  assertActive(): void;
  development: boolean;
  snapshotPort?: UploadSnapshotPort;
}
function hex(data: ArrayBuffer): string {
  if (!(data instanceof ArrayBuffer) || data.byteLength !== 32) throw new MizarError('SYSTEM_ERROR', 'Invalid original SHA256 provider response');
  return Array.from(new Uint8Array(data), value => value.toString(16).padStart(2,'0')).join('');
}
type Snapshot = ReturnType<typeof snapshotResumableUploadOptions>;
function remoteReceipt(response: RequestResponse, manifest: { bindingId: string; size: number; sha256: string; chunkBytes: number }, uploadId: string | null) {
  if (!response || response.statusCode !== 200) throw new MizarError('NETWORK_ERROR', 'Upload protocol did not acknowledge the operation');
  let v: Record<string, unknown>;
  try { v = sandboxFields(response.data, ['protocol','bindingId','uploadId','size','sha256','chunkBytes','offset','committed']); } catch { throw new MizarError('NETWORK_ERROR', 'Invalid upload protocol receipt'); }
  if (v.protocol !== RESUMABLE_UPLOAD_PROTOCOL || v.bindingId !== manifest.bindingId || v.size !== manifest.size || v.sha256 !== manifest.sha256 || v.chunkBytes !== manifest.chunkBytes || typeof v.uploadId !== 'string' || !/^[A-Za-z0-9._:-]{1,256}$/.test(v.uploadId) || uploadId !== null && v.uploadId !== uploadId || !Number.isInteger(v.offset) || Number(v.offset) < 0 || Number(v.offset) > manifest.size || v.offset !== manifest.size && Number(v.offset) % manifest.chunkBytes !== 0 || typeof v.committed !== 'boolean' || v.committed && v.offset !== manifest.size) throw new MizarError('NETWORK_ERROR', 'Upload receipt disagrees with the exact source/session');
  return { uploadId: v.uploadId, offset: v.offset as number, committed: v.committed };
}
function notify(listener: ResumableUploadOptions['onProgress'], loaded: number, total: number) { try { Promise.resolve(listener?.({ loaded, total, progress: total ? loaded/total*100 : null })).catch(()=>{}); } catch { /* Observers cannot alter acknowledged state. */ } }

export function createResumableUploadAPI(port: ResumableUploadPort): ResumableUploadAPI & { dispose(): void } {
  let disposed = false, creating = 0;
  const contexts = new Set<ResumableUploadContext>(), creations = new Set<() => void>();
  const active = () => { port.assertActive(); if (disposed) throw new MizarError('CANCELLED','Upload owner was retired'); };
  return {
    getResumableUploadCapabilities() { active(); const disk = uploadSnapshotAvailable(port.snapshotPort); return { create: port.available(), protocol: RESUMABLE_UPLOAD_PROTOCOL, maxBytes: disk ? MAX_RESUMABLE_UPLOAD_BYTES : MAX_MEMORY_RESUMABLE_UPLOAD_BYTES, maxChunkBytes: 65536, maxContexts: 4, background: false, requiresApplicationServer: true, source: disk ? 'owned-disk-snapshot' : 'bounded-memory', nativeStreamingHash: disk }; },
    async createResumableUpload(input) {
      active(); const options = snapshotResumableUploadOptions(input, port.development);
      if (!port.available()) throw new MizarError('UNSUPPORTED','Owned bytes, original request and SHA256 providers are required');
      if (creating + contexts.size >= 4) throw new MizarError('RESOURCE_EXHAUSTED','At most four upload snapshots may be owned');
      creating++; const controller = createCancellationController(); let rejectWaiting!: (error: MizarError) => void;
      const waiting = new Promise<never>((_,reject)=>{ rejectWaiting=reject; });
      const cancel = () => { controller.abort(); rejectWaiting(new MizarError('CANCELLED','Upload snapshot was cancelled')); };
      const timer = setTimeout(()=>{ controller.abort(); rejectWaiting(new MizarError('TIMEOUT','Upload snapshot timed out')); }, options.timeout);
      creations.add(cancel); options.signal?.addEventListener('abort',cancel,{once:true});
      const current = () => { active(); if (controller.signal.aborted) throw new MizarError('CANCELLED','Upload snapshot was retired'); };
      if (options.signal?.aborted) cancel();
      const requestId = uploadSnapshotRequestId();
      const work = Promise.resolve().then(async () => {
        current(); let source: UploadSnapshotSource | undefined;
        try {
        if (uploadSnapshotAvailable(port.snapshotPort)) {
          source = await prepareUploadSnapshotSource(port.snapshotPort!, options.fileId, options.timeout, controller.signal, requestId);
        } else {
          const raw = await port.readOwned(options.fileId); current(); let bytes: ArrayBuffer;
          try { const value = sandboxFields(raw,['base64','size']); if (typeof value.base64 !== 'string' || !Number.isInteger(value.size) || Number(value.size) < 0 || Number(value.size) > MAX_MEMORY_RESUMABLE_UPLOAD_BYTES || sandboxBase64Size(value.base64) !== value.size) throw new Error(); bytes=sandboxDecodeBytes(value.base64); } catch { throw new MizarError('MEDIA_ERROR','Owned upload source did not return bounded exact bytes'); }
          const hash = hex(await port.digest(bytes)); let retained: ArrayBuffer | null = bytes;
          source = { size: bytes.byteLength, sha256: hash, async read(offset, length) { if (!retained) throw new MizarError('CANCELLED', 'Upload snapshot was retired'); return retained.slice(offset, offset + length); }, close() { if (retained) new Uint8Array(retained).fill(0); retained = null; } };
        }
        current(); const size = source.size, hash = source.sha256, manifest = { bindingId: options.bindingId, size, sha256: hash, chunkBytes: options.chunkBytes };
        if (options.checkpoint && (options.checkpoint.endpoint !== options.url || options.checkpoint.bindingId !== options.bindingId || options.checkpoint.sha256 !== hash || options.checkpoint.size !== size || options.checkpoint.chunkBytes !== options.chunkBytes)) invalid('Checkpoint must match the endpoint and current owned file bytes');
        const context = makeContext(options, source, manifest, port, active, () => contexts.delete(context));
        source = undefined;
        contexts.add(context); return context;
        } finally { if (source) await source.close(); }
      }).finally(()=>{creating--;clearTimeout(timer);creations.delete(cancel);options.signal?.removeEventListener('abort',cancel);});
      // Reservation stays occupied until the real read/digest actually settles.
      work.then(value=>{if(controller.signal.aborted)value.close();},()=>{});
      return await Promise.race([work,waiting]);
    },
    dispose() { if(disposed)return;disposed=true;for(const cancel of [...creations])cancel();for(const context of [...contexts])context.close(); },
  };
}

function makeContext(options: Snapshot, source: UploadSnapshotSource, manifest: { bindingId:string; size:number; sha256:string; chunkBytes:number }, port:ResumableUploadPort, ownerActive:()=>void, released:()=>void): ResumableUploadContext {
  let state:ResumableUploadState['state']='prepared', offset=options.checkpoint?.offset ?? 0;
  let uploadId:string|null=options.checkpoint?.uploadId ?? null, generation=0, controller:ReturnType<typeof createCancellationController>|undefined, busy=false;
  const active=()=>{ownerActive();if(state==='closed')throw new MizarError('CANCELLED','Upload context was closed');};
  const isClosed=()=>state==='closed';
  let closing = false;
  const release = () => { if (closing || busy) return; closing = true; try { const actual = source.close(); if (actual) void actual.then(released, () => { /* Unknown physical retirement keeps this owner/context slot. */ }); else released(); } catch { /* Preserve an unknown original physical lease. */ } };
  const complete=():ResumableUploadResult=>({protocol:RESUMABLE_UPLOAD_PROTOCOL,bindingId:manifest.bindingId,size:manifest.size,sha256:manifest.sha256,committed:true});
  const context:ResumableUploadContext={
    getState(){active();return {state,confirmedBytes:offset,totalBytes:manifest.size,sha256:manifest.sha256,resumable:uploadId!==null};},
    getCheckpoint(){active();if(!uploadId||busy)throw new MizarError('INVALID_ARGUMENT','Pause or finish an established upload before taking its reference');return {version:1,protocol:RESUMABLE_UPLOAD_PROTOCOL,endpoint:options.url,bindingId:manifest.bindingId,uploadId,sha256:manifest.sha256,size:manifest.size,chunkBytes:manifest.chunkBytes,offset};},
    start(){return execute(false);}, resume(){return execute(true);},
    pause(){active();if(state!=='uploading')return;generation++;state='paused';controller?.abort();},
    close(){if(state==='closed')return;generation++;state='closed';controller?.abort();release();},
  };
  async function execute(resume:boolean):Promise<ResumableUploadResult>{
    active();if(busy)throw new MizarError('RESOURCE_EXHAUSTED','An upload operation still owns this context');
    if(state==='completed')return complete();
    if(resume?!['paused','failed','prepared'].includes(state):state!=='prepared')invalid('Start once; explicitly resume a paused or failed upload');
    if(options.signal?.aborted)throw new MizarError('CANCELLED','Upload signal is aborted');
    const own=++generation, deadline=Date.now()+options.timeout;controller=createCancellationController();const ownController=controller;
    busy=true;state='uploading';const abort=()=>{ownController.abort();};options.signal?.addEventListener('abort',abort,{once:true});
    const current=()=>{active();if(own!==generation||ownController.signal.aborted)throw new MizarError('CANCELLED','Upload was paused or cancelled');if(Date.now()>=deadline)throw new MizarError('TIMEOUT','Upload deadline exceeded');};
    const call=async(op:'probe'|'append'|'commit', extra:Record<string,unknown>={})=>{
      current(); const response=await port.request({url:options.url,method:'POST',effect:'write',headers:{...options.headers,'content-type':'application/json'},responseType:'json',timeout:Math.max(1,deadline-Date.now()),signal:ownController.signal,data:{protocol:RESUMABLE_UPLOAD_PROTOCOL,op,...manifest,uploadId,...extra}});current();return remoteReceipt(response,manifest,uploadId);
    };
    try{
      // A reference/previous ACK never substitutes for server-confirmed bytes.
      const probe=await call('probe');if(probe.offset<offset)throw new MizarError('NETWORK_ERROR','Server lost previously acknowledged upload bytes');uploadId=probe.uploadId;offset=probe.offset;notify(options.onProgress,offset,manifest.size);current();
      if(probe.committed){state='completed';return complete();}
      while(offset<manifest.size){
        current();const from=offset,end=Math.min(manifest.size,from+manifest.chunkBytes);const chunk=await source.read(from,end-from),chunkHash=hex(await port.digest(chunk));current();
        const receipt=await call('append',{offset:from,base64:sandboxEncodeBytes(chunk),chunkSha256:chunkHash});
        if(receipt.offset!==end||receipt.committed)throw new MizarError('NETWORK_ERROR','Server did not acknowledge exactly this chunk');offset=end;notify(options.onProgress,offset,manifest.size);current();
      }
      const committed=await call('commit');if(!committed.committed||committed.offset!==manifest.size)throw new MizarError('NETWORK_ERROR','Server did not commit the exact file');state='completed';return complete();
    }catch(error){if(!['closed','paused'].includes(state))state='failed';throw normalizeMizarError(error,'NETWORK_ERROR','resumableUpload');}
    finally{options.signal?.removeEventListener('abort',abort);if(controller===ownController)controller=undefined;busy=false;if(isClosed())release();}
  }
  return context;
}
