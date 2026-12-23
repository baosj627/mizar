/** Calendar arithmetic stays in date-only strings; never parse them as UTC instants. */
export interface MzDateParts { year: number; month: number; day: number }
export interface MzDateRange { min: MzDateParts; max: MzDateParts; minValue: string; maxValue: string }
export type MzDateSegment = 'year' | 'month' | 'day';

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function parseDateValue(value: unknown): MzDateParts | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return undefined;
  return { year, month, day };
}

export function formatDateValue(parts: MzDateParts): string {
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function dateRange(minValue = '1900-01-01', maxValue = '2100-12-31'): MzDateRange | undefined {
  const min = parseDateValue(minValue); const max = parseDateValue(maxValue);
  if (!min || !max || minValue > maxValue) return undefined;
  return { min, max, minValue, maxValue };
}

export function clampDate(parts: MzDateParts, range: MzDateRange): MzDateParts {
  const date = { ...parts, day: Math.min(parts.day, daysInMonth(parts.year, parts.month)) };
  const value = formatDateValue(date);
  return value < range.minValue ? { ...range.min } : value > range.maxValue ? { ...range.max } : date;
}

export function initialDate(value: unknown, range: MzDateRange | undefined, today = new Date()): MzDateParts | undefined {
  if (!range) return undefined;
  // Only the fallback reads local calendar fields; date-only public values never enter Date().
  const parts = parseDateValue(value) ?? { year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate() };
  return clampDate(parts, range);
}

export function dateSegmentValues(segment: MzDateSegment, parts: MzDateParts | undefined, range: MzDateRange | undefined): number[] {
  if (!parts || !range) return [];
  let from = 1; let to = daysInMonth(parts.year, parts.month);
  if (segment === 'year') { from = range.min.year; to = range.max.year; }
  if (segment === 'month') {
    from = parts.year === range.min.year ? range.min.month : 1;
    to = parts.year === range.max.year ? range.max.month : 12;
  }
  if (segment === 'day') {
    from = parts.year === range.min.year && parts.month === range.min.month ? range.min.day : 1;
    to = parts.year === range.max.year && parts.month === range.max.month ? range.max.day : to;
  }
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);
}

export function changeDateSegment(parts: MzDateParts, segment: MzDateSegment, value: number, range: MzDateRange): MzDateParts {
  return clampDate({ ...parts, [segment]: value }, range);
}
