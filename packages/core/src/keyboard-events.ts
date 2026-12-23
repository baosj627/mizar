import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { createObservedSnapshotAPI } from './observed-snapshot.ts';
import type { KeyboardInfo } from './types.ts';
export interface KeyboardEventsAPI { onKeyboardHeightChange(listener: (info: KeyboardInfo) => void | Promise<void>): Promise<() => void> }
export interface KeyboardEventsPort { subscribeKeyboard?(publish: (info: KeyboardInfo) => void): Promise<() => void> | (() => void) }
export function validateKeyboardEvent(value: unknown): KeyboardInfo {
  let raw: Record<string, unknown>; try { raw = sandboxFields(value, ['height', 'duration', 'viewportResized']); } catch { throw new MizarError('SYSTEM_ERROR', 'Invalid keyboard event fields'); }
  if (typeof raw.height !== 'number' || !Number.isFinite(raw.height) || raw.height < 0 || raw.height > 100000 || typeof raw.duration !== 'number' || !Number.isFinite(raw.duration) || raw.duration < 0 || raw.duration > 600000 || typeof raw.viewportResized !== 'boolean') throw new MizarError('SYSTEM_ERROR', 'Invalid keyboard event dimensions');
  return { height: raw.height, duration: raw.duration, viewportResized: raw.viewportResized };
}
export function createKeyboardEventsAPI(port: KeyboardEventsPort | undefined): KeyboardEventsAPI & { dispose(): void } {
  const observed = createObservedSnapshotAPI({ name: 'Keyboard', operation: 'onKeyboardHeightChange', subscribe: port?.subscribeKeyboard?.bind(port),
    validate: validateKeyboardEvent, key: value => `${value.height}:${value.duration}:${value.viewportResized}`, maxListeners: 64, readInitial: false });
  // A real source may replay its observed snapshot. An unobserved keyboard is
  // unknown, not height zero; registering a listener must not query or open it.
  return { onKeyboardHeightChange: observed.subscribe, dispose: observed.dispose };
}
