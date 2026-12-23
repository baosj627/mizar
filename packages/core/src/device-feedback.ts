import { MizarError } from './errors.ts';
import { validateVibrateShort, validateVibration, validateScreenBrightness, validateFeedbackNoArgs, validateNotificationFeedback, validateHapticCapabilities } from './haptic-validation.mjs';
import type { MizarAdapter, MizarErrorCode } from './types.ts';
export type HapticType = 'light' | 'medium' | 'heavy';
export type NotificationFeedbackType = 'success' | 'warning' | 'error';
export interface VibrateOptions {
  /** One foreground request, integer milliseconds within 1..1000. */
  duration: number;
}
export interface HapticCapabilities {
  platform: 'android' | 'ios' | 'harmony' | 'web' | 'mp-weixin' | 'mp-alipay';
  vibrateShort: boolean; vibrateLong: boolean; shortTypes: HapticType[];
  /** Semantic style/amplitude control, not a measured physical intensity. */
  intensityControl: boolean; hardware: boolean | null;
  selectionFeedback: boolean; notificationFeedback: boolean; notificationTypes: NotificationFeedbackType[];
}
export interface ScreenBrightnessInfo {
  /** null means system/automatic mode did not provide a reliable effective value. */
  value: number | null; scope: 'window' | 'screen'; mode: 'application' | 'system';
}
export interface DeviceFeedbackAPI {
  getHapticCapabilities(): Promise<HapticCapabilities>;
  vibrateShort(options?: { type?: HapticType }): Promise<void>;
  /** One bounded request, not a pattern/amplitude API or physical-effect proof. */
  vibrate(options: VibrateOptions): Promise<void>;
  /** Bounded 400ms request. An OS acknowledgement is not proof of physical vibration. */
  vibrateLong(): Promise<void>;
  /** Requests native semantic selection feedback; not an impact vibration alias. */
  selectionFeedback(): Promise<void>;
  notificationFeedback(options: { type: NotificationFeedbackType }): Promise<void>;
  getScreenBrightness(): Promise<ScreenBrightnessInfo>;
  setScreenBrightness(options: { value: number }): Promise<void>;
  /** Releases this runtime's override, not another runtime's lease. */
  restoreScreenBrightness(): Promise<void>;
}
export const deviceFeedbackOperations = ['getHapticCapabilities', 'vibrateShort', 'vibrateLong', 'vibrate', 'selectionFeedback', 'notificationFeedback', 'getScreenBrightness', 'setScreenBrightness', 'restoreScreenBrightness'] as const;
export function isFeedbackDeclared(adapter: MizarAdapter | undefined, operation: 'selectionFeedback' | 'notificationFeedback' | 'vibrate', operations: object | undefined): boolean {
  const descriptor = operations && Object.getOwnPropertyDescriptor(operations, operation);
  return typeof adapter?.[operation] === 'function' && !!descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') && descriptor.value === true;
}
export function createDeviceFeedbackAPI(adapter: MizarAdapter | undefined, run: <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>, onCapabilities?: (value: HapticCapabilities) => void): DeviceFeedbackAPI {
  async function call(operation: typeof deviceFeedbackOperations[number], input?: unknown) {
    const method = adapter?.[operation];
    if (typeof method !== 'function') throw new MizarError('UNSUPPORTED', `${operation} is unavailable`, { operation });
    return (method as (input?: unknown) => Promise<unknown>).call(adapter, input);
  }
  const voidCall = async (operation: typeof deviceFeedbackOperations[number], input?: unknown) => {
    const result = await call(operation, input);
    if (result !== undefined && result !== null) throw new MizarError('SYSTEM_ERROR', `Invalid ${operation} acknowledgement`, { operation });
  };
  const snapshot = <T>(validate: (input: unknown) => T, input: unknown): T => {
    try { return validate(input); }
    catch { throw new MizarError('INVALID_ARGUMENT', 'Invalid device feedback options'); }
  };
  const semanticDeclared = (operation: 'selectionFeedback' | 'notificationFeedback' | 'vibrate') => {
    const operations = adapter?.getCapabilities?.().operations;
    return isFeedbackDeclared(adapter, operation, operations);
  };
  async function semanticCall(operation: 'selectionFeedback' | 'notificationFeedback' | 'vibrate', validate: (input: unknown) => unknown, input?: unknown): Promise<void> {
    const options = snapshot(validate, input);
    return run(operation, 'SYSTEM_ERROR', () => {
      if (!semanticDeclared(operation)) throw new MizarError('UNSUPPORTED', `${operation} is not declared by this runtime`, { operation });
      return voidCall(operation, options);
    });
  }
  return {
    getHapticCapabilities: () => run('getHapticCapabilities', 'SYSTEM_ERROR', async () => {
      const raw = await call('getHapticCapabilities');
      let result: HapticCapabilities;
      try { result = validateHapticCapabilities(raw, { selectionFeedback: semanticDeclared('selectionFeedback'), notificationFeedback: semanticDeclared('notificationFeedback') }); }
      catch { throw new MizarError('SYSTEM_ERROR', 'Invalid haptic capability receipt', { operation: 'getHapticCapabilities' }); }
      // Bootstrap cache gets an independent validated snapshot. It cannot alter
      // the public receipt and is not a physical-feedback execution proof.
      try { onCapabilities?.({ ...result, shortTypes: [...result.shortTypes], notificationTypes: [...result.notificationTypes] }); }
      catch { /* Metadata observers cannot rewrite the valid actual receipt. */ }
      return result;
    }),
    async vibrateShort(input = {}) {
      const options = snapshot(validateVibrateShort, input);
      return run('vibrateShort', 'SYSTEM_ERROR', () => voidCall('vibrateShort', options));
    },
    vibrate: input => semanticCall('vibrate', validateVibration, input),
    vibrateLong: () => run('vibrateLong', 'SYSTEM_ERROR', () => voidCall('vibrateLong')),
    selectionFeedback: (input?: unknown) => semanticCall('selectionFeedback', validateFeedbackNoArgs, input),
    notificationFeedback: input => semanticCall('notificationFeedback', validateNotificationFeedback, input),
    getScreenBrightness: () => run('getScreenBrightness', 'SYSTEM_ERROR', async () => {
      const result = await call('getScreenBrightness') as ScreenBrightnessInfo | undefined;
      if (!result || !['window', 'screen'].includes(result.scope) || !['application', 'system'].includes(result.mode)
          || !(result.value === null || typeof result.value === 'number' && Number.isFinite(result.value) && result.value >= 0 && result.value <= 1)
          || result.mode === 'application' && result.value === null) throw new MizarError('SYSTEM_ERROR', 'Invalid brightness receipt');
      return { value: result.value, scope: result.scope, mode: result.mode };
    }),
    async setScreenBrightness(input) {
      const options = snapshot(validateScreenBrightness, input);
      return run('setScreenBrightness', 'SYSTEM_ERROR', () => voidCall('setScreenBrightness', options));
    },
    restoreScreenBrightness: () => run('restoreScreenBrightness', 'SYSTEM_ERROR', () => voidCall('restoreScreenBrightness')),
  };
}
