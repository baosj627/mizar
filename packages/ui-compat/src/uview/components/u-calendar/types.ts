import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-calendar 组件 props 类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/calendar.html
 * @description 日历,用于单个日期选择、日期范围选择,默认包裹在底部弹起的容器中
 *
 * 与源码 components/u-calendar/types.ts 的差异:
 * 1. CalendarMode / CalendarLunarItem / CalendarChangeDate / CalendarChangeRange 源码取自
 *    ../../types/global,本项目约定"联合类型/事件载荷就地定义",故在此文件内声明,字段与源码完全一致。
 * 2. 源码 activeBgColor / rangeColor 的默认值写作 getColor('primary'),
 *    getColor('primary') 在 uview-pro 里返回的就是 'var(--u-type-primary)',
 *    本项目 types.ts 一律直接写 CSS 变量字符串(与 u-slider / u-tabs 等已移植组件一致),
 *    取值与源码、与官网文档默认值完全相同。
 * 3. zIndex 源码默认 0(为 0 时组件内回退到 $u.zIndex.popup = 10075);本项目 $u 未提供 zIndex 配置,
 *    组件内改为回退到 u-popup 导出的 Z_INDEX_POPUP(同为 10075),prop 默认值保持源码的 0。
 * 4. 新增 CalendarDateInfo 类型(date 作用域插槽的载荷)。源码没有为它单独定义类型,
 *    但模板里 :date="getDateInfo(n)" 的结构是确定的,此处显式声明便于使用方标注类型。
 * 5. 其余 prop 名 / 类型 / 默认值 1:1 照抄源码,未作增删。
 *    其中 showLunar 依赖组件目录下的 lunar.ts(源码 libs/util/calendar.js 的等价移植)。
 *
 * 【降级说明】(详见 u-calendar.vue 文件头的完整差异清单):
 * - safeAreaInsetBottom:Lynx 无安全区 API,prop 保留并透传给 u-popup,实际不产生内边距。
 * - useDateSlot:源码里它是"微信小程序需要显式声明插槽"的开关,Lynx 无此限制;
 *   为与源码行为一致仍然保留 —— 只有它为 true 时才渲染 date 插槽。
 * - 组件对外只有 change 事件(与源码一致,底部"确定"按钮触发的就是 change),
 *   源码没有 confirm 事件,本移植版也没有自行新增。
 */

/** date-单个日期选择,range-开始日期+结束日期选择 */
export type CalendarMode = 'date' | 'range'

/** 底部确定按钮的主题类型 */
export type CalendarBtnType = 'default' | 'primary' | 'success' | 'info' | 'warning' | 'error'

/** change 事件里回传的农历信息 */
export type CalendarLunarItem = {
  /** 农历日中文,如「初一」 */
  dayCn: string
  /** 星期中文,如「星期一」 */
  weekCn: string
  /** 农历月中文,如「正月」 */
  monthCn: string
  /** 农历日 */
  day: number
  /** 星期(1-7,周日为 7) */
  week: number
  /** 农历月 */
  month: number
  /** 农历年 */
  year: number
}

/** mode=date 时 change 事件的载荷 */
export type CalendarChangeDate = {
  /** 年 */
  year: number
  /** 月 */
  month: number
  /** 日 */
  day: number
  /** 当月共多少天 */
  days: number
  /** 格式化后的日期,如 2024-01-15 */
  result: string
  /** 星期文案,如「星期一」 */
  week: string
  /** 是否是今天 */
  isToday: boolean
  /** 农历信息,show-lunar 为 false 时为 null */
  lunar: CalendarLunarItem | null
}

