import { MizarError } from '../../core/src/errors.ts';
import type { TaroRuntime } from './taro.ts';
import { createTaroMediaRecovery } from './taro-media-recovery.ts';

interface Quota {
  active(): void;
  reserve(size: number): object;
  release(token: object): void;
  restore(token: object, size: number): void;
  isQuiescent?(): boolean;
  reservationSize?(token: object): number | undefined;
}
interface Entry { size: number; token?: object; writing?: Promise<void>; deleting?: Promise<void>; cleanup: boolean; committed: boolean }
function message(error: unknown) { return String((error as { errMsg?: string; message?: string })?.errMsg ?? (error as Error)?.message ?? error); }
function normalize(error: unknown) {
  if (error instanceof MizarError) return error;
  const detail = message(error);
  return new MizarError(/maximum size|storage.*limit|no space|quota|ENOSPC|disk.*full/i.test(detail) ? 'RESOURCE_EXHAUSTED' : /permission|denied/i.test(detail) ? 'PERMISSION_DENIED' : 'MEDIA_ERROR', detail);
}

/** Only exact paths created by this runtime are unlinkable. OS temp paths are
 * borrowed copy sources, including DevTools' http://tmp paths, never deletable
 * merely because a platform API returned them. USER_DATA_PATH is persistent:
 * a durable private journal admits/reclaims new-format files across restarts,
 * never by scanning/deleting arbitrary root paths or platform temporary files. */
