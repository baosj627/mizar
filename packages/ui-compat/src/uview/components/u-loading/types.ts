import type { ExtractPropTypes, PropType } from 'vue'

/** loading 动画模式 */
export type LoadingMode = 'circle' | 'flower'

/**
 * u-loading 组件 props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 加载动画,支持多种模式
 */
export const LoadingProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 动画的类型 */
  mode: { type: String as PropType<LoadingMode>, default: 'circle' },
  /**
   * 动画活动区域的颜色
   * 源码中仅对 mode=circle 生效(活动边的边框色);
   * 本移植版 flower 模式改为 CSS 辐条绘制,color 对辐条同样生效
   */
  color: { type: String, default: 'var(--u-light-color)' },
  /** 加载图标的大小,单位rpx */
  size: { type: [String, Number] as PropType<string | number>, default: '34' },
  /** 是否显示动画 */
  show: { type: Boolean, default: true },
}

/**
 * u-loading 组件 props 类型
 */
export type LoadingPropsType = ExtractPropTypes<typeof LoadingProps>
