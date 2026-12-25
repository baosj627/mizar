import { constants, createReadStream as fsCreateReadStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { randomUUID as cryptoRandomUUID } from 'node:crypto';
import { pipeline as streamPipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { sanitizeIOSDeviceDiagnostic } from './ios-device-errors.mjs';

const udidPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{8}-[a-f0-9]{16})$/i;
const bundlePattern = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const failure = (message, code) => Object.assign(new Error(message), { code });
const close = service => { try { service?.close()?.catch?.(() => {}); } catch { /* Never mask the install error. */ } };
const missing = error => /\bOBJECT_NOT_FOUND\b/.test(String(error?.message || ''));

// RemoteXPC 的查找默认不区分大小写，且可见 Wi-Fi 设备；安装仍以 USB 清单原串为准。
export async function confirmOverlayUSB(usb, udid) {
  const found = await usb.findDevice(udid);
  if (found?.Properties?.SerialNumber !== udid || found.Properties.ConnectionType !== 'USB') {
    throw failure('所选 iPhone 的 USB 连接已改变，请重新选择设备。', 'MIZAR_IOS_OVERLAY_DEVICE');
  }
}

// 高级 upgrade() 只返回 void；使用公开的 plist 连接读取设备的最终回执，
// 保留没有 PercentComplete 的 Complete 帧，不把进度、连接关闭或超时当作成功。
async function upgrade(connection, stagingPath, wait, timeoutMs) {
  // RemoteXPC 6 的 USB 连接已完成握手，不再模拟 StartService 帧；必须先发 Upgrade。
  connection.sendPlist({ Command: 'Upgrade', PackagePath: stagingPath, ClientOptions: {} });
  for (;;) {
    const frame = await wait(connection.receive(timeoutMs));
    if (!frame) throw failure('iPhone 未返回覆盖升级完成状态。', 'MIZAR_IOS_OVERLAY_INCOMPLETE');
    if (frame.Error) throw failure(JSON.stringify(frame), 'MIZAR_IOS_OVERLAY_REJECTED');
    if (frame.Status === 'Complete') return;
  }
}

async function boundedCleanup(operation, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation).then(() => true, () => false),
      new Promise(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); }),
    ]);
  } finally { clearTimeout(timer); }
}

/**
 * Upgrade one already-installed bundle through Apple's installation_proxy service.
 * This tool-only dependency has no Appium server, Python, uninstall or device-selection side effects.
 * The caller must validate the IPA's signing/identity receipt before invoking this function.
 */
