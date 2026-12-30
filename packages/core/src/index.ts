import { MizarError, normalizeMizarError } from './errors.ts';
import { guidePermissionDenied } from './permission-guide.ts';
import { createDecimal } from './decimal.ts';
import { createGeo } from './geo.ts';
export type { CalculationOptions } from './calculation-result.ts';
export type { DecimalInput, DecimalRounding, DecimalSDK } from './decimal.ts';
export type { GeoPoint, GeoBounds, GeoMatch, GeoCluster, GeoCoordinateSystem, GeoSDK } from './geo.ts';
export type { PrivacyAgreement, PrivacyPromptContent, PrivacyPromptStyle, PrivacyPromptConfiguration } from './privacy-prompt.ts';
import { createNavigationSourceLock, getNavigationSource } from './navigation-source-lock.ts';
export { createNavigationSourceLock, withNavigationSource, getNavigationSource } from './navigation-source-lock.ts';
export type { NavigationSourceLease } from './navigation-source-lock.ts';
export { normalizeRouteStackPolicy, planRouteStackNavigation } from './route-stack-policy.ts';
export type { RouteStackEntry, RouteStackNavigationPlan } from './route-stack-policy.ts';
import { createCancellationController } from './cancellation.ts';
import { createLoginAPI, loginOptions } from './login.ts';
import { createExitMiniProgramAPI } from './exit-mini-program.ts';
import { createPaymentAPI, paymentOptions } from './payment.ts';
import { authorizeOptions, authorizeProvider, authorizeCallbackResult } from './authorization.ts';
import { createSystemAPI, systemOperations, explicitSystemOperations } from './system.ts';
import { createRequestClient } from './request-client.ts';
import type { RequestClient } from './request-client.ts';
import { createTaskQueue } from './task-queue.ts';
import { createNativeTaskAPI } from './native-tasks.ts';
import { databaseOptions, databaseVersionOptions, databaseMigrationOptions, nativeDigestOptions } from './native-tasks-validation.mjs';
import type { TaskQueue } from './task-queue.ts';
import { createNetworkSubscription } from './network.ts';
import { createNetworkPolicy } from './network-policy.ts';
import { createPermissionListenerFactory } from './permission-listener.ts';
import { permissionNames } from './system-validation.mjs';
export { permissionNames } from './system-validation.mjs';
import { createEventBus } from './events.ts';
export type { EventListener, EventListenOptions, EventUnsubscribe } from './events.ts';
import { createLocationAPI } from './location.ts';
import { createTransferAPI } from './transfer.ts';
import { createResumableUploadAPI, snapshotResumableUploadOptions } from './resumable-upload.ts';
import { createCaptureAPI, chooseMediaOptions } from './capture.ts';
import { createMediaSelectionAPI } from './media-selection.ts';
import { createCameraAPI } from './camera.ts';
import { setCameraRegistry } from './camera-binding.ts';
import { createFaceAPI } from './face.ts';
import { createWindowGreyAPI } from './window-grey.ts';
import { createStorageMaintenanceAPI } from './storage-maintenance.ts';
import { createStorageMirrorFactory } from './storage-mirror.ts';
import { createEncryptedStorageFactory } from './encrypted-storage.ts';
import { createEncryptedStorageMaintenanceAPI, encryptedStorageMaintenanceOperations } from './encrypted-storage-maintenance.ts';
import type { EncryptedStorageMaintenanceAPI } from './encrypted-storage-maintenance.ts';
import { createSecureStorageAPI } from './secure-storage.ts';
import { createCryptoAPI } from './crypto.ts';
import { createRequestStreamAPI, normalizeRequestStreamOptions } from './request-stream.ts';
import { createDownloadTaskAPI } from './download-task.ts';
import { createDownloadCheckpointAPI } from './download-checkpoint.ts';
import { createBackgroundDownloadAPI, backgroundDownloadOperations } from './background-download.ts';
import type { BackgroundDownloadAPI } from './background-download.ts';
import { createSystemBackgroundDownloadAPI, systemBackgroundDownloadOperations } from './system-background-download.ts';
import { createOrientationEventsAPI } from './orientation-events.ts';
import type { SystemBackgroundDownloadAPI } from './system-background-download.ts';
import { createSvgaAPI } from './svga.ts';
import { createSvgaSourceLoader } from './svga-source.ts';
import { opaqueHash } from './opaque-hash.mjs';
import { setSvgaRegistry } from './svga-binding.ts';
import { createFilePickerAPI } from './file-picker.ts';
import { createImageProcessingAPI, compositionOptions } from './image-processing.ts';
import { normalizeLaunchScreen, normalizeLaunchScreenUpdate, validateLaunchResult } from './launch-screen.ts';
import { createDailyLaunchScreen } from './launch-screen-daily.ts';
import { createSandboxAPI } from './sandbox.ts';
import { createFileConversionAPI } from './file-conversion.ts';
import { createFileAccessAPI, fileAccessOperations } from './file-access.ts';
import { createAppDirectoriesAPI, appDirectoryOperations } from './app-directories.ts';
import { createClipboardImagesAPI, clipboardImageOperations } from './clipboard-images.ts';
import { createClipboardHTMLAPI, clipboardHTMLOperations, getClipboardHTMLSupport } from './clipboard-html.ts';
import { isFeedbackDeclared } from './device-feedback.ts';
import { createUiHaptics } from './ui-haptics.ts';
import { createVibrationPatternAPI } from './vibration-pattern.ts';
import type { VibrationCapabilities } from './vibration-pattern.ts';
import { createKeyboardEventsAPI } from './keyboard-events.ts';
import { createViewportCaptureAPI } from './viewport-capture.ts';
import { createAppLauncherAPI, appLauncherOperations } from './app-launcher.ts';
import { createOpenMiniProgramAPI } from './open-mini-program.ts';
import { createMediaCollectionAPI } from './media-collection.ts';
import { createManagedFileCacheAPI } from './managed-file-cache.ts';
import { createImageCacheAPI, imageCacheOperations } from './image-cache.ts';
import { createScreenReaderEventsAPI } from './screen-reader-events.ts';
import { createFontFaceAPI, fontFaceOperations } from './font-face.ts';
import { createWifiAPI } from './wifi.ts';
import { createWifiJoinAPI } from './wifi-join.ts';
import type { WifiJoinCapabilities } from './wifi-join.ts';
import { createWifiLocalAPI, wifiLocalOperations } from './wifi-local.ts';
import { createImagePixelsAPI, imagePixelsOperations } from './image-pixels.ts';
import { createCanvasContextFactory } from './canvas-context.ts';
import { createTextMeasurementRunner, snapshotMeasureTextOptions } from './text-measurement.ts';
import { createOwnedImageEditorFactory, snapshotImageEditorContextOptions } from './image-editor-context.ts';
import { validateImageCompositionCapabilities } from './image-composition-features.ts';
import type { ImageCompositionCapabilities } from './image-composition-features.ts';
import { createMemoryWarningAPI, validateMemoryWarningCapabilities } from './memory-warning.ts';
import type { MemoryWarningCapabilities } from './memory-warning.ts';
import { createOwnedPerformanceContextFactory, snapshotPerformanceContextOptions } from './performance-context.ts';
import { createNavigationResourcesAPI } from './navigation-resources.ts';
import { createPageTransitionAPI } from './page-transition.ts';
import { createStorageInspectionAPI } from './storage-inspection.ts';
import { createAppUpdateAPI } from './app-update.ts';
import { createBundleUpdateAPI } from './bundle-update.ts';
import { bundleActivationBusy } from './bundle-lifecycle.ts';
export { createBundleUpdateScheduler, createBundleUpdateSession, type BundleUpdateShell } from './bundle-lifecycle.ts';
import { createMapAPI } from './map.ts';
import { createOwnedMapContextFactory, snapshotMapContextOptions } from './map-context.ts';
import type { MapContextOwner } from './map-context.ts';
import { createOwnedWebViewContextFactory, snapshotWebViewConfiguration, snapshotWebViewContextOptions } from './webview-context.ts';
import { withEditorWebViewConfiguration, EDITOR_TARGET } from './editor-resources.mjs';
import { createOwnedEditorClient, snapshotEditorContextOptions } from './editor-context.ts';
import type { EditorContext } from './editor-context.ts';
import { editorAssetIds } from './editor-assets.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { PluginContractError, validatePluginContract, validateNativeModuleCatalog, assertPluginRequirements, assertPluginNativeCatalog, permissionScopeForTarget } from '../plugin-contract.mjs';
import type { PluginContract } from '../plugin-contract.mjs';
import { createAppInstallAPI } from './app-install.ts';
import { lunarDateInfo } from './calendar-data.ts';
import { regionData } from './regions.ts';
import { normalizeActionSheet, normalizePrompt, actionSheetResult, promptResult } from './interaction.ts';
import { createLoggerFactory } from './logger.ts';
import { createRuntimeDiagnosticsAPI, connectNativeRuntimeDiagnostics, registerRuntimeDiagnostics, unregisterRuntimeDiagnostics } from './runtime-diagnostics.ts';
import { createRuntimeInfoReader } from './runtime-info.ts';
import { createDocumentShareAPI, documentShareOperations } from './document-share.ts';
import { createAudioAPI } from './audio.ts';
import { createVideoPlayerAPI } from './video-player.ts';
import { createLocalNotificationAPI } from './local-notifications.ts';
import { createSocketFactory } from './socket.ts';
import { createAppStateAPI } from './app-state.ts';
import { createAppEnterAPI } from './app-enter.ts';
import { createAppLinkAPI, appLinkOperations } from './app-links.ts';
import { createPhysicalSensorAPI, physicalSensorOperations } from './physical-sensors.ts';
import { createScreenPrivacyAPI, screenPrivacyOperations } from './screen-privacy.ts';
import { createBinaryRequestAPI } from './binary-request.ts';
import { createRequestCookieAPI } from './request-cookies.ts';
import { createVideoProcessingAPI, videoProcessingOperations } from './video-processing.ts';
import { createAudioRoutingAPI } from './audio-routing.ts';
import { setVideoRegistry } from './video-binding.ts';
import { createSystemPreferencesAPI } from './system-preferences.ts';
import { createCodecAPI } from './codecs.ts';
import { createUiGeometryAPI } from './ui-geometry.ts';
import { setUiGeometryRegistry, clearUiGeometryRegistry } from './ui-geometry-binding.ts';
import { createNavigationBarAPI, snapshotNavigationBarOptions } from './navigation-bar.ts';
import { setNavigationBarRegistry, clearNavigationBarRegistry } from './navigation-bar-binding.ts';
import { createTabHostAPI, normalizeTabBarConfig, snapshotTabHostOptions } from './tab-host.ts';
import { setTabHostRegistry, clearTabHostRegistry } from './tab-host-binding.ts';
import { createScrollContextAPI } from './scroll-context.ts';
import { setScrollContextRegistry, clearScrollContextRegistry } from './scroll-context-binding.ts';
import { createGestureAPI } from './gesture.ts';
import { setGestureRegistry, clearGestureRegistry } from './gesture-binding.ts';
import { createMotionAPI } from './motion.ts';
import { setMotionRegistry, clearMotionRegistry } from './motion-binding.ts';
import { createInputFocusAPI } from './input-focus.ts';
import { setInputFocusRegistry, clearInputFocusRegistry } from './input-focus-binding.ts';
import { createWindowControlAPI } from './window-control.ts';
import { setWindowControlRegistry, clearWindowControlRegistry } from './window-control-binding.ts';
import { createCapabilityQuery } from './capability-query.ts';
import { copyWindowInfo } from './window-geometry.ts';
import { createOwnedARFactory, snapshotAROptions } from './ar-context.ts';
import { uploadSnapshotAvailable } from './upload-snapshot.ts';
import { createInterceptorRegistry } from './api-interceptors.ts';
import { normalizeOpenPageOptions } from './event-channel.ts';
import { installModulePolicy, moduleAdapter, runtimeModuleFlags } from './module-policy.ts';
export type { MizarModuleName, MizarModuleFlags } from './module-policy.ts';
import type {
  AdapterCapabilities, LoadingLease, LaunchScreenOptions, LaunchScreenResult, Mizar, MizarErrorCode, MizarOptions, ModalResult, PluginDefinition,
  RequestOptions, RequestResponse, WindowInfo, PermissionName, PermissionResult, ChooseMediaResult,
  SystemOperation,
  HapticCapabilities,
} from './types.ts';
export { MizarError, normalizeMizarError } from './errors.ts';
export type { ClientRequestOptions, RequestClient, RequestClientOptions, RequestClientContext, RequestLoadingState, RequestCacheUpdateMeta } from './request-client.ts';
export type * from './types.ts';
export type { TaskQueue, TaskQueueOptions, TaskOptions, TaskHandle, TaskContext, TaskQueueStats } from './task-queue.ts';

function requiredString(value: unknown, name: string): asserts value is string {
  if (typeof value !== 'string' || !value.trim()) throw new MizarError('INVALID_ARGUMENT', `${name} must be a non-empty string`);
}
function pluginContractResult<T>(work: () => T): T {
  try { return work(); } catch (error) {
    if (error instanceof PluginContractError) throw new MizarError(['INVALID_ARGUMENT', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'SYSTEM_ERROR'].includes(error.code) ? error.code as MizarErrorCode : 'PLUGIN_ERROR', error.message);
    throw error;
  }
}
function validateWindowInfo(info: WindowInfo): WindowInfo {
  if (!info || !Number.isFinite(info.windowWidth) || !Number.isFinite(info.windowHeight)
      || info.windowWidth <= 0 || info.windowHeight <= 0) {
    throw new MizarError('UNSUPPORTED', 'The host did not supply a usable viewport', { operation: 'getWindowInfo' });
  }
  const insets = info.safeAreaInsets;
  if (insets !== null && (!insets || Object.values(insets).some(value => !Number.isFinite(value) || value < 0)
      || !['top', 'right', 'bottom', 'left'].every(key => key in insets))) {
    throw new MizarError('UNSUPPORTED', 'The host returned invalid safe-area information', { operation: 'getWindowInfo' });
  }
  return copyWindowInfo(info);
}

