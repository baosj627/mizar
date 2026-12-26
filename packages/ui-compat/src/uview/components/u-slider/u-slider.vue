<script setup lang="ts">
import { useCompatRpxGeometry } from '../../../use-rpx-geometry.ts'
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * slider 滑动选择器 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 该组件一般用于表单中数值的选择,支持拖动、点击轨道选值。
 * @tutorial https://uviewpro.cn/zh/components/slider.html
 * @property {Number | String} v-model 滑块当前值,位于[start, end]范围内(默认0)
 * @property {Number | String} start 整体范围起点值(默认0)
 * @property {Number | String} end 整体范围终点值(默认100)
 * @property {Number | String} min 有效拖动最小值,需在[start, end]中(默认0)
 * @property {Number | String} max 有效拖动最大值,需在[start, end]中(默认100)
 * @property {Number | String} step 步长(默认1)
 * @property {Number | String} block-width 滑块宽度,高等于宽,单位rpx(默认30)
 * @property {Number | String} height 滑块条高度,单位rpx(默认6)
 * @property {String} inactive-color 底部条背景颜色(默认var(--u-light-color))
 * @property {String} active-color 底部选择部分的背景颜色(默认var(--u-type-primary))
 * @property {String} block-color 滑块颜色(默认var(--u-bg-white))
 * @property {Object} block-style 给滑块自定义样式,对象形式
 * @property {Boolean} disabled 是否禁用滑块(默认false)
 * @property {Boolean} show-value 是否在滑块上方/下方显示当前数值气泡(默认false)
 * @property {String} value-position 当前数值显示位置,top-上方,bottom-下方(默认top)
 * @property {Boolean} show-edge-value 是否在起始和结束位置显示数值(默认false)
 * @property {String} edge-value-position 起始和结束数值显示位置,top-上方,bottom-下方(默认top)
 * @property {Number | String} track-width 【Lynx 新增】轨道宽度兜底值,单位rpx(默认0,见 types.ts)
 * @event {Function} start 开始滑动时触发(无参数,与源码一致)
 * @event {Function} moving 正在滑动中触发(无参数,与源码一致)
 * @event {Function} end 滑动结束时触发(无参数,与源码一致)
 * @example <USlider v-model="value" />
 *
 * Lynx 适配(与 uview-pro 0.6.15 源码的差异清单):
 * 1. 根节点样式全部内联进 rootStyle,避免依赖组件根节点的 CSS 作用域。
 *    其中 overflow:'visible' 是必须的——Lynx 中 overflow 默认为 hidden,
 *    否则滑块圆点与数值气泡会被轨道裁掉。
 * 2. 源码用 $u.getRect('.u-slider') 拿轨道尺寸;Lynx 无 uni 的 createSelectorQuery,
 *    此处改为根节点 template ref 的 invoke({ method: 'boundingClientRect' }).exec()
 *    (vue-lynx 的 ShadowElement 会走 lynx.createSelectorQuery,原生端与 Web 预览端都支持),
 *    onMounted / 每次 touchstart 各刷新一次。查询失败或返回 0 时降级为
 *    track-width(rpx)×(屏宽/750)推算,再不行按 375px 屏宽兜底——即本组件
 *    不强依赖布局查询也能拖动。
 * 3. 拖动换算方式改为「相对位移」:以 touchstart 的触点 x 与当时的值为基准,
 *    newValue = startValue + Δx / 轨道宽 × (end-start)。源码是绝对定位换算
 *    (需要轨道 left),测得 rect 时二者等价,测不到 rect 时相对位移仍然可用。
 *    源码里定义了 startValue 却没用上,这里让它真正生效。
 * 4. 触点 x 兼容取值:e.touches[0].clientX → pageX → x → e.detail.x。
 *    Web 预览端由 @lynx-js/web-core 的 createCrossThreadEvent 转发,
 *    touches 是 DOM Touch 的可克隆拷贝(含 clientX/pageX),touch 事件的
 *    detail 也被填成 {x: clientX, y: clientY};原生端 Touch 同时具备这几个字段。
 *    全部取不到时自动退化为「点击轨道设值」(@tap 的 e.detail.x)。
 * 5. 点击轨道设值需要轨道 left,只有量到 rect 时才生效(量不到则忽略点击,仅能拖动);
 *    另外拖动松手后部分宿主会补发一个 tap,组件用 movedInGesture 标记屏蔽,避免值弹回。
 * 6. 伪元素被禁用:源码用 :before 扩大点击热区、用 ::after 画气泡小三角,
 *    前者去掉(触摸事件改绑在整条轨道上,热区已足够),后者改为一个旋转 45° 的方块 view。
 * 7. 进度条过渡:源码靠删除 inline transition 让 CSS 类里的 transition 生效,
 *    此处始终显式下发 'none' / 'width 0.2s',避免依赖 inline style 的删除语义。
 * 8. 文字(边界值、气泡数值)一律包在 <text> 内,颜色/字号写在 text 自身类上
 *    (Lynx 的 text 不继承父 view 的 color/font-size)。
 * 9. 官方文档里的 use-slot prop 在 0.6.15 的 types.ts 中已不存在,
 *    源码改用 slots.default 判断,此处照抄源码;文档的 change 事件同样不存在,
 *    0.6.15 只有 start / moving / end 三个事件。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, useSlots, watch } from '@mizar/vue'
