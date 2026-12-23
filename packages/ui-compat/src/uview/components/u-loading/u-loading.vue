<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';

/**
 * loading 加载动画 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 此组件为一个小动画,目前用在 uView 的 loadmore 加载更多和 switch 开关等组件的正在加载状态场景。
 * @tutorial https://uviewpro.cn/zh/components/loading.html
 * Lynx 适配:
 * - circle 模式与源码一致:三边分割线色 + 左边活动色的圆环,@keyframes 旋转动画;
 * - flower 模式源码用 base64 SVG 背景图 + steps(12) 整体旋转,Lynx 不走背景图方案,
 *   改为 12 根辐条 (view) 各自做透明度渐变动画,用负 animation-delay 错开相位,
 *   并给每根辐条一个与相位匹配的静态 opacity 兜底,视觉效果等价(转动的菊花);
 * - color 在源码中仅对 circle 生效(flower 是固定灰阶图片),本移植版对 flower 辐条同样生效;
 * - 源码的 display:inline-flex / vertical-align:middle Lynx 不支持,改为 display:flex。
 * @property {String} mode 模式选择,circle 圆环 / flower 菊花(默认circle)
 * @property {String} color 动画活动区域的颜色(默认var(--u-light-color))
 * @property {String|Number} size 加载图标的大小,单位rpx(默认34)
 * @property {Boolean} show 是否显示动画(默认true)
 * @example <u-loading mode="circle"></u-loading>
 */
import { computed } from '@mizar/vue'
import { $u } from '../../runtime'
import { LoadingProps } from './types'

const props = defineProps(LoadingProps)

/** flower 模式辐条数量(与源码 SVG 的 12 根一致) */
const FLOWER_PETALS = 12

/**
 * 根节点样式:宽高 + circle 模式的圆环外观与旋转动画
 * (动态尺寸经 $u.addUnit 转换,不在 JS 里手写 rpx 字符串)。
 * Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的 .u-loading /
 * .u-loading-circle / .u-loading-flower 类匹配不到根节点,外观全部内联;
 * animation 按名字引用本组件 <style> 里的 @keyframes(keyframes 不受作用域限制)。
 */
const loadingStyle = computed(() => {
  const style: Record<string, any> = {
    display: 'flex',
    flexDirection: 'row',
    width: $u.addUnit(props.size),
    height: $u.addUnit(props.size),
  }
  if (props.mode === 'circle') {
    // 圆圈模式:三边为分割线色,左边为活动色
    const activeColor = props.color ? props.color : 'var(--u-light-color)'
    style.backgroundColor = 'transparent'
    style.borderRadius = '50%'
    style.borderWidth = '2px'
    style.borderStyle = 'solid'
    style.borderTopColor = 'var(--u-divider-color)'
    style.borderRightColor = 'var(--u-divider-color)'
    style.borderBottomColor = 'var(--u-divider-color)'
    style.borderLeftColor = activeColor
    style.animation = 'u-loading-circle-rotate 1s linear infinite'
  } else {
    // 菊花模式:辐条绝对定位的容器
    style.position = 'relative'
  }
  return style
})

/** flower 模式:第 i 根辐条的旋转角(i 从 1 开始,每根间隔 30 度) */
function petalStyle(i: number): Record<string, any> {
  return {
    transform: `rotate(${(i - 1) * 30}deg)`,
  }
}

/**
 * flower 模式:第 i 根辐条内部亮条的颜色/相位
 * 负 animation-delay 让 12 根辐条的透明度动画依次错开 1/12 周期,
 * 静态 opacity 与该相位一致,动画不生效时也能呈现渐变的菊花形态。
 */
function petalBarStyle(i: number): Record<string, any> {
  const phase = ((FLOWER_PETALS - (i - 1)) % FLOWER_PETALS) / FLOWER_PETALS
  const delay = ((i - 1) - FLOWER_PETALS) / FLOWER_PETALS
  return {
    backgroundColor: props.color ? props.color : 'var(--u-light-color)',
    opacity: String(Math.round((1 - 0.75 * phase) * 10000) / 10000),
    animationDelay: Math.round(delay * 10000) / 10000 + 's',
  }
}
</script>

<template>
  <MzCompatView
    v-if="show"
    class="u-loading"
    :class="[mode === 'circle' ? 'u-loading-circle' : 'u-loading-flower', customClass]"
    :style="$u.toStyle([loadingStyle, customStyle])"
  >
    <template v-if="mode === 'flower'">
      <MzCompatView
        v-for="i in FLOWER_PETALS"
        :key="i"
        class="u-loading-flower__petal"
        :style="petalStyle(i)"
      >
        <MzCompatView class="u-loading-flower__bar" :style="petalBarStyle(i)" />
      </MzCompatView>
    </template>
  </MzCompatView>
</template>

<style scoped>
/* .u-loading / .u-loading-circle / .u-loading-flower 根节点样式写在 loadingStyle
   内联样式里:Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点
   不生效。保留类名,便于使用方在父作用域中覆盖样式。 */

.u-loading-flower__petal {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: row;
}

.u-loading-flower__bar {
  /* 几何比例取自源码 SVG(viewBox 100):条宽 7、高 20、起点 y=10、x=46.5 */
  position: absolute;
  top: 10%;
  left: 46.5%;
  width: 7%;
  height: 20%;
  border-radius: 3rpx;
  animation: u-loading-flower-fade 1s linear infinite;
}

/* 圆环旋转 @keyframes u-loading-circle-rotate 定义在全局 theme.css:
   根节点 animation 走内联样式,scoped 内的 keyframes 在 Web 端按 css-id
   隔离,内联引用解析不到,必须全局注册。 */

@keyframes u-loading-flower-fade {
  0% {
    opacity: 1;
  }
  100% {
    opacity: 0.25;
  }
}
</style>
