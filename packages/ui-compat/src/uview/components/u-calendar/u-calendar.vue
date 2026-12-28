<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * calendar 日历 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 用于单个日期选择、日期范围选择,日历默认被包裹在底部弹起的容器(u-popup mode=bottom)中;
 *   is-page 为 true 时直接内联渲染在页面里。月份网格为 7 列 flex-wrap 布局,
 *   上/下月与上/下年通过顶部的箭头按钮切换(纯 tap 操作,无手势依赖)。
 * @tutorial https://uviewpro.cn/zh/components/calendar.html
 * @property {String} mode 选择日期的模式,date-单个日期,range-日期范围(默认date)
 * @property {Boolean} v-model 布尔值变量,用于控制日历的弹出与收起
 * @property {Boolean} safe-area-inset-bottom 是否开启底部安全区适配(默认false,Lynx 下不生效)
 * @property {Boolean} change-year 是否显示顶部的切换年份方向的按钮(默认true)
 * @property {Boolean} change-month 是否显示顶部的切换月份方向的按钮(默认true)
 * @property {String | Number} max-year 可切换的最大年份(默认2050)
 * @property {String | Number} min-year 可切换的最小年份(默认1950)
 * @property {String | Number} min-date 最小可选日期(默认1950-01-01)
 * @property {String | Number} max-date 最大可选日期(默认为今天)
 * @property {String | Number} border-radius 弹窗顶部左右两边的圆角值,单位rpx(默认20)
 * @property {Boolean} mask-close-able 是否允许通过点击遮罩关闭日历(默认true)
 * @property {String} month-arrow-color 月份切换按钮箭头颜色(默认var(--u-content-color))
 * @property {String} year-arrow-color 年份切换按钮箭头颜色(默认var(--u-tips-color))
 * @property {String} color 日期字体的默认颜色(默认var(--u-main-color))
 * @property {String} active-bg-color 选中/起始/结束日期的背景色(默认var(--u-type-primary))
 * @property {String} active-color 选中/起始/结束日期的字体颜色(默认var(--u-white-color))
 * @property {String} range-bg-color 起始与结束日期之间区域的背景色(默认var(--u-type-primary-light))
 * @property {String} range-color 起始与结束日期之间区域的字体颜色(默认var(--u-type-primary))
 * @property {String} start-text 起始日期下方的提示文字(默认「开始」)
 * @property {String} end-text 结束日期下方的提示文字(默认「结束」)
 * @property {String} btn-type 底部确定按钮的主题(默认primary)
 * @property {String} toolTip 顶部提示文字,设置了 tooltip 插槽时此参数失效(默认「选择日期」)
 * @property {Boolean} closeable 是否显示右上角的关闭图标(默认true)
 * @property {String | Number} z-index 弹出时的z-index值(为 0 时回退到 10075)
 * @property {Boolean} is-active-current 当前选中日期是否带选中效果(默认true)
 * @property {Boolean} default-select-today 初始化时是否默认选中今天(默认true)
 * @property {Boolean} is-change 切换年月是否触发 change 事件,mode=date 时生效(默认false)
 * @property {Boolean} show-lunar 是否显示农历(默认false)
 * @property {Boolean} is-page 是否直接在页面中显示,不使用弹窗(默认false)
 * @property {String} default-date 默认选中的日期,mode=date 时生效,格式 2024-01-01
 * @property {String} start-date 默认选中的开始日期,mode=range 时生效
 * @property {String} end-date 默认选中的结束日期,mode=range 时生效
 * @property {Boolean} readonly 是否只读,只读模式下禁止点击选择日期(默认false)
 * @property {Array} checked-dates 已打卡日期列表
 * @property {Boolean} today-checked 今日是否已打卡(默认false)
 * @property {Boolean} checkin-mode 是否启用打卡签到模式(默认false)
 * @property {Array} holidays 节假日列表(日期右上角显示「休」)
 * @property {Array} workdays 加班日列表(日期右上角显示「班」)
 * @property {Object} festivals 自定义节日,支持 2024-04-04 与 04-04 两种键
 * @property {Boolean} show-festival 是否显示内置节日(默认false)
 * @property {Boolean} use-date-slot 是否启用 date 作用域插槽(默认false)
 * @event {Function} change 弹窗模式点击「确定」、页面模式选完日期时触发,回调为
 *   CalendarChangeDate(mode=date)或 CalendarChangeRange(mode=range)
 * @slot tooltip 自定义顶部提示区域
 * @slot date 自定义每个日期格子里日期数字下方的内容,作用域参数 date 为 CalendarDateInfo
 * @example <UCalendar v-model="show" mode="range" @change="onChange" />
 *
 * ======================= Lynx 适配(与 uview-pro 0.6.15 源码的差异清单)=======================
 * 1. 【uni.showToast 去除 → 箭头置灰】源码 checkRange() 越界时调 uni.showToast 提示
 *    「日期超出范围啦~」。Lynx 没有 uni,本移植版改为:切换到目标年/月会越界时,
 *    对应的箭头按钮以 opacity:0.3 显示为不可用,点击是空操作(不再有任何提示弹层)。
 *    这样"能不能翻页"在点之前就看得见,比点了之后弹 toast 更直接。
 *    需要 toast 提示的使用方,可自行监听禁用态(箭头是否置灰由 min-date/max-date/min-year/max-year 决定)。
 * 2. 【没有 confirm 事件】源码 CalendarEmits 只有 update:modelValue / input / change 三个,
 *    底部「确定」按钮触发的就是 change(源码 btnFix(false):先关弹窗,再 emit('change'))。
 *    本移植版严格照抄,没有自行新增 confirm 事件 —— 请监听 @change。
 * 3. 【农历】源码从 libs/util/calendar.js 引入农历表(压缩过的一行 JS)。
 *    本项目 src/uview/libs/ 是公共目录、不在本组件改动范围内,故与 u-picker 放省市区数据的做法一致,
 *    把它按 TypeScript 重写后放在本组件目录下的 lunar.ts(数据表逐字节照搬,
 *    并在 1901-2100 共 73049 天上与源码逐字段比对,结果完全一致)。只移植了组件用得到的 solar2lunar。
 * 4. 【日期字符串解析】源码大量使用 new Date('2024/01/01') / new Date('2024-01-01') 这类
 *    字符串解析,不同 JS 引擎(尤其是 Lynx 原生端的 PrimJS)对日期字符串的解析行为并不一致。
 *    本移植版统一用 parseDateStr() 把 'YYYY-MM-DD' / 'YYYY/MM/DD' 拆成数字,再用
 *    new Date(y, m-1, d) 构造(纯数值构造在所有引擎上行为一致),纯数字串按毫秒时间戳处理。
 *    每月天数 new Date(y, m, 0).getDate()、当月 1 号星期几 new Date(y, m-1, 1).getDay()
 *    与源码等价(闰年 2 月 29 天由引擎给出,不需要自己判闰年)。
 * 5. 【today 的取值】源码 init() 先把 now 夹进 [minDate, maxDate],再用夹过的 now 计算 today,
 *    于是当 max-date 设成过去的某天时,"今天"会被算成 max-date 那天(isToday / 今日打卡都会错位)。
 *    本移植版的 today 一律取真实的当前日期,只有"初始展示的年月"才使用夹取后的值。
 * 6. 【弹层插槽样式】UPopup 转发插槽后,Vue Lynx 不能保证后代保留本组件的 scoped 标记。
 *    日历使用独有 u-calendar 命名空间的全局样式,防止 inline 模式的根、星期和日期网格失去布局。
 *    custom-class / custom-style 与源码一样作用在 .u-calendar 上。
 * 7. 【文字】Lynx 的 <text> 不继承父 view 的 color/font-size,源码里靠 .u-calendar__content__item__inner
 *    的 color 往下继承的写法在 Lynx 上不成立:所有文案(星期、日期数字、农历、开始/结束、
 *    节日、休/班标记、底部已选日期)都放进 <text>,颜色与字号直接写在 text 自身上(动态色走内联 :style)。
 *    源码 .u-calendar__content__item__day / __lunar 的 line-height:1 会竖切中文字形,一律不写。
 * 8. 【小字号不用 transform:scale】源码农历/节日/休班标记是 font-size:22~24rpx + transform:scale(0.75~0.85)。
 *    Lynx 上对 <text> 做 scale 会连带影响行盒基线且 transform-origin 表现不稳,
 *    改为直接给等效的最终字号(20rpx),视觉尺寸与源码接近。
 * 9. 【禁用日期的置灰】源码给超出 min-date/max-date 的日期加了全局类 u-hover-class(uview 里是 opacity:0.6)。
 *    本项目没有这个全局类,故在本组件 scoped 内定义同名类、同样的 opacity:0.6,效果与源码一致。
 * 10. 【圆形打卡格 / 日期背景走内联】源码用 .u-calendar__content--checked .u-calendar__content__item__inner
 *    这类后代选择器把打卡格改成 80rpx 圆形。本移植版把这部分尺寸与背景色算进 innerStyle()/itemStyle()
 *    内联下发(动态尺寸一律经 $u.addUnit(),JS 里不出现手写 'Nrpx'),避免依赖后代选择器。
 * 11. 【月份水印】源码 .u-calendar__content__bg-month 是 position:absolute + left/top 50% +
 *    translate(-50%,-50%) 的 130px 大号数字。本移植版改为"铺满内容区的绝对定位 flex 居中层 + 文字"
 *    (不依赖百分比 translate),并加 pointer-events:none,保证它绝不会吃掉日期格子的点击。
 *    字号 130px 换算成 260rpx(750 设计稿下等价)。
 * 12. 【7 列宽度】源码每格 width:14.2857%(7×=99.9999%),极端的亚像素舍入下有可能挤成 6 格换行。
 *    本移植版用 14.28% + flex-shrink:0,7 格合计 99.96%,更稳,肉眼无差别。
 * 13. 【uni 专有能力去除】uni.showToast(见第 1 条)、<block> 标签(改为 <view v-for>)、
 *    options(addGlobalClass / virtualHost / styleIsolation,小程序配置)全部去掉;
 *    use-date-slot 在源码里是"微信小程序需显式声明插槽"的开关,Lynx 无此限制,
 *    但为与源码行为一致仍然保留 —— 只有它为 true 时才渲染 date 插槽。
 * 14. 【i18n】源码文案走 useLocale('uCalendar.*'),lynx-uview 暂无 i18n,内置中文常量,
 *    取值与源码 locale/lang/zh-CN.ts 完全一致(开始/结束/选择日期/年/月/日一二三四五六/确定/至/休/班)。
 * 15. 【safe-area-inset-bottom】透传给 u-popup;Lynx 无安全区 API,实际不产生内边距(prop 保留)。
 * 16. 【图标尺寸必须显式给】源码顶部箭头 <u-icon> 不传 size,靠 CSS 继承;Lynx 下 <text> 不继承字号,
 *    故显式给 size(月箭头 32rpx、年双箭头 30rpx、今日打卡对勾 36rpx 与源码一致)。
 * 17. 【无内联 animation / 无定时器】本组件只有静态样式与 u-popup 自带的过渡,
 *    没有 @keyframes 需要往 src/uview/theme.css 追加,也没有定时器需要在 onUnmounted 里清理。
 * 18. 源码模板里 mode=date 时会给每个格子同时加 --start-date 与 --end-date 两个类(即四角都是 8rpx 圆角),
 *    此行为原样保留。
 */
