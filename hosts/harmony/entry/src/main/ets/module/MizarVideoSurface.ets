import { IContext } from '@lynx/lynx';
export interface VideoSurfacePort {
  invalidated: (() => void) | undefined;
  ready(): Promise<string>;
  cancelWait(): void;
  configure(width: number, height: number, objectFit: string): void;
  emit(detail: Object): void;
}
export class MizarVideoSurfaceRegistry {
  private static scopes: Map<IContext, Map<string, VideoSurfacePort>> = new Map();
  static register(scope: IContext, token: string, surface: VideoSurfacePort): boolean { if (!/^[A-Za-z0-9_.:-]{1,160}$/.test(token)) return false; let map = MizarVideoSurfaceRegistry.scopes.get(scope); if (!map) { map = new Map(); MizarVideoSurfaceRegistry.scopes.set(scope, map); } const old = map.get(token); if (old && old !== surface) return false; map.set(token, surface); return true; }
  static resolve(scope: IContext, token: string): VideoSurfacePort | undefined { return MizarVideoSurfaceRegistry.scopes.get(scope)?.get(token); }
  static unregister(scope: IContext, token: string, surface: VideoSurfacePort): void { const map = MizarVideoSurfaceRegistry.scopes.get(scope); if (map?.get(token) !== surface) return; surface.cancelWait(); surface.invalidated?.(); surface.invalidated = undefined; map.delete(token); if (!map.size) MizarVideoSurfaceRegistry.scopes.delete(scope); }
}
