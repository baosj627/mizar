import { MizarError } from '../../core/src/errors.ts';
import type { PermissionName, PermissionOptions, PermissionResult } from '../../core/src/types.ts';
import { permissionNames } from '../../core/src/system-validation.mjs';
import type Taro from '@tarojs/taro';

type Runtime = Partial<Pick<typeof Taro, 'getSetting' | 'authorize' | 'getAppAuthorizeSetting'>>;
const scopes = { camera: 'scope.camera', microphone: 'scope.record', location: 'scope.userLocation', 'location-when-in-use': 'scope.userLocation', 'photos-add-only': 'scope.writePhotosAlbum' } as const;
const systemFields = { photos: 'albumAuthorized', notifications: 'notificationAuthorized', bluetooth: 'bluetoothAuthorized' } as const;
const has = (value: object, name: string) => Object.prototype.hasOwnProperty.call(value, name);
function systemStatus(value: unknown): PermissionResult['status'] {
  return value === 'authorized' ? 'granted' : value === 'denied' ? 'denied' : value === 'not determined' ? 'prompt' : value === 'provisional' ? 'limited' : 'unsupported';
}

/** Public permission scopes only; a resource API is never used to simulate OS authorization. */
export function createTaroPermissions(taro: Runtime, ownerActive: () => void = () => {}) {
  let disposed = false;
  const active = () => { ownerActive(); if (disposed) throw new MizarError('CANCELLED', 'Mini-program permission owner disposed'); };
  const nameOf = (options: PermissionOptions) => {
    if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).length !== 1 || !has(options, 'name') || !permissionNames.includes(options.name)) throw new MizarError('INVALID_ARGUMENT', 'Unknown permission name or options');
    return options.name;
  };
  const unsupported = (name: PermissionName): PermissionResult => ({ name, scope: 'system', status: 'unsupported' });
  async function checkPermission(options: PermissionOptions): Promise<PermissionResult> {
    active(); const name = nameOf(options);
    if (has(scopes, name)) {
      if (typeof taro.getSetting !== 'function') return { name, scope: 'mini-program', status: 'unsupported' };
      const result = await taro.getSetting(); active();
      if (!result?.authSetting || typeof result.authSetting !== 'object') throw new MizarError('SYSTEM_ERROR', 'Invalid official mini-program permission settings');
      const value = result.authSetting[scopes[name as keyof typeof scopes]];
      return { name, scope: 'mini-program', status: value === true ? 'granted' : value === false ? 'denied' : value === undefined ? 'prompt' : 'unsupported' };
    }
    // Never fall through unknown names to notificationAuthorized. The public
    // host API does not distinguish video, granular Bluetooth or iOS17 calendar
    // scopes; contacts/reminders/speech/tracking have no corresponding field.
    if (!has(systemFields, name) || typeof taro.getAppAuthorizeSetting !== 'function') return unsupported(name);
    const settings = taro.getAppAuthorizeSetting(); active();
    if (!settings || typeof settings !== 'object') throw new MizarError('SYSTEM_ERROR', 'Invalid official host permission settings');
    const field = systemFields[name as keyof typeof systemFields];
    return { name, scope: 'system', status: systemStatus(settings[field]) };
  }
  const canRequest = (name: PermissionName) => name !== 'photos-add-only' && has(scopes, name) && typeof taro.authorize === 'function' && typeof taro.getSetting === 'function';
  async function requestPermission(options: PermissionOptions): Promise<PermissionResult> {
    active(); const name = nameOf(options);
    if (!canRequest(name)) throw new MizarError('UNSUPPORTED', 'This permission has no independent public mini-program authorization API');
    const before = await checkPermission(options); active(); if (before.status === 'granted') return before;
    try { await taro.authorize!({ scope: scopes[name as keyof typeof scopes] }); }
    catch (error) { active(); const after = await checkPermission(options); if (after.status === 'denied') return after; throw error; }
    active(); return checkPermission(options);
  }
  async function getPermissionCapabilities() {
    active();
    // Read only public authorization settings; never initialize Bluetooth,
    // open a contact/calendar editor, save an image or trigger a permission UI.
    const settings = typeof taro.getAppAuthorizeSetting === 'function' ? taro.getAppAuthorizeSetting() : undefined;
    active();
    const permissions = Object.fromEntries(permissionNames.map(name => [name, {
      check: has(scopes, name) ? typeof taro.getSetting === 'function' : has(systemFields, name) && systemStatus(settings?.[systemFields[name as keyof typeof systemFields]]) !== 'unsupported',
      request: canRequest(name),
    }])) as Record<PermissionName, { check: boolean; request: boolean }>;
    return { permissions };
  }
  return {
    checkPermission, requestPermission, getPermissionCapabilities,
    checkAvailable: () => typeof taro.getSetting === 'function' || typeof taro.getAppAuthorizeSetting === 'function',
    requestAvailable: () => typeof taro.authorize === 'function' && typeof taro.getSetting === 'function',
    dispose() { disposed = true; },
  };
}
