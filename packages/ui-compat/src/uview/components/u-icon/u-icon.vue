<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatImage from '../../../primitives/MzCompatImage.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * icon 图标 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 基于字体的图标集,包含了大多数常见场景的图标。
 * @tutorial https://uviewpro.cn/zh/components/icon.html
 * Lynx 适配:不支持 :before 伪元素,改为通过 icons 映射直接渲染 unicode 字符;
 * name 含 "/" 时视为图片路径。
 * @example <u-icon name="photo" color="var(--u-type-primary)" size="28"></u-icon>
 */
import { computed } from '@mizar/vue'
import { $u, icons } from '../../runtime'
import { IconProps } from './types'

const emit = defineEmits<{
  (e: 'click', index: string | number): void
}>()

const props = defineProps(IconProps)

/**
 * 根节点样式:flex 方向随 labelPos 变化,合并 customStyle。
 * Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-icon / .u-icon--* 类匹配不到根节点,布局必须内联。
 */
const rootStyle = computed(() => {
  const style: Record<string, any> = { display: 'flex' }
  if (props.labelPos === 'left') {
    style.flexDirection = 'row-reverse'
    style.alignItems = 'center'
  } else if (props.labelPos === 'top') {
    style.flexDirection = 'column-reverse'
    style.justifyContent = 'center'
  } else if (props.labelPos === 'bottom') {
    style.flexDirection = 'column'
    style.justifyContent = 'center'
  } else {
    style.flexDirection = 'row'
    style.alignItems = 'center'
  }
  return $u.toStyle([style, props.customStyle])
})

/** name 含 "/" 视为图片路径 */
const isImg = computed(() => props.name.indexOf('/') !== -1)

/**
 * 评分星标使用系统字形，避免 Web Shell 必须把 Shadow DOM 内的
 * @font-face 再提升到 document。其余图标仍沿用 uView 图标字体。
 */
const systemGlyphs: Record<string, string> = {
  star: '☆',
  'star-fill': '★',
}
const isSystemGlyph = computed(() => Boolean(systemGlyphs[props.name]))
const iconChar = computed(() => systemGlyphs[props.name] || icons[props.name] || '')

/** 主题色类名(primary/success/...),非主题色时走 style.color */
const iconColorClass = computed(() => {
  if (props.color && $u.config.type.includes(props.color)) {
    return 'u-icon__icon--' + props.color
  }
  return ''
})

const iconStyle = computed(() => {
  const style: Record<string, any> = {
    fontSize: props.size === 'inherit' ? 'inherit' : $u.addUnit(props.size),
    fontWeight: props.bold ? 'bold' : 'normal',
    fontFamily: isSystemGlyph.value ? 'sans-serif' : 'uicon-iconfont',
  }
  const top = $u.addUnit(props.top)
  if (top && top !== '0rpx') style.top = top
  if (props.color && !$u.config.type.includes(props.color)) {
    style.color = props.color
  }
  return style
})

const imgStyle = computed(() => ({
  width: props.width ? $u.addUnit(props.width) : $u.addUnit(props.size),
  height: props.height ? $u.addUnit(props.height) : $u.addUnit(props.size),
}))

/** Decimal glyph keeps its intrinsic width; the sibling view clips it. */
const decimalIconStyle = computed(() => {
  const style: Record<string, any> = {
    fontSize: props.size === 'inherit' ? 'inherit' : $u.addUnit(props.size),
    fontWeight: props.bold ? 'bold' : 'normal',
    fontFamily: isSystemGlyph.value ? 'sans-serif' : 'uicon-iconfont',
    flexShrink: 0,
    whiteSpace: 'nowrap',
  }
  if (props.color && !$u.config.type.includes(props.color)) {
    style.color = props.color
  }
  return style
})

const decimalIconClass = computed(() => {
  if (props.color && $u.config.type.includes(props.color)) {
    return 'u-icon__icon--' + props.color
  }
  return 'u-icon__icon--primary'
})

