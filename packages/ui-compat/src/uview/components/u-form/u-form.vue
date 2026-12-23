<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';

/**
 * form 表单 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 此组件一般用于表单场景,可以配置 Input 输入框、Select 弹出框,进行表单验证等。
 * 搭配 u-form-item 使用。
 * @tutorial https://uviewpro.cn/zh/components/form.html
 * @property {Object} model 表单数据对象
 * @property {Object} rules 表单验证规则,也可通过 ref 调用 setRules 设置
 * @property {Array} error-type 错误的提示方式,数组形式(默认['message','toast'])
 * @property {Boolean} border-bottom 是否显示表单域的下划线边框(默认true)
 * @property {String} label-position 表单域提示文字的位置,left-左侧,top-上方(默认left)
 * @property {String|Number} label-width 提示文字的宽度,单位rpx(默认90)
 * @property {Object} label-style label的样式,对象形式
 * @property {String} label-align label的对齐方式,可选 left/center/right(默认left)
 * @property {String} size 表单内组件的大小,可选 default/small/large(默认default)
 * @example <UForm ref="formRef" :model="form"><UFormItem label="姓名" prop="name" /></UForm>
 *
 * Lynx 适配(与 uview-pro 0.6.15 源码差异清单):
 * - 源码的 useParent/useChildren(mitt 事件总线)改为 Vue provide/inject,
 *   通过 U_FORM_KEY 向子级 u-form-item 下发 props / rules / model / addField / removeField
 *   (与 u-grid 的 U_GRID_KEY 模式一致);
 * - 校验内核不再依赖打包进上游的 async-validator,改为本目录 validator.ts 的简化实现,
 *   覆盖 required/type/pattern/min/max/len/whitespace/enum/transform/validator/asyncValidator,
 *   规则串行执行、遇错即停(等价上游 firstFields: true),详见 validator.ts 的差异说明;
 * - error-type 的 'toast' 方式不生效:lynx-uview 没有全局 $u.toast(上游依赖 uni.showToast),
 *   validate() 里改为把首条错误一并交给 callback 与 Promise,由使用方自行 Toast(演示页有示例);
 *   'message'(表单域下方红字)与 'border-bottom'(下划线变红)在 u-form-item 中已实现;
 * - 新增 validateField(prop, callback?, trigger?):按字段名校验单个/多个表单域,
 *   Lynx 下没有 uni 的事件总线,输入组件的 blur 需要由使用方转接到该方法(演示页有示例);
 * - rules prop 变化时会同步到内部 rules(上游只在初始化时取一次),setRules 行为保持一致;
 * - 根节点 scoped 样式在 Lynx 不生效(根元素挂父作用域 l-css-id),故根节点的
 *   flex 列布局与宽度全部走 rootStyle 内联,customStyle 放最后允许使用方覆盖;
 * - 小程序 options(addGlobalClass/virtualHost/styleIsolation)与 #ifdef 条件编译已移除。
 */
import { computed, provide, ref, watch } from '@mizar/vue'
import { $u } from '../../runtime'
import { FormProps, U_FORM_KEY } from './types'
import type { FormErrorItem, FormFieldInstance } from './types'
import type { FormRules } from './validator'

const props = defineProps(FormProps)

/**
 * 存储当前 form 下所有 u-form-item 的实例。
 * 用普通数组而非 ref:表单域实例只在 JS 侧遍历调用,不参与模板渲染,
 * 避免 reactive 代理包裹组件方法带来的身份比较问题。
 */
const fields: FormFieldInstance[] = []

/** 校验规则(setRules 可覆盖) */
const rules = ref<FormRules>(props.rules)

// 上游只在 setup 时取一次 props.rules,这里补充跟随 prop 变化(setRules 优先级不变)
watch(
  () => props.rules,
  val => {
    if (val) rules.value = val
  },
)

/** 表单数据对象 */
const model = computed<Record<string, any>>(() => props.model)

/**
 * 设置校验规则
 * @param newRules 校验规则对象
 */
function setRules(newRules: FormRules) {
  rules.value = newRules
}

/**
 * 注册 u-form-item 实例(由子组件在 mounted 时调用)
 * @param field 表单域实例
 */
function addField(field: FormFieldInstance) {
  if (fields.indexOf(field) === -1) fields.push(field)
}

