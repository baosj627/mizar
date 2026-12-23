<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';

/**
 * radioGroup 单选框父组件 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 单选框用于有一个选择,用户只能选择其中一个的场景。搭配 u-radio 使用
 * @tutorial https://uviewpro.cn/zh/components/radio.html
 * @property {String|Number} v-model 绑定的值,与某个radio的name一致时该radio选中(modelValue)
 * @property {Boolean} disabled 是否禁用所有radio(默认false)
 * @property {String|Number} size 组件整体的大小,可选预设 small/default/large(默认default)
 * @property {String} active-color 选中时的颜色,应用到所有子Radio组件(默认主题色primary)
 * @property {String|Number} icon-size 图标大小,单位rpx(默认20)
 * @property {String} shape 外观形状,square-方形,circle-圆形(默认circle)
 * @property {Boolean} label-disabled 是否禁止点击文本操作radio(默认false)
 * @property {String|Number} width 每个radio占组件的宽度,需带单位(默认auto)
 * @property {Boolean} wrap 是否每个radio都换行(默认false)
 * @event {Function} change 任一个radio状态发生变化时触发,回调为选中radio的name值
 * @example <u-radio-group v-model="value"></u-radio-group>
 * Lynx 适配差异:
 * - 源码 useParent/useChildren 组件关系 hooks 改为 provide/inject
 *   (U_RADIO_GROUP_KEY,参考 u-grid 的模式),向子级 u-radio 注入
 *   props / getData / setValue;
 * - 源码经事件总线向 u-form-item 派发 onFormChange 触发校验,此处改为 inject
 *   u-form-item 注入的 onFormChange(未包在 u-form-item 内时为 null,不影响使用);
 *   源码为等待 v-model 回写而延时 60ms(迁就头条小程序),此处改用 setTimeout 0
 *   的下一个宏任务,并在 onUnmounted 中清理定时器;
 * - 根节点属于父级 CSS 作用域,inline-flex + flex-wrap 布局内联进 rootStyle
 *   (Lynx 无 inline-flex,以 flex 代替);
 * - 源码根节点的 u-clearfix 类(小程序 float 布局清浮动)在统一 flex 下无意义,移除;
 * - activeColor 默认值源码为 getColor('primary'),此处等价为 var(--u-type-primary);
 * - 小程序 virtualHost/styleIsolation 等 options 配置移除。
 */
import { computed, inject, onUnmounted, provide } from '@mizar/vue'
import { $u } from '../../runtime'
import { RadioGroupProps, U_RADIO_GROUP_KEY } from './types'
import type { RadioGroupData } from './types'
import { U_FORM_ITEM_KEY } from '../u-form-item/types'
import type { FormItemProvide } from '../u-form-item/types'

const props = defineProps(RadioGroupProps)

const emit = defineEmits<{
  (e: 'update:modelValue', val: string | number): void
  (e: 'change', val: string | number): void
}>()

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-radio-group 类匹配不到根节点,行排 + 换行布局必须内联,
 * customStyle 最后合并,允许使用方覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
    },
    props.customStyle,
  ]),
)

/**
 * 父组件数据快照,供子级 u-radio 使用
 * (在子级 computed 中调用,读取 props 各字段可正常收集响应式依赖)
 */
function getData(): RadioGroupData {
  return {
    iconSize: props.iconSize,
    labelDisabled: props.labelDisabled,
    disabled: props.disabled,
    shape: props.shape,
    activeColor: props.activeColor,
    size: props.size,
    width: props.width,
    wrap: props.wrap,
    value: props.modelValue,
  }
}

/** 父级 u-form-item 注入的能力(不在表单里使用时为 null,不影响本组件工作) */
const formItem = inject<FormItemProvide | null>(U_FORM_ITEM_KEY, null)

/** 通知 u-form-item 校验的定时器(等 v-model 回写到 form 的 model 之后再校验) */
let formChangeTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 设置选中值(由子级 u-radio 通过 inject 到的 setValue 调用)
 * @param val 选中的 radio 的 name(value)值
 */
function setValue(val: string | number) {
  // 通过emit事件,设置父组件通过v-model双向绑定的值
  emit('update:modelValue', val)
  emit('change', val)
  // 放到下一个宏任务:emit 作用于父组件、再回写到 form 的 model 需要时间,
  // 立即校验会读到旧值(源码同理,只是用了 60ms 迁就头条小程序)
  if (formItem) {
    if (formChangeTimer !== null) clearTimeout(formChangeTimer)
    formChangeTimer = setTimeout(() => {
      formChangeTimer = null
      formItem.onFormChange()
    }, 0)
  }
}

onUnmounted(() => {
  if (formChangeTimer !== null) clearTimeout(formChangeTimer)
})

// 注入给子级 u-radio(替代源码 useParent/useChildren)
provide(U_RADIO_GROUP_KEY, { props, getData, setValue })

defineExpose({ props, getData, setValue })
</script>

<template>
  <MzCompatView class="u-radio-group" :class="customClass" :style="rootStyle">
    <slot />
  </MzCompatView>
</template>

<style scoped>
/* .u-radio-group 根节点的布局样式写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名,便于使用方在父作用域中覆盖样式。 */
</style>
