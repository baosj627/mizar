<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText, MzImage, MzButton, MzScroll } from '@mizar/ui-platform';
import MzRootPortal from './MzRootPortal.vue';
import MzPopup from './MzPopup.vue';
import UiGlyph from './UiGlyph.vue';
import type { MzFontIconName } from './font-icons.ts';
import { shareRows } from './feedback-display.ts';
import type { MzShareSheetOptions, MzShareSheetOption } from './feedback-display.ts';
import { useUiConfig } from './ui-config.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<{ modelValue: boolean; options?: MzShareSheetOptions; title?: string; description?: string; cancelText?: string; closeOnSelect?: boolean }>(), { options: () => [], title: '分享', description: '', cancelText: '取消', closeOnSelect: false });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; select: [option: MzShareSheetOption, index: number]; cancel: []; close: [reason: string]; unavailable: [error: unknown] }>();
const rows = computed(() => shareRows(props.options)); const config = useUiConfig();
const icons: Record<string, MzFontIconName> = { wechat: 'chat', weibo: 'share', link: 'share', qrcode: 'scan', poster: 'photo', qq: 'account', 'wechat-moments': 'share', 'weapp-qrcode': 'scan' };
function close(reason: string) { if (!props.modelValue) return; emit('update:modelValue', false); emit('close', reason); }
function select(option: MzShareSheetOption, row: number, index: number) { if (!props.modelValue || option.disabled || config.value.disabled) return; emit('select', option, rows.value.slice(0, row).reduce((sum, values) => sum + values.length, 0) + index); if (props.closeOnSelect) close('select'); }
function cancel() { if (!props.modelValue) return; close('cancel'); emit('cancel'); }
</script>
<template><MzRootPortal :model-value="modelValue" @close="close('page-hide')" @unavailable="emit('unavailable', $event)"><MzPopup :model-value="modelValue" :title="title" :show-close="false" @close="close($event)"><slot name="description"><MzText v-if="description" class="mz-share-sheet__description" :style="{ color: config.theme.textSecondary }">{{ description }}</MzText></slot><MzScroll class="mz-share-sheet__scroll" :style="{ height: designPx(Math.min(320, rows.length * 120)) + 'px' }"><MzView v-for="(row, rowIndex) in rows" :key="rowIndex" class="mz-share-sheet__row"><MzView v-for="(option, index) in row" :key="index" class="mz-share-sheet__option" :class="{ 'mz-share-sheet__option--disabled': option.disabled }" role="button" :aria-label="option.name" :aria-disabled="option.disabled ? 'true' : undefined" @tap="select(option, rowIndex, index)"><slot name="icon" :option="option"><MzImage v-if="option.icon && option.icon.includes('/')" :src="option.icon" class="mz-share-sheet__icon" :alt="option.name" /><MzView v-else class="mz-share-sheet__icon" :style="{ backgroundColor: config.theme.primarySoft }"><UiGlyph :name="icons[option.icon || ''] || 'share'" :style="{ color: config.theme.primary, fontSize: '48rpx' }" /></MzView></slot><MzText class="mz-share-sheet__name" :style="{ color: config.theme.text }">{{ option.name }}</MzText><MzText v-if="option.description" class="mz-share-sheet__hint" :style="{ color: config.theme.textSecondary }">{{ option.description }}</MzText></MzView></MzView></MzScroll><MzButton v-if="cancelText" class="mz-share-sheet__cancel" variant="text" @tap="cancel"><slot name="cancel">{{ cancelText }}</slot></MzButton></MzPopup></MzRootPortal></template>
<style lang="scss">.mz-share-sheet__description { text-align: center; font-size: 26rpx; line-height: 40rpx; margin-bottom: 32rpx; }.mz-share-sheet__scroll { flex: 0 1 auto; min-height: 0; }.mz-share-sheet__row { display: flex; flex-direction: row; flex-wrap: wrap; padding: 16rpx 0; }.mz-share-sheet__option { display: flex; flex-direction: column; align-items: center; width: 25%; padding: 16rpx 4rpx; box-sizing: border-box; }.mz-share-sheet__icon { width: 96rpx; height: 96rpx; border-radius: 28rpx; display: flex; align-items: center; justify-content: center; }.mz-share-sheet__name { font-size: 24rpx; line-height: 40rpx; margin-top: 14rpx; }.mz-share-sheet__hint { font-size: 20rpx; line-height: 32rpx; }.mz-share-sheet__option--disabled { opacity: .4; }.mz-share-sheet__cancel { margin-top: 24rpx; }</style>
