<script setup lang="ts">
import { computed, shallowRef, watch } from '@mizar/vue';
import type { GestureEvent } from '@mizar/core';
import { MzView } from '@mizar/ui-platform';
import MzGesture from './MzGesture.vue';
import MzIcon from './MzIcon.vue';
import { floatingPaneFrame, type PaneFrame } from './pane-layout.ts';
import { paneResponsiveStyle } from './pane-units.ts';

defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{
  /** 父容器内可活动区域；省略时恢复原布局，同一插槽不卸载。 */
  bounds?: PaneFrame;
  /** 未拖动前的停靠侧；拖动后由用户的位置决定。 */
  initialSide?: 'left' | 'right';
  size?: { width: number; height: number };
  /** 在小窗中心提示可轻点还原；图标与画面共用拖动和点击区域。 */
  showRestoreIcon?: boolean;
  restoreLabel?: string;
  closeLabel?: string;
  layer?: number;
}>(), { restoreLabel: '还原窗口', closeLabel: '关闭小窗', layer: 40 });
const emit = defineEmits<{ restore: []; close: []; dock: [frame: PaneFrame] }>();
const offset = shallowRef<{ x: number; y: number }>();
// 默认小窗宽度只有 118–162 逻辑像素；中心图标不能按整块折叠屏放大。
const restoreUnits = paneResponsiveStyle(375);
let origin: PaneFrame | undefined;
const frame = computed(() => {
  const bounds = props.bounds;
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) return;
  const width = Math.min(162, Math.max(118, Math.round(bounds.width * .34)));
  const size = props.size && props.size.width > 0 && props.size.height > 0 ? props.size : { width, height: Math.round(width * 1.5) };
  const initial = props.initialSide === 'left' ? { x: bounds.left, y: bounds.top + bounds.height } : undefined;
  return floatingPaneFrame(bounds, size, offset.value ?? initial);
});
// 位置更新只合成位移；窗口和尺寸改变时保持吸附的边，不因同尺寸换页中断手势。
watch(() => [props.bounds?.left, props.bounds?.top, props.bounds?.width, props.bounds?.height,
  props.size?.width, props.size?.height] as const, (next, prev) => {
  if (next.every((n, i) => n === prev[i])) return;
  origin = undefined;
  const box = frame.value;
  if (!box || !props.bounds) { offset.value = undefined; return; }
  if (!offset.value) return;
  const right = offset.value.x + box.width / 2 >= (prev[0] ?? 0) + (prev[2] ?? 0) / 2;
  offset.value = { x: props.bounds.left + (right ? props.bounds.width - box.width : 0), y: box.top };
});
function gesture(event: GestureEvent) {
  const bounds = props.bounds;
  if (!bounds || !frame.value) return;
  if (event.type === 'tap') { emit('restore'); return; }
  if (event.phase === 'cancel') {
    if (origin) offset.value = { x: origin.left, y: origin.top };
    origin = undefined;
    return;
  }
  if (event.type !== 'pan') return;
  if (event.phase === 'begin') origin = frame.value;
  if (!origin) return;
  const next = floatingPaneFrame(bounds, origin, {
    x: origin.left + event.translation.x, y: origin.top + event.translation.y
  }, event.phase === 'end');
  offset.value = { x: next.left, y: next.top };
  if (event.phase === 'end') { origin = undefined; emit('dock', next); }
}
const miniStyle = computed(() => {
  const box = frame.value;
  return box && {
    position: 'absolute', left: '0px', top: '0px', right: 'auto', bottom: 'auto', overflow: 'hidden',
    width: box.width + 'px', height: box.height + 'px', borderRadius: '15px', zIndex: props.layer,
    backgroundColor: '#101114', boxShadow: '0px 5px 18px rgba(0,0,0,0.24)',
    transform: 'translate3d(' + box.left + 'px,' + box.top + 'px,0)', transitionDuration: '0ms'
  };
});
</script>
<template>
  <MzView v-bind="$attrs" :style="miniStyle">
    <slot />
    <template v-if="frame">
      <MzGesture class="mz-floating-window__drag" role="button" :aria-label="restoreLabel"
        :accessibility-label="restoreLabel" @gesture="gesture">
        <MzView v-if="showRestoreIcon" class="mz-floating-window__expand" :style="restoreUnits" aria-hidden="true" :accessibility-element="false">
          <MzView class="mz-floating-window__corner mz-floating-window__corner--tl" />
          <MzView class="mz-floating-window__corner mz-floating-window__corner--tr" />
          <MzView class="mz-floating-window__corner mz-floating-window__corner--bl" />
          <MzView class="mz-floating-window__corner mz-floating-window__corner--br" />
        </MzView>
      </MzGesture>
      <MzView class="mz-floating-window__close" role="button" :aria-label="closeLabel"
        :accessibility-label="closeLabel" @tap.stop="emit('close')">
        <slot name="close"><MzView class="mz-floating-window__icon"><MzIcon name="close" color="#ffffff" size="40rpx" /></MzView></slot>
      </MzView>
    </template>
  </MzView>
</template>
<style lang="scss">
.mz-floating-window__drag { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 2; display: flex; align-items: center; justify-content: center; }
.mz-floating-window__expand { position: relative; width: 80rpx; height: 80rpx; border-radius: 40rpx; background-color: rgba(0,0,0,0.42); pointer-events: none; }
.mz-floating-window__corner {
  position: absolute; width: 16rpx; height: 16rpx; border: 0 solid #ffffff; pointer-events: none;
  &--tl { left: 20rpx; top: 20rpx; border-left-width: 4rpx; border-top-width: 4rpx; border-top-left-radius: 4rpx; }
  &--tr { right: 20rpx; top: 20rpx; border-right-width: 4rpx; border-top-width: 4rpx; border-top-right-radius: 4rpx; }
  &--bl { left: 20rpx; bottom: 20rpx; border-left-width: 4rpx; border-bottom-width: 4rpx; border-bottom-left-radius: 4rpx; }
  &--br { right: 20rpx; bottom: 20rpx; border-right-width: 4rpx; border-bottom-width: 4rpx; border-bottom-right-radius: 4rpx; }
}
.mz-floating-window__close { position: absolute; top: 0; right: 0; width: 88rpx; height: 88rpx; z-index: 3; display: flex; align-items: center; justify-content: center; }
.mz-floating-window__icon { width: 52rpx; height: 52rpx; border-radius: 26rpx; background-color: rgba(0,0,0,0.48); display: flex; align-items: center; justify-content: center; }
</style>
