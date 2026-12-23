<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatScroll from '../../../primitives/MzCompatScroll.vue';
import { MzRootPortal } from '@mizar/ui';

/**
 * popup 弹出层 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 弹出层容器,用于展示弹窗、信息提示等内容,支持上、下、左、右和中部弹出。
 *   组件只提供容器,内部内容由用户自定义。本组件是 modal / action-sheet / dropdown /
 *   loading-popup 等弹出类组件的地基。
 * @tutorial https://uviewpro.cn/zh/components/popup.html
 * @property {String} mode 弹出方向,left|right|top|bottom|center,另有 inline 直接插入页面(默认left)
 * @property {Boolean} mask 是否显示遮罩(默认true)
 * @property {String | Number} length mode=left|right 时为宽度,mode=top|bottom 时为高度;
 *   数值按 rpx,也可为 "auto" / 百分比(默认auto)
 * @property {Boolean} zoom 是否开启缩放动画,只在 mode=center 时有效(默认true)
 * @property {Boolean} safe-area-inset-bottom 是否开启底部安全区适配(默认false,Lynx 下恒为 0,见下方差异说明)
 * @property {Boolean} mask-close-able 点击遮罩是否可以关闭弹出层(默认true)
 * @property {String | Object} custom-style 自定义根节点样式
 * @property {String} custom-class 自定义根节点样式类
 * @property {String | Number} negative-top 中部弹出时,往上偏移的值
 * @property {String | Number} border-radius 弹窗圆角值,单位rpx,只作用于贴边方向的内侧两角(默认0)
 * @property {String | Number} z-index 兼容旧参数；跨弹层顺序由 Mizar 根弹层统一管理
 * @property {Boolean} closeable 是否显示关闭图标(默认false)
 * @property {String} close-icon 关闭图标的名称,只能 uView 的内置图标(默认close)
 * @property {String} close-icon-pos 关闭图标位置,top-left|top-right|bottom-left|bottom-right(默认top-right)
 * @property {String} close-icon-color 关闭图标的颜色(默认var(--u-tips-color))
 * @property {String | Number} close-icon-size 关闭图标的大小,单位rpx(默认30)
 * @property {String} width 弹窗宽度,优先级高于 length(mode=left|center|right 有效)
 * @property {String} height 弹窗高度,优先级高于 length(mode=top|center|bottom 有效)
 * @property {Object} mask-custom-style 遮罩自定义样式
 * @property {String | Number} duration 动画时长,单位ms(默认进入250，退出190)
 * @property {Boolean} popup 内部参数,为 false 时不回写 v-model(供 picker/actionSheet 等组件套用)
 * @event {Function} open 弹出层打开(展开动画开始后触发)
 * @event {Function} close 弹出层收起(收起动画结束、节点移除时触发)
 * @example <UPopup v-model="show" mode="bottom"><view>出淤泥而不染</view></UPopup>
 *
 * Lynx 适配 / 与 uview-pro 0.6.15 源码的差异:
 * 1. 【根节点样式内联】Lynx 中组件根元素挂的是父级作用域的 l-css-id,自身 scoped 的
 *    .u-drawer / .u-popup-inline 对根节点一律不生效;因此根节点的 position:absolute、四边 0、
 *    display:flex、z-index 全部内联进 rootStyle / inlineStyle,customStyle 最后合并;
 *    模板保留同名类便于父级作用域覆盖,scoped <style> 里不写根类规则。
 * 2. 【内容层也内联】按项目约定,内容层(.u-drawer-content)与居中盒子(.u-mode-center-box)的
 *    定位 / 尺寸 / 位移 / 过渡也全部走 computed 内联样式(contentStyle / centerStyle),
 *    这样五个方向的差异只有一份来源;源码里靠 .u-drawer-left/-top/... 等类下发的定位一并内联。
 *    根、遮罩和内容均在 Portal surface 内 absolute 定位；不能使用 fixed 脱离根弹层，
 *    否则原生显示层与命中层可能不一致，surface 会拦住看得见的按钮。
 * 3. 【过渡】源码是 transition: all Xs linear,此处收窄为 transform + opacity 两项
 *    (弹层动画只用得到这两个属性;transition:all 会把 width/height/border-radius 的
 *    动态变更也一起做过渡,在 Lynx 上开销更大且容易抖动)。
 *    动画只用 transition、没有 animation,因此无需向 src/uview/theme.css 追加 @keyframes。
 * 4. 【打开时序】首次挂载等待一帧提交隐藏态；退场中重开直接切换目标，不重置进度。
 * 5. 【rpx 换算】源码 getUnitValue 对裸数值直接拼 'Nrpx',对已带 rpx 的字符串原样返回;
 *    Lynx 的内联样式不认 rpx(会被整条丢弃),故本移植版的 getUnitValue 会把裸数值与
 *    'Nrpx' 一并交给 $u.addUnit() 换算成 vw,px/%/vw/vh/auto 等原样透传。
 *    border-radius / negative-top 也一律走 getUnitValue,JS 里不出现手写 'Nrpx' 字符串。
 * 6. 【safe-area-inset-bottom】Lynx 无安全区 API(无 env()/constant(),也无 uni 的
 *    safeAreaInsets),该 prop 保留,开启时仅下发 padding-bottom: 0px(即不生效),
 *    等真机有安全区能力后把这里换成实际值即可。
 * 7. 【滚动容器】源码内容区恒定包一层 <scroll-view :scroll-y="true"> 且高宽 100%。
 *    Lynx 的 scroll-view 需要确定高度才能滚动,而 length 默认是 'auto'(由内容撑开),
 *    在 auto 高度容器里套满高 scroll-view 会塌陷;故改为:内容区尺寸确定时
 *    (left/right 恒定、top/bottom/center 传了 height 或非 auto 的 length)才用
 *    <scroll-view scroll-orientation="vertical" flex:1>,否则退化为普通 <view> 由内容撑开。
 *    Lynx 的 scroll-view 用 scroll-orientation 而非 uni 的 scroll-y。
 * 8. 【事件修饰符】源码 @touchmove.stop.prevent / @tap.stop.prevent,此处写 @touchmove.stop /
 *    @tap.stop:Vue Lynx 的 .stop 会注册成 Lynx 原生 catchEvent(在回调里手动调
 *    stopPropagation 对 Lynx 无效),.prevent 在 Lynx 中无实际作用(无浏览器默认行为)。
 * 9. 源码根节点的 hover-stop-propagation 为 uni 专有属性,已去掉;
 *    源码 options(addGlobalClass / virtualHost / styleIsolation)为小程序配置,已去掉。
 * 10. 【根弹层】弹窗使用 MzRootPortal，与 MzArea 等公共组件共享打开顺序。
 *    旧 zIndex 参数仍可传入，但不再竞争页面全局层级；根/遮罩/内容仅用本层的 0/1/2。
 *    inline 模式保持原位；打开子选择器不会隐藏或重建父弹框内容。
 * 14. 【点遮罩关闭】iOS 设备实测:UMask 的 tap 不触发(点空白关不掉),而 mask-close-able 默认为
 *    true。故根容器 .u-drawer 补一个 tap 兜底关闭,内容层改用 @tap.stop(Lynx catchEvent)截住
 *    自身及子节点的 tap,不再冒泡到根容器;center 模式内容层本就铺满且自带关闭逻辑,行为不变。
 * 11. show 这个 prop 源码里只在 types.ts 声明、.vue 中并未使用(显示与否只由 v-model 决定),
 *    此处保留同名 prop 以对齐 API,同样不参与逻辑。
 * 12. 定时器拆成 openTimer / closeTimer,每次状态切换先 clearTimers 再排新的,并在 onUnmounted
 *    中统一清理(源码共用一个 timer、既不清理也不互斥,快速"关了立刻再开"时残留的关闭定时器
 *    会把刚打开的弹层又隐藏掉)。
 * 13. 默认插槽是"弹层内嵌入的任意内容"语义(非纯文字),故不包 <text>;
 *    插槽内的文字请使用方自行用 <text> 包裹并显式指定颜色/字号
 *    (Lynx 的 <text> 不继承父 view 的 color/font-size)。
 */
