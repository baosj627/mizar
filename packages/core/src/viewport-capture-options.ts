import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
/** Shared by the actual App implementation and exact WeChat unsupported leaf. */
export function snapshotViewportCaptureOptions(input: unknown = {}): Readonly<{ timeout: number }> {
  let raw: Record<string, unknown>; try { raw = sandboxFields(input, ['timeout']); } catch { throw new MizarError('INVALID_ARGUMENT', 'Invalid viewport capture fields'); }
  const timeout = raw.timeout === undefined ? 10000 : raw.timeout;
  if (!Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 30000) throw new MizarError('INVALID_ARGUMENT', 'Viewport capture timeout must be 1 to 30000ms');
  return Object.freeze({ timeout: timeout as number });
}
