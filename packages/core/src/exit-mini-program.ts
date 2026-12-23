import { MizarError, normalizeMizarError } from './errors.ts';
import type { MizarAdapter } from './types.ts';

export interface ExitMiniProgramOptions {
  /** Native success may end the JS context; there is deliberately no success receipt. */
  fail?: (error: MizarError) => void;
}
export type ExitMiniProgramPort = (fail: (error: MizarError) => void) => void;

export function createExitMiniProgramAPI(adapter: MizarAdapter | undefined, assertActive: () => void) {
  const available = () => adapter?.target === 'taro' && typeof adapter.exitMiniProgram === 'function';
  function exitMiniProgram(options: ExitMiniProgramOptions = {}): void {
    const operation = 'exitMiniProgram';
    const descriptor = options && typeof options === 'object' ? Object.getOwnPropertyDescriptor(options, 'fail') : undefined;
    if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some(key => key !== 'fail')
      || (descriptor && (!('value' in descriptor) || (descriptor.value !== undefined && typeof descriptor.value !== 'function')))) {
      throw new MizarError('INVALID_ARGUMENT', 'exitMiniProgram only accepts an optional fail callback', { operation });
    }
    const onFail = descriptor?.value as ExitMiniProgramOptions['fail'];
    let reported = false, dispatching = true;
    function fail(error: MizarError) {
      if (reported) return;
      reported = true;
      if (onFail) onFail(error);
      else if (dispatching) throw error;
      else console.warn('[Mizar] exitMiniProgram failed:', error.message);
    }
    try {
      assertActive();
      if (!available()) throw new MizarError('UNSUPPORTED', 'This mini-program cannot exit programmatically', { operation });
      // Alipay requires the original tap. Do not defer through the async API runner.
      adapter!.exitMiniProgram!(fail);
    } catch (error) {
      if (reported) throw error;
      fail(normalizeMizarError(error, 'SYSTEM_ERROR', operation));
    } finally {
      dispatching = false;
    }
  }
  return { available, exitMiniProgram };
}
