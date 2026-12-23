<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * columnNotice 步进式通告栏 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description u-notice-bar 的步进滚动子组件:mode="vertical" 时垂直轮播,
 * mode="horizontal" 且 is-circular 为 false 时水平步进,一般由 u-notice-bar 分发使用,
 * 也可以单独使用。
 * @tutorial https://uviewpro.cn/zh/components/noticeBar.html
 * @property {Array} list 显示的内容,数组,每一项为一条通知
 * @property {String} type 显示的主题,success|error|primary|info|warning|none(默认warning)
 * @property {Boolean} volume-icon 是否显示左侧的音量图标(默认true)
 * @property {Boolean} more-icon 是否显示右侧的右箭头图标(默认false)
 * @property {Boolean} close-icon 是否显示右侧的关闭图标(默认false)
 * @property {Boolean} autoplay 是否自动播放(默认true)
 * @property {String} color 文字颜色,各图标也会使用文字颜色
 * @property {String} bg-color 背景颜色
 * @property {Boolean} show 是否显示(默认true)
 * @property {String|Number} font-size 字体大小,单位rpx(默认26)
 * @property {String|Number} duration 滚动一个周期的时间长,单位ms(默认2000)
 * @property {String|Number} volume-size 音量喇叭的大小,单位rpx(默认34)
 * @property {String} mode 滚动方向,horizontal-水平步进,vertical-垂直轮播(默认horizontal)
 * @property {String} play-state 播放状态,play-播放,paused-暂停(默认play)
 * @property {Boolean} disable-touch 是否禁止用手滑动切换(默认true)
 * @property {String|Number} padding 通知的边距(默认"18rpx 24rpx")
 * @event {Function} click 点击通告文字触发,回调参数为当前条目下标
 * @event {Function} close 点击右侧关闭图标触发
 * @event {Function} getMore 点击右侧向右图标触发
 * @event {Function} end 播放到列表最后一条时触发
 * @example <UColumnNotice mode="vertical" :list="['温故而知新','学而时习之']" />
 *
 * Lynx 适配 / 与源码差异:
 * - 【无 swiper】源码用 <swiper circular> + <swiper-item> 做轮播,Lynx 没有该组件:
 *   这里改为 setInterval 切换下标 + CSS transform 过渡。所有条目绝对定位在
 *   可视区内(宽高各 100%),第 i 条的位移为 (i - current) × 100%
 *   (百分比相对自身尺寸,即一个可视区的宽/高),垂直模式走 translateY,水平步进走 translateX;
 * - 【衔接循环】为了从最后一条能顺滑回到第一条,列表末尾追加一份首条的副本:
 *   走到副本后等过渡结束,关掉过渡瞬时归位到 0,再恢复过渡(与 swiper circular 观感一致);
 * - 单条切换的过渡时长固定 300ms(TRANSITION_MS),源码由 swiper 内部决定;
 *   duration 仍为两次切换之间的停留间隔,与源码语义一致;
 * - 【disable-touch】源码交给 swiper 的 disable-touch,这里用 touchstart/touchend
 *   的位移方向做简化判断(超过 20px 即切换上一条/下一条),没有跟手拖拽的实时位移;
 * - 可视区高度源码写死 32rpx,这里按 max(32, 字号 × 1.4) 计算,避免大字号被裁切
 *   (Lynx 的 <text> 禁用 line-height:1,会竖切中文字形);
 * - 单行截断源码用全局类 u-line-1(-webkit-line-clamp),Lynx 不支持,
 *   改为 white-space:nowrap + overflow:hidden + text-overflow:ellipsis;
 * - 组件根元素属于父级 CSS 作用域,scoped 类样式对根节点不生效:根节点的 flex 行排、
 *   内边距、主题底色全部内联进 rootStyle(customStyle 放最后,允许覆盖),
 *   保留 u-notice-bar / u-type-*-light-bg 类名便于父作用域覆盖;
 * - 主题底色源码靠全局类 u-type-{type}-light-bg,这里等价为内联 var(--u-type-{type}-light);
 *   文字颜色写在 <text> 上(Lynx 的 <text> 不继承父 view 的 color/font-size);
 * - padding 支持源码的 "18rpx 24rpx" 写法,逐段经 $u.addUnit() 转成 vw 再内联下发;
 * - 源码模板未消费 show prop(只有 u-row-notice 有 v-if),这里补上 v-if="show" 保持一致;
 * - direction / speed / isCircular 三个 prop 源码同样未消费,保留以保持 API 1:1。
 */
