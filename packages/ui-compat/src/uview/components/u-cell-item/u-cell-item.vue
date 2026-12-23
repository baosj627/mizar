<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * cellItem 单元格Item —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description cell单元格一般用于一组列表的情况,比如个人中心页,设置页等。搭配u-cell-group使用
 * @tutorial https://uviewpro.cn/zh/components/cell.html
 * @property {String} title 左侧标题
 * @property {String} icon 左侧图标名,只支持uView内置图标,见Icon 图标
 * @property {Object} icon-style 左边图标的样式,对象形式
 * @property {String} value 右侧内容
 * @property {String} label 标题下方的描述信息
 * @property {Boolean} border-bottom 是否显示cell的下边框(默认true)
 * @property {Boolean} border-top 是否显示cell的上边框(默认false)
 * @property {String} hover-class 是否开启点击反馈,none为无效果(Lynx 暂不生效,保留 API)
 * @property {Boolean} arrow 是否显示右侧箭头(默认true)
 * @property {String} arrow-direction 箭头方向,可选值 right|up|down(默认right)
 * @property {Boolean} center 是否使内容垂直居中(默认false)
 * @property {Boolean} required 是否显示左边表示必填的星号(默认false)
 * @property {Object} title-style 标题样式,对象形式
 * @property {Object} value-style 右侧内容样式,对象形式
 * @property {Object} label-style 标题下方描述信息的样式,对象形式
 * @property {String} bg-color 背景颜色(默认transparent)
 * @property {String|Number} index 用于在click事件回调中返回,标识当前是第几个Item
 * @property {String|Number} title-width 标题的宽度,单位rpx
 * Lynx 适配:
 * - hover-class / hover-stay-time 暂不生效(prop 保留);
 * - 必填星号原为 :before 伪元素,改为真实 <text> 绝对定位;
 * - 边框线原为全局类 :after 细线,改为真实 border;
 * - Lynx 原生端文字样式(color/font-size)不从 view 继承,故 title/value/label
 *   的用户样式对象直接作用于内部 <text>;iconStyle.color 会透传为 u-icon 的 color。
 * @example <u-cell-item icon="integral-fill" title="会员等级" value="新版本"></u-cell-item>
 */
import { computed, useSlots } from '@mizar/vue'
import { $u } from '../../runtime'
import UIcon from '../u-icon/u-icon.vue'
import { CellItemProps } from './types'

const emit = defineEmits<{ (e: 'click', index: string | number): void }>()

const props = defineProps(CellItemProps)

const slots = useSlots()

/** 左图标颜色:iconStyle.color 优先,否则跟随 uview 单元格默认文字色 */
const leftIconColor = computed(() => {
  if (props.iconStyle && props.iconStyle.color) return props.iconStyle.color as string
  return 'var(--u-content-color)'
})

/**
 * 根节点完整样式。
 * Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的 .u-cell /
 * .u-cell--border-bottom / .u-cell--border-top 类匹配不到根节点,
 * 行布局、内边距与上下边框全部内联,customStyle 最后,允许使用方覆盖。
 */
const rootStyle = computed(() => {
  const style: Record<string, any> = {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    boxSizing: 'border-box',
    width: '100%',
    padding: `${$u.addUnit(26)} ${$u.addUnit(32)}`,
    textAlign: 'left',
    backgroundColor: props.bgColor,
  }
  // 对应原 .u-cell--border-bottom / .u-cell--border-top(uview 全局类的真实 border 版)
  if (props.borderBottom) {
    style.borderBottomWidth = '1px'
    style.borderBottomStyle = 'solid'
    style.borderBottomColor = 'var(--u-border-color)'
  }
  if (props.borderTop) {
    style.borderTopWidth = '1px'
    style.borderTopStyle = 'solid'
    style.borderTopColor = 'var(--u-border-color)'
  }
  return $u.toStyle([style, props.customStyle])
})

/** 标题容器宽度(titleWidth 为 rpx 数值,经 addUnit 转换) */
const titleWrapStyle = computed(() => ({
  width: props.titleWidth !== '' ? $u.addUnit(props.titleWidth) : 'auto',
}))

/** 箭头样式(方向旋转),作用于 u-icon 根节点 */
const arrowStyle = computed(() => {
  const style: Record<string, any> = {}
  if (props.arrowDirection === 'up') style.transform = 'rotate(-90deg)'
  else if (props.arrowDirection === 'down') style.transform = 'rotate(90deg)'
  else style.transform = 'rotate(0deg)'
  return style
})

