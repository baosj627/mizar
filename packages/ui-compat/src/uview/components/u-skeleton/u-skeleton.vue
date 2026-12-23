<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * skeleton 骨架屏 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 骨架屏一般用于页面在请求远程数据尚未完成时,页面用灰色块预显示本来的页面结构,给用户更好的体验。
 * @tutorial https://uviewpro.cn/zh/components/skeleton.html
 * @property {Boolean} loading 是否显示骨架占位图,设置为false将会展示子组件内容(默认true)
 * @property {Boolean} animate 是否开启动画效果(默认true)
 * @property {String | Number} rows 段落占位图行数(默认0)
 * @property {String | Number | Array} rows-width 段落占位图宽度,支持百分比/数值(rpx)/带单位字符串/数组(默认'100%')
 * @property {String | Number | Array} rows-height 段落占位图高度,支持数组,不支持百分比,单位rpx(默认36,源码18px)
 * @property {Boolean} title 是否展示标题占位图(默认true)
 * @property {String | Number} title-width 标题的宽度(默认'50%')
 * @property {String | Number} title-height 标题的高度,单位rpx(默认36,源码18px)
 * @property {Boolean} avatar 是否展示头像占位图(默认false)
 * @property {String | Number} avatar-size 头像占位图大小,单位rpx(默认64,源码32px)
 * @property {String} avatar-shape 头像占位图形状,circle-圆形,square-方形(默认'circle')
 * @property {String} bg-color 【Lynx 新增】骨架块底色(默认'#f1f2f4',即源码硬编码值)
 * @property {String} el-color 【Lynx 新增】animate 扫光高亮色(默认'#e6e6e6',即源码渐变中间色)
 * @property {String | Object} custom-style 自定义根节点样式
 * @property {String} custom-class 自定义根节点类名
 * @example <USkeleton :rows="3" title loading />
 *
 * 与 uview-pro 0.6.15 源码的差异(Lynx 适配):
 * 1. 【根节点样式内联】Lynx 中组件根元素挂的是父级作用域的 l-css-id,自身 scoped 的
 *    .u-skeleton 规则对根节点一律不生效;因此 display:flex + flex-direction:column +
 *    width:100% 全部内联进 rootStyle,customStyle 最后合并;模板保留类名便于父级覆盖。
 *    源码根节点为 flex:1(nvue 语义),Lynx 下改为 width:100%,避免在 flex 列容器/
 *    scroll-view 里被拉伸成整屏高;需要撑满时使用方通过 custom-style 传 flex:1 即可。
 * 2. 【去掉全部布局查询】源码为了兼容 nvue(weex 不支持百分比)用
 *    $u.getRect('.u-skeleton__wrapper__content') / dom.getComponentRect 量内容区宽度,
 *    再把 '50%' 之类的百分比手动换算成 px。Lynx 的布局引擎原生支持百分比宽度
 *    (同 u-line-progress 内联 width:'70%' 的用法),故百分比直接透传,
 *    组件完全不依赖 boundingClientRect —— 也就不需要任何测量兜底 prop,
 *    源码的 width ref / getComponentWidth / watch(loading) / $u.sleep 一并删除。
 * 3. 【尺寸单位】源码数值默认单位是 px($u.addUnit(v,'px')),本库统一 rpx 语义
 *    (JS 侧经 $u.addUnit 转 vw)。因此 rows-height / title-height 默认 18 -> 36,
 *    avatar-size 默认 32 -> 64(见 types.ts 文件头「差异 A」),视觉与源码等价且随屏缩放。
 * 4. 【动画实现】源码 H5 端靠 background-size:400% + @keyframes 位移 background-position
 *    做扫光,nvue 端则退化为 animation 模块的 opacity 1<->0.5 呼吸。Lynx 对
 *    background-position 动画支持不确定,这里改为「块内叠一层渐变高亮条 + transform
 *    位移」:骨架块 overflow:hidden,内部绝对定位一层
 *    linear-gradient(90deg, bgColor, elColor, bgColor) 的浮层,从 translateX(-100%)
 *    扫到 translateX(100%)。transform 动画是 Lynx 的一等公民,原生端与 Web 端都稳。
 *    时长 1.8s / ease / infinite 与源码保持一致。
 * 5. 【keyframes 位置】浮层的 animation 走内联样式(渐变色依赖 props,必须内联),
 *    而 scoped <style> 内的 @keyframes 名编译后会带 css-id hash,内联 animation-name
 *    解析不到,故 @keyframes u-skeleton-shimmer 追加在全局 src/uview/theme.css 末尾。
 * 6. 【伪元素/行间距】源码注释里提到 weex 不支持伪类,已用 marginTop 逐行下发;
 *    本移植沿用同一套规则(无 title 时首行 0,有 title 时首行 20px、其余 12px),
 *    换算为 rpx 即 0 / 40rpx / 24rpx。
 * 7. 【圆角】源码 circle 头像 border-radius:100px、square 4px、段落块 3px。
 *    circle 沿用本库 u-avatar 的写法 '500px'(远大于半宽,渲染即正圆);
 *    square 与段落块的 4px / 3px 换算成 8rpx / 6rpx,经 $u.addUnit 下发。
 * 8. 【默认插槽】loading 为 false 时渲染默认插槽,语义是"真实页面内容"而非纯文字,
 *    故不套 <text>(同 u-mask);插槽内的文字请使用方自行用 <text> 包裹并显式指定
 *    颜色/字号(Lynx 的 <text> 不继承父 view 的 color/font-size)。
 * 9. 源码 options(virtualHost / styleIsolation / addGlobalClass)为小程序配置,已去掉;
 *    组件无定时器、无事件监听,故无需 onUnmounted 清理。
 * 10. rowsHeight 传百分比时,与源码一致在控制台报错(Lynx 下父容器没有确定高度,
 *    百分比高度同样无意义)。
 */
