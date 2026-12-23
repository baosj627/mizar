<script setup lang="ts">
import { computed, ref, watch } from '@mizar/vue';
import { MzView, MzGestureSurface } from '@mizar/ui-platform';
import MzRootPortal from './MzRootPortal.vue';
import MzIcon from './MzIcon.vue';
import { useUiBounds } from './use-ui-bounds.ts';
import { usePaneFrame } from './pane-context.ts';
import { uiMeasureId, useUiMeasurement } from './use-ui-measurement.ts';
import { useMeasuredGesture } from './use-measured-gesture.ts';
import { touchCenter } from './interactive-geometry.ts';
import { bubblePosition, displayNumber } from './feedback-display.ts';
import type { MzFloatingBubbleOffset, MzFloatingBubbleAxis, MzFloatingBubbleMagnetic } from './feedback-display.ts';
import type { MzIconName } from './layout.ts';
import { useUiConfig } from './ui-config.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<{ offset?: MzFloatingBubbleOffset; axis?: MzFloatingBubbleAxis; magnetic?: MzFloatingBubbleMagnetic; gap?: number | MzFloatingBubbleOffset; icon?: MzIconName; label?: string; size?: number; disabled?: boolean }>(), { axis: 'y', icon: 'chat', label: '浮动气泡', disabled: false });
const gap = computed(() => props.gap ?? designPx(24));
const dimension = computed(() => props.size === undefined ? designPx(48) : displayNumber(props.size, 48, 32, 100));
const emit = defineEmits<{ 'update:offset': [offset: MzFloatingBubbleOffset]; 'offset-change': [offset: MzFloatingBubbleOffset]; click: []; unavailable: [error: unknown] }>();
const config = useUiConfig(), bounds = useUiBounds(), pane = usePaneFrame(), rootId = uiMeasureId('bubble-root'), bubbleId = uiMeasureId('bubble'); const position = ref<MzFloatingBubbleOffset>({ x: NaN, y: NaN }), size = ref({ width: 0, height: 0 }), dragging = ref(false); let baseline = { x: 0, y: 0 }, moved = false, suppressUntil = 0;
function reset() { const box = bounds.value; if (!box || !size.value.width) return; position.value = bubblePosition(props.offset ?? { x: NaN, y: NaN }, box.width, box.height, size.value, gap.value); }
const measurement = useUiMeasurement({ enabled: () => !!bounds.value, ids: () => [bubbleId], ancestorId: rootId, onMeasure([bubble]) { if (!bubble || bubble.width <= 0 || bubble.height <= 0) return; const changed = size.value.width !== bubble.width || size.value.height !== bubble.height; size.value = { width: bubble.width, height: bubble.height }; if (changed) reset(); }, onUnavailable: error => emit('unavailable', error) });
const gesture = useMeasuredGesture({ enabled: () => !props.disabled && props.axis !== 'lock' && !!bounds.value && size.value.width > 0, ids: () => [bubbleId], ancestorId: rootId, trackScroll: false,
  start() { baseline = { ...position.value }; moved = false; dragging.value = true; }, move(value) { const box = bounds.value; if (!box) return; const initial = touchCenter(value.start), current = touchCenter(value.points), dx = current.x - initial.x, dy = current.y - initial.y; if (!moved && Math.hypot(dx, dy) < 6) return; moved = true; suppressUntil = Date.now() + 500; position.value = bubblePosition({ x: baseline.x + (props.axis === 'y' ? 0 : dx), y: baseline.y + (props.axis === 'x' ? 0 : dy) }, box.width, box.height, size.value, gap.value); emit('update:offset', { ...position.value }); },
  end() { const box = bounds.value; dragging.value = false; if (!moved || !box) return; if (props.magnetic) { const start = bubblePosition({ x: 0, y: 0 }, box.width, box.height, size.value, gap.value), end = bubblePosition({ x: Number.MAX_VALUE, y: Number.MAX_VALUE }, box.width, box.height, size.value, gap.value); const axis = props.magnetic; position.value = { ...position.value, [axis]: position.value[axis] - start[axis] < end[axis] - position.value[axis] ? start[axis] : end[axis] }; emit('update:offset', { ...position.value }); } emit('offset-change', { ...position.value }); suppressUntil = Date.now() + 500; }, cancel() { moved = false; dragging.value = false; }, unavailable: error => emit('unavailable', error),
});
watch(() => props.offset, () => { if (!dragging.value) reset(); }, { deep: true });
watch(() => [gap.value, props.axis, bounds.value], () => { gesture.cancel(); reset(); }, { deep: true });
const style = computed(() => ({ left: ((bounds.value?.left ?? 0) - (pane?.value?.left ?? 0) + (Number.isFinite(position.value.x) ? position.value.x : 0)) + 'px', top: ((bounds.value?.top ?? 0) - (pane?.value?.top ?? 0) + (Number.isFinite(position.value.y) ? position.value.y : 0)) + 'px', width: dimension.value + 'px', height: dimension.value + 'px', backgroundColor: config.value.theme.primary, opacity: props.disabled ? .5 : 1, transitionDuration: dragging.value ? '0ms' : '180ms', visibility: size.value.width > 0 && !!bounds.value ? 'visible' : 'hidden' }));
</script>
<template><MzRootPortal :passthrough="true" @unavailable="emit('unavailable', $event)"><MzView :id="rootId" class="mz-floating-bubble__root" :event-through="true"><MzGestureSurface :id="bubbleId" class="mz-floating-bubble" :event-through="false" :style="style" :enabled="axis !== 'lock' && !disabled" role="button" :aria-label="label" :aria-disabled="disabled ? 'true' : undefined" @begin="gesture.begin" @move="gesture.move" @finish="gesture.finish" @cancel="gesture.cancel" @layoutchange="measurement.invalidate" @tap="!disabled && Date.now() >= suppressUntil && emit('click')"><MzView class="mz-floating-bubble__content" :event-through="true"><slot><MzIcon :name="icon" :color="config.theme.onPrimary" :size="'48rpx'" /></slot></MzView></MzGestureSurface></MzView></MzRootPortal></template>
<style lang="scss">.mz-floating-bubble__root { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; }.mz-floating-bubble { position: absolute; border-radius: 200rpx; display: flex; align-items: center; justify-content: center; pointer-events: auto; box-shadow: 0 8rpx 28rpx rgba(216, 58, 72, .22); transition-property: left, top; transition-timing-function: ease-out; }.mz-floating-bubble__content { display: flex; align-items: center; justify-content: center; pointer-events: none; }</style>
