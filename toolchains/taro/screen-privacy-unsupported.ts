// Taro-only: this App protocol has no current official provider here.
// Keep the original scalar validators/exports. No native calls, listeners or permissions.
import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
import type { SensorPageOwner } from '../../packages/core/src/physical-sensors.ts';

export type ScreenPrivacySource = 'android-window' | 'ios-uikit' | 'harmony-window';
export type ScreenshotScope = 'activity' | 'application' | 'focused-window';
export type CaptureScope = 'application-recording' | 'owned-screen' | 'display';
export interface ScreenPrivacyCapabilities { source: ScreenPrivacySource | null; screenshotEvents: boolean; captureState: boolean; captureEvents: boolean; backgroundMask: boolean; screenshotScope: ScreenshotScope | null; captureScope: CaptureScope | null; captureIncludesMirroring: boolean; screenshotPrevention: false }
export interface ScreenCaptureState { source: ScreenPrivacySource; captured: boolean; scope: CaptureScope; includesMirroring: boolean }
export interface UserScreenshotEvent { kind: 'screenshot'; source: ScreenPrivacySource; scope: ScreenshotScope }
export interface ScreenCaptureEvent extends ScreenCaptureState { kind: 'capture' }
export interface BackgroundPrivacyMaskOptions { enabled: boolean }
export interface BackgroundPrivacyMaskReceipt { configured: true; enabled: boolean; source: ScreenPrivacySource; behavior: 'background-overlay' | 'background-privacy-window'; screenshotPrevention: false }
export interface ScreenPrivacyPort { prepare?(): Promise<void>; available?(): boolean; getScreenPrivacyCapabilities?(): Promise<unknown>; getScreenCaptureState?(): Promise<unknown>; subscribeScreenPrivacy?(kind: 'screenshot' | 'capture', publish: (event: unknown) => void): Promise<() => Promise<void>>; configureBackgroundPrivacyMask?(options: { ownerId: string; enabled: boolean }): Promise<unknown> }
export const screenPrivacyOperations = ['getScreenPrivacyCapabilities', 'getScreenCaptureState', 'onUserScreenshot', 'onScreenCaptureStateChange', 'setBackgroundPrivacyMask'] as const;
const fail = (code: MizarError['code']) => new MizarError(code, 'Screen privacy operation did not complete');
const fields = (input: unknown, allowed: string[], code: MizarError['code'] = 'SYSTEM_ERROR') => { try { return sandboxFields(input, allowed); } catch { throw fail(code); } };
const sources = ['android-window', 'ios-uikit', 'harmony-window'];
function mapping(source: unknown) { return source === 'android-window' ? { screenshot: 'activity', capture: 'application-recording', mirror: false, behavior: 'background-overlay' } : source === 'ios-uikit' ? { screenshot: 'application', capture: 'owned-screen', mirror: true, behavior: 'background-overlay' } : source === 'harmony-window' ? { screenshot: 'focused-window', capture: 'display', mirror: true, behavior: 'background-privacy-window' } : undefined; }
export const unavailableScreenPrivacyCapabilities = (): ScreenPrivacyCapabilities => ({ source: null, screenshotEvents: false, captureState: false, captureEvents: false, backgroundMask: false, screenshotScope: null, captureScope: null, captureIncludesMirroring: false, screenshotPrevention: false });
export function screenPrivacyCapabilities(input: unknown): ScreenPrivacyCapabilities {
  const raw = fields(input, ['source', 'screenshotEvents', 'captureState', 'captureEvents', 'backgroundMask', 'screenshotScope', 'captureScope', 'captureIncludesMirroring', 'screenshotPrevention']);
  if (raw.source === null) { const absent = unavailableScreenPrivacyCapabilities(); if (Object.keys(absent).some(key => raw[key] !== absent[key as keyof ScreenPrivacyCapabilities])) throw fail('SYSTEM_ERROR'); return Object.freeze(absent); }
  const expected = mapping(raw.source); if (!expected || ['screenshotEvents', 'captureState', 'captureEvents', 'backgroundMask'].some(key => typeof raw[key] !== 'boolean') || raw.captureState !== raw.captureEvents || raw.screenshotScope !== (raw.screenshotEvents ? expected.screenshot : null) || raw.captureScope !== (raw.captureState ? expected.capture : null) || raw.captureIncludesMirroring !== (raw.captureState && expected.mirror) || raw.screenshotPrevention !== false) throw fail('SYSTEM_ERROR');
  return Object.freeze(raw) as unknown as ScreenPrivacyCapabilities;
}
export function screenCaptureState(input: unknown): ScreenCaptureState { const raw = fields(input, ['source', 'captured', 'scope', 'includesMirroring']), expected = mapping(raw.source); if (!expected || typeof raw.captured !== 'boolean' || raw.scope !== expected.capture || raw.includesMirroring !== expected.mirror) throw fail('SYSTEM_ERROR'); return Object.freeze(raw) as unknown as ScreenCaptureState; }
export function screenPrivacyEvent(input: unknown): UserScreenshotEvent | ScreenCaptureEvent {
  const descriptor = input && typeof input === 'object' ? Object.getOwnPropertyDescriptor(input, 'kind') : undefined;
  if (descriptor?.value === 'screenshot') { const raw = fields(input, ['kind', 'source', 'scope']); if (raw.scope !== mapping(raw.source)?.screenshot || !sources.includes(String(raw.source))) throw fail('SYSTEM_ERROR'); return Object.freeze(raw) as unknown as UserScreenshotEvent; }
  const raw = fields(input, ['kind', 'source', 'captured', 'scope', 'includesMirroring']); if (raw.kind !== 'capture') throw fail('SYSTEM_ERROR'); const { kind: _kind, ...state } = raw; return Object.freeze({ kind: 'capture', ...screenCaptureState(state) });
}
export function backgroundPrivacyMaskOptions(input: unknown): BackgroundPrivacyMaskOptions { const raw = fields(input, ['enabled'], 'INVALID_ARGUMENT'); if (typeof raw.enabled !== 'boolean') throw fail('INVALID_ARGUMENT'); return Object.freeze({ enabled: raw.enabled }); }
export function backgroundPrivacyMaskReceipt(input: unknown, enabled: boolean): BackgroundPrivacyMaskReceipt { const raw = fields(input, ['configured', 'enabled', 'source', 'behavior', 'screenshotPrevention']); if (raw.configured !== true || raw.enabled !== enabled || raw.behavior !== mapping(raw.source)?.behavior || !sources.includes(String(raw.source)) || raw.screenshotPrevention !== false) throw fail('SYSTEM_ERROR'); return Object.freeze(raw) as unknown as BackgroundPrivacyMaskReceipt; }

