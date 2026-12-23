<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';

/**
 * line 线条 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 此组件一般用于显示一根线条,用于分隔内容块,有横向和竖向两种模式,
 * 且能通过 hair-line 设置 0.5px 视觉线条,使用也很简单
 * @tutorial https://uviewpro.cn/zh/components/line.html
 * @property {String} color 线条的颜色(默认 var(--u-border-color))
 * @property {String} length 长度,竖向时表现为高度,横向时表现为长度,可以为百分比、带rpx单位的值等
 * @property {String} direction 线条的方向,row-横向,column-竖向(默认 row)
 * @property {String} border-style 线条的类型,solid-实线,dashed-方形虚线,dotted-圆点虚线(默认 solid)
 * @property {Boolean} hair-line 是否显示细线条(默认 true)
 * @property {String} margin 线条与上下左右元素的间距,字符串形式,如"30rpx"、"20rpx 30rpx"
 * Lynx 适配:margin/length 里的 rpx 值在 JS 侧统一经 $u.addUnit 转成 vw
 * (Web 端内联样式不认识 rpx,原样输出会被浏览器整条丢弃)。
 * @example <ULine color="red" />
 */
import { computed } from '@mizar/vue'
import { $u } from '../../runtime'
import { LineProps } from './types'

const props = defineProps(LineProps)

/**
 * 把 "30rpx"、"20rpx 30rpx"、"30"、"50%"、"auto" 等字符串里的
 * rpx/纯数字段转成 vw,其余(%/px/auto 等)原样保留
 */
function normalizeUnit(value: string): string {
  return value
    .split(/\s+/)
    .filter((seg) => seg !== '')
    .map((seg) => {
      const m = seg.match(/^([+-]?\d*\.?\d+)rpx$/)
      if (m) return $u.addUnit(m[1])
      return $u.addUnit(seg)
    })
    .join(' ')
}

/**
 * 线条样式
 */
const lineStyle = computed(() => {
  const style: Record<string, string> = {}
  // Lynx 中组件根元素属于父级 CSS 作用域,scoped 的 .u-line 类匹配不到根节点,
  // flex-shrink 内联(空元素在 flex 父容器中不被压缩)
  style.flexShrink = '0'
  style.margin = normalizeUnit(props.margin)
  if (props.direction === 'row') {
    // 水平线条:边框高度 1px,再通过 transform 缩小一半,视觉即 0.5px
    style.borderBottomWidth = '1px'
    style.borderBottomStyle = props.borderStyle
    style.width = normalizeUnit(props.length)
    if (props.hairLine) style.transform = 'scaleY(0.5)'
  } else {
    // 竖向线条:边框宽度 1px,再通过 transform 缩小一半,视觉即 0.5px
    style.borderLeftWidth = '1px'
    style.borderLeftStyle = props.borderStyle
    style.height = normalizeUnit(props.length)
    if (props.hairLine) style.transform = 'scaleX(0.5)'
  }
  style.borderColor = props.color
  return style
})
</script>

<template>
  <MzCompatView class="u-line" :class="customClass" :style="[lineStyle, $u.toStyle(customStyle)]"></MzCompatView>
</template>

<style scoped>
/* .u-line 根节点样式写在 lineStyle 内联样式里(空元素,尺寸/边框/flex-shrink
   全部动态给出):Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对
   根节点不生效。保留类名,便于使用方在父作用域中覆盖样式。 */
</style>
