import type { BundleResumeSnapshot, BundleUpdateAPI, BundleUpdateState } from './bundle-update.ts';
import type { Mizar } from './types.ts';
import type { NetworkPolicy } from './network-policy.ts';

// The scheduler may retry a busy runtime, but not a failed native capture.
// The public API still checks the same gate at the actual commit boundary.
export const bundleActivationBusy = new WeakMap<object, () => boolean>();
/** Per-reply native hint. Not part of the public update state or persisted snapshot. */
export const deferManifestPoll = Symbol('deferManifestPoll');
/** 首次进入时已下载、仅安全导航后可用。提示不进入公开状态或恢复数据。 */
export const navigationPending = Symbol('navigationPending');
/** 仅标记调度器本次已通过导航检查的调用，普通 apply 不能提前放行。 */
export const navigationHandoffs = new WeakSet<object>();

type Reason = 'idle' | 'navigation';
interface SchedulerOptions {
  api: Pick<BundleUpdateAPI, 'getBundleUpdateState' | 'checkBundleUpdate'> & { getNetworkPolicy?(): NetworkPolicy };
  foreground?: boolean;
  pendingChanged?(pending: boolean): void;
  enabledChanged?(enabled: boolean): void;
  canApply(reason: Reason): boolean;
  apply(afterNavigation: boolean): Promise<boolean>;
  warn(error: unknown): void;
}

/** Native hosts own download, verification, boot and rollback. JS only chooses a safe handoff point. */
export function createBundleUpdateScheduler(options: SchedulerOptions) {
  const { api } = options;
  let foreground = options.foreground ?? true;
  let disposed = false, enabled = false, pending = false, applying = false, waitForNavigation = false;
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let releaseNetwork: (() => void) | undefined;
  let network: NetworkPolicy | undefined;
  let initialization: Promise<BundleUpdateState | undefined> | undefined;
  let earlyReady = false;
  let navigationOnly = false;
  const running = () => !disposed && enabled && foreground;
  const active = () => running() && !applying;
  const supported = (state: BundleUpdateState) => state.mode === 'native-manifest' && state.enabled;
  const warn = (error: unknown) => {
    if (!disposed && (error as { code?: string })?.code !== 'UNSUPPORTED') options.warn(error);
  };
  function setEnabled(value: boolean) {
    if (enabled === value) return;
    enabled = value;
    if (!enabled) {
      if (pollTimer !== undefined) clearTimeout(pollTimer);
      pollTimer = undefined;
      releaseNetwork?.();
      releaseNetwork = undefined;
    }
    try { options.enabledChanged?.(enabled); } catch (error) { warn(error); }
  }
  function markPending(value: boolean) {
    if (pending === value) return;
    pending = value;
    try { options.pendingChanged?.(value); } catch (error) { warn(error); }
  }
  function readPending(state: BundleUpdateState, ready = false) {
    navigationOnly = enabled && navigationPending in state;
    markPending(enabled && (ready || state.pending || navigationOnly));
  }
  function cancel() {
    revision++;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    markPending(false);
    cancel();
    setEnabled(false);
  }
  function schedule(reason: Reason) {
    if (!active() || !pending) return;
    cancel();
    if (reason === 'idle' && (waitForNavigation || navigationOnly)) return;
    waitForNavigation = false;
    const token = revision;
    const current = () => token === revision && active();
    const blocked = () => bundleActivationBusy.get(api)?.() || !options.canApply(reason);
    let retries = 18;
    const retry = () => {
      // A single bounded quiet window; a new gesture, route or visibility change supersedes it.
      if (current() && retries-- > 0) timer = setTimeout(attempt, 800);
    };
    async function attempt() {
      timer = undefined;
      if (!current()) return;
      try {
        if (blocked()) return retry();
        const state = await api.getBundleUpdateState();
        if (!current()) return;
        setEnabled(supported(state));
        readPending(state);
        if (!pending || (navigationOnly && reason !== 'navigation')) return;
        if (state.awaitingBoot || blocked()) return retry();
        applying = true;
        // A failed snapshot can re-emit ready. Never re-enter or loop on that signal.
        waitForNavigation = true;
        try { if (await options.apply(navigationOnly)) dispose(); }
        finally { applying = false; }
      } catch (error) { warn(error); }
    }
    timer = setTimeout(attempt, reason === 'navigation' ? 400 : 1200);
  }
  async function refresh(check: boolean) {
    const token = revision;
    try {
      const state = await api.getBundleUpdateState();
      if (token !== revision || !active()) return;
      setEnabled(supported(state));
      readPending(state);
      if (!enabled) return;
      if (pending) schedule('idle');
      else if (check && !(deferManifestPoll in state) && !state.awaitingBoot && network?.canPrefetch()) await api.checkBundleUpdate();
    } catch (error) { warn(error); }
  }
  function poll() {
    if (!running() || !network || pollTimer !== undefined) return;
    pollTimer = setTimeout(async () => {
      pollTimer = undefined;
      if (active() && !pending) await refresh(true);
      poll();
    }, 5 * 60_000);
  }
  async function initialize() {
    if (disposed) return;
    const token = revision;
    try {
      const state = await api.getBundleUpdateState();
      if (disposed) return;
      setEnabled(supported(state));
      if (enabled) {
        // Ready may have arrived during an older initial bridge read.
        readPending(state, earlyReady);
        schedule('idle');
        if (!pending && token !== revision && foreground) void refresh(false);
        try {
          network = api.getNetworkPolicy?.();
          releaseNetwork = network?.start();
          poll();
        } catch (error) { warn(error); }
      }
      return state;
    } catch (error) { warn(error); }
  }
  return {
    initialize() { return initialization ??= initialize(); },
    bundleReady() {
      if (disposed || applying) return;
      if (pending) {
        // JS 可能先于宿主恢复前台；原生解除首屏保护后的通知需要重读，不能覆盖进行中的导航。
        if (navigationOnly && active() && timer === undefined) void refresh(false);
        return;
      }
      if (!enabled) { earlyReady = true; return; }
      markPending(true);
      schedule('idle');
    },
    navigationChanged() { if (pending) schedule('navigation'); },
    activity() { if (pending) schedule('idle'); },
    setForeground(value: boolean) {
      if (disposed || value === foreground) return;
      foreground = value;
      cancel();
      if (pollTimer !== undefined) clearTimeout(pollTimer);
      pollTimer = undefined;
      if (!running()) return;
      poll();
      if (applying) return;
      waitForNavigation = false;
      // Native foreground checks are independent; recover a ready signal missed while hidden.
      void refresh(false);
    },
    dispose,
  };
}