/** Decimal 模式下,底层字符用 inactiveColor */
const inactiveStyle = computed(() => {
  const style: Record<string, any> = {}
  if (props.showDecimalIcon) {
    if (props.inactiveColor && $u.config.type.includes(props.inactiveColor)) {
      style.color = $u.config.color[props.inactiveColor]
    } else if (props.inactiveColor) {
      style.color = props.inactiveColor
    }
  }
  return style
})

/**
 * A text node with both interpolation and a decimal child compiles its bare
 * glyph into a TextVNode. Web creates an unstyled nested text for that node.
 * Native also lays nested absolute text inline. Decimal mode therefore uses
 * sibling views: the base glyph measures the box, and a clipped absolute view
 * overlays the active glyph. Neither glyph depends on text color inheritance.
 */
const baseIconStyle = computed(() => $u.toStyle([iconStyle.value, inactiveStyle.value, { top: '0', flexShrink: 0 }]))
const decimalWrapStyle = computed(() => ({
  position: 'relative',
  top: $u.addUnit(props.top),
  flexDirection: 'row',
  flexShrink: 0,
  zIndex: 0,
}))
const decimalMaskStyle = computed(() => ({
  position: 'absolute',
  top: '0',
  left: '0',
  width: props.percent + '%',
  bottom: '0',
  flexDirection: 'row',
  alignItems: 'center',
  overflow: 'hidden',
  zIndex: 0,
}))

const labelStyle = computed(() => ({
  color: props.labelColor,
  fontSize: $u.addUnit(props.labelSize),
  marginLeft: props.labelPos === 'right' ? $u.addUnit(props.space || props.marginLeft) : '0rpx',
  marginTop: props.labelPos === 'bottom' ? $u.addUnit(props.space || props.marginTop) : '0rpx',
  marginRight: props.labelPos === 'left' ? $u.addUnit(props.space || props.marginRight) : '0rpx',
  marginBottom: props.labelPos === 'top' ? $u.addUnit(props.space || props.marginBottom) : '0rpx',
}))

function onClick(event: any) {
  emit('click', props.index !== '' ? props.index : event)
}
</script>

<template>
  <MzCompatView
    class="u-icon"
    :class="['u-icon--' + labelPos, customClass]"
    :style="rootStyle"
    @tap="onClick"
  >
    <MzCompatImage v-if="isImg" class="u-icon__img" :src="name" :style="imgStyle" />
    <MzCompatText
      v-else-if="!showDecimalIcon"
      class="u-icon__icon"
      :class="iconColorClass"
      :style="iconStyle"
    >{{ iconChar }}</MzCompatText>
    <MzCompatView
      v-else
      class="u-icon__decimal-wrap"
      :style="decimalWrapStyle"
    >
      <MzCompatText class="u-icon__icon" :class="iconColorClass" :style="baseIconStyle">{{ iconChar }}</MzCompatText>
      <MzCompatView class="u-icon__decimal-mask" :style="decimalMaskStyle">
        <MzCompatText class="u-icon__decimal" :class="decimalIconClass" :style="decimalIconStyle">{{ iconChar }}</MzCompatText>
      </MzCompatView>
    </MzCompatView>
    <MzCompatText v-if="label !== ''" class="u-icon__label" :style="labelStyle">{{ label }}</MzCompatText>
  </MzCompatView>
</template>

<style scoped>
/* .u-icon / .u-icon--{labelPos} 根节点布局样式写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名,便于使用方在父作用域中覆盖样式。 */

.u-icon__icon {
  font-family: uicon-iconfont;
  position: relative;
}

.u-icon__icon--primary {
  color: var(--u-type-primary);
}

.u-icon__icon--success {
  color: var(--u-type-success);
}

.u-icon__icon--error {
  color: var(--u-type-error);
}

.u-icon__icon--warning {
  color: var(--u-type-warning);
}

.u-icon__icon--info {
  color: var(--u-type-info);
}

.u-icon__decimal {
  font-family: uicon-iconfont;
}

.u-icon__img {
  /* 宽高由 imgStyle 指定 */
}

.u-icon__label {
  line-height: 1;
}
</style>
