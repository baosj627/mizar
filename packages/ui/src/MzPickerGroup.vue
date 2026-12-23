<script setup lang="ts">
import { computed, onUnmounted, provide, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzButton, MzScroll } from '@mizar/ui-platform';
import { selectionOptions, selectedOption } from './selection.ts';
import type { MzPickerOption, MzSelectionValue } from './selection.ts';
import { useUiConfig } from './ui-config.ts';
import { pickerGroupContextKey } from './vant-picker-group-context.ts';
import type { MzPickerGroupContext, MzPickerGroupSelection } from './vant-picker-group-context.ts';
import { useDesignPx } from './responsive.ts';
import { useWindowInfo } from './use-window-info.ts';
import { portableSize } from './vant-forms-navigation.ts';
const props = withDefaults(defineProps<{ tabs?: string[]; activeTab?: number; title?: string; showToolbar?: boolean; nextStepText?: string; confirmText?: string; cancelText?: string; disabled?: boolean; height?: number | string; groups?: { title: string; options: MzPickerOption[] }[]; modelValue?: (MzSelectionValue | null)[] }>(), { tabs: () => [], activeTab: 0, title: '', showToolbar: true, nextStepText: '', groups: () => [], modelValue: () => [], disabled: undefined });
const emit = defineEmits<{ 'update:activeTab': [value: number]; 'update:modelValue': [values: (MzSelectionValue | null)[]]; change: [value: { activeTab: number; values: (MzSelectionValue | null)[] }]; confirm: [values: MzPickerGroupSelection[]]; cancel: [] }>();
const config = useUiConfig();
const windowInfo = useWindowInfo(), designPx = useDesignPx();
const listHeight = computed(() => {
  if (props.height !== undefined) return portableSize(props.height, designPx(220));
  const info = windowInfo.value;
  const desired = designPx(220);
  // This control is also composed inside a titled Popup. Reserve its chrome
  // rather than letting an inline options list force the footer off-screen.
  const available = info ? info.windowHeight - (info.safeAreaInsets?.top ?? 0) - (info.safeAreaInsets?.bottom ?? 0) - designPx(132 + (props.showToolbar ? 52 : 0) + (labels.value.length ? 44 : 0)) : desired;
  return Math.max(0, Math.min(desired, available)) + 'px';
});
const disabled = computed(() => props.disabled ?? config.value.disabled);
const labels = computed(() => props.tabs.length ? props.tabs : props.groups.map(group => group.title));
const active = ref(0), draft = ref<(MzSelectionValue | null)[]>([]);
const childReaders = new Map<number, () => string[] | undefined>();
const childSettlers = new Map<number, () => void>();
const childValues = new Map<number, string[] | undefined>();
const childVersion = ref(0);
provide<MzPickerGroupContext>(pickerGroupContextKey, {
  disabled: () => disabled.value,
  register(read, settle) {
    const index = active.value; childReaders.set(index, read); childVersion.value += 1;
    if (settle) childSettlers.set(index, settle);
    return () => { if (childReaders.get(index) === read) { childValues.set(index, read()?.slice()); childReaders.delete(index); childSettlers.delete(index); childVersion.value += 1; } };
  },
});
onUnmounted(() => { childReaders.clear(); childSettlers.clear(); childValues.clear(); });
watch(() => [props.activeTab, labels.value.length], () => { active.value = Math.max(0, Math.min(labels.value.length - 1, Number.isInteger(props.activeTab) ? props.activeTab : 0)); }, { immediate: true });
watch(() => [props.modelValue, props.groups], () => { draft.value = props.groups.map((group, index) => selectedOption(group.options, props.modelValue[index])?.value ?? null); }, { deep: true, immediate: true });
const options = computed(() => selectionOptions(props.groups[active.value]?.options ?? []));
const hasNext = computed(() => !!props.nextStepText && active.value < labels.value.length - 1);
const complete = computed(() => {
  if (props.groups.length) return props.groups.every((group, index) => !!selectedOption(group.options, draft.value[index]));
  void childVersion.value;
  return !(childReaders.size || childValues.size) || labels.value.every((_label, index) => !!(childReaders.get(index)?.() ?? childValues.get(index))?.length);
});
function setTab(index: number) { if (disabled.value || !Number.isInteger(index) || index < 0 || index >= labels.value.length || index === active.value) return; childSettlers.get(active.value)?.(); active.value = index; emit('update:activeTab', index); }
function select(value: MzSelectionValue) { if (disabled.value || !selectedOption(props.groups[active.value]?.options ?? [], value)) return; const next = [...draft.value]; next[active.value] = value; draft.value = next; emit('change', { activeTab: active.value, values: [...next] }); }
function confirm() {
  if (disabled.value) return;
  childSettlers.get(active.value)?.();
  if (hasNext.value) { setTab(active.value + 1); return; }
  if (!complete.value) return;
  if (props.groups.length) { emit('update:modelValue', [...draft.value]); emit('confirm', [...draft.value]); return; }
  const values = labels.value.map((_label, index) => childReaders.get(index)?.() ?? childValues.get(index));
  // A visited time picker with an invalid range cannot silently confirm.
  if ((childReaders.size || childValues.size) && values.some(value => value === undefined)) return;
  emit('confirm', values.map(value => value?.slice() ?? null));
}
function cancel() { draft.value = props.groups.map((group, index) => selectedOption(group.options, props.modelValue[index])?.value ?? null); emit('cancel'); }
defineExpose({ confirm, cancel });
</script>
<template>
  <MzView class="mz-picker-group">
    <MzView v-if="showToolbar" class="mz-picker-group__toolbar">
      <MzButton class="mz-picker-group__cancel" size="small" variant="outline" :disabled="false" @tap="cancel">{{ cancelText ?? config.messages.cancel }}</MzButton>
      <MzText class="mz-picker-group__title">{{ title }}</MzText>
      <MzButton class="mz-picker-group__confirm" size="small" :disabled="disabled || (!hasNext && !complete)" @tap="confirm">{{ hasNext ? nextStepText : confirmText ?? config.messages.confirm }}</MzButton>
    </MzView>
    <MzView v-if="labels.length" class="mz-picker-group__tabs" role="tablist">
      <MzView v-for="(tab, index) in labels" :key="index" class="mz-picker-group__tab" :class="{ 'mz-picker-group__tab--active': active === index }" role="tab" :aria-selected="active === index ? 'true' : 'false'" :aria-label="tab" :accessibility-label="tab" @tap="setTab(index)"><MzText class="mz-picker-group__tab-text">{{ tab }}</MzText></MzView>
    </MzView>
    <slot :active-tab="active" :values="draft" :set-value="select">
      <MzScroll v-if="groups.length" :key="active" class="mz-picker-group__options" :initial-scroll-top="0" :style="{ height: listHeight, flex: '0 1 auto' }">
        <MzView class="mz-picker-group__content">
          <MzView v-for="option in options" :key="option.value" class="mz-picker-group__option" :class="{ 'mz-picker-group__option--active': draft[active] === option.value, 'mz-picker-group__option--disabled': disabled || option.disabled }" role="radio" :aria-checked="draft[active] === option.value ? 'true' : 'false'" :aria-disabled="disabled || option.disabled ? 'true' : undefined" :aria-label="option.label" :accessibility-label="option.label" @tap="select(option.value)"><MzText class="mz-picker-group__option-text">{{ option.label }}</MzText><MzText v-if="draft[active] === option.value" class="mz-picker-group__mark">✓</MzText></MzView>
          <MzText v-if="!options.length" class="mz-picker-group__empty">暂无可选项</MzText>
        </MzView>
      </MzScroll>
    </slot>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-picker-group { display: flex; flex-direction: column; min-width: 0; min-height: 0; background-color: theme.$color-surface; }
