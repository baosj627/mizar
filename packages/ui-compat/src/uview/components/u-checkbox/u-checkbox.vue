<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * checkbox 复选框 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 该组件需要搭配 checkboxGroup 组件使用,以便用户进行操作时,获得当前复选框组的选中情况。
 * @tutorial https://uviewpro.cn/zh/components/checkbox.html
 * @property {String|Number} size 组件整体大小,可选预设 small/default/large(默认default)
 * @property {String|Number} icon-size 图标大小,单位rpx(默认20)
 * @property {String|Number} label-size label字体大小,单位rpx(默认28)
 * @property {String} label 显示的文字(默认插槽未传内容时使用)
 * @property {String|Number} value checkbox 组件的标识符
 * @property {String|Number} name 即将废弃,建议用 value;value 为空时取 name
 * @property {String} shape 形状,square-方形,circle-圆形(为空时取group的shape)
 * @property {Boolean} disabled 是否禁用(为空字符串时取group的disabled)
 * @property {Boolean} label-disabled 是否禁止点击文本操作checkbox(为空字符串时取group的label-disabled)
 * @property {String} active-color 选中时的颜色,如设置将覆盖 CheckboxGroup 的 active-color
 * @event {Function} change 某个checkbox状态发生变化时触发,回调为当前是否选中(Boolean)
 * @example <UCheckbox v-model="checked" :disabled="false">天涯</UCheckbox>
 * Lynx 适配(与 uview-pro 源码差异):
 * - 源码 useChildren 组件关系 hook 改为 inject 读取父级 u-checkbox-group 注入的
 *   props / register / unregister / emitEvent / validateSelection(参考 u-grid-item 的模式);
 * - 根节点属于父级 CSS 作用域,scoped 类对根节点不生效:行排/居中/宽度(group 的 width、wrap)
 *   全部内联进 rootStyle(Lynx 无 inline-flex,以 flex 代替);
 * - group 的 width 允许写 'Nrpx',内联样式里 Lynx 不识别 rpx,故解析后经 $u.addUnit 转 vw,
 *   百分比 / px 原样透传;源码 width 默认 'auto' 恒为真会写死 flex:0 0 auto,此处 'auto' 时不写;
 * - 源码 change 事件在切换前用 !checkedValue 发出、并延时 80ms 再通知父级,
 *   此处改为先落状态再同步发 change + 通知父级(值完全等价,去掉定时器);
 * - 禁用且选中时,源码勾选标记为白色而底色为浅灰(--disabled--checked 的 color 被
 *   u-icon 自带内联色覆盖),几乎不可见;此处勾选标记改用 var(--u-light-color) 修正;
 * - Lynx 的 <text> 不继承父 view 的字色/字号,label 的颜色与字号直接写在 text 上;
 *   源码根节点的 line-height:1.8 会竖切中文字形,未移植;
 * - 源码定义但从未使用的 .u-checkbox__label--disabled 类保留在样式表中(与源码一致不应用);
 * - u-form 尚未移植,源码从 u-form 继承 size 的分支移除;
 * - 注意 disabled / label-disabled 类型为 [String, Boolean] 且默认 ''(表示"未设置,继承group"),
 *   与源码一致:模板里简写 <UCheckbox disabled> 传入的是空字符串,请写 :disabled="true";
 * - 小程序 virtualHost/styleIsolation 等 options 配置移除。
 */
import { computed, inject, onMounted, onUnmounted, ref, watch } from '@mizar/vue'
import { $u } from '../../runtime'
import { mz } from '@mizar/core'
import { CheckboxProps } from './types'
import type { CheckboxSizeType } from './types'
import { U_CHECKBOX_GROUP_KEY } from '../u-checkbox-group/types'
import type { CheckboxChildHandle, CheckboxGroupProvide } from '../u-checkbox-group/types'
import UIcon from '../u-icon/u-icon.vue'

const props = defineProps(CheckboxProps)

const emit = defineEmits<{
  (e: 'update:modelValue', checked: boolean): void
  (e: 'change', checked: boolean): void
}>()

/** checkbox 是否选中 */
const checkedValue = ref(props.modelValue)

/** 父级 u-checkbox-group 注入的内容(单独使用时为 null) */
const parent = inject<CheckboxGroupProvide | null>(U_CHECKBOX_GROUP_KEY, null)

/** 根据 size 定义的不同配置,单位rpx(与源码一致) */
const sizeConfig: Record<CheckboxSizeType, { size: number; fontSize: number; iconSize: number }> = {
  small: { size: 28, fontSize: 24, iconSize: 16 },
  default: { size: 34, fontSize: 28, iconSize: 20 },
  large: { size: 40, fontSize: 32, iconSize: 24 },
}

