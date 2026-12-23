import { common } from '@kit.AbilityKit';
import accessibility from '@ohos.accessibility';
import { MizarLightMaterial, MizarMaterial, updateMaterialPreference } from '../component/MizarMaterial';
import { display, window, KeyboardAvoidMode } from '@kit.ArkUI';
import { Behavior, BehaviorRegistryMap, LynxContext, LynxView, LynxViewClient, ModuleClassWrapper, MetaData, TemplateData } from '@lynx/lynx';
import { MizarHostConfig } from '../module/MizarHostConfig';
import { MizarRuntime } from '../module/MizarRuntime';
import { MizarTemplateFetcher } from '../provider/MizarTemplateFetcher';
import { MizarMediaResourceFetcher } from '../provider/MizarMediaResourceFetcher';
import { MizarGenericResourceFetcher } from '../provider/MizarGenericResourceFetcher';
import { MizarInput, MizarTextarea } from '../component/MizarInput';
import { MizarCameraView } from '../component/MizarCameraView';
import { MizarVideoView } from '../component/MizarVideoView';
import { MizarVideoSession } from '../module/MizarVideoPlayer';
import { MizarSvgaView } from '../component/MizarSvgaView';
import { MizarHostClient } from '../client/MizarHostClient';
import { MizarSystem, MizarPreviewSession } from '../module/MizarSystem';
import { image } from '@kit.ImageKit';
import { systemDateTime } from '@kit.BasicServicesKit';
import { MizarBundleUpdater, MizarBundleHost } from '../module/MizarBundleUpdater';
import { MizarBundleBridge } from '../module/MizarBundleBridge';
import { MizarBundleBridgeError } from '../module/MizarBundleResumePolicy';
import { MizarBundleFrameCallback } from '../module/MizarBundleFrameCallback';
import { MizarBundleSnapshotLedger } from '../module/MizarBundleSnapshotLedger';
import { MizarBundleLoadingPill } from '../component/MizarBundleLoadingPill';
import { MizarViewportSources, ViewportSnapshotSource, ViewportSize } from '../module/MizarViewportCapture';
import { MizarWindowControls } from '../module/MizarWindowControls';
import { readHarmonyWindow, MizarFoldObserver } from '../module/MizarFoldWindow';
import { MizarDevelopmentBundle } from '../module/MizarDevelopmentBundle';

interface VisibilityPayload { hidden: boolean }
interface RuntimeOwner { appId?: string; environment?: string }
interface RuntimeGlobalProps { mizarRuntimeOwner: RuntimeOwner }
function runtimeGlobalProps(context: common.UIAbilityContext): RuntimeGlobalProps {
  const config = MizarHostConfig.configuration(context);
  return { mizarRuntimeOwner: { appId: config.appId, environment: config.environment } };
}
interface WindowChangedPayload {}
interface StartupReply { resolve: () => void; reject: (error: MizarBundleBridgeError) => void }
const LYNX_ROOT_ID = 'mizar-lynx-root';
class MizarPageBundleHost implements MizarBundleHost {
  startupConfirmed: boolean = false;
  private owns: (context: LynxContext) => boolean;
  private apply: (json: string, afterNavigation: boolean) => Promise<boolean>;
  private boot: (context: LynxContext) => void;
  private ready: () => void;
  private startup: (context: LynxContext) => Promise<void>;
  private preview: (context: LynxContext) => Promise<void>;
  constructor(owns: (context: LynxContext) => boolean, apply: (json: string, afterNavigation: boolean) => Promise<boolean>, boot: (context: LynxContext) => void, ready: () => void, startup: (context: LynxContext) => Promise<void>, preview: (context: LynxContext) => Promise<void>) { this.owns = owns; this.apply = apply; this.boot = boot; this.ready = ready; this.startup = startup; this.preview = preview; }
  ownsContext(context: LynxContext): boolean { return this.owns(context); }
  applyPendingBundle(json: string, afterNavigation: boolean): Promise<boolean> { return this.apply(json, afterNavigation); }
  bundleBooted(context: LynxContext): void { this.boot(context); }
  bundleReady(): void { this.ready(); }
  startupReady(context: LynxContext): Promise<void> { return this.startup(context); }
  startupPreview(context: LynxContext): Promise<void> { return this.preview(context); }
}

