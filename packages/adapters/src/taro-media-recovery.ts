import { MizarError } from '../../core/src/errors.ts';
import type { TaroRuntime } from './taro.ts';

type FileSystem = NonNullable<ReturnType<NonNullable<TaroRuntime['getFileSystemManager']>>>;
interface RecordEntry { file: string; owner: string; size: number }
interface Realm { records: Map<string, RecordEntry>; owners: Map<string, () => boolean>; observed: Map<string, number>; aborted: Set<string>; reconcile: boolean; initialized: boolean; ready: Promise<void>; queue: Promise<unknown> }
const realms = new WeakMap<object, Map<string, Realm>>();
const LIMIT = 256 * 1024 * 1024, COUNT = 128;
const NAME = /^mizar-owned-[a-z0-9-]{1,180}-[0-9]+\.[a-z0-9]{1,8}$/;
const missing = (value: unknown) => /ENOENT|no such file|not exist/i.test(String((value as { errMsg?: string })?.errMsg ?? value));
const nonce = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);

/** One official filesystem manager is one mini-program JS/service realm. Its
 * live owners share the queue and quota; a restarted realm reads the durable
 * journal before admitting new bytes. No scan/delete of USER_DATA_PATH itself. */
export function createTaroMediaRecovery(taro: TaroRuntime, owner: string, isLive: () => boolean) {
  const fs = taro.getFileSystemManager?.(), base = taro.env?.USER_DATA_PATH;
  const supported = !!base && !!fs && ['mkdir', 'stat', 'readdir', 'readFile', 'writeFile', 'rename', 'unlink'].every(key => typeof fs[key as keyof FileSystem] === 'function');
  const directory = `${base}/mizar-managed-media-v1`, journal = `${directory}/journal.json`, temporary = `${journal}.next`;
  const identity = owner + '-' + nonce();
  if (!/^[a-z0-9-]{1,180}$/.test(identity)) throw new MizarError('INVALID_ARGUMENT', 'Invalid private media owner');
  let realm: Realm;
  function call(name: string, options: Record<string, unknown>): Promise<any> {
    return new Promise((resolve, reject) => (fs![name as keyof FileSystem] as Function).call(fs, { ...options, success: resolve, fail: reject }));
  }
  function failure(message: string): never { throw new MizarError('STORAGE_ERROR', message); }
  async function regular(path: string) {
    const info = (await call('stat', { path, recursive: false })).stats;
    if (!info || typeof info.isFile !== 'function' || !info.isFile() || info.isSymbolicLink?.() || !Number.isSafeInteger(info.size) || info.size < 0) failure('Private media is not a regular file');
    return info;
  }
  function parse(text: unknown) {
    if (typeof text !== 'string' || text.length > 256 * 1024) failure('Invalid private media journal');
    let data: any;
    try { data = JSON.parse(text as string); } catch { failure('Corrupt private media journal'); }
    if (!data || Object.keys(data).sort().join(',') !== 'entries,schema,scope' || data.schema !== 1 || data.scope !== 'mizar-managed-media' || !Array.isArray(data.entries) || data.entries.length > 512) failure('Unknown private media journal');
    const entries = new Map<string, RecordEntry>();
    for (const entry of data.entries) {
      if (!entry || Object.keys(entry).sort().join(',') !== 'file,owner,size' || typeof entry.file !== 'string' || !NAME.test(entry.file) || typeof entry.owner !== 'string' || !/^[a-z0-9-]{1,180}$/.test(entry.owner) || !new RegExp('^mizar-owned-' + entry.owner + '-[0-9]+\\.[a-z0-9]{1,8}$').test(entry.file) || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > 1024 * 1024 * 1024 * 1024 || entries.has(entry.file)) failure('Invalid private media ownership record');
      entries.set(entry.file, { file: entry.file, owner: entry.owner, size: entry.size });
    }
    return entries;
  }
  async function save(next: Map<string, RecordEntry>) {
    const text = JSON.stringify({ schema: 1, scope: 'mizar-managed-media', entries: [...next.values()] });
    try {
      await call('writeFile', { filePath: temporary, data: text, encoding: 'utf8' });
      const written = await regular(temporary); if (written.size > 256 * 1024) failure('Private media journal exceeds its budget');
      const actual = (await call('readFile', { filePath: temporary, encoding: 'utf8' })).data;
      if (actual !== text) failure('Private media journal write was not confirmed');
      parse(actual);
      // Rename callback alone is not a confirmed journal receipt. An error
      // may also be ambiguous after the filesystem performed the rename.
      await call('rename', { oldPath: temporary, newPath: journal });
      const confirmed = await regular(journal); if (confirmed.size > 256 * 1024) failure('Private media journal exceeds its budget');
      const final = (await call('readFile', { filePath: journal, encoding: 'utf8' })).data;
      if (final !== text) failure('Private media journal replacement was not confirmed');
      parse(final); realm.records = next; realm.reconcile = false;
      for (const name of realm.observed.keys()) if (!next.has(name)) realm.observed.delete(name);
      for (const name of realm.aborted) if (!next.has(name)) realm.aborted.delete(name);
    } catch (error) { realm.reconcile = true; throw error; }
  }
  async function initialize() {
    try {
      const stats = (await call('stat', { path: directory, recursive: false })).stats;
      if (!stats?.isDirectory?.() || stats.isSymbolicLink?.()) failure('Private media namespace is not a directory');
    } catch (error) { if (!missing(error)) throw error; await call('mkdir', { dirPath: directory, recursive: false }); }
    try {
      const stats = await regular(journal); if (stats.size > 256 * 1024) failure('Private media journal exceeds its budget');
      realm.records = parse((await call('readFile', { filePath: journal, encoding: 'utf8' })).data);
    } catch (error) {
      if (!missing(error)) throw error;
      const names = (await call('readdir', { dirPath: directory })).files;
      if (!Array.isArray(names) || names.some((name: unknown) => name !== 'journal.json.next')) failure('Untracked private media namespace cannot be recovered automatically');
      // No media output is started before journal commit. A solitary interrupted
      // metadata write cannot authorize deletion of arbitrary media files.
      await save(new Map());
    }
  }
  async function scanAndRecover() {
    for (const [name, live] of realm.owners) if (!live()) realm.owners.delete(name);
    const names = (await call('readdir', { dirPath: directory })).files;
    if (!Array.isArray(names) || names.length > 514 || names.some((name: unknown) => typeof name !== 'string' || name !== 'journal.json' && name !== 'journal.json.next' && !realm.records.has(name))) failure('Untracked file in private media namespace');
    for (const [name, entry] of [...realm.records]) {
      let observed = Math.max(entry.size, realm.observed.get(name) ?? 0);
      // Live writers/readers remain undeletable, but their actual high-water
      // bytes cannot disappear from global admission after a metadata fault.
      try { observed = Math.max(observed, (await regular(`${directory}/${name}`)).size); }
      catch (error) { if (!missing(error)) throw error; }
      realm.observed.set(name, observed);
      if (realm.owners.get(entry.owner)?.() && !realm.aborted.has(name)) {
        if (observed > entry.size) { const next = new Map(realm.records); next.set(name, { ...entry, size: observed }); await save(next); }
        continue;
      }
      try {
        try {
          await regular(`${directory}/${name}`); await call('unlink', { filePath: `${directory}/${name}` });
          try { await regular(`${directory}/${name}`); failure('Recovered private media was not actually removed'); }
          catch (error) { if (!missing(error)) throw error; }
        }
        catch (error) { if (!missing(error)) throw error; }
        const next = new Map(realm.records); next.delete(name); await save(next);
      } catch (error) {
        // A failed file/journal delete is still part of the global quota. Never
        // forget its identity merely to return a successful cleanup receipt.
        if ((error as { code?: string })?.code === 'STORAGE_ERROR') throw error;
        if (observed > entry.size) { const next = new Map(realm.records); next.set(name, { ...entry, size: observed }); await save(next); }
      }
    }
  }
  function serial<T>(work: () => Promise<T>): Promise<T> {
    if (!supported) return Promise.reject(new MizarError('UNSUPPORTED', 'Durable private media recovery is unavailable'));
    const job = realm.queue.catch(() => {}).then(async () => {
      // Creating a renderer/adapter is passive. The first explicit media
      // operation initializes/reconciles durable ownership before any data IO.
      if (!realm.initialized) realm.ready = Promise.resolve().then(initialize).then(() => { realm.initialized = true; });
      await realm.ready;
      if (realm.reconcile) { await initialize(); realm.reconcile = false; }
    }).then(work);
    realm.queue = job; return job;
  }
  if (supported) {
    let directories = realms.get(fs!); if (!directories) { directories = new Map(); realms.set(fs!, directories); }
    const existing = directories.get(directory);
    if (existing) realm = existing;
    else { realm = { records: new Map(), owners: new Map(), observed: new Map(), aborted: new Set(), reconcile: false, initialized: false, ready: Promise.resolve(), queue: Promise.resolve() }; directories.set(directory, realm); }
    realm.owners.set(identity, isLive);
  }
  function relative(path: string) {
    if (!path.startsWith(directory + '/')) failure('Media path is outside its private namespace');
    const name = path.slice(directory.length + 1); if (!NAME.test(name) || !name.startsWith('mizar-owned-' + identity + '-')) failure('Media path belongs to a different owner');
    return name;
  }
  return {
    supported,
    identity,
    directory,
    async allocate(size: number, sequence: number, extension: string) {
      return serial(async () => {
        await scanAndRecover();
        const bytes = [...realm.records.values()].reduce((sum, entry) => sum + Math.max(entry.size, realm.observed.get(entry.file) ?? 0), 0);
        if (!isLive()) throw new MizarError('CANCELLED', 'Private media owner retired');
        if (!Number.isSafeInteger(size) || size < 0 || size > LIMIT || realm.records.size >= COUNT || bytes > LIMIT - size) throw new MizarError('RESOURCE_EXHAUSTED', 'Global private media quota includes unreleased historical files');
        if (!Number.isSafeInteger(sequence) || sequence < 1 || !/^[a-z0-9]{1,8}$/.test(extension)) throw new MizarError('INVALID_ARGUMENT', 'Invalid private media destination');
        const file = `mizar-owned-${identity}-${sequence}.${extension}`, next = new Map(realm.records);
        if (next.has(file)) failure('Private media destination already exists');
        next.set(file, { file, owner: identity, size });
        try { await save(next); } catch (error) { realm.aborted.add(file); throw error; }
        return `${directory}/${file}`;
      });
    },
    async forget(path: string) {
      return serial(async () => {
        const name = relative(path), next = new Map(realm.records); if (!next.has(name)) return;
        try { await regular(path); failure('Private media was not actually removed'); }
        catch (error) { if (!missing(error)) throw error; }
        next.delete(name); await save(next);
      });
    },
    async account(path: string, actual: number) {
      return serial(async () => {
        if (!Number.isSafeInteger(actual) || actual < 0 || actual > 1024 * 1024 * 1024 * 1024) failure('Invalid observed private media size');
        const name = relative(path), entry = realm.records.get(name);
        if (!entry) failure('Private media reservation was lost');
        realm.observed.set(name, Math.max(actual, realm.observed.get(name) ?? 0));
        if (actual <= entry.size) return;
        const next = new Map(realm.records); next.set(name, { ...entry, size: actual }); await save(next);
      });
    },
    async recover() { return serial(scanAndRecover); },
    retire() { if (!supported) return; if (!isLive()) realm.owners.delete(identity); },
  };
}
