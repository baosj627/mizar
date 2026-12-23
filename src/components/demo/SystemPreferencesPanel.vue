<script setup lang="ts">
import { describeDetailError } from '../../detail-result.ts';
import DemoResult from './DemoResult.vue';
const page = usePageContext();
const lifetime = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
const capability = ref(mz.getCapabilities().systemPreferences);
const result = ref<unknown>(null);
const events = ref(0);
const starting = ref(false);
const listening = ref(false);
const codecResult = ref<unknown>(null);
const detailsOpen = ref(false);
let retired = false, generation = 0, stopListener: (() => void) | undefined;
const alive = () => !retired && page.visible && !lifetime.getStats().disposed;
function refresh() { if (alive()) capability.value = mz.getCapabilities().systemPreferences; }
function stop() { generation++; stopListener?.(); stopListener = undefined; starting.value = false; listening.value = false; }
async function read() {
  if (!alive()) return; const revision = generation;
  try { const value = await mz.getSystemPreferences(); if (alive() && generation === revision) result.value = value; }
  catch (error) { if (alive() && generation === revision) result.value = describeDetailError(error); }
  finally { refresh(); }
}
async function listen() {
  if (!alive() || starting.value || listening.value) return;
  const revision = ++generation; starting.value = true; events.value = 0;
  try {
    const unsubscribe = await mz.onSystemPreferencesChange(value => { if (alive() && generation === revision) { result.value = value; events.value++; } });
    if (!alive() || generation !== revision) { unsubscribe(); return; }
    stopListener = unsubscribe; listening.value = true;
  } catch (error) { if (alive() && generation === revision) result.value = describeDetailError(error); }
  finally { if (generation === revision) starting.value = false; refresh(); }
}
function codecs() {
  if (!alive()) return;
  try {
    const text = 'Mizar 开阳 🌟';
    const buffer = mz.encodeUTF8(text), base64 = mz.arrayBufferToBase64(buffer);
    codecResult.value = { text, byteLength: buffer.byteLength, base64, decoded: mz.decodeUTF8(mz.base64ToArrayBuffer(base64)), binary: Array.from(new Uint8Array(mz.base64ToArrayBuffer('AAEC/w=='))) };
  } catch (error) { codecResult.value = describeDetailError(error); }
}
onShow(refresh);
onHide(stop);
onBeforeUnmount(() => { retired = true; stop(); lifetime.dispose(); });
</script>
<template>
  <MzCard class="system-preferences-panel" title="主题、语言与字号" description="查看系统公开的偏好，不修改主题、语言或设置。">
    <MzText class="system-preferences-panel__hint">只读取公开偏好，不更改系统设置；离开即停止观察。</MzText>
    <MzView class="system-preferences-panel__actions">
      <MzButton class="system-preferences-panel__read" :disabled="!capability.read" @tap="read">查看偏好</MzButton>
      <MzButton class="system-preferences-panel__listen" variant="outline" :disabled="!capability.subscribe || listening || starting" @tap="listen">开始观察</MzButton>
      <MzButton v-if="listening || starting" class="system-preferences-panel__stop" variant="text" :disabled="!listening && !starting" @tap="stop">停止观察</MzButton>
    </MzView>
    <MzText class="system-preferences-panel__state" role="status">{{ listening ? '正在观察' : '未开始观察' }} · 已收到 {{ events }} 次偏好信息</MzText>
    <DemoResult v-if="result" class="system-preferences-panel__result" :value="result" />
    <MzText class="system-preferences-panel__section-title">文字编码转换</MzText>
    <MzText class="system-preferences-panel__hint">本地示例，不读写文件、不联网。</MzText>
    <MzView class="system-preferences-panel__actions"><MzButton class="system-preferences-panel__codec" variant="outline" @tap="codecs">转换示例文字</MzButton></MzView>
    <DemoResult v-if="codecResult" class="system-preferences-panel__codec-result" :value="codecResult" />
    <MzButton class="system-preferences-panel__details-toggle" variant="text" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起说明' : '功能说明' }}</MzButton>
    <MzView v-if="detailsOpen" class="system-preferences-panel__details">
      <MzText class="system-preferences-panel__hint">App 读取并监听真实宿主偏好；H5 不提供 OS 字号与地区，微信只提供公开主题和语言。未知字段保留 null，不推断成默认值。</MzText>
      <MzText class="system-preferences-panel__hint">UTF-8 与 Base64 复用原通用实现，严格校验 Unicode，单次最多2 MiB。示例只处理固定文字与字节。</MzText>
      <MzButton class="system-preferences-panel__refresh" variant="outline" @tap="refresh">刷新可用功能</MzButton>
    </MzView>
  </MzCard>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.system-preferences-panel { margin-top: 36rpx; }
.system-preferences-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 20rpx; }
.system-preferences-panel__actions > .mz-button { flex: 1; min-width: 224rpx; }
.system-preferences-panel .mz-button { min-height: 88rpx; padding: 16rpx 24rpx; font-size: 28rpx; }
.system-preferences-panel .mz-button__label { font-size: 28rpx; line-height: 44rpx; }
.system-preferences-panel__hint, .system-preferences-panel__state { font-size: 24rpx; line-height: 42rpx; color: theme.$color-text-secondary; margin-top: 16rpx; }
.system-preferences-panel__section-title { font-size: 26rpx; line-height: 44rpx; font-weight: 600; color: theme.$color-text; margin-top: 32rpx; }
.system-preferences-panel__result, .system-preferences-panel__codec-result { padding: 24rpx; margin-top: 20rpx; border-radius: 20rpx; background-color: theme.$color-surface-muted; color: theme.$color-text; font-size: 24rpx; line-height: 38rpx; }
.system-preferences-panel__details-toggle,.system-preferences-panel__details .mz-button { margin-top: 20rpx; }
</style>
