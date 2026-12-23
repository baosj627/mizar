import type { ExtractPropTypes, PropType } from 'vue'

/**
 * swiper 轮播图 types —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/swiper.html
 * @description 该组件一般用于导航轮播,广告展示等场景,可开箱即用。
 *
 * 与源码 components/u-swiper/types.ts 的差异:
 * 1. SwiperMode / SwiperIndicatorPosition / ImgMode 源码取自 ../../types/global,
 *    本项目约定"联合类型就地定义",故在此文件内声明,取值与源码完全一致。
 * 2. 源码全部 prop 的名称 / 类型 / 默认值 1:1 保留,未作任何删改(含源码中定义了
 *    但组件内并未使用的 indicator)。
 * 3. 【Lynx 兼容保留】swiperWidth:早期 transform 实现的容器宽度参数。当前版本由
 *    x-swiper 原生测量，不再参与位移计算；保留该 prop 避免破坏既有调用。
 * 4. 【Lynx 新增】showNav:是否显示左右切换箭头。默认 false(与 uview 视觉一致)。
 * 5. 注:官网文档表把 interval 默认值写作 2500、bg-color 默认值写作 #f3f4f6,
 *    源码 types.ts 分别为 3000 与 var(--u-bg-color)(二者等价),此处以源码为准。
 */

/** swiper 指示器模式:round-长条圆点 dot-圆点 rect-方块 number-数字 none-不显示 */
export type SwiperMode = 'round' | 'dot' | 'rect' | 'number' | 'none'

/** swiper 指示器位置(九宫位置中的上/下 × 左/中/右 六种) */
export type SwiperIndicatorPosition =
  | 'topLeft'
  | 'topCenter'
  | 'topRight'
  | 'bottomLeft'
  | 'bottomCenter'
  | 'bottomRight'

/** 图片裁剪模式，透传给 Lynx 原生 image 的 mode 属性 */
export type ImgMode =
  | 'aspectFit'
  | 'aspectFill'
  | 'widthFix'
  | 'top'
  | 'bottom'
  | 'center'
  | 'scaleToFill'

/**
 * SwiperProps 轮播图 props 类型定义
 * @description 轮播图,支持多种指示器、3D、自动播放等
 */
export const SwiperProps = {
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
  /** 轮播数据列表,数组对象,元素为 { image, title } 形式(也支持直接给图片地址字符串) */
  list: { type: Array as PropType<Array<Record<string, any>>>, default: () => [] },
  /** 是否显示标题(需要 list 元素含 title 字段) */
  title: { type: Boolean, default: false },
  /**
   * 指示器配置对象
   * 【与源码一致地未被使用】0.6.15 的 u-swiper.vue 中并未读取该 prop,此处仅为 API 对齐保留。
   */
  indicator: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 圆角,单位rpx */
  borderRadius: { type: [Number, String] as PropType<number | string>, default: 8 },
  /** 自动切换时间间隔,单位ms */
  interval: { type: [String, Number] as PropType<number | string>, default: 3000 },
  /** 指示器类型,round/dot/rect/number/none */
  mode: { type: String as PropType<SwiperMode>, default: 'round' },
  /** 轮播高度,单位rpx */
  height: { type: [Number, String] as PropType<number | string>, default: 250 },
  /** 指示器位置 */
  indicatorPos: { type: String as PropType<SwiperIndicatorPosition>, default: 'bottomCenter' },
  /** 是否开启3D效果(前后项露出一角并缩小) */
  effect3d: { type: Boolean, default: false },
  /** 3D模式下激活项与前后项之间的距离,单位rpx */
  effect3dPreviousMargin: { type: [Number, String] as PropType<number | string>, default: 50 },
  /** 是否自动播放 */
  autoplay: { type: Boolean, default: true },
  /** 切换动画时长,单位ms。保留 uView API，目前各端都不生效：App 用 viewpager 自带的切页动画，H5 用浏览器原生平滑滚动 */
  duration: { type: [Number, String] as PropType<number | string>, default: 500 },
  /** 是否衔接播放(首尾无缝循环) */
  circular: { type: Boolean, default: true },
  /**
   * 图片裁剪模式
   * 透传给 Lynx 原生 <image> 的 mode 属性，默认 aspectFill。
   */
  imgMode: { type: String as PropType<ImgMode>, default: 'aspectFill' },
  /** 原生转场交接，只监听当前实体页，不等预加载页或循环副本。 */
  imageHandoff: Function as PropType<() => void>,
  /** 仅原生首次进场推迟邻图挂载；首次交互或取消推迟后不再收窄窗口。 */
  deferNeighbors: { type: Boolean, default: false },
  /** 轮播项对象的图片字段名 */
  name: { type: String, default: 'image' },
  /** 轮播背景色 */
  bgColor: { type: String, default: 'var(--u-bg-color)' },
  /** 当前激活项索引 */
  current: { type: [Number, String] as PropType<number | string>, default: 0 },
  /** 标题样式对象(容器样式;其中文字相关字段会自动透传到内部 text 上) */
  titleStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /**
   * 【兼容保留】早期 transform 实现的容器宽度参数。当前原生 x-swiper 不再读取。
   */
  swiperWidth: { type: [Number, String] as PropType<number | string>, default: 750 },
  /**
   * 【Lynx 新增】是否显示左右切换箭头(默认false)
   * 触摸拖动在部分宿主/预览环境无法验证,且 mode="none" / "number" 没有可点的指示器点,
   * 开启后可用箭头手动切换,保证任何配置下都可用。
   */
  showNav: { type: Boolean, default: false },
}

/**
 * u-swiper 组件 props 类型
 */
export type SwiperPropsType = ExtractPropTypes<typeof SwiperProps>
