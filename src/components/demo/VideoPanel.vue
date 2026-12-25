<script setup lang="ts">
import type { MizarError } from '@mizar/core';
import CapabilityIcon from '../CapabilityIcon.vue';
import { videoSample } from './video-sample.ts';

const address = ref(videoSample.src), source = ref(''), visible = ref(false), active = ref(true);
const title = ref(''), mode = ref<'auto' | 'custom'>('custom');
const playerTitle = computed(() => title.value || (source.value === videoSample.src ? videoSample.title : ''));
const busy = ref(false), available = ref(mz.getVideoCapabilities().embedded), codeOpen = ref(false);
const fullscreenAvailable = ref(mz.getVideoCapabilities().embeddedFullscreen), fullScreen = ref(false);
const message = ref('点击后加载示例，不会自动播放。'), facts = ref('');
const modes = [{ value: 'custom', label: '统一控制栏' }, { value: 'auto', label: '平台默认' }];
const snippet = computed(() => `<MzVideo\n  src="${videoSample.src}"\n  title="${videoSample.title}"\n  controls-mode="${mode.value}"\n  height="420rpx"\n  :autoplay="false"\n  @error="handleError"\n/>`);
let retired = false, revision = 0;
function close() { revision++; visible.value = false; source.value = ''; facts.value = ''; fullScreen.value = false; }
function report(error: unknown) {
  if (retired) return;
  const value = error as MizarError | null;
  message.value = value?.code === 'UNSUPPORTED' ? '当前构建未提供页面内视频，请更新基座或启用 videoPlayer。' : value?.code === 'CANCELLED' ? '本次操作已取消' : '视频没有加载成功，请检查地址、网络或媒体格式后重试。';
}
async function load() {
  if (retired || busy.value || !active.value || !available.value || !address.value.trim()) return;
  close(); const current = revision; busy.value = true;
  try {
    await nextTick();
    if (retired || !active.value || current !== revision) return;
    source.value = address.value.trim(); visible.value = true; message.value = '正在准备视频…';
  } finally { busy.value = false; }
}
async function loadSample() { address.value = videoSample.src; title.value = ''; await load(); }
function ready() { message.value = '已就绪，点击播放按钮开始体验'; }
function time(value: { currentTime: number; duration: number }) { facts.value = `${Math.floor(value.currentTime)} / ${Math.floor(value.duration)} 秒`; }
function fullscreenChange(value: { fullScreen: boolean }) { fullScreen.value = value.fullScreen; message.value = value.fullScreen ? '已进入全屏，退出后继续当前播放' : '已回到页面内，保留当前播放状态'; }
async function localVideo() {
  if (retired || busy.value) return;
  close(); busy.value = true;
  try { await nextTick(); if (!retired && active.value) await mz.navigateTo({ url: '/pages/detail?id=media&demo=video' }); }
  catch (error) { report(error); }
  finally { busy.value = false; }
}
onMounted(async () => { try { await mz.getWindowInfo(); } catch {} if (!retired) { const capabilities = mz.getVideoCapabilities(); available.value = capabilities.embedded; fullscreenAvailable.value = capabilities.embeddedFullscreen; } });
onHide(() => { active.value = false; close(); });
onShow(() => { active.value = true; });
onUnload(() => { retired = true; close(); });
onUnmounted(() => { retired = true; close(); });
</script>

