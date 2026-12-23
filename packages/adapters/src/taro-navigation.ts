import { createNavigationSourceLock, MizarError } from '../../core/src/index.ts';
import type { NavigationAction, NavigationBackHandler, NavigationGuard, NavigationProvider, NavigateToOptions, PageInfo } from '../../core/src/index.ts';
import type { TaroRuntime } from './taro.ts';
import { tabHostRoute } from '../../core/src/tab-host.ts';
import type { TabHostNavigationPort } from '../../core/src/tab-host.ts';
import { createEventChannelRegistry, normalizeOpenPageOptions } from '../../core/src/event-channel.ts';
import type { OpenPageOptions, OpenPageResult } from '../../core/src/event-channel.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { normalizeTaroPageQuery } from './taro-page-query.ts';
import { normalizeRouteStackPolicy, planRouteStackNavigation } from '../../core/src/route-stack-policy.ts';
import type { RouteStackPolicy } from '../../core/src/route-stack-policy.ts';

export type NativeStackNavigation = NavigationProvider & TabHostNavigationPort & {
  getNativePageKey(page: object): string;
  /** Framework-native Page load only, before public PageContext hooks. */
  notifyPageLoad(page: object, logicalPath: string): void;
  /** 同步真实原生页面栈；前后台切换不会误解除来源锁。 */
  notifyPageShow(page: object): void;
  notifyPageUnload(pageKey: string): void;
}
type NativeChannel = { emit(name: string, value: unknown): void; off?(name: string, callback: (value: unknown) => void): void };
type PendingPage = {
  pair: ReturnType<ReturnType<typeof createEventChannelRegistry>['prepare']>;
  originKey: string; prefix: string[]; expected: PageInfo; name: string;
  handler(value: unknown): void; candidate?: object; candidateKey?: string; targetKey?: string;
  probing: boolean; attached: boolean; closed: boolean; nativeChannels: Set<NativeChannel>;
  resolve(): void; fail(error: MizarError): void;
};
let channelSequence = 0;
const last = <T>(values: T[]): T | undefined => values[values.length - 1];
type SourceLease = NonNullable<ReturnType<ReturnType<typeof createNavigationSourceLock>['acquire']>>;
type SourceNavigation = { origin?: PageInfo; lease: SourceLease | null; nativePending: boolean; nativeCommitted: boolean };

