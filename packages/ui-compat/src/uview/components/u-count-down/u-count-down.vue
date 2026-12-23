<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * countDown 倒计时 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 该组件一般使用于某个活动的截止时间上,通过数字的变化,给用户明确的时间感受,
 * 提示用户进行某一个行为操作。
 * @tutorial https://uviewpro.cn/zh/components/countDown.html
 * @property {String | Number} timestamp 倒计时,单位为秒
 * @property {Boolean} autoplay 是否自动开始倒计时,为false时需手动调用 start()(默认true)
 * @property {String} separator 分隔符,colon为英文冒号,zh为中文(默认colon)
 * @property {String | Number} separator-size 分隔符的字体大小,单位rpx(默认30)
 * @property {String} separator-color 分隔符的颜色(默认var(--u-main-color))
 * @property {String} color 倒计时数字的颜色(默认var(--u-main-color))
 * @property {String | Number} font-size 倒计时字体大小,单位rpx(默认30)
 * @property {String} bg-color 倒计时数字的背景颜色(默认var(--u-bg-white))
 * @property {String | Number} height 数字色块高度,单位rpx(默认auto)
 * @property {String | Number} width 【Lynx 新增】数字色块宽度,单位rpx,不传时取 height
 * @property {String | Number} border-radius 【Lynx 新增】数字色块圆角,单位rpx(默认6,同源码)
 * @property {Boolean} show-border 是否显示倒计时数字的边框(默认false)
 * @property {String} border-color 数字边框的颜色(默认var(--u-main-color))
 * @property {Boolean} show-days 是否显示倒计时的“天”部分(默认true)
 * @property {Boolean} show-hours 是否显示倒计时的“时”部分(默认true)
 * @property {Boolean} show-minutes 是否显示倒计时的“分”部分(默认true)
 * @property {Boolean} show-seconds 是否显示倒计时的“秒”部分(默认true)
 * @property {Boolean} hide-zero-day 当“天”的部分为0时,隐藏该字段(默认false,同源码 types.ts)
 * @event {Function} change 倒计过程中每秒触发一次,回调为当前剩余的倒计秒数
 * @event {Function} end 倒计时结束时触发
 * @example <UCountDown ref="countDownRef" :timestamp="86400" :autoplay="false" />
 *
 * 与 uview-pro 0.6.15 源码的差异(Lynx 适配 + 修正):
 * 1. 【根节点样式内联】Lynx 中组件根元素挂的是父级作用域的 l-css-id,自身 scoped 的
 *    .u-countdown 对根节点一律不生效;故 display/flex-direction/align-items/align-self
 *    全部内联进 rootStyle,customStyle 最后合并;模板保留 .u-countdown 类便于父级覆盖。
 *    源码根节点为 display:inline-flex(宽度贴合内容),Lynx 无 inline-flex,
 *    改为 flex + align-self:flex-start(与 u-tag 一致)实现同样的“包裹内容”效果。
 * 2. 【文字必须在 text 内】源码把数字/分隔符直接写在 <view> 里,Lynx 的裸文本无效;
 *    改为 <text> 承载,且颜色/字号写在 text 自身的 :style 上
 *    (Lynx 的 <text> 不继承父 view 的 color/font-size)。
 *    同时去掉源码 .u-countdown-time / .u-countdown-colon 的 line-height:1
 *    ——该值会竖向切掉中文字形(“天/时/分/秒”),垂直居中改由容器 flex 居中完成。
 * 3. 【单位换算】源码在 JS 里拼 'Nrpx' 字符串(inline style 不经构建期转换,Lynx Web 端
 *    会整条丢弃),此处动态尺寸一律走 $u.addUnit()(rpx → vw)。
 *    附带修掉源码一个瑕疵:height 默认值 'auto' 在源码里被拼成 'autorpx'(无效声明),
 *    这里 $u.addUnit('auto') 原样返回 'auto'。
 * 4. 【hide-zero-day 语义修正】源码写的是
 *    `showDays && (hideZeroDay || (!hideZeroDay && d != '00'))`,展开即
 *    “hideZeroDay 为 true 时永远显示天、为 false 时反而隐藏 0 天”,与 prop 名和官网
 *    描述完全相反(0.6.15 的 bug)。此处按文档语义实现:
 *    `showDays && (!hideZeroDay || d !== '00')`。默认值仍照抄源码 types.ts 的 false。
 * 5. 【无 i18n】项目未接入 uview-pro 的 useLocale,zh 分隔符直接用 zh-CN 语言包里的
 *    天/时/分/秒(locale/lang/zh-CN.ts 的 uCountDown 字段),就地定义为常量。
 * 6. 【新增控制方法】源码只 expose start/end;此处补 pause(停表保留剩余秒数)/
 *    resume(从暂停处继续)/reset(停表并把剩余时间恢复为 timestamp),
 *    并 expose seconds(官网“获取剩余秒数”示例访问的就是 ref.seconds,源码实际没暴露)。
 * 7. 【autoplay 语义修正】源码 watch(timestamp) 里无条件 start(),autoplay=false 时
 *    改一次 timestamp 就会自己跑起来;此处 autoplay=false 时只 reset 显示,不自动开始。
 *    另外源码 autoplay=false 时首屏一直显示 00:00:00,此处挂载时先按 timestamp
 *    渲染一次静态时间(不启动定时器、不触发任何事件),手动控制场景下更符合直觉。
 * 8. 源码 end 事件带一个空对象 emit('end', {}),此处不带参数(与官网事件表一致)。
 * 9. 源码 .u-countdown-item 的 transform:translateZ(0)(H5 抗抖动 hack)与
 *    options(virtualHost / styleIsolation / addGlobalClass,小程序配置)已去掉。
 * 10. 源码切换 show-days 后,已折算进小时的数字要等下一秒 tick 才刷新;此处补一个
 *     watch(showDays) 立即按当前剩余秒数重算显示。
 * 11. 本组件只用 setInterval,不含 animation,故无需向 src/uview/theme.css 追加 @keyframes。
 * 12. 兼容原语在微信端不透传 scoped 属性，数字格与分隔符的基础样式也内联下发，
 *     避免数字顶齐、冒号没有间距；文字保持自然行高，由数字格负责居中。
 */
