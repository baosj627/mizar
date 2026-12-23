<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * formItem 表单项 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 此组件一般用于表单场景,可以配置 Input 输入框、Select 弹出框,进行表单验证等。
 * 必须搭配 u-form 使用(单独使用时不做校验,只做布局)。
 * @tutorial https://uviewpro.cn/zh/components/form.html
 * @property {String} label 左侧提示文字
 * @property {String} prop 表单域 model 对象的属性名,使用 validate/resetFields 时必填
 * @property {String|Boolean} border-bottom 是否显示表单域的下划线边框(默认继承 u-form)
 * @property {String} label-position 表单域提示文字的位置,left-左侧,top-上方(默认继承 u-form)
 * @property {String|Number} label-width 提示文字的宽度,单位rpx(默认继承 u-form,u-form 默认90)
 * @property {Object} label-style label的样式,对象形式
 * @property {String} label-align label的对齐方式(默认继承 u-form)
 * @property {String} right-icon 右侧自定义字体图标(限uView内置图标)
 * @property {String} left-icon 左侧自定义字体图标(限uView内置图标)
 * @property {Object} left-icon-style 左侧图标的样式,对象形式
 * @property {Object} right-icon-style 右侧图标的样式,对象形式
 * @property {Boolean} required 是否显示左边的"*"号,仅起展示作用,校验必填请在 rules 中配置(默认false)
 * @property {String} size 表单项大小,可选 default/small/large(默认继承 u-form)
 * @example <UFormItem label="姓名" prop="name"><UInput v-model="form.name" /></UFormItem>
 *
 * Lynx 适配(与 uview-pro 0.6.15 源码差异清单):
 * - 源码的 useParent/useChildren(mitt 事件总线)改为 inject 读取父级 u-form 通过
 *   U_FORM_KEY 注入的 props/rules/model/addField/removeField(同 u-grid-item 模式);
 * - 源码在 onMounted 里把父级配置快照到 parentData,这里改为 computed 直接读父级响应式
 *   props,父表单的 label-width / label-position 等变化能实时生效;
 * - 校验内核由 async-validator 换成 ../u-form/validator.ts 的简化实现(详见其文件头);
 * - change 触发:源码依赖 u-input 通过事件总线派发 onFormChange,Lynx 没有事件总线,
 *   改为 watch 父表单 model 中本字段的值,值变化即按 change 规则校验(对任何输入组件都生效);
 *   blur 触发无法被动感知,需使用方在输入组件的 @blur 中调用 u-form 的 validateField(prop, cb, 'blur'),
 *   或 inject U_FORM_ITEM_KEY 后调用 onFormBlur(演示页给出了写法);
 * - 必填星号原为 :before 伪元素(nvue 下已是 text),Lynx 无伪元素,统一用真实 <text> 绝对定位;
 * - errorType 的 message(下方红字)、border-bottom(下划线变红)已实现;
 *   border(输入框边框变红)需要子级输入组件 inject U_FORM_ITEM_KEY 读取 borderError 自行处理
 *   (源码是通过 :deep(.u-input--border) 实现,Lynx 禁用 :deep);toast 方式不生效(无全局 $u.toast);
 * - 下划线边框原为全局类 u-border-bottom(:after + scale 细线),Lynx 改为根节点真实 border;
 * - 错误文案的 line-height 不再等于 font-size:Lynx 的 <text> 行高等于字号会竖切中文字形,
 *   故只设置 font-size,行高交给引擎;
 * - Lynx 的 <text> 不继承父 view 的 color/font-size,label 与错误文案的字号颜色直接写在 text 上;
 *   左/右图标颜色源码靠 CSS 继承(主文字色 / 浅色),这里显式通过 UIcon 的 color 下发,
 *   leftIconStyle.color / rightIconStyle.color 优先;
 * - 根节点 scoped 样式在 Lynx 不生效,根节点布局/内边距/下划线全部走 rootStyle 内联;
 * - 小程序 options 与 #ifdef 条件编译已移除。
 */
import { computed, inject, onMounted, onUnmounted, provide, ref, useSlots, watch } from '@mizar/vue'
import { $u } from '../../runtime'
import UIcon from '../u-icon/u-icon.vue'
import { U_FORM_KEY } from '../u-form/types'
import type { FormProvide } from '../u-form/types'
import type { FormRuleItem } from '../u-form/validator'
import { normalizeRules, validateRules } from '../u-form/validator'
import { FormItemProps, U_FORM_ITEM_KEY } from './types'

