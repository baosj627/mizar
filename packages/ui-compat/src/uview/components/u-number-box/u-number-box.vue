<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';
import MzCompatInput from '../../../primitives/MzCompatInput.vue';

/**
 * numberBox 步进器 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 该组件一般用于商城购物选择物品数量的场景。注意:默认只能取大于或等于0的整数,
 * 需要小数步长时请设置 :positive-integer="false"。
 * @tutorial https://uviewpro.cn/zh/components/numberBox.html
 * @property {Number} modelValue 输入框初始值(默认1)
 * @property {String} bg-color 输入框和按钮的背景颜色(默认var(--u-bg-gray-light))
 * @property {Number} min 用户可输入的最小值(默认0)
 * @property {Number} max 用户可输入的最大值(默认99999)
 * @property {Number} step 步长,每次加或减的值,支持小数(默认1)
 * @property {Boolean} disabled 是否禁用操作,禁用后无法加减(默认false)
 * @property {Boolean} disabled-input 是否禁止输入框手动输入值(默认false)
 * @property {Boolean} positive-integer 是否只能取大于等于0的整数(默认true)
 * @property {String | Number} size 输入框文字和按钮字体大小,单位rpx(默认26)
 * @property {String} color 输入框文字和加减按钮图标的颜色(默认var(--u-main-color))
 * @property {String | Number} input-width 输入框宽度,单位rpx(默认80)
 * @property {String | Number} input-height 输入框和按钮的高度,单位rpx(默认50)
 * @property {String | Number} index 事件回调时用以区分当前发生变化的是哪个输入框
 * @property {Boolean} long-press 是否开启长按连续递增或递减(默认true)
 * @property {String | Number} press-time 开启长按触发后,每触发一次需要多久,单位ms(默认250)
 * @property {String | Number} cursor-spacing 指定光标于键盘的距离,单位rpx(默认100;本移植版不生效)
 * @event {Function} change 值发生变化时触发,对象形式 {value, index}
 * @event {Function} minus 点击减少按钮时触发(按钮可点击情况下),对象形式 {value, index}
 * @event {Function} plus 点击增加按钮时触发(按钮可点击情况下),对象形式 {value, index}
 * @example <UNumberBox v-model="value" :min="1" :max="100" />
 *
 * Lynx 适配(与 uview-pro 0.6.15 源码的差异清单):
 * 1. 根节点属于父级 CSS 作用域,scoped 类对根节点不生效,根节点布局改为内联 rootStyle;
 *    源码 display:inline-flex 改为 flex(Lynx 无 inline 概念)。三个子元素均为固定宽度,
 *    根节点撑满父级宽度不改变视觉表现;需要收缩时使用方可用 custom-style 传 alignSelf。
 * 2. 中间数值区在 disabled-input=false 时使用 Lynx 原生 <input type="number">,
 *    disabled-input=true 时仍用 view + text 展示。输入值会按 min/max 及
 *    positive-integer 立即校验，并沿用同一套 update:modelValue/change 事件。
 *    原生 input 没有 HTML value 属性；挂载/更新通过元素 ref 的 setValue UI 方法同步。
 *    :value 仅作 Web 兼容。同步前检查节点/版本并读取最新值，避免覆盖后到的键盘输入。
 *    cursorSpacing 仍保留但不生效(Lynx 原生 input 未暴露该属性)。
 * 3. 点击方式为 @tap + @touchstart/@touchend 混合:
 *    @tap 负责"单步加减"(Lynx Web 端鼠标点击只有 tap,无 touch 序列),
 *    @touchstart 负责首次加减并起 setInterval 实现长按连续加减,@touchend/@touchcancel 清除;
 *    触摸端 tap 紧随 touchend 触发,用 lastTouchStepTime 时间窗去重,避免一次按压加减两次。
 *    源码的 .stop.prevent 事件修饰符移除(Lynx 事件体系无 preventDefault)。
 * 4. clearTimer 改为同步 clearInterval:源码在 nextTick 里清除,而 vue-lynx 的 nextTick
 *    会等待主线程 ops 回执(跨线程往返),期间定时器仍在跑,松手后会多加/多减。
 * 5. 按钮/数值区置灰:源码用 .u-icon-disabled 等类 + !important 覆盖,本版背景/高度是内联
 *    动态样式(类无法覆盖内联),改为在 computed 内联样式里直接切换禁用色。
 * 6. 文字颜色/字号直接写在 <text> 上(Lynx 的 text 不继承父 view 的 color/font-size);
 *    图标颜色显式传给 UIcon(同理不继承)。
 * 7. uni.hideKeyboard() 移除(Lynx 无 uni API);定时器在 onUnmounted 中统一清理。
 */
