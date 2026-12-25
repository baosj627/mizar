import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeSync, ftruncateSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const processStartedAt = pid => {
  try {
    const output = process.platform === 'win32'
      ? execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CreationDate.ToUniversalTime().ToString('o')`], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] })
      : execFileSync(process.platform === 'darwin' ? '/bin/ps' : 'ps', ['-p', String(pid), '-o', 'lstart='], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C' } });
    const started = Date.parse(output.trim());
    return Number.isFinite(started) ? new Date(started).toISOString() : undefined;
  } catch { return undefined; }
};

/** Signal 0 only checks process existence; it never terminates a process. */
export function isProcessAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code !== 'ESRCH'; } // EPERM/unknown is not proof of death.
}

/** A reused PID is not the recorded writer. Unknown/legacy identities stay protected. */
function recordedWriterAlive(owner, child = false) {
  const pid = child ? owner?.childPid : owner?.pid;
  if (!isProcessAlive(pid)) return false;
  const expected = Date.parse(child ? owner?.childStartedAt : owner?.ownerStartedAt);
  if (!Number.isFinite(expected) || !child && owner?.ownerStartedAtSource !== 'os') return true;
  const actual = Date.parse(processStartedAt(pid));
  return !Number.isFinite(actual) || actual === expected;
}
const activeChild = owner => recordedWriterAlive(owner, true) ? owner.childPid
  : Array.isArray(owner?.workers) && owner.workers.find(worker => recordedWriterAlive(worker, true))?.childPid;
const hasLiveWriter = owner => recordedWriterAlive(owner) || Boolean(activeChild(owner));

const sameFile = (left, right) => left.dev === right.dev && left.ino === right.ino;
const readOwner = path => {
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return undefined; return null; }
};
const busy = (target, owner, path) => {
  const pid = recordedWriterAlive(owner) ? owner.pid : activeChild(owner);
  const label = target === 'native-build' ? '原生共享构建输出' : `目标 ${target} 的构建输出`;
  const error = new Error(`${label}已被 PID ${pid || '未知'} 占用${owner?.mode ? `（${owner.mode}）` : ''}。请先在原终端停止该任务，再重试；不会自动结束任何进程。锁：${path}`);
  error.code = 'MIZAR_BUILD_LOCKED';
  error.lockPath = path;
  error.lockTarget = target;
  error.lockOwner = owner;
  return error;
};

/** Exclusive per-target writer lock, acquired before prepare/build touches output. */
export function acquireBuildOutputLock(root, target, mode) {
  if (!['h5', 'app', 'mp-weixin', 'mp-alipay', 'android-run', 'ios-run', 'harmony-run', 'native-build', 'release-all', 'rust-build'].includes(target) || !['dev', 'build'].includes(mode) || ['native-build', 'release-all', 'rust-build'].includes(target) && mode !== 'build') throw new Error('Invalid build lock target/mode');
  // 原生端共用旧锁路径，确保新旧脚本之间仍互斥，不让残留锁永久阻断启动。
  const directory = target === 'native-build' ? resolve(root, '.cache') : resolve(root, '.mizar', 'build-locks');
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, `${target}.lock`);
  const recoveryBase = resolve(directory, `${target}.recovery`);
  const entry = basename(process.argv[1] || '');
  const nativeTarget = entry === 'run-android.mjs' ? 'android-run' : entry === 'run-harmony.mjs' ? 'harmony-run'
    : ['dev-ios.mjs', 'run-ios.mjs', 'run-ios-prebuilt.mjs', 'dev-ios-lan.mjs'].includes(entry) ? 'ios-run' : undefined;
  const osStartedAt = processStartedAt(process.pid);
  const owner = { pid: process.pid, target, mode, token: randomUUID(), createdAt: new Date().toISOString(),
    ownerStartedAt: osStartedAt || new Date(Date.now() - process.uptime() * 1000).toISOString(), ownerStartedAtSource: osStartedAt ? 'os' : 'uptime', ...(nativeTarget ? { nativeTarget } : {}),
    ...(entry === 'mizar.mjs' && process.argv[2] === 'dev' && process.argv[3] === 'app' ? { rawAppDevelopment: true } : {}) };
  let fd;
  // Recovery is serialized separately: two starters must never both remove a
  // dead owner's lock and accidentally remove the other starter's fresh lock.
  for (let attempt = 0; attempt < 4; attempt++) {
    try { fd = openSync(path, 'wx', 0o600); break; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const previous = readOwner(path);
    if (previous === undefined) continue;
    if (hasLiveWriter(previous)) throw busy(target, previous, path);
    let recoveryFd;
    let recoveryPath = recoveryBase;
    for (let generation = 0; generation < 32; generation++) {
      try { recoveryFd = openSync(recoveryPath, 'wx', 0o600); break; }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      const recovering = readOwner(recoveryPath);
      if (recovering === undefined) { generation--; continue; }
      if (hasLiveWriter(recovering) || (recovering === null && Date.now() - statSync(recoveryPath).mtimeMs < 30000)) throw busy(target, recovering, recoveryPath);
      // Leave a dead recovery claim immutable and agree on its successor.
      // Deleting it would let two reclaimers race and delete each other's
      // newly-created claim. Crashes alone add these tiny recovery records.
      recoveryPath += '.next';
    }
    if (recoveryFd === undefined) throw busy(target, readOwner(recoveryPath), recoveryPath);
    writeSync(recoveryFd, JSON.stringify({ pid: process.pid, ownerStartedAt: owner.ownerStartedAt, ownerStartedAtSource: owner.ownerStartedAtSource }));
    try {
      const current = readOwner(path);
      if (current === undefined) continue;
      if (hasLiveWriter(current)) throw busy(target, current, path);
      // Preserve fresh incomplete records: another process may be between
      // exclusive creation and its synchronous metadata write.
      if (current === null && Date.now() - statSync(path).mtimeMs < 30000) throw busy(target, current, path);
      unlinkSync(path);
      // Keep the recovery claim until the replacement is exclusively created.
      try { fd = openSync(path, 'wx', 0o600); break; }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    } finally {
      closeSync(recoveryFd);
      try { unlinkSync(recoveryPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
  if (fd === undefined) throw busy(target, readOwner(path), path);
  const identity = fstatSync(fd);
  let released = false;
  const writeOwner = () => { ftruncateSync(fd, 0); writeSync(fd, JSON.stringify(owner), 0, 'utf8'); };
  try { writeOwner(); }
  catch (error) { closeSync(fd); try { unlinkSync(path); } catch {} throw error; }
  return {
    path,
    // Wireless development shares one prepare step across platform watchers.
    addWorker(pid) {
      if (released || !Number.isSafeInteger(pid) || pid <= 0) return;
      owner.workers ??= [];
      owner.workers.push({ childPid: pid, childStartedAt: processStartedAt(pid) });
      writeOwner();
    },
    setChildPid(pid) {
      if (released || !Number.isSafeInteger(pid) || pid <= 0) return;
      owner.childPid = pid;
      owner.childStartedAt = processStartedAt(pid);
      owner.childRecordedAt = new Date().toISOString();
      writeOwner();
    },
    release() {
      if (released) return;
      // On an abrupt wrapper exit a watch child may still be writing. Keep its
      // PID recorded so the next invocation refuses, rather than mixing output.
      if (activeChild(owner)) return;
      released = true;
      closeSync(fd);
      if (!existsSync(path)) return;
      try {
        const current = readOwner(path);
        if (current?.token === owner.token && sameFile(identity, statSync(path))) unlinkSync(path);
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    },
  };
}