const props = defineProps(FormItemProps)

const slots = useSlots()

/** 父级 u-form 注入的内容(未包裹在 u-form 内时为 null,此时只做布局不做校验) */
const parent = inject<FormProvide | null>(U_FORM_KEY, null)

/** 存储初始值,用于 resetField 重置 */
const initialValue = ref<any>('')
/** 校验状态:'' / validating / success / error */
const validateState = ref('')
/** 校验失败的提示语 */
const validateMessage = ref('')
/** 当前表单项的值 */
const fieldValue = ref<any>('')

/** 错误提示方式,取父表单的 errorType,单独使用时默认只显示 message */
const errorType = computed<string[]>(() => (parent ? (parent.props.errorType as string[]) : ['message']))

/**
 * 是否以某种方式显示错误
 * errorType: ['message', 'toast', 'border-bottom', 'border', 'none']
 * @param type 提示方式
 */
function showError(type: string): boolean {
  if (errorType.value.indexOf('none') >= 0) return false
  return errorType.value.indexOf(type) >= 0
}

/** 根据 size 定义不同的配置(单位 rpx) */
const sizeConfig: Record<string, { fontSize: number; iconSize: number; messageSize: number }> = {
  small: { fontSize: 24, iconSize: 28, messageSize: 20 },
  default: { fontSize: 28, iconSize: 32, messageSize: 24 },
  large: { fontSize: 32, iconSize: 36, messageSize: 28 },
}

/** 实际使用的 size(优先级:u-form-item.size > u-form.size > default) */
const actualSize = computed(() => {
  if (props.size !== '') return String(props.size)
  if (parent?.props?.size) return String(parent.props.size)
  return 'default'
})

/** 实际 size 是否为预设值 */
const isInSizeConfig = computed(() => actualSize.value in sizeConfig)

/** 预设 size(用于查找 sizeConfig) */
const presetSize = computed(() => (isInSizeConfig.value ? actualSize.value : 'default'))

/** 当前尺寸配置 */
const currentSizeConfig = computed(() => sizeConfig[presetSize.value])

/** label 实际字号:预设值取配置,自定义值直接当字号处理 */
const actualFontSize = computed(() => {
  if (isInSizeConfig.value) return $u.addUnit(currentSizeConfig.value.fontSize)
  return $u.addUnit(actualSize.value)
})

/** 图标大小(rpx 数值,直接交给 UIcon 的 size) */
const currentIconSize = computed(() => currentSizeConfig.value.iconSize)

/**
 * label 的宽度:本组件设置了非空、非 0 的值时优先,否则取 u-form 的值,再兜底 90。
 * (与上游 `props.labelWidth != 0 && props.labelWidth !== ''` 的宽松比较保持一致:
 * 传 0 或 '0' 都视为未设置,回落到父级)
 */
const elLabelWidth = computed<string | number>(() => {
  if (props.labelWidth !== '' && Number(props.labelWidth) !== 0) return props.labelWidth
  const parentWidth = parent?.props?.labelWidth
  if (parentWidth !== undefined && parentWidth !== '') return parentWidth
  return 90
})

/** label 的位置,左侧或者上方 */
const elLabelPosition = computed(() => props.labelPosition || parent?.props?.labelPosition || 'left')

/** label 的对齐方式 */
const elLabelAlign = computed(() => props.labelAlign || parent?.props?.labelAlign || 'left')

/** label 的样式,优先本组件的值 */
const elLabelStyle = computed<Record<string, any>>(() => {
  if (Object.keys(props.labelStyle).length) return props.labelStyle
  return parent?.props?.labelStyle || {}
})

/** 是否显示下划线边框,子组件设置了值(非空串)则优先 */
const elBorderBottom = computed<boolean>(() => {
  if (props.borderBottom !== '') return !!props.borderBottom
  return parent?.props?.borderBottom ? true : false
})

/**
 * label 区域宽度:label 在左时为 labelWidth(label 为空且无 label 插槽时为 auto),
 * label 在上时占满一行
 */
const uLabelWidth = computed(() => {
  if (elLabelPosition.value !== 'left') return '100%'
  if (props.label === '' && !slots.label) return 'auto'
  return $u.addUnit(elLabelWidth.value)
})

/**
 * 根节点完整样式(含内边距与下划线边框)。
 * Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的 .u-form-item 类匹配不到根节点,
 * 故列布局、内边距、下划线全部内联;customStyle 最后,允许使用方覆盖。
 */
