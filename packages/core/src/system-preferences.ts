import type { MizarAdapter } from './types.ts';
import { createObservedSnapshotAPI } from './observed-snapshot.ts';
import { validateSystemPreferences, systemPreferencesKey } from './system-preferences-validation.mjs';
export interface SystemPreferencesSnapshot {
  theme: 'light' | 'dark' | null;
  language: string | null;
  region: string | null;
  timeZone: string | null;
  /** East-positive offset at the observation time; not a fixed zone offset. */
  utcOffsetMinutes: number | null;
  /** OS text scale; iOS uses its default body Dynamic Type size divided by 17 pt. */
  fontScale: number | null;
  source: 'android-configuration' | 'ios-traits' | 'harmony-configuration' | 'browser' | 'mini-program';
  timestamp: number;
}
export interface SystemPreferencesAPI {
  getSystemPreferences(): Promise<SystemPreferencesSnapshot>;
  /** Actual initial snapshot, then source-observed changes; remove on page unload. */
  onSystemPreferencesChange(listener: (value: SystemPreferencesSnapshot) => void | Promise<void>): Promise<() => void>;
}
export interface SystemPreferencesPort {
  getSystemPreferences?(): Promise<SystemPreferencesSnapshot>;
  subscribeSystemPreferences?(publish: (value: SystemPreferencesSnapshot) => void): Promise<() => void> | (() => void);
}
export function createSystemPreferencesAPI(adapter: MizarAdapter | undefined): SystemPreferencesAPI & { dispose(): void } {
  const owner = createObservedSnapshotAPI({ name: 'System preferences', operation: 'onSystemPreferencesChange', read: adapter?.getSystemPreferences?.bind(adapter), subscribe: adapter?.subscribeSystemPreferences?.bind(adapter), validate: validateSystemPreferences, key: systemPreferencesKey });
  return { getSystemPreferences: owner.read, onSystemPreferencesChange: owner.subscribe, dispose: owner.dispose };
}
