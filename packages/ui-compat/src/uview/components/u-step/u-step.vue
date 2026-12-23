<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * step 步骤条子项 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 步骤条的每一步,必须搭配 u-steps 使用;模式(dot/number)、方向、
 * 当前步骤等由父级 u-steps 统一下发,本组件只负责标题、描述与自定义图标。
 * @tutorial https://uviewpro.cn/zh/components/steps.html
 * @property {String} name 步骤标题
 * @property {String} desc 步骤描述
 * @property {String} active-color 已完成步骤的激活颜色,设置后覆盖父级 u-steps 的同名值
 * @property {String} un-active-color 未完成步骤的颜色,设置后覆盖父级 u-steps 的同名值
 * @property {String} icon 完成态的自定义图标,mode=number 时生效,设置后覆盖父级同名值
 * @property {String} mode 步骤条类型(源码模板中被父级同名值覆盖,见下方差异说明)
 * @property {String} type 主题类型(源码 0.6.15 未使用,保留 API)
 * @property {Number|String} index 【Lynx 新增】手动指定步骤序号,默认自动推导
 * @property {Object|String} custom-style 自定义根节点样式
 * @property {String} custom-class 自定义根节点样式类
 * @slot name 自定义标题内容
 * @slot desc 自定义描述内容
 * @slot icon 自定义完成态图标(替换整个圆形图标块,不含圆形背景)
 * @example <UStep name="已下单" desc="10:30" />
 *
 * Lynx 适配 / 与 uview-pro 0.6.15 源码的差异:
 * - 【组件通信】源码 useChildren 改为 inject 读取父级 u-steps 注入的 props 与登记表
 *   (参考 u-grid-item / u-checkbox 的模式)。本组件在 setup 阶段同步 register 自身 uid,
 *   序号 = 登记顺序,首帧即正确;onUnmounted 注销。若存在 v-if 切换 / 动态换位导致
 *   登记顺序与视觉顺序不符,用新增的 index prop 显式指定序号兜底;
 * - 【行为修正:颜色跟随父级】源码 activeColor = props.activeColor || parent.activeColor,
 *   而 props.activeColor 的默认值非空(getColor('primary')),导致父级 u-steps 上写的
 *   active-color / un-active-color 永远被子级默认值挡住、完全不生效。此处沿用源码对
 *   icon 采用的那套判定(与默认值不同才认为使用方真的传了值),统一成 resolve():
 *   子级显式值 > 父级值 > 默认值;副作用是子级若显式传入与默认值完全相同的颜色,
 *   仍会让位给父级(与源码 icon 的取舍一致);
 * - 【mode / type】源码 u-step 虽然声明了 mode、type 两个 prop,但模板里同名 computed
 *   (取自父级)遮蔽了它们,实际不生效。此处保持一致:mode 一律取父级 u-steps 的值;
 * - 【无布局查询】连接线不测量,用绝对定位 + calc:横向为 width:calc(100% - 圆点直径)、
 *   left:calc(50% + 半径),竖向为 height:calc(100% - 圆点直径);圆点/序号块加
 *   position:relative + z-index:0,连接线先绘制、标记后绘制,避免 Native 滚动层脱离;
 * - 【overflow】上面这条线是刻意画出自身盒子的(横向右端落在 150% 处,即下一步的圆心),
 *   而 Lynx 的 overflow 默认为 hidden(与 Web CSS 相反),因此根节点必须显式
 *   overflow:visible,否则每条连接线只剩靠自己这半截。使用方若给外层容器设了
 *   overflow:hidden,连接线同样会被裁,需自行放开;
 * - 【文字】Lynx 的 <text> 不继承父 view 的 color/font-size,源码写在 .u-steps__item
 *   上的 26rpx / 描述 24rpx 与颜色,全部下沉到具体 <text>;根节点的 text-align 同理
 *   改为写在文字节点上;
 * - 【列方向不再 flex:1】源码 .u-steps__item 恒为 flex:1,竖向(column)时 flex-basis:0
 *   会让各步骤按容器高度均分、内容高度不同的项容易被压缩;此处竖向改为不设 flex、
 *   保留 min-height:120rpx 自然堆叠,横向仍为 flex:1(等分,连接线长度才准);
 * - 【单行省略】源码标题带 u-line-1,Lynx 的 text-maxline 在 Web 端不生效,未移植,
 *   过长标题会换行;
 * - 【hasDesc】源码 hasDesc 传的是 computed 对象而非其值($u.test.isEmpty(desc)),
 *   恒为 true(空描述也会占位)。此处按语义判断:desc 非空或提供了 #desc 插槽才渲染;
 * - 圆形序号块补 box-sizing:border-box(1px 边框不再撑破 44rpx 方框);
 *   容器补显式 display:flex + flex-direction(Lynx 要求);
 * - 小程序 options(virtualHost / styleIsolation / addGlobalClass)已移除。
 */
