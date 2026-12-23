import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import type { MizarErrorCode } from '../../core/src/types.ts';
import type { UploadSnapshotPort } from '../../core/src/upload-snapshot.ts';
import type { MizarRuntimeBridge } from './shared.ts';

const operations = ['prepareUploadSnapshot', 'readUploadSnapshot', 'releaseUploadSnapshot', 'cancelUploadSnapshotPrepare'];
/** This private transport deliberately has no JS bridge timer/dispose race.
 * Core cancels its waiting separately; actual native ACK must remain observable
 * for late snapshot/source-FD cleanup and physical budget retirement. */
export function createLynxUploadSnapshots(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, declared: Set<string>, ownedFiles: Set<string>): UploadSnapshotPort & { dispose(): void } {
  let disposed = false;
  const available = () => !disposed && typeof bridge?.invoke === 'function' && operations.every(operation => declared.has(operation));
  const invoke = (action: string, payload: unknown): Promise<unknown> => new Promise((resolve, reject) => {
    if (!bridge?.invoke || !operations.every(operation => declared.has(operation))) { reject(new MizarError('UNSUPPORTED', 'Owned disk upload snapshot port is absent')); return; }
    let replied = false;
    const unknown = () => { const error = new MizarError('MEDIA_ERROR', 'Owned disk snapshot dispatch or ACK was not known'); Object.defineProperty(error, 'physicalPending', { value: true }); return error; };
    try { bridge.invoke(action, JSON.stringify(payload), reply => {
      if (replied) return; replied = true;
      let packet: Record<string, unknown>, nativeError: Record<string, unknown> | undefined;
      try { packet = sandboxFields(reply, ['data', 'error']); if (packet.error !== undefined) nativeError = sandboxFields(packet.error, ['code', 'message', 'physicalPending']); }
      catch { reject(unknown()); return; }
      if (!Object.prototype.hasOwnProperty.call(packet, 'data')) { reject(unknown()); return; }
      if (nativeError) {
        const codes = ['UNSUPPORTED','INVALID_ARGUMENT','RESOURCE_EXHAUSTED','MEDIA_ERROR','CANCELLED','TIMEOUT','SYSTEM_ERROR'];
        if (typeof nativeError.code !== 'string' || !codes.includes(nativeError.code) || nativeError.physicalPending !== undefined && typeof nativeError.physicalPending !== 'boolean') { reject(unknown()); return; }
        const error = new MizarError(nativeError.code as MizarErrorCode, 'Owned disk snapshot operation failed');
        if (nativeError.physicalPending === true) Object.defineProperty(error, 'physicalPending', { value: true });
        reject(error);
      } else resolve(packet.data);
    }); } catch { reject(unknown()); }
  });
  return {
    uploadSnapshotAvailable: available,
    async prepareUploadSnapshot(wire) { if (disposed) throw new MizarError('CANCELLED', 'Snapshot owner was retired'); await ready; if (!available()) throw new MizarError('UNSUPPORTED', 'Owned disk snapshots are not declared by this host'); if (!ownedFiles.has(wire.fileId)) throw new MizarError('INVALID_ARGUMENT', 'Snapshot input requires an original live owned file'); return invoke('prepareUploadSnapshot', wire); },
    readUploadSnapshot: wire => { if (disposed) return Promise.reject(new MizarError('CANCELLED', 'Snapshot owner was retired')); return invoke('readUploadSnapshot', wire); },
    releaseUploadSnapshot: wire => invoke('releaseUploadSnapshot', wire),
    cancelUploadSnapshotPrepare: wire => invoke('cancelUploadSnapshotPrepare', wire),
    dispose() { disposed = true; /* Captured release/cancel ports remain alive for actual late cleanup. */ },
  };
}
