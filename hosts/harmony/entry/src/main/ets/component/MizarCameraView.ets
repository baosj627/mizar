// Copyright 2026 Mizar. All rights reserved.
// Adapted from MizarCameraView's stable XComponent/CameraKit surface integration.
// Mount and property updates never request permission or start camera hardware.
import { EventHandlerArray, UIBase } from '@lynx/lynx';
import { util } from '@kit.ArkTS';
import { CameraStateDetail, CameraSurface, MizarCameraRegistry } from '../module/MizarCameraRegistry';
import { fitCameraPreview } from './MizarCameraGeometry';

@ObservedV2
class CameraLayout {
  @Trace width: number = 0;
  @Trace height: number = 0;
}

class MizarCameraSurface implements CameraSurface {
  invalidated: (() => void) | undefined = undefined;
  relayout: (() => void) | undefined = undefined;
  private surfaceId: string = ''; private foreground: boolean = true;
  private waiters: ((value: string) => void)[] = [];
  private ui: MizarCameraView;
  constructor(ui: MizarCameraView) { this.ui = ui; }
  ready(): Promise<string> {
    if (!this.foreground) return Promise.resolve('');
    if (this.surfaceId) return Promise.resolve(this.surfaceId);
    return new Promise<string>((resolve: (value: string) => void): void => { this.waiters.push(resolve); });
  }
  cancelWait(): void { const waiters = this.waiters.splice(0); for (const resolve of waiters) resolve(''); }
  size(): number[] { return [this.ui.width, this.ui.height]; }
  configure(width: number, height: number): void { this.ui.configurePreview(width, height); }
  emit(detail: CameraStateDetail): void { this.ui.emitState(detail); }
  loaded(id: string): void {
    this.surfaceId = id;
    const waiters = this.waiters.splice(0); for (const resolve of waiters) resolve(this.foreground ? id : '');
  }
  ended(): void {
    this.surfaceId = ''; this.cancelWait();
    this.invalidated?.();
  }
  background(): void { this.foreground = false; this.invalidated?.(); this.cancelWait(); }
  foregrounded(): void { this.foreground = true; } // Explicit start is required again.
}

@ComponentV2
struct CameraView {
  @Param @Require ui: MizarCameraView;
  @Param @Require state: CameraLayout;
  build() {
    Stack({ alignContent: Alignment.Center }) {
      XComponent({ id: this.ui.surfaceElementId, type: 'surface', controller: this.ui.controller })
        .width(this.state.width > 0 ? this.state.width : '100%')
        .height(this.state.height > 0 ? this.state.height : '100%')
        .onLoad((): void => { this.ui.surface.loaded(this.ui.controller.getXComponentSurfaceId()); })
        .onDestroy((): void => { this.ui.surface.ended(); })
    }
      .width('100%').height('100%')
      .backgroundColor(Color.Black)
  }
}
@Builder
function buildMizarCamera(ui: UIBase): void { CameraView({ ui: ui as MizarCameraView, state: (ui as MizarCameraView).previewLayout }); }

export class MizarCameraView extends UIBase {
  readonly controller: XComponentController = new XComponentController();
  readonly surfaceElementId: string = 'mizar-camera-' + util.generateRandomUUID(false);
  readonly surface: MizarCameraSurface = new MizarCameraSurface(this);
  readonly previewLayout: CameraLayout = new CameraLayout();
  readonly builder: WrappedBuilder<[UIBase]> = wrapBuilder<[UIBase]>(buildMizarCamera);
  private token: string = ''; private disposed: boolean = false;
  private widthVp: number = 0; private heightVp: number = 0;
  private streamWidth: number = 0; private streamHeight: number = 0;
  override layout(_x: number, _y: number, width: number, height: number, _paddingLeft: number, _paddingTop: number,
    _paddingRight: number, _paddingBottom: number, _marginLeft: number, _marginTop: number, _marginRight: number,
    _marginBottom: number, _sticky?: number[]): void {
    this.widthVp = Math.max(0, this.px2vpIfNeeded(width)); this.heightVp = Math.max(0, this.px2vpIfNeeded(height));
    this.configurePreview(this.streamWidth, this.streamHeight); this.surface.relayout?.();
  }
  configurePreview(width: number, height: number): void {
    this.streamWidth = width; this.streamHeight = height;
    const fit = fitCameraPreview(this.widthVp, this.heightVp, width, height);
    this.previewLayout.width = fit.width; this.previewLayout.height = fit.height;
  }
  override update(props: Record<string, Object>, _events?: EventHandlerArray[]): void {
    if (!Object.keys(props).includes('camera-token')) return;
    const value = props['camera-token'];
    const next = typeof value === 'string' && value.length <= 160 && /^[A-Za-z0-9_-]+$/.test(value) ? value as string : '';
    if (next === this.token || this.disposed) return;
    if (this.token) MizarCameraRegistry.unregister(this.lynxContext, this.token, this.surface);
    this.token = '';
    if (next && MizarCameraRegistry.register(this.lynxContext, next, this.surface)) this.token = next;
    else this.emitState({ state: 'error', error: { code: 'INVALID_ARGUMENT', message: 'Camera view token is invalid or already mounted.' } });
  }
  emitState(detail: CameraStateDetail): void { if (!this.disposed) this.sendCustomEvent('camerastate', detail, 'detail'); }
  override onNodeReady(): void { this.builderNode?.update(this); }
  override onEnterBackground(): void { this.surface.background(); }
  override onEnterForeground(): void { this.surface.foregrounded(); }
  override dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.surface.ended();
    if (this.token) MizarCameraRegistry.unregister(this.lynxContext, this.token, this.surface);
    this.token = ''; super.dispose();
  }
}
