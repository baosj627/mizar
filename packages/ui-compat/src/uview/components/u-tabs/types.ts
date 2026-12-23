import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-tabs 组件 Props 类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/tabs.html
 *
 * prop 名 / 类型 / 默认值与 uview-pro 0.6.15 的 u-tabs/types.ts 完全一致,
 * 仅新增一个 Lynx 专用的兜底 prop:tabsWidth(见下方注释与 u-tabs.vue 文件头差异 3)。
 */

/**
 * tabs 列表项。
 * 对应源码 '../../types/global' 里的 TabsItem;本项目不含全局类型文件,故就地定义。
 * 注意 name / count 只是「默认键名」,实际读取的键名由组件的 name / count 属性决定,
 * 因此这里保留索引签名(如 <UTabs name="title" count="num" :list="[{ title: '推荐', num: 3 }]" />)。
 */
export interface TabsItem {
  /** 标签名称(默认键名,可由 name 属性改写) */
  name?: string | number
  /** 角标数值(默认键名,可由 count 属性改写) */
  count?: string | number
  /** 是否隐藏该标签 */
  hidden?: boolean
  [key: string]: any
}

export const TabsProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** tabs 是否可以左右拖动 */
  isScroll: { type: Boolean, default: true },
  /** 标签数组,元素为对象,如 [{ name: '推荐' }] */
  list: { type: Array as PropType<Array<TabsItem>>, default: () => [] },
  /** 当前活动 tab 的索引 */
  current: { type: [Number, String] as PropType<number | string>, default: 0 },
  /** 导航栏的高度和行高,单位 rpx */
  height: { type: [String, Number] as PropType<number | string>, default: 80 },
  /** tab 文字大小,单位 rpx */
  fontSize: { type: [String, Number] as PropType<number | string>, default: 30 },
  /** 过渡动画时长,单位 s */
  duration: { type: [String, Number] as PropType<number | string>, default: 0.5 },
  /** 滑块和激活 tab 文字的颜色 */
  activeColor: { type: String, default: 'var(--u-type-primary)' },
  /** 未选中 tab 文字的颜色 */
  inactiveColor: { type: String, default: 'var(--u-main-color)' },
  /** 底部滑块的宽度,单位 rpx */
  barWidth: { type: [String, Number] as PropType<number | string>, default: 40 },
  /** 底部滑块的高度,单位 rpx */
  barHeight: { type: [String, Number] as PropType<number | string>, default: 6 },
  /**
   * 单个 tab 的内边距,单位 rpx。
   * 注意:官方文档写的是「左右内边距之和」,但源码实现是 padding: 0 {gutter}rpx,
   * 即左右各 gutter,此处与源码实现保持一致。
   */
  gutter: { type: [String, Number] as PropType<number | string>, default: 30 },
  /** 导航栏的背景颜色 */
  bgColor: { type: String, default: 'var(--u-bg-white)' },
  /** 读取传入的数组对象的属性(tab 名称) */
  name: { type: String, default: 'name' },
  /** 读取传入的数组对象的属性(徽标数) */
  count: { type: String, default: 'count' },
  /** 徽标数位置偏移,格式为 [x, y],即设置的 top 和 right 的值,单位 rpx */
  offset: { type: Array as unknown as PropType<[number, number]>, default: () => [5, 20] },
  /** 徽标是否只显示为一个小圆点 */
  isDot: { type: Boolean, default: false },
  /** 数量跟随标签正常排版，避免窄 tab 的 99+ 角标覆盖文字；默认保留右上角模式。 */
  badgeInline: { type: Boolean, default: false },
  /** 激活 tab 的字体是否加粗 */
  bold: { type: Boolean, default: true },
  /** 活动 tab item 的样式,对象形式 */
  activeItemStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 是否显示底部的滑块 */
  showBar: { type: Boolean, default: true },
  /** 底部滑块的自定义样式,对象形式 */
  barStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 标签的宽度,单位 rpx,默认 auto(由内容撑开) */
  itemWidth: { type: [String, Number] as PropType<number | string>, default: 'auto' },
  /**
   * 【Lynx 新增】组件可视区宽度兜底值,单位 rpx,默认 750(满屏)。
   * Lynx 没有 uni 的 createSelectorQuery,组件用元素 ref 的
   * invoke({ method: 'boundingClientRect' }) 量各 tab 的真实宽度;
   * 当宿主不支持该 UI 方法(或首帧还没量到)时,滑块位置与自动居中滚动
   * 就按「tabsWidth ÷ 可见项数」等分兜底。
   * 若 tabs 不是满屏宽(例如外层有 30rpx 内边距时应传 690),传入实际宽度可让兜底更准。
   */
  tabsWidth: { type: [String, Number] as PropType<number | string>, default: 750 },
}

export type TabsProps = ExtractPropTypes<typeof TabsProps>
