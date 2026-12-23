<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { computed, onHide, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzScroll, MzGestureSurface } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { selectedOption, selectionOptions } from './selection.ts';
import type { MzPickerOption } from './selection.ts';
import { useUiConfig } from './ui-config.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import type { UiRect } from './use-ui-measurement.ts';
import { useMeasuredGesture } from './use-measured-gesture.ts';
import { touchCenter, dragUiRect, stickUiRect } from './interactive-geometry.ts';
import { useUiBounds } from './use-ui-bounds.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<{ modelValue?: boolean; actions?: MzPickerOption[]; disabled?: boolean; position?: 'left-bottom' | 'right-bottom'; offsetX?: number; offsetY?: number; label?: string; draggable?: boolean; autoStick?: boolean; boundsId?: string; boundsRootId?: string }>(), { modelValue: false, actions: () => [], position: 'right-bottom', label: '快捷操作', draggable: false, autoStick: true });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; select: [item: MzPickerOption]; trigger: []; drag: [offset: { x: number; y: number }]; dragEnd: [offset: { x: number; y: number }]; unavailable: [error: unknown] }>();
const config = useUiConfig(); const actions = computed(() => selectionOptions(props.actions)); let settling = false;
const rootId = uiMeasureId('fab'), triggerId = uiMeasureId('fab-trigger'), bounds = useUiBounds(), offset = ref({ x: 0, y: 0 });
let baseline = { x: 0, y: 0 }, limit: UiRect | null = null, moved = false, suppressTapUntil = 0;
const input = useMeasuredGesture({ enabled: () => props.draggable && !props.disabled && !config.value.disabled, ids: () => [triggerId], ancestorId: rootId, additionalIds: () => props.boundsId ? [props.boundsId] : [], additionalAncestorId: () => props.boundsRootId,
  start(_value, boxes) { baseline = { ...offset.value }; moved = false; limit = props.boundsId ? boxes[1] ?? null : bounds.value; if (!limit || limit.width <= 0 || limit.height <= 0) throw new Error('MzFab drag requires actual page or boundsId geometry'); },
  move(value) { const start = touchCenter(value.start), now = touchCenter(value.points), dx = now.x - start.x, dy = now.y - start.y; if (!limit || !moved && Math.hypot(dx, dy) < 6) return; moved = true; suppressTapUntil = Date.now() + 500; const delta = dragUiRect(value.rect, limit, dx, dy, designPx(8)); offset.value = { x: baseline.x + delta.x, y: baseline.y + delta.y }; emit('drag', { ...offset.value }); },
  end(value) { if (!moved || !limit) return; if (props.autoStick) { const delta = stickUiRect(value.rect, limit, { x: offset.value.x - baseline.x, y: offset.value.y - baseline.y }, designPx(8)); offset.value = { x: baseline.x + delta.x, y: baseline.y + delta.y }; } suppressTapUntil = Date.now() + 500; emit('dragEnd', { ...offset.value }); limit = null; },
  cancel() { limit = null; if (moved) suppressTapUntil = Date.now() + 500; }, unavailable(error) { emit('unavailable', error); },
});
watch(() => [props.position, props.offsetX, props.offsetY, props.boundsId], () => { input.cancel(); offset.value = { x: 0, y: 0 }; });
watch(bounds, (next, previous) => { if (!next || !previous || ['left', 'top', 'width', 'height'].some(key => next[key as keyof UiRect] !== previous[key as keyof UiRect])) { input.cancel(); offset.value = { x: 0, y: 0 }; } });
watch(() => props.modelValue, () => { settling = false; });
function toggle() { if (Date.now() < suppressTapUntil || props.disabled || config.value.disabled || settling) return; emit('trigger'); if (actions.value.length) { settling = true; emit('update:modelValue', !props.modelValue); } }
function select(item: MzPickerOption) { if (!props.modelValue || props.disabled || config.value.disabled || settling || selectedOption(props.actions, item.value) !== item) return; settling = true; emit('update:modelValue', false); emit('select', item); }
onHide(() => { if (props.modelValue) emit('update:modelValue', false); });
</script>
<template><MzView :id="rootId" :event-through="false" class="mz-fab" :class="'mz-fab--' + position" :style="{ bottom: (offsetY === undefined ? designPx(16) : boundedInteger(offsetY, 16, 0, 1000)) + 'px', [position === 'left-bottom' ? 'left' : 'right']: (offsetX === undefined ? designPx(16) : boundedInteger(offsetX, 16, 0, 1000)) + 'px', transform: 'translate(' + offset.x + 'px,' + offset.y + 'px)' }"><MzScroll v-if="modelValue && actions.length" class="mz-fab__menu" :style="{ height: designPx(Math.min(240, actions.length * 48)) + 'px', flex: '0 1 auto', backgroundColor: config.theme.surface, borderColor: config.theme.border }"><MzView v-for="item in actions" :key="item.value" class="mz-fab__action" :style="{ borderBottomColor: config.theme.border }" :class="{ 'mz-fab__action--disabled': disabled || config.disabled || item.disabled }" role="button" :aria-label="item.label" :accessibility-label="item.label" :aria-disabled="disabled || config.disabled || item.disabled ? 'true' : undefined" @tap="select(item)"><MzText class="mz-fab__action-text" :style="{ color: config.theme.text }">{{ item.label }}</MzText></MzView></MzScroll><MzGestureSurface :id="triggerId" class="mz-fab__trigger" :style="{ backgroundColor: config.theme.primary }" :enabled="draggable && !disabled && !config.disabled" role="button" :aria-label="label" :accessibility-label="label" :aria-expanded="modelValue ? 'true' : 'false'" :aria-disabled="disabled || config.disabled ? 'true' : undefined" @begin="input.begin" @move="input.move" @finish="input.finish" @cancel="input.cancel" @tap="toggle"><UiGlyph class="mz-fab__icon" :name="modelValue ? 'close' : 'plus'" :style="{ color: config.theme.onPrimary }" /></MzGestureSurface></MzView></template>
<style lang="scss">@use './theme' as theme;@use './layers' as layers;.mz-fab { position: absolute; display: flex; flex-direction: column; align-items: flex-end; max-height: 80%; z-index: layers.$floating; }.mz-fab--left-bottom { align-items: flex-start; }.mz-fab__trigger { display: flex; align-items: center; justify-content: center; width: 104rpx; height: 104rpx; flex-shrink: 0; border-radius: 52rpx; background-color: theme.$color-primary; }.mz-fab__icon { color: theme.$color-on-primary; font-size: 44rpx; line-height: 56rpx; }.mz-fab__menu { width: 320rpx; max-height: 480rpx; min-height: 0; margin-bottom: 24rpx; border-radius: 32rpx; background-color: theme.$color-surface; box-shadow: 0 12rpx 48rpx rgba(31, 35, 48, .1); }.mz-fab__action { display: flex; align-items: center; justify-content: center; min-height: 96rpx; padding: 20rpx; border-radius: 20rpx; box-sizing: border-box; }.mz-fab__action-text { color: theme.$color-text; font-size: 28rpx; line-height: 48rpx; }.mz-fab__action--disabled { opacity: .4; }</style>
