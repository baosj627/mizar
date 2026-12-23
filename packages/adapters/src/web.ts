import { MizarError } from '../../core/src/index.ts';
import type { MizarAdapter, MizarErrorCode, SystemAPI, WindowInfo } from '../../core/src/index.ts';
import { systemOperations } from '../../core/src/system.ts';
import type { SecureStorageAPI, SecureStoragePort } from '../../core/src/secure-storage.ts';
import { createWebSystemRuntime } from './web-system.mjs';
import { fetchRequest } from './shared.ts';
import type { FetchLike, MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
import { createLynxAdapter } from './lynx.ts';
import { unknownRuntimeInfo } from '../../core/src/runtime-info.ts';
import { createWebStorageInspection } from './web-storage-inspection.mjs';
import { sandboxMizarError } from '../../core/src/sandbox.ts';
import { createWebEncryptedStorage } from './web-encrypted-storage.mjs';
import { detectFacesOptions } from '../../core/src/face.ts';
import { createWebSocketPortFactory } from './web-socket.mjs';
import { createWebAppState } from './web-app-state.mjs';
import { createWebSystemPreferences } from './web-system-preferences.mjs';
import { createWebAppEnter } from './web-app-enter.mjs';
import { createWebCrypto } from './web-crypto.mjs';
import { createLynxDocumentShare } from './lynx-document-share.ts';
import { createFetchBinaryRequest } from './fetch-binary-request.ts';
import { createWebCommerce } from './web-commerce.mjs';
import { createWebCommerceBridge } from './web-commerce-bridge.ts';
import { paymentOptions } from '../../core/src/payment.ts';
import { authorizeOptions, authorizeProvider } from '../../core/src/authorization.ts';

export interface WebStorage {
  readonly length?: number;
  key?(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
export interface WebAdapterOptions {
  fetch?: FetchLike | null;
  storage?: WebStorage | null;
  getWindowInfo?: (() => WindowInfo | Promise<WindowInfo>) | null;
  /** Lynx for Web BG threads obtain DOM-owned storage/window through this bridge. */
  bridge?: MizarRuntimeBridge | null;
  bridgeTimeout?: number;
  events?: RuntimeEventEmitter | null;
}
export function createWebAdapter(options: WebAdapterOptions = {}): MizarAdapter {
  if (options.bridge) {
    const bridged = createLynxAdapter({ ...options, requestMode: 'fetch' });
    const commerce = createWebCommerceBridge(options.bridge);
    return { ...bridged, target: 'web', getRuntimeInfo: async () => unknownRuntimeInfo('web'),
      prepareCommerce: () => commerce.ready,
      requestPayment: commerce.requestPayment, authorize: commerce.authorize, getAuthorizeResult: commerce.getAuthorizeResult,
      getCapabilities: () => ({ ...bridged.getCapabilities!(), ...commerce.capabilities() }),
      dispose() { commerce.dispose(); bridged.dispose?.(); },
    };
  }
  const fetcher = options.fetch === undefined ? globalThis.fetch?.bind(globalThis) : options.fetch;
  const browser = (globalThis as unknown as { window?: Window }).window;
  let storage = options.storage;
  if (storage === undefined && browser) { try { storage = browser.localStorage; } catch { storage = null; } }
  const getWindowInfo = options.getWindowInfo === undefined && browser
    ? () => ({ windowWidth: browser.innerWidth, windowHeight: browser.innerHeight, pixelRatio: browser.devicePixelRatio, safeAreaInsets: null })
    : options.getWindowInfo;
  const runtime = createWebSystemRuntime(browser, getWindowInfo);
  const commerce = createWebCommerce(browser);
  const commerceOperation = async <T>(work: () => Promise<T>): Promise<T> => {
    try { return await work(); } catch (failure) {
      const code = (failure as { code?: MizarErrorCode })?.code;
      throw new MizarError(code && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'PERMISSION_DENIED', 'STORAGE_ERROR', 'RESOURCE_EXHAUSTED', 'NETWORK_ERROR'].includes(code) ? code : 'SYSTEM_ERROR', 'Browser commerce operation did not complete');
    }
  };
  const webHandoffs = createLynxDocumentShare({ invoke(action, json, callback) { void runtime.invoke(action, JSON.parse(json)).then(data => callback({ data }), error => callback({ error: { code: error.code || 'SYSTEM_ERROR', message: 'System handoff did not complete' } })); } }, Promise.resolve(), new Set(runtime.operations), { has: id => runtime.ownsManagedFile(id) });
  const sockets = createWebSocketPortFactory(browser);
  const appState = createWebAppState(browser);
  const preferences = createWebSystemPreferences(browser);
  const appEnter = createWebAppEnter(browser);
  const crypto = createWebCrypto(browser);
  const inspection = createWebStorageInspection(storage);
  const encrypted = createWebEncryptedStorage(browser, storage);
  let faceSequence = 0;
  const transfer = async <T>(operation: string, work: () => Promise<T>): Promise<T> => {
    try { return await work(); } catch (error) { const value = error as { code: MizarErrorCode; message: string }; throw new MizarError(value.code || 'NETWORK_ERROR', value.message || String(error), { operation, cause: error }); }
  };
  const system = Object.fromEntries(systemOperations.filter(operation => !['getStorageKeys', 'getStorageInfo', 'flushStorage', 'clearStorage', 'trimStorage', 'getStorageBackendInfo', 'detectFaces', 'onNetworkStatusChange', 'getLocation', 'watchLocation', 'downloadFile', 'uploadFile'].includes(operation)).map(operation => [operation, async (payload = {}) => {
    try { return await runtime.invoke(operation, payload); }
    catch (error) { const value = error as { code: MizarErrorCode; message: string }; throw new MizarError(value.code || 'SYSTEM_ERROR', value.message || String(error), { operation, cause: error }); }
  }])) as unknown as Omit<SystemAPI, keyof SecureStorageAPI> & SecureStoragePort;
  const adapter: MizarAdapter = {
    target: 'web',
    requestPayment: input => commerceOperation(() => commerce.requestPayment(paymentOptions(input))),
    authorize: input => commerceOperation(() => commerce.authorize(authorizeOptions(input))),
    getAuthorizeResult: input => commerceOperation(() => commerce.getAuthorizeResult(authorizeProvider(input))),
    binaryRequest: createFetchBinaryRequest(fetcher as typeof fetch),
    audio: {
      available: () => ['createAudioContext', 'audioContextCommand', 'closeAudioContext'].every(name => runtime.operations.includes(name)),
      capabilities: () => ({ playback: runtime.operations.includes('createAudioContext'), recording: runtime.operations.includes('recordAudio'), recorderPause: runtime.operations.includes('pauseAudioRecording'), interruption: runtime.operations.includes('audioInterruptionEvents'), routeChange: false, foregroundOnly: true }),
      create: input => runtime.invoke('createAudioContext', input) as Promise<{ created: true }>,
      command: input => runtime.invoke('audioContextCommand', input),
      close: input => runtime.invoke('closeAudioContext', input) as Promise<{ closed: true }>,
      subscribe: listener => runtime.subscribeRuntimeEvent('MizarAudioEvent', listener),
    },
    videoPlayer: {
      available: () => ['createVideoPlayer', 'controlVideoPlayer', 'closeVideoPlayer'].every(name => runtime.operations.includes(name)),
      embeddedAvailable: () => runtime.operations.includes('embeddedVideoPlayer'),
      embeddedFullscreenAvailable: () => runtime.operations.includes('embeddedVideoPlayer') && runtime.operations.includes('videoEmbeddedFullscreen'),
      createVideoPlayer: input => runtime.invoke('createVideoPlayer', input),
      controlVideoPlayer: input => runtime.invoke('controlVideoPlayer', input),
      closeVideoPlayer: input => runtime.invoke('closeVideoPlayer', input),
    },
    localNotifications: {
      capabilities: () => ({ show: runtime.operations.includes('showLocalNotification'), cancel: runtime.operations.includes('cancelLocalNotification'), click: runtime.operations.includes('showLocalNotification') }),
      showLocalNotification: input => runtime.invoke('showLocalNotification', input),
      cancelLocalNotification: input => runtime.invoke('cancelLocalNotification', input),
      subscribeLocalNotificationClick: listener => runtime.subscribeRuntimeEvent('MizarLocalNotificationClick', listener),
    },
    openDocument: input => webHandoffs.openDocument!(input),
    share: input => webHandoffs.share!(input),
    getRandomValues: input => crypto.getRandomValues(input),
    digestSHA256: input => crypto.digestSHA256(input),
    getCryptoTaskCapabilitiesSnapshot: crypto.getCryptoTaskCapabilitiesSnapshot,
    prepareCryptoTasks: crypto.prepareCryptoTasks,
    cryptoDigest: crypto.cryptoDigest, cryptoHmac: crypto.cryptoHmac, cancelCryptoTask: crypto.cancelCryptoTask,
    getLaunchOptions: () => appEnter.getLaunchOptions(),
    getEnterOptions: () => appEnter.getEnterOptions(),
    subscribeAppEnter: publish => appEnter.subscribeAppEnter(publish),
    getSystemPreferences: () => preferences.getSystemPreferences(),
    subscribeSystemPreferences: publish => preferences.subscribeSystemPreferences(publish),
    getAppState: () => appState.getAppState(),
    subscribeAppState: publish => appState.subscribeAppState(publish),
    subscribeKeyboard: publish => runtime.subscribeKeyboard(publish),
    createSocket: (wire, publish) => sockets.createSocket(wire, publish),
    disposeSocket: socketId => sockets.disposeSocket(socketId),
    createCameraView: () => ({ start: payload => transfer('camera.start', () => runtime.invoke('startCameraPreview', payload)), stop: payload => transfer('camera.stop', () => runtime.invoke('stopCameraPreview', payload)), takePhoto: payload => transfer('camera.takePhoto', () => runtime.invoke('takeCameraPhoto', payload)), invoke: (action, payload) => transfer('camera.' + action, () => runtime.invoke(action, payload)) }),
    createEncryptedStorage: input => encrypted.open(input),
    readManagedFile: input => transfer('readManagedFile', () => runtime.invoke('readManagedFile', input)),
    writeManagedFile: input => transfer('writeManagedFile', () => runtime.invoke('writeManagedFile', input)),
    setWindowGrey: input => transfer('setWindowGrey', () => runtime.invoke('setWindowGrey', input)),
    getWindowGreyState: () => transfer('getWindowGreyState', () => runtime.invoke('getWindowGreyState')),
    chooseLocation: input => transfer('chooseLocation', () => runtime.invoke('chooseLocation', input)),
    openLocation: input => transfer('openLocation', () => runtime.invoke('openLocation', input)),
    getMapCapabilities: () => ({ choose: runtime.operations.includes('chooseLocation'), open: runtime.operations.includes('openLocation'), backend: runtime.operations.includes('chooseLocation') ? 'local-map' : 'unavailable' }),
    mapContext: {
      available: () => ['createMapContext', 'mapContextCommand', 'closeMapContext'].every(action => runtime.operations.includes(action)),
      create: input => transfer('createMapContext', () => runtime.invoke('createMapContext', input)) as Promise<import('../../core/src/map-context.ts').MapContextCreated>,
      command: input => transfer('mapContextCommand', () => runtime.invoke('mapContextCommand', input)) as Promise<import('../../core/src/map-context.ts').MapContextCommandReceipt>,
      close: input => transfer('closeMapContext', () => runtime.invoke('closeMapContext', input)) as Promise<{ closed: true }>,
      subscribe: publish => runtime.subscribeMapContext(publish),
    },
    ...system,
    getImageCompositionCapabilities: () => runtime.invoke('getImageCompositionCapabilities', {}),
    async detectFaces(input) {
      const options = detectFacesOptions(input), requestId = `web-face-${Date.now().toString(36)}-${++faceSequence}`;
      const cancel = () => { void runtime.invoke('cancelFaceDetection', { requestId }).catch(() => {}); };
      if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Face detection was cancelled');
      options.signal?.addEventListener('abort', cancel, { once: true });
      try {
        if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Face detection was cancelled');
        return await transfer('detectFaces', () => runtime.invoke('detectFaces', { requestId, fileId: options.fileId, maxFaces: options.maxFaces, timeout: options.timeout }));
      } finally { options.signal?.removeEventListener('abort', cancel); }
    },
    async inspectStorage(options) { try { return inspection.inspect(options); } catch (error) { throw sandboxMizarError(error, 'inspectStorage'); } },
    async clearStorage(input) { try { return inspection.clear(input); } catch (error) { throw sandboxMizarError(error, 'clearStorage'); } },
    onNetworkStatusChange: listener => runtime.onNetworkStatusChange(listener),
    getLocation: options => runtime.getLocation(options),
    watchLocation: (listener, options) => runtime.watchLocation(listener, options),
    downloadFile: options => transfer('downloadFile', () => runtime.downloadFile(options)),
    uploadFile: options => transfer('uploadFile', () => runtime.uploadFile(options)),
    ...(fetcher ? { request: options => fetchRequest(fetcher, options) } : {}),
    requestStream: async () => { throw new MizarError('UNSUPPORTED', 'Native response-stream protocol is not implemented by this browser adapter'); },
    ...(storage ? {
      async getStorage(key: string) { return storage!.getItem(key); },
      async setStorage(key: string, json: string) { storage!.setItem(key, json); },
      async removeStorage(key: string) { storage!.removeItem(key); },
    } : {}),
    ...(getWindowInfo ? { getWindowInfo } : {}),
getCapabilities() { return { documentShare: webHandoffs.capabilities(), fileConversion: { saveManagedFile: runtime.operations.includes('readManagedFile') && runtime.operations.includes('writeFile'), loadSandboxFile: ['writeManagedFile', 'readFile', 'releaseFiles'].every(operation => runtime.operations.includes(operation)) }, crypto: crypto.capabilities(), appEnter: appEnter.capabilities(), systemPreferences: preferences.capabilities(), appState: appState.capabilities(), keyboard: runtime.keyboardCapabilities(), imageComposition: { read: runtime.operations.includes('getImageCompositionCapabilities') }, socket: sockets.capabilities(), features: { encryptedStorage: encrypted.supported, windowGrey: runtime.operations.includes('setWindowGrey'), svga: runtime.operations.includes('svgaPlayback') }, storage: storage ? 'persistent' : 'unavailable', native: {}, capture: { photo: runtime.operations.includes('capturePhoto'), video: runtime.operations.includes('captureVideo'), embeddedPreview: runtime.operations.includes('startCameraPreview') && runtime.operations.includes('takeCameraPhoto') && runtime.operations.includes('stopCameraPreview') && runtime.operations.includes('releaseFiles') }, operations: Object.fromEntries(systemOperations.map(operation => [operation, ['getStorageKeys', 'getStorageInfo', 'clearStorage'].includes(operation) ? inspection.supported : runtime.operations.includes(operation)])) }; },
    dispose() { commerce.dispose(); webHandoffs.dispose(); crypto.dispose(); appEnter.dispose(); preferences.dispose(); appState.dispose(); sockets.dispose(); encrypted.dispose(); inspection.dispose(); runtime.dispose(); },
  };
  const baseCapabilities = adapter.getCapabilities!;
  adapter.getCapabilities = () => ({ ...baseCapabilities(), ...commerce.capabilities() });
  return adapter;
}
