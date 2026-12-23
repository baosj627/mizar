import { MizarError } from '../../packages/core/src/errors.ts';
import type { ScreenReaderEventsAPI } from '../../packages/core/src/screen-reader-events.ts';
/** No OS reader source exists here. Never infer it from ARIA or font scale. */
export function createScreenReaderEventsAPI(_port?: unknown): ScreenReaderEventsAPI & { getCapabilities(): { subscribe: false }; dispose(): void } {
  let disposed = false;
  return { async onScreenReaderChange(listener) { if (disposed) throw new MizarError('CANCELLED', 'Reader event owner retired'); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Reader listener must be a function'); throw new MizarError('UNSUPPORTED', 'This target has no OS reader change source'); }, getCapabilities: () => ({ subscribe: false }), dispose() { disposed = true; } };
}