import { computed, onMounted, onUnmounted, ref, watch, useOptionalPageContext } from '@mizar/vue'
import { $u } from '../../runtime'
import { CountDownProps } from './types'

const props = defineProps(CountDownProps)

const emit = defineEmits<{
  (e: 'change', timestamp: number): void
  (e: 'end'): void
}>()

/** zh 分隔符文案(对应 uview-pro locale/lang/zh-CN.ts 的 uCountDown 字段) */
const ZH_UNIT = {
  day: '天',
  hour: '时',
  minute: '分',
  second: '秒',
}

/** 天 */
const d = ref('00')
/** 小时 */
const h = ref('00')
/** 分钟 */
const i = ref('00')
/** 秒 */
const s = ref('00')
/** 当前剩余秒数(change 事件的回调值,同时对外 expose) */
const seconds = ref(0)

/** 定时器句柄,onUnmounted 必须清理 */
let timer: ReturnType<typeof setInterval> | null = null

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域,scoped 类对根节点不生效,
 * 行布局全部内联;customStyle 放最后,允许使用方覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      // 模拟源码的 inline-flex:宽度包裹内容,不被父级拉伸
      alignSelf: 'flex-start',
      flexShrink: 0,
    },
    props.customStyle,
  ]),
)

/** width 是否显式传入(0 也算传入,只把空串/undefined/null 视为未传) */
const hasWidth = computed(
  () => props.width !== '' && props.width !== undefined && props.width !== null,
)

/**
 * 倒计时 item 的样式,item 为分别的天/时/分/秒部分的数字色块
 * (对应源码 itemStyle:高宽、边框、背景;圆角为 Lynx 版新增的 prop)
 */
const itemStyle = computed(() => {
  const style: Record<string, any> = {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    boxSizing: 'border-box',
    padding: $u.addUnit(2),
    borderRadius: $u.addUnit(props.borderRadius),
  }
  if (props.height) {
    style.height = $u.addUnit(props.height)
    // 源码固定“宽等于高”,Lynx 版允许用 width 单独指定
    style.width = $u.addUnit(hasWidth.value ? props.width : props.height)
  } else if (hasWidth.value) {
    style.width = $u.addUnit(props.width)
  }
  if (props.showBorder) {
    style.borderStyle = 'solid'
    style.borderColor = props.borderColor
    style.borderWidth = '1px'
  }
  if (props.bgColor) {
    style.backgroundColor = props.bgColor
  }
  return style
})

