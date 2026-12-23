import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { AndroidDeviceError } from './android-devices.mjs';

const cancelled = () => new AndroidDeviceError('MIZAR_PROCESS_CANCELLED', 'Android 运行已停止。');
const changed = () => new AndroidDeviceError('MIZAR_ANDROID_DEVICE_CONNECTION_CHANGED',
  '所选设备连接身份改变。请重新运行并选择设备；不会切换到其他设备、USB 端口或无线连接。');
const unavailable = (message = '所选设备暂不可用。请检查原 USB 连接后重新运行；不会选择其他设备。') =>
  new AndroidDeviceError('MIZAR_ANDROID_DEVICE_UNAVAILABLE', message);
const timedOut = () => new AndroidDeviceError('MIZAR_ANDROID_DEVICE_WAIT_TIMEOUT',
  '等待原 USB 设备重新连接超时，尚未执行安装或创建通道。请检查连接后重新运行；不会重启 ADB 或选择其他设备。');

function currentDevice(selected, devices) {
  if (!Array.isArray(devices)) throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', 'ADB 设备清单格式无效。');
  const matches = devices.filter(item => item?.id === selected.id);
  if (matches.length > 1) throw new AndroidDeviceError('MIZAR_INVALID_DEVICE_OUTPUT', 'ADB 返回了重复的所选设备标识。');
  const current = matches[0];
  if (current?.state === 'unauthorized') {
    throw new AndroidDeviceError('MIZAR_ANDROID_DEVICE_UNAUTHORIZED', '所选设备未授权。请解锁手机并确认 USB 调试授权，再重新运行；不会切换到其他设备。');
  }
  return current;
}

const samePhysicalIdentity = (selected, current) => current.id === selected.id
  && current.connection === selected.connection && current.model === selected.model
  && (current.usbPath ?? null) === (selected.usbPath ?? null);
const sameTransport = (selected, current) => (current.transport ?? null) === (selected.transport ?? null);
const hasUsbAnchors = selected => selected.connection === 'usb'
  && typeof selected.model === 'string' && selected.model.length > 0
  && typeof selected.usbPath === 'string' && selected.usbPath.length > 0;

/** Once any selected-device operation starts, transport identity stays pinned.
 * This helper never reconnects, changes the selection or accepts another route.
 */
export function requirePinnedAndroidDevice(selected, devices) {
  const current = currentDevice(selected, devices);
  if (!current) throw unavailable('所选设备已断开。请重新连接并重新运行；不会切换到其他设备。');
  if (current.state !== 'device') throw unavailable(`所选设备不可运行（${current.state}）。请检查连接或授权后重新运行。`);
  if (!samePhysicalIdentity(selected, current) || !sameTransport(selected, current)) throw changed();
  return current;
}

/** Watch sessions may survive a removed USB cable. Accept only the originally
 * chosen serial/model/connection, after two stable reads when transport changes.
 * Never substitute a different device or silently switch USB to wireless. */
export function createAndroidWatchConnection(selected) {
  let candidate;
  return devices => {
    let current;
    try { current = currentDevice(selected, devices); }
    catch (error) { if (error.code === 'MIZAR_ANDROID_DEVICE_UNAUTHORIZED') { candidate = undefined; return undefined; } throw error; }
    if (!current || current.state !== 'device') { candidate = undefined; return undefined; }
    if (current.connection !== selected.connection || current.model !== selected.model) { candidate = undefined; return undefined; }
    if (samePhysicalIdentity(selected, current) && sameTransport(selected, current)) return current;
    const identity = JSON.stringify([current.id, current.model, current.connection, current.usbPath, current.transport]);
    if (candidate !== identity) { candidate = identity; return undefined; }
    selected = current; candidate = undefined; return current;
  };
}

/** The only transport-refresh window is after the host build, before all target
 * commands. A changed ADB transport is accepted only for the original USB serial,
 * model and physical USB path, after two consecutive identical online readings.
 * All injected reads are inventories; this module never runs any device command.
 */