import { computed, onMounted, onUnmounted, ref, watch } from '@mizar/vue'
import { useLightMotion, useReducedMotion } from '../../../../../ui/src/motion-preference.ts'
import { popupMotion } from '../../../../../ui/src/surface-motion.ts'
import { $u } from '../../runtime'
import { PopupProps } from './types'
import UIcon from '../u-icon/u-icon.vue'
import UMask from '../u-mask/u-mask.vue'

const props = defineProps(PopupProps)

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'open'): void
  (e: 'close'): void
  (e: 'unavailable', error: unknown): void
}>()

/** 节点是否渲染(关闭动画播完后才移除,对应源码 visibleSync) */
const visibleSync = ref(false)
/** 是否处于"展开态"(驱动 transform / opacity 过渡,对应源码 showDrawer) */
const showDrawer = ref(false)
const reduced = useReducedMotion()
const light = useLightMotion()
const motion = computed(() => popupMotion(showDrawer.value, reduced.value || light.value, props.duration))
/** modelValue 的变化是发生在内部还是外部(源码同名标记,避免 close 事件触发两次) */
const closeFromInner = ref(false)

/** 展开动画的启动定时器(节点插入后再改 transform,过渡才生效) */
let openTimer: ReturnType<typeof setTimeout> | null = null
/** 收起动画结束后移除节点的定时器 */
let closeTimer: ReturnType<typeof setTimeout> | null = null