<template>
  <MzView class="video-demo">
    <MzView v-if="!visible" class="video-demo__welcome">
      <MzView class="video-demo__symbol"><CapabilityIcon name="media" :size="36" /></MzView>
      <MzText class="video-demo__title">让画面成为主角</MzText>
      <MzText class="video-demo__description">播放、进度、倍速与静音，轻点即可操作。</MzText>
      <MzButton class="video-demo__start" :disabled="busy || !available" @tap="loadSample">加载示例视频</MzButton>
      <MzText class="video-demo__caption">{{ videoSample.caption }}</MzText>
    </MzView>
    <MzVideo v-if="visible && active" :src="source" :title="playerTitle" :controls-mode="mode" height="420rpx" :autoplay="false" :controls="true" object-fit="contain" @ready="ready" @error="report" @timeupdate="time" @fullscreenchange="fullscreenChange" @play="message = '正在播放'" @pause="message = '已暂停'" @ended="message = '播放结束'" />
    <MzText v-if="!available" class="video-demo__caption">当前构建未提供页面内视频，启用 videoPlayer 并更新基座后即可体验。</MzText>
    <MzView v-if="visible" class="video-demo__status"><MzText class="video-demo__caption" role="status" aria-live="polite">{{ message }}</MzText><MzText class="video-demo__clock">{{ fullScreen ? '全屏' : '页面内' }} · {{ facts }}</MzText></MzView>
    <MzView class="video-demo__section">
      <MzText class="video-demo__section-title">控制栏</MzText>
      <MzSubsection v-model="mode" :items="modes" />
      <MzText class="video-demo__caption">统一控制栏轻点显隐，播放时约 3 秒收起；暂停时常显。拖动进度条定位，点击倍速或静音切换。微信始终使用原生控件。</MzText>
      <MzText class="video-demo__caption">{{ fullscreenAvailable ? '点击播放器右下角进入全屏，使用退出按钮回到页面内。保持同一个播放器的进度、暂停状态、倍速与静音；系统返回会先退出全屏。' : '当前环境未提供内嵌视频全屏。App 请启用 videoPlayer 并更新基座；H5 与微信取决于平台视频能力。' }}</MzText>
    </MzView>
    <MzView class="video-demo__section">
      <MzText class="video-demo__section-title">换成自己的视频</MzText>
      <MzInput v-model="address" label="视频地址" placeholder="输入 HTTP(S) 视频地址" :disabled="busy" />
      <MzInput v-model="title" label="视频标题" :placeholder="address.trim() === videoSample.src ? videoSample.title : '选填'" :disabled="busy" />
      <MzView class="video-demo__actions"><MzButton :disabled="busy || !available || !address.trim()" @tap="load">加载这个地址</MzButton><MzButton variant="outline" :disabled="busy || !visible" @tap="close(); message = '播放器已关闭'">关闭播放器</MzButton></MzView>
      <MzText class="video-demo__caption">HTTP(S) 地址直接播放，不先下载整段视频；本演示不会上传任何文件。</MzText>
      <MzCell title="选择本地视频" description="相册文件、独立播放、封面与压缩" clickable arrow @tap="localVideo" />
    </MzView>
    <MzButton variant="text" size="small" @tap="codeOpen = !codeOpen">{{ codeOpen ? '收起代码' : '查看组件用法' }}</MzButton>
    <MzText v-if="codeOpen" class="video-demo__code" :selectable="true">{{ snippet }}</MzText>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
.video-demo { display: flex; flex-direction: column; width: 100%; gap: 24rpx; }
.video-demo__welcome { display: flex; flex-direction: column; align-items: center; padding: 48rpx 32rpx 36rpx; border-radius: 32rpx; background-color: #171d29; }
.video-demo__symbol { display: flex; align-items: center; justify-content: center; width: 112rpx; height: 112rpx; border-radius: 36rpx; background-color: #2a3243; }
.video-demo__title { margin-top: 28rpx; color: #ffffff; font-size: 36rpx; line-height: 52rpx; font-weight: 600; }
.video-demo__description { margin-top: 12rpx; color: #c0c8d5; font-size: 25rpx; line-height: 40rpx; text-align: center; }
.video-demo__start { margin-top: 36rpx; width: 100%; }
.video-demo__welcome .video-demo__caption { color: #aab4c5; text-align: center; }
.video-demo__caption { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; margin-top: 16rpx; }
.video-demo__section { display: flex; flex-direction: column; padding: 28rpx; gap: 20rpx; border-radius: 28rpx; background-color: theme.$color-surface; }
.video-demo__section-title { color: theme.$color-text; font-size: 28rpx; line-height: 42rpx; font-weight: 600; }
.video-demo__actions,.video-demo__status { display: flex; flex-direction: row; align-items: center; gap: 16rpx; }
.video-demo__actions > .mz-button { flex: 1; min-width: 0; }
.video-demo__status .video-demo__caption { flex: 1; margin-top: 0; }
.video-demo__clock { flex-shrink: 0; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.video-demo__code { padding: 24rpx; color: theme.$color-text-secondary; font-family: monospace; font-size: 22rpx; line-height: 38rpx; white-space: pre-wrap; word-break: break-all; }
</style>