import { ref, computed, watch, nextTick, onMounted, onUnmounted, useOptionalPageContext } from '@mizar/vue'
import { $u } from '../../runtime'
import { NumberBoxProps } from './types'
import type { NumberBoxBtnType } from './types'
import UIcon from '../u-icon/u-icon.vue'

const props = defineProps(NumberBoxProps)

const emit = defineEmits(['update:modelValue', 'change', 'blur', 'focus', 'minus', 'plus'])

/** 当前值,不能直接改 props.modelValue(不应改变 props 状态) */
const inputVal = ref<number>(props.modelValue)
/** 键盘编辑期间的字符串，允许用户先清空再输入新值。 */
const nativeInputValue = ref(String(props.modelValue))
type NativeInputElement = {
  invoke(options: { method: 'setValue'; params: { value: string } }): { exec(): unknown }
}
const nativeInput = ref<NativeInputElement | null>(null)
let inputMounted = false
let inputDisposed = false
let inputSyncVersion = 0
let lastInputElement: NativeInputElement | null = null
let lastNativeValue: string | null = null
/** 长按连续加减的定时器 */
const timer = ref<ReturnType<typeof setInterval> | null>(null)
/** 值发生变化,是来自内部还是外部 */
const changeFromInner = ref(false)
/** 内部定时器(延时重置 changeFromInner 标记) */
const innerChangeTimer = ref<ReturnType<typeof setTimeout> | null>(null)
/** 最近一次由 touch 序列触发加减的时间戳,用于 tap 去重(见头部差异说明 3) */
const lastTouchStepTime = ref(0)
/** tap 与 touchend 的去重时间窗,单位 ms */
const TAP_DEDUPE_MS = 350

/** 减号按钮是否处于禁用(置灰)状态 */
const minusDisabled = computed(() => props.disabled || inputVal.value <= props.min)
/** 加号按钮是否处于禁用(置灰)状态 */
const plusDisabled = computed(() => props.disabled || inputVal.value >= props.max)

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-numberbox 类匹配不到根节点,布局必须内联;
 * customStyle 放最后合并,允许使用方覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
    },
    props.customStyle,
  ]),
)

/** 加减按钮动态样式(背景/高度;禁用时置灰背景) */
function btnStyle(btnDisabled: boolean): Record<string, string> {
  return {
    backgroundColor: btnDisabled ? 'var(--u-bg-gray-light)' : props.bgColor,
    height: $u.addUnit(props.inputHeight),
  }
}

const minusBtnStyle = computed(() => btnStyle(minusDisabled.value))
const plusBtnStyle = computed(() => btnStyle(plusDisabled.value))

/** 加减图标颜色(禁用时置灰;Lynx 的 text/icon 不继承父级 color,必须显式传) */
const minusIconColor = computed(() =>
  minusDisabled.value ? 'var(--u-type-info-disabled)' : props.color,
)
const plusIconColor = computed(() =>
  plusDisabled.value ? 'var(--u-type-info-disabled)' : props.color,
)

/** 中间数值区容器动态样式(宽/高/背景;整体禁用时置灰) */
const inputWrapStyle = computed(() => ({
  width: $u.addUnit(props.inputWidth),
  height: $u.addUnit(props.inputHeight),
  backgroundColor: props.disabled ? 'var(--u-bg-gray-light)' : props.bgColor,
}))

/** 中间数值文字样式(颜色/字号直接写在 text 上,Lynx text 不继承父 view) */
const valueTextStyle = computed(() => ({
  color: props.disabled ? 'var(--u-type-info-disabled)' : props.color,
  fontSize: $u.addUnit(props.size),
}))

