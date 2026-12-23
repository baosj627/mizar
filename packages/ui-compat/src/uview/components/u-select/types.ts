import type { ExtractPropTypes, PropType } from 'vue'
import { Z_INDEX_POPUP } from '../u-popup/types'

/**
 * u-select 组件 props 类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/select.html
 * @description 列选择器,用于单列(single-column)、多列(mutil-column)、多列联动(mutil-column-auto)的选择场景
 *
 * 与源码 components/u-select/types.ts 的差异:
 * 1. SelectMode / SelectListItem 源码取自 ../../types/global,本项目约定"联合类型就地定义",
 *    故在此文件内声明。SelectListItem 的 label / value 源码声明为必填,此处改为可选 ——
 *    因为 value-name / label-name / child-name 允许把字段名改成 id / name / sub 等,
 *    强制必填会让自定义字段名的数据无法通过类型检查(运行时行为完全一致)。
 * 2. cancelColor / confirmColor 默认值源码是 getColor('contentColor') / getColor('primary'),
 *    本项目约定直接写主题 CSS 变量(与 getColor 的返回值等价)。
 * 3. zIndex 源码默认 0,再由 .vue 里 `props.zIndex ? props.zIndex : $u.zIndex.popup` 兜到 10075;
 *    本项目 $u 无 zIndex 配置(libs/ 不归本组件改动),常量在 u-popup/types.ts(Z_INDEX_POPUP = 10075),
 *    此处直接以它为默认值,数值与源码及官方文档一致,组件内仍保留同样的兜底判断。
 * 4. 【Lynx 新增】itemHeight / visibleItemCount / scrollSnapDelay 三个 prop:
 *    源码用 uni 的 <picker-view>(平台原生滚动吸附控件,行高与可见行数由平台决定),
 *    Lynx 没有该组件,本移植版用「每列一个 <scroll-view>」自行实现滚动选择,
 *    行高与可见行数必须由 JS 参与换算(scrollTop → 选中下标),故提升为 prop。
 *    默认 100rpx × 5 行 = 500rpx,与源码 .u-select__body 的 height: 500rpx 完全一致。
 * 5. 【Lynx 新增】borderRadius:源码 u-select 无此 prop(弹层直角),本移植版透传给 u-popup,
 *    可给底部弹层的上方两角加圆角;默认 0,不传时与源码外观一致。
 * 6. border 这个 prop 源码里只在被整段注释掉的"选择框"模板中使用,实际不产生任何效果;
 *    此处保留同名 prop 以对齐 API,同样不参与逻辑(见 .vue 文件头差异说明)。
 * 7. 其余 prop 名 / 类型 / 默认值 1:1 照抄源码,未作增删。
 */

/** select 模式:single-column-单列,mutil-column-多列,mutil-column-auto-多列联动 */
export type SelectMode = 'single-column' | 'mutil-column' | 'mutil-column-auto'

/**
 * select 的一条数据。
 * label / value / children 三个字段名可分别被 label-name / value-name / child-name 改写,
 * 故此处都是可选的,额外字段由索引签名兜住;extra 会被原样带进 confirm / cancel 的回调结果。
 */
export interface SelectListItem {
  /** 显示文案(字段名可由 label-name 改写) */
  label?: string
  /** 选项值(字段名可由 value-name 改写) */
  value?: string | number
  /** 子级数据,只对 mutil-column-auto 有效(字段名可由 child-name 改写) */
  children?: SelectListItem[]
  /** 需要额外携带回调的任意数据 */
  extra?: any
  [key: string]: any
}

/** confirm / cancel 回调里每一列的结果 */
export interface SelectResultItem {
  /** 该列选中项的 value(取自 value-name 指定的字段) */
  value: any
  /** 该列选中项的 label(取自 label-name 指定的字段) */
  label: any
  /** 该列选中项的 extra 字段,原数据没有 extra 时不出现 */
  extra?: any
}