/** checkbox 的标识值:value 优先,未传时取 name */
const checkboxValue = computed(() => (props.value !== '' ? props.value : props.name))

watch(
  () => props.modelValue,
  (newVal: boolean) => {
    checkedValue.value = newVal
  },
)

watch(
  () => checkedValue.value,
  (newVal: boolean) => {
    emit('update:modelValue', newVal)
  },
  { immediate: true },
)

/** 实际使用的 size(优先级:props.size > group.size;源码的 u-form.size 未移植) */
const actualSize = computed(() => {
  if (props.size !== '') return String(props.size)
  if (parent?.props?.size) return String(parent.props.size)
  return 'default'
})

/** 实际 size 是否在预设配置中 */
const isInSizeConfig = computed(() => actualSize.value in sizeConfig)

/** 用于查表的预设 size(非预设值兜底 default) */
const presetSize = computed(() =>
  (isInSizeConfig.value ? actualSize.value : 'default') as CheckboxSizeType,
)

/** 当前尺寸配置 */
const currentSizeConfig = computed(() => sizeConfig[presetSize.value])

/** 是否禁用:自身未设置(空字符串)时取 group 的配置 */
const isDisabled = computed(() => {
  if (props.disabled !== '') return !!props.disabled
  return parent?.props?.disabled ?? false
})

/** 是否禁止点击 label:自身未设置(空字符串)时取 group 的配置 */
const isLabelDisabled = computed(() => {
  if (props.labelDisabled !== '') return !!props.labelDisabled
  return parent?.props?.labelDisabled ?? false
})

/** 组件尺寸(勾选框宽高),rpx 数值,默认 34 */
const checkboxSize = computed(() => currentSizeConfig.value.size)

/** 勾选图标的尺寸,rpx 数值,默认 20 */
const checkboxIconSize = computed(() => {
  if (props.iconSize) return props.iconSize
  if (parent?.props?.iconSize) return parent.props.iconSize
  if (isInSizeConfig.value) return currentSizeConfig.value.iconSize
  return 20
})

/** label 字体大小(预设 size 走配置表,否则取 labelSize;为空时由样式类兜底 30rpx) */
const labelFontSize = computed(() => {
  if (isInSizeConfig.value) return $u.addUnit(currentSizeConfig.value.fontSize)
  return $u.addUnit(props.labelSize)
})

/** 选中激活时的颜色:自身 > group > 主题色(源码兜底字面量 'primary',此处等价为主题变量) */
const elActiveColor = computed(() => {
  if (props.activeColor) return props.activeColor
  return parent?.props?.activeColor || 'var(--u-type-primary)'
})

/** 组件形状:自身 > group > square */
const elShape = computed(() => {
  if (props.shape) return props.shape
  return parent?.props?.shape || 'square'
})

/** 勾选框动态样式:宽高 + 选中态配色(选中且未禁用时才染色,与源码一致) */
const iconStyle = computed(() => {
  const style: Record<string, string> = {}
  if (elActiveColor.value && checkedValue.value && !isDisabled.value) {
    style.borderColor = elActiveColor.value
    style.backgroundColor = elActiveColor.value
  }
  style.width = $u.addUnit(checkboxSize.value)
  style.height = $u.addUnit(checkboxSize.value)
  return style
})

/**
 * 勾选图标颜色:未选中为透明;选中为白色。
 * 源码禁用且选中时仍为白色(浅灰底上几乎不可见),此处修正为 var(--u-light-color)。
 */
const iconColor = computed(() => {
  if (!checkedValue.value) return 'transparent'
  return isDisabled.value ? 'var(--u-light-color)' : 'var(--u-white-color)'
})

/** 勾选框类名(非根节点,scoped 样式生效) */
const iconClass = computed(() => {
  const classes: string[] = ['u-checkbox__icon-wrap--' + elShape.value]
  if (checkedValue.value) classes.push('u-checkbox__icon-wrap--checked')
  if (isDisabled.value) classes.push('u-checkbox__icon-wrap--disabled')
  if (checkedValue.value && isDisabled.value) classes.push('u-checkbox__icon-wrap--disabled--checked')
  return classes
})

/**
 * group 的 width 需带单位;内联样式里 Lynx 不识别 rpx,'Nrpx' 解析后经 $u.addUnit 转 vw,
 * 百分比 / px / vw 等原样透传。
 */
function toWidth(width: string): string {
  const matched = /^([+-]?\d+(?:\.\d+)?)rpx$/.exec(width)
  return matched ? $u.addUnit(matched[1]) : width
}