import { computed } from '@mizar/vue'
import { $u } from '../../runtime'
import { SkeletonProps, skeletonDefaults } from './types'

const props = defineProps(SkeletonProps)

/** 头像与内容区之间的间距,源码 15px */
const AVATAR_GAP_RPX = 30
/** 有 title 时首行段落的上间距,源码 20px */
const FIRST_ROW_GAP_RPX = 40
/** 其余段落之间的上间距,源码 12px */
const ROW_GAP_RPX = 24
/** 段落 / 标题占位块圆角,源码 3px */
const BLOCK_RADIUS_RPX = 6
/** square 头像圆角,源码 4px */
const AVATAR_SQUARE_RADIUS_RPX = 8
/** circle 头像圆角:远大于半宽即渲染为正圆(与本库 u-avatar 写法一致) */
const AVATAR_CIRCLE_RADIUS = '500px'
/** 扫光动画:@keyframes 定义在全局 src/uview/theme.css,时长/缓动与源码一致 */
const SHIMMER_ANIMATION = 'u-skeleton-shimmer 1.8s ease infinite'

/**
 * 尺寸值转 CSS:
 * - 百分比 '50%' 原样透传(Lynx 原生支持百分比宽度,无需像 nvue 那样量宽度换算)
 * - 纯数值按 rpx 语义经 $u.addUnit 转 vw
 * - 其余带单位字符串('40px' / '10vw')由 $u.addUnit 原样返回
 */
function toSize(value?: string | number): string {
  return $u.addUnit(value as string | number)
}

/** 是否为百分比写法 */
function isPercent(value: unknown): boolean {
  return /%$/.test(String(value))
}

/** 骨架块的公共内联样式(底色由 bgColor 下发,scoped 类只负责布局) */
const blockBaseStyle = computed<Record<string, any>>(() => ({
  backgroundColor: props.bgColor,
}))

/**
 * 扫光浮层的公共样式:一条 bgColor -> elColor -> bgColor 的横向渐变,
 * 由 transform 位移扫过骨架块(块本身 overflow:hidden 负责裁剪)。
 * animation 必须内联(渐变色依赖 props),故 keyframes 在全局 theme.css。
 */
const shimmerBaseStyle = computed<Record<string, any>>(() => ({
  backgroundImage: `linear-gradient(90deg, ${props.bgColor} 0%, ${props.elColor} 50%, ${props.bgColor} 100%)`,
  animation: SHIMMER_ANIMATION,
}))

/** 头像占位块的圆角:square 用 8rpx(源码 4px),circle 用远大于半宽的定值 */
const avatarRadius = computed(() =>
  props.avatarShape === 'square' ? $u.addUnit(AVATAR_SQUARE_RADIUS_RPX) : AVATAR_CIRCLE_RADIUS,
)

/**
 * 浮层自带与所在骨架块相同的圆角:部分宿主的 overflow:hidden 不裁剪圆角,
 * 不补这一下会在圆角处露出直角的扫光
 */
const avatarShimmerStyle = computed<Record<string, any>>(() => ({
  ...shimmerBaseStyle.value,
  borderRadius: avatarRadius.value,
}))

/** 标题 / 段落占位块共用的浮层样式(两者圆角相同) */
const blockShimmerStyle = computed<Record<string, any>>(() => ({
  ...shimmerBaseStyle.value,
  borderRadius: $u.addUnit(BLOCK_RADIUS_RPX),
}))

/** 头像占位块样式(宽高相等 + 形状圆角 + 右侧间距) */
const avatarStyle = computed<Record<string, any>>(() => ({
  ...blockBaseStyle.value,
  width: toSize(props.avatarSize),
  height: toSize(props.avatarSize),
  borderRadius: avatarRadius.value,
  marginRight: $u.addUnit(AVATAR_GAP_RPX),
}))

/** 标题占位块样式 */
const titleStyle = computed<Record<string, any>>(() => ({
  ...blockBaseStyle.value,
  width: toSize(props.titleWidth),
  height: toSize(props.titleHeight),
  borderRadius: $u.addUnit(BLOCK_RADIUS_RPX),
}))

