import type { TaroRuntime } from './taro.ts';

/** Taro renderer identity is shared; the host mini-program identity is not. */
export function isAlipayRuntime(runtime: Pick<TaroRuntime, 'getEnv'>): boolean {
  try { return runtime.getEnv?.() === 'ALIPAY'; } catch { return false; }
}
export function taroHostPlatform(runtime: Pick<TaroRuntime, 'getEnv'>): 'mp-weixin' | 'mp-alipay' {
  return isAlipayRuntime(runtime) ? 'mp-alipay' : 'mp-weixin';
}

const normalized = new WeakMap<object, object>();
/** Adapt platform differences without changing the SDK or introducing business globals.
 * Taro 4.3 already maps login/getAuthCode, request headers/status and async storage.
 * Its Alipay runtime does not synthesize the split WeChat system-info APIs.
 */
export function createTaroPlatformRuntime<T extends TaroRuntime>(source: T): T {
  if (!isAlipayRuntime(source)) return source;
  const cached = normalized.get(source); if (cached) return cached as T;
  const runtime = Object.create(source) as T;
  const record = runtime as unknown as Record<string, unknown>;
  const native = (source as TaroRuntime & { miniGlobal?: Record<string, unknown> }).miniGlobal;
  const declared = (name: string) => {
    try { return source.canIUse?.(name) === true; } catch { return false; }
  };
  const exists = (name: string) => typeof (source as Record<string, unknown>)[name] === 'function'
    && (!native || typeof native[name] === 'function');
  const aliases: Record<string, string> = { login: 'getAuthCode', scanCode: 'scan', getClipboardData: 'getClipboard', setClipboardData: 'setClipboard' };
  const system = exists('getSystemInfoSync') ? () => source.getSystemInfoSync!() : undefined;
  record.canIUse = (name: string) => {
    if (name === 'canvas.type.2d' || name === 'navigateTo.object.events') return false;
    if (system && ['getWindowInfo', 'getDeviceInfo', 'getAppBaseInfo'].includes(name)) return true;
    return declared(aliases[name] ?? name);
  };
  if (system) {
    const splitWindow = exists('getWindowInfo') ? () => source.getWindowInfo!() : undefined;
    record.getWindowInfo = splitWindow ? () => {
      const info = splitWindow();
      // Newer Alipay clients expose the split API but omit titleBarHeight and
      // transparentTitle there. The full system API still owns those actual
      // native-chrome measurements. Do not replace the split viewport or mix
      // snapshots from opposite sides of a resize.
      try {
        const full = system();
        if (info.windowWidth !== full.windowWidth || info.windowHeight !== full.windowHeight
            || info.screenWidth !== full.screenWidth || info.screenHeight !== full.screenHeight) return info;
        const metadata = full as typeof full & { titleBarHeight?: number; transparentTitle?: boolean };
        const measured = info as typeof info & { titleBarHeight?: number; transparentTitle?: boolean };
        return { ...info, statusBarHeight: info.statusBarHeight ?? full.statusBarHeight,
          titleBarHeight: measured.titleBarHeight ?? metadata.titleBarHeight,
          transparentTitle: measured.transparentTitle ?? metadata.transparentTitle };
      } catch { return info; }
    } : system;
  }
  if (!exists('getDeviceInfo') && system) record.getDeviceInfo = system;
  if (!exists('getAppBaseInfo') && system) record.getAppBaseInfo = system;
  if (!exists('getAccountInfoSync')) {
    const getAppId = (source as unknown as { getAppIdSync?: () => { appId?: unknown } }).getAppIdSync;
    record.getAccountInfoSync = typeof getAppId === 'function' ? () => ({ miniProgram: { appId: getAppId.call(source)?.appId } }) : undefined;
  }
  // Existing Mizar file/canvas ownership and socket task contracts are WeChat
  // protocols. Alipay's global socket and temporary-file APIs must not pretend
  // to provide independent ownership, nor may GCJ-02 be labelled as WGS84.
  for (const name of ['connectSocket', 'getFileSystemManager', 'chooseMedia', 'chooseMessageFile',
    'createCameraContext', 'createVKSession', 'initFaceDetect', 'faceDetect', 'stopFaceDetect',
    'getLocation', 'startLocationUpdate', 'stopLocationUpdate', 'onLocationChange', 'offLocationChange',
    'onLocationChangeError', 'offLocationChangeError', 'openDocument',
    'authorize', 'getSetting', 'getAppAuthorizeSetting', 'openAppAuthorizeSetting']) record[name] = undefined;
  normalized.set(source, runtime); normalized.set(runtime, runtime);
  return runtime;
}
