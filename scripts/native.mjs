import { spawnTool } from './tool-process.mjs';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createNativePlan, workspaceDirectory } from './native-plan.mjs';
import { archiveArtifact } from './native-artifact.mjs';
import { archiveAndroidArmApks } from './android-arm-apks.mjs';
import { acquireBuildOutputLock } from './build-output-lock.mjs';
import { readVerifiedIndex, auditAndroidApk } from './upstream/android/verify.mjs';
import { verifyHarmonyFontGlue } from './verify-harmony-font-glue.mjs';
import JSON5 from 'json5';
import { prepareNativeIdentities } from './prepare-native-identities.mjs';
import { verifyAndroidIdentity, verifyAndroidSigners } from './verify-android-identity.mjs';
import { verifyHarmonyIdentity } from './verify-harmony-identity.mjs';
import { prepareModules } from './prepare-modules.mjs';
import { buildRustPlugins, enabledRustPlugins, rustIOSFlags } from './rust-plugins.mjs';
import { readModulePlan } from '../toolchains/modules/config.mjs';
import { needsHarmonyDependencyInstall, markHarmonyDependenciesInstalled } from './prepare-harmony-modules.mjs';
import { verifyIOSModules } from './verify-ios-modules.mjs';
import { verifyHarmonyModules } from './verify-harmony-modules.mjs';
import { prepareIOSLocalSigning } from './ios-local-signing.mjs';
import { readDevtoolsSigning } from './devtools-signing.mjs';
import { needsIOSPodInstall, installIOSPodsWithReceipt } from './ios-pod-inputs.mjs';
import { exportIOSDevelopmentIPA } from './ios-ipa.mjs';
import harmonyLocalSigning from './harmony-local-signing.cjs';
import { signHarmonyLocalArtifact } from './sign-harmony-local.mjs';
import { toolEnvironment, harmonyToolEnvironment, androidJavaEnvironment } from './tool-paths.mjs';
import { harmonyAcceptsProjectPath, runHarmonyAsciiBuild } from './harmony-ascii-build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let nativeInterrupted = false;
let nativeBuildLock;
const nativeAbort = new AbortController();
const markNativeInterrupted = () => { nativeInterrupted = true; nativeAbort.abort(); };
process.on('SIGINT', markNativeInterrupted);
process.on('SIGTERM', markNativeInterrupted);
const [action, platform, profile, ...flags] = process.argv.slice(2);
try {
if (action === 'setup') {
  if (profile || flags.length || !['ios', 'harmony'].includes(platform)) throw new Error('Usage: native.mjs setup <ios|harmony>');
  await setup(platform);
} else if (action === 'build') {
  let splitArm, harmonyEmulator = false, archive = false, ideSigning = false;
  let configuration = 'debug', dryRun = false, device, physical = false, signed = false, ipa = false;
  for (let index = 0; index < flags.length; index++) {
    if (flags[index] === '--configuration') configuration = flags[++index];
    else if (flags[index] === '--dry-run') dryRun = true;
    else if (flags[index] === '--split-arm' || flags[index] === '--universal') {
      if (platform !== 'android' || splitArm !== undefined) throw new Error('Select one APK format for Android only');
      splitArm = flags[index] === '--split-arm';
    }
    else if (flags[index] === '--archive') archive = true;
    else if (flags[index] === '--device') {
      device = flags[++index];
      if (!device || device.startsWith('--')) throw new Error('--device requires an exact iOS device identifier');
    }
    else if (flags[index] === '--physical') physical = true;
    else if (flags[index] === '--signed') signed = true;
    else if (flags[index] === '--ide-signing' && !ideSigning) ideSigning = true;
    else if (flags[index] === '--harmony-emulator') harmonyEmulator = true;
    else if (flags[index] === '--ipa') ipa = true;
    else throw new Error(`Unknown option: ${flags[index]}`);
  }
  const signingFile = process.env.MIZAR_DEVTOOLS_SIGNING_FILE;
  delete process.env.MIZAR_DEVTOOLS_SIGNING_FILE;
  delete process.env.MIZAR_DEVTOOLS_ANDROID_SIGNING_FILE;
  if (ideSigning && (dryRun || harmonyEmulator || device || (platform === 'ios' && !ipa && !archive))) {
    throw new Error('DevTools signing requires an actual native package build');
  }
  const custom = ideSigning ? readDevtoolsSigning(signingFile, { platform, profile, configuration }) : undefined;
  if (custom?.harmony) signed = true;
  const plan = createNativePlan({ root, platform, profile, configuration, device, physical, signed, harmonyEmulator, ipa, splitArm, archive,
    androidSigning: !!custom?.androidFile,
    environment: ipa ? { ...process.env, NODE_ENV: 'development', MIZAR_ENVIRONMENT: 'development' } : process.env });
  if (dryRun) {
    // Plans do not print the inherited process environment or any credentials.
    console.log(JSON.stringify({ platform, profile, configuration, bundleId: plan.bundleId, splitArm: plan.splitArm,
      cwd: plan.cwd, command: plan.command, args: plan.args, source: plan.source, output: plan.output, signing: plan.signing, ipa: plan.ipa }, null, 2));
  } else {
    await build(plan, custom);
  }
} else throw new Error('Usage: native.mjs build <android|ios|harmony> <app|explorer> [--configuration debug|release] [--split-arm|--universal (Android)] [--ipa (iOS Debug)|--archive (iOS Release)] [--signed (Harmony or Android Release)] [--dry-run]');
} finally {
  process.removeListener('SIGINT', markNativeInterrupted);
  process.removeListener('SIGTERM', markNativeInterrupted);
}