import { $u } from '../../runtime'
import { SliderProps } from './types'

const props = defineProps(SliderProps)

const emit = defineEmits(['update:modelValue', 'start', 'moving', 'end'])

const slots = useSlots()
const web = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web'

/** 根节点(轨道)的 template ref,用于 boundingClientRect 量尺寸 */
const trackRef = ref<any>(null)

/** 量到的轨道尺寸(px,与触点 clientX 同一坐标系);width>0 表示有效 */
const rect = ref<{ left: number; width: number }>({ left: 0, width: 0 })

/** 当前滑动状态(与源码一致:start 触摸开始 / moving 拖动中 / end 结束) */
const status = ref<'start' | 'moving' | 'end'>('end')
/** 组件内部持有的当前值(已按 step 与 min/max 规整) */
const innerValue = ref(0)
/** 拖动期间的临时值 */
const newValue = ref(0)
/** touchstart 时的触点 x(px) */
const startX = ref<number | null>(null)
/** touchstart 时的值,作为相对位移的基准 */
const startValue = ref(0)
/** 拖动中:进度条不要过渡动画 */
const dragging = ref(false)
/** 本次手势是否真的拖动过(用于屏蔽拖动松手后宿主补发的 tap) */
const movedInGesture = ref(false)

const rangeStart = computed(() => Number(props.start))
const rangeEnd = computed(() => Number(props.end))
/** 整体范围跨度,为 0 时兜底为 1,避免除零 */
const rangeTotal = computed(() => {
  const total = rangeEnd.value - rangeStart.value
  return total === 0 ? 1 : total
})

/** 限制 min 在 [start, end] 范围内 */
const effectiveMin = computed(() => {
  const min = Number(props.min)
  return Math.max(rangeStart.value, Math.min(min, rangeEnd.value))
})

/** 限制 max 在 [start, end] 范围内 */
const effectiveMax = computed(() => {
  const max = Number(props.max)
  return Math.min(rangeEnd.value, Math.max(max, rangeStart.value))
})

const startLabel = computed(() => props.start)
const endLabel = computed(() => props.end)
const displayValue = computed(() => innerValue.value)

/** 进度条百分比宽度(0-100) */
const percent = computed(() => {
  const ratio = (innerValue.value - rangeStart.value) / rangeTotal.value
  return Math.min(100, Math.max(0, ratio * 100))
})


/** 兜底轨道宽度(px):track-width(rpx) 未传时按整屏 750rpx 估算 */
const { toPx, ordinary, full } = useCompatRpxGeometry()
const fallbackTrackPx = computed(() => {
  const rpx = Number(props.trackWidth) > 0 ? Number(props.trackWidth) : 750
  return toPx(rpx)
})

/** 实际参与换算的轨道宽度(px):优先用量到的真实宽度 */
const trackPx = computed(() => (rect.value.width > 0 ? rect.value.width : fallbackTrackPx.value))

/** 是否量到了真实 rect(点击轨道设值依赖它) */
const rectReady = computed(() => rect.value.width > 0)

/**
 * 轨道的布局/配色/圆角/禁用态全部内联;customStyle 放最后,允许使用方覆盖。
 */
