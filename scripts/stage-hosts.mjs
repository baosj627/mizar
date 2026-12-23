import { copyFile, cp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import config from '../mizar.config.ts';
import { prepareAppLauncherTables } from './app-launcher-stage.mjs';
import { prepareAppLinks } from './app-links-stage.mjs';
import { normalizePrivacyPrompt } from '../packages/core/privacy-prompt-config.mjs';
import { prepareWebViewResources } from './prepare-webview-resources.mjs';
import { withEditorWebViewConfiguration } from '../packages/core/src/editor-resources.mjs';
import { prepareNativeIdentities } from './prepare-native-identities.mjs';
import { readModulePlan } from '../toolchains/modules/config.mjs';
import { prepareModules } from './prepare-modules.mjs';
import { stageModuleResource } from './module-resources.mjs';
import { readEmbeddedBundleForStage } from './embedded-bundle-stage.mjs';
import { inlineSegments } from './inline-delta.mjs';
import { readIOSDevBaseIdentity } from './ios-dev-base-identity.mjs';
import { conditionalBuildContext, conditionalBundleBaseURL, conditionalStagePlatforms } from '../toolchains/conditional/build-context.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const modulePlan = readModulePlan(root);
const source = resolve(root, 'dist/app/main.lynx.bundle');
const conditionalReceipt = JSON.parse(await readFile(resolve(root, 'dist/app/mizar-conditional.json'), 'utf8').catch(error => {
  if (error.code === 'ENOENT') throw new Error('Conditional compilation receipt is missing; run build:app before stage:hosts');
  throw error;
}));
const stagingContext = conditionalBuildContext('app', config, { ...process.env,
  NODE_ENV: conditionalReceipt.mode, MIZAR_APP_PLATFORM: conditionalReceipt.platform ?? undefined });
const validatedBundle = await readEmbeddedBundleForStage(source, conditionalReceipt);
const embeddedImages = inlineSegments(validatedBundle);
const stagingPlatforms = conditionalStagePlatforms(conditionalReceipt, stagingContext, validatedBundle, process.env.MIZAR_APP_PLATFORM);
// 配置有误先失败，不能在写入其它宿主后悄悄禁用首次启动门禁。
const privacyPrompt = normalizePrivacyPrompt(config.native?.privacy, { appName: config.name });
const compiledModules = JSON.parse(await readFile(resolve(root, 'dist/app/mizar-modules.json'), 'utf8'));
if (compiledModules.fingerprint !== modulePlan.fingerprint) throw new Error('Frontend modules are stale; run build:app before stage:hosts');
const mmkvLicense = resolve(root, 'hosts/LICENSE-MMKV.txt');
const baseURL = conditionalBundleBaseURL(config.bundleUpdate?.baseURL ?? '', conditionalReceipt.platform);
const environment = process.env.MIZAR_ENVIRONMENT || 'production';
if (!/^[a-z][a-z0-9-]*$/.test(environment)) throw new Error('Invalid bundle build environment');
// Verify literal narrow declarations before any staging mutation; never widen
// visibility or overwrite the developer's tracked native metadata.
const appLauncherTables = prepareAppLauncherTables(config.native?.appLauncher, {
  androidManifest: await readFile(resolve(root, 'hosts/android/app/src/main/AndroidManifest.xml'), 'utf8'),
  iosPlist: await readFile(resolve(root, 'hosts/ios/Mizar/Info.plist'), 'utf8'),
  harmonyModule: await readFile(resolve(root, 'hosts/harmony/entry/src/main/module.json5'), 'utf8'),
  iosMaxSchemes: 25,
});
await stat(source);
const iosLinkEntitlements = await readFile(resolve(root, 'hosts/ios/Mizar/Mizar.entitlements'), 'utf8').catch(error => {
  if (error.code === 'ENOENT') return undefined;
  throw error;
});
prepareAppLinks(config.native?.appLinks, {
  androidManifest: await readFile(resolve(root, 'hosts/android/app/src/main/AndroidManifest.xml'), 'utf8'),
  iosPlist: await readFile(resolve(root, 'hosts/ios/Mizar/Info.plist'), 'utf8'),
  harmonyModule: await readFile(resolve(root, 'hosts/harmony/entry/src/main/module.json5'), 'utf8'),
  iosEntitlements: iosLinkEntitlements,
});
// Sync only the framework's identity xcconfig, not the Xcode project or signing.
// This also covers the frontend-build -> stage:hosts -> Xcode workflow.
if (stagingPlatforms.includes('ios')) await prepareNativeIdentities(root);
// ArkTS compiles inside the entry module. Stage our own plugin source; never
// symlink or runtime-import the original commerce checkout.
if (stagingPlatforms.includes('harmony')) {
  const harmonyRequest = resolve(root, 'hosts/harmony/entry/src/main/ets/module/MizarRequest.ets');
  await mkdir(dirname(harmonyRequest), { recursive: true });
  await copyFile(resolve(root, 'plugins/request/native/harmony/MizarRequest.ets'), harmonyRequest);
  if (modulePlan.enabled.nativeTasks || modulePlan.enabled.database) for (const [folder, files] of [
    ['module', ['MizarNativeTasks', 'MizarTaskPolicy', 'MizarTaskContext', ...(modulePlan.enabled.database ? ['MizarTaskDatabase'] : []), ...(modulePlan.enabled.nativeTasks ? ['MizarTaskDigest'] : [])]],
    ['workers', ['MizarTasksWorker']],
  ]) for (const name of files) {
    const target = resolve(root, `hosts/harmony/entry/src/main/ets/${folder}/${name}.ets`);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(resolve(root, `plugins/tasks/native/harmony/${folder}/${name}.ets`), target);
  }
}
for (const destination of [
  'hosts/android/app/src/main/assets/main.lynx.bundle',
  'hosts/ios/Mizar/MizarResources/main.lynx.bundle',
  'hosts/harmony/entry/src/main/resources/rawfile/main.lynx.bundle'
].filter(destination => stagingPlatforms.some(platform => destination.startsWith(`hosts/${platform}/`)))) {
  const target = resolve(root, destination);
  await mkdir(dirname(target), { recursive: true });
  // Use the exact checked snapshot even if another frontend build replaces dist/app.
  await writeFile(target, validatedBundle);
  await writeFile(resolve(dirname(target), 'mizar-host-config.json'), JSON.stringify({ schema: 1, bundleBaseURL: baseURL,
    bundleRevision: conditionalReceipt.bundleRevision, builtinSha: conditionalReceipt.sha256,
    inlineSegments: embeddedImages, appId: config.appId, environment }));
  const platform = destination.startsWith('hosts/android/') ? 'android' : destination.startsWith('hosts/ios/') ? 'ios' : 'harmony';
  if (platform === 'android' || platform === 'harmony') await writeFile(resolve(dirname(target), 'mizar-privacy.json'), JSON.stringify(privacyPrompt));
  await writeFile(resolve(dirname(target), 'mizar-app-launcher.json'), appLauncherTables[platform]);
  await writeFile(resolve(dirname(target), 'mizar-modules.json'), JSON.stringify(modulePlan));
  if (platform === 'ios') await writeFile(resolve(dirname(target), 'mizar-ios-dev-base.json'), JSON.stringify(
    await readIOSDevBaseIdentity(root, { appId: config.appId, environment, nativeConfiguration: config.native })));
  await stageModuleResource({ root, destination:resolve(dirname(target),'mizar-face'), enabled:modulePlan.enabled.faceDetection,
    sources:[{path:resolve(root,'assets/mizar-face')}] });
  await prepareWebViewResources({ sourceDir:resolve(root,'toolchains/webview'),outputDir:resolve(dirname(target),'mizar-webview'),configuration:withEditorWebViewConfiguration(config.native.webView),compiledEditor:true });
  const mapDirectory = resolve(dirname(target), 'local-map');
  await stageModuleResource({ root, destination:mapDirectory, enabled:modulePlan.enabled.map, sources:[
    {path:resolve(root,'toolchains/map')}, {path:resolve(root,'node_modules/leaflet/dist'),prefix:'leaflet'},
    {path:resolve(root,'node_modules/leaflet/LICENSE'),file:'leaflet-LICENSE.txt'},
  ] });
  for (const license of ['LICENSE-SVGA-Apache-2.0.txt', 'LICENSE-SVGA-Harmony.txt']) await copyFile(resolve(root, 'hosts', license), resolve(dirname(target), license));
  // All native products distribute the complete vendor notice, including its
  // bundled third-party terms. The pinned three SDK versions have this same text.
  await copyFile(mmkvLicense, resolve(dirname(target), 'mizar-mmkv-notices.txt'));
  await copyFile(resolve(root, 'packages/core/THIRD_PARTY.md'), resolve(dirname(target), 'mizar-core-NOTICE.md'));
  await copyFile(resolve(root, 'packages/ui/THIRD_PARTY.md'), resolve(dirname(target), 'mizar-ui-NOTICE.md'));
  await copyFile(resolve(root, 'node_modules/lunar-javascript/LICENSE'), resolve(dirname(target), 'lunar-javascript-LICENSE.txt'));
  if (destination.startsWith('hosts/android/')) {
    await copyFile(resolve(root, 'plugins/request/native/android/LICENSE-CRONET.txt'), resolve(dirname(target), 'mizar-cronet-license.txt'));
    await copyFile(resolve(root, 'hosts/android/IMAGE-SERVICE-NOTICE.txt'), resolve(dirname(target), 'mizar-image-service-notices.txt'));
  }
  if (destination.startsWith('hosts/harmony/')) await copyFile(resolve(root, 'hosts/harmony/entry/src/main/cpp/README.md'), resolve(dirname(target), 'mizar-font-glue-NOTICE.md'));
  console.log(`[Mizar] staged ${destination}`);
}
// Harmony compilation consumes a generated source projection of these staged
// resources, so generate it last rather than retaining yesterday's resource set.
for (const platform of stagingPlatforms) await prepareModules(root, { platform });
