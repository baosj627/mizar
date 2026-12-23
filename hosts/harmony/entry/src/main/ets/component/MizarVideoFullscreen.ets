import { ComponentContent, UIContext, window } from '@kit.ArkUI';

export interface FullscreenVideoState {
  playing: boolean; currentTime: number; duration: number; rate: number; muted: boolean;
  width: number; height: number;
}
export interface FullscreenVideoPort {
  active: () => boolean;
  state: () => FullscreenVideoState;
  bind: (id: string) => void;
  restore: () => Promise<void>;
  command: (name: string, value?: number | boolean) => Promise<void>;
  changed: (fullscreen: boolean) => void;
  failed: () => void;
}
@ObservedV2
class FullscreenLayout {
  @Trace visible: boolean = true;
  @Trace playing: boolean = false;
  @Trace current: number = 0;
  @Trace duration: number = 0;
  @Trace rate: number = 1;
  @Trace muted: boolean = false;
  @Trace busy: boolean = false;
  @Trace top: number = 16;
  @Trace left: number = 16;
  @Trace right: number = 16;
  @Trace bottom: number = 12;
}
function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds)), minutes = Math.floor(total / 60);
  return minutes.toString().padStart(2, '0') + ':' + (total % 60).toString().padStart(2, '0');
}
@ComponentV2
struct FullscreenVideo {
  @Param @Require owner: MizarVideoFullscreen;
  @Param @Require state: FullscreenLayout;
  @Builder
  icon(path: string, action: () => void, round: boolean = false) {
    Stack() {
      Path().commands(path).fill(Color.Transparent).stroke(Color.White).strokeWidth(1.8)
        .strokeLineCap(LineCapStyle.Round).strokeLineJoin(LineJoinStyle.Round).width(28).height(28)
    }.width(round ? 44 : 38).height(round ? 44 : 38).borderRadius(24)
      .backgroundColor(round ? '#2BFFFFFF' : Color.Transparent).onClick(action)
  }
  build() {
    Stack({ alignContent: Alignment.Center }) {
      XComponent({ id: this.owner.surfaceId, type: 'surface', controller: this.owner.controller })
        .width('100%').height('100%')
        .onLoad((): void => this.owner.surfaceReady())
        .onDestroy((): void => this.owner.surfaceDestroyed())
      // Separate hit plane: controls never bubble into the visibility toggle.
      Stack().width('100%').height('100%').onClick((): void => this.owner.toggle())
      if (this.state.busy) { LoadingProgress().width(34).height(34).color(Color.White).hitTestBehavior(HitTestMode.None) }
      if (this.state.visible) {
        Column() {
          Row() {
            this.icon('M18 5 L9 14 L18 23', (): void => this.owner.exitFromUI())
            Blank()
          }.width('100%').padding({ top: this.state.top, left: this.state.left, right: this.state.right, bottom: 18 })
            .linearGradient({ angle: 180, colors: [['#90000000', 0], ['#00000000', 1]] })
          Blank()
          Column({ space: 4 }) {
            Slider({ value: this.state.current, min: 0, max: Math.max(1, this.state.duration), style: SliderStyle.OutSet })
              .width('100%').blockSize({ width: 10, height: 10 }).trackThickness(2)
              .blockColor(Color.White).selectedColor(Color.White).trackColor('#55FFFFFF')
              .onChange((value: number, mode: SliderChangeMode): void => this.owner.seek(value, mode))
            Row({ space: 10 }) {
              this.icon(this.state.playing ? 'M9 6 L9 22 M19 6 L19 22' : 'M9 5 L22 14 L9 23 Z',
                (): void => this.owner.control(this.state.playing ? 'pause' : 'play'), true)
              Text(clock(this.state.current) + ' / ' + clock(this.state.duration)).fontSize(12).fontColor(Color.White)
              Blank()
              Text(this.state.rate + '×').fontSize(12).fontColor(Color.White).padding({ left: 12, right: 12, top: 8, bottom: 8 })
                .borderRadius(16).backgroundColor('#2BFFFFFF').onClick((): void => this.owner.cycleRate())
              this.icon(this.state.muted ? 'M5 11 L10 11 L16 6 L16 22 L10 17 L5 17 Z M20 11 L26 17 M26 11 L20 17' :
                'M4 11 L9 11 L15 6 L15 22 L9 17 L4 17 Z M20 9 Q26 14 20 19',
                (): void => this.owner.control('muted', !this.state.muted))
              this.icon('M4 10 L10 10 L10 4 M18 4 L18 10 L24 10 M4 18 L10 18 L10 24 M18 24 L18 18 L24 18',
                (): void => this.owner.exitFromUI())
            }.width('100%')
          }.width('100%').padding({ top: 24, left: this.state.left, right: this.state.right, bottom: this.state.bottom })
            .linearGradient({ angle: 180, colors: [['#00000000', 0], ['#B3000000', 1]] })
        }.width('100%').height('100%').hitTestBehavior(HitTestMode.Transparent)
      }
    }.width('100%').height('100%').backgroundColor(Color.Black)
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .onAreaChange((): void => this.owner.safeArea())
  }
}
@Builder
function buildFullscreen(owner: MizarVideoFullscreen): void {
  FullscreenVideo({ owner, state: owner.layout });
}

