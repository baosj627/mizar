import { MizarError } from '../../core/src/errors.ts';
export interface MzVirtualListProps<T = unknown> {
  /** 数据模式的记录；省略时使用 MzVirtualListItem 声明各行。 */
  items?: readonly T[];
  /** 固定施加的行高，或默认 auto 自然行高；App 由原生列表布局。 */
  itemHeight?: number | readonly number[] | 'auto';
  itemKey?: string; overscan?: number;
  /** Invalidate natural measurements after external image/font/slot layout changes. */
  measurementKey?: string | number;
  /** 配合 itemHeight="auto"，只测量可见行；未显示的行暂用此逻辑像素高度。 */
  estimatedItemHeight?: number;
  /** 仅 H5 / 小程序旧页面使用外层滚动 owner；App 应把 header/footer 合并到同一列表。 */
  embedded?: boolean;
}
/** 声明式列表允许不传 items，逐项使用 MzVirtualListItem；与数据模式共享原生回收机制。 */
export type MzVirtualListSurfaceProps<T = unknown> = MzVirtualListProps<T> & { virtual?: boolean };
/** 内部旧嵌入窗口保持显式数据与行高；不用于 App 主滚动。 */
export type MzVirtualListWindowProps<T = unknown> = MzVirtualListProps<T> & {
  items: readonly T[]; itemHeight: number | readonly number[] | 'auto';
  resetInitialAnchor?: boolean;
};
export interface VirtualRange { start: number; end: number; totalHeight: number }
/** 组件 ref 的滚动适配契约；返回 true 仅表示命令已派发。 */
export interface VirtualListScrollOptions { alignTo?: 'top' | 'bottom'; offset?: number; animated?: boolean }
export interface VirtualListSnapshot { count: number; totalHeight: number; start: number; end: number; origin: number; viewportHeight: number }
function virtualListMetadata(items: readonly unknown[], key: string, overscan: number) {
  if (!Array.isArray(items) || items.length > 20_000 || typeof key !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key) || !Number.isInteger(overscan) || overscan < 0 || overscan > 32) throw new MizarError('INVALID_ARGUMENT', 'Virtual lists require unique row keys and bounded items/overscan');
  const keys: (string | number)[] = [], seen = new Set<string | number>();
  for (let index = 0; index < items.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(items, String(index));
    if (!descriptor || !('value' in descriptor)) throw new MizarError('INVALID_ARGUMENT', 'Virtual items cannot contain holes or getters');
    // 先校验 own value，再正常读取，让 Vue 跟踪索引/key 变更；不执行被禁止的 getter。
    const item = items[index];
    const field = item && typeof item === 'object' ? Object.getOwnPropertyDescriptor(item, key) : undefined;
    const value = field && 'value' in field ? (item as Record<string, unknown>)[key] : undefined;
    if (!(typeof value === 'string' && value.length > 0 && value.length <= 128) && !(typeof value === 'number' && Number.isSafeInteger(value)) || seen.has(value)) throw new MizarError('INVALID_ARGUMENT', 'Virtual item keys must be unique own scalar fields'); seen.add(value); keys.push(value);
  }
  return { keys, overscan, count: items.length };
}
/** Applied row sizes, not guesses of natural variable content height. */
export function virtualListLayout(items: readonly unknown[], height: number | readonly number[], key = 'id', overscan = 3) {
  const metadata = virtualListMetadata(items, key, overscan);
  const validHeight = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 10_000;
  let totalHeight = 0, heights: number[] | undefined, offsets: number[] | undefined;
  if (Array.isArray(height)) {
    if (height.length !== items.length) throw new MizarError('INVALID_ARGUMENT', 'Virtual row heights must match the item count');
    heights = []; offsets = [0];
    for (let index = 0; index < items.length; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(height, String(index)), value = descriptor && 'value' in descriptor ? height[index] : undefined;
      if (!validHeight(value) || (totalHeight += value) > 4_000_000) throw new MizarError('INVALID_ARGUMENT', 'Virtual row heights must be bounded own numbers without holes or getters');
      heights.push(value); offsets.push(totalHeight);
    }
  } else {
    if (!validHeight(height) || items.length * height > 4_000_000) throw new MizarError('INVALID_ARGUMENT', 'Virtual lists require a bounded finite fixed height');
    totalHeight = items.length * height;
  }
  return { ...metadata, totalHeight, height: typeof height === 'number' ? height : null, heights, offsets };
}

/** UI-private accumulator. Only real measurements populate an exact prefix;
 * there are no estimated/unseen rows or public layout until all rows are read. */
