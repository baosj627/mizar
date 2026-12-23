import { readFileSync } from 'node:fs';
import { bindIDEControl } from './devtools-control.mjs';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOwnedProcessScope } from './android-run-process.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const nativePlatforms = ['android', 'ios', 'harmony'];
const values = {
  platform: [...nativePlatforms, 'all', 'h5', 'mp-weixin', 'mp-alipay'],
  profile: ['app', 'explorer'], arch: ['arm64', 'arm32', 'split', 'universal'],
  environment: ['development', 'production'],
};
class BuildError extends Error {}
function requireBuild(condition, message = '构建产物或回执不匹配，请检查输出目录。') {
  if (!condition) throw new BuildError(message);
}

// 不把用户输入拼成 shell 命令，不允许重定向输出、上传、安装或传入签名材料。
export function devtoolsBuildPlan([action, ...args], scripts = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).scripts) {
  requireBuild(['base', 'release', 'hot'].includes(action), '请选择 base、release 或 hot。');
  const options = Object.create(null);
  for (let i = 0; i < args.length; i++) {
    const key = args[i].slice(2);
    requireBuild(args[i].startsWith('--') && !Object.hasOwn(options, key), '存在重复或无效的构建参数。');
    if (['signed', 'dry-run'].includes(key)) options[key] = true;
    else {
      requireBuild(Object.hasOwn(values, key) && values[key].includes(args[++i]), '未知构建选项或参数值无效。');
      options[key] = args[i];
    }
  }
  const { platform, profile = 'app', signed = false, 'dry-run': dryRun = false } = options;
  const base = action === 'base', hot = action === 'hot';
  const environment = options.environment ?? (base ? 'development' : 'production');
  const native = !hot && nativePlatforms.includes(platform);
  const plan = { action, platform, profile, environment, signed, dryRun };
  requireBuild(platform, '请指定 --platform。');
  requireBuild(native || profile === 'app', '只有原生构建支持 Explorer。');
  requireBuild(!options.arch || native && platform === 'android', '只有 Android 原生包支持架构选项。');
  requireBuild(!signed || native && (platform === 'harmony' || platform === 'android' && !base), '仅 Harmony 或 Android Release 支持强制签名。');
  if (hot) {
    requireBuild(platform === 'all' || nativePlatforms.includes(platform), '热更新仅支持三端 App。');
    const all = platform === 'all';
    requireBuild(!all || environment === 'production', '三端合并热更新仅支持 production。');
    return { ...plan, output: 'dist/release/' + (all ? 'mizar' : platform),
      args: ['scripts/build-release-bundle.mjs', ...(all ? ['--all'] : ['--platform', platform, '--environment', environment])] };
  }
  if (!native) {
    requireBuild(!base && platform !== 'all' && scripts?.['build:' + platform], '本项目不支持该平台或构建方式。');
    return { ...plan, args: ['scripts/mizar.mjs', 'build', platform], output: 'dist/' + platform };
  }
  // 原生业务环境由宿主 Debug / Release 决定，不能靠修改热更新编译常量切换。
  requireBuild(environment === (base ? 'development' : 'production'), '原生基座固定 development，正式包固定 production。');
  const configuration = base ? 'debug' : 'release';
  const arch = platform === 'android' ? options.arch ?? (base ? 'universal' : 'split') : undefined;
  const split = arch && arch !== 'universal';
  const command = ['scripts/native.mjs', 'build', platform, profile, '--configuration', configuration];
  if (arch) command.push(split ? '--split-arm' : '--universal');
  if (platform === 'ios') command.push(base ? '--ipa' : '--archive');
  if (signed) command.push('--signed');
  return { ...plan, arch, configuration, args: command,
    output: ['dist/native', profile, platform, configuration, ...(split ? ['arm'] : [])].join('/') };
}

async function requireFile(directory, name) {
  const file = resolve(directory, name);
  const info = await lstat(file);
  requireBuild(info.isFile() && info.size > 0);
  return file;
}
async function receipt(directory, name) {
  return JSON.parse(await readFile(await requireFile(directory, name), 'utf8'));
}

