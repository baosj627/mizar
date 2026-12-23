/**
 * 农历(阴历)换算工具 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 的 libs/util/calendar.js
 * (原始出处 https://github.com/jjonline/calendar.js,MIT License)
 *
 * 为什么放在组件目录里而不是 src/uview/libs/:
 * 本项目的 src/uview/libs/ 只有 config.ts / util.ts 且不在本组件的改动范围内
 * (多 agent 并行,libs/ 属公共文件),故与 u-picker 把省市区数据放进 region/ 的做法一致,
 * 把农历表放进 u-calendar 自己的目录,只有 show-lunar / festivals 用得到时才会被引用。
 *
 * 与源码 calendar.js 的差异:
 * 1. 源码是压缩过的一行 JS(变量名被混淆、依赖 var 提升与逗号表达式),此处按 TypeScript
 *    重写为可读实现并补齐类型;数据表(lunarInfo / sTermInfo / 干支 / 生肖 / 节气 / 中文数字)
 *    逐字节照搬,未做任何裁剪。重写后与源码在 1901-01-01 ~ 2100-12-31 共 73049 天上
 *    逐字段比对,结果完全一致。
 * 2. 只移植了 solar2lunar(公历转农历)及其依赖的工具函数 —— u-calendar 只用到它。
 *    源码的 lunar2solar(农历转公历)未被组件引用,未移植(需要时可按同源实现补上)。
 * 3. 源码 solar2lunar 出错时返回数字 -1(与正常返回的对象混在一起),此处保持同样的返回值
 *    以维持行为一致,类型上表达为 Solar2LunarResult | -1,调用方需判断。
 */

/** 公历转农历的结果 */
export interface Solar2LunarResult {
  /** 农历年 */
  lYear: number
  /** 农历月 */
  lMonth: number
  /** 农历日 */
  lDay: number
  /** 生肖 */
  Animal: string
  /** 农历月中文(闰月前缀闰) */
  IMonthCn: string
  /** 农历日中文 */
  IDayCn: string
  /** 公历年 */
  cYear: number
  /** 公历月 */
  cMonth: number
  /** 公历日 */
  cDay: number
  /** 干支年 */
  gzYear: string
  /** 干支月 */
  gzMonth: string
  /** 干支日 */
  gzDay: string
  /** 是否今天 */
  isToday: boolean
  /** 是否闰月 */
  isLeap: boolean
  /** 星期几(1-7,周日为 7) */
  nWeek: number
  /** 星期几中文 */
  ncWeek: string
  /** 是否节气 */
  isTerm: boolean
  /** 节气名 */
  Term: string | null
  /** 星座 */
  astro: string
}

/** 1900-2100 年的农历信息表(每年一个位掩码) */
const lunarInfo: number[] = [
  19416, 19168, 42352, 21717, 53856, 55632, 91476, 22176, 39632, 21970,
  19168, 42422, 42192, 53840, 119381, 46400, 54944, 44450, 38320, 84343,
  18800, 42160, 46261, 27216, 27968, 109396, 11104, 38256, 21234, 18800,
  25958, 54432, 59984, 28309, 23248, 11104, 100067, 37600, 116951, 51536,
  54432, 120998, 46416, 22176, 107956, 9680, 37584, 53938, 43344, 46423,
  27808, 46416, 86869, 19872, 42416, 83315, 21168, 43432, 59728, 27296,
  44710, 43856, 19296, 43748, 42352, 21088, 62051, 55632, 23383, 22176,
  38608, 19925, 19152, 42192, 54484, 53840, 54616, 46400, 46752, 103846,
  38320, 18864, 43380, 42160, 45690, 27216, 27968, 44870, 43872, 38256,
  19189, 18800, 25776, 29859, 59984, 27480, 23232, 43872, 38613, 37600,
  51552, 55636, 54432, 55888, 30034, 22176, 43959, 9680, 37584, 51893,
  43344, 46240, 47780, 44368, 21977, 19360, 42416, 86390, 21168, 43312,
  31060, 27296, 44368, 23378, 19296, 42726, 42208, 53856, 60005, 54576,
  23200, 30371, 38608, 19195, 19152, 42192, 118966, 53840, 54560, 56645,
  46496, 22224, 21938, 18864, 42359, 42160, 43600, 111189, 27936, 44448,
  84835, 37744, 18936, 18800, 25776, 92326, 59984, 27424, 108228, 43744,
  41696, 53987, 51552, 54615, 54432, 55888, 23893, 22176, 42704, 21972,
  21200, 43448, 43344, 46240, 46758, 44368, 21920, 43940, 42416, 21168,
  45683, 26928, 29495, 27296, 44368, 84821, 19296, 42352, 21732, 53600,
  59752, 54560, 55968, 92838, 22224, 19168, 43476, 41680, 53584, 62034,
  54560
]

