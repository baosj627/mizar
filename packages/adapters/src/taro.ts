import type Taro from '@tarojs/taro';
import { MizarError, normalizeMizarError } from '../../core/src/index.ts';
import type { MizarAdapter, NavigationProvider, RequestOptions, RequestResponse, WindowInfo } from '../../core/src/index.ts';
import { createTaroSystem } from './taro-system.ts';
import { createNativeStackNavigation } from './taro-navigation.ts';
import { createTaroEncryptedStorage } from './taro-encrypted-storage.ts';
import { createTaroMap } from './taro-map.ts';
import { createTaroBundleUpdate } from './taro-bundle-update.ts';
import { storageInspectionOptions, storageInspectionKeys, storageInspectionValueBytes, storageInspectionPacket } from '../../core/src/storage-inspection.mjs';
import { sandboxMizarError } from '../../core/src/sandbox.ts';
import { createTaroSockets } from './taro-socket.ts';
import { createTaroAppState } from './taro-app-state.ts';
import { createTaroSystemPreferences } from './taro-system-preferences.ts';
import { createTaroAppEnter } from './taro-app-enter.ts';
import { createTaroCrypto } from './taro-crypto.ts';
import { createTaroBinaryRequest } from './taro-binary-request.ts';
import { createTaroLogin } from './taro-login.ts';
import { taroExitMiniProgramPort } from './taro-exit-mini-program.ts';
import { createTaroPayment } from './taro-payment.ts';
import { createTaroPlatformRuntime, isAlipayRuntime } from './taro-platform.ts';

export interface TaroWindowInfo {
  windowWidth: number; windowHeight: number; pixelRatio?: number;
  screenWidth?: number; screenHeight?: number;
  /** Alipay reports native chrome inside the fullscreen transparent window. */
  statusBarHeight?: number; titleBarHeight?: number; transparentTitle?: boolean;
  safeArea?: { top: number; right: number; bottom: number; left: number; width: number; height: number };
}
export type TaroRequestTask = Taro.RequestTask<unknown>;
/** Pass the default export imported from @tarojs/taro; injection keeps core renderer-free. */
export type TaroRuntime = Partial<Pick<typeof Taro,
  | 'request' | 'login' | 'requestPayment' | 'getEnv' | 'getStorage' | 'getStorageInfo' | 'setStorage' | 'removeStorage' | 'getAccountInfoSync' | 'getRandomValues'
  | 'canIUse' | 'makePhoneCall' | 'getBatteryInfo' | 'openSystemBluetoothSetting'
  | 'vibrateShort' | 'vibrateLong' | 'getScreenBrightness'
  | 'onThemeChange' | 'offThemeChange'
  | 'getLaunchOptionsSync' | 'getEnterOptionsSync'
  | 'uploadFile' | 'downloadFile'
  | 'connectSocket'
  | 'canvasToTempFilePath' | 'env'
  | 'createCameraContext' | 'createVideoContext' | 'nextTick' | 'getImageInfo' | 'getVideoInfo' | 'createSelectorQuery'
  | 'createInnerAudioContext' | 'getRecorderManager'
  | 'initFaceDetect' | 'faceDetect' | 'stopFaceDetect'
  | 'createVKSession' | 'createOffscreenCanvas'
  | 'chooseLocation' | 'openLocation' | 'createMapContext'
  | 'getUpdateManager'
  | 'getWindowInfo' | 'getSystemInfoSync' | 'navigateTo' | 'navigateBack'
  | 'getDeviceInfo' | 'getAppBaseInfo' | 'getNetworkType' | 'getClipboardData' | 'setClipboardData'
  | 'getSetting' | 'openSetting' | 'authorize' | 'getAppAuthorizeSetting' | 'openAppAuthorizeSetting'
  | 'chooseMedia' | 'chooseMessageFile' | 'openDocument' | 'scanCode' | 'saveImageToPhotosAlbum' | 'previewImage' | 'getFileSystemManager' | 'redirectTo' | 'reLaunch' | 'getCurrentPages'
  | 'hideKeyboard' | 'onKeyboardHeightChange' | 'offKeyboardHeightChange'
  | 'onNetworkStatusChange' | 'offNetworkStatusChange'
  | 'getLocation' | 'startLocationUpdate' | 'stopLocationUpdate' | 'onLocationChange' | 'offLocationChange'
  | 'onLocationChangeError' | 'offLocationChangeError' | 'onAppHide' | 'offAppHide' | 'onAppShow' | 'offAppShow'