// Project only the declared public methods. Never spread the private helper's
// available/dispose methods over the owning Mizar runtime.
function encryptedMaintenanceFacade(owner: () => EncryptedStorageMaintenanceAPI): EncryptedStorageMaintenanceAPI {
  return Object.fromEntries(encryptedStorageMaintenanceOperations.map(name => [name, (input: never) => owner()[name](input)])) as unknown as EncryptedStorageMaintenanceAPI;
}
function backgroundDownloadFacade(owner: () => BackgroundDownloadAPI): BackgroundDownloadAPI {
  return Object.fromEntries(backgroundDownloadOperations.map(name => [name, (input: never) => owner()[name](input)])) as unknown as BackgroundDownloadAPI;
}
function systemBackgroundDownloadFacade(owner: () => SystemBackgroundDownloadAPI): SystemBackgroundDownloadAPI {
  return Object.fromEntries(systemBackgroundDownloadOperations.map(name => [name, (input: never) => owner()[name](input)])) as unknown as SystemBackgroundDownloadAPI;
}
let instanceSequence = 0;
const cameraRegistries = new WeakMap<Mizar, ReturnType<typeof createCameraAPI>>();
const videoRegistries = new WeakMap<Mizar, ReturnType<typeof createVideoPlayerAPI>>();
const svgaRegistries = new WeakMap<Mizar, ReturnType<typeof createSvgaAPI>>();
const geometryRegistries = new WeakMap<Mizar, ReturnType<typeof createUiGeometryAPI>>();
const navigationBarRegistries = new WeakMap<Mizar, ReturnType<typeof createNavigationBarAPI>>();
const tabHostRegistries = new WeakMap<Mizar, ReturnType<typeof createTabHostAPI>>();
const scrollRegistries = new WeakMap<Mizar, ReturnType<typeof createScrollContextAPI>>();
const gestureRegistries = new WeakMap<Mizar, ReturnType<typeof createGestureAPI>>();
const motionRegistries = new WeakMap<Mizar, ReturnType<typeof createMotionAPI>>();
const inputFocusRegistries = new WeakMap<Mizar, ReturnType<typeof createInputFocusAPI>>();
const windowControlRegistries = new WeakMap<Mizar, ReturnType<typeof createWindowControlAPI>>();
export function createMizar(options: MizarOptions): Mizar {
  requiredString(options?.appId, 'appId');
  const moduleFlags = runtimeModuleFlags(options.modules);
  const environment = options.environment ?? 'development';
  requiredString(environment, 'environment');
  const { navigation, overlay } = options;
  const adapter = moduleAdapter(options.adapter, moduleFlags);
  const batch = (operation: 'decimalBatch' | 'geoBatch') => async (input: string) => {
    if (disposed || !moduleFlags.nativeTasks) return undefined;
    return adapter?.calculationBatch?.(operation, input);
  };
  // 一次同步能力查询只读取一份宿主声明；查询结束即释放，不缓存授权或 SDK 状态。
  // 保留原 adapter receiver，避免破坏私有字段、冻结对象和模块裁剪边界。
  let capabilitySnapshot: { loaded: boolean; value?: AdapterCapabilities } | undefined;
  function readAdapterCapabilities(): AdapterCapabilities | undefined {
    const scope = capabilitySnapshot;
    if (!scope) return adapter?.getCapabilities?.();
    if (!scope.loaded) {
      scope.value = adapter?.getCapabilities?.();
      scope.loaded = true;
    }
    return scope.value;
  }
  function withAdapterCapabilitySnapshot<T>(read: () => T): T {
    if (capabilitySnapshot) return read();
    capabilitySnapshot = { loaded: false };
    try { return read(); }
    finally { capabilitySnapshot = undefined; }
  }
  const tabBar = options.tabBar === undefined ? undefined : normalizeTabBarConfig(options.tabBar);
  const prefix = `mizar:${encodeURIComponent(options.appId)}:${encodeURIComponent(environment)}:`;
  const plugins = new Map<string, PluginDefinition>();
  const pluginContracts = new Map<string, PluginContract | undefined>();
  const pluginWork = new Map<string, number>();
  const pluginStops = new Set<() => void>();
  let pluginPhysicalWork = 0, catalogPhysicalWork = 0;
  const disposedPlugins = new WeakSet<PluginDefinition>();
  const pending = new Set<(error: MizarError) => void>();
  const requestCancellations = new Set<(error: MizarError) => void>();
  const leases: LoadingLease[] = [];
  const requestClients = new Set<RequestClient>();
  const taskQueues = new Set<TaskQueue>();
  const events = createEventBus();
  const logs = createLoggerFactory();
  const sockets = createSocketFactory(adapter, environment === 'development');
  const requestStreams = createRequestStreamAPI({ port: adapter, declared: () => readAdapterCapabilities()?.requestStream?.receive === true, development: environment === 'development' });
  const downloadTasks = createDownloadTaskAPI({ port: adapter, declared: () => readAdapterCapabilities()?.downloadTask?.pause === true && readAdapterCapabilities()?.downloadTask?.resume === true, development: environment === 'development' });
  const appState = createAppStateAPI(adapter);
  const appEnter = createAppEnterAPI(adapter);
  const login = createLoginAPI(adapter, options => (adapter?.target === 'taro' || adapter?.target === 'lynx') && adapter.getCapabilities?.().login?.[options.provider] === true);
  const payments = createPaymentAPI(adapter, options => adapter?.getCapabilities?.().payment?.[options.provider]?.[options.scene] === true);
  const preferences = createSystemPreferencesAPI(adapter);
  const geometry = createUiGeometryAPI();
  const currentPage = () => { const pages = navigation?.getCurrentPages?.(); return pages?.[pages.length - 1]; };
  const navigationInvocations = createNavigationSourceLock();
  const captureNavigation = <T extends { sourceKey?: string }>(value: T): T => {
    const key = value?.sourceKey ?? getNavigationSource() ?? currentPage()?.key;
    const sourceKey = key === undefined ? undefined : navigation?.resolveSourceKey?.(key) ?? key;
    return { ...value, ...(sourceKey === undefined ? {} : { sourceKey }) };
  };
  async function runNavigation<T>(operation: string, sourceKey: string | undefined, work: () => T | Promise<T>): Promise<T> {
    assertActive();
    // 在 API 拦截器等待前抢占；实际跳转成功后的持久锁归路由提供方管理。
    const generation = sourceKey === undefined ? undefined : navigation?.getSourceGeneration?.(sourceKey);
    // 返回同一页面是新一轮激活，不受旧拦截器继续等待影响。
    const lease = sourceKey === undefined ? undefined : navigationInvocations.acquire(JSON.stringify([sourceKey, generation]));
    if (lease === null) throw new MizarError('CANCELLED', '来源页面已有跳转正在处理', { operation: 'navigation.source-locked' });
    try { return await run(operation, 'NAVIGATION_ERROR', async () => {
      try {
        if (sourceKey !== undefined && navigation?.getSourceGeneration && navigation.getSourceGeneration(sourceKey) !== generation) {
          throw new MizarError('CANCELLED', '来源页面已返回或销毁，本次旧跳转失效', { operation: 'navigation.source-retired' });
        }
        return await work();
      }
      // 路由提供方已经接管持久来源锁；成功观察器不能继续占用短期入口锁。
      finally { if (lease) navigationInvocations.cancel(lease); }
    }); }
    finally { if (lease) navigationInvocations.cancel(lease); }
  }
  const navigationBar = createNavigationBarAPI({ currentPage });
  const windowControl = createWindowControlAPI(adapter, run, currentPage, () => readAdapterCapabilities()?.windowControl?.read === true && readAdapterCapabilities()?.windowControl?.control === true);
  const tabHost = createTabHostAPI({ navigation, tabBar });
  const scrollContexts = createScrollContextAPI();
  const gestures = createGestureAPI();
  const diagnostics = createRuntimeDiagnosticsAPI();
  const readRuntimeInfo = createRuntimeInfoReader(adapter, adapter?.target ?? 'unknown');
  const stopNativeDiagnostics = connectNativeRuntimeDiagnostics(diagnostics, adapter?.runtimeDiagnostics);
  const navigationDiagnosticSource = navigation?.subscribeDiagnostics ? diagnostics.attach('framework', ['error', 'pageNotFound']) : undefined;
  const stopNavigationDiagnostics = navigation?.subscribeDiagnostics?.(event => {
    if (event.kind === 'pageNotFound') navigationDiagnosticSource?.pageNotFound(event.path, event.isEntryPage);
    else navigationDiagnosticSource?.error(event.error, event.info);
  });
  const motions = createMotionAPI();
  const inputFocus = createInputFocusAPI();
  const instanceId = ++instanceSequence;
  let leaseSequence = 0;
  let launchLease: string | undefined;
  let stopLaunchBack: (() => void) | undefined;
  let disposed = false;
  const launchSupported = () => typeof overlay?.showLaunchScreen === 'function' && typeof overlay.hideLaunchScreen === 'function';
  const dailyLaunchSupported = () => launchSupported() && !!(adapter?.getStorage && adapter.setStorage && adapter.removeStorage);
  async function presentLaunchScreen(launchOptions: LaunchScreenOptions, accepted?: () => void): Promise<LaunchScreenResult> {
    assertActive();
    const normalized = normalizeLaunchScreen(launchOptions);
    if (!launchSupported()) return unsupported('showLaunchScreen');
    if (launchLease) throw new MizarError('RESOURCE_EXHAUSTED', 'A launch screen is already visible');
    const leaseId = `${instanceId}:launch:${++leaseSequence}`;
    launchLease = leaseId;
    let stopBack: (() => void) | undefined;
    try {
      if (navigation?.addBackHandler) stopBack = navigation.addBackHandler(async () => {
        if (launchLease !== leaseId) return false;
        await overlay!.hideLaunchScreen!({ leaseId, reason: 'back' }); return true;
      });
      stopLaunchBack = stopBack;
      const completion = overlay!.showLaunchScreen!({ ...normalized, leaseId });
      accepted?.();
      return validateLaunchResult(await completion);
    } finally {
      if (stopLaunchBack === stopBack) { stopLaunchBack?.(); stopLaunchBack = undefined; }
      if (launchLease === leaseId) launchLease = undefined;
    }
  }
  const dailyLaunch = createDailyLaunchScreen({ active: assertActive, supported: dailyLaunchSupported,
    get: key => api.getStorage(key), set: (key, value) => api.setStorage(key, value), remove: key => api.removeStorage(key), show: presentLaunchScreen });
  let latestHapticCapabilities: HapticCapabilities | null = null;
  const uiHaptics = createUiHaptics(() => api, () => latestHapticCapabilities, () => !disposed);
  const interceptedOperations = [...new Set([...systemOperations, 'request', 'getStorage', 'setStorage', 'removeStorage', 'getWindowInfo', 'getAppBaseInfo', 'getAppAuthorizeSetting', 'navigateTo', 'navigateBack', 'redirectTo', 'reLaunch', 'openPage', 'showToast', 'showLoading', 'hideLoading', 'showLaunchScreen', 'hideLaunchScreen', 'showModal', 'showActionSheet', 'showPrompt', 'getAppState', 'onAppStateChange', 'getSystemPreferences', 'onSystemPreferencesChange', 'measureNode', 'observeNode', 'observeMediaQuery', 'getAppInstallCapabilities', 'verifyAppPackage', 'installAppPackage', 'openAppInstallSettings', 'chooseLocation', 'openLocation', 'getBundleUpdateState', 'checkBundleUpdate', 'applyPendingBundle', 'reportBundleBooted', 'checkAppUpdate', 'openAppUpdate', 'createRequestPermissionListener', 'emit', 'callPlugin'])];
  interceptedOperations.push('setNavigationBarTitle', 'setNavigationBarColor', 'showNavigationBarLoading', 'hideNavigationBarLoading', 'setBackgroundColor', 'switchTab', 'setTabBarBadge', 'removeTabBarBadge', 'showTabBarRedDot', 'hideTabBarRedDot', 'showTabBar', 'hideTabBar', 'setTabBarItem', 'setTabBarStyle');
  interceptedOperations.push('getLaunchOptions', 'getEnterOptions', 'onAppEnter');
  interceptedOperations.push('login', 'requestPayment', 'authorize', 'getAuthorizeResult', 'navigateToLocation');
  interceptedOperations.push('hideToast', 'hideModal');
  interceptedOperations.push('updateLaunchScreen', 'showDailyLaunchScreen', 'hasShownLaunchScreenToday', 'resetLaunchScreenShownToday');
  interceptedOperations.push(...appLinkOperations, ...physicalSensorOperations, ...screenPrivacyOperations, ...videoProcessingOperations, 'requestBinary', 'configureCookies', 'getCookies', 'setCookie', 'removeCookies');
  interceptedOperations.push('getAudioRoutingCapabilities', 'getAudioInputDevices', 'setAudioInput', 'onAudioRoutingChange', 'createLocalNotificationChannel');
  interceptedOperations.push('getRandomValues', 'digest', 'hmac');
  interceptedOperations.push('requestStream');
  interceptedOperations.push('getDownloadCheckpointCapabilities', 'saveDownloadCheckpoint', 'restoreDownloadTask', 'releaseDownloadCheckpoint');
  interceptedOperations.push('saveManagedFile', 'loadSandboxFile', 'hashManagedFile', 'transformManagedFile');
  interceptedOperations.push(...fileAccessOperations);
  interceptedOperations.push(...appDirectoryOperations);
  interceptedOperations.push(...clipboardImageOperations, 'onKeyboardHeightChange');
  interceptedOperations.push(...clipboardHTMLOperations);
  interceptedOperations.push('captureViewport');
  interceptedOperations.push(...documentShareOperations, 'createVideoContext', 'showLocalNotification', 'cancelLocalNotification');
  interceptedOperations.push(...appLauncherOperations);
  interceptedOperations.push('openMiniProgram');
  interceptedOperations.push('closePreviewImage', 'saveVideoToPhotosAlbum');
  interceptedOperations.push('getManagedFileCacheInfo', 'clearManagedFileCache');
  interceptedOperations.push(...imageCacheOperations);
  interceptedOperations.push(...fontFaceOperations);
  interceptedOperations.push('createMapContext', 'createWebViewContext', 'createEditorContext');
  interceptedOperations.push('createImageEditorContext');
  interceptedOperations.push('createPerformanceContext');
  interceptedOperations.push('getRuntimeInfo');
  interceptedOperations.push('getARCapabilities', 'createARContext');
  interceptedOperations.push('getImageCompositionCapabilities','getMemoryWarningCapabilities','onMemoryWarning');
  interceptedOperations.push('measureText', 'getVibrationCapabilities', 'vibratePattern');
  interceptedOperations.push('getNativeModuleCatalog');
  interceptedOperations.push('getWifiCapabilities', 'getConnectedWifi', 'verifyWifiConnection', 'getWifiList', 'scanWifi');
  interceptedOperations.push('getWifiJoinCapabilities','requestWifiJoin',...imagePixelsOperations);
  interceptedOperations.push(...wifiLocalOperations, 'getWifiLocalState', 'closeWifiLocalConnection');
  interceptedOperations.push('preloadPage', 'getPageCacheInfo', 'clearPageCache');
  interceptedOperations.push('playPageTransition');
  interceptedOperations.push('getWindowControlCapabilities', 'getSystemBars', 'getScreenOrientation');
  interceptedOperations.push('observeGesture');
  interceptedOperations.push(...encryptedStorageMaintenanceOperations);
  interceptedOperations.push(...backgroundDownloadOperations);
  interceptedOperations.push('createResumableUpload');
  const interceptors = createInterceptorRegistry(interceptedOperations);

  function assertActive() {
    if (disposed) throw new MizarError('CANCELLED', 'Mizar instance has been disposed');
  }
  function unsupported(operation: string): never {
    throw new MizarError('UNSUPPORTED', `${operation} is not supported by this runtime`, { operation });
  }
  async function run<T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>, internal = false): Promise<T> {
    assertActive();
    let rejectDisposed!: (error: MizarError) => void;
    const cancellation = new Promise<never>((_, reject) => { rejectDisposed = reject; });
    pending.add(rejectDisposed);
    try {
      const execute = () => { assertActive(); return work(); };
      // Only explicitly private system invocations bypass hooks. Unknown
      // instance-method boundaries retain their existing behavior; they are
      // not accidentally exposed as interceptable public facade names.
      return await Promise.race([Promise.resolve().then(() => internal || !interceptedOperations.includes(operation) ? execute() : interceptors.dispatch(operation, undefined, execute)), cancellation]);
    } catch (error) {
      throw normalizeMizarError(error, code, operation);
    } finally { pending.delete(rejectDisposed); }
  }
  function storageKey(key: string) { requiredString(key, 'key'); return prefix + encodeURIComponent(key); }
  async function runNavigationBar<T>(operation: string, value: T, work: (snapshot: T) => Promise<void>) {
    assertActive(); const snapshot = snapshotNavigationBarOptions(value);
    if (snapshot.pageKey === undefined) {
      const key = currentPage()?.key;
      if (!key) throw new MizarError('UNSUPPORTED', 'No real current page owns this navigation operation');
      snapshot.pageKey = key;
    }
    return run(operation, 'NAVIGATION_ERROR', () => work(snapshot as T));
  }
  async function runTabHost<T>(operation: string, value: T, work: (snapshot: T) => Promise<void>) {
    assertActive(); const snapshot = snapshotTabHostOptions(value);
    if (snapshot.url === undefined && operation !== 'switchTab') {
      const path = currentPage()?.path;
      if (!path) throw new MizarError('UNSUPPORTED', 'No real current page owns this tab operation');
      snapshot.url = path;
    }
    if (operation === 'switchTab') {
      const owned = captureNavigation(snapshot);
      return runNavigation(operation, owned.sourceKey as string | undefined, () => work(owned as T));
    }
    return run(operation, 'NAVIGATION_ERROR', () => work(snapshot as T));
  }
  function disposePlugin(plugin: PluginDefinition) {
    if (disposedPlugins.has(plugin)) return;
    disposedPlugins.add(plugin);
    plugin.dispose?.();
  }
  const network = createNetworkSubscription(listener => {
    if (!adapter?.onNetworkStatusChange) return unsupported('onNetworkStatusChange');
    return adapter.onNetworkStatusChange(listener);
  });
  const networkPolicy = createNetworkPolicy(listener => network.subscribe(listener));
  const permissionListeners = createPermissionListenerFactory(publish => {
    if (!adapter?.subscribePermissionRequests) return unsupported('createRequestPermissionListener');
    return adapter.subscribePermissionRequests(publish);
  });
  const location = createLocationAPI(adapter);
  const transfer = createTransferAPI(adapter, options.environment === 'development');
  const capture = createCaptureAPI(adapter, readAdapterCapabilities);
  const cameras = createCameraAPI(adapter, moduleFlags.faceDetection);
  const bundleGuards = new Set<() => boolean>();
  const bundleBusy = (ownPending = 0) => {
    if (disposed || pending.size > ownPending || leases.length || launchLease || cameras.hasActiveViews()) return true;
    try {
      for (const busy of bundleGuards) {
        const result: unknown = busy();
        if (result === false) continue;
        // An accidental async guard cannot authorize a synchronous handoff.
        if (result && typeof result === 'object') void Promise.resolve(result).catch(() => {});
        return true;
      }
    } catch { return true; }
    return false;
  };
  const maps = createMapAPI(adapter);
  const captureMapOwner = (): MapContextOwner | undefined => {
    const pageKey = currentPage()?.key;
    if (!pageKey || !navigation?.addLeaveGuard) return undefined;
    let retired = false;
    return {
      active: () => !disposed && !retired && currentPage()?.key === pageKey,
      onRetire(listener) {
        // Conservatively retire on a leave attempt; this is not a committed
        // navigation receipt and must not keep a dialog over another page.
        return navigation.addLeaveGuard!(context => {
          if (context.from.key === pageKey) { retired = true; listener(); }
        }, pageKey);
      },
    };
  };
  const mapContexts = createOwnedMapContextFactory(adapter?.mapContext, () => maps.getConfigurationSnapshot(), captureMapOwner);
  const webViewConfiguration = snapshotWebViewConfiguration(options.webView ?? {targets:[]});
  const editorWebViewConfiguration = withEditorWebViewConfiguration(undefined);
  const webViewContexts = createOwnedWebViewContextFactory(adapter?.webViewContext, () => webViewConfiguration, captureMapOwner);
  const editorContexts = new Set<EditorContext>();
  const performanceContexts = createOwnedPerformanceContextFactory(adapter?.performance, assertActive, captureMapOwner);
  const ownedCreationStops = new Set<() => void>();
  function checkOwnedDeadline(deadline:number,signal:AbortSignal) {
    assertActive();
    if(Date.now()>=deadline)throw new MizarError('TIMEOUT','Owned context deadline exceeded');
    if(signal.aborted)throw new MizarError('CANCELLED','Owned context retired');
  }
  async function createOwnedContext<T>(operation:string,snapshot:{timeout:number;signal?:AbortSignal},owner:MapContextOwner|undefined,create:(deadline:number,signal:AbortSignal)=>Promise<T>):Promise<T> {
    const deadline=Date.now()+snapshot.timeout,controller=createCancellationController();
    let timer:ReturnType<typeof setTimeout>|undefined,stopOwner:(()=>void)|undefined,rejectWaiting!:(error:MizarError)=>void;
    const waiting=new Promise<never>((_,reject)=>{rejectWaiting=reject;});
    const cancel=()=>{controller.abort();rejectWaiting(new MizarError('CANCELLED','Owned context creation retired'));};
    try {
      ownedCreationStops.add(cancel);snapshot.signal?.addEventListener('abort',cancel,{once:true});stopOwner=owner?.onRetire(cancel);
      timer=setTimeout(()=>{controller.abort();rejectWaiting(new MizarError('TIMEOUT','Owned context deadline exceeded'));},snapshot.timeout);
      if(snapshot.signal?.aborted||owner&&!owner.active())cancel();
      const actual=Promise.resolve().then(()=>run(operation,'SYSTEM_ERROR',async()=>{
        checkOwnedDeadline(deadline,controller.signal);
        if(owner&&!owner.active())throw new MizarError('CANCELLED','Owned page retired before dispatch');
        const value=await create(deadline,controller.signal);
        try{checkOwnedDeadline(deadline,controller.signal);}catch(error){controller.abort();throw error;}
        return value;
      }));
      return await Promise.race([actual,waiting]);
    } finally {
      ownedCreationStops.delete(cancel);if(timer)clearTimeout(timer);try{stopOwner?.();}catch{}try{snapshot.signal?.removeEventListener('abort',cancel);}catch{}
    }
  }
  const installs = createAppInstallAPI(adapter);
  const svgaCache = createSandboxAPI(adapter, `mizar:svga-cache:v1:${opaqueHash(prefix)}:`, (operation, code, work) => run(operation, code, work, true));
  const svga = createSvgaAPI(adapter, createSvgaSourceLoader({
    target: adapter?.target ?? 'unknown', sandbox: svgaCache, transfer,
    readManagedFile: adapter?.readManagedFile ? input => adapter.readManagedFile!(input) : undefined,
    development: options.environment === 'development',
  }));
  const faces = createFaceAPI(adapter);
  const grey = createWindowGreyAPI(adapter);
  const mirrors = createStorageMirrorFactory({ getStorage: key => api.getStorage(key), setStorage: (key, value) => api.setStorage(key, value), removeStorage: key => api.removeStorage(key) });
  const encryptedStorage = createEncryptedStorageFactory(adapter, prefix, run);
  const encryptedMaintenance = createEncryptedStorageMaintenanceAPI(adapter?.encryptedStorageMaintenance, prefix, run, assertActive);
  const filePicker = createFilePickerAPI(adapter);
  const images = createImageProcessingAPI(adapter);
  const mediaSelection = createMediaSelectionAPI({ adapter, capture, images, overlay });
  function composeOwned(operation:'composeImage'|'renderSignature',snapshot:ReturnType<typeof compositionOptions>) {
    return createOwnedContext(operation,snapshot,undefined,async(deadline,signal)=>{
      const result=await images.composeImage({...snapshot,timeout:Math.max(1,deadline-Date.now()),signal});
      try{checkOwnedDeadline(deadline,signal);return result;}catch(error){try{await adapter?.releaseFiles?.({ids:[result.id]});}catch{}throw error;}
    });
  }
  const nativeTasks = createNativeTaskAPI(adapter, prefix);
  const crypto = createCryptoAPI(adapter, nativeTasks, assertActive, run, readAdapterCapabilities);
  const resumableUploads = createResumableUploadAPI({
    available: () => (uploadSnapshotAvailable(adapter) || typeof adapter?.readManagedFile === 'function' && readAdapterCapabilities()?.fileConversion?.saveManagedFile === true) && typeof adapter?.request === 'function' && readAdapterCapabilities()?.request === true && crypto.getCapabilities().sha256,
    snapshotPort: adapter,
    readOwned: fileId => adapter!.readManagedFile!({ fileId, maxBytes: 2097152 }),
    digest: data => crypto.digest({ algorithm: 'SHA-256', data }),
    request: options => api.request(options), assertActive, development: environment === 'development',
  });
  const downloadCheckpoints = createDownloadCheckpointAPI({ namespace: prefix, port: adapter, run, assertActive, createRestoredTask: downloadTasks.restoreFromSession, development: environment === 'development' });
  const backgroundDownloads = createBackgroundDownloadAPI({ namespace: prefix, port: adapter, run, assertActive, development: environment === 'development' });
  const systemBackgroundDownloads = createSystemBackgroundDownloadAPI({ namespace: prefix, port: adapter?.systemBackgroundDownload, run, assertActive });
  const orientationEvents = createOrientationEventsAPI(adapter?.orientationEvents);
  const screenReaderEvents = createScreenReaderEventsAPI(adapter?.screenReaderEvents);
  downloadTasks.setCheckpointSaver(downloadCheckpoints.saveCheckpoint);
  const privateSandbox = createSandboxAPI(adapter, prefix, (operation, code, work) => run(operation, code, work, true));
  const fileConversion = createFileConversionAPI(adapter, privateSandbox, run, assertActive, readAdapterCapabilities);
  const fileAccess = createFileAccessAPI(adapter, prefix, run, assertActive);
  const appDirectories = createAppDirectoriesAPI(adapter, prefix, run, assertActive);
  const clipboardImages = createClipboardImagesAPI(adapter, run, assertActive);
  const clipboardHTML = createClipboardHTMLAPI(adapter, run, assertActive);
  const keyboardEvents = createKeyboardEventsAPI(adapter);
  const viewportCapture = createViewportCaptureAPI(adapter, run, assertActive);
  const appLauncher = createAppLauncherAPI(adapter, run, assertActive);
  const miniProgramExit = createExitMiniProgramAPI(adapter, assertActive);
  const miniPrograms = createOpenMiniProgramAPI({
    target: adapter?.target ?? 'unknown',
    openURL: input => api.openURL(input),
    supportsOpenURL: () => capabilityQuery.canIUse('openURL'),
    launchWeixinMiniProgram: typeof adapter?.launchWeixinMiniProgram === 'function' ? adapter.launchWeixinMiniProgram.bind(adapter) : undefined,
  }, run, assertActive);
  const mediaCollection = createMediaCollectionAPI(adapter, run, assertActive);
  const documentShare = createDocumentShareAPI(adapter, run, assertActive);
  const appLinks = createAppLinkAPI(appEnter, () => adapter?.getCapabilities?.().appLinks?.incoming === true, assertActive);
  const sensors = createPhysicalSensorAPI(adapter?.physicalSensors, assertActive, captureMapOwner);
  const privacy = createScreenPrivacyAPI(adapter?.screenPrivacy, assertActive, captureMapOwner);
  const binary = createBinaryRequestAPI(adapter?.binaryRequest, assertActive, environment === 'development');
  const cookies = createRequestCookieAPI(adapter?.requestCookies, assertActive, environment === 'development');
  const videoProcessing = createVideoProcessingAPI(adapter?.videoProcessing, assertActive);
  const audio = createAudioAPI(adapter?.audio, captureMapOwner, id => adapter?.releaseFiles?.({ ids: [id] }) ?? Promise.resolve());
  const videoPlayer = createVideoPlayerAPI(adapter?.videoPlayer, assertActive, captureMapOwner);
  const audioRouting = createAudioRoutingAPI(adapter?.audioRouting, assertActive, captureMapOwner);
  const localNotifications = createLocalNotificationAPI(adapter?.localNotifications, () => api.requestPermission({ name: 'notifications' }), assertActive);
  const managedFileCache = createManagedFileCacheAPI(adapter, run, assertActive);
  const imageCache = createImageCacheAPI(adapter?.imageCache, run, assertActive);
  const fontFace = createFontFaceAPI(adapter, run, assertActive);
  const arContexts = createOwnedARFactory(adapter?.ar, assertActive);
  const wifi = createWifiAPI(adapter, run, assertActive);
  const wifiJoin=createWifiJoinAPI(adapter??{},run,assertActive);
  let wifiJoinCapabilities: WifiJoinCapabilities | undefined;
  const wifiLocal=createWifiLocalAPI(adapter??{},run,assertActive,environment==='development');
  const imagePixels=createImagePixelsAPI(adapter,(operation,code,work)=>operation==='getImagePixelCapabilities'
    ?createOwnedContext(operation,{timeout:5000},undefined,async(deadline,signal)=>{const value=await work();checkOwnedDeadline(deadline,signal);return value;})
    :run(operation,code,work),assertActive);
  let compositionCapabilities:ImageCompositionCapabilities|undefined,memoryCapabilities:MemoryWarningCapabilities|undefined;
  const readCompositionCapabilities=()=>createOwnedContext('getImageCompositionCapabilities',{timeout:5000},undefined,async(deadline,signal)=>{
    if(!adapter?.getImageCompositionCapabilities)throw new MizarError('UNSUPPORTED','No declared composition feature receipt');
    const value=validateImageCompositionCapabilities(await adapter.getImageCompositionCapabilities());checkOwnedDeadline(deadline,signal);compositionCapabilities=value;return {...value};
  });
  const textMeasurements = createTextMeasurementRunner({ ...adapter?.textMeasurement, getImageCompositionCapabilities: readCompositionCapabilities }, assertActive);
  let vibrationCapabilities: VibrationCapabilities | undefined;
  const vibrationPatterns = createVibrationPatternAPI(adapter?.vibrationPattern ?? {}, run, assertActive, value => { vibrationCapabilities = value; });
  const memoryWarnings=createMemoryWarningAPI({
    async getMemoryWarningCapabilities(){if(!adapter?.getMemoryWarningCapabilities||!adapter.subscribeMemoryWarning)return{subscribe:false,source:null};const value=validateMemoryWarningCapabilities(await adapter.getMemoryWarningCapabilities());assertActive();return {...value};},
    subscribeMemoryWarning:publish=>adapter?.subscribeMemoryWarning?adapter.subscribeMemoryWarning(publish):unsupported('onMemoryWarning'),
  });
  const canvases = createCanvasContextFactory({ composeImage: input => api.composeImage(input),getImageCompositionCapabilities:readCompositionCapabilities, textMeasurements,
    ...(typeof adapter?.getImagePixelCapabilities === 'function' ? { getImagePixelCapabilities: () => imagePixels.getImagePixelCapabilities() } : {}),
    ...(typeof adapter?.readImagePixels === 'function' ? { readImagePixels: (input: Parameters<Mizar['readImagePixels']>[0]) => imagePixels.readImagePixels(input) } : {}),
    ...(typeof adapter?.writeImagePixels === 'function' ? { writeImagePixels: (input: Parameters<Mizar['writeImagePixels']>[0]) => imagePixels.writeImagePixels(input) } : {}),
    releaseFiles: input => adapter?.releaseFiles ? adapter.releaseFiles(input) : Promise.reject(new MizarError('UNSUPPORTED', 'Original owned-file cleanup is absent')) }, () => typeof adapter?.composeImage === 'function' && typeof adapter.releaseFiles === 'function' && readAdapterCapabilities()?.operations?.composeImage === true, assertActive,()=>compositionCapabilities);
  const imageEditors=createOwnedImageEditorFactory({
    getImageCompositionCapabilities:()=>adapter?.getImageCompositionCapabilities?adapter.getImageCompositionCapabilities():unsupported('getImageCompositionCapabilities'),
    getImagePixelCapabilities:()=>adapter?.getImagePixelCapabilities?adapter.getImagePixelCapabilities():unsupported('getImagePixelCapabilities'),
    readImagePixels:input=>imagePixels.readImagePixels(input),
    writeImagePixels:input=>imagePixels.writeImagePixels(input),
    filterImagePixels: adapter?.filterImagePixels?.bind(adapter),
    getImageInfo:input=>adapter?.getImageInfo?adapter.getImageInfo(input):unsupported('getImageInfo'),
    cropImage:input=>adapter?.cropImage?adapter.cropImage(input):unsupported('cropImage'),
    composeImage:input=>adapter?.composeImage?adapter.composeImage(input):unsupported('composeImage'),
    releaseFiles:input=>adapter?.releaseFiles?adapter.releaseFiles(input):unsupported('releaseFiles'),
  },()=>['getImageInfo','cropImage','composeImage','releaseFiles'].every(operation=>typeof adapter?.[operation as 'getImageInfo']==='function'&&readAdapterCapabilities()?.operations?.[operation as 'getImageInfo']===true),assertActive,captureMapOwner);
  const navigationResources = createNavigationResourcesAPI(navigation, run, assertActive);
  const updates = createAppUpdateAPI({
    request: <T = unknown>(requestOptions: RequestOptions) => api.request<T>(requestOptions),
    getHostAppInfo: () => api.getHostAppInfo(), getCapabilities: () => api.getCapabilities(),
    openURL: openOptions => api.openURL(openOptions),
  }, options.appId, environment, run);
  const bundleUpdates = createBundleUpdateAPI(adapter, options.appId, environment);
  const pageTransition = createPageTransitionAPI(navigation, currentPage, run, assertActive);
  const capabilityQuery = createCapabilityQuery({ getCapabilities: () => api.getCapabilities(), getCaptureCapabilities: () => api.getCaptureCapabilities(), getHapticCapabilitiesSnapshot: () => latestHapticCapabilities, navigation, overlay }, assertActive);

  const api: Mizar = {
    decimal: createDecimal(batch('decimalBatch')),
    geo: createGeo(batch('geoBatch')),
    ...createCodecAPI(assertActive),
    getRuntimeDiagnosticsCapabilities: diagnostics.getRuntimeDiagnosticsCapabilities,
    getRuntimeInfo: () => run('getRuntimeInfo', 'SYSTEM_ERROR', readRuntimeInfo),
    ...documentShare,
    getAppLinkCapabilities: () => run('getAppLinkCapabilities', 'SYSTEM_ERROR', () => appLinks.getAppLinkCapabilities()),
    getLaunchLink: input => run('getLaunchLink', 'SYSTEM_ERROR', () => appLinks.getLaunchLink(input)),
    onAppLink: (input, listener) => run('onAppLink', 'SYSTEM_ERROR', () => appLinks.onAppLink(input, listener)),
    getSensorCapabilities: sensors.getSensorCapabilities,
    watchSensor: (input, listener) => run('watchSensor', 'SYSTEM_ERROR', () => sensors.watchSensor(input, listener)),
    getScreenPrivacyCapabilities: privacy.getScreenPrivacyCapabilities,
    getScreenCaptureState: privacy.getScreenCaptureState,
    onUserScreenshot: privacy.onUserScreenshot,
    onScreenCaptureStateChange: privacy.onScreenCaptureStateChange,
    setBackgroundPrivacyMask: input => run('setBackgroundPrivacyMask', 'SYSTEM_ERROR', () => privacy.setBackgroundPrivacyMask(input)),
    getBinaryRequestCapabilities: binary.getBinaryRequestCapabilities,
    requestBinary: input => run('requestBinary', 'NETWORK_ERROR', () => binary.requestBinary(input)),
    getCookieCapabilities: cookies.getCookieCapabilities,
    configureCookies: input => run('configureCookies', 'SYSTEM_ERROR', () => cookies.configureCookies(input)),
    getCookies: input => run('getCookies', 'SYSTEM_ERROR', () => cookies.getCookies(input)),
    setCookie: input => run('setCookie', 'SYSTEM_ERROR', () => cookies.setCookie(input)),
    removeCookies: input => run('removeCookies', 'SYSTEM_ERROR', () => cookies.removeCookies(input)),
    getVideoInfo: input => run('getVideoInfo', 'MEDIA_ERROR', () => videoProcessing.getVideoInfo(input)),
    getVideoThumbnail: input => run('getVideoThumbnail', 'MEDIA_ERROR', () => videoProcessing.getVideoThumbnail(input)),
    compressVideo: input => run('compressVideo', 'MEDIA_ERROR', () => videoProcessing.compressVideo(input)),
    getAudioCapabilities: audio.getAudioCapabilities,
    getVideoCapabilities: videoPlayer.getVideoCapabilities,
    createAudioContext() { assertActive(); return audio.createAudioContext(); },
    createRecorderContext() { assertActive(); return audio.createRecorderContext(); },
    getAudioRoutingCapabilities: audioRouting.getAudioRoutingCapabilities,
    getAudioInputDevices: audioRouting.getAudioInputDevices,
    setAudioInput: input => run('setAudioInput', 'MEDIA_ERROR', () => audioRouting.setAudioInput(input)),
    onAudioRoutingChange: audioRouting.onAudioRoutingChange,
    createVideoContext(input) { return run('createVideoContext', 'MEDIA_ERROR', () => videoPlayer.createVideoContext(input)); },
    showLocalNotification(input) { return run('showLocalNotification', 'SYSTEM_ERROR', () => localNotifications.showLocalNotification(input)); },
    cancelLocalNotification(input) { return run('cancelLocalNotification', 'SYSTEM_ERROR', () => localNotifications.cancelLocalNotification(input)); },
    onLocalNotificationClick: localNotifications.onLocalNotificationClick,
    getLocalNotificationCapabilities: localNotifications.getLocalNotificationCapabilities,
    createLocalNotificationChannel: input => run('createLocalNotificationChannel', 'SYSTEM_ERROR', () => localNotifications.createLocalNotificationChannel(input)),
    onError: diagnostics.onError,
    onUnhandledRejection: diagnostics.onUnhandledRejection,
    onPageNotFound: diagnostics.onPageNotFound,
    ...fileAccess,
    ...appDirectories,
    ...clipboardImages,
    ...clipboardHTML,
    ...viewportCapture,
    ...appLauncher,
    exitMiniProgram: miniProgramExit.exitMiniProgram,
    openMiniProgram: miniPrograms.openMiniProgram,
    closePreviewImage: mediaCollection.closePreviewImage,
    saveVideoToPhotosAlbum: mediaCollection.saveVideoToPhotosAlbum,
    ...managedFileCache,
    ...imageCache,
    ...fontFace,
    getARCapabilities: () => run('getARCapabilities', 'SYSTEM_ERROR', arContexts.getARCapabilities),
    createARContext(input = {}) {
      const snapshot = snapshotAROptions(input), owner = captureMapOwner();
      return createOwnedContext('createARContext', snapshot, owner, (deadline, signal) => arContexts.createARContext({ timeout: Math.max(1, deadline - Date.now()), signal }, owner));
    },
    ...imagePixels,
    async getWifiJoinCapabilities() { const value = await wifiJoin.getWifiJoinCapabilities(); assertActive(); wifiJoinCapabilities = value; return value; },
    requestWifiJoin:wifiJoin.requestWifiJoin,
    getWifiLocalCapabilities:wifiLocal.getWifiLocalCapabilities,
    requestWifiLocalConnection:wifiLocal.requestWifiLocalConnection,
    getWifiCapabilities: wifi.getWifiCapabilities,
    getImageCompositionCapabilities:readCompositionCapabilities,
    getVibrationCapabilities: vibrationPatterns.getVibrationCapabilities,
    vibratePattern: vibrationPatterns.vibratePattern,
    setUiHapticsEnabled(enabled) { assertActive(); uiHaptics.setEnabled(enabled); },
    uiHaptic: uiHaptics.feedback,
    measureText(input) {
      const snapshot = snapshotMeasureTextOptions(input);
      return createOwnedContext('measureText', snapshot, undefined, (deadline, signal) => textMeasurements.run({ ...snapshot, signal, timeout: Math.max(1, deadline - Date.now()) }, { deadline }));
    },
    getMemoryWarningCapabilities:()=>createOwnedContext('getMemoryWarningCapabilities',{timeout:5000},undefined,async(deadline,signal)=>{const value=await memoryWarnings.getMemoryWarningCapabilities();checkOwnedDeadline(deadline,signal);memoryCapabilities=value;return value;}),
    async createPerformanceContext(input = {}) {
      assertActive(); const snapshot = snapshotPerformanceContextOptions(input), owner = captureMapOwner();
      let prepared: Awaited<ReturnType<typeof performanceContexts.createPerformanceContext>> | undefined, detach: (() => void) | undefined;
      try {
        return await createOwnedContext('createPerformanceContext', snapshot, owner, async (deadline, signal) => {
          const value = await performanceContexts.createPerformanceContext({ ...snapshot, signal }, { deadline, owner }); prepared = value;
          const retire = () => { void value.dispose().catch(() => {}); };
          signal.addEventListener('abort', retire, { once: true }); detach = () => signal.removeEventListener('abort', retire);
          try { checkOwnedDeadline(deadline, signal); } catch (error) { retire(); throw error; }
          return value;
        });
      } catch (error) { void prepared?.dispose().catch(() => {}); throw error; }
      finally { detach?.(); }
    },
    onMemoryWarning(listener){assertActive();if(typeof listener!=='function')return Promise.reject(new MizarError('INVALID_ARGUMENT','Memory listener must be a function'));return createOwnedContext('onMemoryWarning',{timeout:5000},undefined,(deadline,signal)=>memoryWarnings.onMemoryWarning(listener,{deadline,signal}));},
    getConnectedWifi: wifi.getConnectedWifi,
    verifyWifiConnection: wifi.verifyWifiConnection,
    getWifiList: wifi.getWifiList,
    scanWifi: wifi.scanWifi,
    createCanvasContext: canvases.createCanvasContext,
    async getNativeModuleCatalog() {
      assertActive();
      if (!adapter?.getNativeModuleCatalog) return unsupported('getNativeModuleCatalog');
      if (catalogPhysicalWork >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual registry metadata requests are still pending');
      catalogPhysicalWork++;
      const actual = run('getNativeModuleCatalog', 'SYSTEM_ERROR', async () => validateNativeModuleCatalog(await adapter.getNativeModuleCatalog!()));
      void actual.finally(() => { catalogPhysicalWork--; }).catch(() => {});
      let timer: ReturnType<typeof setTimeout> | undefined;
      try { return await Promise.race([actual, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new MizarError('TIMEOUT', 'Native registry metadata deadline exceeded')), 5000); })]); }
      finally { if (timer) clearTimeout(timer); }
    },
    getPluginInfo(name) {
      assertActive(); requiredString(name, 'plugin name');
      const plugin = plugins.get(name); if (!plugin) return null;
      const methods = Object.keys(plugin.methods).filter(key => typeof Object.getOwnPropertyDescriptor(plugin.methods, key)?.value === 'function');
      const contract = pluginContracts.get(name);
      return Object.freeze({ name: plugin.name, version: plugin.version, methods: Object.freeze(methods), ...(contract ? { contract: validatePluginContract(contract) } : {}) });
    },
    onKeyboardHeightChange: listener => run('onKeyboardHeightChange', 'SYSTEM_ERROR', () => keyboardEvents.onKeyboardHeightChange(listener)),
    ...navigationResources,
    ...pageTransition,
    ...createSecureStorageAPI(adapter, prefix, run),
    getCryptoCapabilities: () => crypto.getCryptoCapabilities(),
    getRandomValues: value => crypto.getRandomValues(value),
    digest: value => crypto.digest(value),
    hmac: value => crypto.hmac(value),
    async requestStream(value) { const snapshot = normalizeRequestStreamOptions(value); return run('requestStream', 'NETWORK_ERROR', () => requestStreams.requestStream(snapshot)); },
    getResumableUploadCapabilities() { return resumableUploads.getResumableUploadCapabilities(); },
    async createResumableUpload(value) { assertActive(); const snapshot = snapshotResumableUploadOptions(value, environment === 'development'); return run('createResumableUpload', 'NETWORK_ERROR', () => resumableUploads.createResumableUpload(snapshot)); },
    createDownloadTask(value) { assertActive(); return downloadTasks.createDownloadTask(value); },
    getDownloadCheckpointCapabilities(value) { return downloadCheckpoints.readCapabilities(value); },
    restoreDownloadTask(value) { return downloadCheckpoints.restoreDownloadTask(value); },
    releaseDownloadCheckpoint(value) { return downloadCheckpoints.releaseDownloadCheckpoint(value); },
    saveManagedFile: value => fileConversion.saveManagedFile(value),
    hashManagedFile: value => fileConversion.hashManagedFile(value),
    transformManagedFile: value => fileConversion.transformManagedFile(value),
    loadSandboxFile: value => fileConversion.loadSandboxFile(value),
    getFileConversionCapabilities: () => fileConversion.getFileConversionCapabilities(),
    canIUse(query) {
      // 只读当前适配器已验证的握手。宿主切换、销毁和迟到的握手都不能复用旧结果。
      if (query === 'image.androidAttachedIntersectionV1') {
        assertActive();
        return adapter?.target === 'lynx' && (adapter.supportsAttachedIntersection
          ? adapter.supportsAttachedIntersection() === true
          : readAdapterCapabilities()?.features?.androidAttachedIntersectionV1 === true);
      }
      return withAdapterCapabilitySnapshot(() => miniPrograms.querySupport(query) ?? (query === 'navigateToLocation' ? maps.getMapCapabilities().navigate === true : capabilityQuery.canIUse(query)));
    },
    async login(input) { const snapshot = loginOptions(input, adapter?.target === 'lynx' ? 120000 : 10000); return run('login', 'SYSTEM_ERROR', async () => { await adapter?.prepareCommerce?.(); return login.login(snapshot); }); },
    async requestPayment(input) { const snapshot = paymentOptions(input); return run('requestPayment', 'SYSTEM_ERROR', async () => { await adapter?.prepareCommerce?.(); return payments.requestPayment(snapshot); }); },
    async authorize(input) {
      const snapshot = authorizeOptions(input);
      return run('authorize', 'SYSTEM_ERROR', async () => {
        await adapter?.prepareCommerce?.();
        if (adapter?.target !== 'web' || !adapter.authorize || adapter.getCapabilities?.().authorization?.[snapshot.provider] !== true) throw new MizarError('UNSUPPORTED', 'Web authorization is unavailable');
        const result = await adapter.authorize(snapshot);
        if (result?.redirected !== true) throw new MizarError('SYSTEM_ERROR', 'Invalid authorization handoff');
        return { redirected: true as const };
      });
    },
    async getAuthorizeResult(input) {
      const snapshot = authorizeProvider(input);
      return run('getAuthorizeResult', 'SYSTEM_ERROR', async () => {
        if (adapter?.target !== 'web' || !adapter.getAuthorizeResult) throw new MizarError('UNSUPPORTED', 'Web authorization callback is unavailable');
        return authorizeCallbackResult(await adapter.getAuthorizeResult(snapshot));
      });
    },
    addInterceptor: interceptors.addInterceptor,
    removeInterceptor: interceptors.removeInterceptor,
    createScrollContext(value) { assertActive(); return scrollContexts.createScrollContext(value); },
    createMotionContext(value) { assertActive(); return motions.createMotionContext(value); },
    createInputContext(value) { assertActive(); return inputFocus.createInputContext(value); },
    getWindowControlCapabilities: () => windowControl.getWindowControlCapabilities(),
    getSystemBars: () => windowControl.getSystemBars(),
    getScreenOrientation: () => windowControl.getScreenOrientation(),
    onScreenOrientationChange: async listener => { assertActive(); return orientationEvents.onScreenOrientationChange(listener); },
    onScreenReaderChange: async listener => { assertActive(); return screenReaderEvents.onScreenReaderChange(listener); },
    createWindowController(value) { assertActive(); return windowControl.createWindowController(value); },
    observeGesture(value, listener) { assertActive(); const work = gestures.prepareObserveGesture(value, listener); return run('observeGesture', 'SYSTEM_ERROR', work); },
    async openPage(value) {
      const snapshot = captureNavigation(normalizeOpenPageOptions(value));
      return runNavigation('openPage', snapshot.sourceKey, async () => {
      if (!navigation?.openPage) return unsupported('openPage');
      const result = await navigation.openPage(snapshot);
      if (!result?.eventChannel || ['on', 'once', 'off', 'emit', 'close'].some(name => typeof (result.eventChannel as unknown as Record<string, unknown>)[name] !== 'function')) throw new MizarError('NAVIGATION_ERROR', 'The navigation provider did not create a page channel');
      return result;
      });
    },
    getOpenerEventChannel(value) { assertActive(); if (!navigation?.getOpenerEventChannel) return unsupported('getOpenerEventChannel'); return navigation.getOpenerEventChannel(value); },
    async measureNode(value) { assertActive(); const work = geometry.prepareMeasureNode(value); return run('measureNode', 'SYSTEM_ERROR', work); },
    async observeNode(value, listener) { assertActive(); const work = geometry.prepareObserveNode(value, listener); return run('observeNode', 'SYSTEM_ERROR', work); },
    async observeMediaQuery(value, listener) { assertActive(); const work = geometry.prepareObserveMediaQuery(value, listener); return run('observeMediaQuery', 'SYSTEM_ERROR', work); },
    setNavigationBarTitle: value => runNavigationBar('setNavigationBarTitle', value, snapshot => navigationBar.setNavigationBarTitle(snapshot)),
    setNavigationBarColor: value => runNavigationBar('setNavigationBarColor', value, snapshot => navigationBar.setNavigationBarColor(snapshot)),
    showNavigationBarLoading: value => runNavigationBar('showNavigationBarLoading', value, snapshot => navigationBar.showNavigationBarLoading(snapshot)),
    hideNavigationBarLoading: value => runNavigationBar('hideNavigationBarLoading', value, snapshot => navigationBar.hideNavigationBarLoading(snapshot)),
    setBackgroundColor: value => runNavigationBar('setBackgroundColor', value, snapshot => navigationBar.setBackgroundColor(snapshot)),
    switchTab: value => runTabHost('switchTab', value, snapshot => tabHost.switchTab(snapshot)),
    getTabBarState(value) { assertActive(); return tabHost.getTabBarState(value); },
    setTabBarBadge: value => runTabHost('setTabBarBadge', value, snapshot => tabHost.setTabBarBadge(snapshot)),
    removeTabBarBadge: value => runTabHost('removeTabBarBadge', value, snapshot => tabHost.removeTabBarBadge(snapshot)),
    showTabBarRedDot: value => runTabHost('showTabBarRedDot', value, snapshot => tabHost.showTabBarRedDot(snapshot)),
    hideTabBarRedDot: value => runTabHost('hideTabBarRedDot', value, snapshot => tabHost.hideTabBarRedDot(snapshot)),
    showTabBar: value => runTabHost('showTabBar', value, snapshot => tabHost.showTabBar(snapshot)),
    hideTabBar: value => runTabHost('hideTabBar', value, snapshot => tabHost.hideTabBar(snapshot)),
    setTabBarItem: value => runTabHost('setTabBarItem', value, snapshot => tabHost.setTabBarItem(snapshot)),
    setTabBarStyle: value => runTabHost('setTabBarStyle', value, snapshot => tabHost.setTabBarStyle(snapshot)),
    getSystemPreferences: () => run('getSystemPreferences', 'SYSTEM_ERROR', () => preferences.getSystemPreferences()),
    onSystemPreferencesChange: listener => run('onSystemPreferencesChange', 'SYSTEM_ERROR', () => preferences.onSystemPreferencesChange(listener)),
    getAppState: () => run('getAppState', 'SYSTEM_ERROR', () => appState.getAppState()),
    onAppStateChange: listener => run('onAppStateChange', 'SYSTEM_ERROR', () => appState.onAppStateChange(listener)),
    getLaunchOptions: () => run('getLaunchOptions', 'SYSTEM_ERROR', () => appEnter.getLaunchOptions()),
    getEnterOptions: () => run('getEnterOptions', 'SYSTEM_ERROR', () => appEnter.getEnterOptions()),
    onAppEnter: listener => run('onAppEnter', 'SYSTEM_ERROR', () => appEnter.onAppEnter(listener)),
    connectSocket(input) { assertActive(); return sockets.connectSocket(input); },
    createLogger(input) { assertActive(); return logs.create(input); },
    getLunarDate(input) { assertActive(); return lunarDateInfo(input); },
    getRegionData(input) { assertActive(); return regionData(input); },
    on(event, listener, options) { assertActive(); return events.on(event, listener, options); },
    once(event, listener, options) { assertActive(); return events.once(event, listener, options); },
    off(event, listener) { events.off(event, listener); },
    emit(event, value) { return run('emit', 'SYSTEM_ERROR', () => events.emit(event, value)); },
    ...createSystemAPI(adapter, run, (operation, code, work) => run(operation, code, work, true), value => { if (!disposed) latestHapticCapabilities = value; }),
    ...updates,
    getAppInstallCapabilities: () => run('getAppInstallCapabilities', 'SYSTEM_ERROR', () => installs.getAppInstallCapabilities()),
    verifyAppPackage: input => run('verifyAppPackage', 'SYSTEM_ERROR', () => installs.verifyAppPackage(input)),
    installAppPackage: input => run('installAppPackage', 'SYSTEM_ERROR', () => installs.installAppPackage(input)),
    openAppInstallSettings: () => run('openAppInstallSettings', 'SYSTEM_ERROR', () => installs.openAppInstallSettings()),
    deferBundleUpdateWhile(busy) {
      assertActive();
      if (typeof busy !== 'function') throw new MizarError('INVALID_ARGUMENT', 'busy must be a function');
      // Each registration owns a separate lease even if the callback is shared.
      const guard = () => busy();
      bundleGuards.add(guard);
      return () => {
        if (bundleGuards.delete(guard) && !disposed) void events.emit('mizar:bundleStateChanged').catch(() => {});
      };
    },
    setBundleResumeState(name, value) { assertActive(); bundleUpdates.setBundleResumeState(name, value); void events.emit('mizar:bundleStateChanged', { name }).catch(() => {}); },
    getBundleResumeState(name) { assertActive(); return bundleUpdates.getBundleResumeState(name); },
    configureMap(input) { assertActive(); maps.configureMap(input); },
    getMapCapabilities() { assertActive(); return maps.getMapCapabilities(); },
    chooseLocation: input => run('chooseLocation', 'SYSTEM_ERROR', () => maps.chooseLocation(input)),
    openLocation: input => run('openLocation', 'SYSTEM_ERROR', () => maps.openLocation(input)),
    navigateToLocation: input => run('navigateToLocation', 'SYSTEM_ERROR', () => maps.navigateToLocation(input)),
    async createMapContext(input) {
      assertActive();
      const snapshot = snapshotMapContextOptions(input), configuration = maps.getConfigurationSnapshot(), owner = captureMapOwner();
      return createOwnedContext('createMapContext',snapshot,owner,deadline=>mapContexts.createMapContext(snapshot,{deadline,configuration,owner}));
    },
    async createWebViewContext(input) {
      assertActive();const snapshot=snapshotWebViewContextOptions(input),configuration=snapshotWebViewConfiguration(webViewConfiguration),owner=captureMapOwner();
      return createOwnedContext('createWebViewContext',snapshot,owner,deadline=>webViewContexts.createWebViewContext(snapshot,{deadline,configuration,owner}));
    },
    async createEditorContext(input = {}) {
      assertActive(); const snapshot = snapshotEditorContextOptions(input), configuration = snapshotWebViewConfiguration(editorWebViewConfiguration), owner = captureMapOwner();
      return createOwnedContext('createEditorContext', snapshot, owner, async (deadline, signal) => {
        if (!adapter?.webViewContext) return unsupported('createEditorContext');
        await adapter.webViewContext.prepare?.(); checkOwnedDeadline(deadline, signal);
        if (adapter.getCapabilities?.().editorContext?.create !== true) return unsupported('createEditorContext');
        const view = await webViewContexts.createWebViewContext({ target: EDITOR_TARGET, timeout: Math.max(1, deadline - Date.now()), signal }, { deadline, configuration, owner });
        const owned = createOwnedEditorClient(view, snapshot.contents!, deadline, snapshot.signal, () => editorContexts.delete(owned.context), {
          available: () => typeof adapter?.readManagedFile === 'function' && adapter.getCapabilities?.().fileConversion?.saveManagedFile === true,
          readOwned: fileId => { assertActive(); return adapter!.readManagedFile!({ fileId, maxBytes: 2097152 }); },
          assetsAvailable: () => adapter?.editorAssets?.editorAssetAvailable?.() === true,
          prepareAsset: (requestId, fileId) => adapter!.editorAssets!.prepareEditorImage!({ requestId, fileId }),
          bindAssets: (requestId, assetIds) => adapter!.editorAssets!.bindEditorImages!({ requestId, assetIds }),
          releaseAssets: assetIds => adapter!.editorAssets!.releaseEditorImages!({ assetIds }),
        });
        editorContexts.add(owned.context);
        try { return await owned.prepare(); } catch (error) { editorContexts.delete(owned.context); throw error; }
      });
    },
    releaseEditorImages(input) {
      const raw = sandboxFields(input, ['assetIds']);
      if (Object.keys(raw).length !== 1) throw new MizarError('INVALID_ARGUMENT', 'Only exact editor image IDs may be released');
      const assetIds = editorAssetIds(raw.assetIds);
      return run('releaseEditorImages', 'MEDIA_ERROR', async () => {
        if (!adapter?.editorAssets?.releaseEditorImages) return unsupported('releaseEditorImages');
        const result = sandboxFields(await adapter.editorAssets.releaseEditorImages({ assetIds }), ['released']);
        if (Object.keys(result).length !== 1 || result.released !== true) throw new MizarError('MEDIA_ERROR', 'Original editor image retirement was not confirmed');
      });
    },
    async createImageEditorContext(input) {
      assertActive();const snapshot=snapshotImageEditorContextOptions(input),owner=captureMapOwner();
      return createOwnedContext('createImageEditorContext',snapshot,owner,deadline=>imageEditors.createImageEditorContext(snapshot,{deadline,owner}));
    },
    getBundleUpdateState: () => run('getBundleUpdateState', 'SYSTEM_ERROR', () => bundleUpdates.getBundleUpdateState()),
    checkBundleUpdate: () => run('checkBundleUpdate', 'SYSTEM_ERROR', () => bundleUpdates.checkBundleUpdate()),
    applyPendingBundle: input => {
      assertActive();
      if (bundleBusy()) return Promise.resolve({ applied: false });
      // run() queues the handoff. Recheck while excluding only this operation.
      return run('applyPendingBundle', 'SYSTEM_ERROR', () => bundleBusy(1) ? { applied: false } : bundleUpdates.applyPendingBundle(input));
    },
    reportBundleBooted: () => run('reportBundleBooted', 'SYSTEM_ERROR', () => bundleUpdates.reportBundleBooted()),
    ...createSandboxAPI(adapter, prefix, run),
    ...createStorageInspectionAPI(adapter, prefix, run),
    ...createStorageMaintenanceAPI(adapter, prefix, run),
    createStorageMirror(input) { assertActive(); return mirrors.create(input); },
    createEncryptedStorage(input) { assertActive(); return encryptedStorage.create(input); },
    ...encryptedMaintenanceFacade(() => encryptedMaintenance),
    ...backgroundDownloadFacade(() => backgroundDownloads),
    ...systemBackgroundDownloadFacade(() => systemBackgroundDownloads),
    createSvgaContext(input) { assertActive(); return svga.createContext(input); },
    createWindowGreyController() { assertActive(); return grey.createController(); },
    detectFaces: input => run('detectFaces', 'MEDIA_ERROR', () => faces.detectFaces(input)),
    async executeDatabase(options) {
      assertActive(); const { namespace: ignored, ...snapshot } = databaseOptions(options, prefix);
      return run('executeDatabase', 'STORAGE_ERROR', () => nativeTasks.executeDatabase(snapshot));
    },
    async getDatabaseVersion(options) {
      assertActive(); const { namespace: ignored, readOnly, statements, ...snapshot } = databaseVersionOptions(options, prefix);
      return run('getDatabaseVersion', 'STORAGE_ERROR', () => nativeTasks.getDatabaseVersion(snapshot));
    },
    async migrateDatabase(options) {
      assertActive(); const { namespace: ignored, readOnly, ...snapshot } = databaseMigrationOptions(options, prefix);
      return run('migrateDatabase', 'STORAGE_ERROR', () => nativeTasks.migrateDatabase(snapshot));
    },
    async runNativeTask(options) {
      assertActive(); const snapshot = nativeDigestOptions(options);
      return run('runNativeTask', 'SYSTEM_ERROR', () => nativeTasks.runNativeTask(snapshot));
    },
    getNativeTaskStats: () => run('getNativeTaskStats', 'SYSTEM_ERROR', () => nativeTasks.getNativeTaskStats()),
    createTaskQueue(queueOptions) {
      assertActive();
      const queue = createTaskQueue(queueOptions);
      const disposeQueue = queue.dispose;
      queue.dispose = () => { taskQueues.delete(queue); disposeQueue(); };
      taskQueues.add(queue);
      return queue;
    },
    createRequestClient(clientOptions) {
      assertActive();
      const client = createRequestClient(api, clientOptions);
      const disposeClient = client.dispose;
      client.dispose = () => { requestClients.delete(client); disposeClient(); };
      requestClients.add(client);
      return client;
    },
    onNetworkStatusChange: listener => run('onNetworkStatusChange', 'SYSTEM_ERROR', () => network.subscribe(listener)),
    getNetworkPolicy() { assertActive(); return networkPolicy.policy; },
    createRequestPermissionListener: () => run('createRequestPermissionListener', 'SYSTEM_ERROR', () => permissionListeners.create()),
    getLocation: options => run('getLocation', 'SYSTEM_ERROR', () => location.getLocation(options)),
    watchLocation: (listener, options) => run('watchLocation', 'SYSTEM_ERROR', () => location.watchLocation(listener, options)),
    downloadFile: options => run('downloadFile', 'NETWORK_ERROR', () => transfer.downloadFile(options)),
    uploadFile: options => run('uploadFile', 'NETWORK_ERROR', () => transfer.uploadFile(options)),
    releaseFiles: options => run('releaseFiles', 'MEDIA_ERROR', async () => { await transfer.releaseFiles(options); filePicker.released(options.ids); }),
    getCaptureCapabilities() { assertActive(); return capture.getCapabilities(); },
    createCameraContext(input) { assertActive(); return cameras.createContext(input); },
    async chooseMedia(options) {
      assertActive();
      const snapshot = chooseMediaOptions(options), owner = captureMapOwner();
      let selected: ChooseMediaResult | undefined, abandoned = false, released = false;
      const releaseUndelivered = () => {
        if (!selected || released) return;
        released = true;
        const ids = selected.files.map(file => file.id);
        // 公共拦截器/实例销毁可能在内部交付后取消；未交给调用方的文件仍由框架清理。
        try { void Promise.resolve(adapter?.releaseFiles ? adapter.releaseFiles({ ids }) : adapter?.releaseMedia?.({ ids })).catch(() => {}); }
        catch { /* 保留原始取消或拦截器错误，原生销毁仍负责兜底。 */ }
      };
      try {
        return await run('chooseMedia', 'MEDIA_ERROR', async () => {
          selected = await mediaSelection.chooseMedia(snapshot, owner);
          if (abandoned) releaseUndelivered();
          return selected;
        });
      } catch (error) { abandoned = true; releaseUndelivered(); throw error; }
    },
    async chooseFile(options) {
      assertActive();
      const owner = captureMapOwner();
      return run('chooseFile', 'MEDIA_ERROR', () => filePicker.chooseFile(options, owner));
    },
    scanCode: options => run('scanCode', 'MEDIA_ERROR', () => capture.scanCode(options)),
    getImageInfo: options => run('getImageInfo', 'MEDIA_ERROR', () => images.getImageInfo(options)),
    scanImage: options => run('scanImage', 'MEDIA_ERROR', () => images.scanImage(options)),
    saveImageToPhotosAlbum: options => run('saveImageToPhotosAlbum', 'MEDIA_ERROR', () => images.saveImageToPhotosAlbum(options)),
    compressImage: options => run('compressImage', 'MEDIA_ERROR', () => images.compressImage(options)),
    cropImage: options => run('cropImage', 'MEDIA_ERROR', () => images.cropImage(options)),
    composeImage: async options => { const snapshot = compositionOptions(options); return composeOwned('composeImage',snapshot); },
    renderSignature: async options => { const snapshot = compositionOptions(options, true); return composeOwned('renderSignature',snapshot); },
    async getAppBaseInfo() { return run('getAppBaseInfo', 'SYSTEM_ERROR', async () => ({ appId: options.appId, environment, target: adapter?.target ?? 'unknown', device: await api.getDeviceInfo() })); },
    async getAppAuthorizeSetting() {
      return run('getAppAuthorizeSetting', 'SYSTEM_ERROR', async () => {
      const permissions = {} as Record<PermissionName, PermissionResult>;
      for (const name of permissionNames) {
        try { permissions[name] = await api.checkPermission({ name }); }
        catch (error) {
          if ((error as MizarError)?.code !== 'UNSUPPORTED') throw error;
          permissions[name] = { name, status: 'unsupported', scope: adapter?.target === 'web' ? 'browser' : adapter?.target === 'taro' ? 'mini-program' : 'system' };
        }
      }
      return { permissions };
      });
    },
    async request<T>(requestOptions: RequestOptions) {
      return run('request', 'NETWORK_ERROR', async () => {
        requiredString(requestOptions?.url, 'url');
        if (requestOptions.timeout !== undefined && (!Number.isFinite(requestOptions.timeout) || requestOptions.timeout < 0 || requestOptions.timeout > 2147483647)) {
          throw new MizarError('INVALID_ARGUMENT', 'timeout must be within 0..2147483647 milliseconds');
        }
        if (!adapter?.request) return unsupported('request');
        if (requestOptions.signal?.aborted) throw new MizarError('CANCELLED', 'Request was cancelled', { operation: 'request' });
        const controller = createCancellationController();
        return await new Promise<RequestResponse<T>>((resolve, reject) => {
          let settled = false;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const cleanup = () => {
            if (timer !== undefined) clearTimeout(timer);
            requestCancellations.delete(fail);
            requestOptions.signal?.removeEventListener('abort', cancel);
            controller?.signal.removeEventListener('abort', internalCancel);
          };
          const fail = (error: MizarError) => {
            if (settled) return;
            settled = true; cleanup(); reject(error); controller?.abort(error);
          };
          const cancel = () => fail(new MizarError('CANCELLED', 'Request was cancelled', { operation: 'request' }));
          const internalCancel = () => fail(controller?.signal.reason instanceof MizarError
            ? controller.signal.reason : new MizarError('CANCELLED', 'Request was cancelled', { operation: 'request' }));
          requestCancellations.add(fail);
          requestOptions.signal?.addEventListener('abort', cancel, { once: true });
          controller?.signal.addEventListener('abort', internalCancel, { once: true });
          const timeout = requestOptions.timeout ?? 15000;
          if (timeout > 0) timer = setTimeout(() => fail(new MizarError('TIMEOUT', `Request exceeded ${timeout}ms`, { operation: 'request' })), timeout);
          let sample: ReturnType<typeof networkPolicy.beginRead>;
          Promise.resolve().then(() => {
            if (settled) return;
            // 只观察明确声明的读请求，GET 也可能是写操作。
            if (requestOptions.effect === 'read') sample = networkPolicy.beginRead();
            return adapter.request!({ ...requestOptions, signal: controller?.signal ?? requestOptions.signal });
          }).then(response => {
            if (settled) return;
            settled = true; cleanup(); resolve(response as RequestResponse<T>);
            if (sample && response?.statusCode === 200) networkPolicy.finishRead(sample);
          }, error => fail(normalizeMizarError(error, 'NETWORK_ERROR', 'request')));
        });
      });
    },
    async getStorage<T>(key: string) {
      return run('getStorage', 'STORAGE_ERROR', async () => {
        const namespaced = storageKey(key);
        if (!adapter?.getStorage) return unsupported('getStorage');
        const json = await adapter.getStorage(namespaced);
        return json === null ? null : JSON.parse(json) as T;
      });
    },
    async setStorage(key, value) {
      return run('setStorage', 'STORAGE_ERROR', async () => {
        const namespaced = storageKey(key);
        if (!adapter?.setStorage) return unsupported('setStorage');
        let json: string | undefined;
        try { json = JSON.stringify(value); }
        catch (cause) { throw new MizarError('INVALID_ARGUMENT', 'Storage values must be JSON serializable', { cause }); }
        if (json === undefined) throw new MizarError('INVALID_ARGUMENT', 'Storage values must be JSON serializable');
        await adapter.setStorage(namespaced, json);
      });
    },
    async removeStorage(key) {
      return run('removeStorage', 'STORAGE_ERROR', async () => {
        const namespaced = storageKey(key);
        if (!adapter?.removeStorage) return unsupported('removeStorage');
        await adapter.removeStorage(namespaced);
      });
    },
    async getWindowInfo() {
      return run('getWindowInfo', 'UNSUPPORTED', async () => {
        if (!adapter?.getWindowInfo) return unsupported('getWindowInfo');
        return validateWindowInfo(await adapter.getWindowInfo());
      });
    },
    async navigateTo(navigateOptions) {
      const snapshot = captureNavigation(navigateOptions);
      return runNavigation('navigateTo', snapshot.sourceKey, async () => {
        requiredString(snapshot.url, 'url');
        if (!navigation?.navigateTo) return unsupported('navigateTo');
        await navigation.navigateTo(snapshot);
      });
    },
    async navigateBack(backOptions = {}) {
      // An asynchronous API interceptor may outlive the page that requested
      // back. Bind this invocation before hooks run so it cannot pop a newer
      // destination (or accidentally turn into root/host exit).
      const snapshot = captureNavigation(backOptions);
      const sourceKey = snapshot.sourceKey;
      const generation = sourceKey === undefined ? undefined : navigation?.getSourceGeneration?.(sourceKey);
      return run('navigateBack', 'NAVIGATION_ERROR', async () => {
        const delta = snapshot.delta ?? 1;
        if (!Number.isInteger(delta) || delta < 1) throw new MizarError('INVALID_ARGUMENT', 'delta must be a positive integer');
        if (!navigation?.navigateBack) return unsupported('navigateBack');
        if (sourceKey !== undefined && (currentPage()?.key !== sourceKey || navigation.getSourceGeneration && navigation.getSourceGeneration(sourceKey) !== generation)) {
          throw new MizarError('CANCELLED', 'The page that requested back is no longer current', { operation: 'navigateBack' });
        }
        await navigation.navigateBack({ delta, ...(sourceKey === undefined ? {} : { sourceKey }) });
      });
    },
    async redirectTo(navigateOptions) {
      const snapshot = captureNavigation(navigateOptions);
      return runNavigation('redirectTo', snapshot.sourceKey, async () => {
        requiredString(snapshot.url, 'url');
        if (!navigation?.redirectTo) return unsupported('redirectTo');
        await navigation.redirectTo(snapshot);
      });
    },
    async reLaunch(navigateOptions) {
      const snapshot = captureNavigation(navigateOptions);
      return runNavigation('reLaunch', snapshot.sourceKey, async () => {
        requiredString(snapshot.url, 'url');
        if (!navigation?.reLaunch) return unsupported('reLaunch');
        await navigation.reLaunch(snapshot);
      });
    },
    getCurrentPages() { assertActive(); if (!navigation?.getCurrentPages) return unsupported('getCurrentPages'); return navigation.getCurrentPages().map(page => ({ ...page, query: { ...page.query } })); },
    addLeaveGuard(guard, pageKey) { assertActive(); if (typeof guard !== 'function') throw new MizarError('INVALID_ARGUMENT', 'guard must be a function'); if (!navigation?.addLeaveGuard) return unsupported('addLeaveGuard'); return navigation.addLeaveGuard(guard, pageKey); },
    addBackHandler(handler, pageKey) { assertActive(); if (typeof handler !== 'function') throw new MizarError('INVALID_ARGUMENT', 'handler must be a function'); if (!navigation?.addBackHandler) return unsupported('addBackHandler'); return navigation.addBackHandler(handler, pageKey); },
    async showToast(toastOptions) {
      return run('showToast', 'UNSUPPORTED', async () => {
        requiredString(toastOptions?.title, 'title');
        if (toastOptions.duration !== undefined && (!Number.isFinite(toastOptions.duration) || toastOptions.duration < 0)) {
          throw new MizarError('INVALID_ARGUMENT', 'duration must be a non-negative number');
        }
        if (!overlay?.showToast) return unsupported('showToast');
        await overlay.showToast(toastOptions);
      });
    },
    async showLoading(loadingOptions = {}) {
      return run('showLoading', 'UNSUPPORTED', async () => {
        if (!overlay?.showLoading) return unsupported('showLoading');
        if (loadingOptions.title !== undefined && typeof loadingOptions.title !== 'string') {
          throw new MizarError('INVALID_ARGUMENT', 'title must be a string');
        }
        const lease = Object.freeze({ id: `${instanceId}:${++leaseSequence}` });
        leases.push(lease);
        try { await overlay.showLoading({ ...loadingOptions, leaseId: lease.id }); }
        catch (error) {
          const index = leases.indexOf(lease);
          if (index >= 0) leases.splice(index, 1);
          throw error;
        }
        return lease;
      });
    },
    async hideToast() {
      return run('hideToast', 'UNSUPPORTED', async () => {
        if (!overlay?.hideToast) return unsupported('hideToast');
        await overlay.hideToast();
      });
    },
    async hideLoading(lease) {
      // Own a rejected pending receipt immediately, even while an interceptor is
      // waiting or vetoes this hide. Await below still propagates its real error.
      const ownership = Promise.resolve(lease);
      void ownership.catch(() => {});
      return run('hideLoading', 'UNSUPPORTED', async () => {
        if (!overlay?.hideLoading) return unsupported('hideLoading');
        const resolved = await ownership;
        assertActive();
        // Explicit but invalid/pending ownership must never fall back to the latest lease.
        const id = typeof resolved === 'string' ? resolved : resolved?.id ?? (lease === undefined ? leases[leases.length - 1]?.id : undefined);
        if (lease !== undefined && (typeof id !== 'string' || !id)) throw new MizarError('INVALID_ARGUMENT', 'Invalid loading lease');
        const index = leases.findIndex(item => item.id === id);
        if (index < 0) return;
        await overlay.hideLoading({ leaseId: leases[index].id });
        const currentIndex = leases.findIndex(item => item.id === id);
        if (currentIndex >= 0) leases.splice(currentIndex, 1);
      });
    },
    async showLaunchScreen(launchOptions) {
      return run('showLaunchScreen', 'SYSTEM_ERROR', () => presentLaunchScreen(launchOptions));
    },
    async updateLaunchScreen(launchOptions) {
      return run('updateLaunchScreen', 'SYSTEM_ERROR', async () => {
        const patch = normalizeLaunchScreenUpdate(launchOptions);
        if (!overlay?.updateLaunchScreen) return unsupported('updateLaunchScreen');
        if (!launchLease) return false;
        const result = await overlay.updateLaunchScreen({ ...patch, leaseId: launchLease });
        if (typeof result !== 'boolean') throw new MizarError('SYSTEM_ERROR', 'Invalid launch screen update receipt');
        return result;
      });
    },
    async hideLaunchScreen() {
      return run('hideLaunchScreen', 'SYSTEM_ERROR', async () => {
        dailyLaunch.cancelPending();
        if (!overlay?.hideLaunchScreen) return unsupported('hideLaunchScreen');
        if (launchLease) await overlay.hideLaunchScreen({ leaseId: launchLease });
      });
    },
    async showDailyLaunchScreen(launchOptions) { return run('showDailyLaunchScreen', 'SYSTEM_ERROR', () => dailyLaunch.showDaily(launchOptions)); },
    async hasShownLaunchScreenToday() { return run('hasShownLaunchScreenToday', 'STORAGE_ERROR', () => dailyLaunch.hasShownToday()); },
    async resetLaunchScreenShownToday() { return run('resetLaunchScreenShownToday', 'STORAGE_ERROR', () => dailyLaunch.resetShownToday()); },
    guidePermissionDenied(options) { return guidePermissionDenied(api, options); },
    async showModal(modalOptions) {
      return run('showModal', 'UNSUPPORTED', async () => {
        if (typeof modalOptions?.title !== 'string' || typeof modalOptions?.content !== 'string') {
          throw new MizarError('INVALID_ARGUMENT', 'Modal title and content must be strings');
        }
        for (const key of ['confirmText', 'cancelText'] as const) {
          if (modalOptions[key] !== undefined && (typeof modalOptions[key] !== 'string' || !modalOptions[key]!.trim())) {
            throw new MizarError('INVALID_ARGUMENT', 'Modal button labels must be nonempty strings');
          }
        }
        if (!overlay?.showModal) return unsupported('showModal');
        const result: ModalResult = await overlay.showModal(modalOptions);
        if (!result || typeof result.confirm !== 'boolean' || typeof result.cancel !== 'boolean' || result.confirm === result.cancel) {
          throw new MizarError('UNSUPPORTED', 'Overlay provider returned an invalid modal result');
        }
        return { confirm: result.confirm, cancel: result.cancel };
      });
    },
    async hideModal() {
      return run('hideModal', 'UNSUPPORTED', async () => {
        if (!overlay?.hideModal) return unsupported('hideModal');
        await overlay.hideModal();
      });
    },
    async showActionSheet(input) {
      const value = normalizeActionSheet(input);
      const count = value.itemList.length;
      return run('showActionSheet', 'SYSTEM_ERROR', async () => {
        if (!overlay?.showActionSheet) return unsupported('showActionSheet');
        return actionSheetResult(await overlay.showActionSheet(value), count);
      });
    },
    async showPrompt(input) {
      const value = normalizePrompt(input);
      const maxlength = value.maxlength;
      return run('showPrompt', 'SYSTEM_ERROR', async () => {
        if (!overlay?.showPrompt) return unsupported('showPrompt');
        return promptResult(await overlay.showPrompt(value), maxlength);
      });
    },
    getCapabilities() {
      assertActive();
      return withAdapterCapabilitySnapshot(() => {
      const details = readAdapterCapabilities();
      const checkpointCapabilities = downloadCheckpoints.capabilities();
      return {
        geometry: geometry.getCapabilities(),
        exitMiniProgram: miniProgramExit.available(),
        navigationBar: navigationBar.getCapabilities(),
        tabHost: tabHost.getCapabilities(),
        scrollContext: scrollContexts.getCapabilities(),
        gesture: gestures.getCapabilities(),
        runtimeDiagnostics: diagnostics.getRuntimeDiagnosticsCapabilities(),
        appLinks: { incoming: details?.appLinks?.incoming === true },
        physicalSensors: { read: adapter?.physicalSensors?.available?.() === true, watch: details?.physicalSensors?.watch === true },
        screenPrivacy: { read: adapter?.screenPrivacy?.available?.() === true, screenshot: details?.screenPrivacy?.screenshot === true, capture: details?.screenPrivacy?.capture === true, mask: details?.screenPrivacy?.mask === true },
        audioRouting: details?.audioRouting ?? { read: false, inputs: false, selection: false, events: false },
        binaryRequest: { request: adapter?.binaryRequest?.available() === true },
        requestCookies: { manage: adapter?.requestCookies?.available() === true },
        videoProcessing: adapter?.videoProcessing?.capabilities() ?? { getVideoInfo: false, getVideoThumbnail: false, compressVideo: false },
        documentShare: Object.fromEntries(documentShareOperations.map(name => [name, typeof adapter?.[name] === 'function' && details?.documentShare?.[name] === true])) as Record<'openDocument' | 'share', boolean>,
        audio: audio.getAudioCapabilities(),
        videoPlayer: { create: !!(adapter?.videoPlayer?.createVideoPlayer && adapter.videoPlayer.controlVideoPlayer && adapter.videoPlayer.closeVideoPlayer) && (adapter.videoPlayer.available?.() ?? true), embedded: videoPlayer.getVideoCapabilities().embedded, embeddedFullscreen: videoPlayer.getVideoCapabilities().embeddedFullscreen },
        localNotifications: localNotifications.getLocalNotificationCapabilities(),
        motion: motions.getCapabilities(),
        inputFocus: inputFocus.getCapabilities(),
        inputSelection: inputFocus.getSelectionCapabilities(),
        pageTransition: pageTransition.getPageTransitionCapabilities(),
        windowControl: windowControl.getCapabilities(),
        crypto: crypto.getCapabilities(),
        requestStream: requestStreams.getCapabilities(),
        downloadTask: downloadTasks.getCapabilities(),
        resumableUpload: { create: resumableUploads.getResumableUploadCapabilities().create },
        downloadCheckpoint: { read: checkpointCapabilities !== null, save: checkpointCapabilities?.save === true, restore: checkpointCapabilities?.restore === true, release: checkpointCapabilities?.release === true },
        encryptedStorageMaintenance: Object.fromEntries(encryptedStorageMaintenanceOperations.map(operation => [operation, encryptedMaintenance.available(operation)])) as NonNullable<ReturnType<Mizar['getCapabilities']>['encryptedStorageMaintenance']>,
        backgroundDownload: Object.fromEntries(backgroundDownloadOperations.map(operation => [operation, typeof adapter?.[operation] === 'function' && details?.backgroundDownload?.[operation] === true])) as Record<keyof BackgroundDownloadAPI, boolean>,
        fileConversion: { saveManagedFile: fileConversion.getFileConversionCapabilities().saveManagedFile, loadSandboxFile: fileConversion.getFileConversionCapabilities().loadSandboxFile },
        fileProcessing: {
          hashManagedFile: typeof adapter?.hashManagedFile === 'function' && details?.fileProcessing?.hashManagedFile === true,
          transformManagedFile: typeof adapter?.transformManagedFile === 'function' && typeof adapter.releaseFiles === 'function'
            && details?.fileProcessing?.transformManagedFile === true,
        },
        fileAccess: Object.fromEntries(fileAccessOperations.map(operation => [operation, typeof adapter?.[operation] === 'function' && details?.fileAccess?.[operation] === true && (operation !== 'chooseFileAccess' || typeof adapter.releaseFileAccess === 'function') && (operation !== 'importFileAccess' || typeof adapter.releaseFiles === 'function')])) as Record<typeof fileAccessOperations[number], boolean>,
        appDirectories: { getAppDirectories: typeof adapter?.getAppDirectories === 'function' && details?.appDirectories?.getAppDirectories === true, resolveFilePath: typeof adapter?.getAppDirectories === 'function' && typeof adapter?.resolveManagedFile === 'function' && details?.appDirectories?.resolveFilePath === true },
        clipboardImages: Object.fromEntries(clipboardImageOperations.map(operation => [operation, typeof adapter?.[operation] === 'function' && details?.clipboardImages?.[operation] === true && (operation !== 'getClipboardImage' || typeof adapter?.releaseFiles === 'function')])) as Record<typeof clipboardImageOperations[number], boolean>,
        clipboardHTML: getClipboardHTMLSupport(adapter, details),
        keyboard: { read: typeof adapter?.getKeyboardInfo === 'function' && details?.keyboard?.read === true, subscribe: typeof adapter?.subscribeKeyboard === 'function' && details?.keyboard?.subscribe === true },
        viewportCapture: { capture: typeof adapter?.captureViewport === 'function' && typeof adapter.releaseFiles === 'function' && details?.viewportCapture?.capture === true },
        appLauncher: Object.fromEntries(appLauncherOperations.map(operation => [operation, typeof adapter?.[operation] === 'function' && details?.appLauncher?.[operation] === true])) as Record<typeof appLauncherOperations[number], boolean>,
        mediaCollection: { closePreviewImage: typeof adapter?.closePreviewImage === 'function' && details?.mediaCollection?.closePreviewImage === true, saveVideoToPhotosAlbum: typeof adapter?.saveVideoToPhotosAlbum === 'function' && details?.mediaCollection?.saveVideoToPhotosAlbum === true },
        managedFileCache: { getManagedFileCacheInfo: typeof adapter?.getManagedFileCacheInfo === 'function' && details?.managedFileCache?.getManagedFileCacheInfo === true, clearManagedFileCache: typeof adapter?.clearManagedFileCache === 'function' && details?.managedFileCache?.clearManagedFileCache === true },
        imageCache: Object.fromEntries(imageCacheOperations.map(operation => [operation, typeof adapter?.imageCache?.[operation] === 'function' && details?.imageCache?.[operation] === true])) as Record<typeof imageCacheOperations[number], boolean>,
        fontFace: Object.fromEntries(fontFaceOperations.map(operation => [operation, typeof adapter?.[operation] === 'function' && details?.fontFace?.[operation] === true])) as Record<typeof fontFaceOperations[number], boolean>,
        mapContext: { create: mapContexts.available() },
        webViewContext: { create: webViewContexts.available(), reload: webViewContexts.reloadAvailable() && details?.webViewContext?.reload === true },
        editorContext: { create: webViewContexts.available() && details?.editorContext?.create === true, assetImages: adapter?.editorAssets?.editorAssetAvailable?.() === true },
        systemBackgroundDownload: Object.fromEntries(systemBackgroundDownloadOperations.map(operation => [operation, typeof adapter?.systemBackgroundDownload?.[operation] === 'function' && details?.systemBackgroundDownload?.[operation] === true])) as Record<keyof SystemBackgroundDownloadAPI, boolean>,
        orientationEvents: { subscribe: orientationEvents.getCapabilities().subscribe && details?.orientationEvents?.subscribe === true },
        screenReaderEvents: { subscribe: screenReaderEvents.getCapabilities().subscribe && details?.screenReaderEvents?.subscribe === true },
        ar: { query: typeof adapter?.ar?.getARCapabilities === 'function' && details?.ar?.query === true, context: typeof adapter?.ar?.createARSession === 'function' && details?.ar?.context === true },
        wifiLocal: { getWifiLocalCapabilities: typeof adapter?.getWifiLocalCapabilities === 'function' && details?.wifiLocal?.getWifiLocalCapabilities === true, requestWifiLocalConnection: typeof adapter?.requestWifiLocalConnection === 'function' && details?.wifiLocal?.requestWifiLocalConnection === true },
        nativeCatalog: { read: typeof adapter?.getNativeModuleCatalog === 'function' && details?.nativeCatalog?.read === true },
        wifi: { ...Object.fromEntries((['getWifiCapabilities', 'getConnectedWifi', 'getWifiList', 'scanWifi'] as const).map(operation => [operation, typeof adapter?.[operation] === 'function' && details?.wifi?.[operation] === true])), verifyWifiConnection: typeof adapter?.getConnectedWifi === 'function' && details?.wifi?.getConnectedWifi === true } as NonNullable<ReturnType<Mizar['getCapabilities']>['wifi']>,
        wifiJoin:{...Object.fromEntries((['getWifiJoinCapabilities','requestWifiJoin'] as const).map(operation=>[operation,typeof adapter?.[operation]==='function'&&details?.wifiJoin?.[operation]===true])),wpa3Personal:details?.wifiJoin?.requestWifiJoin===true&&wifiJoinCapabilities?.modes.some(mode=>mode==='device-configuration')===true&&wifiJoinCapabilities?.securityTypes?.includes('wpa3-personal')===true} as NonNullable<ReturnType<Mizar['getCapabilities']>['wifiJoin']>,
        imagePixels:Object.fromEntries(imagePixelsOperations.map(operation=>[operation,typeof adapter?.[operation]==='function'&&details?.imagePixels?.[operation]===true])) as NonNullable<ReturnType<Mizar['getCapabilities']>['imagePixels']>,
        performance: { context: performanceContexts.available() && details?.performance?.context === true },
        textMeasurement: { read: textMeasurements.available() && compositionCapabilities?.measureText === true },
        vibration: { read: details?.vibration?.read === true && typeof adapter?.vibrationPattern?.getVibrationCapabilities === 'function' && typeof adapter.vibrationPattern.vibratePattern === 'function', pattern: vibrationCapabilities?.pattern === true && details?.vibration?.read === true, intensity: vibrationCapabilities?.intensity === true && details?.vibration?.read === true },
        canvasContext: { offscreen: canvases.available(),text:canvases.available()&&compositionCapabilities?.text===true,curves:canvases.available()&&compositionCapabilities?.pathCommands===true,transforms:canvases.available()&&compositionCapabilities?.transform===true,
          measureText: canvases.available() && textMeasurements.available() && compositionCapabilities?.measureText === true,
          pathFill:canvases.available()&&compositionCapabilities?.pathFill===true,multipleContours:canvases.available()&&compositionCapabilities?.multipleContours===true,evenOddFill:canvases.available()&&compositionCapabilities?.evenOddFill===true,globalAlpha:canvases.available()&&compositionCapabilities?.globalAlpha===true,strokeStyle:canvases.available()&&compositionCapabilities?.strokeStyle===true,
          readPixels:canvases.available()&&typeof adapter?.getImagePixelCapabilities==='function'&&typeof adapter.readImagePixels==='function'&&details?.imagePixels?.getImagePixelCapabilities===true&&details?.imagePixels?.readImagePixels===true,
          writePixels:canvases.available()&&typeof adapter?.getImagePixelCapabilities==='function'&&typeof adapter.readImagePixels==='function'&&typeof adapter.writeImagePixels==='function'&&details?.imagePixels?.getImagePixelCapabilities===true&&details?.imagePixels?.readImagePixels===true&&details?.imagePixels?.writeImagePixels===true },
        imageEditorContext: { create: imageEditors.available() },
        imageComposition:{read:typeof adapter?.getImageCompositionCapabilities==='function'&&details?.imageComposition?.read===true},
        memoryWarning:{read:typeof adapter?.getMemoryWarningCapabilities==='function',subscribe:memoryCapabilities?.subscribe===true},
        systemPreferences: { read: typeof adapter?.getSystemPreferences === 'function' && details?.systemPreferences?.read === true, subscribe: typeof adapter?.getSystemPreferences === 'function' && typeof adapter.subscribeSystemPreferences === 'function' && details?.systemPreferences?.subscribe === true },
        appState: { read: typeof adapter?.getAppState === 'function' && details?.appState?.read === true, subscribe: typeof adapter?.getAppState === 'function' && typeof adapter.subscribeAppState === 'function' && details?.appState?.subscribe === true },
        appEnter: { launch: typeof adapter?.getLaunchOptions === 'function' && details?.appEnter?.launch === true, enter: typeof adapter?.getEnterOptions === 'function' && details?.appEnter?.enter === true, subscribe: typeof adapter?.getEnterOptions === 'function' && typeof adapter.subscribeAppEnter === 'function' && details?.appEnter?.enter === true && details?.appEnter?.subscribe === true },
        login: { weixin: (adapter?.target === 'taro' || adapter?.target === 'lynx') && typeof adapter.login === 'function' && details?.login?.weixin === true, alipay: (adapter?.target === 'taro' || adapter?.target === 'lynx') && typeof adapter.login === 'function' && details?.login?.alipay === true },
        payment: Object.fromEntries((['weixin', 'alipay'] as const).map(provider => [provider, Object.fromEntries((['app', 'mini-program', 'h5', 'jsapi'] as const).map(scene => [scene, typeof adapter?.requestPayment === 'function' && details?.payment?.[provider]?.[scene] === true]))])),
        authorization: { weixin: adapter?.target === 'web' && typeof adapter.authorize === 'function' && typeof adapter.getAuthorizeResult === 'function' && details?.authorization?.weixin === true, alipay: adapter?.target === 'web' && typeof adapter.authorize === 'function' && typeof adapter.getAuthorizeResult === 'function' && details?.authorization?.alipay === true },
        authorizationCallback: adapter?.target === 'web' && typeof adapter.getAuthorizeResult === 'function' && details?.authorizationCallback === true,
        socket: { connect: typeof adapter?.createSocket === 'function' && details?.socket?.connect === true, binary: typeof adapter?.createSocket === 'function' && details?.socket?.connect === true && details?.socket?.binary === true, headers: typeof adapter?.createSocket === 'function' && details?.socket?.connect === true && details?.socket?.headers === true },
        features: { uploadFileUniAppAndroidV1: adapter?.target === 'lynx' && details?.features?.uploadFileUniAppAndroidV1 === true, androidAttachedIntersectionV1: adapter?.target === 'lynx' && details?.features?.androidAttachedIntersectionV1 === true, androidRoutePaintGateV1: adapter?.target === 'lynx' && details?.features?.androidRoutePaintGateV1 === true, permissionRequestListener: details?.features?.permissionRequestListener === true && typeof adapter?.subscribePermissionRequests === 'function', apkVerification: details?.features?.apkVerification === true && typeof adapter?.verifyAppPackage === 'function', apkInstallation: details?.features?.apkInstallation === true && typeof adapter?.installAppPackage === 'function', encryptedStorage: details?.features?.encryptedStorage === true && typeof adapter?.createEncryptedStorage === 'function', storageMirror: !!(adapter?.getStorage && adapter.setStorage && adapter.removeStorage), windowGrey: details?.features?.windowGrey === true && !!(adapter?.setWindowGrey && adapter.getWindowGreyState), svga: details?.features?.svga === true, bundleUpdate: details?.features?.bundleUpdate === true },
        target: adapter?.target ?? 'unknown', appId: options.appId, environment,
        request: typeof adapter?.request === 'function' && (details?.request ?? true),
        storage: adapter?.getStorage && adapter.setStorage && adapter.removeStorage ? details?.storage ?? 'ephemeral' : 'unavailable',
        window: typeof adapter?.getWindowInfo === 'function',
        navigation: !!(navigation?.navigateTo && navigation.navigateBack),
        overlay: typeof overlay?.showToast === 'function' && typeof overlay.showLoading === 'function'
          && typeof overlay.hideLoading === 'function' && typeof overlay.showModal === 'function',
        launchScreen: launchSupported(),
        launchScreenControls: { update: launchSupported() && typeof overlay?.updateLaunchScreen === 'function', daily: dailyLaunchSupported() },
        interactions: { actionSheet: typeof overlay?.showActionSheet === 'function', prompt: typeof overlay?.showPrompt === 'function' },
        native: { ...details?.native },
        plugins: Object.fromEntries([...plugins].map(([name, plugin]) => [name, plugin.version])),
        operations: Object.fromEntries(systemOperations.map(operation => [operation, operation === 'vibrate' ? isFeedbackDeclared(adapter, 'vibrate', details?.operations) : operation === 'renderSignature' ? details?.operations?.composeImage === true && typeof adapter?.composeImage === 'function' : ['getStorageKeys', 'getStorageInfo'].includes(operation)
          ? details?.operations?.[operation] === true && typeof adapter?.inspectStorage === 'function' : explicitSystemOperations.includes(operation)
          ? details?.operations?.[operation] === true && typeof (adapter as unknown as Partial<Record<SystemOperation, unknown>>)?.[operation] === 'function' && (operation !== 'chooseFile' || typeof adapter?.releaseFiles === 'function')
          : details?.operations?.[operation] ?? typeof (adapter as unknown as Partial<Record<SystemOperation, unknown>>)?.[operation] === 'function'])) as ReturnType<Mizar['getCapabilities']>['operations'],
      };
      });
    },
    registerPlugin(plugin) {
      assertActive();
      requiredString(plugin?.name, 'plugin.name');
      requiredString(plugin.version, 'plugin.version');
      if (!plugin.methods || !Object.values(plugin.methods).every(method => typeof method === 'function')) {
        throw new MizarError('INVALID_ARGUMENT', 'Plugin methods must be functions');
      }
      if (plugins.has(plugin.name)) throw new MizarError('INVALID_ARGUMENT', `Plugin ${plugin.name} is already registered`);
      const descriptor = Object.getOwnPropertyDescriptor(plugin, 'contract');
      if (descriptor && !('value' in descriptor)) throw new MizarError('INVALID_ARGUMENT', 'Plugin contract must be plain metadata');
      const contract = pluginContractResult(() => validatePluginContract(descriptor?.value));
      plugins.set(plugin.name, plugin);
      pluginContracts.set(plugin.name, contract);
      return () => { if (plugins.get(plugin.name) === plugin) { plugins.delete(plugin.name); pluginContracts.delete(plugin.name); disposePlugin(plugin); } };
    },
    async callPlugin<T>(name: string, method: string, args?: unknown) {
      assertActive();
      requiredString(name, 'plugin name'); requiredString(method, 'plugin method');
      const captured = plugins.get(name), contract = pluginContracts.get(name);
      const key = name + '\u0000' + method, policy = contract?.methods?.[method], count = pluginWork.get(key) ?? 0;
      const deadline = Date.now() + (policy?.timeout ?? 30000), controller = createCancellationController();
      const stop = () => controller.abort(new MizarError('CANCELLED', 'Plugin invocation runtime retired'));
      if (contract && (pluginPhysicalWork >= 32 || count >= (policy?.maxConcurrent ?? 8))) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual plugin work still owns its concurrency budget');
      if (contract) { pluginPhysicalWork++; pluginWork.set(key, count + 1); pluginStops.add(stop); }
      const actual = run('callPlugin', 'PLUGIN_ERROR', async () => {
        requiredString(name, 'plugin name'); requiredString(method, 'plugin method');
        const plugin = plugins.get(name);
        if (plugin !== captured) throw new MizarError('CANCELLED', 'Plugin registration retired before dispatch');
        const implementation = plugin?.methods[method];
        if (!plugin || !Object.prototype.hasOwnProperty.call(plugin.methods, method) || typeof implementation !== 'function') return unsupported(`plugin ${name}.${method}`);
        if (contract) {
          const activePlugin = () => {
            assertActive();
            if (controller.signal.aborted) throw controller.signal.reason instanceof MizarError ? controller.signal.reason : new MizarError('CANCELLED', 'Plugin invocation cancelled');
            if (Date.now() >= deadline) { const error = new MizarError('TIMEOUT', 'Plugin deadline exceeded before dispatch'); controller.abort(error); throw error; }
            if (plugins.get(name) !== captured) throw new MizarError('CANCELLED', 'Plugin registration retired before dispatch');
          };
          activePlugin();
          const facts = () => ({ canIUse: (operation: string) => api.canIUse(operation), plugins: api.getCapabilities().plugins });
          pluginContractResult(() => assertPluginRequirements(contract, facts(), method));
          if (contract.native) { const actualCatalog = await api.getNativeModuleCatalog(); activePlugin(); pluginContractResult(() => assertPluginNativeCatalog(contract, actualCatalog)); }
          for (const permission of policy?.permissions ?? []) {
            const intent = contract.permissions?.find(value => value.name === permission);
            if (!intent || intent.scope !== permissionScopeForTarget(adapter?.target ?? 'unknown')) return unsupported('plugin permission scope');
            const result = await api.checkPermission({ name: permission }); activePlugin();
            if (result.name !== permission || result.scope !== intent.scope || result.status !== 'granted' && !(intent.allowLimited === true && result.status === 'limited')) throw new MizarError(result.status === 'unsupported' ? 'UNSUPPORTED' : 'PERMISSION_DENIED', 'Declared plugin permission is not granted');
          }
          pluginContractResult(() => assertPluginRequirements(contract, facts(), method)); activePlugin();
        }
        return await (contract ? implementation.call(plugin.methods, args, { deadline, signal: controller.signal }) : implementation.call(plugin.methods, args)) as T;
      });
      if (!contract) return actual;
      void actual.finally(() => { pluginStops.delete(stop); pluginPhysicalWork--; const pendingCount = (pluginWork.get(key) ?? 1) - 1; pendingCount ? pluginWork.set(key, pendingCount) : pluginWork.delete(key); }).catch(() => {});
      let timer: ReturnType<typeof setTimeout> | undefined;
      try { return await Promise.race([actual, new Promise<never>((_, reject) => { timer = setTimeout(() => { const error = new MizarError('TIMEOUT', 'Plugin method deadline exceeded'); controller.abort(error); reject(error); }, Math.max(1, deadline - Date.now())); })]); }
      finally { if (timer) clearTimeout(timer); }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const stop of [...pluginStops]) stop(); pluginStops.clear();
      bundleGuards.clear();
      if (configured === api) bundleActivationBusy.delete(mz);
      latestHapticCapabilities = null;
      interceptors.dispose();
      stopLaunchBack?.(); stopLaunchBack = undefined;
      launchLease = undefined;
      events.dispose();
      stopNavigationDiagnostics?.(); navigationDiagnosticSource?.dispose();
      stopNativeDiagnostics();
      unregisterRuntimeDiagnostics(api); diagnostics.dispose();
      logs.dispose();
      sockets.dispose();
      for (const client of [...requestClients]) client.dispose();
      for (const queue of [...taskQueues]) queue.dispose();
      const error = new MizarError('CANCELLED', 'Mizar instance was disposed');
      for (const cancel of [...requestCancellations]) cancel(error);
      for (const reject of pending) reject(error);
      pending.clear(); requestCancellations.clear(); leases.length = 0;
      navigationInvocations.clear();
      networkPolicy.dispose();
      network.dispose();
      permissionListeners.dispose();
      location.dispose();
      transfer.dispose();
      resumableUploads.dispose();
      mediaSelection.dispose();
      capture.dispose();
      cameras.dispose();
      maps.dispose();
      void mapContexts.dispose().catch(() => {});
      for(const stop of [...ownedCreationStops])stop();ownedCreationStops.clear();
      for (const editor of [...editorContexts]) void editor.close().catch(() => {});
      void webViewContexts.dispose().catch(() => {});
      installs.dispose();
      svga.dispose(); encryptedStorage.dispose(); encryptedMaintenance.dispose();
      faces.dispose(); grey.dispose(); mirrors.dispose();
      filePicker.dispose();
      images.dispose();
      mediaCollection.dispose();
      audio.dispose(); videoPlayer.dispose(); localNotifications.dispose();
      audioRouting.dispose();
      sensors.dispose(); privacy.dispose(); binary.dispose(); cookies.dispose(); videoProcessing.dispose();
      canvases.dispose();
      textMeasurements.dispose();
      vibrationPatterns.dispose();
      void imageEditors.dispose().catch(()=>{});
      void memoryWarnings.dispose().catch(()=>{});
      void performanceContexts.dispose().catch(()=>{});
      wifi.dispose();
      wifiLocal.dispose();
      wifiJoin.dispose();
      nativeTasks.dispose();
      crypto.dispose();
      requestStreams.dispose();
      downloadCheckpoints.dispose();
      backgroundDownloads.dispose();
      systemBackgroundDownloads.dispose();
      orientationEvents.dispose();
      screenReaderEvents.dispose();
      arContexts.dispose();
      downloadTasks.dispose();
      appState.dispose();
      dailyLaunch.dispose();
      appEnter.dispose();
      login.dispose();
      payments.dispose();
      keyboardEvents.dispose();
      preferences.dispose();
      clearUiGeometryRegistry(geometry); geometry.dispose();
      clearNavigationBarRegistry(navigationBar); navigationBar.dispose();
      clearTabHostRegistry(tabHost); tabHost.dispose();
      clearScrollContextRegistry(scrollContexts); scrollContexts.dispose();
      clearGestureRegistry(gestures); gestures.dispose();
      clearMotionRegistry(motions); motions.dispose();
      clearInputFocusRegistry(inputFocus); inputFocus.dispose();
      clearWindowControlRegistry(windowControl); windowControl.dispose();
      updates.dispose();
      const resources = new Set([adapter, navigation, overlay]);
      for (const resource of resources) resource?.dispose?.();
      for (const plugin of plugins.values()) disposePlugin(plugin);
      plugins.clear();
      pluginContracts.clear();
    },
  };
  installModulePolicy(api, moduleFlags, assertActive);
  cameraRegistries.set(api, cameras);
  bundleActivationBusy.set(api, bundleBusy);
  videoRegistries.set(api, videoPlayer);
  registerRuntimeDiagnostics(api, diagnostics);
  svgaRegistries.set(api, svga);
  geometryRegistries.set(api, geometry);
  navigationBarRegistries.set(api, navigationBar);
  tabHostRegistries.set(api, tabHost);
  scrollRegistries.set(api, scrollContexts);
  gestureRegistries.set(api, gestures);
  motionRegistries.set(api, motions);
  inputFocusRegistries.set(api, inputFocus);
  windowControlRegistries.set(api, windowControl);
  return api;
}

