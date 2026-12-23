import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { SensorPageOwner } from './physical-sensors.ts';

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
export function createScreenPrivacyAPI(port: ScreenPrivacyPort | undefined, assertActive: () => void, ownerSource?: () => SensorPageOwner | undefined) {
  let disposed = false, next = 0; const runtimeOwner = {}, listeners = new Set<() => Promise<void>>(), masks = new Map<object, { owner:SensorPageOwner|undefined; stop(): Promise<void>; set(enabled: boolean): Promise<BackgroundPrivacyMaskReceipt> }>();
  const prefix = `privacy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const active = () => { assertActive(); if (disposed) throw fail('CANCELLED'); };
  async function capabilities() { active(); await port?.prepare?.(); active(); if (!port?.getScreenPrivacyCapabilities || port.available && !port.available()) return unavailableScreenPrivacyCapabilities(); const result = screenPrivacyCapabilities(await port.getScreenPrivacyCapabilities()); active(); return result; }
  async function subscribe(kind: 'screenshot' | 'capture', listener: (event: UserScreenshotEvent | ScreenCaptureEvent) => void | Promise<void>): Promise<() => Promise<void>> {
    active(); if (typeof listener !== 'function') throw fail('INVALID_ARGUMENT'); const owner = ownerSource?.(); if (owner && !owner.active()) throw fail('CANCELLED'); if (listeners.size >= 32) throw fail('RESOURCE_EXHAUSTED');
    let stopped = false, offOwner: (() => void) | undefined, physicalStop: (() => Promise<void>) | undefined, starting: Promise<void> = Promise.resolve(), stopping: Promise<void> | undefined, busy = false, latest: UserScreenshotEvent | ScreenCaptureEvent | undefined;
    const deliver = (event: UserScreenshotEvent | ScreenCaptureEvent) => { if (stopped || disposed || owner && !owner.active()) return; if (busy) { latest = event; return; } busy = true; let work: void | Promise<void>; try { work = listener(event); } catch { work = undefined; } void Promise.resolve(work).catch(() => {}).finally(() => { busy = false; const pending = latest; latest = undefined; if (pending) deliver(pending); }); };
    const stop = () => { stopped = true; latest = undefined; offOwner?.(); offOwner = undefined; if (stopping) return stopping; stopping = Promise.resolve().then(async () => { await starting.catch(() => {}); await physicalStop?.(); listeners.delete(stop); }).catch(error => { stopping = undefined; throw error; }); return stopping; };
    listeners.add(stop); offOwner = owner?.onRetire(() => { void stop().catch(() => {}); });
    starting = Promise.resolve().then(async () => { const caps = await capabilities(); if (stopped || owner && !owner.active()) throw fail('CANCELLED'); if (!(kind === 'screenshot' ? caps.screenshotEvents : caps.captureEvents) || !port?.subscribeScreenPrivacy) throw fail('UNSUPPORTED'); physicalStop = await port.subscribeScreenPrivacy(kind, raw => { try { const event = screenPrivacyEvent(raw); if (event.kind === kind && event.source === caps.source) deliver(event); } catch {} }); if (stopped || disposed || owner && !owner.active()) throw fail('CANCELLED'); });
    try { await starting; return stop; } catch (error) { void stop().catch(() => {}); throw error; }
  }
  return {
    getScreenPrivacyCapabilities: capabilities,
    async getScreenCaptureState(): Promise<ScreenCaptureState> { const caps = await capabilities(); if (!caps.captureState || !port?.getScreenCaptureState) throw fail('UNSUPPORTED'); const state = screenCaptureState(await port.getScreenCaptureState()); active(); if (state.source !== caps.source) throw fail('SYSTEM_ERROR'); return state; },
    onUserScreenshot: (listener: (event: UserScreenshotEvent) => void | Promise<void>) => subscribe('screenshot', listener as (event: UserScreenshotEvent | ScreenCaptureEvent) => void | Promise<void>),
    onScreenCaptureStateChange: (listener: (event: ScreenCaptureEvent) => void | Promise<void>) => subscribe('capture', listener as (event: UserScreenshotEvent | ScreenCaptureEvent) => void | Promise<void>),
    async setBackgroundPrivacyMask(input: BackgroundPrivacyMaskOptions): Promise<BackgroundPrivacyMaskReceipt> {
      active(); const options = backgroundPrivacyMaskOptions(input), owner = ownerSource?.();let key:object=owner??runtimeOwner;
      // The navigation factory returns a fresh owner snapshot on each call.
      // Reuse the still-active current-page lease, not object identity; otherwise
      // an off toggle would disable a new lease and leave the old mask enabled.
      if(owner)for(const [candidate,record]of masks)if(record.owner?.active()){key=candidate;break;}
      if (owner && !owner.active()) throw fail('CANCELLED'); const caps = await capabilities(); if (!caps.backgroundMask || !port?.configureBackgroundPrivacyMask) throw fail('UNSUPPORTED'); active(); if (owner && !owner.active()) throw fail('CANCELLED');
      let lease = masks.get(key); if (!lease) { if (masks.size >= 16) throw fail('RESOURCE_EXHAUSTED'); const ownerId = `${prefix}-${++next}`; let closed = false, queue = Promise.resolve(), offOwner: (() => void) | undefined;
        const configure = (enabled: boolean) => { const request = queue.then(async () => backgroundPrivacyMaskReceipt(await port.configureBackgroundPrivacyMask!({ ownerId, enabled }), enabled)); queue = request.then(() => {}, () => {}); return request; };
        const record = { owner,set(enabled: boolean) { if (closed) return Promise.reject(fail('CANCELLED')); const work = configure(enabled); return work.then(receipt => { if (closed || disposed || owner && !owner.active()) throw fail('CANCELLED'); return receipt; }); }, stop() { closed = true; offOwner?.(); offOwner = undefined; return configure(false).then(() => { if (masks.get(key) === record) masks.delete(key); }); } }; lease = record; masks.set(key, record); offOwner = owner?.onRetire(() => { void record.stop().catch(() => {}); });
      }
      return lease.set(options.enabled);
    },
    dispose() { if (disposed) return; disposed = true; for (const stop of [...listeners]) void stop().catch(() => {}); for (const lease of [...masks.values()]) void lease.stop().catch(() => {}); },
  };
}
export type ScreenPrivacyAPI = Omit<ReturnType<typeof createScreenPrivacyAPI>, 'dispose'>;