import { computed, onMounted, ref, useSlots, watch } from '@mizar/vue'
import { $u } from '../../runtime'
import {
  CalendarProps,
  type CalendarDateInfo,
  type CalendarEmits,
  type CalendarLunarItem,
} from './types'
import { solar2lunar } from './lunar'
import UButton from '../u-button/u-button.vue'
import UIcon from '../u-icon/u-icon.vue'
import UPopup from '../u-popup/u-popup.vue'
import { Z_INDEX_POPUP } from '../u-popup/types'

const props = defineProps(CalendarProps)
const emit = defineEmits<CalendarEmits>()
const slots = useSlots()

/* ============================== 内置文案(源码走 i18n,此处内置中文) ============================== */

/** 星期表头,与源码 uCalendar.sun ~ uCalendar.sat 一致 */
const weekDayZh = ['日', '一', '二', '三', '四', '五', '六']
/** 底部确定按钮文案 */
const CONFIRM_TEXT = '确定'
/** 范围模式下起止日期之间的连接词 */
const TO_TEXT = '至'
/** 节假日右上角标记 */
const HOLIDAY_TEXT = '休'
/** 加班日右上角标记 */
const WORKDAY_TEXT = '班'
/** 顶部默认提示 */
const TOOL_TIP_TEXT = '选择日期'
/** 范围模式起始日期默认文案 */
const START_TEXT = '开始'
/** 范围模式结束日期默认文案 */
const END_TEXT = '结束'

