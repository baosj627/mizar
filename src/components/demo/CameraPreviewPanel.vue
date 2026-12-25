<script setup lang="ts">
import type { CameraCapabilities, CameraContext, CameraFlashMode, CameraState, FaceDetectionResult, ManagedImage, ManagedMedia, TaskHandle } from '@mizar/core';
import { describeDetailError } from '../../detail-result.ts';
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown] }>();
const page = usePageContext(); const cameraId = `demo-camera:${page.key}`;
const state = ref<CameraState>('idle'); const photo = ref<ManagedImage | null>(null); const position = ref<'back' | 'front'>('back');
const controls = ref<CameraCapabilities | null>(null), video = ref<ManagedMedia | null>(null), faces = ref<FaceDetectionResult | null>(null);
const workBusy = ref(false), recordPending = ref(false), faceAvailable = ref(false);
const message = ref(''); const cleanupPending = ref(0); const owned = new Set<string>();
// This real runtime-owned queue is also the fence against sending old file ids
// through the stable mz facade after runtime replacement.
const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
let retired = false, revision = 0; let context: CameraContext | undefined; let cleanup: Promise<void> | undefined;
let pending: Promise<void> | undefined, closing: Promise<void> | undefined, task: TaskHandle<void> | undefined;
const busy = computed(() => workBusy.value || ['starting', 'capturing', 'stopping'].includes(state.value));
const previewIdle = computed(() => state.value === 'previewing' && !recordPending.value && !busy.value);
const faceJSON = computed(() => faces.value ? JSON.stringify(faces.value, null, 2) : '');
const camera = () => context ??= mz.createCameraContext({ cameraId });
function alive() { if (!queue.getStats().disposed) return true; owned.clear(); cleanupPending.value = 0; photo.value = null; video.value = null; faces.value = null; return false; }
const current = (version: number) => alive() && !retired && page.visible && revision === version;
async function release() {
  if (cleanup) return cleanup;
  if (!alive()) return;
  const ids = [...owned]; if (!ids.length) return;
  cleanup = mz.releaseFiles({ ids }).then(() => { for (const id of ids) owned.delete(id); if (photo.value && ids.includes(photo.value.id)) { photo.value = null; faces.value = null; } if (video.value && ids.includes(video.value.id)) video.value = null; })
    .catch(error => { if (!retired && page.visible) { message.value = '影像释放未完成，请重试清理'; try { emit('failure', error); } catch { /* Keep the owned ledger even if a UI listener throws. */ } } }).finally(() => { cleanupPending.value = owned.size; cleanup = undefined; });
  return cleanup;
}
function failed(error: unknown) { if (alive() && !retired && page.visible) { const detail = describeDetailError(error); message.value = `${detail.code ? detail.code + ' · ' : ''}${detail.error}`; try { emit('failure', error); } catch { /* UI consumers must not abort cleanup. */ } } }
function report(value: unknown, version: number) { if (current(version)) { try { emit('result', value); } catch { /* A UI listener cannot compromise file ownership. */ } } }
function perform(work: (signal: AbortSignal, version: number) => Promise<void>) {
  if (!alive() || busy.value || closing || retired || !page.visible) return Promise.resolve();
  const version = ++revision; message.value = ''; workBusy.value = true; let actual: Promise<void> | undefined;
  task = queue.submit(job => { actual = work(job.signal, version); return actual; });
  const operation = task.result.catch(error => { if (current(version)) failed(error); }).finally(async () => {
    await actual?.catch(() => {}); if (!current(version)) await release();
    if (pending === operation) { pending = undefined; task = undefined; workBusy.value = false; }
  }); pending = operation; return operation;
}
async function readControls(signal: AbortSignal, version: number) {
  const value = await camera().getCapabilities({ signal });
  if (current(version)) {
    controls.value = value;
    // #ifdef APP
    faceAvailable.value = mz.getCapabilities().operations.detectFaces;
    // #endif
  }
  return value;
}
function queryControls() { return perform(async (signal, version) => { report({ operation: 'getCameraCapabilities', data: await readControls(signal, version) }, version); }); }
function start() { if (state.value === 'previewing' || recordPending.value) return; return perform(async (signal, version) => { await camera().start({ devicePosition: position.value, signal }); await readControls(signal, version); }); }
async function prepareOutput(version: number) { await release(); if (!current(version)) return false; if (owned.size) { message.value = '先释放上次影像，再生成新文件'; return false; } return true; }
async function accept(file: ManagedImage | ManagedMedia, version: number) {
  if (!alive()) return; owned.add(file.id); cleanupPending.value = owned.size;
  if (!current(version)) { await release(); return; }
  if (file.type === 'image') { photo.value = file as ManagedImage; faces.value = null; } else video.value = file;
  report({ file }, version);
}
function takePhoto() { if (!previewIdle.value) return; return perform(async (signal, version) => { if (await prepareOutput(version)) await accept(await camera().takePhoto({ signal }), version); }); }
function sample() { if (!previewIdle.value || !controls.value?.frames) return; return perform(async (signal, version) => { if (await prepareOutput(version)) await accept(await camera().sampleFrame({ maxWidth: 640, maxHeight: 640, quality: 80, signal }), version); }); }
function switchLens() { if (!previewIdle.value) return; return perform(async (signal, version) => { const next = (controls.value?.devicePosition ?? position.value) === 'back' ? 'front' : 'back'; await camera().switchCamera({ devicePosition: next, signal }); if (current(version)) position.value = next; await readControls(signal, version); }); }
function zoom(direction: number) { if (!previewIdle.value || !controls.value?.zoom) return; const range = controls.value.zoom; const value = Math.min(range.max, Math.max(range.min, range.value + direction * (range.step ?? .25))); return perform(async (signal, version) => { const result = await camera().setZoom({ zoom: value, signal }); await readControls(signal, version); report(result, version); }); }
function flash(mode: CameraFlashMode) { if (!previewIdle.value || !controls.value?.flashModes.includes(mode)) return; return perform(async (signal, version) => { await camera().setFlash({ mode, signal }); report({ applied: true, mode }, version); }); }
function focus() { if (!previewIdle.value || !controls.value?.focus) return; return perform(async (signal, version) => { await camera().focus({ x: .5, y: .5, signal }); report({ applied: true, point: { x: .5, y: .5 } }, version); }); }
function startRecord() { if (!previewIdle.value || !controls.value?.recording) return; return perform(async (signal, version) => { if (!await prepareOutput(version)) return; await camera().startRecord({ maxDuration: 10, signal }); if (current(version)) recordPending.value = true; }); }
function stopRecord() { if (!recordPending.value) return; return perform(async (signal, version) => { const file = await camera().stopRecord({ signal }); if (current(version)) recordPending.value = false; await accept(file, version); }); }
// #ifdef APP
function detectPhoto() { if (!photo.value || busy.value || !faceAvailable.value || recordPending.value) return; const fileId = photo.value.id; return perform(async (signal, version) => { const result = await mz.detectFaces({ fileId, maxFaces: 8, timeout: 15000, signal }); if (current(version)) faces.value = result; report({ operation: 'detectFaces', data: result }, version); }); }
// #endif
function stop() {
  if (closing) return closing; revision++; task?.cancel();
  closing = (async () => { try { await context?.stop(); recordPending.value = false; controls.value = null; } catch (error) { failed(error); } await pending; await release(); })().finally(() => { closing = undefined; }); return closing;
}
function clearFiles() { if (!busy.value && !recordPending.value) return release(); }
function change(value: CameraState) { state.value = value; }
function dispose() { if (retired) return; retired = true; void stop().finally(() => { queue.dispose(); }); }
onHide(() => { void stop(); }); onUnload(dispose); onUnmounted(dispose);
</script>
<template><MzView class="camera-preview-panel">
  <MzText class="camera-preview-panel__title">页面内相机</MzText>
  <MzText class="camera-preview-panel__note">显式启动后才访问相机。预览、拍照不申请麦克风；录像会申请麦克风，最长 10 秒。影像仅留在本机，不上传、不写公共相册。离页停止并释放示例文件，返回须重新启动。</MzText>
  <MzCamera :camera-id="cameraId" :height="230" @change="change" @error="failed" />
  <MzView class="camera-preview-panel__actions"><MzButton class="camera-preview-panel__start" :disabled="busy || state === 'previewing' || recordPending" @tap="start">启动页面内相机</MzButton><MzButton class="camera-preview-panel__take-photo" variant="outline" :disabled="!previewIdle" @tap="takePhoto">从预览拍照</MzButton></MzView>
  <MzView class="camera-preview-panel__actions"><MzButton class="camera-preview-panel__stop" variant="text" :disabled="state === 'idle' && !busy" @tap="stop">停止页面内相机</MzButton><MzButton class="camera-preview-panel__query" variant="text" :disabled="busy" @tap="queryControls">读取真实能力</MzButton><MzButton variant="text" :disabled="busy || state === 'previewing' || recordPending" @tap="position = position === 'back' ? 'front' : 'back'">下次启动：{{ position === 'back' ? '后置' : '前置' }}</MzButton></MzView>
  <MzView v-if="controls" class="camera-preview-panel__controls">
    <MzText class="camera-preview-panel__note">当前镜头：{{ controls.devicePosition === 'back' ? '后置' : controls.devicePosition === 'front' ? '前置' : '未打开或后端未报告' }} · 设备能力以实际查询为准</MzText>
    <MzView class="camera-preview-panel__actions"><MzButton class="camera-preview-panel__switch" variant="outline" :disabled="!previewIdle" @tap="switchLens">切换镜头</MzButton><MzButton v-if="controls.focus" class="camera-preview-panel__focus" variant="outline" :disabled="!previewIdle" @tap="focus">中心点对焦</MzButton><MzButton v-if="controls.frames" class="camera-preview-panel__sample" variant="outline" :disabled="!previewIdle" @tap="sample">采样一帧</MzButton></MzView>
    <MzView v-if="controls.zoom" class="camera-preview-panel__actions"><MzButton class="camera-preview-panel__zoom-out" variant="text" :disabled="!previewIdle || controls.zoom.value <= controls.zoom.min" @tap="zoom(-1)">缩小</MzButton><MzText class="camera-preview-panel__note">实际倍率 {{ controls.zoom.value.toFixed(2) }} · {{ controls.zoom.min }}—{{ controls.zoom.max }}</MzText><MzButton class="camera-preview-panel__zoom-in" variant="text" :disabled="!previewIdle || controls.zoom.value >= controls.zoom.max" @tap="zoom(1)">放大</MzButton></MzView>
    <MzView class="camera-preview-panel__actions"><MzButton v-for="mode in controls.flashModes" :key="mode" class="camera-preview-panel__flash" variant="text" :disabled="!previewIdle" @tap="flash(mode)">{{ ({ off: '关闭灯光', on: '拍照闪光', auto: '自动闪光', torch: '常亮灯光' })[mode] }}</MzButton></MzView>
    <MzView v-if="controls.recording" class="camera-preview-panel__actions"><MzButton class="camera-preview-panel__record-start" variant="outline" :disabled="!previewIdle" @tap="startRecord">开始 10 秒录像</MzButton><MzButton class="camera-preview-panel__record-stop" variant="outline" :disabled="busy || !recordPending" @tap="stopRecord">停止并领取录像</MzButton></MzView>
  </MzView>
  <MzImage v-if="photo" :src="photo.path" mode="aspectFit" class="camera-preview-panel__photo" />
  <MzText v-if="photo" class="camera-preview-panel__note">真实影像 {{ photo.width }} × {{ photo.height }} · {{ photo.mimeType }} · {{ photo.size }} 字节</MzText>
  <MzText v-if="video" class="camera-preview-panel__video">已领取录像 · {{ video.duration === undefined ? '后端未报告时长' : video.duration.toFixed(2) + ' 秒' }} · {{ video.size }} 字节</MzText>
  <!-- #ifdef APP -->
  <MzButton v-if="faceAvailable" class="camera-preview-panel__detect" variant="outline" :disabled="!photo || busy || recordPending" @tap="detectPhoto">检测当前照片的人脸几何</MzButton>
  <MzText v-if="faces" class="camera-preview-panel__faces">{{ faceJSON }}</MzText>
  <MzText v-if="faceAvailable" class="camera-preview-panel__note">人脸结果仅为本地位置几何，不做人脸识别。</MzText>
  <!-- #endif -->
  <MzButton class="camera-preview-panel__release" variant="text" :disabled="!cleanupPending || busy || recordPending" @tap="clearFiles">释放示例影像{{ cleanupPending ? `（${cleanupPending}）` : '' }}</MzButton>
  <MzText v-if="message" class="camera-preview-panel__note" role="alert">{{ message }}</MzText>
  <MzText class="camera-preview-panel__note">控件随真实能力显示。微信嵌入相机显式授权后才挂载；H5 需安全环境及浏览器媒体 API。对焦回执不保证光学效果。</MzText>
</MzView></template>
<style lang="scss">@use '@mizar/ui/theme' as theme;
.camera-preview-panel { display: flex; flex-direction: column; gap: 20rpx; width: 100%; min-width: 0; margin-top: 24rpx; padding-top: 32rpx; border-top: 2rpx solid theme.$color-border; }
.camera-preview-panel__title { font-size: 32rpx; font-weight: 600; color: theme.$color-text; }
.camera-preview-panel__note { font-size: 24rpx; line-height: 38rpx; color: theme.$color-text-secondary; }
.camera-preview-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; }
.camera-preview-panel__photo { width: 100%; height: 300rpx; background: theme.$color-background; border-radius: 24rpx; }
.camera-preview-panel__controls { display: flex; flex-direction: column; gap: 16rpx; }
.camera-preview-panel__faces { font-size: 22rpx; line-height: 34rpx; color: theme.$color-text-secondary; }
.camera-preview-panel__video { font-size: 24rpx; line-height: 38rpx; color: theme.$color-text; }
</style>
