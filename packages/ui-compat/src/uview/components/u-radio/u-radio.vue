<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * radio 单选框 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 单选框用于有一个选择,用户只能选择其中一个的场景。需搭配 u-radio-group 使用。
 * @tutorial https://uviewpro.cn/zh/components/radio.html
 * @property {String|Number} icon-size 图标大小,单位rpx(默认20)
 * @property {String|Number} label-size label字体大小,单位rpx(默认28)
 * @property {String} label radio的标签文字(默认插槽未传内容时显示)
 * @property {String|Number} value radio的值,与 u-radio-group 的 v-model 相等时选中
 * @property {String|Number} name radio组件的标示符(即将废弃,value 为空时取此值)
 * @property {String} shape 形状,circle-圆形,square-方形(为空时取 group 的 shape,默认circle)
 * @property {String|Boolean} disabled 是否禁用(为空时取 group 的 disabled,默认false)
 * @property {String|Boolean} label-disabled 是否禁止点击文本操作radio(为空时取 group 的值,默认false)
 * @property {String} active-color 选中时的颜色,设置后覆盖 group 的 active-color
 * @property {String|Number} size 组件整体大小,预设 small/default/large 或数值(rpx,默认34)
 * @event {Function} change 该radio由未选中变为选中时触发,回调值为该radio的 value(或 name)
 * @example <URadio :label-disabled="false">门掩黄昏,无计留春住</URadio>
 * Lynx 适配(与 uview-pro 源码差异):
 * - 源码 useChildren 组件关系 hooks 改为 inject 读取 u-radio-group 注入的
 *   props / getData / setValue(U_RADIO_GROUP_KEY,参考 u-grid-item 的模式);
 * - 源码"props.size > u-radio-group.size > u-form.size"的三级优先级完整保留,
 *   第三级同样改为 inject(U_FORM_KEY,不在表单内时为 null);
 * - 根节点属于父级 CSS 作用域,scoped 的 .u-radio 类对根节点不生效:
 *   行排/居中/宽度(group 的 width、wrap)全部内联进 rootStyle;
 *   源码小程序 float 与 H5 flex 的条件分支合并为统一 flex,flex 简写拆成
 *   flex-grow/flex-shrink/flex-basis 三项下发;
 * - 源码根节点的 user-select:none、line-height:1.8 未移植(Lynx 无 user-select;
 *   行高交给 text 默认值,避免中文字形被裁切,见 u-link 的同类说明);
 * - Lynx 的 text 不继承父 view 的 color,勾选图标颜色只能由 UIcon 的 color
 *   下发(源码亦然:u-icon 自身内联 color 优先于 icon-wrap 继承色),因此源码
 *   .u-radio__icon-wrap--disabled--checked 这条只改继承色的规则在源码里就已经
 *   够不到图标,此处不再保留该 CSS 规则,但类名照常挂上,便于使用方覆盖;
 * - 源码 .u-radio__label--disabled(#f1f1f1)在源码模板中从未被绑定,且该色在
 *   白底上不可读,此处同样不绑定,禁用态 label 仍为 var(--u-content-color);
 * - 源码自定义数值 size 只影响 label 字号、不影响选框尺寸(currentSizeConfig
 *   恒取预设),此处修正为:非预设值按数值(rpx)作为选框边长,与 u-switch 的
 *   移植处理一致;
 * - 源码 labelFontSize 在 size 命中预设时(即默认情况)恒忽略 label-size,
 *   此处修正为 label-size 优先,与官方文档的 label-size 说明一致;
 * - 源码无父组件时 activeColor 兜底为字符串 'primary'(非法 CSS 颜色),
 *   此处兜底为 var(--u-type-primary);
 * - 小程序 virtualHost/styleIsolation 等 options 配置移除。
 */
import { computed, inject } from '@mizar/vue'
import { $u } from '../../runtime'
import { mz } from '@mizar/core'
import { RadioProps } from './types'
import type { RadioSizeType } from './types'
import { U_RADIO_GROUP_KEY } from '../u-radio-group/types'
import type { RadioGroupData, RadioGroupProvide } from '../u-radio-group/types'
import { U_FORM_KEY } from '../u-form/types'
import type { FormProvide } from '../u-form/types'
import UIcon from '../u-icon/u-icon.vue'

const props = defineProps(RadioProps)

const emit = defineEmits<{
  (e: 'change', value: string | number): void
}>()

/** 父级 u-radio-group 注入的内容(未包裹在 u-radio-group 内时为 null) */
const parent = inject<RadioGroupProvide | null>(U_RADIO_GROUP_KEY, null)

/** 祖先 u-form 注入的内容(不在表单内时为 null),仅用于继承 size */
const form = inject<FormProvide | null>(U_FORM_KEY, null)

/** 无父组件时的兜底数据(各项为 null,表示"父级未提供") */
const emptyParentData: RadioGroupData = {
  iconSize: null,
  labelDisabled: null,
  disabled: null,
  shape: null,
  activeColor: null,
  size: null,
  width: null,
  wrap: null,
  value: null,
}

/**
 * 父组件数据快照。getData() 内部读取 group 的 props 各字段,
 * 在 computed 中调用即可正常收集响应式依赖。
 */
const parentData = computed<RadioGroupData>(() => parent?.getData() ?? emptyParentData)

/** radio 的值:value 为空时回退到 name(name 即将废弃) */
const radioValue = computed<string | number>(() => (props.value !== '' ? props.value : props.name))

/** 各预设 size 对应的配置(单位rpx,与源码一致) */
const sizeConfig: Record<RadioSizeType, { size: number; fontSize: number; iconSize: number }> = {
  small: { size: 28, fontSize: 24, iconSize: 16 },
  default: { size: 34, fontSize: 28, iconSize: 20 },
  large: { size: 40, fontSize: 32, iconSize: 24 },
}

/** 实际使用的 size(优先级:props.size > u-radio-group.size > u-form.size,与源码一致) */
const actualSize = computed(() => {
  if (props.size !== '') return String(props.size)
  if (parent?.props?.size) return String(parent.props.size)
  if (form?.props?.size) return String(form.props.size)
  return 'default'
})

/** 实际 size 是否命中预设配置 */
const isInSizeConfig = computed(() => actualSize.value in sizeConfig)

/** 当前尺寸配置(非预设值时取 default,用于 fontSize / iconSize 兜底) */
const currentSizeConfig = computed(
  () => sizeConfig[(isInSizeConfig.value ? actualSize.value : 'default') as RadioSizeType],
)

/** 是否禁用:自身未显式设置时,跟随父组件 u-radio-group */
const elDisabled = computed<boolean>(() => {
  if (props.disabled !== '') return Boolean(props.disabled)
  if (parentData.value.disabled !== null) return Boolean(parentData.value.disabled)
  return false
})

/** 是否禁止点击 label 选中:自身未显式设置时,跟随父组件 */
const elLabelDisabled = computed<boolean>(() => {
  if (props.labelDisabled !== '') return Boolean(props.labelDisabled)
  if (parentData.value.labelDisabled !== null) return Boolean(parentData.value.labelDisabled)
  return false
})

/**
 * 选框边长(rpx 数值,默认34)。
 * 预设值取配置表;自定义数值直接当边长(源码此处恒取预设,见文件头差异说明)。
 */
const elSize = computed<number>(() => {
  if (isInSizeConfig.value) return currentSizeConfig.value.size
  const n = parseFloat(actualSize.value)
  return Number.isNaN(n) ? sizeConfig.default.size : n
})

/** 勾选图标尺寸(rpx 数值,默认20;交给 UIcon 内部 addUnit,此处不转换) */
const elIconSize = computed<string | number>(() => {
  if (props.iconSize) return props.iconSize
  if (parent?.props?.iconSize) return parent.props.iconSize
  if (isInSizeConfig.value) return currentSizeConfig.value.iconSize
  return 20
})

/** label 字号(label-size 优先,其次按 size 预设,默认28rpx) */
const labelFontSize = computed(() => {
  if (props.labelSize) return $u.addUnit(props.labelSize)
  if (isInSizeConfig.value) return $u.addUnit(currentSizeConfig.value.fontSize)
  return $u.addUnit(sizeConfig.default.fontSize)
})

/** 选中激活时的颜色:自身 > 父组件 > 主题色 */
const elActiveColor = computed(() => {
  if (props.activeColor) return props.activeColor
  if (parentData.value.activeColor) return parentData.value.activeColor
  return 'var(--u-type-primary)'
})

/** 形状:自身 > 父组件 > circle */
const elShape = computed(() => {
  if (props.shape) return props.shape
  if (parentData.value.shape) return parentData.value.shape
  return 'circle'
})

/**
 * 是否选中:父组件 v-model 的值与本 radio 的 value 相等即选中。
 * 沿用源码的宽松相等(字符串 '1' 与数字 1 视为同一项)。
 */
const isChecked = computed(() => parentData.value.value == radioValue.value)

/**
 * 根节点样式:Lynx 中组件根元素属于父级 CSS 作用域(根节点 l-css-id 是父页面的),
 * 自身 scoped 的 .u-radio 类匹配不到根节点,行排/居中与 group 下发的宽度必须内联。
 * customStyle 放最后,允许使用方覆盖。
 */
const rootStyle = computed(() => {
  const style: Record<string, any> = {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  }
  // wrap:每个 radio 独占一行(源码 H5/APP 用 flex: 0 0 100% 实现换行)
  if (parentData.value.wrap) {
    style.width = '100%'
    style.flexGrow = '0'
    style.flexShrink = '0'
    style.flexBasis = '100%'
  } else if (parentData.value.width) {
    // group 的 width 默认为 'auto',addUnit 对非数值原样返回
    const w = $u.addUnit(parentData.value.width)
    style.width = w
    style.flexGrow = '0'
    style.flexShrink = '0'
    style.flexBasis = w
  }
  return $u.toStyle([style, props.customStyle])
})

/** 选框动态样式:尺寸恒定下发;选中且未禁用时用 activeColor 填充 */
const iconWrapStyle = computed(() => {
  const style: Record<string, any> = {}
  if (elActiveColor.value && isChecked.value && !elDisabled.value) {
    style.borderColor = elActiveColor.value
    style.backgroundColor = elActiveColor.value
  }
  style.width = $u.addUnit(elSize.value)
  style.height = $u.addUnit(elSize.value)
  return style
})

/**
 * 勾选图标颜色。Lynx 的 text 不继承父 view 的 color,必须由 UIcon 的 color 下发;
 * 未选中时用 transparent 占位(与源码一致,保证选框内高度稳定)。
 */
const iconColor = computed(() => (isChecked.value ? 'var(--u-white-color)' : 'transparent'))

/** 选框类名(形状 / 选中 / 禁用),顺序与源码 CSS 书写顺序对应 */
const iconClass = computed(() => {
  const classes: string[] = ['u-radio__icon-wrap--' + elShape.value]
  if (isChecked.value) classes.push('u-radio__icon-wrap--checked')
  if (elDisabled.value) classes.push('u-radio__icon-wrap--disabled')
  if (isChecked.value && elDisabled.value) classes.push('u-radio__icon-wrap--disabled--checked')
  return classes.join(' ')
})

/**
 * 发出 change 事件。
 * 仅在"由未选中变为选中"时发出,避免重复点击同一项时多次触发(与源码一致)。
 */
function emitEvent() {
  // 宽松不等,与 isChecked 的比较口径保持一致
  if (parentData.value.value != radioValue.value) {
    emit('change', radioValue.value)
    mz?.uiHaptic?.('selection')
  }
}

/**
 * 改变选中状态:把父组件的 v-model 置为本组件的值,
 * 其余 radio 经 computed 比较后自动取消选中,因而只剩一个选中项。
 */
function setRadioCheckedStatus() {
  emitEvent()
  parent?.setValue(radioValue.value)
}

/** 点击选框 */
function toggle() {
  if (!elDisabled.value) setRadioCheckedStatus()
}

/** 点击 label */
function onClickLabel() {
  if (!elLabelDisabled.value && !elDisabled.value) setRadioCheckedStatus()
}
</script>

<template>
  <MzCompatView class="u-radio" :class="customClass" :style="rootStyle">
    <MzCompatView class="u-radio__icon-wrap" :class="iconClass" :style="iconWrapStyle" @tap="toggle">
      <UIcon name="checkbox-mark" :size="elIconSize" :color="iconColor" />
    </MzCompatView>
    <MzCompatText
      class="u-radio__label"
      :style="{ fontSize: labelFontSize }"
      @tap="onClickLabel"
    ><slot>{{ label }}</slot></MzCompatText>
  </MzCompatView>
</template>

<style scoped>
/* .u-radio 根节点的布局样式写在 rootStyle 内联样式里:Lynx 组件根元素属于父级
   CSS 作用域,本组件 scoped 类样式对根节点不生效。保留类名,便于使用方在父作用
   域中覆盖样式。 */

.u-radio__icon-wrap {
  display: flex;
  flex-direction: row;
  flex-grow: 0;
  flex-shrink: 0;
  flex-basis: auto;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  /* 默认边长,实际由 iconWrapStyle 按 size 内联覆盖 */
  width: 42rpx;
  height: 42rpx;
  text-align: center;
  border: 1px solid var(--u-border-color);
  transition-property: border-color, background-color;
  transition-duration: 0.2s;
}

.u-radio__icon-wrap--circle {
  border-radius: 100%;
}

.u-radio__icon-wrap--square {
  border-radius: 3px;
}

/* 选中态(未禁用时会被 iconWrapStyle 的 activeColor 内联覆盖) */
.u-radio__icon-wrap--checked {
  background-color: var(--u-type-primary);
  border-color: var(--u-type-primary);
}

/* 禁用态写在选中态之后:同为单类选择器,靠书写顺序取胜(与源码一致) */
.u-radio__icon-wrap--disabled {
  background-color: var(--u-bg-gray-light);
  border-color: var(--u-border-color);
}

/* .u-radio__icon-wrap--disabled--checked 类名照常挂上(供使用方覆盖),但不写
   规则:源码该规则只改继承色 color,而勾选图标的颜色由 UIcon 自身内联下发,
   Lynx 的 text 也不继承父 view 的 color,该规则在两端都够不到图标。 */

.u-radio__label {
  word-wrap: break-word;
  /* 允许在行内被压缩换行(根节点是 flex 行容器,label 需要能收缩才会折行) */
  flex-shrink: 1;
  margin-left: 10rpx;
  margin-right: 24rpx;
  /* 字号由 labelFontSize 内联下发;Lynx 的 text 不继承父 view 颜色,颜色写在此处 */
  color: var(--u-content-color);
  font-size: 30rpx;
}
</style>