/** 内置中国传统节日(公历日期,键为 MM-DD),与源码 builtInFestivals 完全一致 */
const builtInFestivals: Record<string, string> = {
  '01-01': '元旦',
  '02-14': '情人节',
  '03-08': '妇女节',
  '03-12': '植树节',
  '04-01': '愚人节',
  '05-01': '劳动节',
  '05-04': '青年节',
  '06-01': '儿童节',
  '07-01': '建党节',
  '08-01': '建军节',
  '09-10': '教师节',
  '10-01': '国庆节',
  '11-11': '光棍节',
  '12-25': '圣诞节',
}

/* ============================== 状态(与源码同名) ============================== */

/** 当月 1 号是星期几(0-6,0 为周日) */
const weekday = ref(0)
/** 网格前置空白格,长度等于 weekday */
const weekdayArr = ref<number[]>([])
/** 当月共多少天 */
const days = ref(0)
/** 当月的日期数组,长度等于 days */
const daysArr = ref<number[]>([])
/** 当月每一天的农历信息(show-lunar 为 false 时为空数组) */
const lunarArr = ref<Array<CalendarLunarItem | null>>([])
/** 当前展示的年 */
const year = ref(2020)
/** 当前展示的月(1-12) */
const month = ref(1)
/** 当前选中的日 */
const day = ref(1)

// 范围模式下的起止日期拆解值(与源码同名)
const startYear = ref(0)
const startMonth = ref(0)
const startDay = ref(0)
const endYear = ref(0)
const endMonth = ref(0)
const endDay = ref(0)

/** 今天,格式 YYYY-MM-DD */
const today = ref('')
/**
 * 当前选中的日期 / 范围起始 / 范围结束,格式 YYYY-MM-DD。
 * 注意:源码里这三个内部状态与 props.defaultDate / props.startDate / props.endDate 同名
 * (靠 <script setup> 的"setup 绑定优先于 props"来遮蔽),极易读错,此处一律加 Val 后缀区分。
 */
const activeDateVal = ref('')
const startDateVal = ref('')
const endDateVal = ref('')
/** 范围模式下,下一次点击是选"开始"还是选"结束" */
const isStart = ref(true)

/** 可选范围的下界 / 上界 */
const min = ref<{ year: number; month: number; day: number } | null>(null)
const max = ref<{ year: number; month: number; day: number } | null>(null)

/* ============================== 计算属性 ============================== */

/** 传给 u-popup 的 v-model(u-popup 收到 :popup="false" 后不回写,关闭统一走 close) */
const popupValue = computed({
  get: () => props.modelValue,
  set: (val: boolean) => emit('update:modelValue', val),
})

/** 如果用户有传递 z-index 值,优先使用 */
const uZIndex = computed(() => (props.zIndex ? props.zIndex : Z_INDEX_POPUP))

/** .u-calendar 上的自定义样式(它不是组件根节点,内联即可) */
const calendarStyle = computed(() => $u.toStyle(props.customStyle))

/** 底部确定按钮是否禁用 */
const btnDisable = computed(() => {
  if (props.mode === 'range') return !startDateVal.value || !endDateVal.value
  return !activeDateVal.value
})

/** 起始日期文案 */
const getStartText = computed(() => props.startText || START_TEXT)
/** 结束日期文案 */
const getEndText = computed(() => props.endText || END_TEXT)
/** 顶部提示文案 */
const getToolTip = computed(() => props.toolTip || TOOL_TIP_TEXT)
/** 顶部标题,如「2026年8月」 */
const showTitle = computed(() => `${year.value}年${month.value}月`)

/** 底部已选区域展示的主日期 */
const chooseText = computed(() => (props.mode === 'date' ? activeDateVal.value : startDateVal.value))

/* 四个箭头是否可用(源码是点了才 toast,此处提前置灰,见文件头差异说明 1) */
const canPrevMonth = computed(() => {
  const t = monthTarget(0)
  return !outOfRange(t.year, t.month)
})
const canNextMonth = computed(() => {
  const t = monthTarget(1)
  return !outOfRange(t.year, t.month)
})
const canPrevYear = computed(() => {
  const t = yearTarget(0)
  return !outOfRange(t.year, t.month)
})
const canNextYear = computed(() => {
  const t = yearTarget(1)
  return !outOfRange(t.year, t.month)
})

/**
 * 箭头按钮的样式:不可用时半透明。
 * 这里始终返回带 opacity 的完整对象(而不是"可用时返回 undefined"),
 * 保证状态来回切换时一定能被覆写回去,不依赖渲染层对 style 置空的清理行为。
 */
function arrowStyle(enabled: boolean) {
  return { opacity: enabled ? '1' : '0.3' }
}

/* ============================== 基础工具 ============================== */

/** 小于 10 前面补 0(源码 formatNum) */
function formatNum(num: number): string {
  return num < 10 ? '0' + num : num + ''
}

/** 生成 [start, end] 的连续数组(源码 generateArray) */
function generateArray(start: number, end: number): number[] {
  return Array.from(new Array(end + 1).keys()).slice(start)
}

/** 拼出当前展示年月下某一天的日期字符串 */
function dateStr(dayNum: number): string {
  return `${year.value}-${formatNum(month.value)}-${formatNum(dayNum)}`
}

/**
 * 解析日期。
 * 支持 'YYYY-MM-DD' / 'YYYY/MM/DD'(可带时间部分,只取日期段)与纯数字的毫秒时间戳;
 * 解析不出来返回 null。全部用 new Date(y, m-1, d) 数值构造,不依赖引擎对日期字符串的解析
 * (见文件头差异说明 4)。
 */
function parseDateStr(value: string | number | undefined | null): Date | null {
  if (value === undefined || value === null) return null
  const str = String(value).trim()
  if (str === '') return null
  // 纯数字:按毫秒时间戳处理
  if (/^\d+$/.test(str)) {
    const d = new Date(Number(str))
    return isNaN(d.getTime()) ? null : d
  }
  const seg = str.split(' ')[0].split('T')[0]
  const parts = seg.split(/[-/.]/)
  const y = Number(parts[0])
  const m = Number(parts[1] === undefined || parts[1] === '' ? 1 : parts[1])
  const d = Number(parts[2] === undefined || parts[2] === '' ? 1 : parts[2])
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null
  const date = new Date(y, m - 1, d)
  return isNaN(date.getTime()) ? null : date
}

/** 某年某月某日的时间戳(当地时间 00:00) */
function toTs(y: number, m: number, d: number): number {
  return new Date(y, m - 1, d).getTime()
}

/** 日期字符串的时间戳,解析不出来返回 NaN(与源码 new Date(str) 拿到 NaN 时的行为一致) */
function tsOfStr(str: string): number {
  const d = parseDateStr(str)
  return d ? d.getTime() : NaN
}