export async function installIOSOverlay({ udid, ipaPath, bundleId, signal, timeoutMs = 120000 }, {
  remote, createReadStream = fsCreateReadStream, pipeline = streamPipeline,
  randomUUID = cryptoRandomUUID, stat = lstat, cleanupTimeoutMs = 2000,
} = {}) {
  if (!udidPattern.test(udid || '') || !bundlePattern.test(bundleId || '') || typeof ipaPath !== 'string' || !ipaPath.endsWith('.ipa')) {
    throw failure('覆盖安装需要明确的手机 UDID、IPA 文件及应用包名。', 'MIZAR_IOS_OVERLAY_ARGUMENT');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isFinite(cleanupTimeoutMs) || cleanupTimeoutMs <= 0) {
    throw failure('覆盖安装超时配置无效。', 'MIZAR_IOS_OVERLAY_ARGUMENT');
  }
  if (signal?.aborted) throw failure('已取消 iPhone 覆盖安装。', 'MIZAR_PROCESS_CANCELLED');
  const info = await stat(ipaPath);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size <= 0 || info.size > 2 * 1024 ** 3) {
    throw failure('覆盖安装 IPA 必须是有效的普通文件。', 'MIZAR_IOS_OVERLAY_IPA');
  }
  const id = randomUUID();
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
    throw failure('无法生成独立安装暂存路径。', 'MIZAR_IOS_OVERLAY_ARGUMENT');
  }
  const stagingPath = `/PublicStaging/mizar-overlay-${id}.ipa`;
  let proxy, connection, afc, opening, handle, input, destination, stageOwned = false, interruption, rejectInterrupted, result, error;
  const interrupted = new Promise((_, reject) => { rejectInterrupted = reject; });
  // Every library operation is raced against this promise; this handler also covers early aborts.
  interrupted.catch(() => {});
  const stop = cause => {
    if (interruption) return;
    interruption = cause;
    input?.destroy(); destination?.destroy();
    close(connection);
    rejectInterrupted(cause);
  };
  const abort = () => stop(failure('已取消 iPhone 覆盖安装。', 'MIZAR_PROCESS_CANCELLED'));
  const timer = setTimeout(() => stop(failure('iPhone 覆盖安装超时。', 'MIZAR_IOS_OVERLAY_TIMEOUT')), timeoutMs);
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const wait = promise => Promise.race([promise, interrupted]);
  const open = factory => wait(Promise.resolve().then(factory).then(service => {
    if (interruption) { close(service); throw interruption; }
    return service;
  }));
  try {
    const api = remote || await wait(import('appium-ios-remotexpc'));
    if (interruption) throw interruption;
    const checkUSB = async () => {
      const usb = await open(() => api.createUsbmux());
      try { await wait(confirmOverlayUSB(usb, udid)); } finally { close(usb); }
      if (interruption) throw interruption;
    };
    await checkUSB();
    // iOS 15/16 和 Windows 都走已配对的 USB lockdown，不创建或自动切换隧道。
    const transport = { transport: 'usbmux' };
    proxy = await open(() => api.Services.startInstallationProxyService(udid, transport));
    // Lookup 可以只返回 LookupResult。关闭查询连接，避免其额外的 Complete 被误认成升级回执。
    const found = await wait(proxy.lookup([bundleId], { ReturnAttributes: ['CFBundleIdentifier'] }));
    close(proxy);
    if (found?.[bundleId]?.CFBundleIdentifier !== bundleId) {
      throw failure('所选手机没有同包名应用，未执行覆盖升级。', 'MIZAR_IOS_OVERLAY_NOT_INSTALLED');
    }
    afc = await open(() => api.Services.startAfcService(udid, transport));
    try {
      const directory = await wait(afc.stat('/PublicStaging'));
      if (directory.st_ifmt !== 'S_IFDIR') throw failure('安装暂存目录不可用。', 'MIZAR_IOS_OVERLAY_STAGING');
    } catch (cause) {
      if (interruption || !missing(cause)) throw cause;
      await wait(afc.mkdir('/PublicStaging'));
    }
    // Never truncate a pre-existing remote file, even in the unlikely event of a UUID collision.
    let existing;
    try { existing = await wait(afc.stat(stagingPath)); } catch (cause) { if (interruption || !missing(cause)) throw cause; }
    if (existing) throw failure('独立安装暂存文件已存在，未覆盖。', 'MIZAR_IOS_OVERLAY_STAGING');
    if (interruption) throw interruption;
    opening = afc.fopen(stagingPath, 'w');
    handle = await wait(opening);
    opening = undefined;
    stageOwned = true;
    if (interruption) throw interruption;
    destination = afc.createWriteStream(handle);
    input = createReadStream(ipaPath, { flags: constants.O_RDONLY | (constants.O_NOFOLLOW || 0) });
    await wait(pipeline(input, destination));
    if (interruption) throw interruption;
    const uploaded = handle;
    handle = undefined;
    await wait(afc.fclose(uploaded));
    const staged = await wait(afc.stat(stagingPath));
    if (staged?.st_ifmt !== 'S_IFREG' || staged.st_size !== BigInt(info.size)) {
      throw failure('安装包传输不完整，未执行覆盖升级。', 'MIZAR_IOS_OVERLAY_STAGING');
    }
    if (interruption) throw interruption;
    await checkUSB();
    connection = await open(() => proxy.startLockdownService(api.SERVICE_NAMES.installationProxy));
    await upgrade(connection, stagingPath, wait, timeoutMs);
    result = { status: 'Complete', strategy: 'installation-proxy-upgrade', bundleId };
  } catch (cause) {
    error = interruption || cause;
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', abort);
    input?.destroy(); destination?.destroy();
    close(connection); close(proxy);
    // 取消和 fopen 回执可能同时到达。只在确认打开了文件后才清理，超时不谎报已清理。
    if (opening && interruption) {
      stageOwned = await boundedCleanup(async () => { handle = await opening; }, cleanupTimeoutMs);
    }
    if (handle !== undefined) await boundedCleanup(() => afc.fclose(handle), cleanupTimeoutMs);
    // Only this invocation's unique staging file is removed. No application/container is removed.
    const stagingCleaned = stageOwned && afc
      ? await boundedCleanup(async () => {
        // iOS 可在完成 Upgrade 时自行移走 IPA；已不存在即清理完毕，断线等错误仍报告失败。
        try { await afc.rmSingle(stagingPath); } catch (cause) { if (!missing(cause)) throw cause; }
      }, cleanupTimeoutMs)
      : !(opening && interruption);
    close(afc);
    if (error && typeof error === 'object') error.stagingCleaned = stagingCleaned;
    if (result) result.stagingCleaned = stagingCleaned;
  }
  if (error) throw error;
  return result;
}

export function parseIOSOverlayArguments(args) {
  const options = {}, names = { '--udid': 'udid', '--ipa': 'ipaPath', '--bundle-id': 'bundleId' };
  for (let index = 0; index < args.length; index++) {
    const key = names[args[index]], value = args[++index];
    if (!key || options[key] !== undefined || !value || value.startsWith('--')) {
      throw failure('iPhone 覆盖安装参数无效。', 'MIZAR_IOS_OVERLAY_ARGUMENT');
    }
    options[key] = value;
  }
  if (Object.keys(options).length !== 3) throw failure('iPhone 覆盖安装参数不完整。', 'MIZAR_IOS_OVERLAY_ARGUMENT');
  return options;
}

// Keep USBMUXD environment overrides out of this child, exactly as the go-ios runner does.
// The parent owns the child and passes a sanitized environment plus the explicit selected UDID.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('SIGINT', abort); process.once('SIGTERM', abort);
  try {
    process.env.APPIUM_IOS_REMOTEXPC_LOG_LEVEL = 'silent'; // 子进程只输出脱敏的安装回执。
    if (process.env.USBMUXD_SOCKET_ADDRESS) throw failure('覆盖安装仅使用本机 USB 服务，不能使用 USBMUXD_SOCKET_ADDRESS 重定向。', 'MIZAR_IOS_OVERLAY_ARGUMENT');
    const result = await installIOSOverlay({ ...parseIOSOverlayArguments(process.argv.slice(2)), signal: controller.signal, timeoutMs: 15 * 60 * 1000 });
    await new Promise(resolve => process.stdout.write(`${JSON.stringify(result)}\n`, resolve));
  } catch (error) {
    await new Promise(resolve => process.stderr.write(`${JSON.stringify({ error: sanitizeIOSDeviceDiagnostic(error.message).slice(0, 2000), code: error.code || 'MIZAR_IOS_OVERLAY_FAILED', stagingCleaned: error.stagingCleaned })}\n`, resolve));
    process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort);
    // This dedicated child has finished cleanup and flushed its receipt; do not leave
    // those library timers alive after cancellation. Never terminate the parent.
    process.exit(process.exitCode || 0);
  }
}
