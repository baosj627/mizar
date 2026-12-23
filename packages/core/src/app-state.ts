import { MizarError } from './errors.ts';
import { createObservedSnapshotAPI } from './observed-snapshot.ts';
import type { MizarAdapter } from './types.ts';
export interface AppStateSnapshot {
  state: 'foreground' | 'inactive' | 'background' | 'unknown';
  source: 'android-activity' | 'ios-scene' | 'harmony-ability' | 'document' | 'mini-program';
  /** Observation time in Unix milliseconds, not app launch time. */
  timestamp: number;
}
export interface AppStateAPI {
  getAppState(): Promise<AppStateSnapshot>;
  onAppStateChange(listener: (value: AppStateSnapshot) => void | Promise<void>): Promise<() => void>;
}
export interface AppStatePort {
  getAppState?(): Promise<AppStateSnapshot>;
  subscribeAppState?(publish: (value: AppStateSnapshot) => void): Promise<() => void> | (() => void);
}
export function validateAppState(value: unknown): AppStateSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MizarError('SYSTEM_ERROR', 'Invalid application state receipt');
  const read = (key: string) => {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field || !Object.prototype.hasOwnProperty.call(field, 'value')) throw new MizarError('SYSTEM_ERROR', 'Invalid application state receipt');
    return field.value;
  };
  const state = read('state'), source = read('source'), timestamp = read('timestamp');
  if (!['foreground', 'inactive', 'background', 'unknown'].includes(state)
    || !['android-activity', 'ios-scene', 'harmony-ability', 'document', 'mini-program'].includes(source)
    || !Number.isSafeInteger(timestamp) || timestamp < 0) throw new MizarError('SYSTEM_ERROR', 'Invalid application state receipt');
  return { state, source, timestamp };
}
/** One real app source, distinct from route visibility and the runtime-local event bus. */
export function createAppStateAPI(adapter: MizarAdapter | undefined): AppStateAPI & { dispose(): void } {
  const owner = createObservedSnapshotAPI({ name: 'Application state', operation: 'onAppStateChange', read: adapter?.getAppState?.bind(adapter), subscribe: adapter?.subscribeAppState?.bind(adapter), validate: validateAppState, key: value => `${value.state}:${value.source}` });
  return { getAppState: owner.read, onAppStateChange: owner.subscribe, dispose: owner.dispose };
}
