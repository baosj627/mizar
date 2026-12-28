import { common, Want, AbilityConstant, Configuration } from '@kit.AbilityKit';
import { deviceInfo } from '@kit.BasicServicesKit';
import { window } from '@kit.ArkUI';
import { LynxEnv, LynxServiceCenter, LynxServiceType, MemoryPressureLevel } from '@lynx/lynx';
import { LynxHttpService } from '@lynx/lynx_http_service';
import { LynxImageService } from '@lynx/lynx_image_service';
import { CacheStrategy, ImageKnife } from '@ohos/imageknifepro';
import BuildProfile from 'BuildProfile';
import { MizarRuntime } from './MizarRuntime';
import { MizarBundleUpdater } from './MizarBundleUpdater';
import { MizarAppState } from './MizarAppState';
import { MizarSystemPreferences } from './MizarSystemPreferences';
import { MizarAppEnter } from './MizarAppEnter';
import { MizarAppControl } from './MizarAppControl';
import { MizarWindowControls } from './MizarWindowControls';
import { MizarMemoryWarning } from './MizarMemoryWarning';
import { MizarDevelopmentBundle } from './MizarDevelopmentBundle';
import { MizarLocalNotifications } from './MizarLocalNotifications';
import { MizarScreenPrivacy } from './MizarScreenPrivacy';

// 与 LynxImageService 共用解码后的 PixelMap LRU。24 MiB 可保留约 50 张 350² RGBA 缩图；
// 单独约束条目数，避免大量小图常驻。只收紧更大的预算，不触碰磁盘缓存或活动节点。
function limitDecodedImageCache(): void {
  try {
    const cache = ImageKnife.getInstance();
    const entries = cache.getCacheLimitNum(CacheStrategy.MEMORY);
    const bytes = cache.getCacheLimitSize(CacheStrategy.MEMORY);
    if (entries === undefined || bytes === undefined || !Number.isSafeInteger(entries) ||
      !Number.isSafeInteger(bytes) || entries <= 0 || bytes <= 0) return;
    const maxEntries = Math.min(entries, 96);
    const maxBytes = Math.min(bytes, 24 * 1024 * 1024);
    if (entries !== maxEntries || bytes !== maxBytes) {
      cache.setCacheLimit(CacheStrategy.MEMORY, maxEntries, maxBytes);
    }
    if (BuildProfile.DEBUG) {
      console.info('[Mizar] Decoded image cache limit (entries/bytes): ' + entries + '/' + bytes + ' -> ' +
        cache.getCacheLimitNum(CacheStrategy.MEMORY) + '/' + cache.getCacheLimitSize(CacheStrategy.MEMORY));
    }
  } catch (_) {
    // 图片预算属于可选优化；不影响已有缓存就绪与页面挂载。
    if (BuildProfile.DEBUG) console.warn('[Mizar] 无法调整解码图片缓存，沿用原生预算。');
  }
}