/** mode=range 时 change 事件的载荷 */
export type CalendarChangeRange = {
  /** 开始日期的年 */
  startYear: number
  /** 开始日期的月 */
  startMonth: number
  /** 开始日期的日 */
  startDay: number
  /** 格式化后的开始日期 */
  startDate: string
  /** 开始日期的星期文案 */
  startWeek: string
  /** 结束日期的年 */
  endYear: number
  /** 结束日期的月 */
  endMonth: number
  /** 结束日期的日 */
  endDay: number
  /** 格式化后的结束日期 */
  endDate: string
  /** 结束日期的星期文案 */
  endWeek: string
  /** 开始日期的农历信息,show-lunar 为 false 时为 null */
  startLunar: CalendarLunarItem | null
  /** 结束日期的农历信息,show-lunar 为 false 时为 null */
  endLunar: CalendarLunarItem | null
}

/** date 作用域插槽的载荷(对应源码 getDateInfo() 的返回值) */
export type CalendarDateInfo = {
  /** 年 */
  year: number
  /** 月 */
  month: number
  /** 日 */
  day: number
  /** 格式化后的日期,如 2024-01-15 */
  date: string
  /** 星期中文,如「一」 */
  week: string
  /** 星期序号(0-6,0 为周日) */
  weekNum: number
  /** 是否今天 */
  isToday: boolean
  /** 是否在 holidays 列表中 */
  isHoliday: boolean
  /** 是否在 workdays 列表中 */
  isWorkday: boolean
  /** 是否在 checkedDates 列表中 */
  isChecked: boolean
  /** 是否被选中(单选日期 / 范围的起止日期) */
  isSelected: boolean
  /** 是否「今天且已打卡」 */
  isTodayChecked: boolean
  /** 农历信息,show-lunar 为 false 时为 null */
  lunar: CalendarLunarItem | null
}