/** 获取某月天数(源码 getMonthDay:下个月的第 0 天即本月最后一天,闰年 2 月自动为 29) */
function getMonthDay(yearNum: number, monthNum: number): number {
  return new Date(yearNum, monthNum, 0).getDate()
}

/** 获取某月 1 号是星期几(0-6,0 为周日) */
function getWeekday(yearNum: number, monthNum: number): number {
  return new Date(yearNum, monthNum - 1, 1).getDay()
}

/** 获取星期文本,如「星期一」(源码 getWeekText) */
function getWeekText(date: string): string {
  const d = parseDateStr(date)
  const week = d ? d.getDay() : 0
  return '星期' + weekDayZh[week]
}

/** 日期对象转 {year, month, day} */
function toYmd(date: Date) {
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() }
}

/* ============================== 农历 ============================== */

/**
 * 取某天的农历信息(源码 getLunar)。
 * lunar.ts 的 solar2lunar 超范围时返回 -1,此处折算为 null(源码直接展开 -1 会得到一堆 undefined)。
 */
function getLunar(y: number, m: number, d: number): CalendarLunarItem | null {
  const val = solar2lunar(y, m, d)
  if (val === -1) return null
  return {
    dayCn: val.IDayCn,
    weekCn: val.ncWeek,
    monthCn: val.IMonthCn,
    day: val.lDay,
    week: val.nWeek,
    month: val.lMonth,
    year: val.lYear,
  }
}

/** 格子里显示的农历文案:初一显示月名,其余显示日名 */
function lunarText(index: number): string {
  const item = lunarArr.value[index]
  if (!item) return ''
  return item.dayCn === '初一' ? item.monthCn : item.dayCn
}

/* ============================== 初始化 ============================== */

/**
 * 初始化日历数据(源码 init)
 */
function init() {
  // today 一律取真实的当前日期(源码用夹取后的 now 计算,见文件头差异说明 5)
  const realNow = new Date()
  today.value = `${realNow.getFullYear()}-${formatNum(realNow.getMonth() + 1)}-${formatNum(realNow.getDate())}`

  const minDateObj = parseDateStr(props.minDate)
  const maxDateObj = parseDateStr(props.maxDate) || new Date()

  // 初始展示的年月:今天,但要夹进 [minDate, maxDate]
  let now = realNow
  if (minDateObj && now < minDateObj) now = minDateObj
  if (now > maxDateObj) now = maxDateObj
  year.value = now.getFullYear()
  month.value = now.getMonth() + 1
  day.value = now.getDate()

  min.value = minDateObj ? toYmd(minDateObj) : { year: 1920, month: 1, day: 1 }
  max.value = toYmd(maxDateObj)

  // 处理默认选中日期
  // 优先级1: defaultDate / startDate / endDate(显式指定日期)
  // 优先级2: defaultSelectToday(默认选中今天)
  // 优先级3: 不选中任何日期
  if (props.mode === 'date' && props.defaultDate) {
    const defaultDateObj = parseDateStr(props.defaultDate)
    if (defaultDateObj) {
      year.value = defaultDateObj.getFullYear()
      month.value = defaultDateObj.getMonth() + 1
      day.value = defaultDateObj.getDate()
      activeDateVal.value = `${year.value}-${formatNum(month.value)}-${formatNum(day.value)}`
    } else if (props.defaultSelectToday) {
      activeDateVal.value = today.value
    } else {
      activeDateVal.value = ''
    }
    resetRangeState()
  } else if (props.mode === 'range' && (props.startDate || props.endDate)) {
    const startDateObj = parseDateStr(props.startDate)
    const endDateObj = parseDateStr(props.endDate)

    if (startDateObj) {
      // 当前展示月份切到开始日期所在月份
      year.value = startDateObj.getFullYear()
      month.value = startDateObj.getMonth() + 1

      startYear.value = startDateObj.getFullYear()
      startMonth.value = startDateObj.getMonth() + 1
      startDay.value = startDateObj.getDate()
      startDateVal.value = `${startYear.value}-${formatNum(startMonth.value)}-${formatNum(startDay.value)}`
    }

    if (endDateObj) {
      endYear.value = endDateObj.getFullYear()
      endMonth.value = endDateObj.getMonth() + 1
      endDay.value = endDateObj.getDate()
      endDateVal.value = `${endYear.value}-${formatNum(endMonth.value)}-${formatNum(endDay.value)}`
    }

    isStart.value = true
    activeDateVal.value = ''
  } else if (props.defaultSelectToday) {
    activeDateVal.value = today.value
    resetRangeState()
  } else {
    activeDateVal.value = ''
    resetRangeState()
  }

  changeData()
}

/** 重置范围选择状态(源码 resetRangeState) */
function resetRangeState() {
  startDateVal.value = ''
  startYear.value = 0
  startMonth.value = 0
  startDay.value = 0
  endYear.value = 0
  endMonth.value = 0
  endDay.value = 0
  endDateVal.value = ''
  isStart.value = true
}

/** 重新生成当前年月的网格数据(源码 changeData) */
function changeData() {
  days.value = getMonthDay(year.value, month.value)
  daysArr.value = generateArray(1, days.value)
  weekday.value = getWeekday(year.value, month.value)
  weekdayArr.value = generateArray(1, weekday.value)
  if (props.showLunar) {
    const arr: Array<CalendarLunarItem | null> = []
    for (const d of daysArr.value) arr.push(getLunar(year.value, month.value, d))
    lunarArr.value = arr
  } else {
    lunarArr.value = []
  }
  if (props.isChange && props.mode === 'date') {
    btnFix(true)
  }
}

/* ============================== 可选范围 / 翻页 ============================== */

/**
 * 判断日期是否不可选(源码 openDisAbled:返回 true 表示禁用)
 */
function openDisAbled(yearNum: number, monthNum: number, dayNum: number): boolean {
  if (!min.value || !max.value) return true
  const ts = toTs(yearNum, monthNum, dayNum)
  const minTs = toTs(min.value.year, min.value.month, min.value.day)
  const maxTs = toTs(max.value.year, max.value.month, max.value.day)
  return !(ts >= minTs && ts <= maxTs)
}

/**
 * 目标年月是否超出可切换范围(源码 checkRange,去掉了 uni.showToast)
 */
function outOfRange(yearNum: number, monthNum: number): boolean {
  if (yearNum < Number(props.minYear) || yearNum > Number(props.maxYear)) return true
  const beforeMin =
    !!min.value && (yearNum < min.value.year || (yearNum === min.value.year && monthNum < min.value.month))
  const afterMax =
    !!max.value && (yearNum > max.value.year || (yearNum === max.value.year && monthNum > max.value.month))
  return beforeMin || afterMax
}