import { ref, computed, watch, onMounted, onUnmounted, useOptionalPageContext } from '@mizar/vue'
import { $u } from '../../runtime'
import { ColumnNoticeProps } from './types'
import UIcon from '../u-icon/u-icon.vue'

const props = defineProps(ColumnNoticeProps)

const emit = defineEmits<{
  (e: 'click', index: number): void
  (e: 'close'): void
  (e: 'getMore'): void
  (e: 'end'): void
}>()

/** 单条切换的过渡时长(ms),源码由 swiper 内部决定,这里固定 */
const TRANSITION_MS = 300

/** 手动滑动切换的位移阈值(px) */
const SWIPE_THRESHOLD = 20

/** 当前显示的条目下标(可能等于 list.length,即末尾追加的首条副本) */
const current = ref(0)

/** 是否启用位移过渡(从副本瞬时归位到 0 时需要临时关掉) */
const transitionOn = ref(true)

/** 自动轮播定时器 */
let playTimer: ReturnType<typeof setInterval> | null = null
/** 归位定时器(走到副本后等过渡结束) */
let resetTimer: ReturnType<typeof setTimeout> | null = null
/** 恢复过渡的定时器 */
let restoreTimer: ReturnType<typeof setTimeout> | null = null

/** 手指按下时的坐标 */
let touchStartX = 0
let touchStartY = 0

/**
 * padding 归一化:源码默认值是 "18rpx 24rpx" 这类字符串,
 * 而内联样式不经构建期 rpx→vw 转换,故逐段经 $u.addUnit() 处理;
 * 非纯数值(如 10px / 5% / 0)原样保留。
 */
function normalizePadding(padding: string | number): string {
  if (padding === '' || padding === null || padding === undefined) return ''
  const tokens = String(padding).trim().split(/\s+/)
  return tokens
    .map(token => {
      const matched = /^(-?\d+(?:\.\d+)?)(rpx)?$/.exec(token)
      return matched ? $u.addUnit(matched[1]) : token
    })
    .join(' ')
}

/** 垂直还是水平步进(与源码 vertical 计算一致) */
const vertical = computed(() => props.mode !== 'horizontal')

/** 可视区高度(rpx):字号越大越高,至少 32rpx(源码写死 32rpx) */
const itemHeightRpx = computed(() => {
  const fontSize = Number(props.fontSize) > 0 ? Number(props.fontSize) : 26
  return Math.max(32, Math.round(fontSize * 1.4))
})

/**
 * 实际渲染的条目:列表末尾追加一份首条副本,用于最后一条到第一条的衔接;
 * 只有一条(或空)时不需要副本。
 */
const displayList = computed(() =>
  props.list.length > 1 ? props.list.concat([props.list[0]]) : props.list,
)

/** 计算字体颜色,如果没有自定义的,就用 uview 主题颜色 */
const computeColor = computed(() => {
  if (props.color) return props.color
  // 如果是无主题,就默认使用 content-color
  else if (props.type === 'none') return 'var(--u-content-color)'
  else return props.type
})

/** 计算背景颜色(源码靠全局类 u-type-{type}-light-bg,这里内联等价实现) */
const computeBgColor = computed(() => {
  if (props.bgColor) return props.bgColor
  else if (props.type === 'none') return 'transparent'
  else return `var(--u-type-${props.type}-light)`
})

/**
 * 根节点样式:flex 行排 / 内边距 / 主题底色 / 溢出隐藏。
 * Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-notice-bar 匹配不到根节点,故必须内联;
 * customStyle 放最后,允许使用方覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      flexWrap: 'nowrap',
      width: '100%',
      overflow: 'hidden',
      padding: normalizePadding(props.padding),
      backgroundColor: computeBgColor.value,
    },
    props.customStyle,
  ]),
)

/** 可视区样式:高度取决于字号,条目在其中绝对定位 */
const boxStyle = computed(() => ({
  height: $u.addUnit(itemHeightRpx.value),
}))

