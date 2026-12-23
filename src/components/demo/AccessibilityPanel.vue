<script setup lang="ts">
import type { AccessibilityInfo } from '@mizar/core';
const page = usePageContext(), busy = ref(false);
const detailsOpen = ref(false);
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown] }>();
let retired = false, revision = 0;
let readerRevision = 0, readerOff: (() => void) | undefined;
const readerWatching = ref(false), readerStarting = ref(false), readerInfo = ref<AccessibilityInfo | null>(null);
const readerStatus = computed(() => {
  const value = readerInfo.value;
  if (!value) return readerWatching.value ? '正在观察，系统状态发生变化后会显示在这里。' : '尚未开始观察。不切换读屏设置、不申请权限。';
  const state = (enabled: boolean | null) => enabled === null ? '未知' : enabled ? '启用' : '未启用';
  return `最近变化：读屏${state(value.screenReaderEnabled)}，无障碍${state(value.accessibilityEnabled)}，触摸探索${state(value.touchExplorationEnabled)}，语音反馈${state(value.spokenFeedbackEnabled)}。${readerWatching.value ? '' : '已停止观察，此结果不再刷新。'}`;
});
async function perform(announcement = false) {
  if (busy.value || retired || !page.visible) return;
  const stamp = ++revision; busy.value = true;
  try {
    const result = announcement ? await mz.announceForAccessibility({ text: '开阳无障碍演示。这条回执只表示系统已接受播报派发。' }) : await mz.getAccessibilityInfo();
    if (!retired && page.visible && stamp === revision) emit('result', result);
  } catch (error) { if (!retired && page.visible && stamp === revision) emit('failure', error); }
  finally { if (stamp === revision) busy.value = false; }
}
async function startReader() {
  if (busy.value || readerWatching.value || retired || !page.visible) return;
  const stamp = ++readerRevision, version = ++revision; busy.value = true; readerStarting.value = true; readerInfo.value = null;
  try {
    const off = await mz.onScreenReaderChange(value => {
      if (!retired && page.visible && stamp === readerRevision) { readerInfo.value = value; emit('result', { operation: 'onScreenReaderChange', value }); }
    });
    if (retired || !page.visible || stamp !== readerRevision) { off(); return; }
    readerOff = off; readerWatching.value = true;
    emit('result', { operation: 'onScreenReaderChange', observing: true, note: '仅监听状态，不启用读屏；首次基线不是变化' });
  } catch (error) { if (!retired && page.visible && stamp === readerRevision) emit('failure', error); }
  finally { if (version === revision) { busy.value = false; readerStarting.value = false; } }
}
function stopReader(report = false) {
  readerRevision++; const off = readerOff; readerOff = undefined; readerWatching.value = false;
  if (readerStarting.value) { revision++; busy.value = false; readerStarting.value = false; }
  try { off?.(); if (report && !retired && page.visible) emit('result', { operation: 'onScreenReaderChange', observing: false }); }
  catch (error) { if (report && !retired && page.visible) emit('failure', error); }
}
function hide() { revision++; busy.value = false; stopReader(); }
function dispose() { retired = true; hide(); }
onHide(hide); onUnload(dispose); onUnmounted(dispose);
</script>
<template>
  <MzView class="accessibility-panel">
    <MzText class="accessibility-panel__title">无障碍与读屏</MzText>
    <MzText class="accessibility-panel__note">查看系统读屏与字号状态，或让系统朗读一句示例。查询不改设置；播报是否有声音取决于系统读屏状态。</MzText>
    <MzView class="accessibility-panel__actions">
      <MzButton class="accessibility-panel__info" variant="outline" :disabled="busy" @tap="perform()">查看无障碍状态</MzButton>
      <MzButton class="accessibility-panel__announce" variant="outline" :disabled="busy" @tap="perform(true)">朗读示例文字</MzButton>
      <MzButton variant="outline" :disabled="busy || readerWatching" @tap="startReader">观察读屏变化</MzButton>
      <MzButton variant="text" :disabled="!readerWatching && !readerStarting" @tap="stopReader(true)">停止观察</MzButton>
    </MzView>
    <MzText class="accessibility-panel__note" role="status">{{ readerStatus }}</MzText>
    <MzButton class="accessibility-panel__details-toggle" variant="text" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起功能说明' : '了解读屏状态' }}</MzButton>
    <MzView v-if="detailsOpen" class="accessibility-panel__details">
      <MzText class="accessibility-panel__note">Android 的无障碍、语音服务和触摸探索分别显示，不据此推断具体读屏服务。首次查询只建基线，不算状态变化；开始观察后只接收真实系统变化，离开时停止。</MzText>
      <MzText class="accessibility-panel__note">播报回执只表示系统接受了派发，不表示朗读已完成。未知状态保持未知，不当作关闭；平台不支持时会明确提示。</MzText>
    </MzView>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.accessibility-panel { display: flex; flex-direction: column; gap: 20rpx; margin-top: 24rpx; padding-top: 32rpx; border-top: 2rpx solid theme.$color-border; }
.accessibility-panel__title { font-size: 32rpx; font-weight: 600; color: theme.$color-text; }
.accessibility-panel__note { font-size: 24rpx; line-height: 38rpx; color: theme.$color-text-secondary; }
.accessibility-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; }
</style>
