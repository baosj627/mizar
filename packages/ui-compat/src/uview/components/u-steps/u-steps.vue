<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';

/**
 * steps 步骤条 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 该组件一般用于完成一个任务要分几个步骤,标识目前处于第几步的场景。
 * 搭配 u-step 使用,也可以只传 list 由组件自行渲染。
 * @tutorial https://uviewpro.cn/zh/components/steps.html
 * @property {String} mode 设置模式,dot-圆点,number-数字(默认dot)
 * @property {Array} list 步骤条数据,数组项为 { name, desc, icon };
 *                        默认插槽里手写了 u-step 时,list 不再生效
 * @property {String} type 主题类型(源码 0.6.15 模板中未使用,保留 API)
 * @property {String} direction row-横向,column-竖向(默认row)
 * @property {Number|String} current 设置当前处于第几步,从 0 开始(默认0)
 * @property {String} active-color 已完成步骤的激活颜色(默认var(--u-type-primary))
 * @property {String} un-active-color 未完成步骤的颜色(默认var(--u-type-info))
 * @property {String} icon 完成态的自定义图标,mode=number 时生效(默认checkmark)
 * @property {Object|String} custom-style 自定义根节点样式
 * @property {String} custom-class 自定义根节点样式类
 * @example <USteps :list="list" :current="1" />
 * @example <USteps mode="number" :current="1"><UStep name="已下单" /><UStep name="已发货" /></USteps>
 *
 * Lynx 适配 / 与 uview-pro 0.6.15 源码的差异:
 * - 【组件通信】源码的 useParent/useChildren 改为 Vue provide/inject(U_STEPS_KEY,
 *   参考 u-grid / u-collapse 的模式):子级 u-step 在 setup 阶段同步登记自身 uid,
 *   父级按登记顺序(即模板顺序)给出步骤序号与总数,onUnmounted 注销。
 *   之所以在 setup 而不是 onMounted 登记:序号首帧就要参与渲染(决定第几步已完成、
 *   最后一步不画连接线),放到 onMounted 会先闪一帧错误状态;
 * - 【节点精简】源码根节点是一个无样式的 <view> 包着真正的 .u-steps,
 *   此处直接以 .u-steps 为根节点(customClass/customStyle 的落点与源码一致);
 *   由于 Lynx 组件根元素挂的是父级作用域的 l-css-id,自身 scoped 的 .u-steps 类
 *   对根节点不生效,flex 排布必须内联进 rootStyle,customStyle 最后合并;
 * - 【无布局查询】连接线全部用 CSS 绝对定位 + 百分比/calc 实现(见 u-step.vue),
 *   不依赖 boundingClientRect,因此没有测量兜底 prop 的必要;
 * - 源码 type prop 在 0.6.15 的模板里并未被使用(激活色只认 activeColor),
 *   此处保持一致:prop 保留但不参与渲染,需要主题色请直接传 active-color;
 * - 源码 defineExpose 的 childLen 拼写与返回值保留(childLen() 返回子项数量);
 * - 小程序 options(virtualHost / styleIsolation / addGlobalClass)已移除。
 */
import { computed, provide, ref } from '@mizar/vue'
import { $u } from '../../runtime'
import { StepsProps, U_STEPS_KEY } from './types'
import UStep from '../u-step/u-step.vue'

const props = defineProps(StepsProps)

/** 已登记的子级 u-step 的 uid,数组下标即步骤序号(替代源码 useParent 的 children) */
const children = ref<string[]>([])

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-steps 类匹配不到根节点,flex 方向必须内联;
 * customStyle 最后合并,允许使用方覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: props.direction === 'column' ? 'column' : 'row',
      width: '100%',
    },
    props.customStyle,
  ]),
)

/**
 * 子组件登记(setup 阶段同步调用,登记顺序即模板顺序)
 * @param uid 子组件唯一 id
 */
function register(uid: string) {
  children.value.push(uid)
}

/**
 * 子组件注销
 * @param uid 子组件唯一 id
 */
function unregister(uid: string) {
  const index = children.value.indexOf(uid)
  if (index !== -1) children.value.splice(index, 1)
}

/**
 * 查询子组件的步骤序号
 * @param uid 子组件唯一 id
 * @returns 序号,未登记返回 -1
 */
function indexOf(uid: string) {
  return children.value.indexOf(uid)
}

/** 子项总数 */
function count() {
  return children.value.length
}

// 注入给子级 u-step(替代源码 useParent/useChildren)
provide(U_STEPS_KEY, { props, register, unregister, indexOf, count })

defineExpose({
  props,
  /** 子项数量(与源码同名 API) */
  childLen: () => children.value.length,
})
</script>

<template>
  <MzCompatView class="u-steps" :class="customClass" :style="rootStyle">
    <!-- 手写 u-step 时走默认插槽;否则按 list 渲染 -->
    <slot>
      <UStep
        v-for="(item, index) in list"
        :key="index"
        :name="item.name"
        :desc="item.desc"
        :icon="item.icon"
      />
    </slot>
  </MzCompatView>
</template>

<style scoped>
/* .u-steps 根节点的 flex 排布写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名,便于使用方在父作用域中覆盖样式。
   本组件无 animation,无需向 src/uview/theme.css 追加 @keyframes。 */
</style>
