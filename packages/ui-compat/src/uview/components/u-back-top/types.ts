import type { ExtractPropTypes, PropType } from 'vue'

/**
 * 返回顶部按钮的形状(源码取自 types/global 的 Shape,本项目无该文件,按约定就地定义):
 * circle-圆形,square-方形
 */
export type BackTopShape = 'circle' | 'square'

/**
 * u-back-top 组件 props
 * 与 uview-pro 0.6.15 的 types.ts 1:1 对齐(prop 名 / 类型 / 默认值)
 */
export const BackTopProps = {
  /** Mizar 的浅色静态玻璃；默认保留原有主题底色、图标和自定义样式。 */
  lightGlass: { type: Boolean, default: false },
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
  /** 返回顶部的形状,circle-圆形,square-方形 */
  mode: { type: String as PropType<BackTopShape>, default: 'circle' },
  /** 自定义图标(uView 内置图标名) */
  icon: { type: String, default: 'arrow-upward' },
  /** 提示文字 */
  tips: { type: String, default: '' },
  /**
   * 返回顶部滚动时间,单位ms。
   * Lynx 无 uni.pageScrollTo,滚动由使用方自行执行,该值仅作为参数保留,
   * 组件内部不使用(见 u-back-top.vue 头部差异说明)。
   */
  duration: { type: [Number, String] as PropType<string | number>, default: 100 },
  /** 页面(或滚动容器)的滚动距离,单位px,由使用方通过 scroll 事件传入 */
  scrollTop: { type: [Number, String] as PropType<string | number>, default: 0 },
  /** 滚动距离超过多少时显示按钮,单位rpx */
  top: { type: [Number, String] as PropType<string | number>, default: 400 },
  /** 返回顶部按钮到底部的距离,单位rpx */
  bottom: { type: [Number, String] as PropType<string | number>, default: 200 },
  /** 返回顶部按钮到右边的距离,单位rpx */
  right: { type: [Number, String] as PropType<string | number>, default: 40 },
  /** 层级 */
  zIndex: { type: [Number, String] as PropType<string | number>, default: '9' },
  /**
   * 图标的样式,对象形式。
   * Lynx 下 color / fontSize 会被拆出来转成 UIcon 的 color / size 属性
   * (Lynx 的 <text> 不继承父 view 的颜色与字号),其余键原样下发到图标根节点。
   */
  iconStyle: {
    type: Object as PropType<Record<string, any>>,
    default: () => ({
      color: 'var(--u-tips-color)',
      fontSize: '38rpx',
    }),
  },
}

export type BackTopPropsType = ExtractPropTypes<typeof BackTopProps>
