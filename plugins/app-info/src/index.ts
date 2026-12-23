import type { MizarCapabilities, MizarTarget } from '@mizar/core';
import { definePlugin } from '@mizar/plugin-sdk';

export interface AppInfo {
  appId: string;
  environment: string;
  target: MizarTarget;
  capabilities: MizarCapabilities;
}

/** Shared framework context only: no bundle ID, account ID or native SDK claim. */
export const appInfoPlugin = definePlugin({
  name: 'app-info',
  version: '0.1.0',
  setup(context) {
    return {
      methods: {
        getInfo(_args?: unknown): AppInfo {
          return {
            appId: context.appId,
            environment: context.environment,
            target: context.target,
            capabilities: context.api.getCapabilities(),
          };
        },
      },
    };
  },
});
