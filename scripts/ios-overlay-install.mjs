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
const close = service => { try { service?.close(); } catch { /* Never mask the install error. */ } };
const missing = error => /\bOBJECT_NOT_FOUND\b/.test(String(error?.message || ''));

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
  services, createReadStream = fsCreateReadStream, pipeline = streamPipeline,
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
  let proxy, afc, input, destination, stageOwned = false, interruption, rejectInterrupted, result, error;
  const interrupted = new Promise((_, reject) => { rejectInterrupted = reject; });
  // Every library operation is raced against this promise; this handler also covers early aborts.
  interrupted.catch(() => {});
  const stop = cause => {
    if (interruption) return;
    interruption = cause;
    input?.destroy(); destination?.destroy();
    close(proxy);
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
    const api = services || (await wait(import('appium-ios-device'))).services;
    if (interruption) throw interruption;
    proxy = await open(() => api.startInstallationProxyService(udid));
    const found = await wait(proxy.lookupApplications({ bundleIds: [bundleId], returnAttributes: ['CFBundleIdentifier'] }));
    if (found?.[bundleId]?.CFBundleIdentifier !== bundleId) {
      throw failure('所选手机没有同包名应用，未执行覆盖升级。', 'MIZAR_IOS_OVERLAY_NOT_INSTALLED');
    }
    afc = await open(() => api.startAfcService(udid));
    try {
      const directory = await wait(afc.getFileInfo('/PublicStaging'));
      if (!directory.isDirectory()) throw failure('安装暂存目录不可用。', 'MIZAR_IOS_OVERLAY_STAGING');
    } catch (cause) {
      if (interruption || !missing(cause)) throw cause;
      await wait(afc.createDirectory('/PublicStaging'));
    }
    // Never truncate a pre-existing remote file, even in the unlikely event of a UUID collision.
    let existing;
    try { existing = await wait(afc.getFileInfo(stagingPath)); } catch (cause) { if (interruption || !missing(cause)) throw cause; }
    if (existing) throw failure('独立安装暂存文件已存在，未覆盖。', 'MIZAR_IOS_OVERLAY_STAGING');
    if (interruption) throw interruption;
    stageOwned = true;
    destination = await wait(Promise.resolve(afc.createWriteStream(stagingPath, { autoDestroy: true })).then(stream => {
      if (interruption) { stream.destroy(); throw interruption; }
      return stream;
    }));
    if (interruption) throw interruption;
    input = createReadStream(ipaPath, { flags: constants.O_RDONLY | (constants.O_NOFOLLOW || 0) });
    await wait(pipeline(input, destination));
    if (interruption) throw interruption;
    const updates = await wait(proxy.upgradeApplication(stagingPath, {}, timeoutMs));
    const rejected = Array.isArray(updates) && updates.find(update => update?.Error);
    if (rejected) throw failure(JSON.stringify(rejected), 'MIZAR_IOS_OVERLAY_REJECTED');
    if (!Array.isArray(updates) || updates.at(-1)?.Status !== 'Complete') {
      throw failure('iPhone 未返回覆盖升级完成状态。', 'MIZAR_IOS_OVERLAY_INCOMPLETE');
    }
    result = { status: 'Complete', strategy: 'installation-proxy-upgrade', bundleId };
  } catch (cause) {
    error = interruption || cause;
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', abort);
    input?.destroy(); destination?.destroy();
    close(proxy);
    // Only this invocation's unique staging file is removed. No application/container is removed.
    const stagingCleaned = stageOwned && afc
      ? await boundedCleanup(() => afc.deleteDirectory(stagingPath), cleanupTimeoutMs)
      : true;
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
    if (process.env.USBMUXD_SOCKET_ADDRESS) throw failure('覆盖安装仅使用本机 USB 服务，不能使用 USBMUXD_SOCKET_ADDRESS 重定向。', 'MIZAR_IOS_OVERLAY_ARGUMENT');
    const result = await installIOSOverlay({ ...parseIOSOverlayArguments(process.argv.slice(2)), signal: controller.signal, timeoutMs: 15 * 60 * 1000 });
    await new Promise(resolve => process.stdout.write(`${JSON.stringify(result)}\n`, resolve));
  } catch (error) {
    await new Promise(resolve => process.stderr.write(`${JSON.stringify({ error: sanitizeIOSDeviceDiagnostic(error.message).slice(0, 2000), code: error.code || 'MIZAR_IOS_OVERLAY_FAILED', stagingCleaned: error.stagingCleaned })}\n`, resolve));
    process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort);
    // Appium 3.1.24 receivePlist polls a queue until its own timeout even after close().
    // This dedicated child has finished cleanup and flushed its receipt; do not leave
    // those library timers alive after cancellation. Never terminate the parent.
    process.exit(process.exitCode || 0);
  }
}