>> & { tradePay?: (options: { tradeNO?: string; orderStr?: string; success(value: unknown): void; fail(value: unknown): void }) => PromiseLike<unknown> | void };

function requestMethod(value = 'GET'): keyof Taro.request.Method {
  const methods = ['OPTIONS', 'GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'TRACE', 'CONNECT'] as const;
  const method = methods.find(method => method === value.toUpperCase());
  if (!method) throw new MizarError('INVALID_ARGUMENT', `Unsupported HTTP method: ${value}`);
  return method;
}
function storageKeys(packet: unknown): string[] {
  // The official async getStorageInfo Promise type only declares errMsg.
  // Validate its actual packet instead of widening the injection to fabricated types.
  if (!packet || typeof packet !== 'object' || !('keys' in packet)
      || !Array.isArray(packet.keys) || !packet.keys.every(key => typeof key === 'string')) {
    throw new MizarError('STORAGE_ERROR', 'Taro.getStorageInfo returned invalid keys');
  }
  return packet.keys;
}

function taroRequest(taro: TaroRuntime, options: RequestOptions): Promise<RequestResponse<unknown>> {
  if (options.cookies !== undefined && options.cookies !== 'include' && options.cookies !== 'omit') return Promise.reject(new MizarError('INVALID_ARGUMENT', 'Invalid private Cookie mode'));
  if (options.cookies === 'include') return Promise.reject(new MizarError('UNSUPPORTED', 'The mini-program cannot access an application-private Cookie jar'));
  if (options.cookies === 'omit' && Object.keys(options.headers ?? {}).some(key => key.toLowerCase() === 'cookie')) return Promise.reject(new MizarError('INVALID_ARGUMENT', 'An omitted Cookie request cannot supply a Cookie header'));
  return new Promise((resolve, reject) => {
    let settled = false;
    let task: TaroRequestTask | undefined;
    const timeout = options.timeout ?? 15000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => { if (timer !== undefined) clearTimeout(timer); options.signal?.removeEventListener('abort', cancel); };
    const fail = (error: MizarError) => { if (settled) return; settled = true; cleanup(); reject(error); task?.abort?.(); };
    const cancel = () => fail(new MizarError('CANCELLED', 'Request was cancelled'));
    if (options.signal?.aborted) { cancel(); return; }
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (timeout > 0) timer = setTimeout(() => fail(new MizarError('TIMEOUT', `Request exceeded ${timeout}ms`)), timeout);
    const success = (response: { data: unknown; statusCode: number; header?: Record<string, unknown> }) => {
      if (settled) return;
      const headers = Object.fromEntries(Object.entries(response.header ?? {}).map(([key, value]) => [key.toLowerCase(), String(value)]));
      settled = true; cleanup(); resolve({ data: response.data, statusCode: response.statusCode, headers });
    };
    const failure = (error: unknown) => {
      if (error instanceof MizarError) { fail(error); return; }
      const packet = error as { errMsg?: string; errorMessage?: string; message?: string } | undefined;
      const message = packet?.errMsg ?? packet?.errorMessage ?? packet?.message;
      if (typeof message === 'string') {
        const code = /timeout|time out/i.test(message) ? 'TIMEOUT' : /abort|cancel/i.test(message) ? 'CANCELLED' : 'NETWORK_ERROR';
        fail(new MizarError(code, message, { operation: 'request', cause: error }));
      } else fail(normalizeMizarError(error, 'NETWORK_ERROR', 'request'));
    };
    try {
      task = taro.request!<unknown, unknown>({ url: options.url, method: requestMethod(options.method), data: options.data,
        header: options.headers, timeout: timeout || undefined, dataType: options.responseType === 'text' ? 'text' : 'json',
        success, fail: failure });
      // Taro request is Promise-like in addition to callback based. Consume rejection.
      if (typeof task?.then === 'function') Promise.resolve(task).then(success, failure);
    } catch (error) { failure(error); }
  });
}
function normalizeWindow(info: TaroWindowInfo, alipay = false): WindowInfo {
  let safeAreaInsets: WindowInfo['safeAreaInsets'] = null;
  // Taro safeArea is a screen-coordinate rectangle, not inset values. Do not
  // convert when screen and window coordinate spaces differ (navigation bars).
  // Some Android Alipay clients omit safeArea. That remains unknown here:
  // title/status heights alone cannot establish bottom/side safe insets.
  // Their native title-bar layout still requires device measurement; never
  // replace the missing screen rectangle with invented zero insets.
  if (info.safeArea && info.screenWidth === info.windowWidth && info.screenHeight === info.windowHeight) {
    safeAreaInsets = { top: info.safeArea.top, left: info.safeArea.left,
      right: Math.max(0, info.screenWidth - info.safeArea.right), bottom: Math.max(0, info.screenHeight - info.safeArea.bottom) };
    // Alipay retains its native back/menu buttons even with a transparent
    // title. Its safeArea.top covers only the status bar; the measured title
    // strip must also be excluded from business hit targets. Keep the full
    // window for immersive backgrounds and let MzPage/MzNavbar consume this
    // inset once. Never infer chrome dimensions for a different coordinate
    // frame, missing metadata, or other mini-program hosts.
    if (alipay && info.transparentTitle === true
        && Number.isFinite(info.statusBarHeight) && info.statusBarHeight! >= 0
        && Number.isFinite(info.titleBarHeight) && info.titleBarHeight! >= 0) {
      const nativeTop = info.statusBarHeight! + info.titleBarHeight!;
      if (nativeTop < info.windowHeight) safeAreaInsets.top = Math.max(safeAreaInsets.top, nativeTop);
    }
  }
  return { windowWidth: info.windowWidth, windowHeight: info.windowHeight, pixelRatio: info.pixelRatio, safeAreaInsets };
}
export function createTaroAdapter(taro: TaroRuntime): MizarAdapter {
  if (!taro || typeof taro !== 'object') throw new MizarError('INVALID_ARGUMENT', 'Pass the @tarojs/taro runtime to createTaroAdapter');
  taro = createTaroPlatformRuntime(taro);
  const hasStorage = !!(taro.getStorage && taro.getStorageInfo && taro.setStorage && taro.removeStorage);
  const encrypted = createTaroEncryptedStorage(taro);
  const maps = createTaroMap(taro);
  const bundles = createTaroBundleUpdate(taro);
  const sockets = createTaroSockets(taro);
  const appState = createTaroAppState(taro);
  const preferences = createTaroSystemPreferences(taro);
  const appEnter = createTaroAppEnter(taro);
  const crypto = createTaroCrypto(taro);
  const login = createTaroLogin(taro);
  const payments = createTaroPayment(taro);
  const readWindow = taro.getWindowInfo ? () => normalizeWindow(taro.getWindowInfo!(), isAlipayRuntime(taro)) : undefined;
  const { capabilities, ...system } = createTaroSystem(taro, readWindow);
  let storageDisposed = false;
  return {
    target: 'taro',
    exitMiniProgram: taroExitMiniProgramPort(taro),
    login: input => login.login(input),
    requestPayment: input => payments.requestPayment(input),
    binaryRequest: createTaroBinaryRequest(taro),
    getRandomValues: input => crypto.getRandomValues(input),
    getLaunchOptions: () => appEnter.getLaunchOptions(),
    getEnterOptions: () => appEnter.getEnterOptions(),
    subscribeAppEnter: publish => appEnter.subscribeAppEnter(publish),
    getSystemPreferences: () => preferences.getSystemPreferences(),
    subscribeSystemPreferences: publish => preferences.subscribeSystemPreferences(publish),
    getAppState: () => appState.getAppState(),
    subscribeAppState: publish => appState.subscribeAppState(publish),
    createSocket: (wire, publish) => sockets.createSocket(wire, publish),
    disposeSocket: socketId => sockets.disposeSocket(socketId),
    createEncryptedStorage: input => encrypted.open(input),
    ...system,
    chooseLocation: input => maps.chooseLocation(input),
    openLocation: input => maps.openLocation(input),
    navigateToLocation: input => maps.navigateToLocation(input),
    getMapCapabilities: () => maps.getMapCapabilities(),
    getBundleUpdateState: () => bundles.getBundleUpdateState(),
    checkBundleUpdate: () => bundles.checkBundleUpdate(),
    applyPendingBundle: input => bundles.applyPendingBundle(input),
    reportBundleBooted: () => bundles.reportBundleBooted(),
    ...(taro.request ? { request: options => taroRequest(taro, options) } : {}),
    requestStream: async () => { throw new MizarError('UNSUPPORTED', 'Owned response-stream protocol is not implemented by this mini-program adapter'); },
    ...(hasStorage ? {
      async clearStorage(input) {
        try {
          if (storageDisposed) throw new MizarError('CANCELLED', 'Storage owner disposed');
          const { namespace } = storageInspectionOptions(input, false);
          const keys = storageInspectionKeys(storageKeys(await taro.getStorageInfo!()), namespace);
          for (const key of keys) { if (storageDisposed) throw new MizarError('CANCELLED', 'Storage owner disposed'); await taro.removeStorage!({ key }); }
          if (storageDisposed) throw new MizarError('CANCELLED', 'Storage owner disposed');
          const remaining = storageKeys(await taro.getStorageInfo!());
          if (keys.some(key => remaining.includes(key))) throw new MizarError('STORAGE_ERROR', 'Storage removal was not committed');
          return { removedCount: keys.length, scope: 'namespace' as const };
        } catch (error) { throw sandboxMizarError(error, 'clearStorage'); }
      },
      async inspectStorage(input) {
        try {
          if (storageDisposed) throw new MizarError('CANCELLED', 'Storage owner disposed');
          const { namespace, includeValues } = storageInspectionOptions(input);
          const keys = storageInspectionKeys(storageKeys(await taro.getStorageInfo!()), namespace);
          const entries = [];
          for (const key of keys) {
            if (storageDisposed) throw new MizarError('CANCELLED', 'Storage owner disposed');
            const valueBytes = includeValues ? storageInspectionValueBytes((await taro.getStorage!({ key })).data) : null;
            entries.push({ key, valueBytes });
          }
          if (storageDisposed) throw new MizarError('CANCELLED', 'Storage owner disposed');
          return storageInspectionPacket(entries, 'taro-storage');
        } catch (error) { throw sandboxMizarError(error, 'inspectStorage'); }
      },
      async getStorage(key: string) {
        // Checking keys distinguishes an absent value from a permission/I/O failure.
        const keys = storageKeys(await taro.getStorageInfo!());
        if (!keys.includes(key)) return null;
        const result = await taro.getStorage!<unknown>({ key });
        if (typeof result.data !== 'string') throw new MizarError('STORAGE_ERROR', 'Mizar storage entry is not a JSON string');
        return result.data;
      },
      async setStorage(key: string, json: string) { await taro.setStorage!({ key, data: json }); },
      async removeStorage(key: string) { const keys = storageKeys(await taro.getStorageInfo!()); if (keys.includes(key)) await taro.removeStorage!({ key }); },
    } : {}),
    getCryptoTaskCapabilitiesSnapshot: crypto.getCryptoTaskCapabilitiesSnapshot,
    ...(readWindow ? { getWindowInfo: readWindow } : {}),
getCapabilities() { const camera = capabilities.chooseMedia === true && typeof taro.chooseMedia === 'function' && taro.canIUse?.('chooseMedia') === true; return { payment: payments.capabilities(), login: { weixin: login.available('weixin'), alipay: login.available('alipay') }, documentShare: system.documentShareCapabilities(), fileConversion: { saveManagedFile: system.managedReadAvailable() && capabilities.writeFile === true, loadSandboxFile: system.managedWriteAvailable() && capabilities.readFile === true && capabilities.releaseFiles === true }, crypto: crypto.capabilities(), appEnter: appEnter.capabilities(), systemPreferences: preferences.capabilities(), appState: appState.capabilities(), keyboard: system.keyboardCapabilities(), imageComposition: { read: system.compositionCapabilitiesAvailable() }, socket: sockets.capabilities(), features: { bundleUpdate: bundles.supported(), encryptedStorage: encrypted.supported, svga: typeof taro.createSelectorQuery === 'function' && taro.canIUse?.('canvas.type.2d') === true }, storage: hasStorage ? 'persistent' : 'unavailable', native: {}, capture: { photo: camera, video: camera, embeddedPreview: system.cameraAvailable?.() === true }, operations: { ...capabilities, getStorageKeys: hasStorage, getStorageInfo: hasStorage, clearStorage: hasStorage, trimStorage: false, getStorageBackendInfo: false, flushStorage: false } }; },
    dispose() { payments.dispose(); login.dispose(); crypto.dispose(); appEnter.dispose(); preferences.dispose(); appState.dispose(); sockets.dispose(); storageDisposed = true; bundles.dispose(); maps.dispose(); encrypted.dispose(); system.dispose?.(); },
  };
}
export function createTaroNavigationProvider(taro: TaroRuntime, routes?: Readonly<Record<string, string>>, stackPolicies?: Readonly<Record<string, import('../../core/src/route-stack-policy.ts').RouteStackPolicy>>): import('./taro-navigation.ts').NativeStackNavigation { return createNativeStackNavigation(taro, routes, stackPolicies); }
