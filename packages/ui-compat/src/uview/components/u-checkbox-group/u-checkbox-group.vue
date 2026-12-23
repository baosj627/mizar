<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';

/**
 * checkboxGroup 复选框父组件 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 复选框组件一般用于需要多个选择的场景,该组件功能完整,使用方便。搭配 u-checkbox 使用
 * @tutorial https://uviewpro.cn/zh/components/checkbox.html
 * @property {Array} v-model 绑定值,选中的复选框 value(未传 value 时为 name)组成的数组(modelValue)
 * @property {String|Number} max 最多能选中多少个checkbox(默认999)
 * @property {Boolean} disabled 是否禁用所有checkbox(默认false)
 * @property {String|Number} size 组件整体的大小,可选预设 small/default/large(默认default)
 * @property {String|Number} icon-size 图标大小,单位rpx(默认20)
 * @property {Boolean} label-disabled 是否禁止点击文本操作checkbox(默认false)
 * @property {String} width 每个checkbox占组件的宽度,需带单位(默认auto)
 * @property {String} shape 外观形状,square-方形,circle-圆形(默认square)
 * @property {Boolean} wrap 是否每个checkbox都换行(默认false)
 * @property {String} active-color 选中时的颜色,应用到所有子Checkbox组件(默认主题色primary)
 * @event {Function} change 任一个checkbox状态发生变化时触发,回调为选中的 value 数组
 * @example <UCheckboxGroup v-model="values"><UCheckbox name="apple">苹果</UCheckbox></UCheckboxGroup>
 * Lynx 适配(与 uview-pro 源码差异):
 * - 源码 useParent/useChildren 组件关系 hooks 改为 provide/inject
 *   (U_CHECKBOX_GROUP_KEY,参考 u-grid 的模式):子级 u-checkbox 在 onMounted
 *   时 register 一个句柄(getValue/getName/isChecked/setChecked),onUnmounted 注销;
 * - 根节点属于父级 CSS 作用域,scoped 类对根节点不生效,行排 + 换行布局内联进
 *   rootStyle(Lynx 无 inline-flex,以 flex 代替);源码根节点的 u-clearfix
 *   (小程序 float 清浮动)在统一 flex 下无意义,已移除;
 * - 源码 useDebounce(1) 去抖改为 setTimeout 0 微批处理(onUnmounted 清理),
 *   全选/取消全选时多个子项连续变化只派发一次 change / update:modelValue;
 * - 新增 syncing 抑制标记:由 v-model 同步(watch/register)引起的子项状态变化
 *   不再回写 update:modelValue,避免子组件陆续挂载时用半成品数组覆盖使用方的绑定值;
 * - 子项句柄的 setChecked 增加 force 参数:v-model 同步走 force=true(禁用项也同步,
 *   保证"禁用且默认选中"可用),setAllChecked 全选广播走 force=false(禁用项不响应,与源码一致);
 * - max 超限时源码调用 $u.toast 弹提示,Lynx 无该全局方法(u-toast 为组件),改为 console.warn;
 * - u-form / u-form-item 尚未移植,源码向 u-form-item 发送 onFormChange 触发校验的逻辑移除;
 * - 小程序 virtualHost/styleIsolation 等 options 配置移除。
 */
import { computed, onMounted, onUnmounted, provide, ref, watch } from '@mizar/vue'
import { $u } from '../../runtime'
import { CheckboxGroupProps, U_CHECKBOX_GROUP_KEY } from './types'
import type { CheckboxChildHandle } from './types'

const props = defineProps(CheckboxGroupProps)

const emit = defineEmits<{
  (e: 'update:modelValue', val: (string | number)[]): void
  (e: 'change', val: (string | number)[]): void
}>()

/** 已注册的子级 u-checkbox 句柄(替代源码 useParent 的 children) */
const children = ref<CheckboxChildHandle[]>([])

/** 正在按 v-model 同步子项状态:期间抑制回写,避免覆盖使用方的绑定值 */
let syncing = false

/** change / update:modelValue 的微批处理定时器(替代源码 useDebounce(1)) */
let emitTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-checkbox-group 类匹配不到根节点,行排 + 换行布局必须内联,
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

/** 当前选中的子项数量 */
const selectedCount = computed(() => children.value.filter(child => child.isChecked()).length)

