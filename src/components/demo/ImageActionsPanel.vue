<script setup lang="ts">
import { createImageActionsDemo, imageActionsFixtureText } from './image-actions-demo.ts';
import type { ImageActionsPhase, ImageActionsSnapshot } from './image-actions-demo.ts';
import { describeDetailError } from '../../detail-result.ts';
declare const __MIZAR_DEMO_API__: string;
const props = defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown] }>();
let retired = false;
const state = ref<ImageActionsSnapshot>();
const detailsOpen = ref(false);
const controller = createImageActionsDemo(mz, __MIZAR_DEMO_API__, {
  change(value) { if (!retired) state.value = value; },
  result(value) { if (!retired) emit('result', value); },
  failure(error) { if (!retired) emit('failure', error); },
});
state.value = controller.snapshot();
const busy = computed(() => !!props.disabled || state.value!.busy || state.value!.retired || retired);
const canAcquire = computed(() => !busy.value && state.value!.capabilities.operations.getImageInfo && state.value!.capabilities.operations.releaseFiles);
const labels: Record<ImageActionsPhase, string> = {
  idle: '尚未选择图片', choosing: '等待用户选择图片', downloading: '正在下载固定二维码示例', inspecting: '正在读取已拥有图片的信息', ready: '图片已就绪；识码和保存均需另行点击',
  scanning: '正在识别图片中的二维码', confirming: '等待保存确认，尚未调用相册写入', saving: '正在等待系统相册写入回执', success: '已取得实际操作回执', declined: '已取消保存确认，没有调用相册写入',
  cancelling: '正在取消本次等待并处理迟到结果', cancelled: '等待已取消；系统界面可能仍需手动退出', releasing: '正在释放本示例临时文件', released: '本示例临时文件已释放', error: '操作未完成，请查看实际错误',
};
const capabilityJson = computed(() => JSON.stringify(state.value!.capabilities, null, 2));
const json = computed(() => JSON.stringify({ source: state.value!.source, result: state.value!.result, saveOutcome: state.value!.saveOutcome, ...(state.value!.error ? { error: describeDetailError(state.value!.error) } : {}) }, null, 2));
function choose() { if (canAcquire.value && state.value!.capabilities.operations.chooseMedia) void controller.choose(); }
function download() { if (canAcquire.value && controller.fixture.enabled && state.value!.capabilities.operations.downloadFile) void controller.downloadFixture(); }
function scan() { if (!busy.value && state.value!.source && state.value!.capabilities.operations.scanImage) void controller.scan(); }
function save() { if (!busy.value && state.value!.source && state.value!.capabilities.operations.saveImageToPhotosAlbum && state.value!.capabilities.overlay) void controller.save(); }
function release() { if (!busy.value) void controller.release(); }
function dispose() { retired = true; void controller.dispose(); }
onHide(() => { void controller.hide(); });
onShow(() => { if (!retired) controller.show(); });
onUnload(dispose); onUnmounted(dispose);
</script>

