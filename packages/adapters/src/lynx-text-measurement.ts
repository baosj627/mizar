import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { validateTextMeasurementReceipt } from '../../core/src/text-measurement.ts';
import type { TextMeasurementPort, TextMeasurementRequest } from '../../core/src/text-measurement.ts';
import type { MizarRuntimeBridge, RuntimeReply } from './shared.ts';
const actual = new Set<object>();
const code = (value: unknown) => { const descriptor = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'code') : undefined; return descriptor && 'value' in descriptor && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED'].includes(descriptor.value) ? descriptor.value : 'MEDIA_ERROR'; };
/** No logical timer/AbortSignal races this raw physical callback. The shared
 * core runner owns waiting; module disposal does not discard actual completion. */
export function createLynxTextMeasurement(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>): Pick<TextMeasurementPort, 'measureText' | 'cancelTextMeasurement'> & { available(): boolean; dispose(): void } {
  let disposed = false;
  const available = () => !disposed && typeof bridge?.invoke === 'function' && ['measureText', 'getImageCompositionCapabilities', 'cancelImageProcess'].every(name => operations.has(name));
  return {
    available,
    async measureText(input: TextMeasurementRequest) {
      await ready; if (disposed) throw new MizarError('CANCELLED', 'Text measurement adapter retired'); if (!available()) throw new MizarError('UNSUPPORTED', 'Exact text worker protocol is absent');
      if (actual.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual text callbacks reached their process bound');
      return new Promise<unknown>((resolve, reject) => {
        const token = {}; actual.add(token); let completed = false;
        const callback = (packet: RuntimeReply) => {
          if (completed) return; completed = true;
          try {
            const raw = sandboxFields(packet, ['data', 'error']);
            if (raw.error !== undefined && raw.error !== null) { const error = sandboxFields(raw.error, ['code', 'message']), admission = raw.data !== undefined && raw.data !== null ? 'MEDIA_ERROR' : code(error); if (admission !== 'MEDIA_ERROR') actual.delete(token); throw new MizarError(admission, 'Native text admission did not complete'); }
            if (!Object.prototype.hasOwnProperty.call(raw, 'data')) throw new MizarError('MEDIA_ERROR', 'Physical text callback lacks its data receipt');
            validateTextMeasurementReceipt(raw.data, input.fontSize);
            actual.delete(token);
            resolve(raw.data);
          } catch (error) { reject(error instanceof MizarError ? error : new MizarError('MEDIA_ERROR', 'Physical text envelope is malformed')); }
        };
        try { bridge!.invoke!('measureText', JSON.stringify(input), callback); }
        catch { reject(new MizarError('MEDIA_ERROR', 'Native text dispatch outcome is unknown')); /* keep token until actual callback */ }
      });
    },
    async cancelTextMeasurement(input) { try { bridge?.invoke?.('cancelImageProcess', JSON.stringify(input), () => {}); } catch { /* Original worker/native disposal is the backstop. */ } },
    dispose() { disposed = true; },
  };
}