/** 可编辑数值输入框样式；Lynx 原生 input 不继承父层字体与颜色。 */
const nativeInputStyle = computed(() => ({
  width: $u.addUnit(props.inputWidth),
  height: $u.addUnit(props.inputHeight),
  paddingLeft: '0px',
  paddingRight: '0px',
  borderWidth: '0px',
  backgroundColor: props.disabled ? 'var(--u-bg-gray-light)' : props.bgColor,
  color: props.disabled ? 'var(--u-type-info-disabled)' : props.color,
  fontSize: $u.addUnit(props.size),
  textAlign: 'center',
}))

/**
 * https://lynxjs.org/api/elements/built-in/input.html#setvalue
 * Vue-Lynx 0.5.1's vModelText.mounted only sets an attribute; only updated invokes
 * setValue. Explicitly sync this actual node after mount as well as after steps.
 */
function syncNativeInput() {
  const version = ++inputSyncVersion
  const element = nativeInput.value
  if (!inputMounted || inputDisposed || props.disabledInput || !element) return
  nextTick(() => {
    if (version !== inputSyncVersion || inputDisposed || props.disabledInput || nativeInput.value !== element) return
    if (lastInputElement !== element) {
      lastInputElement = element
      lastNativeValue = null
    }
    // Read at dispatch, not scheduling time: a newer keystroke must always win.
    const value = nativeInputValue.value
    if (lastNativeValue === value) return
    try {
      element.invoke({ method: 'setValue', params: { value } }).exec()
      lastNativeValue = value
    } catch {
      // The Web value binding remains usable if a renderer has no UI methods.
      lastNativeValue = null
    }
  })
}

watch([nativeInput, nativeInputValue, () => props.disabledInput], syncNativeInput, { flush: 'post' })
onMounted(() => {
  inputMounted = true
  syncNativeInput()
})

function readEventValue(event: any): string {
  const value = event?.detail?.value ?? event?.value ?? event?.target?.value ?? inputVal.value
  return String(value)
}

/** 键盘输入与 +/- 按钮共用 inputVal 及范围校验。 */
function onNativeInput(event: any) {
  if (props.disabled || props.disabledInput) return
  const nativeValue = readEventValue(event)
  lastInputElement = nativeInput.value
  lastNativeValue = nativeValue
  // Invalidate even when normalization produces the same reactive value; e.g.
  // typing 99 while already at max must still correct the native text to max.
  inputSyncVersion += 1
  let raw = nativeValue.trim()
  if (props.positiveInteger) raw = raw.replace(/\D/g, '')
  nativeInputValue.value = raw
  if (raw === '') {
    syncNativeInput()
    return
  }
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) {
    nativeInputValue.value = String(inputVal.value)
    syncNativeInput()
    return
  }
  const normalized = props.positiveInteger ? Math.floor(parsed) : parsed
  const nextValue = Math.min(props.max, Math.max(props.min, normalized))
  nativeInputValue.value = String(nextValue)
  inputVal.value = nextValue
  syncNativeInput()
}

function onNativeFocus() {
  if (!props.disabled && !props.disabledInput) {
    emit('focus', { value: Number(inputVal.value), index: props.index })
  }
}

function onNativeBlur() {
  if (!props.disabled && !props.disabledInput) {
    if (nativeInputValue.value === '') {
      nativeInputValue.value = String(props.min)
      if (inputVal.value === props.min) {
        // inputVal 原本已是 min 时 watch 不会触发，所以在这里确保 v-model 也归一。
        handleChange(props.min, 'change')
      } else {
        // 交给 inputVal 的 watch 统一发出一次 change，避免 blur 重复回调。
        inputVal.value = props.min
      }
    }
    emit('blur', { value: Number(inputVal.value), index: props.index })
  }
}

// 监听外部 modelValue 变化
watch(
  () => props.modelValue,
  (v1) => {
    // 只有 value 的改变来自外部时,才去同步 inputVal,否则会造成循环
    if (!changeFromInner.value) {
      inputVal.value = v1
      nativeInputValue.value = String(v1)
      // 延时保证 changeFromInner 在运行周期最后处重置:
      // inputVal 变化后会触发 handleChange(),其中 changeFromInner 会再次被置为 true,
      // 造成外部修改值也被认为是内部修改的混乱
      nextTick(() => {
        changeFromInner.value = false
      })
    }
  },
)

