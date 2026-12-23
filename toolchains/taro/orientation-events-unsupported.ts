import { MizarError } from '../../packages/core/src/errors.ts';
import type { ScreenOrientationChangeListener, ScreenOrientationEventsPort } from '../../packages/core/src/orientation-events.ts';
/** No matching actual WeChat host event protocol. Keep the public contract,
 * but do not ship an App physical query lifecycle or infer from window size. */
export function createOrientationEventsAPI(_port: ScreenOrientationEventsPort | undefined) {
  let disposed = false;
  return {
    async onScreenOrientationChange(listener: ScreenOrientationChangeListener): Promise<() => void> {
      if (disposed) throw new MizarError('CANCELLED', 'Screen orientation owner retired');
      if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Screen orientation listener must be a function');
      throw new MizarError('UNSUPPORTED', 'Actual screen orientation events are unavailable');
    },
    getCapabilities() { return { subscribe: false }; },
    dispose() { disposed = true; },
  };
}
