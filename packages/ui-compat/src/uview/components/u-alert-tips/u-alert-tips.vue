<script setup lang="ts">
import MzCompatView from '../../../primitives/MzCompatView.vue';
import MzCompatText from '../../../primitives/MzCompatText.vue';

/**
 * alertTips 警告提示 —— lynx-uview 移植版
 * 移植自 uview-pro 0.6.15 https://github.com/anyup/uView-Pro (MIT License)
 * @description 警告提示,展现需要关注的信息
 * @tutorial https://uviewpro.cn/zh/components/alertTips.html
 * @property {String} title 显示的标题文字
 * @property {String} description 辅助性文字,颜色比title浅一点,字号也小一点,可选
 * @property {String} type 主题类型,primary/success/warning/error/info(默认warning)
 * @property {String} icon 图标名称,不传时根据type推定默认图标
 * @property {Object} icon-style 图标的样式,对象形式
 * @property {Object} title-style 标题的样式,对象形式
 * @property {Object} desc-style 描述的样式,对象形式
 * @property {String} close-text 用文字替代关闭图标,close-able为true时有效
 * @property {Boolean} close-able 是否显示关闭按钮(默认false)
 * @property {Boolean} show-icon 是否显示左边的辅助图标(默认false)
 * @property {Boolean} show 显示或隐藏组件(默认true)
 * @event {Function} click 点击组件内容时触发
 * @event {Function} close 点击关闭按钮(或关闭文字)时触发
 * @example <UAlertTips type="warning" title="修阻他乡远" description="莫愁前路无知己" />
 *
 * Lynx 适配说明:
 * - 标题/描述由源码的 <view> 改为 <text>(Lynx 文字必须在 text 内,且不继承父级 color);
 * - 源码 :deep(.u-tips-icon)/:deep(.u-close-icon) 改为包裹层 view 类实现(间距/绝对定位);
 * - 关闭图标动态 top 经 $u.addUnit() 处理,不在 JS 中手写 rpx 字符串;
 * - iconStyle.color 会被提取后经 UIcon 的 color prop 下发(Lynx 下 view 的 color 不会
 *   继承给图标文字,仅靠 custom-style 施加在根节点无效);
 * - 源码关闭图标的 hoverClass="u-type-error-hover-color" 在 Lynx 暂不生效,已去掉;
 * - 源码根节点 v-if="show" 使 !show 分支的淡出类 u-close-alert-tips 永不生效(死代码),此处省略;
 * - 源码 0.6.15 的关闭文字(close-text)漏绑点击事件(uview 1.x 有 @tap="close"),此处按 1.x 行为补上。
 */
import { computed } from '@mizar/vue'
import { $u } from '../../runtime'
import { AlertTipsProps } from './types'
import UIcon from '../u-icon/u-icon.vue'

const props = defineProps(AlertTipsProps)

const emit = defineEmits<{
  (e: 'click'): void
  (e: 'close'): void
}>()

/**
 * type -> 默认图标名(即 uview 的 $u.type2icon,项目 $u 暂未提供,就地实现)
 */
function type2icon(type: string): string {
  switch (type) {
    case 'primary':
    case 'info':
      return 'info-circle'
    case 'error':
      return 'close-circle'
    case 'warning':
      return 'error-circle'
    default:
      // success 及非法值兜底
      return 'checkmark-circle'
  }
}

/**
 * 根节点完整样式:bgColor/borderColor 优先级高于 type 主题色,customStyle 最高。
 * Lynx 中组件根元素属于父级 CSS 作用域,自身 scoped 的 .u-alert-tips /
 * .u-alert-tips--bg--* / .u-alert-tips--border--* 类匹配不到根节点,
 * 布局与主题配色全部内联。
 */
const rootStyle = computed(() => {
  const style: Record<string, any> = {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    padding: `${$u.addUnit(16)} ${$u.addUnit(30)}`,
    borderRadius: $u.addUnit(8),
    position: 'relative',
    transition: 'all 0.3s linear',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--u-white-color)',
  }
  // 主题浅色背景与边框(对应原 .u-alert-tips--bg--{type}-light / --border--{type}-disabled)
  if (props.type) {
    style.backgroundColor = `var(--u-type-${props.type}-light)`
    style.borderColor = `var(--u-type-${props.type}-disabled)`
  }
  if (props.bgColor) style.backgroundColor = props.bgColor
  if (props.borderColor) style.borderColor = props.borderColor
  return $u.toStyle([style, props.customStyle])
})

