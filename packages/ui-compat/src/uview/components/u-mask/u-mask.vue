<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';

/**
 * mask 遮罩 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 创建一个遮罩层,用于强调特定的页面元素,并阻止用户对遮罩下层的内容进行操作,一般用于弹窗场景
 * @tutorial https://uviewpro.cn/zh/components/mask.html
 * @property {Boolean} show 是否显示遮罩(默认false)
 * @property {String | Number} z-index z-index层级(默认为空,取 uview 遮罩默认层级 10070)
 * @property {String | Object} custom-style 自定义样式,如 {background: 'rgba(0, 0, 0, 0.5)'}
 * @property {String} custom-class 自定义根节点类名
 * @property {String | Number} duration 动画时长,单位毫秒(默认300)
 * @property {Boolean} zoom 是否使用scale对遮罩进行缩放(默认true)
 * @property {Boolean} mask-click-able 遮罩是否可点击,为false时点击不会发送click事件(默认true)
 * @event {Function} click mask-click-able为true时,点击遮罩发送此事件
 * @example <UMask :show="show" @click="show = false" />
 *
 * 与 uview-pro 0.6.15 源码的差异(Lynx 适配):
 * 1. 【根节点样式内联】Lynx 中组件根元素挂的是父级作用域的 l-css-id,自身 scoped 的
 *    .u-mask / .u-mask-show / .u-mask-zoom 对根节点一律不生效;因此 position:fixed +
 *    四边 0、背景色、opacity、transition、transform 全部内联进 rootStyle,
 *    customStyle 最后合并(允许使用方覆盖背景等);模板保留同名类便于父级作用域覆盖。
 * 2. 【zoom 动画实现】源码用 watch(show) 写 zoomStyle.transform,并靠 .u-mask-zoom 类给
 *    初始 scale(1.2);Lynx 下根节点类不生效,改为 computed:显示态 scale(1,1)、
 *    隐藏态 scale(1.2,1.2),初始态同样由内联样式给出。副作用是修掉了源码的一个小瑕疵——
 *    源码 show 初始为 true 时 watch 不触发,首帧会停在 scale(1.2) 不回弹。
 *    过渡仍只用 transition(无 animation),因此无需向 theme.css 追加 @keyframes。
 * 3. 【z-index】项目 $u 未提供 zIndex 配置(libs/ 不归本组件改动),就地定义常量 10070,
 *    与 uview-pro libs/config/zIndex.ts 的 mask: 10070 及官方文档一致
 *    (源码 .vue 里的 JSDoc 写 1070 系笔误)。
 * 4. 【阻断滑动穿透】源码为 @touchmove.stop.prevent="() => {}";此处写 @touchmove.stop:
 *    Vue Lynx 的 .stop 会把事件注册成 Lynx 原生 catchEvent(在 JS 回调里手动调
 *    e.stopPropagation() 对 Lynx 无效,原生冒泡在回调执行前就已决定);
 *    .prevent 在 Lynx 中被接受但无实际作用(无浏览器默认行为),故省略。
 * 5. 源码根节点的 hover-stop-propagation 为 uni 专有属性,Lynx 不支持,已去掉;
 *    源码 options(virtualHost / styleIsolation / addGlobalClass)为小程序配置,已去掉。
 * 6. 根节点补 display:flex + flex-direction:column(Lynx 容器需显式声明 flex),
 *    插槽内容用 flex:1 或 height:100% 即可撑满遮罩后自行居中布局。
 * 7. 默认插槽是"遮罩之上的嵌入内容"语义(非纯文字),故不包 <text>;
 *    插槽内的文字请使用方自行用 <text> 包裹并显式指定颜色/字号
 *    (Lynx 的 <text> 不继承父 view 的 color/font-size)。
 * 8. 隐藏态与源码一致:靠 z-index:-1 沉底 + opacity:0,不从节点树移除,以保留淡出过渡。
 */
import { computed } from '@mizar/vue'
import { $u } from '../../runtime'
import { MaskProps } from './types'

const props = defineProps(MaskProps)

const emit = defineEmits<{
  (e: 'click'): void
}>()

/** uview 遮罩默认层级(对应源码 $u.zIndex.mask,本项目未含 zIndex 配置,就地定义) */
const Z_INDEX_MASK = 10070

/**
 * zoom 缩放动画:显示时 scale 回到 1(由 1.2 缩小进入),
 * 隐藏时回到 1.2(放大退出)。对应源码 watch(show) + .u-mask-zoom 初始类。
 */
const zoomTransform = computed(() => {
  if (!props.zoom) return ''
  return props.show ? 'scale(1, 1)' : 'scale(1.2, 1.2)'
})

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 类匹配不到根节点,
 * 全屏定位 / 背景 / 过渡 / 透明度 / 缩放必须全部内联在这里;
 * customStyle 最后合并,允许使用方覆盖(如自定义背景色)。
 */
const rootStyle = computed(() => {
  const style: Record<string, any> = {
    position: 'fixed',
    top: '0',
    left: '0',
    right: '0',
    bottom: '0',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    opacity: props.show ? '1' : '0',
    zIndex: props.show ? String(props.zIndex ? props.zIndex : Z_INDEX_MASK) : '-1',
    transition: `all ${Number(props.duration) / 1000}s ease-in-out`,
  }
  if (zoomTransform.value) style.transform = zoomTransform.value
  return $u.toStyle([style, props.customStyle])
})

/**
 * 遮罩点击事件:maskClickAble 为 true 时,点击遮罩发送 click 事件
 */
function click() {
  if (!props.maskClickAble) return
  emit('click')
}
</script>

<template>
  <MzCompatView
    class="u-mask"
    :class="[show ? 'u-mask-show' : '', zoom ? 'u-mask-zoom' : '', customClass]"
    :style="rootStyle"
    @tap="click"
    @touchmove.stop
  >
    <slot />
  </MzCompatView>
</template>

<style scoped>
/* .u-mask / .u-mask-show / .u-mask-zoom 的全部样式已内联进 rootStyle:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效(写了也无效)。
   模板保留类名,便于使用方在父作用域中覆盖样式。
   过渡只用 transition(无 animation),无需向 src/uview/theme.css 追加 @keyframes。 */
</style>
