import TaroSDK, { useLoad, useReady, useDidShow, useDidHide, useUnload, useResize, useShareAppMessage, useShareTimeline, useAddToFavorites } from '@tarojs/taro';
import { defineComponent, h, ref, shallowRef, createPageContext, providePageContext, emitPageLifecycle } from '@mizar/vue';
import type { App, Component } from '@mizar/vue';
import { installApplicationPinia } from '@mizar/pinia';
import { installAlipayInputValueSync } from './alipay-input-value.ts';
import { configureMizar, mz, MizarError } from '@mizar/core';
// Bootstrap selects one backend. Do not evaluate or package App/H5 adapters
// through the aggregate barrel in the mini-program service realm.
import { createTaroAdapter, createTaroNavigationProvider } from '../../packages/adapters/src/taro.ts';
import { recordTaroAppLaunch } from '../../packages/adapters/src/taro-app-enter.ts';
import { normalizeTaroPageQuery } from '../../packages/adapters/src/taro-page-query.ts';
import { createOverlayController, createWindowController, createKeyboardController, provideWindowContext, provideKeyboardContext, MzOverlayHost, MzView, MzText } from '@mizar/ui';
import { applicationId, routes, stackPolicies } from '@mizar/taro-navigation';
import { tabBar } from '@mizar/taro-tabbar';
import { initializeApplication } from '../../src/main';
import { attachTaroImageCanvas, queryTaroImageCanvas } from '../../packages/adapters/src/taro-image-host';
import ImageCanvasHost from './ImageCanvasHost.vue';
import MapNavigationHost from './MapNavigationHost.vue';
import { attachTaroMapNavigationHost, cancelTaroMapNavigationHost, type TaroNavigationMapHost } from '../../packages/adapters/src/taro-map-navigation-host.ts';
import { createTaroPickerPageLifecycle, reconcileTaroPickerPages } from '../../packages/adapters/src/taro-picker-lifecycle.ts';
import { attachTaroPageQueryOwner } from '../../packages/ui/src/primitives/taro-scroll-query.ts';
import { createTaroVideoPageOwner, provideTaroVideoPageOwner } from '../../packages/ui/src/primitives/taro-video-context.ts';
import { attachRuntimeDiagnostics } from '../../packages/core/src/runtime-diagnostics.ts';
import { installVueRuntimeDiagnostics } from '../runtime-diagnostics.ts';
import { bindRuntimeOverlayBack, withOverlayBackNavigation } from '../overlay-back.ts';
import { provideResponsiveConfig, provideResponsiveStyle, useResponsiveStyle } from '../../packages/ui/src/responsive.ts';
import { createWechatPageEvents } from '../../packages/vue/src/page-share-core.ts';
import { provideWechatPageEvents } from '../../packages/vue/src/page-share.ts';
import { resolveWechatSharePath } from './page-share.ts';
import { createTaroPlatformRuntime, isAlipayRuntime } from '../../packages/adapters/src/taro-platform.ts';
import { createPageOwnedStartup } from './page-startup.ts';

const Taro = createTaroPlatformRuntime(TaroSDK);
const alipay = isAlipayRuntime(Taro);

