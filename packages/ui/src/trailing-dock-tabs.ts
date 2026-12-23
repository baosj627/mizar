import { computed, inject, onScopeDispose, provide, shallowRef, useOptionalPageContext, watch, type ComputedRef, type InjectionKey } from '@mizar/vue';
import { withNavigationSource } from '@mizar/core';
import type { MzTabBarItem } from './tab-bar.ts';

interface DockTabState {
  tabId: string; visible: boolean; items: readonly MzTabBarItem[];
  style: { backgroundColor?: string; color?: string; selectedColor?: string };
  label?: string; dockInactiveIconColor?: string;
}
/** 窗口级主导航。由应用持有选中态并切换页栈，不依赖首页是否可见或仍挂载。 */
export interface PersistentDockTabs {
  tabId: string; items: readonly MzTabBarItem[];
  label?: string; style?: DockTabState['style']; dockInactiveIconColor?: string;
  select(value: string): void;
}
interface Source { readonly key: string; readonly persistent?: true; state(): DockTabState; select(value: string, returnToHost?: boolean): void }
const registry: InjectionKey<{ add(source: Source): () => void; owns(source: Source): boolean;
  visible(key: string): boolean; interactive(): boolean; enabled(): boolean }> = Symbol('mizar.trailing-dock-tabs');
interface Presentation { id: number; owner: Source; select(value: string, reselect?: boolean): void }
const presentationKey: InjectionKey<ComputedRef<Presentation | undefined>> = Symbol('mizar.dock.tab-presentation');
export function useDockTabPresentation() { return inject(presentationKey, undefined); }

/** Recreate only the physical buttons when their route/owner changes. A delayed native tap cannot target the next route. */
export function provideDockTabPresentation(tabs: ComputedRef<Source | undefined>, currentKey: () => string, usable: () => boolean) {
  const generation = shallowRef(0);
  const canInteract = computed(usable), originKey = computed(currentKey);
  // Bump even if a keyboard or overlay opens and closes before the next render flush.
  watch([tabs, originKey, canInteract, () => tabs.value?.persistent ? tabs.value.state().tabId : undefined], () => { generation.value++; }, { flush: 'sync' });
  const presentation: ComputedRef<Presentation | undefined> = computed(() => {
    const owner = tabs.value, origin = originKey.value;
    if (!owner || !origin || !canInteract.value) return;
    const next: Presentation = { id: generation.value, owner, select(value, reselect = false) {
      if (presentation.value !== next || !canInteract.value || originKey.value !== origin) return;
      const state = owner.state(), item = state.items.find(tab => tab.value === value);
      if (!item || item.disabled || !state.visible || (state.tabId === value) !== reselect) return;
      // 常驻主导航只负责切换页栈；重复点当前项不能退详情，也不能触发页内的重新选择。
      if (owner.persistent && reselect) return;
      withNavigationSource(origin, () => owner.select(value, reselect && owner.key !== origin));
    } };
    return next;
  });
  provide(presentationKey, presentation);
}

/** 当前页优先，其次是同屏的列表页。隐藏/卸载的 TabHost 不占用窗口导航栏。 */
export function provideDockTabs(visibleKeys: () => readonly string[], enabled: () => boolean, interactive = () => true, currentKey?: () => string,
  persistentTabs?: () => PersistentDockTabs | null | undefined) {
  const sources = shallowRef<readonly Source[]>([]);
  const policy = persistentTabs && computed(persistentTabs);
  const persistentSource: Source = {
    get key() { return currentKey?.() ?? ''; }, persistent: true,
    state() {
      const model = policy?.value;
      return { tabId: model?.tabId ?? '', visible: !!model, items: model?.items ?? [],
        label: model?.label, style: model?.style ?? {}, dockInactiveIconColor: model?.dockInactiveIconColor };
    },
    select(value) { const model = policy?.value; if (model && model.tabId !== value) model.select(value); },
  };
  function forPage(key: string) {
    return sources.value.find(source => {
      if (source.key !== key) return false;
      const state = source.state();
      return state.visible && state.items.length > 0;
    });
  }
  const candidate = computed(() => {
    const persistent = policy?.value;
    if (persistent !== undefined) return persistent?.items.length ? persistentSource : undefined;
    const keys = visibleKeys(), current = currentKey?.();
    const front = current && keys.includes(current) ? forPage(current) : undefined;
    if (front) return front;
    for (let i = keys.length - 1; i >= 0; i--) {
      if (keys[i] === current) continue;
      const source = forPage(keys[i]!);
      if (source) return source;
    }
  });
  provide(registry, {
    add(source) { sources.value = [...sources.value, source]; return () => { sources.value = sources.value.filter(item => item !== source); }; },
    // 有可用 Dock 的窗口统一拥有主导航位置；专注页不让仍可见的左栏漏出第二套底栏。
    // 普通手机/收起的外屏/空间不足时不接管，底部布局仍由原页持有。
    owns(source) { return enabled() && (policy?.value !== undefined ? sources.value.includes(source) : candidate.value === source); },
    visible(key) { return visibleKeys().includes(key); }, interactive, enabled,
  });
  return candidate;
}

export function useDockTabs(source: Source): ComputedRef<boolean> {
  const host = inject(registry, undefined);
  if (host) onScopeDispose(host.add(source));
  return computed(() => host?.owns(source) === true);
}

/** Controlled TabBar and TabHost publish the same shape. Forced renderers never publish a second source. */
export function useControlledDockTabs(key: () => string | undefined, auto: () => boolean, state: () => DockTabState, select: (value: string) => void) {
  const host = inject(registry, undefined), page = useOptionalPageContext();
  const ownerKey = () => key() ?? page?.key;
  let alive = true;
  const visible = shallowRef(page?.visible ?? true);
  const stops = host && page ? [page.on('show', () => { visible.value = true; }), page.on('hide', () => { visible.value = false; }),
    page.on('unload', () => { visible.value = false; })] : [];
  // An explicit key may describe a custom route outside the ambient root page.
  // When it describes this very page, continue to honor its retained TabPanel visibility.
  const pageVisible = () => (key() !== undefined && key() !== page?.key) || visible.value;
  const source: Source = { get key() { return ownerKey() ?? ''; }, state: () => ({ ...state(), visible: pageVisible() }), select };
  if (host) watch(() => auto() && !!ownerKey(), (publish, _, cleanup) => { if (publish) cleanup(host.add(source)); }, { immediate: true, flush: 'sync' });
  onScopeDispose(() => { alive = false; for (const stop of stops) stop(); });
  const owned = computed(() => host?.owns(source) === true);
  const localVisible = computed(() => !owned.value && (!host || !auto() || !ownerKey() || (pageVisible() && host.visible(source.key))));
  const accessible = computed(() => localVisible.value && (!auto() || !host || host.interactive()));
  const generation = shallowRef(0);
  if (host) watch([accessible, ownerKey, auto], () => { generation.value++; }, { flush: 'sync' });
  const localDispatch: ComputedRef<((value: string) => void) | undefined> = computed(() => {
    if (!accessible.value) return;
    const origin = ownerKey(), automatic = auto(), stamp = generation.value;
    const dispatch = (value: string) => {
      if (!alive || !accessible.value || generation.value !== stamp) return;
      if (origin && automatic) withNavigationSource(origin, () => select(value)); else select(value);
    };
    return dispatch;
  });
  // This affects mounting only. Keep the dispatch generation tied to actual page visibility.
  const retainable = computed(() => auto() && !!ownerKey() && !!host && !host.enabled());
  return { localVisible, localDispatch, retainable };
}
