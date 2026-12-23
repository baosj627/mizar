<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * tag 提示 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 该组件一般用于标记和选择
 * @tutorial https://uviewpro.cn/zh/components/tag.html
 * @property {String} type 主题类型(默认primary)
 * @property {String} size 标签大小,default/mini(默认default)
 * @property {String} shape 标签形状,square/circle/circleLeft/circleRight(默认square)
 * @property {String} text 标签的文字内容
 * @property {String} color 自定义文字颜色(覆盖type的颜色)
 * @property {String} bg-color 自定义标签的背景颜色
 * @property {String} border-color 标签的边框颜色
 * @property {String} close-color 关闭按钮的颜色
 * @property {String|Number} index 点击标签时,会通过click事件返回该值
 * @property {String} mode 模式选择,light/dark/plain(默认light)
 * @property {Boolean} closeable 是否可关闭,设置为true,文字右边会出现一个关闭图标(默认false)
 * @property {Boolean} show 标签显示与否(默认true)
 * @property {Boolean|String} disabled 是否禁用(默认false)
 * @event {Function} click 点击标签触发,参数为index
 * @event {Function} close closeable为true时,点击标签关闭按钮触发,参数为index
 * @example <UTag text="雪月夜" type="success" />
 *
 * Lynx 适配说明:
 * - Lynx 文字不继承父级 color,文字颜色单独用 u-tag__text--{mode}-{type} 类与 textStyle 施加在 <text> 上;
 * - 源码 inline-block 布局改为 flex + align-self:flex-start,实现同样的"包裹内容"效果;
 * - 关闭图标尺寸/颜色(源码 iconStyle)改为直接经 UIcon 的 size/color prop 传入,避免在 JS 中手写 rpx。
 */
import { computed } from '@mizar/vue'
import { $u } from '../../runtime'
import { TagProps } from './types'
import UIcon from '../u-icon/u-icon.vue'

const emit = defineEmits<{
  (e: 'click', index: string | number): void
  (e: 'close', index: string | number): void
}>()

const props = defineProps(TagProps)

/**
 * 计算 tag 根节点的完整样式。
 * Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的 .u-tag / .u-size-* /
 * .u-mode-*-* / .u-shape-* / .u-disabled 类匹配不到根节点,布局、配色、
 * 形状全部内联,合并顺序与原 CSS 级联一致。
 */
const tagStyle = computed(() => {
  const style: Record<string, any> = {
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    // 模拟源码 inline-block:包裹内容,不被父级拉伸
    alignSelf: 'flex-start',
    borderRadius: $u.addUnit(6),
    // 尺寸内边距(对应原 .u-size-{size})
    padding:
      props.size === 'mini'
        ? `${$u.addUnit(6)} ${$u.addUnit(12)}`
        : `${$u.addUnit(12)} ${$u.addUnit(22)}`,
  }
  // 模式配色(对应原 .u-mode-{mode}-{type}):light 浅色底 / dark 深色底 / plain 白底镂空
  if ($u.config.type.includes(props.type)) {
    style.borderWidth = '1px'
    style.borderStyle = 'solid'
    if (props.mode === 'dark') {
      style.backgroundColor = `var(--u-type-${props.type})`
      style.borderColor = `var(--u-type-${props.type})`
    } else if (props.mode === 'plain') {
      style.backgroundColor = 'var(--u-bg-white)'
      style.borderColor = `var(--u-type-${props.type})`
    } else {
      style.backgroundColor = `var(--u-type-${props.type}-light)`
      style.borderColor = `var(--u-type-${props.type}-disabled)`
    }
  }
  // 形状(对应原 .u-shape-{shape})
  if (props.shape === 'circle') {
    style.borderRadius = $u.addUnit(100)
  } else if (props.shape === 'circleLeft') {
    style.borderTopLeftRadius = $u.addUnit(100)
    style.borderBottomLeftRadius = $u.addUnit(100)
    style.borderTopRightRadius = '0'
    style.borderBottomRightRadius = '0'
  } else if (props.shape === 'circleRight') {
    style.borderTopLeftRadius = '0'
    style.borderBottomLeftRadius = '0'
    style.borderTopRightRadius = $u.addUnit(100)
    style.borderBottomRightRadius = $u.addUnit(100)
  }
  // 禁用(对应原 .u-disabled)
  if (props.disabled) style.opacity = 0.55
  // tag的背景颜色(如果有此值,会覆盖type值的颜色)
  if (props.bgColor) style.backgroundColor = props.bgColor
  // 如果是镂空型tag,没有传递边框颜色(borderColor)的话,使用文字的颜色(color属性)
  if (props.mode === 'plain' && props.color && !props.borderColor) style.borderColor = props.color
  else if (props.borderColor) style.borderColor = props.borderColor
  return style
})

