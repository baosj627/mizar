<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';

/**
 * switch 开关选择器 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 选择开关一般用于只有两个选择,且只能选其一的场景。
 * @tutorial https://uviewpro.cn/zh/components/switch.html
 * @property {Boolean} loading 是否处于加载中(默认false)
 * @property {Boolean} disabled 是否禁用(默认false)
 * @property {String|Number} size 开关尺寸,预设 small/default/large 或数值,单位rpx(默认50)
 * @property {String} active-color 打开时的背景色(默认var(--u-type-primary))
 * @property {String} inactive-color 关闭时的背景色(默认var(--u-white-color))
 * @property {Boolean|Number|String} active-value 打开选择器时通过change事件发出的值(默认true)
 * @property {Boolean|Number|String} inactive-value 关闭选择器时通过change事件发出的值(默认false)
 * @property {Boolean} vibrate-short 是否使用轻触反馈，默认跟随全局设置
 * @event {Function} change 在switch打开或关闭时触发,回调值为 active-value / inactive-value
 * @example <USwitch v-model="checked" active-color="var(--u-type-error)" />
 *
 * 与 uview-pro 0.6.15 源码的差异清单(Lynx 适配):
 * 1. 组件根元素挂的是父级作用域的 l-css-id,自身 scoped 的 .u-switch /
 *    .u-switch--on / .u-switch--disabled 匹配不到根节点,轨道外观
 *    (宽高/背景色/边框/圆角/过渡/禁用透明度)全部内联进 rootStyle,
 *    customStyle 放最后允许使用方覆盖;模板保留同名类便于父级覆盖。
 * 2. 源码用 font-size + em 控制尺寸(轨道 width:2em/height:1em、
 *    滑块 1em、打开时 translateX(100%)),Lynx 的 text 不继承 view 的
 *    font-size、em 语义不可靠,改为 JS 计算:轨道宽 = 2×size、
 *    高 = size、滑块宽高 = size、打开位移 translateX(size);
 *    动态尺寸一律经 $u.addUnit(rpx 语义转 vw),不手写 rpx 字符串。
 * 3. box-sizing 内联 content-box(等价源码的 box-sizing:initial):
 *    Lynx 默认按 border-box 计宽高,不显式声明会让 1px 边框吃掉轨道内高,
 *    滑块比内区高 2px 而溢出。
 * 4. 滑块阴影:源码为三层 box-shadow,Lynx 对多重阴影支持不确定
 *    (整条声明解析失败会导致完全无阴影),合并为视觉等价的单层阴影。
 * 5. vibrate-short: 使用 Mizar 共用选择反馈，不覆盖平台及应用的触觉开关。
 * 6. 源码经 useChildren('u-switch','u-form') 继承 u-form 的 size,
 *    本库暂无 u-form,该继承未移植,size 仅取 props。
 * 7. 源码 <script> 里的 options(addGlobalClass / virtualHost /
 *    styleIsolation)为小程序编译期配置,Lynx 无此概念,已去掉。
 * 8. 滑块的 transform 位移过渡写在 scoped 类 .u-switch__node 上
 *    (滑块不是根节点,scoped 生效);全组件只用 transition 不用
 *    animation,因此无需向全局 theme.css 追加 @keyframes。
 */
import { computed, nextTick } from '@mizar/vue'
import { $u } from '../../runtime'
import { mz } from '@mizar/core'
import { SwitchProps } from './types'
import type { SwitchSize } from './types'
import ULoading from '../u-loading/u-loading.vue'

const props = defineProps(SwitchProps)

const emit = defineEmits(['update:modelValue', 'change'])

/** 预设 size 对应的尺寸配置,单位 rpx(与源码 sizeConfig 一致) */
const sizeConfig: Record<SwitchSize, { size: number }> = {
  small: { size: 40 },
  default: { size: 50 },
  large: { size: 60 },
}

/** 实际使用的 size(源码优先级 props.size > u-form.size,本库无 u-form,仅取 props) */
const actualSize = computed(() => {
  if (props.size !== '') return String(props.size)
  return 'default'
})

/** 实际 size 是否命中预设配置 */
const isInSizeConfig = computed(() => actualSize.value in sizeConfig)