/** 公历每月天数(2 月按平年,闰年在 solarDays 里单独处理) */
const solarMonth: number[] = [
  31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31
]

/** 天干 */
const Gan: string[] = [
  "甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"
]

/** 地支 */
const Zhi: string[] = [
  "子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"
]

/** 生肖 */
const Animals: string[] = [
  "鼠", "牛", "虎", "兔", "龙", "蛇", "马", "羊", "猴", "鸡", "狗", "猪"
]

/** 24 节气 */
const solarTerm: string[] = [
  "小寒", "大寒", "立春", "雨水", "惊蛰", "春分", "清明", "谷雨",
  "立夏", "小满", "芒种", "夏至", "小暑", "大暑", "立秋", "处暑",
  "白露", "秋分", "寒露", "霜降", "立冬", "小雪", "大雪", "冬至"
]

/** 1900-2100 各年节气的编码表 */
const sTermInfo: string[] = [
  "9778397bd097c36b0b6fc9274c91aa", "97b6b97bd19801ec9210c965cc920e", "97bcf97c3598082c95f8c965cc920f",
  "97bd0b06bdb0722c965ce1cfcc920f", "b027097bd097c36b0b6fc9274c91aa", "97b6b97bd19801ec9210c965cc920e",
  "97bcf97c359801ec95f8c965cc920f", "97bd0b06bdb0722c965ce1cfcc920f", "b027097bd097c36b0b6fc9274c91aa",
  "97b6b97bd19801ec9210c965cc920e", "97bcf97c359801ec95f8c965cc920f", "97bd0b06bdb0722c965ce1cfcc920f",
  "b027097bd097c36b0b6fc9274c91aa", "9778397bd19801ec9210c965cc920e", "97b6b97bd19801ec95f8c965cc920f",
  "97bd09801d98082c95f8e1cfcc920f", "97bd097bd097c36b0b6fc9210c8dc2", "9778397bd197c36c9210c9274c91aa",
  "97b6b97bd19801ec95f8c965cc920e", "97bd09801d98082c95f8e1cfcc920f", "97bd097bd097c36b0b6fc9210c8dc2",
  "9778397bd097c36c9210c9274c91aa", "97b6b97bd19801ec95f8c965cc920e", "97bcf97c3598082c95f8e1cfcc920f",
  "97bd097bd097c36b0b6fc9210c8dc2", "9778397bd097c36c9210c9274c91aa", "97b6b97bd19801ec9210c965cc920e",
  "97bcf97c3598082c95f8c965cc920f", "97bd097bd097c35b0b6fc920fb0722", "9778397bd097c36b0b6fc9274c91aa",
  "97b6b97bd19801ec9210c965cc920e", "97bcf97c3598082c95f8c965cc920f", "97bd097bd097c35b0b6fc920fb0722",
  "9778397bd097c36b0b6fc9274c91aa", "97b6b97bd19801ec9210c965cc920e", "97bcf97c359801ec95f8c965cc920f",
  "97bd097bd097c35b0b6fc920fb0722", "9778397bd097c36b0b6fc9274c91aa", "97b6b97bd19801ec9210c965cc920e",
  "97bcf97c359801ec95f8c965cc920f", "97bd097bd097c35b0b6fc920fb0722", "9778397bd097c36b0b6fc9274c91aa",
  "97b6b97bd19801ec9210c965cc920e", "97bcf97c359801ec95f8c965cc920f", "97bd097bd07f595b0b6fc920fb0722",
  "9778397bd097c36b0b6fc9210c8dc2", "9778397bd19801ec9210c9274c920e", "97b6b97bd19801ec95f8c965cc920f",
  "97bd07f5307f595b0b0bc920fb0722", "7f0e397bd097c36b0b6fc9210c8dc2", "9778397bd097c36c9210c9274c920e",
  "97b6b97bd19801ec95f8c965cc920f", "97bd07f5307f595b0b0bc920fb0722", "7f0e397bd097c36b0b6fc9210c8dc2",
  "9778397bd097c36c9210c9274c91aa", "97b6b97bd19801ec9210c965cc920e", "97bd07f1487f595b0b0bc920fb0722",
  "7f0e397bd097c36b0b6fc9210c8dc2", "9778397bd097c36b0b6fc9274c91aa", "97b6b97bd19801ec9210c965cc920e",
  "97bcf7f1487f595b0b0bb0b6fb0722", "7f0e397bd097c35b0b6fc920fb0722", "9778397bd097c36b0b6fc9274c91aa",
  "97b6b97bd19801ec9210c965cc920e", "97bcf7f1487f595b0b0bb0b6fb0722", "7f0e397bd097c35b0b6fc920fb0722",
  "9778397bd097c36b0b6fc9274c91aa", "97b6b97bd19801ec9210c965cc920e", "97bcf7f1487f531b0b0bb0b6fb0722",
  "7f0e397bd097c35b0b6fc920fb0722", "9778397bd097c36b0b6fc9274c91aa", "97b6b97bd19801ec9210c965cc920e",
  "97bcf7f1487f531b0b0bb0b6fb0722", "7f0e397bd07f595b0b6fc920fb0722", "9778397bd097c36b0b6fc9274c91aa",
  "97b6b97bd19801ec9210c9274c920e", "97bcf7f0e47f531b0b0bb0b6fb0722", "7f0e397bd07f595b0b0bc920fb0722",
  "9778397bd097c36b0b6fc9210c91aa", "97b6b97bd197c36c9210c9274c920e", "97bcf7f0e47f531b0b0bb0b6fb0722",
  "7f0e397bd07f595b0b0bc920fb0722", "9778397bd097c36b0b6fc9210c8dc2", "9778397bd097c36c9210c9274c920e",
  "97b6b7f0e47f531b0723b0b6fb0722", "7f0e37f5307f595b0b0bc920fb0722", "7f0e397bd097c36b0b6fc9210c8dc2",
  "9778397bd097c36b0b70c9274c91aa", "97b6b7f0e47f531b0723b0b6fb0721", "7f0e37f1487f595b0b0bb0b6fb0722",
  "7f0e397bd097c35b0b6fc9210c8dc2", "9778397bd097c36b0b6fc9274c91aa", "97b6b7f0e47f531b0723b0b6fb0721",
  "7f0e27f1487f595b0b0bb0b6fb0722", "7f0e397bd097c35b0b6fc920fb0722", "9778397bd097c36b0b6fc9274c91aa",
  "97b6b7f0e47f531b0723b0b6fb0721", "7f0e27f1487f531b0b0bb0b6fb0722", "7f0e397bd097c35b0b6fc920fb0722",
  "9778397bd097c36b0b6fc9274c91aa", "97b6b7f0e47f531b0723b0b6fb0721", "7f0e27f1487f531b0b0bb0b6fb0722",
  "7f0e397bd097c35b0b6fc920fb0722", "9778397bd097c36b0b6fc9274c91aa", "97b6b7f0e47f531b0723b0b6fb0721",
  "7f0e27f1487f531b0b0bb0b6fb0722", "7f0e397bd07f595b0b0bc920fb0722", "9778397bd097c36b0b6fc9274c91aa",
  "97b6b7f0e47f531b0723b0787b0721", "7f0e27f0e47f531b0b0bb0b6fb0722", "7f0e397bd07f595b0b0bc920fb0722",
  "9778397bd097c36b0b6fc9210c91aa", "97b6b7f0e47f149b0723b0787b0721", "7f0e27f0e47f531b0723b0b6fb0722",
  "7f0e397bd07f595b0b0bc920fb0722", "9778397bd097c36b0b6fc9210c8dc2", "977837f0e37f149b0723b0787b0721",
  "7f07e7f0e47f531b0723b0b6fb0722", "7f0e37f5307f595b0b0bc920fb0722", "7f0e397bd097c35b0b6fc9210c8dc2",
  "977837f0e37f14998082b0787b0721", "7f07e7f0e47f531b0723b0b6fb0721", "7f0e37f1487f595b0b0bb0b6fb0722",
  "7f0e397bd097c35b0b6fc9210c8dc2", "977837f0e37f14998082b0787b06bd", "7f07e7f0e47f531b0723b0b6fb0721",
  "7f0e27f1487f531b0b0bb0b6fb0722", "7f0e397bd097c35b0b6fc920fb0722", "977837f0e37f14998082b0787b06bd",
  "7f07e7f0e47f531b0723b0b6fb0721", "7f0e27f1487f531b0b0bb0b6fb0722", "7f0e397bd097c35b0b6fc920fb0722",
  "977837f0e37f14998082b0787b06bd", "7f07e7f0e47f531b0723b0b6fb0721", "7f0e27f1487f531b0b0bb0b6fb0722",
  "7f0e397bd07f595b0b0bc920fb0722", "977837f0e37f14998082b0787b06bd", "7f07e7f0e47f531b0723b0b6fb0721",
  "7f0e27f1487f531b0b0bb0b6fb0722", "7f0e397bd07f595b0b0bc920fb0722", "977837f0e37f14998082b0787b06bd",
  "7f07e7f0e47f149b0723b0787b0721", "7f0e27f0e47f531b0b0bb0b6fb0722", "7f0e397bd07f595b0b0bc920fb0722",
  "977837f0e37f14998082b0723b06bd", "7f07e7f0e37f149b0723b0787b0721", "7f0e27f0e47f531b0723b0b6fb0722",
  "7f0e397bd07f595b0b0bc920fb0722", "977837f0e37f14898082b0723b02d5", "7ec967f0e37f14998082b0787b0721",
  "7f07e7f0e47f531b0723b0b6fb0722", "7f0e37f1487f595b0b0bb0b6fb0722", "7f0e37f0e37f14898082b0723b02d5",
  "7ec967f0e37f14998082b0787b0721", "7f07e7f0e47f531b0723b0b6fb0722", "7f0e37f1487f531b0b0bb0b6fb0722",
  "7f0e37f0e37f14898082b0723b02d5", "7ec967f0e37f14998082b0787b06bd", "7f07e7f0e47f531b0723b0b6fb0721",
  "7f0e37f1487f531b0b0bb0b6fb0722", "7f0e37f0e37f14898082b072297c35", "7ec967f0e37f14998082b0787b06bd",
  "7f07e7f0e47f531b0723b0b6fb0721", "7f0e27f1487f531b0b0bb0b6fb0722", "7f0e37f0e37f14898082b072297c35",
  "7ec967f0e37f14998082b0787b06bd", "7f07e7f0e47f531b0723b0b6fb0721", "7f0e27f1487f531b0b0bb0b6fb0722",
  "7f0e37f0e366aa89801eb072297c35", "7ec967f0e37f14998082b0787b06bd", "7f07e7f0e47f149b0723b0787b0721",
  "7f0e27f1487f531b0b0bb0b6fb0722", "7f0e37f0e366aa89801eb072297c35", "7ec967f0e37f14998082b0723b06bd",
  "7f07e7f0e47f149b0723b0787b0721", "7f0e27f0e47f531b0723b0b6fb0722", "7f0e37f0e366aa89801eb072297c35",
  "7ec967f0e37f14998082b0723b06bd", "7f07e7f0e37f14998083b0787b0721", "7f0e27f0e47f531b0723b0b6fb0722",
  "7f0e37f0e366aa89801eb072297c35", "7ec967f0e37f14898082b0723b02d5", "7f07e7f0e37f14998082b0787b0721",
  "7f07e7f0e47f531b0723b0b6fb0722", "7f0e36665b66aa89801e9808297c35", "665f67f0e37f14898082b0723b02d5",
  "7ec967f0e37f14998082b0787b0721", "7f07e7f0e47f531b0723b0b6fb0722", "7f0e36665b66a449801e9808297c35",
  "665f67f0e37f14898082b0723b02d5", "7ec967f0e37f14998082b0787b06bd", "7f07e7f0e47f531b0723b0b6fb0721",
  "7f0e36665b66a449801e9808297c35", "665f67f0e37f14898082b072297c35", "7ec967f0e37f14998082b0787b06bd",
  "7f07e7f0e47f531b0723b0b6fb0721", "7f0e26665b66a449801e9808297c35", "665f67f0e37f1489801eb072297c35",
  "7ec967f0e37f14998082b0787b06bd", "7f07e7f0e47f531b0723b0b6fb0721", "7f0e27f1487f531b0b0bb0b6fb0722"
]