/**
 * 文字颜色覆盖(Lynx 下 color 不从 view 继承,单独作用于内部 text)
 */
const textStyle = computed(() => {
  const style: Record<string, any> = {}
  if (props.color) style.color = props.color
  return style
})

/**
 * 关闭图标的颜色
 * 如果定义了关闭图标的颜色,就用此值,否则用字体颜色的值;
 * 如果二者都没有,dark 深色模式下图标为白色;
 * 最后返回 type 值给图标获取主题色。
 */
const closeIconColor = computed(() => {
  if (props.closeColor) return props.closeColor
  else if (props.color) return props.color
  else if (props.mode === 'dark') return 'var(--u-white-color)'
  else return props.type
})

/** 关闭图标大小,mini 尺寸下略小(单位 rpx,由 UIcon 内部 addUnit) */
const closeIconSize = computed(() => (props.size === 'mini' ? '20' : '22'))

/**
 * 标签被点击
 */
function clickTag() {
  // 如果是disabled状态,不发送点击事件
  if (props.disabled) return
  emit('click', props.index)
}

/**
 * 点击标签关闭按钮
 */
function close() {
  emit('close', props.index)
}
</script>

<template>
  <MzCompatView
    v-if="show"
    class="u-tag"
    :class="[
      disabled ? 'u-disabled' : '',
      'u-size-' + size,
      'u-shape-' + shape,
      'u-mode-' + mode + '-' + type,
      customClass,
    ]"
    :style="$u.toStyle([tagStyle, customStyle])"
    @tap="clickTag"
  >
    <MzCompatText
      class="u-tag__text"
      :class="['u-tag__text--' + size, 'u-tag__text--' + mode + '-' + type]"
      :style="textStyle"
    ><slot>{{ text }}</slot></MzCompatText>
    <MzCompatView v-if="closeable" class="u-icon-wrap" @tap.stop>
      <UIcon name="close" :size="closeIconSize" :color="closeIconColor" @click="close" />
    </MzCompatView>
  </MzCompatView>
</template>

<style scoped>
/* .u-tag / .u-size-* / .u-mode-*-* / .u-shape-* / .u-disabled 根节点样式写在
   tagStyle 内联样式里:Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类
   样式对根节点不生效。保留类名,便于使用方在父作用域中覆盖样式。 */

.u-tag__text {
  line-height: 1;
}

.u-tag__text--default {
  font-size: 22rpx;
}

.u-tag__text--mini {
  font-size: 20rpx;
}

/* ==== 文字颜色(Lynx 不继承 color,单独作用在 text 上) ==== */
.u-tag__text--light-primary,
.u-tag__text--plain-primary {
  color: var(--u-type-primary);
}

.u-tag__text--light-success,
.u-tag__text--plain-success {
  color: var(--u-type-success);
}

.u-tag__text--light-error,
.u-tag__text--plain-error {
  color: var(--u-type-error);
}

.u-tag__text--light-warning,
.u-tag__text--plain-warning {
  color: var(--u-type-warning);
}

.u-tag__text--light-info,
.u-tag__text--plain-info {
  color: var(--u-type-info);
}

.u-tag__text--dark-primary,
.u-tag__text--dark-success,
.u-tag__text--dark-error,
.u-tag__text--dark-warning,
.u-tag__text--dark-info {
  color: var(--u-white-color);
}

/* ==== 关闭图标 ==== */
.u-icon-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-left: 14rpx;
  transform: scale(0.86);
}
</style>