/** Guards cover mz navigation; native WeChat chrome/back gestures cannot be cancelled by this provider. */
export function createNativeStackNavigation(taro: TaroRuntime, routes: Readonly<Record<string, string>> = {}, stackPolicies: Readonly<Record<string, RouteStackPolicy>> = {}): NativeStackNavigation {
  const physicalPaths = new Map<string, string>(), logicalPaths = new Map<string, string>();
  const validPath = (path: string) => /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(path);
  for (const [logical, physical] of Object.entries(routes)) {
    if (!validPath(logical) || typeof physical !== 'string' || !validPath(physical) || physicalPaths.has(physical)) throw new MizarError('INVALID_ARGUMENT', 'Invalid or conflicting mini-program route map');
    physicalPaths.set(physical, logical); logicalPaths.set(logical, physical);
  }
  const policies = new Map<string, Readonly<RouteStackPolicy>>();
  let policyFields: PropertyDescriptorMap;
  try {
    if (!stackPolicies || typeof stackPolicies !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(stackPolicies))) throw new Error();
    policyFields = Object.getOwnPropertyDescriptors(stackPolicies);
    if (Object.values(policyFields).some(field => !('value' in field))) throw new Error();
  } catch { throw new MizarError('INVALID_ARGUMENT', 'Stack policies must be an own data-only route map'); }
  for (const [path, field] of Object.entries(policyFields)) {
    if (!field.enumerable) continue;
    if (!validPath(path) || logicalPaths.size && !logicalPaths.has(path)) throw new MizarError('INVALID_ARGUMENT', 'Stack policy must belong to a configured logical route');
    policies.set(path, normalizeRouteStackPolicy(field.value));
  }
  const physicalUrl = (url: string) => {
    const question = url.indexOf('?'), path = question < 0 ? url : url.slice(0, question);
    return `${logicalPaths.get(path) ?? path}${question < 0 ? '' : url.slice(question)}`;
  };
  const keys = new WeakMap<object, string>(); let sequence = 0; let disposed = false;
  const guards = new Map<string, Set<NavigationGuard>>();
  const sourceLocks = createNavigationSourceLock();
  let observedStack: string[] = [];
  const handlers = new Map<string, Set<NavigationBackHandler>>();
  const channels = createEventChannelRegistry(), channelOwners = new Set<string>();
  const loadedPages = new WeakSet<object>(), retiredPages = new WeakSet<object>();
  let pendingPage: PendingPage | undefined, managedSDKPending = false;
  const channelAvailable = logicalPaths.size > 0 && typeof taro.navigateTo === 'function' && typeof taro.getCurrentPages === 'function' && taro.canIUse?.('navigateTo.object.events') === true;
  let queue: Promise<void> = Promise.resolve();
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Navigation provider was disposed'); };
  const unsupported = (method: string): never => { throw new MizarError('UNSUPPORTED', `Taro.${method} is absent`); };
  const notifyPageUnload = (key: string) => {
    // Some SDKs still expose the unloading object briefly. A known retired
    // owner must not become an opener again during that window.
    try { for (const page of taro.getCurrentPages?.() ?? []) if (keys.get(page) === key) retiredPages.add(page); } catch { /* Channel release must not depend on a healthy SDK during teardown. */ }
    guards.delete(key); handlers.delete(key); channelOwners.delete(key); channels.releasePage(key);
    if (pendingPage && (pendingPage.originKey === key || pendingPage.targetKey === key || pendingPage.candidateKey === key)) pendingPage.fail(new MizarError('CANCELLED', 'Scoped navigation page was unloaded'));
  };
  const nativePages = () => { active(); if (!taro.getCurrentPages) return unsupported('getCurrentPages'); return taro.getCurrentPages(); };
  const getNativePageKey = (page: object) => {
    if (!page || typeof page !== 'object' || retiredPages.has(page) || !nativePages().includes(page as never)) throw new MizarError('NAVIGATION_ERROR', 'Page owner is not an actual live native page');
    let key = keys.get(page); if (!key) { key = `taro-page-${++sequence}`; keys.set(page, key); } return key;
  };
  function getCurrentPages(): PageInfo[] {
    active(); if (!taro.getCurrentPages) return unsupported('getCurrentPages');
    const pages = taro.getCurrentPages().map(page => {
      let key = keys.get(page); if (!key) { key = `taro-page-${++sequence}`; keys.set(page, key); }
      const native = page as unknown as { route?: string; __route__?: string; $taroPath?: string; options?: Record<string, unknown>; $taroParams?: Record<string, unknown> };
      const physical = `/${native.route ?? native.__route__ ?? native.$taroPath?.split('?')[0] ?? ''}`.replace(/^\/+/g, '/');
      const path = physicalPaths.get(physical) ?? physical;
      const query = normalizeTaroPageQuery(native.options ?? native.$taroParams);
      const search = Object.entries(query).map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`).join('&');
      return { key, path, url: `${path}${search ? `?${search}` : ''}`, query };
    });
    const alive = new Set(pages.map(page => page.key));
    const current = last(pages), previousIndex = current ? observedStack.indexOf(current.key) : -1;
    // 只有原生栈真正退回既有页面才解锁；普通 show、请求成功和固定超时均不是返回凭据。
    if (current && previousIndex >= 0 && previousIndex < observedStack.length - 1
      && pages.length === previousIndex + 1 && pages.every((page, index) => page.key === observedStack[index])) sourceLocks.restore(current.key);
    observedStack = pages.map(page => page.key);
    sourceLocks.retain(alive);
    for (const key of [...guards.keys(), ...handlers.keys(), ...channelOwners]) if (!alive.has(key)) notifyPageUnload(key);
    return pages;
  }
  const register = <T>(map: Map<string, Set<T>>, handler: T, pageKey?: string) => {
    active(); const pages = getCurrentPages(); const key = pageKey ?? pages[pages.length - 1]?.key;
    if (!key || !pages.some(page => page.key === key)) throw new MizarError('NAVIGATION_ERROR', 'The navigation scope is not a current page');
    const values = map.get(key) ?? new Set<T>(); values.add(handler); map.set(key, values);
    return () => { values.delete(handler); if (!values.size) map.delete(key); };
  };
  const serialize = <T>(work: () => Promise<T>): Promise<T> => { const next = queue.then(() => { active(); if (managedSDKPending) throw new MizarError('NAVIGATION_ERROR', 'A prior native navigation is still settling'); return work(); }); queue = next.then(() => undefined, () => undefined); return next; };
  const assertSource = (source: SourceNavigation) => {
    active();
    const current = source.origin ? last(getCurrentPages()) : undefined;
    if (source.lease && !sourceLocks.isCurrent(source.lease)) throw new MizarError('CANCELLED', '来源页面的本次跳转已失效');
    if (source.origin && current?.key !== source.origin.key) throw new MizarError('NAVIGATION_ERROR', 'The source page is no longer active');
  };
  const fromSource = async <T>(sourceKey: string | undefined, work: (source: SourceNavigation) => Promise<T>): Promise<T> => {
    active();
    const origin = taro.getCurrentPages ? last(getCurrentPages()) : undefined;
    if (sourceKey !== undefined && sourceKey !== origin?.key) throw new MizarError('NAVIGATION_ERROR', 'The source page is no longer active');
    // 在进入串行队列之前抢锁，A 的后续点击不能排队变成 B/C/D 的导航。
    const lease = origin ? sourceLocks.acquire(origin.key) : null;
    if (origin && !lease) throw new MizarError('CANCELLED', '来源页面已有跳转，返回该页面后才能再次跳转');
    const source: SourceNavigation = { origin, lease, nativePending: false, nativeCommitted: false };
    try { return await serialize(async () => { assertSource(source); return work(source); }); }
    catch (error) { if (lease && !source.nativePending && !source.nativeCommitted) sourceLocks.cancel(lease); throw error; }
  };
  const targetPage = (url: string): PageInfo => {
    const question = url.indexOf('?'), path = question < 0 ? url : url.slice(0, question), search = question < 0 ? '' : url.slice(question + 1); const query: Record<string, string> = {};
    for (const pair of search.split('&').filter(Boolean)) {
      const equal = pair.indexOf('='), name = decodeURIComponent(equal < 0 ? pair : pair.slice(0, equal));
      Object.defineProperty(query, name, { value: decodeURIComponent(equal < 0 ? '' : pair.slice(equal + 1)), enumerable: true, writable: true, configurable: true });
    }
    return { key: '', path, url, query };
  };
  const navigate = (action: 'navigateTo' | 'redirectTo' | 'reLaunch', input: NavigateToOptions) => {
    const options = { ...input };
    return fromSource(options.sourceKey, async source => {
      const pages = taro.getCurrentPages ? getCurrentPages() : []; const from = pages[pages.length - 1];
      const to = targetPage(options.url);
      if (action === 'navigateTo') {
        const plan = planRouteStackNavigation(pages, to, policies.get(to.path));
        if (plan.type === 'noop') {
          // 没有离开原实例，不保留一次根本没有提交的导航锁。
          if (source.lease) sourceLocks.cancel(source.lease);
          return;
        }
        if (plan.type === 'reuse') {
          if (!taro.navigateBack) return unsupported('navigateBack');
          const target = pages[plan.index]!, delta = pages.length - 1 - plan.index;
          for (const page of pages.slice(plan.index + 1).reverse()) for (const guard of guards.get(page.key) ?? []) {
            if (await guard({ action: 'navigateBack', from: from ?? page, to: target, delta }) === false) throw new MizarError('CANCELLED', 'Navigation was cancelled by a leave guard');
            assertSource(source);
          }
          source.nativePending = true;
          try { await taro.navigateBack({ delta }); source.nativeCommitted = true; }
          finally { source.nativePending = false; }
          for (const page of pages.slice(plan.index + 1)) notifyPageUnload(page.key);
          const current = last(getCurrentPages());
          if (current?.key !== target.key) throw new MizarError('NAVIGATION_ERROR', 'The platform did not return to the existing page instance');
          return;
        }
        if (plan.type === 'replace') {
          // 微信公开 API 不能原子替换深栈。不能先返回再 redirect，失败后让用户丢失原栈。
          if (plan.index !== pages.length - 1) throw new MizarError('UNSUPPORTED', 'WeChat cannot atomically replace a different-identity page below the current page');
          if (!taro.redirectTo) return unsupported('redirectTo');
          if (from) for (const guard of guards.get(from.key) ?? []) {
            if (await guard({ action: 'redirectTo', from, to }) === false) throw new MizarError('CANCELLED', 'Navigation was cancelled by a leave guard');
            assertSource(source);
          }
          source.nativePending = true;
          try { await taro.redirectTo({ url: physicalUrl(options.url) }); source.nativeCommitted = true; }
          finally { source.nativePending = false; }
          if (from) notifyPageUnload(from.key);
          getCurrentPages();
          return;
        }
      }
      const method = taro[action]; if (!method) return unsupported(action);
      if (from) for (const guard of guards.get(from.key) ?? []) { if (await guard({ action, from, to }) === false) throw new MizarError('CANCELLED', 'Navigation was cancelled by a leave guard'); assertSource(source); }
      await method.call(taro, { url: physicalUrl(options.url) });
      if (action === 'redirectTo' && from) notifyPageUnload(from.key);
      if (action === 'reLaunch') { for (const page of pages) notifyPageUnload(page.key); guards.clear(); handlers.clear(); }
      if (taro.getCurrentPages) getCurrentPages();
    });
  };
  const sameQuery = (first: Record<string, string>, second: Record<string, string>) => {
    const names = Object.keys(first); return names.length === Object.keys(second).length && names.every(name => Object.prototype.hasOwnProperty.call(second, name) && first[name] === second[name]);
  };
  function matches(record: PendingPage, page: object, logicalPath: string): string | null {
    if (record.closed || retiredPages.has(page) || !nativePages().includes(page as never) || loadedPages.has(page)) return null;
    const pages = getCurrentPages(), current = last(pages);
    if (!current || current.path !== logicalPath || current.path !== record.expected.path || pages.length !== record.prefix.length + 1
      || !record.prefix.every((key, index) => pages[index]?.key === key) || !sameQuery(current.query, record.expected.query)
      || keys.get(page) !== current.key || record.prefix.includes(current.key)) return null;
    return current.key;
  }
  function detach(record: PendingPage) {
    for (const channel of record.nativeChannels) { try { channel.off?.(record.name, record.handler); } catch {} } record.nativeChannels.clear();
  }
  function notifyPageLoad(page: object, logicalPath: string) {
    getNativePageKey(page);
    const record = pendingPage, key = record ? matches(record, page, logicalPath) : null;
    if (record && key) {
      const getChannel = (page as { getOpenerEventChannel?: () => NativeChannel }).getOpenerEventChannel;
      if (typeof getChannel === 'function') {
        try {
          // The private SDK handler, not matching route text or an SDK id,
          // establishes correlation. External same-URL pages have no handler.
          const channel = getChannel.call(page);
          if (channel && typeof channel.emit === 'function' && typeof channel.off === 'function') {
            record.nativeChannels.add(channel); record.candidate = page; record.candidateKey = key; record.probing = true;
            try { channel.emit(record.name, { pageKey: key }); } finally { record.probing = false; }
            if (!record.attached) { record.candidate = undefined; record.candidateKey = undefined; }
          }
        } catch { record.probing = false; record.candidate = undefined; record.candidateKey = undefined; }
      }
    }
    // A non-managed page is never made to await a foreign or missing handshake.
    // Async/late probes cannot attach after its public load hooks have run.
    loadedPages.add(page);
  }
  async function openPage(input: OpenPageOptions): Promise<OpenPageResult> {
    const options = normalizeOpenPageOptions(input);
    if (!options.sourceKey) throw new MizarError('INVALID_ARGUMENT', 'Scoped native navigation requires its explicit page owner');
    return fromSource(options.sourceKey, async source => {
      const pages = getCurrentPages(), origin = last(pages), expected = targetPage(options.url);
      if (!origin || origin.key !== options.sourceKey || !logicalPaths.has(expected.path)
        || nativePages().some(page => keys.get(page) === origin.key && retiredPages.has(page))) throw new MizarError('NAVIGATION_ERROR', 'Scoped navigation requires an active source and configured destination');
      const pair = channels.prepare(origin.key);
      if (options.events) for (const [name, listener] of Object.entries(options.events)) pair.opener.on(name, listener);
      let reject!: (error: MizarError) => void, resolve!: () => void;
      const cancelled = new Promise<never>((_, fail) => { reject = fail; }); void cancelled.catch(() => {});
      const bound = new Promise<void>(done => { resolve = done; });
      const record: PendingPage = { pair, originKey: origin.key, prefix: pages.map(page => page.key), expected,
        name: `mizar-private-bind-${Date.now().toString(36)}-${++channelSequence}`,
        probing: false, attached: false, closed: false, nativeChannels: new Set(), resolve,
        fail(error) { if (record.closed) return; record.closed = true; pair.close(); detach(record); reject(error); },
        handler(value) {
          if (record.closed || disposed || !record.probing || !record.candidate || record.attached) return;
          let payload: Record<string, unknown>; try { payload = sandboxFields(value, ['pageKey']); } catch { return; }
          if (Object.keys(payload).length !== 1 || payload.pageKey !== record.candidateKey || matches(record, record.candidate, expected.path) !== payload.pageKey) return;
          channels.attach(pair, record.candidateKey!); record.targetKey = record.candidateKey; record.attached = true;
          channelOwners.add(record.originKey); channelOwners.add(record.targetKey!); record.resolve();
        },
      };
      pendingPage = record;
      const timer = setTimeout(() => record.fail(new MizarError('TIMEOUT', 'Scoped native navigation did not mount its owned destination')), 5000);
      const work = async () => {
        for (const guard of guards.get(origin.key) ?? []) {
          if (await guard({ action: 'navigateTo', from: origin, to: expected }) === false) throw new MizarError('CANCELLED', 'Navigation was cancelled by a leave guard');
          assertSource(source); if (record.closed) throw new MizarError('CANCELLED', 'Scoped navigation ended');
        }
        if (last(getCurrentPages())?.key !== origin.key) throw new MizarError('CANCELLED', 'Scoped navigation source is no longer active');
        if (record.closed) throw new MizarError('CANCELLED', 'Scoped navigation ended');
        managedSDKPending = true; source.nativePending = true;
        try {
          const response = await taro.navigateTo!({ url: physicalUrl(options.url), events: { [record.name]: record.handler } }).catch(error => {
            // 只有原生调用本身失败才表示没有提交；握手错误不代表页面跳转已被撤销。
            if (source.lease) sourceLocks.cancel(source.lease);
            throw error;
          });
          source.nativeCommitted = true;
          const channel = (response as { eventChannel?: NativeChannel })?.eventChannel;
          if (!channel || typeof channel.emit !== 'function' || typeof channel.off !== 'function') throw new MizarError('UNSUPPORTED', 'Native navigation did not return a releasable page channel');
          record.nativeChannels.add(channel);
          if (record.closed) { detach(record); throw new MizarError('CANCELLED', 'Scoped navigation ended'); }
        } finally { managedSDKPending = false; source.nativePending = false; }
        active();
        // SDK success alone does not establish a mounted managed page.
        await Promise.race([bound, cancelled]);
        if (!record.attached) throw new MizarError('UNSUPPORTED', 'The native destination did not confirm a synchronous owned page channel');
        if (record.closed || last(getCurrentPages())?.key !== record.targetKey) throw new MizarError('CANCELLED', 'Scoped navigation target was retired');
        return { eventChannel: pair.opener };
      };
      try { return await Promise.race([work(), cancelled]); }
      catch (error) { record.fail(error instanceof MizarError ? error : new MizarError('NAVIGATION_ERROR', 'Native scoped navigation failed')); throw error; }
      finally { clearTimeout(timer); detach(record); if (pendingPage === record) pendingPage = undefined; }
    });
  }
  return {
    ...(channelAvailable ? { openPage,
      getOpenerEventChannel(input = {}) {
        active(); let value: Record<string, unknown>; try { value = sandboxFields(input, ['pageKey']); } catch { throw new MizarError('INVALID_ARGUMENT', 'Expected an explicit page owner'); }
        if (typeof value.pageKey !== 'string' || !getCurrentPages().some(page => page.key === value.pageKey)
          || nativePages().some(page => keys.get(page) === value.pageKey && retiredPages.has(page))) throw new MizarError('NAVIGATION_ERROR', 'Opener channel scope is not a live native page');
        return channels.getOpenerEventChannel(value.pageKey);
      },
    } : {}),
    returnToTabHost: input => fromSource(input.sourceKey, async source => {
      const path = tabHostRoute(input.url); if (logicalPaths.size && !logicalPaths.has(path)) throw new MizarError('NAVIGATION_ERROR', 'Custom tab route is not configured');
      const pages = getCurrentPages(), from = last(pages); let index = -1; for (let cursor = 0; cursor < pages.length; cursor++) if (pages[cursor]!.path === path) index = cursor;
      const to = index < 0 ? targetPage(path) : pages[index]!;
      const leaving = index < 0 ? [...pages].reverse() : [...pages.slice(index + 1).reverse(), to];
      for (const page of leaving) for (const guard of guards.get(page.key) ?? []) { if (await guard({ action: 'switchTab', from: from ?? page, to }) === false) throw new MizarError('CANCELLED', 'Custom tab navigation was cancelled by a leave guard'); assertSource(source); }
      if (index < 0) { if (!taro.reLaunch) return unsupported('reLaunch'); await taro.reLaunch({ url: physicalUrl(path) }); for (const page of pages) notifyPageUnload(page.key); }
      else if (index < pages.length - 1) { if (!taro.navigateBack) return unsupported('navigateBack'); await taro.navigateBack({ delta: pages.length - 1 - index }); for (const page of pages.slice(index + 1)) notifyPageUnload(page.key); }
      active(); const current = last(getCurrentPages()); if (current?.path !== path) throw new MizarError('NAVIGATION_ERROR', 'The platform did not activate the requested custom tab route');
      // 同页切换自定义标签并未离开页面，不能永久封住该宿主的下一次导航。
      if (current.key === source.origin?.key && source.lease) sourceLocks.cancel(source.lease);
    }),
    navigateTo: options => navigate('navigateTo', options), redirectTo: options => navigate('redirectTo', options), reLaunch: options => navigate('reLaunch', options),
    navigateBack: input => {
      const { delta } = input, current = taro.getCurrentPages ? last(getCurrentPages()) : undefined;
      const sourceKey = input.sourceKey ?? current?.key;
      // 排队和异步守卫期间即使返回了同一个页面实例，也不能继续执行上一轮激活的返回动作。
      const generation = sourceKey === undefined ? undefined : sourceLocks.generation(sourceKey);
      return serialize(async () => {
        if (!taro.navigateBack) return unsupported('navigateBack');
        const pages = taro.getCurrentPages ? getCurrentPages() : []; const from = pages[pages.length - 1];
        const assertBackSource = () => {
          active();
          if (sourceKey !== undefined && (sourceKey !== last(getCurrentPages())?.key || sourceLocks.generation(sourceKey) !== generation)) {
            throw new MizarError('CANCELLED', '返回操作的来源页面已变化');
          }
        };
        assertBackSource();
        if (from) {
          for (const handler of [...handlers.get(from.key) ?? []].reverse()) { const handled = await handler(); assertBackSource(); if (handled) return; }
          const to = pages[Math.max(0, pages.length - 1 - delta)] ?? null;
          for (const guard of guards.get(from.key) ?? []) { if (await guard({ action: 'navigateBack', from, to, delta }) === false) throw new MizarError('CANCELLED', 'Navigation was cancelled by a leave guard'); assertBackSource(); }
        }
        await taro.navigateBack({ delta });
        for (const page of pages.slice(Math.max(1, pages.length - delta))) notifyPageUnload(page.key);
        if (taro.getCurrentPages) getCurrentPages();
      });
    },
    getCurrentPages,
    getSourceGeneration(key) { return getCurrentPages().some(page => page.key === key) ? sourceLocks.generation(key) : undefined; },
    getNativePageKey, notifyPageLoad,
    notifyPageShow(page) { getNativePageKey(page); getCurrentPages(); },
    addLeaveGuard: (guard, pageKey) => register(guards, guard, pageKey), addBackHandler: (handler, pageKey) => register(handlers, handler, pageKey),
    notifyPageUnload,
    dispose() { if (disposed) return; disposed = true; pendingPage?.fail(new MizarError('CANCELLED', 'Scoped navigation provider was disposed')); channels.dispose(); channelOwners.clear(); guards.clear(); handlers.clear(); sourceLocks.clear(); observedStack = []; },
  };
}
