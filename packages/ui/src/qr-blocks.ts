/** Merge dark runs vertically only if their entire horizontal span matches. */
export function qrMatrixBlocks(rows: readonly (readonly boolean[])[], border = 0) {
  type Run = { x: number; y: number; width: number; height: number };
  const runs: Run[] = [];
  let previous = new Map<number, Run>();
  for (const [y, row] of rows.entries()) {
    const current = new Map<number, Run>();
    for (let x = 0; x < row.length;) {
      if (!row[x]) { x++; continue; }
      const start = x;
      while (x < row.length && row[x]) x++;
      let run = previous.get(start);
      if (run && run.width === x - start) run.height++;
      else {
        run = { x: start, y, width: x - start, height: 1 };
        runs.push(run);
      }
      current.set(start, run);
    }
    previous = current;
  }
  const percent = (n: number) => `${n / (rows.length + 2 * border) * 100}%`;
  return runs.map(({ x, y, width, height }) => ({
    key: `${y}-${x}`, left: percent(x + border), top: percent(y + border),
    width: percent(width), height: percent(height),
  }));
}