const rootStyle = computed(() => {
  const style: Record<string, any> = {
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    width: '100%',
    paddingTop: $u.addUnit(20),
    paddingBottom: $u.addUnit(20),
  }
  // 原全局类 u-border-bottom 的 :after 细线,Lynx 改为真实 border;
  // errorType 含 border-bottom 且校验不通过时,线条变红(对应源码 __border-bottom--error)
  if (elBorderBottom.value) {
    style.borderBottomWidth = '1px'
    style.borderBottomStyle = 'solid'
    style.borderBottomColor =
      validateState.value === 'error' && showError('border-bottom')
        ? 'var(--u-type-error)'
        : 'var(--u-border-color)'
  }
  return $u.toStyle([style, props.customStyle])
})

/** 主体区域:label 在左则行排,在上则列排 */
const bodyStyle = computed(() => ({
  flexDirection: elLabelPosition.value === 'left' ? 'row' : 'column',
}))

// Native flex:1 uses a zero basis. In a top-label column this collapses the
// input/upload slot and paints its content over the next row. Only distribute
// horizontal space for left labels; top labels keep their intrinsic height.
const rightStyle = computed(() => ({
  flexGrow: elLabelPosition.value === 'left' ? '1' : '0',
  flexShrink: '0',
  flexBasis: elLabelPosition.value === 'left' ? '0%' : 'auto',
  ...(elLabelPosition.value === 'left' ? {} : { width: '100%' }),
}))

/** label 区域样式(top 时不使用 flex-basis:列方向下 basis 会作用于高度) */
const leftStyle = computed(() => {
  const style: Record<string, string> = { flexGrow: '0', flexShrink: '0' }
  if (elLabelPosition.value === 'left') {
    style.width = uLabelWidth.value
    style.flexBasis = uLabelWidth.value === 'auto' ? 'auto' : uLabelWidth.value
    style.marginBottom = '0'
  } else {
    style.width = '100%'
    style.flexBasis = 'auto'
    style.marginBottom = $u.addUnit(10)
  }
  return style
})

/** label 文字容器的对齐方式 */
const labelWrapStyle = computed(() => ({
  justifyContent:
    elLabelAlign.value === 'left' ? 'flex-start' : elLabelAlign.value === 'center' ? 'center' : 'flex-end',
}))

/** label 文字样式:Lynx 的 text 不继承父 view 的字号/颜色,直接作用在 text 上 */
const labelTextStyle = computed(() => $u.toStyle([{ fontSize: actualFontSize.value }, elLabelStyle.value]))

/** 错误文案样式:label 在左时左侧留出 label 宽度 */
const messageStyle = computed(() => ({
  paddingLeft: elLabelPosition.value === 'left' && props.label ? $u.addUnit(elLabelWidth.value) : '0',
  fontSize: $u.addUnit(currentSizeConfig.value.messageSize),
}))

/** 是否需要渲染左侧内容(星号/图标/label) */
const showLeftContent = computed(
  () => props.required || !!props.leftIcon || !!props.label || !!slots.label || !!slots.leftIcon,
)

/** 是否需要把输入框边框标红(供子级输入组件 inject 使用) */
const borderError = computed(() => validateState.value === 'error' && showError('border'))

/**
 * 左侧图标颜色:leftIconStyle.color 优先,否则跟随表单项主文字色。
 * (源码靠 CSS 继承取 .u-form-item 的 color,Lynx 的图标/文字不继承父级颜色,需显式下发)
 */
const leftIconColor = computed(() => (props.leftIconStyle.color as string) || 'var(--u-main-color)')

/** 右侧图标颜色:rightIconStyle.color 优先,否则为浅色(对应源码 __icon 的 $u-light-color) */
const rightIconColor = computed(() => (props.rightIconStyle.color as string) || 'var(--u-light-color)')

/**
 * 根据路径获取对象的值(支持嵌套路径,如 'a.b.c')
 * @param obj 对象
 * @param path 路径字符串
 */
function getPropByPath(obj: any, path: string): { o: any; k: string; v: any } {
  if (!obj || !path) return { o: obj, k: '', v: undefined }
  const paths = path.split('.')
  let current = obj
  let key = ''
  for (let i = 0; i < paths.length; i++) {
    key = paths[i]
    if (!current) break
    if (i === paths.length - 1) return { o: current, k: key, v: current[key] }
    current = current[key]
  }
  return { o: current, k: key, v: undefined }
}