export function createNaturalVirtualListMeasurements(items: readonly unknown[], key = 'id', overscan = 3) {
  const metadata = virtualListMetadata(items, key, overscan), heights: number[] = [], offsets = [0];
  let width: number | null = null;
  return {
    ...metadata,
    get width() { return width; },
    get measuredCount() { return heights.length; },
    complete: () => heights.length === metadata.count,
    nextBatch: () => ({ start: heights.length, end: Math.min(metadata.count, heights.length + 256) }),
    record(start: number, actualWidth: number, measured: readonly number[]) {
      if (start !== heights.length || !Number.isFinite(actualWidth) || actualWidth <= 0 || width !== null && Math.abs(actualWidth - width) > 1 || !Array.isArray(measured) || !measured.length || measured.length > 256 || start + measured.length > metadata.count) throw new MizarError('UNSUPPORTED', 'Natural rows require an exact ordered measurement at one current width');
      const batch: number[] = []; let total = offsets[offsets.length - 1]!;
      for (let index = 0; index < measured.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(measured, String(index)), value = descriptor && 'value' in descriptor ? descriptor.value : undefined;
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 10_000 || (total += value) > 4_000_000) throw new MizarError('RESOURCE_EXHAUSTED', 'Actual natural row geometry exceeds the existing list bounds');
        batch.push(value);
      }
      width ??= actualWidth;
      for (const height of batch) { heights.push(height); offsets.push(offsets[offsets.length - 1]! + height); }
    },
    layout() {
      if (heights.length !== metadata.count) throw new MizarError('UNSUPPORTED', 'Natural row measurement has not completed');
      return { ...metadata, keys: [...metadata.keys], heights: [...heights], offsets: [...offsets], height: null, totalHeight: offsets[offsets.length - 1]! };
    },
  };
}
export function virtualListRange(layout: ReturnType<typeof virtualListLayout>, listTop: number, viewportTop: number, viewportHeight: number): VirtualRange {
  if (![listTop, viewportTop, viewportHeight].every(Number.isFinite) || viewportHeight <= 0) throw new MizarError('UNSUPPORTED', 'Virtual rows require the real current viewport and list origin');
  const relativeTop = viewportTop - listTop, relativeBottom = relativeTop + viewportHeight;
  if (relativeBottom <= 0 || relativeTop >= layout.totalHeight || layout.count === 0) return { start: 0, end: 0, totalHeight: layout.totalHeight };
  // Half-open rows: a row ending at the viewport top is outside; a row starting
  // at the viewport bottom is outside. Prefix lookup stays O(log n).
  let first: number, last: number;
  if (layout.offsets) {
    const lowerBound = (value: number, strict: boolean) => { let lo = 0, hi = layout.offsets!.length; while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (layout.offsets![mid]! < value || strict && layout.offsets![mid] === value) lo = mid + 1; else hi = mid; } return lo; };
    first = lowerBound(Math.max(0, relativeTop), true) - 1;
    last = lowerBound(Math.min(layout.totalHeight, relativeBottom), false);
  } else {
    first = Math.floor(Math.max(0, relativeTop) / layout.height!);
    last = Math.ceil(Math.min(layout.totalHeight, relativeBottom) / layout.height!);
  }
  const start = Math.max(0, first - layout.overscan), end = Math.min(layout.count, last + layout.overscan);
  if (end - start > 256) throw new MizarError('RESOURCE_EXHAUSTED', 'The viewport requires more than the bounded virtual row quota');
  return { start, end, totalHeight: layout.totalHeight };
}

