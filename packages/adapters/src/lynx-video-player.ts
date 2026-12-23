import { MizarError } from '../../core/src/errors.ts';
import type { VideoPlayerPort } from '../../core/src/video-player.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
export function createLynxVideoPlayer(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, owned: Set<string>): VideoPlayerPort & { dispose(): void } {
  const caller = bridge ? createBridgeCaller(bridge, 30000) : undefined;
  const ids = new Set<string>(); let disposed = false;
  const available = () => !disposed && !!caller && ['createVideoPlayer', 'controlVideoPlayer', 'closeVideoPlayer'].every(operation => operations.has(operation));
  const detachedClose = (requestId: string) => { try { bridge?.invoke?.('closeVideoPlayer', JSON.stringify({ requestId }), reply => { if (!reply?.error && reply?.data === null) ids.delete(requestId); }); } catch { /* An unacknowledged native owner remains charged. */ } };
  async function invoke(operation: string, payload: { requestId: string } & object): Promise<unknown> {
    await ready; if (disposed) throw new MizarError('CANCELLED', 'Video adapter retired'); if (!available()) throw new MizarError('UNSUPPORTED', 'Host has no owned video player');
    try { return await caller!.call('invoke', [operation, JSON.stringify(payload)], operation === 'createVideoPlayer' ? 35000 : 15000, () => detachedClose(payload.requestId)); }
    catch (error) { detachedClose(payload.requestId); throw error; }
  }
  return {
    prepare: () => ready, available, embeddedAvailable: () => available() && operations.has('embeddedVideoPlayer'),
    embeddedFullscreenAvailable: () => available() && operations.has('embeddedVideoPlayer') && operations.has('videoEmbeddedFullscreen'),
    async createVideoPlayer(input) { await ready; if (input.src !== undefined && !operations.has('remoteVideoPlayer')) throw new MizarError('UNSUPPORTED', 'This host has no remote video player'); if (input.fileId !== undefined && !owned.has(input.fileId)) throw new MizarError('INVALID_ARGUMENT', 'Video must be owned by this runtime'); ids.add(input.requestId); return invoke('createVideoPlayer', input); },
    controlVideoPlayer: input => invoke('controlVideoPlayer', input),
    async closeVideoPlayer(input) { // Cleanup has an independent caller: retirement cannot fake a physical close ACK.
      await ready; if (!bridge?.invoke || !operations.has('closeVideoPlayer')) throw new MizarError('UNSUPPORTED', 'Native video cleanup is absent');
      const cleanup = createBridgeCaller(bridge, 120000);
      try { const value = await cleanup.call('invoke', ['closeVideoPlayer', JSON.stringify(input)], 120000, result => { if (result === null) ids.delete(input.requestId); }); if (value === null) ids.delete(input.requestId); return value; }
      finally { cleanup.dispose(); }
    },
    dispose() { if (disposed) return; disposed = true; caller?.dispose(); for (const id of [...ids]) detachedClose(id); },
  };
}
