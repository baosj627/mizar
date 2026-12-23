<script setup lang="ts">
import { computed, onHide, onShow, onUnload, onUnmounted, ref, shallowRef, usePageContext, watch } from '@mizar/vue';
import { mz } from '@mizar/core';
import type { ImageSignatureStroke } from '@mizar/core';
import { MzView, MzText, MzButton, MzSignatureControl } from '@mizar/ui-platform';
import type { MzSignatureError, MzSignatureProps, MzSignatureReceipt, MzSignatureSnapshot } from './signature.ts';
import { cloneSignature, signatureDocumentValid } from './signature-geometry.ts';
import { createSignatureController } from './signature-controller.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<MzSignatureProps>(), { modelValue: () => [], width: 640, height: 320, color: '#1E2330', lineWidth: 3, background: '#00000000', label: '手写签名区域' });
const emit = defineEmits<{ 'update:modelValue': [value: ImageSignatureStroke[]]; change: [value: ImageSignatureStroke[]]; confirm: [receipt: MzSignatureReceipt]; error: [error: MzSignatureError]; limit: [] }>();
const input = ref<{ cancel(): void }>(); const drawing = ref(false); const message = ref(''); let mounted = true;
const state = shallowRef<MzSignatureSnapshot>({ busy: false, result: null, cleanupPending: 0, hidden: false, disposed: false });
function report(error: MzSignatureError) { if (mounted) { message.value = String((error.error as { message?: unknown })?.message ?? error.error); emit('error', error); } else if (error.operation === 'release') console.warn('[Mizar:signature:cleanup]', error.error); }
const controller = createSignatureController(mz, { change: value => { if (mounted) state.value = value; }, confirm: receipt => { if (mounted) emit('confirm', receipt); }, error: report });
if (!usePageContext().visible) void controller.hide();
const valid = computed(() => signatureDocumentValid(props.width, props.height, props.modelValue, props.color, props.lineWidth, props.background));
const locked = computed(() => props.disabled || state.value.hidden || state.value.disposed || state.value.busy);
const displayHeight = computed(() => props.surfaceHeight === undefined ? designPx(200) : Number.isFinite(props.surfaceHeight) ? Math.max(80, Math.min(1024, props.surfaceHeight)) : 200);
function update(value: ImageSignatureStroke[]) { input.value?.cancel(); controller.invalidate(); message.value = ''; const next = cloneSignature(value); emit('update:modelValue', next); emit('change', cloneSignature(next)); }
function stroke(value: ImageSignatureStroke) { if (!locked.value && valid.value) update([...props.modelValue, value]); }
function clear() { if (!locked.value) update([]); }
function undo() { if (!locked.value && props.modelValue.length) update(props.modelValue.slice(0, -1)); }
function exportImage() {
  if (locked.value || drawing.value || !valid.value || !props.modelValue.length) return Promise.resolve(false);
  message.value = '';
  return controller.render({ width: props.width, height: props.height, strokes: cloneSignature(props.modelValue), background: props.background, timeout: props.timeout });
}
function limit() { message.value = '达到笔迹数量上限，本笔未提交；请撤销或清空后继续'; emit('limit'); }
watch(() => [props.modelValue, props.width, props.height, props.background], () => controller.invalidate(), { deep: true });
watch(() => props.disabled, disabled => { if (disabled) { input.value?.cancel(); controller.invalidate(); } });
onHide(() => { input.value?.cancel(); void controller.hide(); }); onShow(controller.show);
onUnload(() => { input.value?.cancel(); void controller.dispose(); }); onUnmounted(() => { mounted = false; void controller.dispose(); });
defineExpose({ clear, undo, exportImage, cancel: () => { input.value?.cancel(); controller.invalidate(); }, release: controller.release, takeResult: controller.takeResult, retryCleanup: controller.retryCleanup, getSnapshot: controller.snapshot });
</script>
<template>
  <MzView class="mz-signature" data-test="signature">
    <MzSignatureControl ref="input" :strokes="modelValue" :width="width" :height="height" :surface-height="displayHeight" :color="color" :line-width="lineWidth" :background="background" :label="label" :disabled="locked || !valid" @stroke="stroke" @drawing="drawing = $event" @unavailable="report({ operation: 'input', error: $event })" @limit="limit" />
    <MzText class="mz-signature__status" role="status">{{ valid ? `${modelValue.length} 笔 · ${width} × ${height} 像素` : '签名尺寸、颜色或笔迹参数无效' }}</MzText>
    <MzView class="mz-signature__actions"><MzButton class="mz-signature__action mz-signature__undo" variant="outline" :disabled="locked || !modelValue.length" @tap="undo">撤销一笔</MzButton><MzButton class="mz-signature__action mz-signature__clear" variant="outline" :disabled="locked || (!modelValue.length && !drawing)" @tap="clear">清空笔迹</MzButton><MzButton class="mz-signature__action mz-signature__export" :disabled="locked || drawing || !valid || !modelValue.length" @tap="exportImage">导出 PNG</MzButton></MzView>
    <MzButton v-if="state.busy" class="mz-signature__cancel" variant="text" @tap="controller.invalidate">取消导出等待</MzButton>
    <MzButton v-if="state.result || state.cleanupPending" class="mz-signature__release" variant="text" @tap="controller.release">释放未领取签名图片</MzButton>
    <MzText v-if="message" class="mz-signature__error" role="alert">{{ message }}</MzText>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-signature { display: flex; flex-direction: column; width: 100%; min-width: 0; }
.mz-signature__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 12rpx; margin-top: 16rpx; }
.mz-signature__action { flex: 1; width: auto; min-width: 128rpx; padding-left: 8rpx; padding-right: 8rpx; }
.mz-signature__status { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; margin-top: 16rpx; }
.mz-signature__error { color: theme.$color-danger; font-size: 24rpx; line-height: 40rpx; margin-top: 16rpx; }
</style>