/**
 * 标题样式,合并加粗和用户自定义样式(用户传入的优先级更高)
 * 如果有描述文字的话,标题进行加粗
 */
const uTitleStyle = computed(() =>
  $u.toStyle([{ fontWeight: props.description ? '500' : 'normal' }, props.titleStyle]),
)

/** 描述文字样式 */
const uDescStyle = computed(() => $u.toStyle(props.descStyle))

/**
 * 图标名称,优先使用用户传入,否则根据type主题推定默认图标
 */
const uIconName = computed(() => (props.icon ? props.icon : type2icon(props.type)))

/**
 * 图标颜色:有 iconStyle 时优先用其中的 color(源码此时置空、靠样式继承,
 * Lynx 不继承故显式下发),否则用 type 主题色
 */
const uIconColor = computed(() => {
  if (Object.keys(props.iconStyle).length) {
    return (props.iconStyle as Record<string, any>).color || ''
  }
  return props.type
})

/**
 * 关闭按钮(图标/文字)的动态 top,有描述时上移一点
 */
const closeTopStyle = computed(() => ({
  top: $u.addUnit(props.description ? 18 : 24),
}))

/**
 * 点击内容
 */
function onClick() {
  emit('click')
}

/**
 * 点击关闭按钮
 */
function onClose() {
  emit('close')
}
</script>

<template>
  <MzCompatView
    v-if="show"
    class="u-alert-tips"
    :class="[
      type ? 'u-alert-tips--bg--' + type + '-light' : '',
      type ? 'u-alert-tips--border--' + type + '-disabled' : '',
      customClass,
    ]"
    :style="rootStyle"
  >
    <MzCompatView v-if="showIcon" class="u-icon-wrap">
      <UIcon
        :name="uIconName"
        :size="description ? 40 : 32"
        :color="uIconColor"
        :custom-style="iconStyle"
      />
    </MzCompatView>
    <MzCompatView class="u-alert-content" @tap.stop="onClick">
      <MzCompatText class="u-alert-title" :style="uTitleStyle">{{ title }}</MzCompatText>
      <MzCompatText v-if="description" class="u-alert-desc" :style="uDescStyle">{{ description }}</MzCompatText>
    </MzCompatView>
    <MzCompatView
      v-if="closeAble && !closeText"
      class="u-close-icon"
      :style="closeTopStyle"
    >
      <UIcon name="close" color="var(--u-tips-color)" :size="22" @click="onClose" />
    </MzCompatView>
    <MzCompatText
      v-if="closeAble && closeText"
      class="u-close-text"
      :style="closeTopStyle"
      @tap.stop="onClose"
    >{{ closeText }}</MzCompatText>
  </MzCompatView>
</template>

<style scoped>
/* .u-alert-tips / .u-alert-tips--bg--* / .u-alert-tips--border--* 根节点样式写在
   rootStyle 内联样式里:Lynx 组件根元素属于父级 CSS 作用域,本组件 scoped 类
   样式对根节点不生效。保留类名,便于使用方在父作用域中覆盖样式。 */

/* 左侧图标包裹层,间距对应源码 :deep(.u-tips-icon) 的 margin-right */
.u-icon-wrap {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-right: 16rpx;
}

.u-alert-content {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.u-alert-title {
  font-size: 28rpx;
  color: var(--u-main-color);
}

.u-alert-desc {
  font-size: 26rpx;
  text-align: left;
  color: var(--u-content-color);
}

/* 关闭图标包裹层,定位对应源码 :deep(.u-close-icon) */
.u-close-icon {
  position: absolute;
  right: 20rpx;
  display: flex;
  flex-direction: row;
}

.u-close-text {
  font-size: 24rpx;
  color: var(--u-tips-color);
  position: absolute;
  top: 20rpx;
  right: 20rpx;
  line-height: 1;
}
</style>
