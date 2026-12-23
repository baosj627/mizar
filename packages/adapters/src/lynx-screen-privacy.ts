import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { screenPrivacyCapabilities, screenPrivacyEvent, screenCaptureState, backgroundPrivacyMaskReceipt, unavailableScreenPrivacyCapabilities } from '../../core/src/screen-privacy.ts';
import type { ScreenPrivacyPort, ScreenPrivacyCapabilities } from '../../core/src/screen-privacy.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
export const screenPrivacyNativeOperations = ['getScreenPrivacyCapabilities', 'getScreenCaptureState', 'startScreenPrivacyListener', 'stopScreenPrivacyListener', 'configureBackgroundPrivacyMask'] as const;
export function createLynxScreenPrivacy(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<void>, operations: Set<string>): ScreenPrivacyPort & { getCapabilitiesSnapshot(): ScreenPrivacyCapabilities; dispose(): void } {
  const caller = bridge ? createBridgeCaller(bridge, 10000) : undefined, records = new Set<{ stop(): Promise<void> }>(), masks = new Set<string>(); let disposed = false, sequence = 0;
  const prefix = `screen-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let snapshot: ScreenPrivacyCapabilities = unavailableScreenPrivacyCapabilities();
  const available = () => !disposed && !!caller && !!events?.addListener && !!events.removeListener && screenPrivacyNativeOperations.every(name => operations.has(name));
  const invoke = (action: string, input: object) => caller!.call('invoke', [action, JSON.stringify(input)], 10000);
  return {
    prepare: () => ready, available,
    getCapabilitiesSnapshot: () => available() ? snapshot : unavailableScreenPrivacyCapabilities(),
    async getScreenPrivacyCapabilities() { await ready; if (!available()) return unavailableScreenPrivacyCapabilities(); snapshot = screenPrivacyCapabilities(await invoke('getScreenPrivacyCapabilities', {})); return snapshot; },
    async getScreenCaptureState() { await ready; if (!available()) throw new MizarError('UNSUPPORTED', 'No declared screen capture state'); return screenCaptureState(await invoke('getScreenCaptureState', {})); },
    async subscribeScreenPrivacy(kind, publish) {
      await ready; if (!available()) throw new MizarError('UNSUPPORTED', 'No declared screen privacy events'); if (records.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Screen privacy listener quota reached');
      const subscriptionId = `${prefix}-${++sequence}`; let stopped = false, starting: Promise<unknown> = Promise.resolve(), stopping: Promise<void> | undefined;
      const receive = (value?: unknown) => { if (disposed || stopped) return; try { if (Array.isArray(value)) value = Object.getOwnPropertyDescriptor(value, '0')?.value; const raw = sandboxFields(value, ['subscriptionId', 'event']); if (raw.subscriptionId === subscriptionId) { const event = screenPrivacyEvent(raw.event); if (event.kind === kind) publish(event); } } catch {} };
      const record = { stop() { stopped = true; if (stopping) return stopping; stopping = Promise.resolve().then(async () => { await starting.catch(() => {}); if (await invoke('stopScreenPrivacyListener', { subscriptionId }) !== null) throw new MizarError('SYSTEM_ERROR', 'Screen privacy listener removal failed'); events!.removeListener('MizarScreenPrivacyEvent', receive); records.delete(record); }).catch(error => { stopping = undefined; throw error; }); return stopping; } };
      records.add(record); events!.addListener('MizarScreenPrivacyEvent', receive); starting = invoke('startScreenPrivacyListener', { subscriptionId, kind });
      try { if (await starting !== null) throw new MizarError('SYSTEM_ERROR', 'Screen privacy listener was not acknowledged'); if (disposed) throw new MizarError('CANCELLED', 'Screen privacy owner retired'); return () => record.stop(); } catch (error) { void record.stop().catch(() => {}); throw error; }
    },
    async configureBackgroundPrivacyMask(input) { await ready; if (!available()) throw new MizarError('UNSUPPORTED', 'No declared background privacy mask'); if (!masks.has(input.ownerId) && input.enabled && masks.size >= 16) throw new MizarError('RESOURCE_EXHAUSTED', 'Background privacy owner quota reached'); if (input.enabled) masks.add(input.ownerId); const result = backgroundPrivacyMaskReceipt(await invoke('configureBackgroundPrivacyMask', input), input.enabled); if (!input.enabled) masks.delete(input.ownerId); return result; },
    dispose() { if (disposed) return; for (const record of [...records]) void record.stop().catch(() => {}); for (const ownerId of masks) void invoke('configureBackgroundPrivacyMask', { ownerId, enabled: false }).then(raw => { backgroundPrivacyMaskReceipt(raw, false); masks.delete(ownerId); }).catch(() => {}); disposed = true; },
  };
}