const overlays = createOverlayController();
const windows = createWindowController();
const keyboard = createKeyboardController();
let navigation: ReturnType<typeof createTaroNavigationProvider>;
let windowRequest = 0;
let keyboardRequest = 0;
let imageCanvasSequence = 0;
const updateWindow = () => {
  const request = ++windowRequest;
  mz.getWindowInfo().then(info => { if (request === windowRequest) windows.update(info); }).catch(error => console.warn('[Mizar:window]', error));
};
const updateKeyboard = () => {
  const request = ++keyboardRequest;
  mz.getKeyboardInfo().then(info => { if (request === keyboardRequest) keyboard.update(info); }).catch(() => { /* No measurement is different from a hidden keyboard. */ });
};
const keyboardChanged = () => { updateWindow(); updateKeyboard(); };
let applicationReady: Promise<unknown>;
let pageOwnedStartup: ReturnType<typeof createPageOwnedStartup> | undefined;
let diagnosticSource: ReturnType<typeof attachRuntimeDiagnostics> | undefined;
let stopOverlayBack: (() => void) | undefined;
export function notifyTaroError(error: unknown) { diagnosticSource?.error(error); }
export function notifyTaroUnhandledRejection(event: { reason?: unknown }) { diagnosticSource?.unhandledRejection(event?.reason); }
export function notifyTaroPageNotFound(event: { path?: unknown; isEntryPage?: boolean }) { if (typeof event?.path === 'string') diagnosticSource?.pageNotFound(event.path, event.isEntryPage); }
/** Generated App.onLaunch only: never called by page load/show or runtime setup. */
export function notifyTaroAppLaunch(options: unknown) { recordTaroAppLaunch(Taro, options); }
export function installTaroRuntime(_app: App) {
  installAlipayInputValueSync(Taro.getEnv());
  pageOwnedStartup?.dispose(); pageOwnedStartup = undefined;
  installApplicationPinia(_app);
  stopOverlayBack?.();
  navigation = withOverlayBackNavigation(createTaroNavigationProvider(Taro, routes, stackPolicies));
  const runtime = configureMizar({ appId: applicationId, environment: __MIZAR_ENVIRONMENT__, adapter: createTaroAdapter(Taro), navigation, overlay: overlays.provider, tabBar });
  const stopCurrentOverlayBack = bindRuntimeOverlayBack(overlays, runtime);
  stopOverlayBack = stopCurrentOverlayBack;
  _app.onUnmount?.(stopCurrentOverlayBack);
  diagnosticSource?.dispose(); diagnosticSource = attachRuntimeDiagnostics(runtime, alipay ? 'alipay' : 'weixin', ['error', 'unhandledRejection', 'pageNotFound']);
  const capturedDiagnostics = diagnosticSource;
  const stopVueDiagnostics = installVueRuntimeDiagnostics(runtime, _app.config);
  _app.onUnmount?.(() => { capturedDiagnostics.dispose(); stopVueDiagnostics(); });
  if (typeof Taro.onKeyboardHeightChange === 'function' && typeof Taro.offKeyboardHeightChange === 'function') {
    Taro.onKeyboardHeightChange(keyboardChanged);
    _app.onUnmount?.(() => Taro.offKeyboardHeightChange(keyboardChanged));
  }
  if (alipay) {
    const startup = createPageOwnedStartup(() => initializeApplication(runtime));
    pageOwnedStartup = startup;
    applicationReady = startup.ready;
    _app.onUnmount?.(() => startup.dispose());
  } else applicationReady = initializeApplication(runtime);
  void applicationReady.catch(error => console.error('[Mizar:startup]', error));
}
export function createTaroPage(Page: Component, path: string) {
  return defineComponent({
    name: 'MizarTaroPage',
    setup() {
      const imageCanvasId = `mizar-image-canvas-${++imageCanvasSequence}`;
      const pageAnchorId = `mizar-page-anchor-${imageCanvasSequence}`;
      const mapNavigationId = `mizar-map-navigation-${imageCanvasSequence}`;
      const mapNavigationHost = shallowRef<Pick<TaroNavigationMapHost, 'prepare' | 'supported'>>();
      let canvasReady = false, canvasVisible = true, canvasAlive = true;
      // Capture this native page at setup; a deferred query must never switch
      // to the destination page after navigation changes Taro's Current.page.
      const imageCanvasPage = Taro.getCurrentInstance().page;
      const videoPage = createTaroVideoPageOwner(imageCanvasPage, pageAnchorId);
      provideTaroVideoPageOwner(videoPage?.owner);
      const canvasActive = () => canvasReady && canvasVisible && canvasAlive;
      const createNavigationContext = (mapId = mapNavigationId) => {
        if (!canvasActive() || !imageCanvasPage || typeof Taro.createMapContext !== 'function') throw new MizarError('UNSUPPORTED', '当前页面没有可用的地图上下文');
        return Taro.createMapContext(mapId, imageCanvasPage);
      };
      const detachMapNavigation = attachTaroMapNavigationHost(Taro, mapNavigationId, {
        active: canvasActive,
        supported: () => Taro.canIUse('map') === true && mapNavigationHost.value?.supported() === true,
        prepare: (input, signal) => {
          if (!canvasActive() || !mapNavigationHost.value) return Promise.reject(new MizarError('UNSUPPORTED', '导航地图宿主尚未就绪'));
          return mapNavigationHost.value.prepare(input, signal);
        },
      });
      const detachQueryOwner = imageCanvasPage ? attachTaroPageQueryOwner(imageCanvasPage, pageAnchorId, canvasActive) : () => {};
      const detachImageCanvas = attachTaroImageCanvas(Taro, imageCanvasId, {
        active: canvasActive,
        get: () => queryTaroImageCanvas(Taro, imageCanvasPage, imageCanvasId, canvasActive, pageAnchorId),
      });
      let pageKey = '';
      if (imageCanvasPage) { try { pageKey = navigation.getNativePageKey(imageCanvasPage); } catch { /* Native load will establish ownership before business hooks. */ } }
      const pageDiagnostics = diagnosticSource;
      const context = createPageContext({ path, get key() { return pageKey; }, onError(error, event) { pageDiagnostics?.error(error, 'page-lifecycle:' + event); console.error(`[Mizar] ${path} ${event} lifecycle handler failed`, error); } });
      const pickerPage = createTaroPickerPageLifecycle(Taro, imageCanvasPage ?? undefined, () => emitPageLifecycle(context, 'hide'));
      const initialized = ref(false);
      const startupError = ref('');
      void applicationReady.then(() => { initialized.value = true; }).catch(error => { startupError.value = error instanceof Error ? error.message : '应用初始化失败'; });
      providePageContext(context);
      const shareEvents = createWechatPageEvents({
        active: () => context.visible && !context.unloaded,
        currentPath: () => path + (Object.keys(context.query).length ? '?' + Object.entries(context.query).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&') : ''),
        currentQuery: () => Object.entries(context.query).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&'),
        resolvePath: url => resolveWechatSharePath(url, routes),
        onError(error, event) { pageDiagnostics?.error(error, 'page-lifecycle:' + event); console.error(`[Mizar] ${path} ${event} handler failed`, error); },
      });
      if (!alipay) provideWechatPageEvents(shareEvents);
      context.on('unload', () => shareEvents.dispose());
      // Vue3 的 Taro hooks 按注入的物理 page id 注册，异步分包中的子页面也不会绑到新页面。
      if (!alipay) {
        useShareAppMessage(event => shareEvents.shareAppMessage(event) ?? {});
        useShareTimeline(() => shareEvents.shareTimeline() ?? {});
        useAddToFavorites(event => shareEvents.addToFavorites(event) ?? {});
      }
      provideWindowContext(windows);
      provideResponsiveConfig(__MIZAR_RESPONSIVE__);
      const responsive = useResponsiveStyle(undefined, windows, __MIZAR_RESPONSIVE__);
      provideResponsiveStyle(responsive);
      provideKeyboardContext(keyboard);
      useLoad(query => {
        if (!imageCanvasPage) throw new Error('Native page owner was not provided');
        pageKey = navigation.getNativePageKey(imageCanvasPage);
        navigation.notifyPageLoad(imageCanvasPage, path);
        // The outer native page loads even while the business child awaits
        // initialization, so this does not depend on (or deadlock) that child.
        pageOwnedStartup?.start();
        emitPageLifecycle(context, 'load', normalizeTaroPageQuery(query));
        reconcileTaroPickerPages(Taro);
      });
      useReady(() => {
        canvasReady = true; videoPage?.ready();
        // Alipay may expand the transparent-title viewport after onShow.
        if (alipay && context.visible && !context.unloaded) { updateWindow(); updateKeyboard(); }
        emitPageLifecycle(context, 'ready');
      });
      useDidShow(() => { if (imageCanvasPage) navigation.notifyPageShow(imageCanvasPage); pickerPage.show(); reconcileTaroPickerPages(Taro); canvasVisible = true; videoPage?.show(); emitPageLifecycle(context, 'show'); updateWindow(); updateKeyboard(); });
      useResize(() => { updateWindow(); updateKeyboard(); });
      useDidHide(() => { canvasVisible = false; cancelTaroMapNavigationHost(Taro, mapNavigationId); videoPage?.hide(); pickerPage.hide(); });
      useUnload(() => { canvasAlive = false; detachMapNavigation(); videoPage?.dispose(); pickerPage.unload(); detachQueryOwner(); detachImageCanvas(); emitPageLifecycle(context, 'unload'); navigation.notifyPageUnload(context.key); reconcileTaroPickerPages(Taro); });
      return () => h(MzView, { id: pageAnchorId, style: { ...responsive.value, position: 'relative', height: '100%', width: '100%' } }, { default: () => [initialized.value ? h(Page) : h(MzText, null, startupError.value || '加载中'), h(MzOverlayHost, { controller: overlays }), ...(!alipay ? [h(ImageCanvasHost, { canvasId: imageCanvasId }), h(MapNavigationHost, { ref: mapNavigationHost, mapId: mapNavigationId, createContext: createNavigationContext, active: canvasActive })] : [])] });
    }
  });
}