/** 数字中文(用于星期与农历日的个位) */
const nStr1: string[] = [
  "日", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"
]

/** 农历日的十位 */
const nStr2: string[] = [
  "初", "十", "廿", "卅"
]

/** 农历月中文 */
const nStr3: string[] = [
  "正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"
]

/** 返回农历 y 年闰月的月份(1-12),没有闰月返回 0 */
function leapMonth(y: number): number {
  return lunarInfo[y - 1900] & 0xf
}

/** 返回农历 y 年闰月的天数(没有闰月返回 0) */
function leapDays(y: number): number {
  if (leapMonth(y)) return lunarInfo[y - 1900] & 0x10000 ? 30 : 29
  return 0
}

/** 返回农历 y 年的总天数 */
function lYearDays(y: number): number {
  let sum = 348
  for (let i = 0x8000; i > 0x8; i >>= 1) sum += lunarInfo[y - 1900] & i ? 1 : 0
  return sum + leapDays(y)
}

/** 返回农历 y 年 m 月(非闰月)的天数 */
function monthDays(y: number, m: number): number {
  if (m > 12 || m < 1) return -1
  return lunarInfo[y - 1900] & (0x10000 >> m) ? 30 : 29
}

/** 返回公历 y 年 m 月的天数(闰年 2 月为 29) */
export function solarDays(y: number, m: number): number {
  if (m > 12 || m < 1) return -1
  const ms = m - 1
  if (ms === 1) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28
  return solarMonth[ms]
}

