import type { Mizar } from '@mizar/core';
import { installPlugins } from '@mizar/plugin-sdk';
import { applicationPlugins } from './plugins.ts';
import sculpture from './assets/brand/mizar-sculpture.png';

/** Shared application startup hook. Put portable startup work here. */
export async function initializeApplication(runtime: Mizar, beforeLaunch?: () => Promise<boolean>) {
  const installation = await installPlugins(runtime, applicationPlugins);
  try {
    runtime.setUiHapticsEnabled(true);
    // 从上一版恢复页面不属于冷启动，即使目标页面已经下线也不重播启动页。
    if (beforeLaunch && await beforeLaunch()) return installation;
  } catch (error) {
    await installation.dispose();
    throw error;
  }
  // The shared overlay mounts after initialization; do not wait for it to close.
  void runtime.showLaunchScreen({
    presentation: 'content',
    image: sculpture,
    title: '开阳 Mizar',
    description: '一套代码，让想法自由生长',
    actionText: '开始体验',
    skipText: '跳过',
    duration: 2000,
    skipAfter: 0,
  }).catch(error => {
    if (error?.code === 'CANCELLED' || error?.code === 'UNSUPPORTED') return;
    console.warn('[Mizar:launch]', error?.code ?? 'SYSTEM_ERROR', error?.message ?? String(error));
  });
  return installation;
}
