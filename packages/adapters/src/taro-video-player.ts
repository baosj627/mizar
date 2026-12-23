import { MizarError } from '../../core/src/errors.ts';
import type { VideoPlayerPort } from '../../core/src/video-player.ts';
import { getTaroVideoSurface } from './taro-video-binding.ts';
import type { TaroRuntime } from './taro.ts';

export function createTaroVideoPlayer(taro: TaroRuntime, files: { acquire(id: string): { file: { path: string; size: number }; release(): void } }): VideoPlayerPort & { dispose(): void } {
  type Session = { id: string; surface: NonNullable<ReturnType<typeof getTaroVideoSurface>>; release?: () => void; closing?: Promise<null> };
  let disposed = false, session: Session | undefined;
  const available = () => !disposed && typeof taro.createVideoContext === 'function';
  const close = (current: Session): Promise<null> => {
    if (current.closing) return current.closing;
    current.closing = (async () => { await current.surface.detach(); current.surface.stopped = undefined; current.release?.(); current.release = undefined; if (session === current) session = undefined; return null; })();
    current.closing.catch(() => { current.closing = undefined; }); return current.closing;
  };
  return {
    available, embeddedAvailable: available, embeddedFullscreenAvailable: available, fullScreenAvailable: () => false,
    async createVideoPlayer(input) {
      if (!available()) throw new MizarError('UNSUPPORTED', 'Mini-program native video is unavailable');
      if (!input.viewId) throw new MizarError('UNSUPPORTED', 'Mount MzVideo before creating a mini-program video context');
      if (session) throw new MizarError('RESOURCE_EXHAUSTED', 'Another video context owns this runtime');
      const surface = getTaroVideoSurface(taro, input.viewId); if (!surface) throw new MizarError('CANCELLED', 'Video surface is not mounted');
      const current: Session = { id: input.requestId, surface }; session = current;
      try {
        let src = input.src;
        if (input.fileId !== undefined) { const lease = files.acquire(input.fileId); current.release = lease.release; if (lease.file.size <= 0 || lease.file.size > 52428800) throw new MizarError('MEDIA_ERROR', 'Managed video exceeds the media budget'); src = lease.file.path; }
        if (!src) throw new MizarError('INVALID_ARGUMENT', 'A video source is required');
        surface.stopped = () => { void close(current).catch(() => {}); };
        const state = await surface.mount({ ...input, src });
        if (disposed || session !== current || current.closing) throw new MizarError('CANCELLED', 'Video context retired while preparing');
        return state;
      } catch (error) { void close(current).catch(() => {}); throw error; }
    },
    async controlVideoPlayer(input) { const current = session; if (disposed || !current || current.id !== input.requestId || current.closing) throw new MizarError('CANCELLED', 'Video context is inactive'); return current.surface.control(input.command, input.value); },
    closeVideoPlayer(input) { const current = session; return current?.id === input.requestId ? close(current) : Promise.resolve(null); },
    dispose() { disposed = true; if (session) void close(session).catch(() => {}); },
  };
}
