import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOwnedProcessScope } from './android-run-process.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const help = `Mizar iOS 开发基座 IPA（在 Mac 导出，无需连接手机）

  npm run base:ios
  npm run base:ios -- --profile explorer
  npm run base:ios -- --dry-run

使用本机已配置的开发签名，编译 iOS 15.0 起的 iPhone/iPad Debug 基座。
产物：dist/native/<profile>/ios/debug/<产品>-development.ipa
保留 IPA 和旁边的 .ipa.json 回执，将整个项目复制到 Windows。
在 Windows 运行 npm run dev:ios，选择手机后自动安装、传入开发地址并刷新页面。

目标设备须包含在开发描述文件内；不是任意设备免签安装包。
不自动登录、注册设备、申请证书、重签或安装到手机。
Mac 直接选设备安装仍用 npm run run:ios -- --no-watch。
`;

export function parseIOSBaseArguments(args) {
  const options = { profile: 'app', dryRun: false, help: false };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === '--') continue;
    if (flag === '--help' || flag === '-h') options.help = true;
    else if (flag === '--dry-run') options.dryRun = true;
    else if (flag === '--profile') {
      const value = args[++index];
      if (!['app', 'explorer'].includes(value)) throw new Error('--profile 只能是 app 或 explorer。');
      options.profile = value;
    } else throw new Error(`未知参数 ${flag}；base:ios 导出通用真机 IPA，不选择设备。运行 --help 查看用法。`);
  }
  return options;
}

export async function runIOSBase(options, { projectRoot = root, platform = process.platform, environment = process.env,
  output = process.stdout, errorOutput = process.stderr, signal, spawnChild } = {}) {
  if (options.help) { output.write(help); return; }
  if (platform !== 'darwin') throw new Error('基座 IPA 必须在 Mac 使用 Xcode 导出。Windows 仅安装已有 IPA 并运行 dev:ios 页面服务。');
  const scope = createOwnedProcessScope({ spawnChild, stdout: output, stderr: errorOutput });
  const stop = () => { void scope.stop(); };
  signal?.addEventListener('abort', stop, { once: true });
  try {
    if (signal?.aborted) throw new Error('基座导出已取消。');
    output.write('[Mizar] 导出 iOS 15+ Debug 基座 IPA；无需连接 iPhone，不执行安装。\n');
    await scope.run(process.execPath, [resolve(projectRoot, 'scripts/native.mjs'), 'build', 'ios', options.profile,
      '--ipa', ...(options.dryRun ? ['--dry-run'] : [])], {
      cwd: projectRoot, env: { ...environment, NODE_ENV: 'development', MIZAR_ENVIRONMENT: 'development' },
    });
  } finally { signal?.removeEventListener('abort', stop); await scope.stop(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController(), stop = () => abort.abort();
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  try { await runIOSBase(parseIOSBaseArguments(process.argv.slice(2)), { signal: abort.signal }); if (abort.signal.aborted) process.exitCode = 130; }
  catch (error) { process.stderr.write(`[Mizar] ${error.message}\n`); process.exitCode = abort.signal.aborted ? 130 : 1; }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
}
