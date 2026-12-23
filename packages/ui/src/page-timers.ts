/** 逻辑句柄不随暂停/恢复而改变，旧回调不会误清同号的宿主定时器。 */
type Handle = ReturnType<typeof setTimeout>;
type Timer = {
  handle?: Handle; start: () => void; remaining: number; due: number; foreground: boolean;
};
export function createPageTimers(alive: () => boolean, visible: () => boolean, change: (delta: number) => void, late: () => void) {
  const tasks = new Map<Handle, Timer>();
  function clear(id?: Handle | null) {
    if (id == null) return;
    const task = tasks.get(id);
    if (!task) return;
    tasks.delete(id);
    if (task.handle != null) clearTimeout(task.handle);
    change(-1);
  }
  function schedule(fn: () => void, delay: number, repeat: boolean, foreground: boolean) {
    // 冻结后放入 Vue ref 或 reactive 集合不会被代理，取回后仍能精确清理。
    const id = Object.freeze({}) as Handle;
    if (!alive()) { late(); return id; }
    const ms = Math.max(0, Number(delay) || 0);
    const task: Timer = { remaining: ms, due: 0, foreground, start() {
      if (task.handle != null || !tasks.has(id) || (foreground && !visible())) return;
      task.due = Date.now() + task.remaining;
      const handle = setTimeout(() => {
        if (task.handle !== handle || !tasks.has(id) || !alive()) return;
        task.handle = undefined;
        if (repeat) { task.remaining = ms; task.start(); }
        else clear(id);
        fn();
      }, task.remaining);
      task.handle = handle;
    } };
    tasks.set(id, task);
    change(1);
    task.start();
    return id;
  }
  function api(foreground: boolean) {
    return {
      setTimeout: <A extends unknown[]>(fn: (...args: A) => void, ms = 0, ...args: A) => schedule(() => fn(...args), ms, false, foreground),
      setInterval: <A extends unknown[]>(fn: (...args: A) => void, ms = 0, ...args: A) => schedule(() => fn(...args), ms, true, foreground),
      clearTimeout: clear, clearInterval: clear,
    };
  }
  return {
    foreground: api(true), lifetime: api(false),
    pause() {
      for (const task of tasks.values()) if (task.foreground && task.handle != null) {
        clearTimeout(task.handle); task.handle = undefined;
        task.remaining = Math.max(0, task.due - Date.now());
      }
    },
    resume() { for (const task of tasks.values()) task.start(); },
    dispose() { for (const id of tasks.keys()) clear(id); },
  };
}