/** 仅在隐私门禁放行后动态导入；保留原来的原生启动与生命周期顺序。 */
export class MizarNativeStartup {
  private context: common.UIAbilityContext;
  private imageServiceReady: Promise<void> = Promise.resolve();
  private wasBackground: boolean = false;
  private resumeMount: (() => void) | undefined = undefined;
  private bundleWasReady: boolean = false;
  private entryBackground: boolean = false;
  private entryDelivered: boolean = false;
  private disposed: boolean = false;
  constructor(context: common.UIAbilityContext) { this.context = context; }
  start(want: Want, launchParam: AbilityConstant.LaunchParam, justAccepted: boolean): void {
    if (this.disposed) return;
    // 原生图片服务依赖同一 ImageKnife 文件缓存初始化；不能提前到隐私同意之前。
    this.imageServiceReady = ImageKnife.getInstance().initFileCache(this.context).then((): void => {
      if (!this.disposed) limitDecodedImageCache();
    });
    void this.imageServiceReady.catch((): void => { console.error('[Mizar] 原生图片服务初始化失败。'); });
    MizarLocalNotifications.capture(want);
    MizarDevelopmentBundle.capture(want);
    MizarDevelopmentBundle.attach(this.context);
    MizarMemoryWarning.created(this.context);
    MizarAppState.created(this.context);
    MizarAppEnter.launch(this.context, want, launchParam);
    MizarAppControl.created(this.context);
    MizarWindowControls.created(this.context);
    MizarRuntime.downloadCreated(this.context);
    MizarBundleUpdater.shared().attach(this.context, '', justAccepted);
    LynxServiceCenter.registerService(LynxServiceType.Http, LynxHttpService.instance);
    LynxServiceCenter.registerService(LynxServiceType.Image, LynxImageService.instance);
    LynxEnv.initialize(this.context);
    const appInfo = new Map<string, string>();
    appInfo.set('App', BuildProfile.MIZAR_HOST_NAME); appInfo.set('AppVersion', '0.1.0'); LynxEnv.setAppInfo(appInfo);
  }
  foreground(): void {
    if (this.disposed) return;
    void MizarScreenPrivacy.foreground(this.context).catch((_error: Error): void => {});
    MizarAppState.transition(this.context, 'foreground'); MizarSystemPreferences.foreground(this.context);
    MizarAppControl.foreground(this.context); MizarWindowControls.foreground(this.context); MizarRuntime.downloadForeground(this.context);
    if (this.entryBackground && !this.entryDelivered) MizarAppEnter.resume(this.context);
    this.entryBackground = false; this.entryDelivered = false;
    AppStorage.setOrCreate<boolean>('mizarLocationForeground', true);
    if (this.wasBackground) {
      this.wasBackground = false;
      this.releaseMount();
      const updater = MizarBundleUpdater.shared();
      if (this.bundleWasReady) updater.resumePendingAfterBackground();
      // 撤窗回执可能晚于 Ability 退后台：只补首屏静默检查，不解除切包保护。
      else if (updater.startupConfirmed) updater.checkAfterFirstScreen();
    }
  }
  background(): void {
    if (this.disposed) return;
    // 进入后台时记录，不能让稍晚到达的首屏回执把同意协议期间的切换误算为一次恢复。
    this.bundleWasReady = MizarBundleUpdater.shared().startupConfirmed;
    void MizarScreenPrivacy.background(this.context).catch((_error: Error): void => {});
    MizarAppState.transition(this.context, 'background'); MizarAppControl.background(this.context); MizarWindowControls.background(this.context);
    MizarRuntime.downloadBackground(this.context); this.entryBackground = true; this.entryDelivered = false; this.wasBackground = true;
    AppStorage.setOrCreate<boolean>('mizarLocationForeground', false); MizarRuntime.locationBackground();
  }
  configuration(configuration: Configuration): void { if (!this.disposed) MizarSystemPreferences.configurationChanged(this.context, configuration); }
  newWant(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    if (this.disposed) return;
    MizarLocalNotifications.capture(want); MizarAppEnter.reenter(this.context, want, launchParam);
    if (this.entryBackground) this.entryDelivered = true;
  }
  memory(level: AbilityConstant.MemoryLevel): void {
    if (this.disposed) return;
    MizarMemoryWarning.memory(this.context, level);
    // 仅转发系统的真实内存压力。Ark 的 MODERATE=0，而 Lynx 的 0 是 NONE，不能透传数值。
    let pressure = MemoryPressureLevel.NONE;
    if (level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_CRITICAL) {
      pressure = MemoryPressureLevel.CRITICAL;
    } else if (level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_MODERATE ||
      level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_LOW) {
      pressure = MemoryPressureLevel.MODERATE;
    } else if (deviceInfo.sdkApiVersion >= 24) {
      if (level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_BACKGROUND_CRITICAL) {
        pressure = MemoryPressureLevel.CRITICAL;
      } else if (level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_BACKGROUND_MODERATE ||
        level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_BACKGROUND_LOW) {
        pressure = MemoryPressureLevel.MODERATE;
      }
    }
    if (pressure !== MemoryPressureLevel.NONE) {
      try { LynxEnv.trimMemory(pressure); } catch (_) { /* SDK 回调异常不能影响宿主生命周期。 */ }
    }
  }
  private releaseMount(): void {
    const resume = this.resumeMount;
    this.resumeMount = undefined;
    if (resume) resume();
  }
  private waitForForeground(): Promise<void> {
    return new Promise<void>((resolve: () => void): void => { this.resumeMount = resolve; });
  }
  async mount(windowStage: window.WindowStage, current: () => boolean, replacePrivacy: boolean): Promise<void> {
    if (this.disposed || !current()) return;
    this.releaseMount(); // 新窗口接管，唤醒旧任务使其按窗口代次退出。
    // Lynx 自己观察此 SDK 键；同意之前不写入，也不加载任何业务页。
    AppStorage.setOrCreate<window.WindowStage>('lynxWindowStage', windowStage);
    let mainWindow: window.Window | undefined = undefined;
    try {
      mainWindow = await windowStage.getMainWindow(); await this.imageServiceReady;
      // 图片和窗口准备都可能跨过前后台切换；只在当前前台窗口提交布局与根页面。
      while (this.wasBackground && !this.disposed && current()) await this.waitForForeground();
      if (this.disposed || !current()) return;
      MizarWindowControls.attach(this.context, mainWindow); await mainWindow.setWindowLayoutFullScreen(true);
      if (this.disposed || !current()) return;
      AppStorage.setOrCreate<window.Window>('mizarMainWindow', mainWindow);
    } catch (_) { /* 全屏布局失败仍可进入首页。挂载失败则交给入口处理，不能重复加载。 */ }
    while (this.wasBackground && !this.disposed && current()) await this.waitForForeground();
    if (this.disposed || !current()) return;
    if (replacePrivacy) {
      // 同一个 WindowStage 二次 loadContent 会拆除正在绘制的 UIContent。只替换隐私页，
      // 不把它留在返回栈；普通冷启动及重建的新窗口仍需首次装载根页面。
      const host = mainWindow ?? windowStage.getMainWindowSync();
      await host.getUIContext().getRouter().replaceUrl({ url: 'pages/Index' });
    } else {
      await windowStage.loadContent('pages/Index');
    }
  }
  detachWindow(): void {
    if (this.disposed) return;
    this.releaseMount();
    MizarAppState.transition(this.context, 'unknown'); MizarAppControl.background(this.context);
    MizarWindowControls.background(this.context); MizarWindowControls.detach(this.context); MizarRuntime.downloadBackground(this.context);
    AppStorage.setOrCreate<boolean>('mizarLocationForeground', false); MizarRuntime.locationBackground();
    AppStorage.delete('mizarMainWindow'); AppStorage.delete('lynxWindowStage');
  }
  destroy(): void {
    if (this.disposed) return; this.disposed = true;
    this.releaseMount();
    MizarMemoryWarning.retire(this.context); MizarAppState.retire(this.context); MizarAppEnter.retire(this.context);
    MizarAppControl.retire(this.context); MizarWindowControls.retire(this.context); MizarRuntime.downloadRetire(this.context);
  }
}
