import type { ExtractPropTypes, PropType } from 'vue'
import type { StepMode, StepsThemeType } from '../u-steps/types'

/**
 * u-step 步骤条子项 Props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/steps.html
 */

/** 完成态默认图标(用于判断"用户是否真的传了 icon",见 u-step.vue 的 resolve) */
export const STEP_DEFAULT_ICON = 'checkmark'

/** 默认激活色(用于判断"用户是否真的传了 active-color") */
export const STEP_DEFAULT_ACTIVE_COLOR = 'var(--u-type-primary)'

/** 默认未激活色(用于判断"用户是否真的传了 un-active-color") */
export const STEP_DEFAULT_UN_ACTIVE_COLOR = 'var(--u-type-info)'

export const StepProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 步骤条的类型,dot-圆点,number-数字(源码模板中被父级同名值覆盖,见组件头部说明) */
  mode: { type: String as PropType<StepMode>, default: 'dot' },
  /** 主题类型(源码 0.6.15 模板中未使用该 prop,此处保留 API) */
  type: { type: String as PropType<StepsThemeType>, default: 'primary' },
  /** 已完成步骤的激活颜色,设置后覆盖父级 u-steps 的 activeColor */
  activeColor: { type: String, default: STEP_DEFAULT_ACTIVE_COLOR },
  /** 未激活(未完成步骤)的颜色,设置后覆盖父级 u-steps 的 unActiveColor */
  unActiveColor: { type: String, default: STEP_DEFAULT_UN_ACTIVE_COLOR },
  /** 完成态的自定义图标,mode=number 时生效,设置后覆盖父级 u-steps 的 icon */
  icon: { type: String, default: STEP_DEFAULT_ICON },
  /** 步骤标题 */
  name: { type: String, default: '' },
  /** 步骤描述 */
  desc: { type: String, default: '' },
  /**
   * 【Lynx 新增】手动指定该步骤的序号(从 0 开始)。
   * 默认序号由父级 u-steps 按子组件 setup 登记顺序自动推导,通常无需设置;
   * 只有当 u-step 之间存在 v-if 切换、动态插入/换位导致登记顺序与视觉顺序
   * 不一致时,才需要显式传入本 prop 兜底。源码 0.6.15 无此 prop。
   */
  index: { type: [Number, String] as PropType<number | string>, default: '' },
}

export type StepPropsType = ExtractPropTypes<typeof StepProps>
