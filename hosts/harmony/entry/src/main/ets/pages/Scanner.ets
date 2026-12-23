import { common } from '@kit.AbilityKit';
import { router } from '@kit.ArkUI';
import { MizarCaptureSession, ScannerRoute, ScannerControls } from '../module/MizarCapture';
import { MizarWindowControls } from '../module/MizarWindowControls';
import { MizarScannerLayout, scannerLayout } from './MizarScannerLayout';

interface ScannerBarRequest { style: string; color: string }
interface ScannerBarsRequest { ownerId: string; statusBar: ScannerBarRequest; navigationBar: ScannerBarRequest }

@Entry
@Component
struct Scanner {
  private session: MizarCaptureSession | undefined = undefined;
  private controller: XComponentController = new XComponentController();
  private surfaceWidth: number = 0;
  private surfaceHeight: number = 0;
  private loaded: boolean = false;
  private startRequested: boolean = false;
  private windowControls: MizarWindowControls | undefined = undefined;
  @State private layout: MizarScannerLayout = scannerLayout(0, 0);
  @State private albumAllowed: boolean = false;
  @State private albumBusy: boolean = false;
  @State private torchSupported: boolean = false;
  @State private torchOn: boolean = false;
  @State private torchPending: boolean = false;
  @State private scannerMessage: string = '对准即可自动识别';
  aboutToAppear(): void {
    const route = router.getParams() as ScannerRoute;
    const candidate = MizarCaptureSession.current;
    this.session = candidate?.token === route?.captureToken ? candidate : undefined;
    if (!this.session || !this.session.scan) { router.back(); return; }
    this.session.mounted = true;
    this.session.dismiss = (): void => {
      const current = router.getParams() as ScannerRoute;
      if (this.session?.token === current?.captureToken) router.back();
    };
    if (!this.session.active()) { router.back(); return; }
    this.session.controlsChanged = (state: ScannerControls): void => this.updateControls(state);
    this.updateControls(this.session.controls());
    // Reuse the owning window's reversible lease, not a global system-bar write.
    // A declined cosmetic request does not change scan success or permissions.
    this.windowControls = new MizarWindowControls(getContext(this) as common.UIAbilityContext);
    const bars: ScannerBarsRequest = {
      ownerId: `scanner-${this.session.token}`,
      statusBar: { style: 'light', color: '#090B10' },
      navigationBar: { style: 'light', color: '#090B10' }
    };
    void this.windowControls.invoke('setSystemBars', JSON.stringify(bars)).catch((_error: Error): void => {});
  }
  aboutToDisappear(): void { this.windowControls?.dispose(); this.windowControls = undefined; if (this.session) this.session.controlsChanged = undefined; this.session?.detached(); }
  onPageShow(): void { if (this.session?.terminal) router.back(); else this.session?.pageVisibility(true); }
  onPageHide(): void { this.session?.pageVisibility(false); }
  onBackPress(): boolean { this.session?.fail('CANCELLED', 'Scan cancelled.'); return true; }
  private updateControls(state: ScannerControls): void {
    this.albumAllowed = state.albumAllowed; this.albumBusy = state.albumBusy;
    this.torchSupported = state.torchSupported; this.torchOn = state.torchOn; this.torchPending = state.torchPending;
    this.scannerMessage = state.message;
  }
  private start(): void {
    if (this.startRequested || !this.loaded || this.surfaceWidth <= 0 || this.surfaceHeight <= 0 || !this.session?.active()) return;
    // onLoad and layout can arrive in either order. Surface relayout must not
    // initialize Scan Kit again or take another process-wide camera session.
    this.startRequested = true;
    this.session?.start({ width: this.surfaceWidth, height: this.surfaceHeight, surfaceId: this.controller.getXComponentSurfaceId() });
  }

  @Builder
  private albumIcon() {
    Stack({ alignContent: Alignment.TopStart }) {
      Rect().width(26).height(22).radius(3).fill(Color.Transparent).stroke(Color.White).strokeWidth(1.8).position({ x: 1, y: 2 })
      Circle().width(4).height(4).fill(Color.White).position({ x: 18, y: 6 })
      Polyline().points([[4, 18], [10, 12], [15, 16], [20, 11], [25, 17]])
        .width(28).height(26).fill(Color.Transparent).stroke(Color.White).strokeWidth(1.8).strokeLineCap(LineCapStyle.Round)
    }.width(28).height(26)
  }

  @Builder
  private torchIcon() {
    Stack({ alignContent: Alignment.TopStart }) {
      Path().commands('M 8 6 L 20 6 L 17 13 L 17 23 L 11 23 L 11 13 Z')
        .width(28).height(28).fill(Color.Transparent).stroke(this.torchOn ? '#FF655C' : Color.White).strokeWidth(1.8)
      Polyline().points([[10, 3], [18, 3]]).width(28).height(28).fill(Color.Transparent)
        .stroke(this.torchOn ? '#FF655C' : Color.White).strokeWidth(1.8).strokeLineCap(LineCapStyle.Round)
      Polyline().points([[11, 13], [17, 13]]).width(28).height(28).fill(Color.Transparent)
        .stroke(this.torchOn ? '#FF655C' : Color.White).strokeWidth(1.8)
    }.width(28).height(28)
  }