export function createTaroOwnedFiles(taro: TaroRuntime, owner: string, quota: Quota) {
  const fs = taro.getFileSystemManager?.();
  const base = taro.env?.USER_DATA_PATH;
  const supported = !!base && !!fs?.copyFile && !!fs?.unlink && (!!fs?.getFileInfo || !!fs?.stat);
  const entries = new Map<string, Entry>(); let sequence = 0;
  let retired = false;
  const recovery = createTaroMediaRecovery(taro, owner, () => !retired || (quota.isQuiescent ? !quota.isQuiescent() : entries.size > 0) || [...entries.values()].some(entry => !!entry.writing || !!entry.deleting));
  const check = (guard?: () => void) => { quota.active(); guard?.(); };
  function ready() { if (!supported) throw new MizarError('UNSUPPORTED', 'Owned mini-program files require USER_DATA_PATH, copyFile, stat and unlink'); }
  function sizeOf(path: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const accept = (size: unknown) => Number.isSafeInteger(size) && (size as number) >= 0 ? resolve(size as number) : reject(new MizarError('MEDIA_ERROR', 'Invalid file size'));
      if (fs?.getFileInfo) fs.getFileInfo({ filePath: path, success: value => accept(value.size), fail: reject });
      else fs!.stat({ path, recursive: false, success: value => accept(value.stats.size), fail: reject });
    });
  }
  async function allocate(size: number, extension: string, token?: object) {
    check(); ready();
    const reservation = token ?? quota.reserve(size), id = ++sequence;
    try {
      const path = recovery.supported ? await recovery.allocate(size, id, extension) : `${base}/mizar-owned-${owner}-${id}.${extension}`;
      entries.set(path, { size, token: reservation, cleanup: false, committed: false });
      return path;
    } catch (error) { if (!token) quota.release(reservation); throw normalize(error); }
  }
  async function remove(path: string): Promise<void> {
    const entry = entries.get(path);
    if (!entry) return; // In particular, platform tmp is not ours to unlink.
    entry.cleanup = true;
    if (entry.deleting) return entry.deleting;
    const work = Promise.resolve(entry.writing).catch(() => {}).then(() => new Promise<void>((resolve, reject) => {
      fs!.unlink({ filePath: path, success: () => resolve(), fail: error => {
        // Our own failed copy may not have created a destination at all.
        if (/no such file|file.*not exist|ENOENT/i.test(message(error))) resolve(); else reject(normalize(error));
      } });
    })).then(async () => { if (recovery.supported) await recovery.forget(path); if (entry.token) quota.release(entry.token); entries.delete(path); recovery.retire(); });
    entry.deleting = work;
    try { await work; } finally { entry.deleting = undefined; }
  }
  async function retryCleanup() {
    // Never delete an in-use scratch file or a leased managed file. Only a
    // previous failed explicit removal is eligible for retry here.
    for (const [path, entry] of entries) if (entry.cleanup && !entry.committed) await remove(path);
  }
  async function write(path: string, start: () => Promise<void>, guard?: () => void) {
    const entry = entries.get(path)!;
    entry.writing = Promise.resolve().then(start);
    try { await entry.writing; check(guard); return path; }
    catch (error) { await remove(path).catch(() => {}); throw normalize(error); }
    finally { entry.writing = undefined; }
  }
  async function copy(source: string, size: number, token?: object, guard?: () => void, suffix?: 'pdf' | 'jpg' | 'png') {
    check(guard); ready(); await retryCleanup(); check(guard);
    const sourceSize = await sizeOf(source); check(guard);
    if (sourceSize !== size) throw new MizarError('MEDIA_ERROR', 'Source file size changed before ownership copy');
    const extension = suffix === 'pdf' || suffix === 'jpg' || suffix === 'png'
      ? suffix : /\.([a-z0-9]{1,8})$/i.exec(source)?.[1]?.toLowerCase() ?? 'bin';
    const path = await allocate(size, extension, token);
    return write(path, async () => {
      check(guard);
      await new Promise<void>((resolve, reject) => fs!.copyFile({ srcPath: source, destPath: path, success: () => resolve(), fail: reject }));
      check(guard);
      const actual = await sizeOf(path);
      if (actual > size) {
        const entry = entries.get(path)!; entry.size = actual;
        if (entry.token) quota.restore(entry.token, Math.max(actual, quota.reservationSize?.(entry.token) ?? size));
        // Local actual bytes are charged even if the durable journal's write
        // fails and the following unlink also fails. Recovery retains its own
        // observed high-water before attempting a new metadata commit.
        if (recovery.supported) await recovery.account(path, actual);
      }
      if (actual !== size) throw new MizarError('MEDIA_ERROR', 'Ownership copy has unexpected size');
    }, guard);
  }
  async function temporary(data: ArrayBuffer, extension: string, guard?: () => void) {
    check(guard); ready();
    if (!fs?.writeFile) throw new MizarError('UNSUPPORTED', 'Private image scratch files require writeFile');
    await retryCleanup(); check(guard);
    const path = await allocate(data.byteLength, extension);
    return write(path, () => new Promise<void>((resolve, reject) => fs.writeFile({ filePath: path, data, success: () => resolve(), fail: reject })), guard);
  }
  async function verifySize(path: string, expected: number, guard?: () => void) {
    check(guard); const entry = entries.get(path);
    if (!entry || entry.cleanup || entry.writing || entry.committed || entry.size !== expected) throw new MizarError('MEDIA_ERROR', 'Private output is not ready for bounded size verification');
    const actual = await sizeOf(path);
    // A misbehaving/failed platform write may leave more bytes than reserved.
    // Keep that observed high-water charged even when subsequent unlink fails.
    if (actual > entry.size) {
      entry.size = actual;
      if (entry.token) quota.restore(entry.token, Math.max(actual, quota.reservationSize?.(entry.token) ?? expected));
      if (recovery.supported) await recovery.account(path, actual);
    }
    check(guard);
    if (actual !== expected) throw new MizarError('MEDIA_ERROR', 'Private output has unexpected size');
  }
  function commit<T>(path: string, register: () => T): T {
    check(); const entry = entries.get(path);
    if (!entry || entry.cleanup || entry.writing || entry.committed) throw new MizarError('MEDIA_ERROR', 'File has not completed its private ownership copy');
    const token = entry.token!;
    quota.release(token);
    try { const value = register(); entry.token = undefined; entry.committed = true; return value; }
    catch (error) { quota.restore(token, entry.size); throw error; }
  }
  return { supported, recoverySupported: recovery.supported, copy, temporary, verifySize, commit, remove, retryCleanup,
    dispose() { retired = true; recovery.retire(); },
    retains: (token: object) => [...entries.values()].some(entry => entry.token === token),
    owns: (path: string) => entries.has(path),
  };
}
