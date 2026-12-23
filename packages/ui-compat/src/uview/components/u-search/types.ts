import type { ExtractPropTypes, PropType } from 'vue'

/** 搜索框形状(就地定义,不依赖全局类型文件) */
export type SearchShape = 'round' | 'square'

/** 输入框内容对齐方式(就地定义,不依赖全局类型文件) */
export type InputAlign = 'left' | 'center' | 'right'

/**
 * u-search 搜索框 Props
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 集成常见搜索框功能,开箱即用
 */
export const SearchProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 搜索框形状,round-圆形,square-方形 */
  shape: { type: String as PropType<SearchShape>, default: 'round' },
  /** 搜索框背景色,默认值var(--u-bg-gray-light) */
  bgColor: { type: String, default: 'var(--u-bg-gray-light)' },
  /** 占位提示文字(置空时回退为「请输入关键字」) */
  placeholder: { type: String, default: '' },
  /** 是否启用清除控件 */
  clearabled: { type: Boolean, default: true },
  /** 是否自动聚焦(Lynx 下透传给原生 input,自动拉起键盘能力取决于基座;同时用于初始化聚焦态) */
  focus: { type: Boolean, default: false },
  /** 是否在搜索框右侧显示取消按钮 */
  showAction: { type: Boolean, default: true },
  /** 右边控件的样式 */
  actionStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 取消按钮文字(置空时回退为「搜索」) */
  actionText: { type: String, default: '' },
  /** 输入框内容对齐方式,可选值为 left|center|right */
  inputAlign: { type: String as PropType<InputAlign>, default: 'left' },
  /** 是否禁用输入框 */
  disabled: { type: Boolean, default: false },
  /** 开启showAction时,是否在input获取焦点时才显示 */
  animation: { type: Boolean, default: false },
  /** 边框颜色,只要配置了颜色,才会有边框 */
  borderColor: { type: String, default: 'none' },
  /** 输入框的初始化内容 */
  modelValue: { type: String, default: '' },
  /** 搜索框高度,单位rpx */
  height: { type: [Number, String] as PropType<number | string>, default: 64 },
  /** input输入框的样式,可以定义文字颜色,大小等,对象形式 */
  inputStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 输入框最大能输入的长度,-1为不限制长度 */
  maxlength: { type: [Number, String] as PropType<number | string>, default: '-1' },
  /** 搜索图标的颜色,默认同输入框字体颜色 */
  searchIconColor: { type: String, default: '' },
  /** 输入框字体颜色 */
  color: { type: String, default: 'var(--u-content-color)' },
  /** placeholder的颜色 */
  placeholderColor: { type: String, default: 'var(--u-tips-color)' },
  /** 组件与其他上下左右元素之间的距离,带单位的字符串形式,如"30rpx"、"30rpx 20rpx"等写法(其中 rpx/纯数值段会自动转 vw) */
  margin: { type: String, default: '0' },
  /** 左边输入框的图标,可以为uView图标名称或图片路径 */
  searchIcon: { type: String, default: 'search' },
  /** 弹出键盘时是否自动调节高度(uni 专属能力,Lynx 下保留 prop 但不生效) */
  adjustPosition: { type: Boolean, default: true },
}

export type SearchPropsType = ExtractPropTypes<typeof SearchProps>