/** 上/下一个月的目标年月(isAdd=1 为下个月) */
function monthTarget(isAdd: 0 | 1) {
  if (isAdd) {
    let m = month.value + 1
    const y = m > 12 ? year.value + 1 : year.value
    m = m > 12 ? 1 : m
    return { year: y, month: m }
  }
  let m = month.value - 1
  const y = m < 1 ? year.value - 1 : year.value
  m = m < 1 ? 12 : m
  return { year: y, month: m }
}

/**
 * 上/下一年的目标年月(源码 changeYearHandler:
 * 若 minDate/maxDate 的月份在目标年超出,则落到该年的最小/最大有效月)
 */
function yearTarget(isAdd: 0 | 1) {
  const y = isAdd ? year.value + 1 : year.value - 1
  let m = month.value
  if (min.value && y === min.value.year && m < min.value.month) m = min.value.month
  if (max.value && y === max.value.year && m > max.value.month) m = max.value.month
  return { year: y, month: m }
}

/** 切换月份(源码 changeMonthHandler) */
function changeMonthHandler(isAdd: 0 | 1) {
  const t = monthTarget(isAdd)
  if (outOfRange(t.year, t.month)) return
  year.value = t.year
  month.value = t.month
  changeData()
}

/** 切换年份(源码 changeYearHandler) */
function changeYearHandler(isAdd: 0 | 1) {
  const t = yearTarget(isAdd)
  if (outOfRange(t.year, t.month)) return
  year.value = t.year
  month.value = t.month
  changeData()
}

/* ============================== 单元格取色(照抄源码) ============================== */

/**
 * 获取日期颜色(源码 getColor)
 * @param index 日期下标(从 0 开始)
 * @param type 1 背景色,2 字体色
 */
function getColor(index: number, type: 1 | 2): string {
  let color = type === 1 ? '' : props.color
  const dayNum = index + 1
  const date = dateStr(dayNum)
  const timestamp = toTs(year.value, month.value, dayNum)
  if (
    (props.isActiveCurrent && activeDateVal.value === date) ||
    startDateVal.value === date ||
    endDateVal.value === date
  ) {
    color = type === 1 ? props.activeBgColor : props.activeColor
  } else if (endDateVal.value && timestamp > tsOfStr(startDateVal.value) && timestamp < tsOfStr(endDateVal.value)) {
    color = type === 1 ? props.rangeBgColor : props.rangeColor
  }
  return color
}

/** 是否处于"打卡数据存在"的展示模式(源码里这个判断被重复写了三次) */
function inCheckinContext(): boolean {
  return props.checkinMode || props.checkedDates.length > 0 || props.todayChecked
}

/** 判断日期是否已打卡(源码 isCheckedDate) */
function isCheckedDate(dayNum: number): boolean {
  return props.checkedDates.includes(dateStr(dayNum))
}

/**
 * 判断是否是今日且已打卡(源码 isTodayChecked)
 * 优先级:1. todayChecked 属性 2. 自动判断 checkedDates 中是否包含今天
 */
function isTodayChecked(dayNum: number): boolean {
  const date = dateStr(dayNum)
  if (date !== today.value) return false
  if (props.todayChecked) return true
  return props.checkedDates.includes(date)
}

/** 获取打卡日期背景色(源码 getCheckinColor) */
function getCheckinColor(dayNum: number): string {
  const date = dateStr(dayNum)
  const isToday = date === today.value
  const isInCheckedDates = props.checkedDates.includes(date)

  if (!inCheckinContext()) return ''
  // 今日已打卡显示绿色(优先级:todayChecked > 自动判断)
  if (isToday && (props.todayChecked || isInCheckedDates)) return props.todayCheckedBgColor
  // 其他已打卡日期
  if (isInCheckedDates) return props.checkedBgColor
  // 打卡签到模式下,未打卡日期显示灰色
  if (props.checkinMode) return props.uncheckedBgColor
  return ''
}

/** 获取打卡日期文字颜色(源码 getCheckinTextColor) */
function getCheckinTextColor(dayNum: number): string {
  if (!inCheckinContext()) return ''
  const date = dateStr(dayNum)
  if (props.checkedDates.includes(date) || (date === today.value && props.todayChecked)) return props.checkedColor
  if (props.checkinMode) return props.uncheckedColor
  return ''
}

/** 获取打卡日期农历文字颜色(源码 getCheckinLunarColor,逻辑与文字色一致) */
function getCheckinLunarColor(dayNum: number): string {
  return getCheckinTextColor(dayNum)
}

/** date 插槽内容的颜色(源码 getSlotColor) */
function getSlotColor(dayNum: number): string {
  const date = dateStr(dayNum)
  if (
    props.isActiveCurrent &&
    (activeDateVal.value === date || startDateVal.value === date || endDateVal.value === date)
  ) {
    return props.activeColor
  }
  if (inCheckinContext()) return getCheckinLunarColor(dayNum) || props.color
  return props.color
}

/** 节假日/加班日/节日文字颜色:选中时用 activeColor(源码 getHolidayWorkdayColor) */
function getHolidayWorkdayColor(dayNum: number, defaultColor: string): string {
  const date = dateStr(dayNum)
  if (activeDateVal.value === date || startDateVal.value === date || endDateVal.value === date) {
    return props.activeColor
  }
  return defaultColor
}

/* ============================== 节假日 / 节日 ============================== */

/** 是否是节假日(源码 isHoliday) */
function isHoliday(dayNum: number): boolean {
  return props.holidays.includes(dateStr(dayNum))
}

/** 是否是加班日(源码 isWorkday) */
function isWorkday(dayNum: number): boolean {
  return props.workdays.includes(dateStr(dayNum))
}

/**
 * 获取节日名称(源码 getFestival)
 * 优先级:自定义「年-月-日」> 自定义「月-日」> 内置节日(需 show-festival)
 * 用户传空字符串可覆盖内置节日,表示不显示
 */
function getFestival(dayNum: number): string {
  if (!props.showFestival && Object.keys(props.festivals).length === 0) return ''
  const date = dateStr(dayNum)
  const monthDay = `${formatNum(month.value)}-${formatNum(dayNum)}`

  if (date in props.festivals) return props.festivals[date]
  if (monthDay in props.festivals) return props.festivals[monthDay]
  if (props.showFestival && builtInFestivals[monthDay]) return builtInFestivals[monthDay]
  return ''
}

