/** Never leak a DOM, Lynx or mini-program event into business pages. */
export interface MzInputProps {
  /** Bind a real mz.createInputContext owner; immutable during this mount. */
  inputId?: string;
  modelValue?: string;
  placeholder?: string;
  disabled?: boolean;
  type?: 'text' | 'number' | 'digit';
  password?: boolean;
  maxlength?: number;
}
/** Numeric-limit renderers cannot accept -1; compatible adapters may retain it. */
export function resolveInputMaxlength(maxlength: number | undefined, requiresNumericLimit: boolean): number {
  const limit = Number.isFinite(maxlength) && maxlength! >= 0 ? Math.floor(maxlength!) : -1;
  // Web Core currently slices value.substring(0, maxlength), which clears the
  // input for -1. This is the HTML signed-long maximum, effectively unlimited.
  return requiresNumericLimit && limit < 0 ? 2147483647 : limit;
}
export function inputIsComposing(event: unknown): boolean {
  const value = event as { isComposing?: boolean; detail?: { isComposing?: boolean } } | null;
  return !!(value?.isComposing || value?.detail?.isComposing);
}
export function normalizeInputValue(event: unknown): string {
  return readInputValue(event) ?? '';
}
/** Blur/focus can omit the value; distinguish absence from an intentional clear. */
export function readInputValue(event: unknown): string | undefined {
  if (typeof event === 'string') return event;
  if (!event || typeof event !== 'object') return undefined;
  const input = event as { detail?: { value?: unknown; text?: unknown }; target?: { value?: unknown } };
  const value = input.detail?.value ?? input.detail?.text ?? input.target?.value;
  return typeof value === 'string' ? value : value === null || value === undefined ? undefined : String(value);
}
