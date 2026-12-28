import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util, url } from '@kit.ArkTS';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { rcp } from '@kit.RemoteCommunicationKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { MizarImageSourceCacheError } from './MizarImageSourceCache';
import { MizarPolicy } from './MizarPolicy';

interface SourceOptions { url: string; maxCount: number; maxAge: number }
interface SourceRecord { url: string; name: string; createdAt: number; lastUsedAt: number; size: number }
interface SourceManifest { version: number; entries: SourceRecord[] }
interface SourceResult { src: string | null; token: null }
interface SourceRemoved { removed: boolean }
class SourceEpoch { invalidated: boolean = false; }
class SourcePool {
  // Set 保留 LRU 的插入顺序；按对象移动，不在热命中时复制或平移数组。
  private order: Set<SourceRecord> = new Set();
  private urls: Map<string, SourceRecord | null> = new Map();
  dirty: boolean = false; timer: number = -1;
  constructor(records: SourceRecord[]) { this.reset(records); }
  reset(records: SourceRecord[]): void {
    this.order.clear(); this.urls.clear();
    for (const record of records) this.append(record);
  }
  snapshot(): SourceRecord[] { return Array.from<SourceRecord>(this.order); }
  append(record: SourceRecord): void {
    this.order.add(record);
    const key = record.url; this.urls.set(key, this.urls.has(key) ? null : record);
  }
  find(key: string): SourceRecord | undefined {
    const found = this.urls.get(key); if (found !== null) return found;
    // v1 读取器允许不同物理文件使用同一 URL。极少见的旧索引仍以 LRU 中第一条为准。
    for (const record of this.order) if (record.url === key) return record;
    return undefined;
  }
  renew(record: SourceRecord, now: number): void {
    this.order.delete(record); record.lastUsedAt = now; this.order.add(record);
  }
  drop(record: SourceRecord): void {
    const key = record.url; this.order.delete(record);
    if (this.urls.get(key) !== null) { this.urls.delete(key); return; }
    this.urls.delete(key);
    for (const other of this.order) if (other.url === key) {
      if (this.urls.has(key)) { this.urls.set(key, null); break; }
      this.urls.set(key, other);
    }
  }
}

/** Worker-only store. Every metadata section is synchronous on this one worker
 * event loop, so two runtime requests cannot race an index commit across await. */