/** 获取当前 u-form-item 的校验规则 */
function getRules(): FormRuleItem[] {
  const allRules = parent?.rules?.value
  if (!allRules || !props.prop) return []
  const rule = (allRules as Record<string, any>)[props.prop] ?? getPropByPath(allRules, props.prop).v
  return normalizeRules(rule)
}

/**
 * 判断规则的 trigger 是否包含某个触发类型
 * trigger 可能是 'blur',也可能是 ['blur','change'],还可能没写
 */
function matchTrigger(trigger: FormRuleItem['trigger'], triggerType: string): boolean {
  if (!trigger) return false
  if (Array.isArray(trigger)) return (trigger as string[]).indexOf(triggerType) !== -1
  return String(trigger).indexOf(triggerType) !== -1
}

/**
 * 过滤出符合触发方式的规则
 * @param triggerType 触发类型,空串表示整体校验(返回全部规则)
 */
function getFilteredRule(triggerType = ''): FormRuleItem[] {
  const rules = getRules()
  if (!triggerType) return rules
  return rules.filter(rule => matchTrigger(rule.trigger, triggerType))
}

/**
 * 校验数据
 * @param trigger 触发类型,空串表示校验全部规则
 * @param callback 校验回调,参数为错误文案(空串表示通过)
 */
function validation(trigger: string, callback: (message: string) => void = () => {}) {
  // 校验之前先取最新的值(支持嵌套路径)
  fieldValue.value = getPropByPath(parent?.model?.value, props.prop).v

  const rules = getFilteredRule(trigger)
  // 没有规则时也要调用回调,否则 u-form 的计数无法完成
  if (!rules || rules.length === 0) {
    callback('')
    return
  }
  validateState.value = 'validating'
  validateRules(props.prop, fieldValue.value, rules, message => {
    validateState.value = message ? 'error' : 'success'
    validateMessage.value = message
    callback(message)
  })
}

/** blur 事件时进行表单校验(供子级输入组件 inject 后调用) */
function onFieldBlur() {
  validation('blur')
}

/** change 事件时进行表单校验 */
function onFieldChange() {
  validation('change')
}

/** 与源码同名的对外方法 */
function onFormBlur() {
  onFieldBlur()
}

/** 与源码同名的对外方法 */
function onFormChange() {
  onFieldChange()
}

/** 重置期间跳过 change 校验的标记 */
let resetting = false
let resetTimer: ReturnType<typeof setTimeout> | null = null

/** 清空当前的 u-form-item(重置为初始值并清除校验状态) */
function resetField() {
  if (parent?.model?.value && props.prop) {
    const propPath = getPropByPath(parent.model.value, props.prop)
    if (propPath.o && propPath.k) propPath.o[propPath.k] = initialValue.value
  }
  resetting = true
  validateState.value = ''
  validateMessage.value = ''
  // 与源码一致:延时 50ms 再置为 success,确保值回填引发的校验不会残留错误标记
  if (resetTimer) clearTimeout(resetTimer)
  resetTimer = setTimeout(() => {
    validateState.value = 'success'
    resetting = false
    resetTimer = null
  }, 50)
}

/** 父表单 model 中本字段的当前值(用于感知 change) */
const modelFieldValue = computed(() => {
  if (!parent || !props.prop) return undefined
  return getPropByPath(parent.model.value, props.prop).v
})

// change 触发:Lynx 没有事件总线,直接监听 model 中本字段的变化
watch(modelFieldValue, val => {
  if (!parent || !props.prop) return
  fieldValue.value = val
  if (resetting) return
  validation('change')
})

// 组件挂载时注册到父表单
onMounted(() => {
  // 没有 prop 或没有父级 u-form 时不参与校验(与源码一致)
  if (!parent || !props.prop) return
  parent.addField &&
    parent.addField({
      prop: props.prop,
      validation,
      resetField,
    })
  // 记录初始值,供 resetField 使用
  fieldValue.value = getPropByPath(parent.model.value, props.prop).v
  initialValue.value = fieldValue.value
})

// 组件销毁前,将实例从 u-form 的缓存中移除
onUnmounted(() => {
  if (resetTimer) clearTimeout(resetTimer)
  if (parent && props.prop) parent.removeField && parent.removeField({ prop: props.prop })
})

// 注入给子级输入组件(可选能力:输入组件可 inject 后调用 onFormBlur/onFormChange,
// 或读取 borderError 决定边框是否标红)
provide(U_FORM_ITEM_KEY, { props, validateState, borderError, onFormBlur, onFormChange })

