import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { systemBackgroundDownloadOperations, systemBackgroundToken } from '../../core/src/system-background-download-options.ts';
import { systemBackgroundClaim } from '../../core/src/system-background-download.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import type { SystemBackgroundDownloadPort, SystemBackgroundDownloadDispatchGuard } from '../../core/src/system-background-download.ts';
/** Separate transport. A strict job is never promoted to this OS-owned mode. */
export function createLynxSystemBackgroundDownload(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, files: Set<string>): SystemBackgroundDownloadPort & { available(): boolean; dispose(): void } {
  let disposed = false; const caller = bridge ? createBridgeCaller(bridge, 30000) : undefined;
  const available = () => !disposed && !!bridge?.invoke && systemBackgroundDownloadOperations.every(action => operations.has(action)) && operations.has('abandonSystemBackgroundDownload') && operations.has('releaseFiles');
  const late = (action: string, value: unknown, wire: object) => {
    try {
      if (action === 'startSystemBackgroundDownload') {
        const raw = sandboxFields(value, ['token','source','state','receivedBytes','totalBytes','errorCode','interrupted']);
        const ref = sandboxFields(wire, ['namespace','bindingId','url','maxBytes','userInitiated','acceptSystemPersistence','acceptSoftByteLimit','acceptSystemRedirects']);
        if (typeof raw.token === 'string' && systemBackgroundToken.test(raw.token)) bridge?.invoke?.('abandonSystemBackgroundDownload', JSON.stringify({ namespace: ref.namespace, bindingId: ref.bindingId, token: raw.token }), () => {});
      } else if (action === 'claimSystemBackgroundDownload') {
        const raw = sandboxFields(value, ['file','statusCode','headers']), file = sandboxFields(raw.file, ['id','path','size','name','mimeType']);
        if (typeof file.id === 'string' && !files.has(file.id)) bridge?.invoke?.('releaseFiles', JSON.stringify({ ids: [file.id] }), () => {});
      }
    } catch { /* Original OS owner retains unknown physical cleanup. */ }
  };
  const invoke = async (action: string, wire: object, guard?: SystemBackgroundDownloadDispatchGuard) => {
    await ready;
    if (disposed || guard?.active() === false) throw new MizarError('CANCELLED', 'Original OS download dispatch was retired');
    if (!available() || !caller) throw new MizarError('UNSUPPORTED', 'Explicit system download mode is not registered');
    const value = await caller.call('invoke', [action, JSON.stringify(wire)], 30000, raw => late(action, raw, wire));
    if (disposed || guard?.active() === false) { late(action, value, wire); throw new MizarError('CANCELLED', 'Original OS download reply was abandoned'); }
    if (action === 'claimSystemBackgroundDownload') {
      try { const actual = systemBackgroundClaim(value); if (files.has(actual.file.id)) throw 0; files.add(actual.file.id); } catch { late(action, value, wire); throw new MizarError('MEDIA_ERROR', 'Claimed owned file identity was not confirmed'); }
    }
    return value;
  };
  const physicalCleanup = (action: string, wire: object) => new Promise<unknown>((resolve, reject) => {
    if (!bridge?.invoke || !operations.has(action)) { reject(new MizarError('UNSUPPORTED', 'Original cleanup operation is unavailable')); return; }
    try { bridge.invoke(action, JSON.stringify(wire), raw => {
      try { const packet = sandboxFields(raw, ['data','error']); if (packet.error !== undefined || !Object.prototype.hasOwnProperty.call(packet, 'data')) throw 0; resolve(packet.data); }
      catch { reject(new MizarError('MEDIA_ERROR', 'Original physical cleanup remains unknown')); }
    }); } catch { reject(new MizarError('MEDIA_ERROR', 'Original physical cleanup dispatch remains unknown')); }
  });
  return {
    available,
    getSystemBackgroundDownloadCapabilities: (wire, guard) => invoke('getSystemBackgroundDownloadCapabilities', wire, guard),
    startSystemBackgroundDownload: (wire, guard) => invoke('startSystemBackgroundDownload', wire, guard),
    querySystemBackgroundDownload: (wire, guard) => invoke('querySystemBackgroundDownload', wire, guard),
    cancelSystemBackgroundDownload: (wire, guard) => invoke('cancelSystemBackgroundDownload', wire, guard),
    claimSystemBackgroundDownload: (wire, guard) => invoke('claimSystemBackgroundDownload', wire, guard),
    releaseSystemBackgroundDownload: (wire, guard) => invoke('releaseSystemBackgroundDownload', wire, guard),
    abandonSystemBackgroundDownload: wire => physicalCleanup('abandonSystemBackgroundDownload', wire),
    retireSystemBackgroundDownloadFile: wire => physicalCleanup('releaseFiles', { ids: [wire.fileId] }).then(value => { if (value !== null) throw new MizarError('MEDIA_ERROR','Original file close/delete acknowledgement is unknown'); files.delete(wire.fileId); return value; }),
    dispose() { disposed = true; caller?.dispose(); },
  };
}
