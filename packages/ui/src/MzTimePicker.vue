<script setup lang="ts">
import { computed, nextTick, onHide, onShow, onMounted, onUnmounted, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzButton, MzScroll } from '@mizar/ui-platform';
import { clockOptions, clockResult, normalizeClockValues, timeColumns } from './vant-time-picker.ts';
import type { MzTimePickerConstraints, MzTimePickerColumnType, MzTimePickerOption, MzTimePickerResult } from './vant-time-picker.ts';
import { useUiConfig } from './ui-config.ts';
import { usePickerGroupContext } from './vant-picker-group-context.ts';
import { useDesignPx } from './responsive.ts';
import { readScrollTop } from './scroll.ts';
import type { MzScrollHandle } from './scroll.ts';
import { useWindowInfo } from './use-window-info.ts';
const props = withDefaults(defineProps<MzTimePickerConstraints & { modelValue?: string[]; title?: string; showToolbar?: boolean; disabled?: boolean; readonly?: boolean; confirmText?: string; cancelText?: string; emptyText?: string }>(), { modelValue: () => [], title: '选择时间', showToolbar: true, disabled: undefined, readonly: false, emptyText: '当前范围内没有可选时间' });
const emit = defineEmits<{ 'update:modelValue': [value: string[]]; change: [result: MzTimePickerResult]; confirm: [result: MzTimePickerResult]; cancel: [result: MzTimePickerResult | undefined] }>();
const config = useUiConfig(), group = usePickerGroupContext(), designPx = useDesignPx();
const disabled = computed(() => !!group?.disabled() || (props.disabled ?? config.value.disabled));
const showToolbar = computed(() => props.showToolbar && !group);
const types = computed(() => timeColumns(props.columnsType));
const current = ref<string[]>([]);
const rowHeight = computed(() => designPx(44));
const windowInfo = useWindowInfo();
const visibleRows = computed(() => {
  const info = windowInfo.value;
  const available = info ? info.windowHeight - (info.safeAreaInsets?.top ?? 0) - (info.safeAreaInsets?.bottom ?? 0) - designPx(140) : rowHeight.value * 5;
  return available < rowHeight.value * 5 ? 3 : 5;
});
const labels = { hour: '时', minute: '分', second: '秒' };
const scrollers = new Map<MzTimePickerColumnType, MzScrollHandle>();
const settling = new Map<MzTimePickerColumnType, ReturnType<typeof setTimeout>>();
const offsets = new Map<MzTimePickerColumnType, number>();
let hidden = false, alive = true;
watch(() => [props.modelValue, props.columnsType, props.minHour, props.maxHour, props.minMinute, props.maxMinute, props.minSecond, props.maxSecond, props.minTime, props.maxTime, props.filter, props.formatter], () => {
  const next = normalizeClockValues(props, props.modelValue) ?? [];
  if (next.length !== current.value.length || next.some((value, index) => value !== current.value[index])) clearSettling();
  current.value = next;
}, { immediate: true, deep: true });
const columns = computed(() => types.value.map((type, index) => {
  const options = current.value.length ? clockOptions(props, current.value, type) : [];
  return { type, options, index: options.findIndex(option => option.value === current.value[index]), key: type + ':' + options.map(option => option.value + (option.disabled ? 'x' : '')).join(',') };
}));
const result = computed(() => clockResult(props, current.value));
watch(() => columns.value.map(column => column.key), (keys, previous) => { keys.forEach((key, index) => { if (key !== previous?.[index]) clearSettling(types.value[index]); }); });
function setScroller(type: MzTimePickerColumnType, value: unknown) {
  if (value) {
    if (scrollers.get(type) !== value) offsets.set(type, Math.max(0, columns.value.find(column => column.type === type)?.index ?? 0) * rowHeight.value);
    scrollers.set(type, value as MzScrollHandle);
  } else scrollers.delete(type);
}
function clearSettling(type?: MzTimePickerColumnType) {
  for (const [key, timer] of settling) if (!type || key === type) { clearTimeout(timer); settling.delete(key); }
}
function align(type: MzTimePickerColumnType, animated = false) {
  const column = columns.value.find(column => column.type === type);
  if (!alive || hidden || !column || column.index < 0) return;
  const top = column.index * rowHeight.value;
  if (Math.abs((offsets.get(type) ?? top) - top) < 0.5) return;
  offsets.set(type, top); scrollers.get(type)?.scrollTo({ top, animated });
}
function select(type: MzTimePickerColumnType, option: MzTimePickerOption) {
  const column = columns.value.find(column => column.type === type);
  if (!alive || hidden || disabled.value || props.readonly || option.disabled || !column?.options.includes(option)) return;
  const next = [...current.value], columnIndex = types.value.indexOf(type); next[columnIndex] = option.value;
  const normalized = normalizeClockValues(props, next);
  if (!normalized || normalized.every((value, index) => value === current.value[index])) return;
  current.value = normalized; const value = clockResult(props, normalized, columnIndex);
  if (value) { emit('update:modelValue', [...normalized]); emit('change', value); }
}
function scroll(type: MzTimePickerColumnType, event: unknown) {
  if (!alive || hidden) return;
  const top = readScrollTop(event); offsets.set(type, top); clearSettling(type);
  settling.set(type, setTimeout(() => {
    settling.delete(type);
    settle(type);
  }, 120));
}
function settle(type: MzTimePickerColumnType) {
  if (!alive || hidden) return;
  const column = columns.value.find(column => column.type === type);
  if (!column?.options.length) return;
  const index = Math.max(0, Math.min(column.options.length - 1, Math.round((offsets.get(type) ?? 0) / rowHeight.value)));
  // Keep native scrolling, and select the nearest enabled row after momentum settles.
  const available = column.options.map((option, index) => ({ option, index })).filter(entry => !entry.option.disabled);
  const nearest = available.reduce<typeof available[number] | undefined>((found, entry) => !found || Math.abs(entry.index - index) < Math.abs(found.index - index) ? entry : found, undefined);
  if (nearest) select(type, nearest.option);
  void nextTick(() => align(type, true));
}
function tapOption(type: MzTimePickerColumnType, option: MzTimePickerOption) { clearSettling(type); select(type, option); void nextTick(() => align(type, true)); }
function settlePending() { for (const type of [...settling.keys()]) { clearSettling(type); settle(type); } }
watch(() => [current.value.join(':'), rowHeight.value], () => { void nextTick(() => { for (const type of types.value) if (!settling.has(type)) align(type); }); });
watch(rowHeight, () => { clearSettling(); for (const type of types.value) align(type); });
watch(() => [disabled.value, props.readonly], () => { clearSettling(); for (const type of types.value) align(type); });
function confirm() {
  if (disabled.value || !result.value) return;
  settlePending();
  if (props.modelValue.length !== current.value.length || current.value.some((value, index) => value !== props.modelValue[index])) emit('update:modelValue', [...current.value]);
  emit('confirm', result.value);
}
function cancel() { clearSettling(); emit('cancel', result.value); }
function getSelectedTime() { return [...current.value]; }
let unregister: (() => void) | undefined;
onMounted(() => { unregister = group?.register(() => result.value?.selectedValues.slice(), settlePending); });
onHide(() => { hidden = true; clearSettling(); });
onShow(() => { hidden = false; for (const type of types.value) align(type); });
onUnmounted(() => { alive = false; clearSettling(); scrollers.clear(); unregister?.(); });
defineExpose({ confirm, getSelectedTime });
</script>
<template>
  <MzView class="mz-time-picker">
    <MzView v-if="showToolbar" class="mz-time-picker__toolbar">
      <MzButton class="mz-time-picker__cancel" size="small" variant="outline" :disabled="false" @tap="cancel">{{ cancelText ?? config.messages.cancel }}</MzButton>
      <MzText class="mz-time-picker__title">{{ title }}</MzText>
      <MzButton class="mz-time-picker__confirm" size="small" :disabled="disabled || !result" @tap="confirm">{{ confirmText ?? config.messages.confirm }}</MzButton>
    </MzView>
    <MzView v-if="result" class="mz-time-picker__columns">
      <MzView v-for="column in columns" :key="column.type" class="mz-time-picker__column">
        <MzText class="mz-time-picker__unit">{{ labels[column.type] }}</MzText>
        <MzScroll :key="column.key" :ref="value => setScroller(column.type, value)" class="mz-time-picker__options" :initial-scroll-top="Math.max(0, column.index) * rowHeight" :style="{ height: rowHeight * visibleRows + 'px', flex: '0 0 auto' }" @scroll="scroll(column.type, $event)">
          <MzView class="mz-time-picker__content">
            <MzView class="mz-time-picker__spacer" :style="{ height: rowHeight * (visibleRows - 1) / 2 + 'px' }" />
            <MzView v-for="option in column.options" :key="option.value" class="mz-time-picker__option" :class="{ 'mz-time-picker__option--active': option.value === current[types.indexOf(column.type)], 'mz-time-picker__option--disabled': disabled || readonly || option.disabled }" :style="{ height: rowHeight + 'px' }" role="radio" :aria-checked="option.value === current[types.indexOf(column.type)] ? 'true' : 'false'" :aria-disabled="disabled || readonly || option.disabled ? 'true' : undefined" :aria-label="option.text + labels[column.type]" :accessibility-label="option.text + labels[column.type]" @tap="tapOption(column.type, option)"><slot name="option" :option="option" :type="column.type"><MzText class="mz-time-picker__option-text">{{ option.text }}</MzText></slot></MzView>
            <MzView class="mz-time-picker__spacer" :style="{ height: rowHeight * (visibleRows - 1) / 2 + 'px' }" />
          </MzView>
        </MzScroll>
      </MzView>
    </MzView>
    <MzText v-else class="mz-time-picker__empty">{{ emptyText }}</MzText>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-time-picker { display: flex; flex-direction: column; min-width: 0; min-height: 0; background-color: theme.$color-surface; }
