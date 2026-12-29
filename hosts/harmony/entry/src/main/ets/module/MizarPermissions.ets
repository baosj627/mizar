// Adapted from mizar MizarAppRuntimeModule / MizarPermissionSettingsPolicy:
// actual access-token queries, explicit requests, Speech -> microphone and
// four Bluetooth category names sharing ACCESS_BLUETOOTH. No business scenes,
// private permissions, credentials, or guessed granted/picker authorization.
import { abilityAccessCtrl, bundleManager, common, Permissions } from '@kit.AbilityKit';
import { notificationManager } from '@kit.NotificationKit';
import { BusinessError } from '@kit.BasicServicesKit';

export interface PermissionInfo { name: string; status: string; scope: string; canRequest?: boolean }
interface PermissionCapability { check: boolean; request: boolean }
interface PermissionCapabilities { permissions: Record<string, PermissionCapability> }
interface PermissionArgs { name?: string }
const names: string[] = ['camera', 'photos', 'videos', 'photos-add-only', 'location', 'location-when-in-use',
  'microphone', 'notifications', 'contacts', 'calendar', 'calendar-write-only', 'calendar-full-access',
  'reminders', 'speech', 'app-tracking-transparency', 'bluetooth', 'bluetooth-scan', 'bluetooth-connect', 'bluetooth-advertise'];

export class MizarPermissionError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

// Actual SDK PermissionDefinitions.json marks contacts / whole-library media /
// whole-calendar access system_basic with ACL provision. Do not add those to a
// normal template's manifest or change its signing to make a capability true.
function tokenPermissions(name: string): Permissions[] {
  if (name === 'camera') return ['ohos.permission.CAMERA'];
  if (name === 'microphone' || name === 'speech') return ['ohos.permission.MICROPHONE'];
  if (name === 'location' || name === 'location-when-in-use') return ['ohos.permission.APPROXIMATELY_LOCATION', 'ohos.permission.LOCATION'];
  if (['bluetooth', 'bluetooth-scan', 'bluetooth-connect', 'bluetooth-advertise'].includes(name)) return ['ohos.permission.ACCESS_BLUETOOTH'];
  if (name === 'calendar') return ['ohos.permission.READ_CALENDAR', 'ohos.permission.WRITE_CALENDAR'];
  if (name === 'calendar-write-only') return ['ohos.permission.WRITE_CALENDAR'];
  if (name === 'app-tracking-transparency') return ['ohos.permission.APP_TRACKING_CONSENT'];
  return [];
}

