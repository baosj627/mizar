import { MizarError } from '../../core/src/errors.ts';
import type { NavigationProvider, NavigateToOptions, NavigationAction, NavigationGuard, NavigationGuardContext, NavigationBackHandler, PageInfo, WindowInfo } from '../../core/src/types.ts';
import { createPageContext } from '../../vue/src/page-context-core.ts';
import type { PageContext, PageQuery } from '../../vue/src/page-context-core.ts';
import type { Component } from '@mizar/vue';
import { resolvePaneLayout } from './pane-layout.ts';
import type { PaneFrame, PaneLayout, PaneOptions } from './pane-layout.ts';
import { createDockTabHistory } from './dock-tab-history.ts';
import { createEventChannelRegistry, normalizeOpenPageOptions } from '../../core/src/event-channel.ts';
import type { EventChannelNavigationPort, OpenPageOptions, OpenPageResult } from '../../core/src/event-channel.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { tabHostRoute } from '../../core/src/tab-host.ts';
import type { TabHostNavigationPort } from '../../core/src/tab-host.ts';
import { createPageResourceCache } from './page-resource-cache.ts';
import type { PageResourceRoute } from './page-resource-cache.ts';
import { createShellPageTransitions } from './page-transitions.ts';
import type { ShellPageTransitions } from './page-transitions.ts';
import type { NavigationDiagnostic } from '../../core/src/runtime-diagnostics.ts';
import { applySharedPresentation, planRouteMotion } from './route-motion.ts';
import { createRouteBackGesture, type RouteBackGestureEvent } from './route-back-gesture.ts';
import type { RouteBackPreview, RouteMotion } from './route-motion.ts';
import { sameWindowInfo, sameTrailingBarRegion, sameTopBarRegion, sameWindowOcclusions } from './window.ts';
import { copyWindowInfo } from '../../core/src/window-geometry.ts';
import { createNavigationSourceLock } from '../../core/src/navigation-source-lock.ts';
import { normalizeRouteStackPolicy, planRouteStackNavigation } from '../../core/src/route-stack-policy.ts';
import type { RouteStackPolicy } from '../../core/src/route-stack-policy.ts';

export interface ShellRoute extends PageResourceRoute { title?: string; pane?: 'auto' | 'single' | 'detail'; stack?: RouteStackPolicy }
export interface ShellEntry { id: string; url: string; path: string; query: PageQuery; context: PageContext; component: Component; sourceKey?: string; pane: 'auto' | 'single' | 'detail' }
export type { RouteBackGestureEvent } from './route-back-gesture.ts';
export interface ShellSnapshot { stack: readonly ShellEntry[]; renderEntries: readonly ShellEntry[]; current: ShellEntry; layout: PaneLayout; routeMotion: RouteMotion | null; backPreview: RouteBackPreview | null; canPreviewBack: boolean; routeAndroidPresentation: boolean }
export type ShellSharedPresenter = (motion: RouteMotion, from: ShellEntry, to: ShellEntry) => boolean;
export interface ShellNavigation {
  readonly provider: NavigationProvider & EventChannelNavigationPort & TabHostNavigationPort;
  readonly current: ShellEntry;
  readonly routes: readonly ShellRoute[];
  readonly transitions: ShellPageTransitions;
  subscribe(listener: (snapshot: ShellSnapshot) => void): () => void;
  getSnapshot(): ShellSnapshot;
  setWindowInfo(info: WindowInfo, presentation?: { rail: number; openingSplit: boolean }): void;
  /** 由窗口唯一的侧栏宿主设置；不改变路由、页面栈或分栏所有权。 */
  setTrailingDockWidth(width: number): void;
  /** 仅供窗口的常驻 Dock：守卫通过后原子交换页栈，不改变公共 mz.switchTab 的返回宿主契约。 */
  switchDockBranch?(hostKey: string, fromTab: string, toTab: string, origin: string, valid: () => boolean, select: () => void): void | Promise<void>;
  /** 角色菜单重挂、TabHost 移除时，只释放该宿主拥有的暂存分支。 */
  releaseDockBranches?(hostKey: string): void;
  setForeground(visible: boolean): void;
  /** Framework renderer binding, never a business navigation/animation receipt. */
  bindRouteMotionRenderer(): () => void;
  /** 窗口级共享元素宿主，注册后仅在普通进退栈时同步询问；返回 true 时页面原地淡入淡出。 */
  registerSharedPresenter(present: ShellSharedPresenter): () => void;
  setRouteReducedMotion(reduced: boolean): void;
  setRouteAndroidPresentation(enabled: boolean): void;
  runRouteMotion(sequence: number): void;
  startRouteMotion(sequence: number): boolean;
  acknowledgeRouteMotion(sequence: number): void;
  finishRouteMotion(sequence: number): void;
  isRouteContentMounted(id: string): boolean;
  contentMounted(id: string): void;
  /** Native bootstrap-only presentation. A commit still uses the public back pipeline. */
  handleBackGesture(event: RouteBackGestureEvent, performBack: () => void | Promise<void>): Promise<void>;
  /** Bootstrap overlay binding. Back still dispatches; only page movement is withheld. */
  setBackPreviewBlocked(blocked: boolean): void;
  /** Bootstrap-only restore. Never reuse old runtime page keys or components. */
  restoreStack(entries: readonly { url: string; pane?: 'auto' | 'single' | 'detail' }[]): void;
  canApplyBundle(): boolean;
  ready(id?: string): void;
}

