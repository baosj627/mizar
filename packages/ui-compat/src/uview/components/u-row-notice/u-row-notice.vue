<script setup lang="ts">
import { useCompatRpxGeometry } from '../../../use-rpx-geometry.ts'

import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * rowNotice 水平滚动通告栏 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description u-notice-bar 的水平衔接滚动(跑马灯)子组件,一般由 u-notice-bar 分发使用,
 * 也可以单独使用。
 * @tutorial https://uviewpro.cn/zh/components/noticeBar.html
 * @property {Array} list 显示的内容,数组,多条会用"," 连接成一整条滚动
 * @property {String} type 显示的主题,success|error|primary|info|warning|none(默认warning)
 * @property {Boolean} volume-icon 是否显示左侧的音量图标(默认true)
 * @property {Boolean} more-icon 是否显示右侧的右箭头图标(默认false)
 * @property {Boolean} close-icon 是否显示右侧的关闭图标(默认false)
 * @property {Boolean} autoplay 是否自动播放(默认true)
 * @property {String} color 文字颜色,各图标也会使用文字颜色
 * @property {String} bg-color 背景颜色
 * @property {Boolean} show 是否显示(默认true)
 * @property {String|Number} font-size 字体大小,单位rpx(默认26)
 * @property {String|Number} volume-size 音量喇叭的大小,单位rpx(默认34)
 * @property {String|Number} speed 滚动速度,即每秒滚动多少rpx(默认120)
 * @property {String} play-state 播放状态,play-播放,paused-暂停(默认play)
 * @property {String|Number} padding 通知的边距(默认"18rpx 24rpx")
 * @event {Function} click 点击通告文字触发
 * @event {Function} close 点击右侧关闭图标触发
 * @event {Function} getMore 点击右侧向右图标触发
 * @example <URowNotice :list="['温故而知新']" type="warning" />
 *
 * Lynx 适配 / 与源码差异:
 * - 通过 template ref + boundingClientRect 量文本和可视区的真实 px 宽度;
 *   宿主不支持测量时,才按"字符数 × 字号"估算降级;
 * - 轨道放置两份完全相同的公告,按一整份内容的实测 px 宽度做线性位移。
 *   Android 滚动预算生效时以显式双段轨道的原生关键帧暂停/续播，其余宿主保持像素过渡;
 * - 第一份的全部文字与间隔完全离场后,第二份才恰好到达起点。
 *   每轮终点无过渡复位,画面保持连续;
 * - 组件根元素属于父级 CSS 作用域,scoped 类样式对根节点不生效:根节点的
 *   padding / 背景色 / overflow 全部内联进 rootStyle(customStyle 放最后,允许覆盖),
 *   保留 u-notice-bar / u-type-*-light-bg 类名便于父作用域覆盖;
 * - 主题底色源码靠全局类 u-type-{type}-light-bg,这里等价为内联 var(--u-type-{type}-light);
 *   文字颜色源码靠全局类 u-type-{type},这里写在 <text> 的内联样式上
 *   (Lynx 的 <text> 不继承父 view 的 color/font-size);
 * - padding 支持源码的 "18rpx 24rpx" 写法:内联样式不经构建期 rpx 转换,
 *   这里逐段经 $u.addUnit() 转成 vw 再下发(见 normalizePadding);
 * - 源码用 watch(list) 把数组 join 成 showText,这里等价改为 computed;
 * - 源码 initSize() 里"先 paused 再 10ms 后 running"的 APP 端兼容 hack 不再需要,已去除。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from '@mizar/vue'
// #ifdef APP-ANDROID
import { useOptionalPageContext } from '@mizar/vue'
import { useOptionalWorkBudget } from '@mizar/ui/internal/optional-work'
// #endif
import { $u } from '../../runtime'
import { RowNoticeProps } from './types'
import UIcon from '../u-icon/u-icon.vue'

const props = defineProps(RowNoticeProps)

const emit = defineEmits<{
  (e: 'click'): void
  (e: 'close'): void
  (e: 'getMore'): void
}>()

