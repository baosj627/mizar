import type { SystemPreferencesSnapshot } from '../../core/src/index.ts';
export function createWebSystemPreferences(browser: Window | undefined | null, publish?: (value: SystemPreferencesSnapshot & { subscriptionId: string }) => void): {
  capabilities(): { read: boolean; subscribe: boolean };
  getSystemPreferences(): Promise<SystemPreferencesSnapshot>;
  subscribeSystemPreferences(listener: (value: SystemPreferencesSnapshot) => void): () => void;
  invoke(action: string, input: unknown): Promise<SystemPreferencesSnapshot | null>;
  dispose(): void;
};
