declare module 'lunar-javascript' {
  interface LunarDate {
    getYear(): number; getMonth(): number; getDay(): number;
    getYearInGanZhi(): string; getYearShengXiao(): string;
    getMonthInChinese(): string; getDayInChinese(): string;
    getJieQi(): string; getFestivals(): string[];
  }
  interface SolarDate { getWeek(): number; getFestivals(): string[]; getLunar(): LunarDate }
  const calendar: { Solar: { fromYmd(year: number, month: number, day: number): SolarDate } };
  export default calendar;
}