.mz-picker-group__toolbar { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; margin-bottom: 20rpx; flex-shrink: 0; }
.mz-picker-group__cancel, .mz-picker-group__confirm { width: auto; min-width: 112rpx; flex-shrink: 0; }
.mz-picker-group__cancel { background-color: theme.$color-surface; border-color: theme.$color-border; }
.mz-picker-group__title { color: theme.$color-text; flex: 1; min-width: 0; text-align: center; font-size: 30rpx; line-height: 48rpx; font-weight: 600; }
.mz-picker-group__tabs { display: flex; flex-direction: row; flex-shrink: 0; margin-bottom: 24rpx; background-color: theme.$color-surface; }
.mz-picker-group__tab { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; min-height: 88rpx; border-bottom: 4rpx solid transparent; }
.mz-picker-group__tab-text { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 44rpx; }
.mz-picker-group__tab--active { border-bottom-color: theme.$color-primary; }
.mz-picker-group__tab--active .mz-picker-group__tab-text { color: theme.$color-primary; font-weight: 600; }
.mz-picker-group__options { min-height: 0; border-radius: 24rpx; background-color: theme.$color-surface; box-sizing: border-box; }
.mz-picker-group__content { display: flex; flex-direction: column; width: 100%; flex-shrink: 0; }
.mz-picker-group__option { display: flex; flex-direction: row; align-items: center; flex-shrink: 0; min-height: 88rpx; padding: 20rpx 28rpx; border-radius: 20rpx; box-sizing: border-box; }
.mz-picker-group__option-text { flex: 1; min-width: 0; color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; }
.mz-picker-group__option--active { background-color: theme.$color-primary-soft; }
.mz-picker-group__option--active .mz-picker-group__option-text, .mz-picker-group__mark { color: theme.$color-primary; font-weight: 600; }
.mz-picker-group__option--disabled { opacity: .4; }
.mz-picker-group__empty { flex-shrink: 0; color: theme.$color-text-muted; padding: 48rpx; font-size: 26rpx; line-height: 44rpx; }
</style>