/**
 * 注销 u-form-item 实例(由子组件在卸载时调用)
 * @param field 含 prop 的表单域标识
 */
function removeField(field: { prop: string }) {
  const index = fields.findIndex(item => item.prop === field.prop)
  if (index !== -1) fields.splice(index, 1)
}

/**
 * 清空所有 u-form-item 组件的内容,本质上是调用了 u-form-item 组件中的 resetField() 方法
 */
function resetFields() {
  fields.forEach(field => {
    field.resetField && field.resetField()
  })
}

/**
 * 校验全部数据
 * @param callback 校验回调,参数为 (valid, errorArr)
 * @returns Promise<boolean>
 */
function validate(callback?: (valid: boolean, errorArr: FormErrorItem[]) => void): Promise<boolean> {
  return new Promise(resolve => {
    let valid = true // 默认通过
    let count = 0 // 用于标记是否检查完毕
    const errorArr: FormErrorItem[] = [] // 存放错误信息
    if (fields.length === 0) {
      resolve(true)
      if (typeof callback === 'function') callback(true, [])
      return
    }
    // 调用每一个 u-form-item 实例的 validation 校验方法
    const total = fields.length
    fields.forEach(field => {
      field.validation &&
        field.validation('', (error: string) => {
          if (error) {
            // 任意一个 u-form-item 校验不通过,整个表单就不通过
            valid = false
            errorArr.push({ prop: field.prop, message: error })
          }
          count += 1
          // 历遍完所有 u-form-item 后返回结果
          if (count === total) {
            resolve(valid)
            // 上游此处会在 errorType 含 toast 时调用 $u.toast 提示首条错误,
            // lynx-uview 无全局 toast 能力,错误信息统一通过 callback 交回使用方处理
            if (typeof callback === 'function') callback(valid, errorArr)
          }
        })
    })
  })
}

/**
 * 校验单个(或多个)字段。上游没有该方法,Lynx 下输入组件无法通过事件总线
 * 把 blur/change 转接给 u-form-item,故补充此方法供使用方在 @blur 等事件中调用。
 * @param prop 字段名或字段名数组
 * @param callback 校验回调,参数为 (valid, errorArr)
 * @param trigger 只校验含该 trigger 的规则,空串表示校验全部规则
 * @returns Promise<boolean>
 */
function validateField(
  prop: string | string[],
  callback?: (valid: boolean, errorArr: FormErrorItem[]) => void,
  trigger = '',
): Promise<boolean> {
  return new Promise(resolve => {
    const propList = Array.isArray(prop) ? prop : [prop]
    const targets = fields.filter(field => propList.indexOf(field.prop) !== -1)
    if (targets.length === 0) {
      resolve(true)
      if (typeof callback === 'function') callback(true, [])
      return
    }
    let valid = true
    let count = 0
    const errorArr: FormErrorItem[] = []
    const total = targets.length
    targets.forEach(field => {
      field.validation(trigger, (error: string) => {
        if (error) {
          valid = false
          errorArr.push({ prop: field.prop, message: error })
        }
        count += 1
        if (count === total) {
          resolve(valid)
          if (typeof callback === 'function') callback(valid, errorArr)
        }
      })
    })
  })
}

/**
 * 根节点完整样式。
 * Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的 .u-form 类匹配不到根节点,
 * 故列布局与宽度内联;customStyle 最后,允许使用方覆盖。
 */
const rootStyle = computed(() =>
  $u.toStyle([
    {
      display: 'flex',
      flexDirection: 'column',
      width: '100%',
      boxSizing: 'border-box',
    },
    props.customStyle,
  ]),
)

// 注入给子级 u-form-item(替代源码的 useParent/useChildren)
provide(U_FORM_KEY, { props, rules, model, addField, removeField })

defineExpose({
  setRules,
  resetFields,
  validate,
  validateField,
  addField,
  removeField,
  fields,
  rules,
  props,
  model,
})
</script>

<template>
  <MzCompatView class="u-form" :class="customClass" :style="rootStyle">
    <slot />
  </MzCompatView>
</template>

<style scoped>
/* .u-form 根节点样式写在 rootStyle 内联样式里:Lynx 组件根元素属于父级 CSS 作用域,
   本组件 scoped 类样式对根节点不生效。保留 u-form 类名,便于使用方在父作用域中覆盖样式。 */
</style>