/** 倒计时数字的文字样式(Lynx 的 text 不继承父级 color/font-size,必须写在 text 上) */
const letterStyle = computed(() => {
  const style: Record<string, any> = { textAlign: 'center', whiteSpace: 'nowrap' }
  if (props.fontSize) style.fontSize = $u.addUnit(props.fontSize)
  if (props.color) style.color = props.color
  return style
})

/** 分隔符的文字样式 */
const separatorStyle = computed(() => {
  const style: Record<string, any> = { whiteSpace: 'nowrap' }
  if (props.separatorSize) style.fontSize = $u.addUnit(props.separatorSize)
  if (props.separatorColor) style.color = props.separatorColor
  return style
})

const separatorWrapStyle = {
  display: 'flex',
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  paddingLeft: $u.addUnit(5),
  paddingRight: $u.addUnit(5),
}

/** 保留原版冒号的 4rpx 底部微调，中文分隔符无需偏移。 */
const colonWrapStyle = computed(() => ({
  ...separatorWrapStyle,
  paddingBottom: props.separator === 'colon' ? $u.addUnit(4) : '0',
}))

/** 末尾“秒”的分隔符不需要下压(与源码一致) */
const lastWrapStyle = { ...separatorWrapStyle, paddingBottom: '0' }

/** 是否显示“天”部分:hide-zero-day 为 true 且天数为 0 时隐藏(修正了源码的反向判断) */
const showDayPart = computed(() => props.showDays && (!props.hideZeroDay || d.value !== '00'))

/** “天”后面的分隔符文案 */
const daySeparator = computed(() =>
  props.separator === 'colon' && props.showHours ? ':' : ZH_UNIT.day,
)

/** “时”后面的分隔符文案 */
const hourSeparator = computed(() =>
  props.separator === 'colon' && props.showMinutes ? ':' : ZH_UNIT.hour,
)

/** “分”后面的分隔符文案 */
const minuteSeparator = computed(() =>
  props.separator === 'colon' && props.showSeconds ? ':' : ZH_UNIT.minute,
)

