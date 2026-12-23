<script setup lang="ts">
import { createDocumentPickerDemo } from './document-picker-demo.ts';
import type { DocumentDemoPhase, DocumentDemoSnapshot } from './document-picker-demo.ts';
import { describeDetailError } from '../../detail-result.ts';
import DemoResult from './DemoResult.vue';
const props = defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown] }>();
const state = ref<DocumentDemoSnapshot>({ busy: false, phase: 'idle', result: null, error: null, ownedCount: 0, retired: false });
let retired = false;
const detailsOpen = ref(false);
const controller = createDocumentPickerDemo(mz, {
  change(value) { if (!retired) state.value = value; },
  result(value) { if (!retired) emit('result', value); },
  failure(error) { if (!retired) emit('failure', error); },
});
const labels: Record<DocumentDemoPhase, string> = { idle: '尚未选择文档', choosing: '请在弹出的窗口选择文档', success: '已取得文件信息，没有打开或上传', cancelling: '正在停止等待，请在选择窗口中返回', cancelled: '已停止等待，选择窗口可能仍需手动退出', releasing: '正在清理临时副本…', released: '本次临时副本已清理', error: '操作未完成' };
const disabled = computed(() => !!props.disabled || state.value.busy || state.value.retired || retired);
const resultValue = computed(() => state.value.error ? describeDetailError(state.value.error) : state.value.result);
function choose(count: number) { if (!disabled.value) void controller.run(count); }
function release() { if (!disabled.value) void controller.release(); }
function dispose() { retired = true; void controller.dispose(); }
onHide(() => { void controller.hide(); });
onShow(() => { if (!retired) controller.show(); });
onUnload(dispose); onUnmounted(dispose);
</script>
<template>
  <MzView class="document-picker-panel">
    <MzText class="document-picker-panel__title">选择手机里的文档</MzText>
    <MzText class="document-picker-panel__note">点击后打开系统选择窗口；微信中选择聊天文件。这里只看文件名与大小，不打开、不解析内容，也不上传。</MzText>
    <MzText class="document-picker-panel__note">选中文档会生成临时副本，原文件不变。每个文件最多 50 MiB，等待最多 120 秒；不会用于上方的示例上传。</MzText>
    <MzButton class="document-picker-panel__choose" :disabled="disabled" @tap="choose(1)">选择一个文档</MzButton>
    <MzButton class="document-picker-panel__multiple" variant="outline" :disabled="disabled" @tap="choose(3)">多选文档，最多 3 个</MzButton>
    <MzText class="document-picker-panel__note">停止等待或超时不保证选择窗口已关闭，可能还需在窗口中手动返回。</MzText>
    <MzButton class="document-picker-panel__cancel" variant="text" :disabled="!state.busy || state.phase !== 'choosing'" @tap="controller.cancel">停止等待</MzButton>
    <MzText class="document-picker-panel__status" role="status" aria-live="polite">{{ labels[state.phase] }}</MzText>
    <MzView v-if="state.result" class="document-picker-panel__files">
      <MzText class="document-picker-panel__note">来自{{ state.result.source === 'message' ? '微信聊天文件' : '系统选择窗口' }}</MzText>
      <MzView v-for="(file, index) in state.result.files" :key="file.id" class="document-picker-panel__file">
        <MzText class="document-picker-panel__filename">{{ file.name || '未提供文件名' }}</MzText>
        <MzText class="document-picker-panel__note">{{ index + 1 }} · {{ file.size }} 字节 · {{ file.mimeType || '未提供文件类型' }}</MzText>
      </MzView>
    </MzView>
    <MzText v-if="state.ownedCount" class="document-picker-panel__note">有 {{ state.ownedCount }} 个临时副本。清理只删除这些副本，原文档不变；离开页面也会尝试清理，失败可重试。</MzText>
    <MzButton class="document-picker-panel__release" variant="text" :disabled="disabled || !state.ownedCount" @tap="release">清理临时副本</MzButton>
    <DemoResult v-if="resultValue" class="document-picker-panel__json" :value="resultValue" title="文档选择结果" />
    <MzButton variant="text" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起文档选择说明' : '查看文档选择说明' }}</MzButton>
    <MzText v-if="detailsOpen" class="document-picker-panel__note">这里只读取元信息，建立应用内临时副本，不将文档接入文件传输示例。取消和超时只结束等待，不把取消当作空文档；之后才返回的文件会清理。</MzText>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.document-picker-panel { display: flex; flex-direction: column; margin-top: 52rpx; }
.document-picker-panel > .mz-button { margin-top: 20rpx; }
.document-picker-panel__title { color: theme.$color-text; font-size: 32rpx; line-height: 50rpx; font-weight: 600; }
.document-picker-panel__note, .document-picker-panel__status { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 44rpx; margin-top: 16rpx; }
.document-picker-panel__files, .document-picker-panel__file { display: flex; flex-direction: column; }
.document-picker-panel__file { padding: 24rpx; margin-top: 20rpx; border-radius: 24rpx; background-color: theme.$color-surface-muted; }
.document-picker-panel__filename { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; word-break: break-all; }
.document-picker-panel__json { margin-top: 24rpx; }
</style>
