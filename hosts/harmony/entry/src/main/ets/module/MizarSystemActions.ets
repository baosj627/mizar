import { common, bundleManager } from '@kit.AbilityKit';
import { batteryInfo, settings, BusinessError } from '@kit.BasicServicesKit';
import { call } from '@kit.TelephonyKit';
import { window } from '@kit.ArkUI';
import { notificationManager } from '@kit.NotificationKit';
import { vibrator } from '@kit.SensorServiceKit';
import { MizarHapticPolicy, SemanticFeedbackArgs } from './MizarHapticPolicy';

interface VibrationSegment { duration: number; intensity?: number }
export interface SystemActionArgs extends SemanticFeedbackArgs { url?: string; phoneNumber?: string; to?: string[]; subject?: string; body?: string; section?: string; keepScreenOn?: boolean; ownerId?: string; type?: string; value?: number; duration?: number; segments?: VibrationSegment[] }
interface VibrationCapabilities { platform: string; hardware: boolean | null; pattern: boolean; intensity: boolean; maxSegments: number; maxDuration: number }
interface Opened { opened: boolean; section?: string }
interface BatteryInfo { level: number | null; isCharging: boolean | null }
interface HapticCapabilities { platform: string; hardware: boolean | null; intensityControl: boolean; vibrateShort: boolean; vibrateLong: boolean; shortTypes: string[]; selectionFeedback: boolean; notificationFeedback: boolean; notificationTypes: string[] }
interface BrightnessInfo { value: number | null; scope: string; mode: string }
export class MizarSystemActionError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
function invalid(): never { throw new MizarSystemActionError('INVALID_ARGUMENT', 'Invalid system action arguments.'); }
function keys(args: SystemActionArgs, allowed: string[]): void {
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some((key: string): boolean => !allowed.includes(key))) invalid();
}
function text(value: string | undefined, maximum: number): string {
  if (typeof value !== 'string' || value.length > maximum) invalid();
  const result = value as string;
  for (let i = 0; i < result.length; i++) {
    const c = result.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF) { const low = result.charCodeAt(++i); if (!(low >= 0xDC00 && low <= 0xDFFF)) invalid(); }
    else if (c >= 0xDC00 && c <= 0xDFFF) invalid();
  }
  return result;
}
function hostname(value: string): boolean {
  if (value.length > 253) return false;
  if (value.startsWith('[') && value.endsWith(']')) {
    const address = value.slice(1, -1);
    if (!/^[0-9a-f:]+$/i.test(address) || address.includes(':::') || address.split('::').length > 2 || (address.startsWith(':') && !address.startsWith('::')) || (address.endsWith(':') && !address.endsWith('::'))) return false;
    const groups = address.split(':').filter((group: string): boolean => group.length > 0);
    return groups.every((group: string): boolean => group.length <= 4) && (address.includes('::') ? groups.length < 8 : groups.length === 8);
  }
  if (/^[0-9.]+$/.test(value)) return value.split('.').length === 4 && value.split('.').every((part: string): boolean => /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255);
  return value.split('.').every((label: string): boolean => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}
function externalURL(args: SystemActionArgs): string {
  keys(args, ['url']); const value = text(args.url, 8192);
  if (/[\s\\\u0000-\u001f\u007f-\u009f]/.test(value) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(value)) invalid();
  const schemeMatch = /^([a-z][a-z0-9+.-]*):[\s\S]+$/i.exec(value);
  if (!schemeMatch) invalid();
  const scheme = schemeMatch[1].toLowerCase();
  if (['javascript', 'vbscript', 'data', 'blob', 'file', 'content', 'intent', 'about'].includes(scheme)) invalid();
  if (scheme === 'http' || scheme === 'https') {
    const match = /^https?:\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?(?:[/?#][\s\S]*)?$/i.exec(value);
    if (!match || !hostname(match[1]) || (match[2] && (Number(match[2]) < 1 || Number(match[2]) > 65535))) invalid();
  }
  return value;
}
function phone(args: SystemActionArgs): string {
  keys(args, ['phoneNumber']); const value = text(args.phoneNumber, 64);
  if (!/^\+?[0-9 ()-]+$/.test(value) || /[\u0000-\u001f\u007f-\u009f]/.test(value)) invalid();
  const number = value.replace(/[ ()-]/g, ''); if (!/^\+?[0-9]{1,20}$/.test(number)) invalid(); return number;
}
function encode(value: string): string { return encodeURIComponent(value).replace(/!/g, '%21').replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\*/g, '%2A'); }
function email(args: SystemActionArgs): string {
  keys(args, ['to', 'subject', 'body']);
  if (!Array.isArray(args.to) || args.to.length < 1 || args.to.length > 20) invalid();
  const recipients = args.to as string[];
  for (const value of recipients) {
    const address = text(value, 254);
    if (/[^\u0021-\u007e]/.test(address)) invalid();
    const match = /^([a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*)@([a-z0-9.-]+)$/i.exec(address);
    if (!match || match[1].length > 64 || !match[2].includes('.') || !hostname(match[2]) || /^[0-9.]+$/.test(match[2])) invalid();
  }
  const query: string[] = [];
  if (args.subject !== undefined) { const subject = text(args.subject, 200); if (/[\u0000-\u001f\u007f-\u009f]/.test(subject)) invalid(); query.push('subject=' + encode(subject)); }
  if (args.body !== undefined) { const body = text(args.body, 10000); if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(body)) invalid(); query.push('body=' + encode(body)); }
  return 'mailto:' + recipients.map((address: string): string => encode(address)).join(',') + (query.length ? '?' + query.join('&') : '');
}
function sms(args: SystemActionArgs): string {
  keys(args, ['to', 'body']);
  if (!Array.isArray(args.to) || args.to.length < 1 || args.to.length > 10) invalid();
  const recipients = args.to as string[];
  for (const value of recipients) if (!/^\+?[0-9]{1,20}$/.test(text(value, 21)) || /[^+0-9]/.test(value)) invalid();
  if (new Set<string>(recipients).size !== recipients.length) invalid();
  let query = '';
  if (args.body !== undefined) {
    const body = text(args.body, 10000);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(body)) invalid();
    query = '?body=' + encode(body);
  }
  return 'sms:' + recipients.join(',') + query;
}

class ScreenState {
  owners: Set<string> = new Set();
  baseline: boolean;
  wrote: boolean = false;
  constructor(baseline: boolean) { this.baseline = baseline; }
}
/** One serial coordinator per process, with independently owned leases per window. */
class ScreenLeases {
  private static states: Map<window.Window, ScreenState> = new Map();
  private static queue: Promise<void> = Promise.resolve();
  static run(task: () => Promise<void>): Promise<void> {
    const result = ScreenLeases.queue.then(task);
    ScreenLeases.queue = result.catch((): void => {}); return result;
  }
  static async set(host: window.Window, token: string, keep: boolean): Promise<void> {
    let state = ScreenLeases.states.get(host);
    if (keep) {
      if (!state) {
        const baseline = host.getWindowProperties().isKeepScreenOn;
        if (typeof baseline !== 'boolean') throw new MizarSystemActionError('UNSUPPORTED', 'Screen state cannot be read reliably.');
        state = new ScreenState(baseline); ScreenLeases.states.set(host, state);
      }
      if (!state.owners.size && !state.baseline) {
        try { await host.setWindowKeepScreenOn(true); state.wrote = true; }
        catch (error) {
          // Preserve a previous successful write's baseline if an earlier
          // restoration failed. A newly failed acquisition owns no OS state.
          if (!state.wrote) ScreenLeases.states.delete(host);
          throw error as Error;
        }
      }
      state.owners.add(token); return;
    }
    if (!state || (!state.owners.has(token) && state.owners.size > 0)) return;
    // Retire ownership before a fallible OS restoration. On failure the empty
    // state retains the baseline, not a ghost owner, for a later retry/lease.
    state.owners.delete(token);
    if (state.owners.size === 0) {
      // The OS exposes a boolean, not write ownership. Same-value outside writes
      // cannot be observed; never restore after an observable outside change.
      if (state.wrote && host.getWindowProperties().isKeepScreenOn === true) await host.setWindowKeepScreenOn(state.baseline);
      ScreenLeases.states.delete(host);
    }
  }
}

class BrightnessState {
  baseline: number;
  last: number;
  owners: Map<string, number> = new Map();
  constructor(value: number) { this.baseline = value; this.last = value; }
}
/** Window-local overrides only. Never writes settings or adopts another broker's owner. */
class BrightnessLeases {
  private static states: Map<window.Window, BrightnessState> = new Map();
  private static queue: Promise<void> = Promise.resolve();
  static run(task: () => Promise<void>): Promise<void> {
    const result = BrightnessLeases.queue.then(task); BrightnessLeases.queue = result.catch((): void => {}); return result;
  }
  static read(host: window.Window): number {
    const value = host.getWindowProperties().brightness;
    if (!Number.isFinite(value) || !(value === -1 || value >= 0 && value <= 1)) throw new MizarSystemActionError('UNSUPPORTED', 'Window brightness cannot be read reliably.');
    return value;
  }
  static async set(host: window.Window, token: string, value: number): Promise<void> {
    const current = BrightnessLeases.read(host); let state = BrightnessLeases.states.get(host);
    if (state && Math.abs(current - state.last) > 0.00001) { BrightnessLeases.states.delete(host); state = undefined; }
    if (!state) state = new BrightnessState(current);
    await host.setWindowBrightness(value);
    state.owners.delete(token); state.owners.set(token, value); state.last = value; BrightnessLeases.states.set(host, state);
  }
  static async restore(host: window.Window, token: string): Promise<void> {
    const state = BrightnessLeases.states.get(host);
    if (!state || !state.owners.has(token)) return;
    // The OS has no write-identity field. Same-value outside writes cannot be
    // observed; any different outside value retires the stale stack entirely.
    const current = BrightnessLeases.read(host);
    if (Math.abs(current - state.last) > 0.00001) { BrightnessLeases.states.delete(host); return; }
    let top: string = '';
    for (const owner of state.owners.keys()) top = owner;
    if (top !== token) { state.owners.delete(token); return; }
    let next = state.baseline;
    for (const owner of state.owners.entries()) if (owner[0] !== token) next = owner[1];
    await host.setWindowBrightness(next); // Keep the exact owner on OS failure for its later cleanup retry.
    state.owners.delete(token); state.last = next;
    if (!state.owners.size) BrightnessLeases.states.delete(host);
  }
  static retire(host: window.Window, token: string, destroyed: boolean): void {
    const state = BrightnessLeases.states.get(host);
    if (!state) return;
    state.owners.delete(token);
    // Retain a live window's baseline journal but not a dead owner. A destroyed
    // window has no brightness to restore and must not be retained globally.
    if (destroyed && !state.owners.size) BrightnessLeases.states.delete(host);
  }
}

function hapticCapabilities(): HapticCapabilities {
  if (typeof vibrator.getVibratorInfoSync !== 'function' || typeof vibrator.startVibration !== 'function') return { platform: 'harmony', hardware: null, intensityControl: false, vibrateShort: false, vibrateLong: false, shortTypes: [], selectionFeedback: false, notificationFeedback: false, notificationTypes: [] };
  const hardware = vibrator.getVibratorInfoSync().some((info: vibrator.VibratorInfo): boolean => info.isLocalVibrator);
  const types: string[] = [];
  if (hardware && typeof vibrator.isSupportEffectSync === 'function') {
    if (vibrator.isSupportEffectSync('haptic.effect.soft')) types.push('light');
    if (vibrator.isSupportEffectSync('haptic.effect.hard')) types.push('medium');
    if (vibrator.isSupportEffectSync('haptic.effect.sharp')) types.push('heavy');
  }
  const notificationTypes: string[] = [];
  let selection = false;
  if (hardware && typeof vibrator.isSupportEffectSync === 'function') {
    selection = vibrator.isSupportEffectSync('haptic.clock.timer');
    for (const type of ['success', 'warning', 'error']) {
      const effect = MizarHapticPolicy.effect('notificationFeedback', type);
      if (effect !== null && vibrator.isSupportEffectSync(effect)) notificationTypes.push(type);
    }
  }
  // Preset categories are vendor-specific effects, not arbitrary amplitude control.
  return { platform: 'harmony', hardware: hardware, intensityControl: false, vibrateShort: types.length > 0, vibrateLong: hardware, shortTypes: types,
    selectionFeedback: selection, notificationFeedback: notificationTypes.length > 0, notificationTypes: notificationTypes };
}

function vibrationCapabilities(): VibrationCapabilities {
  const hardware: boolean | null = hapticCapabilities().hardware;
  const pattern: boolean = hardware === true && typeof vibrator.VibratorPatternBuilder === 'function' && typeof vibrator.isHdHapticSupported === 'function' && vibrator.isHdHapticSupported();
  return { platform: 'harmony', hardware: hardware, pattern: pattern, intensity: pattern, maxSegments: 16, maxDuration: 1000 };
}
function vibrationSegments(args: SystemActionArgs): VibrationSegment[] {
  keys(args, ['segments']);
  if (!Array.isArray(args.segments) || args.segments.length < 1 || args.segments.length > 16) invalid();
  const segments: VibrationSegment[] = args.segments as VibrationSegment[];
  let total: number = 0; let pulse: boolean = false;
  for (const segment of segments) {
    if (!segment || typeof segment !== 'object' || Array.isArray(segment) || Object.keys(segment).some((key: string): boolean => !['duration', 'intensity'].includes(key))
      || typeof segment.duration !== 'number' || !Number.isInteger(segment.duration) || segment.duration < 1 || segment.duration > 1000
      || segment.intensity !== undefined && (typeof segment.intensity !== 'number' || !Number.isFinite(segment.intensity) || segment.intensity < 0 || segment.intensity > 1)) invalid();
    total += segment.duration; pulse = pulse || segment.intensity !== 0;
  }
  if (total > 1000 || !pulse) invalid(); return segments;
}

export class MizarSystemActions {
  static operations: string[] = ['openURL', 'makePhoneCall', 'composeEmail', 'composeSMS', 'openSystemSettings', 'getBatteryInfo', 'setKeepScreenOn', 'getHapticCapabilities', 'vibrateShort', 'vibrateLong', 'vibrate', 'getVibrationCapabilities', 'vibratePattern', 'selectionFeedback', 'notificationFeedback', 'getScreenBrightness', 'setScreenBrightness', 'restoreScreenBrightness'];
  private static sequence: number = 0;
  private context: common.UIAbilityContext;
  private prefix: string;
  private owners: Map<string, window.Window> = new Map();
  private brightnessOwners: Map<string, window.Window> = new Map();
  private generation: number = 0;
  private disposed: boolean = false;
  constructor(context: common.UIAbilityContext) { this.context = context; this.prefix = String(++MizarSystemActions.sequence) + ':'; }
  static handles(action: string): boolean { return MizarSystemActions.operations.includes(action); }
  async invoke(action: string, args: SystemActionArgs): Promise<Object | null> {
    if (this.disposed) throw new MizarSystemActionError('CANCELLED', 'Runtime disposed.');
    try {
      if (action === 'getVibrationCapabilities' || action === 'vibratePattern') {
        const query: boolean = action === 'getVibrationCapabilities';
        if (query) keys(args, []);
        const segments: VibrationSegment[] = query ? [] : vibrationSegments(args);
        const capabilities: VibrationCapabilities = vibrationCapabilities();
        if (query) return capabilities;
        if (!capabilities.pattern) throw new MizarSystemActionError('UNSUPPORTED', 'This device does not support custom vibration patterns.');
        if (AppStorage.get<boolean>('mizarLocationForeground') !== true) throw new MizarSystemActionError('CANCELLED', 'Haptics require a foreground host.');
        const builder: vibrator.VibratorPatternBuilder = new vibrator.VibratorPatternBuilder(); let time: number = 0;
        for (const segment of segments) {
          if (segment.intensity !== 0) {
            if (segment.intensity === undefined) builder.addContinuousEvent(time, segment.duration);
            else { const options: vibrator.ContinuousParam = { intensity: Math.max(1, Math.round(segment.intensity * 100)) }; builder.addContinuousEvent(time, segment.duration, options); }
          }
          time += segment.duration;
        }
        const effect: vibrator.VibrateFromPattern = { type: 'pattern', pattern: builder.build() };
        const generation: number = this.generation;
        await vibrator.startVibration(effect, { usage: 'touch' });
        if (this.disposed || generation !== this.generation) throw new MizarSystemActionError('CANCELLED', 'Haptic owner was released.');
        return null; // One actual pattern request; not simulated sequential time requests.
      }
      if (action === 'selectionFeedback' || action === 'notificationFeedback') {
        if (!MizarHapticPolicy.valid(action, args)) invalid();
        const effect = MizarHapticPolicy.effect(action, args.type);
        const capabilities = hapticCapabilities();
        const supported = action === 'selectionFeedback' ? capabilities.selectionFeedback : capabilities.notificationTypes.includes(args.type as string);
        if (effect === null || capabilities.hardware !== true || !supported) throw new MizarSystemActionError('UNSUPPORTED', 'This device does not support the requested semantic feedback preset.');
        if (AppStorage.get<boolean>('mizarLocationForeground') !== true) throw new MizarSystemActionError('CANCELLED', 'Feedback requires its foreground host.');
        const generation = this.generation;
        await vibrator.startVibration({ type: 'preset', effectId: effect, count: 1 }, { usage: 'touch' });
        if (this.disposed || generation !== this.generation) throw new MizarSystemActionError('CANCELLED', 'Feedback owner was released.');
        return null; // Actual OS acceptance only; hardware/settings may suppress motion.
      }
      if (action === 'getHapticCapabilities' || action === 'vibrateShort' || action === 'vibrateLong' || action === 'vibrate') {
        if (action === 'vibrateShort') { keys(args, ['type']); if (typeof args.type !== 'string' || !['light', 'medium', 'heavy'].includes(args.type)) invalid(); }
        else if (action === 'vibrate') { keys(args, ['duration']); if (typeof args.duration !== 'number' || !Number.isInteger(args.duration) || args.duration < 1 || args.duration > 1000) invalid(); }
        else keys(args, []);
        const capabilities = hapticCapabilities();
        if (action === 'getHapticCapabilities') return capabilities;
        if (capabilities.hardware !== true || (action === 'vibrateShort' && !capabilities.shortTypes.includes(args.type as string))) throw new MizarSystemActionError('UNSUPPORTED', 'This device does not support the requested haptic mode.');
        if (AppStorage.get<boolean>('mizarLocationForeground') !== true) throw new MizarSystemActionError('CANCELLED', 'Haptics require a foreground host.');
        const generation = this.generation;
        if (action === 'vibrateLong' || action === 'vibrate') await vibrator.startVibration({ type: 'time', duration: action === 'vibrate' ? args.duration as number : 400 }, { usage: 'touch' });
        else await vibrator.startVibration({ type: 'preset', effectId: args.type === 'light' ? 'haptic.effect.soft' : args.type === 'heavy' ? 'haptic.effect.sharp' : 'haptic.effect.hard', count: 1 }, { usage: 'touch' });
        if (this.disposed || generation !== this.generation) throw new MizarSystemActionError('CANCELLED', 'Haptic owner was released.');
        return null; // OS acceptance, not proof that policy/hardware produced a physical effect.
      }
      if (action === 'getScreenBrightness' || action === 'setScreenBrightness' || action === 'restoreScreenBrightness') {
        if (action === 'getScreenBrightness') {
          keys(args, []); const host = AppStorage.get<window.Window>('mizarMainWindow');
          if (!host) throw new MizarSystemActionError('UNSUPPORTED', 'Host window unavailable.');
          const value = BrightnessLeases.read(host);
          const result: BrightnessInfo = { value: value === -1 ? null : value, scope: 'window', mode: value === -1 ? 'system' : 'application' }; return result;
        }
        const set = action === 'setScreenBrightness'; keys(args, set ? ['value', 'ownerId'] : ['ownerId']);
        const owner = text(args.ownerId, 160);
        if (!owner.length || /[\u0000-\u001f\u007f-\u009f]/.test(owner) || (set && (typeof args.value !== 'number' || !Number.isFinite(args.value) || args.value < 0 || args.value > 1))) invalid();
        const generation = this.generation;
        await BrightnessLeases.run(async (): Promise<void> => {
          if (this.disposed || generation !== this.generation) throw new MizarSystemActionError('CANCELLED', 'Brightness owner was released.');
          if (set && AppStorage.get<boolean>('mizarLocationForeground') !== true) throw new MizarSystemActionError('CANCELLED', 'Brightness changes require a foreground host.');
          const host = set ? AppStorage.get<window.Window>('mizarMainWindow') : this.brightnessOwners.get(owner);
          if (!host) { if (set) throw new MizarSystemActionError('UNSUPPORTED', 'Host window unavailable.'); return; }
          const previous = this.brightnessOwners.get(owner);
          if (set && previous && previous !== host) { await BrightnessLeases.restore(previous, this.prefix + owner); this.brightnessOwners.delete(owner); }
          if (set) { await BrightnessLeases.set(host, this.prefix + owner, args.value as number); this.brightnessOwners.set(owner, host); }
          else { await BrightnessLeases.restore(host, this.prefix + owner); this.brightnessOwners.delete(owner); }
        });
        if (this.disposed || generation !== this.generation) throw new MizarSystemActionError('CANCELLED', 'Brightness owner was released.');
        return null;
      }
      if (action === 'setKeepScreenOn') {
        keys(args, ['keepScreenOn', 'ownerId']); const owner = text(args.ownerId, 160);
        if (!owner.length || /[\u0000-\u001f\u007f-\u009f]/.test(owner) || typeof args.keepScreenOn !== 'boolean') invalid();
        const keep = args.keepScreenOn as boolean; const generation = this.generation;
        await ScreenLeases.run(async (): Promise<void> => {
          if (this.disposed || generation !== this.generation) throw new MizarSystemActionError('CANCELLED', 'Screen lease owner was released.');
          if (keep && AppStorage.get<boolean>('mizarLocationForeground') !== true) throw new MizarSystemActionError('CANCELLED', 'Screen leases require a foreground host.');
          const host = keep ? AppStorage.get<window.Window>('mizarMainWindow') : this.owners.get(owner);
          if (!host) { if (keep) throw new MizarSystemActionError('UNSUPPORTED', 'Host window unavailable.'); return; }
          await ScreenLeases.set(host, this.prefix + owner, keep);
          if (keep) this.owners.set(owner, host); else this.owners.delete(owner);
        });
        if (this.disposed || generation !== this.generation) throw new MizarSystemActionError('CANCELLED', 'Screen lease owner was released.');
        return null;
      }
      if (action === 'getBatteryInfo') {
        keys(args, []); const level = batteryInfo.batterySOC; const state = batteryInfo.chargingStatus;
        const present = batteryInfo.isBatteryPresent;
        const info: BatteryInfo = { level: present && Number.isFinite(level) && level >= 0 && level <= 100 ? level / 100 : null,
          isCharging: !present ? null : state === batteryInfo.BatteryChargeState.ENABLE || state === batteryInfo.BatteryChargeState.FULL ? true : state === batteryInfo.BatteryChargeState.DISABLE ? false : null };
        return info;
      }
      // OpenLink 统一交给系统匹配 App Link 和自定义协议，不固定目标应用或改写 query。
      if (action === 'openURL') await this.context.openLink(externalURL(args));
      else if (action === 'makePhoneCall') {
        const number = phone(args);
        if (!call.hasVoiceCapability()) throw new MizarSystemActionError('UNSUPPORTED', 'This device does not provide voice calling.');
        await call.makeCall(this.context, number);
      } else if (action === 'composeEmail') await this.context.startAbility({ action: 'ohos.want.action.sendToData', uri: email(args) });
      else if (action === 'composeSMS') {
        const uri = sms(args);
        if (AppStorage.get<boolean>('mizarLocationForeground') !== true) throw new MizarSystemActionError('CANCELLED', 'SMS composition requires a foreground host.');
        // Official SMS protocol handoff. Resolve a system handler, not a guessed
        // OEM bundle and never sendShortMessage/SEND_MESSAGES. ACK means opened.
        await this.context.startAbility({ action: 'ohos.want.action.viewData', uri: uri });
      }
      else if (action === 'openSystemSettings') {
        keys(args, ['section']); const section = args.section;
        if (typeof section !== 'string' || !['app', 'wifi', 'wireless', 'location', 'security', 'lock-password', 'bluetooth', 'data-roaming',
          'date', 'display', 'notifications', 'sound', 'storage', 'battery-optimization', 'nfc', 'device',
          'vpn', 'accessibility', 'development', 'hotspot'].includes(section)) invalid();
        // Official system-app-startup.md explicitly says unlisted settings
        // pages are unsupported; do not carry old guessed URI/fallback rules.
        // application_info_entry resolves the app detail from pushParams;
        // bundleName as a parameter opens the applications list instead.
        if (section === 'app') await this.context.startAbility({ bundleName: 'com.huawei.hmos.settings', abilityName: 'com.huawei.hmos.settings.MainAbility', uri: 'application_info_entry', parameters: { pushParams: bundleManager.getBundleInfoForSelfSync(0).name } });
        else if (section === 'wifi') {
          if (!await settings.openNetworkManagerSettings(this.context)) throw new MizarSystemActionError('UNSUPPORTED', 'WLAN settings could not be opened.');
        } else if (section === 'notifications') await notificationManager.openNotificationSettings(this.context);
        else throw new MizarSystemActionError('UNSUPPORTED', 'This settings section has no verified public entry on this host.');
        if (this.disposed) throw new MizarSystemActionError('CANCELLED', 'Runtime disposed.');
        const result: Opened = { opened: true, section: section }; return result;
      } else throw new MizarSystemActionError('UNSUPPORTED', 'Unknown system action.');
      if (this.disposed) throw new MizarSystemActionError('CANCELLED', 'Runtime disposed.');
      const result: Opened = { opened: true }; return result;
    } catch (error) {
      if (error instanceof MizarSystemActionError) throw error;
      const code = (error as BusinessError).code;
      if (code === 16000001 || code === 16000019 || code === 801) throw new MizarSystemActionError('UNSUPPORTED', 'No available system handler.');
      if (code === 201 || code === 16000005) throw new MizarSystemActionError('PERMISSION_DENIED', 'System access was denied.');
      throw new MizarSystemActionError('SYSTEM_ERROR', 'System operation failed.');
    }
  }
  releaseScreen(): void {
    this.generation++;
    BrightnessLeases.run(async (): Promise<void> => {
      for (const entry of this.brightnessOwners.entries()) {
        try { await BrightnessLeases.restore(entry[1], this.prefix + entry[0]); this.brightnessOwners.delete(entry[0]); }
        catch (error) { BrightnessLeases.retire(entry[1], this.prefix + entry[0], (error as BusinessError).code === 1300002); this.brightnessOwners.delete(entry[0]); }
      }
    }).catch((): void => {});
    ScreenLeases.run(async (): Promise<void> => {
      for (const entry of this.owners.entries()) {
        try { await ScreenLeases.set(entry[1], this.prefix + entry[0], false); }
        catch (_) { /* Keep the zero-owner baseline for the next OS retry. */ }
        finally { this.owners.delete(entry[0]); }
      }
    }).catch((): void => { /* Window destruction can invalidate its restoration API. */ });
  }
  dispose(): void { this.disposed = true; this.releaseScreen(); }
}
