<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * button 按钮 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description Button 按钮
 * @tutorial https://uviewpro.cn/zh/components/button.html
 *
 * Lynx 适配说明:
 * - 用 <view> + <text> 替代 uni 原生 <button>;默认插槽包在 <text> 内渲染,
 *   直接写字符串即可显示(兜底内容为 text prop)。
 * - contentLayout 默认为 text,保持原单行内容;column 使用普通纵向 view,
 *   让调用方的多个 <text> 成为独立行,不受默认文本容器的单行截断影响。
 * - 裸字符串插槽在 Vue Lynx 中会生成独立 text 节点,不能依赖父 text 的颜色继承;
 *   仅为这些裸文本节点显式设置按钮颜色和字号,不覆盖调用方自定义元素的样式。
 * - loading 时在文字前渲染 ULoading(../u-loading/u-loading.vue)。
 * - hover-class / hover-bg-color / hover-start-time / hover-stay-time:
 *   Lynx 无 hover-class 机制,prop 保留但暂不生效。
 * - ripple / ripple-bg-color:水波纹依赖节点查询与动画,Lynx 下暂不生效,保留 API。
 * - open-type / form-type / scope / lang / session-from / send-message-* /
 *   app-parameter / data-name 等 uni 开放能力全部不生效,prop 与事件保留以兼容 API。
 * - 细边框 :after + scale(0.5) 方案不可用(无伪元素),改为 0.5px 实线边框。
 * @example <UButton type="primary">月落</UButton>
 */
import { computed, Fragment, h, Text } from '@mizar/vue'
import type { FunctionalComponent, VNode } from '@mizar/vue'
import { $u } from '../../runtime'
import { mz } from '@mizar/core'
import ULoading from '../u-loading/u-loading.vue'
import { ButtonProps } from './types'
import { useLightMotion, useReducedMotion } from '../../../../../ui/src/motion-preference.ts'
import { pressMotionVars } from '../../../../../ui/src/surface-motion.ts'

/**
 * 与 uview-pro 同名事件全部保留;Lynx 下仅 click 会触发,
 * 其余为 uni 开放能力回调,不会被触发(保留以兼容 API)。
 */
const emit = defineEmits([
  'click',
  'getuserinfo',
  'contact',
  'getphonenumber',
  'error',
  'launchapp',
  'opensetting',
  'chooseavatar',
  'agreeprivacyauthorization',
])

const props = defineProps(ButtonProps)
const light = useLightMotion()
const reduced = useReducedMotion()

/**
 * 细边框类名:与源码 showHairLineBorder 逻辑一致——
 * primary/success/error/warning 且非 plain 时不显示边框(避免毛刺),
 * 其余情况显示细边框
 */
const hairLineClass = computed(() => {
  if (['primary', 'success', 'error', 'warning'].indexOf(props.type) >= 0 && !props.plain) {
    return ''
  }
  return 'u-btn--hairline-border'
})

/** 根节点类名(顺序与源码 :class 一致) */
const btnClass = computed(() => [
  'u-size-' + props.size,
  !props.disabled && !props.loading ? 'u-btn--pressable' : '',
  !props.disabled && !props.loading && !light.value && !reduced.value ? 'u-btn--fluid' : '',
  props.plain ? 'u-btn--' + props.type + '--plain' : '',
  props.loading ? 'u-btn--loading' : '',
  props.shape === 'circle' ? 'u-round-circle' : '',
  props.hairLine ? hairLineClass.value : 'u-btn--bold-border',
  'u-btn--' + props.type,
  props.disabled ? 'u-btn--' + props.type + '--disabled' : '',
  props.customClass,
])

/**
 * 根节点完整样式。
 * Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-btn / .u-btn--* / .u-size-* / .u-round-circle 类
 * 匹配不到根节点,布局与配色全部内联;合并顺序与原 CSS 级联一致
 * (基础 → 边框宽度 → 类型 → 禁用 → 镂空 → loading → 圆角 → 尺寸),
 * customStyle 最后,允许使用方覆盖。
 */
