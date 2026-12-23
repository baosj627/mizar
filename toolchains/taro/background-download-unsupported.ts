import { backgroundDownloadError, snapshotBackgroundDownloadOptions, snapshotBackgroundDownloadReference } from '../../packages/core/src/background-download-options.ts';
import { storageInspectionNamespace } from '../../packages/core/src/storage-inspection.mjs';
import type { BackgroundDownloadAPI } from '../../packages/core/src/background-download.ts';
import type { MizarErrorCode } from '../../packages/core/src/types.ts';
export { backgroundDownloadOperations } from '../../packages/core/src/background-download-options.ts';

/** This target has no Android UIDT service. Keep all strict public entrypoints,
 * original input validation and call retirement; no request/file/OS owner is
 * fabricated or retained. Ordinary downloadFile and Canvas are untouched. */
export function createBackgroundDownloadAPI(source: { namespace: string; port?: unknown; run: <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>; assertActive(): void; development?: boolean }): BackgroundDownloadAPI & { dispose(): void } {
  storageInspectionNamespace(source.namespace); let disposed = false;
  const active = () => { source.assertActive(); if (disposed) throw backgroundDownloadError('CANCELLED'); };
  async function absent(operation: string): Promise<never> {
    active(); let waiting = true;
    try {
      await source.run(operation, 'NETWORK_ERROR', async () => { active(); if (!waiting) throw backgroundDownloadError('CANCELLED'); throw backgroundDownloadError('UNSUPPORTED'); });
      active(); throw backgroundDownloadError('UNSUPPORTED');
    } finally { waiting = false; }
  }
  return {
    getBackgroundDownloadCapabilities: () => absent('getBackgroundDownloadCapabilities'),
    startBackgroundDownload(input) { snapshotBackgroundDownloadOptions(input, source.development); return absent('startBackgroundDownload'); },
    async queryBackgroundDownload(input) { snapshotBackgroundDownloadReference(input); return absent('queryBackgroundDownload'); },
    async cancelBackgroundDownload(input) { snapshotBackgroundDownloadReference(input); return absent('cancelBackgroundDownload'); },
    async claimBackgroundDownload(input) { snapshotBackgroundDownloadReference(input); return absent('claimBackgroundDownload'); },
    async releaseBackgroundDownload(input) { snapshotBackgroundDownloadReference(input); return absent('releaseBackgroundDownload'); },
    dispose() { disposed = true; },
  };
}
