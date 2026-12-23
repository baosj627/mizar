<script setup lang="ts">
import type Taro from '@tarojs/taro';
import { nextTick, onUnmounted, shallowRef } from '@mizar/vue';
import { MizarError } from '@mizar/core';
import type { MapNavigationWire } from '../../packages/core/src/map.ts';
import type { TaroNavigationMapLease } from '../../packages/adapters/src/taro-map-navigation-host.ts';

const props = defineProps<{ mapId: string; createContext: (id: string) => Taro.MapContext; active: () => boolean }>();
const request = shallowRef<MapNavigationWire>();
const nodeId = shallowRef('');
let alive = true, sequence = 0;
let cachedContext: Taro.MapContext | undefined;
let pending: { token: object; signal: AbortSignal; done(value: TaroNavigationMapLease): void; fail(error: unknown): void; stop(): void } | undefined;
function supported() {
  if (!alive || !props.active()) return false;
  // 同一页面/id 的能力查询只持有一个 SDK 代理；不因每次渲染创建新上下文。
  try { cachedContext ??= props.createContext(props.mapId); return typeof cachedContext?.openMapApp === 'function'; } catch { return false; }
}
function prepare(input: MapNavigationWire, signal: AbortSignal): Promise<TaroNavigationMapLease> {
  if (!alive || !props.active() || signal.aborted) return Promise.reject(new MizarError('CANCELLED', '导航页面尚未就绪或已离开'));
  if (request.value || pending) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', '地图导航节点正在使用'));
  return new Promise((resolve, reject) => {
    const token = {};
    const stop = () => signal.removeEventListener('abort', cancel);
    function cancel() {
      if (pending?.token !== token) return;
      pending = undefined; stop(); request.value = undefined; nodeId.value = ''; reject(new MizarError('CANCELLED', '导航地图准备已取消'));
    }
    pending = { token, signal, done: resolve, fail: reject, stop };
    signal.addEventListener('abort', cancel, { once: true });
    nodeId.value = props.mapId + '-' + (++sequence);
    request.value = input;
    if (signal.aborted) cancel();
  });
}
async function ready(event: unknown) {
  const captured = pending; if (!captured) return;
  const actualId = (event as { currentTarget?: { id?: unknown }; target?: { id?: unknown } })?.currentTarget?.id ?? (event as { target?: { id?: unknown } })?.target?.id;
  const renderedId = nodeId.value;
  if (actualId !== renderedId) return; // 旧节点的迟到 updated 不能替新请求宣布 ready。
  await nextTick();
  if (pending !== captured) return;
  if (!alive || !props.active() || captured.signal.aborted) { captured.stop(); pending = undefined; request.value = undefined; captured.fail(new MizarError('CANCELLED', '导航地图已失效')); return; }
  try {
    const rendered = request.value;
    if (!rendered) throw new MizarError('CANCELLED', '导航地图节点已释放');
    const context = props.createContext(renderedId); cachedContext = context;
    if (typeof context?.openMapApp !== 'function') throw new MizarError('UNSUPPORTED', '当前微信版本不支持直接导航');
    pending = undefined; captured.stop();
    captured.done({ context, release() { if (alive && request.value === rendered && nodeId.value === renderedId) { request.value = undefined; nodeId.value = ''; } } });
  } catch (error) { pending = undefined; captured.stop(); request.value = undefined; captured.fail(error); }
}
onUnmounted(() => { alive = false; cachedContext = undefined; const captured = pending; pending = undefined; captured?.stop(); captured?.fail(new MizarError('CANCELLED', '导航地图宿主已卸载')); });
defineExpose({ prepare, supported });
</script>

<!-- 真实原生节点只在用户导航时创建；不显示位置预览、不请求 GPS，也不隐藏成无效节点。 -->
<template><map v-if="request" :key="nodeId" :id="nodeId" :latitude="request.latitude" :longitude="request.longitude" :show-location="false" :enable-scroll="false" :enable-zoom="false" style="position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:0.01;pointer-events:none;" @updated="ready" /></template>