async function nativeResult(plan, directory) {
  const { platform, profile, configuration, arch } = plan;
  const info = await receipt(directory, 'build-info.json');
  requireBuild(info.platform === platform && info.profile === profile && info.configuration === configuration);
  const unsigned = info.signing === 'unsigned';
  if (plan.ideSigning) requireBuild(info.signing === 'configured-' + platform + '-signature', '未取得要求的本机签名包。');
  requireBuild(!plan.signed || !unsigned, '未取得要求的签名包。');
  const status = unsigned ? '（未签名，不能直接安装）' : '（已签名）';
  if (platform === 'ios') {
    const scheme = profile === 'app' ? 'Mizar' : 'MizarExplorer';
    requireBuild(info.signing === 'configured-ios-signature');
    if (configuration === 'release') {
      requireBuild(info.artifact === scheme + '.xcarchive');
      await requireFile(directory, info.artifact + '/Info.plist');
      return info.artifact + '（本地归档，未导出 IPA）';
    }
    requireBuild(info.artifact === scheme + '-development.ipa');
    await requireFile(directory, info.artifact);
    await requireFile(directory, info.artifact + '.json');
    return info.artifact + '（开发签名）';
  }
  if (platform === 'harmony') {
    requireBuild(unsigned || info.signing === 'configured-harmony-signature');
    requireBuild(info.artifact === 'entry-' + profile + (unsigned ? '-unsigned.hap' : '-signed.hap'));
    await requireFile(directory, info.artifact);
    return info.artifact + status;
  }
  const release = configuration === 'release';
  requireBuild(info.signing === 'configured-android-signature' || info.signing === (release ? 'unsigned' : 'local-debug-key'));
  if (arch === 'universal') {
    requireBuild(info.artifact === 'app-' + profile + '-' + configuration + (unsigned ? '-unsigned.apk' : '.apk'));
    requireBuild(!release || info.strict16KiB === true);
    await requireFile(directory, info.artifact);
    return info.artifact + status;
  }
  // 沿用双包原子归档和签名校验，单选只定位产物，不跳过另一份 APK 的检查。
  const selected = { arm64: 'arm64-v8a', arm32: 'armeabi-v7a' }[arch];
  requireBuild(info.artifacts?.length === 2);
  const files = [];
  for (const abi of ['arm64-v8a', 'armeabi-v7a']) {
    const item = info.artifacts.find(entry => entry.abi === abi);
    requireBuild(item && /^[a-z0-9_.-]+\.apk$/i.test(item.artifact) && item.artifact.includes(abi));
    requireBuild(unsigned || item.signers?.length > 0);
    requireBuild(!release || abi === 'armeabi-v7a' || item.strict16KiB === true);
    await requireFile(directory, item.artifact);
    if (!selected || selected === abi) files.push(item.artifact);
  }
  return (selected ? '双包中已选：' : '') + files.join('、') + status;
}

async function buildResult(plan, cwd, stdout) {
  let { output } = plan;
  const all = plan.platform === 'all';
  if (plan.action === 'hot' && !all) {
    // 只接受本次命令给出的内容地址，不能根据目录时间猜测最新归档。
    const path = stdout.match(/^\[Mizar\] release: (.+)$/m)?.[1];
    const hash = path?.slice(-12);
    requireBuild(/^[a-f0-9]{12}$/.test(hash) && path === resolve(cwd, output, hash));
    output += '/' + hash;
  }
  const directory = resolve(cwd, output);
  requireBuild(await realpath(directory) === resolve(await realpath(cwd), output));
  if (plan.configuration) return { output, message: await nativeResult(plan, directory) };
  if (plan.action === 'hot') {
    for (const platform of all ? nativePlatforms : [plan.platform]) {
      const target = all ? resolve(directory, platform) : directory;
      const manifest = await receipt(target, 'bundle-manifest.json');
      requireBuild(manifest.environment === plan.environment && manifest.hostVersions?.[platform]);
      await requireFile(target, 'release-files.json');
    }
    return { output, message: (all ? '三端' : plan.platform) + ' 热更新资源已生成，未上传。' };
  }
  await requireFile(directory, 'mizar-modules.json');
  await requireFile(directory, plan.platform === 'h5' ? 'index.html' : 'app.json');
  return { output, message: plan.platform + ' 已生成，未上传。' };
}

