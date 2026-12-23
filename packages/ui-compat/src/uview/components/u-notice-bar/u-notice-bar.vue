<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';

/**
 * noticeBar 滚动通知 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 该组件用于滚动通告场景,有多种模式可供选择:
 * mode="horizontal" 且 is-circular 为 true 时走水平衔接滚动(跑马灯,u-row-notice),
 * mode="vertical" 或 mode="horizontal" 且 is-circular 为 false 时走步进滚动(u-column-notice)。
 * @tutorial https://uviewpro.cn/zh/components/noticeBar.html
 * @property {Array} list 滚动内容,数组形式
 * @property {String} type 显示的主题,success|error|primary|info|warning|none(默认warning)
 * @property {Boolean} volume-icon 是否显示小喇叭图标(默认true)
 * @property {String|Number} volume-size 左边喇叭的大小,单位rpx(默认34)
 * @property {Boolean} more-icon 是否显示右边的向右箭头(默认false)
 * @property {Boolean} close-icon 是否显示关闭图标(默认false)
 * @property {Boolean} autoplay 是否自动播放(默认true)
 * @property {String} color 文字颜色
 * @property {String} bg-color 背景颜色
 * @property {String} mode 滚动模式,horizontal|vertical(默认horizontal)
 * @property {Boolean} show 是否显示(默认true)
 * @property {String|Number} font-size 字体大小,单位rpx(默认28)
 * @property {String|Number} duration 滚动周期时长,只对步进模式有效,单位ms(默认2000)
 * @property {String|Number} speed 水平滚动时每秒移动多少rpx,只对水平衔接方式有效(默认120)
 * @property {Boolean} is-circular mode为horizontal时,指明是否水平衔接滚动(默认true)
 * @property {String} play-state 播放状态,play-播放,paused-暂停(默认play)
 * @property {String|Number} border-radius 通知栏圆角,单位rpx(默认0)
 * @property {String|Number} padding 内边距,与普通的内边距css写法一致(默认"18rpx 24rpx")
 * @property {Boolean} no-list-hidden 列表为空时,是否隐藏组件(默认true)
 * @property {Boolean} disable-touch 是否禁止通过手动滑动切换通知,只有步进模式有效(默认true)
 * @event {Function} click 点击通告文字触发,步进模式回调参数为条目下标
 * @event {Function} close 点击右侧关闭图标触发
 * @event {Function} getMore 点击右侧向右图标触发
 * @event {Function} end 列表的消息每次被播放一个周期时触发,只对步进模式有效
 * @example <UNoticeBar :more-icon="true" :list="list" />
 *
 * Lynx 适配 / 与源码差异:
 * - 源码用 <block v-if> 包裹分支,Lynx 无 block 元素,v-if 直接写在子组件上;
 * - 组件根元素属于父级 CSS 作用域,scoped 类样式对根节点不生效:根节点的圆角与
 *   overflow 内联进 rootStyle(customStyle 放最后,允许覆盖),保留 u-notice-bar-wrap 类名;
 * - border-radius 经 $u.addUnit() 转换(源码是 borderRadius + 'rpx' 字符串拼接,
 *   内联样式不经构建期 rpx→vw 转换,直接写 rpx 会被丢弃);
 * - 源码分发时漏传了 autoplay(导致该 prop 实际不生效),此处补上;
 * - 源码给 u-row-notice 传了它并未声明的 mode(只会落到 attrs),此处去掉;
 * - type 的类型放宽为 ThemeType | 'none'(与官方文档的可选值以及两个子组件保持一致,
 *   源码 types.ts 此处只写了 ThemeType);
 * - customStyle / customClass 源码 types.ts 未定义,按库内约定补齐;
 * - 具体的滚动实现差异(无布局测量的跑马灯时长估算、swiper 替代方案等)
 *   见 u-row-notice / u-column-notice 两个子组件的文件头说明。
 */
import { computed } from '@mizar/vue'
import { $u } from '../../runtime'
import { NoticeBarProps } from './types'
import URowNotice from '../u-row-notice/u-row-notice.vue'
import UColumnNotice from '../u-column-notice/u-column-notice.vue'

const props = defineProps(NoticeBarProps)

const emit = defineEmits<{
  (e: 'click', index?: number): void
  (e: 'close'): void
  (e: 'getMore'): void
  (e: 'end'): void
}>()

/**
 * 是否显示组件
 * 如果设置 show 为 false,或者设置了 noListHidden 为 true 且 list 长度又为零的话,隐藏组件
 */
const isShow = computed(() => {
  if (!props.show || (props.noListHidden && props.list.length === 0)) return false
  return true
})

/** 是否为水平衔接滚动(跑马灯)模式 */
const isRowMode = computed(() => props.mode === 'horizontal' && props.isCircular)

/** 是否为步进模式(垂直轮播,或水平但不衔接) */
const isColumnMode = computed(
  () => props.mode === 'vertical' || (props.mode === 'horizontal' && !props.isCircular),
)

/**
 * 根节点样式:圆角 + 溢出隐藏。
 * Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-notice-bar-wrap 匹配不到根节点,故必须内联;
 * customStyle 放最后,允许使用方覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'column',
      width: '100%',
      overflow: 'hidden',
      borderRadius: $u.addUnit(props.borderRadius),
    },
    props.customStyle,
  ]),
)

/** 点击通告栏(水平衔接模式无下标) */
function onClick(index?: number) {
  emit('click', index)
}

/** 点击关闭按钮 */
function onClose() {
  emit('close')
}

/** 点击更多箭头按钮 */
function onGetMore() {
  emit('getMore')
}

/** 滚动一个周期结束,只对步进模式有效 */
function onEnd() {
  emit('end')
}
</script>

<template>
  <MzCompatView v-if="isShow" class="u-notice-bar-wrap" :class="customClass" :style="rootStyle">
    <URowNotice
      v-if="isRowMode"
      :type="type"
      :color="color"
      :bg-color="bgColor"
      :list="list"
      :volume-icon="volumeIcon"
      :more-icon="moreIcon"
      :volume-size="volumeSize"
      :close-icon="closeIcon"
      :font-size="fontSize"
      :speed="speed"
      :autoplay="autoplay"
      :play-state="playState"
      :padding="padding"
      @get-more="onGetMore"
      @close="onClose"
      @click="onClick()"
    />
    <UColumnNotice
      v-if="isColumnMode"
      :type="type"
      :color="color"
      :bg-color="bgColor"
      :list="list"
      :volume-icon="volumeIcon"
      :more-icon="moreIcon"
      :close-icon="closeIcon"
      :mode="mode"
      :volume-size="volumeSize"
      :disable-touch="disableTouch"
      :font-size="fontSize"
      :duration="duration"
      :autoplay="autoplay"
      :play-state="playState"
      :padding="padding"
      @get-more="onGetMore"
      @close="onClose"
      @click="onClick"
      @end="onEnd"
    />
  </MzCompatView>
</template>

<style scoped>
/* .u-notice-bar-wrap 根节点样式(圆角 / overflow)写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名,便于使用方在父作用域中覆盖样式。 */
</style>
