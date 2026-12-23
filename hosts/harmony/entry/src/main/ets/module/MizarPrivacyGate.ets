import { common, Want } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { util } from '@kit.ArkTS';
import { parsePrivacyPrompt, privacyPromptDefaults, PrivacyPromptConfig } from './MizarPrivacyPolicy';

const PRIVACY_ASSET = 'mizar-privacy.json';
const PRIVACY_STORE = 'mizar.native-privacy';
const PRIVACY_VERSION = 'accepted-version';
interface PrivacyRollback { store: preferences.Preferences; version: string }

/** 独立于登录态/MMKV 的原生启动门禁；本模块不导入 Lynx、业务或第三方 SDK。 */
export class MizarPrivacyGate {
  private static owner: MizarPrivacyGate | undefined = undefined;
  private static storageTail: Promise<void> = Promise.resolve();
  private static uncertainRollback: PrivacyRollback | undefined = undefined;
  config: PrivacyPromptConfig = privacyPromptDefaults();
  message: string = '';
  private context: common.UIAbilityContext;
  private accepted: () => void;
  private store: preferences.Preferences | undefined = undefined;
  private disposed: boolean = false;
  private foreground: boolean = false;
  private approved: boolean = false;
  private blocked: boolean = false;
  private rejected: boolean = false;
  private saving: boolean = false;
  private exiting: boolean = false;
  private openingLink: boolean = false;
  private ownedRollback: PrivacyRollback | undefined = undefined;

  constructor(context: common.UIAbilityContext, accepted: () => void) {
    this.context = context; this.accepted = accepted;
    MizarPrivacyGate.owner?.dispose(); MizarPrivacyGate.owner = this;
  }
  static current(): MizarPrivacyGate | undefined { return MizarPrivacyGate.owner; }
  private static sequence<T>(work: () => Promise<T>): Promise<T> {
    const pending = MizarPrivacyGate.storageTail.then(work);
    // 只在物理 Promise 真正结束后续接；UI 超时/Ability 销毁不释放此队列。
    MizarPrivacyGate.storageTail = pending.then((): void => {}, (): void => {});
    return pending;
  }
  private static async restore(record: PrivacyRollback): Promise<void> {
    MizarPrivacyGate.uncertainRollback = record;
    await record.store.put(PRIVACY_VERSION, record.version); await record.store.flush();
    if (MizarPrivacyGate.uncertainRollback === record) MizarPrivacyGate.uncertainRollback = undefined;
  }
  active(): boolean { return !this.disposed && MizarPrivacyGate.owner === this; }
  isApproved(): boolean { return this.active() && this.approved; }
  canAccept(): boolean { return this.active() && !this.approved && !this.blocked && !this.rejected && this.config.enabled; }
  setForeground(value: boolean): void { this.foreground = value; }
  block(message: string): void { if (this.active()) { this.approved = false; this.blocked = true; this.message = message; } }

