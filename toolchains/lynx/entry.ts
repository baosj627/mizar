import type { NativeStartupBridge } from './native-startup-lifetime.ts';
interface LynxHost {
  createSelectorQuery?(): { select(selector: string): { invoke(options: { method: string; params: object; success(value: unknown): void; fail(): void }): { exec(): void } } };
  getJSModule?(name: string): { addListener(event: string, handler: (value?: any) => void): void; removeListener?(event: string, handler: (value?: any) => void): void };
}

declare const lynx: LynxHost | undefined;
declare const lynxCoreInject: LynxCardInjection | undefined;
import { createApp, h, nextTick } from 'vue-lynx';
import { installApplicationPinia } from '@mizar/pinia';
import { configureMizar, mz } from '@mizar/core';
// Platform bootstrap must not evaluate the Taro barrel: its optional local QR
// decoder is a CommonJS dependency with top-level initialization side effects.
import { createLynxAdapter } from '../../packages/adapters/src/lynx.ts';
import { createWebAdapter } from '../../packages/adapters/src/web.ts';
import { getRuntimeBridge } from '../../packages/adapters/src/shared.ts';
import { createOverlayController, createShellNavigation, createWindowController, createKeyboardController, MzAppShell, MzView, MzText } from '@mizar/ui';
import type { DockNavigationConfig, KeyboardInfo } from '@mizar/ui';
import { routes } from '../../.generated/lynx/routes';
import { tabBar } from '../../.generated/lynx/tabbar';
import config from '../../mizar.config';
import { initializeApplication } from '../../src/main';
import { createBundleLifecycle } from './bundle-lifecycle.ts';
import { createBundleInput } from './bundle-input.ts';
import { registerLynxDestroyLifecycle } from './destroy-lifecycle.ts';
import { installVueRuntimeDiagnostics } from '../runtime-diagnostics.ts';
import { createNativeBackHandlers } from './back-gesture.ts';
import { syncNativeBackGestureState } from './back-gesture-state.ts';
import { bindRuntimeOverlayBack, withOverlayBackNavigation } from '../overlay-back.ts';
import { overlayBack } from '../../packages/ui/src/overlay-back.ts';
import { createStartupHandoff } from './startup-handoff.ts';
import type { LynxCardInjection } from './destroy-lifecycle.ts';
import { readPageHostPlatform } from '../../packages/ui/src/page-host-platform.ts';