/**
 * 段落占位块列表,取值规则与源码 rowsArray 完全一致:
 * - rowsWidth 为数组时按下标取,越界回落(最后一行 70%,其余 100%)
 * - rowsWidth 非数组时,最后一行固定 70%,其余用 rowsWidth
 * - rowsHeight 为数组时按下标取,越界回落到默认高度
 * - 首行上间距:无 title 为 0,有 title 为 40rpx(源码 20px),其余行 24rpx(源码 12px)
 */
const rowsArray = computed<Array<Record<string, any>>>(() => {
  // 与源码一致:高度不支持百分比(父容器没有确定高度,百分比高度无意义)
  if (isPercent(props.rowsHeight)) console.error('rowsHeight参数不支持百分比单位')

  const list: Array<Record<string, any>> = []
  const count = Number(props.rows) || 0
  const widthIsArray = Array.isArray(props.rowsWidth)
  const heightIsArray = Array.isArray(props.rowsHeight)

  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1
    // 需要预防超出数组边界的情况
    const rowWidth = widthIsArray
      ? (props.rowsWidth as Array<string | number>)[i] || (isLast ? '70%' : '100%')
      : isLast
        ? '70%'
        : (props.rowsWidth as string | number)
    const rowHeight = heightIsArray
      ? (props.rowsHeight as Array<string | number>)[i] || skeletonDefaults.rowsHeight
      : (props.rowsHeight as string | number)

    list.push({
      ...blockBaseStyle.value,
      width: toSize(rowWidth),
      height: toSize(rowHeight),
      borderRadius: $u.addUnit(BLOCK_RADIUS_RPX),
      marginTop:
        !props.title && i === 0
          ? '0'
          : props.title && i === 0
            ? $u.addUnit(FIRST_ROW_GAP_RPX)
            : $u.addUnit(ROW_GAP_RPX),
    })
  }
  return list
})

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的 .u-skeleton
 * 匹配不到根节点,布局必须内联;customStyle 放最后,允许使用方覆盖
 * (例如传 { flex: 1 } 还原源码的 flex:1 行为)。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'column',
      width: '100%',
    },
    props.customStyle,
  ]),
)
</script>

<template>
  <MzCompatView class="u-skeleton" :class="customClass" :style="rootStyle">
    <MzCompatView v-if="loading" class="u-skeleton__wrapper">
      <!-- 头像占位块 -->
      <MzCompatView
        v-if="avatar"
        class="u-skeleton__block u-skeleton__wrapper__avatar"
        :class="`u-skeleton__wrapper__avatar--${avatarShape}`"
        :style="avatarStyle"
      >
        <MzCompatView v-if="animate" class="u-skeleton__shimmer" :style="avatarShimmerStyle" />
      </MzCompatView>

      <MzCompatView class="u-skeleton__wrapper__content">
        <!-- 标题占位块 -->
        <MzCompatView
          v-if="title"
          class="u-skeleton__block u-skeleton__wrapper__content__title"
          :style="titleStyle"
        >
          <MzCompatView v-if="animate" class="u-skeleton__shimmer" :style="blockShimmerStyle" />
        </MzCompatView>

        <!-- 段落占位块 -->
        <MzCompatView
          v-for="(item, index) in rowsArray"
          :key="index"
          class="u-skeleton__block u-skeleton__wrapper__content__rows"
          :style="item"
        >
          <MzCompatView v-if="animate" class="u-skeleton__shimmer" :style="blockShimmerStyle" />
        </MzCompatView>
      </MzCompatView>
    </MzCompatView>

    <!-- loading 为 false 时展示真实内容(非纯文字语义,故不套 <MzCompatText>) -->
    <slot v-else />
  </MzCompatView>
</template>

<style scoped>
/* .u-skeleton 根节点样式已内联进 rootStyle:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效(写了也无效)。
   模板保留类名,便于使用方在父作用域中覆盖样式。 */

.u-skeleton__wrapper {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  width: 100%;
}

.u-skeleton__wrapper__content {
  display: flex;
  flex-direction: column;
  flex: 1;
  /* 头像存在时,内容区不能被百分比宽度的子块撑破 */
  min-width: 0;
}

/* 骨架块:底色 / 尺寸 / 圆角由内联样式下发,这里只管布局与裁剪。
   overflow:hidden 用于裁掉扫光浮层(Lynx 默认即 hidden,显式声明以防宿主差异)。 */
.u-skeleton__block {
  display: flex;
  flex-direction: row;
  position: relative;
  overflow: hidden;
  flex-shrink: 0;
}

/* 扫光浮层:渐变与 animation 由内联样式下发,
   @keyframes u-skeleton-shimmer 注册在全局 src/uview/theme.css —— scoped <style>
   内的 keyframes 名编译后会带 css-id hash,内联 animation-name 解析不到。 */
.u-skeleton__shimmer {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}
</style>
