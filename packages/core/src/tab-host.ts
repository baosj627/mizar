import { MizarError } from './errors.ts';
import type { NavigationProvider } from './types.ts';
import { navigationColor, navigationFields } from './navigation-bar.ts';
import type { NavigationRenderSignal } from './navigation-bar.ts';
export interface TabHostItem { value: string; label: string; icon: string; activeIcon?: string; disabled?: boolean; badge?: string | number; redDot?: boolean }
export interface TabBarState { url: string; tabId: string; visible: boolean; items: TabHostItem[]; style: { backgroundColor?: string; color?: string; selectedColor?: string } }
export interface TabBarConfig { url: string; initialTab?: string; items: readonly TabHostItem[]; style?: TabBarState['style'] }
export interface NormalizedTabBarConfig { url: string; initialTab: string; items: TabHostItem[]; style: TabBarState['style'] }
export interface TabHostOptions { url?: string }
export interface SwitchTabOptions { url: string; tabId: string; sourceKey?: string }
export interface TabBarBadgeOptions extends TabHostOptions { tabId: string; text: string }
export interface TabBarItemOptions extends TabHostOptions { tabId: string; label?: string; icon?: string; activeIcon?: string; disabled?: boolean }
export interface TabBarStyleOptions extends TabHostOptions { backgroundColor?: string; color?: string; selectedColor?: string }
export interface TabBarTargetOptions extends TabHostOptions { tabId: string }
export interface TabHostAPI {
  switchTab(options: SwitchTabOptions): Promise<void>;
  getTabBarState(options?: TabHostOptions): TabBarState;
  setTabBarBadge(options: TabBarBadgeOptions): Promise<void>;
  removeTabBarBadge(options: TabBarTargetOptions): Promise<void>;
  showTabBarRedDot(options: TabBarTargetOptions): Promise<void>;
  hideTabBarRedDot(options: TabBarTargetOptions): Promise<void>;
  showTabBar(options?: TabHostOptions): Promise<void>;
  hideTabBar(options?: TabHostOptions): Promise<void>;
  setTabBarItem(options: TabBarItemOptions): Promise<void>;
  setTabBarStyle(options: TabBarStyleOptions): Promise<void>;
}
/** These are custom in-page tabs, not WeChat's registered native tabBar. */
export interface TabHostNavigationPort { returnToTabHost(options: { url: string; sourceKey?: string }): void | Promise<void> }
export interface TabHostPatch { tabId?: string; visible?: boolean; item?: { tabId: string; values: Partial<TabHostItem> }; style?: TabBarState['style'] }
export interface TabHostPort {
  key: string; url: string; active(): boolean; snapshot(): TabBarState;
  onRetire(listener: () => void): () => void;
  apply(patch: TabHostPatch, signal: NavigationRenderSignal): Promise<void>;
}
/** Private pre-interceptor copy. Valid public tab options contain only scalars. */
export function snapshotTabHostOptions(input: unknown = {}) { return navigationFields(input, ['url', 'tabId', 'sourceKey', 'text', 'label', 'icon', 'activeIcon', 'disabled', 'backgroundColor', 'color', 'selectedColor']); }
export function tabHostRoute(input: unknown) {
  if (typeof input !== 'string' || !/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(input) || input.length > 256) throw new MizarError('INVALID_ARGUMENT', 'Custom tab hosts use an exact configured logical page route without query');
  return input;
}
export function tabHostId(input: unknown) {
  if (typeof input !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(input)) throw new MizarError('INVALID_ARGUMENT', 'tabId must be a portable named slot identifier'); return input;
}
function label(input: unknown) { if (typeof input !== 'string' || !input.trim() || input.length > 32 || /[\u0000-\u001f\u007f]/.test(input)) throw new MizarError('INVALID_ARGUMENT', 'Tab labels must be 1..32 visible characters'); return input; }
// Packaged bitmaps up to 256 KiB become Base64 data URIs in the App/H5 asset
// graph. Keep ordinary resource references on their existing smaller budget.
const embeddedIconLimit = Math.ceil(256 * 1024 / 3) * 4 + 64;
function icon(input: unknown) {
  const limit = typeof input === 'string' && /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(input) ? embeddedIconLimit : 32768;
  if (typeof input !== 'string' || !input || input.length > limit || /[\u0000-\u001f\u007f]/.test(input) || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(input) && !/^(?:https?:|mizar-file:|asset:|data:image\/(?:png|jpeg|webp|gif);base64,)/i.test(input)) throw new MizarError('INVALID_ARGUMENT', 'Invalid tab icon source');
  return input;
}
export function validateTabHostItems(input: unknown): TabHostItem[] {
  if (!Array.isArray(input) || input.length < 2 || input.length > 10) throw new MizarError('INVALID_ARGUMENT', 'A custom tab host needs 2..10 explicit items');
  const values: TabHostItem[] = [], seen = new Set<string>();
  for (let index = 0; index < input.length; index++) {
    const entry = Object.getOwnPropertyDescriptor(input, String(index)); if (!entry || !('value' in entry)) throw new MizarError('INVALID_ARGUMENT', 'Tab item arrays cannot contain holes or getters');
    const item = navigationFields(entry.value, ['value', 'label', 'icon', 'activeIcon', 'disabled', 'badge', 'redDot']), value = tabHostId(item.value);
    if (seen.has(value)) throw new MizarError('INVALID_ARGUMENT', 'Custom tab IDs must be unique'); seen.add(value);
    if (item.disabled !== undefined && typeof item.disabled !== 'boolean' || item.redDot !== undefined && typeof item.redDot !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'Tab states must be booleans');
    if (item.badge !== undefined && !(typeof item.badge === 'string' && item.badge.length <= 8 && !/[\u0000-\u001f\u007f]/.test(item.badge)) && !(typeof item.badge === 'number' && Number.isFinite(item.badge) && item.badge >= 0)) throw new MizarError('INVALID_ARGUMENT', 'Invalid tab badge');
    values.push({ value, label: label(item.label), icon: icon(item.icon), ...(item.activeIcon === undefined ? {} : { activeIcon: icon(item.activeIcon) }), ...(item.disabled === undefined ? {} : { disabled: item.disabled as boolean }), ...(item.badge === undefined ? {} : { badge: item.badge as string | number }), ...(item.redDot === undefined ? {} : { redDot: item.redDot as boolean }) });
  }
  if (values.every(value => value.disabled)) throw new MizarError('INVALID_ARGUMENT', 'At least one tab must remain enabled'); return values;
}
/** Validate and copy application defaults; caller-owned config remains mutable. */
export function normalizeTabBarConfig(input: unknown): NormalizedTabBarConfig {
  const value = navigationFields(input, ['url', 'initialTab', 'items', 'style']);
  const url = tabHostRoute(value.url), items = validateTabHostItems(value.items);
  const initialTab = value.initialTab === undefined ? items.find(item => !item.disabled)!.value : tabHostId(value.initialTab);
  if (!items.some(item => item.value === initialTab && !item.disabled)) throw new MizarError('INVALID_ARGUMENT', 'Initial custom tab must be an enabled declared item');
  const style: TabBarState['style'] = {};
  if (value.style !== undefined) {
    const fields = navigationFields(value.style, ['backgroundColor', 'color', 'selectedColor']);
    for (const key of ['backgroundColor', 'color', 'selectedColor'] as const) if (fields[key] !== undefined) style[key] = navigationColor(fields[key]);
  }
  return { url, initialTab, items, style };
}
function copyDefaults(value: NormalizedTabBarConfig): NormalizedTabBarConfig { return { ...value, items: value.items.map(item => ({ ...item })), style: { ...value.style } }; }
function copy(value: TabBarState): TabBarState { return { ...value, items: value.items.map(item => ({ ...item })), style: { ...value.style } }; }
type Host = { port: TabHostPort; alive: boolean; queue: Promise<unknown>; pending: Set<() => void>; release(): void };
export function createTabHostAPI(options: { navigation?: NavigationProvider & Partial<TabHostNavigationPort>; tabBar?: TabBarConfig }) {
  const hosts = new Set<Host>(), declarations = new Map<string, Set<string>>(), changed = new Set<() => void>(), cancels = new Set<() => void>(); let disposed = false, switching = false;
  let defaults = options.tabBar === undefined ? undefined : normalizeTabBarConfig(options.tabBar);
  if (defaults) declarations.set(defaults.url, new Set(defaults.items.map(item => item.value)));
  const cancelled = () => new MizarError('CANCELLED', 'The custom tab host owner was hidden or disposed');
  const unsupported = () => new MizarError('UNSUPPORTED', 'No visible custom MzTabHost is bound to this route');
  function currentPath() { const pages = options.navigation?.getCurrentPages?.(); return pages?.[pages.length - 1]?.path; }
  function route(input: Record<string, unknown>) { return tabHostRoute(input.url ?? currentPath()); }
  function host(url: string, active = true) {
    if (disposed) throw cancelled(); const matches = [...hosts].filter(item => item.alive && item.port.url === url && (!active || item.port.active()));
    if (!matches.length) throw unsupported(); if (matches.length !== 1) throw new MizarError('INVALID_ARGUMENT', 'Custom tab host is ambiguous across live pages'); return matches[0]!;
  }
  function item(owner: Host, id: string) { const current = owner.port.snapshot().items.find(value => value.value === id); if (!current) throw new MizarError('INVALID_ARGUMENT', 'Unknown custom tab ID'); return current; }
  function apply(owner: Host, patch: TabHostPatch) {
    if (!owner.alive || !owner.port.active() || disposed) throw cancelled(); if (cancels.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Custom tab render queue is full');
    const listeners = new Set<() => void>(); let done = false, rejectCancelled!: (error: MizarError) => void;
    const signal: NavigationRenderSignal = { cancelled: false, onCancel(listener) { listeners.add(listener); if (signal.cancelled) listener(); return () => listeners.delete(listener); } };
    const abort = new Promise<never>((_, reject) => { rejectCancelled = reject; });
    const cancel = () => { if (done || signal.cancelled) return; signal.cancelled = true; for (const listener of [...listeners]) { try { listener(); } catch {} } rejectCancelled(cancelled()); };
    cancels.add(cancel); owner.pending.add(cancel);
    const timer = setTimeout(() => { rejectCancelled(new MizarError('TIMEOUT', 'Custom tab render acknowledgement timed out')); cancel(); }, 1800);
    const task = owner.queue.catch(() => {}).then(async () => { if (disposed || !owner.alive || !owner.port.active() || signal.cancelled) throw cancelled(); await owner.port.apply(patch, signal); if (disposed || !owner.alive || !owner.port.active() || signal.cancelled) throw cancelled(); }); owner.queue = task.catch(() => {});
    return Promise.race([task, abort]).catch(error => { throw new MizarError(error instanceof MizarError ? error.code : 'NAVIGATION_ERROR', 'The custom tab operation did not complete'); }).finally(() => { done = true; clearTimeout(timer); listeners.clear(); owner.pending.delete(cancel); cancels.delete(cancel); });
  }
  async function waitHost(url: string) {
    try { return host(url); } catch (error) { if (!(error instanceof MizarError) || error.code !== 'UNSUPPORTED') throw error; }
    return new Promise<Host>((resolve, reject) => {
      let settled = false; const finish = (error?: MizarError, value?: Host) => { if (settled) return; settled = true; clearTimeout(timer); changed.delete(check); cancels.delete(cancel); if (error) reject(error); else resolve(value!); };
      const cancel = () => finish(cancelled()), check = () => { try { finish(undefined, host(url)); } catch (error) { if (error instanceof MizarError && error.code !== 'UNSUPPORTED') finish(error); } };
      const timer = setTimeout(() => finish(new MizarError('TIMEOUT', 'The navigated page did not mount a visible custom tab host')), 1800); changed.add(check); cancels.add(cancel); check();
    });
  }
  const target = (input: unknown, fields: string[]) => { const value = navigationFields(input, fields), owner = host(route(value)); return { value, owner }; };
  const patchItem = (input: TabBarTargetOptions, values: Partial<TabHostItem>) => { const { value, owner } = target(input, ['url', 'tabId']); const id = tabHostId(value.tabId); item(owner, id); return apply(owner, { item: { tabId: id, values } }); };
  return {
    getDefaults(url?: string): NormalizedTabBarConfig | undefined {
      if (disposed || !defaults || url !== undefined && tabHostRoute(url) !== defaults.url) return undefined;
      return copyDefaults(defaults);
    },
    async switchTab(input: SwitchTabOptions) {
      const value = navigationFields(input, ['url', 'tabId', 'sourceKey']), url = tabHostRoute(value.url), id = tabHostId(value.tabId);
      if (value.sourceKey !== undefined && (typeof value.sourceKey !== 'string' || !value.sourceKey)) throw new MizarError('INVALID_ARGUMENT', '来源页面标识无效');
      if (disposed) throw cancelled(); if (switching) throw new MizarError('RESOURCE_EXHAUSTED', 'Another custom tab navigation is pending');
      if (!options.navigation?.returnToTabHost) throw new MizarError('UNSUPPORTED', 'This navigation provider does not support custom tab routes');
      if (!declarations.has(url)) throw new MizarError('UNSUPPORTED', 'The route has not declared a real custom tab host');
      if (!declarations.get(url)!.has(id)) throw new MizarError('INVALID_ARGUMENT', 'Unknown custom tab ID');
      let current: Host | undefined; try { current = host(url, false); } catch (error) { if (!(error instanceof MizarError) || error.code !== 'UNSUPPORTED') throw error; }
      if (current && item(current, id).disabled) throw new MizarError('INVALID_ARGUMENT', 'The target custom tab is disabled');
      if (!current && defaults?.url === url && defaults.items.find(item => item.value === id)?.disabled) throw new MizarError('INVALID_ARGUMENT', 'The target custom tab is disabled');
      switching = true; let rejectDisposed!: (error: MizarError) => void;
      const abort = new Promise<never>((_, reject) => { rejectDisposed = reject; }), cancel = () => rejectDisposed(cancelled()); cancels.add(cancel);
      try { await Promise.race([Promise.resolve(options.navigation.returnToTabHost({ url, ...(value.sourceKey === undefined ? {} : { sourceKey: value.sourceKey as string }) })), abort]); if (disposed) throw cancelled(); const visible = await waitHost(url); if (item(visible, id).disabled) throw new MizarError('INVALID_ARGUMENT', 'The target custom tab is disabled'); await apply(visible, { tabId: id }); }
      finally { cancels.delete(cancel); switching = false; }
    },
    getTabBarState(input: TabHostOptions = {}) { const { owner } = target(input, ['url']); return copy(owner.port.snapshot()); },
    async setTabBarBadge(input: TabBarBadgeOptions) { const { value, owner } = target(input, ['url', 'tabId', 'text']); const id = tabHostId(value.tabId); item(owner, id); if (typeof value.text !== 'string' || !value.text || value.text.length > 8 || /[\u0000-\u001f\u007f]/.test(value.text)) throw new MizarError('INVALID_ARGUMENT', 'Tab badge text must be 1..8 visible characters'); return apply(owner, { item: { tabId: id, values: { badge: value.text, redDot: false } } }); },
    async removeTabBarBadge(input: TabBarTargetOptions) { return patchItem(input, { badge: undefined }); },
    async showTabBarRedDot(input: TabBarTargetOptions) { return patchItem(input, { redDot: true, badge: undefined }); },
    async hideTabBarRedDot(input: TabBarTargetOptions) { return patchItem(input, { redDot: false }); },
    async showTabBar(input: TabHostOptions = {}) { return apply(target(input, ['url']).owner, { visible: true }); },
    async hideTabBar(input: TabHostOptions = {}) { return apply(target(input, ['url']).owner, { visible: false }); },
    async setTabBarItem(input: TabBarItemOptions) {
      const { value, owner } = target(input, ['url', 'tabId', 'label', 'icon', 'activeIcon', 'disabled']), id = tabHostId(value.tabId); item(owner, id);
      const values: Partial<TabHostItem> = {}; if (value.label !== undefined) values.label = label(value.label); if (value.icon !== undefined) values.icon = icon(value.icon); if (value.activeIcon !== undefined) values.activeIcon = icon(value.activeIcon);
      if (value.disabled !== undefined) { if (typeof value.disabled !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'disabled must be boolean'); if (value.disabled && owner.port.snapshot().tabId === id) throw new MizarError('INVALID_ARGUMENT', 'The displayed tab cannot be disabled'); values.disabled = value.disabled; }
      if (!Object.keys(values).length) throw new MizarError('INVALID_ARGUMENT', 'At least one tab item field is required'); return apply(owner, { item: { tabId: id, values } });
    },
    async setTabBarStyle(input: TabBarStyleOptions) { const { value, owner } = target(input, ['url', 'backgroundColor', 'color', 'selectedColor']); const style: TabBarState['style'] = {}; for (const key of ['backgroundColor', 'color', 'selectedColor'] as const) if (value[key] !== undefined) style[key] = navigationColor(value[key]); if (!Object.keys(style).length) throw new MizarError('INVALID_ARGUMENT', 'At least one tab style is required'); return apply(owner, { style }); },
    getCapabilities() {
      if (disposed) return { read: false, control: false, switch: false };
      let matches = 0;
      try {
        const path = currentPath();
        // bind 已校验宿主路径。普通详情本来就没有 Tab，不为查询能力而构造异常或临时数组。
        for (const owner of hosts) {
          if (owner.alive && owner.port.url === path && owner.port.active() && ++matches > 1) break;
        }
      } catch { matches = 0; } // 外部导航或宿主回调异常时仍返回不可读；实际操作保留原错误。
      return { read: matches === 1, control: matches === 1, switch: typeof options.navigation?.returnToTabHost === 'function' && declarations.size > 0 };
    },
    bind(port: TabHostPort) {
      if (disposed) throw cancelled(); tabHostRoute(port.url); if (hosts.size >= 32 || [...hosts].some(owner => owner.alive && owner.port.key === port.key)) throw new MizarError('RESOURCE_EXHAUSTED', 'Custom tab host owner is duplicate or exceeds its limit');
      const declared = validateTabHostItems(port.snapshot().items); declarations.set(port.url, new Set(declared.map(value => value.value)));
      const owner: Host = { port, alive: true, queue: Promise.resolve(), pending: new Set(), release() {} }; let stop = () => {};
      const retire = () => { for (const cancel of [...owner.pending]) cancel(); for (const listener of [...changed]) listener(); };
      owner.release = () => { if (!owner.alive) return; owner.alive = false; retire(); stop(); hosts.delete(owner); }; hosts.add(owner); try { stop = port.onRetire(retire); } catch (error) { owner.release(); throw new MizarError('NAVIGATION_ERROR', 'Custom tab lifecycle binding failed'); } for (const listener of [...changed]) listener(); return owner.release;
    },
    notifyShown() { for (const listener of [...changed]) listener(); },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...cancels]) cancel(); for (const owner of [...hosts]) { try { owner.release(); } catch {} } hosts.clear(); declarations.clear(); changed.clear(); defaults = undefined; },
  };
}
