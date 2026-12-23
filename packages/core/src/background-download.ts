import type { normalizeDownloadTaskOptions } from './download-task.ts';
import { backgroundDownloadToken as tokenPattern, backgroundDownloadError as error, backgroundDownloadFields as fields, snapshotBackgroundDownloadReference as reference, snapshotBackgroundDownloadOptions } from './background-download-options.ts';
export { backgroundDownloadOperations } from './background-download-options.ts';
import { transferResult } from './transfer.ts';
import { storageInspectionNamespace } from './storage-inspection.mjs';
import type { DownloadFileOptions, DownloadFileResult, MizarErrorCode } from './types.ts';

export interface BackgroundDownloadCapabilities {
  source: 'android-uidt'; start: boolean; query: boolean; cancel: boolean; claim: boolean; release: boolean;
  minimumAndroidApi: 34; survivesRuntimeDispose: true; survivesProcessDeath: false; automaticReplay: false;
}
export interface BackgroundDownloadOptions { request: Omit<DownloadFileOptions, 'signal' | 'onProgress'>; bindingId: string; userInitiated: true }
export interface BackgroundDownloadReference { token: string; bindingId: string }
export interface BackgroundDownloadReceipt {
  token: string; source: 'android-uidt'; state: 'scheduled' | 'running' | 'succeeded' | 'cancelling' | 'cancelled' | 'failed' | 'claimed' | 'unknown';
  receivedBytes: number; totalBytes: number | null; errorCode: MizarErrorCode | null; interrupted: boolean;
  survivesRuntimeDispose: true; survivesProcessDeath: false; automaticReplay: false;
}
/** Private call-lifetime fence. Never serialized or exposed on mz. */
export interface BackgroundDownloadDispatchGuard {active(): boolean}
export interface BackgroundDownloadPort {
  getBackgroundDownloadCapabilities?(wire: {namespace: string}, guard?: BackgroundDownloadDispatchGuard): Promise<unknown>;
  startBackgroundDownload?(wire: {namespace: string; bindingId: string; userInitiated: true; request: ReturnType<typeof normalizeDownloadTaskOptions>}, guard?: BackgroundDownloadDispatchGuard): Promise<unknown>;
  queryBackgroundDownload?(wire: BackgroundDownloadReference & {namespace: string}, guard?: BackgroundDownloadDispatchGuard): Promise<unknown>;
  cancelBackgroundDownload?(wire: BackgroundDownloadReference & {namespace: string}, guard?: BackgroundDownloadDispatchGuard): Promise<unknown>;
  claimBackgroundDownload?(wire: BackgroundDownloadReference & {namespace: string}, guard?: BackgroundDownloadDispatchGuard): Promise<unknown>;
  releaseBackgroundDownload?(wire: BackgroundDownloadReference & {namespace: string}, guard?: BackgroundDownloadDispatchGuard): Promise<unknown>;
}
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
export function validateBackgroundDownloadCapabilities(input: unknown): BackgroundDownloadCapabilities {
  const raw = fields(input, ['source', 'start', 'query', 'cancel', 'claim', 'release', 'minimumAndroidApi', 'survivesRuntimeDispose', 'survivesProcessDeath', 'automaticReplay'], 'NETWORK_ERROR');
  if (Object.keys(raw).length !== 10 || raw.source !== 'android-uidt' || raw.minimumAndroidApi !== 34 || raw.survivesRuntimeDispose !== true || raw.survivesProcessDeath !== false || raw.automaticReplay !== false || ['start','query','cancel','claim','release'].some(key => typeof raw[key] !== 'boolean')) throw error('NETWORK_ERROR');
  return Object.freeze({...raw}) as unknown as BackgroundDownloadCapabilities;
}
export function validateBackgroundDownloadReceipt(input: unknown): BackgroundDownloadReceipt {
  const raw = fields(input, ['token','source','state','receivedBytes','totalBytes','errorCode','interrupted','survivesRuntimeDispose','survivesProcessDeath','automaticReplay'], 'NETWORK_ERROR');
  if (Object.keys(raw).length !== 10 || typeof raw.token !== 'string' || !tokenPattern.test(raw.token) || raw.source !== 'android-uidt'
    || typeof raw.state !== 'string' || !['scheduled','running','succeeded','cancelling','cancelled','failed','claimed','unknown'].includes(raw.state) || !Number.isSafeInteger(raw.receivedBytes) || (raw.receivedBytes as number) < 0 || (raw.receivedBytes as number) > 52428800
    || !(raw.totalBytes === null || Number.isSafeInteger(raw.totalBytes) && (raw.totalBytes as number) >= (raw.receivedBytes as number) && (raw.totalBytes as number) <= 52428800)
    || !(raw.errorCode === null || typeof raw.errorCode === 'string' && ['CANCELLED','TIMEOUT','NETWORK_ERROR','MEDIA_ERROR','STORAGE_ERROR','SYSTEM_ERROR','RESOURCE_EXHAUSTED'].includes(raw.errorCode)) || typeof raw.interrupted !== 'boolean'
    || raw.survivesRuntimeDispose !== true || raw.survivesProcessDeath !== false || raw.automaticReplay !== false
    || ['scheduled','running','succeeded','claimed'].includes(raw.state) && raw.errorCode !== null) throw error('NETWORK_ERROR');
  return Object.freeze({...raw}) as unknown as BackgroundDownloadReceipt;
}
/** Job lifetime is explicitly OS/native-owned. Disposing the facade does not
 * cancel an acknowledged job or replay its request. Keep its secret token. */
