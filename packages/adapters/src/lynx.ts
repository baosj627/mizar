import { MizarError } from '../../core/src/index.ts';
import { createLynxCommerce } from './lynx-commerce.ts';
import type { NativeCommerceModules } from './lynx-commerce.ts';
import type { MizarAdapter, NetworkInfo, StoragePersistence, StorageInspectionResult, SystemAPI, SystemOperation, WindowInfo } from '../../core/src/index.ts';
import { systemOperations } from '../../core/src/system.ts';
import { createNetworkSubscription } from '../../core/src/network.ts';
import { createBridgeCaller, fetchRequest, getRuntimeBridge, getRuntimeEventEmitter } from './shared.ts';
import type { FetchLike, MizarRuntimeBridge, RuntimeCapabilities, RuntimeEventEmitter } from './shared.ts';
import { createLynxLocation } from './lynx-location.ts';
import { createLynxTransfers } from './lynx-transfer.ts';
import { createLynxCapture } from './lynx-capture.ts';
import { createLynxCameraViews } from './lynx-camera.ts';
import { createLynxFilePicker } from './lynx-file-picker.ts';
import { createLynxImages } from './lynx-image.ts';
import { createLynxTextMeasurement } from './lynx-text-measurement.ts';
import { createLynxVibrationPattern } from './lynx-vibration-pattern.ts';
import { createLynxRequest } from './lynx-request.ts';
import { createLynxRequestStream } from './lynx-request-stream.ts';
import { createLynxDownloadTasks } from './lynx-download-task.ts';
import { createLynxDownloadCheckpoints } from './lynx-download-checkpoint.ts';
import { createLynxBackgroundDownload } from './lynx-background-download.ts';
import { backgroundDownloadOperations } from '../../core/src/background-download.ts';
import { createLynxNativeTasks } from './lynx-native-tasks.ts';
import { createLynxRuntimeInfo } from './lynx-runtime-info.ts';
import type { SecureStorageAPI, SecureStoragePort } from '../../core/src/secure-storage.ts';
import { createLynxEncryptedStorage } from './lynx-encrypted-storage.ts';
import { createLynxEncryptedStorageMaintenance } from './lynx-encrypted-storage-maintenance.ts';
import { createLynxFaceDetector } from './lynx-face.ts';
import { createLynxMap } from './lynx-map.ts';
import { createLynxMapContext } from './lynx-map-context.ts';
import { createLynxWebViewContext } from './lynx-webview-context.ts';
import { createLynxAppInstall } from './lynx-app-install.ts';
import { createLynxPermissionListener } from './lynx-permission-listener.ts';
import { createLynxSockets } from './lynx-socket.ts';
import { createLynxAppState } from './lynx-app-state.ts';
import { createLynxSystemPreferences } from './lynx-system-preferences.ts';
import { createLynxAppEnter } from './lynx-app-enter.ts';
import { createLynxCrypto } from './lynx-crypto.ts';
import { createLynxCryptoTasks } from './lynx-crypto-tasks.ts';
import { createLynxWindowControl } from './lynx-window-control.ts';
import { createLynxManagedFileWriter } from './lynx-managed-file.ts';
import { createLynxFileAccess } from './lynx-file-access.ts';
import { createLynxDocumentShare } from './lynx-document-share.ts';
import { createLynxAudioPort } from './lynx-audio.ts';
import { createLynxVideoPlayer } from './lynx-video-player.ts';
import { createLynxLocalNotifications } from './lynx-local-notifications.ts';
import { createLynxRuntimeDiagnostics } from './lynx-runtime-diagnostics.ts';
import { createLynxRequestExtensions } from './lynx-request-extensions.ts';
import { createFetchBinaryRequest } from './fetch-binary-request.ts';
import { createLynxPhysicalSensors } from './lynx-physical-sensors.ts';
import { createLynxScreenPrivacy } from './lynx-screen-privacy.ts';
import { createLynxVideoProcessing } from './lynx-video-processing.ts';
import { createLynxAudioRouting } from './lynx-audio-routing.ts';
import { createLynxKeyboard } from './lynx-keyboard.ts';
import { createLynxAppDirectories } from './lynx-app-directories.ts';
import { createLynxClipboardImages } from './lynx-clipboard-images.ts';
import { createLynxClipboardHTML } from './lynx-clipboard-html.ts';
import { createLynxViewportCapture } from './lynx-viewport-capture.ts';
import { createLynxAppLauncher } from './lynx-app-launcher.ts';
import { createLynxMediaCollection } from './lynx-media-collection.ts';
import { createLynxManagedFileCache } from './lynx-managed-file-cache.ts';
import { createLynxFontFace } from './lynx-font-face.ts';
import { createLynxWifi } from './lynx-wifi.ts';
import { createLynxWifiJoin } from './lynx-wifi-join.ts';
import { createLynxWifiLocal } from './lynx-wifi-local.ts';
import { createLynxImagePixels } from './lynx-image-pixels.ts';
import { createLynxMemoryWarning } from './lynx-memory-warning.ts';
import { createLynxPerformance } from './lynx-performance.ts';
import { createLynxAR } from './lynx-ar.ts';
import { createLynxUploadSnapshots } from './lynx-upload-snapshot.ts';
import { createLynxEditorAssets } from './lynx-editor-assets.ts';
import { createLynxSystemBackgroundDownload } from './lynx-system-background-download.ts';
import { createLynxOrientationEvents } from './lynx-orientation-events.ts';
import { createLynxImageCache } from './lynx-image-cache.ts';
import { createLynxScreenReaderEvents } from './lynx-screen-reader-events.ts';
import { systemBackgroundDownloadOperations } from '../../core/src/system-background-download-options.ts';
import { validateImageCompositionCapabilities } from '../../core/src/image-composition-features.ts';
import { validateNativeModuleCatalog } from '../../core/plugin-contract.mjs';
import type { NativeModuleCatalog } from '../../core/plugin-contract.mjs';

