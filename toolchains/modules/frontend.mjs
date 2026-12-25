import { resolve } from 'node:path';
import { readModulePlan } from './config.mjs';
/** Build aliases remove private feature runtimes while retaining the stable mz contract. */
export function frontendModuleConfiguration(root, options = {}) {
  const plan = readModulePlan(root, options.configurationFile, options.target);
  const disabled = resolve(root, 'toolchains/modules/disabled-adapters.mjs');
  const aliases = {};
  const exclude = files => { for (const file of files) aliases[resolve(root, 'packages/adapters/src', file) + '$'] = disabled; };
  if (!plan.enabled.audio) exclude(['lynx-audio.ts', 'lynx-audio-routing.ts', 'web-audio.mjs', 'taro-audio.ts']);
  if (!plan.enabled.videoPlayer) exclude(['lynx-video-player.ts', 'web-video-player.mjs', 'taro-video-player.ts']);
  if (!plan.enabled.videoProcessing) exclude(['lynx-video-processing.ts']);
  if (!plan.enabled.camera) exclude(['lynx-camera.ts', 'web-camera.mjs', 'taro-camera.ts']);
  if (!plan.enabled.imageProcessing) exclude(['lynx-image-pixels.ts']);
  if (!plan.enabled.database && !plan.enabled.nativeTasks) exclude(['lynx-native-tasks.ts']);
  if (!plan.enabled.scan) exclude(['taro-qr-decoder.ts']);
  if (!plan.enabled.faceDetection) exclude(['taro-face.ts']);
  return { plan, aliases: {
    ...aliases,
    ...(!plan.enabled.lunar ? { [resolve(root, 'packages/core/src/calendar-data.ts') + '$']: resolve(root, 'toolchains/modules/disabled-lunar.ts') } : {}),
    ...(!plan.enabled.regionData ? { [resolve(root, 'packages/core/src/regions.ts') + '$']: resolve(root, 'toolchains/modules/disabled-regions.ts') } : {}),
  } };
}
