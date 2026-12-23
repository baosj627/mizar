import type { VideoPlayerState } from '../../core/src/video-player.ts';
/** UI/backend-private. The same injected Taro runtime owns the surface and files. */
export interface TaroVideoSurface {
  mount(input: { requestId: string; src: string; autoplay: boolean; muted?: boolean; loop?: boolean; objectFit?: string }): Promise<VideoPlayerState>;
  control(command: string, value?: number | boolean | string): Promise<VideoPlayerState>;
  detach(): Promise<void>;
  stopped?: () => void;
}
const surfaces = new WeakMap<object, Map<string, TaroVideoSurface>>();
export function registerTaroVideoSurface(runtime: object, viewId: string, surface: TaroVideoSurface) {
  let views = surfaces.get(runtime); if (!views) { views = new Map(); surfaces.set(runtime, views); }
  if (views.has(viewId)) throw new Error('Video surface token is already mounted');
  views.set(viewId, surface);
  return () => { if (views?.get(viewId) !== surface) return; views.delete(viewId); if (!views.size) surfaces.delete(runtime); surface.stopped?.(); };
}
export function getTaroVideoSurface(runtime: object, viewId: string) { return surfaces.get(runtime)?.get(viewId); }
