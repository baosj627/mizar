import type { AppEnterSnapshot } from '../../core/src/app-enter.ts';
export function createWebAppEnter(browser: unknown, publish?: (value: AppEnterSnapshot & { subscriptionId: string }) => void): {
  capabilities(): { launch: boolean; enter: boolean; subscribe: boolean };
  getLaunchOptions(): Promise<AppEnterSnapshot>; getEnterOptions(): Promise<AppEnterSnapshot>;
  subscribeAppEnter(listener: (value: AppEnterSnapshot) => void): () => void;
  invoke(action: string, input: unknown): Promise<unknown>; dispose(): void;
};
