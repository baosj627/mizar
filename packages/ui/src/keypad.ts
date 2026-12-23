import { boundedInteger } from './controls.ts';
export interface MzKeyboardKey { value: string; label?: string; disabled?: boolean; action?: 'delete' }
export function customKeyboardKeys(keys: readonly MzKeyboardKey[]): MzKeyboardKey[] {
  const counts = new Map<string, number>(); for (const key of keys) if (key) counts.set(key.value, (counts.get(key.value) ?? 0) + 1);
  return keys.filter(key => key && typeof key.value === 'string' && key.value.length > 0 && counts.get(key.value) === 1);
}
export function customKeyboardValue(value: unknown, maxlength: number): string { return Array.from(String(value ?? '')).slice(0, boundedInteger(maxlength, 32, 1, 100)).join(''); }
export function applyCustomKeyboardKey(value: unknown, key: MzKeyboardKey, maxlength: number): string {
  const normalized = customKeyboardValue(value, maxlength);
  if (key.disabled) return normalized;
  return key.action === 'delete' ? Array.from(normalized).slice(0, -1).join('') : customKeyboardValue(normalized + key.value, maxlength);
}
export function codeLength(value = 6): number { return boundedInteger(value, 6, 1, 12); }
export function normalizeCode(value: unknown, length = 6): string { return String(value ?? '').replace(/\D/g, '').slice(0, codeLength(length)); }
export function normalizeKeypad(value: unknown, decimal: boolean, maxlength: number): string {
  const limit = boundedInteger(maxlength, 32, 1, 100);
  const input = String(value ?? '').replace(decimal ? /[^\d.]/g : /\D/g, '');
  const dot = input.indexOf('.');
  const normalized = dot < 0 ? input : input.slice(0, dot + 1) + input.slice(dot + 1).replace(/\./g, '');
  return normalized.slice(0, limit);
}
export function applyKeypadKey(value: unknown, key: string, decimal: boolean, maxlength: number): string {
  const normalized = normalizeKeypad(value, decimal, maxlength);
  if (key === 'delete') return normalized.slice(0, -1);
  if (key === '.') return !decimal || normalized.includes('.') ? normalized : normalizeKeypad((normalized || '0') + '.', true, maxlength);
  return /^\d$/.test(key) ? normalizeKeypad(normalized + key, decimal, maxlength) : normalized;
}
