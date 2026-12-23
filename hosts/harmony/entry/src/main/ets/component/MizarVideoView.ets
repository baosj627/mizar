import { EventHandlerArray, UIBase } from '@lynx/lynx';
import { util } from '@kit.ArkTS';
import { MizarVideoSurfaceRegistry, VideoSurfacePort } from '../module/MizarVideoSurface';
import { fitCameraPreview } from './MizarCameraGeometry';
interface VideoMounted { mounted: boolean }
@ObservedV2
class VideoLayout { @Trace width: number = 0; @Trace height: number = 0; }
class VideoSurface implements VideoSurfacePort {
  invalidated: (() => void) | undefined = undefined; private id: string = ''; private waiters: ((value: string) => void)[] = []; private active: boolean = true; private ui: MizarVideoView;
  constructor(ui: MizarVideoView) { this.ui = ui; }
  ready(): Promise<string> { if (!this.active) return Promise.resolve(''); if (this.id) return Promise.resolve(this.id); return new Promise<string>((resolve: (value: string) => void): void => { this.waiters.push(resolve); }); }
  loaded(id: string): void { this.id = id; for (const resolve of this.waiters.splice(0)) resolve(this.active ? id : ''); this.ui.mounted(this.active && !!id); }
  cancelWait(): void { for (const resolve of this.waiters.splice(0)) resolve(''); }
  configure(width: number, height: number, objectFit: string): void { this.ui.configure(width, height, objectFit); }
  emit(detail: Object): void { this.ui.videoEvent(detail); }
  ended(): void { this.id = ''; this.cancelWait(); this.invalidated?.(); this.invalidated = undefined; this.ui.mounted(false); }
  background(): void { this.active = false; this.ended(); }
  foreground(): void { this.active = true; this.id = this.ui.controller.getXComponentSurfaceId(); this.ui.mounted(!!this.id); }
}
@ComponentV2
struct VideoView {
  @Param @Require ui: MizarVideoView; @Param @Require state: VideoLayout;
  build() { Stack({ alignContent: Alignment.Center }) { XComponent({ id: this.ui.elementId, type: 'surface', controller: this.ui.controller }).width(this.state.width > 0 ? this.state.width : '100%').height(this.state.height > 0 ? this.state.height : '100%').onLoad((): void => { this.ui.surface.loaded(this.ui.controller.getXComponentSurfaceId()); }).onDestroy((): void => { this.ui.surface.ended(); }) }.width('100%').height('100%').clip(true).backgroundColor(Color.Black) }
}
@Builder
function buildVideo(ui: UIBase): void { VideoView({ ui: ui as MizarVideoView, state: (ui as MizarVideoView).videoLayout }); }
/** Native render surface only; mount does not open a source or decoder. */
export class MizarVideoView extends UIBase {
  readonly controller: XComponentController = new XComponentController(); readonly elementId: string = 'mizar-video-' + util.generateRandomUUID(false); readonly surface: VideoSurface = new VideoSurface(this); readonly videoLayout: VideoLayout = new VideoLayout(); readonly builder: WrappedBuilder<[UIBase]> = wrapBuilder<[UIBase]>(buildVideo);
  private token: string = ''; private disposed: boolean = false; private widthVp: number = 0; private heightVp: number = 0; private sourceWidth: number = 0; private sourceHeight: number = 0; private objectFit: string = 'contain';
  configure(width: number, height: number, objectFit: string): void { this.sourceWidth = width; this.sourceHeight = height; this.objectFit = objectFit; const fit = fitCameraPreview(this.widthVp, this.heightVp, width, height); this.videoLayout.width = objectFit === 'contain' ? fit.width : this.widthVp; this.videoLayout.height = objectFit === 'contain' ? fit.height : this.heightVp; }
  override layout(_x: number, _y: number, width: number, height: number, _paddingLeft: number, _paddingTop: number, _paddingRight: number, _paddingBottom: number, _marginLeft: number, _marginTop: number, _marginRight: number, _marginBottom: number, _sticky?: number[]): void { this.widthVp = Math.max(0, this.px2vpIfNeeded(width)); this.heightVp = Math.max(0, this.px2vpIfNeeded(height)); this.configure(this.sourceWidth, this.sourceHeight, this.objectFit); }
  override update(props: Record<string, Object>, _events?: EventHandlerArray[]): void { if (!Object.keys(props).includes('video-token')) return; const value = props['video-token'], next = typeof value === 'string' ? value as string : ''; if (this.disposed || next === this.token) return; if (this.token) MizarVideoSurfaceRegistry.unregister(this.lynxContext, this.token, this.surface); this.token = ''; if (next && MizarVideoSurfaceRegistry.register(this.lynxContext, next, this.surface)) this.token = next; else this.mounted(false); }
  mounted(value: boolean): void { if (!this.disposed) { const detail: VideoMounted = { mounted: value }; this.sendCustomEvent('videostate', detail, 'detail'); } }
  videoEvent(detail: Object): void { if (!this.disposed) this.sendCustomEvent('videostate', detail, 'detail'); }
  override onNodeReady(): void { this.builderNode?.update(this); }
  override onEnterBackground(): void { this.surface.background(); }
  override onEnterForeground(): void { this.surface.foreground(); }
  override dispose(): void { if (this.disposed) return; this.disposed = true; this.surface.ended(); if (this.token) MizarVideoSurfaceRegistry.unregister(this.lynxContext, this.token, this.surface); this.token = ''; super.dispose(); }
}
