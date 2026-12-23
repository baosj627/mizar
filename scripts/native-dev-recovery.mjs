import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { open, readFile, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve, basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireBuildOutputLock } from './build-output-lock.mjs';

const exec = promisify(execFile);
const psCommand = process.platform === 'darwin' ? '/bin/ps' : 'ps';
const invocationStartedAt = Date.now() - process.uptime() * 1000;
const date = value => typeof value === 'number' ? value : Date.parse(value);
const validPID = value => Number.isSafeInteger(value) && value > 1;
const runners = {
  'android-run': ['run-android.mjs'],
  'ios-run': ['dev-ios.mjs', 'run-ios.mjs', 'run-ios-prebuilt.mjs', 'dev-ios-lan.mjs'],
  'harmony-run': ['run-harmony.mjs'],
};

/** Read identity, not just PID existence: a stale lock can refer to a reused PID. */
export async function inspectDevelopmentProcess(pid) {
  if (!validPID(pid) || pid === process.pid) return undefined;
  try {
    if (process.platform === 'win32') {
      const script = `$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if($p){$p|Select-Object ProcessId,ParentProcessId,@{n='StartedAt';e={$_.CreationDate.ToUniversalTime().ToString('o')}},CommandLine,ExecutablePath|ConvertTo-Json -Compress}`;
      const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 3000 });
      if (!stdout.trim()) return undefined;
      const value = JSON.parse(stdout);
      return { pid, parent: value.ParentProcessId, command: value.CommandLine || '', executable: basename(value.ExecutablePath || ''), stamp: String(value.StartedAt), startedAt: date(value.StartedAt) };
    }
    const { stdout } = await exec(psCommand, ['-ww', '-p', String(pid), '-o', 'pid=,ppid=,pgid=,lstart=,comm='], { timeout: 3000, env: { ...process.env, LC_ALL: 'C' } });
    const match = stdout.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(.+)$/);
    if (!match) return undefined;
    const { stdout: command } = await exec(psCommand, ['-ww', '-p', String(pid), '-o', 'command='], { timeout: 3000 });
    let cwd, argv;
    if (process.platform === 'linux') {
      cwd = await realpath(`/proc/${pid}/cwd`);
      argv = (await readFile(`/proc/${pid}/cmdline`, 'utf8')).split('\0').filter(Boolean);
    }
    else {
      const result = await exec(process.platform === 'darwin' ? '/usr/sbin/lsof' : 'lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { timeout: 3000 });
      const path = result.stdout.split('\n').find(line => line.startsWith('n'))?.slice(1);
      if (path) cwd = await realpath(path);
    }
    return { pid, parent: Number(match[2]), pgid: Number(match[3]), stamp: match[4], startedAt: date(match[4]), executable: basename(match[5]), command: command.trim(), cwd, ...(argv ? { argv } : {}) };
  } catch { return undefined; }
}

export async function inspectDevelopmentGroup(pgid) {
  if (!validPID(pgid) || process.platform === 'win32') return [];
  try {
    const { stdout } = await exec(psCommand, ['-axo', 'pid=,pgid='], { timeout: 3000 });
    const pids = stdout.split('\n').map(line => line.trim().split(/\s+/).map(Number))
      .filter(([pid, group]) => validPID(pid) && group === pgid).map(([pid]) => pid);
    return (await Promise.all(pids.map(inspectDevelopmentProcess))).filter(entry => entry?.pgid === pgid);
  } catch { return []; }
}

const same = (left, right) => left && right && left.pid === right.pid && left.stamp === right.stamp
  && left.command === right.command && left.cwd === right.cwd && left.pgid === right.pgid;
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function hasScript(entry, roots, script, action) {
  const paths = [...new Set(roots.map(root => resolve(root, script)))];
  if (roots.includes(entry.cwd)) paths.push(script, './' + script);
  const arguments_ = action ? action.split(/\s+/) : [];
  if (Array.isArray(entry.argv)) return paths.includes(entry.argv[1]) && arguments_.every((value, index) => entry.argv[index + 2] === value);
  // Match only the first script argument, not an eval string, .mjs.bak suffix,
  // or another argument mentioning the path. macOS ps can omit path quotes.
  const alternatives = paths.flatMap(path => [escape(path), '"' + escape(path) + '"', "'" + escape(path) + "'"]).join('|');
  return new RegExp(`^(?:"[^"\\r\\n]+"|'[^'\\r\\n]+'|\\S+)\\s+(?:${alternatives})(?:${action ? `\\s+${arguments_.map(escape).join('\\s+')}(?=\\s|$)` : '(?=\\s|$)'})`).test(entry.command);
}

