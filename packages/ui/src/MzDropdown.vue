<script setup lang="ts">
import { computed, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
import MzSelectionPanel from './MzSelectionPanel.vue';
import { dropdownDraft, dropdownMenus } from './overlay-controls.ts';
import type { MzDropdownMenu, MzDropdownValue } from './overlay-controls.ts';
import { selectedOption, selectionOptions } from './selection.ts';
import type { MzSelectionValue } from './selection.ts';
import { useUiConfig } from './ui-config.ts';
import type { UiAnchorOptions } from './interactive-geometry.ts';
const props = withDefaults(defineProps<UiAnchorOptions & { open: boolean; modelValue?: MzDropdownValue; menus: MzDropdownMenu[]; disabled?: boolean; title?: string; confirmText?: string; cancelText?: string; anchorId?: string; anchorRootId?: string }>(), { modelValue: () => ({}), title: '筛选条件' });
const emit = defineEmits<{ 'update:open': [value: boolean]; 'update:modelValue': [value: MzDropdownValue]; confirm: [value: MzDropdownValue]; cancel: []; unavailable: [error: unknown] }>();
const config = useUiConfig(); const draft = ref<MzDropdownValue>({}); const active = ref(0); let settling = false;
const menus = computed(() => dropdownMenus(props.menus)); const current = computed(() => menus.value[active.value]); const options = computed(() => selectionOptions(current.value?.options));
watch(() => [props.open, props.modelValue], () => { if (props.open) { settling = false; draft.value = dropdownDraft(props.menus, props.modelValue); active.value = 0; } }, { immediate: true, deep: true });
watch(() => props.menus, () => { draft.value = dropdownDraft(props.menus, draft.value); active.value = Math.min(active.value, Math.max(0, menus.value.length - 1)); }, { deep: true });
function select(value: MzSelectionValue | null) { if (settling || !props.open || props.disabled || config.value.disabled || !current.value || current.value.disabled || (value !== null && !selectedOption(current.value.options, value))) return; draft.value = { ...draft.value, [current.value.key]: value }; }
function confirm() { if (settling || !props.open || props.disabled || config.value.disabled || !menus.value.length) return; settling = true; const value = dropdownDraft(props.menus, draft.value); emit('update:modelValue', value); emit('update:open', false); emit('confirm', { ...value }); }
function cancel() { if (settling || !props.open) return; settling = true; emit('update:open', false); emit('cancel'); }
</script>
<template>
  <MzSelectionPanel :open="open" :title="title" :item-count="options.length + 1" :scroll-key="active" :confirm-disabled="disabled || !menus.length" :confirm-text="confirmText" :cancel-text="cancelText" :anchor-id="anchorId" :anchor-root-id="anchorRootId" :placement="placement" :align="align" :gap="gap" :panel-width="panelWidth" :max-height="maxHeight" @confirm="confirm" @cancel="cancel" @unavailable="emit('unavailable', $event)">
    <template #heading><MzView class="mz-selection__tabs"><MzView v-for="(menu, index) in menus" :key="menu.key" class="mz-selection__tab mz-dropdown__tab" :style="{ borderBottomColor: active === index ? config.theme.primary : 'transparent' }" :class="{ 'mz-selection__tab--active': active === index }" role="tab" :aria-selected="active === index ? 'true' : 'false'" :aria-label="menu.label" :accessibility-label="menu.label" @tap="active = index"><MzText class="mz-selection__tab-text" :style="{ color: active === index ? config.theme.primary : config.theme.textSecondary }">{{ menu.label }}</MzText></MzView></MzView></template>
    <MzView v-if="current" class="mz-selection__row mz-dropdown__clear" :style="{ borderBottomColor: config.theme.border }" role="button" aria-label="不限" accessibility-label="不限" @tap="select(null)"><MzText class="mz-selection__label" :style="{ color: config.theme.text }">不限</MzText><MzText v-if="draft[current.key] === null" class="mz-selection__mark" :style="{ color: config.theme.primary }">✓</MzText></MzView>
    <MzView v-for="option in options" :key="option.value" class="mz-selection__row mz-dropdown__option" :style="{ backgroundColor: current && draft[current.key] === option.value ? config.theme.primarySoft : config.theme.surface, borderBottomColor: config.theme.border }" :class="{ 'mz-selection__row--selected': current && draft[current.key] === option.value, 'mz-selection__row--disabled': disabled || config.disabled || current?.disabled || option.disabled }" role="radio" :aria-checked="current && draft[current.key] === option.value ? 'true' : 'false'" :aria-disabled="disabled || config.disabled || current?.disabled || option.disabled ? 'true' : undefined" :aria-label="option.label" :accessibility-label="option.label" @tap="select(option.value)"><MzText class="mz-selection__label" :style="{ color: current && draft[current.key] === option.value ? config.theme.primary : config.theme.text }">{{ option.label }}</MzText><MzText v-if="current && draft[current.key] === option.value" class="mz-selection__mark">✓</MzText></MzView>
    <MzText v-if="!menus.length" class="mz-selection__empty" :style="{ color: config.theme.textSecondary }">{{ config.messages.empty }}</MzText><template #hint>修改筛选后点击确认；取消保留原条件</template>
  </MzSelectionPanel>
</template>