@Entry
@Component
struct Index {
  @StorageLink('mizarWindowGrey') private windowGrey: number = 0;
  @State private lynxMounted: boolean = false;
  @State private startupLoading: boolean = true;
  @State private bundleSnapshot: image.PixelMap | undefined = undefined;
  @State private transitionFailed: boolean = false;
  private pageActive: boolean = false;
  private hostGeneration: number = 0;
  private rebuilding: boolean = false;
  private capturing: boolean = false;
  private captureGeneration: number = 0;
  private captureTimer: number = -1;
  private abortCapture: (() => void) | undefined;
  private bootTimer: number = -1;
  private warmBoot: boolean = false;
  private bootDeadline: number = 0;
  private bootRemaining: number = -1;
  private firstScreen: boolean = false;
  private frontendBooted: boolean = false;
  private frontendReady: boolean = false;
  private startupFailed: boolean = false;
  private startupReleased: boolean = false;
  private startupVisibilityRevision: number = 0;
  private startupReplies: StartupReply[] = [];
  private previewReplies: StartupReply[] = [];
  private previewRequested: boolean = false;
  private previewReleased: boolean = false;
  private previewScheduled: boolean = false;
  private startingWindowStage: window.WindowStage | undefined;
  private startingWindowRemoved: boolean = false;
  private startingWindowRemoval: Promise<void> | undefined;
  private revealScheduled: boolean = false;
  private detachedReady: boolean = false;
  private bundleHost: MizarPageBundleHost | undefined;
  private abilityContext: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
  private modules: Map<string, ModuleClassWrapper> = new Map();
  private lynxContext: LynxContext | undefined = undefined;
  @State private visible: boolean = false;
  private lastHidden: boolean | undefined = undefined;
  private lastWindowSignature: string = '';
  private hostWindow: window.Window | undefined = undefined;
  private displayListening: boolean = false;
  private onWindowChange: () => void = (): void => { this.emitWindowChanged(false); };
  private foldObserver: MizarFoldObserver = new MizarFoldObserver((): void => {
    if (this.pageActive && this.visible) this.emitWindowChanged(false);
  });
  private observingMotion: boolean = false;
  private onMotionPreference: (reduced: boolean) => void = (reduced: boolean): void => {
    updateMaterialPreference(this.abilityContext, reduced);
    if (this.pageActive && this.visible) this.emitWindowChanged(true);
  };
  private onDisplayChange: (id: number) => void = (id: number): void => {
    if (!this.pageActive || !this.hostWindow) return;
    try { if (this.hostWindow.getWindowProperties().displayId === id) this.emitWindowChanged(false); } catch (_) {}
  };
  private onLynxCreate: (context: LynxContext) => void = (context: LynxContext): void => {
    this.lynxContext = context;
    this.hostClient.bindRuntimeContext(context);
  };
  private hostClient: MizarHostClient = new MizarHostClient((): void => {
    this.emitVisibilityChanged(true);
    this.emitWindowChanged(true);
  });
  private clients: LynxViewClient[] = [this.hostClient];
  private behaviors: BehaviorRegistryMap = new Map([
    ['mizar-material', new Behavior(MizarMaterial, undefined)],
    ['mizar-light-material', new Behavior(MizarLightMaterial, undefined)],
    ['input', new Behavior(MizarInput, undefined)],
    ['x-input', new Behavior(MizarInput, undefined)],
    ['textarea', new Behavior(MizarTextarea, undefined)],
    ['x-textarea', new Behavior(MizarTextarea, undefined)],
    ['mizar-camera', new Behavior(MizarCameraView, undefined)]
    , ['mizar-video', new Behavior(MizarVideoView, undefined)]
    , ['mizar-svga', new Behavior(MizarSvgaView, undefined)]
  ]);
  private templateFetcher: MizarTemplateFetcher = new MizarTemplateFetcher(this.abilityContext);
  private mediaFetcher: MizarMediaResourceFetcher = new MizarMediaResourceFetcher();
  private genericFetcher: MizarGenericResourceFetcher = new MizarGenericResourceFetcher();
  private bundleURL: string = MizarDevelopmentBundle.url();
  private runtimeMetadata: MetaData = new MetaData(undefined, new TemplateData(runtimeGlobalProps(this.abilityContext)));

