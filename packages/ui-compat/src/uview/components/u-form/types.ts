import type { ComputedRef, ExtractPropTypes, PropType, Ref } from 'vue'
import type { FormRules } from './validator'

/**
 * u-form 表单 Props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/form.html
 * 说明:上游联合类型来自 types/global(InputAlign / FormErrorType / InputLabelPosition /
 * SizeType),lynx-uview 不引入全局类型文件,这里就地定义同名语义的联合类型。
 */

/** label 的位置:left-左侧,top-上方(同上游 InputLabelPosition) */
export type FormLabelPosition = 'left' | 'top'

/** label 的对齐方式(同上游 InputAlign) */
export type FormLabelAlign = 'left' | 'center' | 'right'

/**
 * 错误提示方式(同上游 FormErrorType)
 * - message:错误文案显示在表单域下方(Lynx 已实现)
 * - border-bottom:表单域下划线变红(Lynx 已实现)
 * - border:输入框边框变红(需子级输入组件配合,见 u-form-item 的 provide)
 * - toast:轻提示(lynx-uview 无全局 $u.toast,该方式不生效,见 u-form.vue 说明)
 * - none:不提示
 */
export type FormErrorType = 'message' | 'toast' | 'border' | 'border-bottom' | 'none'

/** 表单内组件的预设尺寸(同上游 SizeType) */
export type FormSizeType = 'default' | 'small' | 'large'

/**
 * u-form 通过 provide 注入给子级 u-form-item 的 key
 * (uview-pro 源码用 useParent/useChildren,Lynx 移植版改用 Vue provide/inject,
 * 与 u-grid 的 U_GRID_KEY 模式一致)
 */
export const U_FORM_KEY = 'u-form'

/** 注册到 u-form 中的表单域实例 */
export interface FormFieldInstance {
  /** 表单域绑定的字段名 */
  prop: string
  /** 校验方法,trigger 为空串表示校验全部规则 */
  validation: (trigger: string, callback?: (message: string) => void) => void
  /** 重置为初始值 */
  resetField: () => void
}

/** validate 回调中的错误项 */
export interface FormErrorItem {
  prop: string
  message: string
}

/** u-form 注入给 u-form-item 的内容 */
export interface FormProvide {
  /** 父表单响应式 props(label 宽度/位置/对齐、borderBottom、errorType、size 等) */
  props: FormPropsType
  /** 父表单的校验规则(setRules 后可变,故为 ref) */
  rules: Ref<FormRules>
  /** 父表单的数据对象 */
  model: ComputedRef<Record<string, any>>
  /** 注册表单域 */
  addField: (field: FormFieldInstance) => void
  /** 注销表单域 */
  removeField: (field: { prop: string }) => void
}

export const FormProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 当前form的需要验证字段的集合 */
  model: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 表单验证规则 */
  rules: { type: Object as PropType<FormRules>, default: () => ({}) },
  /** 有错误时的提示方式,message-提示信息,border-如果input设置了边框,变成呈红色,border-bottom-下边框呈现红色,none-无提示 */
  errorType: { type: Array as PropType<FormErrorType[]>, default: () => ['message', 'toast'] },
  /** 是否显示表单域的下划线边框 */
  borderBottom: { type: Boolean, default: true },
  /** label的位置,left-左边,top-上边 */
  labelPosition: { type: String as PropType<FormLabelPosition>, default: 'left' },
  /** label的宽度,单位rpx */
  labelWidth: { type: [String, Number] as PropType<string | number>, default: 90 },
  /** label字体的对齐方式 */
  labelAlign: { type: String as PropType<FormLabelAlign>, default: 'left' },
  /** label的样式,对象形式 */
  labelStyle: { type: Object as PropType<Record<string, any>>, default: () => ({}) },
  /** 表单内组件的大小,仅支持预设值 default/small/large(默认 default) */
  size: { type: String as PropType<FormSizeType>, default: 'default' },
}

export type FormPropsType = ExtractPropTypes<typeof FormProps>

export type { FormRuleItem, FormRules, FormRuleTrigger, FormRuleType } from './validator'
