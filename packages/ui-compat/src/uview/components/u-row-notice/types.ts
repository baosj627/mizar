import type { ExtractPropTypes, PropType } from 'vue'

/**
 * u-row-notice 水平滚动通告栏 Props 类型定义
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @tutorial https://uviewpro.cn/zh/components/noticeBar.html
 */

/** 主题类型(原 types/global 的 ThemeType,就地定义) */
export type ThemeType = 'primary' | 'success' | 'info' | 'error' | 'warning'

/** 播放状态(原 types/global 的 PlayState,就地定义) */
export type PlayState = 'play' | 'paused'

export const RowNoticeProps = {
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
  /** 是否显示 */
  show: { type: Boolean, default: true },
  /** 字体大小,单位rpx */
  fontSize: { type: [Number, String] as PropType<number | string>, default: 26 },
  /** 音量喇叭的大小 */
  volumeSize: { type: [Number, String] as PropType<number | string>, default: 34 },
  /** 水平滚动时的滚动速度,即每秒滚动多少rpx */
  speed: { type: [Number, String] as PropType<number | string>, default: 120 },
  /** 播放状态,play-播放,paused-暂停 */
  playState: { type: String as PropType<PlayState>, default: 'play' },
  /** 通知的边距 */
  padding: { type: [Number, String] as PropType<number | string>, default: '18rpx 24rpx' },
}

export type RowNoticePropsType = ExtractPropTypes<typeof RowNoticeProps>
