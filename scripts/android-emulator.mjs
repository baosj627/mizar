import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toolEnvironment } from './tool-paths.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const help = `pnpm emulator:android --list
pnpm emulator:android <AVD名称> [--host-gpu | --swiftshader] [--headless]
只读冷启动 Vulkan 模拟器（默认 Lavapipe，--host-gpu 使用宿主 GPU），本次会话的数据不写回原 AVD。
启动后另开终端运行 pnpm dev:android，选择新模拟器。`;

export function emulatorArguments(args) {
  if (args.length === 1 && args[0] === '--list') return ['-list-avds'];
  const [avd, ...flags] = args;
  if (!avd || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(avd)
      || flags.some(arg => !['--host-gpu', '--swiftshader', '--headless'].includes(arg))
      || (flags.includes('--host-gpu') && flags.includes('--swiftshader')) || new Set(flags).size !== flags.length) {
    throw new Error(help);
  }
  // 只对本次启动选择 Vulkan 和系统合成，避免额外的宿主 GL 合成路径。
  // 这不是 App 配置：不覆盖 AVD 的图形设置，也不对已连接设备执行 setprop。
  const gpu = flags.includes('--host-gpu') ? 'host' : flags.includes('--swiftshader') ? 'swiftshader' : 'lavapipe';
  return ['-avd', avd, '-gpu', gpu,
    '-systemui-renderer', 'skiavk', '-feature', '-HostComposition',
    '-read-only', '-no-snapshot', '-no-boot-anim', ...(flags.includes('--headless') ? ['-no-window', '-no-audio'] : [])];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') console.log(help);
  else try {
    const command = emulatorArguments(args);
    const env = toolEnvironment(root);
    if (!env.ANDROID_HOME) throw new Error('未找到 Android SDK，请检查 ANDROID_HOME 或本地工具设置。');
    const emulator = join(env.ANDROID_HOME, 'emulator', process.platform === 'win32' ? 'emulator.exe' : 'emulator');
    if (command[0] === '-avd') console.log(`[Mizar] ${command[1]} · ${command[3]} · 只读会话，退出后不保存本次数据。启动后另开终端执行 pnpm dev:android。`);
    const result = spawnSync(emulator, command, { env, stdio: 'inherit', shell: false });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? (result.signal === 'SIGINT' ? 130 : 1);
  } catch (error) {
    console.error('[Mizar] ' + error.message);
    process.exitCode = 1;
  }
}
