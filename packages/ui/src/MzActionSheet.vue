<script setup lang="ts">
import { computed, watch } from '@mizar/vue';
import { MzView, MzText, MzButton, MzScroll } from '@mizar/ui-platform';
import MzPopup from './MzPopup.vue';
import { canSelectAction } from './action-sheet.ts';
import type { MzActionSheetItem } from './action-sheet.ts';
import { useDesignPx } from './responsive.ts';
import { useWindowInfo } from './use-window-info.ts';
import { useOverlayKeyboardInset } from './keyboard-context.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<{ modelValue: boolean; actions: MzActionSheetItem[]; title?: string; cancelText?: string; scope?: 'page' | 'application' }>(), { title: '', cancelText: '取消', scope: 'page' });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; select: [item: MzActionSheetItem]; cancel: [] }>();
const windowInfo = useWindowInfo(), keyboardInset = useOverlayKeyboardInset();
const listHeight = computed(() => {
  const desired = designPx(Math.min(360, props.actions.reduce((height, item) => height + (item.description ? 80 : 58), 0)));
  const window = windowInfo.value;
  if (!window) return desired;
  const keyboard = props.scope === 'application' ? keyboardInset.value : 0;
  const safeBottom = keyboard ? 0 : window.safeAreaInsets?.bottom ?? 0;
  const chrome = designPx(104 + (props.title ? 52 : 0));
  return Math.min(desired, Math.max(0, window.windowHeight - keyboard - (window.safeAreaInsets?.top ?? 0) - safeBottom - chrome));
});
let settling = false;
watch(() => props.modelValue, open => { if (open) settling = false; });
function select(item: MzActionSheetItem) { if (settling || !props.actions.includes(item) || !canSelectAction(item, props.modelValue)) return; settling = true; emit('update:modelValue', false); emit('select', item); }
function cancel() { if (settling || !props.modelValue) return; settling = true; emit('update:modelValue', false); emit('cancel'); }
</script>
<template><MzPopup :model-value="modelValue" :title="title" :show-close="false" :scope="scope" @close="cancel"><MzScroll class="mz-action-sheet__list" :style="{ height: listHeight + 'px', flex: '0 1 auto' }"><MzView class="mz-action-sheet__content"><MzView v-for="item in actions" :key="item.value" class="mz-action-sheet__item" :class="{ 'mz-action-sheet__item--disabled': item.disabled, 'mz-action-sheet__item--destructive': item.destructive }" role="button" :aria-disabled="item.disabled ? 'true' : undefined" :accessibility-label="item.label" @tap="select(item)"><MzText class="mz-action-sheet__label">{{ item.label }}</MzText><MzText v-if="item.description" class="mz-action-sheet__description">{{ item.description }}</MzText></MzView></MzView></MzScroll><MzButton variant="outline" class="mz-action-sheet__cancel" @tap="cancel">{{ cancelText }}</MzButton></MzPopup></template>
<style lang="scss">
@use './theme' as theme;
.mz-action-sheet__list { flex: 0 1 auto; min-height: 0; max-height: 720rpx; border-radius: 24rpx; overflow: hidden; }
.mz-action-sheet__content { display: flex; flex-direction: column; flex-shrink: 0; width: 100%; }
.mz-action-sheet__item { display: flex; flex-direction: column; align-items: center; justify-content: center; flex-shrink: 0; min-height: 116rpx; padding: 24rpx; border-radius: 24rpx; box-sizing: border-box; background-color: theme.$color-surface; }
.mz-action-sheet__label { color: theme.$color-text; font-size: 32rpx; line-height: 50rpx; text-align: center; }
.mz-action-sheet__description { margin-top: 6rpx; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; text-align: center; }
.mz-action-sheet__item--destructive .mz-action-sheet__label { color: theme.$color-danger; }
.mz-action-sheet__item--disabled { opacity: .4; }
.mz-action-sheet__cancel { flex-shrink: 0; }
</style>
