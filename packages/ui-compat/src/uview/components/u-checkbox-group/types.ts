import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-checkbox-group 复选框组 Props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/checkbox.html
 */

/** 复选框形状(原 types/global 的 Shape,就地定义):square-方形,circle-圆形 */
export type CheckboxShape = 'square' | 'circle'

/**
 * u-checkbox-group 通过 provide 注入给子级 u-checkbox 的 key
 * (uview-pro 源码用 useParent/useChildren,Lynx 移植版改用 Vue provide/inject)
 */
export const U_CHECKBOX_GROUP_KEY = 'u-checkbox-group'

/** 子级 u-checkbox 注册到父级 group 的句柄(替代源码 children.getExposed() 访问) */
export interface CheckboxChildHandle {
  /** checkbox 的标识值(value 优先,否则取 name),对应源码 exposed.value */
  getValue: () => string | number
  /** checkbox 的 name(getSelectedValues 用,对应源码 exposed.name) */
  getName: () => string | number
  /** 当前是否选中(读取内部响应式 ref,可被父级 computed 追踪) */
  isChecked: () => boolean
  /**
   * 设置选中状态,对应源码 broadcast('setChecked')
   * @param checked 是否选中
   * @param force true 表示来自 v-model 同步,禁用项也跟随;
   *              false/省略 表示来自全选广播,禁用项忽略(与源码一致)
   */
  setChecked: (checked: boolean, force?: boolean) => void
}

/** u-checkbox-group 注入给 u-checkbox 的内容 */
export interface CheckboxGroupProvide {
  /** 响应式 props(shape/activeColor/size/disabled/labelDisabled/iconSize/width/wrap/max) */
  props: CheckboxGroupPropsType
  /** 子组件挂载时注册自身句柄 */
  register: (child: CheckboxChildHandle) => void
  /** 子组件卸载时注销 */
  unregister: (child: CheckboxChildHandle) => void
  /** 任一子项状态变化后通知父级派发 change/update:modelValue(内部去抖) */
  emitEvent: () => void
  /** 选中前校验是否超过 max 数量 */
  validateSelection: () => boolean
}

export const CheckboxGroupProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 绑定值,选中的复选框 value(未传 value 时为 name)组成的数组 */
  modelValue: { type: Array as PropType<(string | number)[]>, default: undefined },
  /** 最多能选中多少个checkbox */
  max: { type: Number, default: 999 },
  /** 是否禁用所有复选框 */
  disabled: { type: Boolean, default: false },
  /** 在表单内提交时的标识符 */
  name: { type: [Boolean, String], default: '' },
  /** 是否禁止点击提示语选中复选框 */
  labelDisabled: { type: Boolean, default: false },
  /** 形状,square为方形,circle为圆形 */
  shape: { type: String as PropType<CheckboxShape>, default: 'square' },
  /** 选中状态下的颜色(源码默认 getColor('primary'),此处直接取主题变量) */
  activeColor: { type: String, default: 'var(--u-type-primary)' },
  /** 组件的整体大小,可选 small/default/large(源码 0.6.15 中数值不再直接生效,见组件头注释) */
  size: { type: [String, Number], default: '' },
  /** 每个checkbox占u-checkbox-group的宽度,需带单位,如 50% */
  width: { type: String, default: 'auto' },
  /** 是否每个checkbox都换行 */
  wrap: { type: Boolean, default: false },
  /** 图标的大小,单位rpx,默认20rpx */
  iconSize: { type: [String, Number], default: '' },
}

export type CheckboxGroupPropsType = ExtractPropTypes<typeof CheckboxGroupProps>
