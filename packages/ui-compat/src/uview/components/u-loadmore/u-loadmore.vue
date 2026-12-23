<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * loadmore 加载更多 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 此组件一般用于标识页面底部加载数据时的状态:加载前(可点击)、加载中(转圈)、
 *   没有更多(文字或粗点),文字两侧带短横线。
 * @tutorial https://uviewpro.cn/zh/components/loadMore.html
 * @property {String} status 组件状态,loadmore-加载前 / loading-加载中 / nomore-没有更多(默认loadmore)
 * @property {String} bg-color 组件背景颜色,在页面是非白色时会用到(默认transparent)
 * @property {Boolean} icon 加载中时是否显示图标(默认true)
 * @property {String} icon-type 加载中时的图标类型,circle-圆圈 / flower-花朵(默认circle)
 * @property {String} icon-color 加载中的动画图标的颜色(默认var(--u-light-color))
 * @property {Boolean} is-dot status 为 nomore 时,内容显示为一个"●"(默认false)
 * @property {String} color 字体颜色(默认var(--u-content-color))
 * @property {String} font-size 字体大小,单位rpx(默认28)
 * @property {Object} load-text 自定义显示的文字,形如 { loadmore, loading, nomore }
 * @property {String | Number} margin-top 到上一个相邻元素的距离,单位rpx(默认0)
 * @property {String | Number} margin-bottom 到下一个相邻元素的距离,单位rpx(默认0)
 * @property {String | Number} height 组件高度,单位rpx(默认auto)
 * @property {Boolean} line 【lynx-uview 新增】是否显示文字两侧的横线(默认true,与源码表现一致)
 * @property {String} line-color 【lynx-uview 新增】两侧横线的颜色(默认var(--u-divider-color),与源码硬编码值相同)
 * @property {String | Object} custom-style 自定义根节点样式
 * @property {String} custom-class 自定义根节点样式类
 * @event {Function} loadmore status 为 loadmore 时,点击组件文字会发出此事件
 * @example <ULoadmore :status="status" icon-type="flower" :load-text="loadText" @loadmore="onLoadmore" />
 *
 * Lynx 适配 / 与 uview-pro 0.6.15 源码的差异:
 * 1. 【根节点样式内联】Lynx 中组件根元素挂的是父级作用域的 l-css-id,自身 scoped 的
 *    .u-load-more-wrap 对根节点一律不生效;因此根节点的 display:flex / flex-direction /
 *    justify-content / align-items 以及 backgroundColor、marginTop、marginBottom、height
 *    全部内联进 rootStyle,customStyle 最后合并;模板保留同名类便于父级作用域覆盖,
 *    scoped <style> 里不写根类规则。
 * 2. 【rpx 换算】源码在 JS 里直接拼 `props.marginBottom + 'rpx'`、`props.fontSize + 'rpx'`,
 *    Lynx 的内联样式不认 rpx(整条声明会被丢弃),此处一律经 $u.addUnit() 换算为 vw;
 *    height 为 'auto' 时原样透传。JS 侧不出现手写的 'Nrpx' 字符串。
 * 3. 【文字必须包 text】源码把文案直接写在 <view class="u-line-1"> 里;Lynx 所有文字必须在
 *    <text> 中,且 <text> 不继承父 view 的 color/font-size,故 color/font-size 直接内联在
 *    <text> 上(loadTextStyle),@tap 也挂在该 <text> 上(与源码把点击挂在文字节点一致)。
 * 4. 【国际化】源码用 useLocale() 的 t('uLoadmore.*') 取默认文案;lynx-uview 暂无 i18n,
 *    与本库 u-empty / u-no-network 一致,在 types.ts 内置等价 zh-CN 常量 DEFAULT_LOAD_TEXT,
 *    再与 load-text 浅合并(load-text 优先),合并逻辑与源码完全相同。
 * 5. 【图标容器条件渲染】源码恒定渲染 .u-loadmore-icon-wrap(margin-right:8rpx),即使不在
 *    loading 态也会带来 8rpx 的横向偏移(文字因此略微右移、不再正中);此处改为仅在
 *    "status=loading 且 icon=true"时才渲染该容器,非加载态文字严格居中。
 * 6. 【dot 字号】源码 .u-dot-text { font-size: 28rpx } 与内联的 font-size 冲突,内联优先,
 *    该类实际从不生效(源码里是一段死样式)。此处保留类名不写规则,粗点字号同样跟随
 *    font-size prop —— 与源码的实际表现一致。
 * 7. 【横线】源码恒定渲染两条 <u-line color="var(--u-divider-color)" length="50">,不可关闭、
 *    颜色不可配;此处保持默认表现完全一致的前提下,新增 line / line-color 两个 prop
 *    (详见 types.ts 中的标注),便于深色背景下隐藏或改色。
 * 8. 源码 cricleStyle / flowerStyle 两个 computed 在模板中并未被引用(残留死代码),此处未移植;
 *    圆圈的配色由 ULoading 的 color prop 承担,花朵动画由 ULoading 内部的 CSS 辐条方案绘制。
 * 9. 源码的 options(addGlobalClass / virtualHost / styleIsolation)是小程序编译配置,已去掉;
 *    源码 scoped 里针对 MP 的 `u-line { flex: none }` 复位也不需要 —— 本库 ULine 已内联
 *    flex-shrink: 0,不存在被拉伸的问题。
 * 10. 本组件无 animation(转圈动画在 ULoading 内部),因此无需向 src/uview/theme.css 追加
 *    @keyframes;组件内也没有定时器,无需清理。
 * 11. 【无触底事件】源码文档示例配合 uni 的 onReachBottom 页面生命周期驱动 status;Lynx 无该
 *    生命周期,本组件只负责"展示状态 + 抛 loadmore 事件",何时切换 status 完全由使用方
 *    (scroll-view 的 @scrolltolower / 自行判断)决定 —— 这与源码组件本身的职责边界相同。
 */
