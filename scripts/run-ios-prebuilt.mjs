import { lstat, readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { acquireBuildOutputLock } from './build-output-lock.mjs';
import { ensureIOSDeviceTools, ensureWindowsAppleDriver } from './ios-device-tools.mjs';
import { startIOSDeviceTunnel } from './ios-device-tunnel.mjs';
import { formatIOSDeviceError } from './ios-device-errors.mjs';
import { inspectIOSIPA } from './install-ios-ipa.mjs';
import { parseIOSLANArguments, runIOSLAN } from './dev-ios-lan.mjs';
import { startIOSConnectionKeeper } from './ios-connection-keeper.mjs';
import { reclaimNativeDevelopment } from './native-dev-recovery.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const udidPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{8}-[0-9a-f]{16})$/i;
const clean = value => String(value || '').replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 100);
const cancelled = () => Object.assign(new Error('已取消，本次服务已停止。'), { code: 'MIZAR_PROCESS_CANCELLED' });
const help = `Mizar iPhone 一键运行（预编译基座）

  npm run dev:ios                         Windows：选择手机，安装并运行
  npm run install:ios                     选择手机，只安装固定位置的基座
  npm run devices:ios                     Windows：查看 USB 手机
  npm run dev:ios -- --profile explorer    使用 Explorer 基座
  npm run dev:ios -- --host 192.168.1.10    可选：指定电脑的局域网地址

工具自动准备在项目 .cache/ios-device-tools，无需 Python、pip 或手填 UDID。
App IPA 固定为 dist/native/app/ios/debug/Mizar-development.ipa（附带 .ipa.json）。
Mac 的 base:ios 负责生成基座；Windows 不编译原生代码、不重签、不登录 Apple 账号。
首次连接按系统提示确认信任/开发者模式；缺苹果驱动时自动打开官方安装向导。
页面通过 USB 直接传入，保存后刷新，无需手填地址或连接同一 Wi-Fi；更改原生插件、模块或权限时更新基座。
`;

export function parseIOSPrebuiltArguments(args) {
  const rest = [], flags = { list: false, noWatch: false, device: undefined };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--list') flags.list = true;
    else if (args[i] === '--no-watch') flags.noWatch = true;
    else if (args[i] === '--device') {
      const value = args[++i];
      if (!udidPattern.test(value || '')) throw new Error('--device 需要完整 UDID；普通使用不必填，按提示选择手机即可。');
      flags.device = value;
    } else rest.push(args[i]);
  }
  return { ...parseIOSLANArguments(rest), ...flags };
}

export function fixedIOSIPAPath(projectRoot, profile) {
  if (!['app', 'explorer'].includes(profile)) throw new Error('无效的基座产品。');
  return resolve(projectRoot, 'dist/native', profile, 'ios/debug', `${profile === 'app' ? 'Mizar' : 'MizarExplorer'}-development.ipa`);
}

