import { existsSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { getNativeProduct } from './native-identity.mjs';
import { loadNativeWorkspace, getLocalSigning } from './native-local.mjs';
import { toolEnvironment, harmonyToolEnvironment } from './tool-paths.mjs';

export function workspaceDirectory(root, folder) {
  if (typeof folder !== 'string' || !folder || isAbsolute(folder)) throw new Error('Host path must be relative to this project');
  const local = relative(resolve(root), resolve(root, folder));
  if (!local || local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local)) throw new Error('Host path must stay inside this project');
  const directory = realpathSync(resolve(root, folder));
  const actual = relative(realpathSync(root), directory);
  if (!actual || actual === '..' || actual.startsWith(`..${sep}`) || isAbsolute(actual)) throw new Error('Host path cannot link to an external checkout');
  if (existsSync(resolve(directory, '.git'))) throw new Error('Host cannot be a nested Git repository');
  return directory;
}

export function createNativePlan({ root, platform, profile, configuration = 'debug', environment = process.env, device, physical = false, signed = false, androidSigning = false, harmonyEmulator = false, ipa = false, archive = false, splitArm = platform === 'android' && configuration === 'release' }) {
  if (!['android', 'ios', 'harmony'].includes(platform)) throw new Error('platform must be android, ios or harmony');
  if (!['app', 'explorer'].includes(profile)) throw new Error('profile must be app or explorer');
  if (!['debug', 'release'].includes(configuration)) throw new Error('configuration must be debug or release');
  if (device !== undefined && (platform !== 'ios' || typeof device !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]{3,127}$/.test(device))) throw new Error('A native build device must be an exact iOS device identifier');
  if (typeof ipa !== 'boolean' || ipa && (platform !== 'ios' || configuration !== 'debug' || device !== undefined)) throw new Error('Development IPA export requires generic iOS Debug, without a selected device');
  if (typeof physical !== 'boolean' || physical && (platform !== 'ios' || !device && !ipa)) throw new Error('Physical iOS builds require an exact device identifier or explicit IPA export');
  if (typeof archive !== 'boolean' || archive && (platform !== 'ios' || configuration !== 'release' || device !== undefined || ipa)) throw new Error('Archive requires generic iOS Release');
  if (ipa || archive) physical = true;
  if (typeof signed !== 'boolean' || signed && platform !== 'harmony' && !(platform === 'android' && configuration === 'release')) throw new Error('Explicit signing requires Harmony or Android Release');
  if (typeof androidSigning !== 'boolean' || androidSigning && platform !== 'android') throw new Error('Invalid Android signing override');
  if (typeof harmonyEmulator !== 'boolean' || harmonyEmulator && (platform !== 'harmony' || configuration !== 'debug' || signed)) {
    throw new Error('Harmony 模拟器免签仅支持 Debug HAP，不能与 --signed 一起使用。');
  }
  if (typeof splitArm !== 'boolean' || splitArm && platform !== 'android') throw new Error('ARM APK splitting applies only to Android');
  const workspace = loadNativeWorkspace(root);
  const cwd = workspaceDirectory(root, workspace.hosts[platform]);
  const product = getNativeProduct(workspace, platform, profile);
  // Local signing is an explicit per-product opt-in, not a shared template default.
  if (platform === 'harmony' && !harmonyEmulator && getLocalSigning(root, platform, profile)) signed = true;
  const capital = value => value[0].toUpperCase() + value.slice(1);
  const configuredAndroidSigning = platform === 'android' && (androidSigning || existsSync(resolve(root, '.mizar.android-signing.local.json')));
  if (signed && platform === 'android' && !configuredAndroidSigning) throw new Error('Missing Android Release signing configuration');
  const env = toolEnvironment(root, environment);
  // 仅 native.mjs 在实际调用 Gradle 时注入已校验的临时文件；不继承外部残留路径。
  delete env.MIZAR_DEVTOOLS_ANDROID_SIGNING_FILE;
  let command, args, source, archivePath;
  if (platform === 'android') {
    const variant = capital(profile) + capital(configuration);
    command = resolve(cwd, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
    args = [`:app:test${variant}UnitTest`, `:app:assemble${variant}`, '--console=plain'];
    if (androidSigning) args.push('-PmizarDevtoolsSigning=true', '--no-configuration-cache', '--no-daemon');
    if (environment.MIZAR_ENABLE_APK_INSTALL === 'true') args.push('-PmizarEnableApkInstall=true');
    else if (environment.MIZAR_ENABLE_APK_INSTALL && environment.MIZAR_ENABLE_APK_INSTALL !== 'false') throw new Error('MIZAR_ENABLE_APK_INSTALL must be true or false');
    args.push(`-PmizarSplitArm=${splitArm}`);
    source = resolve(cwd, `app/build/outputs/apk/${profile}/${configuration}`, splitArm ? 'output-metadata.json' :
      `app-${profile}-${configuration}${configuration === 'release' && !configuredAndroidSigning ? '-unsigned' : ''}.apk`);
  } else if (platform === 'ios') {
    const config = capital(configuration) + (profile === 'explorer' ? '-Explorer' : '');
    const scheme = profile === 'explorer' ? 'MizarExplorer' : 'Mizar';
    command = 'xcodebuild';
    args = ['-workspace', resolve(cwd, 'Mizar.xcworkspace'), '-scheme', scheme,
      '-configuration', config, '-sdk', physical ? 'iphoneos' : 'iphonesimulator', '-destination',
      device ? `platform=${physical ? 'iOS' : 'iOS Simulator'},id=${device}` : `generic/platform=${physical ? 'iOS' : 'iOS Simulator'}`,
      // Let Xcode create the SDK's simulated entitlements and local ad-hoc
      // bundle signature. Disabling signing also removes the simulator's
      // application/keychain identity; no developer team/certificate is used.
      '-derivedDataPath', resolve(cwd, 'build'), ...(physical ? [] : ['CODE_SIGNING_ALLOWED=YES', 'CODE_SIGN_IDENTITY=-']), 'build'];
    source = resolve(cwd, `build/Build/Products/${config}-${physical ? 'iphoneos' : 'iphonesimulator'}/${scheme}.app`);
    if (archive) {
      // 使用已有的真机 Release 签名。只在本地归档，既不导出 IPA，也不访问开发者账号。
      archivePath = resolve(cwd, 'build', scheme + '.xcarchive');
      args.splice(-1, 1, '-archivePath', archivePath, 'archive');
      source = resolve(archivePath, 'Products/Applications', scheme + '.app');
    }
  } else {
    const deveco = env.MIZAR_DEVECO_HOME || env.DEVECO_STUDIO_HOME;
    command = env.MIZAR_HVIGOR || (deveco ? resolve(deveco, 'tools/hvigor/bin', process.platform === 'win32' ? 'hvigorw.bat' : 'hvigorw') : 'hvigorw');
    if (!env.DEVECO_SDK_HOME && deveco) env.DEVECO_SDK_HOME = resolve(deveco, 'sdk');
    Object.assign(env, harmonyToolEnvironment(env));
    args = ['--mode', 'module', '-p', `product=${profile}`, '-p', `buildMode=${configuration}`, '-p', `module=entry@${profile}`, 'assembleHap', '--no-daemon'];
    source = resolve(cwd, `.generated/mizar-entry/build/${profile}/outputs/${profile}/entry-${profile}-${signed ? 'signed' : 'unsigned'}.hap`);
  }
  return {
    platform, profile, configuration, bundleId: product.bundleId, device, physical, ipa,
    command, args, cwd, environment: env, source, splitArm, harmonyEmulator, archivePath,
    output: resolve(root, `dist/native/${profile}/${platform}/${configuration}`, splitArm ? 'arm' : harmonyEmulator ? 'emulator' : '.'),
    signing: configuredAndroidSigning ? 'configured-android-signature' : platform === 'android' && configuration === 'debug' ? 'local-debug-key' : platform === 'ios' ? (physical ? 'configured-ios-signature' : 'simulator-local-adhoc') : signed ? 'configured-harmony-signature' : 'unsigned'
  };
}