/** OS events only, no gallery polling or private capture identity. Each listener
 * and mask lease belongs to the caller's current page; retirement removes it. */
export function createScreenPrivacyAPI(_port: ScreenPrivacyPort | undefined, assertActive: () => void, ownerSource?: () => SensorPageOwner | undefined) {
  let disposed = false; const active = () => { assertActive(); if (disposed) throw fail('CANCELLED'); };
  const subscribe = async (listener: unknown): Promise<() => Promise<void>> => { active(); if (typeof listener !== 'function') throw fail('INVALID_ARGUMENT'); const owner = ownerSource?.(); if (owner && !owner.active()) throw fail('CANCELLED'); throw fail('UNSUPPORTED'); };
  return { async getScreenPrivacyCapabilities(): Promise<ScreenPrivacyCapabilities> { active(); return unavailableScreenPrivacyCapabilities(); },
    async getScreenCaptureState(): Promise<ScreenCaptureState> { active(); throw fail('UNSUPPORTED'); },
    onUserScreenshot: (listener: (event: UserScreenshotEvent) => void | Promise<void>) => subscribe(listener),
    onScreenCaptureStateChange: (listener: (event: ScreenCaptureEvent) => void | Promise<void>) => subscribe(listener),
    async setBackgroundPrivacyMask(input: BackgroundPrivacyMaskOptions): Promise<BackgroundPrivacyMaskReceipt> { active(); backgroundPrivacyMaskOptions(input); const owner = ownerSource?.(); if (owner && !owner.active()) throw fail('CANCELLED'); throw fail('UNSUPPORTED'); },
    dispose() { disposed = true; } };
}
export type ScreenPrivacyAPI = Omit<ReturnType<typeof createScreenPrivacyAPI>, 'dispose'>;