/** 增量模式私有高度索引。滚动查找和单行测高均为 O(log n)，不扫描业务对象。 */
export function createEstimatedVirtualListMeasurements(items: readonly unknown[], estimate: number, key = 'id', overscan = 3) {
  type Key = string | number;
  let metadata = virtualListMetadata(items, key, overscan);
  let heights: number[] = [], tree: number[] = [], indexes = new Map<Key, number>();
  const measured = new Map<Key, number>();
  let total = 0;
  const validHeight = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 10_000;
  function prefix(end: number) { let sum = 0; for (let cursor = end; cursor > 0; cursor -= cursor & -cursor) sum += tree[cursor]!; return sum; }
  function add(index: number, delta: number) { for (let cursor = index + 1; cursor < tree.length; cursor += cursor & -cursor) tree[cursor]! += delta; }
  /** 返回从零起的第一条 bottom > offset 的行。 */
  function indexAt(offset: number) {
    let index = 0, sum = 0, bit = 1;
    while (bit * 2 <= metadata.count) bit *= 2;
    for (; bit > 0; bit = Math.floor(bit / 2)) { const next = index + bit; if (next <= metadata.count && sum + tree[next]! <= offset) { index = next; sum += tree[next]!; } }
    return index;
  }
  function reconcile(next: readonly unknown[], nextEstimate = estimate, nextKey = key, nextOverscan = overscan, reset = false) {
    if (!validHeight(nextEstimate)) throw new MizarError('INVALID_ARGUMENT', 'Estimated row height must be a bounded positive logical-pixel number');
    const nextMetadata = virtualListMetadata(next, nextKey, nextOverscan);
    const retained = reset || nextKey !== key ? new Map<Key, number>() : measured;
    const nextHeights = nextMetadata.keys.map(value => retained.get(value) ?? nextEstimate);
    const nextTotal = nextHeights.reduce((sum, value) => sum + value, 0);
    if (nextTotal > 4_000_000) throw new MizarError('INVALID_ARGUMENT', 'Estimated virtual list height exceeds the existing bound');
    metadata = nextMetadata; estimate = nextEstimate; key = nextKey; overscan = nextOverscan;
    heights = nextHeights; total = nextTotal; tree = Array(heights.length + 1).fill(0); indexes = new Map(metadata.keys.map((value, index) => [value, index]));
    if (reset || retained !== measured) measured.clear();
    for (const value of measured.keys()) if (!indexes.has(value)) measured.delete(value);
    // 翻页时线性建立索引；后续单行修正才使用 O(log n) 更新。
    for (let cursor = 1; cursor < tree.length; cursor++) {
      tree[cursor]! += heights[cursor - 1]!;
      const parent = cursor + (cursor & -cursor); if (parent < tree.length) tree[parent]! += tree[cursor]!;
    }
  }
  reconcile(items);
  return {
    get keys() { return metadata.keys; }, get count() { return metadata.count; }, get totalHeight() { return total; }, get measuredCount() { return measured.size; },
    reconcile,
    row(index: number) { return { key: metadata.keys[index]!, top: prefix(index), height: heights[index]! }; },
    measured(key: Key) { return measured.has(key); },
    anchor(top: number) { if (!Number.isFinite(top) || top < 0 || top >= total || !metadata.count) return null; const index = indexAt(top); return { key: metadata.keys[index]!, index, offset: top - prefix(index) }; },
    anchorTop(anchor: { key: Key; index: number; offset: number } | null) { if (!anchor || !metadata.count) return null; const index = indexes.get(anchor.key) ?? Math.min(anchor.index, metadata.count - 1); return prefix(index) + Math.min(anchor.offset, Math.max(0, heights[index]! - 1)); },
    record(values: readonly { key: Key; height: number }[]) {
      const updates: { key: Key; index: number; height: number; delta: number }[] = []; let nextTotal = total; const seen = new Set<Key>();
      for (const value of values) {
        if (!validHeight(value.height) || seen.has(value.key)) throw new MizarError('RESOURCE_EXHAUSTED', 'Visible natural rows require bounded unique geometry');
        seen.add(value.key); const index = indexes.get(value.key); if (index === undefined) continue;
        const height = Math.round(value.height * 100) / 100, delta = height - heights[index]!;
        nextTotal += delta; updates.push({ key: value.key, index, height, delta });
      }
      if (nextTotal > 4_000_000) throw new MizarError('RESOURCE_EXHAUSTED', 'Measured virtual list height exceeds the existing bound');
      let changed = false;
      for (const value of updates) { measured.set(value.key, value.height); if (Math.abs(value.delta) >= .25) { heights[value.index] = value.height; total += value.delta; add(value.index, value.delta); changed = true; } }
      return changed;
    },
    range(top: number, height: number): VirtualRange {
      if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) throw new MizarError('UNSUPPORTED', 'Estimated rows require a real viewport');
      const bottom = top + height;
      if (bottom <= 0 || top >= total || metadata.count === 0) return { start: 0, end: 0, totalHeight: total };
      const first = indexAt(Math.max(0, top));
      const last = indexAt(Math.min(total, bottom - .000001));
      const start = Math.max(0, first - metadata.overscan), end = Math.min(metadata.count, last + 1 + metadata.overscan);
      if (end - start > 256) throw new MizarError('RESOURCE_EXHAUSTED', 'The viewport requires more than the bounded virtual row quota');
      return { start, end, totalHeight: total };
    },
  };
}
