import { MizarError } from './errors.ts';
import { createObservedSnapshotAPI } from './observed-snapshot.ts';
import { validateAppEnter, copyAppEnter, appEnterKey } from './app-enter-validation.mjs';
export interface AppEnterSnapshot {
  kind: 'launch' | 'reenter';
  source: 'android-activity' | 'ios-scene' | 'harmony-ability' | 'document' | 'mini-program';
  /** Source-owned actual-entry sequence. Same payload with a new sequence is still a new entry. */
  sequence: number;
  /** Unix milliseconds when that source actually observed the entry, not query time. */
  timestamp: number;
  url: string | null; action: string | null; path: string | null; scene: string | number | null;
  parameters: Record<string, string | number | boolean | null> | null;
  /** Scalar metadata projection is complete; null/false denotes unknown reentry data. */
  parametersComplete: boolean;
}
export interface AppEnterAPI {
  getLaunchOptions(): Promise<AppEnterSnapshot>;
  getEnterOptions(): Promise<AppEnterSnapshot>;
  onAppEnter(listener: (value: AppEnterSnapshot) => void | Promise<void>): Promise<() => void>;
}
export interface AppEnterPort {
  getLaunchOptions?(): Promise<AppEnterSnapshot>;
  getEnterOptions?(): Promise<AppEnterSnapshot>;
  subscribeAppEnter?(publish: (value: AppEnterSnapshot) => void): Promise<() => void> | (() => void);
}
export function createAppEnterAPI(port: AppEnterPort | undefined): AppEnterAPI & { dispose(): void } {
  let disposed = false, launch: AppEnterSnapshot | undefined;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Application entry owner was disposed'); };
  const owner = createObservedSnapshotAPI({ name: 'Application entry', operation: 'onAppEnter',
    read: port?.getEnterOptions?.bind(port), subscribe: port?.subscribeAppEnter?.bind(port),
    validate: validateAppEnter, key: appEnterKey, copy: copyAppEnter });
  return {
    async getLaunchOptions() {
      active(); if (launch) return copyAppEnter(launch);
      if (!port?.getLaunchOptions) throw new MizarError('UNSUPPORTED', 'Launch options are unavailable');
      const raw = await port.getLaunchOptions(); active();
      let receipt: AppEnterSnapshot;
      try { receipt = validateAppEnter(raw); if (receipt.kind !== 'launch') throw new Error(); }
      catch { throw new MizarError('SYSTEM_ERROR', 'Invalid launch options receipt', { operation: 'getLaunchOptions' }); }
      if (!launch) launch = receipt;
      return copyAppEnter(launch);
    },
    getEnterOptions: owner.read,
    onAppEnter: owner.subscribe,
    dispose() { if (disposed) return; disposed = true; launch = undefined; owner.dispose(); },
  };
}
