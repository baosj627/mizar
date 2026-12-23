import { dateRange, daysInMonth, formatDateValue, parseDateValue } from './selection-date.ts';
import type { MzDateParts, MzDateRange } from './selection-date.ts';
import { lunarDateInfo } from '../../core/src/calendar-data.ts';
import type { LunarDateInfo } from '../../core/src/calendar-data.ts';
declare const __MIZAR_MODULES__: { lunar: boolean } | undefined;
const lunarIncluded = typeof __MIZAR_MODULES__ === 'undefined' || __MIZAR_MODULES__.lunar;
export type MzCalendarMode = 'single' | 'multiple' | 'range';
export type MzCalendarValue = string | string[];
export interface MzCalendarDay { date: string; day: number; disabled: boolean; selected: boolean; inRange: boolean; lunar?: LunarDateInfo; detailLabel?: string }
export function calendarAllowed(value: string, range: MzDateRange | undefined, disabledDates: readonly string[]): boolean { return !!range && !!parseDateValue(value) && value >= range.minValue && value <= range.maxValue && !disabledDates.includes(value); }
export function calendarDraft(value: MzCalendarValue | undefined, mode: MzCalendarMode, range: MzDateRange | undefined, disabledDates: readonly string[]): string[] {
  const values = (Array.isArray(value) ? value : typeof value === 'string' ? [value] : []).filter(date => calendarAllowed(date, range, disabledDates));
  if (mode === 'single') return values.slice(0, 1);
  return mode === 'range' ? values.slice(0, 2).sort() : [...new Set(values)].sort();
}
export function calendarWeekday(year: number, month: number, day: number): number {
  const offsets = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]; const y = year - (month < 3 ? 1 : 0);
  return (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + offsets[month - 1] + day) % 7;
}
export function monthParts(month: string): MzDateParts | undefined { return parseDateValue(month + '-01'); }
export function shiftMonth(month: string, delta: number): string {
  const parts = monthParts(month); if (!parts) return '';
  const index = parts.year * 12 + parts.month - 1 + delta; const year = Math.floor(index / 12); const value = index % 12 + 1;
  if (year < 1 || year > 9999) return '';
  return formatDateValue({ year, month: value, day: 1 }).slice(0, 7);
}
export function calendarDays(month: string, weekStartsOn: 0 | 1, range: MzDateRange | undefined, disabledDates: readonly string[], selected: readonly string[], mode: MzCalendarMode, extras: { showLunar?: boolean; festivals?: boolean } = {}): (MzCalendarDay | null)[] {
  const parts = monthParts(month); if (!parts || !range) return [];
  const offset = (calendarWeekday(parts.year, parts.month, 1) - weekStartsOn + 7) % 7;
  const count = daysInMonth(parts.year, parts.month);
  return Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, index) => {
    const day = index - offset + 1; if (day < 1 || day > count) return null;
    const date = formatDateValue({ ...parts, day });
    const result: MzCalendarDay = { date, day, disabled: !calendarAllowed(date, range, disabledDates), selected: selected.includes(date), inRange: mode === 'range' && selected.length === 2 && date > selected[0] && date < selected[1] };
    if (lunarIncluded && (extras.showLunar || extras.festivals) && parts.year >= 1900 && parts.year <= 2100) {
      const lunar = lunarDateInfo({ date });
      result.lunar = lunar;
      result.detailLabel = (extras.festivals && (lunar.festivals[0] || lunar.solarTerm)) || (extras.showLunar ? (lunar.day === 1 ? lunar.monthChinese : lunar.dayChinese) : '');
    }
    return result;
  });
}
export function calendarRangeAllowed(start: string, end: string, disabledDates: readonly string[]): boolean { return !disabledDates.some(date => !!parseDateValue(date) && date >= start && date <= end); }
