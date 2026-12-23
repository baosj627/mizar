import { IContext } from '@lynx/lynx';

export interface CameraStateError { code: string; message: string }
export interface CameraStateDetail { state: string; sessionId?: string; error?: CameraStateError }
export interface CameraSurface {
  ready(): Promise<string>;
  cancelWait(): void;
  configure(width: number, height: number): void;
  size(): number[];
  emit(detail: CameraStateDetail): void;
  invalidated: (() => void) | undefined;
  relayout: (() => void) | undefined;
}

/** Native-only lookup: a view token never crosses LynxContext ownership. */
export class MizarCameraRegistry {
  private static views: Map<IContext, Map<string, CameraSurface>> = new Map();
  static register(owner: IContext, token: string, surface: CameraSurface): boolean {
    let views = MizarCameraRegistry.views.get(owner);
    if (!views) { views = new Map(); MizarCameraRegistry.views.set(owner, views); }
    if (views.has(token) && views.get(token) !== surface) return false;
    views.set(token, surface); return true;
  }
  static get(owner: IContext, token: string): CameraSurface | undefined { return MizarCameraRegistry.views.get(owner)?.get(token); }
  static unregister(owner: IContext, token: string, surface: CameraSurface): void {
    const views = MizarCameraRegistry.views.get(owner);
    if (views?.get(token) !== surface) return;
    views.delete(token); if (views.size === 0) MizarCameraRegistry.views.delete(owner);
    surface.invalidated?.();
  }
  static clear(owner: IContext): void {
    const views = MizarCameraRegistry.views.get(owner);
    MizarCameraRegistry.views.delete(owner);
    if (views) for (const surface of views.values()) surface.invalidated?.();
  }
}
