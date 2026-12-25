import fs from 'node:fs';
import satisfies from 'semver/functions/satisfies.js';
import manifest from '../package.json' with { type: 'json' };
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveToolPaths, toolEnvironment, toolsLocalFile, androidJavaEnvironment } from './tool-paths.mjs';
import { spawnTool } from './tool-process.mjs';
import { resolveHarmonySigningJava } from './sign-harmony-local.mjs';
import JSON5 from 'json5';

const root = fileURLToPath(new URL('..', import.meta.url));
const targets = ['h5', 'mp-weixin', 'mp-alipay', 'android', 'ios', 'harmony'];
const required = {
  h5: [], 'mp-weixin': ['wechatCli'], 'mp-alipay': [], android: ['androidSdk', 'adb'], ios: ['xcrun', 'pod'],
  harmony: ['harmonySdk', 'harmonyNode', 'hdc', 'ohpm', 'hvigor'],
};
const labels = { wechatCli: '微信开发者工具 CLI', alipayCli: '支付宝 minidev CLI（自动打开 IDE）', androidSdk: 'Android SDK', javaHome: 'JDK', adb: 'ADB',
  developerDir: 'Xcode Developer 目录', xcrun: 'Xcode xcrun', pod: 'CocoaPods', devecoHome: 'DevEco Studio',
  harmonySdk: 'HarmonyOS SDK', harmonyNode: 'Harmony 构建 Node.js', hdc: 'HDC', ohpm: 'OHPM', hvigor: 'Hvigor' };

