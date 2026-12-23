/// <reference path="./lunar-javascript.d.ts" />
import calendar from 'lunar-javascript';
import { MizarError } from './errors.ts';
export interface LunarDateOptions { /** A civil date, never a UTC timestamp. */ date: string }
export interface LunarDateInfo {
  date: string; year: number; month: number; day: number; isLeapMonth: boolean;
  yearGanZhi: string; zodiac: string; monthChinese: string; dayChinese: string;
  /** Sunday=0. */ weekday: number; solarTerm: string | null;
  /** Traditional calendar festivals, not government holiday/workday schedules. */ festivals: string[];
}
export function lunarDateInfo(options: LunarDateOptions): LunarDateInfo {
  const descriptor = options && Object.getOwnPropertyDescriptor(options, 'date');
  const date = descriptor && 'value' in descriptor ? descriptor.value : undefined;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new MizarError('INVALID_ARGUMENT', 'date must be YYYY-MM-DD', { operation: 'getLunarDate' });
  const [year, month, day] = date.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const limit = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > limit) throw new MizarError('INVALID_ARGUMENT', 'Supported civil dates are 1900-01-01..2100-12-31', { operation: 'getLunarDate' });
  const solar = calendar.Solar.fromYmd(year, month, day), lunar = solar.getLunar();
  return {
    date, year: lunar.getYear(), month: Math.abs(lunar.getMonth()), day: lunar.getDay(), isLeapMonth: lunar.getMonth() < 0,
    yearGanZhi: lunar.getYearInGanZhi(), zodiac: lunar.getYearShengXiao(), monthChinese: lunar.getMonthInChinese() + '月', dayChinese: lunar.getDayInChinese(),
    weekday: solar.getWeek(), solarTerm: lunar.getJieQi() || null, festivals: [...new Set([...solar.getFestivals(), ...lunar.getFestivals()])],
  };
}
