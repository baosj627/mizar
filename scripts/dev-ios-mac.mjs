import { fileURLToPath } from 'node:url';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { discoverMacIOSDevices } from './ios-mac-devices.mjs';
import { selectIOSDevice, formatIOSDevices } from './ios-devices.mjs';
import { runIOS } from './run-ios.mjs';
import { runIOSPrebuilt } from './run-ios-prebuilt.mjs';
import { runIOSBase } from './base-ios.mjs';
import { toolEnvironment } from './tool-paths.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const help = `Mizar iOS 一键开发（Mac）

  npm run dev:ios                         选择真机或模拟器后运行
  npm run devices:ios                     只查看设备
  npm run dev:ios -- --profile explorer    使用 Explorer
  npm run dev:ios -- --device <ID>         精确选择设备，无需再选序号
  npm run dev:ios -- --no-watch            不保持页面开发服务

USB 真机与 Xcode 模拟器合并列出，手机排在前面；不要求旧 iPhone 被 CoreDevice 识别。
Xcode 可运行的设备沿用原生构建流程，其余 iOS 15+ USB 手机自动使用项目固定 IPA；缺少或过期时自动构建。
项目基座通过 USB 安装并直接传入页面包，保存后刷新不需要填写地址或连接同一 Wi-Fi。
目标手机仍须被开发签名覆盖，信任/开发者模式由本人确认。不会卸载、清数据或自动授权。
`;

/** One combined picker; the selected device retains its exact transport workflow. */
export async function runMacIOS(options, { projectRoot = root, environment = process.env, platform = process.platform,
  arch = process.arch, input = process.stdin, output = process.stdout, errorOutput = process.stderr, signal, spawnChild,
  discover = discoverMacIOSDevices, select = selectIOSDevice, runNative = runIOS, runPrebuilt = runIOSPrebuilt,
  buildBase = runIOSBase } = {}) {
  if (options.help) { output.write(help); return; }
  if (platform !== 'darwin') throw new Error('此设备合并入口仅用于 Mac。Windows 请运行 dev:ios。');
  const env = toolEnvironment(projectRoot, environment, { platform });
  const scope = createOwnedProcessScope({ spawnChild, stdout: output, stderr: errorOutput });
  const active = () => { if (signal?.aborted) throw Object.assign(new Error('iOS 设备选择已取消。'), { code: 'MIZAR_PROCESS_CANCELLED' }); };
  let selected;
  try {
    active();
    const found = await discover({ projectRoot, environment: env, platform, arch, signal, scope, output }); active();
    for (const warning of found.warnings) output.write(`[Mizar] ${warning}\n`);
    if (options.list) { output.write(formatIOSDevices(found.devices)); return { devices: found.devices }; }
    selected = await select(found.devices, { deviceId: options.deviceId, input, output, signal }); active();
  } finally { await scope.stop(); }
  const common = { projectRoot, environment: env, platform, arch, input, output, errorOutput, signal, spawnChild };
  if (selected.route === 'prebuilt') {
    output.write(`[Mizar] ${selected.name || selected.model} 使用 iOS 15+ USB 基座兼容通道。\n`);
    return runPrebuilt({ profile: options.profile, list: false, noWatch: !options.watch, device: selected.id,
      host: undefined, port: 4313, help: false }, { ...common,
      prepareBase: async ({ profile, reason }) => {
        active();
        if (profile !== options.profile) throw new Error('基座产品与所选运行产品不一致，已停止构建。');
        output.write(`[Mizar] ${reason === 'missing' ? '尚无可用' : '需要更新'} iOS 基座，正在使用本机已有开发签名自动构建。\n`);
        await buildBase({ profile, dryRun: false, help: false }, common);
        active();
      },
      select: async devices => {
        active();
        const current = devices.find(device => device.id.toLowerCase() === selected.id.toLowerCase());
        if (!current?.available) throw new Error('所选 USB 手机已断开或不可用，未改选其它设备。');
        return current;
      },
    });
  }
  return runNative({ ...options, deviceId: selected.id }, { ...common,
    selectDevice: async devices => {
      active();
      const current = devices.find(device => device.id.toLowerCase() === selected.id.toLowerCase());
      if (!current || current.kind !== selected.kind || current.state === 'unavailable'
        || current.kind === 'physical' && current.coreDeviceId !== selected.coreDeviceId) {
        throw new Error('所选 Xcode 设备已断开或身份改变，未改选其它设备。');
      }
      return current;
    },
  });
}