const rootStyle = computed(() => {
  const base: Record<string, any> = {
    position: 'relative',
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    // Lynx 的 overflow 默认是 hidden,不显式放开会裁掉滑块圆点与数值气泡
    overflow: 'visible',
    width: '100%',
    // 触摸区域至少容纳整个圆点，轨道粗细不参与命中测试。
    height: $u.addUnit(props.blockWidth),
    minHeight: $u.addUnit(props.height),
  }
  // 气泡/边界值显示在上方或下方时,给根节点留出空间(与源码一致的 80rpx)
  if (
    (props.showValue && props.valuePosition === 'top') ||
    (props.showEdgeValue && props.edgeValuePosition === 'top')
  ) {
    base.marginTop = $u.addUnit(80)
  }
  if (
    (props.showValue && props.valuePosition === 'bottom') ||
    (props.showEdgeValue && props.edgeValuePosition === 'bottom')
  ) {
    base.marginBottom = $u.addUnit(80)
  }
  return $u.toStyle([base, props.customStyle])
})

// 禁用态分别淡化轨道和圆点，避免原生端对整个手势层做透明合成时裁掉两端。
const trackStyle = computed(() => ({
  height: $u.addUnit(props.height),
  backgroundColor: props.inactiveColor,
  opacity: props.disabled ? 0.5 : 1,
}))

/** 进度条(已选中部分)样式 */
const gapStyle = computed(() => ({
  width: percent.value + '%',
  height: $u.addUnit(props.height),
  opacity: props.disabled ? 0.5 : 1,
  backgroundColor: props.activeColor,
  borderRadius: '999px',
  // 拖动期间去掉过渡,松手/外部赋值时才做宽度动画
  transition: dragging.value ? 'none' : 'width 0.2s',
}))

/** 默认滑块圆点样式(blockStyle 放最后,允许使用方覆盖) */
const blockStyle = computed(() =>
  $u.toStyle([
    {
      width: $u.addUnit(props.blockWidth),
      height: $u.addUnit(props.blockWidth),
      backgroundColor: props.blockColor,
    },
    props.blockStyle,
  ]),
)

// 圆点相对整条轨道定位，0% 时也不依赖宽度为零的进度节点。
const buttonWrapStyle = computed(() => ({
  left: percent.value + '%',
  transition: dragging.value ? 'none' : 'left 0.2s',
  opacity: props.disabled ? 0.5 : 1,
  ...(slots.default ? {} : { width: $u.addUnit(props.blockWidth), height: $u.addUnit(props.blockWidth) }),
}))

/** 量轨道尺寸的定时器(布局稳定后再量一次) */
let measureTimers: ReturnType<typeof setTimeout>[] = []

/**
 * 量取轨道的真实像素尺寸。
 * vue-lynx 的元素实例提供 invoke(),内部走 lynx.createSelectorQuery();
 * 运行时不支持时静默降级到 fallbackTrackPx。
 */
let geometryVersion = 0
function measure() {
  const expected = geometryVersion
  const el = trackRef.value
  if (!el || typeof el.invoke !== 'function') return
  try {
    const query = el.invoke({
      method: 'boundingClientRect',
      params: {},
      success: (res: any) => {
        if (expected !== geometryVersion) return
        const data = res && res.width === undefined && res.data ? res.data : res
        const w = Number(data?.width)
        const l = Number(data?.left)
        if (w > 0) rect.value = { left: Number.isFinite(l) ? l : 0, width: w }
      },
      fail: () => {
        // 查询失败:保持 rect 为 0,换算走 fallbackTrackPx
      },
    })
    if (query && typeof query.exec === 'function') query.exec()
  } catch {
    // 运行时不支持 UI 方法调用时忽略,拖动仍可按 track-width 兜底工作
  }
}

/**
 * 从触摸事件里取触点的 x 坐标(px)。
 * 字段优先级:touches[0].clientX → pageX → x → 事件 detail.x;都没有时返回 null。
 */
function getTouchX(event: any): number | null {
  if (!event) return null
  const list = [event.touches, event.changedTouches, event.targetTouches]
  for (const touches of list) {
    const touch = touches && touches.length ? touches[0] : null
    if (!touch) continue
    const candidates = [touch.clientX, touch.pageX, touch.x]
    for (const v of candidates) {
      const n = Number(v)
      if (Number.isFinite(n)) return n
    }
  }
  const dx = Number(event.detail?.x)
  return Number.isFinite(dx) ? dx : null
}

/**
 * 格式化滑块值:按 step 取整并裁剪到 [effectiveMin, effectiveMax](支持负数)
 * 与源码 format 一致
 */