import { computed, inject, onUnmounted, useSlots } from '@mizar/vue'
import { $u } from '../../runtime'
import { U_STEPS_KEY } from '../u-steps/types'
import type { StepsProvide } from '../u-steps/types'
import {
  StepProps,
  STEP_DEFAULT_ACTIVE_COLOR,
  STEP_DEFAULT_ICON,
  STEP_DEFAULT_UN_ACTIVE_COLOR,
} from './types'
import UIcon from '../u-icon/u-icon.vue'
import ULine from '../u-line/u-line.vue'

const props = defineProps(StepProps)

const slots = useSlots()

/** 父级 u-steps 注入的内容(未包裹在 u-steps 内时为 null) */
const parent = inject<StepsProvide | null>(U_STEPS_KEY, null)

/** 本实例唯一 id,用于在父级登记表里定位自身序号 */
const uid = $u.guid('u-step-')

// setup 阶段同步登记:序号首帧就要参与渲染,放到 onMounted 会先闪一帧错误状态
parent?.register(uid)

onUnmounted(() => {
  parent?.unregister(uid)
})

/**
 * 取值优先级:子级显式值 > 父级值 > 默认值。
 * "显式" 的判定沿用源码 iconName 的思路——与默认值不同即视为使用方真的传了值,
 * 这样父级 u-steps 上的 active-color / un-active-color / icon 才能真正下发。
 * @param childValue 子级 prop 值
 * @param parentValue 父级 u-steps 的同名值
 * @param defaultValue 该 prop 的默认值
 */
function resolve(childValue: string, parentValue: string | undefined, defaultValue: string) {
  if (childValue && childValue !== defaultValue) return childValue
  if (parentValue) return parentValue
  return childValue || defaultValue
}

/** 自动推导的序号(登记顺序);未挂在 u-steps 下时退化为 0 */
const autoIndex = computed(() => {
  const index = parent ? parent.indexOf(uid) : -1
  return index === -1 ? 0 : index
})

/** 该步骤最终的序号:显式 index prop 优先,否则用自动推导值 */
const childIndex = computed(() => {
  if (props.index !== '' && props.index !== null && props.index !== undefined) {
    return Number(props.index)
  }
  return autoIndex.value
})

/** 父级下的子项总数(未挂在 u-steps 下时视为 1,即不画连接线) */
const childCount = computed(() => (parent ? parent.count() : 1))

/** 是否显示指向下一步的连接线(最后一步不画) */
const showLine = computed(() => childIndex.value < childCount.value - 1)

/** 当前激活到第几步(父级 current,支持字符串) */
const currentIndex = computed(() => Number(parent?.props?.current ?? 0))

/** 步骤条类型(一律取父级,与源码模板行为一致) */
const mode = computed(() => parent?.props?.mode ?? 'dot')

/** 排列方向(取父级) */
const direction = computed(() => parent?.props?.direction ?? 'row')

/** 已完成步骤的颜色 */
const activeColor = computed(() =>
  resolve(props.activeColor, parent?.props?.activeColor, STEP_DEFAULT_ACTIVE_COLOR),
)

/** 未完成步骤的颜色 */
const unActiveColor = computed(() =>
  resolve(props.unActiveColor, parent?.props?.unActiveColor, STEP_DEFAULT_UN_ACTIVE_COLOR),
)

/** 完成态图标名 */
const iconName = computed(() => resolve(props.icon, parent?.props?.icon, STEP_DEFAULT_ICON))

/** 该步骤是否已完成(含当前步) */
const isActived = computed(() => childIndex.value <= currentIndex.value)

/** 是否渲染描述区(源码此处判断失效,恒为 true,见头部说明) */
const hasDesc = computed(() => !!props.desc || !!slots.desc)

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-steps__item 类匹配不到根节点,定位与排布必须内联;
 * position:relative 是连接线绝对定位的参照,不可省略。customStyle 最后合并。
 */
