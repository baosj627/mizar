<script setup lang="ts">
// Shared presentation for App controls and the opt-in H5 custom controls.
// Media state and commands always belong to the actual player context.
import { computed, onUnmounted, ref, watch } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import UiGlyph from './UiGlyph.vue';
import MzLoading from './MzLoading.vue';
import VideoSeek from './video/VideoSeek.vue';
import { useDesignPx } from './responsive.ts';

type Command = 'play' | 'pause' | 'seek' | 'rate' | 'muted' | 'fullscreen' | 'exitFullscreen';
const props = withDefaults(defineProps<{
  active: boolean;
  ready: boolean;
  playing: boolean;
  ended: boolean;
  loading: boolean;
  error?: string;
  title?: string;
  sessionKey: string;
  currentTime: number;
  duration: number;
  playbackRate: number;
  muted: boolean;
  fullscreenAvailable?: boolean;
  fullscreen?: boolean;
  execute: (name: Command, value?: number | boolean) => Promise<void>;
}>(), { title: '', error: '', fullscreenAvailable: false, fullscreen: false });
const emit = defineEmits<{ retry: [] }>();
const designPx = useDesignPx();
const shown = ref(true), dragging = ref(false), draft = ref(0), busy = ref(false);
const seek = ref<{ cancel(): void }>();
const controlsVisible = computed(() => shown.value || !props.playing || dragging.value || busy.value);
const time = computed(() => dragging.value ? draft.value : props.currentTime);
const disabled = computed(() => !props.active || !props.ready || props.loading || !!props.error || busy.value);
let timer: ReturnType<typeof setTimeout> | undefined, revision = 0, disposed = false;
function clearTimer() { if (timer) clearTimeout(timer); timer = undefined; }
function scheduleHide() {
  clearTimer();
  if (!disposed && props.active && props.ready && props.playing && !props.loading && !props.error && !dragging.value && !busy.value && shown.value) {
    timer = setTimeout(() => { timer = undefined; shown.value = false; }, 3000);
  }
}
function reveal() { shown.value = true; scheduleHide(); }
function toggleControls() {
  if (!props.active || !props.ready || !props.playing || dragging.value || busy.value) { reveal(); return; }
  shown.value = !shown.value; scheduleHide();
}
function clock(seconds: number) {
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(value / 3600);
  return (hours ? hours + ':' : '') + String(Math.floor(value / 60) % 60).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0');
}
async function run(name: Command, value?: number | boolean) {
  if (disabled.value) return;
  const current = revision; busy.value = true; shown.value = true; clearTimer();
  try { await props.execute(name, value); }
  catch { /* The owning component publishes the real typed error. */ }
  finally { if (!disposed && current === revision) { busy.value = false; dragging.value = false; reveal(); } }
}
function togglePlayback() { void run(props.playing ? 'pause' : 'play'); }
function cycleRate() {
  const rates = [1, 1.25, 1.5, 2, 0.5, 0.75];
  void run('rate', rates[(rates.indexOf(props.playbackRate) + 1) % rates.length]);
}
function previewSeek(value: number) {
  if (disabled.value) return;
  dragging.value = true; draft.value = value; shown.value = true; clearTimer();
}
function commitSeek(value: number) {
  if (disabled.value) { cancelSeek(); return; }
  draft.value = value; void run('seek', value);
}
function cancelSeek() { dragging.value = false; reveal(); }
function retry() { if (props.active && !props.loading) { shown.value = true; emit('retry'); } }
type KeyEvent = { key?: string; detail?: { key?: string }; preventDefault?: () => void };
function keyboard(event: KeyEvent, action: () => void) {
  if (!['Enter', ' ', 'Spacebar'].includes(event.key ?? event.detail?.key ?? '')) return;
  event.preventDefault?.(); action();
}
const retryKey = (event: KeyEvent) => keyboard(event, retry);
const playKey = (event: KeyEvent) => keyboard(event, togglePlayback);
const rateKey = (event: KeyEvent) => keyboard(event, cycleRate);
const muteKey = (event: KeyEvent) => keyboard(event, () => { void run('muted', !props.muted); });
function toggleFullscreen() { if (props.fullscreenAvailable) void run(props.fullscreen ? 'exitFullscreen' : 'fullscreen'); }
const fullscreenKey = (event: KeyEvent) => keyboard(event, toggleFullscreen);
watch(() => [props.sessionKey, props.active], () => {
  revision++; seek.value?.cancel(); busy.value = false; dragging.value = false; shown.value = true; clearTimer(); scheduleHide();
});
watch(() => [props.playing, props.ready, props.loading, props.error, props.fullscreen], () => {
  if (!props.playing || !props.ready || props.loading || props.error) shown.value = true;
  scheduleHide();
}, { immediate: true });
onUnmounted(() => { disposed = true; revision++; seek.value?.cancel(); clearTimer(); });
</script>