/** 由 group 的 width / wrap 决定的宽度样式(flex 用长写法,兼容性更稳) */
const widthStyle = computed(() => {
  const style: Record<string, string> = {}
  if (parent?.props?.wrap) {
    style.width = '100%'
    style.flexGrow = '0'
    style.flexShrink = '0'
    style.flexBasis = '100%'
    return style
  }
  const width = parent?.props?.width
  if (width && width !== 'auto') {
    style.width = toWidth(width)
    style.flexGrow = '0'
    style.flexShrink = '0'
    style.flexBasis = toWidth(width)
  }
  return style
})

/**
 * 根节点完整样式。Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的
 * .u-checkbox 类匹配不到根节点,布局必须内联;customStyle 最后,允许使用方覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      overflow: 'hidden',
    },
    widthStyle.value,
    props.customStyle,
  ]),
)

/** label 文字样式(Lynx 的 text 不继承父 view 的字色/字号,必须写在 text 上) */
const labelStyle = computed(() => {
  const style: Record<string, string> = {}
  if (labelFontSize.value) style.fontSize = labelFontSize.value
  return style
})

/** 派发 change,并通知父级 group 汇总 */
function emitEvent() {
  emit('change', checkedValue.value)
  parent?.emitEvent()
}

/** 设置通过 v-model 绑定的组件的值(超过 max 时不予选中) */
function setValue() {
  if (checkedValue.value) {
    checkedValue.value = false
    emitEvent()
  } else {
    // 判断是否超过了可选的最大数量
    if (parent && !parent.validateSelection()) return
    checkedValue.value = true
    emitEvent()
  }
  mz?.uiHaptic?.('selection')
}

/**
 * 由父级 group 设置选中状态
 * @param checked 是否选中
 * @param force true 表示来自 v-model 同步,禁用项也跟随;否则禁用项忽略(与源码一致)
 */
function setChecked(checked: boolean, force = false) {
  if (isDisabled.value && !force) return
  const needEmit = checkedValue.value !== checked
  checkedValue.value = checked
  if (needEmit) emitEvent()
}

/** 点击 label */
function onClickLabel() {
  if (!isLabelDisabled.value && !isDisabled.value) setValue()
}

/** 点击勾选框 */
function toggle() {
  if (!isDisabled.value) setValue()
}

/** 注册到父级 group 的句柄(替代源码 useChildren 的 getExposed 访问) */
const childHandle: CheckboxChildHandle = {
  getValue: () => checkboxValue.value,
  getName: () => props.name,
  isChecked: () => checkedValue.value,
  setChecked,
}

onMounted(() => {
  parent?.register(childHandle)
})

onUnmounted(() => {
  parent?.unregister(childHandle)
})

defineExpose({
  isChecked: computed(() => checkedValue.value),
  label: props.label,
  name: props.name,
  value: checkboxValue,
  setValue,
  emitEvent,
  props,
  setChecked,
})
</script>

<template>
  <MzCompatView class="u-checkbox" :class="customClass" :style="rootStyle">
    <MzCompatView class="u-checkbox__icon-wrap" :class="iconClass" :style="iconStyle" @tap="toggle">
      <UIcon name="checkbox-mark" :size="checkboxIconSize" :color="iconColor" />
    </MzCompatView>
    <MzCompatText class="u-checkbox__label" :style="labelStyle" @tap="onClickLabel"><slot>{{ label }}</slot></MzCompatText>
  </MzCompatView>
</template>

<style scoped>
/* .u-checkbox 根节点的布局样式写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留类名,便于使用方在父作用域中覆盖样式。 */

.u-checkbox__icon-wrap {
  flex: none;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 42rpx;
  height: 42rpx;
  text-align: center;
  border: 1px solid var(--u-border-color);
  transition-property: color, border-color, background-color;
  transition-duration: 0.2s;
}

.u-checkbox__icon-wrap--circle {
  border-radius: 100%;
}

.u-checkbox__icon-wrap--square {
  border-radius: 6rpx;
}

.u-checkbox__icon-wrap--checked {
  background-color: var(--u-type-primary);
  border-color: var(--u-type-primary);
}

/* 禁用态排在选中态之后,保证"禁用且选中"时以禁用配色为准 */
.u-checkbox__icon-wrap--disabled {
  background-color: var(--u-bg-gray-light);
  border-color: var(--u-border-color);
}

/* 源码此处用 color 控制勾选标记颜色,Lynx 的 text 不继承父 view 字色,
   实际由 u-icon 的 iconColor 内联下发,本类保留占位以便使用方覆盖 */
.u-checkbox__icon-wrap--disabled--checked {
  background-color: var(--u-bg-gray-light);
}

.u-checkbox__label {
  margin-left: 10rpx;
  margin-right: 24rpx;
  color: var(--u-content-color);
  font-size: 30rpx;
}

/* 源码定义但未应用的禁用文字色(与源码保持一致,不在模板中使用) */
.u-checkbox__label--disabled {
  color: var(--u-bg-gray-light);
}
</style>
