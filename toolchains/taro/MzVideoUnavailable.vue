<script setup lang="ts">
// This exact Taro-only alias is the unavailable owned App player surface, not
// WeChat's separate video element. Never bind an OS player or claim readiness.
import { onMounted, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { MizarError } from '../../packages/core/src/errors.ts';
import type { VideoViewSnapshot } from '../../packages/core/src/video-player.ts';
const props = withDefaults(defineProps<{ videoId: string; height?: number; controls?: boolean; label?: string }>(), { height: 220, controls: true, label: '视频播放器' });
const emit = defineEmits<{ ready: []; change: [value: VideoViewSnapshot]; error: [error: MizarError] }>();
const report = (changed = false) => {
  const invalid = changed || typeof props.videoId !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(props.videoId);
  const error = new MizarError(invalid ? 'INVALID_ARGUMENT' : 'UNSUPPORTED', invalid ? 'videoId must be valid and immutable' : '此播放器是 App 能力，当前小程序未接入');
  emit('change', { ready: false, error }); emit('error', error);
};
onMounted(() => report()); watch(() => props.videoId, () => report(true));
</script>
<template><MzView class="mz-video-unavailable" data-test="embedded-video" :style="{ height: (Number.isFinite(height) ? Math.max(100, Math.min(1024, height)) : 220) + 'px' }" :aria-label="label" :accessibility-label="label"><MzText class="mz-video-unavailable__title">{{ label }}</MzText><MzText class="mz-video-unavailable__hint">App 视频能力 · 此端暂未接入</MzText></MzView></template>
<style lang="scss">
.mz-video-unavailable { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; min-width: 0; border-radius: 14px; overflow: hidden; background: #121721; }
.mz-video-unavailable__title { color: #fff; font-size: 14px; }
.mz-video-unavailable__hint { color: #adb4c1; font-size: 12px; margin-top: 8px; }
</style>