const rootStyle = computed(() => {
  const style: Record<string, any> = {
    position: 'relative',
    display: 'flex',
    boxSizing: 'border-box',
    // Lynx 的 overflow 默认是 hidden(与 Web CSS 相反,见 u-slider / u-dropdown 的同款注释)。
    // 横向连接线刻意画到下一步的圆心处(left:50%+半径 + width:100%-直径,右端落在 150% 处),
    // 竖向连接线也要多探出 6rpx 接上下一个圆点;不放开 overflow 会被本步骤的盒子裁掉一半,
    // 表现为「圆点之间的线只画了一半」。
    overflow: 'visible',
  }
  if (direction.value === 'column') {
    // 竖向:圆点/序号在左,标题描述在右;不设 flex,按内容自然堆叠(见头部说明)
    style.flexDirection = 'row'
    style.justifyContent = 'flex-start'
    style.width = '100%'
    style.minHeight = $u.addUnit(120)
    style.paddingBottom = $u.addUnit(6)
  } else {
    // 横向:圆点/序号在上,标题描述在下;等分宽度,连接线长度才准确
    style.flexDirection = 'column'
    style.alignItems = 'center'
    // 用 flex 三个长属性而不是 flex 简写:各端对简写的解析差异更大,basis 0 才能等分
    style.flexGrow = '1'
    style.flexShrink = '1'
    style.flexBasis = '0%'
    style.minWidth = $u.addUnit(100)
  }
  return $u.toStyle([style, props.customStyle])
})

/** 序号圆圈样式:未完成为白底 + 未激活色边框,已完成为激活色实心 */
const numberStyle = computed(() => ({
  backgroundColor: isActived.value ? activeColor.value : 'var(--u-white-color)',
  borderColor: isActived.value ? activeColor.value : unActiveColor.value,
}))

/** 圆点样式 */
const dotStyle = computed(() => ({
  backgroundColor: isActived.value ? activeColor.value : unActiveColor.value,
}))

/** 标题文字颜色 */
const textStyle = computed(() => ({
  color: isActived.value ? activeColor.value : unActiveColor.value,
}))

defineExpose({ childIndex, showLine })
</script>

<template>
  <MzCompatView class="u-steps__item" :class="[customClass, 'u-steps__item--' + direction]" :style="rootStyle">
    <!-- Paint the connector before its marker; Native scrolling layers remain at zero. -->
    <MzCompatView
      v-if="showLine"
      class="u-steps__item__line"
      :class="['u-steps__item__line--' + mode, 'u-steps__item__line--' + mode + '-' + direction]"
    >
      <ULine :direction="direction" length="100%" :hair-line="false" :color="unActiveColor" />
    </MzCompatView>
    <!-- number 模式:未完成显示序号,已完成显示图标 -->
    <MzCompatView v-if="mode === 'number'" class="u-steps__item__num--wrap">
      <MzCompatView class="u-steps__item__num">
        <MzCompatView v-if="!isActived" class="u-steps__item__num--text" :style="numberStyle">
          <MzCompatText class="u-steps__item__num__text" :style="textStyle">{{ childIndex + 1 }}</MzCompatText>
        </MzCompatView>
        <MzCompatView v-else class="u-steps__item__num--circle">
          <slot name="icon">
            <MzCompatView class="u-steps__item__num--icon" :style="numberStyle">
              <UIcon :size="22" color="var(--u-white-color)" :name="iconName" />
            </MzCompatView>
          </slot>
        </MzCompatView>
      </MzCompatView>
    </MzCompatView>

    <!-- dot 模式:圆点 -->
    <MzCompatView
      v-else-if="mode === 'dot'"
      class="u-steps__item__dot"
      :class="'u-steps__item__dot--' + direction"
    >
      <MzCompatView class="u-steps__item__dot--box" :style="dotStyle" />
    </MzCompatView>

    <!-- 标题 + 描述 -->
    <MzCompatView class="u-steps__item__body" :class="'u-steps__item__body--' + direction">
      <MzCompatView class="u-steps__item__text" :class="'u-steps__item__text--' + direction">
        <slot name="name">
          <MzCompatText
            class="u-steps__item__text__inner"
            :class="'u-steps__item__text__inner--' + direction"
            :style="textStyle"
            >{{ name }}</MzCompatText
          >
        </slot>
      </MzCompatView>
      <MzCompatView v-if="hasDesc" class="u-steps__item__desc" :class="'u-steps__item__desc--' + direction">
        <slot name="desc">
          <MzCompatText class="u-steps__item__desc__inner" :class="'u-steps__item__desc__inner--' + direction">{{
            desc
          }}</MzCompatText>
        </slot>
      </MzCompatView>
    </MzCompatView>

  </MzCompatView>
