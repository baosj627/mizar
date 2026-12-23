/** 小窗保留一个原页面实例。宿主提供响应式存储和离开守卫，不复制参数或播放器。 */
export function createFloatingRouteSlot<T extends { key: string | number }>(state: { value: T | null }) {
  const peek = (key: T['key']) => state.value?.key === key ? state.value : null;
  return {
    get current() { return state.value; },
    peek,
    /** 只从栈顶摘下，原栈保持不变，供导航宿主计算可见性变化。 */
    detach(stack: readonly T[], key: T['key'], allowed: (source: T, target: T) => boolean) {
      const source = stack[stack.length - 1], target = stack[stack.length - 2];
      if (state.value || !source || source.key !== key || !target || !allowed(source, target)) return null;
      state.value = source;
      return { source, target, stack: stack.slice(0, -1) };
    },
    withFloating(entries: T[]) {
      const current = state.value;
      return !current || entries.some(item => item.key === current.key) ? entries : [...entries, current];
    },
    /** 还原须在离开守卫放行后按原 key 领取，过期回调不能释放别的窗口。 */
    release(key: T['key'] | undefined) {
      const entry = key === undefined ? null : peek(key);
      if (entry) state.value = null;
      return entry;
    }
  };
}
