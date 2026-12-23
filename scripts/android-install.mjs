import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const packagePattern = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
const cancelled = () => Object.assign(new Error('Android 运行已停止。'), { code: 'MIZAR_PROCESS_CANCELLED' });

/** Only a single, package-bound APK path with no remote-shell syntax is usable.
 * Split packages and unfamiliar paths require an ordinary replacement install.
 */
export function parseInstalledAndroidApk(text, bundleId) {
  if (!packagePattern.test(bundleId)) throw new Error('Invalid Android application identity');
  if (typeof text !== 'string' || Buffer.byteLength(text) > 4096) return null;
  const lines = text.trim().split(/\r?\n/);
  if (lines.length !== 1 || !lines[0].startsWith('package:')) return null;
  const path = lines[0].slice(8);
  if (!/^\/data\/app\/[A-Za-z0-9_./~+=-]+\/base\.apk$/.test(path)
      || path.includes('//') || path.split('/').some(segment => segment === '.' || segment === '..')
      || ![5, 6].includes(path.split('/').length)
      || !path.split('/').at(-2).startsWith(bundleId + '-') || path.split('/').at(-2).length <= bundleId.length + 1) return null;
  return path;
}

export function parseInstalledAndroidDigest(text, path) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 4096) return null;
  const match = /^([a-fA-F0-9]{64}) {1,2}(\S+)\s*$/.exec(text);
  return match && match[2] === path ? match[1].toLowerCase() : null;
}

/** Hash the actual APKs, not a version number, timestamp or cached success flag.
 * Unsupported pm/hash access falls back to installation after a fresh connection
 * check. Cancellation and a lost selected connection must never trigger a write.
 */
export async function inspectAndroidInstallation({ apk, bundleId, adbRun, verifyDevice, signal }) {
  if (!packagePattern.test(bundleId)) throw new Error('Invalid Android application identity');
  if (signal?.aborted) throw cancelled();
  const info = await stat(apk);
  if (!info.isFile() || info.size < 1) throw new Error('Android APK 文件为空或无效。');
  let path, digest;
  try {
    path = parseInstalledAndroidApk((await adbRun(['shell', 'pm', 'path', bundleId], { phase: '核对已安装调试包' })).stdout, bundleId);
    if (path) digest = parseInstalledAndroidDigest((await adbRun(['shell', 'sha256sum', path], { phase: '核对已安装包内容', timeoutMs: 20000 })).stdout, path);
  } catch (error) {
    if (signal?.aborted || error.code === 'MIZAR_PROCESS_CANCELLED' || error.code === 'MIZAR_ADB_CONNECTION_CHANGED') throw error;
    // Old devices may not expose sha256sum or permit reading /data/app.
    // A failed optimization is not evidence that the device is still connected.
    await verifyDevice();
  }
  if (signal?.aborted) throw cancelled();
  if (!digest) return { identical: false, bytes: info.size };
  const hash = createHash('sha256');
  try {
    for await (const chunk of createReadStream(apk, { signal })) hash.update(chunk);
  } catch (error) { if (signal?.aborted) throw cancelled(); throw error; }
  if (signal?.aborted) throw cancelled();
  // Recheck the package path as well as the transport before skipping a write:
  // a concurrent reinstall must not reuse the digest of the old installation.
  await verifyDevice();
  const currentPath = parseInstalledAndroidApk((await adbRun(['shell', 'pm', 'path', bundleId], { phase: '确认已安装包未改变' })).stdout, bundleId);
  return { identical: currentPath === path && hash.digest('hex') === digest, bytes: info.size };
}

/** Streamed adb install cannot separate bytes sent from package-manager work.
 * Show honest elapsed time, not an invented percentage or transfer speed.
 */
export async function installAndroidApk({ apk, bytes, connection, adbRun, log,
  intervalMs = 5000, now = () => performance.now(), setTicker = setInterval, clearTicker = clearInterval }) {
  const size = (bytes / (1024 * 1024)).toFixed(1);
  const wireless = connection === 'wireless';
  log(`正在传输并安装 ${size} MiB 调试包${wireless ? '（无线）' : ''}，保留数据，不自动卸载或授予权限…`);
  if (wireless) log('无线首次安装或安装包变化时需要传输完整 APK；保持手机解锁并留意安装确认。');
  const started = now();
  const elapsed = () => Math.max(0, Math.floor((now() - started) / 1000));
  const ticker = setTicker(() => {
    const seconds = elapsed();
    log(`传输 / 安装仍在进行，已用 ${seconds} 秒${seconds >= 30 ? '；请查看手机是否等待安装确认，Ctrl+C 可取消本次操作' : ''}。`);
  }, intervalMs);
  try {
    const result = await adbRun(['install', '-r', apk], { phase: '安装调试包', timeoutMs: 180000, stream: true });
    if (!/^Success\s*$/m.test(result.stdout)) throw new Error('ADB 未确认安装成功。不会自动卸载、降级或清除应用数据。');
    log(`安装完成，用时 ${elapsed()} 秒。`);
    return result;
  } catch (error) {
    if (error.code === 'MIZAR_PROCESS_TIMEOUT') {
      throw Object.assign(new Error('安装等待超过 180 秒，已停止本次安装命令。请检查无线连接、手机安装确认或改用 USB；不会自动重装、卸载或清除数据。', { cause: error }), { code: error.code });
    }
    throw error;
  } finally { clearTicker(ticker); }
}
