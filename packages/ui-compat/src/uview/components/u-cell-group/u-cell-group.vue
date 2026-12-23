<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * cellGroup 单元格父组件Group —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description cell单元格一般用于一组列表的情况,比如个人中心页,设置页等。搭配u-cell-item使用
 * @tutorial https://uviewpro.cn/zh/components/cell.html
 * @property {String} title 分组标题
 * @property {Boolean} border 是否显示外边框(默认true)
 * @property {Object} title-style 分组标题的样式,对象形式,如{color: 'red'};注意尺寸值请用
 *   $u.addUnit(24) 转换(inline style 中手写 '24rpx' 在 Web 端会被浏览器丢弃)
 * Lynx 适配:边框线不用 :after 伪元素,改为真实 border;标题文字包在 <text> 内,
 * titleStyle 直接作用于标题 <text>(Lynx 原生端文字样式不继承,写在 view 上不生效)。
 * @example <u-cell-group title="设置喜好">
 */
import { computed } from '@mizar/vue'
import { $u } from '../../runtime'
import { CellGroupProps } from './types'

const props = defineProps(CellGroupProps)

/**
 * 根节点样式:列布局 + 宽度,合并 customStyle。
 * Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的 .u-cell-box 类
 * 匹配不到根节点,布局样式必须内联。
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
  <MzCompatView class="u-cell-box" :class="customClass" :style="rootStyle">
    <MzCompatView v-if="title" class="u-cell-title">
      <MzCompatText class="u-cell-title__text" :style="$u.toStyle(titleStyle)">{{ title }}</MzCompatText>
    </MzCompatView>
    <MzCompatView class="u-cell-item-box" :class="{ 'u-cell-item-box--border': border }">
      <slot />
    </MzCompatView>
  </MzCompatView>
</template>

<style scoped>
/* .u-cell-box 根节点布局样式写在 rootStyle 内联样式里:Lynx 组件根元素属于
   父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。保留类名,便于使用方
   在父作用域中覆盖样式。 */

.u-cell-title {
  display: flex;
  flex-direction: row;
  padding: 30rpx 32rpx 10rpx 32rpx;
}

.u-cell-title__text {
  font-size: 30rpx;
  text-align: left;
  color: var(--u-tips-color);
}

.u-cell-item-box {
  display: flex;
  flex-direction: column;
  background-color: var(--u-bg-white);
}

/* 对应 uview 全局类 u-border-top + u-border-bottom(原实现为 :after 伪元素细线) */
.u-cell-item-box--border {
  border-top-width: 1px;
  border-top-style: solid;
  border-top-color: var(--u-border-color);
  border-bottom-width: 1px;
  border-bottom-style: solid;
  border-bottom-color: var(--u-border-color);
}
</style>
