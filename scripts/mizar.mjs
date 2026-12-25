import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { prepareTaro } from './prepare-taro.mjs';
import { prepareLynx } from './prepare-lynx.mjs';
import { acquireBuildOutputLock } from './build-output-lock.mjs';
import { watchApplicationConfig } from './watch-config.mjs';
import { createCompilerController } from './compiler-controller.mjs';
import { readModulePlan } from '../toolchains/modules/config.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import application from '../mizar.config.ts';
import { conditionalBuildContext, conditionalBuildReceipt, parseConditionalPlatform } from '../toolchains/conditional/build-context.mjs';
import { toolEnvironment } from './tool-paths.mjs';
import { createAppDevelopmentSession, selectAppDevelopmentPort } from './app-dev-server.mjs';
import { reclaimNativeDevelopment } from './native-dev-recovery.mjs';
import { openMiniProgramProject } from './mini-program-open.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// A receipt is published only after this exact build succeeds. Native staging
// rejects a stale frontend/configuration combination rather than mixing modules.
const [mode, target, ...options] = process.argv.slice(2);
// 在编译开始时定序；重新暂存、签名或上传旧文件均不得把它变成新版本。
const bundleRevision = Date.now();
if (!['dev', 'build'].includes(mode) || !['h5', 'app', 'mp-weixin', 'mp-alipay'].includes(target)) {
  console.error('Usage: node scripts/mizar.mjs <dev|build> <h5|app|mp-weixin|mp-alipay> [--platform android|ios|harmony]'); process.exit(2);
}
const miniProgram = target === 'mp-weixin' || target === 'mp-alipay';
const miniLabel = target === 'mp-alipay' ? '支付宝' : '微信';
let platform;
try {
  platform = parseConditionalPlatform(target, options, process.env, mode);
} catch (error) {
  console.error('[Mizar] ' + error.message);
  process.exit(2);
}
const toolsEnvironment = toolEnvironment(root);
const env = { ...process.env, NODE_ENV: mode === 'dev' ? 'development' : 'production', MIZAR_BUILD_TARGET: target,
  ...(platform ? { MIZAR_APP_PLATFORM: platform } : {}) };