/** 把 timestamp 规整为非负整数秒 */
function normalizedTimestamp(): number {
  const value = Number(props.timestamp)
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

/** 补零 */
function padZero(value: number): string {
  return value < 10 ? '0' + value : String(value)
}

/**
 * 把剩余秒数拆成天/时/分/秒并写入显示(纯展示,不触发任何事件)
 */
function updateDisplay(sec: number) {
  const total = sec > 0 ? sec : 0
  const dayNum = Math.floor(total / (60 * 60 * 24))
  const hourNum = Math.floor(total / (60 * 60)) - dayNum * 24
  // 不显示“天”时,把天数折算进小时里(与源码一致)
  const showHour = props.showDays ? hourNum : Math.floor(total / (60 * 60))
  const minuteNum = Math.floor(total / 60) - hourNum * 60 - dayNum * 24 * 60
  const secondNum = Math.floor(total) - dayNum * 24 * 60 * 60 - hourNum * 60 * 60 - minuteNum * 60
  d.value = padZero(dayNum)
  h.value = padZero(showHour)
  i.value = padZero(minuteNum)
  s.value = padZero(secondNum)
}

/**
 * 格式化时间:小于等于 0 时结束倒计时(与源码 formatTime 一致)
 */
function formatTime(sec: number) {
  if (sec <= 0) end()
  updateDisplay(sec)
}

const page = useOptionalPageContext()
let deadline = 0
let suspended = false
const offHide = page?.on('hide', () => {
  if (timer === null) return
  clearTimer()
  suspended = true
})
const offShow = page?.on('show', () => {
  if (!suspended) return
  suspended = false
  // 显示时直接校正，不能逐个补发后台错过的事件。
  const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  if (remaining !== seconds.value) {
    seconds.value = remaining
    emit('change', remaining)
    formatTime(remaining)
  }
  if (remaining > 0) tick()
})
const offUnload = page?.on('unload', clearTimer)

function tick() {
  deadline = Date.now() + seconds.value * 1000
  if (page?.visible === false) { suspended = true; return }
  timer = setInterval(() => {
    seconds.value--
    // 发出 change 事件
    emit('change', seconds.value)
    if (seconds.value < 0) {
      end()
      return
    }
    formatTime(seconds.value)
  }, 1000)
}

/**
 * 开始倒计时:从 timestamp 重新计时(与源码一致)
 */
function start() {
  // 避免可能出现的倒计时重叠情况
  clearTimer()
  const total = normalizedTimestamp()
  if (total <= 0) return
  seconds.value = total
  formatTime(seconds.value)
  tick()
}

/**
 * 停止倒计时并触发 end 事件(与源码一致)
 */
function end() {
  clearTimer()
  emit('end')
}

/**
 * 【Lynx 新增】暂停:停表但保留当前剩余秒数,不触发 end
 */
function pause() {
  clearTimer()
}

/**
 * 【Lynx 新增】继续:从暂停处接着倒计时
 */
function resume() {
  clearTimer()
  if (seconds.value <= 0) return
  tick()
}

/**
 * 【Lynx 新增】重置:停表并把剩余时间恢复为 timestamp(不自动开始,不触发 end)
 */
function reset() {
  clearTimer()
  seconds.value = normalizedTimestamp()
  updateDisplay(seconds.value)
}

/** 清除定时器 */
function clearTimer() {
  suspended = false
  if (timer !== null) {
    clearInterval(timer)
    timer = null
  }
}

// 监听时间戳的变化:重新开始倒计时;autoplay 为 false 时只重置显示,不自动开始
watch(
  () => props.timestamp,
  () => {
    clearTimer()
    if (props.autoplay) start()
    else reset()
  },
)

// 显示项变化时(如切换 show-days),按当前剩余秒数刷新一次显示
watch(
  () => props.showDays,
  () => updateDisplay(seconds.value),
)

onMounted(() => {
  // 先按 timestamp 渲染一次静态时间,autoplay=false 时首屏也能看到完整倒计时长
  reset()
  if (props.autoplay && seconds.value > 0) start()
})

onUnmounted(() => {
  offShow?.()
  offHide?.()
  offUnload?.()
  clearTimer()
})

defineExpose({
  start,
  end,
  pause,
  resume,
  reset,
  seconds,
})
</script>

<template>
  <MzCompatView class="u-countdown" :class="customClass" :style="rootStyle">
    <!-- 天 -->
    <MzCompatView v-if="showDayPart" class="u-countdown-item" :style="itemStyle">
      <MzCompatText class="u-countdown-time" :style="letterStyle">{{ d }}</MzCompatText>
    </MzCompatView>
    <MzCompatView v-if="showDayPart" class="u-countdown-colon" :style="colonWrapStyle">
      <MzCompatText class="u-countdown-colon-text" :style="separatorStyle">{{ daySeparator }}</MzCompatText>
    </MzCompatView>

    <!-- 时 -->
    <MzCompatView v-if="showHours" class="u-countdown-item" :style="itemStyle">
      <MzCompatText class="u-countdown-time" :style="letterStyle">{{ h }}</MzCompatText>
    </MzCompatView>
    <MzCompatView v-if="showHours" class="u-countdown-colon" :style="colonWrapStyle">
      <MzCompatText class="u-countdown-colon-text" :style="separatorStyle">{{ hourSeparator }}</MzCompatText>
    </MzCompatView>

    <!-- 分 -->
    <MzCompatView v-if="showMinutes" class="u-countdown-item" :style="itemStyle">
      <MzCompatText class="u-countdown-time" :style="letterStyle">{{ i }}</MzCompatText>
    </MzCompatView>
    <MzCompatView v-if="showMinutes" class="u-countdown-colon" :style="colonWrapStyle">
      <MzCompatText class="u-countdown-colon-text" :style="separatorStyle">{{ minuteSeparator }}</MzCompatText>
    </MzCompatView>

    <!-- 秒 -->
    <MzCompatView v-if="showSeconds" class="u-countdown-item" :style="itemStyle">
      <MzCompatText class="u-countdown-time" :style="letterStyle">{{ s }}</MzCompatText>
    </MzCompatView>
    <!-- 中文分隔符下,秒后面还要跟一个“秒” -->
    <MzCompatView
      v-if="showSeconds && separator === 'zh'"
      class="u-countdown-colon"
      :style="lastWrapStyle"
    >
      <MzCompatText class="u-countdown-colon-text" :style="separatorStyle">{{ ZH_UNIT.second }}</MzCompatText>
    </MzCompatView>
  </MzCompatView>
</template>