/** 文字内容的样式(Lynx 的 text 不继承父 view 的 color/font-size,必须显式下发) */
const textStyle = computed(() => {
  const style: Record<string, any> = {
    fontSize: $u.addUnit(props.fontSize),
  }
  if (props.color) style.color = props.color
  else if (props.type === 'none') style.color = 'var(--u-content-color)'
  else style.color = `var(--u-type-${props.type})`
  return style
})

/**
 * 第 index 条的位移样式:(index - current) × 100%,
 * 百分比相对条目自身尺寸(= 一个可视区的宽/高)。
 */
function itemStyle(index: number): Record<string, any> {
  const offset = (index - current.value) * 100
  return {
    transform: vertical.value ? `translateY(${offset}%)` : `translateX(${offset}%)`,
    transition: `transform ${transitionOn.value ? TRANSITION_MS : 0}ms linear`,
  }
}

/** 副本条目对应的真实下标 */
function realIndex(index: number): number {
  return props.list.length ? index % props.list.length : index
}

/** 清除归位相关的定时器 */
function clearResetTimers() {
  if (resetTimer) {
    clearTimeout(resetTimer)
    resetTimer = null
  }
  if (restoreTimer) {
    clearTimeout(restoreTimer)
    restoreTimer = null
  }
}

/** 停止自动轮播 */
function stopTimer() {
  if (playTimer) {
    clearInterval(playTimer)
    playTimer = null
  }
}

/** 按当前 props 启动自动轮播(不满足条件时只停不启) */
function startTimer() {
  stopTimer()
  if (!mounted || page?.visible === false) return
  if (!props.autoplay || props.playState !== 'play') return
  if (props.list.length < 2) return
  const duration = Number(props.duration) > 0 ? Number(props.duration) : 2000
  playTimer = setInterval(next, duration)
}

/**
 * 是否正在做"副本 → 首条"的瞬时归位:
 * 归位期间(duration 比过渡时长还短时可能撞上)不接受新的切换,等归位完成再走。
 */
function isResetting(): boolean {
  return resetTimer !== null || current.value >= props.list.length
}

/** 下一条 */
function next() {
  const total = props.list.length
  if (total < 2 || isResetting()) return
  current.value += 1
  // 播放到列表最后一条真实数据(与源码 swiper change 到 list.length - 1 时一致)
  if (current.value === total - 1) emit('end')
  // 停在末尾的首条副本上,等过渡结束后关掉过渡瞬时归位
  if (current.value === total) {
    resetTimer = setTimeout(() => {
      resetTimer = null
      transitionOn.value = false
      current.value = 0
      restoreTimer = setTimeout(() => {
        restoreTimer = null
        transitionOn.value = true
      }, 50)
    }, TRANSITION_MS)
  }
}

/** 上一条(仅手动滑动时用到) */
function prev() {
  const total = props.list.length
  if (total < 2 || isResetting()) return
  if (current.value <= 0) {
    // 先瞬时跳到末尾的首条副本(视觉上与第 0 条相同),再带过渡退到最后一条
    if (restoreTimer) {
      clearTimeout(restoreTimer)
      restoreTimer = null
    }
    transitionOn.value = false
    current.value = total
    restoreTimer = setTimeout(() => {
      restoreTimer = null
      transitionOn.value = true
      current.value = total - 1
    }, 50)
  } else {
    current.value -= 1
  }
}

/** 从触摸事件中取出坐标(兼容 touches / changedTouches / detail 几种形态) */
function touchPoint(event: any): { x: number; y: number } {
  const touch =
    (event && event.touches && event.touches[0]) ||
    (event && event.changedTouches && event.changedTouches[0]) ||
    (event && event.detail) ||
    {}
  const x = touch.pageX !== undefined ? touch.pageX : touch.clientX !== undefined ? touch.clientX : touch.x
  const y = touch.pageY !== undefined ? touch.pageY : touch.clientY !== undefined ? touch.clientY : touch.y
  return { x: Number(x) || 0, y: Number(y) || 0 }
}