<template>
  <MzView class="mz-video-chrome" data-test="video-chrome">
    <!-- A sibling hit area keeps media taps separate from control taps.
         Public MzView tap is payload-free, so event modifiers cannot be used. -->
    <MzView class="mz-video-chrome__hit-area" data-test="video-toggle-controls" @tap="toggleControls" />
    <MzView v-if="title && controlsVisible" class="mz-video-chrome__top" @tap="reveal">
      <MzText class="mz-video-chrome__title" :number-of-lines="1">{{ title }}</MzText>
    </MzView>
    <MzView v-if="loading" class="mz-video-chrome__status" data-test="video-loading">
      <MzLoading :size="designPx(26)" color="#ffffff" label="正在加载视频" />
      <MzText class="mz-video-chrome__status-text">加载中</MzText>
    </MzView>
    <MzView v-else-if="error" class="mz-video-chrome__status" data-test="video-error">
      <MzText class="mz-video-chrome__status-text">{{ error }}</MzText>
      <MzView class="mz-video-chrome__retry" role="button" tabindex="0" aria-label="重新加载视频" accessibility-label="重新加载视频" @tap="retry" @keydown="retryKey">
        <UiGlyph class="mz-video-chrome__retry-icon" name="reload" />
        <MzText class="mz-video-chrome__retry-label">重新加载</MzText>
      </MzView>
    </MzView>
    <MzView v-if="controlsVisible && !error" class="mz-video-chrome__bottom" data-test="video-toolbar" @tap="reveal">
      <VideoSeek ref="seek" class="mz-video-chrome__seek" :value="time" :max="duration" :disabled="disabled" @changing="previewSeek" @change="commitSeek" @cancel="cancelSeek" />
      <MzView class="mz-video-chrome__row">
        <MzView class="mz-video-chrome__button mz-video-chrome__play mz-glass-passive mz-glass-icon" :class="{ 'mz-video-chrome__button--disabled': disabled }" role="button" :tabindex="disabled ? -1 : 0" :aria-disabled="disabled" :aria-label="ended ? '重新播放' : playing ? '暂停视频' : '播放视频'" :accessibility-label="ended ? '重新播放' : playing ? '暂停视频' : '播放视频'" @tap="togglePlayback" @keydown="playKey">
          <UiGlyph class="mz-video-chrome__play-icon" :name="ended ? 'reload' : playing ? 'pause' : 'play-right-fill'" />
        </MzView>
        <MzText class="mz-video-chrome__time" :number-of-lines="1" :accessibility-label="clock(time) + ' / ' + clock(duration)">{{ clock(time) }} / {{ clock(duration) }}</MzText>
        <MzView class="mz-video-chrome__spacer" />
        <MzView class="mz-video-chrome__button mz-video-chrome__rate" :class="{ 'mz-video-chrome__button--disabled': disabled }" role="button" :tabindex="disabled ? -1 : 0" :aria-disabled="disabled" :aria-label="'切换播放倍速，当前' + playbackRate + '倍'" :accessibility-label="'切换播放倍速，当前' + playbackRate + '倍'" @tap="cycleRate" @keydown="rateKey">
          <MzText class="mz-video-chrome__rate-label mz-glass-passive">{{ playbackRate }}×</MzText>
        </MzView>
        <MzView class="mz-video-chrome__button mz-video-chrome__mute" :class="{ 'mz-video-chrome__button--disabled': disabled }" role="button" :tabindex="disabled ? -1 : 0" :aria-disabled="disabled" :aria-label="muted ? '开启声音' : '静音'" :accessibility-label="muted ? '开启声音' : '静音'" @tap="run('muted', !muted)" @keydown="muteKey">
          <UiGlyph class="mz-video-chrome__mute-icon" :name="muted ? 'volume-off' : 'volume-up'" />
        </MzView>
        <MzView v-if="fullscreenAvailable" class="mz-video-chrome__button mz-video-chrome__fullscreen" :class="{ 'mz-video-chrome__button--disabled': disabled }" role="button" :tabindex="disabled ? -1 : 0" :aria-disabled="disabled" :aria-label="fullscreen ? '退出全屏' : '全屏播放'" :accessibility-label="fullscreen ? '退出全屏' : '全屏播放'" @tap="toggleFullscreen" @keydown="fullscreenKey">
          <MzView class="mz-video-chrome__fullscreen-icon" :class="{ 'mz-video-chrome__fullscreen-icon--exit': fullscreen }" aria-hidden="true" :accessibility-element="false">
            <MzView class="mz-video-chrome__corner mz-video-chrome__corner--tl" /><MzView class="mz-video-chrome__corner mz-video-chrome__corner--tr" /><MzView class="mz-video-chrome__corner mz-video-chrome__corner--bl" /><MzView class="mz-video-chrome__corner mz-video-chrome__corner--br" />
          </MzView>
        </MzView>
      </MzView>
    </MzView>
  </MzView>
