import { boundedInteger } from './controls.ts';
import type { MzSelectionValue } from './selection.ts';
export interface MzWaterfallItem { key: MzSelectionValue; height?: number; data?: unknown }
export interface MzWaterfallEntry { item: MzWaterfallItem; index: number; height: number }
export interface MzWaterfallPosition { key: MzSelectionValue; index: number; column: number; left: number; top: number; width: number; height: number }
export function waterfallItems(items: readonly MzWaterfallItem[]) {
  const keys = new Map<MzSelectionValue, number>();
  for (const item of items) if (item) keys.set(item.key, (keys.get(item.key) ?? 0) + 1);
  return items.map((item, index) => ({ item, index })).filter(({ item }) => item && (typeof item.key === 'string' || (typeof item.key === 'number' && Number.isFinite(item.key))) && keys.get(item.key) === 1);
}
/** Explicit-height masonry: no hidden measurement, waiting or data mutation. */
export function waterfallColumns(items: readonly MzWaterfallItem[], count: number, gap: number): MzWaterfallEntry[][] {
  const columns: MzWaterfallEntry[][] = Array.from({ length: boundedInteger(count, 2, 1, 6) }, () => []);
  const heights = columns.map(() => 0);
  waterfallItems(items).forEach(({ item, index }) => {
    const column = heights.indexOf(Math.min(...heights)); const height = boundedInteger(item.height, 120, 1, 10000);
    columns[column].push({ item, index, height }); heights[column] += height + boundedInteger(gap, 12, 0, 100);
  });
  return columns;
}

/** All heights are actual measurements at this column width, never estimates. */
export function measuredWaterfall(items: ReturnType<typeof waterfallItems>, sizes: readonly number[], width: number, count: number, gap: number) {
  const heights = Array.from({ length: count }, () => 0);
  const positions: MzWaterfallPosition[] = items.map(({ item, index }, itemIndex) => {
    const column = heights.indexOf(Math.min(...heights)); const height = sizes[itemIndex]!;
    const top = heights[column]!; heights[column] = top + height + gap;
    return { key: item.key, index, column, left: column * (width + gap), top, width, height };
  });
  return { positions, height: Math.max(0, ...heights.map(height => height ? height - gap : 0)) };
}