async function setup(target, skipIOSSigning = false) {
  const environment = toolEnvironment(root);
  await prepareModules(root, { platform: target });
  if (target === 'ios') {
    if (process.platform !== 'darwin') throw new Error('iOS build/setup requires macOS, Xcode and CocoaPods');
    await prepareNativeIdentities(root);
    if (!skipIOSSigning) await prepareIOSLocalSigning(root);
    await installIOSPodsWithReceipt(root, () => run(environment.MIZAR_POD || 'pod', ['install'], resolve(root, 'hosts/ios'), environment));
  } else {
    const ohpm = environment.MIZAR_OHPM;
    if (!ohpm || !existsSync(ohpm)) throw new Error('DevEco OHPM was not found; run pnpm doctor --platform harmony and configure .mizar.tools.local.json if needed');
    await run(ohpm, ['install', '--all'], resolve(root, 'hosts/harmony'), harmonyToolEnvironment(environment));
    await markHarmonyDependenciesInstalled(root);
  }
}
async function build(plan, custom) {
  const modulePlan = readModulePlan(root);
  let androidUpstreamIndex;
  let localHarmonySignature;
  let iosOverride;
  const resolveCustomHarmony = custom?.harmony ? (project, product, options) => {
    const signing = harmonyLocalSigning.resolveDirectHarmonySigning(project, product, {
      ...options, getLocalSigning: () => custom.harmony
    });
    if (signing?.profileType !== plan.configuration || signing.bundleId !== plan.bundleId) {
      throw new Error('Harmony signing profile must match the selected build mode and product');
    }
    return signing;
  } : undefined;
  if (plan.platform === 'ios' && process.platform !== 'darwin') throw new Error('iOS compile-only builds require macOS');
  if (plan.platform === 'harmony' && plan.signing === 'configured-harmony-signature') {
    if (resolveCustomHarmony) {
      resolveCustomHarmony(root, plan.profile, { environment: plan.environment });
    } else if (harmonyLocalSigning.hasDirectHarmonySigning(root, plan.profile)) {
      harmonyLocalSigning.validateHarmonyLocalSigning(root, plan.profile, { environment: plan.environment });
    } else {
      const profile = harmonyLocalSigning.mergeHarmonyLocalSigning(root, JSON5.parse(await readFile(resolve(plan.cwd, 'build-profile.json5'), 'utf8')), { environment: plan.environment }, plan.profile);
      const product = profile.app?.products?.find(item => item.name === plan.profile);
      if (!product?.signingConfig || !profile.app?.signingConfigs?.some(item => item.name === product.signingConfig)) {
        throw new Error(`Harmony ${plan.profile} 尚未配置签名。请先在 DevEco Studio 为这个产品配置自己的调试签名，再运行 dev:harmony；不会自动创建证书、登录账号或安装 unsigned HAP。`);
      }
    }
  }
  if (plan.platform === 'android') {
    plan.environment.MIZAR_NODE_EXECUTABLE = process.execPath;
    // Fail before staging a bundle if a release lacks any pinned source rebuild.
    // Debug may use a deliberately partial index for SDK integration testing.
    if (plan.configuration === 'release' || existsSync(resolve(root, '.cache/upstream/android/maven-index.json'))) androidUpstreamIndex = readVerifiedIndex({ release: plan.configuration === 'release' });
    // Choose the framework's JDK in the child process only. A global JAVA_HOME
    // may belong to another project (this machine's points to Java 17).
    plan.environment = androidJavaEnvironment(plan.environment).environment;
  }
  const lock = acquireBuildOutputLock(root, 'native-build', 'build');
  nativeBuildLock = lock;
  const releaseOnExit = () => lock.release();
  process.once('exit', releaseOnExit);
  try {
    console.log(`[Mizar] native ${plan.platform}/${plan.profile}/${plan.configuration}; shared frontend + shared host`);
    await run(process.execPath, [resolve(root, 'scripts/check-workspace.mjs')], root);
    const rustPlugins = enabledRustPlugins(root, undefined, plan.platform);
    await prepareModules(root, { platform: plan.platform });
    if (rustPlugins.length) console.log('[Mizar] Rust: ' + rustPlugins.join(', '));
    if (plan.platform === 'ios' && rustPlugins.length) {
      buildRustPlugins(root, 'ios', { sdk: plan.physical ? 'iphoneos' : 'iphonesimulator' });
      plan.args.splice(plan.archivePath ? -3 : -1, 0, ...rustIOSFlags(rustPlugins, undefined, root));
    }
    if (plan.platform === 'ios') {
      await prepareNativeIdentities(root);
      if (!custom?.ios) await prepareIOSLocalSigning(root);
    }
    if (plan.platform === 'ios') {
      const manifest = await readFile(resolve(plan.cwd, 'Pods/Manifest.lock'), 'utf8').catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
      const localPodsChanged = await needsIOSPodInstall(root);
      if (localPodsChanged) console.log('[Mizar] 本地 iOS 插件结构变化或安装记录缺失，重新准备 Pods');
      if (!manifest || /^  - SVGAPlayerFork(?:\s|\()/m.test(manifest) !== modulePlan.enabled.svga || localPodsChanged) await setup('ios', !!custom?.ios);
    }
    if (plan.platform === 'harmony' && (needsHarmonyDependencyInstall(root) || !existsSync(resolve(plan.cwd, '.generated/mizar-entry/oh_modules/@lynx/lynx')))) await setup('harmony');
    const frontendEnvironment = { ...plan.environment, MIZAR_APP_PLATFORM: plan.platform, MIZAR_NATIVE_ASSET_DELIVERY: 'embedded' };
    await run(process.execPath, [resolve(root, 'scripts/mizar.mjs'), 'build', 'app'], root, frontendEnvironment);
    await run(process.execPath, [resolve(root, 'scripts/stage-hosts.mjs')], root, frontendEnvironment);
    if (plan.platform === 'harmony' && (needsHarmonyDependencyInstall(root) || !existsSync(resolve(plan.cwd, '.generated/mizar-entry/oh_modules/@lynx/lynx')))) await setup('harmony');
    if (readModulePlan(root).fingerprint !== modulePlan.fingerprint) throw new Error('Modules changed during native build preparation; rebuild with one configuration');
    if (custom?.ios) iosOverride = await prepareIOSLocalSigning(root, { override: custom.ios });
    // A top-level "Resources" makes Foundation treat an iOS flat .app as a
    // legacy bundle and ignore its real root Info.plist. Incremental Xcode
    // output may retain the obsolete folder after the file reference changes.
    // Clean only this plan's known generated DerivedData, never source/data.
    const previousBuild = await readFile(resolve(plan.output, 'build-info.json'), 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
    const modulesChanged = previousBuild?.modules?.fingerprint ? previousBuild.modules.fingerprint !== modulePlan.fingerprint : modulePlan.disabledModules.length > 0;
    if (plan.platform === 'ios' && (existsSync(resolve(plan.source, 'Resources')) || (modulesChanged && existsSync(resolve(plan.cwd, 'build'))))) {
      console.log('[Mizar] Cleaning this generated iOS product to avoid obsolete module objects/resources');
      const derivedIndex = plan.args.indexOf('-derivedDataPath');
      const expectedDerivedData = resolve(plan.cwd, 'build');
      if (plan.args.at(-1) !== (plan.archivePath ? 'archive' : 'build') || derivedIndex < 0 || plan.args[derivedIndex + 1] !== expectedDerivedData
          || workspaceDirectory(root, 'hosts/ios/build') !== expectedDerivedData
          || ['SYMROOT','OBJROOT','BUILD_DIR','CONFIGURATION_BUILD_DIR'].some(key => key in plan.environment)) throw new Error('Refusing to clean a non-framework iOS build directory');
      await run(plan.command, [...plan.args.slice(0, plan.archivePath ? -3 : -1), 'clean'], plan.cwd, plan.environment);
    }
    // 模拟器始终使用独立的无签名构建目录，不改动开发者的 DevEco 工程或复用旧签名产物。
    if (resolveCustomHarmony) {
      const localDebugSdk = plan.configuration === 'debug' && plan.environment.MIZAR_HARMONY_DEBUG_SDK === 'local';
      await runHarmonyAsciiBuild(root, { ...plan, localDebugSdk, devtoolsDirect: true }, { signal: nativeAbort.signal });
    } else if (plan.platform === 'harmony' && plan.configuration === 'debug' && plan.environment.MIZAR_HARMONY_DEBUG_SDK === 'local') {
      // 无线调试使用本机 DevEco 的编译 SDK；仅作用于本次临时工程，不改变签名、目标和兼容版本。
      await runHarmonyAsciiBuild(root, { ...plan, localDebugSdk: true }, { signal: nativeAbort.signal });
    } else if (plan.platform === 'harmony' && (plan.harmonyEmulator || !harmonyAcceptsProjectPath(plan.cwd))) await runHarmonyAsciiBuild(root, plan, { signal: nativeAbort.signal });
    else if (custom?.androidFile) await run(plan.command, plan.args, plan.cwd, {
      ...plan.environment, MIZAR_DEVTOOLS_ANDROID_SIGNING_FILE: custom.androidFile
    });
    else await run(plan.command, plan.args, plan.cwd, plan.environment);
    if (plan.signing === 'configured-harmony-signature' && (resolveCustomHarmony || harmonyLocalSigning.hasDirectHarmonySigning(root, plan.profile))) {
      localHarmonySignature = await signHarmonyLocalArtifact(root, plan, { resolveDirectHarmonySigning: resolveCustomHarmony });
      if (!localHarmonySignature.signed || !localHarmonySignature.verified) throw new Error('Harmony direct signature was not verified; previous archived package is preserved.');
    }
    if (readModulePlan(root).fingerprint !== modulePlan.fingerprint) throw new Error('Modules changed during native compilation; the old verified archive is preserved');
    if (JSON.stringify(rustPlugins) !== JSON.stringify(enabledRustPlugins(root, undefined, plan.platform))) {
      throw new Error('Rust 插件配置在编译期间改变，请重新构建；未覆盖上次的归档。');
    }
    if (plan.platform === 'ios') {
      if (existsSync(resolve(plan.source, 'Resources'))) throw new Error('iOS flat application cannot contain a top-level Resources directory');
      await run('swift', ['-e', 'import Foundation; import Darwin; guard CommandLine.arguments.count == 3, let bundle = Bundle(path: CommandLine.arguments[1]), bundle.bundleIdentifier == CommandLine.arguments[2], bundle.infoDictionary?["CFBundleExecutable"] is String else { fputs("Invalid iOS application bundle metadata\\n", stderr); exit(1) }; print("[Mizar] Foundation confirms installable bundle metadata")', plan.source, plan.bundleId], plan.cwd, plan.environment);
      if (plan.physical) await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', plan.source], root, plan.environment);
      else await run(process.execPath, [resolve(root, 'scripts/verify-ios-simulator.mjs'), plan.source, plan.bundleId], root, plan.environment);
    }
    if (!existsSync(plan.source)) throw new Error(`Build returned success but artifact is missing: ${plan.source}`);
    if (plan.splitArm) {
      const artifacts = await archiveAndroidArmApks(plan, { modulePlan, rustPlugins, index: androidUpstreamIndex, signal: nativeAbort.signal });
      for (const item of artifacts) {
        console.log(`[Mizar] ${item.abi} (${(item.apkBytes / 1048576).toFixed(1)} MiB, ${plan.signing}): ${resolve(plan.output, item.artifact)}`);
        if (item.remaining?.length) console.warn('[Mizar] 16 KiB check:', item.remaining.join(', '));
      }
      return;
    }
    await mkdir(plan.output, { recursive: true });
    let nativeAudit, fontGlueAudit, packageIdentity, moduleAudit;
    if (plan.platform === 'ios') moduleAudit = verifyIOSModules(plan.source, modulePlan);
    if (plan.platform === 'android') {
      packageIdentity = verifyAndroidIdentity(plan.source, plan.bundleId, plan.environment);
      // 仅给显式通用打包增加成品验签，保留原设备调试命令自己的安装前校验。
      if (flags.includes('--universal') && plan.signing !== 'unsigned') verifyAndroidSigners(plan.source, plan.environment);
    }
    if (plan.platform === 'android' && androidUpstreamIndex) {
      // Validate the new product before replacing a previously accepted archive.
      nativeAudit = auditAndroidApk(plan.source, { release: plan.configuration === 'release', index: androidUpstreamIndex, plan: modulePlan });
      console.log(`[Mizar] actual APK strict 16 KiB: ${nativeAudit.strict16KiB}; remaining: ${nativeAudit.remaining.join(', ') || 'none'}`);
    }
    if (plan.platform === 'harmony') {
      moduleAudit = verifyHarmonyModules(plan.source, modulePlan, rustPlugins);
      packageIdentity = verifyHarmonyIdentity(plan.source, plan.bundleId, plan.profile);
      if (localHarmonySignature?.verified) packageIdentity = { ...packageIdentity, signatureVerified: true, signatureSource: 'official-sdk-verify-app' };
      fontGlueAudit = verifyHarmonyFontGlue(plan.source, { root, nativeSDK: resolve(plan.environment.DEVECO_SDK_HOME, 'default/openharmony/native') });
      console.log('[Mizar] additional Harmony font glue source identity/ELF verified; other SDK libraries/device acceptance are not inferred');
    }
    if (nativeInterrupted) throw new Error('Native build interrupted.');
    // Export only the verified development-signed device product, under the
    // same native lock. No device discovery, account or signing mutation.
    const iosDevelopmentIPA = plan.ipa ? await exportIOSDevelopmentIPA(plan.source, plan.output, { bundleId: plan.bundleId, signal: nativeAbort.signal }) : undefined;
    const appArtifact = await archiveArtifact(plan.archivePath ?? plan.source, plan.output, plan.platform === 'ios');
    const artifact = iosDevelopmentIPA?.artifact ?? appArtifact;
    if (nativeInterrupted) throw new Error('Native build interrupted.');
    if (nativeAudit) { nativeAudit.artifact = artifact; await writeFile(resolve(plan.output, 'native-audit.json'), JSON.stringify(nativeAudit, null, 2) + '\n'); }
    if (fontGlueAudit) await writeFile(resolve(plan.output, 'font-glue-audit.json'), JSON.stringify(fontGlueAudit, null, 2) + '\n');
    const bundle = await readFile(resolve(root, 'dist/app/main.lynx.bundle'));
    if (nativeInterrupted) throw new Error('Native build interrupted.');
    await writeFile(resolve(plan.output, 'build-info.json'), JSON.stringify({ platform: plan.platform, profile: plan.profile,
      configuration: plan.configuration, bundleId: plan.bundleId, artifact: basename(artifact), signing: plan.signing, rustPlugins,
      sourceBundleSha256: createHash('sha256').update(bundle).digest('hex'), modules: modulePlan, moduleAudit: moduleAudit ?? null, iosDevelopmentIPA: iosDevelopmentIPA ?? null, strict16KiB: nativeAudit?.strict16KiB ?? null, upstreamSourceBuildComplete: nativeAudit?.sourceRepositoryComplete ?? null, additionalFontGlueAudit: fontGlueAudit ?? null, packageIdentity: packageIdentity ?? null, deviceAcceptance: false }, null, 2) + '\n');
    console.log(`[Mizar] artifact: ${artifact}\n[Mizar] Packaging only; no device installation or publishing.`);
  } finally {
    try { await iosOverride?.restore?.(); }
    finally {
      process.removeListener('exit', releaseOnExit);
      nativeBuildLock = undefined;
      lock.release();
    }
  }
}
function run(command, args, cwd, environment = process.env) {
  if (nativeInterrupted) return Promise.reject(new Error('Native build interrupted.'));
  return new Promise((resolveRun, reject) => {
    const child = spawnTool(command, args, { cwd, env: environment, stdio: 'inherit', shell: false });
    let childError;
    const interrupt = () => { nativeInterrupted = true; child.kill('SIGINT'); };
    const terminate = () => { nativeInterrupted = true; child.kill('SIGTERM'); };
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', terminate);
    const remove = () => { process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', terminate); };
    child.once('error', error => { childError = error; });
    child.once('close', (code, signal) => { remove(); if (code === 0 && !nativeInterrupted && !childError) resolveRun(); else reject(childError ? new Error(`${command}: ${childError.message}`) : new Error(`${command} failed (${signal || code})`)); });
    // 父脚本异常退出后，仍在编译/暂存的子进程必须继续受到共享锁保护。
    try { nativeBuildLock?.setChildPid(child.pid); }
    catch (error) { childError = error; child.kill('SIGTERM'); }
  });
}