export class MizarImageSourceCacheStore {
  private static temporaries: Set<string> = new Set();
  private static epochs: Map<string, SourceEpoch> = new Map();
  private static running: number = 0;
  private static readonly limit: number = 16 * 1024 * 1024;
  private root: string;
  // 只保留最近四种策略的索引，避免动态策略让元数据常驻内存无界增长。
  private pools: Map<string, SourcePool> = new Map();
  constructor(filesDir: string) { this.root = filesDir + '/mizar-image-source-cache-v1'; }
  private fail(code: string): never { throw new MizarImageSourceCacheError(code); }
  private options(json: string): SourceOptions {
    let value: SourceOptions;
    try { value = JSON.parse(json) as SourceOptions; } catch (_) { return this.fail('INVALID_ARGUMENT'); }
    if (!value || Array.isArray(value) || Object.keys(value).length !== 3 || !['url', 'maxCount', 'maxAge'].every((key: string): boolean => Object.keys(value).includes(key)) || typeof value.url !== 'string' || !value.url.length || value.url.length > 8192 || /[\s\\\x00-\x1f\x7f]/.test(value.url) || !Number.isSafeInteger(value.maxCount) || value.maxCount < 1 || value.maxCount > 1000 || !Number.isSafeInteger(value.maxAge) || value.maxAge < 1 || value.maxAge > 2592000000) return this.fail('INVALID_ARGUMENT');
    let parsed: url.URL; try { parsed = url.URL.parseURL(value.url); } catch (_) { return this.fail('INVALID_ARGUMENT'); }
    if (!['https:', 'http:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) return this.fail('INVALID_ARGUMENT');
    return value;
  }
  private stat(path: string): fileIo.Stat | undefined {
    try { return fileIo.lstatSync(path); } catch (error) { if ((error as BusinessError).code === 13900002) return undefined; throw error as Error; }
  }
  private directory(path: string): void {
    let stat = this.stat(path); if (!stat) { fileIo.mkdirSync(path); stat = fileIo.lstatSync(path); }
    if (!stat.isDirectory() || stat.isSymbolicLink()) this.fail('STORAGE_ERROR');
  }
  private regular(path: string, max: number): fileIo.Stat {
    const stat = fileIo.lstatSync(path); if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 0 || stat.size > max) return this.fail('STORAGE_ERROR'); return stat;
  }
  private erase(path: string): void { if (this.stat(path)) { this.regular(path, 16777216); fileIo.unlinkSync(path); } }
  private hash(value: string): string {
    const md = cryptoFramework.createMd('SHA256'); md.updateSync({ data: new util.TextEncoder().encodeInto(value) });
    return Array.from(md.digestSync().data).map((byte: number): string => byte.toString(16).padStart(2, '0')).join('');
  }
  private pool(input: SourceOptions): string {
    this.directory(this.root); const pool = this.root + '/' + input.maxCount.toString() + '-' + input.maxAge.toString();
    if (!this.stat(pool) && fileIo.listFileSync(this.root).length >= 32) return this.fail('RESOURCE_EXHAUSTED'); this.directory(pool); return pool;
  }
  private read(pool: string): SourceRecord[] {
    const path = pool + '/index.json'; if (!this.stat(path)) return [];
    const expected = this.regular(path, 12582912), opened = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
    let value: SourceManifest;
    try {
      const actual = fileIo.statSync(opened.fd); if (actual.ino !== expected.ino || actual.size !== expected.size) return this.fail('STORAGE_ERROR');
      // 异常退出后可能留下零字节索引。按空池冷启动，由 prune 清理本池孤儿文件；
      // 非空的未知版本、路径异常和读写错误仍按原规则拒绝，不能误删有效缓存。
      if (actual.size === 0) return [];
      const bytes = new ArrayBuffer(expected.size); let offset = 0;
      while (offset < bytes.byteLength) { const part = new ArrayBuffer(Math.min(65536, bytes.byteLength - offset)), count = fileIo.readSync(opened.fd, part); if (count < 1 || count > part.byteLength) return this.fail('STORAGE_ERROR'); new Uint8Array(bytes).set(new Uint8Array(part, 0, count), offset); offset += count; }
      value = JSON.parse(util.TextDecoder.create('utf-8', { fatal: true }).decodeToString(new Uint8Array(bytes))) as SourceManifest;
    } finally { fileIo.closeSync(opened); }
    if (!value || Object.keys(value).length !== 2 || value.version !== 1 || !Array.isArray(value.entries) || value.entries.length > 1000) return this.fail('STORAGE_ERROR');
    const names: Set<string> = new Set();
    for (const entry of value.entries) {
      if (!entry || Object.keys(entry).length !== 5 || typeof entry.url !== 'string' || !entry.url.length || entry.url.length > 8192 || typeof entry.name !== 'string' || !entry.name.startsWith(this.hash(entry.url) + '-') || !/^[a-f0-9]{64}-[a-f0-9-]{36}\.image$/.test(entry.name) || names.has(entry.name) || !Number.isSafeInteger(entry.createdAt) || entry.createdAt < 0 || !Number.isSafeInteger(entry.lastUsedAt) || entry.lastUsedAt < entry.createdAt || !Number.isSafeInteger(entry.size) || entry.size < 1 || entry.size > MizarImageSourceCacheStore.limit) return this.fail('STORAGE_ERROR');
      names.add(entry.name);
    }
    // 兼容旧 FIFO 索引：已有的最近访问时间足够恢复 LRU，同毫秒保持原有顺序。
    return value.entries.sort((first: SourceRecord, second: SourceRecord): number => first.lastUsedAt - second.lastUsedAt);
  }
  private writeAll(file: fileIo.File, bytes: ArrayBuffer): void {
    let offset = 0; while (offset < bytes.byteLength) { const part = offset === 0 ? bytes : bytes.slice(offset), count = fileIo.writeSync(file.fd, part); if (count < 1 || count > part.byteLength) this.fail('STORAGE_ERROR'); offset += count; }
    if (!bytes.byteLength || fileIo.statSync(file.fd).size !== bytes.byteLength) this.fail('STORAGE_ERROR');
  }
  private commit(pool: string, records: SourceRecord[]): void {
    const stage = pool + '/.index-' + util.generateRandomUUID(false) + '.tmp', value: SourceManifest = { version: 1, entries: records };
    if (this.stat(stage)) this.fail('STORAGE_ERROR');
    try {
      const file = fileIo.openSync(stage, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.NOFOLLOW);
      try { this.writeAll(file, new util.TextEncoder().encodeInto(JSON.stringify(value)).buffer as ArrayBuffer); fileIo.fsyncSync(file.fd); }
      finally { fileIo.closeSync(file); }
      if (this.stat(pool + '/index.json')) this.regular(pool + '/index.json', 12582912);
      fileIo.renameSync(stage, pool + '/index.json');
      const directory = fileIo.openSync(pool, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.DIR | fileIo.OpenMode.NOFOLLOW);
      try { fileIo.fsyncSync(directory.fd); } finally { fileIo.closeSync(directory); }
    } finally { if (this.stat(stage)) this.erase(stage); }
  }
  // 热池已按 LRU 排列，预留一个插入位置。只返回候选记录，提交失败时不得提前删除旧文件。
  private planInsert(records: SourceRecord[], input: SourceOptions, now: number, removed: SourceRecord[]): SourceRecord[] | null {
    if (!MizarPolicy.available || !records.length || records.length > 1000) return null;
    const rows = new Float64Array(records.length * 2);
    for (let i = 0; i < records.length; i++) {
      rows[2 * i] = now - records[i].lastUsedAt;
      rows[2 * i + 1] = i;
    }
    const count = MizarPolicy.cache(rows, input.maxAge, 0, input.maxCount - 1);
    if (count < 0) return null;
    if (count === 0) return records;
    const kept: SourceRecord[] = [];
    for (let i = 0; i < records.length; i++) {
      if (rows[2 * i] === 1) removed.push(records[i]); else kept.push(records[i]);
    }
    return kept;
  }
  private prune(pool: string, records: SourceRecord[], input: SourceOptions, now: number, cleanOrphans: boolean = false): SourceRecord[] {
    const kept: SourceRecord[] = [], removed: SourceRecord[] = [];
    for (const record of records) {
      // 冷打开修复整池；热插入只按内存元数据淘汰。命中已有文件时 hit 仍检查真实文件。
      let valid = now >= record.lastUsedAt && now - record.lastUsedAt < input.maxAge;
      if (valid && cleanOrphans) {
        const stat = this.stat(pool + '/' + record.name);
        valid = !!stat && stat.isFile() && !stat.isSymbolicLink() && stat.size === record.size;
      }
      if (valid) kept.push(record); else removed.push(record);
    }
    while (kept.length > input.maxCount) removed.push(kept.shift()!);
    if (removed.length) { this.commit(pool, kept); for (const record of removed) this.erase(pool + '/' + record.name); }
    if (cleanOrphans) {
      const names = new Set<string>(kept.map((record: SourceRecord): string => record.name));
      for (const name of fileIo.listFileSync(pool)) {
        const path = pool + '/' + name;
        if (/^[a-f0-9]{64}-[a-f0-9-]{36}\.image$/.test(name) && !names.has(name) || /^\.(?:incoming|index)-[a-fA-F0-9-]+\.tmp$/.test(name) && !MizarImageSourceCacheStore.temporaries.has(path)) this.erase(path);
      }
    }
    return kept;
  }
  private persist(pool: string, state: SourcePool): void {
    if (state.timer >= 0) { clearTimeout(state.timer); state.timer = -1; }
    state.dirty = true;
    this.commit(pool, state.snapshot());
    state.dirty = false;
  }
  private replace(pool: string, state: SourcePool, records: SourceRecord[]): void {
    // 结构变更必须先提交候选索引；失败不能污染仍可读取的旧缓存。
    this.commit(pool, records);
    state.reset(records); this.committed(state);
  }
  private committed(state: SourcePool): void {
    state.dirty = false;
    if (state.timer >= 0) { clearTimeout(state.timer); state.timer = -1; }
  }
  // 生命周期结束时收口触碰写入；失败保留 dirty，下一次访问仍可重试。
  flush(): void {
    for (const pool of Array.from<string>(this.pools.keys())) {
      const state = this.pools.get(pool)!;
      if (state.timer >= 0) { clearTimeout(state.timer); state.timer = -1; }
      if (state.dirty) { try { this.persist(pool, state); } catch (_) {} }
    }
  }
  private touch(pool: string, state: SourcePool): void {
    state.dirty = true;
    if (state.timer >= 0) return;
    state.timer = setTimeout((): void => {
      state.timer = -1;
      // 被逐出的索引绝不能以迟到的定时任务覆盖新索引。
      if (this.pools.get(pool) !== state || !state.dirty) return;
      try { this.persist(pool, state); } catch (_) {}
    }, 50);
  }
  private state(pool: string, input: SourceOptions): SourcePool {
    let state = this.pools.get(pool);
    if (state) { this.pools.delete(pool); this.pools.set(pool, state); return state; }
    if (this.pools.size >= 4) {
      const oldest = Array.from<string>(this.pools.keys())[0], previous = this.pools.get(oldest)!;
      if (previous.dirty) this.persist(oldest, previous);
      this.pools.delete(oldest);
    }
    state = new SourcePool(this.prune(pool, this.read(pool), input, Date.now(), true));
    this.pools.set(pool, state); return state;
  }
  private source(pool: string, record: SourceRecord): SourceResult { return { src: fileUri.getUriFromPath(pool + '/' + record.name), token: null }; }
  private hit(pool: string, state: SourcePool, input: SourceOptions, now: number): SourceResult | null {
    const record = state.find(input.url); if (!record) return null;
    const path = pool + '/' + record.name, stat = this.stat(path);
    if (now < record.lastUsedAt || now - record.lastUsedAt >= input.maxAge || !stat || !stat.isFile() || stat.isSymbolicLink() || stat.size !== record.size) {
      this.replace(pool, state, state.snapshot().filter((value: SourceRecord): boolean => value !== record)); this.erase(path); return null;
    }
    state.renew(record, now);
    this.touch(pool, state); return this.source(pool, record);
  }
  async invoke(action: string, json: string): Promise<Object> {
    const input = this.options(json); if (!['lookupImageSourceCache', 'resolveImageSourceCache', 'removeImageSourceCache'].includes(action)) return this.fail('UNSUPPORTED');
    const pool = this.pool(input); let state = this.state(pool, input);
    const epochKey = pool + '/' + input.url;
    if (action === 'removeImageSourceCache') {
      const previous = MizarImageSourceCacheStore.epochs.get(epochKey);
      if (previous) { previous.invalidated = true; MizarImageSourceCacheStore.epochs.delete(epochKey); }
      const found = state.find(input.url);
      if (found) { this.replace(pool, state, state.snapshot().filter((record: SourceRecord): boolean => record.url !== input.url)); this.erase(pool + '/' + found.name); }
      const removed: SourceRemoved = { removed: found !== undefined }; return removed;
    }
    const cached = this.hit(pool, state, input, Date.now()); if (cached) return cached;
    if (action === 'lookupImageSourceCache') { const missing: SourceResult = { src: null, token: null }; return missing; }
    // 只有确实需要网络的 resolve 才占用下载槽，lookup/remove 不等待下载结束。
    if (MizarImageSourceCacheStore.running >= 4) return this.fail('RESOURCE_EXHAUSTED');
    MizarImageSourceCacheStore.running++;
    const epoch = new SourceEpoch(); MizarImageSourceCacheStore.epochs.set(epochKey, epoch);
    const stage = pool + '/.incoming-' + util.generateRandomUUID(false) + '.tmp'; MizarImageSourceCacheStore.temporaries.add(stage);
    try {
        const size = await this.download(input.url, stage), now = Date.now();
        if (epoch.invalidated || epoch !== MizarImageSourceCacheStore.epochs.get(epochKey)) return this.fail('CANCELLED');
        state = this.state(pool, input);
        const previous = state.snapshot(), removed: SourceRecord[] = [];
        const planned = state.find(input.url) ? null : this.planInsert(previous, input, now, removed);
        let kept = planned ?? this.prune(pool, previous, input, now);
        if (planned === null && previous.length !== kept.length) state.reset(kept);
        if (state.find(input.url)) {
          const appeared = this.hit(pool, state, input, now); if (appeared) return appeared;
          // 下载期间出现的旧条目可能文件已损坏，hit 已提交移除；不能用旧快照将它复活。
          kept = state.snapshot();
        }
        const record: SourceRecord = { url: input.url, name: this.hash(input.url) + '-' + util.generateRandomUUID(false).toLowerCase() + '.image', createdAt: now, lastUsedAt: now, size: size };
        const target = pool + '/' + record.name; if (this.stat(target)) this.regular(target, MizarImageSourceCacheStore.limit); fileIo.renameSync(stage, target);
        const records = kept.concat([record]); while (records.length > input.maxCount) removed.push(records.shift()!);
        try { this.commit(pool, records); } catch (error) { this.erase(target); throw error as Error; }
        // 索引只在成功提交后变更；正常满池插入仅更新一进一出两个键。
        for (const old of removed) state.drop(old);
        state.append(record); this.committed(state);
        for (const old of removed) this.erase(pool + '/' + old.name); return this.source(pool, record);
    } finally {
      if (MizarImageSourceCacheStore.epochs.get(epochKey) === epoch) MizarImageSourceCacheStore.epochs.delete(epochKey);
      MizarImageSourceCacheStore.running--; MizarImageSourceCacheStore.temporaries.delete(stage); this.erase(stage);
    }
  }
  private async download(source: string, stage: string): Promise<number> {
    if (this.stat(stage)) return this.fail('STORAGE_ERROR');
    let bytes: ArrayBuffer;
    try {
      const session = rcp.createSession();
      try { bytes = await this.fetchImage(source, session); }
      finally { try { session.close(); } catch (_) {} }
    } catch (error) {
      if (error instanceof MizarImageSourceCacheError) throw error;
      const code = (error as BusinessError).code;
      if (code === 1007900028) return this.fail('TIMEOUT');
      if ([1007900063, 1007900027, 1007900100].includes(code)) return this.fail('RESOURCE_EXHAUSTED');
      return this.fail('NETWORK_ERROR');
    }
    try {
      const file = fileIo.openSync(stage, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.NOFOLLOW);
      try { this.writeAll(file, bytes); fileIo.fsyncSync(file.fd); }
      finally { fileIo.closeSync(file); }
      return bytes.byteLength;
    } catch (_) { return this.fail('STORAGE_ERROR'); }
  }
  private async fetchImage(source: string, session: rcp.Session): Promise<ArrayBuffer> {
    const request = new rcp.Request(source, 'GET', { 'Accept': 'image/*', 'Cache-Control': 'no-cache' });
    // 与普通请求一致，避免 RCP 在 ToCallbackResponseBodyRecorder 中逐块跨线程调用 JS。
    request.destination = 'array-buffer';
    let failure = '', settled = false;
    const abort = (code: string): void => {
      if (settled || failure) return;
      failure = code;
      // 不在原生进度回调栈内取消请求，也不操作已经关闭的会话。
      Promise.resolve().then((): void => {
        if (!settled) { try { session.cancel(request); } catch (_) {} }
      });
    };
    request.configuration = { transfer: { autoRedirect: false, timeout: { connectMs: 15000, transferMs: 15000 } }, processing: { validateResponse: (_response: rcp.Response): boolean => true }, tracing: { httpEventsHandler: {
      onDownloadProgress: (total: number, received: number): void => {
        if (total > MizarImageSourceCacheStore.limit || received > MizarImageSourceCacheStore.limit) abort('RESOURCE_EXHAUSTED');
      }
    } } };
    const timer = setTimeout((): void => abort('TIMEOUT'), 15000);
    try {
      const response = await session.fetch(request);
      if (failure) return this.fail(failure);
      const bytes = response.body;
      if (!bytes || bytes.byteLength === 0) return this.fail('NETWORK_ERROR');
      if (bytes.byteLength > MizarImageSourceCacheStore.limit) return this.fail('RESOURCE_EXHAUSTED');
      let contentType = '';
      let declared: number | undefined = undefined;
      for (const key of Object.keys(response.headers)) {
        const value = response.headers[key], text = Array.isArray(value) ? value.join(', ') : value ?? '';
        if (key.toLowerCase() === 'content-type') contentType = text.toLowerCase();
        if (key.toLowerCase() === 'content-length') declared = Number(text);
      }
      if (response.statusCode < 200 || response.statusCode >= 300 || !contentType.startsWith('image/') || declared !== undefined && declared !== bytes.byteLength) return this.fail('NETWORK_ERROR');
      return bytes;
    } catch (error) {
      if (failure) return this.fail(failure);
      throw error as Error;
    } finally { settled = true; clearTimeout(timer); }
  }
}
