import Taro from '@tarojs/taro';
import { MizarError } from '../../../core/src/errors.ts';
import { inputSelectionReceipt } from '../../../core/src/input-focus.ts';
import type { UiInputSelectionPort } from '../use-input-focus.ts';
const actualReads = new Set<object>();
/** The official API reads the focused input; there is no acknowledged range setter. */
export function createTaroInputSelection(runtime: Pick<typeof Taro, 'getSelectedTextRange' | 'canIUse'> = Taro): UiInputSelectionPort {
  const supported = () => { try { return typeof runtime.getSelectedTextRange === 'function' && runtime.canIUse('getSelectedTextRange') === true; } catch { return false; } };
  return {
    available: () => ({ read: supported(), write: false }),
    async read(signal) {
      if (signal.cancelled) throw new MizarError('CANCELLED', 'The exact selection input owner was retired');
      if (!supported()) throw new MizarError('UNSUPPORTED', 'Focused mini-program selection reading is unavailable');
      if (actualReads.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual mini-program selection reads are still pending');
      const token = {}; actualReads.add(token);
      try {
        const value = await runtime.getSelectedTextRange({});
        if (signal.cancelled) throw new MizarError('CANCELLED', 'The exact selection input owner was retired');
        // No current text or composition field is returned by this actual API.
        // In particular modelValue/controlled props cannot fill these unknowns.
        const start = Object.getOwnPropertyDescriptor(value, 'start'), end = Object.getOwnPropertyDescriptor(value, 'end');
        if (!start || !end || !Object.prototype.hasOwnProperty.call(start, 'value') || !Object.prototype.hasOwnProperty.call(end, 'value')) throw new MizarError('SYSTEM_ERROR', 'Invalid actual mini-program range fields');
        return inputSelectionReceipt({ start: start.value, end: end.value, textLength: null, isComposing: null, timestamp: Date.now() });
      } catch (error) { throw new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The actual mini-program selection read failed'); }
      finally { actualReads.delete(token); }
    },
  };
}
