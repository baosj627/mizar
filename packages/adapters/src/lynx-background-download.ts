import { MizarError } from '../../core/src/errors.ts';
import type { BackgroundDownloadDispatchGuard, BackgroundDownloadPort } from '../../core/src/background-download.ts';
import { backgroundDownloadOperations } from '../../core/src/background-download.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import type { DownloadFileResult } from '../../core/src/types.ts';

/** No runtime-wide listener owns the native job. Acknowledged receipts survive
 * facade disposal; only unclaimed late replies are abandoned by exact token. */
export function createLynxBackgroundDownload(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<unknown>, operations: Set<string>, ownedFiles: Set<string>, enabled: () => boolean = () => false): BackgroundDownloadPort & {available(): boolean; dispose(): void} {
  let disposed = false; const caller = bridge ? createBridgeCaller(bridge, 30000) : undefined;
  const available = () => !disposed && enabled() === true && !!bridge?.invoke && backgroundDownloadOperations.every(action => operations.has(action)) && operations.has('releaseFiles') && operations.has('abandonBackgroundDownload');
  const abandon = (value: unknown, wire: Record<string, unknown>) => {const token = (value as {token?: unknown})?.token;if(typeof token !== 'string')return;try {bridge?.invoke?.('abandonBackgroundDownload', JSON.stringify({namespace:wire.namespace,bindingId:wire.bindingId,token}),()=>undefined);}catch{/* Original OS owner retains actual cleanup obligation. */}};
  async function invoke(action: string, wire: Record<string, unknown>, guard?: BackgroundDownloadDispatchGuard): Promise<unknown> {
    await ready; if (disposed || guard?.active() === false) throw new MizarError('CANCELLED', 'Background download facade retired');
    if (!available() || !caller) throw new MizarError('UNSUPPORTED', 'Actual OS-owned background download lifecycle is not declared');
    const late = action === 'startBackgroundDownload' ? (value: unknown) => abandon(value,wire) : action === 'claimBackgroundDownload' ? (value: unknown) => {const id=(value as DownloadFileResult)?.file?.id;if(typeof id==='string')try{bridge?.invoke?.('releaseFiles',JSON.stringify({ids:[id]}),()=>undefined);}catch{}} : undefined;
    const value = await caller.call('invoke', [action, JSON.stringify(wire)], 30000, late);
    if (disposed || guard?.active() === false) {late?.(value); throw new MizarError('CANCELLED', 'Background download facade retired');}
    if (action === 'claimBackgroundDownload') {const id=(value as DownloadFileResult)?.file?.id;if(typeof id==='string')ownedFiles.add(id);}
    return value;
  }
  return {
    available,
    getBackgroundDownloadCapabilities: (wire, guard) => invoke('getBackgroundDownloadCapabilities', wire, guard),
    startBackgroundDownload: (wire, guard) => {const {signal:_signal,onProgress:_callback,...request}=wire.request;return invoke('startBackgroundDownload',{...wire,request}, guard);},
    queryBackgroundDownload: (wire, guard) => invoke('queryBackgroundDownload',{...wire}, guard),
    cancelBackgroundDownload: (wire, guard) => invoke('cancelBackgroundDownload',{...wire}, guard),
    claimBackgroundDownload: (wire, guard) => invoke('claimBackgroundDownload',{...wire}, guard),
    releaseBackgroundDownload: (wire, guard) => invoke('releaseBackgroundDownload',{...wire}, guard),
    dispose(){if(disposed)return;disposed=true;caller?.dispose();},
  };
}
