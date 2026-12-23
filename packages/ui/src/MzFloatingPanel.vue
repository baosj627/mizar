<script setup lang="ts">
import { computed, ref, watch } from '@mizar/vue';
import { MzView, MzScroll, MzGestureSurface } from '@mizar/ui-platform';
import MzRootPortal from './MzRootPortal.vue';
import { useUiBounds } from './use-ui-bounds.ts';
import { useUiConfig } from './ui-config.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import { useMeasuredGesture } from './use-measured-gesture.ts';
import { touchCenter } from './interactive-geometry.ts';
import { panelAnchors, nearestAnchor, displayNumber } from './feedback-display.ts';
import { readScrollTop } from './scroll.ts';
import { useDesignPx } from './responsive.ts';
import { useSafeArea } from './safe-area.ts';
import { usePaneFrame } from './pane-context.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<{ height?: number; anchors?: number[]; draggable?: boolean; contentDraggable?: boolean; magnetic?: boolean; lockScroll?: boolean }>(), { height: 0, anchors: () => [], draggable: true, contentDraggable: true, magnetic: true, lockScroll: false });
const emit = defineEmits<{ 'update:height': [height: number]; 'height-change': [value: { height: number }]; unavailable: [error: unknown] }>();
const config = useUiConfig(), bounds = useUiBounds(), safeArea = useSafeArea(['bottom']), pane = usePaneFrame(), rootId = uiMeasureId('floating-panel-root'), panelId = uiMeasureId('floating-panel'); const current = ref(0), top = ref(0), dragging = ref(false); let baseline = 0, moved = false;
const anchors = computed(() => bounds.value ? panelAnchors(props.anchors.length ? props.anchors : [designPx(100), bounds.value.height * .6], bounds.value.height) : []);
const height = computed(() => displayNumber(current.value || props.height, anchors.value[0] ?? 0, anchors.value[0] ?? 0, anchors.value[anchors.value.length - 1] ?? 0));
watch(() => [props.height, anchors.value], () => { current.value = displayNumber(props.height, anchors.value[0] ?? 0, anchors.value[0] ?? 0, anchors.value[anchors.value.length - 1] ?? 0); }, { immediate: true });
const gesture = useMeasuredGesture({ enabled: () => props.draggable && !!bounds.value, ids: () => [panelId], ancestorId: rootId, trackScroll: false,
  start() { baseline = height.value; moved = false; dragging.value = true; }, move(value) { const initial = touchCenter(value.start), point = touchCenter(value.points), dx = point.x - initial.x, dy = point.y - initial.y; if (Math.abs(dy) < Math.abs(dx) || Math.abs(dy) < 4) return; moved = true; current.value = displayNumber(baseline - dy, baseline, anchors.value[0] ?? 0, anchors.value[anchors.value.length - 1] ?? 0); emit('update:height', current.value); },
  end() { dragging.value = false; if (!moved) return; current.value = props.magnetic ? nearestAnchor(height.value, anchors.value) : height.value; emit('update:height', current.value); emit('height-change', { height: current.value }); }, cancel() { current.value = baseline || height.value; moved = false; dragging.value = false; }, unavailable: error => emit('unavailable', error),
});
const contentGesture = computed(() => props.contentDraggable && props.draggable && top.value <= .5 && height.value < (anchors.value[anchors.value.length - 1] ?? 0));
const backHandler = computed(() => height.value > (anchors.value[0] ?? 0) + .5 ? () => {
  gesture.cancel(); dragging.value = false; current.value = anchors.value[0] ?? 0;
  emit('update:height', current.value); emit('height-change', { height: current.value });
} : undefined);
function beginContent(value: { event: unknown; space: 'viewport' | 'lynx-view' }) { if (contentGesture.value) gesture.begin(value); }
const style = computed(() => ({ left: ((bounds.value?.left ?? 0) - (pane?.value?.left ?? 0)) + 'px', width: (bounds.value?.width ?? 0) + 'px', height: height.value + 'px', paddingBottom: (safeArea.insets.value?.bottom ?? 0) + 'px', backgroundColor: config.value.theme.surface, transitionDuration: dragging.value ? '0ms' : '180ms' }));
</script>
<template><MzRootPortal :passthrough="!lockScroll" :back-handler="backHandler" @unavailable="emit('unavailable', $event)"><MzView :id="rootId" class="mz-floating-panel__root" :event-through="true"><MzView v-if="lockScroll" class="mz-floating-panel__lock" :event-through="false" /><MzView v-if="bounds" :id="panelId" class="mz-floating-panel" :event-through="false" :style="style"><MzGestureSurface v-if="draggable || $slots.header" class="mz-floating-panel__header" axis="y" :enabled="draggable" @begin="gesture.begin" @move="gesture.move" @finish="gesture.finish" @cancel="gesture.cancel"><slot name="header"><MzView class="mz-floating-panel__bar" :style="{ backgroundColor: config.theme.border }" /></slot></MzGestureSurface><MzGestureSurface class="mz-floating-panel__body" axis="y" :enabled="contentGesture" @begin="beginContent" @move="gesture.move" @finish="gesture.finish" @cancel="gesture.cancel"><MzScroll class="mz-floating-panel__scroll" @scroll="top = readScrollTop($event)"><slot :height="height" /></MzScroll></MzGestureSurface></MzView></MzView></MzRootPortal></template>
<style lang="scss">.mz-floating-panel__root, .mz-floating-panel__lock { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; }.mz-floating-panel__lock { pointer-events: auto; }.mz-floating-panel { position: absolute; bottom: 0; box-sizing: border-box; display: flex; flex-direction: column; border-radius: 36rpx 36rpx 0 0; overflow: hidden; pointer-events: auto; box-shadow: 0 -8rpx 48rpx rgba(28, 34, 48, .09); transition-property: height; transition-timing-function: ease-out; }.mz-floating-panel__header { min-height: 88rpx; display: flex; justify-content: center; align-items: center; flex-shrink: 0; }.mz-floating-panel__bar { width: 64rpx; height: 8rpx; border-radius: 4rpx; }.mz-floating-panel__body { flex: 1; min-height: 0; display: flex; flex-direction: column; }.mz-floating-panel__scroll { flex: 1; min-height: 0; }</style>