async function readReceipt(path) {
  let handle;
  try {
    handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 2 || stat.size > 8192) return undefined;
    const value = JSON.parse(await handle.readFile('utf8')), after = await handle.stat();
    if (stat.ino !== after.ino || stat.dev !== after.dev || stat.mtimeMs !== after.mtimeMs || stat.size !== after.size) return undefined;
    return { path, value, ino: stat.ino, dev: stat.dev, mtimeMs: stat.mtimeMs };
  } catch { return undefined; }
  finally { await handle?.close(); }
}
// setChildPid legitimately updates a live receipt. Only a new ownership generation
// cancels takeover; a compiler restart must not make its old runner unreclaimable.
const receiptIdentityFields = ['pid', 'target', 'mode', 'token', 'createdAt', 'ownerStartedAt', 'ownerStartedAtSource', 'nativeTarget', 'rawAppDevelopment'];
const sameReceipt = (left, right) => left && right && left.ino === right.ino && left.dev === right.dev
  && receiptIdentityFields.every(field => left.value[field] === right.value[field]);
function recordedProcess(entry, receipt, child, startedAt) {
  if (!entry || !Number.isFinite(entry.startedAt) || entry.startedAt >= startedAt) return false;
  const value = receipt.value;
  const recordedAt = date(child ? value.childRecordedAt ?? receipt.mtimeMs : value.createdAt);
  if (!Number.isFinite(recordedAt) || entry.startedAt > recordedAt) return false;
  // lstart has one-second precision. Compare a stored owner identity when
  // available; older receipts are bounded by their last publication time.
  const expected = date(child ? value.childStartedAt : value.ownerStartedAt);
  return !Number.isFinite(expected) || (child || value.ownerStartedAtSource === 'os'
    ? entry.startedAt === expected : Math.abs(entry.startedAt - expected) < 1000);
}

async function signalProcess(pid, signal) {
  if (process.platform !== 'win32' || pid < 0) { process.kill(pid, signal); return; }
  await exec('taskkill.exe', ['/PID', String(pid), '/T', ...(signal === 'SIGKILL' ? ['/F'] : [])], { timeout: 3000 });
}

/** Reclaim only receipts predating this CLI invocation. Concurrent starters
 * cannot kill a fresh winner; recheck the receipt and OS identity before signals. */
