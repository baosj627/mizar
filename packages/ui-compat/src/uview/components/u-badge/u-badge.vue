<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * badge 角标 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 本组件一般用于展示头像的地方,如个人中心,或者评论列表页的用户头像展示等场所。
 * @tutorial https://uviewpro.cn/zh/components/badge.html
 *
 * Lynx 适配说明:
 * - 数字文本包在 <text> 内(Lynx 裸文本不渲染),font-size / color 直接作用于该 text;
 * - Lynx 无 position: static,absolute=false 时退化为 position: relative,
 *   且此时不再下发 top/right(relative 下 top/right 会产生位移,web static 则无效);
 * - offset / fontSize 等 JS 动态尺寸经 $u.addUnit() 处理(rpx 语义转 vw,双端一致)。
 *
 * @property {String|Number} count 展示的数字,大于 overflowCount 时显示为 ${overflowCount}+,为0且show-zero为false时隐藏
 * @property {Boolean} is-dot 不展示数字,只有一个小点(默认false)
 * @property {Boolean} absolute 组件是否绝对定位,为true时,offset参数才有效(默认true)
 * @property {Number} overflow-count 展示封顶的数字值(默认99)
 * @property {String} type 使用预设的背景颜色(默认error)
 * @property {Boolean} show-zero 当数值为 0 时,是否展示 Badge(默认false)
 * @property {String} size Badge的尺寸,设为mini会得到小一号的Badge(默认default)
 * @property {Array} offset 设置badge的位置偏移,格式为 [x, y],也即设置的为top和right的值,单位rpx。absolute为true时有效(默认[20, 20])
 * @property {String|Number} font-size 字体大小,单位rpx(默认'24')
 * @property {String} color 字体颜色(默认var(--u-white-color))
 * @property {String} bg-color 背景颜色,优先级比type高,如设置,type参数会失效
 * @property {Boolean} is-center 组件中心点是否和父组件右上角重合,优先级比offset高,如设置,offset参数会失效(默认false)
 * @example <u-badge type="error" count="7"></u-badge>
 */
import { computed } from '@mizar/vue'
import { $u } from '../../runtime'
import { BadgeProps } from './types'

const props = defineProps(BadgeProps)

/**
 * 计算 badge 根节点的完整样式(并合并 customStyle)。
 * Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的 .u-badge /
 * .u-badge--bg--* / .u-badge-dot / .u-badge-mini 类匹配不到根节点,
 * 布局与背景全部内联,合并顺序与原 CSS 级联一致。
 */
const badgeStyle = computed(() => {
  const style: Record<string, any> = {
    display: 'flex',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    boxSizing: 'border-box',
    padding: `${$u.addUnit(4)} ${$u.addUnit(8)}`,
    borderRadius: $u.addUnit(100),
    zIndex: 9,
    // Lynx 无 static,非绝对定位时用 relative(不下发 top/right,效果等同 web static)
    position: props.absolute ? 'absolute' : 'relative',
  }
  if (props.isCenter) {
    // Y轴-50%,意味着badge向上移动了badge自身高度一半,X轴50%,意味着向右移动了自身宽度一半
    style.top = 0
    style.right = 0
    style.transform = 'translateY(-50%) translateX(50%)'
  } else if (props.absolute) {
    style.top = $u.addUnit((props.offset as number[])[0])
    style.right = $u.addUnit((props.offset as number[])[1])
    style.transform = 'translateY(0) translateX(0)'
  }
  // 主题背景色(对应原 .u-badge--bg--{type});bgColor 优先级比 type 高
  if (props.type) {
    style.backgroundColor = $u.config.color[props.type]
  }
  if (props.bgColor) {
    style.backgroundColor = props.bgColor
  }
  // 圆点模式(对应原 .u-badge-dot):16rpx 正圆,padding 归零
  if (props.isDot) {
    style.width = $u.addUnit(16)
    style.height = $u.addUnit(16)
    style.padding = '0'
    style.borderRadius = $u.addUnit(100)
  }
  // 如果尺寸为mini,后接上scale()
  if (props.size === 'mini') {
    style.transform = (style.transform || '') + ' scale(0.8)'
    style.transformOrigin = 'center center'
  }
  return $u.toStyle([style, props.customStyle])
})

/**
 * 数字文本样式(font-size / color 作用于内层 text)
 */
const textStyle = computed(() => ({
  color: props.color,
  fontSize: $u.addUnit(props.fontSize),
}))

/**
 * 计算显示的文本内容
 */
const showText = computed(() => {
  if (props.isDot) return ''
  if (Number(props.count) > props.overflowCount) return `${props.overflowCount}+`
  return props.count
})

/**
 * 是否显示组件:count 为 0 且 showZero 为 false 时不显示
 */
const show = computed(() => {
  if (Number(props.count) === 0 && props.showZero === false) return false
  return true
})
</script>

<template>
  <MzCompatView
    v-if="show"
    class="u-badge"
    :class="[
      isDot ? 'u-badge-dot' : '',
      size === 'mini' ? 'u-badge-mini' : '',
      type ? 'u-badge--bg--' + type : '',
      customClass,
    ]"
    :style="badgeStyle"
  >
    <MzCompatText v-if="!isDot" class="u-badge__text" :style="textStyle">{{ showText }}</MzCompatText>
  </MzCompatView>
</template>

<style scoped>
/* .u-badge / .u-badge--bg--* / .u-badge-dot / .u-badge-mini 根节点样式写在
   badgeStyle 内联样式里:Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped
   类样式对根节点不生效。保留类名,便于使用方在父作用域中覆盖样式。 */

/* line-height 在 Lynx 中对 view 不生效,移到内层 text 上 */
.u-badge__text {
  line-height: 24rpx;
  text-align: center;
}
</style>