</template>

<style scoped>
/* .u-steps__item 根节点的定位与排布写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名(含 --row / --column 修饰),便于使用方在父作用域中覆盖样式。
   注意:下面所有选择器都不依赖根节点的类名(方向修饰直接打在具体元素上),
   因为根节点不在本组件的 CSS 作用域内,后代选择器以它为祖先并不可靠。
   本组件无 animation,无需向 src/uview/theme.css 追加 @keyframes。 */

/* ---------- number 模式:序号 / 完成图标 ---------- */

.u-steps__item__num--wrap {
  position: relative;
  /* Later sibling paint order keeps the marker above the connector. */
  z-index: 0;
  display: flex;
  flex-direction: row;
  flex-shrink: 0;
  width: 44rpx;
  height: 44rpx;
}

.u-steps__item__num {
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100%;
}

.u-steps__item__num--text,
.u-steps__item__num--icon,
.u-steps__item__num--circle {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  width: 44rpx;
  height: 44rpx;
  overflow: hidden;
}

.u-steps__item__num--text,
.u-steps__item__num--icon {
  box-sizing: border-box;
  border-width: 1px;
  border-style: solid;
  border-color: var(--u-tips-color);
  border-radius: 50%;
}

/* 源码靠 .u-steps__item 的 font-size 继承,Lynx 的 text 不继承,故显式声明 */
.u-steps__item__num__text {
  font-size: 26rpx;
}

/* ---------- dot 模式:圆点 ---------- */

.u-steps__item__dot {
  position: relative;
  /* Do not promote scrolling markers into a stationary Native layer. */
  z-index: 0;
  display: flex;
  flex-direction: row;
  flex-shrink: 0;
  width: 20rpx;
  height: 20rpx;
}

.u-steps__item__dot--column {
  margin-top: 6rpx;
}

.u-steps__item__dot--box {
  width: 20rpx;
  height: 20rpx;
  border-radius: 50%;
  overflow: hidden;
}

/* ---------- 标题 / 描述 ---------- */

.u-steps__item__body {
  display: flex;
  flex-direction: column;
}

.u-steps__item__body--row {
  width: 100%;
  align-items: center;
}

.u-steps__item__body--column {
  flex: 1;
  align-items: flex-start;
}

.u-steps__item__text {
  display: flex;
  flex-direction: row;
  overflow: hidden;
}

.u-steps__item__text--row {
  margin-top: 14rpx;
  justify-content: center;
}

.u-steps__item__text--column {
  margin-left: 14rpx;
}

.u-steps__item__text__inner {
  font-size: 26rpx;
}

.u-steps__item__text__inner--row {
  text-align: center;
}

.u-steps__item__text__inner--column {
  text-align: left;
}

.u-steps__item__desc {
  display: flex;
  flex-direction: row;
  overflow: hidden;
}

.u-steps__item__desc--row {
  margin-top: 6rpx;
  justify-content: center;
}

.u-steps__item__desc--column {
  margin-top: 6rpx;
  margin-left: 14rpx;
}

.u-steps__item__desc__inner {
  font-size: 24rpx;
  color: var(--u-type-info);
}

.u-steps__item__desc__inner--row {
  text-align: center;
}

.u-steps__item__desc__inner--column {
  text-align: left;
}

/* ---------- 指向下一步的连接线 ---------- */

.u-steps__item__line {
  position: absolute;
  z-index: 0;
  display: flex;
}

/* 横向:从本步骤圆心右侧起,连到下一步圆心左侧(相邻两步等宽,故长度为 100% - 直径) */
.u-steps__item__line--dot-row {
  flex-direction: row;
  width: calc(100% - 20rpx);
  top: 10rpx;
  left: calc(50% + 10rpx);
}

.u-steps__item__line--number-row {
  flex-direction: row;
  width: calc(100% - 44rpx);
  top: 22rpx;
  left: calc(50% + 22rpx);
}

/* 竖向:从本步骤圆点下方连到下一步圆点上方 */
.u-steps__item__line--dot-column {
  flex-direction: column;
  height: calc(100% - 20rpx);
  top: 26rpx;
  left: 10rpx;
}

.u-steps__item__line--number-column {
  flex-direction: column;
  height: calc(100% - 44rpx);
  top: 44rpx;
  left: 22rpx;
}
</style>
