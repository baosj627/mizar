import type { ExtractPropTypes, PropType } from 'vue'

/** 主题类型(就地定义,不引 ../../types/global) */
export type ThemeType = 'primary' | 'success' | 'info' | 'warning' | 'error'
/** 标签尺寸 */
export type TagSize = 'default' | 'mini'
/** 标签形状 */
export type TagShape = 'square' | 'circle' | 'circleLeft' | 'circleRight'
/** 标签模式 */
export type TagMode = 'light' | 'dark' | 'plain'

/**
 * TagProps tag props 类型定义
 * 与 uview-pro 0.6.15 保持一致
 * @description 标签组件,支持多种类型、尺寸、形状、可关闭等
 */
export const TagProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 类型,primary、success、info、warning、error */
  type: { type: String as PropType<ThemeType>, default: 'primary' },
  /** 是否禁用 */
  disabled: { type: [Boolean, String] as PropType<boolean | string>, default: false },
  /** 尺寸,default/mini */
  size: { type: String as PropType<TagSize>, default: 'default' },
  /** 形状,square为方形,circle为圆形,另有 circleLeft/circleRight 半圆 */
  shape: { type: String as PropType<TagShape>, default: 'square' },
  /** 显示的文本内容 */
  text: { type: [String, Number] as PropType<string | number>, default: '' },
  /** 文字颜色(如有此值,会覆盖 type 的颜色) */
  color: { type: String, default: '' },
  /** 背景颜色(如有此值,会覆盖 type 的颜色) */
  bgColor: { type: String, default: '' },
  /** 边框颜色 */
  borderColor: { type: String, default: '' },
  /** 关闭按钮颜色 */
  closeColor: { type: String, default: '' },
  /** 点击标签时通过 click/close 事件返回的索引值 */
  index: { type: [String, Number] as PropType<string | number>, default: '' },
  /** 模式,light/dark/plain */
  mode: { type: String as PropType<TagMode>, default: 'light' },
  /** 是否可关闭,为 true 时文字右侧出现关闭图标 */
  closeable: { type: Boolean, default: false },
  /** 标签显示与否 */
  show: { type: Boolean, default: true },
}

export type TagPropsType = ExtractPropTypes<typeof TagProps>
