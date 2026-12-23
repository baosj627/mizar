/** 每个来源页面同时只允许一个跳转；何时重新激活由宿主的路由栈和可见分栏决定。 */
export interface NavigationSourceLease { readonly key: string; readonly id: number }

export function createNavigationSourceLock() {
  const owners = new Map<string, NavigationSourceLease>();
  const committed = new WeakSet<NavigationSourceLease>();
  const generations = new Map<string, number>();
  let sequence = 0;
  return {
    acquire(key: string): NavigationSourceLease | null {
      if (owners.has(key)) return null;
      const lease = Object.freeze({ key, id: ++sequence });
      owners.set(key, lease);
      return lease;
    },
    isCurrent(lease: NavigationSourceLease) { return owners.get(lease.key) === lease; },
    commit(lease: NavigationSourceLease) {
      if (owners.get(lease.key) === lease) committed.add(lease);
    },
    restoreCommitted(key: string) {
      const lease = owners.get(key);
      if (!lease || !committed.has(lease)) return false;
      owners.delete(key); generations.set(key, ++sequence);
      return true;
    },
    cancel(lease: NavigationSourceLease) {
      // 旧请求的失败回调不能释放返回页面后新取得的锁。
      if (owners.get(lease.key) === lease) owners.delete(lease.key);
    },
    generation(key: string) {
      if (!generations.has(key)) generations.set(key, ++sequence);
      return generations.get(key)!;
    },
    restore(key: string) { owners.delete(key); generations.set(key, ++sequence); },
    retain(keys: Iterable<string>) {
      const alive = new Set(keys);
      for (const key of owners.keys()) if (!alive.has(key)) owners.delete(key);
      for (const key of generations.keys()) if (!alive.has(key)) generations.delete(key);
    },
    isLocked(key: string) { return owners.has(key); },
    clear() { owners.clear(); generations.clear(); },
  };
}

let eventSource: string | undefined;
/** 仅限定同步事件调用；异步业务应在 await 前通过 usePageNavigation 绑定来源。 */
export function withNavigationSource<T>(key: string, action: () => T): T {
  const previous = eventSource;
  eventSource = key;
  try { return action(); } finally { eventSource = previous; }
}

export function getNavigationSource(): string | undefined { return eventSource; }
