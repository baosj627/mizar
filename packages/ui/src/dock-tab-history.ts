import { computed, shallowRef } from '@mizar/vue';

/** 每个栏目暂存一条分支。宿主拥有活动栈、共享根和离开守卫；这里不执行页面导航。 */
export function createDockTabHistory<T, K extends string | number = number>() {
  const empty: readonly T[] = Object.freeze([]);
  // 只跟踪分支的替换，不深度代理页面。已有页面引用、原生列表与滚动容器可按原 key 保留。
  const branches = shallowRef<ReadonlyMap<K, readonly T[]>>(new Map());
  const peek = (key: K) => branches.value.get(key) ?? empty;
  const parkedEntries = computed<readonly T[]>(() => Array.from(branches.value.values()).flat());

  return {
    parkedEntries,
    peek,
    /** 守卫放行后调用一次；返回目标上次离开的栈，不含宿主共用的根页面。 */
    switch(from: K, to: K, outgoing: readonly T[]): readonly T[] {
      if (from === to) return outgoing;
      const incoming = peek(to);
      if (!outgoing.length && !incoming.length && !branches.value.has(from)) return incoming;
      const next = new Map(branches.value);
      if (outgoing.length) next.set(from, Object.freeze([...outgoing]));
      else next.delete(from);
      next.delete(to);
      branches.value = next;
      return incoming;
    },
    /** 退出账号、重开应用入口等真正清栈时同步释放所有暂存页面。 */
    clear() { if (branches.value.size) branches.value = new Map(); },
  };
}
