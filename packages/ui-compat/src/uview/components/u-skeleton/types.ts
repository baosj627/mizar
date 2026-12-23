import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-skeleton 组件 Props 类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/skeleton.html
 *
 * prop 名 / 类型与 uview-pro 0.6.15 的 u-skeleton/types.ts 完全一致。
 * 两处刻意的差异,见下方逐条注释:
 *  A.【单位语义】源码内部用 $u.addUnit(v, 'px'),即数值默认单位是 px;
 *    本库统一 rpx 语义(750 设计稿,JS 侧经 $u.addUnit 转 vw),
 *    因此三个「数值型尺寸」的默认值按 750/375 × 2 换算,保证视觉与源码一致:
 *      rowsHeight  18(px) -> 36(rpx)
 *      titleHeight 18(px) -> 36(rpx)
 *      avatarSize  32(px) -> 64(rpx)(与本库 u-avatar 的 size 默认 64rpx 对齐)
 *    传字符串带单位('40px' / '10vw')时原样透传,传百分比('50%')也原样透传。
 *  B.【新增扩展 prop】bgColor / elColor —— 源码把骨架块配色硬编码在 scss 里
 *    (#f1f2f4 与渐变高亮 #e6e6e6),Lynx 下这两处必须由内联样式下发,
 *    顺手开放为 prop(对齐 uView 1.x skeleton 的 bg-color / el-color 命名)。
 *    默认值即源码硬编码值,不传时表现与源码一致。
 */

/** 头像占位图形状,circle-圆形,square-方形(联合类型就地定义) */
export type SkeletonAvatarShape = 'circle' | 'square'

/**
 * 组件内部使用的默认值集合(与源码 types.ts 顶部的 skeleton 常量对应)。
 * 数值项为 rpx,见文件头「差异 A」。
 */
export const skeletonDefaults = {
  loading: true,
  animate: true,
  rows: 0,
  rowsWidth: '100%',
  /** 源码 18(px) */
  rowsHeight: 36,
  title: true,
  titleWidth: '50%',
  /** 源码 18(px) */
  titleHeight: 36,
  avatar: false,
  /** 源码 32(px) */
  avatarSize: 64,
  avatarShape: 'circle' as SkeletonAvatarShape,
  /** 扩展:源码 scss 里硬编码的骨架块底色 */
  bgColor: '#f1f2f4',
  /** 扩展:源码 scss 渐变里硬编码的高亮色 */
  elColor: '#e6e6e6',
}

/**
 * SkeletonProps 骨架屏 props 类型定义
 * @description 骨架屏用于页面数据加载时的占位
 */
export const SkeletonProps = {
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
  /** 是否展示骨架组件,为 false 时展示默认插槽(子组件)内容 */
  loading: {
    type: Boolean,
    default: skeletonDefaults.loading,
  },
  /** 是否开启动画效果 */
  animate: {
    type: Boolean,
    default: skeletonDefaults.animate,
  },
  /** 段落占位图行数 */
  rows: {
    type: [String, Number],
    default: skeletonDefaults.rows,
  },
  /**
   * 段落占位图的宽度,可为百分比 / 数值(rpx) / 带单位字符串,
   * 也可传数组为每一行单独指定;不传数组时最后一行固定为 70%(与源码一致)
   */
  rowsWidth: {
    type: [String, Number, Array] as PropType<string | number | Array<string | number>>,
    default: skeletonDefaults.rowsWidth,
  },
  /** 段落占位图的高度,可传数组为每一行单独指定;不支持百分比(与源码一致) */
  rowsHeight: {
    type: [String, Number, Array] as PropType<string | number | Array<string | number>>,
    default: skeletonDefaults.rowsHeight,
  },
  /** 是否展示标题占位图 */
  title: {
    type: Boolean,
    default: skeletonDefaults.title,
  },
  /** 段落标题的宽度 */
  titleWidth: {
    type: [String, Number],
    default: skeletonDefaults.titleWidth,
  },
  /** 段落标题的高度 */
  titleHeight: {
    type: [String, Number],
    default: skeletonDefaults.titleHeight,
  },
  /** 是否展示头像占位图 */
  avatar: {
    type: Boolean,
    default: skeletonDefaults.avatar,
  },
  /** 头像占位图大小(宽高相等) */
  avatarSize: {
    type: [String, Number],
    default: skeletonDefaults.avatarSize,
  },
  /** 头像占位图的形状,circle-圆形,square-方形 */
  avatarShape: {
    type: String as PropType<SkeletonAvatarShape>,
    default: skeletonDefaults.avatarShape,
  },
  /**
   * 【Lynx 新增扩展】骨架占位块的底色。
   * 源码把 #f1f2f4 硬编码在 scss 的 @mixin background 中;Lynx 下骨架块配色
   * 需由内联样式下发,顺手开放为 prop,默认值即源码硬编码值
   */
  bgColor: {
    type: String,
    default: skeletonDefaults.bgColor,
  },
  /**
   * 【Lynx 新增扩展】animate 扫光高亮色。
   * 源码渐变为 linear-gradient(90deg, #f1f2f4 25%, #e6e6e6 37%, #f1f2f4 50%),
   * 此处的 elColor 对应其中的 #e6e6e6;animate 为 false 时该 prop 不生效
   */
  elColor: {
    type: String,
    default: skeletonDefaults.elColor,
  },
}

export type SkeletonProps = ExtractPropTypes<typeof SkeletonProps>