  async prepare(): Promise<boolean> {
    let timer: number = -1;
    const timedOut = new Promise<boolean>((resolve: (value: boolean) => void): void => {
      timer = setTimeout((): void => { this.block('读取隐私同意记录超时，请退出后重试。'); resolve(false); }, 8000);
    });
    try { return await Promise.race([this.readConfiguration(), timedOut]); }
    finally { if (timer !== -1) clearTimeout(timer); }
  }
  private async readConfiguration(): Promise<boolean> {
    try {
      // 官方清单 API 的空路径代表 rawfile 根目录；只有清单确证缺失才兼容旧包。
      const files = this.context.resourceManager.getRawFileListSync('');
      if (!files.includes(PRIVACY_ASSET)) { this.approved = this.active(); return this.approved; }
      const bytes = this.context.resourceManager.getRawFileContentSync(PRIVACY_ASSET);
      if (bytes.byteLength > 131072) throw new Error('隐私配置过大。');
      this.config = parsePrivacyPrompt(util.TextDecoder.create('utf-8', { fatal: true }).decodeToString(bytes));
      if (!this.config.enabled) { this.approved = this.active(); return this.approved; }
      const store = await preferences.getPreferences(this.context, { name: PRIVACY_STORE });
      if (!this.active() || this.blocked) return false;
      const version = await MizarPrivacyGate.sequence(async (): Promise<preferences.ValueType> => {
        if (MizarPrivacyGate.uncertainRollback) throw new Error('上一次隐私同意记录尚未撤销。');
        return await store.get(PRIVACY_VERSION, '');
      });
      if (!this.active() || this.blocked) return false;
      if (typeof version !== 'string') throw new Error('隐私同意记录无效。');
      this.store = store;
      this.approved = version === this.config.version;
      return this.approved;
    } catch (_) { this.block('暂时无法读取隐私提示或同意记录，请退出后重试。'); return false; }
  }
  async accept(): Promise<boolean> {
    if (!this.canAccept() || !this.foreground || this.saving || this.openingLink || !this.store) return false;
    this.saving = true; this.message = '';
    const store = this.store;
    try {
      return await MizarPrivacyGate.sequence(async (): Promise<boolean> => {
        if (!this.active() || this.rejected) return false;
        if (MizarPrivacyGate.uncertainRollback) throw new Error('隐私记录尚未完成撤销。');
        const previous = await store.get(PRIVACY_VERSION, '');
        if (typeof previous !== 'string') throw new Error('隐私同意记录无效。');
        if (!this.active() || this.rejected) return false;
        const rollback: PrivacyRollback = { store: store, version: previous };
        this.ownedRollback = rollback;
        try {
          await store.put(PRIVACY_VERSION, this.config.version);
          // put 只改内存；只有真实 flush 成功且最后没有拒绝才允许启动 SDK。
          await store.flush();
          if (this.rejected) { await MizarPrivacyGate.restore(rollback); this.ownedRollback = undefined; return false; }
          if (!this.active()) return false;
          this.approved = true; this.accepted(); return true;
        } catch (_) {
          // 无论 put/flush 是否部分成功，都串行恢复写入前的实际版本。
          try { await MizarPrivacyGate.restore(rollback); this.ownedRollback = undefined; }
          catch (_) { this.block('隐私同意记录尚未安全撤销，请稍后重试退出。'); }
          if (this.active() && !this.blocked) this.message = '无法保存隐私同意记录，请检查存储空间后重试。';
          return false;
        }
      });
    } catch (_) {
      if (this.active()) this.block('隐私同意记录暂不可用，请退出后重试。');
      return false;
    } finally { this.saving = false; }
  }
  async refuse(): Promise<void> {
    if (!this.active() || this.exiting) return;
    if (this.approved) {
      // 已明确同意并持久化是终态；业务尚未挂载时的返回只退出，不是撤回隐私授权。
      this.exiting = true;
      try { await this.context.terminateSelf(); }
      catch (_) { if (this.active()) this.message = '暂时无法退出，请使用系统返回键重试。'; }
      finally { this.exiting = false; }
      return;
    }
    this.rejected = true; this.approved = false; this.exiting = true;
    const cleanup = MizarPrivacyGate.sequence(async (): Promise<void> => {
      const uncertain = MizarPrivacyGate.uncertainRollback;
      if (uncertain) await MizarPrivacyGate.restore(uncertain);
      if (this.ownedRollback && this.ownedRollback !== uncertain) await MizarPrivacyGate.restore(this.ownedRollback);
      this.ownedRollback = undefined;
    }).then(async (): Promise<void> => {
      if (this.active()) await this.context.terminateSelf();
    }).catch((): void => {
      if (this.active()) this.block('隐私同意记录尚未安全撤销，暂不能完成退出，请稍后重试。');
    }).finally((): void => { this.exiting = false; });
    let timer: number = -1;
    try {
      await Promise.race([cleanup, new Promise<void>((resolve: () => void): void => {
        timer = setTimeout((): void => {
          if (this.active()) this.message = '仍在撤销隐私同意记录，尚未完成退出；请稍后重试。';
          resolve();
        }, 8000);
      })]);
    } finally { if (timer !== -1) clearTimeout(timer); }
  }
  async openAgreement(id: string): Promise<boolean> {
    if (!this.active() || !this.foreground || this.rejected || this.approved || this.saving || this.openingLink) return false;
    const agreement = this.config.agreements.find((value): boolean => value.id === id);
    if (!agreement) return false;
    this.openingLink = true; this.message = '';
    try {
      const want: Want = { bundleName: 'com.huawei.hmos.browser', action: 'ohos.want.action.viewData',
        entities: ['entity.system.browsable'], uri: agreement.url };
      await this.context.startAbility(want);
      return this.active();
    } catch (_) { if (this.active()) this.message = '协议暂时无法在系统浏览器打开，请稍后重试；尚未记录同意。'; return false; }
    finally { this.openingLink = false; }
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.foreground = false; this.accepted = (): void => {};
    if (MizarPrivacyGate.owner === this) MizarPrivacyGate.owner = undefined;
  }
}