// 监听 inputVal 变化,校验范围后发出 change 事件(逻辑与源码一致)
watch(inputVal, (v1, v2) => {
  if (typeof v1 !== 'number' || isNaN(v1)) return
  let value = 0
  // 首先判断是否数值,并且在 min 和 max 之间,如果不是,使用原来的值
  const tmp = typeof v1 === 'number' && !isNaN(v1)
  if (tmp && v1 >= props.min && v1 <= props.max) value = Number(v1)
  else value = Number(v2)
  // 判断是否只能为大于等于 0 的整数
  if (props.positiveInteger) {
    // 小于 0,或者带有小数点
    if (value < 0 || String(v1).indexOf('.') !== -1) {
      value = Number(v2)
      // 必须延后修改显示的值
      nextTick(() => {
        inputVal.value = value
      })
    }
  }
  nativeInputValue.value = String(value)
  // 发出 change 事件
  handleChange(value, 'change')
})

/**
 * 手指按下加/减按钮:先执行一次,长按开启时再起定时器连续触发。
 * 触摸端 tap 会紧随 touchend 触发,这里记录时间戳供 onTap 去重。
 */
function btnTouchStart(type: NumberBoxBtnType) {
  if (page?.visible === false || inputDisposed) return
  lastTouchStepTime.value = Date.now()
  // 禁用时不做任何事,也不必起定时器(源码靠 computeVal 内部拦截,此处提前返回,行为一致)
  if (props.disabled) return
  // 先执行一遍,否则松手时就执行了 clearTimer,导致单击无效
  computeVal(type)
  // 没开启长按功能则直接返回
  if (!props.longPress) return
  // 再次清空定时器,防止重复注册
  if (timer.value) clearInterval(timer.value)
  timer.value = setInterval(() => {
    // 每次连续触发都刷新时间戳,保证长按松手后的 tap 仍在去重窗内
    lastTouchStepTime.value = Date.now()
    computeVal(type)
  }, Number(props.pressTime))
}

/**
 * 松开手指/触摸取消:同步清除长按定时器。
 * 注意不能像源码那样放进 nextTick —— vue-lynx 的 nextTick 会等待主线程 ops 回执,
 * 跨线程往返期间定时器仍在跑,会造成松手后继续加减。
 */
function clearTimer() {
  if (timer.value) clearInterval(timer.value)
  timer.value = null
  // 刷新时间戳,使紧随其后的 tap 落在去重窗内
  lastTouchStepTime.value = Date.now()
}

/**
 * 点击加/减按钮(单步)。
 * Lynx Web 端鼠标点击只产生 tap、没有 touch 序列,故必须保留 tap 通道;
 * 触摸端 touchstart 已经加减过一次,这里按时间窗去重,避免一次按压走两步。
 */
function onTap(type: NumberBoxBtnType) {
  if (Date.now() - lastTouchStepTime.value < TAP_DEDUPE_MS) return
  computeVal(type)
}

/** 加法,保证小数相加不出现精度溢出问题 */
function calcPlus(num1: number, num2: number): number {
  let baseNum1 = 0
  let baseNum2 = 0
  try {
    baseNum1 = num1.toString().split('.')[1].length
  } catch (e) {
    baseNum1 = 0
  }
  try {
    baseNum2 = num2.toString().split('.')[1].length
  } catch (e) {
    baseNum2 = 0
  }
  const baseNum = Math.pow(10, Math.max(baseNum1, baseNum2))
  const precision = baseNum1 >= baseNum2 ? baseNum1 : baseNum2 // 精度
  return Number(((num1 * baseNum + num2 * baseNum) / baseNum).toFixed(precision))
}

/** 减法,保证小数相减不出现精度溢出问题 */
function calcMinus(num1: number, num2: number): number {
  let baseNum1 = 0
  let baseNum2 = 0
  try {
    baseNum1 = num1.toString().split('.')[1].length
  } catch (e) {
    baseNum1 = 0
  }
  try {
    baseNum2 = num2.toString().split('.')[1].length
  } catch (e) {
    baseNum2 = 0
  }
  const baseNum = Math.pow(10, Math.max(baseNum1, baseNum2))
  const precision = baseNum1 >= baseNum2 ? baseNum1 : baseNum2
  return Number(((num1 * baseNum - num2 * baseNum) / baseNum).toFixed(precision))
}

