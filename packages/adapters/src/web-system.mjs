import { createWebLocationRuntime } from './web-location.mjs';
import { createWebTransferRuntime } from './web-transfer.mjs';
import { createWebCaptureRuntime, webCaptureSessions } from './web-capture.mjs';
import { createWebCameraRuntime, installWebCameraElement } from './web-camera.mjs';
import { createWebFaceRuntime } from './web-face.mjs';
import { createWebFilePicker } from './web-file-picker.mjs';
import { createWebDocumentShare } from './web-document-share.mjs';
import { createWebAudioRuntime } from './web-audio.mjs';
import { createWebVideoPlayer } from './web-video-player.mjs';
import { createWebLocalNotifications } from './web-local-notifications.mjs';
import { createWebImageRuntime } from './web-image.mjs';
import { openWebImagePreview } from './web-image-preview.mjs';
import { createWebImageSourceCache } from './web-image-source-cache.mjs';
import { createWebSystemActions } from './web-system-actions.mjs';
import { createWebSandboxFiles } from './web-sandbox-files.mjs';
import { createWebStorageInspection } from './web-storage-inspection.mjs';
import { createWebWindowGrey } from './web-window-grey.mjs';
import { createWebEncryptedStorage } from './web-encrypted-storage.mjs';
import { createEncryptedStorageWire } from './encrypted-storage-gcm.mjs';
import { installWebSvgaElement } from './web-svga.mjs';
import { createWebMapRuntime } from './web-map.mjs';
import { permissionNames } from './system-validation.mjs';
import { createWebCrypto } from './web-crypto.mjs';
import { createWebCommerce } from './web-commerce.mjs';
import { sandboxBase64Size, sandboxDecodeBytes, sandboxFields, validManagedReadBudget } from './sandbox-files.mjs';

