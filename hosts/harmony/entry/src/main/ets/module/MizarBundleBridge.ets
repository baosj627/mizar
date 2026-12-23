import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { LynxContext } from '@lynx/lynx';
import { MizarBundleUpdater, MizarBundleHost } from './MizarBundleUpdater';
import { validateBundleResume, BundleResumeStack, MizarBundleBridgeError } from './MizarBundleResumePolicy';
interface ApplyArgs { resumeStack?: BundleResumeStack; afterNavigation?: boolean }
interface BundleApplyResult { applied: boolean }
interface BundleState { mode: string; enabled: boolean; pending: boolean; current: string; awaitingBoot: boolean; resume?: BundleResumeStack }
/** One current native Lynx owner. An old context cannot see the new resume or
 * promote/report a different context after a renderer-generation switch. */
export class MizarBundleBridge {
  static readonly operations: string[] = ['getBundleUpdateState', 'checkBundleUpdate', 'applyPendingBundle', 'reportBundleBooted'];
  private static owner: LynxContext | undefined;
  private static context: common.UIAbilityContext | undefined;
  private static host: MizarBundleHost | undefined;
  static bind(owner: LynxContext, context: common.UIAbilityContext, host: MizarBundleHost): void { MizarBundleBridge.owner = owner; MizarBundleBridge.context = context; MizarBundleBridge.host = host; }
  static unbind(owner: LynxContext): void { if (MizarBundleBridge.owner === owner) { MizarBundleBridge.owner = undefined; MizarBundleBridge.context = undefined; MizarBundleBridge.host = undefined; } }
  static handles(action: string): boolean { return action === 'reportStartupReady' || action === 'reportStartupPreview' || MizarBundleBridge.operations.includes(action); }
  static capabilities(owner: LynxContext): string[] { return MizarBundleBridge.owner === owner && MizarBundleBridge.host?.ownsContext(owner) === true && MizarBundleUpdater.shared().enabled() ? MizarBundleBridge.operations : []; }
  static async invoke(owner: LynxContext, action: string, json: string, markNavigationPending?: () => void): Promise<Object | null> {
    if (owner !== MizarBundleBridge.owner || !MizarBundleBridge.context || !MizarBundleBridge.host || !MizarBundleBridge.host.ownsContext(owner)) throw new MizarBundleBridgeError('CANCELLED', 'Bundle runtime owner ended.');
    if (action !== 'reportStartupReady' && action !== 'reportStartupPreview' && !MizarBundleUpdater.shared().enabled()) throw new MizarBundleBridgeError('UNSUPPORTED', 'Bundle updating is not enabled on this host.');
    if (typeof json !== 'string' || new util.TextEncoder().encodeInto(json).byteLength > 66000) throw new MizarBundleBridgeError('RESOURCE_EXHAUSTED', 'Bundle arguments exceed the bounded limit.');
    let input: Object;
    try { input = JSON.parse(json) as Object; } catch (_) { throw new MizarBundleBridgeError('INVALID_ARGUMENT', 'Invalid bundle arguments.'); }
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key: string): boolean => action !== 'applyPendingBundle' || (key !== 'resumeStack' && key !== 'afterNavigation'))) throw new MizarBundleBridgeError('INVALID_ARGUMENT', 'Invalid bundle arguments.');
    const updater = MizarBundleUpdater.shared(), host = MizarBundleBridge.host;
    // Internal bootstrap acknowledgement: no public mz capability and no OTA
    // enablement dependency. The real host settles only after native release.
    if (action === 'reportStartupReady' || action === 'reportStartupPreview') {
      if (action === 'reportStartupPreview') await host.startupPreview(owner);
      else await host.startupReady(owner);
      if (owner !== MizarBundleBridge.owner || host !== MizarBundleBridge.host || !host.ownsContext(owner)) throw new MizarBundleBridgeError('CANCELLED', 'Startup runtime owner ended.');
      return null;
    }
    if (action === 'getBundleUpdateState') {
      const result: BundleState = { mode: 'native-manifest', enabled: true, pending: updater.hasPending(), current: updater.currentLabel(), awaitingBoot: updater.isAwaitingBoot() };
      if (updater.resumeStack()) result.resume = validateBundleResume(JSON.parse(updater.resumeStack()) as Object, MizarBundleBridge.context);
      // 提示与状态同步取样，放在桥接信封中，旧 JS 的状态字段白名单保持不变。
      if (updater.hasNavigationPending()) markNavigationPending?.();
      return result;
    }
    if (action === 'checkBundleUpdate') { await updater.checkForUpdate('manual'); if (owner !== MizarBundleBridge.owner || !host.ownsContext(owner)) throw new MizarBundleBridgeError('CANCELLED', 'Bundle runtime owner ended.'); return null; }
    if (action === 'applyPendingBundle') {
      const args = input as ApplyArgs;
      if (args.afterNavigation !== undefined && (args.afterNavigation !== true || args.resumeStack === undefined)) {
        throw new MizarBundleBridgeError('INVALID_ARGUMENT', 'Navigation handoff requires a resume stack.');
      }
      const resume = args.resumeStack === undefined ? '' : JSON.stringify(validateBundleResume(args.resumeStack, MizarBundleBridge.context));
      const result: BundleApplyResult = { applied: await host.applyPendingBundle(resume, args.afterNavigation === true) };
      return result;
    }
    if (action === 'reportBundleBooted') { host.bundleBooted(owner); return null; }
    throw new MizarBundleBridgeError('UNSUPPORTED', 'Unknown bundle operation.');
  }
}
