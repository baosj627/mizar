import { sandboxFields } from './sandbox-files.mjs';
import { storageInspectionNamespace } from './storage-inspection.mjs';
import { transferResult } from './transfer.ts';
import { systemBackgroundDownloadOperations, systemBackgroundToken, systemBackgroundError, snapshotSystemBackgroundOptions, snapshotSystemBackgroundReference } from './system-background-download-options.ts';
import type { DownloadFileResult, MizarErrorCode } from './types.ts';
export { systemBackgroundDownloadOperations } from './system-background-download-options.ts';
export type SystemBackgroundDownloadSource = 'ios-urlsession-background' | 'harmony-request-agent';
export interface SystemBackgroundDownloadCapabilities {
  version: 1; source: SystemBackgroundDownloadSource;
  start: boolean; query: boolean; cancel: boolean; claim: boolean; release: boolean;
  maxTasks: 4; maxRecords: 16; maxBytes: 52428800;
  byteLimit: 'completed-file'; requestPersistence: 'os-service'; redirects: 'os-follow' | 'disabled';
  applicationReplay: false; systemRecovery: 'os-managed' | 'no-retry-configured';
  survivesRuntimeDispose: true; survivesProcessDeath: false;
}
export interface SystemBackgroundDownloadOptions {
  url: string; bindingId: string; maxBytes?: number; userInitiated: true;
  /** Explicit acknowledgements; the strict background entry never accepts them. */
  acceptSystemPersistence: true; acceptSoftByteLimit: true; acceptSystemRedirects: true;
}
export interface SystemBackgroundDownloadReference { token: string; bindingId: string }
export interface SystemBackgroundDownloadReceipt {
  token: string; source: SystemBackgroundDownloadSource;
  state: 'scheduled' | 'running' | 'succeeded' | 'cancelling' | 'cancelled' | 'failed' | 'claimed' | 'unknown';
  receivedBytes: number; totalBytes: number | null; errorCode: MizarErrorCode | null; interrupted: boolean;
}
export interface SystemBackgroundDownloadDispatchGuard { active(): boolean }
type WireReference = SystemBackgroundDownloadReference & { namespace: string };
export interface SystemBackgroundDownloadPort {
  getSystemBackgroundDownloadCapabilities?(wire: { namespace: string }, guard?: SystemBackgroundDownloadDispatchGuard): Promise<unknown>;
  startSystemBackgroundDownload?(wire: ReturnType<typeof snapshotSystemBackgroundOptions> & { namespace: string }, guard?: SystemBackgroundDownloadDispatchGuard): Promise<unknown>;
  querySystemBackgroundDownload?(wire: WireReference, guard?: SystemBackgroundDownloadDispatchGuard): Promise<unknown>;
  cancelSystemBackgroundDownload?(wire: WireReference, guard?: SystemBackgroundDownloadDispatchGuard): Promise<unknown>;
  claimSystemBackgroundDownload?(wire: WireReference, guard?: SystemBackgroundDownloadDispatchGuard): Promise<unknown>;
  releaseSystemBackgroundDownload?(wire: WireReference, guard?: SystemBackgroundDownloadDispatchGuard): Promise<unknown>;
  /** Captured cleanup only; never exposed as public mz operations. */
  abandonSystemBackgroundDownload?(wire: WireReference): Promise<unknown>;
  retireSystemBackgroundDownloadFile?(wire: { fileId: string }): Promise<unknown>;
}
const sources = ['ios-urlsession-background','harmony-request-agent'];
export function systemBackgroundCapabilities(input: unknown): SystemBackgroundDownloadCapabilities {
  try {
    const raw = sandboxFields(input, ['version','source','start','query','cancel','claim','release','maxTasks','maxRecords','maxBytes','byteLimit','requestPersistence','redirects','applicationReplay','systemRecovery','survivesRuntimeDispose','survivesProcessDeath']);
    if (Object.keys(raw).length !== 17 || raw.version !== 1 || !sources.includes(raw.source as string) || ['start','query','cancel','claim','release'].some(key => typeof raw[key] !== 'boolean') || raw.maxTasks !== 4 || raw.maxRecords !== 16 || raw.maxBytes !== 52428800 || raw.byteLimit !== 'completed-file' || raw.requestPersistence !== 'os-service' || raw.applicationReplay !== false || raw.survivesRuntimeDispose !== true || raw.survivesProcessDeath !== false || (raw.source === 'ios-urlsession-background' ? raw.redirects !== 'os-follow' || raw.systemRecovery !== 'os-managed' : raw.redirects !== 'disabled' || raw.systemRecovery !== 'no-retry-configured')) throw 0;
    return Object.freeze(raw) as unknown as SystemBackgroundDownloadCapabilities;
  } catch { throw systemBackgroundError('NETWORK_ERROR'); }
}
export function systemBackgroundReceipt(input: unknown): SystemBackgroundDownloadReceipt {
  try {
    const raw = sandboxFields(input, ['token','source','state','receivedBytes','totalBytes','errorCode','interrupted']);
    if (Object.keys(raw).length !== 7 || typeof raw.token !== 'string' || !systemBackgroundToken.test(raw.token) || !sources.includes(raw.source as string) || !['scheduled','running','succeeded','cancelling','cancelled','failed','claimed','unknown'].includes(raw.state as string) || !Number.isSafeInteger(raw.receivedBytes) || Number(raw.receivedBytes) < 0 || !(raw.totalBytes === null || Number.isSafeInteger(raw.totalBytes) && Number(raw.totalBytes) >= Number(raw.receivedBytes)) || typeof raw.interrupted !== 'boolean' || !(raw.errorCode === null || typeof raw.errorCode === 'string' && ['CANCELLED','TIMEOUT','NETWORK_ERROR','MEDIA_ERROR','STORAGE_ERROR','SYSTEM_ERROR','RESOURCE_EXHAUSTED'].includes(raw.errorCode)) || ['scheduled','running','succeeded','claimed'].includes(raw.state as string) && raw.errorCode !== null || ['succeeded','claimed'].includes(raw.state as string) && Number(raw.receivedBytes) > 52428800) throw 0;
    // The OS writer has a soft limit: reporting its real over-limit count is
    // required. Never clamp progress to turn an oversized task into success.
    return Object.freeze(raw) as unknown as SystemBackgroundDownloadReceipt;
  } catch { throw systemBackgroundError('NETWORK_ERROR'); }
}
export function systemBackgroundClaim(input: unknown): DownloadFileResult {
  try {
    const raw = sandboxFields(input, ['file','statusCode','headers']), file = sandboxFields(raw.file, ['id','path','size','name','mimeType']);
    const names = raw.headers && typeof raw.headers === 'object' ? Object.keys(raw.headers) : [];
    const headers = sandboxFields(raw.headers, names);
    if (Object.keys(raw).length !== 3 || names.length > 64 || names.some(key => !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || typeof headers[key] !== 'string' || /[\r\n\0]/.test(headers[key] as string)) || !Number.isSafeInteger(file.size) || Number(file.size) < 0 || Number(file.size) > 52428800) throw 0;
    return transferResult({ statusCode: raw.statusCode as number, headers: headers as Record<string,string>, file: file as unknown as DownloadFileResult['file'] }, true);
  } catch { throw systemBackgroundError('MEDIA_ERROR'); }
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
export function createSystemBackgroundDownloadAPI(source: { namespace: string; port?: SystemBackgroundDownloadPort; run: Runner; assertActive(): void }) {
  const namespace = storageInspectionNamespace(source.namespace), port = source.port; let disposed = false;
  const active = () => { source.assertActive(); if (disposed) throw systemBackgroundError('CANCELLED'); };
  const invoke = async <T>(operation: string, work: (guard: SystemBackgroundDownloadDispatchGuard) => Promise<T>, abandoned?: (value: T) => void) => {
    active(); let waiting = true, actual: T | undefined;
    const guard = { active: () => { if (!waiting || disposed) return false; try { source.assertActive(); return true; } catch { return false; } } };
    try { return await source.run(operation, 'NETWORK_ERROR', async () => { active(); if (!guard.active()) throw systemBackgroundError('CANCELLED'); const value = await work(guard); actual = value; active(); if (!guard.active()) throw systemBackgroundError('CANCELLED'); return value; }); }
    catch (error) {
      if (actual !== undefined) try { abandoned?.(actual); } catch { /* Original physical owner stays authoritative. */ }
      throw error;
    }
    finally { waiting = false; }
  };
  const referenceCall = (operation: 'querySystemBackgroundDownload' | 'cancelSystemBackgroundDownload' | 'claimSystemBackgroundDownload' | 'releaseSystemBackgroundDownload', input: unknown) => {
    const ref = snapshotSystemBackgroundReference(input);
    return invoke(operation, async guard => { if (!port?.[operation]) throw systemBackgroundError('UNSUPPORTED'); return { ref, value: await port[operation]!({ ...ref, namespace }, guard) }; });
  };
  return {
    getSystemBackgroundDownloadCapabilities: () => invoke('getSystemBackgroundDownloadCapabilities', async guard => { if (!port?.getSystemBackgroundDownloadCapabilities) throw systemBackgroundError('UNSUPPORTED'); return systemBackgroundCapabilities(await port.getSystemBackgroundDownloadCapabilities({ namespace }, guard)); }),
    startSystemBackgroundDownload(input: SystemBackgroundDownloadOptions) {
      const wire = snapshotSystemBackgroundOptions(input);
      let receipt: SystemBackgroundDownloadReceipt | undefined;
      return invoke('startSystemBackgroundDownload', async guard => { if (!port?.startSystemBackgroundDownload) throw systemBackgroundError('UNSUPPORTED'); receipt = systemBackgroundReceipt(await port.startSystemBackgroundDownload({ ...wire, namespace }, guard)); return receipt; }).catch(error => { if (receipt) void port?.abandonSystemBackgroundDownload?.({ namespace, bindingId: wire.bindingId, token: receipt.token }).catch(() => {}); throw error; });
    },
    async querySystemBackgroundDownload(input: SystemBackgroundDownloadReference) { const { ref, value } = await referenceCall('querySystemBackgroundDownload', input), result = systemBackgroundReceipt(value); if (result.token !== ref.token) throw systemBackgroundError('NETWORK_ERROR'); return result; },
    async cancelSystemBackgroundDownload(input: SystemBackgroundDownloadReference) { const { ref, value } = await referenceCall('cancelSystemBackgroundDownload', input), result = systemBackgroundReceipt(value); if (result.token !== ref.token) throw systemBackgroundError('NETWORK_ERROR'); return result; },
    claimSystemBackgroundDownload(input: SystemBackgroundDownloadReference): Promise<DownloadFileResult> {
      const ref = snapshotSystemBackgroundReference(input);
      return invoke('claimSystemBackgroundDownload', async guard => {
        if (!port?.claimSystemBackgroundDownload) throw systemBackgroundError('UNSUPPORTED');
        return systemBackgroundClaim(await port.claimSystemBackgroundDownload({ ...ref, namespace }, guard));
      }, value => { void port?.retireSystemBackgroundDownloadFile?.({ fileId: value.file.id }).catch(() => {}); });
    },
    async releaseSystemBackgroundDownload(input: SystemBackgroundDownloadReference) { const { value } = await referenceCall('releaseSystemBackgroundDownload', input); if (value !== null) throw systemBackgroundError('MEDIA_ERROR'); },
    dispose() { disposed = true; },
  };
}
export type SystemBackgroundDownloadAPI = Omit<ReturnType<typeof createSystemBackgroundDownloadAPI>, 'dispose'>;
