<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';

/**
 * rate 评分 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 该组件一般用于满意度调查,星型评分的场景。
 * @tutorial https://uviewpro.cn/zh/components/rate.html
 * @property {String|Number} v-model 双向绑定选中的星星数量(默认-1,即不使用v-model)
 * @property {String|Number} count 最多可选的星星数量(默认5)
 * @property {String|Number} current 默认选中的星星数量(默认0)
 * @property {Boolean} disabled 是否禁止用户操作(默认false)
 * @property {String|Number} size 星星的大小,单位rpx(默认32)
 * @property {String} inactive-color 未选中星星的颜色(默认var(--u-light-color))
 * @property {String} active-color 选中的星星颜色(默认var(--u-type-error))
 * @property {String} active-icon 选中时的图标名,只能为uView的内置图标(默认star-fill)
 * @property {String} inactive-icon 未选中时的图标名,只能为uView的内置图标(默认star)
 * @property {String|Number} gutter 星星之间的距离,单位rpx(默认10)
 * @property {String|Number} min-count 最少选中星星的个数(默认0)
 * @property {Boolean} allow-half 是否允许半星(默认false,仅 disabled 只读模式下展示)
 * @property {Array} colors 分段颜色,按选中数量分段取色
 * @property {Array} icons 分段图标,按选中数量分段取图标
 * @event {Function} change 选中的星星发生变化时触发
 * @example <URate v-model="value" :count="5" />
 *
 * Lynx 适配(与 uview-pro 0.6.15 源码差异):
 * - 组件根元素属于父级 CSS 作用域,scoped 的 .u-rate 匹配不到根节点:
 *   根节点布局(flex 行排/垂直居中/margin/padding 归零)全部内联进 rootStyle,
 *   customStyle 置于最后,允许使用方覆盖;模板保留 u-rate 类名便于父级覆盖;
 * - 源码根节点为 display:inline-flex(宽度贴合内容),Lynx 不支持 inline-flex,
 *   改为 display:flex(块级),需要"贴合内容"时把 URate 放进 align-items:flex-start 的容器;
 * - 源码通过 custom-style 给 u-icon 传 fontSize 控制星星大小(依赖 :before 字体继承),
 *   Lynx 的 <text> 不继承父 view 的 font-size,改为把 size 透传给 UIcon 的 size prop,
 *   custom-style 只保留左右 padding(gutter/2,同源码,经 $u.addUnit 转换,不手写 rpx 字符串);
 * - 半星:复用 UIcon 的 show-decimal-icon + percent(底层字符用 inactive-color,
 *   上层字符按 percent 裁切宽度),规则与源码一致 —— 仅 disabled 时显示半星,
 *   与官方文档 "allow-half 仅 disabled 模式生效" 相符;非 disabled 时点击只能整星,
 *   源码此处亦为 "// 预留半星实现" 的空实现,未擅自扩展;
 * - 【未移植】手指滑动评分(源码 touchMove):源码依赖 $u.getRect 测量评分盒子左边界
 *   与单颗星宽度,lynx-uview 的 $u 未提供节点查询能力(无 uni.createSelectorQuery 等效封装),
 *   Lynx 的 touch 事件也只给到屏幕坐标、拿不到相对元素的偏移,无法换算命中的星序号,
 *   故只实现点击选中;根节点的 @touchmove.stop.prevent 一并去掉(Lynx 无 preventDefault);
 * - 源码用 $u.guid() 生成 elId/elClass 供 getRect 查询,滑动未移植,这两个 id 也随之去掉;
 * - 源码 v-for 直接遍历 count(count 传字符串时会按字符遍历),此处先经 countNum 归一为整数;
 * - custom-prefix:UIcon 在 Lynx 下走 icons 映射渲染 unicode,该 prop 接受但不生效;
 * - 组件无动画,未向 theme.css 追加 keyframes。
 */
import { computed, ref, watch } from '@mizar/vue'
import { $u } from '../../runtime'
import { RateProps } from './types'
import UIcon from '../u-icon/u-icon.vue'

const props = defineProps(RateProps)

const emit = defineEmits<{
  (e: 'update:modelValue', value: number): void
  (e: 'change', value: number): void
}>()

/**
 * 当前激活的星星个数:如果存在 modelValue(不等于哨兵值 -1),优先使用 modelValue,
 * 因为它可以双向绑定(与源码一致)
 */
const activeIndex = ref(Number(props.modelValue) !== -1 ? Number(props.modelValue) : Number(props.current))

// 监听 props 变化,保持 activeIndex 同步
watch(
  () => props.current,
  val => {
    activeIndex.value = Number(val)
  },
)
watch(
  () => props.modelValue,
  val => {
    activeIndex.value = Number(val)
  },
)

/** 归一化后的星星总数(源码直接 v-for count,字符串会按字符遍历,此处修正) */
const countNum = computed(() => {
  const n = Math.floor(Number(props.count))
  return Number.isNaN(n) || n < 0 ? 0 : n
})