  aboutToAppear(): void {
    // Framework keyboard inset owns avoidance; do not stack ArkUI OFFSET with it.
    this.getUIContext().setKeyboardAvoidMode(KeyboardAvoidMode.NONE);
    this.modules.set('MizarRuntime', { moduleClass: MizarRuntime, param: this.abilityContext });
    this.pageActive = true;
    this.startingWindowStage = AppStorage.get<window.WindowStage>('lynxWindowStage');
    const generation = ++this.hostGeneration;
    this.bundleHost = new MizarPageBundleHost(
      (context: LynxContext): boolean => this.pageActive && this.lynxMounted && !this.rebuilding && context === this.lynxContext,
      (json: string, afterNavigation: boolean): Promise<boolean> => this.applyBundle(json, afterNavigation),
      (context: LynxContext): void => { if (this.pageActive && this.lynxMounted && !this.rebuilding && context === this.lynxContext) { this.frontendBooted = true; this.reveal(generation === this.hostGeneration ? generation : this.hostGeneration); } },
      (): void => this.emitBundleReady(),
      (context: LynxContext): Promise<void> => this.reportStartupReady(context),
      (context: LynxContext): Promise<void> => this.reportStartupPreview(context));
    MizarBundleUpdater.shared().setHost(this.bundleHost);
    MizarBundleUpdater.shared().prepareStartup().then((): void => {
      if (!this.pageActive || generation !== this.hostGeneration) return;
      this.installClient(generation); this.lynxMounted = true; this.scheduleBoot(generation);
    });
    this.visible = true;
    this.hostWindow = AppStorage.get<window.Window>('mizarMainWindow');
    try {
      if (typeof accessibility.onAnimationReduceStateChange === 'function') {
        accessibility.onAnimationReduceStateChange(this.onMotionPreference); this.observingMotion = true;
      }
    } catch (_) { /* 旧系统仍在前台窗口快照中读取。 */ }
    if (this.hostWindow) {
      try { this.hostWindow.on('windowSizeChange', this.onWindowChange); } catch (_) {}
      try { this.hostWindow.on('avoidAreaChange', this.onWindowChange); } catch (_) {}
      try { display.on('change', this.onDisplayChange); this.displayListening = true; } catch (_) {}
      this.foldObserver.attach();
    }
    this.emitVisibilityChanged(false);
  }

  onPageShow(): void {
    updateMaterialPreference(this.abilityContext);
    this.visible = true;
    if (this.bootRemaining >= 0) this.armBoot(this.hostGeneration, this.bootRemaining);
    this.lynxContext?.onEnterForeground();
    this.emitVisibilityChanged(false);
    this.emitWindowChanged(false);
    this.emitBundleReady();
    this.reveal(this.hostGeneration);
    this.revealPreview(this.hostGeneration);
  }

