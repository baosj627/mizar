import type { ExtractPropTypes, PropType } from 'vue'
import type { CheckboxShape } from '../u-checkbox-group/types'

/**
 * u-checkbox 复选框 Props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/checkbox.html
 */

/** checkbox 的值类型(与源码一致) */
export type CheckboxValue = string | number | boolean

/** 组件整体大小预设(原 types/global 的 SizeType,就地定义) */
export type CheckboxSizeType = 'small' | 'default' | 'large'

export const CheckboxProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** checkbox的标签(默认插槽未传内容时显示) */
  label: { type: String, default: '' },
  /** checkbox的值(即将废弃,建议用value) */
  name: { type: [String, Number], default: '' },
  /** checkbox的值,不传递时取name的属性 */
  value: { type: [String, Number], default: '' },
  /** 形状,square为方形,circle为圆形;为空时取group的shape */
  shape: { type: String as PropType<CheckboxShape | ''>, default: '' },
  /** 是否为选中状态(单独使用时 v-model 绑定) */
  modelValue: { type: Boolean, default: false },
  /** 是否禁用;为空字符串时取group的disabled */
  disabled: { type: [String, Boolean], default: '' },
  /** 是否禁止点击提示语选中复选框;为空字符串时取group的labelDisabled */
  labelDisabled: { type: [String, Boolean], default: '' },
  /** 选中状态下的颜色,如设置此值,将会覆盖checkboxGroup的activeColor值 */
  activeColor: { type: String, default: '' },
  /** 图标的大小,单位rpx */
  iconSize: { type: [String, Number], default: '' },
  /** label的字体大小,rpx单位 */
  labelSize: { type: [String, Number], default: '' },
  /** 组件的整体大小,可选 small/default/large;为空时取group的size */
  size: { type: [String, Number] as PropType<CheckboxSizeType | string | number>, default: '' },
}

export type CheckboxPropsType = ExtractPropTypes<typeof CheckboxProps>