// Pure calculations also work before bootstrap (e.g. service initialization).
const portableDecimal = createDecimal();
const portableGeo = createGeo();
let configured: Mizar | undefined;
function current(): Mizar {
  if (!configured) throw new MizarError('NOT_INITIALIZED', 'Call configureMizar before using mz');
  return configured;
}
export function configureMizar(options: MizarOptions): Mizar {
  const next = createMizar(options);
  configured?.dispose();
  configured = next;
  bundleActivationBusy.set(mz, bundleActivationBusy.get(next)!);
  setCameraRegistry(cameraRegistries.get(next));
  setVideoRegistry(videoRegistries.get(next));
  setSvgaRegistry(svgaRegistries.get(next));
  setUiGeometryRegistry(geometryRegistries.get(next));
  setNavigationBarRegistry(navigationBarRegistries.get(next));
  setTabHostRegistry(tabHostRegistries.get(next));
  setScrollContextRegistry(scrollRegistries.get(next));
  setGestureRegistry(gestureRegistries.get(next));
  setMotionRegistry(motionRegistries.get(next));
  setInputFocusRegistry(inputFocusRegistries.get(next));
  setWindowControlRegistry(windowControlRegistries.get(next));
  return next;
}
/** Stable facade: imports do not become stale when providers are replaced. */
export const mz: Mizar = {
  get decimal() { return configured?.decimal ?? portableDecimal; },
  get geo() { return configured?.geo ?? portableGeo; },
  async getRuntimeInfo() { return current().getRuntimeInfo(); },
  login(input) { return current().login(input); },
  requestPayment(input) { return current().requestPayment(input); },
  authorize(input) { return current().authorize(input); },
  getAuthorizeResult(input) { return current().getAuthorizeResult(input); },
  canIUse(value) { return current().canIUse(value); },
  exitMiniProgram(options) { current().exitMiniProgram(options); },
  addInterceptor(name, interceptor) { return current().addInterceptor(name, interceptor); },
  removeInterceptor(name, interceptor) { return current().removeInterceptor(name, interceptor); },
  createScrollContext(value) { return current().createScrollContext(value); },
  requestStream(value) { return current().requestStream(value); },
  createDownloadTask(value) { return current().createDownloadTask(value); },
  getResumableUploadCapabilities() { return current().getResumableUploadCapabilities(); },
  createResumableUpload(value) { return current().createResumableUpload(value); },
  getDownloadCheckpointCapabilities(value) { return current().getDownloadCheckpointCapabilities(value); },
  restoreDownloadTask(value) { return current().restoreDownloadTask(value); },
  releaseDownloadCheckpoint(value) { return current().releaseDownloadCheckpoint(value); },
  saveManagedFile(value) { return current().saveManagedFile(value); },
  hashManagedFile(value) { return current().hashManagedFile(value); },
  transformManagedFile(value) { return current().transformManagedFile(value); },
  loadSandboxFile(value) { return current().loadSandboxFile(value); },
  getAppDirectories() { return current().getAppDirectories(); },
  resolveFilePath(value) { return current().resolveFilePath(value); },
  getClipboardTypes() { return current().getClipboardTypes(); },
  getClipboardImage(value) { return current().getClipboardImage(value); },
  setClipboardImage(value) { return current().setClipboardImage(value); },
  getClipboardHTML(value) { return current().getClipboardHTML(value); },
  setClipboardHTML(value) { return current().setClipboardHTML(value); },
  onKeyboardHeightChange(listener) { return current().onKeyboardHeightChange(listener); },
  captureViewport(value) { return current().captureViewport(value); },
  getAppLauncherCapabilities() { return current().getAppLauncherCapabilities(); },
  canOpenApp(value) { return current().canOpenApp(value); },
  launchApp(value) { return current().launchApp(value); },
  chooseFileAccess(value) { return current().chooseFileAccess(value); },
  listFileAccess() { return current().listFileAccess(); },
  importFileAccess(value) { return current().importFileAccess(value); },
  releaseFileAccess(value) { return current().releaseFileAccess(value); },
  exportManagedFile(value) { return current().exportManagedFile(value); },
  preloadPage(value) { return current().preloadPage(value); },
  getPageCacheInfo() { return current().getPageCacheInfo(); },
  clearPageCache(value) { return current().clearPageCache(value); },
  playPageTransition(value) { return current().playPageTransition(value); },
  getPageTransitionCapabilities() { return current().getPageTransitionCapabilities(); },
  getFileConversionCapabilities() { return current().getFileConversionCapabilities(); },
  createMotionContext(value) { return current().createMotionContext(value); },
  createInputContext(value) { return current().createInputContext(value); },
  getWindowControlCapabilities() { return current().getWindowControlCapabilities(); },
  getSystemBars() { return current().getSystemBars(); },
  getScreenOrientation() { return current().getScreenOrientation(); },
  onScreenOrientationChange(listener) { return current().onScreenOrientationChange(listener); },
  onScreenReaderChange(listener) { return current().onScreenReaderChange(listener); },
  getRuntimeDiagnosticsCapabilities() { return current().getRuntimeDiagnosticsCapabilities(); },
  getAppLinkCapabilities() { return current().getAppLinkCapabilities(); },
  getLaunchLink(options) { return current().getLaunchLink(options); },
  onAppLink(options, listener) { return current().onAppLink(options, listener); },
  getSensorCapabilities() { return current().getSensorCapabilities(); },
  watchSensor(options, listener) { return current().watchSensor(options, listener); },
  getScreenPrivacyCapabilities() { return current().getScreenPrivacyCapabilities(); },
  getScreenCaptureState() { return current().getScreenCaptureState(); },
  onUserScreenshot(listener) { return current().onUserScreenshot(listener); },
  onScreenCaptureStateChange(listener) { return current().onScreenCaptureStateChange(listener); },
  setBackgroundPrivacyMask(options) { return current().setBackgroundPrivacyMask(options); },
  getBinaryRequestCapabilities() { return current().getBinaryRequestCapabilities(); },
  requestBinary(options) { return current().requestBinary(options); },
  getCookieCapabilities() { return current().getCookieCapabilities(); },
  configureCookies(options) { return current().configureCookies(options); },
  getCookies(options) { return current().getCookies(options); },
  setCookie(options) { return current().setCookie(options); },
  removeCookies(options) { return current().removeCookies(options); },
  getVideoInfo(options) { return current().getVideoInfo(options); },
  getVideoThumbnail(options) { return current().getVideoThumbnail(options); },
  compressVideo(options) { return current().compressVideo(options); },
  getAudioRoutingCapabilities() { return current().getAudioRoutingCapabilities(); },
  getAudioInputDevices() { return current().getAudioInputDevices(); },
  setAudioInput(options) { return current().setAudioInput(options); },
  onAudioRoutingChange(listener) { return current().onAudioRoutingChange(listener); },
  getLocalNotificationCapabilities() { return current().getLocalNotificationCapabilities(); },
  createLocalNotificationChannel(options) { return current().createLocalNotificationChannel(options); },
  getVideoCapabilities() { return current().getVideoCapabilities(); },
  openDocument(options) { return current().openDocument(options); },
  share(options) { return current().share(options); },
  getAudioCapabilities() { return current().getAudioCapabilities(); },
  createAudioContext() { return current().createAudioContext(); },
  createRecorderContext() { return current().createRecorderContext(); },
  createVideoContext(options) { return current().createVideoContext(options); },
  showLocalNotification(options) { return current().showLocalNotification(options); },
  cancelLocalNotification(options) { return current().cancelLocalNotification(options); },
  onLocalNotificationClick(listener) { return current().onLocalNotificationClick(listener); },
  onError(listener) { return current().onError(listener); },
  onUnhandledRejection(listener) { return current().onUnhandledRejection(listener); },
  onPageNotFound(listener) { return current().onPageNotFound(listener); },
  createWindowController(value) { return current().createWindowController(value); },
  observeGesture(value, listener) { return current().observeGesture(value, listener); },
  openPage(value) { return current().openPage(value); },
  getOpenerEventChannel(value) { return current().getOpenerEventChannel(value); },
  measureNode(value) { return current().measureNode(value); },
  observeNode(value, listener) { return current().observeNode(value, listener); },
  observeMediaQuery(value, listener) { return current().observeMediaQuery(value, listener); },
  setNavigationBarTitle(value) { return current().setNavigationBarTitle(value); },
  setNavigationBarColor(value) { return current().setNavigationBarColor(value); },
  showNavigationBarLoading(value) { return current().showNavigationBarLoading(value); },
  hideNavigationBarLoading(value) { return current().hideNavigationBarLoading(value); },
  setBackgroundColor(value) { return current().setBackgroundColor(value); },
  switchTab(value) { return current().switchTab(value); },
  getTabBarState(value) { return current().getTabBarState(value); },
  setTabBarBadge(value) { return current().setTabBarBadge(value); },
  removeTabBarBadge(value) { return current().removeTabBarBadge(value); },
  showTabBarRedDot(value) { return current().showTabBarRedDot(value); },
  hideTabBarRedDot(value) { return current().hideTabBarRedDot(value); },
  showTabBar(value) { return current().showTabBar(value); },
  hideTabBar(value) { return current().hideTabBar(value); },
  setTabBarItem(value) { return current().setTabBarItem(value); },
  setTabBarStyle(value) { return current().setTabBarStyle(value); },
  parseXML(value) { return current().parseXML(value); },
  serializeXML(value) { return current().serializeXML(value); },
  getSystemPreferences() { return current().getSystemPreferences(); },
  onSystemPreferencesChange(listener) { return current().onSystemPreferencesChange(listener); },
  arrayBufferToBase64(buffer) { return current().arrayBufferToBase64(buffer); },
  base64ToArrayBuffer(value) { return current().base64ToArrayBuffer(value); },
  encodeUTF8(value) { return current().encodeUTF8(value); },
  decodeUTF8(buffer) { return current().decodeUTF8(buffer); },
  getAppState() { return current().getAppState(); },
  onAppStateChange(listener) { return current().onAppStateChange(listener); },
  getLaunchOptions() { return current().getLaunchOptions(); },
  getEnterOptions() { return current().getEnterOptions(); },
  onAppEnter(listener) { return current().onAppEnter(listener); },
  connectSocket(input) { return current().connectSocket(input); },
  createLogger(input) { return current().createLogger(input); },
  showActionSheet(input) { return current().showActionSheet(input); },
  showPrompt(input) { return current().showPrompt(input); },
  fileExists(input) { return current().fileExists(input); },
  copyFile(input) { return current().copyFile(input); },
  renameFile(input) { return current().renameFile(input); },
  getHapticCapabilities() { return current().getHapticCapabilities(); },
  setUiHapticsEnabled(enabled) { current().setUiHapticsEnabled(enabled); },
  uiHaptic(kind) { configured?.uiHaptic(kind); },
  vibrateShort(input) { return current().vibrateShort(input); },
  vibrate(input) { return current().vibrate(input); },
  getVibrationCapabilities() { return current().getVibrationCapabilities(); },
  vibratePattern(input) { return current().vibratePattern(input); },
  selectionFeedback() { return current().selectionFeedback(); },
  notificationFeedback(input) { return current().notificationFeedback(input); },
  vibrateLong() { return current().vibrateLong(); },
  getScreenBrightness() { return current().getScreenBrightness(); },
  setScreenBrightness(input) { return current().setScreenBrightness(input); },
  restoreScreenBrightness() { return current().restoreScreenBrightness(); },
  getLunarDate(input) { return current().getLunarDate(input); },
  getRegionData(input) { return current().getRegionData(input); },
  deferBundleUpdateWhile(busy) { return current().deferBundleUpdateWhile(busy); },
  setBundleResumeState(name, value) { return current().setBundleResumeState(name, value); },
  getBundleResumeState(name) { return current().getBundleResumeState(name); },
  configureMap(input) { return current().configureMap(input); },
  getMapCapabilities() { return current().getMapCapabilities(); },
  chooseLocation(input) { return current().chooseLocation(input); },
  openLocation(input) { return current().openLocation(input); },
  navigateToLocation(input) { return current().navigateToLocation(input); },
  getBundleUpdateState() { return current().getBundleUpdateState(); },
  getAppInstallCapabilities() { return current().getAppInstallCapabilities(); },
  verifyAppPackage(input) { return current().verifyAppPackage(input); },
  installAppPackage(input) { return current().installAppPackage(input); },
  openAppInstallSettings() { return current().openAppInstallSettings(); },
  checkBundleUpdate() { return current().checkBundleUpdate(); },
  applyPendingBundle(input) { return current().applyPendingBundle(input); },
  reportBundleBooted() { return current().reportBundleBooted(); },
  createEncryptedStorage(input) { return current().createEncryptedStorage(input); },
  ...encryptedMaintenanceFacade(current),
  ...backgroundDownloadFacade(current),
  ...systemBackgroundDownloadFacade(current),
  getSecureStorage<T>(key: string) { return current().getSecureStorage<T>(key); },
  setSecureStorage(key, value) { return current().setSecureStorage(key, value); },
  removeSecureStorage(key) { return current().removeSecureStorage(key); },
  clearSecureStorage() { return current().clearSecureStorage(); },
  getCryptoCapabilities() { return current().getCryptoCapabilities(); },
  getRandomValues(value) { return current().getRandomValues(value); },
  digest(value) { return current().digest(value); },
  hmac(value) { return current().hmac(value); },
  createSvgaContext(input) { return current().createSvgaContext(input); },
  createStorageMirror(input) { return current().createStorageMirror(input); },
  createWindowGreyController() { return current().createWindowGreyController(); },
  detectFaces(input) { return current().detectFaces(input); },
  clearStorage() { return current().clearStorage(); },
  trimStorage() { return current().trimStorage(); },
  getStorageBackendInfo() { return current().getStorageBackendInfo(); },
  createDirectory(input) { return current().createDirectory(input); },
  listDirectory(input) { return current().listDirectory(input); },
  removeDirectory(input) { return current().removeDirectory(input); },
  async openURL(options) { return current().openURL(options); },
  async openMiniProgram(options) { return current().openMiniProgram(options); },
  async makePhoneCall(options) { return current().makePhoneCall(options); },
  async composeEmail(options) { return current().composeEmail(options); },
  async composeSMS(options) { return current().composeSMS(options); },
  async openSystemSettings(options) { return current().openSystemSettings(options); },
  async getBatteryInfo() { return current().getBatteryInfo(); },
  getAccessibilityInfo() { return current().getAccessibilityInfo(); },
  announceForAccessibility(value) { return current().announceForAccessibility(value); },
  exitApp(value) { return current().exitApp(value); },
  minimizeApp(value) { return current().minimizeApp(value); },
  async setKeepScreenOn(options) { return current().setKeepScreenOn(options); },
  async writeFile(options) { return current().writeFile(options); },
  async appendFile(options) { return current().appendFile(options); },
  async executeDatabase(options) { return current().executeDatabase(options); },
  async getDatabaseVersion(options) { return current().getDatabaseVersion(options); },
  async migrateDatabase(options) { return current().migrateDatabase(options); },
  async runNativeTask(options) { return current().runNativeTask(options); },
  async getNativeTaskStats() { return current().getNativeTaskStats(); },
  async readFile(options) { return current().readFile(options); },
  async getFileInfo(options) { return current().getFileInfo(options); },
  async listFiles() { return current().listFiles(); },
  async removeFile(options) { return current().removeFile(options); },
  on(event, listener, options) { return current().on(event, listener, options); },
  once(event, listener, options) { return current().once(event, listener, options); },
  off(event, listener) { return current().off(event, listener); },
  emit(event, value) { return current().emit(event, value); },
  createRequestClient(options) { return current().createRequestClient(options); },
  createTaskQueue(options) { return current().createTaskQueue(options); },
  async getAppBaseInfo() { return current().getAppBaseInfo(); },
  async checkAppUpdate(options) { return current().checkAppUpdate(options); },
  async openAppUpdate(options) { return current().openAppUpdate(options); },
  getAppUpdateCapabilities() { return current().getAppUpdateCapabilities(); },
  async getHostAppInfo() { return current().getHostAppInfo(); },
  async getAppAuthorizeSetting() { return current().getAppAuthorizeSetting(); },
  async getKeyboardInfo() { return current().getKeyboardInfo(); },
  async hideKeyboard() { return current().hideKeyboard(); },
  async getDeviceInfo() { return current().getDeviceInfo(); },
  async getSystemInfo() { return current().getSystemInfo(); },
  async getNetworkType() { return current().getNetworkType(); },
  async onNetworkStatusChange(listener) { return current().onNetworkStatusChange(listener); },
  getNetworkPolicy() { return current().getNetworkPolicy(); },
  async createRequestPermissionListener() { return current().createRequestPermissionListener(); },
  async getLocation(options) { return current().getLocation(options); },
  async watchLocation(listener, options) { return current().watchLocation(listener, options); },
  async downloadFile(options) { return current().downloadFile(options); },
  async uploadFile(options) { return current().uploadFile(options); },
  async releaseFiles(options) { return current().releaseFiles(options); },
  async setClipboardData(options) { return current().setClipboardData(options); },
  async getClipboardData() { return current().getClipboardData(); },
  async checkPermission(options) { return current().checkPermission(options); },
  async getPermissionCapabilities() { return current().getPermissionCapabilities(); },
  async requestPermission(options) { return current().requestPermission(options); },
  async openAppSettings() { return current().openAppSettings(); },
  async openMiniProgramSettings() { return current().openMiniProgramSettings(); },
  getCaptureCapabilities() { return current().getCaptureCapabilities(); },
  createCameraContext(input) { return current().createCameraContext(input); },
  async chooseMedia(options) { return current().chooseMedia(options); },
  async chooseFile(options) { return current().chooseFile(options); },
  async scanCode(options) { return current().scanCode(options); },
  async getImageInfo(options) { return current().getImageInfo(options); },
  async scanImage(options) { return current().scanImage(options); },
  async saveImageToPhotosAlbum(options) { return current().saveImageToPhotosAlbum(options); },
  async compressImage(options) { return current().compressImage(options); },
  async cropImage(options) { return current().cropImage(options); },
  async composeImage(options) { return current().composeImage(options); },
  async renderSignature(options) { return current().renderSignature(options); },
  async previewImage(options) { return current().previewImage(options); },
  async closePreviewImage() { return current().closePreviewImage(); },
  async saveVideoToPhotosAlbum(options) { return current().saveVideoToPhotosAlbum(options); },
  async getManagedFileCacheInfo() { return current().getManagedFileCacheInfo(); },
  async clearManagedFileCache(options) { return current().clearManagedFileCache(options); },
  async getImageCacheCapabilities() { return current().getImageCacheCapabilities(); },
  async getImageCacheInfo() { return current().getImageCacheInfo(); },
  async clearImageCache(options) { return current().clearImageCache(options); },
  async getFontCapabilities() { return current().getFontCapabilities(); },
  async loadFontFace(options) { return current().loadFontFace(options); },
  createCanvasContext(options) { return current().createCanvasContext(options); },
  measureText(options) { return current().measureText(options); },
  createMapContext(options) { return current().createMapContext(options); },
  createWebViewContext(options) { return current().createWebViewContext(options); },
  createEditorContext(options) { return current().createEditorContext(options); },
  releaseEditorImages(options) { return current().releaseEditorImages(options); },
  createImageEditorContext(options) { return current().createImageEditorContext(options); },
  createPerformanceContext(options) { return current().createPerformanceContext(options); },
  getARCapabilities() { return current().getARCapabilities(); },
  createARContext(options) { return current().createARContext(options); },
  getImageCompositionCapabilities(){return current().getImageCompositionCapabilities();},
  getMemoryWarningCapabilities(){return current().getMemoryWarningCapabilities();},
  onMemoryWarning(listener){return current().onMemoryWarning(listener);},
  getNativeModuleCatalog() { return current().getNativeModuleCatalog(); },
  getPluginInfo(name) { return current().getPluginInfo(name); },
  getWifiCapabilities() { return current().getWifiCapabilities(); },
  getWifiJoinCapabilities(){return current().getWifiJoinCapabilities();},
  getWifiLocalCapabilities(){return current().getWifiLocalCapabilities();},
  requestWifiLocalConnection(options){return current().requestWifiLocalConnection(options);},
  requestWifiJoin(options){return current().requestWifiJoin(options);},
  getImagePixelCapabilities(){return current().getImagePixelCapabilities();},
  readImagePixels(options){return current().readImagePixels(options);},
  writeImagePixels(options){return current().writeImagePixels(options);},
  getConnectedWifi(options) { return current().getConnectedWifi(options); },
  verifyWifiConnection(options) { return current().verifyWifiConnection(options); },
  getWifiList(options) { return current().getWifiList(options); },
  scanWifi(options) { return current().scanWifi(options); },
  async releaseMedia(options) { return current().releaseMedia(options); },
  async request<T>(options: RequestOptions) { return current().request<T>(options); },
  async getStorage<T>(key: string) { return current().getStorage<T>(key); },
  async setStorage(key, value) { return current().setStorage(key, value); },
  async removeStorage(key) { return current().removeStorage(key); },
  async getStorageKeys() { return current().getStorageKeys(); },
  async getStorageInfo() { return current().getStorageInfo(); },
  async flushStorage() { return current().flushStorage(); },
  async getWindowInfo() { return current().getWindowInfo(); },
  async navigateTo(options) { return current().navigateTo(options); },
  async navigateBack(options) { return current().navigateBack(options); },
  async redirectTo(options) { return current().redirectTo(options); },
  async reLaunch(options) { return current().reLaunch(options); },
  getCurrentPages() { return current().getCurrentPages(); },
  addLeaveGuard(guard, pageKey) { return current().addLeaveGuard(guard, pageKey); },
  addBackHandler(handler, pageKey) { return current().addBackHandler(handler, pageKey); },
  async showToast(options) { return current().showToast(options); },
  async hideToast() { return current().hideToast(); },
  async showLoading(options) { return current().showLoading(options); },
  async hideLoading(lease) { return current().hideLoading(lease); },
  async showModal(options) { return current().showModal(options); },
  async guidePermissionDenied(options) { return current().guidePermissionDenied(options); },
  async hideModal() { return current().hideModal(); },
  async showLaunchScreen(options) { return current().showLaunchScreen(options); },
  async updateLaunchScreen(options) { return current().updateLaunchScreen(options); },
  async hideLaunchScreen() { return current().hideLaunchScreen(); },
  async showDailyLaunchScreen(options) { return current().showDailyLaunchScreen(options); },
  async hasShownLaunchScreenToday() { return current().hasShownLaunchScreenToday(); },
  async resetLaunchScreenShownToday() { return current().resetLaunchScreenShownToday(); },
  getCapabilities() { return current().getCapabilities(); },
  registerPlugin(plugin) { return current().registerPlugin(plugin); },
  async callPlugin<T>(name: string, method: string, args?: unknown) { return current().callPlugin<T>(name, method, args); },
  dispose() { if (configured) { configured.dispose(); configured = undefined; setCameraRegistry(undefined); setSvgaRegistry(undefined); } },
};