/** Custom presentation styles cannot escape the managed portal layer. */
function localLayerStyle(style: Record<string, any>, layer: number) {
  const next = { ...style }
  delete next['z-index']
  next.zIndex = String(layer)
  return next
}
const maskStyle = computed(() => localLayerStyle({
  transition: `opacity ${motion.value.maskDuration}ms ease-out`,
  ...$u.toStyle(props.maskCustomStyle), position: 'absolute',
}, 1))

/**
 * 判断传入的值是否带单位:
 * - auto / px / % / vw / vh / rem / em 原样透传;
 * - 裸数值与 'Nrpx' 统一按 rpx 语义交给 $u.addUnit 换算为 vw
 *   (Lynx 内联样式不认 rpx,写了整条声明会被丢弃)。
 */
function getUnitValue(val: string | number): string {
  const v = String(val === undefined || val === null ? '' : val).trim()
  if (v === '') return ''
  if (v === 'auto') return 'auto'
  // rpx 结尾要先于 px 判断(rpx 也以 px 结尾)
  if (/rpx$/.test(v)) return $u.addUnit(v.replace(/rpx$/, ''))
  if (/(%|px|vw|vh|rem|em)$/.test(v)) return v
  return $u.addUnit(v)
}

/**
 * 内容区尺寸是否确定 —— 决定要不要套 scroll-view。
 * Lynx 的 scroll-view 必须有确定高度才能滚动,套在 auto 高度容器里会塌陷。
 */
const useScrollView = computed(() => {
  const mode = props.mode
  // 左右抽屉恒定满屏高,高度总是确定的
  if (mode === 'left' || mode === 'right') return true
  if (mode === 'center') return !!props.height
  if (mode === 'top' || mode === 'bottom') {
    if (props.height) return true
    return !!props.length && String(props.length) !== 'auto'
  }
  return false
})

/**
 * inline 模式的根节点样式(直接插入页面,不弹出、不带遮罩)。
 * 根节点样式必须内联:Lynx 中组件根元素属于父级 CSS 作用域。
 */
const inlineStyle = computed(() => {
  const style: Record<string, any> = {
    display: 'flex',
    flexDirection: 'column',
    position: 'relative',
    backgroundColor: 'var(--u-bg-white)',
  }
  if (props.width) style.width = getUnitValue(props.width)
  if (props.height) style.height = getUnitValue(props.height)
  if (props.borderRadius) {
    style.borderRadius = getUnitValue(props.borderRadius)
    // 不加圆角可能无效(内容会溢出圆角)
    style.overflow = 'hidden'
  }
  return $u.toStyle([style, props.customStyle])
})

/**
 * 弹窗模式铺满所属 Portal surface，遮罩和内容保留在同一个原生命中子树中。
 */
