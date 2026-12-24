import calendar from 'lunar-javascript';
import { createRequire } from 'node:module';

// Only the data returned by Mizar's civil-date API is projected. Read actual
// results (including weekday-based holidays), not a second set of festival rules.
export function createLunarSnapshot() {
  const years = [], terms = [], monthNames = [], days = [], yearNames = [];
  const holidaySets = [], solarPatterns = [], lunarPatterns = [];
  function intern(table, item) {
    const key = JSON.stringify(item);
    const index = table.findIndex(value => JSON.stringify(value) === key);
    return index === -1 ? table.push(item) - 1 : index;
  }
  for (let year = 1900; year <= 2100; year++) {
    const solarHolidays = {}, termDays = [], months = [];
    let current;
    for (let time = Date.UTC(year, 0, 1); time < Date.UTC(year + 1, 0, 1); time += 86400000) {
      const civil = new Date(time), m = civil.getUTCMonth() + 1, d = civil.getUTCDate();
      const solar = calendar.Solar.fromYmd(year, m, d), lunar = solar.getLunar();
      const ld = lunar.getDay(), lm = lunar.getMonth();
      if (!current || ld === 1) {
        current = { month: lm, start: ld, holidays: {} };
        months.push(current);
        monthNames[12 + lm] = lunar.getMonthInChinese() + '月';
        yearNames[lunar.getYear() % 60] = [lunar.getYearInGanZhi(), lunar.getYearShengXiao()];
      }
      days[ld] = lunar.getDayInChinese();
      current.end = ld;
      const sh = solar.getFestivals(), lh = lunar.getFestivals();
      if (sh.length) solarHolidays[m * 32 + d] = intern(holidaySets, sh);
      if (lh.length) current.holidays[ld] = intern(holidaySets, lh);
      const term = lunar.getJieQi();
      if (term) {
        const i = termDays.length;
        if ((i >> 1) + 1 !== m || (terms[i] && terms[i] !== term)) throw Error('Unexpected lunar solar term order');
        terms[i] = term;
        termDays.push(d.toString(32));
      }
    }
    if (termDays.length !== 24) throw Error('Incomplete solar term year');
    years.push([months[0].start, intern(solarPatterns, solarHolidays), termDays.join(''),
      months.map(item => {
        const pattern = intern(lunarPatterns, item.holidays);
        if (pattern >= 32) throw Error('Too many lunar holiday patterns');
        return (12 + item.month).toString(32) + item.end.toString(32) + pattern.toString(32);
      }).join('')]);
  }
  return { years, terms, monthNames, days, yearNames, holidaySets, solarPatterns, lunarPatterns };
}

// Each civil year starts in the previous lunar year. The first and last
// lunar months can be partial. Every triple is (signed month + 12, end day,
// holiday pattern), in base 32. No device-local time zone or date parsing.
export function readLunarFields(data, year, month, day) {
  const [first, solarIndex, termDays, months] = data.years[year - 1900];
  const time = Date.UTC(year, month - 1, day);
  let ld = first + (time - Date.UTC(year, 0, 1)) / 86400000;
  let ly = year - 1;
  for (let i = 0; i < months.length; i += 3) {
    const lm = parseInt(months[i], 32) - 12;
    const end = parseInt(months[i + 1], 32);
    if (lm === 1) ly++;
    if (ld > end) { ld -= end; continue; }
    const [yearGanZhi, zodiac] = data.yearNames[ly % 60];
    const solar = data.solarPatterns[solarIndex][month * 32 + day];
    const lunar = data.lunarPatterns[parseInt(months[i + 2], 32)][ld];
    const festivals = [...new Set([...(data.holidaySets[solar] || []), ...(data.holidaySets[lunar] || [])])];
    const term = (month - 1) * 2;
    const solarTerm = day === parseInt(termDays[term], 32) ? data.terms[term]
      : day === parseInt(termDays[term + 1], 32) ? data.terms[term + 1] : null;
    return { year: ly, month: Math.abs(lm), day: ld, isLeapMonth: lm < 0,
      yearGanZhi, zodiac, monthChinese: data.monthNames[12 + lm], dayChinese: data.days[ld],
      weekday: new Date(time).getUTCDay(), solarTerm, festivals };
  }
  throw Error('Incomplete lunar date snapshot');
}

export default function lunarSnapshotLoader() {
  const resolve = createRequire(import.meta.url).resolve;
  this.addDependency(resolve('lunar-javascript/lunar.js'));
  return 'const data = ' + JSON.stringify(createLunarSnapshot()) + ';\n' +
    'const read = ' + readLunarFields.toString() + ';\n' +
    'export function lunarFields(year, month, day) { return read(data, year, month, day); }';
}