/** 农历年份转干支(如 2024 -> 甲辰) */
function toGanZhiYear(lYear: number): string {
  let g = (lYear - 3) % 10
  let z = (lYear - 3) % 12
  if (g === 0) g = 10
  if (z === 0) z = 12
  return Gan[g - 1] + Zhi[z - 1]
}

/** 公历月日转星座 */
function toAstro(cMonth: number, cDay: number): string {
  const s = '魔羯水瓶双鱼白羊金牛双子巨蟹狮子处女天秤天蝎射手魔羯'
  const arr = [20, 19, 21, 21, 21, 22, 23, 23, 23, 23, 22, 22]
  return s.substr(cMonth * 2 - (cDay < arr[cMonth - 1] ? 2 : 0), 2) + '座'
}

/** 传入 offset 序号返回干支 */
function toGanZhi(offset: number): string {
  return Gan[offset % 10] + Zhi[offset % 12]
}

/** 传入公历年份与节气序号(1-24),返回该节气所在的公历日 */
function getTerm(y: number, n: number): number {
  if (y < 1900 || y > 2100) return -1
  if (n < 1 || n > 24) return -1
  const table = sTermInfo[y - 1900]
  const info: string[] = []
  for (let k = 0; k < 6; k++) info.push(parseInt('0x' + table.substr(k * 5, 5)).toString())
  const calday: string[] = []
  for (let k = 0; k < 6; k++) {
    calday.push(info[k].substr(0, 1), info[k].substr(1, 2), info[k].substr(3, 1), info[k].substr(4, 2))
  }
  return parseInt(calday[n - 1])
}