const rootStyle = computed(() => {
  const style: Record<string, any> = {
    position: 'absolute',
    top: '0',
    left: '0',
    right: '0',
    bottom: '0',
    display: 'flex',
    flexDirection: 'column',
    zIndex: '0',
  }
  return localLayerStyle({ ...$u.toStyle([style, props.customStyle]), position: 'absolute' }, 0)
})

/**
 * 内容层样式:按 mode 决定贴边方向、尺寸与位移。
 * 隐藏态用 transform 位移出屏(center 用 opacity + scale),展开态归位,靠 transition 过渡。
 */
const contentStyle = computed(() => {
  const mode = props.mode
  const style: Record<string, any> = {
    position: 'absolute',
    display: 'flex',
    flexDirection: 'column',
    zIndex: '2',
  }

  if (mode === 'left' || mode === 'right') {
    style.top = '0'
    style.bottom = '0'
    if (mode === 'left') style.left = '0'
    else style.right = '0'
    style.width = getUnitValue(props.width ? props.width : props.length)
    style.height = '100%'
    style.backgroundColor = 'var(--u-bg-white)'
    style.transform = showDrawer.value
      ? 'translate3D(0, 0, 0)'
      : `translate3D(${mode === 'left' ? '-100%' : '100%'}, 0, 0)`
  } else if (mode === 'top' || mode === 'bottom') {
    style.left = '0'
    style.right = '0'
    if (mode === 'top') style.top = '0'
    else style.bottom = '0'
    style.width = '100%'
    style.height = getUnitValue(props.height ? props.height : props.length)
    style.backgroundColor = 'var(--u-bg-white)'
    style.transform = showDrawer.value
      ? 'translate3D(0, 0, 0)'
      : `translate3D(0, ${mode === 'top' ? '-100%' : '100%'}, 0)`
  } else {
    // center:内容层本身是铺满视口的居中容器(无背景色,白底在 .u-mode-center-box 上)
    style.top = '0'
    style.left = '0'
    style.right = '0'
    style.bottom = '0'
    style.alignItems = 'center'
    style.justifyContent = 'center'
    style.opacity = showDrawer.value ? '1' : '0'
    style.transform = props.zoom && !showDrawer.value ? 'scale(.965)' : 'scale(1)'
  }

  // 圆角:只作用于贴边方向的内侧两角(center 的圆角在 centerStyle 上)
  if (props.borderRadius && mode !== 'center') {
    const r = getUnitValue(props.borderRadius)
    if (mode === 'left') style.borderRadius = `0 ${r} ${r} 0`
    else if (mode === 'right') style.borderRadius = `${r} 0 0 ${r}`
    else if (mode === 'top') style.borderRadius = `0 0 ${r} ${r}`
    else if (mode === 'bottom') style.borderRadius = `${r} ${r} 0 0`
    // 不加可能圆角无效(子节点溢出圆角)
    style.overflow = 'hidden'
  }

  // 底部安全区:Lynx 无安全区 API,退化为固定 0(prop 保留,见文件头差异说明 6)
  if (props.safeAreaInsetBottom) style.paddingBottom = '0px'

  style.transitionProperty = mode === 'center' ? 'transform, opacity' : 'transform'
  style.transitionDuration = motion.value.duration + 'ms'
  style.transitionTimingFunction = motion.value.easing
  return style
})

/**
 * center 模式的居中盒子样式(白底、圆角、宽高与上偏移都在这里)
 */
const centerStyle = computed(() => {
  const style: Record<string, any> = {}
  style.width = getUnitValue(props.width ? props.width : props.length)
  // 中部弹出没设置高度时用 auto,由内容撑开
  style.height = props.height ? getUnitValue(props.height) : 'auto'
  style.zIndex = '2'
  if (props.negativeTop) style.marginTop = `-${getUnitValue(props.negativeTop)}`
  if (props.borderRadius) {
    style.borderRadius = getUnitValue(props.borderRadius)
    // 不加可能圆角无效
    style.overflow = 'hidden'
  }
  return style
})

