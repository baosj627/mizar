import { createInterface } from 'node:readline/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverAndroid, pairAndroid } from './wireless-android.mjs';
import { discoverHarmony } from './wireless-harmony.mjs';
import { discoverIOS } from './wireless-ios.mjs';
import { runWirelessSession } from './wireless-session.mjs';

const help = `pnpm dev:wireless [选项]  · 系统无线调试（不操作 USB 设备）
  --list                       只列已连接的无线设备，不安装、不配对
  --pair-android               显示 Android 系统无线调试配对码
  --connect-android IP:端口    连接已完成 ADB 配对的设备，可重复
  --connect-harmony IP:端口    通过 HDC 连接，在设备上确认授权，可重复
  --platform android|ios|harmony   只发现指定平台，可重复
  --device 平台:设备ID         精确选择，可重复；或用 --all 选择全部在线无线设备
  --profile app|explorer       默认 app；同次运行共用一个产品
  --skip-install               跳过原生构建和安装，复用已安装的对应 Debug 基座
iOS 真机需在 Mac 的 Xcode 完成配对，开启开发者模式并保持网络连接。
Android 11+ 用开发者选项里的无线调试扫码，不是 App 扫码。
选择后按平台依次构建、保留数据覆盖安装，保存后多机整页刷新。Ctrl+C 停止。`;

const drivers = { android: discoverAndroid, harmony: discoverHarmony, ios: discoverIOS };
const platforms = Object.keys(drivers);
const key = item => item.platform + ':' + item.id;

export function parseWirelessArguments(args) {
  const opts = { profile: 'app', install: true, platforms: [], devices: [], connect: { android: [], harmony: [] } };
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    const value = () => {
      const v = args[++i];
      if (!v || v.startsWith('-') || /[\s\p{Cc}\p{Cf}]/u.test(v)) throw new Error(flag + ' 需要有效的参数。');
      return v;
    };
    if (flag === '--') continue;
    if (flag === '--help' || flag === '-h') return { help: true };
    if (flag === '--list') opts.list = true;
    else if (flag === '--all') opts.all = true;
    else if (flag === '--skip-install') opts.install = false;
    else if (flag === '--pair-android') opts.pair = true;
    else if (flag === '--connect-android') opts.connect.android.push(value());
    else if (flag === '--connect-harmony') opts.connect.harmony.push(value());
    else if (flag === '--profile') opts.profile = value();
    else if (flag === '--platform') opts.platforms.push(value());
    else if (flag === '--device') opts.devices.push(value());
    else throw new Error('不支持的选项，请用 --help 查看系统无线调试命令。');
  }
  if (!['app', 'explorer'].includes(opts.profile)) throw new Error('--profile 只能是 app 或 explorer。');
  if (opts.all && opts.devices.length) throw new Error('不能同时使用 --all 和 --device。');
  if (!opts.platforms.length) opts.platforms.push(...platforms);
  opts.platforms = [...new Set(opts.platforms)];
  if (!opts.platforms.every(p => platforms.includes(p))) throw new Error('--platform 只能是 android、harmony 或 ios。');
  if (opts.pair && !opts.platforms.includes('android') ||
      Object.keys(opts.connect).some(p => opts.connect[p].length && !opts.platforms.includes(p))) throw new Error('连接操作与所选平台不符。');
  if (opts.list && (opts.pair || opts.connect.android.length || opts.connect.harmony.length || opts.devices.length || opts.all)) {
    throw new Error('--list 只读取设备列表，不能同时配对、连接或选择设备。');
  }
  return opts;
}

export function selectDevices(rows, ids) {
  return [...new Set(ids.map(id => {
    const found = rows.filter(row => key(row) === id || row.id === id);
    if (found.length !== 1) throw new Error('设备未在线或不唯一：' + id + '，请用 --list 核对平台:设备ID。');
    return found[0];
  }))];
}

async function choose(rows, signal) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('非交互终端请指定 --device 或 --all。');
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  const cancel = new AbortController();
  reader.once('SIGINT', () => cancel.abort());
  reader.once('close', () => cancel.abort());
  try {
    const answer = (await reader.question('设备序号（多选用逗号隔开，a 全部，q 退出）：', {
      signal: signal ? AbortSignal.any([signal, cancel.signal]) : cancel.signal,
    })).trim();
    if (answer === 'a') return rows;
    if (answer === 'q' || !answer) return [];
    return selectDevices(rows, answer.split(/[,，\s]+/).map(n => {
      if (!/^[1-9]\d*$/.test(n) || !rows[Number(n) - 1]) throw new Error('设备序号无效。');
      return key(rows[Number(n) - 1]);
    }));
  } catch (error) {
    if (cancel.signal.aborted) return [];
    throw error;
  } finally { reader.close(); }
}

export async function runWireless(opts, { signal, log = console.log, discover = drivers, pair = pairAndroid,
  select = choose, start = runWirelessSession } = {}) {
  if (opts.help) return log(help);
  const available = new Set();
  const scan = async () => {
    const results = await Promise.allSettled(opts.platforms.map(p =>
      discover[p]({ connect: opts.connect[p], signal, log })));
    signal?.throwIfAborted();
    const list = [];
    available.clear();
    results.forEach((result, i) => {
      const platform = opts.platforms[i];
      if (result.status === 'rejected') {
        if (opts.connect[platform]?.length || (platform === 'android' && opts.pair)) throw result.reason;
        log(platform + '：' + result.reason.message);
        return;
      }
      for (const id of opts.connect[platform] ?? []) {
        if (!result.value.some(device => device.id === id)) throw new Error(platform + ':' + id + ' 未上线，未开始部署。');
      }
      available.add(platform);
      for (const device of result.value) list.push({ ...device, platform });
    });
    if (!available.size) throw new Error('无法读取所选平台的系统设备清单。');
    return list;
  };
  if (opts.pair) await pair({ signal });
  let rows = await scan();
  if (!rows.length && !opts.list && !opts.pair && !opts.devices.length && !opts.all &&
      available.has('android') && !opts.connect.android.length && !opts.connect.harmony.length &&
      process.stdin.isTTY && process.stdout.isTTY) {
    log('尚无无线设备。Harmony 用 --connect-harmony IP:端口；iOS 请在 Xcode 配对。');
    await pair({ signal });
    rows = await scan();
  }
  if (!rows.length) {
    const msg = '未发现在线无线设备。Android 用 --pair-android；Harmony 用 --connect-harmony IP:端口；iOS 请检查 Xcode 配对。';
    if (opts.list) return log(msg);
    throw new Error(msg);
  }
  rows.forEach((row, i) => log((i + 1) + '. ' + key(row) + '  ' + row.name));
  if (opts.list) return;
  const selected = opts.all ? rows : opts.devices.length ? selectDevices(rows, opts.devices) : await select(rows, signal);
  if (selected.length) await start(selected, { profile: opts.profile, install: opts.install, signal, log });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController();
  const stop = () => abort.abort();
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const name of signals) process.on(name, stop);
  try {
    await runWireless(parseWirelessArguments(process.argv.slice(2)), {
      signal: abort.signal, log: message => console.log('[Mizar] ' + message),
    });
  } catch (error) {
    if (!abort.signal.aborted) { console.error('[Mizar] ' + error.message); process.exitCode = 1; }
  } finally {
    for (const name of signals) process.off(name, stop);
  }
}