function format(value: number | string): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return effectiveMin.value
  const step = Number(props.step) || 1
  const clipped = Math.max(effectiveMin.value, Math.min(numeric, effectiveMax.value))
  return Math.round(clipped / step) * step
}

/**
 * 更新滑块值
 * @param value 新值
 * @param drag 是否处于拖动中(拖动中进度条不做过渡动画)
 */
function updateValue(value: number | string, drag: boolean) {
  const formatted = format(value)
  innerValue.value = formatted
  dragging.value = drag
  emit('update:modelValue', formatted)
}

// H5 由透明的原生 range 接管手势；不让浏览器补发的 tap 再把拖动终点改成按下位置。
function webRangeEvent(event: { detail?: { value?: number } }, finish: boolean) {
  const value = event.detail?.value
  if (props.disabled || typeof value !== 'number' || !Number.isFinite(value)) return
  if (status.value !== 'moving') { status.value = 'moving'; emit('start') }
  if (!finish) emit('moving')
  if (!finish || innerValue.value !== format(value)) updateValue(value, !finish)
  if (finish) { dragging.value = false; status.value = 'end'; emit('end') }
}

/** 触摸开始:记录基准触点与基准值 */
function onTouchStart(event: any) {
  if (props.disabled) return
  startX.value = getTouchX(event)
  startValue.value = format(props.modelValue)
  status.value = 'start'
  movedInGesture.value = false
  // 布局可能变化(如页面滚动/容器宽度变化),每次按下都重新量一次
  measure()
}

/** 触摸移动:换算新值并发出 start / moving 事件 */
function onTouchMove(event: any) {
  if (props.disabled) return
  const x = getTouchX(event)
  if (x === null) return
  // 第一次移动才认为真正开始拖动,与源码一致
  if (status.value === 'start') emit('start')
  status.value = 'moving'
  movedInGesture.value = true
  const width = trackPx.value
  if (!(width > 0)) return
  let raw: number
  if (rectReady.value) {
    // 量到了轨道位置:与源码一致,按触点的绝对位置换算
    raw = rangeStart.value + ((x - rect.value.left) / width) * rangeTotal.value
  } else {
    // 兜底:按相对位移换算,不依赖轨道左边界
    const base = startX.value === null ? x : startX.value
    raw = startValue.value + ((x - base) / width) * rangeTotal.value
  }
  newValue.value = raw
  emit('moving')
  updateValue(raw, true)
}

/** 触摸结束:发出 end 事件 */
function onTouchEnd() {
  if (props.disabled) return
  if (status.value === 'moving') {
    updateValue(newValue.value, false)
    emit('end')
  }
  dragging.value = false
  status.value = 'end'
  startX.value = null
}

/** 点击轨道直接设值(需要量到轨道 left,量不到时忽略) */
function onClick(event: any) {
  if (props.disabled) return
  // 拖动松手后部分宿主会补发一个 tap(其坐标可能停留在按下位置),会把值弹回去,这里屏蔽掉
  if (movedInGesture.value) {
    movedInGesture.value = false
    return
  }
  // 点击换算需要轨道左边界,只有量到 rect 时才可信;量不到则只支持拖动
  if (!rectReady.value) return
  const x = getTouchX(event)
  if (x === null) return
  const ratio = (x - rect.value.left) / rect.value.width
  updateValue(rangeStart.value + ratio * rangeTotal.value, false)
}

// 非滑动状态下,才允许外部通过 v-model 反向更新滑块值(与源码一致)
watch(
  () => props.modelValue,
  (n) => {
    if (status.value === 'end') updateValue(n, false)
  },
)

// 范围/步长变化时重新规整当前值
watch(
  () => [props.start, props.end, props.min, props.max, props.step],
  () => {
    updateValue(innerValue.value, false)
  },
)

watch([ordinary, full], () => {
  geometryVersion++
  rect.value = { left: 0, width: 0 }
  nextTick(measure)
}, { flush: 'sync' })

onMounted(() => {
  updateValue(props.modelValue, false)
  measure()
  // 首帧布局未必完成,稍后再量两次
  measureTimers.push(setTimeout(measure, 50))
  measureTimers.push(setTimeout(measure, 300))
})

onUnmounted(() => {
  geometryVersion++
  measureTimers.forEach((t) => clearTimeout(t))
  measureTimers = []
})
</script>

