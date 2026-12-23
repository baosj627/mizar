<script setup lang="ts">
import { computed, onHide, onShow, onUnload, onUnmounted, shallowRef, watch } from '@mizar/vue';
import { MzView, MzText, MzVideoControl } from '@mizar/ui-platform';
// #ifdef APP || H5
import { MzImage } from '@mizar/ui-platform';
import VideoChrome from './VideoChrome.vue';
// #endif
import { bindVideoView } from '../../core/src/video-binding.ts';
import { MizarError, mz } from '@mizar/core';
import type { VideoPlayerContext, VideoViewSnapshot } from '../../core/src/video-player.ts';
import { useDesignPx } from './responsive.ts';
const props = withDefaults(defineProps<{ videoId?: string; src?: string; poster?: string; title?: string; autoplay?: boolean; controls?: boolean; controlsMode?: 'auto' | 'custom'; muted?: boolean; loop?: boolean; objectFit?: 'contain' | 'cover' | 'fill'; pageActive?: boolean; height?: number | string; label?: string }>(), { autoplay: false, controls: true, controlsMode: 'auto', muted: false, loop: false, objectFit: 'contain', pageActive: true, label: '视频播放器' });
const designPx = useDesignPx();
const height = computed(() => typeof props.height === 'string' && /^\d+(?:\.\d+)?(?:px|rpx|%|vh|vw)$/.test(props.height) ? props.height : (props.height === undefined ? designPx(220) : typeof props.height === 'number' && Number.isFinite(props.height) ? Math.max(100, Math.min(1024, props.height)) : designPx(220)) + 'px');
const fill = computed(() => typeof props.height === 'string');
const surfaceStyle = computed(() => ({ height: fill.value ? '0px' : height.value, ...(fill.value ? { flex: '1 1 0' } : {}) }));
const builtInControls = computed(() => typeof __MIZAR_TARGET__ !== 'undefined' && (__MIZAR_TARGET__ === 'taro' || __MIZAR_TARGET__ === 'web' && props.controlsMode !== 'custom'));
const emit = defineEmits<{ ready: []; change: [value: VideoViewSnapshot]; play: []; pause: []; ended: []; timeupdate: [value: { currentTime: number; duration: number }]; fullscreenchange: [value: { fullScreen: boolean }]; error: [error: MizarError] }>();
const state = shallowRef<VideoViewSnapshot>({ ready: false }), mounted = shallowRef(false), visible = shallowRef(true);
const loading = shallowRef(false), playbackError = shallowRef('');
const fullscreenAvailable = shallowRef(mz.getVideoCapabilities().embeddedFullscreen === true);
let previousState: VideoViewSnapshot | undefined, context: VideoPlayerContext | undefined, generation = 0, retired = false, hadSource = false;
let work = Promise.resolve(), poll: ReturnType<typeof setInterval> | undefined;
const binding = mz.getCapabilities().modules?.videoPlayer === false ? undefined : bindVideoView(props.videoId, value => {
  if (value.mounted !== undefined) mounted.value = value.mounted;
  const previous = previousState; previousState = value; state.value = value; emit('change', value);
  if (value.ready) { loading.value = false; playbackError.value = ''; }
  if (value.error && !value.ready && value.error.code !== 'CANCELLED') { loading.value = false; playbackError.value = errorLabel(value.error); }
  if (value.mounted && !props.src || value.ready && !previous?.ready && props.src) emit('ready');
  if (value.state && value.state.state !== previous?.state?.state) {
    if (value.state.state === 'playing') emit('play'); else if (value.state.state === 'ended') emit('ended'); else if (previous?.state) emit('pause');
  }
  if (value.state && (value.event === 'timeupdate' || previous?.state && previous.state.currentTime !== value.state.currentTime)) emit('timeupdate', { currentTime: value.state.currentTime, duration: value.state.duration });
  if (value.event === 'fullscreenchange' && value.fullscreen !== undefined) emit('fullscreenchange', { fullScreen: value.fullscreen });
  if (value.error) emit('error', value.error);
});
const command = async (name: Parameters<NonNullable<typeof binding>['command']>[0], value?: number | boolean | string) => { if (!binding) throw new MizarError('UNSUPPORTED', 'Video playback module is disabled'); await binding.command(name, value); };
function report(error: unknown) { if (!retired) emit('error', error instanceof MizarError ? error : new MizarError('MEDIA_ERROR', 'Video operation did not complete')); }
function errorLabel(error: unknown) {
  return error instanceof MizarError && error.code === 'UNSUPPORTED' ? '当前环境暂不支持播放此视频'
    : error instanceof MizarError && error.code === 'NETWORK_ERROR' ? '视频加载失败，请检查网络'
      : '视频暂时无法播放';
}
async function control(name: 'play' | 'pause' | 'seek' | 'rate' | 'muted' | 'fullscreen' | 'exitFullscreen', value?: number | boolean) {
  try { await command(name, value); } catch (error) { report(error); throw error; }
}
function refresh() {
  const revision = ++generation;
  loading.value = !!props.src && mounted.value && visible.value && props.pageActive;
  playbackError.value = '';
  // Cancel a pending decoder immediately. Waiting for its metadata before
  // sending close would stall a source replacement until the old timeout.
  const managesSource = !!props.src || hadSource; hadSource = !!props.src;
  const closing = managesSource || context || !props.pageActive || !visible.value ? binding?.close() : undefined;
  void closing?.catch(() => {});
  work = work.catch(() => {}).then(async () => {
    await closing;
    const old = context; context = undefined; if (old) await old.close();
    if (binding && (!visible.value || !props.pageActive)) await binding.close();
    if (revision !== generation || retired || !binding || !props.src || !mounted.value || !visible.value || !props.pageActive) return;
    const created = await mz.createVideoContext({ videoId: binding.videoId, src: props.src, autoplay: props.autoplay, muted: props.muted, loop: props.loop, objectFit: props.objectFit });
    if (revision !== generation || retired || !visible.value || !props.pageActive) { await created.close(); return; }
    context = created;
    loading.value = false;
  });
  void work.catch(error => {
    if (revision !== generation || retired) return;
    loading.value = false;
    if (!(error instanceof MizarError && error.code === 'CANCELLED')) playbackError.value = errorLabel(error);
    report(error);
  });
}
watch(() => [props.src, mounted.value, visible.value, props.pageActive], refresh, { immediate: true });
watch(() => state.value.ready, () => { fullscreenAvailable.value = mz.getVideoCapabilities().embeddedFullscreen === true; });
watch(() => props.muted, value => { if (state.value.ready) void command('muted', value).catch(report); else if (props.src && mounted.value) refresh(); });
watch(() => props.loop, value => { if (state.value.ready) void command('loop', value).catch(report); else if (props.src && mounted.value) refresh(); });
watch(() => props.objectFit, value => { if (state.value.ready) void command('objectFit', value).catch(report); else if (props.src && mounted.value) refresh(); });
watch(() => props.autoplay, value => { if (state.value.ready && visible.value && props.pageActive) void command(value ? 'play' : 'pause').catch(report); else if (props.src && mounted.value) refresh(); });
watch(() => [state.value.state?.state, builtInControls.value], () => { if (poll) clearInterval(poll); poll = state.value.state?.state === 'playing' && !builtInControls.value ? setInterval(() => { void command('state').catch(() => {}); }, 1000) : undefined; });
const close = () => { generation++; loading.value = false; if (poll) clearInterval(poll); poll = undefined; void binding?.close().catch(report); context = undefined; };
const unbind = () => { if (retired) return; retired = true; close(); binding?.unbind(); };
watch(() => props.videoId, () => { unbind(); emit('error', new MizarError('INVALID_ARGUMENT', 'videoId is immutable; remount MzVideo with a new key')); });
onHide(() => { visible.value = false; close(); }); onShow(() => { visible.value = true; }); onUnload(unbind); onUnmounted(unbind);
defineExpose({ play: () => command('play'), pause: () => command('pause'), seek: (seconds: number) => command('seek', seconds), requestFullscreen: () => command('fullscreen'), exitFullscreen: () => command('exitFullscreen') });
</script>
<template>
  <MzView class="mz-video" data-test="embedded-video" :style="fill ? { height } : undefined">
    <MzView class="mz-video__stage" data-mizar-video-fullscreen="true" :style="surfaceStyle">
      <MzVideoControl v-if="binding" class="mz-video__surface" :view-id="binding.viewId" :poster="poster" :controls="controls && builtInControls" :style="{ height: '100%' }" :aria-label="label" :accessibility-label="label" @state="binding.observe" />
      <!-- #ifdef APP || H5 -->
      <MzImage v-if="poster && !builtInControls && (!state.ready || state.state?.state === 'paused' && !state.state?.currentTime)" class="mz-video__poster" :src="poster" :mode="objectFit === 'cover' ? 'aspectFill' : 'aspectFit'" />
      <VideoChrome v-if="controls && binding && !builtInControls" :active="pageActive && visible" :ready="state.ready" :playing="state.state?.state === 'playing'" :ended="state.state?.state === 'ended'" :loading="loading" :error="playbackError" :title="title" :session-key="src + ':' + (state.state?.id ?? '')" :current-time="state.state?.currentTime ?? 0" :duration="state.state?.duration ?? 0" :playback-rate="state.state?.playbackRate ?? 1" :muted="state.state?.muted ?? muted" :fullscreen-available="fullscreenAvailable" :fullscreen="state.fullscreen === true" :execute="control" @retry="refresh" />
      <!-- #endif -->
      <MzText v-if="!binding" class="mz-video__time" role="status">本构建未启用视频播放模块</MzText>
    </MzView>
  </MzView>
</template>
<style lang="scss">@use './theme' as theme;
.mz-video { display: flex; flex-direction: column; width: 100%; min-width: 0; min-height: 0; border-radius: 28rpx; overflow: hidden; background: #000; }
.mz-video__stage { display: flex; position: relative; width: 100%; min-height: 0; flex-shrink: 0; }
.mz-video__surface { display: flex; width: 100%; min-width: 0; background: #000; }
.mz-video__poster { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; }
.mz-video__time { font-size: 24rpx; color: rgba(255,255,255,.8); flex-shrink: 0; }
/* #ifdef H5 */
.mz-video__stage:fullscreen { width: 100vw !important; height: 100vh !important; flex: none !important; background-color: #000; }
/* #endif */
</style>
