import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-column-notice 步进式通告栏 Props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/noticeBar.html
 */

/** 主题类型(原 types/global 的 ThemeType,就地定义) */
export type ThemeType = 'primary' | 'success' | 'info' | 'error' | 'warning'

/** 播放状态(原 types/global 的 PlayState,就地定义) */
export type PlayState = 'play' | 'paused'

/** 滚动方向,row-水平滚动,column-垂直滚动(原 types/global 的 ScrollDirection,就地定义) */
export type ScrollDirection = 'row' | 'column'

/** 通告栏滚动模式(原 types/global 的 Direction,就地定义) */
export type Direction = 'horizontal' | 'vertical'

export const ColumnNoticeProps = {
  /** 自定义根节点样式 */
  customStyle: {
    type: [String, Object] as PropType<string | Record<string, any>>,
    default: () => ({}),
  },
  /** 自定义根节点样式类 */
  customClass: { type: String, default: '' },
  /** 显示的内容,数组 */
  list: { type: Array as PropType<string[]>, default: () => [] },
  /** 显示的主题,success|error|primary|info|warning|none */
  type: { type: String as PropType<ThemeType | 'none'>, default: 'warning' },
  /** 是否显示左侧的音量图标 */
  volumeIcon: { type: Boolean, default: true },
  /** 是否显示右侧的右箭头图标 */
  moreIcon: { type: Boolean, default: false },
  /** 是否显示右侧的关闭图标 */
  closeIcon: { type: Boolean, default: false },
  /** 是否自动播放 */
  autoplay: { type: Boolean, default: true },
  /** 文字颜色,各图标也会使用文字颜色 */
  color: { type: String, default: '' },
  /** 背景颜色 */
  bgColor: { type: String, default: '' },
  /** 滚动方向,row-水平滚动,column-垂直滚动(源码未消费此 prop,保留以保持 API 一致) */
  direction: { type: String as PropType<ScrollDirection>, default: 'row' },
  /** 是否显示 */
  show: { type: Boolean, default: true },
  /** 字体大小,单位rpx */
  fontSize: { type: [Number, String] as PropType<number | string>, default: 26 },
  /** 滚动一个周期的时间长,单位ms */
  duration: { type: [Number, String] as PropType<number | string>, default: 2000 },
  /** 音量喇叭的大小 */
  volumeSize: { type: [Number, String] as PropType<number | string>, default: 34 },
  /** 水平滚动时的滚动速度,即每秒滚动多少rpx(步进模式不消费,保留以保持 API 一致) */
  speed: { type: Number, default: 160 },
  /** 水平滚动时,是否采用衔接形式滚动(步进模式不消费,保留以保持 API 一致) */
  isCircular: { type: Boolean, default: true },
  /** 滚动方向,horizontal-水平滚动,vertical-垂直滚动 */
  mode: { type: String as PropType<Direction>, default: 'horizontal' },
  /** 播放状态,play-播放,paused-暂停 */
  playState: { type: String as PropType<PlayState>, default: 'play' },
  /** 是否禁止用手滑动切换 */
  disableTouch: { type: Boolean, default: true },
  /** 通知的边距 */
  padding: { type: [Number, String] as PropType<number | string>, default: '18rpx 24rpx' },
}

export type ColumnNoticePropsType = ExtractPropTypes<typeof ColumnNoticeProps>