<template>
  <MzCompatView
    ref="trackRef"
    class="u-slider"
    :class="[disabled ? 'u-slider--disabled' : '', customClass]"
    :style="rootStyle"
    @tap="!web && onClick($event)"
    @touchstart="!web && onTouchStart($event)"
    @touchmove="!web && onTouchMove($event)"
    @touchend="!web && onTouchEnd()"
    @touchcancel="!web && onTouchEnd()"
  >
    <!-- #ifdef H5 -->
    <component :is="'mizar-range-input'" :min="rangeStart" :max="rangeEnd" :step="step" :value="innerValue"
      :disabled="disabled ? 'true' : undefined" :aria-label="accessibilityLabel"
      @rangechanging="webRangeEvent($event, false)" @rangefinish="webRangeEvent($event, true)" />
    <!-- #endif -->
    <!-- 起点/终点数值 -->
    <MzCompatText
      v-if="showEdgeValue"
      class="u-slider__edge u-slider__edge--start"
      :class="`u-slider__edge--${edgeValuePosition}`"
      >{{ startLabel }}</MzCompatText
    >
    <MzCompatText
      v-if="showEdgeValue"
      class="u-slider__edge u-slider__edge--end"
      :class="`u-slider__edge--${edgeValuePosition}`"
      >{{ endLabel }}</MzCompatText
    >

    <MzCompatView class="u-slider__track" :style="trackStyle" />
    <MzCompatView class="u-slider__gap" :style="gapStyle" />
    <MzCompatView class="u-slider__button-wrap" :style="buttonWrapStyle">
      <slot v-if="slots.default" />
      <MzCompatView v-else class="u-slider__button" :style="blockStyle" />

      <!-- 当前数值气泡 -->
      <MzCompatView
        v-if="showValue"
        class="u-slider__value"
        :class="`u-slider__value--${valuePosition}`"
      >
        <MzCompatText class="u-slider__value-text">{{ displayValue }}</MzCompatText>
        <MzCompatView class="u-slider__value-arrow" :class="`u-slider__value-arrow--${valuePosition}`" />
      </MzCompatView>
    </MzCompatView>
  </MzCompatView>
</template>

<style>
/* 微信递归模板透传 class，不透传 scoped 属性。内部样式统一限定在 u-slider__ 前缀。 */

.u-slider__track {
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  border-radius: 999px;
}

.u-slider__gap {
  display: flex;
  flex-direction: row;
  position: relative;
  overflow: visible;
  flex-shrink: 0;
}

.u-slider__button-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  position: absolute;
  top: 50%;
  overflow: visible;
  transform: translate(-50%, -50%);
}

.u-slider__button {
  display: flex;
  flex-direction: row;
  flex-shrink: 0;
  border-radius: 999px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
}

/* 数值气泡:源码的 ::after 小三角改为旋转 45° 的方块 view */
.u-slider__value {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  position: absolute;
  left: 50%;
  overflow: visible;
  min-width: 40rpx;
  height: 56rpx;
  padding-left: 10rpx;
  padding-right: 10rpx;
  border-radius: 28rpx;
  background-color: #ffffff;
  box-shadow: 0 1px 6px rgba(0, 0, 0, 0.15);
  transform: translateX(-50%);
  z-index: 10;
}

.u-slider__value--top {
  bottom: 100%;
  margin-bottom: 12rpx;
}

.u-slider__value--bottom {
  top: 100%;
  margin-top: 12rpx;
}

.u-slider__value-text {
  font-size: 22rpx;
  font-weight: 500;
  color: var(--u-main-color);
  white-space: nowrap;
}

.u-slider__value-arrow {
  position: absolute;
  left: 50%;
  width: 14rpx;
  height: 14rpx;
  background-color: #ffffff;
}

.u-slider__value-arrow--top {
  bottom: -6rpx;
  transform: translateX(-50%) rotate(45deg);
}

.u-slider__value-arrow--bottom {
  top: -6rpx;
  transform: translateX(-50%) rotate(45deg);
}

/* 起点/终点数值 */
.u-slider__edge {
  position: absolute;
  font-size: 24rpx;
  color: var(--u-tips-color);
  white-space: nowrap;
}

.u-slider__edge--start {
  left: 0;
}

.u-slider__edge--end {
  right: 0;
}

.u-slider__edge--top {
  bottom: 100%;
  margin-bottom: 8rpx;
}

.u-slider__edge--bottom {
  top: 100%;
  margin-top: 8rpx;
}
</style>
