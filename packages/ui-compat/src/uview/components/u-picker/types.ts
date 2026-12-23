import type { ExtractPropTypes, PropType } from 'vue'
import { Z_INDEX_POPUP } from '../u-popup/types'

/**
 * u-picker 组件 props 类型定义 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/picker.html
 * @description 弹出选择器,支持时间(time)、地区(region)、单列(selector)、多列(multiSelector)四种模式
 *
 * 与源码 components/u-picker/types.ts 的差异:
 * 1. PickerMode / PickerParams 源码取自 ../../types/global,本项目约定"联合类型就地定义",
 *    故在此文件内声明,字段与取值和源码完全一致。
 * 2. cancelColor / confirmColor 默认值源码是 getColor('contentColor') / getColor('primary'),
 *    本项目约定直接写主题 CSS 变量(与 getColor 返回值等价)。
 * 3. zIndex 默认值源码取自 libs/config/zIndex.ts 的 popup: 10075,本项目该常量定义在
 *    u-popup/types.ts(Z_INDEX_POPUP),此处直接复用,数值一致。
 * 4. 【Lynx 新增】itemHeight / visibleItemCount / scrollSnapDelay 三个 prop:
 *    源码用 uni 的 <picker-view>(原生滚动吸附控件,行高与可见行数由平台决定),
 *    Lynx 没有该组件,本移植版用「每列一个 <scroll-view>」自行实现滚动选择,
 *    行高与可见行数必须由 JS 参与换算(滚动距离 → 选中下标),故提升为 prop。
 *    默认 100rpx × 5 行 = 500rpx,与源码 .u-picker-body 的 height: 500rpx 完全一致。
 * 5. 其余 prop 名 / 类型 / 默认值 1:1 照抄源码,未作增删。
 */

/** 选择器模式:region-地区,time-时间,selector-单列,multiSelector-多列 */
export type PickerMode = 'time' | 'region' | 'selector' | 'multiSelector'

/** picker 需要显示的参数(time 模式用年月日时分秒 + timestamp,region 模式用省市区) */
export interface PickerParams {
  /** 是否显示年份列(time) */
  year?: boolean
  /** 是否显示月份列(time) */
  month?: boolean
  /** 是否显示日期列(time) */
  day?: boolean
  /** 是否显示小时列(time) */
  hour?: boolean
  /** 是否显示分钟列(time) */
  minute?: boolean
  /** 是否显示秒钟列(time) */
  second?: boolean
  /** 是否显示省份列(region) */
  province?: boolean
  /** 是否显示城市列(region) */
  city?: boolean
  /** 是否显示区县列(region) */
  area?: boolean
  /** confirm 结果里是否带上时间戳(time) */
  timestamp?: boolean
}

/** 源码 defaultParams,作为 params 的默认值 */
const defaultParams: PickerParams = {
  year: true,
  month: true,
  day: true,
  hour: false,
  minute: false,
  second: false,
  province: true,
  city: true,
  area: true,
  timestamp: true,
}

export const PickerProps = {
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
  /** picker中需要显示的参数 */
  params: {
    type: Object as PropType<PickerParams>,
    default: () => defaultParams,
  },
  /** 当mode=selector或者mode=multiSelector时,提供的数组 */
  range: {
    type: Array as PropType<any[]>,
    default: () => [],
  },
  /** 当mode=selector或者mode=multiSelector时,提供的默认选中的下标 */
  defaultSelector: {
    type: Array as PropType<any[]>,
    default: () => [0],
  },
  /** 是否保留用户上次确认的选择(true:优先使用已保存选择;false:优先使用外部传入的 defaultSelector/defaultTime/defaultRegion) */
  preserveSelection: {
    type: Boolean,
    default: true,
  },
  /** 当 range 是一个 Array<Object> 时,通过 range-key 来指定 Object 中 key 的值作为选择器显示内容 */
  rangeKey: {
    type: String,
    default: '',
  },
  /** 模式选择,region-地区类型,time-时间类型,selector-单列模式,multiSelector-多列模式 */
  mode: {
    type: String as PropType<PickerMode>,
    default: 'time',
  },
  /** 年份开始时间 */
  startYear: {
    type: [String, Number] as PropType<number | string>,
    default: 1950,
  },
  /** 年份结束时间 */
  endYear: {
    type: [String, Number] as PropType<number | string>,
    default: 2050,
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
  /** 默认显示的时间,2025-07-02 || 2025-07-02 13:01:00 || 2025/07/02 */
  defaultTime: {
    type: String,
    default: '',
  },
  /** 默认显示的地区,可传类似["河北省", "秦皇岛市", "北戴河区"] */
  defaultRegion: {
    type: Array as PropType<any[]>,
    default: () => [],
  },
  /** 时间模式时,是否显示后面的年月日中文提示 */
  showTimeTag: {
    type: Boolean,
    default: true,
  },
  /** 默认显示地区的编码,defaultRegion和areaCode同时存在,areaCode优先,可传类似["13", "1303", "130304"] */
  areaCode: {
    type: Array as PropType<any[]>,
    default: () => [],
  },
  /** 是否开启底部安全区适配(Lynx 无安全区 API,该 prop 透传给 u-popup 后不产生实际内边距) */
  safeAreaInsetBottom: {
    type: Boolean,
    default: false,
  },
  /** 是否允许通过点击遮罩关闭Picker */
  maskCloseAble: {
    type: Boolean,
    default: true,
  },
  /** 通过双向绑定控制组件的弹出与收起 */
  modelValue: {
    type: [Boolean, String, Number, Array, Object] as PropType<any>,
    default: false,
  },
  /** 弹出的z-index值 */
  zIndex: {
    type: [String, Number] as PropType<number | string>,
    default: Z_INDEX_POPUP,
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

  /* ============ 以下为 Lynx 移植新增(源码无,原因见文件头差异说明 4) ============ */

  /**
   * 【Lynx 新增】每一行的高度,单位rpx。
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
   * 与源码 .u-picker-body 的 height: 500rpx 一致。
   */
  visibleItemCount: {
    type: [String, Number] as PropType<number | string>,
    default: 5,
  },
  /**
   * 【Lynx 新增】滚动停止判定的延时,单位ms。
   * Lynx 的 <scroll-view> 没有 uni picker-view 的 pickstart / pickend,
   * 组件用「最后一次 scroll 事件后 N 毫秒无新事件」来判定滑动结束并吸附到整行。
   */
  scrollSnapDelay: {
    type: [String, Number] as PropType<number | string>,
    default: 160,
  },
}

/**
 * u-picker 组件 props 类型
 */
export type PickerProps = ExtractPropTypes<typeof PickerProps>