/** Permissions only: no contact/calendar data reads, Bluetooth access or speech SDK. */
export class MizarPermissions {
  // All owners share one actual system authorization queue. Logical JS timeout
  // or dispose cannot release this slot while the OS Promise is still pending.
  private static requestQueue: Promise<void> = Promise.resolve();
  private context: common.UIAbilityContext;
  private disposed: boolean = false;
  constructor(context: common.UIAbilityContext) { this.context = context; }
  static handles(action: string): boolean { return ['getPermissionCapabilities', 'checkPermission', 'requestPermission'].includes(action); }
  private active(): void { if (this.disposed) throw new MizarPermissionError('CANCELLED', 'Permission owner disposed.'); }
  private info(name: string, status: string): PermissionInfo { return { name: name, status: status, scope: 'system' }; }
  private validateName(name: string): void { if (typeof name !== 'string' || !names.includes(name)) throw new MizarPermissionError('INVALID_ARGUMENT', 'Unknown permission name.'); }
  private declared(): string[] {
    const bundle = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_WITH_REQUESTED_PERMISSION);
    if (!Array.isArray(bundle.reqPermissionDetails) || bundle.reqPermissionDetails.some((detail: bundleManager.ReqPermissionDetail): boolean => typeof detail.name !== 'string')) throw new MizarPermissionError('SYSTEM_ERROR', 'Declared permissions could not be read.');
    return bundle.reqPermissionDetails.map((detail: bundleManager.ReqPermissionDetail): string => detail.name);
  }
  getCapabilities(): PermissionCapabilities {
    this.active();
    try {
      const declared = this.declared(), manager = abilityAccessCtrl.createAtManager();
      const permissions: Record<string, PermissionCapability> = {};
      for (const name of names) {
        if (name === 'notifications') {
          const check = typeof notificationManager.isNotificationEnabled === 'function';
          permissions[name] = { check: check, request: check && typeof notificationManager.requestEnableNotification === 'function' };
        } else {
          const required = tokenPermissions(name);
          const check = required.length > 0 && required.every((entry: Permissions): boolean => declared.includes(entry)) && typeof manager.checkAccessTokenSync === 'function';
          permissions[name] = { check: check, request: check && typeof manager.requestPermissionsFromUser === 'function' };
        }
      }
      this.active(); return { permissions: permissions };
    } catch (error) { this.raise(error); }
  }
  async invoke(action: string, json: string): Promise<Object> {
    this.active();
    let parsed: Object;
    try { parsed = JSON.parse(json) as Object; } catch (_) { throw new MizarPermissionError('INVALID_ARGUMENT', 'Permission options must be a JSON object.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new MizarPermissionError('INVALID_ARGUMENT', 'Permission options must be a JSON object.');
    const keys = Object.keys(parsed);
    if (action === 'getPermissionCapabilities') {
      if (keys.length) throw new MizarPermissionError('INVALID_ARGUMENT', 'Permission capabilities accepts no options.');
      return this.getCapabilities();
    }
    if (!['checkPermission', 'requestPermission'].includes(action) || keys.length !== 1 || keys[0] !== 'name') throw new MizarPermissionError('INVALID_ARGUMENT', 'Permission options require only a name.');
    const args = parsed as PermissionArgs;
    if (typeof args.name !== 'string') throw new MizarPermissionError('INVALID_ARGUMENT', 'Permission name must be a string.');
    return this.permission(args.name, action === 'requestPermission');
  }
  async permission(name: string, request: boolean, acceptApproximate: boolean = false): Promise<PermissionInfo> {
    this.active(); this.validateName(name);
    const capability = this.getCapabilities().permissions[name];
    if (!(request ? capability.request : capability.check)) {
      if (request) throw new MizarPermissionError('UNSUPPORTED', 'This permission is unavailable or not declared by the application.');
      return this.info(name, 'unsupported');
    }
    if (!request) return this.check(name);
    const result = MizarPermissions.requestQueue.then(async (): Promise<PermissionInfo> => {
      this.active();
      // Recheck actual manifest/SDK and current authorization at dispatch, not
      // an optimistic copy from before another system dialog/owner finished.
      if (!this.getCapabilities().permissions[name].request) throw new MizarPermissionError('UNSUPPORTED', 'This permission is unavailable or not declared by the application.');
      const before = await this.check(name); this.active();
      if (before.status === 'unsupported') throw new MizarPermissionError('UNSUPPORTED', 'Permission is unavailable.');
      if (before.status === 'granted' || before.canRequest === false || (acceptApproximate && before.status === 'limited')) return before;
      try {
        if (name === 'notifications') {
          try { await notificationManager.requestEnableNotification(this.context); }
          catch (error) { if ((error as BusinessError).code !== 1600004) throw error as Error; }
        } else await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(this.context, tokenPermissions(name));
        this.active(); return await this.check(name);
      } catch (error) { this.raise(error); }
    });
    MizarPermissions.requestQueue = result.then((): void => {}, (): void => {});
    return result;
  }
  private async check(name: string): Promise<PermissionInfo> {
    this.active();
    try {
      if (name === 'notifications') {
        const enabled = await notificationManager.isNotificationEnabled(); this.active();
        if (typeof enabled !== 'boolean') throw new MizarPermissionError('SYSTEM_ERROR', 'Notification permission state could not be read.');
        return this.info(name, enabled ? 'granted' : 'denied');
      }
      const token = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_WITH_APPLICATION).appInfo.accessTokenId;
      const manager = abilityAccessCtrl.createAtManager();
      const required = tokenPermissions(name);
      const granted = required.map((permission: Permissions): boolean => manager.checkAccessTokenSync(token, permission) === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED);
      this.active();
      if (granted.every((value: boolean): boolean => value)) return this.info(name, 'granted');
      const location = name === 'location' || name === 'location-when-in-use';
      if (location && granted[0]) return this.info(name, 'limited');
      // A missing token alone cannot distinguish a fresh prompt from a refusal or a policy restriction.
      // Only coarse access is required for a foreground location.
      if (typeof manager.getSelfPermissionStatus === 'function') {
        const missing = location ? [required[0]] : required.filter((_: Permissions, i: number): boolean => !granted[i]);
        const states = missing.map((permission: Permissions): abilityAccessCtrl.PermissionStatus => manager.getSelfPermissionStatus(permission));
        if (states.includes(abilityAccessCtrl.PermissionStatus.INVALID)) return this.info(name, 'unsupported');
        if (states.includes(abilityAccessCtrl.PermissionStatus.RESTRICTED)) return { name, status: 'restricted', scope: 'system', canRequest: false };
        if (states.includes(abilityAccessCtrl.PermissionStatus.DENIED)) return { name, status: 'denied', scope: 'system', canRequest: false };
        if (states.includes(abilityAccessCtrl.PermissionStatus.NOT_DETERMINED)) return { name, status: 'prompt', scope: 'system', canRequest: true };
        if (location && states[0] === abilityAccessCtrl.PermissionStatus.GRANTED) return this.info(name, 'limited');
      }
      return this.info(name, 'denied');
    } catch (error) { this.raise(error); }
  }
  private raise(error: Object): never {
    if (error instanceof MizarPermissionError) throw error;
    throw new MizarPermissionError((error as BusinessError).code === 201 ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR', 'Permission operation failed.');
  }
  dispose(): void { this.disposed = true; }
  async ensureForegroundLocation(): Promise<boolean> {
    const permission = await this.permission('location', true, true);
    return permission.status === 'granted' || permission.status === 'limited';
  }
}
