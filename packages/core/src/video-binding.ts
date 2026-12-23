import { MizarError } from './errors.ts';
import type { createVideoPlayerAPI, VideoViewBinding, VideoViewSnapshot } from './video-player.ts';
let registry: ReturnType<typeof createVideoPlayerAPI> | undefined;
/** Bootstrap/UI-private. Business controls remain mz.createVideoContext. */
export function setVideoRegistry(value: ReturnType<typeof createVideoPlayerAPI> | undefined) { registry = value; }
export function bindVideoView(videoId: string | undefined, listener: (value: VideoViewSnapshot) => void): VideoViewBinding {
  if (!registry) throw new MizarError('NOT_INITIALIZED', 'Configure Mizar before mounting MzVideo');
  return registry.bind(videoId, listener);
}
