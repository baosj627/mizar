import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnTool } from './tool-process.mjs';
import { bindIDEControl } from './devtools-control.mjs';
import { parseConditionalPlatform } from '../toolchains/conditional/app-platform.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const [name, ...args] = process.argv.slice(2);
const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts;
const install = name === '@dependencies';
if (!install && (!Object.hasOwn(scripts, name) || !/^[a-z][a-z0-9:-]*$/.test(name))) throw Error('当前项目不支持该任务。');
let taskArgs = args;
if (['dev:app', 'dev:h5', 'dev:mp-weixin', 'dev:mp-alipay'].includes(name)) {
  try {
    const platform = parseConditionalPlatform(name.slice(4), args, process.env, 'dev');
    taskArgs = platform ? ['--platform', platform] : [];
  } catch (error) {
    console.error('[Mizar] ' + error.message);
    process.exit(2);
  }
}
const explicit = process.env.MIZAR_TOOLS_PNPM;
if (explicit && !isAbsolute(explicit)) throw Error('请填写 pnpm 的绝对路径。');
const executable = explicit || (process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm');
const child = spawnTool(executable, install ? ['install', '--frozen-lockfile'] : ['run', name, ...taskArgs],
  { cwd: root, stdio: ['ignore','inherit','inherit'], windowsHide: true });
child.on('error', () => {
  console.error('无法启动 pnpm，请检查工具路径。');
  process.exitCode = 1;
});
child.on('exit', code => { process.exitCode = code ?? 1; });
const stop = () => child.kill('SIGTERM');
const releaseControl = bindIDEControl(stop);
child.once('close', releaseControl);
for (const signal of ['SIGTERM','SIGINT','SIGHUP']) process.once(signal, stop);