defineExpose({ validation, resetField, onFormBlur, onFormChange, validateState, validateMessage })
</script>

<template>
  <MzCompatView
    class="u-form-item"
    :class="[
      {
        'u-form-item__border-bottom--error': validateState === 'error' && showError('border-bottom'),
        'u-form-item__border--error': validateState === 'error' && showError('border'),
      },
      customClass,
    ]"
    :style="rootStyle"
  >
    <MzCompatView class="u-form-item__body" :style="bodyStyle">
      <MzCompatView class="u-form-item--left" :style="leftStyle">
        <!-- 为了块对齐 -->
        <MzCompatView v-if="showLeftContent" class="u-form-item--left__content">
          <!-- 必填星号:源码为伪元素/nvue text,Lynx 统一用真实 text 绝对定位 -->
          <MzCompatText v-if="required" class="u-form-item--left__content--required">*</MzCompatText>
          <MzCompatView class="u-form-item--left__content__icon" v-if="leftIcon || $slots.leftIcon">
            <slot name="leftIcon">
              <UIcon
                :name="leftIcon"
                :size="currentIconSize"
                :color="leftIconColor"
                :custom-prefix="leftIconPrefix"
                :custom-style="leftIconStyle"
              />
            </slot>
          </MzCompatView>
          <MzCompatView class="u-form-item--left__content__label" :style="labelWrapStyle">
            <slot name="label">
              <MzCompatText class="u-form-item--left__content__label-text" :style="labelTextStyle">{{ label }}</MzCompatText>
            </slot>
          </MzCompatView>
        </MzCompatView>
      </MzCompatView>
      <MzCompatView class="u-form-item--right" :style="rightStyle">
        <MzCompatView class="u-form-item--right__content">
          <MzCompatView class="u-form-item--right__content__slot">
            <slot />
          </MzCompatView>
          <MzCompatView class="u-form-item--right__content__icon" v-if="$slots.right || $slots.rightIcon || rightIcon">
            <slot name="rightIcon">
              <UIcon
                v-if="rightIcon"
                :name="rightIcon"
                :size="currentIconSize"
                :color="rightIconColor"
                :custom-prefix="rightIconPrefix"
                :custom-style="rightIconStyle"
              />
            </slot>
            <slot name="right" />
          </MzCompatView>
        </MzCompatView>
      </MzCompatView>
    </MzCompatView>
    <!-- 错误提示文案(errorType 含 message 时显示) -->
    <MzCompatText v-if="validateState === 'error' && showError('message')" class="u-form-item__message" :style="messageStyle">{{ validateMessage }}</MzCompatText>
  </MzCompatView>
</template>

<style scoped>
/* .u-form-item 根节点样式(列布局/内边距/下划线边框)写在 rootStyle 内联样式里:
   Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类样式对根节点不生效。
   保留 u-form-item 及错误态类名,便于使用方在父作用域中覆盖样式。 */

.u-form-item__body {
  display: flex;
  flex-direction: row;
}

.u-form-item--left {
  display: flex;
  flex-direction: row;
  align-items: center;
}

.u-form-item--left__content {
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  padding-right: 10rpx;
  flex: 1;
}

.u-form-item--left__content__icon {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-right: 8rpx;
}

/* 必填星号:替代源码的 :before 伪元素 */
.u-form-item--left__content--required {
  position: absolute;
  left: -16rpx;
  padding-top: 6rpx;
  font-size: 28rpx;
  color: var(--u-type-error);
}

.u-form-item--left__content__label {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex: 1;
}

/* Lynx 的 text 不继承父 view 的 color/font-size,label 文字样式直接写在 text 上 */
.u-form-item--left__content__label-text {
  color: var(--u-main-color);
}

.u-form-item--right {
  display: flex;
  flex-direction: row;
  flex: 1;
}

.u-form-item--right__content {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex: 1;
}

.u-form-item--right__content__slot {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex: 1;
}

/* color/font-size 与源码保持一致地保留在容器上,但 Lynx 不向 <text>/图标继承样式,
   实际生效的图标颜色与大小由 UIcon 的 color / size 属性下发 */
.u-form-item--right__content__icon {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-left: 10rpx;
  color: var(--u-light-color);
  font-size: 30rpx;
}

/* 错误文案:不设置 line-height(等于字号会竖切中文字形),字号由 messageStyle 下发 */
.u-form-item__message {
  color: var(--u-type-error);
  margin-top: 12rpx;
  text-align: left;
}
</style>
