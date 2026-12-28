import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireBuildOutputLock } from './build-output-lock.mjs';
import { listDevices } from './devtools-devices.mjs';
import { bindIDEControl } from './devtools-control.mjs';
import { createBuildDiagnostics } from './devtools-build-diagnostics.mjs';
import { baseReceipts } from './devtools-base.mjs';
import { installIOS, matchingIPA, openIOS, simulator } from './devtools-ios.mjs';
import { createAndroidTarget } from './wireless-android-target.mjs';
import { createHarmonyTarget } from './wireless-harmony.mjs';
import { buildDebugBase, runWirelessSession } from './wireless-session.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const usage = 'node scripts/devtools-run.mjs --profile app|explorer --install auto|always|skip --device 平台:ID [--device 平台:ID ...] [--once] [--install-only]';
const open = { android: createAndroidTarget, ios: openIOS, harmony: createHarmonyTarget };
const variant = device => device.platform + ':' + (device.route === 'prebuilt' ? 'prebuilt'
  : device.platform !== 'android' && ['emulator', 'simulator'].includes(device.kind) ? 'simulator' : 'native');

export function parseDevtoolsArguments(args) {
  const options = { profile: 'app', install: 'auto', devices: [], once: false, installOnly: false };
  const seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === '--') continue;
    if (flag === '--help' || flag === '-h') return { help: true };
    if (seen.has(flag) && flag !== '--device') throw new Error('重复参数。' + usage);
    seen.add(flag);
    if (flag === '--profile') options.profile = args[++index];
    else if (flag === '--install') options.install = args[++index];
    else if (flag === '--once') options.once = true;
    else if (flag === '--install-only') options.installOnly = true;
    else if (flag === '--device') {
      const value = args[++index];
      if (!/^(android|ios|harmony):[A-Za-z0-9\[][A-Za-z0-9._:\[\]%-]{0,255}$/.test(value || '')) {
        throw new Error('--device 需要平台:完整设备 ID。');
      }
      if (!options.devices.includes(value)) options.devices.push(value);
    } else throw new Error(usage);
  }
  if (!['app', 'explorer'].includes(options.profile) || !['auto', 'always', 'skip'].includes(options.install)
      || !options.devices.length || (options.installOnly && options.install === 'skip')) throw new Error(usage);
  return options;
}

async function installBase(options) {
  if (options.device.platform === 'ios') return installIOS(options);
  const target = await open[options.device.platform]({ ...options, install: true, installOnly: true, devtools: true });
  await target.stop();
}

const prepare = async options => {
  if (options.device.kind === 'simulator') await (await simulator(options)).boot();
};

