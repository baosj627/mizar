export function normalizeNumber(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER, fallback = min): number {
  const low = Number.isFinite(min) ? min : 0;
  const high = Number.isFinite(max) ? Math.max(low, max) : Number.MAX_SAFE_INTEGER;
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Math.max(low, Math.min(high, Number.isFinite(number) ? number : Number.isFinite(fallback) ? fallback : low));
}
export function stepNumber(value: number, direction: 1 | -1, step = 1, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const amount = Number.isFinite(step) && step > 0 ? step : 1;
  return normalizeNumber(Number((normalizeNumber(value, min, max) + direction * amount).toFixed(8)), min, max);
}