watch(
  () => props.modelValue,
  val => {
    // inline 模式不响应 modelValue 变化
    if (props.mode === 'inline') return
    if (val) {
      open()
    } else if (!closeFromInner.value) {
      close()
    }
    closeFromInner.value = false
  },
)

onMounted(() => {
  // inline 模式不执行弹窗逻辑
  if (props.mode === 'inline') return
  if (props.modelValue) open()
})

onUnmounted(() => {
  clearTimers()
})

/** 清理定时器 */
function clearTimers() {
  if (openTimer !== null) {
    clearTimeout(openTimer)
    openTimer = null
  }
  if (closeTimer !== null) {
    clearTimeout(closeTimer)
    closeTimer = null
  }
}

/** 遮罩被点击(UMask 仅在 maskClickAble 为 true 时才发 click,故此处无需再判断) */
function maskClick() {
  close()
}

/** 根容器兜底:tap 没落到 UMask 上时(见差异说明 14),按 mask-close-able 语义关闭 */
function rootTap() {
  if (props.mode === 'inline' || !props.mask || !props.maskCloseAble) return
  close()
}

/** 关闭弹窗 */
function close() {
  // 遮罩及根容器的兜底有可能收到同一次 tap；一次收起只通知一次，也不重置动画。
  if (props.mode === 'inline' || closeTimer !== null) return
  // 标记关闭发生在内部,否则回写 modelValue 会让 watch 再执行一遍 close,导致 close 事件触发两次
  closeFromInner.value = true
  change('showDrawer', 'visibleSync', false)
}

/** Page hide/transport failure must release the portal without a stale timer reopening it. */
function dismissPortal() {
  if (!visibleSync.value) return
  clearTimers()
  closeFromInner.value = true
  showDrawer.value = false
  visibleSync.value = false
  if (props.popup) emit('update:modelValue', false)
  emit('close')
}
function portalUnavailable(error: unknown) { dismissPortal(); emit('unavailable', error) }
function back() { if (props.closeOnBack) dismissPortal() }

/** 中部弹出时,点击内容层(铺满屏幕的居中容器)关闭弹窗 */
function modeCenterClose(mode: string) {
  if (props.mode === 'inline') return
  // 只在 mode=center 时起作用:此时内容层铺满屏幕并盖住遮罩,点它等同于点遮罩
  if (mode !== 'center' || !props.maskCloseAble) return
  close()
}

/** 打开弹窗 */
function open() {
  if (props.mode === 'inline') return
  change('visibleSync', 'showDrawer', true)
}

/**
 * 控制弹窗显示/隐藏的动画与状态。
 * 原理:关闭时先播动画隐藏弹窗与遮罩,再移除整个节点;
 * 打开时先渲染节点(隐藏态 transform),延时一小会儿再切到展开态,过渡才会生效。
 */
function change(param1: 'showDrawer' | 'visibleSync', param2: 'visibleSync' | 'showDrawer', status: boolean) {
  if (props.mode === 'inline') return
  // popup 为 false 时意味着是 picker / actionSheet 等组件在套用本组件,此时不回写 v-model
  if (props.popup === true) {
    emit('update:modelValue', status)
  }
  const reversing = closeTimer !== null
  clearTimers()
  ;(param1 === 'showDrawer' ? showDrawer : visibleSync).value = status
  if (status) {
    // 节点刚插入,需等一帧让隐藏态 transform 先提交,再切展开态,否则丢过渡
    const show = () => {
      openTimer = null
      ;(param2 === 'showDrawer' ? showDrawer : visibleSync).value = status
      emit('open')
    }
    if (reversing || !motion.value.duration) show()
    else openTimer = setTimeout(show, 16)
  } else {
    closeTimer = setTimeout(() => {
      closeTimer = null
      ;(param2 === 'showDrawer' ? showDrawer : visibleSync).value = status
      emit('close')
    }, motion.value.duration)
  }
}
</script>