export async function runDevtools(options, { signal = new AbortController().signal, log = console.log,
  list = listDevices, receipts = baseReceipts, boot = prepare, build = buildDebugBase, install = installBase,
  session = runWirelessSession, lock = acquireBuildOutputLock, ipa = matchingIPA, host = process.platform } = {}) {
  if (options.help) return log(usage);
  const { profile, once, installOnly } = options;
  const { devices } = await list({ signal, includeRaw: true });
  const selected = options.devices.map((key, index) => {
    const rows = devices.filter(row => row.platform + ':' + row.id === key);
    if (rows.length !== 1 || !rows[0].ready || rows[0].raw?.id !== rows[0].id) {
      throw new Error('第 ' + (index + 1) + ' 台设备未就绪或标识不唯一，请刷新后重新选择。');
    }
    return { ...rows[0].raw, platform: rows[0].platform, number: index + 1 };
  });
  signal.throwIfAborted();
  const windowsIOS = host === 'win32' && selected.some(device => device.platform === 'ios');
  if (windowsIOS) {
    const help = 'Windows 仅支持运行已有 iOS USB 基座。请在 Mac 制作并复制匹配的 IPA 和 .ipa.json 回执到 dist/native/' + profile + '/ios/debug/。';
    if (selected.some(device => device.platform === 'ios' && device.route !== 'prebuilt')) throw new Error(help);
    try { await ipa(profile, signal); } catch { signal.throwIfAborted(); throw new Error(help); }
    log('Windows 不构建 iOS，使用已验证的项目 IPA。');
  }
  const locks = new Map(), ready = [];
  const cache = receipts(root, profile);
  const label = device => '[' + device.platform + ':' + device.number + '] ';
  const force = options.install === 'always';
  const fingerprint = platform => {
    try { return cache.fingerprint(platform); }
    catch { log(platform + '：无法核对原生输入，本次不缓存基座。'); }
  };
  try {
    for (const { platform } of selected) {
      if (!locks.has(platform)) locks.set(platform, lock(root, platform + '-run', 'dev'));
    }
    // 同一平台真机和模拟器可能共用归档路径。每组构建完成立即安装，再构建下一组。
    for (const [type, group] of Map.groupBy(selected, variant)) {
      signal.throwIfAborted();
      const { platform, route } = group[0];
      const legacy = route === 'prebuilt';
      const skip = options.install === 'skip';
      const before = skip || legacy ? undefined : fingerprint(platform);
      const pending = [];
      for (const device of group) {
        const params = { device, profile, signal, force, lock: locks.get(platform), log: line => log(label(device) + line) };
        await boot(params);
        if (skip || (!force && before && await cache.record(device, before, signal).matches())) {
          params.log(skip ? '按选择跳过构建和安装。' : '原生输入和设备安装回执一致，复用 Debug 基座。');
          ready.push(device);
        } else pending.push(params);
      }
      if (!pending.length) continue;
      let buildRequired = !(platform === 'ios' && windowsIOS);
      if (buildRequired && legacy && !force) {
        // 旧版 USB 服务无法可靠区分同版本覆盖，固定 IPA 可复用，但仍需校验并覆盖安装。
        try { await ipa(profile, signal); buildRequired = false; }
        catch { signal.throwIfAborted(); }
      }
      const builtAfter = Date.now();
      if (buildRequired) {
        log(type + '：正在构建 ' + profile + ' Debug 基座，供 ' + pending.length + ' 台设备使用。');
        const diagnostics = createBuildDiagnostics(selected.map(device => device.id));
        try { await build(platform, profile, pending[0].device, signal, { quiet: true, ...diagnostics.streams }); }
        catch (error) {
          signal.throwIfAborted();
          throw new Error(type + ' 构建失败，未使用旧包。' + diagnostics.describe(error));
        }
      }
      const stable = before && before === fingerprint(platform);
      for (const params of pending) {
        signal.throwIfAborted();
        try {
          await install({ ...params, builtAfter });
          params.log('已确认基座安装。');
        } catch (error) {
          signal.throwIfAborted();
          params.log('安装未确认，不会卸载或清除数据。' + (error.cmd ? '请检查连接和签名。' : error.message));
          continue;
        }
        ready.push(params.device);
        if (!legacy && (!stable || !await cache.record(params.device, before, signal).save().catch(() => false))) {
          params.log('无法确认可复用的安装实例，下次自动模式将重新核对。');
        }
      }
    }
    signal.throwIfAborted();
    if (!ready.length) throw new Error('没有可运行的设备。');
    if (!installOnly) await session(ready, { profile, once, devtools: true, install: false, open, signal, log });
    if (selected.length !== ready.length) throw new Error('部分设备安装未完成。');
  } finally {
    for (const resource of locks.values()) resource.release();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController();
  const stop = () => abort.abort();
  const releaseControl = bindIDEControl(stop);
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const name of signals) process.once(name, stop);
  const ids = [];
  const redact = line => {
    let message = String(line).replace(/(?:https?|file):\/\/\S+|(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?|(?:\/Users\/|\/Volumes\/|[A-Z]:\\)\S+/g, '[已隐藏]');
    for (const id of ids) message = message.replaceAll(id, '[设备]');
    return message;
  };
  try {
    const options = parseDevtoolsArguments(process.argv.slice(2));
    for (const key of options.devices || []) ids.push(key.slice(key.indexOf(':') + 1));
    await runDevtools(options, {
      signal: abort.signal, log: line => console.log('[Mizar] ' + redact(line)),
    });
  } catch (error) {
    if (!abort.signal.aborted) console.error('[Mizar] ' + (error.cmd ? '设备工具命令失败。' : redact(error.message)));
    process.exitCode = 1;
  } finally {
    releaseControl();
    if (abort.signal.aborted) process.exitCode = 130;
    for (const name of signals) process.off(name, stop);
  }
}
