import type { ExtractPropTypes, PropType } from 'vue'

/**
 * slider 滑动选择器类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/slider.html
 * @description 供 u-slider 组件 props 使用;联合类型就地定义(不依赖 ../../types/global)
 */

/** 数值气泡 / 边界数值的显示位置 */
export type SliderValuePosition = 'top' | 'bottom'

/**
 * SliderProps 滑动选择器 props 类型定义
 * @description 滑块选择器,支持自定义样式、步长、禁用等
 * 与 uview-pro 0.6.15 types.ts 的差异:仅新增 Lynx 专用的 trackWidth(见下方注释),
 * 其余 prop 名 / 类型 / 默认值全部 1:1 照抄。
 */
export const SliderProps = {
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
  /** H5 原生滑块的无障碍名称。 */
  accessibilityLabel: { type: String, default: '滑动选择' },
  /** v-model 双向绑定值,位于 [start, end] 范围内 */
  modelValue: { type: [Number, String] as PropType<number | string>, default: 0 },
  /** 是否禁用滑块 */
  disabled: { type: Boolean, default: false },
  /** 滑块宽度,高等于宽,单位rpx */
  blockWidth: { type: [Number, String] as PropType<number | string>, default: 30 },
  /** 滑块总体范围起点值 */
  start: { type: [Number, String] as PropType<number | string>, default: 0 },
  /** 滑块总体范围终点值 */
  end: { type: [Number, String] as PropType<number | string>, default: 100 },
  /** 有效拖动最小值,需在 [start, end] 中 */
  min: { type: [Number, String] as PropType<number | string>, default: 0 },
  /** 有效拖动最大值,需在 [start, end] 中 */
  max: { type: [Number, String] as PropType<number | string>, default: 100 },
  /** 步进值 */
  step: { type: [Number, String] as PropType<number | string>, default: 1 },
  /** 滑块条高度,单位rpx */
  height: { type: [Number, String] as PropType<number | string>, default: 6 },
  /** 进度条的激活部分颜色 */
  activeColor: { type: String, default: 'var(--u-type-primary)' },
  /** 进度条的背景颜色 */
  inactiveColor: { type: String, default: 'var(--u-light-color)' },
  /** 滑块的背景颜色 */
  blockColor: { type: String, default: 'var(--u-bg-white)' },
  /** 给滑块自定义样式,对象形式 */
  blockStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 是否在滑块上方/下方显示当前数值气泡 */
  showValue: { type: Boolean, default: false },
  /** 滑块数值显示位置,top-上方,bottom-下方 */
  valuePosition: { type: String as PropType<SliderValuePosition>, default: 'top' },
  /** 是否在起始和结束位置显示数值 */
  showEdgeValue: { type: Boolean, default: false },
  /** 起始和结束数值显示位置,top-上方,bottom-下方 */
  edgeValuePosition: { type: String as PropType<SliderValuePosition>, default: 'top' },
  /**
   * 【Lynx 新增】轨道宽度,单位rpx,仅在运行时布局查询不可用时作为兜底换算依据。
   * 组件优先用 boundingClientRect 量出真实像素宽度(原生端与 Web 预览端均支持);
   * 量不到时才用本值 ×(屏幕宽/750)推算,0 表示按整屏 750rpx 估算。
   * 若滑块所在容器有左右内边距(如演示页 30rpx),可传 690 让兜底路径也准确。
   */
  trackWidth: { type: [Number, String] as PropType<number | string>, default: 0 },
}

export type SliderPropsType = ExtractPropTypes<typeof SliderProps>