/**
 * 估算可视区(.u-notice-box)宽度,单位 rpx。
 * 750rpx 满屏,减去通告栏左右内边距、左侧喇叭与右侧图标的占位,取一个折中值。
 * Lynx 无布局测量能力,只用于把 speed(rpx/秒)换算成动画时长,不影响布局。
 */
const EST_BOX_WIDTH_RPX = 620
const LOOP_GAP_RPX = 96


const { ordinary, full } = useCompatRpxGeometry()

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

/**
 * 估算一段文本的宽度(单位 rpx)。
 * CJK/全角字符按 1 个字号宽,其余(ASCII 字母数字标点)按 0.55 个字号宽。
 */
function estimateTextWidth(text: string, fontSize: number): number {
  let units = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    units += code > 0x2e80 ? 1 : 0.55
  }
  return units * fontSize
}

/** 多条内容用中文逗号连接成一整条(与源码一致) */
const showText = computed(() => props.list.join('，'))

/**
 * 一份循环片段的宽度。文字较长时等于“文字 + 间隔”,
 * 文字较短时至少等于可视区,避免同屏出现过多重复副本。
 */
const estimatedSegmentWidthPx = computed(() => {
  const fontSize = Number(props.fontSize) > 0 ? Number(props.fontSize) : 26
  const textRpx = estimateTextWidth(showText.value, fontSize) + LOOP_GAP_RPX
  return Math.max(full.value * 750 - (750 - EST_BOX_WIDTH_RPX) * ordinary.value, textRpx * ordinary.value, 1)
})

const measuredTextWidthPx = ref(0)
const measuredBoxWidthPx = ref(0)
const segmentWidthPx = computed(() =>
  Math.ceil(
    Math.max(
      estimatedSegmentWidthPx.value,
      measuredTextWidthPx.value + LOOP_GAP_RPX * ordinary.value,
      measuredBoxWidthPx.value,
      1,
    ),
  ),
)

const segmentStyle = computed(() => ({
  width: `${segmentWidthPx.value}px`,
}))

const boxRef = ref<any>(null)
const textRef = ref<any>(null)
const offsetPx = ref(0)
const transitionDurationMs = ref(0)
let mounted = false
let measureRunId = 0
let calibrated = false
let startTimer: ReturnType<typeof setTimeout> | null = null
let finishTimer: ReturnType<typeof setTimeout> | null = null
let measureTimers: ReturnType<typeof setTimeout>[] = []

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
 * 根节点样式:内边距 / 主题底色 / 溢出隐藏。
 * Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-notice-bar 匹配不到根节点,故必须内联;
 * customStyle 放最后,允许使用方覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'column',
      width: '100%',
      overflow: 'hidden',
      padding: normalizePadding(props.padding),
      backgroundColor: computeBgColor.value,
    },
    props.customStyle,
  ]),
)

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
 * 动画时长:一份循环片段的宽度 / 速度(rpx 每秒)。
 * 轨道总宽是两份片段,动画只移动一份,下一帧回到 0 时视觉内容不变。
 */
const cycleDurationMs = computed(() => {
  const speed = Number(props.speed) > 0 ? Number(props.speed) : 120
  const speedPxPerSecond = Math.max(speed * ordinary.value, 1)
  return Math.max(Math.round((segmentWidthPx.value / speedPxPerSecond) * 1000), 1000)
})

let nativeMarquee = false
const retainedTrack = ref(false)
// #ifdef APP-ANDROID
const decorationBusy = useOptionalWorkBudget()?.decorationBusy
nativeMarquee = !!decorationBusy
const page = nativeMarquee ? useOptionalPageContext() : undefined
const shown = ref(page?.visible !== false && !page?.unloaded)
const offHide = page?.on('hide', () => { shown.value = false })
const offShow = page?.on('show', () => { shown.value = !page.unloaded })
const offUnload = page?.on('unload', () => { shown.value = false; retainedTrack.value = false })
onBeforeUnmount(() => { offHide?.(); offShow?.(); offUnload?.() })
// #endif

