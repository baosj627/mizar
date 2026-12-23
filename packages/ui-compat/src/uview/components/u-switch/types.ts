import type { ExtractPropTypes, PropType } from 'vue'

/**
 * switch 开关选择器类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/switch.html
 * @description 供 u-switch 组件 props 使用;联合类型就地定义(不依赖 ../../types/global)
 */

/** 开关预设尺寸(small=40rpx / default=50rpx / large=60rpx) */
export type SwitchSize = 'small' | 'default' | 'large'

/**
 * SwitchProps 开关选择器 props 类型定义
 * @description 选择开关,支持自定义颜色、尺寸、值等
 */
export const SwitchProps = {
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
  /** 是否显示加载中状态 */
  loading: { type: Boolean, default: false },
  /** 是否禁用 */
  disabled: { type: Boolean, default: false },
  /** 开关尺寸:预设 small/default/large,或数值(单位rpx);空串时用 default */
  size: { type: [Number, String] as PropType<number | string | SwitchSize>, default: '' },
  /** 打开时的颜色 */
  activeColor: { type: String, default: 'var(--u-type-primary)' },
  /** 关闭时的颜色 */
  inactiveColor: { type: String, default: 'var(--u-white-color)' },
  /** v-model 绑定值,开关状态值 */
  modelValue: { type: [Number, String, Boolean] as PropType<number | string | boolean>, default: false },
  /** 默认跟随全局轻触设置，显式 false 可关闭此开关的反馈。 */
  vibrateShort: { type: Boolean, default: true },
  /** 打开时的值 */
  activeValue: { type: [Number, String, Boolean] as PropType<number | string | boolean>, default: true },
  /** 关闭时的值 */
  inactiveValue: { type: [Number, String, Boolean] as PropType<number | string | boolean>, default: false },
}

export type SwitchPropsType = ExtractPropTypes<typeof SwitchProps>
