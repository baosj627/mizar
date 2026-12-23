import type { AppStateSnapshot } from '../../core/src/index.ts';
export function createWebAppState(browser: unknown, publish?: (value: AppStateSnapshot & { subscriptionId: string }) => void): {
  capabilities(): { read: boolean; subscribe: boolean };
  getAppState(): Promise<AppStateSnapshot>;
  subscribeAppState(publish: (value: AppStateSnapshot) => void): () => void;
  invoke(action: string, input: unknown): Promise<unknown>;
  dispose(): void;
};