// 工具输出可能含签名材料、证书主体、设备标识、业务地址；只返回固定诊断。
function buildFailure(error) {
  const text = [error.stdout, error.stderr].join('\n');
  if (/16\s*KiB|source rebuild|source-built|upstream|release gate/i.test(text)) return 'Android 原生依赖或 16 KiB 审计未通过，请检查上游重建与校验结果。';
  if (/signing|signature|provisioning|codesign|certificate|签名|描述文件/i.test(text)) return '请检查该产品的本机签名配置、证书和描述文件。';
  if (/already running|lock is held|正在.*构建|占用/i.test(text)) return '构建目录被占用，请先停止当前项目的其他构建或调试任务。';
  if (/MODULE_NOT_FOUND|dependencies are missing/i.test(text)) return '缺少构建依赖，请先安装项目依赖。';
  return '构建失败，请检查工具链和项目配置。';
}

export async function runDevtoolsBuild(args, { cwd = root, signal, spawnChild, log = console.log } = {}) {
  const ideSigning = args.at(-1) === '--ide-signing';
  const plan = devtoolsBuildPlan(ideSigning ? args.slice(0, -1) : args);
  if (ideSigning) {
    requireBuild(plan.configuration && !plan.dryRun && process.env.MIZAR_DEVTOOLS_SIGNING_FILE, '缺少本机签名配置或构建类型不支持。');
    plan.ideSigning = true;
    plan.args.push('--ide-signing');
  }
  if (plan.dryRun) return { ...plan, message: '仅预览命令，未执行构建。' };
  requireBuild(plan.platform !== 'ios' || !plan.configuration || process.platform === 'darwin', 'iOS 真机包须在 Mac 使用 Xcode 构建。');
  const env = { ...process.env, NODE_ENV: plan.action === 'base' ? 'development' : 'production',
    MIZAR_ENVIRONMENT: plan.environment, MIZAR_MINI_OPEN: '0' };
  delete env.MIZAR_APP_PLATFORM;
  if (!ideSigning) delete env.MIZAR_DEVTOOLS_SIGNING_FILE;
  delete env.MIZAR_DEVTOOLS_ANDROID_SIGNING_FILE;
  delete env.MIZAR_DIST_ROOT;
  // 运行面板与基座打包使用相同的临时工程策略；正式构建必须保持仓库锁定的 SDK。
  delete env.MIZAR_HARMONY_DEBUG_SDK;
  if (plan.platform === 'harmony' && plan.action === 'base') {
    env.MIZAR_HARMONY_DEBUG_SDK = 'local';
    log('[Mizar] 调试基座在临时工程中使用本机鸿蒙 SDK，不修改项目目标版本。');
  }
  const scope = createOwnedProcessScope({ spawnChild });
  try {
    signal?.throwIfAborted();
    log('[Mizar] ' + [plan.action, plan.platform, plan.profile, plan.environment, plan.arch].filter(Boolean).join(' / '));
    const { stdout } = await scope.run(process.execPath, plan.args, { cwd, env, signal, stream: false })
      .catch(error => { throw new BuildError(buildFailure(error)); });
    signal?.throwIfAborted();
    return await buildResult(plan, cwd, stdout).catch(error => {
      if (error instanceof BuildError) throw error;
      throw new BuildError('构建未返回完整的预期产物，请检查输出目录。');
    });
  } finally { await scope.stop(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const controller = new AbortController(), stop = () => controller.abort();
  const releaseControl = bindIDEControl(stop);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    const result = await runDevtoolsBuild(process.argv.slice(2), { signal: controller.signal });
    controller.signal.throwIfAborted();
    console.log(JSON.stringify(result));
  } catch (error) {
    const cancelled = controller.signal.aborted;
    console.error('[Mizar] ' + (cancelled ? '已取消构建。' : error instanceof BuildError ? error.message : '无法启动构建，请检查项目配置。'));
    process.exitCode = cancelled ? 130 : 1;
  } finally {
    releaseControl();
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