export interface LynxAdapterOptions {
  /** Optional host bridges. No external SDKs are discovered or started implicitly. */
  commerceModules?: NativeCommerceModules;
  launchWeixinMiniProgram?: MizarAdapter['launchWeixinMiniProgram'];
  fetch?: FetchLike | null;
  bridge?: MizarRuntimeBridge | null;
  bridgeTimeout?: number;
  events?: RuntimeEventEmitter | null;
  /** Browser-backed Lynx selects fetch; native hosts never silently fall back. */
  requestMode?: 'native' | 'fetch';
}
const bridgeOwners = new WeakMap<MizarRuntimeBridge, Set<string>>();
export function createLynxAdapter(options: LynxAdapterOptions = {}): MizarAdapter {
  const commerce = createLynxCommerce(options.commerceModules);
  const fetcher = options.fetch === undefined ? globalThis.fetch?.bind(globalThis) : options.fetch;
  const bridge = options.bridge === undefined ? getRuntimeBridge() : options.bridge;
  const events = options.events === undefined ? getRuntimeEventEmitter() : options.events;
  const hasNetworkEvents = typeof events?.addListener === 'function' && typeof events.removeListener === 'function';
  const hasStorageBridge = typeof bridge?.getStorage === 'function' && typeof bridge.setStorage === 'function' && typeof bridge.removeStorage === 'function';
  const memory = new Map<string, string>();
  const caller = bridge ? createBridgeCaller(bridge, options.bridgeTimeout ?? 5000) : undefined;
  let persistence: StoragePersistence = 'ephemeral';
  let disposed = false;
  const systemOwner = `system-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let screenRevision = 0;
  let brightnessRevision = 0;
  let brightnessTouched = false;
  const releaseScreenOwner = () => { try { bridge?.invoke?.('setKeepScreenOn', JSON.stringify({ keepScreenOn: false, ownerId: systemOwner }), () => undefined); } catch { /* Host destroy is the final fallback. */ } };
  const releaseBrightnessOwner = () => { try { bridge?.invoke?.('restoreScreenBrightness', JSON.stringify({ ownerId: systemOwner }), () => undefined); } catch { /* Native background/destroy also owns restoration. */ } };
  if (bridge) { const owners = bridgeOwners.get(bridge) ?? new Set<string>(); owners.add(systemOwner); bridgeOwners.set(bridge, owners); }
  const operations = new Set<string>();
  let socketHeaders = true;
  let editorRegistered = false;
  let nativeCatalog: NativeModuleCatalog | undefined;
  let cryptoTaskMetadata: unknown;
  let backgroundDownloadEnabled = false;
  let arSupported = false;
  let androidRoutePaintGateV1 = false;
  let androidAttachedIntersectionV1 = false;
  let invalidNativeCatalog = false;
  const ownedMedia = new Set<string>();
  const greyOwners = new Set<string>();
  const encryptedHandles = new Set<string>();
  const releaseGreyOwner = (ownerId: string) => { try { bridge?.invoke?.('setWindowGrey', JSON.stringify({ ownerId, enabled: false }), () => undefined); } catch { /* Native destroy also owns restoration. */ } };
  const closeEncryptedHandle = (handle: string) => { try { bridge?.invoke?.('encryptedStorageClose', JSON.stringify({ handle }), () => undefined); } catch { /* Native runtime destruction closes actual SDK handles. */ } encryptedHandles.delete(handle); };
  const releaseDetached = (ids: string[]) => {
    if (!ids.length || !bridge?.invoke) return;
    try { bridge.invoke(operations.has('releaseFiles') ? 'releaseFiles' : 'releaseMedia', JSON.stringify({ ids }), () => undefined); } catch { /* The host also owns lifecycle cleanup. */ }
  };
  const ready = typeof bridge?.getCapabilities === 'function' && caller
    ? caller.call<RuntimeCapabilities>('getCapabilities').then(details => {
      // Persistency comes from a versioned host declaration, never its OS/UA.
      if (hasStorageBridge && details?.version && details.storage === 'persistent') persistence = 'persistent';
      if (hasStorageBridge && details?.version && details.storage === 'unavailable') persistence = 'unavailable';
      if (details?.version === '2' && Array.isArray(details.operations) && typeof bridge?.invoke === 'function') {
        cryptoTaskMetadata = details.cryptoTasks;
        if (details.socket?.headers === false) socketHeaders = false;
        editorRegistered = details.editorContext?.create === true;
        backgroundDownloadEnabled = details.backgroundDownload?.enabled === true;
        arSupported = details.ar?.supported === true;
        androidRoutePaintGateV1 = details.rendering?.androidRoutePaintGate === 1;
        androidAttachedIntersectionV1 = details.rendering?.androidAttachedIntersection === 1;
        for (const operation of details.operations) if (typeof operation === 'string') operations.add(operation);
        if (options.requestMode !== 'fetch' && details.nativeCatalog !== undefined) {
          try { nativeCatalog = validateNativeModuleCatalog(details.nativeCatalog); } catch { invalidNativeCatalog = true; }
        }
      }
    }).catch(() => { /* Method availability is still checked individually. Unknown durability stays ephemeral. */ })
    : Promise.resolve();
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Lynx adapter has been disposed'); };
  const getRuntimeInfo = createLynxRuntimeInfo(ready, operations, caller, active);
  const sockets = createLynxSockets(bridge, events, ready, operations, () => socketHeaders);
  const appState = createLynxAppState(bridge, events, ready, operations);
  let stopCommerceLifecycle: (() => void) | undefined;
  // 通用能力查询只读快照；真实宿主回到前台再刷新安装/配置状态，不按图片或布局轮询 SDK。
  if (options.commerceModules) void ready.then(async () => {
    if (disposed) return;
    void commerce.refreshUnready();
    if (!appState.capabilities().subscribe) return;
    let previous: string | undefined;
    const stop = await appState.subscribeAppState(snapshot => {
      if (disposed || previous === snapshot.state) return;
      const initial = previous === undefined;
      previous = snapshot.state;
      if (snapshot.state === 'foreground') {
        if (!initial) void commerce.prepare().catch(() => {});
      } else commerce.invalidate();
    });
    if (disposed) stop(); else stopCommerceLifecycle = stop;
  }).catch(() => { /* 旧基座无生命周期声明时，真实 login/pay 的 prepare 仍会即时刷新。 */ });
  const preferences = createLynxSystemPreferences(bridge, events, ready, operations);
  const appEnter = createLynxAppEnter(bridge, events, ready, operations);
  const crypto = createLynxCrypto(bridge, ready, operations);
  const cryptoTasks = createLynxCryptoTasks(bridge, ready, operations, () => cryptoTaskMetadata);
  const windowControl = createLynxWindowControl(bridge, ready, operations);
  const orientationEvents = createLynxOrientationEvents(windowControl, events, ready, operations);
  const imageCache = createLynxImageCache(bridge, ready, operations);
  const screenReaderEvents = createLynxScreenReaderEvents(bridge, events, ready, operations);
  const keyboard = createLynxKeyboard(bridge, events, ready, operations);
  const fileAccess = createLynxFileAccess(bridge, ready, operations, ownedMedia);
  const documentShare = createLynxDocumentShare(bridge, ready, operations, ownedMedia);
  const audio = createLynxAudioPort(bridge, ready, operations, events, ownedMedia);
  const videoPlayer = createLynxVideoPlayer(bridge, ready, operations, ownedMedia);
  const localNotifications = createLynxLocalNotifications(bridge, ready, operations, events ?? undefined);
  const runtimeDiagnostics = createLynxRuntimeDiagnostics(ready, operations, events);
  const requestExtensions = createLynxRequestExtensions(bridge, ready, operations);
  const binaryRequest = options.requestMode === 'fetch' && fetcher ? createFetchBinaryRequest(fetcher as typeof fetch) : requestExtensions.binaryRequest;
  const physicalSensors = createLynxPhysicalSensors(bridge, events, ready, operations);
  const screenPrivacy = createLynxScreenPrivacy(bridge, events, ready, operations);
  const videoProcessing = createLynxVideoProcessing(bridge, ready, operations, ownedMedia);
  const audioRouting = createLynxAudioRouting(bridge, events, ready, operations);
  const backgroundDownloads = createLynxBackgroundDownload(bridge, ready, operations, ownedMedia, () => backgroundDownloadEnabled);
  const ar = createLynxAR(bridge, ready, operations, () => arSupported);
  const uploadSnapshots = createLynxUploadSnapshots(bridge, ready, operations, ownedMedia);
  const editorAssets = createLynxEditorAssets(bridge, ready, operations, ownedMedia);
  const systemBackgroundDownload = createLynxSystemBackgroundDownload(bridge, ready, operations, ownedMedia);
  const appDirectories = createLynxAppDirectories(bridge, ready, operations, ownedMedia);
  const clipboardImages = createLynxClipboardImages(bridge, ready, operations, ownedMedia);
  const clipboardHTML = createLynxClipboardHTML(bridge, ready, operations);
  const viewportCapture = createLynxViewportCapture(bridge, ready, operations, ownedMedia);
  const appLauncher = createLynxAppLauncher(bridge, ready, operations);
  const mediaCollection = createLynxMediaCollection(bridge, ready, operations, ownedMedia);
  const fontFace = createLynxFontFace(bridge, ready, operations, ownedMedia);
  const wifi = createLynxWifi(bridge, ready, operations);
  const wifiJoin=createLynxWifiJoin(bridge,ready,operations);
  const wifiLocal=createLynxWifiLocal(bridge,events,ready,operations);
  const imagePixels=createLynxImagePixels(bridge,ready,operations,ownedMedia);
  const textMeasurement = createLynxTextMeasurement(bridge, ready, operations);
  const vibrationPattern = createLynxVibrationPattern(bridge, ready, operations);
  const mapContext = createLynxMapContext(bridge, ready, operations, events);
  const webViewContext = createLynxWebViewContext(bridge, ready, operations, events);
  const permissionListeners = createLynxPermissionListener(bridge, events, ready, operations, options.bridgeTimeout ?? 5000);
  const networkStops = new Set<() => void>();
  const networkOwner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let networkSequence = 0;
  const network = createNetworkSubscription(async listener => {
    active(); await ready; active();
    if (!operations.has('onNetworkStatusChange') || !hasNetworkEvents) throw new MizarError('UNSUPPORTED', 'Network events are not declared by this host', { operation: 'onNetworkStatusChange' });
    const subscriptionId = `network-${networkOwner}-${++networkSequence}`;
    let stopped = false;
    const detachHost = () => { try { bridge!.invoke!('offNetworkStatusChange', JSON.stringify({ subscriptionId }), () => undefined); } catch { /* Host destroy also removes observers. */ } };
    const receive = (value?: unknown) => {
      const packet = (Array.isArray(value) ? value[0] : value) as (NetworkInfo & { subscriptionId?: string }) | undefined;
      if (!stopped && !disposed && packet?.subscriptionId === subscriptionId) listener(packet);
    };
    const stop = () => {
      if (stopped) return;
      stopped = true; networkStops.delete(stop);
      try { events!.removeListener('MizarNetworkStatusChanged', receive); } finally { detachHost(); }
    };
    events!.addListener('MizarNetworkStatusChanged', receive); networkStops.add(stop);
    try {
      await caller!.call('invoke', ['onNetworkStatusChange', JSON.stringify({ subscriptionId })], options.bridgeTimeout ?? 5000, detachHost);
      // An unsubscribe/dispose can precede the host's registration acknowledgement.
      if (stopped || disposed) { detachHost(); active(); }
      return stop;
    } catch (error) { stop(); throw error; }
  });
  const location = createLynxLocation(bridge, events, ready, operations);
  const transfers = createLynxTransfers(bridge, events, ready, operations, ownedMedia);
  const managedFileCache = createLynxManagedFileCache(ready, operations, ownedMedia, input => appDirectories.resolveManagedFile!(input), input => transfers.releaseFiles(input));
  const capture = createLynxCapture(bridge, ready, operations, ownedMedia);
  const cameraViews = createLynxCameraViews(bridge, ready, operations, ownedMedia);
  const filePicker = createLynxFilePicker(bridge, ready, operations, ownedMedia);
  const managedFileWriter = createLynxManagedFileWriter(bridge, ready, operations, ownedMedia);
  const images = createLynxImages(bridge, ready, operations, ownedMedia);
  const memoryWarning = createLynxMemoryWarning(bridge,events,ready,operations);
  const performance = createLynxPerformance(bridge,events,ready,operations);
  const nativeRequest = createLynxRequest(bridge, ready, operations, network.subscribe);
  const requestStream = createLynxRequestStream(bridge, events, ready, operations);
  const downloadTasks = createLynxDownloadTasks(bridge, events, ready, operations, ownedMedia);
  const downloadCheckpoints = createLynxDownloadCheckpoints(bridge, ready, operations, downloadTasks);
  const nativeTasks = createLynxNativeTasks(bridge, ready, operations);
  const faceDetector = createLynxFaceDetector(bridge, ready, operations, ownedMedia);
  const installs = createLynxAppInstall(bridge, ready, operations, ownedMedia);
  const maps = createLynxMap(async (action, payload, timeout, onTimeout) => {
    if (action === 'cancelMap' || action === 'cancelMapNavigation') {
      // Cancellation must reach its own native owner even after caller disposal.
      try { bridge?.invoke?.(action, JSON.stringify(payload), () => undefined); } catch { /* Native destruction closes the dialog too. */ }
      return null;
    }
    active(); await ready; active();
    if (!caller) throw new MizarError('UNSUPPORTED', 'Map transport is unavailable');
    try { const result = await caller.call('invoke', [action, JSON.stringify(payload)], timeout, onTimeout); active(); return result; }
    catch (error) { if ((error as MizarError).code === 'TIMEOUT' || (error as MizarError).code === 'CANCELLED') onTimeout?.(); throw error; }
  }, ready, operations);
  const encrypted = createLynxEncryptedStorage(async (action, payload) => {
    active(); await ready; active();
    if (!caller || !['encryptedStorageOpen', 'encryptedStorageInvoke', 'encryptedStorageClose'].every(name => operations.has(name))) throw new MizarError('UNSUPPORTED', 'Encrypted storage is not declared by this host');
    const retire = (packet: unknown) => { const handle = (packet as { handle?: unknown })?.handle; if (typeof handle === 'string') closeEncryptedHandle(handle); };
    const result = await caller.call('invoke', [action, JSON.stringify(payload)], options.bridgeTimeout ?? 5000, action === 'encryptedStorageOpen' ? retire : undefined);
    if (action === 'encryptedStorageOpen') {
      const handle = (result as { handle?: unknown })?.handle;
      if (typeof handle === 'string') { if (disposed) closeEncryptedHandle(handle); else encryptedHandles.add(handle); }
    } else if (action === 'encryptedStorageClose') encryptedHandles.delete((payload as { handle: string }).handle);
    active(); return result;
  });
  const encryptedMaintenance = createLynxEncryptedStorageMaintenance(bridge, ready, operations);
  const bundleOperations = ['getBundleUpdateState', 'checkBundleUpdate', 'applyPendingBundle', 'reportBundleBooted'];
  const bundleCall = async (action: string, input: unknown = {}, deferPoll?: () => void, navigationPending?: () => void) => {
    active(); await ready; active();
    if (!caller || !bundleOperations.every(name => operations.has(name))) throw new MizarError('UNSUPPORTED', 'Bundle updates are not enabled by this host');
    const result = await caller.call('invoke', [action, JSON.stringify(input)], undefined, undefined, (deferPoll || navigationPending) && (reply => {
      if (Object.getOwnPropertyDescriptor(reply, 'deferManifestPoll')?.value === true) deferPoll?.();
      if (Object.getOwnPropertyDescriptor(reply, 'navigationPending')?.value === true) navigationPending?.();
    }));
    active(); return result;
  };
  const useNativeRequest = options.requestMode === 'native' || (options.requestMode !== 'fetch' && (!!bridge || options.fetch === undefined));
  const system = Object.fromEntries(systemOperations.filter(operation => !['getStorageKeys', 'getStorageInfo', 'flushStorage', 'clearStorage', 'trimStorage', 'getStorageBackendInfo', 'detectFaces', 'executeDatabase', 'getDatabaseVersion', 'migrateDatabase', 'runNativeTask', 'getNativeTaskStats', 'onNetworkStatusChange', 'getLocation', 'watchLocation', 'downloadFile', 'uploadFile', 'releaseFiles', 'chooseMedia', 'chooseFile', 'scanCode', 'getImageInfo', 'compressImage', 'cropImage', 'scanImage', 'saveImageToPhotosAlbum', 'composeImage', 'renderSignature'].includes(operation)).map(operation => [operation, async (payload = {}) => {
    active(); await ready; active();
    if (!operations.has(operation)) throw new MizarError('UNSUPPORTED', `${operation} is not declared by this host`, { operation });
    const brightnessAction = operation === 'setScreenBrightness' || operation === 'restoreScreenBrightness';
    const wire = operation === 'setKeepScreenOn' || brightnessAction ? { ...payload, ownerId: systemOwner } : payload;
    const revision = operation === 'setKeepScreenOn' ? ++screenRevision : 0;
    const brightnessRequestRevision = brightnessAction ? ++brightnessRevision : 0;
    if (operation === 'setScreenBrightness') brightnessTouched = true;
    let result: unknown;
    try {
      result = await caller!.call('invoke', [operation, JSON.stringify(wire)], ['openURL', 'makePhoneCall', 'composeEmail', 'composeSMS', 'openSystemSettings'].includes(operation) ? 125000 : ['requestPermission', 'openAppSettings'].includes(operation) ? 120000 : options.bridgeTimeout ?? 5000,
        operation === 'setKeepScreenOn' ? () => { if (disposed || revision === screenRevision) releaseScreenOwner(); }
          : brightnessAction ? () => { if (disposed || brightnessRequestRevision === brightnessRevision) releaseBrightnessOwner(); } : undefined);
    } catch (error) {
      if (operation === 'setKeepScreenOn' && (disposed || revision === screenRevision)) releaseScreenOwner();
      if (brightnessAction && (disposed || brightnessRequestRevision === brightnessRevision)) releaseBrightnessOwner();
      throw error;
    }
    if (brightnessAction && disposed) releaseBrightnessOwner();
    if (brightnessAction && result !== null && result !== undefined) {
      if (disposed || brightnessRequestRevision === brightnessRevision) releaseBrightnessOwner();
      throw new MizarError('SYSTEM_ERROR', 'Invalid brightness acknowledgement', { operation });
    }
    if (operation === 'restoreScreenBrightness' && brightnessRequestRevision === brightnessRevision) brightnessTouched = false;
    active();
    // Older iOS hosts boxed the location canRequest expression as an int. Normalize only
    // that known wire format; keep core permission validation strict for every caller.
    if ((operation === 'checkPermission' || operation === 'requestPermission') && nativeCatalog?.source === 'ios-native-registry') {
      const receipt = result as Record<string, unknown> | null;
      if (receipt?.scope === 'system' && (receipt.name === 'location' || receipt.name === 'location-when-in-use')
          && (receipt.status === 'prompt' && (receipt.canRequest === 0 || receipt.canRequest === 1)
            || (receipt.status === 'denied' || receipt.status === 'restricted') && receipt.canRequest === 0)) {
        return { ...receipt, canRequest: receipt.canRequest === 1 };
      }
    }
    // Native hosts explicitly acknowledge a successful write with null. The Web bridge resolves void.
    if (operation === 'setClipboardData' && result !== null && !(options.requestMode === 'fetch' && result === undefined)) {
      throw new MizarError('SYSTEM_ERROR', 'Clipboard write was not acknowledged', { operation });
    }
    if (['selectionFeedback', 'notificationFeedback', 'vibrate'].includes(operation) && result !== null) {
      throw new MizarError('SYSTEM_ERROR', 'Native semantic feedback requires its explicit null acknowledgement', { operation });
    }
    if (operation === 'releaseMedia') for (const id of (payload as { ids: string[] }).ids) ownedMedia.delete(id);
    return result;
  }])) as unknown as Omit<SystemAPI, keyof SecureStorageAPI> & SecureStoragePort;
  return {
    target: 'lynx',
    launchWeixinMiniProgram: options.launchWeixinMiniProgram,
    prepareCommerce: () => commerce.prepare(),
    login: input => commerce.login(input),
    requestPayment: input => commerce.requestPayment(input),
    getRuntimeInfo,
    getRandomValues: input => crypto.getRandomValues(input),
    digestSHA256: input => crypto.digestSHA256(input),
    getCryptoTaskCapabilitiesSnapshot: () => cryptoTasks.getCryptoTaskCapabilitiesSnapshot!(),
    prepareCryptoTasks: () => cryptoTasks.prepareCryptoTasks!(),
    cryptoDigest: input => cryptoTasks.cryptoDigest!(input),
    cryptoHmac: input => cryptoTasks.cryptoHmac!(input),
    cancelCryptoTask: input => cryptoTasks.cancelCryptoTask!(input),
    getWindowControlCapabilities: input => windowControl.getWindowControlCapabilities(input),
    getSystemBars: input => windowControl.getSystemBars(input),
    getScreenOrientation: input => windowControl.getScreenOrientation(input),
    setSystemBars: input => windowControl.setSystemBars(input),
    restoreSystemBars: input => windowControl.restoreSystemBars(input),
    lockScreenOrientation: input => windowControl.lockScreenOrientation(input),
    restoreScreenOrientation: input => windowControl.restoreScreenOrientation(input),
    retireWindowControlLease: input => windowControl.retireWindowControlLease(input),
    getLaunchOptions: () => appEnter.getLaunchOptions(),
    getEnterOptions: () => appEnter.getEnterOptions(),
    subscribeAppEnter: publish => appEnter.subscribeAppEnter(publish),
    getSystemPreferences: () => preferences.getSystemPreferences(),
    subscribeSystemPreferences: publish => preferences.subscribeSystemPreferences(publish),
    getAppState: () => appState.getAppState(),
    subscribeAppState: publish => appState.subscribeAppState(publish),
    subscribeKeyboard: publish => keyboard.subscribeKeyboard(publish),
    createSocket: (wire, publish) => sockets.createSocket(wire, publish),
    disposeSocket: socketId => sockets.disposeSocket(socketId),
    subscribePermissionRequests: publish => permissionListeners.subscribe(publish),
    createCameraView: viewId => cameraViews.createView(viewId),
    createEncryptedStorage: encrypted,
    encryptedStorageMaintenance: encryptedMaintenance,
    getBackgroundDownloadCapabilities: (wire, guard) => backgroundDownloads.getBackgroundDownloadCapabilities!(wire, guard),
    startBackgroundDownload: (wire, guard) => backgroundDownloads.startBackgroundDownload!(wire, guard),
    queryBackgroundDownload: (wire, guard) => backgroundDownloads.queryBackgroundDownload!(wire, guard),
    cancelBackgroundDownload: (wire, guard) => backgroundDownloads.cancelBackgroundDownload!(wire, guard),
    claimBackgroundDownload: (wire, guard) => backgroundDownloads.claimBackgroundDownload!(wire, guard),
    releaseBackgroundDownload: (wire, guard) => backgroundDownloads.releaseBackgroundDownload!(wire, guard),
    supportsSvgaPreparation: () => !disposed && operations.has('svgaPrepareV1'),
    async readManagedFile(input) {
      active(); await ready; active();
      if (!caller || !operations.has('readManagedFile')) throw new MizarError('UNSUPPORTED', 'Bounded managed-file reading is not declared by this host');
      const deadline = options.bridgeTimeout ?? 5000;
      const result = await caller.call('invoke', ['readManagedFile', JSON.stringify(input)], input.purpose === 'svga' ? Math.max(30000, deadline) : deadline); active(); return result;
    },
    writeManagedFile: input => managedFileWriter.writeManagedFile(input),
    transformManagedFile: input => managedFileWriter.transformManagedFile(input),
    async calculationBatch(operation, input) {
      active(); await ready; active();
      if (!caller || (operation !== 'decimalBatch' && operation !== 'geoBatch')
        || !operations.has(operation) || input.length > 131072) return undefined;
      const value = await caller.call('invoke', [operation, JSON.stringify({ input })], 5000);
      active();
      return typeof value === 'string' && value.length <= 32768 ? value : undefined;
    },
    async hashManagedFile({ fileId }) {
      active(); await ready; active();
      if (!caller || !operations.has('hashManagedFile')) throw new MizarError('UNSUPPORTED', 'Managed-file hashing is not registered');
      if (!ownedMedia.has(fileId)) throw new MizarError('INVALID_ARGUMENT', 'Foreign or released file');
      const result = await caller.call('invoke', ['hashManagedFile', JSON.stringify({ fileId })], 120000);
      active();
      if (!ownedMedia.has(fileId)) throw new MizarError('CANCELLED', 'Managed file was released');
      return result;
    },
    chooseFileAccess: input => fileAccess.chooseFileAccess!(input),
    listFileAccess: input => fileAccess.listFileAccess!(input),
    importFileAccess: input => fileAccess.importFileAccess!(input),
    releaseFileAccess: input => fileAccess.releaseFileAccess!(input),
    exportManagedFile: input => fileAccess.exportManagedFile!(input),
    openDocument: input => documentShare.openDocument!(input),
    audio, videoPlayer, localNotifications, runtimeDiagnostics, binaryRequest, physicalSensors, screenPrivacy, videoProcessing,
    requestCookies: options.requestMode === 'fetch' ? undefined : requestExtensions.requestCookies,
    audioRouting,
    share: input => documentShare.share!(input),
    getAppDirectories: input => appDirectories.getAppDirectories!(input),
    resolveManagedFile: input => appDirectories.resolveManagedFile!(input),
    getClipboardTypes: () => clipboardImages.getClipboardTypes!(),
    getClipboardImage: input => clipboardImages.getClipboardImage!(input),
    setClipboardImage: input => clipboardImages.setClipboardImage!(input),
    getClipboardHTML: input => clipboardHTML.getClipboardHTML!(input),
    setClipboardHTML: input => clipboardHTML.setClipboardHTML!(input),
    captureViewport: input => viewportCapture.captureViewport!(input),
    getAppLauncherCapabilities: () => appLauncher.getAppLauncherCapabilities!(),
    canOpenApp: input => appLauncher.canOpenApp!(input),
    launchApp: input => appLauncher.launchApp!(input),
    getManagedFileCacheInfo: managedFileCache.getManagedFileCacheInfo,
    clearManagedFileCache: managedFileCache.clearManagedFileCache,
    getFontCapabilities: fontFace.getFontCapabilities,
    loadFontFace: fontFace.loadFontFace,
    getWifiCapabilities: wifi.getWifiCapabilities,
    getWifiJoinCapabilities:wifiJoin.getWifiJoinCapabilities,
    requestWifiJoin:wifiJoin.requestWifiJoin,
    getImagePixelCapabilities:imagePixels.getImagePixelCapabilities,
    readImagePixels:imagePixels.readImagePixels,
    writeImagePixels:imagePixels.writeImagePixels,
    filterImagePixels:imagePixels.filterImagePixels,
    textMeasurement,
    vibrationPattern,
    getMemoryWarningCapabilities:memoryWarning.getMemoryWarningCapabilities,
    subscribeMemoryWarning:memoryWarning.subscribeMemoryWarning,
    performance,
    ar,
    editorAssets,
    systemBackgroundDownload,
    orientationEvents,
    imageCache,
    screenReaderEvents,
    uploadSnapshotAvailable: uploadSnapshots.uploadSnapshotAvailable,
    prepareUploadSnapshot: uploadSnapshots.prepareUploadSnapshot,
    readUploadSnapshot: uploadSnapshots.readUploadSnapshot,
    releaseUploadSnapshot: uploadSnapshots.releaseUploadSnapshot,
    cancelUploadSnapshotPrepare: uploadSnapshots.cancelUploadSnapshotPrepare,
    async getImageCompositionCapabilities() {
      active(); await ready; active();
      if (!caller || !operations.has('getImageCompositionCapabilities')) throw new MizarError('UNSUPPORTED', 'No actual composition feature declaration');
      const result = await caller.call('invoke', ['getImageCompositionCapabilities', '{}']); active();
      const caps = validateImageCompositionCapabilities(result);
      // Keep v1 host receipts unchanged: older page bundles reject unknown fields.
      return caps.image && operations.has('composeImage') && operations.has('composeQrMatrixV1')
        ? Object.freeze({ ...caps, qrMatrix: true }) : caps;
    },
    getConnectedWifi: wifi.getConnectedWifi,
    getWifiList: wifi.getWifiList,
    scanWifi: wifi.scanWifi,
    async setWindowGrey(input) {
      active(); await ready; active();
      if (!caller || !operations.has('setWindowGrey') || !operations.has('getWindowGreyState')) throw new MizarError('UNSUPPORTED', 'Host-content grayscale is not declared by this host');
      if (input.enabled) greyOwners.add(input.ownerId);
      try {
        const result = await caller.call('invoke', ['setWindowGrey', JSON.stringify(input)], options.bridgeTimeout ?? 5000, () => releaseGreyOwner(input.ownerId));
        if (disposed) releaseGreyOwner(input.ownerId);
        active(); if (!input.enabled) greyOwners.delete(input.ownerId); return result;
      } catch (error) { if (input.enabled) releaseGreyOwner(input.ownerId); throw error; }
    },
    async getWindowGreyState() {
      active(); await ready; active(); if (!caller || !operations.has('getWindowGreyState')) throw new MizarError('UNSUPPORTED', 'Host-content grayscale is not declared by this host');
      const result = await caller.call('invoke', ['getWindowGreyState', '{}']); active(); return result;
    },
    ...system,
    chooseLocation: input => maps.chooseLocation(input),
    openLocation: input => maps.openLocation(input),
    navigateToLocation: input => maps.navigateToLocation(input),
    getMapCapabilities: () => maps.getMapCapabilities(),
    mapContext,
    webViewContext,
    getWifiLocalCapabilities: wifiLocal.getWifiLocalCapabilities,
    requestWifiLocalConnection: wifiLocal.requestWifiLocalConnection,
    getWifiLocalState: wifiLocal.getWifiLocalState,
    closeWifiLocalConnection: wifiLocal.closeWifiLocalConnection,
    cancelWifiLocalConnection: wifiLocal.cancelWifiLocalConnection,
    createWifiLocalSocket: wifiLocal.createWifiLocalSocket,
    disposeWifiLocalSocket: wifiLocal.disposeWifiLocalSocket,
    async getNativeModuleCatalog() {
      active(); await ready; active();
      if (invalidNativeCatalog) throw new MizarError('SYSTEM_ERROR', 'Malformed actual native registry metadata');
      if (!nativeCatalog) throw new MizarError('UNSUPPORTED', 'Actual native registry metadata is unavailable');
      return validateNativeModuleCatalog(nativeCatalog);
    },
    getBundleUpdateState: (deferPoll, navigationPending) => bundleCall('getBundleUpdateState', {}, deferPoll, navigationPending),
    checkBundleUpdate: () => bundleCall('checkBundleUpdate'),
    applyPendingBundle: input => bundleCall('applyPendingBundle', input),
    reportBundleBooted: () => bundleCall('reportBundleBooted'),
    detectFaces: input => faceDetector.detectFaces(input),
    async inspectStorage(options) {
      active(); await ready; active();
      if (!operations.has('inspectStorage') || !caller) throw new MizarError('UNSUPPORTED', 'Storage inspection is not declared by this host');
      const result = await caller.call<StorageInspectionResult>('invoke', ['inspectStorage', JSON.stringify(options)]); active(); return result;
    },
    async flushStorage(options) {
      active(); await ready; active();
      if (!operations.has('flushStorage') || !caller) throw new MizarError('UNSUPPORTED', 'Storage sync is not declared by this host');
      const result = await caller.call('invoke', ['flushStorage', JSON.stringify(options)]); active();
      if (result !== null && result !== undefined) throw new MizarError('STORAGE_ERROR', 'Invalid storage sync acknowledgement');
    },
    async clearStorage(input) {
      active(); await ready; active(); if (!caller || !operations.has('clearStorage')) throw new MizarError('UNSUPPORTED', 'Namespaced storage removal is not declared by this host');
      const result = await caller.call('invoke', ['clearStorage', JSON.stringify(input)]); active(); return result as Awaited<ReturnType<NonNullable<MizarAdapter['clearStorage']>>>;
    },
    async trimStorage(input) {
      active(); await ready; active(); if (!caller || !operations.has('trimStorage')) throw new MizarError('UNSUPPORTED', 'MMKV trim is not declared by this host');
      const result = await caller.call('invoke', ['trimStorage', JSON.stringify(input)]); active(); return result as Awaited<ReturnType<NonNullable<MizarAdapter['trimStorage']>>>;
    },
    async getStorageBackendInfo(input) {
      active(); await ready; active(); if (!caller || !operations.has('getStorageBackendInfo')) throw new MizarError('UNSUPPORTED', 'Physical MMKV metrics are not declared by this host');
      const result = await caller.call('invoke', ['getStorageBackendInfo', JSON.stringify(input)]); active(); return result as Awaited<ReturnType<NonNullable<MizarAdapter['getStorageBackendInfo']>>>;
    },
    executeDatabase: options => nativeTasks.executeDatabase(options),
    getDatabaseVersion: options => nativeTasks.getDatabaseVersion(options),
    migrateDatabase: options => nativeTasks.migrateDatabase(options),
    getAppInstallCapabilities: () => installs.getAppInstallCapabilities(),
    verifyAppPackage: input => installs.verifyAppPackage(input),
    installAppPackage: input => installs.installAppPackage(input),
    openAppInstallSettings: () => installs.openAppInstallSettings(),
    runNativeTask: options => nativeTasks.runNativeTask(options),
    getNativeTaskStats: () => nativeTasks.getNativeTaskStats(),
    onNetworkStatusChange: listener => network.subscribe(listener),
    getLocation: options => location.getLocation(options),
    watchLocation: (listener, options) => location.watchLocation(listener, options),
    downloadFile: options => transfers.downloadFile(options),
    uploadFile: options => transfers.uploadFile(options),
    releaseFiles: options => transfers.releaseFiles(options),
    chooseMedia: options => capture.chooseMedia(options),
    chooseFile: options => filePicker.chooseFile(options),
    scanCode: options => capture.scanCode(options),
    getImageInfo: options => images.getImageInfo(options),
    composeImage: options => images.composeImage(options),
    scanImage: options => images.scanImage(options),
    saveImageToPhotosAlbum: options => images.saveImageToPhotosAlbum(options),
    closePreviewImage: mediaCollection.closePreviewImage,
    saveVideoToPhotosAlbum: mediaCollection.saveVideoToPhotosAlbum,
    compressImage: options => images.compressImage(options),
    cropImage: options => images.cropImage(options),
    ...(useNativeRequest || fetcher ? { request: options => { active(); return useNativeRequest ? nativeRequest.request(options) : fetchRequest(fetcher!, options); } } : {}),
    requestStream: input => requestStream.requestStream(input),
    createDownloadTask: (input, publish) => downloadTasks.createDownloadTask(input, publish),
    getDownloadCheckpointCapabilitiesSnapshot: namespace => downloadCheckpoints.getDownloadCheckpointCapabilitiesSnapshot!(namespace),
    prepareDownloadCheckpoints: namespace => downloadCheckpoints.prepareDownloadCheckpoints!(namespace),
    restoreDownloadCheckpoint: wire => downloadCheckpoints.restoreDownloadCheckpoint!(wire),
    releaseDownloadCheckpoint: wire => downloadCheckpoints.releaseDownloadCheckpoint!(wire),
    cancelDownloadCheckpointOperation: wire => downloadCheckpoints.cancelDownloadCheckpointOperation!(wire),
    async getStorage(key) {
      active(); await ready;
      if (!hasStorageBridge) return memory.get(key) ?? null;
      const data = await caller!.call<string | null>('getStorage', [key]);
      if (data !== null && typeof data !== 'string') throw new MizarError('STORAGE_ERROR', 'MizarRuntime storage must return JSON string or null');
      return data;
    },
    async setStorage(key, json) { active(); await ready; if (hasStorageBridge) await caller!.call('setStorage', [key, json]); else memory.set(key, json); },
    async removeStorage(key) { active(); await ready; if (hasStorageBridge) await caller!.call('removeStorage', [key]); else memory.delete(key); },
    ...(typeof bridge?.getWindowInfo === 'function' ? { async getWindowInfo() { active(); await ready; return caller!.call<WindowInfo>('getWindowInfo'); } } : {}),
    supportsAttachedIntersection: () => !disposed && androidAttachedIntersectionV1,
    getCapabilities() {
      const captureCapabilities = { photo: operations.has('capturePhoto') && operations.has('chooseMedia') && operations.has('cancelCapture') && operations.has('releaseFiles'),
        video: operations.has('chooseMedia') && operations.has('captureVideo') && operations.has('cancelCapture') && operations.has('releaseFiles'), embeddedPreview: cameraViews.available() };
      // Keep branch support separate from method-level chooseMedia; old v2 hosts may be album-only.
      // No capability query opens a device or requests permission.
      return { features: { uploadFileUniAppAndroidV1: !disposed && hasNetworkEvents && ['uploadFile', 'releaseFiles', 'uploadFileUniAppAndroidV1'].every(op => operations.has(op)), androidAttachedIntersectionV1: !disposed && androidAttachedIntersectionV1, androidRoutePaintGateV1: !disposed && androidRoutePaintGateV1, permissionRequestListener: permissionListeners.available(), apkVerification: installs.verificationAvailable(), apkInstallation: installs.installationAvailable(), encryptedStorage: ['encryptedStorageOpen','encryptedStorageInvoke','encryptedStorageClose'].every(name => operations.has(name)), windowGrey: operations.has('setWindowGrey') && operations.has('getWindowGreyState'), svga: operations.has('svgaPlayback'), bundleUpdate: bundleOperations.every(name => operations.has(name)) }, storage: persistence, request: useNativeRequest ? nativeRequest.available() : !!fetcher, operations: Object.fromEntries(systemOperations.map(operation => [operation, (['getStorageKeys', 'getStorageInfo'].includes(operation) ? operations.has('inspectStorage') : operations.has(operation)) && (!['executeDatabase', 'getDatabaseVersion', 'migrateDatabase', 'runNativeTask', 'getNativeTaskStats'].includes(operation) || nativeTasks.available(operation)) && (!['onNetworkStatusChange', 'watchLocation', 'downloadFile', 'uploadFile'].includes(operation) || hasNetworkEvents) && (!['downloadFile', 'uploadFile', 'chooseFile', 'scanImage', 'saveImageToPhotosAlbum', 'composeImage'].includes(operation) || operations.has('releaseFiles')) && (operation !== 'chooseFile' || operations.has('cancelCapture')) && (!['scanImage', 'saveImageToPhotosAlbum', 'composeImage'].includes(operation) || operations.has('cancelImageProcess'))])) as Record<SystemOperation, boolean>, native: {
        'MizarRuntime.request': nativeRequest.available(),
        'MizarRuntime.getWindowInfo': typeof bridge?.getWindowInfo === 'function',
        'MizarRuntime.getStorage': typeof bridge?.getStorage === 'function',
        'MizarRuntime.setStorage': typeof bridge?.setStorage === 'function',
        'MizarRuntime.removeStorage': typeof bridge?.removeStorage === 'function',
}, capture: captureCapabilities,
        login: commerce.loginCapabilities(),
        payment: commerce.paymentCapabilities(),
        fileConversion: { saveManagedFile: operations.has('readManagedFile') && operations.has('writeFile'), loadSandboxFile: managedFileWriter.available() },
        fileProcessing: {
          hashManagedFile: !disposed && !!caller && operations.has('hashManagedFile'),
          transformManagedFile: !disposed && !!caller && operations.has('transformManagedFile') && operations.has('releaseFiles'),
        },
        fileAccess: fileAccess.capabilities(),
        documentShare: documentShare.capabilities(),
        audioRouting: { read: audioRouting.available?.() === true, inputs: audioRouting.getCapabilitiesSnapshot().inputQuery, selection: audioRouting.getCapabilitiesSnapshot().inputSelection, events: audioRouting.getCapabilitiesSnapshot().routeEvents || audioRouting.getCapabilitiesSnapshot().interruptionEnd },
        screenPrivacy: { read: screenPrivacy.available?.() === true, screenshot: screenPrivacy.getCapabilitiesSnapshot().screenshotEvents, capture: screenPrivacy.getCapabilitiesSnapshot().captureState, mask: screenPrivacy.getCapabilitiesSnapshot().backgroundMask },
        physicalSensors: { read: physicalSensors.available?.() === true, watch: ['accelerometer', 'gyroscope', 'compass', 'deviceMotion'].some(type => physicalSensors.getCapabilitiesSnapshot()[type as 'accelerometer' | 'gyroscope' | 'compass' | 'deviceMotion']) },
        appDirectories: appDirectories.capabilities(),
        clipboardImages: clipboardImages.capabilities(),
        clipboardHTML: clipboardHTML.capabilities(),
        viewportCapture: { capture: viewportCapture.available() },
        appLauncher: appLauncher.capabilities(),
        mediaCollection: mediaCollection.capabilities(),
        managedFileCache: managedFileCache.capabilities(),
        imageCache: imageCache.capabilities(),
        fontFace: fontFace.capabilities(),
        wifi: wifi.capabilities(),
        wifiJoin:{getWifiJoinCapabilities:operations.has('getWifiJoinCapabilities'),requestWifiJoin:operations.has('requestWifiJoin')&&operations.has('cancelWifiJoin')},
        wifiLocal:{getWifiLocalCapabilities:!disposed&&operations.has('getWifiLocalCapabilities'),requestWifiLocalConnection:wifiLocal.available()},
        backgroundDownload: Object.fromEntries(backgroundDownloadOperations.map(operation => [operation, backgroundDownloads.available()])),
        imagePixels:imagePixels.capabilities(),
        mapContext: { create: mapContext.available() },
        webViewContext: { create: webViewContext.available(), reload: webViewContext.available() && operations.has('reloadWebViewContext') },
        vibration: { read: !disposed && operations.has('getVibrationCapabilities') && operations.has('vibratePattern') },
        editorContext: { create: editorRegistered && webViewContext.available(), assetImages: editorAssets.editorAssetAvailable!() },
        systemBackgroundDownload: Object.fromEntries(systemBackgroundDownloadOperations.map(operation => [operation, systemBackgroundDownload.available()])),
        orientationEvents: { subscribe: orientationEvents.available() },
        screenReaderEvents: { subscribe: screenReaderEvents.available?.() === true },
        performance: { context: performance.available() },
        ar: { query: ar.queryAvailable(), context: ar.contextAvailable() },
        nativeCatalog: { read: !disposed && nativeCatalog !== undefined },
        imageComposition:{read:operations.has('getImageCompositionCapabilities')},
        windowControl: windowControl.capabilities(),
        downloadTask: { pause: downloadTasks.available(), resume: downloadTasks.available() },
        requestStream: { receive: requestStream.available() },
        crypto: crypto.capabilities(),
        appEnter: appEnter.capabilities(),
        appLinks: { incoming: operations.has('incomingAppLinks') && appEnter.capabilities().subscribe },
        systemPreferences: preferences.capabilities(),
        appState: appState.capabilities(),
        keyboard: keyboard.capabilities(),
        socket: { connect: sockets.available(), binary: sockets.available(), headers: sockets.available() && socketHeaders } };
    },
    dispose() {
      if (disposed) return; disposed = true;
      nativeCatalog = undefined;
      invalidNativeCatalog = false;
      network.dispose(); for (const stop of [...networkStops]) stop();
      permissionListeners.dispose();
      stopCommerceLifecycle?.(); stopCommerceLifecycle = undefined;
      appState.dispose();
      keyboard.dispose();
      appEnter.dispose();
      crypto.dispose();
      cryptoTasks.dispose();
      const windowRetirement = windowControl.dispose();
      const maintenanceRetirement = encryptedMaintenance.dispose();
      fileAccess.dispose();
      documentShare.dispose();
      audio.dispose();
      requestExtensions.dispose(); physicalSensors.dispose(); screenPrivacy.dispose(); videoProcessing.dispose();
      audioRouting.dispose();
      runtimeDiagnostics.dispose();
      videoPlayer.dispose(); localNotifications.dispose();
      appDirectories.dispose();
      clipboardImages.dispose();
      clipboardHTML.dispose();
      viewportCapture.dispose();
      appLauncher.dispose();
      mediaCollection.dispose();
      managedFileCache.dispose();
      fontFace.dispose();
      wifi.dispose();
      wifiJoin.dispose();
      imagePixels.dispose();
      textMeasurement.dispose();
      vibrationPattern.dispose();
      void memoryWarning.dispose().catch(()=>{});
      void performance.dispose().catch(()=>{});
      ar.dispose();
      uploadSnapshots.dispose();
      preferences.dispose();
      sockets.dispose();
      location.dispose();
      transfers.dispose();
      capture.dispose();
      cameraViews.dispose();
      filePicker.dispose();
      managedFileWriter.dispose();
      images.dispose();
      nativeRequest.dispose();
      requestStream.dispose();
      downloadCheckpoints.dispose();
      backgroundDownloads.dispose();
      editorAssets.dispose();
      systemBackgroundDownload.dispose();
      orientationEvents.dispose();
      commerce.dispose();
      imageCache.dispose();
      void screenReaderEvents.dispose().catch(() => {});
      downloadTasks.dispose();
      nativeTasks.dispose();
      faceDetector.dispose();
      installs.dispose();
      maps.dispose();
      mapContext.dispose();
      webViewContext.dispose();
      wifiLocal.dispose();
      for (const ownerId of greyOwners) releaseGreyOwner(ownerId); greyOwners.clear();
      for (const handle of [...encryptedHandles]) closeEncryptedHandle(handle);
      try {
        if (operations.has('setKeepScreenOn')) releaseScreenOwner();
        if (brightnessTouched && operations.has('restoreScreenBrightness')) releaseBrightnessOwner();
      } catch { /* Host destroy also releases this owner's resources. */ }
      // Public methods are already retired. Only the original window leases
      // retain their physical restore callbacks before this native owner closes.
      // Recheck owners at the actual barrier: a replacement may share the bridge.
      const finishNativeOwner = () => {
        try {
          const owners = bridge && bridgeOwners.get(bridge); owners?.delete(systemOwner);
          if (!owners?.size) bridge?.invoke?.('dispose', JSON.stringify({ ownerId: systemOwner }), () => undefined);
        } catch { /* The native host keeps any unacknowledged teardown obligation. */ }
      };
      // No window work must not defer existing synchronous media/preview
      // destruction. Outstanding captured jobs still require their real ACK.
      if (windowControl.retirementComplete() && encryptedMaintenance.retirementComplete()) finishNativeOwner();
      else void windowRetirement.then(() => maintenanceRetirement).then(finishNativeOwner).catch(() => {});
      caller?.dispose(); releaseDetached([...ownedMedia]); ownedMedia.clear(); memory.clear();
    },
  };
}