export function createBackgroundDownloadAPI(source: {namespace: string; port?: BackgroundDownloadPort; run: Runner; assertActive(): void; development?: boolean}) {
  const namespace = storageInspectionNamespace(source.namespace), port = source.port; let disposed = false;
  const active = () => {source.assertActive(); if (disposed) throw error('CANCELLED');};
  async function invoke<T>(operation: string, work: (guard: BackgroundDownloadDispatchGuard) => Promise<T>) {
    active(); let waiting = true;
    const guard = {active: () => {if (!waiting || disposed) return false; try {source.assertActive(); return true;} catch {return false;}}};
    try {return await source.run(operation, 'NETWORK_ERROR', async () => {active(); if (!guard.active()) throw error('CANCELLED'); const result = await work(guard); active(); if (!guard.active()) throw error('CANCELLED'); return result;});}
    finally {waiting = false;}
  }
  const call = (operation: keyof BackgroundDownloadPort, value: BackgroundDownloadReference) => invoke(operation, async guard => {if (!port?.[operation]) throw error('UNSUPPORTED'); return await (port[operation] as (wire: BackgroundDownloadReference & {namespace: string}, guard: BackgroundDownloadDispatchGuard) => Promise<unknown>)({...value, namespace}, guard);});
  return {
    getBackgroundDownloadCapabilities: () => invoke('getBackgroundDownloadCapabilities', async guard => {if (!port?.getBackgroundDownloadCapabilities) throw error('UNSUPPORTED'); return validateBackgroundDownloadCapabilities(await port.getBackgroundDownloadCapabilities({namespace}, guard));}),
    startBackgroundDownload(input: BackgroundDownloadOptions) {
      const { request, bindingId } = snapshotBackgroundDownloadOptions(input, source.development);
      return invoke('startBackgroundDownload', async guard => {if (!port?.startBackgroundDownload) throw error('UNSUPPORTED'); return validateBackgroundDownloadReceipt(await port.startBackgroundDownload({namespace,bindingId,userInitiated:true,request}, guard));});
    },
    queryBackgroundDownload: async (input: BackgroundDownloadReference) => {const owned=reference(input),result=validateBackgroundDownloadReceipt(await call('queryBackgroundDownload', owned));if(result.token!==owned.token)throw error('NETWORK_ERROR');return result;},
    cancelBackgroundDownload: async (input: BackgroundDownloadReference) => {const owned=reference(input),result=validateBackgroundDownloadReceipt(await call('cancelBackgroundDownload', owned));if(result.token!==owned.token)throw error('NETWORK_ERROR');return result;},
    claimBackgroundDownload: async (input: BackgroundDownloadReference): Promise<DownloadFileResult> => {const owned=reference(input);return transferResult(await call('claimBackgroundDownload', owned) as DownloadFileResult, true);},
    releaseBackgroundDownload: async (input: BackgroundDownloadReference) => {const owned=reference(input);if (await call('releaseBackgroundDownload', owned) !== null) throw error('MEDIA_ERROR');},
    dispose() {disposed = true;},
  };
}
export type BackgroundDownloadAPI = Omit<ReturnType<typeof createBackgroundDownloadAPI>, 'dispose'>;
