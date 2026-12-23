import { MizarError } from '../../core/src/errors.ts';
import { videoProcessingOperations, videoFileId, validateVideoInfo, validateProcessedVideo } from '../../core/src/video-processing.ts';
import type { VideoProcessingPort, VideoProcessingInput } from '../../core/src/video-processing.ts';
import type { MizarRuntimeBridge, RuntimeReply } from './shared.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
// Cancellation ends caller waiting, never retires an encoder's actual lease.
const actual = new Set<object>();
export function createLynxVideoProcessing(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, owned: Set<string>): VideoProcessingPort & { dispose(): void } {
  let disposed = false, sequence = 0; const pending = new Map<string, () => void>();
  const generation = `vproc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Video processing adapter retired'); };
  const available = (op: string) => !disposed && !!bridge?.invoke && operations.has(op) && operations.has('cancelVideoProcessing') && (op === 'getVideoInfo' || operations.has('releaseFiles'));
  const release = (ids: string[]) => new Promise<unknown>((resolve, reject) => { if (!bridge?.invoke || !operations.has('releaseFiles')) { reject(new MizarError('UNSUPPORTED', 'Managed release absent')); return; } try { bridge.invoke('releaseFiles', JSON.stringify({ ids }), packet => packet.error ? reject(new MizarError('MEDIA_ERROR', 'Managed release failed')) : resolve(packet.data)); } catch { reject(new MizarError('MEDIA_ERROR', 'Managed release threw')); } });
  const late = (value: unknown) => { const d = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'id') : undefined; if (d && 'value' in d && videoFileId(d.value) && !owned.has(d.value)) void release([d.value]).catch(() => {}); };
  async function run(operation: typeof videoProcessingOperations[number], input: VideoProcessingInput) {
    active(); if (!owned.has(input.fileId)) throw new MizarError('INVALID_ARGUMENT', 'Video source must be owned by this runtime');
    const deadline = Date.now() + input.timeout;
    let timer: ReturnType<typeof setTimeout> | undefined, abortReady: (() => void) | undefined;
    try { await Promise.race([ready, new Promise<void>((_, reject) => { abortReady = () => reject(new MizarError('CANCELLED', 'Video readiness cancelled')); input.signal?.addEventListener('abort', abortReady, { once: true }); if (input.signal?.aborted) abortReady(); timer = setTimeout(() => reject(new MizarError('TIMEOUT', 'Video readiness exceeded budget')), input.timeout); })]); }
    finally { if (timer) clearTimeout(timer); if (abortReady) input.signal?.removeEventListener('abort', abortReady); }
    active(); if (!available(operation)) throw new MizarError('UNSUPPORTED', 'Actual video processor/cleanup not registered'); if (input.signal?.aborted) throw new MizarError('CANCELLED', 'Video owner cancelled'); if (!owned.has(input.fileId)) throw new MizarError('CANCELLED', 'Video source retired'); if (pending.size || actual.size >= 8) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual video work remains charged');
    const requestId = `${generation}-${++sequence}`, token = {}; actual.add(token);
    return new Promise<unknown>((resolve, reject) => {
      let terminal = false, completed = false;
      const clear = () => { if (timer) clearTimeout(timer); input.signal?.removeEventListener('abort', abort); };
      const cancelNative = () => { try { bridge!.invoke!('cancelVideoProcessing', JSON.stringify({ requestId }), () => {}); } catch {} };
      const abort = () => { if (terminal) return; terminal = true; clear(); cancelNative(); reject(new MizarError(disposed || input.signal?.aborted ? 'CANCELLED' : 'TIMEOUT', 'Video wait ended; actual encoder cleanup remains owned')); };
      pending.set(requestId, abort); input.signal?.addEventListener('abort', abort, { once: true }); timer = setTimeout(abort, Math.max(1, deadline - Date.now())); if (input.signal?.aborted) { abort(); pending.delete(requestId); actual.delete(token); return; }
      const callback = (packet: RuntimeReply) => {
        if (completed) return; completed = true; pending.delete(requestId); actual.delete(token); clear();
        try { const p = sandboxFields(packet, ['data', 'error']); if (p.error) { const e = sandboxFields(p.error, ['code', 'message']); const code = ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR'].includes(e.code as string) ? e.code as 'MEDIA_ERROR' : 'MEDIA_ERROR'; throw new MizarError(code, 'Native video processor did not complete'); } if (!Object.prototype.hasOwnProperty.call(p, 'data')) throw new MizarError('MEDIA_ERROR', 'Missing video receipt'); if (terminal || disposed || input.signal?.aborted || !owned.has(input.fileId)) { if (operation !== 'getVideoInfo') late(p.data); if (!terminal) { terminal = true; reject(new MizarError('CANCELLED', 'Video owner retired')); } return; }
          const value = operation === 'getVideoInfo' ? validateVideoInfo(p.data) : validateProcessedVideo(p.data, operation === 'getVideoThumbnail'); if (operation !== 'getVideoInfo') { const id = (value as { id: string }).id; if (id === input.fileId || owned.has(id)) throw new MizarError('MEDIA_ERROR', 'Video export must have a new owner'); owned.add(id); } terminal = true; resolve(value);
        } catch (error) { if (operation !== 'getVideoInfo') late(packet.data); if (!terminal) { terminal = true; reject(error); } }
      };
      try { const { signal: _signal, ...wire } = input; bridge!.invoke!(operation, JSON.stringify({ ...wire, requestId, timeout: Math.max(1, deadline - Date.now()) }), callback); }
      catch { // Dispatch may have started work; keep actual callback ownership.
        if (!terminal) { terminal = true; clear(); cancelNative(); reject(new MizarError('MEDIA_ERROR', 'Video dispatch threw; completion unknown')); }
      }
    });
  }
  return { prepare: () => ready, capabilities: () => Object.fromEntries(videoProcessingOperations.map(op => [op, available(op)])) as ReturnType<VideoProcessingPort['capabilities']>, getVideoInfo: input => run('getVideoInfo', input), getVideoThumbnail: input => run('getVideoThumbnail', input), compressVideo: input => run('compressVideo', input), releaseFiles: async ({ ids }) => { const value = await release(ids); if (value === null) ids.forEach(id => owned.delete(id)); return value; }, dispose() { if (disposed) return; disposed = true; for (const cancel of pending.values()) cancel(); } };
}
