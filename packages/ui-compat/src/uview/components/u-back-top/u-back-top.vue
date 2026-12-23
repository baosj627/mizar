<script setup lang="ts">
import { useCompatRpxGeometry } from '../../../use-rpx-geometry.ts'
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * backTop 返回顶部 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 固定在页面右下角的返回顶部按钮,滚动距离超过阈值时淡入显示。
 * @tutorial https://uviewpro.cn/zh/components/backTop.html
 * @property {String} mode 按钮形状,circle-圆形,square-方形(默认circle)
 * @property {String} icon 自定义图标名(uView 内置图标)(默认arrow-upward)
 * @property {String} tips 按钮下方的提示文字(默认空)
 * @property {String | Number} duration 返回顶部的过渡时间,单位ms(默认100,Lynx 下不生效,见差异 2)
 * @property {String | Number} scroll-top 滚动容器的滚动距离,单位px,由使用方传入(默认0)
 * @property {String | Number} top 滚动超过多少距离时显示按钮,单位rpx(默认400)
 * @property {String | Number} bottom 按钮到底部的距离,单位rpx(默认200)
 * @property {String | Number} right 按钮到右边的距离,单位rpx(默认40)
 * @property {String | Number} z-index 按钮的层级(默认9)
 * @property {Object} icon-style 图标的样式,对象形式(默认{color:'var(--u-tips-color)',fontSize:'38rpx'})
 * @property {String | Object} custom-style 自定义根节点样式
 * @property {String} custom-class 自定义根节点样式类
 * @event {Function} click 【Lynx 新增】点击按钮时触发,由使用方自行把滚动容器滚回顶部(见差异 2)
 * @example <UBackTop :scroll-top="scrollTop" @click="toTop" />
 *
 * Lynx 适配(与 uview-pro 0.6.15 源码的差异清单):
 * 1. 【根节点样式内联】Lynx 中组件根元素挂的是父级作用域的 l-css-id,自身 scoped 的
 *    .u-back-top / .u-back-top--mode--* 对根节点一律不生效;因此 position:fixed、
 *    宽高 80rpx、bottom / right、背景色、圆角、z-index、opacity、transition
 *    全部内联进 rootStyle,customStyle 最后合并(允许使用方覆盖,例如演示页把
 *    position 改成 absolute 让按钮只贴在某个相对定位容器里);
 *    模板保留同名类便于父级作用域覆盖,scoped <style> 里不写根类规则。
 * 2. 【无 uni.pageScrollTo】Lynx 没有页面级滚动 API,也没有 onPageScroll 生命周期,
 *    因此组件不再自行滚动:点击时只对外 emit('click'),由使用方把自己的滚动容器
 *    滚回顶部(Lynx 的 <scroll-view> 用 ref.invoke({ method: 'scrollTo',
 *    params: { offset: 0, smooth: true } }).exec(),它没有 uni 的 scroll-top 属性,
 *    只有 initial-scroll-offset 这种"初始值"属性)。
 *    duration 这个 prop 一并保留但组件内部不使用(它原本是 pageScrollTo 的动画时长),
 *    使用方可自行读取后传给 scrollTo 的 smooth / 自定义动画。
 *    同理 scroll-top 也不再来自 onPageScroll,而是使用方从 scroll-view 的
 *    @scroll 事件里取 e.detail.scrollTop 后传入。
 * 3. 【rpx→px 阈值换算】源码用 uni.upx2px(top) 把阈值转成 px 再和 scrollTop 比较。
 *    Lynx 无该 API,改用当前栏普通 rpx 单位,按同一设计尺度换算触发阈值
 *    ——即本组件不依赖任何布局查询 / 平台 API 也能正常判断显隐。
 * 4. 【显隐状态】源码用 ref + watch(showBackTop) 改 opacity 与 uZIndex,首次渲染时
 *    watch 不触发,若挂载时 scrollTop 已经超过阈值,按钮会一直隐藏直到下一次滚动;
 *    此处改为直接由 computed 派生(等价于 watch + immediate),顺手修掉该瑕疵。
 *    过渡只用 transition(无 animation),因此无需向 src/uview/theme.css 追加 @keyframes。
 * 5. 【隐藏态不吃点击】源码隐藏时只有 opacity:0 + z-index:-1,节点仍在原位。
 *    此处额外下发 pointer-events:none / auto,避免透明按钮挡住下方内容的点击。
 * 6. 【icon-style 拆分】Lynx 的 <text> 不继承父 view 的 color / font-size,
 *    而 UIcon 的 custom-style 是作用在图标根 view 上的,写 color / fontSize 不会生效。
 *    故这里把 icon-style 里的 color 与 fontSize 拆出来转成 UIcon 的 color / size 属性
 *    (fontSize 写 'Nrpx' 或裸数值都按 rpx 语义走 $u.addUnit;写 px/vw/em 等原样透传),
 *    剩余的键仍原样传给 UIcon 的 custom-style。注意 iconStyle 里其余键若含 rpx 字符串,
 *    Lynx 内联样式不认 rpx,会被整条丢弃,请自行改用 px/vw。
 * 7. 【圆角取值】源码 circle 用 border-radius:10000rpx,内联换算后是 1333vw 这种极端值;
 *    此处按项目既有约定(u-button / u-tag 的 circle)改用 100rpx,对 80rpx 见方的
 *    按钮同样是正圆;square 仍为 8rpx,与源码一致。
 * 8. 【提示文字】源码的 tips 容器恒定渲染且 font-size:24rpx + transform:scale(0.8) +
 *    line-height:1(小程序有最小字号限制才这么写)。此处改为 tips 非空时才渲染,
 *    字号直接写 20rpx(≈24×0.8)不再用 transform,并且不写 line-height:1
 *    ——Lynx 下 line-height:1 会把中文字形上下切掉。文字颜色写在 text 自身的类上。
 * 9. 源码在 u-icon 上又绑了一次 @click="backToTop"(与根节点的 @tap 重复触发),
 *    此处只在根节点绑 @tap,保证一次点击只 emit 一次 click。
 * 10. 默认插槽语义是"自定义返回按钮的全部内容"(非纯文字),故不包 <text>;
 *    插槽内的文字请使用方自行用 <text> 包裹并显式指定颜色 / 字号。
 * 11. 源码 options(addGlobalClass / virtualHost / styleIsolation)为小程序配置,已去掉。
 */