<template>
  <MzView v-if="state" class="image-actions-panel">
    <MzText class="image-actions-panel__title">图片识码与保存到相册</MzText>
    <MzText class="image-actions-panel__note">选择 JPEG / PNG 后，可识别二维码或保存到相册。不上传，也不自动打开二维码链接。</MzText>
    <MzView class="image-actions-panel__actions"><MzButton class="image-actions-panel__choose" :disabled="!canAcquire || !state.capabilities.operations.chooseMedia" @tap="choose">选择图片</MzButton>
    <MzButton class="image-actions-panel__fixture" variant="text" :disabled="!canAcquire || !controller.fixture.enabled || !state.capabilities.operations.downloadFile" @tap="download">下载示例图</MzButton></MzView>
    <MzView v-if="state.source" class="image-actions-panel__source">
      <MzImage :src="state.source.file.path" mode="aspectFit" class="image-actions-panel__image" />
      <MzText class="image-actions-panel__note">来源：{{ state.source.origin === 'fixture' ? '自有固定二维码' : '用户主动选择的图片' }} · {{ state.source.file.name || '未提供文件名' }} · {{ state.source.file.size }} 字节 · {{ state.source.info.width }} × {{ state.source.info.height }}</MzText>
    </MzView>
    <MzView v-if="state.source" class="image-actions-panel__actions"><MzButton class="image-actions-panel__scan" variant="outline" :disabled="busy || !state.source || !state.capabilities.operations.scanImage" @tap="scan">识别二维码</MzButton>
    <MzButton class="image-actions-panel__save" variant="outline" :disabled="busy || !state.source || !state.capabilities.operations.saveImageToPhotosAlbum || !state.capabilities.overlay" @tap="save">保存到相册</MzButton></MzView>
    <MzText v-if="!state.capabilities.operations.saveImageToPhotosAlbum" class="image-actions-panel__unsupported">当前平台不支持系统相册写入；H5 不以下载文件冒充保存到相册。</MzText>
    <MzText class="image-actions-panel__note">保存前会再次确认，可能出现系统权限提示。取消或超时不保证未保存，不会自动重试；请先检查相册再决定是否重试。临时文件释放不会删除已写入相册的图片。</MzText>
    <MzText v-if="state.saveOutcome === 'unknown'" class="image-actions-panel__warning" role="status">最近一次保存结果不确定；图片可能已写入系统相册，请先检查，勿直接重试。</MzText>
    <MzButton v-if="state.busy" class="image-actions-panel__cancel" variant="text" :disabled="!state.busy || state.phase === 'cancelling' || state.phase === 'releasing'" @tap="controller.cancel">取消等待</MzButton>
    <MzText class="image-actions-panel__status" role="status" aria-live="polite">{{ labels[state.phase] }}</MzText>
    <MzView class="image-actions-panel__actions"><MzButton v-if="state.ownedCount" class="image-actions-panel__release" variant="text" :disabled="busy || !state.ownedCount" @tap="release">清除示例图</MzButton><MzButton variant="text" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起说明' : '支持与结果' }}</MzButton></MzView>
    <MzView v-if="detailsOpen">
      <MzText class="image-actions-panel__note">能力布尔值不保证当前设备、格式或权限可用。本例仅请求 QR 二维码；仅支持静态 JPEG / PNG，实际错误会原样展示。</MzText>
      <MzText class="image-actions-panel__capabilities" :selectable="true">{{ capabilityJson }}</MzText>
      <MzText class="image-actions-panel__note">二维码示例仅在 development 环境从已配置的本机服务显式下载；预期文本 {{ imageActionsFixtureText }}。不会把所选图片发给该服务。</MzText>
      <MzText v-if="controller.fixture.enabled" class="image-actions-panel__endpoint">{{ controller.fixture.url }}</MzText>
      <MzText class="image-actions-panel__json" :selectable="true">{{ json }}</MzText>
      <MzText class="image-actions-panel__note">离页取消等待并释放本示例图片。系统选择器或确认弹层可能仍需手动退出；离页后迟到的确认不会触发保存。临时图片由本示例独立持有。</MzText>
    </MzView>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
.image-actions-panel, .image-actions-panel__source { display: flex; flex-direction: column; min-width: 0; }
.image-actions-panel { margin-top: 36rpx; }
.image-actions-panel > .mz-button { margin-top: 20rpx; width: auto; align-self: flex-start; }
.image-actions-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 28rpx; }
.image-actions-panel__actions > .mz-button { width: auto; min-width: 224rpx; max-width: 100%; min-height: 88rpx; padding: 20rpx 32rpx; }
.image-actions-panel__title { color: theme.$color-text; font-size: 32rpx; line-height: 50rpx; font-weight: 600; }
.image-actions-panel__note, .image-actions-panel__status, .image-actions-panel__unsupported { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 44rpx; margin-top: 16rpx; }
.image-actions-panel__warning { color: theme.$color-primary; font-size: 24rpx; line-height: 44rpx; margin-top: 16rpx; }
.image-actions-panel__capabilities, .image-actions-panel__json, .image-actions-panel__endpoint { color: theme.$color-text-secondary; font-family: monospace; font-size: 22rpx; line-height: 40rpx; margin-top: 20rpx; white-space: pre-wrap; word-break: break-all; }
.image-actions-panel__image { width: 440rpx; height: 440rpx; max-width: 100%; margin-top: 24rpx; background-color: #e9e8f0; }
</style>
