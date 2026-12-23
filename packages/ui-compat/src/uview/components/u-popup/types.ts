import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-popup 组件 props 类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/popup.html
 * @description 弹出层容器,支持多种弹出方向和自定义内容
 *
 * 与源码 components/u-popup/types.ts 的差异:
 * 1. PopupMode / PopupCloseIconPos 源码取自 ../../types/global,本项目约定"联合类型就地定义",
 *    故在此文件内声明,取值与源码完全一致(含源码新增的 inline 模式)。
 * 2. zIndex 默认值源码取自 libs/config/zIndex.ts 的 popup: 10075,本项目 libs/ 未含 zIndex 配置
 *    (且 libs/ 不归本组件改动),就地写死同一常量 10075。
 * 3. 新增 closeOnBack，物理返回默认关闭，独立于点击遮罩策略。
 *    注:官网文档表把 width / height 标为 String | Number,而源码 types.ts 是 String,此处以源码为准。
 */

/** 弹出方向;inline 为源码 0.6.15 新增的"直接插入页面"模式(不弹出、不带遮罩) */
export type PopupMode = 'left' | 'right' | 'top' | 'bottom' | 'center' | 'inline'

/** 关闭图标的位置 */
export type PopupCloseIconPos = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

/** uview 弹出层默认层级(对应源码 libs/config/zIndex.ts 的 popup: 10075) */
export const Z_INDEX_POPUP = 10075

export const PopupProps = {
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
  /** 显示状态 */
  show: { type: Boolean, default: false },
  /** 弹出方向,left|right|top|bottom|center */
  mode: { type: String as PropType<PopupMode>, default: 'left' },
  /** 是否显示遮罩 */
  mask: { type: Boolean, default: true },
  /** 抽屉的宽度(mode=left|right),或者高度(mode=top|bottom),单位rpx,或者"auto",或者百分比"50%",表示由内容撑开高度或者宽度 */
  length: { type: [Number, String] as PropType<number | string>, default: 'auto' },
  /** 是否开启缩放动画,只在mode=center时有效 */
  zoom: { type: Boolean, default: true },
  /** 是否开启底部安全区适配,开启的话,会在iPhoneX机型底部添加一定的内边距 */
  safeAreaInsetBottom: { type: Boolean, default: false },
  /** 是否可以通过点击遮罩进行关闭 */
  maskCloseAble: { type: Boolean, default: true },
  /** 物理返回默认关闭；false 时仅消费返回，不让底层页面退出。 */
  closeOnBack: { type: Boolean, default: true },
  /** v-model 控制弹窗显示 */
  modelValue: { type: Boolean, default: false },
  /** 内部参数,解决多层调用报错不能修改props值的问题 */
  popup: { type: Boolean, default: true },
  /** 圆角 */
  borderRadius: { type: [Number, String] as PropType<number | string>, default: 0 },
  /** Legacy argument retained for callers; managed root portals use their shared opening order. */
  zIndex: { type: [Number, String] as PropType<number | string>, default: Z_INDEX_POPUP },
  /** 是否显示关闭图标 */
  closeable: { type: Boolean, default: false },
  /** 关闭图标的名称,只能uView的内置图标 */
  closeIcon: { type: String, default: 'close' },
  /** 自定义关闭图标位置,top-left为左上角,top-right为右上角,bottom-left为左下角,bottom-right为右下角 */
  closeIconPos: { type: String as PropType<PopupCloseIconPos>, default: 'top-right' },
  /** 关闭图标的颜色 */
  closeIconColor: { type: String, default: 'var(--u-tips-color)' },
  /** 关闭图标的大小,单位rpx */
  closeIconSize: { type: [String, Number] as PropType<number | string>, default: '30' },
  /** 弹窗宽度 */
  width: { type: String, default: '' },
  /** 弹窗高度 */
  height: { type: String, default: '' },
  /** 负top定位,支持rpx/px/百分比 */
  negativeTop: { type: [String, Number] as PropType<number | string>, default: 0 },
  /** 遮罩自定义样式 */
  maskCustomStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 动画时长,单位ms */
  duration: { type: [String, Number] as PropType<number | string> },
}

/**
 * u-popup 组件 props 类型
 */
export type PopupProps = ExtractPropTypes<typeof PopupProps>
