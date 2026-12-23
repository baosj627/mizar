export interface MzSliderProps { modelValue?: number; min?: number; max?: number; step?: number; disabled?: boolean; showValue?: boolean; showButtons?: boolean; label?: string }
export interface SliderControlProps { value: number; min: number; max: number; step: number; disabled: boolean; label: string }
export function sliderRange(min = 0, max = 100, step = 1) {
  const finite = [min, max, step].every(Number.isFinite); const span = max - min;
  const increments = span / step;
  // The native Taro slider requires the step to divide the range. Invalid
  // contracts are disabled consistently; no target silently uses another step.
  const valid = finite && span > 0 && Number.isFinite(span) && step > 0 && Math.abs(increments - Math.round(increments)) < 1e-7;
  return { min: finite && max > min ? min : 0, max: finite && max > min ? max : 100, step: Number.isFinite(step) && step > 0 ? step : 1, valid };
}
export function sliderValue(value: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  return Number(Math.min(max, Math.max(min, min + Math.round((clamped - min) / step) * step)).toFixed(10));
}
export function sliderEventValue(event: unknown): number | null {
  const raw = event && typeof event === 'object' ? (event as { detail?: { value?: unknown } }).detail?.value : event;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}
