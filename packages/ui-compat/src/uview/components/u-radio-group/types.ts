import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-radio-group 单选框组 Props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/radio.html
 */

/** 单选框形状(原 types/global 的 Shape,就地定义):square 方形,circle 圆形 */
export type RadioShape = 'circle' | 'square'

/**
 * u-radio-group 通过 provide 注入给子级 u-radio 的 key
 * (uview-pro 源码用 useParent/useChildren 组件关系 hooks,
 *  Lynx 移植版改用 Vue provide/inject,参考 u-grid 的 U_GRID_KEY 模式)
 */
export const U_RADIO_GROUP_KEY = 'u-radio-group'

export const RadioGroupProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 是否禁用所有单选框 */
  disabled: { type: Boolean, default: false },
  /** 匹配某一个radio组件,如果某个radio的name值等于此值,那么这个radio就会被选中 */
  modelValue: { type: [String, Number] as PropType<string | number>, default: '' },
  /** 选中状态下的颜色(源码默认 getColor('primary'),此处等价为主题 CSS 变量) */
  activeColor: { type: String, default: 'var(--u-type-primary)' },
  /** 组件的整体大小,可选预设 small/default/large */
  size: { type: [String, Number] as PropType<number | string>, default: '' },
  /** 是否禁止点击提示语选中单选框 */
  labelDisabled: { type: Boolean, default: false },
  /** 形状,square为方形,circle为圆形 */
  shape: { type: String as PropType<RadioShape>, default: 'circle' },
  /** 图标的大小,单位rpx */
  iconSize: { type: [String, Number] as PropType<number | string>, default: '' },
  /** 每个radio占u-radio-group的宽度 */
  width: { type: [String, Number] as PropType<number | string>, default: 'auto' },
  /** 是否每个radio都换行 */
  wrap: { type: Boolean, default: false },
}

export type RadioGroupPropsType = ExtractPropTypes<typeof RadioGroupProps>

/** u-radio-group 提供给子级 u-radio 的数据快照(子级无父组件时各项为 null) */
export interface RadioGroupData {
  iconSize: string | number | null
  labelDisabled: boolean | null
  disabled: boolean | null
  shape: RadioShape | null
  activeColor: string | null
  size: string | number | null
  width: string | number | null
  wrap: boolean | null
  value: string | number | null
}

/** u-radio-group 注入给 u-radio 的内容:响应式 props + 数据快照 + 设值方法 */
export interface RadioGroupProvide {
  props: RadioGroupPropsType
  getData: () => RadioGroupData
  setValue: (val: string | number) => void
}
