import { MizarError } from './errors.ts';
import type { CaptureCapabilities, MizarCapabilities, NavigationProvider, OverlayProvider } from './types.ts';
import type { HapticCapabilities } from './device-feedback.ts';

/** Bootstrap-private declarations. Availability is not permission or execution success. */
export interface CapabilityQuerySource {
  getCapabilities(): MizarCapabilities;
  getCaptureCapabilities?(): CaptureCapabilities;
  /** The current owner's most recent validated read, null until actually queried. */
  getHapticCapabilitiesSnapshot?(): HapticCapabilities | null;
  navigation?: NavigationProvider;
  overlay?: OverlayProvider;
  /** Explicit, current implementation declarations, not arbitrary object traversal. */
  apiSupport?: Readonly<Record<string, boolean>>;
  /** Exact branches only; a parent's availability never implies a child branch. */
  parameterSupport?: Readonly<Record<string, boolean>>;
}

const own = (value: unknown, key: string): unknown => {
  if (!value || typeof value !== 'object') return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') ? descriptor.value : undefined;
};
const yes = (value: unknown, key: string) => own(value, key) === true;
const functionAt = (value: unknown, key: string) => typeof own(value, key) === 'function';
const hasStyle = (value: unknown, style: string) => Array.isArray(value) && value.length <= 3
  && Array.from({ length: value.length }, (_, index) => own(value, String(index))).includes(style);
const namePattern = /^[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9-]*){0,5}$/;
const forbidden = new Set(['prototype', 'constructor', '__proto__']);
const pureNames = new Set([
  'canIUse', 'getCapabilities', 'getCaptureCapabilities', 'getMapCapabilities', 'getAppUpdateCapabilities',
  'getAppInstallCapabilities', 'getLunarDate', 'getRegionData', 'arrayBufferToBase64', 'base64ToArrayBuffer',
  'getCryptoCapabilities',
  'getRuntimeDiagnosticsCapabilities', 'getRuntimeInfo', 'getAudioCapabilities',
  'getPageTransitionCapabilities',
  'encodeUTF8', 'decodeUTF8', 'parseXML', 'serializeXML', 'on', 'once', 'off', 'emit', 'createTaskQueue', 'createLogger',
  'createRequestClient', 'registerPlugin', 'callPlugin', 'addInterceptor', 'removeInterceptor',
  'setBundleResumeState', 'getBundleResumeState', 'deferBundleUpdateWhile', 'setUiHapticsEnabled',
  'getNetworkPolicy',
]);

/**
 * A bounded, exact-name query over the runtime's real capability declarations.
 * It never invokes an operation, permission request, hardware probe or plugin.
 * Unknown parameter branches are false even when their containing API exists.
 */