export const SelectProps = {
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
  /** 列数据:单列/多列联动传一维数组,多列传二维数组 */
  list: {
    type: Array as PropType<SelectListItem[] | SelectListItem[][]>,
    default: () => [],
  },
  /** 是否显示边框(源码中该 prop 只作用于已被注释掉的选择框,实际不生效,保留以对齐 API) */
  border: {
    type: Boolean,
    default: true,
  },
  /** 通过双向绑定控制组件的弹出与收起 */
  modelValue: {
    type: Boolean,
    default: false,
  },
  /** "取消"按钮的颜色(源码默认 getColor('contentColor')) */
  cancelColor: {
    type: String,
    default: 'var(--u-content-color)',
  },
  /** "确定"按钮的颜色(源码默认 getColor('primary')) */
  confirmColor: {
    type: String,
    default: 'var(--u-type-primary)',
  },
  /** 弹出的 z-index 值 */
  zIndex: {
    type: [String, Number] as PropType<string | number>,
    default: Z_INDEX_POPUP,
  },
  /** 是否开启底部安全区适配(Lynx 无安全区 API,透传给 u-popup 后不产生实际内边距) */
  safeAreaInsetBottom: {
    type: Boolean,
    default: false,
  },
  /** 是否允许通过点击遮罩关闭 */
  maskCloseAble: {
    type: Boolean,
    default: true,
  },
  /** 提供的默认选中的下标(数组长度需与列数一致,否则各列取 0) */
  defaultValue: {
    type: Array as PropType<number[]>,
    default: () => [0],
  },
  /** 是否保留用户上次确认的选择(true:优先使用已保存的选择;false:优先使用外部传入的 defaultValue) */
  preserveSelection: {
    type: Boolean,
    default: true,
  },
  /** 模式选择,single-column-单列,mutil-column-多列,mutil-column-auto-多列联动 */
  mode: {
    type: String as PropType<SelectMode>,
    default: 'single-column',
  },
  /** 自定义 list 数据的 value 属性名 */
  valueName: {
    type: String,
    default: 'value',
  },
  /** 自定义 list 数据的 label 属性名 */
  labelName: {
    type: String,
    default: 'label',
  },
  /** 自定义 list 数据的 children 属性名,只对多列联动模式有效 */
  childName: {
    type: String,
    default: 'children',
  },
  /** 顶部标题 */
  title: {
    type: String,
    default: '',
  },
  /** 取消按钮的文字(为空时回退中文「取消」) */
  cancelText: {
    type: String,
    default: '',
  },
  /** 确认按钮的文字(为空时回退中文「确认」) */
  confirmText: {
    type: String,
    default: '',
  },

  /* ============ 以下为 Lynx 移植新增(源码无,原因见文件头差异说明 4 / 5) ============ */

  /**
   * 【Lynx 新增】每一行的高度,单位 rpx。
   * 源码用 uni 原生 <picker-view> 的滚动吸附,行高由平台决定;Lynx 无该组件,
   * 本移植版用 <scroll-view> 自行实现,必须知道行高才能把 scrollTop 换算成选中下标。
   */
  itemHeight: {
    type: [String, Number] as PropType<number | string>,
    default: 100,
  },
  /**
   * 【Lynx 新增】可见的行数,必须为奇数(选中行居中);传偶数时组件会自动进位成奇数。
   * 选择区高度 = itemHeight × visibleItemCount,默认 100 × 5 = 500rpx,
   * 与源码 .u-select__body 的 height: 500rpx 一致。
   */
  visibleItemCount: {
    type: [String, Number] as PropType<number | string>,
    default: 5,
  },
  /**
   * 【Lynx 新增】滚动停止判定的延时,单位 ms。
   * Lynx 的 <scroll-view> 没有 uni picker-view 的 pickstart / pickend,
   * 组件用「最后一次 scroll 事件后 N 毫秒无新事件」来判定滑动结束并吸附到整行。
   */
  scrollSnapDelay: {
    type: [String, Number] as PropType<number | string>,
    default: 160,
  },
  /**
   * 【Lynx 新增】弹层圆角值,单位 rpx,透传给 u-popup(只作用于底部弹层的上方两角)。
   * 源码 u-select 无此 prop(弹层为直角),默认 0 时与源码外观一致。
   */
  borderRadius: {
    type: [String, Number] as PropType<number | string>,
    default: 0,
  },
}

/**
 * u-select 组件 props 类型
 */
export type SelectProps = ExtractPropTypes<typeof SelectProps>
