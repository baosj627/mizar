<script setup lang="ts">
import { computed, onHide, watch } from '@mizar/vue';
import { mz } from '@mizar/core';
import { MzView, MzText, MzGestureSurface } from '@mizar/ui-platform';
import { selectionOptions, selectedOption } from './selection.ts';
import type { MzSelectionValue } from './selection.ts';
import type { MzTabsItem } from './controls.ts';
import { gestureAxis } from './gesture.ts';
import { provideGestureAncestor } from './gesture-ownership.ts';
import { useMeasuredGesture } from './use-measured-gesture.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
const props = withDefaults(defineProps<{ modelValue?: MzSelectionValue; items: MzTabsItem[]; disabled?: boolean; label?: string; variant?: 'line' | 'segment'; swipeable?: boolean }>(), { label: '选项卡', variant: 'line', swipeable: true });
const emit = defineEmits<{ 'update:modelValue': [value: MzSelectionValue]; change: [value: MzSelectionValue] }>();
const items = computed(() => selectionOptions(props.items));
const selected = computed(() => selectedOption(items.value, props.modelValue));
const swipeEnabled = computed(() => typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx'
  && props.swipeable && !props.disabled && items.value.filter(item => !item.disabled).length > 1);
const surfaceId = uiMeasureId('tabs');
let axis: ReturnType<typeof gestureAxis> = 'pending', nestedInput = false, suppressTapUntil = 0;
const gestures = useMeasuredGesture({ enabled: () => swipeEnabled.value, ids: () => [surfaceId], ancestorId: surfaceId, lockScroll: false,
  move(value) {
    const dx = value.points[0]!.x - value.start[0]!.x, dy = value.points[0]!.y - value.start[0]!.y;
    if (axis === 'pending') axis = gestureAxis(dx, dy);
    if (axis === 'vertical') gestures.cancel();
  },
  end(value) {
    const dx = value.points[0]!.x - value.start[0]!.x, dy = value.points[0]!.y - value.start[0]!.y;
    const horizontal = axis === 'horizontal'; axis = 'pending';
    if (horizontal) suppressTapUntil = Date.now() + 300;
    if (!swipeEnabled.value || !horizontal || Math.abs(dx) < Math.min(48, value.rect.width * .2) || Math.abs(dx) <= Math.abs(dy) * 1.2) return;
    const current = selected.value ? items.value.findIndex(item => item.value === props.modelValue) : -1, step = dx < 0 ? 1 : -1;
    if (current < 0) { const first = items.value.find(item => !item.disabled); if (first) select(first.value); return; }
    for (let index = current + step; index >= 0 && index < items.value.length; index += step) {
      const item = items.value[index]!; if (!item.disabled) { select(item.value); break; }
    }
  }, cancel: () => { axis = 'pending'; } });
function cancel() { gestures.cancel(); axis = 'pending'; nestedInput = false; }
function begin(value: Parameters<typeof gestures.begin>[0]) {
  if (nestedInput) { cancel(); return; }
  axis = 'pending'; gestures.begin(value);
}
provideGestureAncestor(() => { if (swipeEnabled.value) { gestures.cancel(); axis = 'pending'; nestedInput = true; } });
watch(() => [props.modelValue, props.disabled, props.swipeable, items.value], cancel, { deep: true, flush: 'sync' });
onHide(cancel);
function select(value: MzSelectionValue) {
  if (props.disabled || value === props.modelValue || !selectedOption(props.items, value)) return;
  emit('update:modelValue', value); emit('change', value);
  mz?.uiHaptic?.('selection');
}
function tap(value: MzSelectionValue) { if (Date.now() >= suppressTapUntil) select(value); }
</script>
<template><MzGestureSurface :id="surfaceId" class="mz-tabs" :class="'mz-tabs--' + variant" axis="x" :enabled="swipeEnabled" @begin="begin" @move="gestures.move" @finish="gestures.finish" @cancel="cancel"><MzView class="mz-tabs__nav" role="tablist" :aria-label="label"><MzView v-for="item in items" :key="item.value" class="mz-tabs__item" :class="{ 'mz-tabs__item--selected': modelValue === item.value, 'mz-tabs__item--disabled': disabled || item.disabled }" role="tab" :aria-selected="modelValue === item.value ? 'true' : 'false'" :aria-disabled="disabled || item.disabled ? 'true' : undefined" :accessibility-label="item.label" :aria-label="item.label" @tap="tap(item.value)"><MzText class="mz-tabs__label">{{ item.label }}</MzText><MzText v-if="item.badge !== undefined && item.badge !== ''" class="mz-tabs__badge">{{ item.badge }}</MzText></MzView></MzView><MzView v-if="$slots.default" class="mz-tabs__content" role="tabpanel" :aria-label="selected?.label"><slot :value="modelValue" :item="selected" :index="items.findIndex(item => item.value === modelValue)" /></MzView></MzGestureSurface></template>
<style lang="scss">
@use './theme' as theme;
.mz-tabs { display: flex; flex-direction: column; width: 100%; min-width: 0; }
.mz-tabs__nav { display: flex; flex-direction: row; flex-wrap: wrap; width: 100%; }
.mz-tabs__content { display: flex; flex-direction: column; width: 100%; min-width: 0; }
.mz-tabs__item { display: flex; flex-direction: row; align-items: center; justify-content: center; flex: 1; min-width: 144rpx; min-height: 88rpx; padding: 18rpx 16rpx; border-bottom: 4rpx solid transparent; box-sizing: border-box; }
.mz-tabs__label { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 40rpx; }
.mz-tabs__badge { margin-left: 10rpx; padding: 0 10rpx; border-radius: 18rpx; background-color: theme.$color-primary-soft; color: theme.$color-primary; font-size: 22rpx; line-height: 36rpx; }
.mz-tabs__item--selected { border-bottom-color: theme.$color-primary; }
.mz-tabs__item--selected .mz-tabs__label { color: theme.$color-primary; font-weight: 600; }
.mz-tabs__item--disabled { opacity: .4; }
.mz-tabs--segment .mz-tabs__nav { padding: 8rpx; box-sizing: border-box; border-radius: theme.$radius-control; background-color: theme.$color-surface-muted; }
.mz-tabs--segment .mz-tabs__item { min-height: 88rpx; border-bottom: none; border-radius: theme.$radius-control; }
.mz-tabs--segment .mz-tabs__item--selected { background-color: theme.$color-surface; }
</style>