const btnStyle = computed(() => {
  const style: Record<string, any> = {
    position: 'relative',
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    // 避免边框某些场景可能被"裁剪",不能设置为 hidden
    overflow: 'visible',
    paddingLeft: $u.addUnit(40),
    paddingRight: $u.addUnit(40),
    zIndex: 1,
    boxSizing: 'border-box',
    // uni 原生 button 自带默认圆角,uview 依赖之,这里显式补上
    borderRadius: $u.addUnit(10),
    borderWidth: '0',
    ...pressMotionVars,
  }
  // 边框宽度(对应原 .u-btn--hairline-border / .u-btn--bold-border)
  if (props.hairLine) {
    if (hairLineClass.value) {
      style.borderWidth = '0.5px'
      style.borderStyle = 'solid'
      style.borderColor = 'var(--u-light-color)'
    }
  } else {
    style.borderWidth = '1px'
    style.borderStyle = 'solid'
    style.borderColor = 'var(--u-white-color)'
  }
  // 类型背景/边框色(对应原 .u-btn--{type})
  if (props.type === 'default') {
    style.borderColor = 'var(--u-light-color)'
    style.backgroundColor = 'var(--u-bg-white)'
  } else {
    style.borderColor = `var(--u-type-${props.type})`
    style.backgroundColor = `var(--u-type-${props.type})`
  }
  // 禁用态(对应原 .u-btn--{type}--disabled)
  if (props.disabled) {
    if (props.type === 'default') {
      style.borderColor = 'var(--u-border-color)'
      style.backgroundColor = 'var(--u-bg-white)'
    } else {
      style.borderColor = `var(--u-type-${props.type}-disabled)`
      style.backgroundColor = `var(--u-type-${props.type}-disabled)`
    }
  }
  // 镂空(对应原 .u-btn--{type}--plain,置于禁用态之后,plain+disabled 时 plain 外观胜出)
  if (props.plain && props.type !== 'default') {
    style.borderColor = `var(--u-type-${props.type}-disabled)`
    style.backgroundColor = `var(--u-type-${props.type}-light)`
  }
  // 加载中(对应原 .u-btn--loading,源码为 ::after 蒙层,以透明度近似)
  if (props.loading) style.opacity = 0.8
  // 圆角形状(对应原 .u-round-circle)
  if (props.shape === 'circle') style.borderRadius = $u.addUnit(100)
  // 尺寸(对应原 .u-size-{size};medium/small/mini 以 align-self 模拟 inline-flex 收缩宽度)
  if (props.size === 'large') {
    style.height = $u.addUnit(100)
  } else if (props.size === 'medium') {
    style.alignSelf = 'flex-start'
    style.width = 'auto'
    style.height = $u.addUnit(70)
    style.paddingLeft = $u.addUnit(80)
    style.paddingRight = $u.addUnit(80)
  } else if (props.size === 'small') {
    style.alignSelf = 'flex-start'
    style.width = 'auto'
    style.height = $u.addUnit(60)
    style.paddingLeft = $u.addUnit(30)
    style.paddingRight = $u.addUnit(30)
  } else if (props.size === 'mini') {
    style.alignSelf = 'flex-start'
    style.width = 'auto'
    style.height = $u.addUnit(50)
    style.paddingLeft = $u.addUnit(20)
    style.paddingRight = $u.addUnit(20)
  } else {
    style.height = $u.addUnit(80)
  }
  return $u.toStyle([style, props.customStyle])
})

/**
 * 文字颜色类名:Lynx 的 <text> 不继承父 <view> 的 color,
 * 因此把源码中写在按钮上的文字颜色拆到 text 元素上
 */
const textClass = computed(() => {
  const cls = ['u-btn__text--size-' + props.size]
  if (props.plain) {
    cls.push('u-btn__text--plain-' + props.type)
  } else if (props.disabled && props.type === 'default') {
    // 源码此处为白色(依赖 uni 原生 button 底色),Lynx 下白底白字不可见,改用 light 色
    cls.push('u-btn__text--disabled-default')
  } else {
    cls.push('u-btn__text--' + props.type)
  }
  return cls
})

/** 裸插槽文本同样是原生 text,直接给其字号/颜色,避免全局 text 默认色覆盖。 */
const textStyle = computed(() => {
  const sizes: Record<string, number> = { large: 36, default: 30, medium: 26, small: 24, mini: 22 }
  const color = props.type === 'default'
    ? props.disabled && !props.plain
      ? 'var(--u-light-color)'
      : 'var(--u-content-color)'
    : props.plain
      ? `var(--u-type-${props.type})`
      : 'var(--u-white-color)'
  return { color, fontSize: $u.addUnit(sizes[props.size] || 30) }
})

function styleSlotText(nodes: VNode[]): VNode[] {
  return nodes.map(node => {
    if (node.type === Text) {
      return h(MzCompatText, { key: node.key ?? undefined, style: textStyle.value }, String(node.children ?? ''))
    }
    if (node.type === Fragment && Array.isArray(node.children)) {
      return h(Fragment, { key: node.key ?? undefined }, styleSlotText(node.children as VNode[]))
    }
    // Explicit text/view/icon slots belong to the caller, including their colors,
    // event handlers and the separate rows of contentLayout="column".
    return node
  })
}

// Run the slot inside the render effect, not a computed cache: parent slot
// replacement and interpolated labels must update along with button state.
const ButtonSlotContent: FunctionalComponent = (_props, { slots }) => styleSlotText(slots.default?.() || [])

