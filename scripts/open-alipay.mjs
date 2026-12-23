import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnTool } from './tool-process.mjs';

/** Official IDE launch protocol/minidev `ide`: no login, upload or trust overrides. */
export async function openAlipayProject(root, environment, { spawn = spawnTool, exists = existsSync, timeoutMs = 30000, signal } = {}) {
  if (signal?.aborted) throw new Error('开发者工具打开已取消。');
  const cli = environment.MIZAR_ALIPAY_CLI;
  const ide = environment.MIZAR_ALIPAY_IDE;
  // minidev 2.2.5 creates the same local launch-only argv for the installed IDE.
  // The app owns project trust/account prompts; don't opt in on the user's behalf.
  if ((!cli || !exists(cli)) && ide && exists(ide)) {
    return new Promise((resolveOpen, reject) => {
      let child, done = false;
      const finish = error => { if (done) return; done = true; signal?.removeEventListener('abort', abort); error ? reject(error) : resolveOpen(); };
      const abort = () => { finish(new Error('开发者工具打开已取消。')); child?.kill(); };
      signal?.addEventListener('abort', abort, { once: true });
      try {
        child = spawn(ide, ['--', '--projectUri', pathToFileURL(resolve(root, 'dist/mp-alipay')).href,
          '--projectType', 'alipay-mini', '--windowMode', 'default', '--volDriverLaunchMode', 'launchOnly'],
        { cwd: root, env: environment, stdio: 'ignore', detached: true });
        child.once('error', finish); child.once('spawn', () => { child.unref?.(); finish(); });
      } catch (error) { finish(error); }
    });
  }
  if (!cli || !exists(cli)) throw new Error('未找到支付宝开发者工具。可配置 tools.alipayIde / MIZAR_ALIPAY_IDE 为 IDE 可执行文件；也可配置 minidev CLI，或手动导入 dist/mp-alipay。');
  return new Promise((resolveOpen, reject) => {
    let done = false, child;
    const finish = error => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); error ? reject(error) : resolveOpen(); };
    const abort = () => { finish(new Error('开发者工具打开已取消。')); child?.kill(); };
    const timer = setTimeout(() => { finish(new Error('支付宝 IDE 启动指令超时，请手动导入 dist/mp-alipay。')); child?.kill(); }, timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      child = spawn(cli, ['ide', '--project', resolve(root, 'dist/mp-alipay'), '--project-type', 'alipay-mini'], { cwd: root, env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
      let failure = false, tail = '';
      const output = chunk => {
        const text = chunk.toString(), combined = tail + text;
        failure ||= /\[error\]|✖/i.test(combined);
        tail = combined.slice(-8192); process.stdout.write(text);
      };
      child.stdout?.on('data', output); child.stderr?.on('data', output);
      child.once('error', finish);
      child.once('exit', code => finish(code === 0 && !failure ? undefined : new Error('支付宝 IDE 未能自动打开，请核对 minidev 与开发者工具安装；可手动导入 dist/mp-alipay。')));
    } catch (error) { finish(error); }
  });
}
