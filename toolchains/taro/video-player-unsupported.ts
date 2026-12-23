import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
import type { VideoPlayerOptions, VideoPlayerState, VideoPlayerContext, VideoPlayerPort, VideoPlayerOwner, VideoCapabilities, VideoViewSnapshot, VideoViewBinding } from '../../packages/core/src/video-player.ts';
export type { VideoPlayerOptions, VideoPlayerState, VideoPlayerContext, VideoPlayerPort, VideoPlayerOwner, VideoCapabilities, VideoViewSnapshot, VideoViewBinding } from '../../packages/core/src/video-player.ts';
const failure = (code: MizarError['code']) => new MizarError(code, 'Owned video player operation did not complete');
export function videoPlayerOptions(input: VideoPlayerOptions) {
  let raw: Record<string, unknown>; try { raw = sandboxFields(input, ['fileId', 'autoplay', 'videoId']); } catch { throw failure('INVALID_ARGUMENT'); }
  if (typeof raw.fileId !== 'string' || !/^[A-Za-z0-9_.:-]{1,256}$/.test(raw.fileId) || raw.autoplay !== undefined && typeof raw.autoplay !== 'boolean' || raw.videoId !== undefined && (typeof raw.videoId !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(raw.videoId))) throw failure('INVALID_ARGUMENT');
  return { fileId: raw.fileId, autoplay: raw.autoplay === true, ...(raw.videoId === undefined ? {} : { videoId: raw.videoId as string }) };
}
export function videoPlayerState(_input: unknown): VideoPlayerState { throw failure('UNSUPPORTED'); }
/** No official mini-program provider is connected to this owned full-screen
 * player protocol. Keep mz creation/options; do not ship App/DOM close queues. */
export function createVideoPlayerAPI(_port: VideoPlayerPort | undefined, assertActive: () => void, ownerSource?: () => VideoPlayerOwner | undefined) {
  let disposed = false;
  const active = () => { assertActive(); if (disposed) throw failure('CANCELLED'); };
  return {
    getVideoCapabilities(): VideoCapabilities { active(); return { fullScreen: false, embedded: false, embeddedFullscreen: false, maxPlayers: 1, maxBytes: 52428800 }; },
    bind(videoId: string, listener: (value: VideoViewSnapshot) => void): VideoViewBinding { active(); if (typeof videoId !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(videoId) || typeof listener !== 'function') throw failure('INVALID_ARGUMENT'); throw failure('UNSUPPORTED'); },
    async createVideoContext(input: VideoPlayerOptions): Promise<VideoPlayerContext> {
      active(); videoPlayerOptions(input);
      const owner = ownerSource?.(); if (owner && !owner.active()) throw failure('CANCELLED');
      throw failure('UNSUPPORTED');
    },
    dispose() { disposed = true; },
  };
}
