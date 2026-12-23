import type { ExtractPropTypes, PropType } from 'vue'

/** 组件状态:loadmore-加载前(可点击),loading-加载中,nomore-没有更多 */
export type LoadmoreStatus = 'loadmore' | 'loading' | 'nomore'

/** 加载中的图标类型:circle-圆圈,flower-花朵 */
export type LoadmoreIconType = 'circle' | 'flower'

/** 三种状态下自定义显示的文字,未传的字段回落到内置文案 */
export type LoadmoreText = {
  /** status=loadmore 时显示的文字 */
  loadmore?: string
  /** status=loading 时显示的文字 */
  loading?: string
  /** status=nomore 且 is-dot=false 时显示的文字 */
  nomore?: string
}

/**
 * 内置默认文案。
 * 源码通过 useLocale() 的 t('uLoadmore.*') 取多语言文案,lynx-uview 暂无 i18n,
 * 与本库 u-empty / u-no-network 的处理一致,内置等价的 zh-CN 文案常量
 * (取值来自源码 locale/lang/zh-CN.ts 的 uLoadmore.*)。
 */
export const DEFAULT_LOAD_TEXT: Required<LoadmoreText> = {
  loadmore: '加载更多',
  loading: '正在加载...',
  nomore: '没有更多了',
}

/** status=nomore 且 is-dot=true 时显示的粗点字符(源码 dotText) */
export const LOADMORE_DOT_TEXT = '●'

/**
 * u-loadmore 组件 props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 加载更多,标识页面底部加载数据时的状态,支持三种状态与自定义文字
 */
export const LoadmoreProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 组件背景色,在页面是非白色时会用到 */
  bgColor: { type: String, default: 'transparent' },
  /** 加载中时是否显示加载图标 */
  icon: { type: Boolean, default: true },
  /** 字体大小,单位rpx */
  fontSize: { type: String, default: '28' },
  /** 字体颜色 */
  color: { type: String, default: 'var(--u-content-color)' },
  /** 组件状态,loadmore-加载前,loading-加载中,nomore-没有更多 */
  status: { type: String as PropType<LoadmoreStatus>, default: 'loadmore' },
  /** 加载中状态的图标,flower-花朵状,circle-圆圈状 */
  iconType: { type: String as PropType<LoadmoreIconType>, default: 'circle' },
  /** 自定义显示的文字,形如 { loadmore, loading, nomore } */
  loadText: { type: Object as PropType<LoadmoreText>, default: () => ({}) },
  /** status 为 nomore 时,内容显示为一个粗点 "●" */
  isDot: { type: Boolean, default: false },
  /** 加载中动画图标的颜色 */
  iconColor: { type: String, default: 'var(--u-light-color)' },
  /** 到上一个相邻元素的距离,单位rpx */
  marginTop: { type: [String, Number] as PropType<string | number>, default: 0 },
  /** 到下一个相邻元素的距离,单位rpx */
  marginBottom: { type: [String, Number] as PropType<string | number>, default: 0 },
  /** 组件高度,单位rpx,默认 auto 由内容撑开 */
  height: { type: [String, Number] as PropType<string | number>, default: 'auto' },

  /* ---------------- 以下 2 个 prop 为 lynx-uview 新增(源码 0.6.15 types.ts 中没有) ---------------- */

  /**
   * 【lynx-uview 新增】是否显示文字两侧的横线。
   * 源码 0.6.15 恒定渲染两条 <u-line length="50">、不可关闭,
   * 这里补一个开关以便在深色/自定义背景下隐藏横线;默认 true 与源码表现一致。
   */
  line: { type: Boolean, default: true },
  /**
   * 【lynx-uview 新增】文字两侧横线的颜色。
   * 源码 0.6.15 把颜色硬编码为 var(--u-divider-color),这里提出来可配,默认值与源码相同。
   */
  lineColor: { type: String, default: 'var(--u-divider-color)' },
}

/**
 * u-loadmore 组件 props 类型
 */
export type LoadmorePropsType = ExtractPropTypes<typeof LoadmoreProps>
