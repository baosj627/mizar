<script setup lang="ts">
import Taro from '@tarojs/taro';
import { computed, nextTick, onUnmounted, ref } from '@mizar/vue';
import { registerTaroCameraSurface } from '../../../adapters/src/taro-camera-binding.ts';
import { authorizationError } from '../../../adapters/src/taro-authorization-error.ts';
const props = defineProps<{ viewId: string }>();
const emit = defineEmits<{ state: [value: unknown] }>();
const mounted = ref(false), position = ref<'back' | 'front'>('back'), flash = ref('off'), revision = ref(0);
let readyResolve: ((value: { maxZoom: number }) => void) | undefined, readyReject: ((failure: unknown) => void) | undefined;
// Never reuse a native Camera id across renderer generations: a delayed old
// stop/init event must not be delivered to the newly mounted lens/session.
const nativeId = computed(() => 'mizar-camera-' + props.viewId + '-' + revision.value);
const renderCommit = () => new Promise<void>(resolve => { Taro.nextTick(resolve); });
const surface = {
  stopped: undefined as (() => void) | undefined,
  async mount(value: 'front' | 'back') {
    if (mounted.value) throw new Error('Camera surface is already active');
    position.value = value; flash.value = 'off'; revision.value++;
    const ready = new Promise<{ maxZoom: number }>((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    mounted.value = true; await nextTick(); await renderCommit(); return ready;
  },
  async detach() { mounted.value = false; readyReject?.(Object.assign(new Error('Camera surface detached'), { code: 'CANCELLED' })); readyResolve = readyReject = undefined; await nextTick(); await renderCommit(); },
  context() { return Taro.createCameraContext(nativeId.value); },
  async setFlash(value: string) { flash.value = value; await nextTick(); await renderCommit(); },
  state(value: unknown) { emit('state', value); },
};
const unregister = registerTaroCameraSurface(Taro, props.viewId, surface);
const initialized = (event: { detail?: { maxZoom?: number } }) => { if (!mounted.value) return; const maxZoom = event.detail?.maxZoom; if (!Number.isFinite(maxZoom) || maxZoom! < 1) { failed(); return; } readyResolve?.({ maxZoom: maxZoom! }); readyResolve = readyReject = undefined; };
const failed = (event?: { detail?: { errMsg?: string } }) => {
  const code = authorizationError(event?.detail?.errMsg ?? '') ?? 'MEDIA_ERROR';
  readyReject?.(Object.assign(new Error('Mini-program camera initialization failed'), { code }));
  readyResolve = readyReject = undefined; surface.stopped?.();
};
onUnmounted(() => { unregister(); void surface.detach(); });
</script>
<template><view class="mz-camera__stage"><camera v-if="mounted" :id="nativeId" :key="revision" mode="normal" resolution="medium" frame-size="small" :device-position="position" :flash="flash" class="mz-camera__native" @initdone="initialized" @error="failed" @stop="surface.stopped?.()" /></view></template>
<style scoped>.mz-camera__stage{display:flex;width:100%;height:100%;background:#161b25;overflow:hidden}.mz-camera__native{display:flex;width:100%;height:100%}</style>
