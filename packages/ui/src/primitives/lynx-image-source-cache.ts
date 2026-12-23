import { MizarError } from '../../../core/src/errors.ts';
import type { ImageSourceCacheLease, ImageSourceCachePolicy, ImageSourceCachePort, ImageSourceCacheRequest } from '../image-source-cache.ts';

interface Reply { data?: unknown; error?: { code?: string; message?: string } }
interface Bridge {
  getCapabilities?(callback: (reply: Reply) => void): void;
  invoke?(action: string, payload: string, callback: (reply: Reply) => void): void;
}
declare const NativeModules: { MizarRuntime?: Bridge } | undefined;
function bridge(): Bridge | undefined {
  if (typeof NativeModules !== 'undefined') return NativeModules?.MizarRuntime;
  return (globalThis as unknown as { NativeModules?: { MizarRuntime?: Bridge } }).NativeModules?.MizarRuntime;
}
interface HotEntry {
  url: string; group: string; expires: number; maxAge: number; references: number;
  retained: boolean; physical: ImageSourceCacheLease;
}
interface HotPool { groups: Map<string, Map<string, HotEntry>>; entries: Set<HotEntry> }
const hotPools = new WeakMap<Bridge, HotPool>();
// 不把各策略各自的 maxCount 相加成无限租约池；总容量 1000，最多 32 个宿主。
const activeHotPools = new Set<HotPool>();
let hotCount = 0;
let hotTimer: ReturnType<typeof setTimeout> | undefined, hotTimerAt = 0;
const hotKey = (url: string, policy: ImageSourceCachePolicy) => JSON.stringify([url, policy.maxCount, policy.maxAge]);
const groupKey = (policy: ImageSourceCachePolicy) => `${policy.maxCount}:${policy.maxAge}`;
function freeHot(entry: HotEntry) { if (!entry.retained && entry.references === 0) entry.physical.release(); }
function dropHot(pool: HotPool, entry: HotEntry) {
  if (!entry.retained) return;
  entry.retained = false; pool.entries.delete(entry); hotCount--;
  const group = pool.groups.get(entry.group)!;
  group.delete(entry.url);
  if (!group.size) pool.groups.delete(entry.group);
  if (!pool.entries.size) activeHotPools.delete(pool);
  if (!activeHotPools.size) { clearTimeout(hotTimer); hotTimer = undefined; hotTimerAt = 0; }
  freeHot(entry);
}
function scheduleHot(deadline: number) {
  if (hotTimer !== undefined && hotTimerAt <= deadline) return;
  clearTimeout(hotTimer); hotTimerAt = deadline;
  hotTimer = setTimeout(() => {
    hotTimer = undefined; hotTimerAt = 0;
    const now = Date.now(); let next = Infinity;
    for (const pool of activeHotPools) for (const entry of pool.entries.values()) {
      if (entry.expires <= now) dropHot(pool, entry); else next = Math.min(next, entry.expires);
    }
    if (Number.isFinite(next)) scheduleHot(next);
  }, Math.max(1, Math.min(2147483647, deadline - Date.now())));
  // Node 合同测试不因闲置热缓存阻止进程结束；App/Web timer 没有 unref。
  (hotTimer as unknown as { unref?: () => void }).unref?.();
}
function acquireHot(entry: HotEntry): ImageSourceCacheLease {
  entry.references++; let released = false;
  return { src: entry.physical.src, release() {
    if (released) return; released = true; entry.references--; freeHot(entry);
  } };
}
function forgetHot(owner: Bridge, url: string, policy: ImageSourceCachePolicy) {
  const pool = hotPools.get(owner), entry = pool?.groups.get(groupKey(policy))?.get(url);
  if (pool && entry) dropHot(pool, entry);
}
function peekHot(owner: Bridge, url: string, policy: ImageSourceCachePolicy): ImageSourceCacheLease | undefined {
  const pool = hotPools.get(owner), group = pool?.groups.get(groupKey(policy)), entry = group?.get(url);
  if (!pool || !group || !entry) return;
  const now = Date.now();
  if (entry.expires <= now || entry.expires > now + entry.maxAge) { dropHot(pool, entry); return; }
  entry.expires = now + entry.maxAge;
  group.delete(url); group.set(url, entry);
  pool.entries.delete(entry); pool.entries.add(entry);
  scheduleHot(entry.expires);
  return acquireHot(entry);
}
/** H5 token 保留到热池与全部显示者都归还；App token:null 只是可失效的文件候选。 */
function rememberHot(owner: Bridge, url: string, policy: ImageSourceCachePolicy, physical: ImageSourceCacheLease): ImageSourceCacheLease {
  let pool = hotPools.get(owner);
  if (!pool) { pool = { groups: new Map(), entries: new Set() }; hotPools.set(owner, pool); }
  const key = groupKey(policy);
  const previous = pool.groups.get(key)?.get(url);
  if (previous) dropHot(pool, previous);
  let group = pool.groups.get(key);
  if (!group) { group = new Map(); pool.groups.set(key, group); }
  const entry: HotEntry = { url, group: key, expires: Date.now() + policy.maxAge, maxAge: policy.maxAge, references: 0, retained: true, physical };
  group.set(url, entry); pool.entries.add(entry); hotCount++; activeHotPools.add(pool);
  const result = acquireHot(entry);
  // 续期/新增不遍历已载入的图片；分策略与全宿主 LRU 均只在溢出时取队首。
  if (group.size > policy.maxCount) dropHot(pool, group.values().next().value!);
  while (activeHotPools.size > 32) {
    const oldest = activeHotPools.values().next().value!;
    for (const value of oldest.entries) dropHot(oldest, value);
  }
  while (hotCount > 1000) {
    const oldest = activeHotPools.values().next().value!;
    dropHot(oldest, oldest.entries.values().next().value!);
  }
  scheduleHot(entry.expires);
  return result;
}
interface LookupFlight { invalidated: boolean; settled: boolean; consumers: number; promise: Promise<boolean> }
const lookupFlights = new WeakMap<Bridge, Map<string, LookupFlight>>();
const capabilities = new WeakMap<Bridge, Promise<Set<string>>>();
function ready(owner: Bridge): Promise<Set<string>> {
  let known = capabilities.get(owner);
  if (known) return known;
  known = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new MizarError('TIMEOUT', 'Image cache host readiness timed out')), 5000);
    try {
      if (!owner.getCapabilities || !owner.invoke) throw new MizarError('UNSUPPORTED', 'No persistent image cache host');
      owner.getCapabilities(packet => {
        clearTimeout(timer);
        if (!packet || typeof packet !== 'object') { reject(new MizarError('UNSUPPORTED', 'No image cache host receipt')); return; }
        const operations = (packet.data as { operations?: unknown } | undefined)?.operations;
        if (packet.error || !Array.isArray(operations) || !operations.every(value => typeof value === 'string')) reject(new MizarError('UNSUPPORTED', 'No persistent image cache capability receipt'));
        else resolve(new Set(operations));
      });
    } catch (error) { clearTimeout(timer); reject(error); }
  });
  capabilities.set(owner, known); return known;
}
function invoke(owner: Bridge, operation: string, input: object, late?: (value: unknown) => void): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let settled = false, physical = false;
    const timer = setTimeout(() => { settled = true; reject(new MizarError('TIMEOUT', 'Persistent image cache host timed out')); }, 20000);
    try {
      owner.invoke!(operation, JSON.stringify(input), packet => {
        if (physical) return;
        physical = true;
        if (!packet || typeof packet !== 'object') {
          if (!settled) { settled = true; clearTimeout(timer); reject(new MizarError('MEDIA_ERROR', 'Malformed image cache host receipt')); }
          return;
        }
        if (settled) { if (!packet.error) late?.(packet.data); return; }
        settled = true; clearTimeout(timer);
        if (packet.error) reject(new MizarError(['UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'INVALID_ARGUMENT', 'STORAGE_ERROR', 'MEDIA_ERROR', 'NETWORK_ERROR'].includes(packet.error.code ?? '') ? packet.error.code as 'STORAGE_ERROR' : 'STORAGE_ERROR', 'Persistent image cache request failed'));
        else resolve(packet.data);
      });
    } catch (error) { if (!settled) { settled = true; clearTimeout(timer); reject(error); } }
  });
}
// 热池可能保留几天。不能在 resolve/lease 的作用域里创建 release 闭包，
// 否则它会连同 request、展示回调及已卸载的页面一起留在热池里。
function noRelease() {}
function physicalLease(src: string, owner: Bridge, token: string | null): ImageSourceCacheLease {
  if (token === null) return { src, release: noRelease };
  let released = false;
  return { src, release() {
    if (released) return;
    released = true;
    void invoke(owner, 'releaseImageSourceCache', { token }).catch(() => {});
  } };
}
// 仅下载占并发槽；本地查询和失效操作不能被慢网络挡住。
// 旧基座没有 lookup 能力时，仍按原契约限制 resolve 的并发。
let active = 0, backgroundActive = 0;
interface QueuedWork { background: boolean; start(): void }
const queue: QueuedWork[] = [];
function checkCancelled(request?: ImageSourceCacheRequest) {
  if (request?.cancelled) throw new MizarError('CANCELLED', '图片缓存请求已取消');
}
function drain() {
  while (active < 4) {
    // 后台最多使用两个总槽；被后台额度挡住的任务不能挡住前台解析。
    const index = queue.findIndex(entry => !entry.background || backgroundActive < 2);
    if (index < 0) return;
    queue.splice(index, 1)[0]!.start();
  }
}
function admitted<T>(work: () => Promise<T>, request?: ImageSourceCacheRequest, background = false): Promise<T> {
  return new Promise((resolve, reject) => {
    checkCancelled(request);
    let unsubscribe = () => {};
    const entry: QueuedWork = { background, start() {
      unsubscribe(); active++; if (background) backgroundActive++;
      void Promise.resolve().then(() => { checkCancelled(request); return work(); }).then(resolve, reject).finally(() => {
        active--; if (background) backgroundActive--; drain();
      });
    } };
    if (active < 4 && (!background || backgroundActive < 2)) { entry.start(); return; }
    if (queue.length >= 128) { reject(new MizarError('RESOURCE_EXHAUSTED', 'Pending image cache requests are full')); return; }
    queue.push(entry);
    unsubscribe = request?.onCancel(() => {
      const index = queue.indexOf(entry);
      if (index < 0) return;
      queue.splice(index, 1); unsubscribe(); reject(new MizarError('CANCELLED', '图片缓存排队请求已取消')); drain();
    }) ?? (() => {});
    if (!queue.includes(entry)) unsubscribe();
  });
}
interface BackgroundConsumer {
  resolve(value: ImageSourceCacheLease): void;
  reject(error: unknown): void;
  unsubscribe(): void;
}
interface BackgroundFlight {
  consumers: Set<BackgroundConsumer>;
  listeners: Set<() => void>;
  cancelled: boolean;
}
const backgroundFlights = new WeakMap<Bridge, Map<string, BackgroundFlight>>();
/** 后台任务共享一次持久化；物理租约交给有界热池，消费者只收完成回执。 */
function persistInBackground(owner: Bridge, input: { url: string; maxCount: number; maxAge: number }, work: (active: () => boolean) => Promise<string>, request: ImageSourceCacheRequest): Promise<ImageSourceCacheLease> {
  checkCancelled(request);
  let flights = backgroundFlights.get(owner);
  if (!flights) { flights = new Map(); backgroundFlights.set(owner, flights); }
  const key = JSON.stringify([input.url, input.maxCount, input.maxAge]);
  let flight = flights.get(key);
  const created = !flight;
  if (!flight) { flight = { consumers: new Set(), listeners: new Set(), cancelled: false }; flights.set(key, flight); }
  const current = flight, ownedFlights = flights;
  const detach = () => {
    if (ownedFlights.get(key) === current) ownedFlights.delete(key);
    if (!ownedFlights.size && backgroundFlights.get(owner) === ownedFlights) backgroundFlights.delete(owner);
  };
  const result = new Promise<ImageSourceCacheLease>((resolve, reject) => {
    const consumer: BackgroundConsumer = { resolve, reject, unsubscribe() {} };
    current.consumers.add(consumer);
    const cancel = () => {
      if (!current.consumers.delete(consumer)) return;
      consumer.unsubscribe(); reject(new MizarError('CANCELLED', '图片后台缓存请求已取消'));
      if (current.consumers.size) return;
      // 最后一位消费者离开：删除合并项并撤销尚未开始的队列，不取消其他图片或物理回执。
      detach(); current.cancelled = true;
      for (const listener of current.listeners) listener();
      current.listeners.clear();
    };
    consumer.unsubscribe = request.onCancel(cancel);
    if (!current.consumers.has(consumer)) consumer.unsubscribe();
  });
  if (created) {
    const sharedRequest: ImageSourceCacheRequest = {
      get cancelled() { return current.cancelled; },
      onCancel(listener) {
        if (current.cancelled) { listener(); return () => {}; }
        current.listeners.add(listener); return () => { current.listeners.delete(listener); };
      },
    };
    const finish = (success: boolean, value: unknown) => {
      detach();
      for (const consumer of current.consumers) {
        consumer.unsubscribe();
        if (success) consumer.resolve({ src: value as string, release() {} });
        else consumer.reject(value);
      }
      current.consumers.clear(); current.listeners.clear();
    };
    void admitted(() => work(() => !current.cancelled), sharedRequest, true).then(src => finish(true, src), error => finish(false, error));
  }
  return result;
}
export const lynxImageSourceCache: ImageSourceCachePort = {
  peek(url, policy) {
    const owner = bridge();
    return owner ? peekHot(owner, url, policy) : undefined;
  },
  async resolve(url: string, policy: ImageSourceCachePolicy, request?: ImageSourceCacheRequest): Promise<ImageSourceCacheLease> {
    checkCancelled(request);
    const owner = bridge();
    if (!owner) throw new MizarError('UNSUPPORTED', 'No persistent image cache bridge');
    const operations = await ready(owner);
    checkCancelled(request);
    if (!operations.has('resolveImageSourceCache') || !operations.has('removeImageSourceCache')) throw new MizarError('UNSUPPORTED', 'This base does not contain persistent image caching');
    function release(value: unknown) {
      const token = (value as { token?: unknown } | undefined)?.token;
      if (typeof token === 'string' && operations.has('releaseImageSourceCache')) void invoke(owner!, 'releaseImageSourceCache', { token }).catch(() => {});
    }
    function lease(value: unknown, consumerOwned = true): ImageSourceCacheLease {
      const result = value as { src?: unknown; token?: unknown } | undefined;
      if (consumerOwned && request?.cancelled) { release(value); checkCancelled(request); }
      if (!result || typeof result.src !== 'string' || !/^(?:file:|blob:|\/)/.test(result.src)
        || !(result.token === null || typeof result.token === 'string')
        || /^blob:/.test(result.src) && typeof result.token !== 'string'
        || typeof result.token === 'string' && !operations.has('releaseImageSourceCache')) {
        release(value); throw new MizarError('MEDIA_ERROR', 'Persistent image cache returned no usable local source');
      }
      return physicalLease(result.src, owner!, result.token);
    }
    const input = { url, ...policy };
    if (operations.has('lookupImageSourceCache')) {
      if (!request?.waitForDisplay) {
        const found = await invoke(owner, 'lookupImageSourceCache', input, release);
        const miss = found as { src?: unknown; token?: unknown } | undefined;
        if (miss?.src !== null || miss?.token !== null) return lease(found);
      } else {
        // 相同 URL/策略的并发命中续期只发一次 lookup；所有调用者独立持有显示引用。
        let flights = lookupFlights.get(owner);
        if (!flights) { flights = new Map(); lookupFlights.set(owner, flights); }
        const key = hotKey(url, policy), ownedFlights = flights;
        let flight = flights.get(key);
        if (!flight) {
          const current: LookupFlight = { invalidated: false, settled: false, consumers: 0, promise: Promise.resolve(false) };
          current.promise = invoke(owner, 'lookupImageSourceCache', input, release).then(found => {
            if (current.invalidated) { release(found); throw new MizarError('CANCELLED', '图片缓存已失效'); }
            const miss = found as { src?: unknown; token?: unknown } | undefined;
            if (miss?.src === null && miss?.token === null) { forgetHot(owner, url, policy); return false; }
            // 只有明确的 null/null 才是 miss；畸形回执仍按缓存错误处理。
            rememberHot(owner, url, policy, lease(found, false)).release(); return true;
          }).finally(() => { current.settled = true; if (ownedFlights.get(key) === current) ownedFlights.delete(key); });
          flights.set(key, current); flight = current;
        }
        const joined = flight;
        joined.consumers++; let attached = true;
        const detach = () => {
          if (!attached) return; attached = false; joined.consumers--;
          if (!joined.consumers && !joined.settled) {
            joined.invalidated = true;
            if (ownedFlights.get(key) === joined) ownedFlights.delete(key);
          }
        };
        const unsubscribe = request.onCancel(detach);
        let hit: boolean;
        try { hit = await joined.promise; } finally { unsubscribe(); detach(); }
        if (hit) {
          checkCancelled(request);
          const found = peekHot(owner, url, policy);
          if (found) return found;
        }
      }
      checkCancelled(request);
    }
    if (request?.waitForDisplay) {
      await request.waitForDisplay();
      checkCancelled(request);
      return persistInBackground(owner, input, async active => {
        // 任一消费者取消不改变其他消费者；全取消/失效后不能重新填回热池。
        const result = lease(await invoke(owner, 'resolveImageSourceCache', input, release), false);
        if (!active()) { result.release(); throw new MizarError('CANCELLED', '图片缓存已取消'); }
        rememberHot(owner, url, policy, result).release();
        return result.src;
      }, request);
    }
    return lease(await admitted(() => invoke(owner, 'resolveImageSourceCache', input, release), request));
  },
  async remove(url, policy) {
    const owner = bridge();
    if (!owner) throw new MizarError('UNSUPPORTED', 'No persistent image cache removal port');
    const invalidate = () => {
      forgetHot(owner, url, policy);
      const key = hotKey(url, policy), lookups = lookupFlights.get(owner), lookup = lookups?.get(key);
      if (lookup) { lookup.invalidated = true; lookups!.delete(key); }
      const flights = backgroundFlights.get(owner), flight = flights?.get(key);
      if (flight) {
        flights!.delete(key); flight.cancelled = true;
        for (const listener of flight.listeners) listener();
        for (const consumer of flight.consumers) { consumer.unsubscribe(); consumer.reject(new MizarError('CANCELLED', '图片缓存已失效')); }
        flight.listeners.clear(); flight.consumers.clear();
      }
    };
    invalidate();
    const operations = await ready(owner);
    // readiness 等待期间可能新建 lookup；发原生失效前再截断一次，不能由迟到回执复活。
    invalidate();
    if (!operations.has('removeImageSourceCache')) throw new MizarError('UNSUPPORTED', 'No persistent image cache removal port');
    const remove = () => invoke(owner, 'removeImageSourceCache', { url, ...policy });
    // 新基座有独立本地通道；旧基座的删除仍需遵守其共享槽位限制。
    if (operations.has('lookupImageSourceCache')) await remove(); else await admitted(remove);
  },
};