  onPageHide(): void {
    this.visible = false;
    this.startupVisibilityRevision++;
    this.abortCapture?.();
    if (this.warmBoot && this.bootTimer >= 0) {
      clearTimeout(this.bootTimer); this.bootTimer = -1;
      this.bootRemaining = Math.max(0, this.bootDeadline - systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, false));
    }
    this.emitVisibilityChanged(false);
    this.lynxContext?.onEnterBackground();
  }

  aboutToDisappear(): void {
    if (this.observingMotion) {
      try { accessibility.offAnimationReduceStateChange(this.onMotionPreference); } catch (_) {}
      this.observingMotion = false;
    }
    this.abortCapture?.();
    this.pageActive = false; this.hostGeneration++; this.captureGeneration++;
    this.foldObserver.detach();
    this.settleStartup(new MizarBundleBridgeError('CANCELLED', 'Startup runtime owner ended.'));
    this.stopBoot();
    if (MizarBundleUpdater.shared().getHost() === this.bundleHost) MizarBundleUpdater.shared().setHost(undefined);
    if (this.lynxContext) {MizarBundleBridge.unbind(this.lynxContext);MizarViewportSources.unbind(this.lynxContext);MizarPreviewSession.unbindRoute(this.lynxContext);}
    this.clearSnapshot();
    this.visible = false;
    this.emitVisibilityChanged(false);
    const destroyPayload: WindowChangedPayload = {};
    this.lynxContext?.sendGlobalEvent('MizarDestroy', [destroyPayload]);
    if (this.hostWindow) {
      try { this.hostWindow.off('windowSizeChange', this.onWindowChange); } catch (_) {}
      try { this.hostWindow.off('avoidAreaChange', this.onWindowChange); } catch (_) {}
    }
    if (this.displayListening) { try { display.off('change', this.onDisplayChange); this.displayListening = false; } catch (_) {} }
    this.hostWindow = undefined;
    this.lynxContext = undefined;
  }

  private installClient(generation: number): void {
    this.firstScreen = false; this.frontendBooted = !MizarBundleUpdater.shared().enabled(); this.revealScheduled = false;
    this.frontendReady = false; this.startupReleased = false; this.startupFailed = false;
    this.previewRequested = false; this.previewReleased = false; this.previewScheduled = false;
    this.lastHidden = undefined; this.lastWindowSignature = '';
    this.hostClient = new MizarHostClient((): void => {
      if (!this.pageActive || generation !== this.hostGeneration) return;
      this.emitVisibilityChanged(true); this.emitWindowChanged(true); this.emitBundleReady();
    }, (): void => {
      if (this.pageActive && generation === this.hostGeneration) { this.firstScreen = true; this.reveal(generation); this.revealPreview(generation); }
    }, (): void => { if (this.pageActive && generation === this.hostGeneration) this.failBundle(generation); }, (context: LynxContext | undefined): void => {
      if (context) {MizarBundleBridge.unbind(context);MizarViewportSources.unbind(context);MizarPreviewSession.unbindRoute(context);}
      if (this.lynxContext === context) { this.lynxContext = undefined; this.settleStartup(new MizarBundleBridgeError('CANCELLED', 'Startup runtime owner ended.')); }
      if (!this.pageActive || generation !== this.hostGeneration || !this.rebuilding || this.lynxMounted) return;
      const next = ++this.hostGeneration;
      this.detachedReady = true; this.mountDetached(next);
    });
    this.clients = [this.hostClient];
    this.onLynxCreate = (context: LynxContext): void => {
      if (!this.pageActive || generation !== this.hostGeneration || !this.lynxMounted) return;
      this.lynxContext = context; this.hostClient.bindRuntimeContext(context);
      const source:ViewportSnapshotSource={
        active:():boolean=>this.pageActive&&this.visible&&generation===this.hostGeneration&&this.lynxContext===context&&this.lynxMounted&&!this.rebuilding&&!this.startupLoading&&MizarWindowControls.ownedCaptureWindow(this.abilityContext)!==undefined,
        geometry:():ViewportSize=>{const ui=this.getUIContext(),bounds=ui.getComponentUtils().getRectangleById(LYNX_ROOT_ID);const size:ViewportSize={width:ui.px2vp(bounds.size.width),height:ui.px2vp(bounds.size.height)};return size;},
        privacy:():boolean=>{const host=MizarWindowControls.ownedCaptureWindow(this.abilityContext);if(!host)throw new Error('Owned window unavailable');return host.getWindowProperties().isPrivacyMode;},
        capture:():Promise<image.PixelMap>=>this.getUIContext().getComponentSnapshot().get(LYNX_ROOT_ID)
      };
      MizarViewportSources.bind(context,source);
      MizarPreviewSession.bindRoute(context,this.getUIContext().getRouter());
      if (this.bundleHost) MizarBundleBridge.bind(context, this.abilityContext, this.bundleHost);
    };
  }
  private mountDetached(generation: number): void {
    if (!this.postFrame((): void => {
      if (!this.pageActive || generation !== this.hostGeneration || !this.rebuilding || !this.detachedReady || this.lynxMounted) return;
      this.installClient(generation); this.detachedReady = false; this.rebuilding = false; this.transitionFailed = false; this.lynxMounted = true; this.scheduleBoot(generation);
    })) this.transitionFailed = true;
  }
  private postFrame(commit: () => void): boolean {
    try { this.getUIContext().postFrameCallback(new MizarBundleFrameCallback(commit)); return true; }
    catch (_) { return false; }
  }
  private afterFrames(generation: number, remaining: number, commit: () => void): boolean {
    return this.postFrame((): void => {
      if (!this.pageActive || generation !== this.hostGeneration) return;
      if (remaining > 1) this.afterFrames(generation, remaining - 1, commit); else commit();
    });
  }
  private emitBundleReady(): void {
    const updater = MizarBundleUpdater.shared();
    if (this.visible && this.pageActive && !this.rebuilding && this.lynxMounted && (updater.hasPending() || updater.hasNavigationPending())) this.lynxContext?.sendGlobalEvent('MizarBundleReady', []);
  }
  private applyBundle(resume: string, afterNavigation: boolean = false): Promise<boolean> {
    const updater = MizarBundleUpdater.shared();
    if (!this.pageActive || !this.visible || !this.lynxMounted || !this.lynxContext || this.rebuilding || this.capturing || this.bundleSnapshot || MizarBundleSnapshotLedger.busy()) return Promise.resolve(false);
    if (AppStorage.get<boolean>('mizarLocationForeground') === false) return Promise.resolve(false);
    if (!updater.hasPending() && !(afterNavigation && this.startupReleased && updater.hasNavigationPending())) return Promise.resolve(false);
    this.rebuilding = true; this.capturing = true;
    const generation = this.hostGeneration, capture = ++this.captureGeneration;
    const deadline = systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, false) + 1500;
    return new Promise<boolean>((resolve: (value: boolean) => void): void => {
      let settled = false;
      const abort = (): void => {
        if (settled) return; settled = true;
        this.abortCapture = undefined;
        if (generation === this.hostGeneration && capture === this.captureGeneration) { this.captureGeneration++; this.rebuilding = false; this.clearSnapshot(); }
        if (this.captureTimer >= 0) clearTimeout(this.captureTimer); this.captureTimer = -1; resolve(false);
      };
      const valid = (): boolean => !settled && this.pageActive && this.visible && AppStorage.get<boolean>('mizarLocationForeground') !== false && generation === this.hostGeneration && capture === this.captureGeneration && systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, false) < deadline;
      this.abortCapture = abort;
      this.captureTimer = setTimeout(abort, 1500);
      try {
        this.getUIContext().getComponentSnapshot().get(LYNX_ROOT_ID).then(async (snapshot: image.PixelMap): Promise<void> => {
          if (!valid()) { await MizarBundleSnapshotLedger.release(snapshot); abort(); return; }
          let info: image.ImageInfo;
          try { info = await snapshot.getImageInfo(); }
          catch (_) { await MizarBundleSnapshotLedger.release(snapshot); abort(); return; }
          if (!valid() || !Number.isInteger(info.size.width) || !Number.isInteger(info.size.height) || info.size.width < 1 || info.size.height < 1 || info.size.width > 8192 || info.size.height > 8192 || info.size.width * info.size.height > 24000000) { await MizarBundleSnapshotLedger.release(snapshot); abort(); return; }
          this.bundleSnapshot = snapshot; this.transitionFailed = false;
          if (!this.afterFrames(generation, 2, (): void => {
            if (!valid() || !updater.promotePendingForApply(afterNavigation)) { abort(); return; }
            updater.setResumeStack(resume); settled = true; this.abortCapture = undefined;
            if (this.captureTimer >= 0) clearTimeout(this.captureTimer); this.captureTimer = -1; this.captureGeneration++;
            // Receipt goes to the still-live old context. Unmount on the NEXT
            // real frame, then require its true onDestroy before mounting new.
            resolve(true); if (!this.postFrame((): void => { if (this.pageActive && generation === this.hostGeneration) this.beginRebuild(generation); })) this.transitionFailed = true;
          })) abort();
        }).catch(abort).finally((): void => { this.capturing = false; });
      } catch (_) { this.capturing = false; abort(); }
    });
  }
  private beginRebuild(generation: number): void {
    if (!this.pageActive || generation !== this.hostGeneration || !this.lynxMounted) return;
    if (this.bundleHost) this.bundleHost.startupConfirmed = false;
    this.settleStartup(new MizarBundleBridgeError('CANCELLED', 'Startup runtime owner ended.'));
    this.rebuilding = true; this.transitionFailed = false; this.stopBoot();
    this.detachedReady = false;
    // Do not manufacture detach with a fallback timer. SDK 4.0 onDestroy calls
    // Runtime.destroyContext before installClient's native frame remount.
    this.lynxMounted = false;
  }
  private reveal(generation: number): void {
    if (!this.pageActive || !this.visible || generation !== this.hostGeneration || this.rebuilding || this.transitionFailed || this.startupFailed || !this.firstScreen || !this.frontendBooted || !this.frontendReady || this.revealScheduled) return;
    this.revealScheduled = true;
    const visibility = this.startupVisibilityRevision;
    if (!this.afterFrames(generation, 2, (): void => {
      if (!this.lynxMounted || this.rebuilding || this.transitionFailed || this.startupFailed) return;
      if (!this.visible || visibility !== this.startupVisibilityRevision) { this.revealScheduled = false; this.reveal(generation); return; }
      if (!MizarBundleUpdater.shared().reportBooted()) { this.revealScheduled = false; return; }
      this.startupLoading = false; this.clearSnapshot();
      // Commit removal of the ArkUI cover before requesting the real system
      // starting-window release. Neither an asset event nor an OTA ack is a frame.
      if (!this.postFrame((): void => {
        if (!this.pageActive || generation !== this.hostGeneration || this.rebuilding || this.transitionFailed || this.startupFailed) return;
        if (!this.visible || visibility !== this.startupVisibilityRevision) { this.revealScheduled = false; this.reveal(generation); return; }
        this.removeStartingWindow().then((): void => {
          if (!this.pageActive || generation !== this.hostGeneration || this.rebuilding || this.transitionFailed || this.startupFailed) return;
          if (!this.visible || visibility !== this.startupVisibilityRevision) { this.revealScheduled = false; this.reveal(generation); return; }
          this.stopBoot();
          MizarDevelopmentBundle.confirm(this.bundleURL);
          this.startupReleased = true;
          if (this.bundleHost) this.bundleHost.startupConfirmed = true;
          this.settleStartup();
          // 不让网络、磁盘清理或下载失败阻塞首屏回执；仅业务撤窗，不在 IFR 预览触发。
          const updater = MizarBundleUpdater.shared();
          if (updater.getHost() === this.bundleHost && AppStorage.get<boolean>('mizarLocationForeground') !== false) updater.checkAfterFirstScreen();
        }).catch((): void => this.failBundle(generation));
      })) this.failBundle(generation);
    })) this.revealScheduled = false;
  }
  private reportStartupReady(context: LynxContext): Promise<void> {
    if (!this.bundleHost?.ownsContext(context)) return Promise.reject(new MizarBundleBridgeError('CANCELLED', 'Startup runtime owner ended.'));
    if (this.transitionFailed || this.startupFailed) return Promise.reject(new MizarBundleBridgeError('MEDIA_ERROR', 'Startup failed; retry the native loading page.'));
    if (this.startupReleased) return Promise.resolve();
    if (this.startupReplies.length >= 16) return Promise.reject(new MizarBundleBridgeError('RESOURCE_EXHAUSTED', 'Too many startup receipts.'));
    return new Promise<void>((resolve: () => void, reject: (error: MizarBundleBridgeError) => void): void => {
      this.startupReplies.push({ resolve: resolve, reject: reject }); this.frontendReady = true; this.reveal(this.hostGeneration);
    });
  }
  private reportStartupPreview(context: LynxContext): Promise<void> {
    if (!this.bundleHost?.ownsContext(context)) return Promise.reject(new MizarBundleBridgeError('CANCELLED', 'Startup runtime owner ended.'));
    if (this.transitionFailed || this.startupFailed) return Promise.reject(new MizarBundleBridgeError('MEDIA_ERROR', 'Startup failed; retry the native loading page.'));
    if (this.previewReleased || this.startupReleased) return Promise.resolve();
    if (this.previewReplies.length >= 16) return Promise.reject(new MizarBundleBridgeError('RESOURCE_EXHAUSTED', 'Too many preview receipts.'));
    return new Promise<void>((resolve: () => void, reject: (error: MizarBundleBridgeError) => void): void => {
      this.previewReplies.push({ resolve: resolve, reject: reject }); this.previewRequested = true; this.revealPreview(this.hostGeneration);
    });
  }
  private previewGeometry(): boolean {
    try {
      const bounds = this.getUIContext().getComponentUtils().getRectangleById(LYNX_ROOT_ID);
      return Number.isFinite(bounds.size.width) && Number.isFinite(bounds.size.height) && bounds.size.width >= 1 && bounds.size.height >= 1;
    } catch (_) { return false; }
  }
  private revealPreview(generation: number): void {
    // 热更时保留旧画面，预览回执和业务页一起释放；IFR 不可提前撤下快照。
    if (this.bundleSnapshot) return;
    if (!this.pageActive || !this.visible || generation !== this.hostGeneration || !this.lynxMounted || this.rebuilding || this.transitionFailed || this.startupFailed || !this.firstScreen || !this.previewRequested || this.previewReleased || this.previewScheduled) return;
    const context = this.lynxContext, visibility = this.startupVisibilityRevision;
    if (!context || !this.bundleHost?.ownsContext(context)) return;
    this.previewScheduled = true;
    const valid = (): boolean => this.pageActive && generation === this.hostGeneration && this.visible && visibility === this.startupVisibilityRevision && this.lynxContext === context && this.bundleHost?.ownsContext(context) === true && !this.transitionFailed && !this.startupFailed && this.previewGeometry();
    const resume = (): void => { if (this.pageActive && generation === this.hostGeneration) { this.previewScheduled = false; this.revealPreview(generation); } };
    if (!this.afterFrames(generation, 2, (): void => {
      if (!valid()) { resume(); return; }
      // 冷启动 IFR 壳已有真实布局：只释放遮罩，不确认 OTA/开发包，不取消业务启动计时。
      this.startupLoading = false;
      if (!this.postFrame((): void => {
        if (!valid()) { resume(); return; }
        this.removeStartingWindow().then((): void => {
          if (!valid()) { resume(); return; }
          this.previewScheduled = false; this.previewReleased = true; this.settlePreview();
        }).catch((): void => this.failBundle(generation));
      })) this.failBundle(generation);
    })) this.previewScheduled = false;
  }
  private settlePreview(error?: MizarBundleBridgeError): void {
    const replies = this.previewReplies; this.previewReplies = [];
    for (const reply of replies) { if (error) reply.reject(error); else reply.resolve(); }
  }
  private settleStartup(error?: MizarBundleBridgeError): void {
    if (error) this.settlePreview(error);
    else { this.previewReleased = true; this.settlePreview(); }
    const replies = this.startupReplies; this.startupReplies = [];
    for (const reply of replies) { if (error) reply.reject(error); else reply.resolve(); }
  }
  private removeStartingWindow(): Promise<void> {
    const stage = this.startingWindowStage;
    if (!this.pageActive || !stage || AppStorage.get<window.WindowStage>('lynxWindowStage') !== stage) return Promise.reject(new MizarBundleBridgeError('CANCELLED', 'Starting window owner ended.'));
    if (this.startingWindowRemoved) return Promise.resolve();
    if (this.startingWindowRemoval) return this.startingWindowRemoval;
    try {
      this.startingWindowRemoval = stage.removeStartingWindow().then((): void => {
        if (!this.pageActive || AppStorage.get<window.WindowStage>('lynxWindowStage') !== stage) throw new MizarBundleBridgeError('CANCELLED', 'Starting window owner ended.');
        this.startingWindowRemoved = true;
      }).finally((): void => { this.startingWindowRemoval = undefined; });
      return this.startingWindowRemoval;
    } catch (_) { return Promise.reject(new MizarBundleBridgeError('SYSTEM_ERROR', 'Starting window release failed.')); }
  }
  private scheduleBoot(generation: number): void {
    // 旧画面移除后仍有一帧等待启动回执，不能仅根据快照是否还在判断这段时间。
    this.warmBoot = this.bundleSnapshot !== undefined;
    const timeout = MizarDevelopmentBundle.owns(this.bundleURL) ? 45000 : 8000;
    this.armBoot(generation, timeout);
  }
  private stopBoot(): void {
    if (this.bootTimer >= 0) clearTimeout(this.bootTimer);
    this.bootTimer = -1; this.bootRemaining = -1;
  }
  private armBoot(generation: number, timeout: number): void {
    this.stopBoot();
    // 冷启动沿用原截止时间；换包后等待真实前台帧，不把后台停留计入确认窗口。
    if (this.warmBoot && !this.visible) { this.bootRemaining = timeout; return; }
    this.bootDeadline = systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, false) + timeout;
    const timer = setTimeout((): void => {
      if (this.bootTimer === timer && this.pageActive && generation === this.hostGeneration) this.failBundle(generation);
    }, timeout);
    this.bootTimer = timer;
  }
  private failBundle(generation: number): void {
    if (!this.pageActive || generation !== this.hostGeneration || this.rebuilding || this.transitionFailed) return;
    this.stopBoot();
    this.startupFailed = true;
    this.settleStartup(new MizarBundleBridgeError('MEDIA_ERROR', 'Startup failed; retry the native loading page.'));
    const developmentFallback = MizarDevelopmentBundle.fallback(this.bundleURL);
    if (developmentFallback.length > 0) {
      this.bundleURL = developmentFallback;
      if (!this.postFrame((): void => this.beginRebuild(generation))) this.showStartupFailure(generation);
      return;
    }
    if (MizarBundleUpdater.shared().rollbackUnbootedBundle('startup not confirmed')) {
      // Preserve the successful OLD snapshot; never capture a failed white page.
      if (!this.postFrame((): void => this.beginRebuild(generation))) this.showStartupFailure(generation);
    } else this.showStartupFailure(generation);
  }
  private showStartupFailure(generation: number): void {
    this.transitionFailed = true;
    if (!this.bundleSnapshot) this.startupLoading = true;
    // A failure must reveal a committed native retry page, never a blank Lynx
    // frame. It rejects startup waiters rather than manufacturing ready success.
    this.postFrame((): void => {
      if (!this.pageActive || generation !== this.hostGeneration || !this.transitionFailed) return;
      void this.removeStartingWindow().catch((): void => {});
    });
  }
  private retryBundle(): void {
    if (!this.pageActive || !this.transitionFailed) return;
    if (this.detachedReady && !this.lynxMounted) { this.mountDetached(this.hostGeneration); return; }
    if (this.lynxMounted) { const generation = this.hostGeneration; this.postFrame((): void => this.beginRebuild(generation)); }
  }
  private clearSnapshot(): void {
    const snapshot = this.bundleSnapshot; this.bundleSnapshot = undefined; if (!snapshot) return;
    MizarBundleSnapshotLedger.retain(snapshot);
    // The Image must first be removed by an actual display frame. If the UI
    // context cannot produce one, keep the native ledger rather than early-free.
    this.postFrame((): void => { void MizarBundleSnapshotLedger.release(snapshot); });
  }

  private emitVisibilityChanged(force: boolean): void {
    if (!this.lynxContext) return;
    const hidden = !this.visible;
    if (!force && this.lastHidden === hidden) return;
    this.lastHidden = hidden;
    const payload: VisibilityPayload = { hidden: hidden };
    this.lynxContext.sendGlobalEvent('MizarVisibilityChanged', [payload]);
  }

  private emitWindowChanged(force: boolean): void {
    if (!this.lynxContext) return;
    try { this.lynxContext.sendGlobalEvent('MizarKeyboardChanged', [MizarSystem.keyboardInfo()]); } catch (_) {}
    let signature: string = '';
    if (this.hostWindow) {
      try {
        const properties = this.hostWindow.getWindowProperties();
        const screen = properties.displayId === undefined ? undefined : display.getDisplayByIdSync(properties.displayId);
        const orientation = screen?.orientation;
        // Lynx 曝光还会按物理屏幕裁剪。折叠切换时先同步所属屏的像素尺寸，
        // 不用窗口或分栏宽度；即使窗口签名未变，屏幕回执也可能晚到。
        if (screen && Number.isFinite(screen.width) && screen.width > 0 && Number.isFinite(screen.height) && screen.height > 0) {
          try { this.lynxContext.updateScreenMetrics(screen.width, screen.height); } catch (_) {}
        }
        signature = `${properties.displayId}:${orientation}:${JSON.stringify(readHarmonyWindow(this.hostWindow, properties))}`;
      } catch (_) { signature = 'unavailable'; }
    }
    if (!force && this.lastWindowSignature === signature) return;
    this.lastWindowSignature = signature;
    const payload: WindowChangedPayload = {};
    this.lynxContext.sendGlobalEvent('MizarWindowChanged', [payload]);
  }

  build() {
    Stack() {
      if (this.lynxMounted) {
      LynxView({ url: this.bundleURL, modules: this.modules, behaviors: this.behaviors,
        clients: this.clients, onCreate: this.onLynxCreate, templateResourceFetcher: this.templateFetcher,
        mediaResourceFetcher: this.mediaFetcher, genericResourceFetcher: this.genericFetcher, metaData: this.runtimeMetadata })
        .width('100%').height('100%').id(LYNX_ROOT_ID)
      }
      if (this.startupLoading && !this.bundleSnapshot) {
        Stack() {
          // Simple system startWindowIcon is centered at its actual pixel size.
          // Preserve that same source/layout if the OS's 5-second limit expires.
          Image($r('app.media.app_icon')).width('100%').height('100%').objectFit(ImageFit.None)
          Column({ space: 18 }) {
            Blank()
            if (!this.transitionFailed) { LoadingProgress().width(26).height(26).color('#FF5F6D') }
            Text(this.transitionFailed ? '加载失败，请重试' : '加载中').fontSize(14).fontColor('#77808E')
            if (this.transitionFailed) { Button('重试').onClick((): void => this.retryBundle()) }
          }.width('100%').height('100%').padding({ bottom: 72 })
        }.width('100%').height('100%').backgroundColor(Color.White)
      }
      if (this.bundleSnapshot) {
        Image(this.bundleSnapshot).width('100%').height('100%').objectFit(ImageFit.Fill).hitTestBehavior(HitTestMode.Block)
        if (this.transitionFailed) {
          Stack() {
            Column({ space: 12 }) {
              Text('加载失败，请重试').fontColor(Color.White)
              Button('重试').onClick((): void => this.retryBundle())
            }
          }.width('100%').height('100%').backgroundColor('#55000000')
        } else if (this.visible) {
          MizarBundleLoadingPill()
        }
      }
    }.width('100%').height('100%').grayscale(this.windowGrey).expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .onAreaChange((): void => { this.emitWindowChanged(false); this.revealPreview(this.hostGeneration); })
  }
  onBackPress(): boolean {
    if (MizarVideoSession.consumeFullscreenBack()) return true;
    if (this.startupLoading || this.bundleSnapshot || this.rebuilding) return true;
    if (!this.lynxContext || !this.hostClient.canHandleBack()) return false;
    const payload: WindowChangedPayload = {};
    this.lynxContext.sendGlobalEvent('MizarBackRequested', [payload]); return true;
  }
}
