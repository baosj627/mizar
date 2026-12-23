import { MizarError, normalizeMizarError } from './errors.ts';
import { downloadOptions, MAX_TRANSFER_BYTES, transferResult } from './transfer.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { serializePortableJson } from './portable-json.ts';
import type { DownloadFileOptions, DownloadFileResult, MizarErrorCode } from './types.ts';
import type { DownloadCheckpointSaver, DownloadCheckpointTaskOwner, RestoredDownloadTaskConstructor, SaveDownloadCheckpointOptions, SaveDownloadCheckpointWire, DownloadCheckpointReceipt } from './download-checkpoint.ts';
export interface DownloadTaskSnapshot {
  state: 'idle'|'running'|'paused'|'succeeded'|'cancelled'|'failed';
  receivedBytes: number; totalBytes: number|null; canResume: boolean; errorCode: MizarErrorCode|null;
}
export interface DownloadTask {
  run(): Promise<DownloadFileResult>;
  resume(): Promise<DownloadFileResult>;
  pause(): Promise<void>;
  cancel(): Promise<void>;
  getState(): DownloadTaskSnapshot;
  onStateChange(callback: (value: DownloadTaskSnapshot) => void|Promise<void>): () => void;
  saveCheckpoint(options: SaveDownloadCheckpointOptions): Promise<DownloadCheckpointReceipt>;
  dispose(): void;
}
export interface DownloadTaskSession {
  run(): Promise<DownloadFileResult>; resume(): Promise<DownloadFileResult>;
  pause(): Promise<DownloadTaskSnapshot>; cancel(): Promise<DownloadTaskSnapshot>; dispose(): void;
  saveCheckpoint?(wire: SaveDownloadCheckpointWire): Promise<unknown>;
}
export interface DownloadTaskPort { createDownloadTask?(input: DownloadFileOptions, publish: (value: DownloadTaskSnapshot) => void): DownloadTaskSession; releaseFiles?(options: { ids: string[] }): Promise<void> }
const idle = (): DownloadTaskSnapshot => ({ state: 'idle', receivedBytes: 0, totalBytes: null, canResume: false, errorCode: null });
const bad = (message = 'Invalid download task data') => new MizarError('INVALID_ARGUMENT', message, { operation: 'createDownloadTask' });
/** Same-runtime only. Does not adopt arbitrary paths, task IDs, old journals or credentials. */
export function normalizeDownloadTaskOptions(input: DownloadFileOptions): DownloadFileOptions {
  let value: Record<string, unknown>; try { value = sandboxFields(input, ['url','headers','timeout','maxBytes','signal','onProgress','allowInsecureLocalhost']); } catch { throw bad(); }
  const raw = value.headers === undefined ? {} : JSON.parse(serializePortableJson(value.headers, { bytes: 16384, nodes: 256, depth: 2, operation: 'createDownloadTask' }));
  if (Object.keys(raw).some(name => ['range','if-range','accept-encoding'].includes(name.toLowerCase()))) throw bad('Resume consistency headers are transport-owned');
  // 可恢复任务有独立的检查点预算，不继承普通 downloadFile 的默认不限大小。
  const maxBytes = value.maxBytes === undefined ? MAX_TRANSFER_BYTES : value.maxBytes;
  if (typeof maxBytes !== 'number' || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_TRANSFER_BYTES) throw bad('Download task maxBytes must be 1..52428800');
  const options = downloadOptions({ ...value, maxBytes, headers: raw } as DownloadFileOptions);
  return Object.freeze({ ...options, headers: Object.freeze({ ...options.headers }) });
}
export function downloadTaskSnapshot(input: unknown, maximum: number): DownloadTaskSnapshot {
  let value: Record<string, unknown>; try { value = sandboxFields(input, ['state','receivedBytes','totalBytes','canResume','errorCode']); } catch { throw new MizarError('NETWORK_ERROR', 'Invalid download task receipt'); }
  const states = ['idle','running','paused','succeeded','cancelled','failed'];
  if (!states.includes(value.state as string) || !Number.isSafeInteger(value.receivedBytes) || (value.receivedBytes as number) < 0 || (value.receivedBytes as number) > maximum
    || !(value.totalBytes === null || Number.isSafeInteger(value.totalBytes) && (value.totalBytes as number) >= (value.receivedBytes as number) && (value.totalBytes as number) <= maximum)
    || typeof value.canResume !== 'boolean' || value.canResume && !['paused','running'].includes(value.state as string)
    || !(value.errorCode === null || typeof value.errorCode === 'string' && ['CANCELLED','NETWORK_ERROR','TIMEOUT','MEDIA_ERROR','RESOURCE_EXHAUSTED','SYSTEM_ERROR'].includes(value.errorCode))
    || ['idle','running','paused','succeeded'].includes(value.state as string) && value.errorCode !== null) throw new MizarError('NETWORK_ERROR', 'Invalid download task state or byte receipt');
  return { state: value.state as DownloadTaskSnapshot['state'], receivedBytes: value.receivedBytes as number, totalBytes: value.totalBytes as number|null, canResume: value.canResume, errorCode: value.errorCode as MizarErrorCode|null };
}
export function createDownloadTaskAPI(source: { port?: DownloadTaskPort; declared?: () => boolean; development?: boolean }) {
  let disposed = false; const tasks = new Set<DownloadTask>();
  let checkpointSaver: DownloadCheckpointSaver | undefined;
  const available = () => !disposed && typeof source.port?.createDownloadTask === 'function' && source.declared?.() === true;
  const api = {
    getCapabilities: () => ({ pause: available(), resume: available() }),
    setCheckpointSaver(saver: DownloadCheckpointSaver) { checkpointSaver = saver; },
    restoreFromSession: ((options, sessionFactory, initial) => api.createDownloadTask(options, sessionFactory, initial)) as RestoredDownloadTaskConstructor,
    createDownloadTask(input: DownloadFileOptions, sessionFactory?: (publish: (value: DownloadTaskSnapshot) => void) => DownloadTaskSession, initial?: DownloadTaskSnapshot): DownloadTask {
      if (disposed) throw new MizarError('CANCELLED', 'Download task factory was disposed');
      const options = normalizeDownloadTaskOptions(input);
      if (options.allowInsecureLocalhost && !source.development) throw bad('Local HTTP requires explicitly configured development mode');
      if (!sessionFactory && typeof source.port?.createDownloadTask !== 'function') throw new MizarError('UNSUPPORTED', 'Owned resumable downloads are unavailable');
      if (tasks.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Release unused download task handles');
      let retired = false, state = initial ? downloadTaskSnapshot(initial, options.maxBytes!) : idle(), executing = false, controlling = false, generation = 0;
      if (initial && (state.state !== 'paused' || !state.canResume || !state.receivedBytes || state.totalBytes === null)) throw new MizarError('NETWORK_ERROR', 'Restored download is not an actual paused partial');
      const listeners = new Set<(value: DownloadTaskSnapshot) => unknown>(), cancellations = new Set<(error: MizarError) => void>();
      const active = () => { if (retired || disposed) throw new MizarError('CANCELLED', 'Download task owner was disposed'); };
      const publish = (input: DownloadTaskSnapshot) => {
        if (retired || disposed) return;
        const next = downloadTaskSnapshot(input, options.maxBytes!);
        if (['succeeded','cancelled'].includes(state.state)) return;
        if (state.state === 'idle' && next.state === 'paused') throw new MizarError('NETWORK_ERROR', 'Unstarted download cannot be paused');
        if (JSON.stringify(state) === JSON.stringify(next)) return;
        state = next;
        for (const callback of [...listeners]) try { Promise.resolve(callback({ ...state })).catch(() => {}); } catch {}
        if (state.state === 'running' && options.onProgress) try { Promise.resolve(options.onProgress({ loaded: state.receivedBytes, total: state.totalBytes, progress: state.totalBytes ? state.receivedBytes / state.totalBytes * 100 : null })).catch(() => {}); } catch {}
      };
      const session = sessionFactory ? sessionFactory(publish) : source.port!.createDownloadTask!(options, publish);
      const releaseLate = (result: DownloadFileResult) => { if (typeof result?.file?.id === 'string') try { Promise.resolve(source.port?.releaseFiles?.({ ids: [result.file.id] })).catch(() => {}); } catch {} };
      async function execute(resume: boolean) {
        active(); if (executing || controlling || (resume ? state.state !== 'paused' || !state.canResume : state.state !== 'idle')) throw bad('Download task cannot start in its current state');
        executing = true; const ticket = ++generation;
        return new Promise<DownloadFileResult>((resolve, reject) => {
          const fail = (error: MizarError) => { cancellations.delete(fail); if (ticket === generation) executing = false; reject(error); };
          cancellations.add(fail);
          Promise.resolve().then(() => { active(); return resume ? session.resume() : session.run(); }).then(value => {
            if (retired || disposed || ticket !== generation) { releaseLate(value); return; }
            try {
              const result = transferResult(value, true); if (result.file.size > options.maxBytes! || state.state !== 'succeeded' || state.receivedBytes !== result.file.size) throw new MizarError('NETWORK_ERROR', 'Download completion disagrees with its committed state');
              cancellations.delete(fail); executing = false; resolve(result);
            } catch (error) { releaseLate(value); fail(normalizeMizarError(error, 'NETWORK_ERROR', 'downloadTask.run')); }
          }, error => { if (retired || disposed || ticket !== generation) return; fail(normalizeMizarError(error, 'NETWORK_ERROR', 'downloadTask.run')); });
        });
      }
      async function control(cancel: boolean) {
        active(); if (controlling) throw bad('A download task control is already pending');
        if (state.state === 'cancelled' && cancel) return;
        if (state.state === 'succeeded' || !cancel && (state.state !== 'running' || !executing)) throw bad('Download task cannot be controlled in its current state');
        controlling = true;
        try {
          const receipt = downloadTaskSnapshot(await (cancel ? session.cancel() : session.pause()), options.maxBytes!); active();
          if (receipt.state !== (cancel ? 'cancelled' : 'paused')) throw new MizarError('NETWORK_ERROR', 'Download control did not settle its actual native I/O');
          publish(receipt);
          generation++; executing = false;
          for (const fail of [...cancellations]) fail(new MizarError('CANCELLED', cancel ? 'Download task cancelled' : 'Download attempt paused'));
        } finally { controlling = false; }
      }
      const task: DownloadTask = {
        run: () => execute(false), resume: () => execute(true), pause: () => control(false), cancel: () => control(true),
        getState() { active(); return { ...state }; },
        saveCheckpoint(input) {
          active();
          if (executing || controlling || state.state !== 'paused' || !state.canResume) return Promise.reject(bad('Download must be actually paused before checkpointing'));
          if (!checkpointSaver) return Promise.reject(new MizarError('UNSUPPORTED', 'Protected persistent checkpoints are unavailable'));
          controlling = true;
          const owner: DownloadCheckpointTaskOwner = { assertActive: active, snapshot: () => ({ ...state }), retire: () => task.dispose(), finishPhysical: () => { controlling = false; } };
          try { return checkpointSaver(session, input, owner); } catch (cause) { controlling = false; return Promise.reject(cause); }
        },
        onStateChange(callback) { active(); if (typeof callback !== 'function') throw bad(); if (listeners.size >= 64) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many download state listeners'); listeners.add(callback); return () => listeners.delete(callback); },
        dispose() { if (retired) return; retired = true; generation++; for (const fail of [...cancellations]) fail(new MizarError('CANCELLED', 'Download task owner was disposed')); listeners.clear(); tasks.delete(task); try { session.dispose(); } catch {} options.signal?.removeEventListener('abort', stop); },
      };
      const stop = () => task.dispose(); options.signal?.addEventListener('abort', stop, { once: true }); tasks.add(task); if (options.signal?.aborted) task.dispose();
      return task;
    },
    dispose() { if (disposed) return; disposed = true; for (const task of [...tasks]) task.dispose(); },
  };
  return api;
}
