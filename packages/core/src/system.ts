import { MizarError } from './errors.ts';
import type { MizarAdapter, MizarErrorCode, SystemAPI, SystemInfo, SystemOperation } from './types.ts';
import { copyWindowInfo } from './window-geometry.ts';
import { validateOpenURL, validatePhoneCall, validateComposeEmail, validateComposeSMS, validateSystemSettings, validateKeepScreenOn, permissionNames } from './system-validation.mjs';
import type { SandboxOperation, NativeTaskAPI, StorageInspectionAPI } from './types.ts';
import { sandboxUtf8Size } from './sandbox-files.mjs';
import { createDeviceFeedbackAPI, deviceFeedbackOperations } from './device-feedback.ts';
import type { HapticCapabilities } from './device-feedback.ts';
import { createAccessibilityAPI, accessibilityOperations } from './accessibility.ts';
import { secureStorageOperations } from './secure-storage.ts';
import { createAppControlAPI, appControlOperations } from './app-control.ts';
import type { SecureStorageAPI } from './secure-storage.ts';

export const systemOperations: SystemOperation[] = ['getDeviceInfo', 'getSystemInfo', 'getNetworkType', 'onNetworkStatusChange', 'getLocation', 'watchLocation', 'downloadFile', 'uploadFile', 'releaseFiles', 'setClipboardData', 'getClipboardData', 'checkPermission', 'requestPermission', 'openAppSettings', 'chooseMedia', 'scanCode', 'getImageInfo', 'compressImage', 'cropImage', 'previewImage', 'releaseMedia', 'getKeyboardInfo', 'hideKeyboard'];
const permissions = permissionNames;
systemOperations.push('getPermissionCapabilities');
export const explicitSystemOperations: SystemOperation[] = ['openURL', 'makePhoneCall', 'composeEmail', 'openSystemSettings', 'getBatteryInfo', 'setKeepScreenOn', 'chooseFile', 'scanImage', 'saveImageToPhotosAlbum', 'composeImage', 'renderSignature', 'writeFile', 'appendFile', 'readFile', 'getFileInfo', 'listFiles', 'removeFile', 'executeDatabase', 'runNativeTask', 'getNativeTaskStats'];
systemOperations.push(...explicitSystemOperations);
explicitSystemOperations.push('openMiniProgramSettings'); systemOperations.push('openMiniProgramSettings');
explicitSystemOperations.push('getStorageKeys', 'getStorageInfo', 'flushStorage');
systemOperations.push('getStorageKeys', 'getStorageInfo', 'flushStorage');
explicitSystemOperations.push('getHostAppInfo'); systemOperations.push('getHostAppInfo');
explicitSystemOperations.push('clearStorage', 'trimStorage', 'getStorageBackendInfo', 'createDirectory', 'listDirectory', 'removeDirectory', 'detectFaces');
systemOperations.push('clearStorage', 'trimStorage', 'getStorageBackendInfo', 'createDirectory', 'listDirectory', 'removeDirectory', 'detectFaces');
explicitSystemOperations.push('fileExists', 'copyFile', 'renameFile');
systemOperations.push('fileExists', 'copyFile', 'renameFile');
explicitSystemOperations.push(...deviceFeedbackOperations);
systemOperations.push(...deviceFeedbackOperations);
explicitSystemOperations.push('composeSMS'); systemOperations.push('composeSMS');
explicitSystemOperations.push('getDatabaseVersion', 'migrateDatabase'); systemOperations.push('getDatabaseVersion', 'migrateDatabase');
explicitSystemOperations.push(...accessibilityOperations); systemOperations.push(...accessibilityOperations);
explicitSystemOperations.push(...secureStorageOperations); systemOperations.push(...secureStorageOperations);
explicitSystemOperations.push(...appControlOperations); systemOperations.push(...appControlOperations);
function invalid(message: string): never { throw new MizarError('INVALID_ARGUMENT', message); }
function validated<T>(validate: (options: unknown) => T, options: unknown): T {
  try { return validate(options); } catch (error) { return invalid(error instanceof Error ? error.message : 'Invalid system options'); }
}
function validateResult(operation: SystemOperation, value: unknown, options?: unknown): unknown {
  const bad = (): never => { throw new MizarError(/Media|Image/.test(operation) ? 'MEDIA_ERROR' : 'SYSTEM_ERROR', `The host returned invalid ${operation} data`, { operation }); };
  const result = value as Record<string, unknown> | null;
  if (operation === 'getHostAppInfo') {
    if (!result || !['android', 'ios', 'harmony', 'web', 'mp-weixin', 'mp-alipay'].includes(String(result.platform))
      || ['appId', 'appName', 'appVersion', 'appVersionCode'].some(key => result[key] !== null && (typeof result[key] !== 'string' || !(result[key] as string).length || (result[key] as string).length > 4096))) bad();
    try { for (const key of ['appId', 'appName', 'appVersion', 'appVersionCode']) if (result![key] !== null) sandboxUtf8Size(result![key] as string); } catch { bad(); }
  } else if (['getDeviceInfo', 'getSystemInfo'].includes(operation)) {
    if (!result || ['brand', 'model', 'platform', 'systemVersion'].some(key => result[key] !== null && typeof result[key] !== 'string')) bad();
    if (operation === 'getSystemInfo') {
      if (!result || !Number.isFinite(result.windowWidth) || !Number.isFinite(result.windowHeight) || Number(result.windowWidth) <= 0 || Number(result.windowHeight) <= 0 || (result.language !== null && typeof result.language !== 'string')) bad();
      const insets = result!.safeAreaInsets as Record<string, unknown> | null;
      if (insets !== null && (!insets || ['top', 'right', 'bottom', 'left'].some(key => typeof insets[key] !== 'number' || Number(insets[key]) < 0 || !Number.isFinite(insets[key])))) bad();
      return copyWindowInfo(result as unknown as SystemInfo);
    }
  } else if (operation === 'getNetworkType') {
    if (!result || !['wifi', 'cellular', 'ethernet', 'none', 'unknown'].includes(String(result.networkType)) || (result.isConnected !== null && typeof result.isConnected !== 'boolean')) bad();
  } else if (operation === 'setClipboardData') {
    if (value !== undefined && value !== null) bad();
  } else if (operation === 'getClipboardData') {
    if (!result || typeof result.data !== 'string') bad();
  } else if (operation === 'getPermissionCapabilities') {
    const values = result?.permissions as Record<string, { check?: unknown; request?: unknown }> | undefined;
    if (!result || Object.keys(result).some(key => key !== 'permissions') || !values || typeof values !== 'object' || Array.isArray(values)
      || Object.keys(values).length !== permissionNames.length || Object.keys(values).some(key => !permissionNames.includes(key as typeof permissionNames[number]))
      || permissionNames.some(name => !Object.prototype.hasOwnProperty.call(values, name) || !values[name] || typeof values[name] !== 'object'
        || Object.keys(values[name]).some(key => key !== 'check' && key !== 'request') || typeof values[name].check !== 'boolean' || typeof values[name].request !== 'boolean')) bad();
  } else if (operation === 'checkPermission' || operation === 'requestPermission') {
    if (!result || result.name !== (options as { name: string }).name || !['granted', 'denied', 'prompt', 'limited', 'restricted', 'unsupported'].includes(String(result.status)) || !['system', 'mini-program', 'browser'].includes(String(result.scope))
      || (result.canRequest !== undefined && typeof result.canRequest !== 'boolean')) bad();
  } else if (['openURL', 'makePhoneCall', 'composeEmail', 'composeSMS', 'openSystemSettings'].includes(operation)) {
    if (!result || result.opened !== true || operation === 'openSystemSettings' && result.section !== (options as { section: string }).section) bad();
  } else if (operation === 'getBatteryInfo') {
    if (!result || result.level !== null && (typeof result.level !== 'number' || !Number.isFinite(result.level) || result.level < 0 || result.level > 1) || result.isCharging !== null && typeof result.isCharging !== 'boolean') bad();
  } else if (operation === 'getKeyboardInfo') {
    if (!result || typeof result.height !== 'number' || !Number.isFinite(result.height) || result.height < 0 || typeof result.duration !== 'number' || !Number.isFinite(result.duration) || result.duration < 0 || typeof result.viewportResized !== 'boolean') bad();
  }
  return ['setClipboardData', 'openAppSettings', 'openMiniProgramSettings', 'previewImage', 'releaseMedia', 'hideKeyboard', 'setKeepScreenOn'].includes(operation) ? undefined : value;
}
type SystemRunner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
export function createSystemAPI(adapter: MizarAdapter | undefined, run: SystemRunner, privateRun: SystemRunner = run, onHapticCapabilities?: (value: HapticCapabilities) => void): Omit<SystemAPI, SandboxOperation | keyof NativeTaskAPI | keyof StorageInspectionAPI | keyof SecureStorageAPI | 'detectFaces' | 'onNetworkStatusChange' | 'getLocation' | 'watchLocation' | 'downloadFile' | 'uploadFile' | 'releaseFiles' | 'chooseMedia' | 'chooseFile' | 'scanCode' | 'getImageInfo' | 'compressImage' | 'cropImage' | 'scanImage' | 'saveImageToPhotosAlbum' | 'composeImage' | 'renderSignature'> {
  // 同一原生实例的机型、系统版本保持不变。只合并宿主读取，调用者仍各自经过拦截器和销毁检查。
  let nativeDevice: ReturnType<SystemAPI['getDeviceInfo']> | undefined;
  const invoke = <K extends SystemOperation>(operation: K, args: unknown[] = [], internal = false): ReturnType<SystemAPI[K]> => (internal ? privateRun : run)(operation,
    /Media|Image/.test(operation) ? 'MEDIA_ERROR' : 'SYSTEM_ERROR', async () => {
      const method = (adapter as unknown as Partial<SystemAPI>)?.[operation];
      if (!method) throw new MizarError('UNSUPPORTED', `${operation} is not supported`, { operation });
      if (operation === 'getDeviceInfo' && adapter?.target === 'lynx') {
        if (!nativeDevice) {
          nativeDevice = Promise.resolve(adapter.getDeviceInfo!()).then(value => {
            validateResult('getDeviceInfo', value);
            const { brand, model, platform, systemVersion } = value;
            return { brand, model, platform, systemVersion };
          }).catch(error => {
            nativeDevice = undefined;
            throw error;
          });
        }
        return { ...await nativeDevice };
      }
      const value = await (method as (...args: unknown[]) => Promise<unknown>).apply(adapter, args);
      return validateResult(operation, value, args[0]);
    }) as ReturnType<SystemAPI[K]>;
  const permission = (operation: 'checkPermission' | 'requestPermission', options: Parameters<SystemAPI['checkPermission']>[0]) => run(operation, 'SYSTEM_ERROR', () => {
    if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some(key => key !== 'name') || !permissions.includes(options.name)) invalid('Unknown permission name');
    return invoke(operation, [options], true);
  });
  return {
    ...createDeviceFeedbackAPI(adapter, run, onHapticCapabilities),
    ...createAccessibilityAPI(adapter, run),
    ...createAppControlAPI(adapter, run),
    getPermissionCapabilities: () => invoke('getPermissionCapabilities'),
    getHostAppInfo: () => invoke('getHostAppInfo'),
    openURL: options => run('openURL', 'SYSTEM_ERROR', () => invoke('openURL', [validated(validateOpenURL, options)], true)),
    makePhoneCall: options => run('makePhoneCall', 'SYSTEM_ERROR', () => invoke('makePhoneCall', [validated(validatePhoneCall, options)], true)),
    composeEmail: options => run('composeEmail', 'SYSTEM_ERROR', () => invoke('composeEmail', [validated(validateComposeEmail, options)], true)),
    async composeSMS(options) { const snapshot = validated(validateComposeSMS, options); return invoke('composeSMS', [snapshot]); },
    openSystemSettings: options => run('openSystemSettings', 'SYSTEM_ERROR', () => invoke('openSystemSettings', [validated(validateSystemSettings, options)], true)),
    getBatteryInfo: () => invoke('getBatteryInfo'),
    setKeepScreenOn: options => run('setKeepScreenOn', 'SYSTEM_ERROR', () => invoke('setKeepScreenOn', [validated(validateKeepScreenOn, options)], true)),
    getKeyboardInfo: () => invoke('getKeyboardInfo'), hideKeyboard: () => invoke('hideKeyboard'),
    getDeviceInfo: () => invoke('getDeviceInfo'), getSystemInfo: () => invoke('getSystemInfo'), getNetworkType: () => invoke('getNetworkType'),
    getClipboardData: () => invoke('getClipboardData'), openAppSettings: () => invoke('openAppSettings'),
    openMiniProgramSettings: () => invoke('openMiniProgramSettings'),
    async setClipboardData(options) {
      // Snapshot before interceptors yield: a reused options object may already refer to another row.
      const data = options?.data;
      return run('setClipboardData', 'SYSTEM_ERROR', () => {
        if (typeof data !== 'string') invalid('Clipboard data must be a string');
        return invoke('setClipboardData', [{ data }], true);
      });
    },
    checkPermission: options => permission('checkPermission', options), requestPermission: options => permission('requestPermission', options),
    previewImage: options => run('previewImage', 'MEDIA_ERROR', () => {
      if (!Array.isArray(options?.urls) || !options.urls.length || options.urls.some(url => typeof url !== 'string' || !url.trim())) invalid('Image urls must be non-empty strings');
      const current = options.current ?? 0;
      if (!Number.isInteger(current) || current < 0 || current >= options.urls.length) invalid('current must be a valid image index');
      return invoke('previewImage', [{ urls: [...options.urls], current }], true);
    }),
    releaseMedia: options => run('releaseMedia', 'MEDIA_ERROR', () => {
      if (!Array.isArray(options?.ids) || options.ids.some(id => typeof id !== 'string' || !id)) invalid('Media ids must be strings');
      return invoke('releaseMedia', [{ ids: [...new Set(options.ids)] }], true);
    }),
  };
}