import { computed, useSlots } from '@mizar/vue'
import { $u } from '../../runtime'
import { BackTopProps } from './types'
import UIcon from '../u-icon/u-icon.vue'

const props = defineProps(BackTopProps)

const emit = defineEmits<{
  (e: 'click'): void
}>()

const slots = useSlots()

const { toPx } = useCompatRpxGeometry()
/** icon-style 未指定 fontSize 时的图标字号(rpx),与源码默认值一致 */
const DEFAULT_ICON_SIZE = '38'
/** icon-style 未指定 color 时的图标颜色,与源码默认值一致 */
const DEFAULT_ICON_COLOR = 'var(--u-tips-color)'
/**
 * 是否显示返回顶部按钮:scrollTop 为滚动距离(px),
 * top 为阈值(rpx),换算成 px 后比较,与源码逻辑一致。
 */
const showBackTop = computed(() => {
  const scrolled = Number(props.scrollTop)
  const threshold = toPx(Number(props.top))
  if (!Number.isFinite(scrolled)) return false
  return scrolled > threshold
})

/** 不透明度:靠 transition 做淡入淡出(对应源码的 opacity ref) */
const opacity = computed(() => (showBackTop.value ? 1 : 0))

/** 层级:隐藏时沉到 -1,与源码一致(不用 v-if,否则没有过渡动画) */
const uZIndex = computed(() => (showBackTop.value ? Number(props.zIndex) : -1))

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 类匹配不到根节点,
 * 定位 / 尺寸 / 配色 / 圆角 / 层级 / 透明度必须全部内联在这里;
 * customStyle 最后合并,允许使用方覆盖(如把 position 改为 absolute)。
 */
