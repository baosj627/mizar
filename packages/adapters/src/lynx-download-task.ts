import { MizarError } from '../../core/src/errors.ts';
import { normalizeDownloadTaskOptions, downloadTaskSnapshot } from '../../core/src/download-task.ts';
import type { DownloadTaskSession, DownloadTaskSnapshot } from '../../core/src/download-task.ts';
import type { DownloadFileOptions, DownloadFileResult } from '../../core/src/types.ts';
import { transferResult } from '../../core/src/transfer.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import type { SaveDownloadCheckpointWire, RestoredDownloadCheckpoint, DownloadCheckpointCapabilities } from '../../core/src/download-checkpoint.ts';
export interface LynxDownloadCheckpointCalls { save(taskId: string, wire: SaveDownloadCheckpointWire): Promise<unknown>; closeRestored(taskId: string): Promise<null> }
let ownerSequence = 0;
export function createLynxDownloadTasks(bridge: MizarRuntimeBridge|null|undefined, events: RuntimeEventEmitter|null|undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>) {
  const owner = `download-${Date.now().toString(36)}-${++ownerSequence}-${Math.random().toString(36).slice(2)}`;
  const records = new Set<() => void>(); let sequence = 0, disposed = false;
  let checkpointCalls: LynxDownloadCheckpointCalls | undefined;
  const required = ['runDownloadTask','resumeDownloadTask','pauseDownloadTask','cancelDownloadTask','releaseDownloadTask','releaseFiles'];
  const available = () => !disposed && required.every(name => operations.has(name)) && !!bridge?.invoke && !!events?.addListener && !!events.removeListener;
  const detached = (action: string, value: unknown) => { try { bridge?.invoke?.(action, JSON.stringify(value), () => {}); } catch {} };
  function createSession(input: DownloadFileOptions, taskId: string, publish: (value: DownloadTaskSnapshot) => void, restored = false): DownloadTaskSession & { closeActual(): Promise<null> } {
      const options = normalizeDownloadTaskOptions(input);
      if (disposed) throw new MizarError('CANCELLED', 'Download task adapter was disposed');
      const caller = bridge ? createBridgeCaller(bridge, 10000) : undefined;
      let closed = false, subscribed = false, submitted = restored, actualClose: Promise<null> | undefined;
      const receive = (packet?: unknown) => {
        if (closed) return; const raw = Array.isArray(packet) ? packet[0] : packet;
        const identity = raw && typeof raw === 'object' && Object.getOwnPropertyDescriptor(raw, 'taskId'); if (!identity || !('value' in identity) || identity.value !== taskId) return;
        try { const value = sandboxFields(raw, ['taskId','state','receivedBytes','totalBytes','canResume','errorCode']); const { taskId: _id, ...snapshot } = value; publish(downloadTaskSnapshot(snapshot, options.maxBytes!)); }
        catch { close(); }
      };
      const late = (value: unknown) => { const id = (value as DownloadFileResult)?.file?.id; if (typeof id === 'string') detached('releaseFiles', { ids: [id] }); };
      const detach = () => { if (closed) return; closed = true; if (subscribed) events!.removeListener('MizarDownloadTask', receive); subscribed = false; records.delete(close); caller?.dispose(); };
      const closeActual = () => actualClose ??= Promise.resolve().then(async () => { detach(); if (!submitted) return null; if (!checkpointCalls) throw new MizarError('UNSUPPORTED', 'No actual restored download closer'); return checkpointCalls.closeRestored(taskId); });
      const close = () => { if (restored) { void closeActual().catch(() => {}); return; } if (closed) return; detach(); if (submitted) detached('releaseDownloadTask', { taskId }); };
      records.add(close);
      async function invoke(action: string, download: boolean) {
        await ready; if (closed || disposed) throw new MizarError('CANCELLED', 'Download task adapter was disposed');
        if (!available()) throw new MizarError('UNSUPPORTED', 'Actual resumable download lifecycle is not declared');
        if (!subscribed) { subscribed = true; events!.addListener('MizarDownloadTask', receive); }
        if (closed) throw new MizarError('CANCELLED', 'Download task owner was retired');
        const { signal: _signal, onProgress: _callback, ...args } = options;
        const payload = action === 'runDownloadTask' ? { ...args, taskId } : { taskId };
        submitted = true;
        const result = await caller!.call('invoke', [action, JSON.stringify(payload)], download ? options.timeout! + 2000 : 10000, download ? late : () => detached('releaseDownloadTask', { taskId }));
        if (closed) { if (download) late(result); throw new MizarError('CANCELLED', 'Download task owner was retired'); }
        if (download) { const received = transferResult(result as DownloadFileResult, true); ownedFiles.add(received.file.id); return received; }
        return downloadTaskSnapshot(result, options.maxBytes!);
      }
      return { run: () => invoke('runDownloadTask', true) as Promise<DownloadFileResult>, resume: () => invoke('resumeDownloadTask', true) as Promise<DownloadFileResult>, pause: () => invoke('pauseDownloadTask', false) as Promise<DownloadTaskSnapshot>, cancel: async () => {
        if (!submitted) { close(); return { state: 'cancelled', receivedBytes: 0, totalBytes: null, canResume: false, errorCode: 'CANCELLED' }; }
        return await invoke('cancelDownloadTask', false) as DownloadTaskSnapshot;
      }, saveCheckpoint: wire => { if (closed || disposed) return Promise.reject(new MizarError('CANCELLED', 'The original paused task retired')); if (!submitted || !checkpointCalls) return Promise.reject(new MizarError('UNSUPPORTED', 'No actual protected checkpoint source')); return checkpointCalls.save(taskId, wire); }, dispose: close, closeActual };
  }
  return {
    available,
    setCheckpointCalls(calls: LynxDownloadCheckpointCalls) { checkpointCalls = calls; },
    newRestoredTaskId() { if (disposed) throw new MizarError('CANCELLED', 'The original download owner retired'); return `${owner}-${++sequence}`; },
    attachRestoredSession(input: DownloadFileOptions, taskId: string, state: DownloadTaskSnapshot, source: DownloadCheckpointCapabilities['source']): RestoredDownloadCheckpoint {
      const snapshot = downloadTaskSnapshot(state, input.maxBytes!), normalized = normalizeDownloadTaskOptions(input);
      let publisher: ((value: DownloadTaskSnapshot) => void) | undefined;
      const session = createSession(normalized, taskId, value => publisher?.(value), true);
      return { session, snapshot, source, attachPublisher(publish) { if (publisher || typeof publish !== 'function') throw new MizarError('INVALID_ARGUMENT', 'The restored publisher is already bound'); publisher = publish; }, release: session.closeActual };
    },
    createDownloadTask(input: DownloadFileOptions, publish: (value: DownloadTaskSnapshot) => void): DownloadTaskSession { return createSession(input, `${owner}-${++sequence}`, publish); },
    dispose() { if (disposed) return; disposed = true; for (const close of [...records]) close(); },
  };
}
