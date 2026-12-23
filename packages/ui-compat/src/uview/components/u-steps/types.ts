import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-steps 步骤条 Props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/steps.html
 */

/** 步骤条模式(原 types/global 的 StepMode,就地定义):dot-圆点,number-数字 */
export type StepMode = 'dot' | 'number'

/** 步骤条排列方向(原 types/global 的 StepDirection,就地定义):row-横向,column-竖向 */
export type StepDirection = 'row' | 'column'

/** 主题类型(原 types/global 的 ThemeType,就地定义) */
export type StepsThemeType = 'primary' | 'success' | 'info' | 'warning' | 'error'

/** list 数据项(原 types/global 的 StepsListItem,就地定义) */
export type StepsListItem = {
  /** 步骤标题 */
  name?: string
  /** 步骤描述 */
  desc?: string
  /** 该步骤完成态的自定义图标 */
  icon?: string
  [key: string]: any
}

/**
 * u-steps 通过 provide 注入给子级 u-step 的 key
 * (uview-pro 源码用 useParent/useChildren,Lynx 移植版改用 Vue provide/inject)
 */
export const U_STEPS_KEY = 'u-steps'

/** u-steps 注入给 u-step 的内容:响应式 props + 子项登记表读写 */
export interface StepsProvide {
  /** 响应式 props(mode/current/direction/activeColor/unActiveColor/icon) */
  props: StepsPropsType
  /** 子组件 setup 阶段登记自身 uid(登记顺序即模板顺序,决定步骤序号) */
  register: (uid: string) => void
  /** 子组件卸载时注销 */
  unregister: (uid: string) => void
  /** 查询某个 uid 的序号,未登记返回 -1(响应式,可被子级 computed 追踪) */
  indexOf: (uid: string) => number
  /** 当前子项总数(响应式,用于判断是否为最后一步、要不要画连接线) */
  count: () => number
}

export const StepsProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 步骤条的类型,dot-圆点,number-数字 */
  mode: { type: String as PropType<StepMode>, default: 'dot' },
  /** 步骤条的数据,不使用默认插槽(即不手写 u-step)时按此数组渲染 */
  list: { type: Array as PropType<StepsListItem[]>, default: () => [] },
  /** 主题类型(源码 0.6.15 模板中未使用该 prop,此处保留 API,见组件头部说明) */
  type: { type: String as PropType<StepsThemeType>, default: 'primary' },
  /** 当前哪一步是激活的,从 0 开始 */
  current: { type: [Number, String] as PropType<number | string>, default: 0 },
  /** 已完成步骤的激活颜色(源码默认 getColor('primary'),此处直接取主题变量) */
  activeColor: { type: String, default: 'var(--u-type-primary)' },
  /** 未激活(未完成步骤)的颜色(源码默认 getColor('info'),此处直接取主题变量) */
  unActiveColor: { type: String, default: 'var(--u-type-info)' },
  /** 完成态的自定义图标,mode=number 时生效 */
  icon: { type: String, default: 'checkmark' },
  /** step 的排列方向,row-横向,column-竖向 */
  direction: { type: String as PropType<StepDirection>, default: 'row' },
}

export type StepsPropsType = ExtractPropTypes<typeof StepsProps>
