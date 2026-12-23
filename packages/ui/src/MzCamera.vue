<script setup lang="ts">
import { computed, onHide, onUnload, onUnmounted, shallowRef, watch } from '@mizar/vue';
import { MzView, MzText, MzCameraControl } from '@mizar/ui-platform';
import { bindCameraView } from '../../core/src/camera-binding.ts';
import type { CameraViewSnapshot } from '../../core/src/camera.ts';
import { MizarError, mz } from '@mizar/core';
import type { CameraState } from '@mizar/core';
const props = withDefaults(defineProps<{ cameraId: string; height?: number; label?: string }>(), { label: '相机预览' });
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const height = computed(() => props.height === undefined ? designPx(220) : Number.isFinite(props.height) ? Math.max(100, Math.min(1024, props.height)) : 220);
const emit = defineEmits<{ change: [value: CameraState]; error: [error: MizarError] }>();
const state = shallowRef<CameraViewSnapshot>({ state: 'idle' });
const binding = mz.getCapabilities().modules?.camera === false ? undefined : bindCameraView(props.cameraId, value => { state.value = value; emit('change', value.state); if (value.error) emit('error', value.error); });
const labels: Record<CameraState, string> = { idle: '点击启动后才访问相机', starting: '正在打开相机…', previewing: '预览中 · 画面仅在本机', capturing: '正在处理影像…', recording: '录像中 · 影像仅在本机', stopping: '正在关闭相机…', error: '相机未完成，请停止后重试' };
const stop = () => { void binding?.stop().catch(() => {}); };
const unbind = () => binding?.unbind();
watch(() => props.cameraId, () => { unbind(); emit('error', new MizarError('INVALID_ARGUMENT', 'cameraId is immutable; remount MzCamera with a new key')); });
onHide(stop); onUnload(unbind); onUnmounted(unbind);
</script>
<template><MzView class="mz-camera" data-test="embedded-camera"><MzCameraControl v-if="binding" :view-id="binding.viewId" class="mz-camera__surface" :style="{ height: height + 'px' }" :aria-label="label" :accessibility-label="label" @state="binding.observe" /><MzText class="mz-camera__status" role="status">{{ binding ? labels[state.state] : '本构建未启用相机模块' }}</MzText></MzView></template>
<style lang="scss">@use './theme' as theme;
.mz-camera { display: flex; flex-direction: column; min-width: 0; width: 100%; }
.mz-camera__surface { display: flex; width: 100%; min-width: 0; background: #161B25; border-radius: 32rpx; overflow: hidden; }
.mz-camera__status { font-size: 24rpx; color: theme.$color-text-secondary; line-height: 40rpx; margin-top: 16rpx; }
</style>
