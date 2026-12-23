import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-count-down 倒计时 类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/countDown.html
 * @description 该组件一般使用于某个活动的截止时间上,通过数字的变化,给用户明确的时间感受,
 * 提示用户进行某一个行为操作。
 *
 * 与 uview-pro 0.6.15 源码 types.ts 的差异:
 * 1. prop 名 / 类型 / 默认值全部 1:1 照抄(含 customStyle / customClass);
 * 2. separator 由 String 收窄为联合类型 CountDownSeparator('colon' | 'zh'),就地定义;
 * 3. 【Lynx 新增】width:数字色块的宽度。源码固定"宽等于 height",色块模式下无法做成
 *    扁平的长方形,故补一个可选的 width,不传时行为与源码一致(宽度取 height);
 * 4. 【Lynx 新增】border-radius:数字色块圆角。源码写死在 scoped CSS 的
 *    .u-countdown-item{border-radius:6rpx} 里,默认值保持 6 与源码等价,
 *    使用方可传 0(方块)或较大值(胶囊)。
 */

/** 分隔符类型:colon-英文冒号,zh-中文(天/时/分/秒) */
export type CountDownSeparator = 'colon' | 'zh'

/**
 * CountDownProps 倒计时 props 定义
 */
export const CountDownProps = {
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
  /** 倒计时的时间,秒为单位 */
  timestamp: { type: [Number, String] as PropType<number | string>, default: 0 },
  /** 是否自动开始倒计时,为 false 时需通过 ref 手动调用 start() */
  autoplay: { type: Boolean, default: true },
  /** 分隔符,colon 为英文冒号,zh 为中文 */
  separator: { type: String as PropType<CountDownSeparator>, default: 'colon' },
  /** 分隔符的大小,单位rpx */
  separatorSize: { type: [Number, String] as PropType<number | string>, default: 30 },
  /** 分隔符颜色 */
  separatorColor: { type: String, default: 'var(--u-main-color)' },
  /** 倒计时数字的颜色 */
  color: { type: String, default: 'var(--u-main-color)' },
  /** 倒计时数字的字体大小,单位rpx */
  fontSize: { type: [Number, String] as PropType<number | string>, default: 30 },
  /** 倒计时数字的背景颜色(色块模式) */
  bgColor: { type: String, default: 'var(--u-bg-white)' },
  /** 数字色块的高度,单位rpx;默认 auto 即由字号撑开 */
  height: { type: [Number, String] as PropType<number | string>, default: 'auto' },
  /**
   * 【Lynx 新增】数字色块的宽度,单位rpx。
   * 不传时与源码一致:宽度取 height(height 为 auto 时即由内容撑开)。
   */
  width: { type: [Number, String] as PropType<number | string>, default: '' },
  /**
   * 【Lynx 新增】数字色块的圆角,单位rpx。
   * 源码写死在 .u-countdown-item 的 border-radius:6rpx,默认值 6 与源码等价。
   */
  borderRadius: { type: [Number, String] as PropType<number | string>, default: 6 },
  /** 是否显示倒计时数字的边框 */
  showBorder: { type: Boolean, default: false },
  /** 数字边框的颜色 */
  borderColor: { type: String, default: 'var(--u-main-color)' },
  /** 是否显示倒计时的“秒”部分 */
  showSeconds: { type: Boolean, default: true },
  /** 是否显示倒计时的“分”部分 */
  showMinutes: { type: Boolean, default: true },
  /** 是否显示倒计时的“时”部分 */
  showHours: { type: Boolean, default: true },
  /** 是否显示倒计时的“天”部分 */
  showDays: { type: Boolean, default: true },
  /** 当“天”的部分为 0 时,隐藏该字段(源码 types.ts 默认 false,官网文档写 true,此处照抄源码) */
  hideZeroDay: { type: Boolean, default: false },
}

export type CountDownPropsType = ExtractPropTypes<typeof CountDownProps>

/**
 * ref 实例暴露的方法与状态(defineExpose)。
 * 这里声明的是“使用方拿到的形态”——ref 经 Vue 的 proxyRefs 自动解包,
 * 所以 seconds 在使用方侧是普通数字而非 Ref。
 */
export type CountDownExpose = {
  /** 开始倒计时:从 timestamp 重新计时(与源码一致) */
  start: () => void
  /** 停止倒计时并触发 end 事件(与源码一致) */
  end: () => void
  /** 【Lynx 新增】暂停:停表但保留当前剩余秒数,不触发 end */
  pause: () => void
  /** 【Lynx 新增】继续:从暂停处接着倒计时 */
  resume: () => void
  /** 【Lynx 新增】重置:停表并把剩余时间恢复为 timestamp(不自动开始,不触发 end) */
  reset: () => void
  /** 当前剩余秒数(与最近一次 change 事件的回调参数一致) */
  seconds: number
}