export async function reclaimNativeDevelopment(projectRoot, target, {
  signal, log = () => {}, inspect = inspectDevelopmentProcess, inspectGroup = inspectDevelopmentGroup,
  kill = signalProcess, pause = delay, graceMs = 3000, startedAt = invocationStartedAt,
} = {}) {
  const rawApp = target === 'app';
  if (!rawApp && !runners[target]) throw new Error('Invalid native development recovery target');
  if (!Number.isFinite(startedAt)) throw new Error('Invalid development invocation time');
  const originalRoot = resolve(projectRoot), root = await realpath(projectRoot), roots = [...new Set([root, originalRoot])];
  const receipts = await Promise.all((rawApp ? ['app'] : [target, 'app']).map(name => readReceipt(resolve(root, '.mizar/build-locks', `${name}.lock`))));
  const owners = [];
  for (const receipt of receipts.filter(Boolean)) {
    const owner = receipt.value;
    if (owner?.mode !== 'dev' || ![target, 'app'].includes(owner.target) || owner.target !== basename(receipt.path, '.lock') || owner.pid === process.pid
        || !Number.isFinite(date(owner.createdAt)) || date(owner.createdAt) >= startedAt
        || owner.nativeTarget && (rawApp || owner.nativeTarget !== target)) continue;
    const parent = await inspect(owner.pid), child = await inspect(owner.childPid);
    const nativeOwner = parent && /^(?:node|bun)(?:\.exe)?$/.test(parent.executable)
      && (!parent.cwd || roots.includes(parent.cwd)) && recordedProcess(parent, receipt, false, startedAt)
      && ((!rawApp && runners[target].some(script => hasScript(parent, roots, `scripts/${script}`)))
        || owner.target === 'app' && hasScript(parent, roots, 'scripts/mizar.mjs', 'dev app'));
    const ownerBirth = date(owner.ownerStartedAt);
    const reusedParent = parent && owner.ownerStartedAtSource === 'os' && Number.isFinite(ownerBirth)
      && Number.isFinite(parent.startedAt) && parent.startedAt !== ownerBirth;
    // A reused parent PID is unrelated, but its old, independently verified
    // compiler may still need cleanup. Never signal the reused parent itself.
    if (parent && !nativeOwner && !reusedParent) continue;
    // Without a live parent, an unlabelled legacy app lock cannot distinguish
    // raw dev:app from a native runner. Only recover an explicitly owned raw
    // session here; native commands may still recover their own legacy child.
    if (rawApp && !parent && owner.rawAppDevelopment !== true) continue;
    if (nativeOwner) owners.push({ entry: parent, receipt, witnesses: [] });
    if (child && /^(?:node|bun)(?:\.exe)?(?: \(Rspeedy\))?$/.test(child.executable) && (!child.cwd || roots.includes(child.cwd))
        && recordedProcess(child, receipt, true, startedAt)
        && (hasScript(child, roots, 'node_modules/@lynx-js/rspeedy/bin/rspeedy.js', 'dev')
          // Rspeedy overwrites argv/process.title after launch. An exact title
          // is accepted only for the receipt's child with matching cwd/birth.
          || roots.includes(child.cwd) && /^(?:node|bun)(?:\.exe)? \(Rspeedy\)$/.test(child.command))) {
      // pgid === pid proves that this compiler created its own isolated group.
      const witnesses = child.pgid === child.pid
        ? (await inspectGroup(child.pgid)).filter(entry => entry.pgid === child.pid) : [];
      owners.push({ entry: child, receipt, witnesses, grouped: child.pgid === child.pid });
    }
  }
  const unique = [...new Map(owners.map(item => [item.entry.pid, item])).values()];
  if (!unique.length) return;
  log(`正在自动结束本项目旧开发任务（PID ${unique.map(owner => owner.entry.pid).join('、')}），释放占用后继续启动…`);
  const currentTarget = async owner => {
    const currentReceipt = await readReceipt(owner.receipt.path);
    // Shutdown may remove its own receipt, but any replacement is a new owner.
    if (currentReceipt && !sameReceipt(owner.receipt, currentReceipt)) return undefined;
    const current = await inspect(owner.entry.pid);
    if (same(owner.entry, current)) return owner.grouped ? -owner.entry.pid : owner.entry.pid;
    if (current) return undefined; // Reused leader PID: never signal the group.
    for (const witness of owner.witnesses) {
      if (same(witness, await inspect(witness.pid))) return -owner.entry.pid;
    }
    return undefined;
  };
  const send = async (owner, value) => {
    signal?.throwIfAborted();
    const pid = await currentTarget(owner); if (!pid) return;
    try { await kill(pid, value); }
    catch (error) {
      if (error.code === 'ESRCH' || process.platform === 'win32' && value === 'SIGTERM') return;
      throw error;
    }
  };
  for (const owner of unique) await send(owner, 'SIGTERM');
  const started = Date.now();
  const living = async items => (await Promise.all(items.map(async owner => await currentTarget(owner) ? owner : null))).filter(Boolean);
  let remaining = unique;
  while (remaining.length && Date.now() - started < graceMs) {
    signal?.throwIfAborted(); remaining = await living(remaining);
    if (remaining.length) await pause(100, undefined, { signal });
  }
  if (remaining.length) log('旧开发任务未及时退出，正在强制结束其已确认的进程及编译服务…');
  for (const owner of remaining) await send(owner, 'SIGKILL');
  for (let attempt = 0; remaining.length && attempt < 20; attempt++) {
    remaining = await living(remaining);
    if (remaining.length) await pause(100, undefined, { signal });
  }
  if (remaining.length) throw new Error('上一次开发服务仍在退出，尚未释放本项目构建输出；未启动重叠编译。');
}

/** Both runner and frontend leases use the same bounded, identity-checked takeover. */
export async function acquireNativeDevelopmentLock(projectRoot, target, {
  lockTarget = target, signal, log = () => {}, pause = delay, startedAt = invocationStartedAt,
} = {}) {
  if (!runners[target] || ![target, 'app'].includes(lockTarget)) throw new Error('Invalid native development lock target');
  for (let attempt = 0; attempt < 4; attempt++) {
    signal?.throwIfAborted();
    await reclaimNativeDevelopment(projectRoot, target, { signal, log, pause, startedAt });
    signal?.throwIfAborted();
    try { return acquireBuildOutputLock(projectRoot, lockTarget, 'dev'); }
    catch (error) {
      if (error.code !== 'MIZAR_BUILD_LOCKED' || attempt === 3) throw error;
      if (attempt === 0) log('正在等待构建锁释放，随后自动重试…');
      // Keep the original takeover boundary so two concurrent starters never
      // terminate a fresh winner while retrying an older session's cleanup.
      await pause(150, undefined, { signal });
    }
  }
}
