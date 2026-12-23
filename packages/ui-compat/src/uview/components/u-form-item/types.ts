import type { ComputedRef, ExtractPropTypes, PropType, Ref } from 'vue'
import type { FormLabelAlign, FormLabelPosition, FormSizeType } from '../u-form/types'

/**
 * u-form-item 表单项 Props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/form.html
 * 说明:label 相关的联合类型复用 u-form/types.ts 中就地定义的类型;
 * 本组件的 labelPosition/labelAlign/labelWidth/borderBottom/size 默认值均为空,
 * 表示"未设置,继承父级 u-form 的同名配置",故类型上带 '' 分支(与上游一致)。
 */

/**
 * u-form-item 通过 provide 注入给子级输入组件的 key。
 * 上游 u-input 通过事件总线向 u-form-item 派发 onFormBlur/onFormChange,
 * 并接收 onFormItemError 来把边框变红;Lynx 移植版没有事件总线,
 * 改为由 u-form-item 注入以下能力,输入组件可按需 inject 使用(可选,不注入也能工作)。
 */
export const U_FORM_ITEM_KEY = 'u-form-item'

/** u-form-item 注入给子级输入组件的内容 */
export interface FormItemProvide {
  /** 表单项响应式 props */
  props: FormItemPropsType
  /** 校验状态:''/validating/success/error */
  validateState: Ref<string>
  /** 是否需要把输入框边框标红(errorType 含 border 且当前校验不通过) */
  borderError: ComputedRef<boolean>
  /** 输入组件失焦时调用,按 blur 规则校验 */
  onFormBlur: () => void
  /** 输入组件值变化时调用,按 change 规则校验 */
  onFormChange: () => void
}

export const FormItemProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** input的label提示语 */
  label: { type: String, default: '' },
  /** 绑定的值(表单域 model 对象的属性名,使用 validate/resetFields 时必填) */
  prop: { type: String, default: '' },
  /** 是否显示表单域的下划线边框(空串表示继承 u-form) */
  borderBottom: { type: [String, Boolean] as PropType<string | boolean>, default: '' },
  /** label的位置,left-左边,top-上边(空串表示继承 u-form) */
  labelPosition: { type: String as PropType<FormLabelPosition | ''>, default: '' },
  /** label的宽度,单位rpx(空串表示继承 u-form) */
  labelWidth: { type: [String, Number] as PropType<string | number>, default: '' },
  /** label的样式,对象形式(空对象表示继承 u-form) */
  labelStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** label字体的对齐方式(空串表示继承 u-form) */
  labelAlign: { type: String as PropType<FormLabelAlign | ''>, default: '' },
  /** 右侧图标 */
  rightIcon: { type: String, default: '' },
  /** 左侧图标 */
  leftIcon: { type: String, default: '' },
  /** 左侧图标的自定义前缀(Lynx 下仅内置 uicon 字体可用,保留仅为 API 对齐) */
  leftIconPrefix: { type: String, default: 'uicon' },
  /** 右侧图标的自定义前缀(Lynx 下仅内置 uicon 字体可用,保留仅为 API 对齐) */
  rightIconPrefix: { type: String, default: 'uicon' },
  /** 左侧图标的样式 */
  leftIconStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 右侧图标的样式 */
  rightIconStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 是否显示左边的必填星号,只作显示用,具体校验必填的逻辑请在 rules 中配置 */
  required: { type: Boolean, default: false },
  /** 表单内组件的大小,仅支持预设值 default/small/large(空串表示继承 u-form) */
  size: { type: String as PropType<FormSizeType | string>, default: '' },
}

export type FormItemPropsType = ExtractPropTypes<typeof FormItemProps>