<template>
  <!-- inline 模式:直接渲染内容,不显示为弹窗 -->
  <MzCompatView v-if="mode === 'inline'" class="u-popup-inline" :class="customClass" :style="inlineStyle">
    <slot />
  </MzCompatView>

  <!-- 弹窗模式 -->
  <MzRootPortal v-else-if="visibleSync" :model-value="visibleSync" :back-handler="back" @close="dismissPortal" @unavailable="portalUnavailable">
  <MzCompatView class="u-drawer" :class="customClass" :style="rootStyle" :flatten="false" :event-through="false" @tap="rootTap">
    <UMask
      :show="showDrawer && mask"
      :z-index="1"
      :zoom="false"
      :duration="motion.maskDuration"
      :mask-click-able="maskCloseAble"
      :custom-style="maskStyle"
      :event-through="false"
      @click="maskClick"
    />

    <MzCompatView
      class="u-drawer-content"
      :class="[
        safeAreaInsetBottom ? 'safe-area-inset-bottom' : '',
        'u-drawer-' + mode,
        showDrawer ? 'u-drawer-content-visible' : '',
        zoom && mode === 'center' ? 'u-animation-zoom' : '',
      ]"
      :style="contentStyle"
      :flatten="false"
      :event-through="false"
      @tap.stop="modeCenterClose(mode)"
      @touchmove.stop
    >
      <!-- center 模式:居中的内容盒子,点它不关闭弹窗 -->
      <MzCompatView
        v-if="mode === 'center'"
        class="u-mode-center-box"
        :style="centerStyle"
        @tap.stop
        @touchmove.stop
      >
        <MzCompatView v-if="closeable" class="u-close" :class="['u-close--' + closeIconPos]" @tap.stop="close">
          <UIcon :name="closeIcon" :color="closeIconColor" :size="closeIconSize" />
        </MzCompatView>
        <MzCompatScroll v-if="useScrollView" class="u-drawer__scroll-view" scroll-orientation="vertical">
          <slot />
        </MzCompatScroll>
        <MzCompatView v-else class="u-drawer__box">
          <slot />
        </MzCompatView>
      </MzCompatView>

      <!-- 其余四个方向:抽屉内容 -->
      <MzCompatScroll v-else-if="useScrollView" class="u-drawer__scroll-view" scroll-orientation="vertical">
        <slot />
      </MzCompatScroll>
      <MzCompatView v-else class="u-drawer__box">
        <slot />
      </MzCompatView>

      <MzCompatView
        v-if="mode !== 'center' && closeable"
        class="u-close"
        :class="['u-close--' + closeIconPos]"
        @tap.stop="close"
      >
        <UIcon :name="closeIcon" :color="closeIconColor" :size="closeIconSize" />
      </MzCompatView>
    </MzCompatView>
  </MzCompatView>
  </MzRootPortal>
</template>

<style scoped>
/* 根节点(.u-popup-inline / .u-drawer)的样式已全部内联进 inlineStyle / rootStyle:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效(写了也无效)。
   .u-drawer-content / .u-drawer-* / .u-drawer-content-visible / .u-animation-zoom 的
   定位与位移同样内联在 contentStyle 里(见文件头差异说明 2),模板保留类名便于父作用域覆盖。
   动画只用 transition、没有 animation,因此无需向 src/uview/theme.css 追加 @keyframes。 */

/* 内容滚动区:内容层是确定高度的 column flex,用 flex:1 拿到确定高度,scroll-view 才能滚动 */
.u-drawer__scroll-view {
  flex: 1;
}

/* 内容不滚动时的普通容器(尺寸为 auto,由内容撑开) */
.u-drawer__box {
  display: flex;
  flex-direction: column;
}

/* center 模式的居中盒子:宽高/圆角/上偏移由 centerStyle 内联下发 */
.u-mode-center-box {
  display: flex;
  flex-direction: column;
  position: relative;
  min-width: 100rpx;
  min-height: 100rpx;
  background-color: var(--u-bg-white);
}

.u-close {
  position: absolute;
  z-index: 3;
}

.u-close--top-left {
  top: 30rpx;
  left: 30rpx;
}

.u-close--top-right {
  top: 30rpx;
  right: 30rpx;
}

.u-close--bottom-left {
  bottom: 30rpx;
  left: 30rpx;
}

.u-close--bottom-right {
  right: 30rpx;
  bottom: 30rpx;
}
</style>