export const CalendarProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: {
    type: String as unknown as PropType<string>,
    default: '',
  },
  /** 是否开启底部安全区适配(Lynx 无安全区 API,不生效) */
  safeAreaInsetBottom: { type: Boolean, default: false },
  /** 是否允许通过点击遮罩关闭日历 */
  maskCloseAble: { type: Boolean, default: true },
  /** 通过双向绑定控制组件的弹出与收起 */
  modelValue: { type: Boolean, default: false },
  /** 弹出的z-index值,为 0 时回退到 10075 */
  zIndex: { type: [String, Number] as PropType<string | number>, default: 0 },
  /** 是否允许切换年份 */
  changeYear: { type: Boolean, default: true },
  /** 是否允许切换月份 */
  changeMonth: { type: Boolean, default: true },
  /** date-单个日期选择,range-开始日期+结束日期选择 */
  mode: { type: String as PropType<CalendarMode>, default: 'date' },
  /** 可切换的最大年份 */
  maxYear: { type: [Number, String] as PropType<number | string>, default: 2050 },
  /** 可切换的最小年份 */
  minYear: { type: [Number, String] as PropType<number | string>, default: 1950 },
  /** 最小可选日期(不在范围内日期禁用不可选) */
  minDate: { type: [Number, String] as PropType<number | string>, default: '1950-01-01' },
  /** 最大可选日期,默认最大值为今天,之后的日期不可选 */
  maxDate: { type: [Number, String] as PropType<number | string>, default: '' },
  /** 弹窗顶部左右两边的圆角值,单位rpx */
  borderRadius: { type: [String, Number] as PropType<string | number>, default: 20 },
  /** 月份切换按钮箭头颜色 */
  monthArrowColor: { type: String, default: 'var(--u-content-color)' },
  /** 年份切换按钮箭头颜色 */
  yearArrowColor: { type: String, default: 'var(--u-tips-color)' },
  /** 默认日期字体颜色 */
  color: { type: String, default: 'var(--u-main-color)' },
  /** 选中|起始结束日期背景色 */
  activeBgColor: { type: String, default: 'var(--u-type-primary)' },
  /** 选中|起始结束日期字体颜色 */
  activeColor: { type: String, default: 'var(--u-white-color)' },
  /** 范围内日期背景色 */
  rangeBgColor: { type: String, default: 'var(--u-type-primary-light)' },
  /** 范围内日期字体颜色 */
  rangeColor: { type: String, default: 'var(--u-type-primary)' },
  /** mode=range时生效,起始日期自定义文案 */
  startText: { type: String, default: '' },
  /** mode=range时生效,结束日期自定义文案 */
  endText: { type: String, default: '' },
  /** 按钮样式类型 */
  btnType: { type: String as PropType<CalendarBtnType>, default: 'primary' },
  /** 当前选中日期带选中效果 */
  isActiveCurrent: { type: Boolean, default: true },
  /** 初始化时是否默认选中今天,优先级低于 defaultDate/startDate/endDate */
  defaultSelectToday: { type: Boolean, default: true },
  /** 切换年月是否触发事件 mode=date时生效 */
  isChange: { type: Boolean, default: false },
  /** 是否显示右上角的关闭图标 */
  closeable: { type: Boolean, default: true },
  /** 顶部的提示文字 */
  toolTip: { type: String, default: '' },
  /** 是否显示农历 */
  showLunar: { type: Boolean, default: false },
  /** 是否在页面中显示(不使用弹窗) */
  isPage: { type: Boolean, default: false },
  /** 默认选中的日期,mode=date时生效,格式:2024-01-01 */
  defaultDate: { type: String, default: '' },
  /** 默认选中的开始日期,mode=range时生效,格式:2024-01-01 */
  startDate: { type: String, default: '' },
  /** 默认选中的结束日期,mode=range时生效,格式:2024-01-01 */
  endDate: { type: String, default: '' },
  /** 是否只读,只读模式下禁止点击选择日期 */
  readonly: { type: Boolean, default: false },
  /** 已打卡日期列表,格式:['2024-01-01', '2024-01-02'] */
  checkedDates: { type: Array as PropType<string[]>, default: () => [] },
  /** 打卡日期背景色 */
  checkedBgColor: { type: String, default: 'var(--u-type-warning)' },
  /** 打卡日期字体颜色 */
  checkedColor: { type: String, default: 'var(--u-white-color)' },
  /** 今日是否已打卡 */
  todayChecked: { type: Boolean, default: false },
  /** 今日已打卡背景色 */
  todayCheckedBgColor: { type: String, default: 'var(--u-type-success)' },
  /** 未打卡日期背景色 */
  uncheckedBgColor: { type: String, default: 'var(--u-light-color)' },
  /** 未打卡日期字体颜色 */
  uncheckedColor: { type: String, default: 'var(--u-white-color)' },
  /** 是否启用打卡签到模式(未打卡日期显示灰色) */
  checkinMode: { type: Boolean, default: false },
  /** 节假日列表,格式:['2024-01-01', '2024-01-02'] */
  holidays: { type: Array as PropType<string[]>, default: () => [] },
  /** 节假日文字颜色 */
  holidayColor: { type: String, default: 'var(--u-type-error)' },
  /** 加班日列表,格式:['2024-01-06', '2024-01-07'] */
  workdays: { type: Array as PropType<string[]>, default: () => [] },
  /** 加班日文字颜色 */
  workdayColor: { type: String, default: 'var(--u-type-primary)' },
  /** 节日配置,格式:{ '2024-04-04': '清明节', '04-01': '愚人节' } */
  festivals: { type: Object as PropType<Record<string, string>>, default: () => ({}) },
  /** 节日文字颜色 */
  festivalColor: { type: String, default: 'var(--u-type-primary)' },
  /** 是否显示内置节日(中国传统节日) */
  showFestival: { type: Boolean, default: false },
  /** 是否启用自定义日期内容插槽 */
  useDateSlot: { type: Boolean, default: false },
}

/**
 * u-calendar 组件 props 类型
 */
export type CalendarProps = ExtractPropTypes<typeof CalendarProps>

/**
 * u-calendar 组件事件类型(与源码 CalendarEmits 一致,没有 confirm 事件)
 */
export type CalendarEmits = {
  (e: 'update:modelValue', value: boolean): void
  (e: 'input', value: boolean): void
  (e: 'change', value: CalendarChangeDate | CalendarChangeRange): void
}