/** Rebind only the AVPlayer output. Never creates, prepares, seeks or replaces a decoder. */
export class MizarVideoFullscreen {
  readonly controller: XComponentController = new XComponentController();
  readonly surfaceId: string;
  readonly layout: FullscreenLayout = new FullscreenLayout();
  private port: FullscreenVideoPort;
  private host: window.Window | undefined;
  private ui: UIContext | undefined;
  private content: ComponentContent<MizarVideoFullscreen> | undefined;
  private contentDetached: boolean = false;
  private orientation: window.Orientation | undefined;
  private bars: window.SystemBarProperties | undefined;
  private edgeToEdge: boolean = false;
  private keepScreenOn: boolean = false;
  private wanted: boolean = false;
  private committed: boolean = false;
  private reported: boolean = false;
  private stopped: boolean = false;
  private opening: Promise<void> | undefined;
  private closing: Promise<void> | undefined;
  private surfaceResolve: (() => void) | undefined;
  private surfaceReject: ((code?: string) => void) | undefined;
  private surfaceTimer: number = -1;
  private hideTimer: number = -1;
  private tick: number = -1;
  private dragging: boolean = false;
  constructor(id: string, port: FullscreenVideoPort) { this.surfaceId = 'mizar-fullscreen-' + id; this.port = port; }
  isOpen(): boolean { return this.wanted || this.committed || !!this.opening || !!this.closing || !!this.content; }
  enter(): Promise<void> {
    if (this.stopped || !this.port.active()) return Promise.reject(new Error('CANCELLED'));
    if (this.closing) return this.closing.then((): Promise<void> => this.enter());
    if (this.opening) return this.opening;
    if (this.committed) return Promise.resolve();
    this.wanted = true; this.layout.visible = true;
    const work = this.open(); this.opening = work;
    work.catch((): void => {}).finally((): void => { if (this.opening === work) this.opening = undefined; });
    return work;
  }
  private ownsWindow(): boolean { return !!this.host && AppStorage.get<window.Window>('mizarMainWindow') === this.host; }
  private async open(): Promise<void> {
    try {
      const host = AppStorage.get<window.Window>('mizarMainWindow');
      if (!host) throw new Error('UNSUPPORTED');
      this.host = host; this.ui = host.getUIContext(); this.orientation = host.getPreferredOrientation();
      const properties = host.getWindowProperties();
      this.edgeToEdge = properties.isLayoutFullScreen; this.keepScreenOn = properties.isKeepScreenOn;
      this.bars = host.getWindowSystemBarProperties();
      const state = this.port.state();
      await host.setPreferredOrientation(state.width > state.height ? window.Orientation.LANDSCAPE : window.Orientation.PORTRAIT);
      if (!this.wanted || !this.port.active() || !this.ownsWindow()) throw new Error('CANCELLED');
      await host.setWindowLayoutFullScreen(true);
      // Preserve the caller's bar visibility; only adjust contrast while this overlay owns the window.
      await host.setWindowSystemBarProperties({ statusBarColor: '#000000', statusBarContentColor: '#FFFFFF', navigationBarColor: '#000000', navigationBarContentColor: '#FFFFFF' });
      await host.setWindowKeepScreenOn(true);
      await this.waitForLayout(state.width > state.height);
      if (!this.wanted || !this.port.active() || !this.ownsWindow()) throw new Error('CANCELLED');
      this.safeArea(); this.refresh();
      const ready = new Promise<void>((resolve: () => void, reject: (reason: Error) => void): void => {
        this.surfaceResolve = resolve; this.surfaceReject = (code: string = 'CANCELLED'): void => reject(new Error(code));
        this.surfaceTimer = setTimeout((): void => { this.surfaceReject?.('TIMEOUT'); }, 5000);
      });
      this.content = new ComponentContent(this.ui!, wrapBuilder<[MizarVideoFullscreen]>(buildFullscreen), this);
      this.ui!.getOverlayManager().addComponentContent(this.content);
      await ready;
      this.tick = setInterval((): void => this.refresh(), 250); this.scheduleHide();
    } catch (error) {
      this.wanted = false; if (!this.stopped) await this.clean(true); throw error as Error;
    }
  }
  private waitForLayout(landscape: boolean): Promise<void> {
    const started = Date.now();
    return new Promise<void>((resolve: () => void, reject: (error: Error) => void): void => {
      const inspect = (): void => {
        if (!this.wanted || !this.port.active() || !this.ownsWindow()) { reject(new Error('CANCELLED')); return; }
        try {
          const bounds = this.host!.getWindowProperties().windowRect;
          if (bounds.width > 0 && bounds.height > 0 && (landscape ? bounds.width >= bounds.height : bounds.height >= bounds.width)) { resolve(); return; }
        } catch (_) { reject(new Error('CANCELLED')); return; }
        if (Date.now() - started > 2500) { reject(new Error('TIMEOUT')); return; }
        setTimeout(inspect, 25);
      }; inspect();
    });
  }
  surfaceReady(): void {
    if (this.committed) return;
    if (!this.wanted || !this.port.active()) { this.surfaceReject?.(); return; }
    try {
      const id = this.controller.getXComponentSurfaceId(); if (!id) throw new Error();
      this.port.bind(id); this.committed = true; this.reported = true; this.port.changed(true);
      this.surfaceResolve?.();
    } catch (_) { this.surfaceReject?.('MEDIA_ERROR'); }
    if (this.surfaceTimer !== -1) clearTimeout(this.surfaceTimer);
    this.surfaceTimer = -1; this.surfaceResolve = undefined; this.surfaceReject = undefined;
  }
  surfaceDestroyed(): void { if (this.committed && this.wanted && !this.stopped) this.exitFromUI(); }
  exit(restoreSurface: boolean = true): Promise<void> {
    if (this.closing) return this.closing;
    this.wanted = false; this.surfaceReject?.();
    const work = (async (): Promise<void> => { if (this.opening) await this.opening.catch((): void => {}); await this.clean(restoreSurface); })();
    this.closing = work;
    work.catch((): void => {}).finally((): void => { if (this.closing === work) this.closing = undefined; });
    return work;
  }
  cancel(): void { this.stopped = true; this.wanted = false; this.surfaceReject?.(); }
  close(): Promise<void> { this.cancel(); return this.exit(false); }
  private async clean(restoreSurface: boolean): Promise<void> {
    if (this.tick !== -1) clearInterval(this.tick); if (this.hideTimer !== -1) clearTimeout(this.hideTimer);
    if (this.surfaceTimer !== -1) clearTimeout(this.surfaceTimer);
    this.tick = -1; this.hideTimer = -1; this.surfaceTimer = -1;
    const wasCommitted = this.committed;
    let failed = false, outputRestored = true;
    if ((wasCommitted || !!this.content) && restoreSurface && this.port.active()) {
      try { await this.port.restore(); } catch (_) { failed = true; outputRestored = false; }
    }
    const content = this.content;
    if (content && outputRestored) {
      if (!this.contentDetached) {
        try { this.ui!.getOverlayManager().removeComponentContent(content); this.contentDetached = true; } catch (_) { failed = true; }
      }
      if (this.contentDetached) {
        try { content.dispose(); this.content = undefined; this.contentDetached = false; } catch (_) { failed = true; }
      }
    }
    const host = this.host;
    if (host && this.ownsWindow()) {
      // Independent restoration attempts: one OS failure cannot strand the other settings.
      try { if (this.orientation !== undefined) await host.setPreferredOrientation(this.orientation); } catch (_) { failed = true; }
      try { await host.setWindowLayoutFullScreen(this.edgeToEdge); } catch (_) { failed = true; }
      try { if (this.bars) await host.setWindowSystemBarProperties(this.bars); } catch (_) { failed = true; }
      try { await host.setWindowKeepScreenOn(this.keepScreenOn); } catch (_) { failed = true; }
    }
    if (failed) throw new Error('MEDIA_ERROR');
    this.committed = false;
    this.host = undefined; this.ui = undefined; this.orientation = undefined; this.bars = undefined;
    if (this.reported) { this.reported = false; this.port.changed(false); }
  }
  safeArea(): void {
    if (!this.host || !this.ui) return;
    try {
      const cutout = this.host.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT), system = this.host.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
      const bottom = this.host.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
      this.layout.top = 8 + this.ui.px2vp(Math.max(cutout.topRect.height, system.topRect.height));
      this.layout.left = 14 + this.ui.px2vp(Math.max(cutout.leftRect.width, system.leftRect.width));
      this.layout.right = 14 + this.ui.px2vp(Math.max(cutout.rightRect.width, system.rightRect.width));
      this.layout.bottom = 12 + this.ui.px2vp(Math.max(cutout.bottomRect.height, system.bottomRect.height, bottom.bottomRect.height));
    } catch (_) { /* Remain inset, never use a guessed display size. */ }
  }
  refresh(): void {
    if (!this.port.active()) return;
    const state = this.port.state(), wasPlaying = this.layout.playing;
    this.layout.playing = state.playing; this.layout.duration = state.duration; this.layout.rate = state.rate; this.layout.muted = state.muted;
    if (!this.dragging) this.layout.current = state.currentTime;
    if (!state.playing) { this.layout.visible = true; this.scheduleHide(); }
    else if (!wasPlaying) this.scheduleHide();
  }
  private scheduleHide(): void {
    if (this.hideTimer !== -1) clearTimeout(this.hideTimer); this.hideTimer = -1;
    if (this.wanted && this.layout.visible && this.layout.playing && !this.dragging && !this.layout.busy) this.hideTimer = setTimeout((): void => { this.hideTimer = -1; this.layout.visible = false; }, 3000);
  }
  toggle(): void { this.layout.visible = !this.layout.visible; if (!this.layout.playing) this.layout.visible = true; this.scheduleHide(); }
  control(name: string, value?: number | boolean): void {
    if (this.layout.busy || !this.port.active()) return;
    this.layout.busy = true; this.layout.visible = true; this.scheduleHide();
    this.port.command(name, value).catch((): void => { if (this.port.active()) this.port.failed(); })
      .finally((): void => {
        this.layout.busy = false;
        if (this.wanted && this.port.active()) { this.refresh(); this.scheduleHide(); }
      });
  }
  cycleRate(): void { const rates = [1, 1.25, 1.5, 2, 0.5, 0.75]; this.control('rate', rates[(rates.indexOf(this.layout.rate) + 1) % rates.length]); }
  seek(value: number, mode: SliderChangeMode): void {
    this.dragging = mode !== SliderChangeMode.End && mode !== SliderChangeMode.Click;
    this.layout.current = value; this.layout.visible = true; this.scheduleHide();
    if (!this.dragging) this.control('seek', value);
  }
  exitFromUI(): void { this.exit().catch((): void => this.port.failed()); }
}
