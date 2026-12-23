import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import type { MizarAdapter, MizarErrorCode } from './types.ts';

export interface AccessibilityInfo {
  /** Exact OS reader state only; spoken services/touch guidance are separate. */
  screenReaderEnabled: boolean | null;
  accessibilityEnabled: boolean | null;
  touchExplorationEnabled: boolean | null;
  spokenFeedbackEnabled: boolean | null;
  fontScale: number | null;
  source: 'android-accessibility' | 'ios-accessibility' | 'harmony-accessibility';
  timestamp: number;
}
export interface AccessibilityAPI {
  getAccessibilityInfo(): Promise<AccessibilityInfo>;
  /** OS dispatch acceptance only. Not a spoken/delivered/completed receipt. */
  announceForAccessibility(options: { text: string }): Promise<{ dispatched: true }>;
}
export const accessibilityOperations = ['getAccessibilityInfo', 'announceForAccessibility'] as const;
function bad(): never { throw new MizarError('SYSTEM_ERROR', 'Invalid accessibility receipt'); }
export function validateAccessibilityInfo(input: unknown): AccessibilityInfo {
  let data: Record<string, unknown>;
  try { data = sandboxFields(input, ['screenReaderEnabled', 'accessibilityEnabled', 'touchExplorationEnabled', 'spokenFeedbackEnabled', 'fontScale', 'source', 'timestamp']); } catch { return bad(); }
  for (const key of ['screenReaderEnabled', 'accessibilityEnabled', 'touchExplorationEnabled', 'spokenFeedbackEnabled']) if (data[key] !== null && typeof data[key] !== 'boolean') bad();
  if (data.fontScale !== null && (typeof data.fontScale !== 'number' || !Number.isFinite(data.fontScale) || data.fontScale <= 0 || data.fontScale > 100)) bad();
  if (!['android-accessibility', 'ios-accessibility', 'harmony-accessibility'].includes(data.source as string)
    || !Number.isSafeInteger(data.timestamp) || Number(data.timestamp) < 0) bad();
  if (data.source === 'android-accessibility' && data.screenReaderEnabled !== null) bad();
  if (data.source === 'ios-accessibility' && ['accessibilityEnabled', 'touchExplorationEnabled', 'spokenFeedbackEnabled'].some(key => data[key] !== null)) bad();
  return { screenReaderEnabled: data.screenReaderEnabled as boolean | null, accessibilityEnabled: data.accessibilityEnabled as boolean | null,
    touchExplorationEnabled: data.touchExplorationEnabled as boolean | null, spokenFeedbackEnabled: data.spokenFeedbackEnabled as boolean | null,
    fontScale: data.fontScale as number | null, source: data.source as AccessibilityInfo['source'], timestamp: data.timestamp as number };
}
export function validateAccessibilityAnnouncement(input: unknown): { text: string } {
  try {
    const data = sandboxFields(input, ['text']);
    if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 1024 || sandboxUtf8Size(data.text) > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(data.text)) throw new Error();
    return { text: data.text };
  } catch { throw new MizarError('INVALID_ARGUMENT', 'Accessibility announcements need 1..1024 valid visible text characters and at most 4 KiB'); }
}
export function createAccessibilityAPI(adapter: MizarAdapter | undefined, run: <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>): AccessibilityAPI {
  return {
    getAccessibilityInfo: () => run('getAccessibilityInfo', 'SYSTEM_ERROR', async () => {
      if (typeof adapter?.getAccessibilityInfo !== 'function') throw new MizarError('UNSUPPORTED', 'Accessibility info is unavailable');
      return validateAccessibilityInfo(await adapter.getAccessibilityInfo());
    }),
    async announceForAccessibility(input) {
      const snapshot = validateAccessibilityAnnouncement(input);
      return run('announceForAccessibility', 'SYSTEM_ERROR', async () => {
        if (typeof adapter?.announceForAccessibility !== 'function') throw new MizarError('UNSUPPORTED', 'Accessibility announcements are unavailable');
        const receipt = await adapter.announceForAccessibility(snapshot);
        let result: Record<string, unknown>;
        try { result = sandboxFields(receipt, ['dispatched']); } catch { return bad(); }
        if (result.dispatched !== true) bad();
        return { dispatched: true };
      });
    },
  };
}
