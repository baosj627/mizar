import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnTool } from './tool-process.mjs';
import { openAlipayProject } from './open-alipay.mjs';

/** Local builds open the IDE by default; headless jobs may opt out explicitly. */
export function shouldOpenMiniProgram(environment = process.env) {
  if (environment.MIZAR_MINI_OPEN === '0') return false;
  if (environment.MIZAR_MINI_OPEN === '1') return true;
  return !environment.CI || /^(?:0|false)$/i.test(environment.CI);
}

export async function openWechatProject(root, appid, environment, {
  spawn = spawnTool, exists = existsSync, timeoutMs = 30000, signal,
  log = chunk => process.stdout.write(chunk),
} = {}) {
  if (signal?.aborted) throw new Error('开发者工具打开已取消。');
  if (!appid || !/^wx[0-9a-f]{16}$/i.test(appid)) throw new Error('请在 .mizar.local.json 配置 wechatAppId 或设置 MIZAR_WECHAT_APPID，未自动打开开发者工具。');
  const cli = environment.MIZAR_WECHAT_CLI;
  if (!cli || !exists(cli)) throw new Error('未找到微信开发者工具。请运行 pnpm doctor --platform mp-weixin，并在 .mizar.tools.local.json 配置 tools.wechatCli（安装目录或 CLI 文件），或设置 MIZAR_WECHAT_CLI。');
  await new Promise((resolveOpen, reject) => {
    let child, done = false, tail = '', failure = false, timer;
    const finish = error => {
      if (done) return; done = true;
      clearTimeout(timer); signal?.removeEventListener('abort', abort);
      error ? reject(error) : resolveOpen();
    };
    const abort = () => { finish(new Error('开发者工具打开已取消。')); child?.kill(); };
    signal?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(() => {
      finish(new Error('微信 IDE 启动指令超时，请手动导入 dist/mp-weixin。'));
      child?.kill();
    }, timeoutMs);
    try {
      child = spawn(cli, ['open', '--project', resolve(root, 'dist/mp-weixin')], { cwd: root, env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
      const output = chunk => {
        // Match diagnostics split over chunks without retaining an unbounded log.
        const output = tail + chunk.toString();
        failure ||= /\[error\]|✖|code:\s*10/i.test(output);
        tail = output.slice(-8192);
        log(chunk);
      };
      child.stdout?.on('data', output); child.stderr?.on('data', output);
      child.once('error', finish);
      child.once('exit', code => finish(code === 0 && !failure ? undefined : new Error('微信项目未成功打开，请核对 AppID、登录状态和设置 → 安全设置 → 服务端口。')));
    } catch (error) { finish(error); }
  });
}

/** Opening is a local convenience, never a second build, login or publication. */
export async function openMiniProgramProject({ root, target, mode, appid, environment = process.env, signal }, {
  openWechat = openWechatProject, openAlipay = openAlipayProject,
  log = console.log, warn = console.warn,
} = {}) {
  if (!['mp-weixin', 'mp-alipay'].includes(target) || !['build', 'dev'].includes(mode)) return false;
  if (signal?.aborted) return false;
  if (!shouldOpenMiniProgram(environment)) {
    log(`[Mizar] 已跳过自动打开开发者工具（CI 或 MIZAR_MINI_OPEN=0）；可手动导入 dist/${target}。`);
    return false;
  }
  try {
    if (target === 'mp-alipay') await openAlipay(root, environment, { signal });
    else await openWechat(root, appid, environment, { signal });
    if (signal?.aborted) return false;
    const opened = target === 'mp-alipay' ? '已发送支付宝项目打开指令' : '微信项目已打开';
    log(`[Mizar] ${opened}，${mode === 'dev' ? '源码改动将自动重新编译' : '发行构建已完成；本命令不监听源码改动'}。`);
    return true;
  } catch (error) {
    if (!signal?.aborted) warn(`[Mizar] ${error instanceof Error ? error.message : '开发者工具未能自动打开。'}\n${mode === 'dev' ? '源码监听仍在运行' : '发行构建已成功，产物已保留'}，可以手动导入 dist/${target}。`);
    return false;
  }
}
