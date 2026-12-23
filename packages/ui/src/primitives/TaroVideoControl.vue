<script setup lang="ts">
import Taro from '@tarojs/taro';
import { nextTick, onMounted, onUnmounted, shallowRef } from '@mizar/vue';
import { MizarError } from '../../../core/src/errors.ts';
import type { VideoPlayerState } from '../../../core/src/video-player.ts';
import { registerTaroVideoSurface } from '../../../adapters/src/taro-video-binding.ts';
import { queryTaroVideoContext, useTaroVideoPageOwner } from './taro-video-context.ts';
const props = withDefaults(defineProps<{ viewId: string; poster?: string; controls?: boolean }>(), { controls: true });
const emit = defineEmits<{ state: [value: unknown] }>();
const source = shallowRef<{ requestId: string; src: string; muted: boolean; loop: boolean; objectFit: string }>();
const pageOwner = useTaroVideoPageOwner();
let state: VideoPlayerState | undefined, context: ReturnType<typeof Taro.createVideoContext> | undefined;
let ready: { resolve(value: VideoPlayerState): void; reject(error: unknown): void; timer: ReturnType<typeof setTimeout> } | undefined;
const waiters = new Set<{ event: string; test(): boolean; resolve(): void; reject(error: unknown): void; timer: ReturnType<typeof setTimeout> }>();
const pendingQueries = new Set<() => void>();
const querySignal = { onCancel(listener: () => void) { pendingQueries.add(listener); return () => { pendingQueries.delete(listener); }; } };
const commit = async () => { await nextTick(); await new Promise<void>(resolve => Taro.nextTick(resolve)); };
const read = () => { if (!state || !source.value) throw new MizarError('CANCELLED', 'Video is not ready'); return { ...state }; };
function notify(event: string, detail: Record<string, any> = {}) {
  if (!source.value) return;
  if (event === 'ready') {
    if (![detail.width, detail.height, detail.duration].every(value => Number.isFinite(value) && value > 0)) { fail(); return; }
    state = { id: source.value.requestId, state: 'paused', currentTime: 0, duration: detail.duration, width: detail.width, height: detail.height, playbackRate: 1, muted: source.value.muted, loop: source.value.loop };
    if (ready) { clearTimeout(ready.timer); ready.resolve(read()); ready = undefined; }
  } else if (state) {
    if (event === 'play' || event === 'pause' || event === 'ended') state.state = event === 'play' ? 'playing' : event === 'ended' ? 'ended' : 'paused';
    if (typeof detail.currentTime === 'number' && Number.isFinite(detail.currentTime)) state.currentTime = Math.max(0, Math.min(state.duration, detail.currentTime));
  }
  if (state) emit('state', { event, state: read(), ...(event === 'fullscreenchange' ? { fullscreen: detail.fullScreen === true } : {}) });
  for (const waiter of [...waiters]) if (waiter.event === event && waiter.test()) { clearTimeout(waiter.timer); waiters.delete(waiter); waiter.resolve(); }
}
function fail() { const error = new MizarError('MEDIA_ERROR', 'Native mini-program video could not be played'); if (ready) { clearTimeout(ready.timer); ready.reject(error); ready = undefined; } for (const waiter of waiters) { clearTimeout(waiter.timer); waiter.reject(error); } waiters.clear(); if (source.value) emit('state', { event: 'error', requestId: source.value.requestId, code: error.code }); }
type NativeEvent = { detail?: Record<string, any>; currentTarget?: { dataset?: Record<string, unknown> }; target?: { dataset?: Record<string, unknown> } };
function currentEvent(event: unknown) { const raw = event as NativeEvent | undefined; return !!source.value && (raw?.currentTarget?.dataset?.session ?? raw?.target?.dataset?.session) === source.value.requestId; }
function receive(name: string, event: unknown) { if (currentEvent(event)) notify(name, (event as NativeEvent).detail); }
const wait = (event: string, invoke: () => void, test = () => true) => new Promise<void>((resolve, reject) => {
  const waiter = { event, test, resolve, reject, timer: setTimeout(() => { waiters.delete(waiter); reject(new MizarError('TIMEOUT', 'Native video command did not report completion')); }, 10000) }; waiters.add(waiter);
  try { invoke(); } catch (error) { clearTimeout(waiter.timer); waiters.delete(waiter); reject(error); }
});
const surface = {
  stopped: undefined as (() => void) | undefined,
  async mount(input: { requestId: string; src: string; autoplay: boolean; muted?: boolean; loop?: boolean; objectFit?: string }) {
    if (source.value) throw new MizarError('RESOURCE_EXHAUSTED', 'Video surface is already active');
    const metadata = new Promise<VideoPlayerState>((resolve, reject) => { ready = { resolve, reject, timer: setTimeout(() => { ready = undefined; reject(new MizarError('TIMEOUT', 'Video metadata did not load')); }, 30000) }; });
    void metadata.catch(() => {});
    source.value = { ...input, muted: input.muted === true, loop: input.loop === true, objectFit: input.objectFit ?? 'contain' };
    await commit(); if (!source.value || source.value.requestId !== input.requestId) throw new MizarError('CANCELLED', 'Video surface retired before render commit');
    const native = await queryTaroVideoContext(Taro, pageOwner, props.viewId, () => source.value?.requestId === input.requestId, querySignal);
    if (!source.value || source.value.requestId !== input.requestId) throw new MizarError('CANCELLED', 'Video surface retired during its context query'); context = native; await metadata;
    if (input.autoplay) await surface.control('play'); return read();
  },
  async control(command: string, value?: number | boolean | string) {
    const current = read(), native = context!;
    if (command === 'play' && current.state !== 'playing') await wait('play', () => native.play());
    else if (command === 'pause' && current.state === 'playing') await wait('pause', () => native.pause());
    else if (command === 'seek' && Math.abs(current.currentTime - Number(value)) > .05) await wait('timeupdate', () => native.seek(Number(value)), () => Math.abs((state?.currentTime ?? -1) - Number(value)) < 1);
    else if (command === 'rate') { if (![.5, .8, 1, 1.25, 1.5, 2].includes(Number(value))) throw new MizarError('UNSUPPORTED', 'Native mini-program video does not support this playback rate'); native.playbackRate(Number(value)); state!.playbackRate = Number(value); }
    else if (command === 'muted' || command === 'loop' || command === 'objectFit') { source.value = { ...source.value!, [command]: value }; if (command === 'muted' || command === 'loop') state![command] = value as boolean; await commit(); }
    else if (command === 'fullscreen') await wait('fullscreenchange', () => native.requestFullScreen({}), () => fullscreen);
    else if (command === 'exitFullscreen') { if (fullscreen) await wait('fullscreenchange', () => native.exitFullScreen(), () => !fullscreen); }
    else if (!['play', 'pause', 'seek', 'state'].includes(command)) throw new MizarError('UNSUPPORTED', 'Unknown video command');
    return read();
  },
  async detach() { const error = new MizarError('CANCELLED', 'Video surface was detached'); for (const cancel of [...pendingQueries]) cancel(); pendingQueries.clear(); if (ready) { clearTimeout(ready.timer); ready.reject(error); ready = undefined; } for (const waiter of waiters) { clearTimeout(waiter.timer); waiter.reject(error); } waiters.clear(); try { context?.stop(); } catch {} source.value = undefined; state = undefined; context = undefined; fullscreen = false; await commit(); },
};
let fullscreen = false;
const fullscreenChanged = (event: unknown) => { if (!currentEvent(event)) return; const raw = event as NativeEvent; fullscreen = raw.detail?.fullScreen === true; notify('fullscreenchange', raw.detail); };
const unregister = registerTaroVideoSurface(Taro, props.viewId, surface);
onMounted(() => emit('state', { mounted: true }));
onUnmounted(() => { unregister(); void surface.detach(); emit('state', { mounted: false }); });
</script>
<template><view class="mz-video__native-stage" :style="{ display: 'flex', width: '100%', height: '100%', minHeight: 0, overflow: 'hidden' }"><video v-if="source" :key="source.requestId" :id="viewId" :data-session="source.requestId" class="mz-video__native" :style="{ display: 'block', width: '100%', height: '100%' }" :src="source.src" :poster="poster" :controls="controls" :autoplay="false" :muted="source.muted" :loop="source.loop" :object-fit="source.objectFit" @loadedmetadata="event => receive('ready', event)" @play="event => receive('play', event)" @pause="event => receive('pause', event)" @ended="event => receive('ended', event)" @timeupdate="event => receive('timeupdate', event)" @fullscreenchange="fullscreenChanged" @error="event => { if (currentEvent(event)) fail(); }" /></view></template>
<style scoped>.mz-video__native-stage{display:flex;width:100%;height:100%;background:#121721;overflow:hidden}.mz-video__native{display:block;width:100%;height:100%}</style>
