import type { Mizar } from '@mizar/core';
import { installPlugins } from '@mizar/plugin-sdk';
import { applicationPlugins } from './plugins.ts';

export async function initializeApplication(runtime: Mizar, beforeLaunch?: () => Promise<boolean>) {
  const installation = await installPlugins(runtime, applicationPlugins);
  try {
    runtime.setUiHapticsEnabled(true);
    await beforeLaunch?.();
    return installation;
  } catch (error) {
    await installation.dispose();
    throw error;
  }
}