export function parseRoute(url: string): { path: string; query: PageQuery } {
  if (typeof url !== 'string') throw new MizarError('NAVIGATION_ERROR', 'Route URL must be a string');
  const separator = url.indexOf('?');
  const path = separator < 0 ? url : url.slice(0, separator);
  const search = separator < 0 ? '' : url.slice(separator + 1);
  if (!path?.startsWith('/') || path.startsWith('//') || url.includes('#')) throw new MizarError('NAVIGATION_ERROR', 'Routes must be absolute application paths');
  const query: PageQuery = Object.create(null);
  try {
    for (const pair of search.split('&')) {
      if (!pair) continue;
      const split = pair.indexOf('=');
      const key = split < 0 ? pair : pair.slice(0, split);
      const value = split < 0 ? '' : pair.slice(split + 1);
      query[decodeURIComponent(key.replace(/\+/g, ' '))] = decodeURIComponent(value.replace(/\+/g, ' '));
    }
  } catch (cause) { throw new MizarError('NAVIGATION_ERROR', 'Route parameters are not valid URL encoding', { cause }); }
  return { path, query: { ...query } };
}

export function createShellNavigation(options: { routes: readonly ShellRoute[]; initialUrl?: string; panes?: PaneOptions; maxDepth?: number; hostPlatform?: () => string }): ShellNavigation {
  if (!options.routes.length) throw new MizarError('INVALID_ARGUMENT', 'At least one route must be configured');
  const routes = new Map(options.routes.map(route => {
    const descriptor = Object.getOwnPropertyDescriptor(route, 'stack');
    if (descriptor && !('value' in descriptor)) throw new MizarError('INVALID_ARGUMENT', 'Page stack policy must be an accessor-free value');
    return [route.path, { ...route, stack: normalizeRouteStackPolicy(descriptor?.value) }] as const;
  }));
  if (routes.size !== options.routes.length) throw new MizarError('INVALID_ARGUMENT', 'Route paths must be unique');
  const maxDepth = options.maxDepth ?? 50;
  if (!Number.isInteger(maxDepth) || maxDepth < 1) throw new MizarError('INVALID_ARGUMENT', 'maxDepth must be a positive integer');
  let sequence = 0;
  let disposed = false;
  let pending = false;
  let pendingOwner: symbol | undefined;
  const sourceLocks = createNavigationSourceLock();
  let dockHistory: ReturnType<typeof createDockTabHistory<ShellEntry, string>> | undefined, dockOwner: string | undefined;
  const dockFrames = new Map<string, PaneFrame>();
  let foreground = true;
  let windowInfo: WindowInfo | null = null;
  let openingSplit = false;
  let trailingBarWidth = 0;
  let routeMotion: RouteMotion | null = null, motionSequence = 0, motionRenderers = 0, reducedMotion = false;
  let sharedPresenter: ShellSharedPresenter | undefined;
  let routeAndroidPresentation = false, nativeStartedSequence: number | undefined, nativeClockAcknowledged = false;
  const mountedContents = new Set<string>();
  const androidRenderRecoveryTimeout = 10_000;
  let motionTimer: ReturnType<typeof setTimeout> | undefined, retiring: ShellEntry[] = [], collecting = false;
  let backPreviewBlocked = false;
  const listeners = new Set<(snapshot: ShellSnapshot) => void>();
  const diagnosticListeners = new Set<(event: NavigationDiagnostic) => void>();
  function diagnostic(event: NavigationDiagnostic) {
    if (disposed) return;
    for (const listener of [...diagnosticListeners]) { if (disposed) break; if (diagnosticListeners.has(listener)) { try { listener(event); } catch {} } }
  }
  const guards = new Map<string, Set<NavigationGuard>>();
  const backs = new Map<string, Set<NavigationBackHandler>>();
  const backOrder = new Map<string, Map<NavigationBackHandler, number>>();
  const channels = createEventChannelRegistry();
  let backSequence = 0;
  const resources = createPageResourceCache(options.routes, path => !!(stack?.some(entry => entry.path === path) || dockHistory?.parkedEntries.value.some(entry => entry.path === path)));
  const pageTransitions = createShellPageTransitions();
  function makeEntry(input: NavigateToOptions, sourceKey?: string, resolved?: Component): ShellEntry {
    const { path, query } = parseRoute(input.url);
    const route = routes.get(path);
    if (!route) { diagnostic({ kind: 'pageNotFound', path }); throw new MizarError('NAVIGATION_ERROR', `Unknown route: ${path}`); }
    const pane = input.pane ?? route.pane ?? 'auto';
    if (!['auto', 'single', 'detail'].includes(pane)) throw new MizarError('INVALID_ARGUMENT', 'Unknown pane policy');
    const component = resolved ?? resources.peek(path);
    if (!component) throw new MizarError('NAVIGATION_ERROR', 'The initial/restored route needs an already resolved page component');
    const id = `page:${++sequence}`;
    return { id, path, url: input.url, query, sourceKey, pane, component, context: createPageContext({ key: id, path, url: input.url, query, onError(error, event) { diagnostic({ kind: 'error', error, info: 'page-lifecycle:' + event }); console.error(`[Mizar] ${path} ${event} lifecycle handler failed`, error); } }) };
  }
  const stack = [makeEntry({ url: options.initialUrl ?? options.routes[0].path })];
  const current = () => stack[stack.length - 1];
  const pageInfo = (entry: ShellEntry): PageInfo => ({ key: entry.id, path: entry.path, url: entry.url, query: { ...entry.query } });
  function active(preserveBackGesture = false) {
    if (disposed) throw new MizarError('CANCELLED', 'The page shell has been disposed');
    if (pending) throw new MizarError('NAVIGATION_ERROR', 'A navigation guard is still pending');
    if (!preserveBackGesture && back.active) { back.reset(); notify(false); }
  }
  function beginPending() { const owner = Symbol(); pendingOwner = owner; pending = true; return owner; }
  function endPending(owner: symbol) { if (pendingOwner !== owner) return; pendingOwner = undefined; pending = false; }
  function withSource<T>(origin: ShellEntry, work: (accept: () => void) => T): T {
    const lease = sourceLocks.acquire(origin.id);
    if (!lease) throw new MizarError('NAVIGATION_ERROR', '来源页面已发起跳转，当前不能重复操作', { operation: 'navigation.source-locked' });
    let committed = false;
    const accept = () => {
      if (disposed || !layout().visibleKeys.includes(origin.id) || !sourceLocks.isCurrent(lease)) throw new MizarError('CANCELLED', '来源页面的本次跳转已失效');
      // 必须在目标页 load/show 之前确认归属；目标页可以独立发起下一次跳转。
      sourceLocks.commit(lease); committed = true;
    };
    const releaseUncommitted = () => { if (!committed) sourceLocks.cancel(lease); };
    try {
      const result = work(accept);
      if (result instanceof Promise) return result.finally(releaseUncommitted) as T;
      releaseUncommitted(); return result;
    } catch (error) { releaseUncommitted(); throw error; }
  }
  function withEntry<T>(input: NavigateToOptions, sourceKey: string | undefined, work: (entry: ShellEntry) => T): T | Promise<Awaited<T>> {
    const snapshot = { ...input }, { path } = parseRoute(snapshot.url), route = routes.get(path);
    if (!route) { diagnostic({ kind: 'pageNotFound', path }); throw new MizarError('NAVIGATION_ERROR', 'Page resource is not a configured application route'); }
    if (!['auto', 'single', 'detail'].includes(snapshot.pane ?? route.pane ?? 'auto')) throw new MizarError('INVALID_ARGUMENT', 'Unknown pane policy');
    const loaded = resources.resolve(path);
    if (!(loaded instanceof Promise)) return work(makeEntry(snapshot, sourceKey, loaded));
    const owner = beginPending();
    return loaded.then(component => {
      if (disposed) throw new MizarError('CANCELLED', 'The page shell was disposed while resources loaded');
      endPending(owner); return work(makeEntry(snapshot, sourceKey, component));
    }).finally(() => { endPending(owner); }) as Promise<Awaited<T>>;
  }
  let cachedLayout: PaneLayout | undefined, layoutEntries: ShellEntry[] = [];
  function layout() {
    if (cachedLayout && cachedLayout.window === windowInfo && layoutEntries.length === stack.length && layoutEntries.every((entry, index) => entry === stack[index])) return cachedLayout;
    const next = resolvePaneLayout(stack, windowInfo, options.panes, trailingBarWidth, openingSplit);
    // Presentation phases must not invalidate the responsive context of every
    // retained page. Reuse geometry even when an unrelated route was added.
    for (const [key, frame] of Object.entries(next.frames)) {
      const previous = cachedLayout?.frames[key];
      if (previous && previous.left === frame.left && previous.top === frame.top && previous.width === frame.width && previous.height === frame.height) next.frames[key] = previous;
    }
    cachedLayout = next; layoutEntries = [...stack]; return next;
  }
  function canPreviewBack() {
    return !disposed && foreground && !pending && !backPreviewBlocked && !guards.get(current().id)?.size
      && !layout().visibleKeys.some(key => backs.get(key)?.size);
  }
  function snapshot(): ShellSnapshot {
    const pane = layout(), parked = dockHistory?.parkedEntries.value ?? [];
    const frames = dockFrames.size ? { ...pane, frames: { ...Object.fromEntries(dockFrames), ...pane.frames } } : pane;
    const renderEntries = [...stack, ...retiring.filter(entry => !stack.includes(entry))];
    // 暂存表不是另一棵渲染树。稳定的节点次序也避免原生滚动视图因被物理搬动而重置位置。
    if (parked.length) renderEntries.push(...parked);
    if (dockHistory) renderEntries.sort((a, b) => Number(a.id.slice(5)) - Number(b.id.slice(5)));
    return { stack: [...stack], renderEntries, current: current(),
      layout: frames, routeMotion, backPreview: back.preview, canPreviewBack: canPreviewBack(), routeAndroidPresentation };
  }
  function syncVisibility() {
    const visible = new Set(foreground ? layout().visibleKeys : []);
    for (const entry of stack) {
      // 逻辑导航一经提交就派发目标页 show，让请求立即开始；动画仍只负责呈现。
      entry.context.emit(visible.has(entry.id) ? 'show' : 'hide');
    }
  }
  let presentedMaster: string | undefined;
  function syncPaneSource() {
    const pane = layout();
    const master = pane.dual ? pane.visibleKeys[0] : undefined;
    // 收起或更换左栏后，旧的异步点击不能在再次展开时跳出页面。
    if (presentedMaster && presentedMaster !== master && !pane.visibleKeys.includes(presentedMaster)
      && stack.some(entry => entry.id === presentedMaster)) sourceLocks.restore(presentedMaster);
    // 隐藏期间发起并滞留在 API 拦截器的动作不属于重新展开后的激活代次。
    if (master && master !== presentedMaster && !sourceLocks.isLocked(master)) sourceLocks.restore(master);
    presentedMaster = master;
    // 仅当右侧转场完成才重新开放仍可见的左栏。守卫和懒加载持有的锁不可提前释放。
    if (foreground && master && !routeMotion) sourceLocks.restoreCommitted(master);
  }
  function notify(visibilityChanged = true) {
    if (!collecting) syncPaneSource();
    if (collecting && routeAndroidPresentation) return;
    if (visibilityChanged) syncVisibility();
    if (collecting) return;
    const value = snapshot(); for (const listener of [...listeners]) listener(value);
  }
  function clearRouteMotion() {
    if (motionTimer !== undefined) clearTimeout(motionTimer);
    motionTimer = undefined; routeMotion = null; retiring = []; nativeStartedSequence = undefined; nativeClockAcknowledged = false;
  }
  const back = createRouteBackGesture({
    currentKey: () => current().id,
    disposed: () => disposed,
    // 已弹出确认框时仍需允许系统返回关闭该弹层，不能发起第二次路由跳转。
    canStart: () => foreground && (!pending || backPreviewBlocked),
    canPreview: canPreviewBack,
    ready: () => !reducedMotion && motionRenderers > 0 && !routeMotion,
    layout() {
      const to = stack[stack.length - 2];
      if (!to) return null;
      return { toKey: to.id, before: layout(),
        after: resolvePaneLayout(stack.slice(0, -1), windowInfo, options.panes, trailingBarWidth, openingSplit) };
    },
    changed: () => notify(false),
  });
  function backInterceptionChanged() {
    if (!canPreviewBack()) back.suppress();
    notify(false);
  }
  function finishRouteMotion(sequence: number) {
    if (disposed || routeMotion?.sequence !== sequence) return;
    clearRouteMotion(); back.refresh(); notify(routeAndroidPresentation);
  }
  function commitRoute(action: NavigationAction, from: ShellEntry, to: ShellEntry | undefined, commit: () => void) {
    const before = layout();
    const previousMotion = routeMotion;
    const previousBackPreview = back.committedPreview;
    const previousEntries = [...stack, ...retiring];
    clearRouteMotion();
    back.reset();
    collecting = true;
    try { commit(); } catch (error) { collecting = false; notify(); throw error; } finally { collecting = false; }
    // Guards/lifecycle/channel attachment have already committed atomically.
    // This short presentation lease is not in getCurrentPages()/page resources.
    if (!disposed && foreground && motionRenderers && !reducedMotion && to && stack.includes(to)) {
      routeMotion = planRouteMotion(action, from.id, to.id, before, layout(), ++motionSequence, previousMotion, options.hostPlatform?.());
      if (routeMotion && !previousMotion) {
        routeMotion = applySharedPresentation(routeMotion, from, to, sharedPresenter, previousBackPreview);
      }
      if (routeMotion) {
        const retained = new Set([from.id, ...routeMotion.carryKeys]);
        retiring = [...new Set(previousEntries)].filter(entry => !stack.includes(entry) && retained.has(entry.id));
        const sequence = routeMotion.sequence;
        // Missing renderer flush/event only drops decoration; it must never
        // keep retired owners alive indefinitely or block a future navigation.
        motionTimer = setTimeout(() => finishRouteMotion(sequence), routeAndroidPresentation ? androidRenderRecoveryTimeout : 500);
      }
    }
    notify();
  }
  function forgetDockBranches() {
    const parked = dockHistory?.parkedEntries.value ?? [];
    dockHistory?.clear(); dockHistory = undefined; dockOwner = undefined; dockFrames.clear();
    return parked;
  }
  function remove(entries: ShellEntry[]) {
    if (dockOwner && entries.some(entry => entry.id === dockOwner)) entries = [...entries, ...forgetDockBranches()];
    sourceLocks.retain([...stack.map(entry => entry.id), ...(dockHistory?.parkedEntries.value ?? []).map(entry => entry.id)]);
    for (const entry of entries) { mountedContents.delete(entry.id); channels.releasePage(entry.id); entry.context.emit('hide'); entry.context.emit('unload'); guards.delete(entry.id); backs.delete(entry.id); backOrder.delete(entry.id); }
  }
  function source(input: NavigateToOptions) {
    const entry = input.sourceKey ? stack.find(item => item.id === input.sourceKey) : current();
    if (!entry || !layout().visibleKeys.includes(entry.id)) throw new MizarError('NAVIGATION_ERROR', 'Navigation source is not a visible page');
    return entry;
  }
  function transition(action: NavigationAction, from: ShellEntry, to: ShellEntry | undefined, leaving: ShellEntry[], commit: () => void, delta?: number, presentationAction = action) {
    const callbacks = leaving.flatMap(entry => [...(guards.get(entry.id) ?? [])].reverse());
    // The most recently opened popup can belong to the left source pane.
    // Visible owners participate in LIFO order; hidden cached pages never do.
    const handlers = action === 'navigateBack' ? layout().visibleKeys
      .flatMap(key => [...(backs.get(key) ?? [])].map(handler => ({ handler, order: backOrder.get(key)?.get(handler) ?? 0 })))
      .sort((first, second) => second.order - first.order).map(entry => entry.handler) : [];
    const context: NavigationGuardContext = { action, from: pageInfo(from), to: to ? pageInfo(to) : null, ...(delta === undefined ? {} : { delta }) };
    if (!callbacks.length && !handlers.length) { commitRoute(presentationAction, from, to, commit); return; }
    const owner = beginPending(); backInterceptionChanged();
    return (async () => {
      try {
        for (const handler of handlers) { const consumed = await handler(); if (disposed) throw new MizarError('CANCELLED', 'The page shell has been disposed'); if (consumed) return; }
        for (const guard of callbacks) {
          if (await guard({ ...context, from: { ...context.from, query: { ...context.from.query } }, to: context.to ? { ...context.to, query: { ...context.to.query } } : null }) === false) throw new MizarError('CANCELLED', 'Navigation was cancelled by a leave guard');
          if (disposed) throw new MizarError('CANCELLED', 'The page shell has been disposed');
        }
        if (disposed) throw new MizarError('CANCELLED', 'The page shell has been disposed');
        endPending(owner);
        commitRoute(presentationAction, from, to, commit);
      } finally { endPending(owner); if (!disposed) backInterceptionChanged(); }
    })();
  }
  function register<T>(registry: Map<string, Set<T>>, callback: T, pageKey = current().id) {
    if (disposed) throw new MizarError('CANCELLED', 'The page shell has been disposed');
    if (typeof callback !== 'function' || !stack.some(entry => entry.id === pageKey)) throw new MizarError('INVALID_ARGUMENT', 'A live page and callback are required');
    let set = registry.get(pageKey);
    if (!set) { set = new Set(); registry.set(pageKey, set); }
    set.add(callback);
    backInterceptionChanged();
    return () => { if (!set!.delete(callback)) return; if (!set!.size) registry.delete(pageKey); if (!disposed) backInterceptionChanged(); };
  }
  stack[0].context.emit('load'); syncVisibility();
  const provider: NavigationProvider & EventChannelNavigationPort & TabHostNavigationPort = {
    subscribeDiagnostics(listener) { if (disposed) throw new MizarError('CANCELLED', 'Navigation is disposed'); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'A navigation diagnostic listener is required'); diagnosticListeners.add(listener); return () => { diagnosticListeners.delete(listener); }; },
    getPageTransitionCapabilities() { return pageTransitions.capabilities(); },
    playPageTransition(input) { return pageTransitions.play(input); },
    preloadPage(input) { const value = sandboxFields(input, ['url']); const { path } = parseRoute(value.url as string); return resources.preload(path); },
    getPageCacheInfo() { return resources.info(); },
    clearPageCache(input = {}) {
      const value = sandboxFields(input, ['paths']);
      let paths: string[] | undefined;
      if (value.paths !== undefined) {
        if (!Array.isArray(value.paths) || value.paths.length > 8) throw new MizarError('INVALID_ARGUMENT', 'At most eight canonical page resource paths are accepted');
        paths = [];
        for (let index = 0; index < value.paths.length; index++) {
          const descriptor = Object.getOwnPropertyDescriptor(value.paths, String(index));
          if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'string' || parseRoute(descriptor.value).path !== descriptor.value || paths.includes(descriptor.value)) throw new MizarError('INVALID_ARGUMENT', 'Page resource paths must be unique accessor-free canonical data');
          paths.push(descriptor.value);
        }
      }
      return resources.clear(paths);
    },
    returnToTabHost(input) {
      active(); const path = tabHostRoute(input.url); if (!routes.has(path)) throw new MizarError('NAVIGATION_ERROR', 'Custom tab route is not configured');
      return withSource(source(input), accept => {
        let index = -1; for (let cursor = 0; cursor < stack.length; cursor++) if (stack[cursor]!.path === path) index = cursor;
        const switchTo = (destination: ShellEntry) => {
          const leaving = index < 0 ? [...stack].reverse() : [...stack.slice(index + 1).reverse(), destination];
          return transition('switchTab', current(), destination, leaving, () => {
            accept();
            // 显式 mz.switchTab 仍执行“回到宿主页”，不会复活旧 Dock 切换留下的详情。
            if (dockHistory) remove([...forgetDockBranches()]);
            if (index < 0) { remove(stack.splice(0)); stack.push(destination); destination.context.emit('load'); }
            else { sourceLocks.restore(destination.id); remove(stack.splice(index + 1)); }
            notify();
          });
        };
        return index < 0 ? withEntry({ url: path }, undefined, switchTo) : switchTo(stack[index]!);
      });
    },
    navigateTo(input) {
      active(); const origin = source(input); const originIndex = stack.indexOf(origin);
      const target = parseRoute(input.url), route = routes.get(target.path);
      if (!route) { diagnostic({ kind: 'pageNotFound', path: target.path }); throw new MizarError('NAVIGATION_ERROR', 'Page resource is not a configured application route'); }
      if (!['auto', 'single', 'detail'].includes(input.pane ?? route.pane ?? 'auto')) throw new MizarError('INVALID_ARGUMENT', 'Unknown pane policy');
      const right = current();
      // 左栏再次选中正在展示的右页时保留滚动位置和实例；参数或呈现方式改变仍正常导航。
      if (layout().dual && right.sourceKey === origin.id && !sourceLocks.isLocked(origin.id)
        && right.pane === (input.pane ?? route.pane ?? 'auto') && right.path === target.path
        && planRouteStackNavigation([right], target, { mode: 'reuse' }).type === 'noop') return;
      const plan = planRouteStackNavigation(stack, target, route.stack, originIndex);
      // 同一实例无需加载组件、重新触发生命周期，也不能占住来源页的离开锁。
      if (plan.type === 'noop') return;
      if (plan.type === 'reuse') {
        const destination = stack[plan.index]!, delta = stack.length - 1 - plan.index;
        return withSource(origin, accept => transition('navigateBack', current(), destination, stack.slice(plan.index + 1).reverse(), () => {
          accept();
          sourceLocks.restore(destination.id);
          remove(stack.splice(plan.index + 1)); notify();
        }, delta));
      }
      if (plan.type === 'replace') {
        const replaced = stack[plan.index]!, delta = stack.length - 1 - plan.index;
        return withSource(origin, accept => withEntry(input, replaced.sourceKey, entry => {
          return transition('navigateTo', current(), entry, stack.slice(plan.index).reverse(), () => {
            accept();
            remove(stack.splice(plan.index)); stack.push(entry); entry.context.emit('load'); notify();
          }, delta, 'navigateBack');
        }));
      }
      if (originIndex + 2 > maxDepth) throw new MizarError('NAVIGATION_ERROR', 'The page stack limit has been reached');
      return withSource(origin, accept => withEntry(input, origin.id, entry => {
        const removed = stack.slice(originIndex + 1);
        return transition('navigateTo', current(), entry, removed.length ? [...removed].reverse() : [origin], () => {
          accept();
          remove(stack.splice(originIndex + 1)); stack.push(entry); entry.context.emit('load'); notify();
        });
      }));
    },
    async openPage(input: OpenPageOptions): Promise<OpenPageResult> {
      active();
      const options = normalizeOpenPageOptions(input);
      if (layout().visibleKeys.length > 1 && options.sourceKey === undefined) throw new MizarError('INVALID_ARGUMENT', 'Split-pane openPage requires its explicit source page key');
      const origin = source(options), originIndex = stack.indexOf(origin);
      if (originIndex + 2 > maxDepth) throw new MizarError('NAVIGATION_ERROR', 'The page stack limit has been reached');
      return await withSource(origin, accept => withEntry(options, origin.id, async entry => { const pair = channels.prepare(origin.id); try {
        if (options.events !== undefined) for (const [name, listener] of Object.entries(options.events)) pair.opener.on(name, listener);
        const removed = stack.slice(originIndex + 1);
        await transition('navigateTo', current(), entry, removed.length ? [...removed].reverse() : [origin], () => {
          accept();
          remove(stack.splice(originIndex + 1)); stack.push(entry);
          // The target gets its real channel before load/show hooks can run.
          channels.attach(pair, entry.id); entry.context.emit('load'); notify();
        });
        if (disposed || entry.context.unloaded || !stack.includes(entry)) throw new MizarError('CANCELLED', 'Opened page was retired before navigation completed');
        return { eventChannel: pair.opener };
      } catch (error) { pair.close(); throw error; } }));
    },
    getOpenerEventChannel(input = {}) {
      if (disposed) throw new MizarError('CANCELLED', 'The page shell has been disposed');
      let value: Record<string, unknown>;
      try { value = sandboxFields(input, ['pageKey']); } catch { throw new MizarError('INVALID_ARGUMENT', 'Expected a data page owner key'); }
      if (layout().visibleKeys.length > 1 && value.pageKey === undefined) throw new MizarError('INVALID_ARGUMENT', 'Split-pane channels require their explicit page owner key');
      const key = value.pageKey ?? current().id;
      if (typeof key !== 'string' || !stack.some(entry => entry.id === key)) throw new MizarError('NAVIGATION_ERROR', 'The channel scope is not a live page');
      return channels.getOpenerEventChannel(key);
    },
    navigateBack({ delta, sourceKey }) {
      active(back.committing);
      if (sourceKey !== undefined && sourceKey !== current().id) throw new MizarError('CANCELLED', '发起返回的页面已不是当前页面');
      if (!Number.isInteger(delta) || delta < 1) throw new MizarError('NAVIGATION_ERROR', 'Back delta must be a positive integer');
      if (delta >= stack.length) {
        const rootBack = () => { throw new MizarError('NAVIGATION_ERROR', 'Cannot navigate beyond the first page', { operation: 'navigation.root-back' }); };
        if (stack.length !== 1 || delta !== 1) return rootBack();
        if (!backs.get(current().id)?.size && !guards.get(current().id)?.size) return rootBack();
        return transition('navigateBack', current(), undefined, [current()], rootBack, delta);
      }
      return transition('navigateBack', current(), stack[stack.length - delta - 1], stack.slice(stack.length - delta).reverse(), () => {
        // 普通回退恢复实际目的页；仍在展示的左栏由分栏呈现状态单独处理。
        sourceLocks.restore(stack[stack.length - delta - 1]!.id);
        remove(stack.splice(stack.length - delta)); notify();
      }, delta);
    },
    redirectTo(input) {
      active(); const origin = source(input); const index = stack.indexOf(origin);
      return withSource(origin, accept => withEntry(input, origin.sourceKey, entry => {
        return transition('redirectTo', current(), entry, stack.slice(index).reverse(), () => {
          accept();
          remove(stack.splice(index)); stack.push(entry); entry.context.emit('load'); notify();
        });
      }));
    },
    reLaunch(input) {
      active(); const origin = source(input); return withSource(origin, accept => withEntry(input, undefined, entry => {
        return transition('reLaunch', current(), entry, [...stack].reverse(), () => {
          accept();
          remove(stack.splice(0)); stack.push(entry); entry.context.emit('load'); notify();
        });
      }));
    },
    getCurrentPages() { return disposed ? [] : stack.map(pageInfo); },
    getSourceGeneration(key) { return !disposed && stack.some(entry => entry.id === key) ? sourceLocks.generation(key) : undefined; },
    addLeaveGuard(guard, pageKey) { return register(guards, guard, pageKey); },
    addBackHandler(handler, pageKey = current().id) {
      const unregister = register(backs, handler, pageKey);
      let order = backOrder.get(pageKey);
      if (!order) { order = new Map(); backOrder.set(pageKey, order); }
      order.set(handler, ++backSequence);
      return () => { unregister(); order!.delete(handler); if (!order!.size) backOrder.delete(pageKey); };
    },
    dispose() {
      if (disposed) return; disposed = true;
      sharedPresenter = undefined;
      clearRouteMotion();
      back.reset();
      channels.dispose();
      resources.dispose();
      pageTransitions.dispose();
      sourceLocks.clear();
      remove([...stack]); listeners.clear(); diagnosticListeners.clear(); guards.clear(); backs.clear(); backOrder.clear();
    },
  };
  return {
    provider, transitions: pageTransitions, routes: options.routes, get current() { return current(); },
    getSnapshot: snapshot,
    releaseDockBranches(hostKey) {
      if (disposed || dockOwner !== hostKey) return;
      remove([...forgetDockBranches()]); notify(false);
    },
    switchDockBranch(hostKey, fromTab, toTab, origin, valid, select) {
      if (fromTab === toTab) return;
      active();
      const hostIndex = stack.findIndex(entry => entry.id === hostKey);
      const assertCurrent = () => {
        if (!foreground || hostIndex < 0 || stack[hostIndex]?.id !== hostKey || current().id !== origin || !valid())
          throw new MizarError('CANCELLED', '右侧页签的当前页面或显示状态已变化');
      };
      assertCurrent();
      return withSource(current(), accept => {
        const host = stack[hostIndex]!, outgoing = stack.slice(hostIndex + 1);
        const previous = dockOwner === hostKey ? dockHistory?.peek(toTab) : undefined;
        const target = previous?.length ? previous[previous.length - 1] : undefined;
        return transition('switchTab', current(), target ?? host, [...outgoing].reverse().concat(host), () => {
          assertCurrent(); accept();
          if (dockOwner && dockOwner !== hostKey) remove([...forgetDockBranches()]);
          dockHistory ??= createDockTabHistory<ShellEntry, string>(); dockOwner = hostKey;
          const frames = layout().frames;
          const incoming = dockHistory.switch(fromTab, toTab, outgoing);
          stack.splice(hostIndex + 1, outgoing.length, ...incoming);
          for (const entry of outgoing) {
            if (frames[entry.id]) dockFrames.set(entry.id, frames[entry.id]!);
            sourceLocks.restore(entry.id);
            entry.context.emit('hide');
          }
          for (const entry of incoming) dockFrames.delete(entry.id);
          sourceLocks.restore(host.id); sourceLocks.restore(current().id);
          select();
        });
      });
    },
    restoreStack(entries) {
      active();
      if (listeners.size || stack.some(entry => entry.context.ready) || guards.size || backs.size) throw new MizarError('NAVIGATION_ERROR', 'Resume must happen before business pages mount');
      if (!Array.isArray(entries) || !entries.length || entries.length > maxDepth) throw new MizarError('NAVIGATION_ERROR', 'Invalid resume stack');
      const restored: ShellEntry[] = [];
      // Validate the complete replacement before retiring the current stack.
      for (const entry of entries) restored.push(makeEntry({ url: entry.url, pane: entry.pane }, restored[restored.length - 1]?.id));
      remove(stack.splice(0)); stack.push(...restored);
      // 隐藏祖先保留原锁；恢复后的双栏主页面无需先返回一次才能操作。
      for (const entry of stack.slice(0, -1)) sourceLocks.commit(sourceLocks.acquire(entry.id)!);
      syncPaneSource();
      for (const entry of stack) entry.context.emit('load');
      syncVisibility();
    },
    canApplyBundle() { return !disposed && foreground && !pending && !routeMotion && !back.active && !guards.size && !backs.size && current().context.ready; },
    registerSharedPresenter(present) {
      if (disposed) return () => {};
      sharedPresenter = present;
      return () => { if (sharedPresenter === present) sharedPresenter = undefined; };
    },
    bindRouteMotionRenderer() {
      if (disposed) return () => {};
      motionRenderers++; let alive = true;
      return () => { if (!alive) return; alive = false; motionRenderers--; if (!motionRenderers && (routeMotion || back.active)) { clearRouteMotion(); back.reset(); if (!disposed) notify(routeAndroidPresentation); } };
    },
    setRouteReducedMotion(reduced) { if (disposed) return; reducedMotion = reduced; if (reduced && (routeMotion || back.preview)) { clearRouteMotion(); back.reset(); notify(routeAndroidPresentation); } },
    setRouteAndroidPresentation(enabled) { if (disposed || routeAndroidPresentation === enabled) return; routeAndroidPresentation = enabled; notify(false); },
    runRouteMotion(sequence) {
      if (disposed || routeMotion?.sequence !== sequence || routeMotion.phase !== 'prepare') return;
      if (motionTimer !== undefined) clearTimeout(motionTimer);
      routeMotion = { ...routeMotion, phase: 'run' }; notify(false);
      // Housekeeping fallback, not an assertion that a renderer played motion.
      motionTimer = setTimeout(() => finishRouteMotion(sequence), routeAndroidPresentation ? androidRenderRecoveryTimeout : routeMotion.duration + 100);
    },
    startRouteMotion(sequence) {
      if (disposed || !routeAndroidPresentation || routeMotion?.sequence !== sequence || routeMotion.phase !== 'run') return false;
      if (nativeStartedSequence === sequence) return true;
      nativeStartedSequence = sequence;
      if (motionTimer !== undefined) clearTimeout(motionTimer);
      motionTimer = setTimeout(() => finishRouteMotion(sequence), routeMotion.duration + 100);
      return true;
    },
    acknowledgeRouteMotion(sequence) {
      if (disposed || !routeAndroidPresentation || routeMotion?.sequence !== sequence || routeMotion.phase !== 'run' || nativeStartedSequence === sequence || nativeClockAcknowledged) return;
      nativeClockAcknowledged = true;
      if (motionTimer !== undefined) clearTimeout(motionTimer);
      motionTimer = setTimeout(() => finishRouteMotion(sequence), routeMotion.duration + 100);
    },
    finishRouteMotion,
    isRouteContentMounted(id) { return !disposed && mountedContents.has(id); },
    contentMounted(id) { if (disposed || mountedContents.has(id) || !stack.some(entry => entry.id === id && !entry.context.unloaded)) return; mountedContents.add(id); notify(false); },
    handleBackGesture: back.handle,
    setBackPreviewBlocked(blocked) {
      if (disposed || backPreviewBlocked === blocked) return;
      backPreviewBlocked = blocked; backInterceptionChanged();
    },
    setTrailingDockWidth(width) {
      if (disposed || !Number.isFinite(width) || width < 0 || width === trailingBarWidth) return;
      trailingBarWidth = width;
      cachedLayout = undefined;
      notify(false);
    },
    setWindowInfo(info, presentation) {
      if (disposed) return;
      const nextOpening = presentation?.openingSplit === true;
      const nextRail = presentation && Number.isFinite(presentation.rail) && presentation.rail >= 0 ? presentation.rail : trailingBarWidth;
      const paneChanged = nextOpening !== openingSplit || nextRail !== trailingBarWidth;
      if (!paneChanged && sameWindowInfo(windowInfo, info)) return;
      openingSplit = nextOpening; trailingBarWidth = nextRail;
      const changed = paneChanged || !windowInfo || info.windowWidth !== windowInfo.windowWidth || info.windowHeight !== windowInfo.windowHeight
        || info.foldPosture !== windowInfo.foldPosture
        || JSON.stringify(info.safeAreaInsets) !== JSON.stringify(windowInfo.safeAreaInsets) || !sameTrailingBarRegion(info.trailingBarRegion, windowInfo.trailingBarRegion)
        || !sameTopBarRegion(info.topBarRegion, windowInfo.topBarRegion) || !sameWindowOcclusions(info.safeAreaOcclusions, windowInfo.safeAreaOcclusions);
      if (changed) { clearRouteMotion(); back.reset(); }
      windowInfo = copyWindowInfo(info); notify(changed);
    },
    setForeground(visible) { if (disposed || foreground === visible) return; foreground = visible; if (!visible) { clearRouteMotion(); back.reset(); } notify(); },
    subscribe(listener) { if (disposed) throw new MizarError('CANCELLED', 'The page shell has been disposed'); listeners.add(listener); listener(snapshot()); return () => listeners.delete(listener); },
    ready(id = current().id) { if (disposed || routeAndroidPresentation && !mountedContents.has(id)) return; stack.find(entry => entry.id === id)?.context.emit('ready'); },
  };
}