/** 农历月份转中文(如 1 -> 正月) */
function toChinaMonth(m: number): string {
  if (m > 12 || m < 1) return ''
  return nStr3[m - 1] + '月'
}

/** 农历日转中文(如 1 -> 初一) */
function toChinaDay(d: number): string {
  let s: string
  switch (d) {
    case 10:
      s = '初十'
      break
    case 20:
      s = '二十'
      break
    case 30:
      s = '三十'
      break
    default:
      s = nStr2[Math.floor(d / 10)]
      s += nStr1[d % 10]
  }
  return s
}

/** 农历年份转生肖 */
function getAnimal(y: number): string {
  return Animals[(y - 4) % 12]
}

/**
 * 公历转农历。
 * 支持 1900-01-31 ~ 2100-12-31,超出范围返回 -1(与源码一致)。
 */
export function solar2lunar(yy: number, mm: number, dd: number): Solar2LunarResult | -1 {
  if (yy < 1900 || yy > 2100) return -1
  if (yy === 1900 && mm === 1 && dd < 31) return -1

  const objDate = yy ? new Date(yy, Number(mm) - 1, dd) : new Date()
  const y = objDate.getFullYear()
  const m = objDate.getMonth() + 1
  const d = objDate.getDate()

  let i: number
  let temp = 0
  // 与 1900-01-31(农历 1900 年正月初一)相差的天数
  let offset =
    (Date.UTC(objDate.getFullYear(), objDate.getMonth(), objDate.getDate()) - Date.UTC(1900, 0, 31)) / 86400000

  for (i = 1900; i < 2101 && offset > 0; i++) {
    temp = lYearDays(i)
    offset -= temp
  }
  if (offset < 0) {
    offset += temp
    i--
  }

  const now = new Date()
  const isTodayFlag = now.getFullYear() === y && now.getMonth() + 1 === m && now.getDate() === d

  let nWeek = objDate.getDay()
  const cWeek = nStr1[nWeek]
  // 数组下标 0 表示星期日,人类习惯里星期日排在最后,故转成 7
  if (nWeek === 0) nWeek = 7

  const year = i
  const leap = leapMonth(i)
  let isLeap = false

  for (i = 1; i < 13 && offset > 0; i++) {
    if (leap > 0 && i === leap + 1 && isLeap === false) {
      // 遇到闰月,回退一个月重新按闰月天数扣减
      --i
      isLeap = true
      temp = leapDays(year)
    } else {
      temp = monthDays(year, i)
    }
    if (isLeap === true && i === leap + 1) isLeap = false
    offset -= temp
  }

  // offset 为 0 且刚好落在闰月上时,需要额外判断是闰月还是正常月
  if (offset === 0 && leap > 0 && i === leap + 1) {
    if (isLeap) {
      isLeap = false
    } else {
      isLeap = true
      --i
    }
  }
  if (offset < 0) {
    offset += temp
    --i
  }

  const month = i
  const day = offset + 1

  const gzY = toGanZhiYear(year)
  const firstNode = getTerm(y, m * 2 - 1)
  const secondNode = getTerm(y, m * 2)
  let gzM = toGanZhi((y - 1900) * 12 + m + 11)
  if (d >= firstNode) gzM = toGanZhi((y - 1900) * 12 + m + 12)

  let isTerm = false
  let Term: string | null = null
  if (firstNode === d) {
    isTerm = true
    Term = solarTerm[m * 2 - 2]
  }
  if (secondNode === d) {
    isTerm = true
    Term = solarTerm[m * 2 - 1]
  }

  const dayCyclical = Date.UTC(y, m - 1, 1, 0, 0, 0, 0) / 86400000 + 25567 + 10
  const gzD = toGanZhi(dayCyclical + d - 1)

  return {
    lYear: year,
    lMonth: month,
    lDay: day,
    Animal: getAnimal(year),
    IMonthCn: (isLeap ? '闰' : '') + toChinaMonth(month),
    IDayCn: toChinaDay(day),
    cYear: y,
    cMonth: m,
    cDay: d,
    gzYear: gzY,
    gzMonth: gzM,
    gzDay: gzD,
    isToday: isTodayFlag,
    isLeap,
    nWeek,
    ncWeek: '星期' + cWeek,
    isTerm,
    Term,
    astro: toAstro(m, d),
  }
}

export default { solar2lunar, solarDays }