/** 当前尺寸数值,rpx 语义(预设取配置值,自定义取数值,非法值兜底 default) */
const sizeNum = computed(() => {
  if (isInSizeConfig.value) return sizeConfig[actualSize.value as SwitchSize].size
  const n = parseFloat(actualSize.value)
  return Number.isNaN(n) ? sizeConfig.default.size : n
})

/** 当前尺寸(滑块直径 = 轨道内高),经 addUnit 转成 vw */
const currentSize = computed(() => $u.addUnit(sizeNum.value))

/** 轨道宽度 = 2 倍尺寸 */
const trackWidth = computed(() => $u.addUnit(sizeNum.value * 2))

/** 加载动画尺寸,取当前 size 的 60%(rpx 数值,ULoading 内部会 addUnit) */
const loadingSize = computed(() => sizeNum.value * 0.6)

/**
 * 是否处于激活状态:
 * 通过比较 modelValue 和 activeValue 来确定开关的真实状态
 */
const isChecked = computed(() => props.modelValue === props.activeValue)

/** 加载动画颜色:打开时跟随 activeColor,关闭时交给 ULoading 默认色 */
const loadingColor = computed(() => (isChecked.value ? props.activeColor : undefined))

/**
 * 根节点(轨道)样式。
 * Lynx 中组件根元素属于父级 CSS 作用域,本组件 scoped 的 .u-switch 系列
 * 类样式对根节点不生效,外观必须全部内联;customStyle 最后合并。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      position: 'relative',
      display: 'flex',
      flexDirection: 'row',
      // 与源码 box-sizing: initial 等价:宽高只算内区,1px 边框外扩,
      // 保证滑块直径与轨道内高严格相等
      boxSizing: 'content-box',
      width: trackWidth.value,
      height: currentSize.value,
      backgroundColor: isChecked.value ? props.activeColor : props.inactiveColor,
      borderWidth: '1px',
      borderStyle: 'solid',
      borderColor: 'rgba(0, 0, 0, 0.1)',
      borderRadius: currentSize.value,
      transition: 'background-color 0.3s',
    },
    props.disabled ? { opacity: '0.4' } : {},
    props.customStyle,
  ]),
)

/**
 * 滑块动态样式:宽高 + 位移(打开时右移一个滑块直径,等价源码 translateX(100%));
 * 位移过渡由 scoped 类 .u-switch__node 的 transition 承担。
 */
const nodeStyle = computed(() => ({
  width: currentSize.value,
  height: currentSize.value,
  transform: isChecked.value ? `translateX(${currentSize.value})` : 'translateX(0)',
}))

/** 点击开关 */
function onClick() {
  if (props.disabled || props.loading) return
  const newValue = isChecked.value ? props.inactiveValue : props.activeValue
  emit('update:modelValue', newValue)
  if (props.vibrateShort) mz?.uiHaptic?.('selection')
  // 放到下一个生命周期:双向绑定的 value 修改父组件状态需要时间,且是异步的
  nextTick(() => {
    emit('change', newValue)
  })
}
</script>

<template>
  <MzCompatView
    class="u-switch"
    :class="[isChecked ? 'u-switch--on' : '', disabled ? 'u-switch--disabled' : '', customClass]"
    :style="rootStyle"
    @tap="onClick"
  >
    <MzCompatView class="u-switch__node node-class" :style="nodeStyle">
      <ULoading :show="loading" :size="loadingSize" :color="loadingColor" />
    </MzCompatView>
  </MzCompatView>
</template>

<style scoped>
/* .u-switch / .u-switch--on / .u-switch--disabled 的样式全部内联在 rootStyle 里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名,便于使用方在父作用域中覆盖样式。 */

.u-switch__node {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  position: absolute;
  top: 0;
  left: 0;
  /* Keep the thumb in its scroll owner on Native; a raised layer can remain
     detached from vertically scrolling settings rows. */
  z-index: 0;
  border-radius: 50%;
  background-color: var(--u-bg-white);
  /* 源码为三层叠加阴影,此处合并为视觉等价的单层(见文件头差异清单第 4 条) */
  box-shadow: 0 2px 4px 0 rgba(0, 0, 0, 0.15);
  transition: transform 0.3s cubic-bezier(0.3, 1.05, 0.4, 1.05);
}
</style>