/** 收集当前选中的子项标识值(value 优先,否则 name) */
function collectValues(): (string | number)[] {
  return children.value.filter(child => child.isChecked()).map(child => child.getValue())
}

/**
 * 按 modelValue 同步单个子项的选中状态
 * @param child 子项句柄
 */
function syncChild(child: CheckboxChildHandle) {
  const values = props.modelValue
  if (!values) return
  const shouldBeChecked = values.indexOf(child.getValue()) !== -1
  if (shouldBeChecked !== child.isChecked()) {
    // force=true:v-model 同步时禁用项也要跟随,保证"禁用且默认选中"可用
    child.setChecked(shouldBeChecked, true)
  }
}

/**
 * 根据 modelValue 同步所有子组件状态
 */
function syncChildrenSelection() {
  if (children.value.length === 0 || !props.modelValue) return
  syncing = true
  children.value.forEach(child => syncChild(child))
  syncing = false
}

/**
 * 子组件挂载时注册自身句柄,并立即按 modelValue 同步一次
 * @param child 子项句柄
 */
function register(child: CheckboxChildHandle) {
  children.value.push(child)
  syncing = true
  syncChild(child)
  syncing = false
}

/**
 * 子组件卸载时注销
 * @param child 子项句柄
 */
function unregister(child: CheckboxChildHandle) {
  const index = children.value.indexOf(child)
  if (index !== -1) children.value.splice(index, 1)
}

/**
 * 派发 change / update:modelValue(微批处理,一次交互只派发一次)
 * 由子级 u-checkbox 状态变化后调用
 */
function emitEvent() {
  // v-model 同步引起的变化不回写,避免覆盖使用方的绑定值
  if (syncing) return
  if (emitTimer !== null) clearTimeout(emitTimer)
  emitTimer = setTimeout(() => {
    emitTimer = null
    const values = collectValues()
    emit('change', values)
    emit('update:modelValue', values)
    // 源码此处延时 60ms 向 u-form-item 发送 onFormChange 触发表单校验,
    // u-form 尚未移植,该逻辑移除
  }, 0)
}

/**
 * 选中前校验是否超过最大可选数量
 * @returns true-可以继续选中,false-已达上限
 */
function validateSelection() {
  if (props.max && selectedCount.value >= props.max) {
    // 源码此处 $u.toast(`超过最大选择数量: ${max}`),Lynx 无 $u.toast 全局方法(u-toast 为组件),改为控制台警告
    console.warn(`u-checkbox-group: 超过最大选择数量: ${props.max}`)
    return false
  }
  return true
}

/**
 * 全选 / 全不选(禁用的子项不响应,与源码一致)
 * @param checked 是否选中
 */
function setAllChecked(checked: boolean) {
  if (props.disabled) {
    console.warn('u-checkbox-group已禁用,无法操作')
    return
  }
  // 源码 broadcast('setChecked') 同样不校验 max,此处保持一致
  children.value.forEach(child => child.setChecked(checked, false))
}

/**
 * 获取选中的 name 值集合(与源码一致,取 name 而非 value)
 */
function getSelectedValues() {
  return children.value.filter(child => child.isChecked()).map(child => child.getName())
}

/** 监听 modelValue 变化,同步子组件状态(数组原地增删也能响应) */
watch(() => props.modelValue, () => syncChildrenSelection(), { deep: true })

onMounted(() => {
  syncChildrenSelection()
})

onUnmounted(() => {
  if (emitTimer !== null) clearTimeout(emitTimer)
})

// 注入给子级 u-checkbox(替代源码 useParent/useChildren)
provide(U_CHECKBOX_GROUP_KEY, { props, register, unregister, emitEvent, validateSelection })

defineExpose({
  props,
  emitEvent,
  setAllChecked,
  getSelectedValues,
  validateSelection,
  syncChildrenSelection,
  selectedCount,
  isFull: computed(() => !!props.max && selectedCount.value >= props.max),
  isEmpty: computed(() => selectedCount.value === 0),
  getChildrenCount: () => children.value.length,
})
</script>

<template>
  <MzCompatView class="u-checkbox-group" :class="customClass" :style="rootStyle">
    <slot />
  </MzCompatView>
</template>

<style scoped>
/* .u-checkbox-group 根节点的布局样式写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名,便于使用方在父作用域中覆盖样式。 */
</style>
