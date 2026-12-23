import { computed, inject, onScopeDispose, provide, shallowRef, useOptionalPageContext, type ComputedRef, type InjectionKey } from '@mizar/vue';
import type { MzIconName } from './layout.ts';
import { withNavigationSource } from '@mizar/core';

export interface TrailingDockAction {
  readonly id: string;
  readonly icon: MzIconName;
  readonly label: string;
  readonly disabled?: boolean;
  readonly badge?: number;
}
export interface PageDockAction extends TrailingDockAction { onTap(): void }
interface Publisher { pageKey: string; visible: ComputedRef<boolean>; items: ComputedRef<readonly PageDockAction[]> }
interface DockRegistry {
  register(owner: Publisher): () => void;
  owns(owner: Publisher): boolean;
}
const registryKey: InjectionKey<DockRegistry> = Symbol('mizar.trailing-dock-actions');
/** 最近的 Navbar 拥有整组操作时，只收起该栏自己标记的页内图标。 */
export const navbarDockOwnership: InjectionKey<{ docked: ComputedRef<boolean>; localBack: ComputedRef<boolean>; label: ComputedRef<string>; disabled: ComputedRef<boolean>; back(): void }> = Symbol('mizar.navbar-dock-owner');

/** 单一宿主负责一条栏位。公开的渲染对象不携带可绕过路由保护的回调。 */
export function provideTrailingDockActions(currentPageKey: () => string, enabled: () => boolean) {
  const sources = shallowRef<readonly Publisher[]>([]);
  const candidate = computed(() => {
    const key = currentPageKey();
    // 把一组按钮一起迁移，不拆掉页面操作；保留页、隐藏 Tab 不能抢占当前页。
    for (const owner of sources.value) {
      if (key !== owner.pageKey || !owner.visible.value) continue;
      const items = owner.items.value;
      if (!items.length || items.length > 3 || new Set(items.map(item => item.id)).size !== items.length) continue;
      return { owner, items };
    }
  });
  const selected = computed(() => {
    const next = enabled() && candidate.value;
    return next ? { owner: next.owner, entries: next.items.map(({ onTap, ...action }) => ({ action, onTap })) } : undefined;
  });
  provide(registryKey, {
    register(owner) {
      sources.value = [...sources.value, owner];
      return () => { sources.value = sources.value.filter(candidate => candidate !== owner); };
    },
    owns: owner => selected.value?.owner === owner,
  });
  return {
    candidateCount: computed(() => candidate.value?.items.length ?? 0),
    actions: computed<readonly TrailingDockAction[]>(() => selected.value?.entries.map(item => item.action) ?? []),
    invoke(action: TrailingDockAction) {
      // 退场/换 Tab/收起 Dock 后旧节点迟到的 tap 不能操作新页面的同名按钮。
      const current = selected.value;
      const entry = current?.entries.find(entry => entry.action === action);
      if (current && entry && !entry.action.disabled) withNavigationSource(current.owner.pageKey, entry.onTap);
    },
  };
}

/** 返回 true 才隐藏原按钮；无宿主、分栏中的非当前页、操作容纳不下时保留原位。 */
export function useTrailingDockActions(read: () => readonly PageDockAction[]): ComputedRef<boolean> {
  const host = inject(registryKey, undefined);
  const page = host && useOptionalPageContext();
  if (!host || !page) return computed(() => false);
  const visible = shallowRef(page.visible);
  const show = page.on('show', () => { visible.value = true; });
  const hide = page.on('hide', () => { visible.value = false; });
  const unload = page.on('unload', () => { visible.value = false; });
  const owner: Publisher = { pageKey: page.key, visible: computed(() => visible.value), items: computed(read) };
  const release = host.register(owner);
  onScopeDispose(() => { release(); show(); hide(); unload(); });
  return computed(() => host.owns(owner));
}