/** 处理加减逻辑(源码此处的 uni.hideKeyboard() 已移除) */
function computeVal(type: NumberBoxBtnType) {
  if (props.disabled) return
  let value = 0
  if (type === 'minus') {
    value = calcMinus(Number(inputVal.value), props.step)
  } else {
    value = calcPlus(Number(inputVal.value), props.step)
  }
  // 判断是否小于最小值和大于最大值
  if (value < props.min || value > props.max) return
  inputVal.value = value
  handleChange(value, type)
}

/** 处理值变化的统一逻辑 */
function handleChange(value: number, type: 'change' | NumberBoxBtnType) {
  if (props.disabled) return
  // 清除定时器,避免造成混乱
  if (innerChangeTimer.value) {
    clearTimeout(innerChangeTimer.value)
    innerChangeTimer.value = null
  }
  // 发出 update:modelValue 事件,修改通过 v-model 绑定的值,达到双向绑定的效果
  changeFromInner.value = true
  // 一定时间内清除 changeFromInner 标记,否则内部值改变后外部再通过程序修改 modelValue 将会无效
  innerChangeTimer.value = setTimeout(() => {
    changeFromInner.value = false
  }, 150)
  emit('update:modelValue', Number(value))
  emit(type, {
    // 转为 Number 类型
    value: Number(value),
    index: props.index,
  })
}

// 页面切换时不一定能收到抬手事件，返回后不能继续上一次长按。
const page = useOptionalPageContext()
const offHide = page?.on('hide', clearTimer)
const offUnload = page?.on('unload', clearTimer)
onUnmounted(() => {
  offHide?.()
  offUnload?.()
  inputDisposed = true
  inputMounted = false
  inputSyncVersion += 1
  lastInputElement = null
  lastNativeValue = null
  if (timer.value) clearInterval(timer.value)
  timer.value = null
  if (innerChangeTimer.value) clearTimeout(innerChangeTimer.value)
  innerChangeTimer.value = null
})
</script>

<template>
  <MzCompatView class="u-numberbox" :class="customClass" :style="rootStyle">
    <MzCompatView
      class="u-icon-minus"
      :style="minusBtnStyle"
      @tap="onTap('minus')"
      @touchstart="btnTouchStart('minus')"
      @touchend="clearTimer"
      @touchcancel="clearTimer"
    >
      <UIcon name="minus" :size="size" :color="minusIconColor" />
    </MzCompatView>
    <MzCompatView v-if="disabledInput" class="u-number-input" :style="inputWrapStyle">
      <MzCompatText class="u-number-input__text" :style="valueTextStyle">{{ inputVal }}</MzCompatText>
    </MzCompatView>
    <MzCompatInput
      v-else
      ref="nativeInput"
      class="u-number-input u-number-input__native"
      type="number"
      :value="nativeInputValue"
      :disabled="disabled"
      :readonly="disabled"
      :style="nativeInputStyle"
      @input="onNativeInput"
      @focus="onNativeFocus"
      @blur="onNativeBlur"
    />
    <MzCompatView
      class="u-icon-plus"
      :style="plusBtnStyle"
      @tap="onTap('plus')"
      @touchstart="btnTouchStart('plus')"
      @touchend="clearTimer"
      @touchcancel="clearTimer"
    >
      <UIcon name="plus" :size="size" :color="plusIconColor" />
    </MzCompatView>
  </MzCompatView>
</template>

<style lang="scss" scoped>
/* .u-numberbox 根节点的布局样式写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留 u-numberbox 类名,便于使用方在父作用域中覆盖样式。 */

.u-number-input {
  position: relative;
  margin-left: 6rpx;
  margin-right: 6rpx;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;

  &__text {
    text-align: center;
  }
}

.u-icon {
  &-minus,
  &-plus {
    width: 60rpx;
    display: flex;
    flex-direction: row;
    justify-content: center;
    align-items: center;
  }

  &-minus {
    border-top-left-radius: 8rpx;
    border-bottom-left-radius: 8rpx;
  }

  &-plus {
    border-top-right-radius: 8rpx;
    border-bottom-right-radius: 8rpx;
  }
}

/* 源码的 .u-icon-disabled / .u-input-disabled 置灰类依赖 !important 覆盖内联样式,
   本版背景/高度本身就是内联动态样式(类无法覆盖内联),置灰逻辑已移入 script 的 computed。 */
</style>
