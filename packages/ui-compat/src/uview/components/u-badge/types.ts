import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-badge 组件 Props 类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/badge.html
 * 与 uview-pro 0.6.15 的 prop 名 / 类型 / 默认值保持一致
 */

/** 主题类型(就地定义,不依赖全局类型文件) */
export type ThemeType = 'primary' | 'success' | 'info' | 'error' | 'warning'

/** Badge 尺寸 */
export type BadgeSize = 'default' | 'mini'

export const BadgeProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 使用预设的背景颜色 primary,warning,success,error,info */
  type: { type: String as PropType<ThemeType>, default: 'error' },
  /** Badge的尺寸,default, mini */
  size: { type: String as PropType<BadgeSize>, default: 'default' },
  /** 是否是圆点 */
  isDot: { type: Boolean, default: false },
  /** 显示的数值内容 */
  count: { type: [Number, String], default: undefined },
  /** 展示封顶的数字值 */
  overflowCount: { type: Number, default: 99 },
  /** 当数值为 0 时,是否展示 Badge */
  showZero: { type: Boolean, default: false },
  /** 位置偏移 [x, y],即设置的为 top 和 right 的值,单位 rpx,absolute 为 true 时有效 */
  offset: { type: Array as unknown as PropType<[number, number]>, default: () => [20, 20] },
  /** 是否开启绝对定位,开启了 offset 才会起作用 */
  absolute: { type: Boolean, default: true },
  /** 字体大小,单位 rpx */
  fontSize: { type: [String, Number], default: '24' },
  /** 字体颜色 */
  color: { type: String, default: 'var(--u-white-color)' },
  /** badge 的背景颜色,优先级比 type 高,如设置,type 参数会失效 */
  bgColor: { type: String, default: '' },
  /** 是否让 badge 组件的中心点和父组件右上角重合,配置的话,offset 将会失效 */
  isCenter: { type: Boolean, default: false },
}

export type BadgeProps = ExtractPropTypes<typeof BadgeProps>
