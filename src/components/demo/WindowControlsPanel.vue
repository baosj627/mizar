<script setup lang="ts">
import type { WindowController, ScreenOrientationState } from '@mizar/core';
import { describeDetailError } from '../../detail-result.ts';
const page = usePageContext(), busy = ref(false), output = ref<unknown>(null), cleanupPending = ref(false);
const rotationBusy = ref(false), rotationListening = ref(false), rotationOutput = ref<ScreenOrientationState | null>(null), rotationError = ref<ReturnType<typeof describeDetailError> | null>(null);
const detailsOpen = ref(false);
const lifetime = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
let retired = false, generation = 0, controller: WindowController | undefined;
let task: ReturnType<typeof lifetime.submit> | undefined;
let rotationGeneration = 0, stopOrientation: (() => void) | undefined;
const owned = () => !retired && !lifetime.getStats().disposed;
const current = (revision: number) => owned() && page.visible && generation === revision;
function check(revision: number) { if (!current(revision)) throw new MizarError('CANCELLED', '窗口演示已隐藏'); }
async function release() {
  const captured = controller;
  if (!captured) return;
  cleanupPending.value = true;
  await captured.dispose();
  if (controller === captured) { controller = undefined; cleanupPending.value = false; }
}
function stopRotation() { rotationGeneration++; const captured = stopOrientation; stopOrientation = undefined; rotationBusy.value = false; rotationListening.value = false; try { captured?.(); } catch (error) { rotationError.value = describeDetailError(error); } }
function hide() { generation++; stopRotation(); task?.cancel(); void release().catch(() => {}); }
function dispose() { if (retired) return; hide(); retired = true; lifetime.dispose(); }
onHide(hide); onUnload(dispose); onUnmounted(dispose);
async function listenRotation() {
  if (!owned() || !page.visible || rotationBusy.value || rotationListening.value) return;
  const revision = ++rotationGeneration; rotationBusy.value = true; rotationOutput.value = null; rotationError.value = null;
  const live = () => owned() && page.visible && rotationGeneration === revision;
  try {
    const captured = await mz.onScreenOrientationChange(value => { if (live()) rotationOutput.value = { ...value }; });
    if (!live()) { captured(); return; }
    stopOrientation = captured; rotationListening.value = true;
  } catch (error) { if (live()) rotationError.value = describeDetailError(error); }
  finally { if (rotationGeneration === revision) rotationBusy.value = false; }
}
async function run(operation: string, work: (revision: number) => Promise<unknown>) {
  if (busy.value || !owned() || !page.visible) return;
  busy.value = true; const revision = ++generation; output.value = null;
  let actual: Promise<unknown> | undefined;
  try {
    task = lifetime.submit(context => { context.throwIfCancelled(); check(revision); actual = work(revision); return actual; });
    const result = await task.result;
    if (current(revision)) output.value = { operation, seq: revision, result };
  } catch (error) { if (current(revision)) output.value = { operation, seq: revision, ...describeDetailError(error) }; }
  finally { await actual?.catch(() => {}); task = undefined; if (owned()) busy.value = false; }
}
function read() { return run('read', async revision => {
  const capabilities = await mz.getWindowControlCapabilities(); check(revision);
  const bars = await mz.getSystemBars(); check(revision);
  const orientation = await mz.getScreenOrientation(); check(revision);
  return { capabilities, bars, orientation };
}); }
function cycle(kind: 'bars' | 'orientation') { return run(kind, async revision => {
  if (controller) throw new MizarError('RESOURCE_EXHAUSTED', '先重试恢复原窗口请求');
  const capabilities = await mz.getWindowControlCapabilities(); check(revision);
  const query = kind === 'bars' ? () => mz.getSystemBars() : () => mz.getScreenOrientation();
  if (kind === 'bars' ? !capabilities.systemBars.statusBar.styles.includes('light') : !capabilities.orientation.policies.includes('portrait')) throw new MizarError('UNSUPPORTED', '当前宿主没有该窗口控制分支');
  const before = await query(); check(revision);
  const captured = mz.createWindowController({ pageKey: page.key }); controller = captured;
  try {
    const requested = kind === 'bars' ? await captured.setSystemBars({ statusBar: { style: 'light' } }) : await captured.lockOrientation({ orientation: 'portrait' }); check(revision);
    const changed = await query(); check(revision);
    const restored = kind === 'bars' ? await captured.restoreSystemBars() : await captured.restoreOrientation(); check(revision);
    const after = await query(); check(revision);
    return { kind, before, requested, changed, restored, after };
  } finally { await release(); }
}); }
function retryRelease() { return run('release', async () => { await release(); return { pendingCleanup: cleanupPending.value }; }); }
</script>
<template><MzCard class="window-controls" title="系统栏与屏幕方向">
  <MzText class="window-controls__hint">试用后自动恢复。请求竖屏不保证设备立即转屏。</MzText>
  <MzView class="window-controls__actions"><MzButton class="window-controls__read" :disabled="busy" @tap="read">查看窗口状态</MzButton></MzView>
  <MzText class="window-controls__section">窗口外观</MzText>
  <MzView class="window-controls__actions">
    <MzButton class="window-controls__bars" variant="outline" :disabled="busy || cleanupPending" @tap="cycle('bars')">浅色状态栏</MzButton>
    <MzButton class="window-controls__orientation" variant="outline" :disabled="busy || cleanupPending" @tap="cycle('orientation')">试用竖屏</MzButton>
  </MzView>
  <MzText class="window-controls__section">旋转观察</MzText>
  <MzView class="window-controls__actions">
    <MzButton class="window-controls__rotation-listen" variant="outline" :loading="rotationBusy" :disabled="busy || rotationBusy || rotationListening" @tap="listenRotation">开始观察</MzButton>
    <MzButton class="window-controls__rotation-stop" variant="text" :disabled="!rotationBusy && !rotationListening" @tap="stopRotation">停止观察</MzButton>
  </MzView>
  <MzText class="window-controls__rotation-status">{{ rotationBusy ? '正在建立原生监听…' : rotationListening ? '已监听，等待实际方向变化' : '尚未监听或已停止' }}</MzText>
  <MzText v-if="rotationOutput" class="window-controls__rotation-result" :selectable="true">{{ JSON.stringify(rotationOutput, null, 2) }}</MzText>
  <MzText v-if="rotationError" class="window-controls__rotation-error" :selectable="true">{{ JSON.stringify(rotationError, null, 2) }}</MzText>
  <MzView v-if="cleanupPending" class="window-controls__recovery"><MzText class="window-controls__hint">窗口恢复尚未完成，请重试。</MzText><MzButton class="window-controls__release" variant="outline" :disabled="busy || !cleanupPending" @tap="retryRelease">重试恢复</MzButton></MzView>
  <MzText v-if="output" class="window-controls__result" :selectable="true">{{ JSON.stringify(output, null, 2) }}</MzText>
  <MzButton class="window-controls__details-toggle" variant="text" :disabled="false" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起说明' : '操作说明' }}</MzButton>
  <MzView v-if="detailsOpen"><MzText class="window-controls__hint">只在点击后操作当前页窗口，不隐藏系统栏。改变后读取并恢复；失败会保留恢复请求。</MzText><MzText class="window-controls__hint">方向监听只回传实际变化，不回调初次基线，不主动锁定方向；键盘变化不是旋转。</MzText></MzView>
</MzCard></template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.window-controls { margin-top: 36rpx; }
.window-controls__hint,.window-controls__rotation-status { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.window-controls__section { margin-top: 32rpx; font-size: 26rpx; line-height: 44rpx; font-weight: 600; color: theme.$color-text; }
.window-controls__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 20rpx; }
.window-controls__actions > .mz-button { flex: 1; min-width: 224rpx; }
.window-controls .mz-button { min-height: 88rpx; padding: 16rpx 24rpx; font-size: 28rpx; }
.window-controls .mz-button__label { font-size: 28rpx; line-height: 44rpx; }
.window-controls__details-toggle,.window-controls__recovery { margin-top: 24rpx; }
.window-controls__recovery .mz-button { margin-top: 16rpx; }
.window-controls__result,.window-controls__rotation-result,.window-controls__rotation-error { width: 100%; font-size: 24rpx; line-height: 38rpx; color: theme.$color-text; word-break: break-all; margin-top: 24rpx; }
.window-controls__rotation-error { color: theme.$color-primary; }
</style>
