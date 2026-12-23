import type { ExtractPropTypes, PropType } from 'vue'

/**
 * rate 评分类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/rate.html
 * @description 供 u-rate 组件 props 使用;prop 名/类型/默认值与源码 types.ts 1:1 一致
 */

/**
 * RateProps 评分组件 props 类型定义
 * @description 满意度调查、星型评分场景
 */
export const RateProps = {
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
  /** v-model 双向绑定选中的星星数量(-1 表示未使用 v-model) */
  modelValue: { type: [Number, String] as PropType<number | string>, default: -1 },
  /** 要显示的星星数量 */
  count: { type: [Number, String] as PropType<number | string>, default: 5 },
  /** 当前需要默认选中的星星(选中的个数) */
  current: { type: [Number, String] as PropType<number | string>, default: 0 },
  /** 是否不可选中(只读展示;半星仅在此模式下显示) */
  disabled: { type: Boolean, default: false },
  /** 星星的大小,单位rpx */
  size: { type: [Number, String] as PropType<number | string>, default: 32 },
  /** 未选中时的颜色 */
  inactiveColor: { type: String, default: 'var(--u-light-color)' },
  /** 选中的颜色 */
  activeColor: { type: String, default: 'var(--u-type-error)' },
  /** 星星之间的间距,单位rpx */
  gutter: { type: [Number, String] as PropType<number | string>, default: 10 },
  /** 最少能选择的星星个数 */
  minCount: { type: [Number, String] as PropType<number | string>, default: 0 },
  /** 是否允许半星(与官方文档一致:仅 disabled 只读模式下展示半星) */
  allowHalf: { type: Boolean, default: false },
  /** 选中时的图标(星星) */
  activeIcon: { type: String, default: 'star-fill' },
  /** 未选中时的图标(星星) */
  inactiveIcon: { type: String, default: 'star' },
  /** 自定义扩展前缀,方便用户扩展自己的图标库(Lynx 下 UIcon 走 icons 映射,接受但不生效) */
  customPrefix: { type: String, default: 'uicon' },
  /** 分段颜色 */
  colors: { type: Array as PropType<string[]>, default: () => [] },
  /** 分段图标 */
  icons: { type: Array as PropType<string[]>, default: () => [] },
}

export type RatePropsType = ExtractPropTypes<typeof RateProps>