/** 手指按下:记录起点 */
function onTouchStart(event: any) {
  if (props.disableTouch) return
  const point = touchPoint(event)
  touchStartX = point.x
  touchStartY = point.y
  // 手动操作期间先暂停自动轮播
  stopTimer()
}

/** 手指抬起:按位移方向切换上一条/下一条 */
function onTouchEnd(event: any) {
  if (props.disableTouch) return
  const point = touchPoint(event)
  const delta = vertical.value ? point.y - touchStartY : point.x - touchStartX
  if (delta <= -SWIPE_THRESHOLD) next()
  else if (delta >= SWIPE_THRESHOLD) prev()
  startTimer()
}

/** 点击通告栏 */
function onClick(index: number) {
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

// 播放状态 / 自动播放 / 周期变化时重置定时器
watch(
  () => [props.autoplay, props.playState, props.duration],
  () => {
    startTimer()
  },
)

// 列表变化时回到第一条并重启轮播
watch(
  () => props.list,
  () => {
    clearResetTimers()
    transitionOn.value = true
    current.value = 0
    startTimer()
  },
)

let mounted = false
const page = useOptionalPageContext()
function suspend() {
  stopTimer()
  clearResetTimers()
  if (current.value >= props.list.length) current.value = 0
  transitionOn.value = true
}
const offShow = page?.on('show', startTimer)
const offHide = page?.on('hide', suspend)
const offUnload = page?.on('unload', suspend)
onMounted(() => {
  mounted = true
  startTimer()
})

onUnmounted(() => {
  mounted = false
  offShow?.()
  offHide?.()
  offUnload?.()
  stopTimer()
  clearResetTimers()
})
</script>

<template>
  <MzCompatView
    v-if="show"
    class="u-notice-bar"
    :class="[type ? `u-type-${type}-light-bg` : '', customClass]"
    :style="rootStyle"
  >
    <MzCompatView class="u-icon-wrap">
      <UIcon
        v-if="volumeIcon"
        custom-class="u-left-icon"
        name="volume-fill"
        :size="volumeSize"
        :color="computeColor"
      />
    </MzCompatView>
    <MzCompatView
      class="u-notice-box"
      :style="boxStyle"
      @touchstart="onTouchStart"
      @touchend="onTouchEnd"
    >
      <MzCompatView
        v-for="(item, index) in displayList"
        :key="index"
        class="u-notice-item"
        :style="itemStyle(index)"
      >
        <MzCompatText class="u-news-item" :style="textStyle" @tap="onClick(realIndex(index))">{{ item }}</MzCompatText>
      </MzCompatView>
    </MzCompatView>
    <MzCompatView class="u-icon-wrap">
      <UIcon
        v-if="moreIcon"
        custom-class="u-right-icon"
        name="arrow-right"
        :size="26"
        :color="computeColor"
        @click="onGetMore"
      />
      <UIcon
        v-if="closeIcon"
        custom-class="u-right-icon"
        name="close"
        :size="24"
        :color="computeColor"
        @click="onClose"
      />
    </MzCompatView>
  </MzCompatView>
</template>

<style scoped>
/* .u-notice-bar / .u-type-*-light-bg 根节点样式写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名,便于使用方在父作用域中覆盖样式。 */

.u-icon-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
}

/* .u-left-icon / .u-right-icon 经 UIcon 的 custom-class 施加在其根节点上:
   Lynx 下子组件根节点挂的是父作用域的 css-id,父级 scoped 类正好能命中它 */
.u-left-icon {
  display: flex;
  flex-direction: row;
  align-items: center;
}

.u-right-icon {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-left: 12rpx;
}

/* 可视区:高度由 boxStyle 下发,条目在其中绝对定位并整体位移 */
.u-notice-box {
  flex: 1;
  display: flex;
  flex-direction: row;
  position: relative;
  overflow: hidden;
  margin-left: 12rpx;
}

.u-notice-item {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: row;
  align-items: center;
  overflow: hidden;
}

/* 源码为全局类 u-line-1(-webkit-line-clamp),Lynx 不支持,改为 nowrap + 省略号 */
.u-news-item {
  width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