export async function readIOSPrebuiltPackage(projectRoot, profile, { inspect = inspectIOSIPA, now = Date.now() } = {}) {
  const path = fixedIOSIPAPath(projectRoot, profile);
  let ipa, receipt;
  try {
    ipa = await inspect(path);
    const info = await lstat(`${path}.json`);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > 32768) throw new Error('基座回执不是有效普通文件。');
    receipt = JSON.parse(await readFile(`${path}.json`, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw Object.assign(new Error(`缺少项目内的 iOS 基座。请先在 Mac 运行 npm run base:ios${profile === 'explorer' ? ' -- --profile explorer' : ''}，保留 dist/native/${profile}/ios/debug 中的 IPA 和回执。`), { code: 'MIZAR_IOS_BASE_MISSING' });
    throw error;
  }
  const identity = receipt.developmentBase;
  if (receipt.schema !== 1 || receipt.kind !== 'ios-development-base' || receipt.file !== basename(path)
      || receipt.sha256 !== ipa.sha256 || !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(receipt.bundleId || '')
      || receipt.minimumOS !== '15.0' || !receipt.architectures?.includes('arm64')
      || !['codesign', 'embeddedProvision', 'developmentIdentity', 'allMachO', 'zip'].every(key => receipt.validation?.[key] === true)
      || receipt.provisioning?.type !== 'development' || !(Date.parse(receipt.provisioning?.expiresAt) > now)
      || identity?.schema !== 1 || identity.platform !== 'ios' || identity.environment !== 'development'
      || !/^[a-f0-9]{64}$/.test(identity.moduleFingerprint || '') || !/^[a-f0-9]{64}$/.test(identity.nativeFingerprint || '')) {
    throw Object.assign(new Error('基座与构建回执不匹配、签名已过期或不是 iOS 15+ 开发基座。请在 Mac 重新运行 base:ios。'), { code: 'MIZAR_IOS_BASE_INVALID' });
  }
  return { ...ipa, receipt, bundleId: receipt.bundleId, identity };
}

export function parseGoIOSDevices(text) {
  let result;
  try { result = JSON.parse(text); } catch { throw new Error('无法读取 iPhone 列表，请解锁手机并确认“信任此电脑”。'); }
  if (!Array.isArray(result.deviceList)) throw new Error('iPhone 列表格式不正确，未选择设备。');
  const found = new Map();
  for (const row of result.deviceList) {
    if (row.ConnectionType !== 'USB') continue;
    if (!udidPattern.test(row.Udid || '') || !/^\d+(?:\.\d+){0,2}$/.test(row.ProductVersion || '')) throw new Error('iPhone 信息不完整，请解锁并信任此电脑后重试。');
    // 只将忽略大小写的值用于去重；设备工具按原始 USB 标识精确查找。
    const id = row.Udid, key = id.toLowerCase();
    if (found.has(key)) continue;
    found.set(key, { id, model: clean(row.ProductType), version: row.ProductVersion,
      name: clean(row.ProductType), available: Number(row.ProductVersion.split('.')[0]) >= 15 });
  }
  return [...found.values()];
}

export function formatPrebuiltDevices(devices) {
  return devices.length ? 'iOS 手机：\n' + devices.map((d, i) => `  ${i + 1}. ${d.name} · ${d.model} · iOS ${d.version}${d.available ? '' : ' · 需要 iOS 15 或更新版本'}`).join('\n') + '\n'
    : '没有发现 USB iPhone/iPad。请连接并解锁手机，确认“信任此电脑”，然后重试。\n';
}

export async function choosePrebuiltDevice(devices, { deviceId, input = process.stdin, output = process.stdout, signal } = {}) {
  output.write(formatPrebuiltDevices(devices));
  const choose = answer => {
    const item = devices.find(d => d.id.toLowerCase() === answer.toLowerCase()) || (/^[1-9]\d*$/.test(answer) ? devices[Number(answer) - 1] : undefined);
    if (!item?.available) throw new Error('选择的手机不在可运行列表中。');
    return item;
  };
  if (signal?.aborted) throw cancelled();
  if (deviceId) return choose(deviceId);
  if (!devices.some(d => d.available)) throw new Error('没有可运行的 iOS 15+ USB 设备。');
  if (input.destroyed || input.readableEnded) throw cancelled();
  // IDE run consoles may support input without isTTY. Never silently pick the first device.
  return new Promise((accept, reject) => {
    const reader = createInterface({ input, output, terminal: Boolean(input.isTTY && output.isTTY) });
    let settled = false;
    const finish = (error, device) => {
      if (settled) return; settled = true;
      signal?.removeEventListener('abort', abort); input.removeListener('error', abort);
      reader.removeAllListeners(); reader.close();
      error ? reject(error) : accept(device);
    };
    const abort = () => finish(cancelled());
    signal?.addEventListener('abort', abort, { once: true }); input.once('error', abort);
    reader.once('close', abort); reader.once('SIGINT', abort);
    reader.once('line', value => {
      const answer = value.trim();
      if (!answer || /^(q|quit|exit)$/i.test(answer)) return abort();
      try { finish(null, choose(answer)); } catch (error) { finish(error); }
    });
    output.write('请选择手机序号（q 取消）：');
  });
}

export function iosDeviceEnvironment(environment) {
  const env = { ...environment };
  // A shell configured for a different phone/server must not redirect this selected USB operation.
  for (const key of Object.keys(env)) if (/^(?:GO_IOS|ENABLE_GO_IOS_AGENT|USBMUXD_SOCKET_ADDRESS|UDID|DEVICE_UDID|TUNNEL_INFO_PORT)$/i.test(key) || /^GO_IOS_/i.test(key)) delete env[key];
  return env;
}

export async function runIOSPrebuilt(options, { projectRoot = root, platform = process.platform, arch = process.arch,
  environment = process.env, output = process.stdout, errorOutput = process.stderr, input = process.stdin, signal,
  tools = ensureIOSDeviceTools, driver = ensureWindowsAppleDriver, packageReader = readIOSPrebuiltPackage,
  select = choosePrebuiltDevice, runLAN = runIOSLAN, spawnChild, runCommand, readIdentity,
  acquireLock = acquireBuildOutputLock, startTunnel = startIOSDeviceTunnel, installOverlay,
  prepareBase, startConnection = startIOSConnectionKeeper, reclaimSession = reclaimNativeDevelopment } = {}) {
  if (options.help) { output.write(help); return; }
  const scope = createOwnedProcessScope({ spawnChild, stdout: output, stderr: errorOutput });
  const env = iosDeviceEnvironment(environment), log = text => output.write(`[Mizar] ${text}\n`);
  const active = () => { if (signal?.aborted) throw cancelled(); };
  let lock, keeper, prepared = false, connectionStopped = false;
  const takeLock = () => { lock ??= acquireLock(projectRoot, 'ios-run', 'dev'); };
  const prepare = async reason => {
    if (platform !== 'darwin' || typeof prepareBase !== 'function' || prepared || options.noWatch) return false;
    active(); takeLock(); prepared = true;
    log('正在自动准备与当前原生配置匹配的 iOS 开发基座；后续普通页面修改无需重做。');
    await prepareBase({ profile: options.profile, reason }); active(); return true;
  };
  try {
    active();
    if (!options.list) await reclaimSession(projectRoot, 'ios-run', { signal, log });
    // Windows requires an existing signed artifact. Mac may prepare it once
    // through its explicit wrapper, still before driver/download/install work.
    let pkg;
    if (!options.list) {
      try { pkg = await packageReader(projectRoot, options.profile); }
      catch (error) {
        if (!['MIZAR_IOS_BASE_MISSING', 'MIZAR_IOS_BASE_INVALID'].includes(error.code) || !await prepare(error.code)) throw error;
        pkg = await packageReader(projectRoot, options.profile); active();
      }
    }
    const identityFor = readIdentity || (async () => JSON.parse((await scope.run(process.execPath,
      [resolve(projectRoot, 'scripts/ios-dev-base-identity.mjs')], { cwd: projectRoot, env, stream: false, timeoutMs: 15000, signal })).stdout));
    if (pkg && !options.noWatch) {
      const matches = current => ['appId', 'environment', 'moduleFingerprint', 'nativeFingerprint'].every(key => current[key] === pkg.identity[key]);
      let current = await identityFor(); active();
      if (!matches(current) && await prepare('MIZAR_IOS_BASE_IDENTITY_CHANGED')) {
        pkg = await packageReader(projectRoot, options.profile); current = await identityFor(); active();
      }
      if (!matches(current)) {
        throw new Error('项目原生配置与固定 IPA 不一致，请先在 Mac 重新运行 base:ios。页面代码修改不需要重打基座。');
      }
    }
    if (!options.list) takeLock();
    const binary = await tools({ root: projectRoot, platform, arch, signal, output }); active();
    await driver({ root: projectRoot, platform, arch, signal, output, environment: env }); active();
    // The library reads USBMUXD_SOCKET_ADDRESS from process.env. Run it in an
    // owned child with the same sanitized USB environment as device discovery.
    const upgrade = installOverlay || (async ({ udid, ipaPath, bundleId, timeoutMs }) => {
      const result = await scope.run(process.execPath, [resolve(projectRoot, 'scripts/ios-overlay-install.mjs'),
        '--udid', udid, '--ipa', ipaPath, '--bundle-id', bundleId], {
        cwd: projectRoot, env, signal, timeoutMs, stream: false,
      });
      return JSON.parse(result.stdout);
    });
    const invoke = async (args, timeoutMs = 20000) => {
      active();
      try {
        const result = await (runCommand || scope.run)(binary, args, { cwd: projectRoot, env, signal, timeoutMs, stream: false });
        if (result.code !== 0 || result.signal || result.error) {
          throw Object.assign(new Error('iPhone 工具未成功完成操作。'), {
            code: result.code, signal: result.signal, stdout: result.stdout, stderr: result.stderr, error: result.error,
          });
        }
        return result;
      }
      catch (cause) { active(); throw cause; }
    };
    const inventory = async () => parseGoIOSDevices((await invoke(['list', '--details'])).stdout);
    const devices = await inventory();
    await Promise.all(devices.map(async d => {
      try { const name = JSON.parse((await invoke(['devicename', `--udid=${d.id}`])).stdout).devicename; if (typeof name === 'string' && clean(name)) d.name = clean(name); }
      catch { active(); /* Locked/unpaired phones still appear with their model. */ }
    }));
    if (options.list) { output.write(formatPrebuiltDevices(devices)); return { devices }; }
    const selected = await select(devices, { deviceId: options.device, input, output, signal }); active();
    const currentDevice = (await inventory()).find(d => d.id.toLowerCase() === selected.id.toLowerCase() && d.available);
    if (!currentDevice) throw new Error('所选手机已断开，未改选其它设备。');
    // 复核后使用设备服务当前返回的原始标识，不把用户输入或去重键传给安装工具。
    const device = { ...currentDevice, name: selected.name };
    const currentPackage = await packageReader(projectRoot, options.profile);
    if (currentPackage.sha256 !== pkg.sha256) throw new Error('固定 IPA 在安装前发生变化，请重新运行。');
    // Query before installation: an existing app must use a real Upgrade operation,
    // never an uninstall/reinstall fallback. A lookup failure is not "not installed".
    const installed = async () => {
      const apps = (await invoke(['apps', '--list', `--udid=${device.id}`])).stdout;
      return apps.split(/\r?\n/).some(line => line.trim().split(/\s+/)[0] === pkg.bundleId);
    };
    let existing;
    try { existing = await installed(); }
    catch (cause) { active(); throw new Error(formatIOSDeviceError(cause, { stage: 'preflight' })); }
    log(`所选手机：${device.name}。正在${existing ? '覆盖更新原应用为' : '安装'}项目基座（${(pkg.size / 1024 / 1024).toFixed(1)} MiB），保留数据…`);
    try {
      if (existing) {
        const result = await upgrade({ udid: device.id, ipaPath: pkg.path, bundleId: pkg.bundleId, signal, timeoutMs: 15 * 60 * 1000 });
        if (result?.status !== 'Complete') throw new Error('覆盖更新未返回完成回执，未确认安装成功。');
      } else await invoke(['install', `--path=${pkg.path}`, `--udid=${device.id}`], 15 * 60 * 1000);
    } catch (cause) { active(); throw new Error(formatIOSDeviceError(cause, { stage: 'install' })); }
    try {
      // A successful Upgrade receipt is required first: the old app appearing in
      // the listing alone never proves that the new IPA was installed.
      if (!await installed()) throw new Error('Installed application not found');
    } catch (cause) { active(); throw new Error(formatIOSDeviceError(cause, { stage: 'verify' })); }
    log('基座安装已确认。');
    if (options.noWatch) return { device, ipa: pkg, installed: true };
    await runLAN(options, { projectRoot, environment: env, output, errorOutput, signal, readIdentity: identityFor, managedConnection: true,
      onReady: async ({ connectionURL, signal: connectionSignal, getPublishedRevision, readPublishedBundle, session: developmentSession }) => {
        active();
        try {
          keeper = await startConnection({ connectionURL, bundleId: pkg.bundleId, deviceId: device.id, projectRoot,
            invoke, signal: connectionSignal || signal, log, expectedRevision: getPublishedRevision || (() => 1),
            ...(typeof readPublishedBundle === 'function' ? { bundleSource: {
              readBundle: readPublishedBundle, latest: () => ({ session: developmentSession, sequence: getPublishedRevision(), ok: true }),
              identity: pkg.identity, profile: options.profile,
            } } : {}),
            onState: state => {
              if (connectionStopped || signal?.aborted || connectionSignal?.aborted) return;
              if (state.phase === 'ready') log(`手机已确认页面 #${state.revision} 就绪；保存代码后会自动刷新。`);
              else if (state.phase === 'loading') log(`手机正在加载页面 #${state.revision}…`);
              else if (state.phase === 'disconnected') log('当前开发会话已暂停；不会自动连回，重新运行 dev:ios 可开始新会话。');
              else if (state.phase === 'unavailable') log('手机页面通道暂不可用，正在自动重试；请保持 USB 连接和手机解锁。');
              else if (state.phase === 'mismatch') log('手机基座与本次页面服务不匹配，未冒用旧页面作为刷新成功；请检查原生配置或重新运行 dev:ios。');
              else if (state.phase === 'load-failed') log(`手机未能加载页面 #${state.revision}，已保留上一版本；修正后保存继续。`);
            } });
        } catch (cause) { active(); throw new Error(formatIOSDeviceError(cause, { stage: 'handoff' })); }
        log('开发连接已自动准备，正在打开 Mizar…');
        let tunnel;
        try {
          tunnel = await startTunnel({ binary, device, root: projectRoot, scope, env, signal, output });
          // Do not restart an already-foreground app: it may have consumed the one-shot ticket.
          await invoke(['launch', pkg.bundleId, `--udid=${device.id}`, ...tunnel.args], 20000);
          log('已发送打开指令，正在等待手机确认页面；保存后自动刷新，重新打开 App 也会自动恢复连接。');
        } catch (cause) {
          active();
          log(formatIOSDeviceError(cause, { stage: 'launch' }));
          log('基座已安装，当前手机的系统开发服务无法自动拉起 App。请在手机点开 Mizar，页面会自动加载，无需填写开发地址。');
        } finally { await tunnel?.stop(); }
      },
    });
    return { device, ipa: pkg, installed: true };
  } finally {
    connectionStopped = true;
    keeper?.stopScheduling();
    try { await scope.stop(); }
    finally { try { await keeper?.drain(); } finally { lock?.release(); } }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController(), stop = () => abort.abort(); process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGHUP', stop);
  try { await runIOSPrebuilt(parseIOSPrebuiltArguments(process.argv.slice(2)), { signal: abort.signal }); if (abort.signal.aborted) process.exitCode = 130; }
  catch (error) { process.stderr.write(`[Mizar] ${error.message}\n`); process.exitCode = abort.signal.aborted ? 130 : 1; }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); process.removeListener('SIGHUP', stop); }
}