</template>

<style lang="scss">
.mz-video-chrome { position: absolute; left: 0; top: 0; width: 100%; height: 100%; color: #fff; }
.mz-video-chrome__hit-area { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.mz-video-chrome__top { position: absolute; left: 0; top: 0; width: 100%; box-sizing: border-box; padding: 24rpx 28rpx 64rpx; background-image: linear-gradient(180deg, rgba(0,0,0,.55), rgba(0,0,0,0)); }
.mz-video-chrome__title { color: #fff; font-size: 28rpx; line-height: 40rpx; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Lynx views default to a row: stack the full-width seek bar above the buttons. */
.mz-video-chrome__bottom { display: flex; flex-direction: column; position: absolute; left: 0; bottom: 0; width: 100%; box-sizing: border-box; padding: 20rpx 28rpx 24rpx; background-image: linear-gradient(180deg, rgba(0,0,0,0), rgba(0,0,0,.7)); }
.mz-video-chrome__seek { width: 100%; flex-shrink: 0; }
.mz-video-chrome__row { display: flex; flex-direction: row; align-items: center; min-width: 0; width: 100%; }
.mz-video-chrome__button { display: flex; flex-direction: row; align-items: center; justify-content: center; height: 88rpx; min-height: 88rpx; width: 88rpx; min-width: 88rpx; flex-shrink: 0; border-radius: 44rpx; }
.mz-video-chrome__button:active { opacity: .72; }
.mz-video-chrome__button--disabled { opacity: .4; }
.mz-video-chrome__play-icon { font-size: 40rpx; line-height: 48rpx; color: #fff; }
.mz-video-chrome__time { margin-left: 16rpx; min-width: 0; color: #fff; font-size: 24rpx; line-height: 36rpx; flex-shrink: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mz-video-chrome__spacer { flex: 1; min-width: 8rpx; }
.mz-video-chrome__rate { width: 92rpx; min-width: 92rpx; margin-left: 8rpx; background-color: transparent; }
.mz-video-chrome__rate-label { color: #fff; font-size: 24rpx; line-height: 48rpx; min-width: 68rpx; text-align: center; padding: 0 8rpx; border-radius: 24rpx; }
.mz-video-chrome__mute { background-color: transparent; }
.mz-video-chrome__mute-icon { font-size: 38rpx; line-height: 48rpx; color: #fff; }
.mz-video-chrome__fullscreen { background-color: transparent; }
.mz-video-chrome__fullscreen-icon { position: relative; width: 34rpx; height: 30rpx; }
.mz-video-chrome__corner { position: absolute; width: 12rpx; height: 10rpx; box-sizing: border-box; border-color: #fff; border-style: solid; border-width: 0; }
.mz-video-chrome__corner--tl { left: 0; top: 0; border-left-width: 3rpx; border-top-width: 3rpx; }
.mz-video-chrome__corner--tr { right: 0; top: 0; border-right-width: 3rpx; border-top-width: 3rpx; }
.mz-video-chrome__corner--bl { left: 0; bottom: 0; border-left-width: 3rpx; border-bottom-width: 3rpx; }
.mz-video-chrome__corner--br { right: 0; bottom: 0; border-right-width: 3rpx; border-bottom-width: 3rpx; }
.mz-video-chrome__fullscreen-icon--exit .mz-video-chrome__corner { transform: rotate(180deg); }
.mz-video-chrome__status { position: absolute; left: 0; top: 0; width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 32rpx; box-sizing: border-box; background-color: rgba(0,0,0,.18); }
.mz-video-chrome__status-text { color: rgba(255,255,255,.9); font-size: 26rpx; line-height: 40rpx; text-align: center; margin-top: 16rpx; }
.mz-video-chrome__retry { display: flex; flex-direction: row; align-items: center; justify-content: center; min-height: 88rpx; margin-top: 20rpx; padding: 0 28rpx; border-radius: 44rpx; background-color: rgba(255,255,255,.14); }
.mz-video-chrome__retry-icon { color: #fff; font-size: 32rpx; margin-right: 12rpx; }
.mz-video-chrome__retry-label { color: #fff; font-size: 26rpx; line-height: 40rpx; }
</style>
