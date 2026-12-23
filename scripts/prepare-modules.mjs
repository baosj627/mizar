import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModulePlan } from '../toolchains/modules/config.mjs';
import { prepareIOSModules } from './prepare-ios-modules.mjs';
import { prepareAndroidModules } from './prepare-android-modules.mjs';
import { prepareHarmonyModules } from './prepare-harmony-modules.mjs';
export async function prepareModules(root, { platform } = {}) {
  if (platform !== undefined && !['android', 'ios', 'harmony'].includes(platform)) throw new Error('Unknown native module target');
  const plan = readModulePlan(root);
  if (!platform || platform === 'android') await prepareAndroidModules(root, plan);
  if (!platform || platform === 'ios') await prepareIOSModules(root, plan);
  if (!platform || platform === 'harmony') await prepareHarmonyModules(root, plan);
  return plan;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arguments_ = process.argv.slice(2);
  if (arguments_.length > 1) throw new Error('Usage: prepare-modules.mjs [android|ios|harmony]');
  const plan = await prepareModules(fileURLToPath(new URL('..', import.meta.url)), { platform: arguments_[0] });
  console.log(`[Mizar] modules enabled: ${plan.enabledModules.join(', ') || 'none'}; disabled: ${plan.disabledModules.join(', ') || 'none'}`);
  console.log('[Mizar] Native dependency changes require native rebuild (iOS may require pod install); not a hot-update switch.');
}
