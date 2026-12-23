/**
 * u-mask 组件 props 类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 遮罩层,支持自定义样式、缩放、动画等
 * 与源码差异:props 名称/类型/默认值 1:1 照抄,未作增删。
 */
import type { ExtractPropTypes, PropType } from 'vue'

export const MaskProps = {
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
  /** 是否显示遮罩 */
  show: {
    type: Boolean,
    default: false,
  },
  /** 层级z-index(为空时取 uview 默认遮罩层级 10070) */
  zIndex: {
    type: [Number, String] as PropType<number | string>,
    default: '',
  },
  /** 遮罩的动画样式,是否使用zoom进行scale进行缩放 */
  zoom: {
    type: Boolean,
    default: true,
  },
  /** 遮罩的过渡时间,单位为ms */
  duration: {
    type: [Number, String] as PropType<number | string>,
    default: 300,
  },
  /** 是否可以通过点击遮罩进行关闭 */
  maskClickAble: {
    type: Boolean,
    default: true,
  },
}

/**
 * u-mask 组件 props 类型
 */
export type MaskProps = ExtractPropTypes<typeof MaskProps>
