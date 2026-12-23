<script setup lang="ts">
const props = withDefaults(defineProps<{
  primaryLabel: string;
  directory?: boolean;
  busy?: boolean;
  favorite?: boolean;
  favoriteBusy?: boolean;
}>(), { directory: false, busy: false, favorite: false, favoriteBusy: false });
const emit = defineEmits<{ primary: []; favorite: [] }>();
function tapPrimary() { if (!props.busy) emit('primary'); }
function tapFavorite() { if (!props.favoriteBusy) emit('favorite'); }
</script>

<template>
  <MzView class="demo-page-actions" :class="{ 'demo-page-actions--directory': directory }">
    <MzView v-if="directory" class="detail-actions__primary demo-page-actions__directory" :class="{ 'demo-page-actions__control--disabled': busy }" role="button" :aria-label="primaryLabel" :aria-disabled="busy ? 'true' : undefined" :accessibility-element="true" accessibility-trait="button" :accessibility-label="primaryLabel" @tap="tapPrimary">
      <MzIcon name="arrow-left" size="36rpx" color="var(--mz-color-text-secondary, #666B75)" />
      <MzText class="demo-page-actions__directory-label">{{ primaryLabel }}</MzText>
    </MzView>
    <MzButton v-else class="detail-actions__primary demo-page-actions__run" :disabled="busy" :loading="busy" :accessibility-label="primaryLabel" @tap="tapPrimary">{{ primaryLabel }}</MzButton>
    <MzView class="demo-page-actions__spacer" :accessibility-element="false" />
    <MzView class="detail-actions__secondary demo-page-actions__favorite" :class="{ 'demo-page-actions__favorite--selected': favorite, 'demo-page-actions__control--disabled': favoriteBusy }" role="button" :aria-label="favorite ? '已收藏' : '收藏'" :aria-pressed="favorite ? 'true' : 'false'" :aria-disabled="favoriteBusy ? 'true' : undefined" :aria-busy="favoriteBusy ? 'true' : undefined" :accessibility-element="true" accessibility-trait="button" :accessibility-label="favorite ? '已收藏' : '收藏'" @tap="tapFavorite">
      <MzIcon :name="favorite ? 'font:star-fill' : 'font:star'" size="36rpx" :color="favorite ? 'var(--mz-color-primary, #D83A48)' : 'var(--mz-color-text-secondary, #666B75)'" />
      <MzText class="demo-page-actions__favorite-label" :class="{ 'demo-page-actions__favorite-label--selected': favorite }">{{ favorite ? '已收藏' : '收藏' }}</MzText>
    </MzView>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
.demo-page-actions { display: flex; flex-direction: row; align-items: center; width: 100%; min-width: 0; }
.demo-page-actions__directory { display: flex; flex-direction: row; align-items: center; justify-content: center; min-width: 0; min-height: 88rpx; padding: 0 24rpx; border-radius: 24rpx; background-color: theme.$color-surface-muted; box-sizing: border-box; flex-shrink: 0; }
.demo-page-actions__directory-label { margin-left: 10rpx; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 40rpx; white-space: nowrap; }
.demo-page-actions__run.mz-button { flex: 1; flex-basis: 0; width: 0; min-width: 0; min-height: 88rpx; padding: 20rpx 24rpx; border-radius: 24rpx; }
.demo-page-actions__run .mz-button__label { font-size: 28rpx; line-height: 44rpx; }
.demo-page-actions__spacer { flex-shrink: 0; width: 24rpx; }
.demo-page-actions--directory .demo-page-actions__spacer { flex: 1; min-width: 16rpx; }
.demo-page-actions__favorite { display: flex; flex-direction: row; align-items: center; justify-content: center; min-width: 160rpx; min-height: 88rpx; flex-shrink: 0; padding: 0 20rpx; border-radius: 24rpx; box-sizing: border-box; }
.demo-page-actions__favorite--selected { background-color: theme.$color-primary-soft; }
.demo-page-actions__favorite-label { margin-left: 10rpx; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 40rpx; white-space: nowrap; }
.demo-page-actions__favorite-label--selected { color: theme.$color-primary; font-weight: 600; }
.demo-page-actions__control--disabled { opacity: .45; }
</style>
