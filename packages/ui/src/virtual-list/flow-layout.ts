export interface FlowRow { id: string; estimate?: number; fullSpan?: boolean }
export interface FlowCell { index: number; key: string; main: number; size: number; cross: number; crossSize: number }
/** 数据或实测尺寸变化时重建索引；滚动时按列二分，不逐条遍历业务数据。 */
export function createFlowLayout(rows: readonly FlowRow[], measured: ReadonlyMap<string, number>, options: {
  crossSize: number; estimate: number; columns: number; waterfall?: boolean; horizontal?: boolean;
}) {
  const columns = options.horizontal ? 1 : Math.max(1, Math.min(12, Math.floor(options.columns) || 1));
  const ends = Array(columns).fill(0) as number[], lanes: FlowCell[][] = Array.from({ length: columns }, () => []);
  const cells: FlowCell[] = [], width = Math.max(1, options.crossSize) / columns;
  let column = 0, rowStart = 0;
  rows.forEach((row, index) => {
    const size = Math.max(1, Math.min(10000, measured.get(row.id) ?? row.estimate ?? options.estimate));
    let lane = 0, main = 0;
    if (row.fullSpan && !options.horizontal) { main = Math.max(...ends); column = 0; rowStart = main + size; ends.fill(rowStart); }
    else if (options.waterfall) { lane = ends.indexOf(Math.min(...ends)); main = ends[lane]!; ends[lane] = main + size; }
    else {
      if (column === 0) rowStart = Math.max(...ends);
      lane = column; main = rowStart; ends[lane] = main + size; column = (column + 1) % columns;
    }
    const cell = { index, key: row.id, main, size, cross: row.fullSpan ? 0 : lane * width, crossSize: row.fullSpan ? Math.max(1, options.crossSize) : width };
    cells.push(cell); lanes[lane]!.push(cell);
  });
  const total = Math.max(0, ...ends);
  return { cells, total, visible(offset: number, viewport: number, overscan = 3) {
    const selected = new Map<number, FlowCell>();
    for (const lane of lanes) {
      let lo = 0, hi = lane.length;
      while (lo < hi) { const mid = (lo + hi) >>> 1; if (lane[mid]!.main + lane[mid]!.size <= offset) lo = mid + 1; else hi = mid; }
      const start = Math.max(0, lo - overscan);
      let end = lo; while (end < lane.length && lane[end]!.main < offset + viewport) end++;
      for (let i = start; i < Math.min(lane.length, end + overscan); i++) selected.set(lane[i]!.index, lane[i]!);
    }
    return [...selected.values()].sort((a, b) => a.index - b.index).slice(0, 256);
  } };
}
