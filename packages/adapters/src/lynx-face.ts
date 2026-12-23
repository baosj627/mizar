import { MizarError } from '../../core/src/errors.ts';
import { detectFacesOptions } from '../../core/src/face.ts';
import type { DetectFacesOptions } from '../../core/src/face-types.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';

/** Reuses the runtime bridge and owned ids; detection never takes arbitrary paths. */
export function createLynxFaceDetector(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>) {
  let disposed = false, serial = 0;
  const caller = bridge ? createBridgeCaller(bridge, 30000) : undefined;
  const requests = new Set<string>();
  const cancel = (requestId: string) => { try { bridge?.invoke?.('cancelFaceDetection', JSON.stringify({ requestId }), () => undefined); } catch { /* Native runtime teardown is authoritative. */ } };
  return {
    available: () => !!caller && operations.has('detectFaces') && operations.has('cancelFaceDetection'),
    async detectFaces(input: DetectFacesOptions) {
      const options = detectFacesOptions(input); await ready;
      if (disposed || options.signal?.aborted) throw new MizarError('CANCELLED', 'Face detection was cancelled');
      if (!caller || !operations.has('detectFaces') || !operations.has('cancelFaceDetection')) throw new MizarError('UNSUPPORTED', 'Face geometry transport is unavailable');
      if (!ownedFiles.has(options.fileId)) throw new MizarError('INVALID_ARGUMENT', 'Face input is not owned by this runtime');
      const requestId = `face-${Date.now().toString(36)}-${++serial}`;
      requests.add(requestId); const abort = () => cancel(requestId);
      options.signal?.addEventListener('abort', abort, { once: true });
      try {
        if (options.signal?.aborted) { abort(); throw new MizarError('CANCELLED', 'Face detection was cancelled'); }
        return await caller.call('invoke', ['detectFaces', JSON.stringify({ requestId, fileId: options.fileId, maxFaces: options.maxFaces, timeout: options.timeout })], options.timeout + 1000);
      } finally { requests.delete(requestId); options.signal?.removeEventListener('abort', abort); }
    },
    dispose() { disposed = true; for (const requestId of requests) cancel(requestId); requests.clear(); caller?.dispose(); },
  };
}
