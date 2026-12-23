<script setup lang="ts">
import { createImageProcessingDemo } from './image-processing-demo.ts';
import type { ImageDemoPhase, ImageDemoSnapshot } from './image-processing-demo.ts';
import { describeDetailError } from '../../detail-result.ts';
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown]; reset: []; focus: []; blur: [] }>();
const state = ref<ImageDemoSnapshot>({ busy: false, phase: 'idle', result: null, error: null, ownedCount: 0, retired: false });
const page = usePageContext();
const cropEnabled = ref(true), ratio = ref('square'), outputWidth = ref('1280'), detailsOpen = ref(false);
const ratios = [
  { id: 'square', label: '1:1', value: 1 }, { id: 'landscape', label: '4:3', value: 4 / 3 },
  { id: 'portrait', label: '3:4', value: 3 / 4 }, { id: 'wide', label: '16:9', value: 16 / 9 },
];
const aspectRatio = computed(() => ratios.find(item => item.id === ratio.value)?.value ?? 1);
const width = computed(() => /^\d+$/.test(outputWidth.value) ? Number(outputWidth.value) : 0);
const widthError = computed(() => width.value >= 1 && width.value <= 8192 ? '' : '请输入 1–8192 之间的整数宽度');
const locked = computed(() => state.value.busy || state.value.retired);
let unmounted = false;
const controller = createImageProcessingDemo(mz, {
  change(value) { if (!unmounted) state.value = value; },
  result(value) { if (!unmounted) emit('result', value); },
  failure(error) { if (!unmounted) emit('failure', error); },
});
const labels: Record<ImageDemoPhase, string> = {
  idle: '设置好参数后选择一张图片', choosing: '请选择图片，并在裁剪页确认', success: '图片已准备好',
  cancelling: '正在取消，请稍候', cancelled: '已取消，可以重新选择', releasing: '正在清除临时图片', released: '临时图片已清除', error: '本次处理未完成',
};
const status = computed(() => state.value.phase === 'choosing' && !cropEnabled.value ? '正在选择并处理图片' : labels[state.value.phase]);
const errorText = computed(() => {
  if (!state.value.error) return '';
  const detail = describeDetailError(state.value.error);
  if (detail.code === 'UNSUPPORTED') return '当前图片或能力暂不支持，请选择静态 JPEG / PNG 图片，并检查图片处理模块是否已启用。';
  if (detail.code === 'PERMISSION_DENIED') return '未获得图片访问权限，请检查授权后重试。';
  if (detail.code === 'TIMEOUT') return '处理超时，可以稍后重试，或选择较小的图片。';
  if (detail.code === 'RESOURCE_EXHAUSTED') return '图片过大，或上一项处理尚未结束，请稍后重试。';
  return `处理失败：${detail.error}`;
});
const json = computed(() => state.value.error ? JSON.stringify(describeDetailError(state.value.error), null, 2) : state.value.result ? JSON.stringify(state.value.result, null, 2) : '');
function sizeText(bytes: number) { return bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(2)} MB`; }
function changeRatio(value: string) { if (!locked.value) ratio.value = value; }
function preset(value: number) { if (!locked.value) outputWidth.value = String(value); }
async function choose() {
  if (locked.value || widthError.value) return;
  void mz.hideKeyboard().catch(() => {});
  emit('blur'); emit('reset');
  await controller.choose({ width: width.value, cropEnabled: cropEnabled.value, aspectRatio: aspectRatio.value });
}
async function release() { emit('reset'); await controller.release(); }
onHide(() => {
  emit('reset');
  // A native picker temporarily covers the same route. A real navigation
  // away has a different top-page receipt and must cancel this operation.
  let preservePicker = false;
  if (state.value.phase === 'choosing') {
    try { const pages = mz.getCurrentPages(); preservePicker = pages[pages.length - 1]?.key === page.key; }
    catch { /* No route receipt: use ordinary cancellation. */ }
  }
  void controller.hide({ preservePicker });
});
onShow(() => { controller.show(); });
onUnload(() => { void controller.dispose(); });
onUnmounted(() => { unmounted = true; void controller.dispose(); });
</script>

<template>
  <MzView class="image-processing-panel">
    <MzView class="image-processing-panel__heading"><MzText class="image-processing-panel__title">裁剪与压缩</MzText><MzText class="image-processing-panel__badge">本地处理</MzText></MzView>
    <MzText class="image-processing-panel__note">先设置比例和输出宽度。选图后自动打开裁剪页，确认后直接得到处理好的图片。</MzText>
    <MzView class="image-processing-panel__card image-processing-panel__settings">
      <MzView class="image-processing-panel__option"><MzView class="image-processing-panel__option-copy"><MzText class="image-processing-panel__subtitle">选图后裁剪</MzText><MzText class="image-processing-panel__hint">关闭后保留原图比例</MzText></MzView><MzSwitch v-model="cropEnabled" label="选图后裁剪" :disabled="locked" /></MzView>
      <MzView v-if="cropEnabled" class="image-processing-panel__ratios"><MzButton v-for="item in ratios" :key="item.id" size="small" :variant="ratio === item.id ? 'primary' : 'text'" class="image-processing-panel__chip" :aria-pressed="ratio === item.id ? 'true' : 'false'" :disabled="locked" @tap="changeRatio(item.id)">{{ item.label }}</MzButton></MzView>
      <MzView class="image-processing-panel__field"><MzField v-model="outputWidth" label="输出宽度" type="number" input-align="right" :maxlength="4" :disabled="locked" :error-message="widthError" @focus="emit('focus')" @blur="emit('blur')"><template #right-icon><MzText class="image-processing-panel__unit">px</MzText></template></MzField></MzView>
      <MzView class="image-processing-panel__presets"><MzButton v-for="value in [640, 960, 1280]" :key="value" size="small" :variant="width === value ? 'primary' : 'text'" class="image-processing-panel__preset" :disabled="locked" @tap="preset(value)">{{ value }} px</MzButton></MzView>
      <MzText class="image-processing-panel__hint image-processing-panel__width-note">高度自动保持比例，小图不会放大。</MzText>
    </MzView>
    <MzView class="image-processing-panel__actions"><MzButton class="image-processing-panel__choose" :disabled="locked || !!widthError" :loading="state.phase === 'choosing'" @tap="choose">{{ state.result ? '重新选择图片' : '选择图片' }}</MzButton><MzButton v-if="state.busy" variant="text" :disabled="state.phase === 'cancelling'" @tap="controller.cancel">取消选择</MzButton></MzView>
    <MzText class="image-processing-panel__status" role="status" aria-live="polite">{{ status }}</MzText>
    <MzText v-if="errorText" class="image-processing-panel__error" role="alert">{{ errorText }}</MzText>
    <MzView v-if="state.result" class="image-processing-panel__card image-processing-panel__result">
      <MzView class="image-processing-panel__heading"><MzText class="image-processing-panel__subtitle">处理结果</MzText><MzText class="image-processing-panel__badge">{{ state.result.image.mimeType === 'image/png' ? 'PNG' : 'JPEG' }}</MzText></MzView>
      <MzImage :src="state.result.image.path" mode="aspectFit" class="image-processing-panel__result-image" alt="处理后的图片" />
      <MzText class="image-processing-panel__result-size">{{ state.result.image.width }} × {{ state.result.image.height }} px · {{ sizeText(state.result.image.size) }}</MzText>
    </MzView>
    <MzView class="image-processing-panel__actions"><MzButton v-if="state.ownedCount" variant="text" :disabled="locked" @tap="release">清除临时图片</MzButton><MzButton variant="text" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起说明' : '处理说明与结果' }}</MzButton></MzView>
    <MzView v-if="detailsOpen" class="image-processing-panel__details"><MzText class="image-processing-panel__note">选择、裁剪和压缩由一次 mz.chooseMedia 调用完成；取消不会返回半成品，也不会修改原照片。支持静态 JPEG / PNG。像素宽度不等于文件体积，重新编码后 KB 数不保证减少。</MzText><MzText v-if="json" class="image-processing-panel__json" :selectable="true">{{ json }}</MzText></MzView>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
.image-processing-panel { display: flex; flex-direction: column; margin-top: 24rpx; }
.image-processing-panel__heading { display: flex; flex-direction: row; align-items: center; gap: 16rpx; min-width: 0; }
.image-processing-panel__title { flex: 1; color: theme.$color-text; font-size: 34rpx; line-height: 52rpx; font-weight: 600; }
.image-processing-panel__subtitle { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; font-weight: 600; }
.image-processing-panel__badge { flex-shrink: 0; padding: 6rpx 16rpx; border-radius: 20rpx; color: theme.$color-primary; background-color: #fff0f1; font-size: 22rpx; line-height: 32rpx; }
.image-processing-panel__note, .image-processing-panel__status { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; margin-top: 12rpx; }
.image-processing-panel__hint { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 36rpx; }
.image-processing-panel__status { margin-top: 20rpx; }
.image-processing-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 12rpx; margin-top: 24rpx; }
.image-processing-panel__actions > .mz-button { width: auto; align-self: flex-start; border-radius: 48rpx; }
.image-processing-panel__card { display: flex; flex-direction: column; padding: 24rpx; margin-top: 24rpx; background-color: #ffffff; border-radius: 28rpx; min-width: 0; }
.image-processing-panel__option { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 24rpx; }
.image-processing-panel__option-copy { display: flex; flex-direction: column; flex: 1; gap: 4rpx; }
.image-processing-panel__ratios, .image-processing-panel__presets { display: flex; flex-direction: row; flex-wrap: wrap; gap: 12rpx; margin-top: 16rpx; }
.image-processing-panel__chip, .image-processing-panel__preset { width: auto; min-width: 84rpx; padding: 10rpx 20rpx; min-height: 64rpx; border-radius: 36rpx; }
.image-processing-panel__field { margin-top: 24rpx; background-color: #f7f8fa; border-radius: 20rpx; overflow: hidden; }
.image-processing-panel__unit { margin-left: 16rpx; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.image-processing-panel__width-note { margin-top: 16rpx; }
.image-processing-panel__result .image-processing-panel__subtitle { flex: 1; }
.image-processing-panel__result-image { width: 100%; height: 400rpx; margin-top: 24rpx; border-radius: 20rpx; background-color: #f4f5f7; }
.image-processing-panel__result-size { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; font-weight: 600; margin-top: 16rpx; }
.image-processing-panel__error { color: theme.$color-primary; font-size: 24rpx; line-height: 40rpx; margin-top: 16rpx; }
.image-processing-panel__details { margin-top: 12rpx; }
.image-processing-panel__json { margin-top: 20rpx; color: theme.$color-text-secondary; font-family: monospace; font-size: 22rpx; line-height: 40rpx; white-space: pre-wrap; word-break: break-all; }
</style>
