import { setTimeout as delay } from 'node:timers/promises';

const componentFor = bundleId => {
  if (!/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(bundleId)) throw new Error('Invalid Android launch identity');
  return `${bundleId}/org.mizar.playground.MainActivity`;
};
export function parseAndroidPids(text) {
  if (typeof text !== 'string' || text.length > 1024 || !/^\s*(?:[1-9]\d*(?:\s+[1-9]\d*)*)?\s*$/.test(text)) throw new Error('ADB returned an invalid application PID');
  const values = text.trim() ? text.trim().split(/\s+/).map(Number) : [];
  if (values.some(value => !Number.isSafeInteger(value) || value > 2147483647)) throw new Error('ADB returned an invalid application PID');
  return values;
}
export function isAndroidActivityResumed(text, bundleId) {
  const component = componentFor(bundleId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (typeof text !== 'string' || text.length > 256 * 1024) return false;
  return new RegExp(`(?:^|\\n)\\s*(?:topResumedActivity|mResumedActivity|ResumedActivity)\\s*[:=]\\s*ActivityRecord\\{[^\\r\\n{}]*\\s${component}(?=\\s|\\})`).test(text);
}
export function parseAndroidLaunchReceipt(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 4096) throw new Error('Android development launch receipt is invalid');
  let value; try { value = JSON.parse(text); } catch { throw new Error('Android development launch receipt is invalid'); }
  const fields = ['version', 'session', 'revision', 'pid', 'bundleURL', 'state'];
  if (!value || Array.isArray(value) || Object.keys(value).length !== fields.length || fields.some(key => !(key in value))
      || value.version !== 1 || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value.session)
      || !Number.isSafeInteger(value.revision) || value.revision < 1
      || !Number.isSafeInteger(value.pid) || value.pid < 1 || value.pid > 2147483647
      || typeof value.bundleURL !== 'string' || !['ready', 'failed'].includes(value.state)) throw new Error('Android development launch receipt is invalid');
  const match = value.bundleURL.match(/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/main\.lynx\.bundle\?mizar_reload=([a-f0-9-]{36})-([1-9]\d*)$/);
  if (!match || Number(match[1]) > 65535 || match[2] !== value.session || Number(match[3]) !== value.revision) throw new Error('Android development launch receipt is invalid');
  return value;
}
export function androidStartReportsFailure(text) {
  return /\bError(?:\s+type\b|:)|\b[A-Za-z_$][\w$]*Exception\b|\bPermission\s+(?:Denial|denied)\b|\bfailed\b|\bStatus:\s*(?!ok\b)\S+/i.test(text);
}
export function isAmbiguousAndroidStart(error, bundleId) {
  const original = error?.cause || error;
  const text = `${original?.stdout || ''}\n${original?.stderr || ''}`;
  const component = componentFor(bundleId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const packageName = bundleId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return error?.exitCode === 255 && !error?.exitSignal && !androidStartReportsFailure(text)
    && new RegExp(`(?:^|\\n)Stopping: ${packageName}(?=\\r?\\n|$)`).test(text)
    && new RegExp(`cmp=${component}(?=\\s|\\})`).test(text) && /Starting:\s*Intent\s*\{/.test(text);
}
export async function readAndroidApplicationPids(adbRun, bundleId) {
  componentFor(bundleId);
  try { return parseAndroidPids((await adbRun(['shell', 'pidof', bundleId], { phase: '读取所选应用进程' })).stdout); }
  catch (error) {
    const original = error.cause || error;
    if (error.exitCode === 1 && !original.stdout?.trim() && !original.stderr?.trim()) return [];
    throw error;
  }
}

/** A shell reply is not readiness: require a fresh process and the exact owned
 * Activity. Development also requires native load+first-screen acknowledgement
 * for this nonce, revision and process. Never blindly accept an exit code 255.
 */
export async function waitForAndroidLaunch({ adbRun, bundleId, previousPids, bundleURL, session, revision, signal,
  timeoutMs = 20000, pollMs = 200 }) {
  componentFor(bundleId);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw Object.assign(new Error('Android 运行已停止。'), { code: 'MIZAR_PROCESS_CANCELLED' });
    const pids = await readAndroidApplicationPids(adbRun, bundleId);
    const fresh = pids.filter(pid => !previousPids.includes(pid));
    if (fresh.length) {
      const state = await adbRun(['shell', 'dumpsys', 'activity', '-p', bundleId, 'activities'], { phase: '确认所选应用前台页面', timeoutMs: 5000 });
      if (isAndroidActivityResumed(state.stdout, bundleId)) {
        if (!bundleURL) return fresh[0];
        let receipt;
        try {
          const result = await adbRun(['shell', 'run-as', bundleId, 'cat', 'cache/mizar-cli-launch.json'], { phase: '读取当前开发包加载确认', timeoutMs: 5000 });
          receipt = parseAndroidLaunchReceipt(result.stdout);
        } catch (error) {
          const original = error.cause || error;
          const missing = /(?:No such file|does not exist)/i.test(`${original.stderr || ''}\n${original.stdout || ''}`);
          if (!missing || ![1, 255].includes(error.exitCode)) throw error;
        }
        if (receipt && receipt.session === session && receipt.revision === revision && receipt.bundleURL === bundleURL && fresh.includes(receipt.pid)) {
          if (receipt.state === 'failed') throw new Error('Android 当前开发包加载失败；未将仅有进程启动判定为成功。请检查手机端 Lynx 错误。');
          return receipt.pid;
        }
      }
    }
    await delay(pollMs, undefined, { signal });
  }
  throw new Error(bundleURL ? 'Android 未确认当前开发包已完成加载和首屏显示，请检查设备是否锁屏或停在首次协议弹窗' : 'Android 未确认新的应用进程和所选前台页面。');
}