/** 点击事件 */
function onClick() {
  emit('click', props.index)
}
</script>

<template>
  <MzCompatView
    class="u-cell"
    :class="[
      {
        'u-cell--border-bottom': borderBottom,
        'u-cell--border-top': borderTop,
        'u-cell--center': center,
        'u-cell--required': required,
      },
      customClass,
    ]"
    :style="rootStyle"
    @tap="onClick"
  >
    <!-- 必填星号(原 :before 伪元素) -->
    <MzCompatText v-if="required" class="u-cell__required-star">*</MzCompatText>

    <MzCompatView v-if="icon" class="u-cell__left-icon-wrap">
      <UIcon :size="iconSize" :name="icon" :color="leftIconColor" :custom-style="iconStyle" />
    </MzCompatView>
    <MzCompatView v-else class="u-cell__icon-slot-wrap">
      <slot name="icon" />
    </MzCompatView>

    <MzCompatView class="u-cell__title" :style="titleWrapStyle">
      <MzCompatText v-if="title !== ''" class="u-cell__title-text" :style="$u.toStyle(titleStyle)">{{ title }}</MzCompatText>
      <MzCompatText v-else class="u-cell__title-text" :style="$u.toStyle(titleStyle)"><slot name="title" /></MzCompatText>
      <MzCompatView v-if="label !== '' || useLabelSlot || !!slots.label" class="u-cell__label">
        <MzCompatText v-if="label !== ''" class="u-cell__label-text" :style="$u.toStyle(labelStyle)">{{ label }}</MzCompatText>
        <MzCompatText v-else class="u-cell__label-text" :style="$u.toStyle(labelStyle)"><slot name="label" /></MzCompatText>
      </MzCompatView>
    </MzCompatView>

    <MzCompatView class="u-cell__value">
      <MzCompatText v-if="value !== ''" class="u-cell__value-text" :style="$u.toStyle(valueStyle)">{{ value }}</MzCompatText>
      <MzCompatText v-else class="u-cell__value-text" :style="$u.toStyle(valueStyle)"><slot /></MzCompatText>
    </MzCompatView>

    <MzCompatView v-if="!!slots['right-icon']" class="u-cell__right-slot-wrap">
      <slot name="right-icon" />
    </MzCompatView>

    <MzCompatView v-if="arrow" class="u-cell__right-icon-wrap">
      <UIcon name="arrow-right" color="var(--u-tips-color)" size="28" :custom-style="arrowStyle" />
    </MzCompatView>
  </MzCompatView>
</template>

<style scoped>
/* .u-cell / .u-cell--border-* / .u-cell--center / .u-cell--required 根节点样式
   写在 rootStyle 内联样式里(center/required 的 align-items:center 与基础样式
   一致,无需单独分支):Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类
   样式对根节点不生效。保留类名,便于使用方在父作用域中覆盖样式。 */

.u-cell__required-star {
  position: absolute;
  left: 8px;
  margin-top: 4rpx;
  font-size: 14px;
  color: var(--u-type-error);
}

.u-cell__left-icon-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  height: 48rpx;
  margin-right: 10rpx;
}

/* 对应原 u-flex 包裹的 icon 插槽容器 */
.u-cell__icon-slot-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
}

.u-cell__title {
  display: flex;
  flex-direction: column;
}

.u-cell__title-text {
  font-size: 28rpx;
  line-height: 54rpx;
  color: var(--u-content-color);
}

.u-cell__label {
  display: flex;
  flex-direction: column;
  margin-top: 6rpx;
}

.u-cell__label-text {
  font-size: 26rpx;
  line-height: 36rpx;
  color: var(--u-tips-color);
  word-wrap: break-word;
}

.u-cell__value {
  flex: 1;
  display: flex;
  flex-direction: row;
  justify-content: flex-end;
  overflow: hidden;
}

.u-cell__value-text {
  font-size: 26rpx;
  text-align: right;
  color: var(--u-tips-color);
}

/* 对应原 u-cell_right(right-icon 插槽容器) */
.u-cell__right-slot-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  line-height: 1;
}

.u-cell__right-icon-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  height: 48rpx;
  margin-left: 10rpx;
}
</style>