const shouldPlay = computed(() =>
  // #ifdef APP-ANDROID
  shown.value &&
  // #endif
  props.show && props.playState === 'play' && props.autoplay && !!showText.value
)
// 保活页面快速折返时只暂停同一条原生轨道。未播放过、换文案或卸载不保留动画。
// #ifdef APP-ANDROID
if (nativeMarquee) watch([shouldPlay, showText, () => props.show], ([playing, text, show], previous) => {
  if (playing) retainedTrack.value = true
  else if (!show || text !== previous?.[1]) retainedTrack.value = false
}, { immediate: true })
// #endif
const canMeasure = computed(() => shouldPlay.value
  // #ifdef APP-ANDROID
  && !decorationBusy?.value
  // #endif
)

/**
 * 滚动内容块的动画样式。
 * 位移距离与轨道宽度使用同一个实测像素值,避免 Native 对百分比
 * transform 的解析只移动了可视宽度,导致公告尚未播完就重开。
 */
const contentStyle = computed(() => {
  const width = `${segmentWidthPx.value * 2}px`
  // #ifdef APP-ANDROID
  // 只切换原生动画播放状态，保留同一轨道与进度，不按 JS 时钟猜位移。
  if (nativeMarquee) return {
    width,
    animationDuration: `${cycleDurationMs.value}ms`,
    animationPlayState: canMeasure.value ? 'running' : 'paused',
  }
  // #endif
  return {
    width,
    transform: `translateX(${offsetPx.value}px)`,
    transition: `transform ${transitionDurationMs.value}ms linear 0ms`,
  }
})

function clearLoopTimers() {
  if (startTimer !== null) {
    clearTimeout(startTimer)
    startTimer = null
  }
  if (finishTimer !== null) {
    clearTimeout(finishTimer)
    finishTimer = null
  }
}

function scheduleStart(delay: number) {
  const timer = setTimeout(() => {
    if (startTimer !== timer) return
    startTimer = null
    startCycle()
  }, delay)
  startTimer = timer
}

function startCycle() {
  if (!mounted || !shouldPlay.value) return
  transitionDurationMs.value = cycleDurationMs.value
  offsetPx.value = -segmentWidthPx.value
  const timer = setTimeout(() => {
    // 快速暂停又恢复后 shouldPlay 已为真，上一轮的迟到回调仍须丢弃。
    if (finishTimer !== timer) return
    finishTimer = null
    if (!mounted || !shouldPlay.value) return
    // 第二份此时与第一份的起点画面完全相同,无过渡复位不会跳帧。
    transitionDurationMs.value = 0
    offsetPx.value = 0
    scheduleStart(34)
  }, cycleDurationMs.value + 18)
  finishTimer = timer
}

function restartLoop() {
  clearLoopTimers()
  transitionDurationMs.value = 0
  offsetPx.value = 0
  if (!mounted || !shouldPlay.value) return
  // 先提交起点,再于下一帧设置终点,确保 Native 生成可插值的过渡。
  scheduleStart(50)
}

function measureWidth(el: any, apply: (width: number) => void, isCurrent: () => boolean) {
  if (!el || typeof el.invoke !== 'function') return
  try {
    const query = el.invoke({
      method: 'boundingClientRect',
      params: {},
      success: (res: any) => {
        if (!isCurrent()) return
        const data = res && res.width === undefined && res.data ? res.data : res
        const width = Number(data?.width)
        if (width > 0) apply(width)
      },
      fail: () => {
        // 宿主不支持查询时,保持字符宽度估算的降级路径。
      },
    })
    if (query && typeof query.exec === 'function') query.exec()
  } catch {
    // 旧宿主不支持布局查询时,保持估算值。
  }
}

function clearMeasurements() {
  measureRunId++
  measureTimers.forEach(timer => clearTimeout(timer))
  measureTimers = []
}