/** date 作用域插槽的载荷(源码 getDateInfo) */
function getDateInfo(dayNum: number): CalendarDateInfo {
  const str = dateStr(dayNum)
  const dayOfWeek = new Date(year.value, month.value - 1, dayNum).getDay()
  const isSelected =
    activeDateVal.value === str || startDateVal.value === str || endDateVal.value === str

  return {
    year: year.value,
    month: month.value,
    day: dayNum,
    date: str,
    week: weekDayZh[dayOfWeek],
    weekNum: dayOfWeek,
    isToday: str === today.value,
    isHoliday: props.holidays.includes(str),
    isWorkday: props.workdays.includes(str),
    isChecked: props.checkedDates.includes(str),
    isSelected,
    isTodayChecked: str === today.value && props.todayChecked,
    lunar: lunarArr.value[dayNum - 1] || null,
  }
}

/* ============================== 单元格样式(内联) ============================== */

/**
 * 格子外层:范围底色(起止圆角由类名负责)。
 * 打卡相关模式下背景由内层圆形承担,外层不上色(与源码模板里的三元判断一致)。
 * 无背景时显式给 transparent 而不是省略这个键,保证从"有底色"切回"无底色"时一定被覆写。
 */
function itemStyle(index: number) {
  const bg = inCheckinContext() ? '' : getColor(index, 1)
  return { backgroundColor: bg || 'transparent' }
}

/** 打卡模式下内层是 80rpx 的圆(源码用后代选择器实现,此处内联) */
function isCircleCell(dayNum: number): boolean {
  return isCheckedDate(dayNum) || isTodayChecked(dayNum) || props.checkinMode
}

/**
 * 格子内层:打卡背景色 + 圆形尺寸。
 * 四个键恒定下发(不做条件省略),原因同 itemStyle。
 * 非圆形时高度与 CSS 里的 84rpx 保持一致。
 */
function innerStyle(index: number) {
  const dayNum = index + 1
  const circle = isCircleCell(dayNum)
  return {
    backgroundColor: getCheckinColor(dayNum) || 'transparent',
    width: circle ? $u.addUnit(80) : 'auto',
    height: circle ? $u.addUnit(80) : $u.addUnit(84),
    borderRadius: circle ? '50%' : '0',
  }
}

/** 日期数字的颜色 */
function dayTextStyle(index: number) {
  return { color: getCheckinTextColor(index + 1) || getColor(index, 2) }
}

/** 农历文字的颜色 */
function lunarTextStyle(index: number) {
  return { color: getCheckinLunarColor(index + 1) || getColor(index, 2) }
}

/** 起止提示 / 节日 / 休班标记的颜色 */
function markStyle(dayNum: number, defaultColor: string) {
  return { color: getHolidayWorkdayColor(dayNum, defaultColor) }
}

/** date 插槽外层的颜色(Lynx 下 text 不继承,故仅作为参考色透出;插槽内文字仍需使用方自行着色) */
function slotStyle(dayNum: number) {
  return { color: getSlotColor(dayNum) }
}

/** 范围模式下该天是不是"开始"(且不与结束重合) */
function isRangeStartCell(dayNum: number): boolean {
  return props.mode === 'range' && startDateVal.value === dateStr(dayNum) && startDateVal.value !== endDateVal.value
}

/** 范围模式下该天是不是"结束" */
function isRangeEndCell(dayNum: number): boolean {
  return props.mode === 'range' && endDateVal.value === dateStr(dayNum)
}

/** 格子的类名(起止圆角 + 禁用置灰) */
function itemClass(index: number) {
  const dayNum = index + 1
  const date = dateStr(dayNum)
  return [
    openDisAbled(year.value, month.value, dayNum) ? 'u-hover-class' : '',
    (props.mode === 'range' && startDateVal.value === date) || props.mode === 'date'
      ? 'u-calendar__content--start-date'
      : '',
    (props.mode === 'range' && endDateVal.value === date) || props.mode === 'date'
      ? 'u-calendar__content--end-date'
      : '',
  ]
}

/* ============================== 交互 ============================== */

/**
 * 点击某一天(源码 dateClick)
 * @param dayIdx 日期下标(从 0 开始)
 */
function dateClick(dayIdx: number) {
  if (props.readonly) return

  const d = dayIdx + 1
  if (openDisAbled(year.value, month.value, d)) return

  day.value = d
  const date = dateStr(d)
  if (props.mode === 'date') {
    activeDateVal.value = date
    // 页面模式下,单选日期选完自动触发 change;打卡签到模式下弹窗模式也立即触发
    if (props.isPage || props.checkinMode) btnFix(true)
    return
  }

  // range 模式
  const compare = toTs(year.value, month.value, d) < tsOfStr(startDateVal.value)
  if (isStart.value || compare) {
    startDateVal.value = date
    startYear.value = year.value
    startMonth.value = month.value
    startDay.value = day.value
    endYear.value = 0
    endMonth.value = 0
    endDay.value = 0
    endDateVal.value = ''
    activeDateVal.value = ''
    isStart.value = false
  } else {
    endDateVal.value = date
    endYear.value = year.value
    endMonth.value = month.value
    endDay.value = day.value
    isStart.value = true
    // 页面模式下,范围选完(选了结束日期)自动触发 change
    if (props.isPage) btnFix(true)
  }
}

/** 关闭弹窗(源码 close) */
function close() {
  // 父级收起或已确认后，退场完成的 close 不能再次回写。
  if (!props.modelValue) return
  emit('input', false)
  emit('update:modelValue', false)
}

/**
 * 提交结果(源码 btnFix)
 * @param show true 表示"只回调不关闭"(切换年月 / 页面模式 / 打卡模式),false 表示点了确定按钮
 */
function btnFix(show: boolean) {
  if (!show && !props.isPage && !props.modelValue) return
  // 页面模式下不关闭,弹窗模式下关闭
  if (!show && !props.isPage) close()

  if (props.mode === 'date') {
    const arr = activeDateVal.value.split('-')
    const y = props.isChange ? year.value : Number(arr[0])
    const m = props.isChange ? month.value : Number(arr[1])
    const d = props.isChange ? day.value : Number(arr[2])
    // 源码没有这个保护:activeDate 为空(default-select-today=false 且没点过)时
    // Number('') 会得到 NaN,回调里全是 NaN,这里直接不回调
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return
    const daysNum = getMonthDay(y, m)
    const result = `${y}-${formatNum(m)}-${formatNum(d)}`
    emit('change', {
      year: y,
      month: m,
      day: d,
      days: daysNum,
      result,
      week: getWeekText(result),
      isToday: result === today.value,
      lunar: props.showLunar ? getLunar(y, m, d) : null,
    })
    return
  }

  if (!startDateVal.value || !endDateVal.value) return
  const startDateStr = `${startYear.value}-${formatNum(startMonth.value)}-${formatNum(startDay.value)}`
  const endDateStr = `${endYear.value}-${formatNum(endMonth.value)}-${formatNum(endDay.value)}`
  emit('change', {
    startYear: startYear.value,
    startMonth: startMonth.value,
    startDay: startDay.value,
    startDate: startDateStr,
    startWeek: getWeekText(startDateStr),
    endYear: endYear.value,
    endMonth: endMonth.value,
    endDay: endDay.value,
    endDate: endDateStr,
    endWeek: getWeekText(endDateStr),
    startLunar: props.showLunar ? getLunar(startYear.value, startMonth.value, startDay.value) : null,
    endLunar: props.showLunar ? getLunar(endYear.value, endMonth.value, endDay.value) : null,
  })
}

