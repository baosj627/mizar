import type { ExtractPropTypes, PropType } from 'vue'
import type { RadioShape } from '../u-radio-group/types'

/**
 * u-radio 单选框 Props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/radio.html
 */

/** 组件整体大小预设(原 types/global 的 SizeType,就地定义) */
export type RadioSizeType = 'small' | 'default' | 'large'

export const RadioProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** radio的标签(默认插槽未传内容时显示) */
  label: { type: String, default: '' },
  /** radio的值,不传递时取name的属性 */
  value: { type: [String, Number] as PropType<string | number>, default: '' },
  /** radio组件的标示符(即将废弃,建议用value) */
  name: { type: [String, Number] as PropType<string | number>, default: '' },
  /** 形状,square为方形,circle为圆形;为空时取group的shape */
  shape: { type: String as PropType<RadioShape | ''>, default: '' },
  /** 是否禁用;为空字符串时取group的disabled */
  disabled: { type: [String, Boolean] as PropType<string | boolean>, default: '' },
  /** 是否禁止点击提示语选中单选框;为空字符串时取group的labelDisabled */
  labelDisabled: { type: [String, Boolean] as PropType<string | boolean>, default: '' },
  /** 选中状态下的颜色,如设置此值,将会覆盖radioGroup的activeColor值 */
  activeColor: { type: String, default: '' },
  /** 图标的大小,单位rpx */
  iconSize: { type: [String, Number] as PropType<number | string>, default: '' },
  /** label的字体大小,rpx单位 */
  labelSize: { type: [String, Number] as PropType<number | string>, default: '' },
  /** 组件的整体大小,可选预设 small/default/large,或数值(rpx);为空时取group的size */
  size: { type: [String, Number] as PropType<RadioSizeType | string | number>, default: '' },
}

export type RadioPropsType = ExtractPropTypes<typeof RadioProps>
