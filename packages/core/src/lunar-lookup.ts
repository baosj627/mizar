/// <reference path="./lunar-javascript.d.ts" />
import calendar from 'lunar-javascript';
import type { LunarDateInfo } from './calendar-data.ts';

/** Private lookup: calendar-data validates the public 1900–2100 civil date first. */
export function lunarFields(year: number, month: number, day: number): Omit<LunarDateInfo, 'date'> {
  const solar = calendar.Solar.fromYmd(year, month, day), lunar = solar.getLunar();
  return {
    year: lunar.getYear(), month: Math.abs(lunar.getMonth()), day: lunar.getDay(), isLeapMonth: lunar.getMonth() < 0,
    yearGanZhi: lunar.getYearInGanZhi(), zodiac: lunar.getYearShengXiao(), monthChinese: lunar.getMonthInChinese() + '月', dayChinese: lunar.getDayInChinese(),
    weekday: solar.getWeek(), solarTerm: lunar.getJieQi() || null, festivals: [...new Set([...solar.getFestivals(), ...lunar.getFestivals()])],
  };
}
