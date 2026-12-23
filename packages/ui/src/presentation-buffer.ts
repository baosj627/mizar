/** 只合并有限窗口的显示快照，不承接原始消息、持久化或业务事件。 */
export function createPresentationBuffer<T>(options: {
  read(): readonly T[];
  write(values: T[]): void;
  key(value: T): string;
  limit?: number;
  /** 仅在每次修改（含 key 变化）都替换整个数组时开启；同一批追加只索引当前窗口一次。 */
  immutableSnapshots?: boolean;
  busy?(): boolean;
  schedule?(run: () => void): () => void;
}) {
  const limit = options.limit ?? 80;
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new RangeError('显示窗口上限必须是 1–1000 的整数');
  const pending = new Map<string, T>();
  let index: { values: readonly T[]; keys: Map<string, T> } | undefined;
  function indexWindow(values: readonly T[]) {
    if (index?.values === values) return index.keys;
    const keys = new Map(values.map(value => [options.key(value), value]));
    if (options.immutableSnapshots) index = { values, keys };
    return keys;
  }
  let disposed = false, cancel: (() => void) | undefined, generation = 0;
  const schedule = options.schedule ?? (run => { const timer = setTimeout(run, 16); return () => clearTimeout(timer); });
  function retire() { generation++; cancel?.(); cancel = undefined; }
  function wake() {
    if (disposed || !pending.size) return;
    if (options.busy?.()) { retire(); return; }
    if (cancel) return;
    const version = generation;
    let delivered = false;
    const scheduledCancel = schedule(() => {
      delivered = true;
      if (disposed || version !== generation) return;
      cancel = undefined;
      if (options.busy?.()) return;
      const merged = indexWindow(options.read());
      index = undefined;
      for (const [key, value] of pending) if (!merged.has(key)) merged.set(key, value);
      pending.clear();
      options.write([...merged.values()].slice(-limit));
    });
    if (!delivered) cancel = scheduledCancel;
  }
  return {
    append(value: T) {
      if (disposed) return;
      const key = options.key(value);
      if (pending.has(key)) return;
      const values = options.read();
      if (options.immutableSnapshots ? indexWindow(values).has(key) : values.some(item => options.key(item) === key)) return;
      pending.set(key, value);
      while (pending.size > limit) pending.delete(pending.keys().next().value!);
      wake();
    },
    wake,
    clear() { retire(); pending.clear(); index = undefined; },
    dispose() { if (disposed) return; disposed = true; retire(); pending.clear(); index = undefined; },
    get pending() { return pending.size; },
  };
}