.mz-time-picker__toolbar { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; margin-bottom: 20rpx; flex-shrink: 0; }
.mz-time-picker__cancel, .mz-time-picker__confirm { width: auto; min-width: 112rpx; flex-shrink: 0; }
.mz-time-picker__cancel { background-color: theme.$color-surface; border-color: theme.$color-border; }
.mz-time-picker__title { color: theme.$color-text; flex: 1; min-width: 0; text-align: center; font-size: 30rpx; line-height: 44rpx; font-weight: 600; }
.mz-time-picker__columns { display: flex; flex-direction: row; min-width: 0; flex-shrink: 0; }
.mz-time-picker__column { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 0 8rpx; box-sizing: border-box; }
.mz-time-picker__unit { color: theme.$color-text-muted; font-size: 24rpx; line-height: 40rpx; text-align: center; margin-bottom: 8rpx; }
.mz-time-picker__options { min-height: 0; flex-shrink: 0; }
.mz-time-picker__content { display: flex; flex-direction: column; width: 100%; flex-shrink: 0; }
.mz-time-picker__spacer { flex-shrink: 0; width: 100%; }
.mz-time-picker__option { display: flex; flex-direction: row; align-items: center; justify-content: center; flex-shrink: 0; border-radius: 16rpx; box-sizing: border-box; }
.mz-time-picker__option-text { color: theme.$color-text-secondary; font-size: 32rpx; line-height: 48rpx; text-align: center; }
.mz-time-picker__option--active { background-color: theme.$color-primary-soft; }
.mz-time-picker__option--active .mz-time-picker__option-text { color: theme.$color-primary; font-weight: 600; }
.mz-time-picker__option--disabled { opacity: .4; }
.mz-time-picker__empty { color: theme.$color-text-muted; font-size: 26rpx; line-height: 44rpx; padding: 56rpx 32rpx; text-align: center; }
</style>