/** loading 图标颜色:实底主题色按钮用白色,plain/default 用对应主题色/内容色 */
const loadingColor = computed(() => {
  if (props.type === 'default') return 'var(--u-content-color)'
  if (props.plain) return $u.config.color[props.type] || 'var(--u-content-color)'
  return 'var(--u-white-color)'
})

/** loading 图标大小(rpx 数值,ULoading 内部处理单位),随按钮尺寸缩放 */
const loadingSize = computed(() => {
  const map: Record<string, string> = {
    large: '32',
    default: '28',
    medium: '24',
    small: '22',
    mini: '20',
  }
  return map[props.size] || '28'
})

/** 简易节流时间戳(throttleTime > 0 时生效) */
let lastClickTime = 0

/**
 * 按钮点击:disabled/loading 时不触发;throttleTime 内只触发一次
 * @emits click
 */
function click(e: unknown) {
  if (props.loading === true || props.disabled === true) return
  const t = Number(props.throttleTime)
  if (t > 0) {
    const now = Date.now()
    if (now - lastClickTime < t) return
    lastClickTime = now
  }
  emit('click', e)
  if (!props.plain && ['primary', 'error', 'success'].includes(props.type)) mz?.uiHaptic?.('press')
}
</script>

<template>
  <MzCompatView
    class="u-btn"
    :class="btnClass"
    :style="btnStyle"
    role="button" :aria-disabled="disabled || loading ? 'true' : undefined" :aria-busy="loading ? 'true' : undefined"
    @tap="click"
  >
    <MzCompatView v-if="loading" class="u-btn__loading">
      <ULoading mode="circle" :show="true" :size="loadingSize" :color="loadingColor" />
    </MzCompatView>
    <!-- 根节点是 row 布局,列容器不撑开主轴就会收缩成内容宽,
         使用方插槽里 width:100% / flex:1 的行会跟着塌陷成一列。 -->
    <MzCompatView
      v-if="contentLayout === 'column'"
      class="u-btn__content-column"
      :style="{
        display: 'flex',
        flexGrow: 1,
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 0,
      }"
    >
      <ButtonSlotContent>
        <slot><MzCompatText class="u-btn__text" :class="textClass" :style="textStyle">{{ text }}</MzCompatText></slot>
      </ButtonSlotContent>
    </MzCompatView>
    <MzCompatText v-else class="u-btn__text" :class="textClass" :style="textStyle">
      <ButtonSlotContent><slot>{{ text }}</slot></ButtonSlotContent>
    </MzCompatText>
  </MzCompatView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as mz;
.u-btn--pressable { @include mz.press-feedback; }
.u-btn--fluid { @include mz.fluid-press; }
</style>

<style scoped lang="scss">
/* .u-btn / .u-btn--*(类型/边框/禁用/镂空/loading)/ .u-round-circle / .u-size-*
   根节点样式写在 btnStyle 内联样式里:Lynx 组件根元素属于父级 CSS 作用域,
   本组件 scoped 类样式对根节点不生效。保留类名,便于使用方在父作用域中覆盖样式。 */

/* loading 图标与文字的间距 */
.u-btn__loading {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-right: 12rpx;
}

/* 文字:单行截断(对应源码 u-line-1);text-maxline 原生生效,web 由 nowrap+ellipsis 兜底 */
.u-btn__text {
  line-height: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-maxline: 1;
}

/* 文字字号(随按钮尺寸) */
.u-btn__text--size-large {
  font-size: 36rpx;
}

.u-btn__text--size-default {
  font-size: 30rpx;
}

.u-btn__text--size-medium {
  font-size: 26rpx;
}

.u-btn__text--size-small {
  font-size: 24rpx;
}

.u-btn__text--size-mini {
  font-size: 22rpx;
}

/* 文字颜色(对应源码按钮上的 color,拆到 text 上) */
.u-btn__text--default {
  color: var(--u-content-color);
}

.u-btn__text--primary {
  color: var(--u-white-color);
}

.u-btn__text--success {
  color: var(--u-white-color);
}

.u-btn__text--error {
  color: var(--u-white-color);
}

.u-btn__text--warning {
  color: var(--u-white-color);
}

.u-btn__text--info {
  color: var(--u-white-color);
}

.u-btn__text--plain-default {
  color: var(--u-content-color);
}

.u-btn__text--plain-primary {
  color: var(--u-type-primary);
}

.u-btn__text--plain-success {
  color: var(--u-type-success);
}

.u-btn__text--plain-error {
  color: var(--u-type-error);
}

.u-btn__text--plain-warning {
  color: var(--u-type-warning);
}

.u-btn__text--plain-info {
  color: var(--u-type-info);
}

/* 默认类型禁用态文字:源码为白色(白底白字,依赖 uni 原生底色),Lynx 下改用 light 色保证可见 */
.u-btn__text--disabled-default {
  color: var(--u-light-color);
}
</style>
