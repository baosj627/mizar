<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzSwipeControl } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { swipeActions, swipeActionWidth } from './swipe-action.ts';
import type { MzSwipeActionItem, MzSwipeActionProps } from './swipe-action.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<MzSwipeActionProps>(), { modelValue: false, actions: () => [], closeOnAction: true, showToggle: true, label: '行操作' });
const emit = defineEmits<{ 'update:modelValue': [open: boolean]; open: []; close: []; action: [action: MzSwipeActionItem, index: number]; contentTap: [] }>();
const actions = computed(() => swipeActions(props.actions)); const open = computed(() => !!props.modelValue && actions.value.length > 0);
const width = computed(() => props.actionWidth === undefined ? designPx(76) : swipeActionWidth(props.actionWidth));
const height = computed(() => props.height === undefined ? designPx(64) : boundedInteger(props.height, 64, 44, 400));
function change(value: boolean) { if (props.disabled || !actions.value.length || value === open.value) return; emit('update:modelValue', value); if (value) emit('open'); else emit('close'); }
function action(value: string | number) { const index = actions.value.findIndex(item => item.value === value); const item = actions.value[index]; if (props.disabled || !open.value || !item || item.disabled) return; emit('action', item, index); if (props.closeOnAction) change(false); }
function contentTap() { if (props.disabled) return; if (open.value) change(false); else emit('contentTap'); }
defineExpose({ open: () => change(true), close: () => change(false) });
</script>
<template><MzView class="mz-swipe-action"><MzSwipeControl :open="open" :width="width * actions.length" :height="height" :disabled="!!disabled || !actions.length" @change="change" @content-tap="contentTap"><template #default><slot /></template><template #actions><MzView v-for="item in actions" :key="item.value" class="mz-swipe-action__action" :class="['mz-swipe-action__action--' + (item.tone || 'primary'), { 'mz-swipe-action__action--disabled': disabled || item.disabled }]" :style="{ width: width + 'px' }" role="button" :aria-label="item.label" :accessibility-label="item.label" :aria-hidden="open ? undefined : 'true'" :accessibility-element="open" :aria-disabled="disabled || item.disabled ? 'true' : undefined" @tap="action(item.value)"><MzText class="mz-swipe-action__label">{{ item.label }}</MzText></MzView></template></MzSwipeControl><MzView v-if="showToggle && actions.length" class="mz-swipe-action__toggle" role="button" :aria-label="label + (open ? '，收起' : '，展开')" :accessibility-label="label + (open ? '，收起' : '，展开')" :aria-expanded="open ? 'true' : 'false'" :aria-disabled="disabled ? 'true' : undefined" @tap="change(!open)"><MzText class="mz-swipe-action__toggle-label">{{ open ? '收起操作' : '展开操作' }}</MzText></MzView></MzView></template>
<style lang="scss">@use './theme' as theme;.mz-swipe-action { width: 100%; display: flex; flex-direction: column; min-width: 0; }.mz-swipe-action__action { display: flex; flex-shrink: 0; height: 100%; align-items: center; justify-content: center; padding: 12rpx; box-sizing: border-box; background-color: theme.$color-primary; }.mz-swipe-action__action--danger { background-color: theme.$color-danger; }.mz-swipe-action__action--neutral { background-color: theme.$color-text-secondary; }.mz-swipe-action__action--disabled { opacity: .45; }.mz-swipe-action__label { color: theme.$color-on-primary; font-size: 28rpx; line-height: 40rpx; text-align: center; }.mz-swipe-action__toggle { min-height: 88rpx; display: flex; align-items: center; justify-content: flex-end; }.mz-swipe-action__toggle-label { color: theme.$color-primary; font-size: 26rpx; line-height: 40rpx; }</style>
