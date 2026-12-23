<script setup lang="ts">
import { computed, createPageContext, onBeforeUnmount, onMounted, providePageContext, shallowRef, watch } from '@mizar/vue';
import { MzView, MzText, MzButton, MzImage, MzScroll } from '@mizar/ui-platform';
import MzSafeArea from './MzSafeArea.vue';
import { useWindowInfo } from './use-window-info.ts';
import { getLaunchScreenLayout } from './launch-screen-layout.ts';
import { windowTopBarRegion } from './pane-layout.ts';
import { renderStyle } from './render-style.ts';
import type { OverlaySnapshot } from './overlays.ts';
const props = defineProps<{ screen: NonNullable<OverlaySnapshot['launch']> }>();
const emit = defineEmits<{ close: [reason: 'skip' | 'action', id: number]; ready: [id: number]; pending: [id: number] }>();
// The app-global overlay is a sibling of routes, not a child of their lifecycle.
// Give safe-area observers and the scroll owner their own mounted lifetime;
// navigating away from a route must not hide or dispose this surface.
const context = createPageContext({ key: `mizar:launch:${props.screen.id}`, path: '__mizar_launch_overlay__' });
providePageContext(context);
// Presentation is fixed for this lease. Content mode already has one window
// observer in MzSafeArea; image mode owns it here so the backdrop stays unpadded.
const windowInfo = props.screen.presentation === 'image' ? useWindowInfo(context) : { value: null };
const layout = computed(() => getLaunchScreenLayout({ width: windowInfo.value?.windowWidth, height: windowInfo.value?.windowHeight, brandFallback: props.screen.brandFallback, logo: props.screen.logo }));
const label = computed(() => props.screen.title || '启动展示');
const skipLabel = computed(() => `${props.screen.skipText || '跳过'}${props.screen.skipRemaining > 0 ? ` ${Math.ceil(props.screen.skipRemaining / 1000)}s` : ''}`);
const imageStyle = computed(() => renderStyle({ backgroundColor: layout.value.showLogo ? '#ffffff' : props.screen.backgroundColor || '#ffffff' }));
const logoStyle = computed(() => renderStyle({ width: layout.value.logoSize, height: layout.value.logoSize }));
const imageControlsStyle = computed(() => renderStyle({ paddingTop: windowInfo.value?.safeAreaInsets?.top ?? 0, paddingRight: windowInfo.value?.safeAreaInsets?.right ?? 0, paddingBottom: windowInfo.value?.safeAreaInsets?.bottom ?? 0, paddingLeft: windowInfo.value?.safeAreaInsets?.left ?? 0 }));
// 仅移动“跳过”：底部文案及动作仍用整窗安全区，海报仍铺满屏幕。
const skipTarget = { width: 92, height: 44 } as const;
const skipToolbarStyle = computed(() => {
  const win = windowInfo.value, row = windowTopBarRegion(win);
  if (!win || !row) return;
  const width = win.windowWidth - row.left - row.right;
  if (width < skipTarget.width || row.extent < skipTarget.height) return;
  return renderStyle({ position: 'absolute', top: row.top, left: row.left, width, height: row.extent,
    padding: 0, alignItems: 'center' });
});
const measuredSkipStyle = renderStyle({ ...skipTarget, minHeight: skipTarget.height });
// An image receipt belongs to both this lease and this asset generation. Keyed
// nodes ensure an old source/orientation event keeps its old guarded closure.
const assetSource = computed(() => props.screen.presentation === 'image' && layout.value.showLogo ? props.screen.logo : props.screen.image);
const assetIdentity = computed(() => JSON.stringify([props.screen.id, props.screen.presentation, props.screen.image, props.screen.logo, props.screen.brandFallback, layout.value.showLogo]));
let mounted = false, disposed = false, generation = 0, loaded = false, signalled = false;
let readyTimer: ReturnType<typeof setTimeout> | undefined;
const assetReceipt = shallowRef({ key: '', complete: () => {} });
function clearReadyTimer() { if (readyTimer !== undefined) clearTimeout(readyTimer); readyTimer = undefined; }
function markReady(version: number) {
  if (disposed || !mounted || version !== generation || signalled) return;
  signalled = true; clearReadyTimer(); emit('ready', props.screen.id);
}
function waitForAsset() {
  if (!assetSource.value || loaded) { markReady(generation); return; }
  const version = generation;
  // Local native image receipts may be lost. This bounded UI-readiness fallback
  // is not native-frame proof, and does not start the presentation clock.
  readyTimer = setTimeout(() => markReady(version), 1500);
}
watch(assetIdentity, () => {
  clearReadyTimer(); const version = ++generation; loaded = false; signalled = false;
  assetReceipt.value = { key: `${props.screen.id}:${version}`, complete: () => {
    if (disposed || version !== generation) return;
    loaded = true; markReady(version);
  } };
  if (mounted) { emit('pending', props.screen.id); waitForAsset(); }
}, { immediate: true, flush: 'sync' });
onMounted(() => { mounted = true; emit('pending', props.screen.id); waitForAsset(); });
context.emit('load');
context.emit('show');
onBeforeUnmount(() => { disposed = true; clearReadyTimer(); context.emit('hide'); context.emit('unload'); });
</script>
<template>
  <MzView v-if="screen.presentation === 'image'" class="mz-launch-screen mz-launch-screen--image" :class="{ 'mz-launch-screen--logo': layout.showLogo }" :style="imageStyle" role="dialog" aria-modal="true" :aria-label="label" :accessibility-label="label">
    <MzView class="mz-launch-screen__backdrop">
      <MzImage v-if="layout.showLogo" :key="assetReceipt.key" :src="screen.logo || ''" :alt="label" mode="aspectFit" class="mz-launch-screen__logo" :style="logoStyle" @load="assetReceipt.complete" @error="assetReceipt.complete" />
      <MzImage v-else-if="screen.image" :key="assetReceipt.key" :src="screen.image" :alt="label" :mode="layout.imageMode" class="mz-launch-screen__poster" @load="assetReceipt.complete" @error="assetReceipt.complete" />
    </MzView>
    <MzView class="mz-launch-screen__image-controls" :style="imageControlsStyle">
      <MzView class="mz-launch-screen__toolbar" :style="skipToolbarStyle"><MzButton class="mz-launch-screen__skip" :style="skipToolbarStyle ? measuredSkipStyle : undefined" variant="outline" :disabled="screen.skipRemaining > 0" @tap="emit('close', 'skip', screen.id)">{{ skipLabel }}</MzButton></MzView>
      <MzView class="mz-launch-screen__image-spacer" />
      <MzView v-if="screen.title || screen.description || screen.actionText" class="mz-launch-screen__image-copy" :class="{ 'mz-glass-passive': !layout.showLogo }">
        <MzText v-if="screen.title" class="mz-launch-screen__image-title">{{ screen.title }}</MzText>
        <MzText v-if="screen.description" class="mz-launch-screen__image-description">{{ screen.description }}</MzText>
        <MzButton v-if="screen.actionText" class="mz-launch-screen__action" @tap="emit('close', 'action', screen.id)">{{ screen.actionText }}</MzButton>
        <MzText class="mz-launch-screen__image-remaining">{{ Math.ceil(screen.remaining / 1000) }} 秒后关闭</MzText>
      </MzView>
    </MzView>
  </MzView>
  <MzSafeArea v-else class="mz-launch-screen" role="dialog" aria-modal="true" :aria-label="label" :accessibility-label="label">
    <MzView class="mz-launch-screen__toolbar"><MzButton class="mz-launch-screen__skip" variant="outline" :disabled="screen.skipRemaining > 0" @tap="emit('close', 'skip', screen.id)">{{ skipLabel }}</MzButton></MzView>
    <MzScroll class="mz-launch-screen__scroll"><MzView class="mz-launch-screen__content">
      <MzView v-if="screen.image" class="mz-launch-screen__art"><MzImage :key="assetReceipt.key" :src="screen.image" :alt="screen.title" mode="aspectFit" class="mz-launch-screen__image" @load="assetReceipt.complete" @error="assetReceipt.complete" /></MzView>
      <MzText class="mz-launch-screen__title">{{ screen.title }}</MzText>
      <MzText v-if="screen.description" class="mz-launch-screen__description">{{ screen.description }}</MzText>
      <MzButton v-if="screen.actionText" class="mz-launch-screen__action" @tap="emit('close', 'action', screen.id)">{{ screen.actionText }}</MzButton>
      <MzText class="mz-launch-screen__remaining">{{ Math.ceil(screen.remaining / 1000) }} 秒后关闭</MzText>
    </MzView></MzScroll>
  </MzSafeArea>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-launch-screen { position: fixed; top: 0; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; min-height: 0; background-color: theme.$color-surface; z-index: 950;
  &--image { overflow: hidden; }
  &__backdrop { position: absolute; top: 0; left: 0; right: 0; bottom: 0; display: flex; align-items: center; justify-content: center; }
  &__poster { width: 100%; height: 100%; }
  &__logo { flex-shrink: 0; }
  &__image-controls { position: absolute; top: 0; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; min-height: 0; box-sizing: border-box; }
  &__image-spacer { flex: 1; min-height: 0; }
  &__image-copy { display: flex; flex-direction: column; align-items: center; align-self: center; width: 88%; max-width: 480px /* mz-rpx: physical maximum */; padding: 24rpx 32rpx; margin-bottom: 24rpx; box-sizing: border-box; background-color: rgba(0, 0, 0, .55); border-radius: 28rpx; }
  &__image-title { color: #ffffff; font-size: 40rpx; line-height: 56rpx; font-weight: 700; text-align: center; }
  &__image-description { color: #ffffff; font-size: 26rpx; line-height: 40rpx; text-align: center; margin-top: 12rpx; }
  &__image-remaining { color: #ffffff; font-size: 24rpx; line-height: 36rpx; margin-top: 12rpx; }
  &--logo &__image-copy { background-color: transparent; }
  &--logo &__image-title { color: theme.$color-text; }
  &--logo &__image-description, &--logo &__image-remaining { color: theme.$color-text-secondary; }
}
.mz-launch-screen__toolbar { display: flex; flex-direction: row; justify-content: flex-start; width: 100%; box-sizing: border-box; padding: 16rpx 32rpx; flex-shrink: 0; }
.mz-launch-screen__skip { width: 184rpx; min-height: 88rpx; }
.mz-launch-screen__scroll { flex: 1; height: 0; min-height: 0; width: 100%; }
.mz-launch-screen__content { display: flex; flex-direction: column; align-items: center; justify-content: center; align-self: center; width: 100%; max-width: 480px /* mz-rpx: physical maximum */; min-height: 100%; padding: 24rpx 48rpx 40rpx; box-sizing: border-box; }
.mz-launch-screen__art { display: flex; width: 100%; height: 360rpx; flex-shrink: 0; }
.mz-launch-screen__image { width: 100%; height: 100%; }
.mz-launch-screen__title { color: theme.$color-text; font-size: 48rpx; line-height: 68rpx; font-weight: 700; text-align: center; margin-top: 24rpx; flex-shrink: 0; }
.mz-launch-screen__description { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 44rpx; text-align: center; margin-top: 20rpx; flex-shrink: 0; }
.mz-launch-screen__action { margin-top: 40rpx; max-width: 300px /* mz-rpx: physical maximum */; flex-shrink: 0; }
.mz-launch-screen__remaining { margin-top: 24rpx; color: theme.$color-text-muted; font-size: 24rpx; line-height: 40rpx; flex-shrink: 0; }
</style>