export async function refreshAndroidDeviceAfterBuild(selected, {
  readDevices, signal, log = () => {}, pause = delay, now = Date.now,
  maxWaitMs = 15000, pollMs = 250,
} = {}) {
  if (typeof readDevices !== 'function' || typeof pause !== 'function' || typeof now !== 'function'
      || !Number.isInteger(maxWaitMs) || maxWaitMs < 0 || maxWaitMs > 15000
      || !Number.isInteger(pollMs) || pollMs < 1 || pollMs > 1000) {
    throw new TypeError('Invalid Android device refresh options.');
  }
  if (signal?.aborted) throw cancelled();
  const started = now();
  if (!Number.isFinite(started)) throw new TypeError('Invalid Android device refresh clock.');
  const wallStarted = performance.now();
  const maxReads = Math.min(64, Math.max(1, Math.ceil(maxWaitMs / pollMs) + 1));
  let elapsed = 0, candidateTransport, waiting = false;
  const remaining = () => {
    const time = now();
    if (!Number.isFinite(time)) throw new TypeError('Invalid Android device refresh clock.');
    elapsed = Math.max(elapsed, time - started);
    return maxWaitMs - Math.max(elapsed, performance.now() - wallStarted);
  };
  const bounded = work => new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(cancelled()); return; }
    let timer;
    const complete = (error, devices) => {
      clearTimeout(timer); signal?.removeEventListener('abort', onAbort);
      error ? reject(error) : resolve(devices);
    };
    const onAbort = () => complete(cancelled());
    const left = remaining();
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => complete(timedOut()), Math.max(1, left));
    Promise.resolve().then(() => { if (signal?.aborted) throw cancelled(); return work(); })
      .then(devices => complete(null, devices), error => complete(error));
  });
  for (let attempt = 0; attempt < maxReads; attempt++) {
    if (signal?.aborted) throw cancelled();
    if (attempt && remaining() <= 0) throw timedOut();
    const devices = await bounded(readDevices);
    if (signal?.aborted) throw cancelled();
    if (remaining() < 0) throw timedOut();
    const current = currentDevice(selected, devices);
    if (current?.state === 'device') {
      if (!samePhysicalIdentity(selected, current)) throw changed();
      if (sameTransport(selected, current) && !waiting) return current;
      if (!hasUsbAnchors(selected) || typeof current.transport !== 'string' || !/^\d{1,12}$/.test(current.transport)) throw changed();
      if (candidateTransport === current.transport) {
        log('已确认原 USB 设备连接稳定，继续本次运行；未切换设备或无线连接。');
        return current;
      }
      candidateTransport = current.transport;
    } else {
      candidateTransport = undefined;
      if (current) {
        // Offline inventories may omit model/path. Explicit conflicting values
        // still disqualify the connection immediately, even while it is offline.
        if (current.connection !== selected.connection && current.connection !== 'unknown'
            || current.model && current.model !== selected.model
            || current.usbPath && current.usbPath !== selected.usbPath
            || !sameTransport(selected, current) && !hasUsbAnchors(selected)) throw changed();
        if (!['offline', 'connecting'].includes(current.state)) {
          throw unavailable(`所选设备不可运行（${current.state}）。请完成调试授权或检查连接后重新运行。`);
        }
      }
      if (selected.connection !== 'usb') throw unavailable();
    }
    if (!waiting) {
      log('构建期间原 USB 连接发生变化，正在等待并核对同一台设备（最多 15 秒，不重启 ADB）…');
      waiting = true;
    }
    const left = remaining();
    if (attempt + 1 >= maxReads || left <= 0) throw timedOut();
    try { await bounded(() => pause(Math.min(pollMs, left), undefined, { signal })); }
    catch (error) { if (signal?.aborted) throw cancelled(); throw error; }
  }
  throw timedOut();
}
