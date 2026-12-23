export interface MzCountdownParts { total: number; days: number; hours: number; minutes: number; seconds: number; milliseconds: number }
export function durationMs(value: number): number { return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0; }
export function countdownParts(value: number): MzCountdownParts {
  const total = durationMs(value); const seconds = Math.floor(total / 1000);
  return { total, days: Math.floor(seconds / 86400), hours: Math.floor(seconds / 3600) % 24, minutes: Math.floor(seconds / 60) % 60, seconds: seconds % 60, milliseconds: total % 1000 };
}
export function formatCountdown(value: number, format: string): string {
  const parts = countdownParts(value);
  const values: Record<string, string> = { DD: String(parts.days).padStart(2, '0'), HH: String(format.includes('DD') ? parts.hours : Math.floor(parts.total / 3600000)).padStart(2, '0'), mm: String(parts.minutes).padStart(2, '0'), ss: String(parts.seconds).padStart(2, '0'), SSS: String(parts.milliseconds).padStart(3, '0') };
  return format.replace(/DD|HH|mm|ss|SSS/g, token => values[token]);
}
export function finiteCount(value: number, fallback = 0): number { return Number.isFinite(value) ? value : fallback; }
export function interpolateCount(start: number, end: number, elapsed: number, duration: number): number {
  const ratio = durationMs(duration) === 0 ? 1 : Math.min(1, Math.max(0, elapsed / durationMs(duration)));
  return finiteCount(start) * (1 - ratio) + finiteCount(end) * ratio;
}
