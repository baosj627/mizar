import type { ExtractPropTypes, PropType } from 'vue'

/**
 * button 按钮类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/button.html
 * @description 供 u-button 组件 props 使用;联合类型就地定义(不依赖 ../../types/global)
 */

/** 按钮的预置样式类型 */
export type ButtonType = 'default' | 'primary' | 'success' | 'info' | 'warning' | 'error'

/** 按钮尺寸 */
export type ButtonSize = 'default' | 'large' | 'medium' | 'small' | 'mini'

/** 按钮形状,circle(两边为半圆),square(带圆角) */
export type Shape = 'square' | 'circle'

/** 内容布局:text 保留单行文本插槽,column 允许多个独立文本行 */
export type ButtonContentLayout = 'text' | 'column'

/** 用于 <form> 组件的按钮类型(uni 能力,Lynx 下不生效) */
export type ButtonFormType = '' | 'submit' | 'reset'

/** 开放能力(uni/小程序能力,Lynx 下不生效,保留类型兼容) */
export type ButtonOpenType = string

/** 支付宝小程序授权 scope(Lynx 下不生效) */
export type ButtonScope = '' | 'phoneNumber' | 'userInfo'

export const ButtonProps = {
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
  /** 按钮文本(默认插槽的兜底内容) */
  text: { type: String, default: '' },
  /** 默认保持单行文本包装;column 使用普通纵向 view 承载插槽 */
  contentLayout: { type: String as PropType<ButtonContentLayout>, default: 'text' },
  /** 是否细边框 */
  hairLine: { type: Boolean, default: true },
  /** 按钮的预置样式,default,primary,error,warning,success */
  type: { type: String as PropType<ButtonType>, default: 'default' },
  /** 按钮尺寸,default,large,medium,mini */
  size: { type: String as PropType<ButtonSize>, default: 'default' },
  /** 按钮形状,circle(两边为半圆),square(带圆角) */
  shape: { type: String as PropType<Shape>, default: 'square' },
  /** 按钮是否镂空 */
  plain: { type: Boolean, default: false },
  /** 是否禁止状态 */
  disabled: { type: Boolean, default: false },
  /** 是否加载中 */
  loading: { type: Boolean, default: false },
  /** 支付宝小程序,当 open-type 为 getAuthorize 时有效(Lynx 下不生效) */
  scope: { type: String as PropType<ButtonScope>, default: '' },
  /** 开放能力(uni 能力,Lynx 下不生效) */
  openType: { type: String as PropType<ButtonOpenType>, default: '' },
  /** 用于 <form> 组件,点击分别会触发 <form> 组件的 submit/reset 事件(uni 能力,Lynx 下不生效) */
  formType: { type: String as PropType<ButtonFormType>, default: '' },
  /** 打开 APP 时,向 APP 传递的参数,open-type=launchApp 时有效(Lynx 下不生效) */
  appParameter: { type: String, default: '' },
  /** 指定是否阻止本节点的祖先节点出现点击态,微信小程序有效(Lynx 下不生效) */
  hoverStopPropagation: { type: Boolean, default: false },
  /** 指定返回用户信息的语言。只微信小程序有效(Lynx 下不生效) */
  lang: { type: String, default: 'en' },
  /** 会话来源,open-type="contact" 时有效。只微信小程序有效(Lynx 下不生效) */
  sessionFrom: { type: String, default: '' },
  /** 会话内消息卡片标题,open-type="contact" 时有效(Lynx 下不生效) */
  sendMessageTitle: { type: String, default: '' },
  /** 会话内消息卡片点击跳转小程序路径,open-type="contact" 时有效(Lynx 下不生效) */
  sendMessagePath: { type: String, default: '' },
  /** 会话内消息卡片图片,open-type="contact" 时有效(Lynx 下不生效) */
  sendMessageImg: { type: String, default: '' },
  /** 是否显示会话内消息卡片,open-type="contact" 时有效(Lynx 下不生效) */
  showMessageCard: { type: Boolean, default: false },
  /** 手指按(触摸)按钮时按钮时的背景颜色(Lynx 无按压态,暂不生效) */
  hoverBgColor: { type: String, default: '' },
  /** 水波纹的背景颜色(Lynx 下水波纹暂不生效) */
  rippleBgColor: { type: String, default: '' },
  /** 是否开启水波纹效果(Lynx 下暂不生效,保留 API) */
  ripple: { type: Boolean, default: false },
  /** 按下的类名(Lynx 无 hover-class,暂不生效,保留 API) */
  hoverClass: { type: String, default: '' },
  /** 额外传参参数,用于小程序的 data-xxx 属性(Lynx 下不生效) */
  dataName: { type: String, default: '' },
  /** 节流,一定时间内只能触发一次,单位毫秒 */
  throttleTime: { type: [String, Number], default: 0 },
  /** 按住后多久出现点击态,单位毫秒(Lynx 无按压态,暂不生效) */
  hoverStartTime: { type: [String, Number], default: 20 },
  /** 手指松开后点击态保留时间,单位毫秒(Lynx 无按压态,暂不生效) */
  hoverStayTime: { type: [String, Number], default: 150 },
}

export type ButtonPropsType = ExtractPropTypes<typeof ButtonProps>