import { computed } from '@mizar/vue'
import { $u } from '../../runtime'
import { DEFAULT_LOAD_TEXT, LOADMORE_DOT_TEXT, LoadmoreProps } from './types'
import ULine from '../u-line/u-line.vue'
import ULoading from '../u-loading/u-loading.vue'

const props = defineProps(LoadmoreProps)

const emit = defineEmits<{
  (e: 'loadmore'): void
}>()

/**
 * 根节点样式:行排 + 居中,以及背景色 / 上下外边距 / 高度。
 * Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的 .u-load-more-wrap 匹配不到根节点,
 * 所以布局与配色必须内联在这里;customStyle 放最后,保证使用方可覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: props.bgColor,
      marginTop: $u.addUnit(props.marginTop),
      marginBottom: $u.addUnit(props.marginBottom),
      height: props.height === 'auto' ? 'auto' : $u.addUnit(props.height),
    },
    props.customStyle,
  ]),
)

/** 是否处于"加载中且要显示图标"的状态(源码 u-loading 的 show 条件) */
const showIcon = computed(() => props.status === 'loading' && props.icon)

/** nomore 且 is-dot 时,内容退化为一个粗点 */
const isDotText = computed(() => props.status === 'nomore' && props.isDot === true)

/**
 * 文字样式。
 * 横线与文字已经由 flex 并列布局,不需要提层遮挡横线。
 * 文字保持 z-index:0,避免 Native 列表滚动时脱离滚动内容层。
 * color 与 font-size 必须写在 <text> 上 —— Lynx 的 <text> 不继承父 view 的字体样式。
 */
const loadTextStyle = computed(() => ({
  color: props.color,
  fontSize: $u.addUnit(props.fontSize),
  position: 'relative',
  zIndex: '0',
  backgroundColor: props.bgColor,
}))

/** 显示的提示文字:内置默认文案与 load-text 浅合并,load-text 优先(与源码一致) */
const showText = computed(() => {
  const loadText = { ...DEFAULT_LOAD_TEXT, ...props.loadText }
  if (props.status === 'loadmore') return loadText.loadmore
  if (props.status === 'loading') return loadText.loading
  if (isDotText.value) return LOADMORE_DOT_TEXT
  return loadText.nomore
})

/**
 * 只有在"加载更多"状态下才发送点击事件:
 * 内容不满一屏时无法触发底部触底事件,所以需要点击来触发。
 */
function loadMore() {
  if (props.status === 'loadmore') emit('loadmore')
}
</script>

<template>
  <MzCompatView class="u-load-more-wrap" :class="customClass" :style="rootStyle">
    <!-- 文字左侧横线 -->
    <ULine v-if="line" :color="lineColor" length="50" />

    <MzCompatView class="u-load-more-inner" :class="status === 'loadmore' || status === 'nomore' ? 'u-more' : ''">
      <!-- 加载中的动画图标 -->
      <MzCompatView v-if="showIcon" class="u-loadmore-icon-wrap">
        <ULoading
          class="u-loadmore-icon"
          :color="iconColor"
          :mode="iconType === 'circle' ? 'circle' : 'flower'"
          :show="true"
        />
      </MzCompatView>

      <!-- 提示文字;nomore + is-dot 时显示为一个粗点 -->
      <MzCompatText
        class="u-line-1"
        :class="isDotText ? 'u-dot-text' : 'u-more-text'"
        :style="loadTextStyle"
        @tap="loadMore"
      >{{ showText }}</MzCompatText>
    </MzCompatView>

    <!-- 文字右侧横线 -->
    <ULine v-if="line" :color="lineColor" length="50" />
  </MzCompatView>
</template>

<style scoped>
/* .u-load-more-wrap 根节点样式全部写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名,便于使用方在父作用域中覆盖样式。
   本组件无 animation,故不需要向 src/uview/theme.css 追加 @keyframes。 */

.u-load-more-inner {
  display: flex;
  flex-direction: row;
  justify-content: center;
  align-items: center;
  padding-left: 12rpx;
  padding-right: 12rpx;
}

/* loadmore / nomore 态:文字层需要定位上下文(文字自身 position:relative + z-index) */
.u-more {
  position: relative;
}

.u-loadmore-icon-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-right: 8rpx;
}

/* ULoading 的根节点挂的是本组件的 css-id,故这里的类能命中它;
   display 由 ULoading 自身内联给出,这里只补居中对齐 */
.u-loadmore-icon {
  align-items: center;
  justify-content: center;
}

/* 单行省略;.u-dot-text / .u-more-text 仅保留类名供外部覆盖,
   字号统一由 loadTextStyle 内联下发(与源码实际表现一致,见文件头差异说明 6) */
.u-line-1 {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