export function createCapabilityQuery(source: CapabilityQuerySource, assertActive: () => void = () => {}) {
  const read = (): MizarCapabilities => source.getCapabilities();
  function canIUse(query: string): boolean {
    assertActive();
    if (typeof query !== 'string' || query.length > 192 || !namePattern.test(query)
      || query.split('.').some(part => forbidden.has(part))) return false;
    const parts = query.split('.');
    // Never inspect an accessor, inherited property or dynamically discovered SDK.
    const explicit = parts.length === 1 ? own(source.apiSupport, query) : own(source.parameterSupport, query);
    if (explicit !== undefined) return explicit === true;
    if (parts.length <= 2 && parts[0] === 'decimal') return parts.length === 1 ||
      ['normalize', 'add', 'subtract', 'multiply', 'divide', 'compare', 'round', 'toFixed', 'toUnits', 'fromUnits', 'percent', 'allocate', 'sum', 'sumAsync'].includes(parts[1]);
    if (parts.length <= 2 && parts[0] === 'geo') return parts.length === 1 ||
      ['distance', 'convert', 'inCircle', 'inPolygon', 'area', 'nearby', 'cluster', 'simplify', 'simplifyAsync', 'bounds', 'bearing'].includes(parts[1]);
    const caps = read();
    if (query === 'exitMiniProgram') return own(caps, 'exitMiniProgram') === true;
    if (query === 'login') return yes(own(caps, 'login'), 'weixin') || yes(own(caps, 'login'), 'alipay');
    if (query === 'login.provider.weixin') return yes(own(caps, 'login'), 'weixin');
    if (query === 'login.provider.alipay') return yes(own(caps, 'login'), 'alipay');
    if (query === 'requestPayment') return ['weixin', 'alipay'].some(provider => ['app', 'mini-program', 'h5', 'jsapi'].some(scene => yes(own(own(caps, 'payment'), provider), scene)));
    if (parts.length === 3 && parts[0] === 'requestPayment' && ['weixin', 'alipay'].includes(parts[1]) && ['app', 'mini-program', 'h5', 'jsapi'].includes(parts[2])) return yes(own(own(caps, 'payment'), parts[1]), parts[2]);
    if (query === 'getAuthorizeResult') return yes(caps, 'authorizationCallback');
    if (query === 'authorize') return yes(own(caps, 'authorization'), 'weixin') || yes(own(caps, 'authorization'), 'alipay');
    if (parts.length === 3 && parts[0] === 'getAuthorizeResult' && parts[1] === 'provider' && ['weixin', 'alipay'].includes(parts[2])) return yes(caps, 'authorizationCallback');
    if (parts.length === 3 && parts[0] === 'authorize' && parts[1] === 'provider' && ['weixin', 'alipay'].includes(parts[2])) return yes(own(caps, 'authorization'), parts[2]);
    if (parts.length === 3 && parts[0] === 'digest' && parts[1] === 'algorithm') { const names: Record<string,string> = { 'SHA-256':'sha256', 'SHA-384':'sha384', 'SHA-512':'sha512' }; return Object.prototype.hasOwnProperty.call(names,parts[2]) && yes(own(caps,'crypto'),names[parts[2]]); }
    if (parts.length === 3 && parts[0] === 'hmac' && parts[1] === 'algorithm') return parts[2] === 'HMAC-SHA256' && yes(own(caps,'crypto'),'hmacSha256');
    const operations = own(caps, 'operations');
    if (parts.length === 1) {
      if (pureNames.has(query)) return true;
      if (query === 'uiHaptic') {
        const snapshot = source.getHapticCapabilitiesSnapshot?.();
        return yes(operations, 'selectionFeedback') && yes(snapshot, 'selectionFeedback')
          || own(snapshot, 'platform') !== 'android' && yes(operations, 'vibrateShort') && hasStyle(own(snapshot, 'shortTypes'), 'light');
      }
      if (own(operations, query) !== undefined) return yes(operations, query);
      if (query === 'request') return yes(caps, 'request');
      if (query === 'requestBinary' || query === 'getBinaryRequestCapabilities') return yes(own(caps, 'binaryRequest'), 'request');
      if (['getCookieCapabilities', 'configureCookies', 'getCookies', 'setCookie', 'removeCookies'].includes(query)) return yes(own(caps, 'requestCookies'), 'manage');
      if (['getAppLinkCapabilities', 'getLaunchLink', 'onAppLink'].includes(query)) return yes(own(caps, 'appLinks'), 'incoming');
      if (query === 'getSensorCapabilities') return yes(own(caps, 'physicalSensors'), 'read');
      if (query === 'watchSensor') return yes(own(caps, 'physicalSensors'), 'watch');
      if (query === 'getScreenPrivacyCapabilities') return yes(own(caps, 'screenPrivacy'), 'read');
      if (query === 'getScreenCaptureState') return yes(own(caps, 'screenPrivacy'), 'capture');
      if (query === 'onUserScreenshot') return yes(own(caps, 'screenPrivacy'), 'screenshot');
      if (query === 'onScreenCaptureStateChange') return yes(own(caps, 'screenPrivacy'), 'capture');
      if (query === 'getAudioRoutingCapabilities') return yes(own(caps, 'audioRouting'), 'read');
      if (query === 'getAudioInputDevices') return yes(own(caps, 'audioRouting'), 'inputs');
      if (query === 'setAudioInput') return yes(own(caps, 'audioRouting'), 'selection');
      if (query === 'onAudioRoutingChange') return yes(own(caps, 'audioRouting'), 'events');
      if (query === 'setBackgroundPrivacyMask') return yes(own(caps, 'screenPrivacy'), 'mask');
      if (['getVideoInfo', 'getVideoThumbnail', 'compressVideo'].includes(query)) return yes(own(caps, 'videoProcessing'), query);
      if (query === 'openDocument' || query === 'share') return yes(own(caps, 'documentShare'), query);
      if (query === 'createAudioContext') return yes(own(caps, 'audio'), 'playback');
      if (query === 'createRecorderContext') return yes(own(caps, 'audio'), 'recording');
      if (query === 'createVideoContext') return yes(own(caps, 'videoPlayer'), 'create');
      if (query === 'getVideoCapabilities') return yes(own(caps, 'videoPlayer'), 'create');
      if (query === 'showLocalNotification') return yes(own(caps, 'localNotifications'), 'show');
      if (query === 'cancelLocalNotification') return yes(own(caps, 'localNotifications'), 'cancel');
      if (query === 'onLocalNotificationClick') return yes(own(caps, 'localNotifications'), 'click');
      if (query === 'createLocalNotificationChannel') return yes(own(caps, 'localNotifications'), 'channels');
      if (query === 'getLocalNotificationCapabilities') return yes(own(caps, 'localNotifications'), 'show');
      if (query === 'onError') return yes(own(caps, 'runtimeDiagnostics'), 'error');
      if (query === 'onUnhandledRejection') return yes(own(caps, 'runtimeDiagnostics'), 'unhandledRejection');
      if (query === 'onPageNotFound') return yes(own(caps, 'runtimeDiagnostics'), 'pageNotFound');
      if (['getStorage', 'setStorage', 'removeStorage'].includes(query)) return own(caps, 'storage') === 'persistent' || own(caps, 'storage') === 'ephemeral';
      if (query === 'getWindowInfo') return yes(caps, 'window');
      if (query === 'getAppBaseInfo') return yes(operations, 'getDeviceInfo');
      if (query === 'getAppAuthorizeSetting') return yes(operations, 'checkPermission');
      if (query === 'guidePermissionDenied') return functionAt(source.overlay, 'showModal');
      if (query === 'getAppState') return yes(own(caps, 'appState'), 'read');
      if (query === 'onAppStateChange') return yes(own(caps, 'appState'), 'subscribe');
      if (query === 'getLaunchOptions') return yes(own(caps, 'appEnter'), 'launch');
      if (query === 'getEnterOptions') return yes(own(caps, 'appEnter'), 'enter');
      if (query === 'onAppEnter') return yes(own(caps, 'appEnter'), 'enter') && yes(own(caps, 'appEnter'), 'subscribe');
      if (query === 'getRandomValues') return yes(own(caps, 'crypto'), 'random');
      if (query === 'digest') return ['sha256','sha384','sha512'].some(name => yes(own(caps, 'crypto'), name));
      if (query === 'hmac') return yes(own(caps, 'crypto'), 'hmacSha256');
      if (query === 'requestStream') return yes(own(caps, 'requestStream'), 'receive');
      if (query === 'createDownloadTask') return yes(own(caps, 'downloadTask'), 'pause') && yes(own(caps, 'downloadTask'), 'resume');
      if (query === 'getResumableUploadCapabilities') return true;
      if (query === 'createResumableUpload') return yes(own(caps, 'resumableUpload'), 'create');
      if (query === 'getDownloadCheckpointCapabilities') return yes(own(caps, 'downloadCheckpoint'), 'read');
      if (query === 'restoreDownloadTask') return yes(own(caps, 'downloadCheckpoint'), 'restore');
      if (query === 'releaseDownloadCheckpoint') return yes(own(caps, 'downloadCheckpoint'), 'release');
      if (['getBackgroundDownloadCapabilities','startBackgroundDownload','queryBackgroundDownload','cancelBackgroundDownload','claimBackgroundDownload','releaseBackgroundDownload'].includes(query)) return yes(own(caps, 'backgroundDownload'), query);
      if (['getEncryptedStorageMaintenanceCapabilities','getEncryptedStorageMaintenanceInfo','createEncryptedStorageBackup','restoreEncryptedStorageBackup','releaseEncryptedStorageBackup','rotateEncryptedStorageKey'].includes(query)) return yes(own(caps, 'encryptedStorageMaintenance'), query);
      if (query === 'saveManagedFile') return yes(own(caps, 'fileConversion'), 'saveManagedFile');
      if (query === 'hashManagedFile') return yes(own(caps, 'fileProcessing'), 'hashManagedFile');
      if (query === 'transformManagedFile') return yes(own(caps, 'fileProcessing'), 'transformManagedFile');
      if (query === 'loadSandboxFile') return yes(own(caps, 'fileConversion'), 'loadSandboxFile');
      if (query === 'getAppDirectories' || query === 'resolveFilePath') return yes(own(caps, 'appDirectories'), query);
      if (['getClipboardTypes', 'getClipboardImage', 'setClipboardImage'].includes(query)) return yes(own(caps, 'clipboardImages'), query);
      if (['getClipboardHTML', 'setClipboardHTML'].includes(query)) return yes(own(caps, 'clipboardHTML'), query);
      if (query === 'onKeyboardHeightChange') return yes(own(caps, 'keyboard'), 'subscribe');
      if (query === 'captureViewport') return yes(own(caps, 'viewportCapture'), 'capture');
      if (['getAppLauncherCapabilities', 'canOpenApp', 'launchApp'].includes(query)) return yes(own(caps, 'appLauncher'), query);
      if (['closePreviewImage', 'saveVideoToPhotosAlbum'].includes(query)) return yes(own(caps, 'mediaCollection'), query);
      if (['getManagedFileCacheInfo', 'clearManagedFileCache'].includes(query)) return yes(own(caps, 'managedFileCache'), query);
      if (['getFontCapabilities', 'loadFontFace'].includes(query)) return yes(own(caps, 'fontFace'), query);
      if (query === 'createCanvasContext') return yes(own(caps, 'canvasContext'), 'offscreen');
      if (query === 'measureText') return yes(own(caps, 'textMeasurement'), 'read');
      if (query === 'getVibrationCapabilities') return yes(own(caps, 'vibration'), 'read');
      if (query === 'vibratePattern') return yes(own(caps, 'vibration'), 'read') && yes(own(caps, 'vibration'), 'pattern');
      if (query === 'createMapContext') return yes(own(caps, 'mapContext'), 'create');
      if (query === 'createWebViewContext') return yes(own(caps, 'webViewContext'), 'create');
      if (query === 'createEditorContext') return yes(own(caps, 'editorContext'), 'create');
      if (query === 'releaseEditorImages') return yes(own(caps, 'editorContext'), 'assetImages');
      if (['getSystemBackgroundDownloadCapabilities','startSystemBackgroundDownload','querySystemBackgroundDownload','cancelSystemBackgroundDownload','claimSystemBackgroundDownload','releaseSystemBackgroundDownload'].includes(query)) return yes(own(caps, 'systemBackgroundDownload'), query);
      if (query === 'onScreenOrientationChange') return yes(own(caps, 'orientationEvents'), 'subscribe');
      if (query === 'onScreenReaderChange') return yes(own(caps, 'screenReaderEvents'), 'subscribe');
      if (['getImageCacheCapabilities', 'getImageCacheInfo', 'clearImageCache'].includes(query)) return yes(own(caps, 'imageCache'), query);
      if (query === 'getWifiLocalCapabilities' || query === 'requestWifiLocalConnection') return yes(own(caps, 'wifiLocal'), query);
      if (query === 'createImageEditorContext') return yes(own(caps, 'imageEditorContext'), 'create');
      if (query === 'createPerformanceContext') return yes(own(caps, 'performance'), 'context');
      if (query === 'getARCapabilities') return yes(own(caps, 'ar'), 'query');
      if (query === 'createARContext') return yes(own(caps, 'ar'), 'context');
      if(query==='getImageCompositionCapabilities')return yes(own(caps,'imageComposition'),'read');
      if(query==='getMemoryWarningCapabilities')return yes(own(caps,'memoryWarning'),'read');
      if(query==='onMemoryWarning')return yes(own(caps,'memoryWarning'),'subscribe');
      if (query === 'getNativeModuleCatalog') return yes(own(caps, 'nativeCatalog'), 'read');
      if (query === 'getPluginInfo') return true;
      if (['getWifiCapabilities', 'getConnectedWifi', 'verifyWifiConnection', 'getWifiList', 'scanWifi'].includes(query)) return yes(own(caps, 'wifi'), query);
      if(['getWifiJoinCapabilities','requestWifiJoin'].includes(query))return yes(own(caps,'wifiJoin'),query);
      if(['getImagePixelCapabilities','readImagePixels','writeImagePixels'].includes(query))return yes(own(caps,'imagePixels'),query);
      if (['chooseFileAccess', 'listFileAccess', 'importFileAccess', 'releaseFileAccess', 'exportManagedFile'].includes(query)) return yes(own(caps, 'fileAccess'), query);
      if (query === 'getFileConversionCapabilities') return true;
      if (['preloadPage', 'getPageCacheInfo', 'clearPageCache'].includes(query)) return functionAt(source.navigation, query);
      if (query === 'playPageTransition') return yes(own(caps, 'pageTransition'), 'play');
      if (['getWindowControlCapabilities', 'getSystemBars', 'getScreenOrientation'].includes(query)) return yes(own(caps, 'windowControl'), 'read');
      if (query === 'createWindowController') return yes(own(caps, 'windowControl'), 'control');
      if (query === 'getCryptoCapabilities') return true;
      if (query === 'observeGesture') return yes(own(caps, 'gesture'), 'observe');
      if (query === 'createMotionContext') return yes(own(caps, 'motion'), 'play');
      if (query === 'createInputContext') return yes(own(caps, 'inputFocus'), 'focus') || yes(own(caps, 'inputFocus'), 'blur');
      if (query === 'getSystemPreferences') return yes(own(caps, 'systemPreferences'), 'read');
      if (query === 'onSystemPreferencesChange') return yes(own(caps, 'systemPreferences'), 'subscribe');
      if (query === 'connectSocket') return yes(own(caps, 'socket'), 'connect');
      const geometry: Record<string, string> = { measureNode: 'measure', observeNode: 'observe', observeMediaQuery: 'mediaQuery' };
      if (Object.prototype.hasOwnProperty.call(geometry, query)) return yes(own(caps, 'geometry'), geometry[query]);
      const navigationBar: Record<string, string> = { setNavigationBarTitle: 'title', setNavigationBarColor: 'color', showNavigationBarLoading: 'loading', hideNavigationBarLoading: 'loading', setBackgroundColor: 'background' };
      if (Object.prototype.hasOwnProperty.call(navigationBar, query)) return yes(own(caps, 'navigationBar'), navigationBar[query]);
      if (query === 'switchTab') return yes(own(caps, 'tabHost'), 'switch');
      if (query === 'getTabBarState') return yes(own(caps, 'tabHost'), 'read');
      if (query === 'createScrollContext') return yes(own(caps, 'scrollContext'), 'read');
      if (['setTabBarBadge', 'removeTabBarBadge', 'showTabBarRedDot', 'hideTabBarRedDot', 'showTabBar', 'hideTabBar', 'setTabBarItem', 'setTabBarStyle'].includes(query)) return yes(own(caps, 'tabHost'), 'control');
      if (['navigateTo', 'navigateBack', 'redirectTo', 'reLaunch', 'getCurrentPages', 'addLeaveGuard', 'addBackHandler', 'openPage', 'getOpenerEventChannel'].includes(query)) return functionAt(source.navigation, query);
      if (['showToast', 'hideToast', 'showLoading', 'hideLoading', 'showModal', 'hideModal', 'showActionSheet', 'showPrompt'].includes(query)) return functionAt(source.overlay, query);
      if (['showLaunchScreen', 'hideLaunchScreen'].includes(query)) return yes(caps, 'launchScreen');
      if (query === 'updateLaunchScreen') return yes(own(caps, 'launchScreenControls'), 'update');
      if (['showDailyLaunchScreen', 'hasShownLaunchScreenToday', 'resetLaunchScreenShownToday'].includes(query)) return yes(own(caps, 'launchScreenControls'), 'daily');
      const features: Record<string, string> = {
        createRequestPermissionListener: 'permissionRequestListener', createEncryptedStorage: 'encryptedStorage',
        createStorageMirror: 'storageMirror', createWindowGreyController: 'windowGrey', createSvgaContext: 'svga',
        getBundleUpdateState: 'bundleUpdate', checkBundleUpdate: 'bundleUpdate', applyPendingBundle: 'bundleUpdate',
        reportBundleBooted: 'bundleUpdate', verifyAppPackage: 'apkVerification', installAppPackage: 'apkInstallation',
        openAppInstallSettings: 'apkInstallation',
      };
      if (Object.prototype.hasOwnProperty.call(features, query)) return yes(own(caps, 'features'), features[query]);
      if (query === 'createCameraContext') return yes(source.getCaptureCapabilities?.(), 'embeddedPreview');
      return false;
    }
    const aliases: Record<string, [string, string]> = {
      'downloadTask.saveCheckpoint': ['downloadCheckpoint', 'save'],
      'createDownloadTask.saveCheckpoint': ['downloadCheckpoint', 'save'],
      'createCanvasContext.offscreen': ['canvasContext', 'offscreen'],
      'createCanvasContext.fillRect': ['canvasContext', 'offscreen'],
      'createCanvasContext.strokeRect': ['canvasContext', 'offscreen'],
      'createCanvasContext.rect': ['canvasContext', 'offscreen'],
      'createCanvasContext.drawImage': ['canvasContext', 'offscreen'],
      'createCanvasContext.beginPath': ['canvasContext', 'offscreen'],
      'createCanvasContext.moveTo': ['canvasContext', 'offscreen'],
      'createCanvasContext.lineTo': ['canvasContext', 'offscreen'],
      'createCanvasContext.closePath': ['canvasContext', 'offscreen'],
      'createCanvasContext.save': ['canvasContext', 'offscreen'],
      'createCanvasContext.restore': ['canvasContext', 'offscreen'],
      'createCanvasContext.clear': ['canvasContext', 'offscreen'],
      'createCanvasContext.stroke': ['canvasContext', 'offscreen'],
      'createCanvasContext.fill': ['canvasContext', 'pathFill'],
      'createCanvasContext.fill.nonzero': ['canvasContext', 'pathFill'],
      'createCanvasContext.fill.evenodd': ['canvasContext', 'evenOddFill'],
      'createCanvasContext.moveTo.multipleContours': ['canvasContext', 'multipleContours'],
      'createCanvasContext.setGlobalAlpha': ['canvasContext', 'globalAlpha'],
      'createCanvasContext.setLineCap': ['canvasContext', 'strokeStyle'],
      'createCanvasContext.setLineJoin': ['canvasContext', 'strokeStyle'],
      'createCanvasContext.setMiterLimit': ['canvasContext', 'strokeStyle'],
      'createCanvasContext.setLineDash': ['canvasContext', 'strokeStyle'],
      'createCanvasContext.setLineDashOffset': ['canvasContext', 'strokeStyle'],
      'createCanvasContext.exportImage': ['canvasContext', 'offscreen'],
      'createCanvasContext.readPixels': ['canvasContext', 'readPixels'],
      'createCanvasContext.writePixels': ['canvasContext', 'writePixels'],
      'createCanvasContext.fillText':['canvasContext','text'],
      'createCanvasContext.measureText': ['canvasContext', 'measureText'],
      'createWebViewContext.reload': ['webViewContext', 'reload'],
      'vibratePattern.intensity': ['vibration', 'intensity'],
      'requestWifiJoin.security.wpa3-personal': ['wifiJoin', 'wpa3Personal'],
      'createCanvasContext.quadraticCurveTo':['canvasContext','curves'],
      'createCanvasContext.bezierCurveTo':['canvasContext','curves'],
      'createCanvasContext.arc':['canvasContext','curves'],
      'createCanvasContext.ellipse':['canvasContext','curves'],
      'createCanvasContext.transform':['canvasContext','transforms'],
      'createCanvasContext.setTransform':['canvasContext','transforms'],
      'createCanvasContext.translate':['canvasContext','transforms'],
      'createCanvasContext.scale':['canvasContext','transforms'],
      'createCanvasContext.rotate':['canvasContext','transforms'],
      'createInputContext.getSelection': ['inputSelection', 'readSelection'],
      'createInputContext.setSelectionRange': ['inputSelection', 'setSelectionRange'],
      'connectSocket.binary': ['socket', 'binary'], 'connectSocket.headers': ['socket', 'headers'],
      'connectSocket.data.arrayBuffer': ['socket', 'binary'], 'connectSocket.data.text': ['socket', 'connect'],
      'getAppState.read': ['appState', 'read'], 'getAppState.subscribe': ['appState', 'subscribe'],
      'getSystemPreferences.read': ['systemPreferences', 'read'], 'getSystemPreferences.subscribe': ['systemPreferences', 'subscribe'],
    };
    if (Object.prototype.hasOwnProperty.call(aliases, query)) {
      const [group, key] = aliases[query];
      return yes(own(caps, group), key) && (group !== 'socket' || yes(own(caps, group), 'connect'))
        && (group !== 'canvasContext' || key === 'offscreen' || yes(own(caps, group), 'offscreen'));
    }
    const captureBranches: Record<string, keyof CaptureCapabilities> = {
      'chooseMedia.sourceType.camera.image': 'photo', 'chooseMedia.sourceType.camera.video': 'video',
      'createCameraContext.embeddedPreview': 'embeddedPreview',
    };
    if (Object.prototype.hasOwnProperty.call(captureBranches, query)) return yes(source.getCaptureCapabilities?.(), captureBranches[query])
      && (!query.startsWith('chooseMedia.') || yes(operations, 'chooseMedia'));
    if (/^notificationFeedback\.type\.(success|warning|error)$/.test(query)) {
      const snapshot = source.getHapticCapabilitiesSnapshot?.();
      return yes(operations, 'notificationFeedback') && yes(snapshot, 'notificationFeedback') && hasStyle(own(snapshot, 'notificationTypes'), parts[2]);
    }
    if (/^vibrateShort\.type\.(light|medium|heavy)$/.test(query)) {
      const snapshot = source.getHapticCapabilitiesSnapshot?.();
      return yes(operations, 'vibrateShort') && yes(snapshot, 'vibrateShort') && hasStyle(own(snapshot, 'shortTypes'), parts[2]);
    }
    return false;
  }
  return { canIUse };
}

/** Useful to bootstrap tests without accepting a borrowed/disposed owner. */
export const capabilityQueryDisposed = () => { throw new MizarError('CANCELLED', 'Capability query owner was disposed', { operation: 'canIUse' }); };
