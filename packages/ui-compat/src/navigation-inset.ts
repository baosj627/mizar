/** Reserve the native menu row, without changing the physical safe-area value.
 * Legacy pages have arbitrary right actions, so moving their complete original
 * navigation row below the capsule is safer than hiding or squeezing actions. */
export function resolveCompatNavigationTop(top: number, width: number, height: number, rectangle?: unknown): number {
  const safe = Number.isFinite(top) && top >= 0 ? top : 0;
  if (!rectangle || typeof rectangle !== 'object') return safe;
  const rect = rectangle as Record<string, unknown>;
  const { left, right, top: menuTop, bottom } = rect;
  if (![left, right, menuTop, bottom, width, height].every(value => typeof value === 'number' && Number.isFinite(value))) return safe;
  const x1 = left as number, x2 = right as number, y1 = menuTop as number, y2 = bottom as number;
  if (x1 < 0 || x2 <= x1 || x2 > width || y1 < safe || y2 <= y1 || y2 > height) return safe;
  // Mirror the real gap above the capsule; keep at least 4 logical pixels.
  return Math.max(safe, Math.min(height, y2 + Math.max(4, y1 - safe)));
}
