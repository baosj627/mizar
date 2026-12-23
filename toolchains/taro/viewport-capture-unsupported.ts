import { MizarError } from '../../packages/core/src/errors.ts';
import { snapshotViewportCaptureOptions } from '../../packages/core/src/viewport-capture-options.ts';
import type { ViewportCaptureAPI } from '../../packages/core/src/viewport-capture.ts';
import type { MizarAdapter, MizarErrorCode } from '../../packages/core/src/types.ts';
export { snapshotViewportCaptureOptions } from '../../packages/core/src/viewport-capture-options.ts';
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
/** The WeChat renderer has no owned whole-framework viewport capture provider.
 * Native PNG/geometry/late-cleanup code is not shipped just to fail at runtime.
 * Keep normal input snapshots, active fences and public interceptor dispatch.
 */
export function createViewportCaptureAPI(_adapter: MizarAdapter | undefined, run: Runner, assertActive: () => void): ViewportCaptureAPI { return { async captureViewport(input = {}) {
  assertActive(); snapshotViewportCaptureOptions(input);
  return run('captureViewport', 'MEDIA_ERROR', () => { assertActive(); throw new MizarError('UNSUPPORTED', 'This WeChat target has no owned framework viewport capture backend'); });
} }; }