function createWebKeyboardRuntime(browser, getWindowInfo, options) {
  const viewport = browser?.visualViewport;
  const doc = browser?.document;
  const finite = value => Number.isFinite(value) && value >= 0;
  let baselineHeight = finite(browser?.innerHeight) ? browser.innerHeight : 0;
  let baselineWidth = finite(browser?.innerWidth) ? browser.innerWidth : 0;
  let disposed = false;
  let revision = 0;
  let measurement = 0;
  let queued = false;
  let published;
  let latest;
  let subscribedSource = false;
  const listeners = new Set();
  const removals = [];
  const keyOf = info => `${info.height}:${info.duration}:${info.viewportResized}`;
  const keyboardFailure = (code, message) => Object.assign(new Error(message), { code });
  const deliver = (entry, info) => {
    if (!entry.active || disposed) return;
    const key = keyOf(info); if (entry.key === key) return; entry.key = key;
    try { void Promise.resolve(entry.listener({ ...info })).catch(() => {}); } catch { /* Consumer-owned error. */ }
  };
  const read = async () => {
    const currentMeasurement = ++measurement;
    let target = doc?.activeElement;
    while (target?.shadowRoot?.activeElement) target = target.shadowRoot.activeElement;
    const editing = !target?.disabled && !target?.readOnly && (target?.isContentEditable || target?.tagName === 'TEXTAREA'
      || (target?.tagName === 'INPUT' && !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'].includes(target.type)));
    const rect = options.getViewBounds?.();
    const root = rect ? { top: rect.top, height: rect.height, width: rect.width } : undefined;
    const browserHeight = browser?.innerHeight || 0;
    const browserWidth = browser?.innerWidth || 0;
    const visual = viewport ? { height: viewport.height, offsetTop: viewport.offsetTop || 0, scale: viewport.scale ?? 1 } : undefined;
    const info = await getWindowInfo?.();
    const height = finite(root?.height) && root.height > 0 ? root.height : finite(info?.windowHeight) && info.windowHeight > 0 ? info.windowHeight : browserHeight;
    const top = Number.isFinite(root?.top) ? root.top : 0;
    const width = finite(root?.width) && root.width > 0 ? root.width : info?.windowWidth || browserWidth;
    if (!editing) {
      if (!disposed && currentMeasurement === measurement) { baselineHeight = height; baselineWidth = width; }
      return { height: 0, duration: 0, viewportResized: false };
    }
    // Zoom is not keyboard evidence. VisualViewport is only an overlap signal;
    // it does not distinguish every mobile browser chrome/floating keyboard.
    if (!visual || !finite(visual.height) || Math.abs(visual.scale - 1) > .01) return { height: 0, duration: 0, viewportResized: false };
    const visibleBottom = visual.offsetTop + visual.height;
    const overlap = Math.min(height, Math.max(0, top + height - visibleBottom));
    const rotated = baselineWidth && Math.abs(width - baselineWidth) > 2;
    const shrink = rotated ? 0 : Math.max(0, baselineHeight - height);
    if (!disposed && currentMeasurement === measurement) { if (rotated) baselineHeight = height; baselineWidth = width; }
    // A smaller visual viewport alone does NOT resize the Lynx root. Avoid
    // remaining overlap even if the browser has only partially resized it.
    const viewportResized = overlap <= 1 && shrink > 1;
    return { height: Math.round(viewportResized ? shrink : overlap), duration: 0, viewportResized };
  };
  const schedule = () => {
    revision++;
    if (queued || disposed) return;
    queued = true;
    Promise.resolve().then(async () => {
      queued = false;
      if (disposed) return;
      const current = revision;
      try {
        const info = await read();
        if (disposed || current !== revision || !subscribedSource
          || !finite(info.height) || info.height > 100000 || !finite(info.duration) || info.duration > 600000 || typeof info.viewportResized !== 'boolean') return;
        const key = keyOf(info);
        if (published === key) return;
        published = key;
        latest = { ...info };
        // The main-thread bridge and direct SDK observers consume the same
        // actual measurement. One consumer cannot poison another's packet.
        if (options.onKeyboardChange) { try { void Promise.resolve(options.onKeyboardChange({ ...info })).catch(() => {}); } catch {} }
        for (const entry of [...listeners]) deliver(entry, info);
      } catch { /* Missing/failed host measurement remains unknown, not invented. */ }
    });
  };
  const listen = (target, event, capture = false) => {
    removals.push(() => target.removeEventListener(event, schedule, capture));
    target.addEventListener(event, schedule, capture);
  };
  if (viewport && [viewport, browser, doc].every(target => typeof target?.addEventListener === 'function' && typeof target.removeEventListener === 'function')) {
    try {
      listen(viewport, 'resize'); listen(viewport, 'scroll');
      listen(browser, 'resize');
      listen(doc, 'focusin', true); listen(doc, 'focusout', true);
      subscribedSource = true;
    } catch {
      for (const remove of removals.splice(0)) { try { remove(); } catch {} }
    }
  }
  // Capture the non-editing root size before browsers resize for a keyboard.
  if (viewport) void read().catch(() => {});
  return {
    read,
    capabilities: () => ({ read: !disposed && !!viewport, subscribe: !disposed && subscribedSource }),
    subscribe(listener) {
      if (disposed) throw keyboardFailure('CANCELLED', 'Keyboard observer owner was disposed');
      if (typeof listener !== 'function') throw keyboardFailure('INVALID_ARGUMENT', 'Keyboard observer must be a function');
      if (!subscribedSource) throw keyboardFailure('UNSUPPORTED', 'Real visual viewport keyboard events are unavailable');
      if (listeners.size >= 32) throw keyboardFailure('RESOURCE_EXHAUSTED', 'Too many adapter keyboard observers');
      const entry = { active: true, listener, key: undefined }; listeners.add(entry);
      if (latest) deliver(entry, latest); else schedule();
      return () => { if (!entry.active) return; entry.active = false; listeners.delete(entry); };
    },
    dispose() { if (disposed) return; disposed = true; revision++; subscribedSource = false; latest = undefined; for (const entry of listeners) entry.active = false; listeners.clear(); for (const remove of removals) { try { remove(); } catch {} } removals.length = 0; },
  };
}

/** DOM-owned system operations, shared by direct Web and Lynx for Web's host bridge. */
export function createWebSystemRuntime(browser, getWindowInfo, options = {}) {
  installWebCameraElement(browser);
  installWebSvgaElement(browser);
  const nav = browser?.navigator;
  const doc = browser?.document;
  const managed = new Map();
  const cleanups = new Set();
  const commerce = createWebCommerce(browser);
  cleanups.add(() => commerce.dispose());
  const imageSourceCache = createWebImageSourceCache(browser);
  cleanups.add(() => imageSourceCache.dispose());
  const crypto = createWebCrypto(browser);
  const cryptoTaskCapabilities = crypto.getCryptoTaskCapabilitiesSnapshot();
  cleanups.add(() => crypto.dispose());
  const windowGrey = createWebWindowGrey(browser);
  cleanups.add(() => windowGrey.dispose());
  let sequence = 0;
  const owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let disposed = false;
  const keyboard = createWebKeyboardRuntime(browser, getWindowInfo, options);
  const location = createWebLocationRuntime(browser, options);
  const maps = createWebMapRuntime(browser, location.getLocation, options.onMapContextEvent);
  cleanups.add(() => maps.dispose());
  let pickerActive = false;
  const pickerCancels = new Map();
  let closePreview;
  const previewHeld = new Set();
  const uploadHeld = new Map();
  const deferredRelease = new Set();
  const reservations = new Map();
  const release = id => {
    if (managed.has(id)) deferredRelease.add(id);
    if (previewHeld.has(id) || uploadHeld.has(id)) { deferredRelease.add(id); return; }
    const file = managed.get(id); if (file) { browser.URL.revokeObjectURL(file.path); managed.delete(id); } deferredRelease.delete(id);
  };
  const fail = (code, message) => { const error = new Error(message); error.code = code; throw error; };
  const active = () => { if (disposed) fail('CANCELLED', 'Web system runtime was disposed'); };
  const checkQuota = size => { if (managed.size + reservations.size >= 128 || [...managed.values()].reduce((sum, value) => sum + value.file.size, size) + [...reservations.values()].reduce((sum, value) => sum + value, 0) > 256 * 1024 * 1024) fail('RESOURCE_EXHAUSTED', 'Owned temporary file quota exceeded'); };
  const register = (file, reservation) => {
    active();
    if (reservation) reservations.delete(reservation);
    checkQuota(file.size);
    const id = `web-file-${owner}-${++sequence}`; const path = browser.URL.createObjectURL(file);
    managed.set(id, { path, file }); return { id, path, size: file.size, mimeType: file.type, ...(file.name ? { name: file.name } : {}) };
  };
  const resources = {
    release,
    register,
    reserve(size) { active(); checkQuota(size); const token = {}; reservations.set(token, size); return token; },
    unreserve(token) { reservations.delete(token); },
    acquire(id) {
      active(); const record = managed.get(id);
      if (!record || deferredRelease.has(id)) fail('INVALID_ARGUMENT', 'Operation requires a live fileId owned by this runtime');
      uploadHeld.set(id, (uploadHeld.get(id) ?? 0) + 1); let ended = false;
      return { file: record.file, release() { if (ended) return; ended = true; const count = uploadHeld.get(id) - 1; if (count) uploadHeld.set(id, count); else uploadHeld.delete(id); if (deferredRelease.has(id)) release(id); } };
    },
  };
  const transfers = createWebTransferRuntime(browser, resources, options);
  const images = createWebImageRuntime(browser, resources);
  const mediaListeners = new Map();
  const publishMedia = (name, event) => { options.onRuntimeEvent?.(name, event); for (const listener of [...(mediaListeners.get(name) ?? [])]) { try { listener(event); } catch {} } };
  const audio = createWebAudioRuntime(browser, resources, event => publishMedia('MizarAudioEvent', event));
  const videoPlayer = createWebVideoPlayer(browser, resources, options);
  const notifications = createWebLocalNotifications(browser);
  notifications.subscribeLocalNotificationClick?.(event => publishMedia('MizarLocalNotificationClick', event));
  cleanups.add(() => { mediaListeners.clear(); audio.dispose(); videoPlayer.dispose(); notifications.dispose(); });
  const device = () => ({ brand: null, model: null, platform: nav?.userAgentData?.platform || nav?.platform || null, systemVersion: null });
  const networkListeners = new Set();
  const networkSubscriptions = new Map();
  const networkRemovals = [];
  const readNetwork = () => {
    if (nav.onLine === false) return { networkType: 'none', isConnected: false };
    const type = nav.connection?.type;
    return {
      networkType: ['wifi', 'cellular', 'ethernet', 'none'].includes(type) ? type : 'unknown',
      isConnected: type === 'none' ? false : typeof nav.onLine === 'boolean' ? nav.onLine : null,
      ...(nav.connection?.saveData === true ? { saveData: true } : {}),
      ...(['slow-2g', '2g', '3g'].includes(nav.connection?.effectiveType) ? { slowConnection: true } : {}),
    };
  };
  const publishNetwork = (entry, value) => {
    if (disposed || !networkListeners.has(entry)) return;
    const key = `${value.networkType}:${value.isConnected}:${value.saveData === true}:${value.slowConnection === true}`;
    if (entry.key === key) return;
    entry.key = key;
    try { Promise.resolve(entry.listener({ ...value })).catch(() => {}); } catch { /* Consumer callbacks are isolated. */ }
  };
  const networkChanged = () => { const value = readNetwork(); for (const entry of [...networkListeners]) publishNetwork(entry, value); };
  const stopNetwork = () => { for (const remove of networkRemovals.splice(0)) remove(); };
  const subscribeNetwork = listener => {
    active();
    if (!supported.onNetworkStatusChange) fail('UNSUPPORTED', 'Browser network events are unavailable');
    if (typeof listener !== 'function') fail('INVALID_ARGUMENT', 'Network listener must be a function');
    if (!networkListeners.size) {
      const listen = (target, name) => {
        target.addEventListener(name, networkChanged);
        networkRemovals.push(() => target.removeEventListener(name, networkChanged));
      };
      try {
        listen(browser, 'online'); listen(browser, 'offline');
        if (nav.connection?.addEventListener && nav.connection?.removeEventListener) listen(nav.connection, 'change');
      } catch (error) { stopNetwork(); throw error; }
    }
    const entry = { listener, key: undefined }; networkListeners.add(entry);
    publishNetwork(entry, readNetwork());
    return () => { if (!networkListeners.delete(entry)) return; if (!networkListeners.size) stopNetwork(); };
  };
  // 局域网 HTTP 或部分 WebView 没有异步剪贴板。仅在用户手势内通过同步
  // copy 事件写纯文本，不创建输入框、不改变焦点和选区，也不回读剪贴板。
  const supportsCopyCommand = () => {
    if (typeof doc?.execCommand !== 'function' || typeof doc.addEventListener !== 'function'
      || typeof doc.removeEventListener !== 'function') return false;
    try { return doc.queryCommandSupported?.('copy') !== false; } catch { return false; }
  };
  const canCopyText = typeof nav?.clipboard?.writeText !== 'function' && supportsCopyCommand();
  const setClipboardData = async ({ data }) => {
    if (typeof data !== 'string') fail('INVALID_ARGUMENT', 'Clipboard data must be a string');
    // 浏览器明确拒绝时不改用旧接口。
    if (typeof nav?.clipboard?.writeText === 'function') {
      await nav.clipboard.writeText(data);
      return;
    }
    if (!canCopyText) fail('UNSUPPORTED', 'Clipboard write is unavailable');
    if (nav?.userActivation?.isActive === false) fail('PERMISSION_DENIED', 'Copy requires a user gesture');
    let written = false;
    const copy = event => {
      event.preventDefault();
      if (!event.clipboardData) return;
      event.clipboardData.setData('text/plain', data);
      written = true;
    };
    doc.addEventListener('copy', copy, true);
    try {
      if (!doc.execCommand('copy') || !written) fail('PERMISSION_DENIED', 'Browser did not accept the copy command');
    } finally {
      doc.removeEventListener('copy', copy, true);
    }
  };
  const supported = {
    getWebCommerceCapabilities: true,
    webRequestPayment: true,
    webAuthorize: true,
    webGetAuthorizeResult: true,
    cancelWebCommerce: true,
    getRandomValues: crypto.capabilities().random,
    digestSHA256: crypto.capabilities().sha256,
    getCryptoTaskCapabilities: !!cryptoTaskCapabilities,
    cryptoDigest: !!cryptoTaskCapabilities?.digest.length,
    cryptoHmac: !!cryptoTaskCapabilities?.hmac.length,
    cancelCryptoTask: !!cryptoTaskCapabilities,
    svgaCommand: typeof options.getCameraRoot === 'function' && typeof browser?.customElements?.get?.('mizar-svga') === 'function',
    chooseLocation: maps.supported, openLocation: maps.supported, navigateToLocation: maps.navigationSupported, cancelMapNavigation: maps.navigationSupported, cancelMap: maps.supported,
    createMapContext: maps.supported, mapContextCommand: maps.supported, closeMapContext: maps.supported,
    svgaPlayback: typeof options.getCameraRoot === 'function' && typeof browser?.customElements?.get?.('mizar-svga') === 'function',
    ...windowGrey.supported,
    readManagedFile: typeof browser?.btoa === 'function' && typeof browser?.Blob?.prototype?.arrayBuffer === 'function',
    writeManagedFile: typeof browser?.Blob === 'function' && typeof browser?.URL?.createObjectURL === 'function' && typeof browser?.URL?.revokeObjectURL === 'function',
    getHostAppInfo: !!browser,
    ...transfers.supported,
    ...images.supported,
    getDeviceInfo: !!nav, getSystemInfo: !!nav && !!getWindowInfo, getNetworkType: !!nav,
    onNetworkStatusChange: !!nav && typeof nav.onLine === 'boolean' && !!browser?.addEventListener && !!browser?.removeEventListener,
    offNetworkStatusChange: true,
    getLocation: location.supported, watchLocation: location.supported,
    setClipboardData: typeof nav?.clipboard?.writeText === 'function' || canCopyText, getClipboardData: !!nav?.clipboard?.readText,
    getPermissionCapabilities: true, checkPermission: true, requestPermission: browser?.isSecureContext !== false && (typeof nav?.mediaDevices?.getUserMedia === 'function' || typeof nav?.geolocation?.getCurrentPosition === 'function' || typeof browser?.Notification?.requestPermission === 'function'),
    openAppSettings: false, chooseMedia: !!doc && !!browser?.URL?.createObjectURL,
    scanCode: !!doc && browser?.isSecureContext !== false && !!nav?.mediaDevices?.getUserMedia && typeof browser?.BarcodeDetector === 'function' && typeof browser.BarcodeDetector.getSupportedFormats === 'function',
    cancelCapture: true,
    previewImage: !!doc, releaseMedia: !!browser?.URL?.revokeObjectURL,
    hideKeyboard: !!doc, getKeyboardInfo: !!browser?.visualViewport,
  };
  const panel = title => {
    const layer = doc.createElement('div');
    layer.setAttribute('role', 'dialog'); layer.setAttribute('aria-modal', 'true'); layer.setAttribute('aria-label', title);
    layer.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(20,24,31,.74);display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;font:16px system-ui;color:#252833';
    const card = doc.createElement('div'); card.style.cssText = 'width:min(100%,520px);max-height:90vh;overflow:auto;display:flex;flex-direction:column;gap:16px;background:white;border-radius:20px;padding:24px;box-sizing:border-box';
    const heading = doc.createElement('strong'); heading.textContent = title; heading.style.fontSize = '20px'; card.append(heading); layer.append(card); doc.body.append(layer);
    return { layer, card, heading };
  };
  const button = (label, callback, variant = 'primary') => {
    const node = doc.createElement('button'); node.type = 'button'; node.textContent = label;
    node.style.cssText = 'min-height:44px;border:0;border-radius:12px;padding:10px 16px;color:white;font:inherit;cursor:pointer';
    node.style.background = variant === 'secondary' ? '#676D78' : '#D83A48';
    node.onclick = callback;
    return node;
  };
  const capture = createWebCaptureRuntime(browser, { register, reserve: resources.reserve, unreserve: resources.unreserve, panel, button, busy: () => pickerActive, setBusy: value => { pickerActive = value; },
    async scanAlbum(file, options) {
      // Reuse the owned image decoder, including header/pixel bounds, format
      // filtering, cancellation and leases. Never call chooseMedia recursively
      // while this scanner owns the document's picker/camera session.
      const reservation = resources.reserve(file.size); let owned;
      try {
        owned = resources.register(file, reservation);
        return await images.scanImageForCapture({ fileId: owned.id, ...options });
      } finally {
        resources.unreserve(reservation);
        if (owned) resources.release(owned.id);
      }
    },
  });
  const faces = createWebFaceRuntime(browser, resources, options);
  Object.assign(supported, faces.supported);
  for (const operation of ['lookupImageSourceCache', 'resolveImageSourceCache', 'removeImageSourceCache', 'releaseImageSourceCache']) supported[operation] = imageSourceCache.supported;
  const cameraViews = createWebCameraRuntime(browser, resources, { ...options, faceAvailable: () => faces.supported.detectFaces });
  supported.startCameraPreview = supported.stopCameraPreview = supported.takeCameraPhoto = cameraViews.supported;
  const cameraControlOperations = ['getCameraControls', 'switchCameraPreview', 'setCameraZoom', 'setCameraFlash', 'focusCamera', 'startCameraRecording', 'stopCameraRecording', 'sampleCameraFrame'];
  for (const operation of cameraControlOperations) supported[operation] = cameraViews.supported;
  supported.capturePhoto = capture.cameraSupported && supported.chooseMedia;
  supported.captureVideo = capture.videoSupported && supported.chooseMedia;
  const filePicker = createWebFilePicker(browser, { register, release, panel, button, busy: () => pickerActive });
  supported.chooseFile = filePicker.supported;
  const documentShare = createWebDocumentShare(browser, { acquire: resources.acquire, panel, button });
  Object.assign(supported, documentShare.capabilities(), { cancelDocumentShare: documentShare.capabilities().share });
  for (const name of audio.operations) supported[name] = true;
  if (videoPlayer.available()) for (const name of ['createVideoPlayer', 'controlVideoPlayer', 'closeVideoPlayer']) supported[name] = true;
  supported.embeddedVideoPlayer = videoPlayer.embeddedAvailable?.() ?? false;
  supported.videoEmbeddedFullscreen = videoPlayer.embeddedFullscreenAvailable?.() ?? false;
  supported.remoteVideoPlayer = videoPlayer.available();
  Object.assign(supported, { showLocalNotification: notifications.capabilities().show, cancelLocalNotification: notifications.capabilities().cancel });
  cleanups.add(() => documentShare.dispose());
  const permissionName = name => ({ camera: 'camera', microphone: 'microphone', location: 'geolocation', 'location-when-in-use': 'geolocation', notifications: 'notifications' })[name];
  const actions = createWebSystemActions(browser, { panel, button });
  const sandbox = createWebSandboxFiles(browser);
  let storage;
  try { storage = browser?.localStorage; } catch { storage = null; }
  const inspection = createWebStorageInspection(storage);
  const encryptedStorage = createEncryptedStorageWire(createWebEncryptedStorage(browser, storage));
  supported.inspectStorage = inspection.supported;
  supported.clearStorage = inspection.supported;
  supported.encryptedStorageOpen = supported.encryptedStorageInvoke = supported.encryptedStorageClose = encryptedStorage.supported;
  cleanups.add(() => encryptedStorage.dispose());
  cleanups.add(() => inspection.dispose());
  Object.assign(supported, sandbox.supported);
  cleanups.add(() => sandbox.dispose());
  Object.assign(supported, actions.supported);
  cleanups.add(() => actions.dispose());
  const permissionInput = payload => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).length !== 1 || !Object.prototype.hasOwnProperty.call(payload, 'name') || !permissionNames.includes(payload.name)) fail('INVALID_ARGUMENT', 'Unknown permission name or options');
    return payload.name;
  };
  const permissionStatus = state => state === 'granted' ? 'granted' : state === 'denied' ? 'denied' : state === 'prompt' || state === 'default' ? 'prompt' : 'unsupported';
  const checkPermission = async payload => {
    active(); const name = permissionInput(payload);
    const permission = permissionName(name);
    if (name === 'notifications') {
      const value = browser?.Notification?.permission;
      const state = ['granted', 'denied', 'default'].includes(value) ? permissionStatus(value) : 'unsupported';
      if (state !== 'unsupported') return { name, scope: 'browser', status: state };
    }
    if (!permission || !nav?.permissions?.query) return { name, scope: 'browser', status: 'unsupported' };
    try { const result = await nav.permissions.query({ name: permission }); active(); return { name, scope: 'browser', status: ['granted', 'denied', 'prompt'].includes(result?.state) ? permissionStatus(result.state) : 'unsupported' }; }
    catch (error) { active(); return { name, scope: 'browser', status: 'unsupported' }; }
  };
  const canRequestPermission = name => browser?.isSecureContext !== false && ((name === 'camera' || name === 'microphone') ? typeof nav?.mediaDevices?.getUserMedia === 'function' : name === 'location' || name === 'location-when-in-use' ? typeof nav?.geolocation?.getCurrentPosition === 'function' : name === 'notifications' && typeof browser?.Notification?.requestPermission === 'function');
  const getPermissionCapabilities = async payload => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).length) fail('INVALID_ARGUMENT', 'Permission capabilities take no options');
    const checks = new Map();
    const entries = [];
    for (const name of permissionNames) {
      const descriptor = permissionName(name);
      if (descriptor && !checks.has(descriptor)) checks.set(descriptor, (await checkPermission({ name })).status !== 'unsupported');
      entries.push([name, { check: !!descriptor && checks.get(descriptor) === true, request: !!canRequestPermission(name) }]);
    }
    active(); return { permissions: Object.fromEntries(entries) };
  };
  const methods = {
    getWebCommerceCapabilities: payload => { sandboxFields(payload, []); return commerce.capabilities(); },
    webRequestPayment: payload => { sandboxFields(payload, ['requestId', 'options']); return commerce.requestPayment(payload.options, payload.requestId); },
    webAuthorize: payload => commerce.authorize(payload),
    webGetAuthorizeResult: payload => commerce.getAuthorizeResult(payload),
    share: payload => documentShare.share(payload),
    getRandomValues: input => crypto.getRandomValues(input),
    digestSHA256: input => crypto.digestSHA256(input),
    getCryptoTaskCapabilities: input => { sandboxFields(input, []); return crypto.getCryptoTaskCapabilitiesSnapshot(); },
    cryptoDigest: crypto.cryptoDigest, cryptoHmac: crypto.cryptoHmac, cancelCryptoTask: crypto.cancelCryptoTask,
    async svgaCommand(input) {
      if (!input || Object.keys(input).length !== 2 || Object.keys(input).some(key => !['viewId','payload'].includes(key)) || typeof input.viewId !== 'string' || !/^mizar-svga-[A-Za-z0-9-]{1,100}$/.test(input.viewId) || !input.payload || typeof input.payload !== 'object') fail('INVALID_ARGUMENT','Invalid scoped SVGA command');
      const root = options.getCameraRoot?.();
      const element = root?.querySelector?.('mizar-svga[id="' + input.viewId + '"]');
      if (!element?.isConnected || typeof element.mizarSvga !== 'function') fail('CANCELLED','SVGA view is no longer owned by this host');
      // Web Core 0.20's UI-query channel clones synchronous method results;
      // a Promise cannot cross that channel. Await in the DOM-owned bridge.
      const receipt = await element.mizarSvga(input.payload);
      active();
      if (!element.isConnected || options.getCameraRoot?.() !== root) fail('CANCELLED','SVGA view owner changed during the command');
      return receipt;
    },
    ...maps.methods,
    ...faces.methods,
    ...encryptedStorage.methods,
    ...windowGrey.methods,
    async writeManagedFile(payload) {
      const value = sandboxFields(payload, ['data', 'encoding']);
      if (Object.keys(value).length !== 2 || value.encoding !== 'base64' || typeof value.data !== 'string') fail('INVALID_ARGUMENT', 'Managed bytes require canonical base64');
      const size = sandboxBase64Size(value.data), reservation = resources.reserve(size);
      try {
        const blob = new browser.Blob([sandboxDecodeBytes(value.data)], { type: 'application/octet-stream' });
        if (blob.size !== size) fail('MEDIA_ERROR', 'Managed byte registration changed input size');
        const file = resources.register(blob, reservation);
        return { id: file.id, path: file.path, size: file.size };
      } finally { resources.unreserve(reservation); }
    },
    async readManagedFile(payload) {
      if (!validManagedReadBudget(payload)) fail('INVALID_ARGUMENT', 'Invalid bounded managed read');
      const lease = resources.acquire(payload.fileId);
      try {
        if (lease.file.size > payload.maxBytes) fail('RESOURCE_EXHAUSTED', 'Managed input exceeds its byte budget');
        const bytes = new Uint8Array(await lease.file.arrayBuffer()); active();
        if (bytes.length !== lease.file.size || bytes.length > payload.maxBytes) fail('MEDIA_ERROR', 'Managed input changed during reading');
        let binary = ''; for (let index = 0; index < bytes.length; index += 8192) binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
        return { base64: browser.btoa(binary), size: bytes.length };
      } finally { lease.release(); }
    },
    startCameraPreview: payload => cameraViews.start(payload),
    stopCameraPreview: payload => cameraViews.stop(payload),
    takeCameraPhoto: payload => cameraViews.takePhoto(payload),
    ...Object.fromEntries(cameraControlOperations.map(operation => [operation, payload => cameraViews.invoke(operation, payload)])),
    getHostAppInfo: () => ({ platform: 'web', appId: null, appName: null, appVersion: null, appVersionCode: null }),
    inspectStorage: options => inspection.inspect(options),
    clearStorage: options => inspection.clear(options),
    ...sandbox.methods,
    ...actions.methods,
    hideKeyboard: () => { let target = doc.activeElement; while (target?.shadowRoot?.activeElement) target = target.shadowRoot.activeElement; target?.blur?.(); },
    getKeyboardInfo: keyboard.read,
    getDeviceInfo: device,
    getSystemInfo: async () => ({ ...device(), ...await getWindowInfo(), language: nav.language || null }),
    getNetworkType: readNetwork,
    onNetworkStatusChange: ({ subscriptionId }) => {
      if (typeof subscriptionId !== 'string' || !subscriptionId || subscriptionId.length > 160) fail('INVALID_ARGUMENT', 'Invalid network subscription id');
      if (typeof options.onNetworkChange !== 'function') fail('UNSUPPORTED', 'Network event delivery bridge is unavailable');
      if (!networkSubscriptions.has(subscriptionId)) networkSubscriptions.set(subscriptionId, subscribeNetwork(info => options.onNetworkChange({ subscriptionId, ...info })));
    },
    offNetworkStatusChange: ({ subscriptionId }) => { networkSubscriptions.get(subscriptionId)?.(); networkSubscriptions.delete(subscriptionId); },
    setClipboardData,
    getClipboardData: async () => ({ data: await nav.clipboard.readText() }),
    getPermissionCapabilities, checkPermission,
    requestPermission: async payload => {
      active(); const name = permissionInput(payload);
      if (!canRequestPermission(name)) fail('UNSUPPORTED', 'This permission has no independent public browser authorization API');
      if (name === 'camera' || name === 'microphone') {
        if (!nav.mediaDevices?.getUserMedia) fail('UNSUPPORTED', 'Media permission requires a secure browser context');
        const stream = await nav.mediaDevices.getUserMedia(name === 'camera' ? { video: true } : { audio: true });
        const tracks = stream?.getTracks?.();
        if (!Array.isArray(tracks) || !tracks.length) fail('SYSTEM_ERROR', 'Browser media permission returned no tracks');
        let stopFailed = false;
        for (const track of tracks) { try { track.stop(); } catch { stopFailed = true; } }
        if (stopFailed) fail('SYSTEM_ERROR', 'Browser media permission cleanup failed');
        active();
        return { name, scope: 'browser', status: 'granted' };
      }
      if (name === 'location' || name === 'location-when-in-use') {
        if (!nav.geolocation) fail('UNSUPPORTED', 'Geolocation permission is unavailable');
        await new Promise((resolve, reject) => nav.geolocation.getCurrentPosition(resolve, reject, { timeout: 15000 }));
        active();
        return { name, scope: 'browser', status: 'granted' };
      }
      if (name === 'notifications' && browser.Notification?.requestPermission) {
        const result = await browser.Notification.requestPermission();
        active(); if (!['granted', 'denied', 'default'].includes(result)) fail('SYSTEM_ERROR', 'Invalid browser notification permission receipt');
        const status = permissionStatus(result);
        return { name, scope: 'browser', status };
      }
      fail('UNSUPPORTED', 'This permission cannot be requested by the browser');
    },
    scanCode: options => capture.scanCode(options),
    getImageInfo: options => images.getImageInfo(options),
    getImageCompositionCapabilities: payload => {
      let fields; try { fields = sandboxFields(payload, []); } catch { fail('INVALID_ARGUMENT', 'Composition metadata takes no options'); }
      if (Object.keys(fields).length) fail('INVALID_ARGUMENT', 'Composition metadata takes no options');
      return images.getImageCompositionCapabilities();
    },
    composeImage: options => images.composeImage(options),
    scanImage: options => images.scanImage(options),
    saveImageToPhotosAlbum: options => images.saveImageToPhotosAlbum(options),
    compressImage: options => images.compressImage(options),
    cropImage: options => images.cropImage(options),
    cancelImageProcess: ({ requestId }) => images.cancel(requestId),
    chooseFile: options => filePicker.chooseFile(options),
    cancelCapture: ({ requestId }) => { capture.cancel(requestId); filePicker.cancel(requestId); pickerCancels.get(requestId)?.(); },
    capturePhoto: options => {
      if (!options || (options.count ?? 1) !== 1 || options.sourceType?.length !== 1 || options.sourceType[0] !== 'camera' || options.mediaType?.length !== 1 || options.mediaType[0] !== 'image') fail('INVALID_ARGUMENT', 'capturePhoto requires one camera image');
      return capture.chooseMedia(options);
    },
    captureVideo: options => {
      if (!options || (options.count ?? 1) !== 1 || options.sourceType?.length !== 1 || options.sourceType[0] !== 'camera' || options.mediaType?.length !== 1 || options.mediaType[0] !== 'video') fail('INVALID_ARGUMENT', 'captureVideo requires one camera video');
      return capture.chooseMedia(options);
    },
    chooseMedia: ({ count = 1, mediaType = ['image'], sourceType = ['album'], maxDuration, maxVideoBytes, signal, timeout = 120000, requestId } = {}) => {
      if (!Number.isInteger(count) || count < 1 || count > 9 || !Array.isArray(mediaType) || !mediaType.length || mediaType.some(type => !['image', 'video'].includes(type)) || !Array.isArray(sourceType) || !sourceType.length || sourceType.some(type => !['album', 'camera'].includes(type))) fail('INVALID_ARGUMENT', 'Invalid media options');
      if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000) fail('INVALID_ARGUMENT', 'Invalid capture timeout');
      if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) fail('INVALID_ARGUMENT', 'Invalid capture signal');
      if (signal?.aborted) fail('CANCELLED', 'Media selection cancelled');
      if (maxVideoBytes !== undefined && (count !== 1 || mediaType.length !== 1 || mediaType[0] !== 'video' || !Number.isSafeInteger(maxVideoBytes) || maxVideoBytes < 1 || maxVideoBytes > 100 * 1024 * 1024)) fail('INVALID_ARGUMENT','Invalid video byte budget');
      if (sourceType.includes('camera')) return capture.chooseMedia({ count, mediaType, sourceType, maxDuration, maxVideoBytes, signal, timeout, requestId });
      if (maxDuration !== undefined) fail('INVALID_ARGUMENT', 'maxDuration only applies to camera video');
      if (pickerActive || webCaptureSessions.has(browser)) fail('RESOURCE_EXHAUSTED', 'A file/media picker or scanner is already open');
      const pickerToken = {}; webCaptureSessions.set(browser, pickerToken);
      pickerActive = true;
      // BG-thread messages do not carry transient user activation. A host-owned
      // explicit button gives the real picker a valid browser user gesture.
      return new Promise((resolve, reject) => {
        const imagesOnly = mediaType.length === 1 && mediaType[0] === 'image';
        const { layer, card } = panel(imagesOnly ? '选择图片' : '选择图片或视频');
        if (imagesOnly && !capture.cameraSupported) {
          const hint = doc.createElement('div');
          hint.style.cssText = 'font-size:14px;line-height:1.5;color:#676D78';
          hint.textContent = '可在系统选择器中拍照或从相册选择，具体选项以设备为准。';
          card.append(hint);
        }
        const previousFocus = doc.activeElement;
        const input = doc.createElement('input'); input.type = 'file'; input.multiple = count > 1; input.accept = mediaType.map(type => `${type}/*`).join(','); input.style.display = 'none';
        let settled = false, stopMetadata;
        const finish = (files, error) => {
          if (settled) return;
          settled = true; stopMetadata?.(); clearTimeout(timer);
          if (requestId) pickerCancels.delete(requestId);
          signal?.removeEventListener('abort', cancel); pickerActive = false;
          if (webCaptureSessions.get(browser) === pickerToken) webCaptureSessions.delete(browser);
          layer.remove(); cleanups.delete(cancel); browser.removeEventListener('keydown', escape);
          for (const event of ['pagehide', 'popstate', 'hashchange']) browser.removeEventListener(event, cancel);
          previousFocus?.focus?.();
          if (error) reject(error); else resolve({ files });
        };
        const cancel = () => { const error = new Error('Media selection cancelled'); error.code = 'CANCELLED'; finish(undefined, error); };
        const escape = event => { if (event.key === 'Escape') cancel(); };
        const timer = setTimeout(() => { const error = new Error('Media selection timed out'); error.code = 'TIMEOUT'; finish(undefined, error); }, timeout);
        if (requestId) pickerCancels.set(requestId, cancel); signal?.addEventListener('abort', cancel, { once: true });
        if (signal?.aborted) { cancel(); return; }
        input.onchange = () => {
          if (settled || disposed) return;
          const selected = Array.from(input.files ?? []);
          if (!selected.length) { cancel(); return; }
          if (selected.length > count) { const error = new Error(`最多选择 ${count} 个文件`); error.code = 'INVALID_ARGUMENT'; finish(undefined, error); return; }
          if (selected.some(file => !mediaType.includes(file.type.split('/')[0]))) { const error = new Error('所选文件不属于允许的媒体类型'); error.code = 'MEDIA_ERROR'; finish(undefined, error); return; }
          const files = [];
          if (maxVideoBytes !== undefined) {
            const source=selected[0];
            if (!source.size || source.size>maxVideoBytes) { finish(undefined,Object.assign(new Error('录像大小超过本次预算'),{code:'RESOURCE_EXHAUSTED'})); return; }
            try {
              const probe=doc.createElement('video'), url=browser.URL.createObjectURL(source);
              stopMetadata=()=>{ probe.onloadedmetadata=probe.onerror=null; try { probe.removeAttribute('src'); probe.load(); } catch { /* 脱离页面的媒体元素可能已销毁。 */ } finally { browser.URL.revokeObjectURL(url); } };
              probe.preload='metadata';
              probe.onloadedmetadata=()=>{if(settled)return;const duration=probe.duration;
                if (!(Number.isFinite(duration)&&duration>0)) { finish(undefined,Object.assign(new Error('无法读取录像时长'),{code:'MEDIA_ERROR'}));return; }
                try { finish([{...register(source),type:'video',duration}]); } catch(error){finish(undefined,error);}
              };
              probe.onerror=()=>finish(undefined,Object.assign(new Error('无法读取录像元数据'),{code:'MEDIA_ERROR'}));
              probe.src=url;
            } catch(error){finish(undefined,error);}
            return;
          }
          try { for (const file of selected) files.push({ ...register(file), type: file.type.split('/')[0] }); finish(files); }
          catch (error) { for (const file of files) release(file.id); finish(undefined, error); }
        };
        input.oncancel = cancel;
        const choose = button('打开系统选择器', () => input.click());
        card.append(input, choose, button('取消', cancel, 'secondary'));
        cleanups.add(cancel); browser.addEventListener('keydown', escape);
        for (const event of ['pagehide', 'popstate', 'hashchange']) browser.addEventListener(event, cancel);
        choose.focus();
      });
    },
    previewImage: ({ urls, current = 0 }) => {
      if (urls.some(url => !/^https?:\/\//i.test(url) && ![...managed].some(([id, file]) => file.path === url && !deferredRelease.has(id)))) fail('INVALID_ARGUMENT', 'Web preview accepts HTTP(S) or live managed media URLs');
      closePreview?.();
      for (const [id, file] of managed) if (urls.includes(file.path)) previewHeld.add(id);
      const close = openWebImagePreview(browser, { urls, current, resolveFile: url => [...managed.values()].find(file => file.path === url)?.file, onClose() {
        cleanups.delete(close); closePreview = undefined;
        previewHeld.clear(); for (const id of deferredRelease) release(id);
      } });
      cleanups.add(close); closePreview = close;
    },
    releaseMedia: ({ ids }) => { for (const id of ids) release(id); },
  };
  const dispose = () => { if (disposed) return; disposed = true; faces.dispose(); cameraViews.dispose(); capture.dispose(); filePicker.dispose(); images.dispose(); transfers.dispose(); keyboard.dispose(); location.dispose(); networkListeners.clear(); networkSubscriptions.clear(); stopNetwork(); for (const cleanup of [...cleanups]) cleanup(); for (const id of managed.keys()) release(id); };
  return {
    operations: Object.keys(supported).filter(name => supported[name] && name !== 'offNetworkStatusChange'),
    subscribeRuntimeEvent(name, listener) { const entries = mediaListeners.get(name) ?? new Set(); entries.add(listener); mediaListeners.set(name, entries); return () => { entries.delete(listener); if (!entries.size) mediaListeners.delete(name); }; },
    ownsManagedFile: id => !disposed && managed.has(id) && !deferredRelease.has(id),
    keyboardCapabilities: keyboard.capabilities,
    subscribeKeyboard: keyboard.subscribe,
    subscribeMapContext: maps.subscribe,
    cryptoTaskCapabilities: () => disposed ? null : crypto.getCryptoTaskCapabilitiesSnapshot(),
    async onNetworkStatusChange(listener) { return subscribeNetwork(listener); },
    getLocation: location.getLocation,
    watchLocation: location.watchLocation,
    downloadFile: transfers.downloadFile,
    uploadFile: transfers.uploadFile,
    async invoke(operation, payload = {}) {
      if (operation === 'releaseImageSourceCache') return imageSourceCache.release(payload);
      if (operation === 'lookupImageSourceCache') { active(); return imageSourceCache.lookup(payload); }
      if (operation === 'resolveImageSourceCache') { active(); return imageSourceCache.resolve(payload); }
      if (operation === 'removeImageSourceCache') { active(); return imageSourceCache.remove(payload); }
      if (operation === 'dispose') { dispose(); return; }
      if (operation === 'cancelWebCommerce') { sandboxFields(payload, ['requestId']); commerce.cancel(payload.requestId); return; }
      if (operation === 'cancelDocumentShare') { documentShare.cancel(payload.requestId); return; }
      if (['createAudioContext', 'audioContextCommand', 'closeAudioContext'].includes(operation)) return audio.invoke(operation, payload);
      if (operation === 'closeVideoPlayer') return videoPlayer.closeVideoPlayer(payload);
      if (operation === 'createVideoPlayer' || operation === 'controlVideoPlayer') { active(); if (!videoPlayer.available()) fail('UNSUPPORTED', 'Video player is unavailable'); return videoPlayer[operation](payload); }
      if (operation === 'showLocalNotification' || operation === 'cancelLocalNotification') { active(); if (!supported[operation]) fail('UNSUPPORTED', 'Local notifications are unavailable'); return notifications[operation](payload); }
      // Physical cleanup remains callable after logical runtime disposal.
      if (operation === 'stopCameraPreview') return cameraViews.stop(payload);
      if (operation === 'cancelFaceDetection') return faces.methods.cancelFaceDetection(payload);
      if (operation === 'cancelCryptoTask') return crypto.cancelCryptoTask(payload);
      if (operation === 'cancelMap') return maps.methods.cancelMap(payload);
      if (operation === 'closeMapContext') return maps.methods.closeMapContext(payload);
      if (['downloadFile', 'uploadFile', 'releaseFiles', 'cancelTransfer'].includes(operation)) return transfers.invoke(operation, payload);
      if (['getLocation', 'watchLocation', 'cancelLocationRequest', 'unwatchLocation'].includes(operation)) return location.invoke(operation, payload);
      active(); if (!supported[operation] || !methods[operation]) fail('UNSUPPORTED', `${operation} is unavailable in this browser`);
      try { return await methods[operation](payload); }
      catch (error) {
        if (error.code && typeof error.code === 'string') throw error;
        if (error.name === 'NotAllowedError' || error.code === 1) fail('PERMISSION_DENIED', 'Browser permission was denied or requires a secure context and user gesture');
        if (error.name === 'AbortError') fail('CANCELLED', 'Browser operation was cancelled');
        fail(/Media|Image/.test(operation) ? 'MEDIA_ERROR' : 'SYSTEM_ERROR', error.message || String(error));
      }
    },
    dispose,
  };
}