/** 自定义壳只提供当前页面策略和序列化方式；路由归属与切换时机由运行时统一管理。 */
export interface BundleUpdateShell {
  restore(snapshot: BundleResumeSnapshot): void;
  /** 包含暂存在其他分栏的页面。返回 null 表示正在切页、存在离开守卫或其他业务阻塞。 */
  routes(): { paths: readonly string[]; idle: boolean } | null;
  capture(): Pick<BundleResumeSnapshot, 'stack' | 'state'>;
}

/** 每个原生页面运行时一个会话。仅在真实前端首帧后调用 ready，不用 mounted 代替。 */
export function createBundleUpdateSession(options: {
  api: Mizar; shell: BundleUpdateShell;
  appId: string; environment: string; deferRoutes: readonly string[];
  blocked(): boolean; warn(error: unknown): void;
  enabledChanged?(enabled: boolean): void; pendingChanged?(pending: boolean): void;
}) {
  const { api, shell, deferRoutes } = options;
  let disposed = false, native = false, reported = false, confirmed = false;
  let startup: Promise<boolean> | undefined;
  const scheduler = createBundleUpdateScheduler({
    api, warn: options.warn, enabledChanged: options.enabledChanged, pendingChanged: options.pendingChanged,
    canApply(reason) {
      if (!confirmed || options.blocked()) return false;
      const routes = shell.routes();
      if (!routes?.paths.length || (reason === 'idle' && !routes.idle)) return false;
      return !routes.paths.some(path => deferRoutes.some(prefix => path === prefix || path.startsWith(prefix + '/')));
    },
    async apply(afterNavigation) {
      const { stack, state } = shell.capture();
      const resumeStack: BundleResumeSnapshot = { v: 1, appId: options.appId, environment: options.environment,
        stack, ...(state ? { state } : {}) };
      const input = { resumeStack };
      if (afterNavigation) navigationHandoffs.add(input);
      return (await api.applyPendingBundle(input)).applied;
    },
  });
  const stopState = api.on?.('mizar:bundleStateChanged', scheduler.activity);
  async function initialize() {
    const state = await scheduler.initialize();
    if (disposed || state?.mode !== 'native-manifest') return false;
    native = true;
    if (!state.resume) return false;
    try { shell.restore(state.resume); }
    catch (error) { options.warn(error); }
    // 页面已下线也属于热恢复，保留新包根页，不重新展示冷启动内容。
    return true;
  }
  return {
    ...scheduler,
    initialize() { return startup ??= initialize(); },
    ready() {
      if (disposed || !native || reported) return;
      reported = true;
      // 即使存储故障禁用了下载，原生也仍需收到首屏回执。
      void api.reportBundleBooted().then(() => {
        if (!disposed) confirmed = true;
      }).catch(error => { if (!disposed) options.warn(error); });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopState?.();
      scheduler.dispose();
    },
  };
}