async function measure() {
  const runId = ++measureRunId
  // onMounted runs on BG: a template ref is not evidence that its MT node has
  // been materialized. Vue-Lynx nextTick also waits for the pending ops ack.
  await nextTick()
  if (!mounted || !canMeasure.value || runId !== measureRunId) return
  const box = boxRef.value
  const text = textRef.value
  if (typeof box?.invoke !== 'function' && typeof text?.invoke !== 'function') return
  const isCurrent = () => mounted && canMeasure.value && runId === measureRunId &&
    boxRef.value === box && textRef.value === text
  // 仍保留初次绘制后 80/300ms 的两次校准，尺寸未变时再次曝光不重复查询。
  const attempt = () => {
    if (!isCurrent()) return
    measureWidth(box, width => { measuredBoxWidthPx.value = width }, isCurrent)
    measureWidth(text, width => { measuredTextWidthPx.value = width }, isCurrent)
  }
  attempt()
  measureTimers.push(setTimeout(attempt, 80), setTimeout(() => {
    if (!isCurrent()) return
    attempt()
    calibrated = true
    measureTimers = []
  }, 300))
}

watch(canMeasure, playing => {
  clearMeasurements()
  if (mounted && playing && !calibrated) void measure()
})

watch([ordinary, full, showText, () => props.fontSize, () => props.show], () => {
  clearMeasurements()
  calibrated = false
  measuredBoxWidthPx.value = measuredTextWidthPx.value = 0
  if (mounted && canMeasure.value) void measure()
})

if (!nativeMarquee) watch(
  () => [showText.value, props.speed, shouldPlay.value, segmentWidthPx.value],
  () => restartLoop(),
)

onMounted(() => {
  mounted = true
  if (!nativeMarquee) restartLoop()
  if (canMeasure.value) void measure()
})

onBeforeUnmount(() => {
  mounted = false
  clearLoopTimers()
  clearMeasurements()
})

/** 点击通告栏 */
function onClick() {
  emit('click')
}

/** 点击关闭按钮 */
function onClose() {
  emit('close')
}

/** 点击更多箭头按钮 */
function onGetMore() {
  emit('getMore')
}
</script>

<template>
  <MzCompatView
    v-if="show"
    class="u-notice-bar"
    :class="[type ? `u-type-${type}-light-bg` : '', customClass]"
    :style="rootStyle"
  >
    <MzCompatView class="u-direction-row">
      <MzCompatView class="u-icon-wrap">
        <UIcon
          v-if="volumeIcon"
          custom-class="u-left-icon"
          name="volume-fill"
          :size="volumeSize"
          :color="computeColor"
        />
      </MzCompatView>
      <MzCompatView ref="boxRef" class="u-notice-box">
        <MzCompatView class="u-notice-content" :class="{ 'u-notice-content--marquee': nativeMarquee && retainedTrack }" :style="contentStyle">
          <MzCompatView class="u-notice-segment" :style="segmentStyle">
            <MzCompatText ref="textRef" class="u-notice-text" :style="textStyle" @tap="onClick">{{
              showText
            }}</MzCompatText>
          </MzCompatView>
          <MzCompatView class="u-notice-segment" :style="segmentStyle">
            <MzCompatText class="u-notice-text" :style="textStyle" @tap="onClick">{{ showText }}</MzCompatText>
          </MzCompatView>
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
  </MzCompatView>
</template>

<style scoped>
/* .u-notice-bar / .u-type-*-light-bg 根节点样式写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名,便于使用方在父作用域中覆盖样式。 */

.u-direction-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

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

.u-notice-box {
  flex: 1;
  display: flex;
  flex-direction: row;
  overflow: hidden;
  margin-left: 12rpx;
}

/* 轨道宽度由两个等宽 segment 组成。动画移动一个 segment 后,
   第二份副本的位置与下一轮第一份完全重合,循环边界无跳帧。 */
.u-notice-content {
  display: flex;
  flex-direction: row;
  flex-wrap: nowrap;
  flex-shrink: 0;
}

/* #ifdef APP-ANDROID */
.u-notice-content--marquee {
  animation-name: mz-compat-notice-marquee;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
}

@keyframes mz-compat-notice-marquee {
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
}
/* #endif */

.u-notice-segment {
  display: flex;
  flex-direction: row;
  flex-shrink: 0;
  align-items: center;
}

.u-notice-text {
  flex-shrink: 0;
  white-space: nowrap;
  word-break: keep-all;
}
</style>
