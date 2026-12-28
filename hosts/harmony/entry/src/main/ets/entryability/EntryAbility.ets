import { UIAbility, Want, AbilityConstant, Configuration } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { MizarPrivacyGate } from '../module/MizarPrivacyGate';

interface NativeStartup {
  start(want: Want, launchParam: AbilityConstant.LaunchParam, justAccepted: boolean): void;
  foreground(): void; background(): void; configuration(configuration: Configuration): void;
  newWant(want: Want, launchParam: AbilityConstant.LaunchParam): void; memory(level: AbilityConstant.MemoryLevel): void;
  mount(stage: window.WindowStage, current: () => boolean, replacePrivacy: boolean): Promise<void>; detachWindow(): void; destroy(): void;
}
interface PendingWant { want: Want; launchParam: AbilityConstant.LaunchParam }

export default class EntryAbility extends UIAbility {
  private privacy: MizarPrivacyGate | undefined = undefined;
  private privacyPrepared: Promise<boolean> = Promise.resolve(false);
  private native: NativeStartup | undefined = undefined;
  private starting: Promise<void> | undefined = undefined;
  private launch: PendingWant | undefined = undefined;
  private reentry: PendingWant | undefined = undefined;
  private configuration: Configuration | undefined = undefined;
  private stage: window.WindowStage | undefined = undefined;
  private alive: boolean = true;
  private foreground: boolean = false;
  private justAccepted: boolean = false;
  private abilityGeneration: number = 0;
  private windowStageGeneration: number = 0;
  private privacyWindowGeneration: number = -1;
  private privacyReadyGeneration: number = -1;
  private mountedWindowGeneration: number = -1;

  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    const generation = ++this.abilityGeneration;
    // 原始启动参数仅暂存；通知、开发 bundle 与业务入口解析同样要等隐私同意。
    this.launch = { want: want, launchParam: launchParam };
    this.privacy = new MizarPrivacyGate(this.context, (): void => {
      if (this.alive && generation === this.abilityGeneration) {
        this.justAccepted = true;
        void this.startNative();
      }
    });
    this.privacyPrepared = this.privacy.prepare().then((approved: boolean): boolean => {
      if (!this.alive || generation !== this.abilityGeneration) return false;
      if (approved) void this.startNative();
      return approved;
    });
  }
  onForeground(): void {
    this.foreground = true; this.privacy?.setForeground(true);
    if (this.native) {
      this.native.foreground();
      if (this.stage) this.mountNative(this.stage, this.windowStageGeneration);
    }
    else if (this.privacy?.isApproved()) void this.startNative();
  }
  onBackground(): void { this.foreground = false; this.privacy?.setForeground(false); this.native?.background(); }
  onConfigurationUpdate(configuration: Configuration): void { this.configuration = configuration; this.native?.configuration(configuration); }
  onNewWant(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    if (this.native) this.native.newWant(want, launchParam);
    else this.reentry = { want: want, launchParam: launchParam }; // 保留门禁期间最新重入，不提前唤醒业务。
  }
  onMemoryLevel(level: AbilityConstant.MemoryLevel): void { this.native?.memory(level); }
  onWindowStageCreate(windowStage: window.WindowStage): void {
    this.stage = windowStage; const generation = ++this.windowStageGeneration;
    void this.privacyPrepared.then((): void => {
      if (!this.currentWindow(windowStage, generation)) return;
      if (this.native) this.mountNative(windowStage, generation);
      else if (this.privacy?.isApproved()) void this.startNative();
      else void this.showPrivacy(windowStage, generation);
    });
  }
  private currentWindow(stage: window.WindowStage, generation: number): boolean {
    return this.alive && this.stage === stage && this.windowStageGeneration === generation;
  }
  private async showPrivacy(stage: window.WindowStage, generation: number): Promise<void> {
    if (!this.currentWindow(stage, generation) || this.native) return;
    if (this.privacyWindowGeneration === generation || this.mountedWindowGeneration === generation) {
      // 根页面已经发起装载，启动失败时不能再次销毁并重建 UIContent。
      this.showStartupError(stage);
      return;
    }
    this.privacyWindowGeneration = generation;
    try {
      await stage.loadContent('pages/Privacy');
    } catch (_) {
      if (this.currentWindow(stage, generation)) this.failStartup();
      return;
    }
    if (!this.currentWindow(stage, generation)) return;
    // 窗口重建时，旧页触发的同意记录可能先于新窗口的根路由就绪。
    this.privacyReadyGeneration = generation;
    if (this.native) this.mountNative(stage, generation);
  }
  private showStartupError(stage: window.WindowStage): void {
    try { stage.getMainWindowSync().getUIContext().getPromptAction().showToast({ message: '应用启动失败，请退出后重试。' }); }
    catch (_) { /* 窗口可能已经关闭。 */ }
  }
  private failStartup(): void {
    this.native?.destroy(); this.native = undefined;
    this.privacy?.block('应用启动失败，请退出后重试。');
    if (this.stage) void this.showPrivacy(this.stage, this.windowStageGeneration);
  }
  private mountNative(stage: window.WindowStage, generation: number): void {
    if (!this.foreground || !this.privacy?.isApproved() || this.mountedWindowGeneration === generation) return;
    if (this.privacyWindowGeneration === generation && this.privacyReadyGeneration !== generation) return;
    this.mountedWindowGeneration = generation;
    const current = (): boolean => this.currentWindow(stage, generation) && this.privacy?.isApproved() === true;
    void this.native?.mount(stage, current, this.privacyWindowGeneration === generation).catch((): void => {
      if (current()) this.failStartup();
    });
  }
  private startNative(): Promise<void> {
    if (!this.alive || !this.foreground || !this.privacy?.isApproved() || !this.launch) return Promise.resolve();
    if (this.starting) return this.starting;
    const generation = this.abilityGeneration;
    this.starting = (async (): Promise<void> => {
      // 固定路径动态导入，连原生 SDK 模块的求值副作用也延后到已同意之后。
      const module: ESObject = await import('../module/MizarNativeStartup');
      if (!this.alive || generation !== this.abilityGeneration || !this.privacy?.isApproved()) return;
      this.native = new module.MizarNativeStartup(this.context) as NativeStartup;
      this.native.start(this.launch!.want, this.launch!.launchParam, this.justAccepted);
      if (this.configuration) this.native.configuration(this.configuration);
      if (this.reentry) { this.native.newWant(this.reentry.want, this.reentry.launchParam); this.reentry = undefined; }
      if (this.foreground) this.native.foreground(); else this.native.background();
      if (this.stage) this.mountNative(this.stage, this.windowStageGeneration);
    })().catch((): void => {
      if (!this.alive || generation !== this.abilityGeneration) return;
      this.failStartup();
    });
    return this.starting;
  }
  onWindowStageDestroy(): void { this.windowStageGeneration++; this.mountedWindowGeneration = -1; this.stage = undefined; this.native?.detachWindow(); }
  onDestroy(): void {
    this.alive = false; this.abilityGeneration++; this.windowStageGeneration++; this.stage = undefined;
    this.privacy?.dispose(); this.native?.destroy(); this.native = undefined; this.launch = undefined; this.reentry = undefined;
  }
}