/**
 * 计算当前星星显示的小数部分(半星百分比)
 * 与源码一致:只读(disabled)且 allowHalf 时,取 activeIndex 的小数部分 × 100
 */
const decimal = computed((): number => {
  if (props.disabled) {
    // 只在允许半星时才返回小数部分,否则始终为 0
    if (props.allowHalf) {
      // 计算当前激活星星的小数部分(如 3.7 星,返回 70)
      const val = Number(activeIndex.value)
      return (val - Math.floor(val)) * 100
    }
    return 0
  } else if (props.allowHalf) {
    // 允许半星时返回 50(源码保留值:非 disabled 时不会渲染 decimal 图标)
    return 50
  }
  return 0
})

/**
 * 计算当前激活的图标:
 * icons 参数传递了 3 个图标、共 5 颗星时,选中 2 颗用第一个图标,4 颗用第二个,依此类推
 */
const elActiveIcon = computed((): string => {
  const len = props.icons.length
  if (len && len <= countNum.value) {
    const step = Math.round(Number(activeIndex.value) / Math.round(countNum.value / len))
    if (step < 1) return props.icons[0]
    if (step > len) return props.icons[len - 1]
    return props.icons[step - 1]
  }
  return props.activeIcon
})

/**
 * 计算当前激活的颜色:
 * colors 用于将图标分段(如一共 5 颗星,colors 传 3 个颜色值,2 颗星为第一个颜色,
 * 4 颗星为第二个颜色,5 颗星为第三个颜色)
 */
const elActiveColor = computed((): string => {
  const len = props.colors.length
  if (len && len <= countNum.value) {
    const step = Math.round(Number(activeIndex.value) / Math.round(countNum.value / len))
    if (step < 1) return props.colors[0]
    if (step > len) return props.colors[len - 1]
    return props.colors[step - 1]
  }
  return props.activeColor
})

/**
 * 每颗星的渲染信息(名称/颜色/是否渲染半星)
 * showDecimal 与源码 showDecimalIcon(index) 一致:仅 disabled 时,
 * 对整数部分所在的那一颗星启用 UIcon 的 Decimal 模式
 */
const stars = computed(() => {
  const list: Array<{ name: string; color: string; showDecimal: boolean }> = []
  const current = Number(activeIndex.value)
  for (let i = 0; i < countNum.value; i++) {
    const active = current > i
    list.push({
      name: active ? elActiveIcon.value : props.inactiveIcon,
      color: active ? elActiveColor.value : props.inactiveColor,
      showDecimal: props.disabled && Math.floor(current) === i,
    })
  }
  return list
})

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域,
 * 自身 scoped 的 .u-rate 匹配不到根节点,布局必须内联;
 * customStyle 放最后,允许使用方覆盖
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
    },
    props.customStyle,
  ]),
)

/**
 * 传给 UIcon 的自定义样式:左右各留 gutter/2 的内边距,
 * 让相邻两星间距为 gutter,同时把间距纳入点击热区(与源码一致)。
 * 动态尺寸经 $u.addUnit(rpx 语义转 vw),不手写 rpx 字符串。
 */
const iconStyle = computed(() => {
  const half = $u.addUnit(Number(props.gutter) / 2)
  return { paddingLeft: half, paddingRight: half }
})

/**
 * 通过点击直接选中(index 为 UIcon 透传回来的 1 起始序号)
 */
function onIconClick(index: string | number) {
  if (props.disabled) return
  // 半星选择:源码为 "// 预留半星实现" 的空实现,官方文档亦说明 allow-half 仅
  // disabled 只读模式下生效,故点击仍按整星处理
  const val = Number(index)
  // 对第一个星星特殊处理,只有一个的时候点击可以取消,否则无法作 0 星评价
  if (val === 1) {
    activeIndex.value = activeIndex.value === 1 ? 0 : 1
  } else {
    activeIndex.value = val
  }
  // 对最少颗星星的限制
  if (activeIndex.value < Number(props.minCount)) activeIndex.value = Number(props.minCount)
  emitEvent()
}

/**
 * 发出事件:change 始终发出,update:modelValue 仅在使用了 v-model 时发出
 */
function emitEvent() {
  emit('change', activeIndex.value)
  if (Number(props.modelValue) !== -1) {
    emit('update:modelValue', activeIndex.value)
  }
}
</script>

<template>
  <MzCompatView class="u-rate" :class="customClass" :style="rootStyle">
    <MzCompatView v-for="(star, index) in stars" :key="index" class="u-star-wrap">
      <UIcon
        :name="star.name"
        :color="star.color"
        :size="size"
        :index="index + 1"
        :custom-style="iconStyle"
        :custom-prefix="customPrefix"
        :show-decimal-icon="star.showDecimal"
        :percent="decimal"
        :inactive-color="inactiveColor"
        @click="onIconClick"
      />
    </MzCompatView>
  </MzCompatView>
</template>

<style scoped>
/* .u-rate 根节点的布局样式写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   模板保留 u-rate 类名,便于使用方在父作用域中覆盖样式。 */

.u-star-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
}
</style>