async function version(command, args, environment, runner = spawnTool) {
  return new Promise(resolve => {
    let child, output = '', done = false;
    const finish = value => { if (done) return; done = true; clearTimeout(timer); resolve(value); };
    const timer = setTimeout(() => { child?.kill(); finish(undefined); }, 10000);
    try {
      child = runner(command, args, { env: environment, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
      const collect = chunk => { if (output.length < 16384) output += chunk.toString().slice(0, 16384 - output.length); };
      child.stdout?.on('data', collect); child.stderr?.on('data', collect);
      child.once('error', () => finish(undefined));
      child.once('close', code => finish(code === 0 ? output.trim() : undefined));
    } catch { finish(undefined); }
  });
}

async function readIOSPrebuiltBase(projectRoot) {
  // Reuse the runner's bounded file/receipt checks only. Importing this module
  // does not download tools, query USB devices or start the Apple installer.
  const { readIOSPrebuiltPackage } = await import('./run-ios-prebuilt.mjs');
  return readIOSPrebuiltPackage(projectRoot, 'app');
}

export async function inspectEnvironment({ projectRoot = root, selected = targets, platform = process.platform,
  arch = process.arch,
  environment = process.env, exists = fs.existsSync, runVersion = version, readDirectory = fs.readdirSync,
  androidJava = androidJavaEnvironment, harmonyJava = resolveHarmonySigningJava,
  iosPrebuiltPackage = readIOSPrebuiltBase } = {}) {
  const paths = resolveToolPaths({ root: projectRoot, environment, platform, exists });
  const env = toolEnvironment(projectRoot, environment, { platform, exists });
  const checks = [];
  const platformPath = platform === 'win32' ? path.win32 : path.posix;
  const add = (target, name, ok, detail, location) => checks.push({ target, name, ok, detail, ...(location ? { path: location } : {}) });
  const nodeRange = manifest.engines.node;
  add('common', 'Node.js', satisfies(process.versions.node, nodeRange), `${process.version} · 要求 ${nodeRange}`, process.execPath);
  // This check reads the package manager reported by the current command, or a bounded version query.
  const agent = environment.npm_config_user_agent?.match(/(?:^|\s)pnpm\/(\d+\.\d+\.\d+)/)?.[1];
  const pnpmVersion = agent || (await runVersion(platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['--version'], env))?.match(/\d+\.\d+\.\d+/)?.[0];
  const [pnpmMajor, pnpmMinor] = (pnpmVersion || '').split('.').map(Number);
  add('common', 'pnpm', pnpmMajor === 11 && pnpmMinor >= 21, `${pnpmVersion || '未找到'} · 要求 >=11.21 <12`);
  for (const target of selected) {
    if (target === 'ios' && platform !== 'darwin') {
      if (platform === 'win32' && arch === 'x64') {
        add(target, '开发方式', true, 'Windows x64 可运行 pnpm dev:ios，使用 Mac 导出的固定开发基座；不需要本机 Xcode 或 CocoaPods');
        try {
          const pkg = await iosPrebuiltPackage(projectRoot);
          add(target, 'iOS 开发基座', true, 'App IPA 与回执匹配，开发签名回执尚未过期；运行时还会核对项目原生配置', pkg.path);
        } catch (error) {
          add(target, 'iOS 开发基座', false, error?.code === 'MIZAR_IOS_BASE_MISSING'
            ? '缺少固定 App 基座；请在 Mac 运行 pnpm base:ios，将 IPA 和 .ipa.json 回执一同放入 dist/native/app/ios/debug/'
            : 'App 基座或回执无效、不匹配或已过期；请在 Mac 重新运行 pnpm base:ios 并一同更新 IPA 和 .ipa.json');
        }
        add(target, '运行前提', true, '原生编译、重签及插件变更仍需 Mac + Xcode；dev:ios 首次准备连接工具和 Apple USB 组件，设备信任、描述文件设备范围与驱动未由本检查验证');
      } else {
        add(target, '开发方式', false, `${platform === 'win32' ? 'iOS USB 预制基座流程目前仅支持 Windows x64' : '本平台不能编译 iOS 原生基座'}；已有基座可使用 pnpm dev:ios:lan 进行页面开发；原生编译和重签仍需 Mac + Xcode`);
      }
      continue;
    }
    for (const field of required[target]) {
      const tool = paths[field];
      add(target, labels[field], Boolean(tool && exists(tool.path)), tool ? `${exists(tool.path) ? '已找到' : '路径不存在'} · ${tool.source}` : `未找到 · 可配置 tools.${field}`, tool?.path);
    }
    if (target === 'android' || target === 'harmony') {
      try {
        const selection = target === 'android' ? androidJava(env, { platform }) : { java: harmonyJava(env, { platform }) };
        const output = selection.major ? undefined : await runVersion(selection.java, ['-version'], env);
        const javaMajor = selection.major || Number(output?.match(/(?:openjdk|java)\s+(?:version\s+)?["']?(\d+)/)?.[1]);
        add(target, 'Java 运行环境', target === 'android' ? javaMajor === 21 : javaMajor >= 21,
          `${javaMajor || '未找到'} · ${target === 'android' ? '要求 JDK 21' : '签名要求 JDK 21 或更新版本'}`, selection.java);
      } catch { add(target, 'Java 运行环境', false, `未找到符合要求的 JDK；配置 tools.javaHome 或 MIZAR_JAVA_HOME（${target === 'android' ? 'JDK 21' : 'JDK 21 或更新版本'}）`); }
    }
    if (target === 'android' && paths.androidSdk) {
      const gradle = fs.readFileSync(path.join(projectRoot, 'hosts/android/app/build.gradle'), 'utf8');
      const compileSdk = gradle.match(/^\s*compileSdk\s+(\d+)\s*$/m)?.[1];
      if (compileSdk) {
        const jar = platformPath.join(paths.androidSdk.path, 'platforms', `android-${compileSdk}`, 'android.jar');
        add(target, `Android SDK Platform ${compileSdk}`, exists(jar), exists(jar) ? '已安装项目需要的平台' : '请在 Android Studio → SDK Manager 安装此平台', jar);
      }
      const directory = platformPath.join(paths.androidSdk.path, 'build-tools');
      let versions = [];
      try { versions = readDirectory(directory).filter(value => /^\d+(?:\.\d+){1,2}$/.test(value)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })); } catch { /* Show a missing-tool check below. */ }
      const installed = versions.find(value => ['aapt', 'aapt2', 'zipalign'].every(tool => exists(platformPath.join(directory, value, platform === 'win32' ? `${tool}.exe` : tool))));
      add(target, 'Android SDK Build-Tools', Boolean(installed), installed ? `${installed} · aapt / aapt2 / zipalign` : '未找到完整 Build-Tools；请在 SDK Manager 安装 Android SDK Build-Tools', installed ? platformPath.join(directory, installed) : directory);
    }
    if (target === 'harmony' && paths.harmonySdk) {
      const sdk = platformPath.join(paths.harmonySdk.path, 'default');
      const components = ['openharmony/ets/oh-uni-package.json', 'openharmony/native/oh-uni-package.json', 'openharmony/toolchains/oh-uni-package.json'];
      add(target, 'HarmonyOS SDK 内容', components.every(file => exists(platformPath.join(sdk, file))),
        components.every(file => exists(platformPath.join(sdk, file))) ? 'ETS / Native / Toolchains 已安装' : 'SDK 目录缺少 default/openharmony 中的 ETS、Native 或 Toolchains 组件', sdk);
      try {
        const expected = JSON5.parse(fs.readFileSync(path.join(projectRoot, 'hosts/harmony/build-profile.json5'), 'utf8')).app.products.find(product => product.name === 'app').compileSdkVersion;
        const api = Number(String(expected).match(/\((\d+)\)$/)?.[1]);
        const actual = JSON.parse(fs.readFileSync(platformPath.join(sdk, 'sdk-pkg.json'), 'utf8')).data;
        const matches = Number(actual.apiVersion) === api;
        const note = !matches && environment.MIZAR_IDE_PATHS === '1'
          ? '。此项按正式包检查；调试基座使用本机 SDK。正式打包前请在「工具路径 → HarmonyOS」选择匹配的 SDK。' : '';
        add(target, 'HarmonyOS 编译 SDK', matches, `${actual.displayName} / API ${actual.apiVersion} · 项目要求 ${expected}` + note);
      } catch { add(target, 'HarmonyOS 编译 SDK', false, '无法读取 SDK 版本；请在 DevEco SDK Manager 安装项目要求的编译 SDK'); }
    }
    if (target === 'ios' && paths.xcrun) {
      const output = await runVersion(paths.xcrun.path, ['xcodebuild', '-version'], env);
      add(target, '完整 Xcode', Boolean(output?.match(/^Xcode\s/m)), output?.match(/^Xcode[^\r\n]*/m)?.[0] || '未找到完整 Xcode；仅 Command Line Tools 不足以构建 iOS', paths.developerDir?.path);
    }
    if (target === 'mp-weixin') add(target, '开发者工具设置', true, '自动打开需已登录，并在 设置 → 安全设置 开启服务端口（本指令不修改设置）');
    if (target === 'mp-alipay') {
      const tool = [paths.alipayCli, paths.alipayIde].find(tool => tool && exists(tool.path));
      add(target, '支付宝开发者工具', Boolean(tool), tool ? `已找到 · ${tool.source}；首次导入由 IDE 确认项目与账号` : '未找到 IDE 或 minidev CLI，可配置 tools.alipayIde / tools.alipayCli；仍可编译后手动导入 dist/mp-alipay。', tool?.path);
    }
  }
  return { platform, localConfiguration: toolsLocalFile, checks, ok: checks.every(check => check.ok) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    let selected = targets, json = false;
    const args = process.argv.slice(2).filter(value => value !== '--');
    for (let index = 0; index < args.length; index++) {
      if (args[index] === '--json') json = true;
      else if (args[index] === '--platform' && targets.includes(args[index + 1])) selected = [args[++index]];
      else if (args[index] === '--help' || args[index] === '-h') {
        console.log('Mizar 环境检查（只读）\n\n  pnpm doctor\n  pnpm doctor --platform h5|mp-weixin|mp-alipay|android|ios|harmony\n  pnpm doctor --platform android --json\n\n自动发现常规安装路径。自定义路径写入 .mizar.tools.local.json；无需修改全局环境或提交本机路径。');
        process.exit(0);
      } else throw new Error('用法：pnpm doctor [--platform h5|mp-weixin|mp-alipay|android|ios|harmony] [--json]');
    }
    const report = await inspectEnvironment({ selected });
    if (json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(`Mizar 环境检查 · ${report.platform}\n`);
      for (const check of report.checks) console.log(`${check.ok ? '✓' : '✗'} [${check.target}] ${check.name}: ${check.detail}${check.path ? '\n    ' + check.path : ''}`);
      console.log(`\n路径优先级：环境变量 → ${toolsLocalFile} → PATH → 常规安装目录。\n本检查不会安装软件、启动 IDE、连接设备或修改全局设置。`);
    }
    process.exitCode = report.ok ? 0 : 1;
  } catch (error) { console.error(`[Mizar] ${error.message}`); process.exitCode = 1; }
}
