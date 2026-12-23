import { MizarError, normalizeMizarError } from '../../core/src/errors.ts';
import type { MapContextCommand, MapContextCommandReceipt, MapContextCreated, MapContextEventWire, MapContextPort, MapContextWire } from '../../core/src/map-context.ts';
import { snapshotMapEvent } from '../../core/src/map-context.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter, RuntimeReply } from './shared.ts';

export const mapContextOperations = ['createMapContext', 'mapContextCommand', 'closeMapContext'] as const;
/** The actual callback Promise has no logical bridge timer. Core cancellation
 * stops caller waiting but keeps its physical slot until this callback settles. */
export function createLynxMapContext(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, events: RuntimeEventEmitter | null | undefined): MapContextPort & { dispose(): void } {
  let disposed = false, attached = false; const listeners = new Set<(value: MapContextEventWire) => void>();
  const available = () => !disposed && typeof bridge?.invoke === 'function' && typeof events?.addListener === 'function' && typeof events?.removeListener === 'function' && mapContextOperations.every(value => operations.has(value));
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Map context adapter retired'); if (!available()) throw new MizarError('UNSUPPORTED', 'Actual sealed map context source is unavailable'); };
  const receive = (input: unknown) => { if (disposed) return; let value: MapContextEventWire; try { value = snapshotMapEvent(Array.isArray(input) && input.length === 1 ? input[0] : input); } catch { return; } for (const listener of [...listeners]) { try { listener(snapshotMapEvent(value)); } catch {} } };
  function call<T>(action: string, input: unknown, closing = false): Promise<T> {
    return new Promise((resolve, reject) => {
      try { if (!closing) active(); if (typeof bridge?.invoke !== 'function') throw new MizarError('UNSUPPORTED', 'Actual map bridge is missing'); const payload = JSON.stringify(input); if (payload.length > 65536) throw new MizarError('INVALID_ARGUMENT', 'Map bridge payload exceeds quota'); let done = false;
        bridge.invoke(action, payload, (reply: RuntimeReply) => { if (done) return; done = true; if (!reply || typeof reply !== 'object') { reject(new MizarError('SYSTEM_ERROR', 'Invalid map bridge receipt')); return; } if (reply.error) { const codes = ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'SYSTEM_ERROR', 'RESOURCE_EXHAUSTED']; reject(new MizarError(codes.includes(reply.error.code ?? '') ? reply.error.code as 'SYSTEM_ERROR' : 'SYSTEM_ERROR', 'Actual map renderer could not complete')); } else resolve(reply.data as T); });
      } catch (error) { reject(normalizeMizarError(error, 'SYSTEM_ERROR', action)); }
    });
  }
  return {
    available,
    async prepare() { await ready; active(); },
    async create(input: MapContextWire) { await ready; return call<MapContextCreated>('createMapContext', input); },
    async command(input: MapContextCommand) { await ready; return call<MapContextCommandReceipt>('mapContextCommand', input); },
    close: input => call<{ closed: true }>('closeMapContext', input, true),
    async subscribe(listener) { await ready; active(); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Map event listener required'); if (listeners.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Map event source quota exhausted'); if (!attached) { events!.addListener('MizarMapContextEvent', receive); attached = true; } const entry = (value: MapContextEventWire) => listener(value); listeners.add(entry); let alive = true; return () => { if (!alive) return; alive = false; listeners.delete(entry); if (!listeners.size && attached) { events!.removeListener('MizarMapContextEvent', receive); attached = false; } }; },
    dispose() { if (disposed) return; disposed = true; listeners.clear(); if (attached) { events!.removeListener('MizarMapContextEvent', receive); attached = false; } },
  };
}
