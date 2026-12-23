import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { root } from './repository.mjs';

const GiB = 1024n ** 3n;
export const diskPolicy = Object.freeze({ externalReserveGiB: 150, internalReserveGiB: 80, guestReserveGiB: 30, vmCapacityGiB: 350, pollMs: 5000 });
export function inspectFreeSpace(directory, reserveGiB) {
  const stats = fs.statfsSync(directory, { bigint: true }), available = stats.bavail * stats.bsize;
  return { directory, availableBytes: available.toString(), availableGiB: Number(available * 100n / GiB) / 100, reserveGiB, sufficient: available >= BigInt(reserveGiB) * GiB };
}
export function assertDiskSpace(records) {
  if (!Array.isArray(records) || records.length === 0 || records.some(row => !row.sufficient)) throw new Error('Disk reserve reached; stop only this isolated build, preserve user data');
}
export function hostSpace() {
  const rows = [inspectFreeSpace(root, diskPolicy.externalReserveGiB), inspectFreeSpace(os.homedir(), diskPolicy.internalReserveGiB)];
  assertDiskSpace(rows); return rows;
}
export async function runSpaceGuard(command, args, { checkSpace = hostSpace, pollMs = diskPolicy.pollMs, graceMs = 10_000 } = {}) {
  checkSpace();
  const child = spawn(command, args, { stdio: 'inherit', detached: true });
  // detached:true creates this job's new session/process group. Never target a
  // caller-supplied PID, a parent group, another VM or a global process name.
  const pgid = child.pid;
  let failed = false, interrupted = 0, cleanup;
  const exit = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  const signalGroup = signal => {
    if (!Number.isInteger(pgid) || pgid <= 0) return false;
    try { process.kill(-pgid, signal); return true; }
    catch (error) { if (error.code === 'ESRCH') return false; throw error; }
  };
  const finishGroup = () => cleanup ??= (async () => {
    if (!signalGroup('SIGTERM')) return;
    const deadline = Date.now() + graceMs;
    // The session leader can exit before descendants. Its exit event is not
    // evidence that the owned process group has stopped writing to disk.
    while (signalGroup(0) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, Math.min(50, Math.max(1, deadline - Date.now()))));
    }
    if (signalGroup(0)) signalGroup('SIGKILL');
  })();
  const requestStop = number => {
    interrupted ||= 128 + number;
    void finishGroup();
  };
  const handlers = { SIGHUP: () => requestStop(1), SIGINT: () => requestStop(2), SIGTERM: () => requestStop(15) };
  for (const [signal, handler] of Object.entries(handlers)) process.on(signal, handler);
  const timer = setInterval(() => {
    try { checkSpace(); }
    catch (error) {
      if (!failed) { failed = true; console.error(error.message); void finishGroup(); }
    }
  }, pollMs);
  try {
    const result = await exit;
    await finishGroup();
    return failed ? 75 : interrupted || (result.code ?? (result.signal ? 1 : 0));
  } finally {
    clearInterval(timer);
    try { await finishGroup(); }
    finally { for (const [signal, handler] of Object.entries(handlers)) process.removeListener(signal, handler); }
  }
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  if (!args.length) console.log(JSON.stringify({ policy: diskPolicy, filesystems: hostSpace() }, null, 2));
  else if (args[0] === '--' && args[1]) process.exitCode = await runSpaceGuard(args[1], args.slice(2));
  else throw new Error('Usage: linux-space.mjs [-- <command> <args...>]');
}
