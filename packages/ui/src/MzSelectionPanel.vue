<script setup lang="ts">
import { MzView, MzText, MzButton, MzScroll } from '@mizar/ui-platform';
import { computed, useSlots } from '@mizar/vue';
import MzPopup from './MzPopup.vue';
import MzAnchoredPanel from './MzAnchoredPanel.vue';
import type { UiAnchorOptions } from './interactive-geometry.ts';
import { useUiConfig } from './ui-config.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import { useDesignPx } from './responsive.ts';
import { useWindowInfo } from './use-window-info.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<UiAnchorOptions & { open: boolean; title: string; itemCount?: number; initialScrollTop?: number; scrollKey?: string | number; confirmDisabled?: boolean; confirmText?: string; cancelText?: string; anchorId?: string; anchorRootId?: string; bottomInset?: number }>(), { itemCount: 6, initialScrollTop: 0, scrollKey: '', bottomInset: 0 });
const config = useUiConfig();
const windowInfo = useWindowInfo(), slots = useSlots();
const listHeight = computed(() => {
  const desired = designPx(Math.min(288, Math.max(80, props.itemCount * 48)));
  const window = windowInfo.value;
  // Keep the toolbar, hint and confirmation controls outside the scroller. A
  // folded/landscape viewport must shrink the list, not clip its last actions.
  const chrome = designPx(164 + (slots.heading ? 54 : 0));
  const inset = !props.anchorId && Number.isFinite(props.bottomInset) ? Math.max(0, props.bottomInset) : 0;
  const viewport = window ? Math.max(0, window.windowHeight - (window.safeAreaInsets?.top ?? 0) - (inset || (window.safeAreaInsets?.bottom ?? 0)) - designPx(24) - chrome) : desired;
  const anchored = props.anchorId && props.maxHeight !== undefined ? Math.max(0, props.maxHeight - chrome) : desired;
  return Math.min(desired, viewport, anchored);
});
const footerId = uiMeasureId('selection-footer');
const emit = defineEmits<{ confirm: []; cancel: []; unavailable: [error: unknown] }>();
</script>
<template>
  <component :is="anchorId ? MzAnchoredPanel : MzPopup" :model-value="open" :title="title" :show-close="false" :bottom-inset="anchorId ? undefined : bottomInset" :anchor-id="anchorId ?? ''" :anchor-root-id="anchorRootId" :footer-id="anchorId ? footerId : undefined" :placement="anchorId ? placement : undefined" :align="align" :gap="gap" :max-height="maxHeight" :panel-width="panelWidth" @close="emit('cancel')" @unavailable="emit('unavailable', $event)">
    <MzView class="mz-selection__heading"><slot name="heading" /></MzView>
    <MzScroll :key="scrollKey" class="mz-selection__list" :initial-scroll-top="initialScrollTop" :style="{ height: listHeight + 'px', flex: '0 1 auto' }"><MzView class="mz-selection__content"><slot /></MzView></MzScroll>
    <MzText class="mz-selection__hint" :style="{ color: config.theme.textSecondary }"><slot name="hint">选择后点击确认保存</slot></MzText>
    <MzView :id="footerId" class="mz-selection__footer">
      <MzButton class="mz-selection__cancel" variant="outline" :disabled="false" @tap="emit('cancel')">{{ cancelText ?? config.messages.cancel }}</MzButton>
      <MzButton class="mz-selection__confirm" :disabled="confirmDisabled || config.disabled" @tap="emit('confirm')">{{ confirmText ?? config.messages.confirm }}</MzButton>
    </MzView>
  </component>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-selection__heading { display: flex; flex-direction: column; flex-shrink: 0; }
.mz-selection__list { min-height: 0; max-height: 576rpx; border-radius: 24rpx; background-color: theme.$color-surface; box-sizing: border-box; }
.mz-selection__content { display: flex; flex-direction: column; flex-shrink: 0; width: 100%; }
.mz-selection__row { display: flex; flex-direction: row; align-items: center; flex-shrink: 0; min-height: 96rpx; padding: 22rpx 28rpx; border-radius: 20rpx; box-sizing: border-box; }
.mz-selection__label { flex: 1; min-width: 0; font-size: 28rpx; line-height: 44rpx; color: theme.$color-text; }
.mz-selection__mark { flex-shrink: 0; margin-left: 16rpx; color: theme.$color-primary; font-size: 32rpx; line-height: 48rpx; }
.mz-selection__row--selected { background-color: theme.$color-primary-soft; }
.mz-selection__row--selected .mz-selection__label { color: theme.$color-primary; font-weight: 600; }
.mz-selection__row--disabled { opacity: .4; }
.mz-selection__empty { flex-shrink: 0; padding: 52rpx 24rpx; color: theme.$color-text-secondary; font-size: 28rpx; line-height: 48rpx; text-align: center; }
.mz-selection__hint { flex-shrink: 0; margin-top: 16rpx; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.mz-selection__footer { display: flex; flex-direction: row; flex-shrink: 0; margin-top: 24rpx; }
.mz-selection__cancel { width: 0; flex: 1; margin-right: 20rpx; background-color: theme.$color-surface; border-color: theme.$color-border; }
.mz-selection__confirm { width: 0; flex: 1; }
.mz-selection__tabs { display: flex; flex-direction: row; flex-wrap: nowrap; margin-bottom: 24rpx; background-color: theme.$color-surface; }
.mz-selection__tab { display: flex; align-items: center; justify-content: center; flex: 1; min-width: 0; min-height: 88rpx; padding: 16rpx 12rpx; border-bottom: 4rpx solid transparent; box-sizing: border-box; }
.mz-selection__tab-text { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; text-align: center; }
.mz-selection__tab--active { border-bottom-color: theme.$color-primary; }
.mz-selection__tab--active .mz-selection__tab-text { color: theme.$color-primary; font-weight: 600; }
.mz-selection__summary { margin-bottom: 16rpx; color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; }
</style>
