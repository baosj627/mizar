import { MizarError } from '../../core/src/errors.ts';
import { snapshotVibrationPattern } from '../../core/src/vibration-pattern.ts';
import type { VibrationPatternPort, VibrationPatternOptions } from '../../core/src/vibration-pattern.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import type { MizarErrorCode } from '../../core/src/types.ts';
/** Exact catalog / own-data envelope. No fallback, global cancel, logical timer or replay. */
export function createLynxVibrationPattern(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>): VibrationPatternPort & { dispose(): void } {
  let disposed = false;
  async function invoke(operation: 'getVibrationCapabilities' | 'vibratePattern', input?: VibrationPatternOptions): Promise<unknown> {
    await ready;
    if (disposed) throw new MizarError('CANCELLED', 'Vibration owner was retired');
    if (!bridge?.invoke || !operations.has('getVibrationCapabilities') || !operations.has('vibratePattern')) throw new MizarError('UNSUPPORTED', 'Vibration pattern contract is absent');
    return new Promise<unknown>((resolve, reject) => {
      let finished = false;
      try { bridge.invoke!(operation, JSON.stringify(input ?? {}), reply => {
        if (finished) return; finished = true;
        if (disposed) { reject(new MizarError('CANCELLED', 'Vibration owner was retired')); return; }
        try {
          if (!reply || typeof reply !== 'object' || Array.isArray(reply) || ![Object.prototype, null].includes(Object.getPrototypeOf(reply))) throw new Error();
          const keys = Reflect.ownKeys(reply), data = Object.getOwnPropertyDescriptor(reply, 'data'), error = Object.getOwnPropertyDescriptor(reply, 'error');
          if (keys.some(key => key !== 'data' && key !== 'error') || keys.length < 1 || keys.length > 2) throw new Error();
          if (error) {
            if (data && (!('value' in data) || data.value !== null)) throw new Error();
            if (!('value' in error) || !error.value || typeof error.value !== 'object') throw new Error();
            const code = Object.getOwnPropertyDescriptor(error.value, 'code');
            const value = code && 'value' in code ? code.value : undefined;
            if (!['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'PERMISSION_DENIED', 'SYSTEM_ERROR'].includes(value)) throw new Error();
            reject(new MizarError(value as MizarErrorCode, 'Vibration did not complete')); return;
          }
          if (!data || !('value' in data) || operation === 'vibratePattern' && data.value !== null) throw new Error();
          resolve(data.value);
        } catch { reject(new MizarError('SYSTEM_ERROR', 'Malformed vibration receipt')); }
      }); } catch { /* Dispatch can already have happened: original callback remains the only physical settlement. */ }
    });
  }
  return { getVibrationCapabilities: () => invoke('getVibrationCapabilities'), vibratePattern: value => invoke('vibratePattern', snapshotVibrationPattern(value)), dispose() { disposed = true; } };
}