const conditionalContext = conditionalBuildContext(target, application, env);
// A mini-program-only build profile never changes the shared App/Explorer
// selection. Explicit files retain the same bounded-file and fingerprint gate.
const moduleConfigurationFile = target === 'mp-weixin' ? process.env.MIZAR_WECHAT_MODULES_FILE : target === 'mp-alipay' ? process.env.MIZAR_ALIPAY_MODULES_FILE : undefined;
const modulePlan = readModulePlan(root, moduleConfigurationFile, target);
const environment = process.env.MIZAR_ENVIRONMENT || (mode === 'dev' ? 'development' : 'production');
if (!/^[a-z][a-z0-9-]*$/.test(environment)) throw new Error('Invalid MIZAR_ENVIRONMENT');
let outputLock;
const rawAppDevelopment = mode === 'dev' && target === 'app';
try {
  if (rawAppDevelopment) await reclaimNativeDevelopment(root, 'app');
  outputLock = acquireBuildOutputLock(root, target, mode);
}
catch (error) { console.error(`[Mizar] ${error.message}`); process.exit(1); }
let child;
let compilerController;
let stopping = false;
const ideAbort = new AbortController();
let stopConfigWatcher;
let configPreparation;
let appDevelopment;
const stopConfigurationWatching = () => {
  stopConfigWatcher?.(); stopConfigWatcher = undefined;
  configPreparation?.kill('SIGTERM'); configPreparation = undefined;
};
process.once('exit', () => { stopping = true; ideAbort.abort(); stopConfigurationWatching(); void compilerController?.stop('SIGTERM'); outputLock.release(); });
if (rawAppDevelopment) appDevelopment = createAppDevelopmentSession({
  onStopping: () => { stopping = true; stopConfigurationWatching(); },
  onStopped: () => outputLock.release(),
});
for (const signal of rawAppDevelopment ? [] : ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  if (stopping) return;
  stopping = true;
  process.exitCode = signal === 'SIGINT' ? 130 : 143;
  ideAbort.abort();
  stopConfigurationWatching();
  if (compilerController) {
    // Wait for only this command's compiler/check/prepare to acknowledge exit.
    // In-flight configuration stages cannot spawn after stop() is called.
    void compilerController.stop(signal).then(() => { outputLock.release(); process.exitCode = signal === 'SIGINT' ? 130 : 143; });
  } else if (child) child.kill(signal); // Forward the user's stop only to our own compiler.
  else { outputLock.release(); process.exit(signal === 'SIGINT' ? 130 : 143); }
});
env.MIZAR_ENVIRONMENT = environment;
let cli;
let args;
let wechatAppId;
if (miniProgram) {
  ({ appid: wechatAppId } = await prepareTaro(root, { development: mode === 'dev', target }));
  cli = resolve(root, 'node_modules/@tarojs/cli/bin/taro');
  args = ['build', '--type', target === 'mp-alipay' ? 'alipay' : 'weapp', ...(mode === 'dev' ? ['--watch'] : [])];
} else {
  if (appDevelopment) {
    try { await appDevelopment.run(process.execPath, [resolve(root, 'scripts/prepare-lynx.mjs')], { cwd: root, env }); }
    catch (error) { if (!stopping) throw error; }
  } else await prepareLynx(root);
  cli = resolve(root, 'node_modules/@lynx-js/rspeedy/bin/rspeedy.js');
  args = [mode === 'dev' ? 'dev' : 'build', '--config', 'lynx.config.ts'];
}
if (!existsSync(cli)) throw new Error('Dependencies are missing; run pnpm install --frozen-lockfile first.');
if (rawAppDevelopment && !stopping) env.MIZAR_APP_DEV_PORT = String(await selectAppDevelopmentPort());
console.log(`[Mizar] ${mode} ${target}${platform ? '/' + platform : ''} · ${environment}`);
if (rawAppDevelopment) console.log(`[Mizar] App Bundle 使用空闲端口 ${env.MIZAR_APP_DEV_PORT}；Ctrl+C 或关闭终端会停止本次编译与 HTTP 服务。`);
if (target === 'mp-weixin' && mode === 'dev') console.log('[Mizar] 本项目开发模式允许本地测试接口；发行构建仍校验合法域名。');
if (miniProgram && mode === 'dev') {
  const prepare = checks => spawn(process.execPath, [resolve(root, 'scripts/prepare-taro.mjs'), ...(checks ? ['--check'] : []), '--development'], { cwd: root, env, stdio: 'inherit' });
  compilerController = createCompilerController({
    spawnCompiler: () => spawn(process.execPath, [cli, ...args], { cwd: root, env, stdio: ['inherit', 'pipe', 'pipe'] }),
    spawnPreflight: () => prepare(true), spawnPrepare: () => prepare(false),
    onCompilerStarted: current => { child = current; outputLock.setChildPid(current.pid); },
    onStdout: chunk => process.stdout.write(chunk), onStderr: chunk => process.stderr.write(chunk),
    onReady: () => { void openMiniProgramProject({ root, target, mode, appid: wechatAppId, environment: toolsEnvironment, signal: ideAbort.signal }); },
    onRestarting: () => console.log(`[Mizar] 配置检查通过，正在重启当前${miniLabel}编译监听。`),
    onRestarted: () => console.log(`[Mizar] 配置已重新生成，${miniLabel}编译监听已重启。`),
    onRejected: error => console.error(`[Mizar] 配置检查未通过，当前编译监听保持运行：${error.message}`),
    onFatal: error => { stopping = true; ideAbort.abort(); stopConfigurationWatching(); console.error(`[Mizar] 配置重启未完成：${error.message}`); process.exitCode = 1; outputLock.release(); },
    onCompilerExit: ({ code, signal, error }) => { stopping = true; ideAbort.abort(); stopConfigurationWatching(); if (error) console.error(error.message); process.exitCode = error ? 1 : code ?? (signal ? 1 : 0); outputLock.release(); },
  });
}
if (mode === 'dev' && !stopping) {
  stopConfigWatcher = watchApplicationConfig(root, {
    regenerate: () => compilerController ? compilerController.restart() : appDevelopment ? (stopping ? Promise.resolve() : appDevelopment.run(process.execPath, [resolve(root, 'scripts/prepare-lynx.mjs')], { cwd: root, env }).then(() => {
      if (!stopping) console.log('[Mizar] 配置已重新生成，等待编译更新。');
    })) : new Promise((resolvePreparation, rejectPreparation) => {
      if (stopping) { resolvePreparation(); return; }
      // A fresh process reloads config imports; no ESM-cache-busting tricks or
      // writes to another target's generated tree are needed.
      const preparation = spawn(process.execPath, [resolve(root, miniProgram ? 'scripts/prepare-taro.mjs' : 'scripts/prepare-lynx.mjs'), ...(miniProgram ? ['--development'] : [])], { cwd: root, env, stdio: 'inherit' });
      configPreparation = preparation;
      let settled = false;
      const finish = error => {
        if (settled) return; settled = true;
        if (configPreparation === preparation) configPreparation = undefined;
        if (error) rejectPreparation(error);
        else { console.log('[Mizar] 配置已重新生成，等待编译更新。'); resolvePreparation(); }
      };
      preparation.once('error', finish);
      preparation.once('exit', (code, signal) => finish(code === 0 ? undefined : new Error(`配置生成进程退出：${signal || code}`)));
    }),
    onError: error => console.error(`[Mizar] 配置重生成失败，保留上次生成模块：${error.message}`),
  });
}
if (!stopping && compilerController) compilerController.start();
else if (!stopping && appDevelopment) {
  const compiler = appDevelopment.spawn(process.execPath, [cli, ...args], { cwd: root, env });
  child = compiler.child;
  outputLock.setChildPid(child.pid);
  void compiler.completion.then(async result => {
    const requestedStop = stopping;
    await appDevelopment.stop();
    if (!requestedStop) {
      if (result.error) console.error(`[Mizar] ${result.error.message}`);
      process.exitCode = result.error ? 1 : result.code ?? (result.signal ? 1 : 0);
    }
  });
}
else if (!stopping) {
  child = spawn(process.execPath, [cli, ...args], { cwd: root, env, stdio: ['inherit', 'pipe', 'pipe'] });
  outputLock.setChildPid(child.pid);
  child.stdout.on('data', chunk => process.stdout.write(chunk));
  child.stderr.on('data', chunk => process.stderr.write(chunk));
  child.on('error', error => { stopConfigurationWatching(); console.error(error.message); process.exitCode = 1; outputLock.release(); });
  child.on('exit', async (code, signal) => {
    stopConfigurationWatching();
    process.exitCode = stopping ? process.exitCode || 1 : code ?? (signal ? 1 : 0);
    try {
      if (mode === 'build' && code === 0 && !stopping) {
        if (readModulePlan(root, moduleConfigurationFile, target).fingerprint !== modulePlan.fingerprint) throw new Error('Module configuration changed during compilation; rebuild before staging.');
        const output = !miniProgram && process.env.MIZAR_DIST_ROOT
          ? resolve(root, process.env.MIZAR_DIST_ROOT) : resolve(root, 'dist', target);
        await mkdir(output, { recursive: true });
        await writeFile(resolve(output, 'mizar-modules.json'), JSON.stringify(modulePlan, null, 2) + '\n');
        if (target === 'h5') {
          const { bundleH5Startup } = await import('./h5-startup.mjs');
          await bundleH5Startup(output);
          const { precompressH5 } = await import('./h5-precompress.mjs');
          const { gz, br } = await precompressH5(output, { signal: ideAbort.signal });
          console.log(`[Mizar] H5 预压缩：gzip ${gz} 个，Brotli ${br} 个；已保留原文件。`);
        }
        if (target === 'app') await writeFile(resolve(output, 'mizar-conditional.json'), JSON.stringify(
          { ...conditionalBuildReceipt(conditionalContext, await readFile(resolve(output, 'main.lynx.bundle')), bundleRevision),
            environment, assetDelivery: env.MIZAR_NATIVE_ASSET_DELIVERY ?? 'embedded' }, null, 2) + '\n');
      }
    } catch (error) { console.error(`[Mizar] ${error.message}`); process.exitCode = 1; }
    finally { outputLock.release(); }
    // Only the fully verified artifact opens, never a failed/stopped compiler or
    // an old output after receipt failure. The IDE does not own the build lock.
    if (mode === 'build' && miniProgram && code === 0 && process.exitCode === 0 && !stopping) {
      await openMiniProgramProject({ root, target, mode, appid: wechatAppId, environment: toolsEnvironment, signal: ideAbort.signal });
    }
  });
}