const rootStyle = computed(() => {
  const style: Record<string, any> = {
    position: 'fixed',
    bottom: $u.addUnit(props.bottom),
    right: $u.addUnit(props.right),
    width: $u.addUnit(80),
    height: $u.addUnit(80),
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    ...(props.lightGlass ? {} : { backgroundColor: 'var(--u-divider-color)' }),
    borderRadius: props.mode === 'circle' ? $u.addUnit(100) : $u.addUnit(8),
    zIndex: String(uZIndex.value),
    opacity: String(opacity.value),
    transition: 'opacity 0.4s',
    // 隐藏态不拦截点击(源码没有,Lynx 下透明节点仍在原位,见差异 5)
    pointerEvents: showBackTop.value ? 'auto' : 'none',
  }
  return $u.toStyle([style, props.customStyle])
})

/** 默认箭头首次显示才创建，之后常驻以保留淡出。自定义内容和显式覆盖透明度的按钮仍直接渲染。 */
const renderDefaultContent = computed<boolean>(rendered =>
  rendered === true || rootStyle.value.opacity !== '0' || !!props.tips ||
  (props.icon !== 'arrow-up' && props.icon !== 'arrow-upward')
)

/** icon-style 规范化成对象(允许使用方传字符串形式的样式) */
const normalizedIconStyle = computed(() => $u.toStyle(props.iconStyle))

/** 从 icon-style 里拆出图标颜色,交给 UIcon 的 color 属性(见差异 6) */
const iconColor = computed(() => {
  const raw = normalizedIconStyle.value.color
  const v = raw === undefined || raw === null ? '' : String(raw).trim()
  return v === '' ? DEFAULT_ICON_COLOR : v
})

/**
 * 从 icon-style 里拆出字号,交给 UIcon 的 size 属性(见差异 6):
 * 'Nrpx' 与裸数值都按 rpx 语义(UIcon 内部走 $u.addUnit 换算),
 * 带 px / vw / em 等单位的字符串由 $u.addUnit 原样透传。
 */
const iconSize = computed(() => {
  const s = normalizedIconStyle.value
  const raw = s.fontSize !== undefined ? s.fontSize : s['font-size']
  const v = raw === undefined || raw === null ? '' : String(raw).trim()
  if (v === '') return DEFAULT_ICON_SIZE
  if (/rpx$/.test(v)) return v.replace(/rpx$/, '')
  return v
})

/** icon-style 中除 color / fontSize 外的其余键,仍原样下发到 UIcon 的根节点 */
const iconRestStyle = computed(() => {
  const s: Record<string, any> = { ...normalizedIconStyle.value }
  delete s.color
  delete s.fontSize
  delete s['font-size']
  return s
})

/**
 * 点击返回顶部按钮。
 * Lynx 无 uni.pageScrollTo,组件不自行滚动,只把事件抛给使用方(见差异 2)。
 * 隐藏态直接忽略点击:pointer-events 万一在某些 Lynx 版本上无效时,
 * 透明按钮也不会误触发 click(见差异 5)。
 */
function onClick() {
  if (!showBackTop.value) return
  emit('click')
}
</script>

<template>
  <MzCompatView
    class="u-back-top"
    :class="['u-back-top--mode--' + mode, lightGlass ? 'mz-glass-passive-light' : '', customClass]"
    :style="rootStyle"
    @tap="onClick"
  >
    <MzCompatView v-if="!slots.default && renderDefaultContent" class="u-back-top__content">
      <UIcon :name="icon" :color="iconColor" :size="iconSize" :custom-style="iconRestStyle" />
      <MzCompatText v-if="tips" class="u-back-top__content__tips">{{ tips }}</MzCompatText>
    </MzCompatView>
    <slot v-else-if="slots.default" />
  </MzCompatView>
</template>

<style scoped>
/* 根节点(.u-back-top / .u-back-top--mode--*)的全部样式已内联进 rootStyle:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效(写了也无效)。
   模板保留类名,便于使用方在父作用域中覆盖样式。
   过渡只用 transition(无 animation),无需向 src/uview/theme.css 追加 @keyframes。 */

.u-back-top__content {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

/* Lynx 的 <text> 不继承父 view 的 color/font-size,颜色与字号必须写在 text 自身上;
   不写 line-height:1(会竖切中文字形)。字号 20rpx ≈ 源码 24rpx × scale(0.8)。 */
.u-back-top__content__tips {
  font-size: 20rpx;
  color: var(--u-content-color);
}
</style>