export function bootstrapApplication(startup?: NativeStartupBridge) {
let hostPlatform = '';
const navigation = createShellNavigation({ routes, hostPlatform: () => hostPlatform });
const overlays = createOverlayController({ launchPresentationReady: __MIZAR_TARGET__ === 'web' });
const windows = createWindowController();
const keyboard = createKeyboardController();
const adapter = __MIZAR_TARGET__ === 'web' ? createWebAdapter({ bridge: getRuntimeBridge() }) : createLynxAdapter();
const runtime = configureMizar({ appId: config.appId, environment: __MIZAR_ENVIRONMENT__, adapter, navigation: withOverlayBackNavigation(navigation.provider), overlay: overlays.provider, tabBar, webView:config.native.webView });
const stopOverlayBack = bindRuntimeOverlayBack(overlays, runtime);
const bundleInput = createBundleInput(() => bundleLifecycle.activity());
const bundleLifecycle = createBundleLifecycle({ api: runtime, navigation, overlays, appId: config.appId, environment: __MIZAR_ENVIRONMENT__, deferRoutes: config.bundleUpdate.deferRoutes,
  touching: bundleInput.touching, enabledChanged: bundleInput.enabledChanged,
  keyboardVisible: () => (keyboard.getSnapshot()?.height ?? 0) > 0, warn: error => console.warn('[Mizar:bundle]', error) });

// Lynx injects the card-scoped API into the bundle's lexical environment.
// Web Core's worker global can expose the lower-level stub instead, so it must
// not take precedence over the card API (same lookup as vue-lynx useGlobalEvent).
const host = typeof lynx !== 'undefined' ? lynx : (globalThis as unknown as { lynx?: LynxHost }).lynx;
let destroyed = false;
// 启动只读取一次真实宿主；PageSlot 共享同一缓存，不在每张页面/图片上探测。
// 不等待它阻塞首屏，也不重置已到达的 ready 状态；未知旧宿主保留原过渡。
if (__MIZAR_TARGET__ === 'lynx') void readPageHostPlatform(navigation.transitions, () => runtime.getHostAppInfo())
  .then(platform => { if (!destroyed) { hostPlatform = platform; navigation.setRouteAndroidPresentation(platform === 'android'); } })
  .catch(() => { /* 可选呈现优化不能阻止旧基座加载页面。 */ });
const startupHandoff = createStartupHandoff({ native: __MIZAR_TARGET__ !== 'web', overlays, bridge: getRuntimeBridge,
  active: () => !destroyed && navigation.current.context.visible && navigation.current.context.ready && !navigation.current.context.unloaded,
  warn: code => console.warn('[Mizar:startup-handoff]', code) });
let stop: (() => void) | undefined;
let measurementTimer: ReturnType<typeof setTimeout> | undefined;
let measurementId: string | undefined;
let measurementSequence = 0;
function retireReadyMeasurement() {
  if (measurementTimer !== undefined) clearTimeout(measurementTimer);
  measurementTimer = undefined;
  measurementId = undefined;
  measurementSequence++;
}
// A native UI acknowledgement, not Vue mounted, drives ready for each route.
function startReadyMeasurements() {
  let lastPage = navigation.current.id;
  stop = navigation.subscribe(snapshot => {
    const entry = snapshot.current, id = entry.id;
    if (id !== lastPage) { lastPage = id; bundleLifecycle.navigationChanged(); }
    // Route motion emits prepare/run/finish snapshots. A single in-flight
    // measurement owns this page until its real layout reply or a bounded retry.
    if (!entry.context.visible || entry.context.unloaded || entry.context.ready || !navigation.isRouteContentMounted(id)) {
      if (measurementId !== undefined) retireReadyMeasurement();
      return;
    }
    if (measurementId === id) return;
    retireReadyMeasurement();
    measurementId = id;
    const sequence = measurementSequence;
    const current = () => !destroyed && sequence === measurementSequence && navigation.current === entry
      && entry.context.visible && !entry.context.unloaded && !entry.context.ready && navigation.isRouteContentMounted(id);
    let attempts = 0;
    const measure = () => nextTick(() => {
      if (!current()) return;
      measurementTimer = undefined;
      let replied = false;
      const retry = () => { if (current() && ++attempts < 40) measurementTimer = setTimeout(measure, 120); };
      const takeReply = () => {
        if (replied) return false;
        replied = true;
        if (!current()) return false;
        if (measurementTimer !== undefined) clearTimeout(measurementTimer);
        measurementTimer = undefined;
        return true;
      };
      const fail = () => { if (takeReply()) retry(); };
      // A lost native reply must not permanently occupy the page's single
      // measurement slot. Its late callback cannot satisfy a later attempt.
      measurementTimer = setTimeout(fail, 120);
      try {
        const query = host?.createSelectorQuery?.();
        if (!query) { fail(); return; }
        query.select('#mizar-active-page').invoke({
          method: 'boundingClientRect', params: {},
          success(value) {
            if (!takeReply()) return;
            const rect = value as { width?: number; height?: number; data?: { width?: number; height?: number } };
            if ((rect?.width ?? rect?.data?.width ?? 0) > 0 && (rect?.height ?? rect?.data?.height ?? 0) > 0) {
              measurementId = undefined;
              navigation.ready(id); bundleLifecycle.ready(); startupHandoff.ready();
            } else retry();
          }, fail,
        }).exec();
      } catch { fail(); }
    });
    void measure();
  });
}
const dockNavigation = __MIZAR_TARGET__ === 'lynx' ? (config as { dockNavigation?: DockNavigationConfig }).dockNavigation : undefined;
const app = createApp({ render: () => h(MzAppShell, { navigation, overlays, windows, keyboard, responsive: config.responsive, dockNavigation,
  ...bundleInput.getTouchProps(),
  navbarBackPlatform: () => hostPlatform }) });
installApplicationPinia(app);
const stopDiagnostics = installVueRuntimeDiagnostics(runtime, app.config, globalThis);
let mountedApp: ReturnType<typeof createApp> | undefined;
let startupStage = 'plugins';
let stopBackGestureState: (() => void) | undefined;
// 启动页会登记返回处理，手势同步会订阅路由；两者都必须在路由恢复后。
// 旧项目若仍使用单参数启动器，在挂载前兜底，整个过程只读一次。
let bundleStartup: Promise<boolean> | undefined;
const beforeLaunch = () => {
  startupStage = 'bundle-state';
  return bundleStartup ??= bundleLifecycle.initialize().then(resumed => destroyed || resumed);
};
const initialization = initializeApplication(runtime, beforeLaunch);
void initialization.then(beforeLaunch).then(() => {
  if (destroyed) return;
  if (__MIZAR_TARGET__ !== 'web') stopBackGestureState = syncNativeBackGestureState({
    bridge: getRuntimeBridge(), navigation, overlays, report: error => console.warn('[Mizar:back-gesture]', error),
  });
  mountedApp = app;
  startupStage = 'mount';
  if (startup) startup.mount(app); else app.mount();
  // subscribe immediately emits the current route. Start it only after mount,
  // so the first selector query cannot race async plugin initialization.
  if (!destroyed) { startupStage = 'ready-measurement'; startReadyMeasurements(); }
}).catch(error => {
  if (destroyed) return;
  // Native Lynx's console JSON-serializes Error as {}; retain only stage and
  // its own stack/message, never plugin arguments, file bytes or credentials.
  console.error('[Mizar:startup]', startupStage, (error instanceof Error ? String(error.stack || error.message) : String(error)).slice(0, 4096));
  app.config.errorHandler?.(error, null, 'startup:' + startupStage);
  // Startup failures are visible rather than leaving an unexplained blank view.
  mountedApp = createApp({render: () => h(MzView, {style:{padding:'20px'}}, {default: () => h(MzText, null, `应用初始化失败：${error instanceof Error ? error.message : String(error)}`)})});
  if (startup) startup.mount(mountedApp); else mountedApp.mount();
});

const emitter = host?.getJSModule?.('GlobalEventEmitter');
const bundleReady = () => bundleLifecycle.bundleReady();
const stopBundleKeyboard = keyboard.subscribe(() => bundleLifecycle.activity());
emitter?.addListener('MizarBundleReady', bundleReady);
const visibility = (value?: { hidden?: boolean } | { hidden?: boolean }[]) => {
  const payload = Array.isArray(value) ? value[0] : value;
  if (payload?.hidden) bundleInput.reset();
  bundleLifecycle.setForeground(!payload?.hidden);
  navigation.setForeground(!payload?.hidden);
  startupHandoff.visibilityChanged();
  if (!payload?.hidden) { updateWindow(); updateKeyboard(); }
};
let windowRequest = 0;
let keyboardRevision = 0;
const updateWindow = () => {
  const request = ++windowRequest;
  mz.getWindowInfo().then(info => { if (!destroyed && request === windowRequest) windows.update(info); }).catch(error => { if (!destroyed) console.warn('[Mizar:window]', error); });
};
const updateKeyboard = () => {
  const revision = ++keyboardRevision;
  mz.getKeyboardInfo().then(info => { if (!destroyed && revision === keyboardRevision) keyboard.update(info); }).catch(() => { /* Unknown is distinct from a reported hidden keyboard. */ });
};
const keyboardChanged = (value?: KeyboardInfo | KeyboardInfo[]) => {
  const info = Array.isArray(value) ? value[0] : value;
  if (!destroyed && info && keyboard.update(info)) keyboardRevision++;
};
let finishingBack = false;
const performBack = () => {
  if (finishingBack || destroyed) return;
  if (navigation.getSnapshot().routeMotion?.fromNavbarDrag) return;
  if (overlayBack.dismissTop()) return;
  return mz.navigateBack().catch(error => {
    // Only this explicit, guard-approved root result may close a native host.
    // A pending guard's NAVIGATION_ERROR or a veto must never exit the app.
    if (error?.code === 'NAVIGATION_ERROR' && error?.operation === 'navigation.root-back' && navigation.provider.getCurrentPages?.().length === 1) {
      const bridge = getRuntimeBridge();
      if (!bridge?.invoke || __MIZAR_TARGET__ === 'web') return;
      finishingBack = true;
      try { bridge.invoke('finishBackNavigation', '{}', reply => { finishingBack = false; if (reply.error) console.warn('[Mizar:back]', reply.error); }); }
      catch (cause) { finishingBack = false; console.warn('[Mizar:back]', cause); }
    } else if (error?.code !== 'CANCELLED') console.warn('[Mizar:back]', error);
  });
};
const nativeBack = createNativeBackHandlers({ navigation, requestBack: performBack, direct: () => hostPlatform === 'ios',
  report: error => { if (!destroyed) console.warn('[Mizar:back]', error); } });
const backRequested = nativeBack.requested;
const backGesture = (value?: unknown) => { if (!destroyed) nativeBack.gesture(value); };
emitter?.addListener('MizarVisibilityChanged', visibility);
emitter?.addListener('MizarWindowChanged', updateWindow);
emitter?.addListener('MizarKeyboardChanged', keyboardChanged);
emitter?.addListener('MizarBackRequested', backRequested);
emitter?.addListener('MizarBackGesture', backGesture);
updateWindow();
updateKeyboard();
// Host teardown is an explicit integration hook, with idempotent provider cleanup.
const destroy = () => {
  if (destroyed) return;
  destroyed = true;
  stopBackGestureState?.();
  stopOverlayBack();
  startupHandoff.dispose();
  retireReadyMeasurement();
  bundleLifecycle.dispose(); stopBundleKeyboard(); emitter?.removeListener?.('MizarBundleReady', bundleReady);
  stop?.(); emitter?.removeListener?.('MizarVisibilityChanged', visibility); emitter?.removeListener?.('MizarWindowChanged', updateWindow); emitter?.removeListener?.('MizarDestroy', destroy);
  emitter?.removeListener?.('MizarKeyboardChanged', keyboardChanged); emitter?.removeListener?.('MizarBackRequested', backRequested);
  emitter?.removeListener?.('MizarBackGesture', backGesture);
  // Emit page unload while its hooks are still mounted, and cancel pending
  // plugin setup immediately rather than waiting for that setup to finish.
  runtime.dispose();
  stopDiagnostics();
  mountedApp?.unmount();
  // A successful installation exposes the async cleanup completion. Pending
  // setup rejects CANCELLED on dispose; this expected teardown is not startup
  // failure UI or a cleanup warning.
  void initialization.then(installation => installation.dispose()).catch(error => {
    if (error?.code !== 'CANCELLED') console.warn('[Mizar:cleanup]', error);
  });
};
registerLynxDestroyLifecycle(typeof lynxCoreInject === 'undefined' ? undefined : lynxCoreInject, startup ? startup.attachDestroy(destroy) : destroy);
emitter?.addListener('MizarDestroy', destroy);

}

// H5 与关闭 IFR 的 App 保留原启动顺序；IFR 由纯首屏入口在后台显式接管。
if (typeof __MIZAR_NATIVE_STARTUP__ === 'undefined' || !__MIZAR_NATIVE_STARTUP__) bootstrapApplication();
