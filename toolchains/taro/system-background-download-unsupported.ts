import { MizarError } from '../../packages/core/src/errors.ts';
import { snapshotSystemBackgroundOptions, snapshotSystemBackgroundReference } from '../../packages/core/src/system-background-download-options.ts';
import type { SystemBackgroundDownloadAPI } from '../../packages/core/src/system-background-download.ts';
export { systemBackgroundDownloadOperations } from '../../packages/core/src/system-background-download-options.ts';
export function createSystemBackgroundDownloadAPI(source: { namespace: string; assertActive(): void }): SystemBackgroundDownloadAPI & { dispose(): void } {
  let disposed = false;
  const active = () => { source.assertActive(); if (disposed) throw new MizarError('CANCELLED', 'Original system download owner retired'); };
  const absent = (): never => { throw new MizarError('UNSUPPORTED', 'This target has no native OS-owned system download provider'); };
  return {
    async getSystemBackgroundDownloadCapabilities() { active(); return absent(); },
    async startSystemBackgroundDownload(input) { active(); snapshotSystemBackgroundOptions(input); return absent(); },
    async querySystemBackgroundDownload(input) { active(); snapshotSystemBackgroundReference(input); return absent(); },
    async cancelSystemBackgroundDownload(input) { active(); snapshotSystemBackgroundReference(input); return absent(); },
    async claimSystemBackgroundDownload(input) { active(); snapshotSystemBackgroundReference(input); return absent(); },
    async releaseSystemBackgroundDownload(input) { active(); snapshotSystemBackgroundReference(input); return absent(); },
    dispose() { disposed = true; },
  };
}
