<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import { computed, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import MzSelectionPanel from './MzSelectionPanel.vue';
import { calendarAllowed, calendarDays, calendarDraft, calendarRangeAllowed, shiftMonth } from './calendar.ts';
import type { MzCalendarDay, MzCalendarMode, MzCalendarValue } from './calendar.ts';
import { dateRange, formatDateValue, initialDate } from './selection-date.ts';
const props = withDefaults(defineProps<{ open: boolean; modelValue?: MzCalendarValue; mode?: MzCalendarMode; showLunar?: boolean; festivals?: boolean; min?: string; max?: string; disabledDates?: string[]; disabled?: boolean; weekStartsOn?: 0 | 1; title?: string; confirmText?: string; cancelText?: string }>(), { modelValue: '', mode: 'single', min: '1900-01-01', max: '2100-12-31', disabledDates: () => [], weekStartsOn: 1, title: '选择日期' });
const emit = defineEmits<{ 'update:open': [value: boolean]; 'update:modelValue': [value: MzCalendarValue]; confirm: [value: MzCalendarValue]; cancel: [] }>();
const range = computed(() => dateRange(props.min, props.max));
const draft = ref<string[]>([]); const month = ref(''); const message = ref(''); let settling = false;
const weekdays = computed(() => props.weekStartsOn === 1 ? ['一', '二', '三', '四', '五', '六', '日'] : ['日', '一', '二', '三', '四', '五', '六']);
const days = computed(() => calendarDays(month.value, props.weekStartsOn, range.value, props.disabledDates, draft.value, props.mode, { showLunar: props.showLunar, festivals: props.festivals }));
const complete = computed(() => draft.value.length > 0 && (props.mode !== 'range' || (draft.value.length === 2 && calendarRangeAllowed(draft.value[0], draft.value[1], props.disabledDates))));
function reset() {
  draft.value = calendarDraft(props.modelValue, props.mode, range.value, props.disabledDates); message.value = '';
  const initial = initialDate(draft.value[0], range.value); month.value = initial ? formatDateValue(initial).slice(0, 7) : '';
}
watch(() => [props.open, props.modelValue, props.mode], () => { if (props.open) { settling = false; reset(); } }, { immediate: true, deep: true });
watch(() => [props.min, props.max, props.disabledDates], reset, { deep: true });
function canMove(delta: number) { const target = shiftMonth(month.value, delta); return !!target && !!range.value && target >= props.min.slice(0, 7) && target <= props.max.slice(0, 7); }
function move(delta: number) { if (!props.disabled && !settling && canMove(delta)) month.value = shiftMonth(month.value, delta); }
function select(day: MzCalendarDay) {
  if (props.disabled || settling || !props.open || !calendarAllowed(day.date, range.value, props.disabledDates)) return;
  message.value = '';
  if (props.mode === 'single') draft.value = [day.date];
  else if (props.mode === 'multiple') draft.value = draft.value.includes(day.date) ? draft.value.filter(value => value !== day.date) : [...draft.value, day.date].sort();
  else if (draft.value.length !== 1) draft.value = [day.date];
  else { const values = [draft.value[0], day.date].sort(); if (calendarRangeAllowed(values[0], values[1], props.disabledDates)) draft.value = values; else message.value = '所选范围包含不可选日期'; }
}
function confirm() { if (!props.open || settling || props.disabled || !complete.value) return; settling = true; const value = props.mode === 'single' ? draft.value[0] : [...draft.value]; emit('update:modelValue', value); emit('update:open', false); emit('confirm', Array.isArray(value) ? [...value] : value); }
function cancel() { if (!props.open || settling) return; settling = true; emit('update:open', false); emit('cancel'); }
</script>
<template><MzSelectionPanel :open="open" :title="title" :item-count="days.length / 7" :scroll-key="month" :confirm-disabled="disabled || !complete" :confirm-text="confirmText" :cancel-text="cancelText" @confirm="confirm" @cancel="cancel"><template #heading><MzView class="mz-calendar__navigation"><MzView v-for="delta in [-12, -1]" :key="delta" class="mz-calendar__nav" role="button" :aria-label="delta === -12 ? '上一年' : '上个月'" :accessibility-label="delta === -12 ? '上一年' : '上个月'" :aria-disabled="disabled || !canMove(delta) ? 'true' : undefined" @tap="move(delta)"><UiGlyph class="mz-calendar__arrow" :name="delta === -12 ? 'arrow-left-double' : 'arrow-left'" /></MzView><MzText class="mz-calendar__month">{{ month || '日期范围无效' }}</MzText><MzView v-for="delta in [1, 12]" :key="delta" class="mz-calendar__nav" role="button" :aria-label="delta === 12 ? '下一年' : '下个月'" :accessibility-label="delta === 12 ? '下一年' : '下个月'" :aria-disabled="disabled || !canMove(delta) ? 'true' : undefined" @tap="move(delta)"><UiGlyph class="mz-calendar__arrow" :name="delta === 12 ? 'arrow-right-double' : 'arrow-right'" /></MzView></MzView><MzView class="mz-calendar__week"><MzText v-for="weekday in weekdays" :key="weekday" class="mz-calendar__weekday">{{ weekday }}</MzText></MzView></template><MzView class="mz-calendar__grid" :class="{ 'mz-calendar__grid--detailed': showLunar || festivals }"><MzView v-for="(day, index) in days" :key="index" class="mz-calendar__cell"><MzView v-if="day" class="mz-calendar__day" :class="{ 'mz-calendar__day--selected': day.selected, 'mz-calendar__day--range': day.inRange, 'mz-calendar__day--disabled': day.disabled || disabled }" role="button" :aria-label="day.date" :accessibility-label="day.date" :aria-pressed="day.selected ? 'true' : 'false'" :aria-disabled="day.disabled || disabled ? 'true' : undefined" @tap="select(day)"><slot name="day" v-bind="day"><MzText class="mz-calendar__number">{{ day.day }}</MzText><MzText v-if="day.detailLabel" class="mz-calendar__detail">{{ day.detailLabel }}</MzText></slot></MzView></MzView></MzView><MzText v-if="!days.length" class="mz-selection__empty">暂无可选日期</MzText><template #hint>{{ message || (props.mode === 'range' ? draft.join(' 至 ') || '请选择起止日期' : props.mode === 'multiple' ? '已选 ' + draft.length + ' 天' : draft[0] || '请选择日期') }}</template></MzSelectionPanel></template>
<style lang="scss">
@use './theme' as theme;
.mz-calendar__navigation { display: flex; flex-direction: row; align-items: center; }
.mz-calendar__nav { display: flex; align-items: center; justify-content: center; width: 76rpx; height: 88rpx; flex-shrink: 0; }
.mz-calendar__arrow { color: theme.$color-primary; font-size: 34rpx; line-height: 48rpx; }
.mz-calendar__month { flex: 1; min-width: 0; color: theme.$color-text; font-size: 30rpx; line-height: 48rpx; text-align: center; }
.mz-calendar__week, .mz-calendar__grid { display: flex; flex-direction: row; flex-wrap: wrap; }
.mz-calendar__weekday { width: 14.285714%; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 64rpx; text-align: center; }
.mz-calendar__cell { width: 14.285714%; height: 88rpx; padding: 4rpx; box-sizing: border-box; }
.mz-calendar__day { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 80rpx; border-radius: 16rpx; }
.mz-calendar__number { color: theme.$color-text; font-size: 28rpx; line-height: 48rpx; }
.mz-calendar__day--selected { background-color: theme.$color-primary; }
.mz-calendar__day--selected .mz-calendar__number, .mz-calendar__day--selected .mz-calendar__detail { color: theme.$color-on-primary; }
.mz-calendar__day--range { background-color: theme.$color-primary-soft; }
.mz-calendar__day--disabled { opacity: .3; }
.mz-calendar__grid--detailed .mz-calendar__cell { height: 104rpx; }
.mz-calendar__grid--detailed .mz-calendar__day { height: 96rpx; }
.mz-calendar__detail { max-width: 100%; color: theme.$color-text-secondary; font-size: 20rpx; line-height: 28rpx; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
</style>