  @Builder
  private scanFrame() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column() {}.width(this.layout.cornerLength).height(this.layout.cornerLength)
        .borderWidth({ top: 2.5, left: 2.5 }).borderColor('#FF655C')
        .position({ x: 0, y: 0 })
      Column() {}.width(this.layout.cornerLength).height(this.layout.cornerLength)
        .borderWidth({ top: 2.5, right: 2.5 }).borderColor('#FF655C')
        .position({ x: this.layout.frameSize - this.layout.cornerLength, y: 0 })
      Column() {}.width(this.layout.cornerLength).height(this.layout.cornerLength)
        .borderWidth({ bottom: 2.5, left: 2.5 }).borderColor('#FF655C')
        .position({ x: 0, y: this.layout.frameSize - this.layout.cornerLength })
      Column() {}.width(this.layout.cornerLength).height(this.layout.cornerLength)
        .borderWidth({ bottom: 2.5, right: 2.5 }).borderColor('#FF655C')
        .position({ x: this.layout.frameSize - this.layout.cornerLength, y: this.layout.frameSize - this.layout.cornerLength })
    }.width(this.layout.frameSize).height(this.layout.frameSize).hitTestBehavior(HitTestMode.None)
  }

  @Builder
  private scannerPreview() {
    Stack({ alignContent: Alignment.Center }) {
      XComponent({ id: 'mizar-scanner', type: XComponentType.SURFACE, controller: this.controller })
        .width(this.layout.previewWidth).height(this.layout.previewHeight)
        .onLoad((): void => { this.loaded = true; this.start(); })
        .onAreaChange((_old: Area, area: Area): void => {
          const width = Number(area.width), height = Number(area.height);
          if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
          this.surfaceWidth = vp2px(width); this.surfaceHeight = vp2px(height); this.start();
        })
      // These four rectangles are guidance only: no clipping, ROI or byte-buffer
      // transform is added to the existing full-frame Scan Kit recognition.
      Column() {
        Column() {}.width('100%').height(this.layout.verticalMask).backgroundColor('#65090B10')
        Row() {
          Column() {}.width(this.layout.horizontalMask).height(this.layout.frameSize).backgroundColor('#65090B10')
          this.scanFrame()
          Column() {}.width(this.layout.horizontalMask).height(this.layout.frameSize).backgroundColor('#65090B10')
        }
        Column() {}.width('100%').height(this.layout.verticalMask).backgroundColor('#65090B10')
      }.width(this.layout.previewWidth).height(this.layout.previewHeight).hitTestBehavior(HitTestMode.None)
    }.width(this.layout.previewWidth).height(this.layout.previewHeight)
  }

  build() {
    Column() {
      Stack({ alignContent: Alignment.Center }) {
        Text('扫一扫').fontColor(Color.White).fontSize(17).fontWeight(FontWeight.Medium)
        Row() {
          Button({ type: ButtonType.Normal }) {
            Polyline().points([[14, 3], [5, 12], [14, 21]]).width(20).height(24)
              .fill(Color.Transparent).stroke(Color.White).strokeWidth(2.2).strokeLineCap(LineCapStyle.Round)
          }.width(44).height(44).backgroundColor(Color.Transparent)
            .accessibilityText('返回').accessibilityDescription('取消扫码并返回')
            .onClick((): void => { this.session?.fail('CANCELLED', 'Scan cancelled.'); })
          Blank()
        }.width('100%').padding({ left: 8, right: 8 })
      }.width('100%').height(this.layout.headerHeight).backgroundColor('#090B10')
      Stack({ alignContent: Alignment.Center }) {
        if (this.layout.previewWidth > 0 && this.layout.previewHeight > 0) {
          this.scannerPreview()
        }
      }.width('100%').layoutWeight(1)
      Column({ space: 8 }) {
        Text('将二维码 / 条码放入框内').fontColor('#F5F6F8').fontSize(14)
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(this.scannerMessage).fontColor('#AAB0BD').fontSize(12)
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Row({ space: 64 }) {
          if (this.albumAllowed) {
            Column({ space: 2 }) {
              Button({ type: ButtonType.Normal }) { this.albumIcon() }
                .width(44).height(44).backgroundColor(Color.Transparent).enabled(!this.albumBusy)
                .accessibilityText('从相册识别二维码或条码')
                .onClick((): void => { void this.session?.selectAlbum(); })
              Text(this.albumBusy ? '识别中' : '相册').fontColor('#D6DAE3').fontSize(12)
            }
          }
          Column({ space: 2 }) {
            Button({ type: ButtonType.Normal }) { this.torchIcon() }
              .width(44).height(44).backgroundColor(this.torchOn ? '#20FF655C' : Color.Transparent).borderRadius(22)
              .enabled(this.torchSupported && !this.torchPending && !this.albumBusy).opacity(this.torchSupported ? 1 : 0.4)
              .accessibilityText(this.torchSupported ? (this.torchOn ? '关闭手电筒' : '打开手电筒') : '当前设备不支持手电筒')
              .onClick((): void => { this.session?.toggleTorch(); })
            Text(!this.torchSupported ? '手电筒不可用' : this.torchPending ? '请稍候' : this.torchOn ? '轻点关闭' : '轻点照亮')
              .fontColor(this.torchOn ? '#FF655C' : '#D6DAE3').fontSize(12)
          }
        }.justifyContent(FlexAlign.Center).width('100%')
      }.width('100%').height(this.layout.footerHeight).justifyContent(FlexAlign.Center)
        .padding({ left: 16, right: 16 }).backgroundColor('#090B10')
    // Keep ArkUI's system/cutout safe area. Do not stretch buttons or guidance
    // into a status bar, navigation indicator or an unmeasured foldable cutout.
    }.width('100%').height('100%').backgroundColor('#090B10')
      .onAreaChange((_old: Area, area: Area): void => {
        this.layout = scannerLayout(Number(area.width), Number(area.height));
      })
  }
}
