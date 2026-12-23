import { selectionOptions } from './selection.ts';
import type { MzPickerOption, MzSelectionValue } from './selection.ts';

export type MzCheckboxOption = MzPickerOption;
export interface MzTabsItem extends MzPickerOption { badge?: string | number }
export interface MzStepItem { title: string; description?: string; status?: 'wait' | 'process' | 'finish' | 'error'; disabled?: boolean }
export interface MzCollapseItem { value: MzSelectionValue; title: string; content?: string; disabled?: boolean }
export type MzProgressStatus = 'normal' | 'success' | 'warning' | 'error';

export function boundedInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? Math.floor(value as number) : fallback));
}
export function selectedValues(options: readonly MzPickerOption[], values: readonly MzSelectionValue[] | undefined): MzSelectionValue[] {
  const known = new Set(selectionOptions(options).map(option => option.value));
  return [...new Set(Array.isArray(values) ? values : [])].filter(value => known.has(value));
}
export function checkboxBounds(min = 0, max = Number.MAX_SAFE_INTEGER): { min: number; max: number } {
  const lower = boundedInteger(min, 0, 0, Number.MAX_SAFE_INTEGER);
  return { min: lower, max: boundedInteger(max, Number.MAX_SAFE_INTEGER, lower, Number.MAX_SAFE_INTEGER) };
}
export function ratingCount(count = 5): number { return boundedInteger(count, 5, 1, 20); }
export function normalizedRating(value: number, count: number, half = false): number {
  const step = half ? 2 : 1;
  return Math.round(Math.min(ratingCount(count), Math.max(0, Number.isFinite(value) ? value : 0)) * step) / step;
}
export function stepStatus(item: MzStepItem, index: number, current: number): NonNullable<MzStepItem['status']> {
  if (item.status) return item.status;
  const active = Number.isFinite(current) ? Math.floor(current) : -1;
  return index < active ? 'finish' : index === active ? 'process' : 'wait';
}
export function collapseOptions(items: readonly MzCollapseItem[]): MzCollapseItem[] {
  return selectionOptions(items.map(item => ({ ...item, label: item.title })));
}
export function paginationState(total: number, pageSize: number, value: number) {
  const count = boundedInteger(total, 0, 0, Number.MAX_SAFE_INTEGER);
  const size = boundedInteger(pageSize, 10, 1, Number.MAX_SAFE_INTEGER);
  const pages = Math.max(1, Math.ceil(count / size));
  return { total: count, pageSize: size, pages, current: boundedInteger(value, 1, 1, pages) };
}
export function progressPercentage(value: number): number {
  return Math.round(Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0)) * 100) / 100;
}