/* ============================== 生命周期 / 监听(与源码一致) ============================== */

watch(
  () => `${props.mode}-${props.minDate}-${props.maxDate}-${props.showLunar}`,
  () => init(),
)

watch(
  () => `${props.defaultDate}-${props.startDate}-${props.endDate}-${props.defaultSelectToday}`,
  () => init(),
)

onMounted(() => {
  init()
})

/**
 * Inline hosts may provide a safe-area-aware confirmation bar. Read the live
 * internal selection here, never a parent's last completed range (which becomes
 * stale as soon as the user starts selecting a new range).
 */
const canConfirm = computed(() => !props.readonly && !btnDisable.value)
function confirm(): boolean {
  if (!canConfirm.value) return false
  btnFix(true)
  return true
}
defineExpose({ confirm, canConfirm })
</script>

<template>
  <UPopup
    v-model="popupValue"
    length="auto"
    :mode="isPage ? 'inline' : 'bottom'"
    :popup="false"
    :mask-close-able="maskCloseAble"
    :safe-area-inset-bottom="safeAreaInsetBottom"
    :z-index="uZIndex"
    :border-radius="borderRadius"
    :closeable="closeable"
    @close="close"
  >
    <MzCompatView class="u-calendar" :class="[customClass, isPage ? 'u-calendar--page' : '']" :style="calendarStyle">
      <!-- 顶部提示 -->
      <MzCompatView v-if="!isPage" class="u-calendar__header">
        <MzCompatView v-if="!slots.tooltip" class="u-calendar__header__text">
          <MzCompatText class="u-calendar__header__text-inner">{{ getToolTip }}</MzCompatText>
        </MzCompatView>
        <slot v-else name="tooltip" />
      </MzCompatView>

      <!-- 年月切换 -->
      <MzCompatView class="u-calendar__action">
        <MzCompatView
          v-if="changeYear"
          class="u-calendar__action__icon"
          :style="arrowStyle(canPrevYear)"
          @tap="changeYearHandler(0)"
        >
          <UIcon name="arrow-left-double" :color="yearArrowColor" size="30" />
        </MzCompatView>
        <MzCompatView
          v-if="changeMonth"
          class="u-calendar__action__icon"
          :style="arrowStyle(canPrevMonth)"
          @tap="changeMonthHandler(0)"
        >
          <UIcon name="arrow-left" :color="monthArrowColor" size="32" />
        </MzCompatView>
        <MzCompatText class="u-calendar__action__text">{{ showTitle }}</MzCompatText>
        <MzCompatView
          v-if="changeMonth"
          class="u-calendar__action__icon"
          :style="arrowStyle(canNextMonth)"
          @tap="changeMonthHandler(1)"
        >
          <UIcon name="arrow-right" :color="monthArrowColor" size="32" />
        </MzCompatView>
        <MzCompatView
          v-if="changeYear"
          class="u-calendar__action__icon"
          :style="arrowStyle(canNextYear)"
          @tap="changeYearHandler(1)"
        >
          <UIcon name="arrow-right-double" :color="yearArrowColor" size="30" />
        </MzCompatView>
      </MzCompatView>

      <!-- 星期表头 -->
      <MzCompatView class="u-calendar__week-day">
        <MzCompatView v-for="(item, index) in weekDayZh" :key="index" class="u-calendar__week-day__item">
          <MzCompatText class="u-calendar__week-day__text">{{ item }}</MzCompatText>
        </MzCompatView>
      </MzCompatView>

      <!-- 月份网格 -->
      <MzCompatView class="u-calendar__content">
        <!-- 月份水印:铺满内容区、居中,不吃点击 -->
        <MzCompatView class="u-calendar__content__bg">
          <MzCompatText class="u-calendar__content__bg-month">{{ month }}</MzCompatText>
        </MzCompatView>

        <!-- 前置空白部分(源码用 <block v-for>,Lynx 无 block 标签) -->
        <MzCompatView v-for="(blank, index) in weekdayArr" :key="'blank-' + index" class="u-calendar__content__item" />

        <MzCompatView
          v-for="(item, index) in daysArr"
          :key="index"
          class="u-calendar__content__item"
          :class="itemClass(index)"
          :style="itemStyle(index)"
          @tap="dateClick(index)"
        >
          <MzCompatView class="u-calendar__content__item__inner" :style="innerStyle(index)">
            <!-- 今日已打卡时显示对勾,否则显示日期 -->
            <MzCompatView v-if="isTodayChecked(index + 1)" class="u-calendar__content__item__checkmark">
              <UIcon name="checkmark" size="36" :color="checkedColor" />
            </MzCompatView>

            <template v-else>
              <!-- 自定义日期内容插槽 - 优先级最高 -->
              <template v-if="useDateSlot">
                <MzCompatText class="u-calendar__content__item__day" :style="dayTextStyle(index)">{{ index + 1 }}</MzCompatText>
                <MzCompatView class="u-calendar__content__item__slot" :style="slotStyle(index + 1)">
                  <slot name="date" :date="getDateInfo(index + 1)" />
                </MzCompatView>
              </template>

              <template v-else>
                <!-- 日期数字右上角标记:休 / 班 -->
                <MzCompatText
                  v-if="isHoliday(index + 1)"
                  class="u-calendar__content__item__mark"
                  :style="markStyle(index + 1, holidayColor)"
                  >{{ HOLIDAY_TEXT }}</MzCompatText
                >
                <MzCompatText
                  v-else-if="isWorkday(index + 1)"
                  class="u-calendar__content__item__mark"
                  :style="markStyle(index + 1, workdayColor)"
                  >{{ WORKDAY_TEXT }}</MzCompatText
                >

                <MzCompatText class="u-calendar__content__item__day" :style="dayTextStyle(index)">{{ index + 1 }}</MzCompatText>

                <!-- 范围选择开始日期显示「开始」 -->
                <MzCompatText
                  v-if="isRangeStartCell(index + 1)"
                  class="u-calendar__content__item__lunar"
                  :style="{ color: activeColor }"
                  >{{ getStartText }}</MzCompatText
                >
                <!-- 范围选择结束日期显示「结束」 -->
                <MzCompatText
                  v-else-if="isRangeEndCell(index + 1)"
                  class="u-calendar__content__item__lunar"
                  :style="{ color: activeColor }"
                  >{{ getEndText }}</MzCompatText
                >
                <!-- 节日名称 -->
                <MzCompatText
                  v-else-if="getFestival(index + 1)"
                  class="u-calendar__content__item__lunar"
                  :style="markStyle(index + 1, festivalColor)"
                  >{{ getFestival(index + 1) }}</MzCompatText
                >
                <!-- 农历 -->
                <MzCompatText
                  v-else-if="showLunar"
                  class="u-calendar__content__item__lunar"
                  :style="lunarTextStyle(index)"
                  >{{ lunarText(index) }}</MzCompatText
                >
                <!-- 占位元素:有节日数据时保持各行高度一致 -->
                <MzCompatView v-else-if="showFestival" class="u-calendar__content__item__placeholder" />
              </template>
            </template>
          </MzCompatView>
        </MzCompatView>
      </MzCompatView>

      <!-- 页面模式下不显示确定按钮,选择完成自动触发 change -->
      <MzCompatView v-if="!isPage" class="u-calendar__bottom">
        <MzCompatView class="u-calendar__bottom__choose">
          <MzCompatText class="u-calendar__bottom__choose-text">{{ chooseText }}</MzCompatText>
          <MzCompatText v-if="endDateVal" class="u-calendar__bottom__choose-text">{{ TO_TEXT + endDateVal }}</MzCompatText>
        </MzCompatView>
        <MzCompatView class="u-calendar__bottom__btn">
          <UButton :type="btnType" :disabled="btnDisable" shape="circle" size="default" @click="btnFix(false)">{{
            CONFIRM_TEXT
          }}</UButton>
        </MzCompatView>
      </MzCompatView>
    </MzCompatView>
  </UPopup>
