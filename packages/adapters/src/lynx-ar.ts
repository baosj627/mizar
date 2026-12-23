import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import type { ARPort } from '../../core/src/ar-context.ts';
import type { MizarRuntimeBridge } from './shared.ts';
export const arOperations = ['getARCapabilities','createARSession','getARFrame','raycastARSession','addARAnchor','removeARAnchor','pauseARSession','resumeARSession','closeARSession','cancelARSessionPrepare'] as const;
export function createLynxAR(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, supported: () => boolean): ARPort & { queryAvailable(): boolean; contextAvailable(): boolean; dispose(): void } {
  let disposed = false;
  const queryAvailable = () => !disposed && typeof bridge?.invoke === 'function' && operations.has('getARCapabilities');
  const contextAvailable = () => queryAvailable() && supported() && arOperations.every(name => operations.has(name));
  const invoke = async (operation: typeof arOperations[number], input: object = {}): Promise<unknown> => {
    const cleanup = operation === 'closeARSession' || operation === 'cancelARSessionPrepare';
    await ready; if (disposed && !cleanup) throw new MizarError('CANCELLED', 'The original AR bridge retired');
    if (!bridge?.invoke || !operations.has(operation)) throw new MizarError('UNSUPPORTED', 'No actual system AR source');
    return new Promise((resolve, reject) => { let once = false; try { bridge.invoke!(operation, JSON.stringify(input), packet => { if (once) return; once = true; try { const value = sandboxFields(packet, ['data','error']); if (value.error !== null && value.error !== undefined) { const error = sandboxFields(value.error, ['code','message']); throw new MizarError(['CANCELLED','TIMEOUT','UNSUPPORTED','PERMISSION_DENIED','MEDIA_ERROR','RESOURCE_EXHAUSTED','INVALID_ARGUMENT','NOT_INITIALIZED'].includes(error.code as string) ? error.code as 'CANCELLED' : 'SYSTEM_ERROR', 'The owned system AR operation failed'); } if (!Object.prototype.hasOwnProperty.call(value, 'data')) throw 0; resolve(value.data); } catch (error) { reject(error instanceof MizarError ? error : new MizarError('SYSTEM_ERROR', 'Malformed actual AR callback')); } }); } catch { reject(new MizarError('SYSTEM_ERROR', 'AR dispatch failed; cleanup is not confirmed')); } });
  };
  return { queryAvailable, contextAvailable, getARCapabilities: () => invoke('getARCapabilities'), createARSession: input => invoke('createARSession', input), getARFrame: input => invoke('getARFrame', input), raycastARSession: input => invoke('raycastARSession', input), addARAnchor: input => invoke('addARAnchor', input), removeARAnchor: input => invoke('removeARAnchor', input), pauseARSession: input => invoke('pauseARSession', input), resumeARSession: input => invoke('resumeARSession', input), closeARSession: input => invoke('closeARSession', input), cancelARSessionPrepare: input => invoke('cancelARSessionPrepare', input), dispose() { disposed = true; } };
}
