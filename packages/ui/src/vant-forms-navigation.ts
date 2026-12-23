/** Mizar-owned portable behavior, inspired by the Vant 4 component contracts.
 * No Vant source code or browser event implementation is copied here. */
export type MzSpaceSize = number | string;
export function portableSize(value: MzSpaceSize | undefined, fallback = 8, maximum = 512): string {
  if (typeof value === 'number' && Number.isFinite(value)) return `${Math.min(maximum, Math.max(0, value))}px`;
  if (typeof value === 'string' && /^(?:\d+(?:\.\d+)?)(?:rpx|px|rem|em|vw|vh|%)$/.test(value.trim())) return value.trim();
  return `${fallback}px`;
}
export function fieldText(value: unknown, maxlength = -1): string {
  const result = value == null ? '' : String(value);
  return Number.isFinite(maxlength) && maxlength >= 0 ? Array.from(result).slice(0, Math.floor(maxlength)).join('') : result;
}
export type MzSelectionId = string | number;
export interface MzSidebarItem { title: string; disabled?: boolean; dot?: boolean; badge?: string | number }
export interface MzTreeSelectChild { id: MzSelectionId; text: string; disabled?: boolean }
export interface MzTreeSelectItem { text: string; children?: MzTreeSelectChild[]; disabled?: boolean; dot?: boolean; badge?: string | number }
export function selectionIndex(value: unknown, length: number): number {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 && number < length ? number : -1;
}
export function toggleTreeSelection(current: MzSelectionId | MzSelectionId[] | null, id: MzSelectionId, max = Infinity): MzSelectionId | MzSelectionId[] | undefined {
  if (!Array.isArray(current)) return id;
  const result = [...new Set(current)];
  const found = result.indexOf(id);
  if (found >= 0) { result.splice(found, 1); return result; }
  const limit = max === Infinity ? Infinity : Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 0;
  if (result.length >= limit) return undefined;
  return [...result, id];
}