</template>

<style lang="scss">
/* UPopup 转发插槽时不依赖 scoped 标记。所有选择器限制在独有 u-calendar 命名空间,
   同时用于 inline 和 bottom 模式,不改变日历的选择/确认算法或弹层滚动归属。
   动态尺寸(打卡圆形格)一律经 $u.addUnit() 内联,JS 里不出现手写 'Nrpx'。
   本组件无内联 animation,无需向 src/uview/theme.css 追加 @keyframes。 */

.u-calendar {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  background-color: var(--u-bg-white);
  &--page {
    border-radius: 16rpx;
  }
}

/* 顶部提示 */
.u-calendar__header {
  display: flex;
  flex-direction: column;
  width: 100%;
  background-color: var(--u-bg-white);
}

.u-calendar__header__text {
  display: flex;
  flex-direction: row;
  justify-content: center;
  align-items: center;
  margin-top: 30rpx;
  padding-left: 60rpx;
  padding-right: 60rpx;
}

.u-calendar__header__text-inner {
  font-size: 30rpx;
  color: var(--u-main-color);
}

/* 年月切换 */
.u-calendar__action {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  padding-top: 40rpx;
  padding-bottom: 40rpx;
}

.u-calendar__action__icon {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  margin-left: 16rpx;
  margin-right: 16rpx;
}

.u-calendar__action__text {
  padding-left: 16rpx;
  padding-right: 16rpx;
  color: var(--u-main-color);
  font-size: 32rpx;
  font-weight: bold;
}

/* 星期表头 */
.u-calendar__week-day {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  padding-top: 12rpx;
  padding-bottom: 12rpx;
  overflow: hidden;
}

.u-calendar__week-day__item {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  flex: 1;
}

.u-calendar__week-day__text {
  font-size: 28rpx;
  color: var(--u-content-color);
  text-align: center;
}

/* 月份网格 */
.u-calendar__content {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  width: 100%;
  padding-top: 12rpx;
  padding-bottom: 12rpx;
  background-color: var(--u-bg-white);
  position: relative;
}

/* 月份水印层 */
.u-calendar__content__bg {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  /* Earlier sibling watermarks stay behind the date cells without escaping Native scrolling. */
  z-index: 0;
  /* Web 端保证水印不吃掉日期格子的点击;原生端不识别该属性会忽略,水印本身也在下层 */
  pointer-events: none;
}

.u-calendar__content__bg-month {
  font-size: 260rpx;
  color: var(--u-border-color);
}

/* 单个格子 */
.u-calendar__content__item {
  width: 14.28%;
  flex-shrink: 0;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  padding-top: 12rpx;
  padding-bottom: 12rpx;
  overflow: hidden;
  position: relative;
  z-index: 0;
}

/* 超出 min-date / max-date 的日期(源码复用了全局类 u-hover-class,同为 opacity:0.6) */
.u-calendar .u-hover-class {
  opacity: 0.6;
}

.u-calendar__content--start-date {
  border-top-left-radius: 8rpx;
  border-bottom-left-radius: 8rpx;
}

.u-calendar__content--end-date {
  border-top-right-radius: 8rpx;
  border-bottom-right-radius: 8rpx;
}

.u-calendar__content__item__inner {
  height: 84rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.u-calendar__content__item__day {
  font-size: 32rpx;
}

/* 农历 / 起止提示 / 节日:源码是 22rpx + scale(0.85),Lynx 下直接给等效字号 */
.u-calendar__content__item__lunar {
  font-size: 20rpx;
  margin-top: 2rpx;
}

/* 右上角的 休 / 班 标记 */
.u-calendar__content__item__mark {
  position: absolute;
  top: 8rpx;
  right: 8rpx;
  font-size: 20rpx;
  z-index: 0;
}

/* 有节日数据时的占位,保证每行高度一致 */
.u-calendar__content__item__placeholder {
  display: flex;
  flex-direction: column;
  height: 22rpx;
  margin-top: 2rpx;
}

/* date 作用域插槽的容器 */
.u-calendar__content__item__slot {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  margin-top: 2rpx;
}

/* 今日已打卡的对勾 */
.u-calendar__content__item__checkmark {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
}

/* 底部:已选日期 + 确定按钮 */
.u-calendar__bottom {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background-color: var(--u-bg-white);
  padding-left: 40rpx;
  padding-right: 40rpx;
  padding-bottom: 30rpx;
}

.u-calendar__bottom__choose {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  height: 50rpx;
}

.u-calendar__bottom__choose-text {
  font-size: 24rpx;
  color: var(--u-tips-color);
}

.u-calendar__bottom__btn {
  display: flex;
  flex-direction: column;
  width: 100%;
}
</style>
