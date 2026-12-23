<script setup lang="ts">
import type { CanvasContext, ManagedImage } from '@mizar/core';
import DemoResult from './DemoResult.vue';
const props = withDefaults(defineProps<{ disabled?: boolean; previewOnMount?: boolean }>(), { previewOnMount: false });
const state = ref<{ busy: boolean; image: ManagedImage | null; output: unknown }>({ busy: false, image: null, output: null });
const lifetime = mz.createTaskQueue({ concurrency: 1, maxPending: 0 }), owned = new Set<string>();
const visible = ref(true);
const detailsOpen = ref(false);
const moreOpen = ref(false), resultOpen = ref(false), selectedMode = ref<'basic' | 'arcs' | 'evenodd'>('basic');
let retired = false, revision = 0, context: CanvasContext | undefined, pending: Promise<void> | undefined;
const alive = () => !lifetime.getStats().disposed;
const current = (version: number) => alive() && !retired && visible.value && revision === version;
const blocked = computed(() => !!props.disabled || state.value.busy || !visible.value || retired || !alive());
const resultLabel = computed(() => {
  const value = state.value.output as { code?: string; operation?: string; released?: boolean } | null;
  if (value?.code) return value.code === 'UNSUPPORTED' ? '当前平台暂不支持这种方式' : '这次绘图没有完成';
  if (state.value.image) return `${state.value.image.width} × ${state.value.image.height} · PNG`;
  if (value?.released) return '已清除本次绘图';
  if (value?.operation === 'canvas.measureText') return '已返回文字大小';
  return '已返回像素颜色';
});
watch(() => state.value.output, () => { resultOpen.value = false; });
function drawSelected() {
  if (blocked.value) return;
  if (selectedMode.value === 'arcs') run(true, false, false, true);
  else if (selectedMode.value === 'evenodd') run(true, false, false, false, false, 'evenodd');
  else run(true);
}
async function release() { const ids = [...owned]; if (!alive() || !ids.length) return; await mz.releaseFiles({ ids }); if (alive()) ids.forEach(id => owned.delete(id)); }
function run(draw: boolean, readPixels = false, writePixels = false, arcs = false, styles = false, contours?: 'nonzero' | 'evenodd') {
  if (pending || !current(revision)) return;
  const version = ++revision; state.value = { busy: true, image: null, output: null };
  const job = Promise.resolve().then(async () => {
    if (!current(version)) return;
    try {
      await release(); if (!current(version)) return;
      if (!draw) { state.value.output = { released: true }; return; }
      if (arcs || styles || contours) { await mz.getImageCompositionCapabilities(); if (!current(version)) return; }
      context = mz.createCanvasContext({ width: 192, height: 128, background: '#FFFFFF' });
      if (contours) {
        const capabilities = context.getCapabilities();
        if (!capabilities.multipleContours || contours === 'evenodd' && !capabilities.evenOddFill) throw new MizarError('UNSUPPORTED', 'The actual compositor does not declare this contour/fill rule');
        context.setFillStyle('#FF4D5E'); context.beginPath();
        context.rect({ x: 20, y: 16, width: 152, height: 96 });
        context.rect({ x: 60, y: 42, width: 72, height: 44 });
        context.fill(contours);
      } else if (styles) {
        // Fixed contour and paint only; no image input, permission or network.
        context.setGlobalAlpha(.6); context.setFillStyle('#FF4D5E');
        context.beginPath(); context.moveTo(24, 96); context.lineTo(96, 20); context.lineTo(168, 96); context.closePath(); context.fill();
        context.setGlobalAlpha(1); context.setStrokeStyle('#7348DA'); context.setLineWidth(4); context.setLineCap('square'); context.setLineJoin('bevel'); context.setMiterLimit(8); context.setLineDash([8, 8]); context.setLineDashOffset(2); context.stroke();
      } else if (arcs) {
        context.setStrokeStyle('#FF4D5E'); context.setLineWidth(4);
        context.beginPath(); context.arc(96, 64, 42, 0, Math.PI * 2); context.stroke();
        context.setStrokeStyle('#7348DA'); context.setLineWidth(3);
        context.beginPath(); context.ellipse(96, 64, 60, 22, Math.PI / 8, 0, -Math.PI * 2, true); context.stroke();
      } else {
      context.setFillStyle('#FF4D5E'); context.fillRect({ x: 0, y: 0, width: 192, height: 32 });
      context.setFillStyle('#7348DA80'); context.fillRect({ x: 24, y: 48, width: 80, height: 48 });
      context.setStrokeStyle('#FF4D5E'); context.setLineWidth(5); context.beginPath(); context.moveTo(24, 108); context.lineTo(88, 78); context.lineTo(144, 108); context.stroke();
      // strokeRect leaves that retained contour intact; rect starts an explicit new one.
      context.setLineWidth(3); context.strokeRect({ x: 116, y: 44, width: 60, height: 40 });
      context.beginPath(); context.rect({ x: 12, y: 40, width: 96, height: 60 }); context.stroke();
      }
      if (writePixels) {
        // Fixed application-owned bytes only. This is overwrite, not an image
        // overlay: alpha zero must clear the original coral/background pixel.
        const patch = new Uint8Array([26, 157, 120, 255, 220, 100, 40, 128, 0, 0, 0, 0, 255, 77, 94, 255]);
        try { await context.writePixels({ data: patch.buffer, x: 70, y: 15, width: 2, height: 2, timeout: 30000 }); }
        finally { patch.fill(0); }
        if (!current(version)) return;
        context.setFillStyle('#2965D4'); context.fillRect({ x: 70, y: 17, width: 1, height: 1 });
      }
      if (readPixels) {
        const pixels = await context.readPixels({ timeout: 30000 });
        try {
          if (current(version)) {
            const bytes = new Uint8Array(pixels.data), sample = (x: number, y: number) => [...bytes.slice(y * pixels.rowStride + x * 4, y * pixels.rowStride + x * 4 + 4)];
            state.value.output = { operation: writePixels ? 'canvas.writePixels' : 'canvas.readPixels', width: pixels.width, height: pixels.height, rowStride: pixels.rowStride, dataBytes: pixels.data.byteLength, pixelFormat: pixels.pixelFormat, alphaMode: pixels.alphaMode, colorSpace: pixels.colorSpace, origin: pixels.origin, source: pixels.source, samples: writePixels ? { overwrittenOpaque: sample(70, 15), overwrittenSemiAlpha: sample(71, 15), clearedTransparent: sample(70, 16), retainedNeighbor: sample(69, 15), subsequentDrawing: sample(70, 17) } : { coralBand: sample(70, 15), purpleFill: sample(50, 55), strokeRectTop: sample(140, 44), rectContourTop: sample(50, 40) }, supportedSubset: context.getCapabilities() };
          }
        } finally { new Uint8Array(pixels.data).fill(0); }
        return;
      }
      const image = await context.exportImage({ format: 'png', timeout: 30000 });
      if (!alive()) return; owned.add(image.id);
      if (current(version)) { state.value.image = { ...image }; state.value.output = { operation: contours ? 'canvas.multipleContours' : styles ? 'canvas.fillAlphaStroke' : arcs ? 'canvas.arcEllipse' : 'canvas.exportImage', ...(contours ? { fillRule: contours } : {}), width: image.width, height: image.height, size: image.size, supportedSubset: context.getCapabilities() }; }
      else await release();
    } catch (error) { if (current(version)) state.value.output = { code: (error as { code?: string })?.code ?? 'MEDIA_ERROR', message: '离屏绘制或自有资源释放未完成' }; }
    finally { context?.dispose(); context = undefined; }
  }).finally(() => { if (pending === job) pending = undefined; if (!retired && alive()) state.value.busy = false; });
  pending = job;
}
function hide() { visible.value = false; revision++; state.value.image = null; state.value.output = null; context?.dispose(); void (pending ?? Promise.resolve()).then(() => release().catch(() => {})); }
function measure() {
  if (pending || !current(revision)) return;
  const version = ++revision; state.value = { busy: true, image: null, output: null };
  const job = Promise.resolve().then(async () => {
    try {
      await release(); if (!current(version)) return;
      await mz.getImageCompositionCapabilities(); if (!current(version)) return;
      context = mz.createCanvasContext({ width: 192, height: 128 }); context.setFontSize(24);
      const metrics = await context.measureText({ text: 'Mizar 开阳', timeout: 5000 });
      if (current(version)) state.value.output = { operation: 'canvas.measureText', ...metrics, estimated: false };
    } catch (error) { if (current(version)) state.value.output = { code: (error as { code?: string }).code ?? 'MEDIA_ERROR', message: '实际系统字体测量未完成' }; }
    finally { context?.dispose(); context = undefined; }
  }).finally(() => { if (pending === job) pending = undefined; if (!retired && alive()) state.value.busy = false; });
  pending = job;
}
function dispose() { if (retired) return; retired = true; hide(); void (pending ?? Promise.resolve()).then(() => release().catch(() => {})).finally(() => lifetime.dispose()); }
onHide(hide); onShow(() => { if (!retired) visible.value = true; }); onUnload(dispose); onUnmounted(dispose);
onMounted(() => { if (props.previewOnMount && !blocked.value) run(true); });
</script>
<template><MzCard class="canvas-context-panel">
  <MzText class="canvas-context-panel__title">画布绘图</MzText>
  <MzText class="canvas-context-panel__hint">选图形，看预览</MzText>
  <MzView class="canvas-context-panel__preview">
    <MzImage v-if="state.image" class="canvas-context-panel__image" :src="state.image.path" mode="aspectFit" alt="本次生成的画布示例" />
    <MzText v-else class="canvas-context-panel__placeholder">{{ state.busy ? '正在绘制…' : '绘制后显示在这里' }}</MzText>
  </MzView>
  <MzView class="canvas-context-panel__modes">
    <MzButton class="canvas-context-panel__mode-basic" size="small" :variant="selectedMode === 'basic' ? 'primary' : 'outline'" :disabled="blocked" @tap="selectedMode = 'basic'">基础</MzButton>
    <MzButton class="canvas-context-panel__mode-arcs" size="small" :variant="selectedMode === 'arcs' ? 'primary' : 'outline'" :disabled="blocked" @tap="selectedMode = 'arcs'">圆弧</MzButton>
    <MzButton class="canvas-context-panel__mode-evenodd" size="small" :variant="selectedMode === 'evenodd' ? 'primary' : 'outline'" :disabled="blocked" @tap="selectedMode = 'evenodd'">镂空</MzButton>
  </MzView>
  <MzView class="canvas-context-panel__actions">
    <MzButton class="canvas-context-panel__paint" :class="selectedMode === 'basic' ? 'canvas-context-panel__draw' : selectedMode === 'arcs' ? 'canvas-context-panel__arcs' : 'canvas-context-panel__evenodd'" size="small" :disabled="blocked" :loading="state.busy" @tap="drawSelected">绘制</MzButton>
    <MzButton class="canvas-context-panel__release" size="small" variant="outline" :disabled="blocked" @tap="run(false)">清除</MzButton>
  </MzView>
  <MzText class="canvas-context-panel__hint">仅示例图，不读相册、不上传</MzText>
  <MzView v-if="state.output" class="canvas-context-panel__output">
    <MzText class="canvas-context-panel__meta" role="status">{{ resultLabel }}</MzText>
    <MzButton class="canvas-context-panel__result-toggle" size="small" variant="text" @tap="resultOpen = !resultOpen">{{ resultOpen ? '收起结果' : '查看结果' }}</MzButton>
  </MzView>
  <DemoResult v-if="state.output && resultOpen" class="canvas-context-panel__result" :value="state.output" />
  <MzButton class="canvas-context-panel__more-toggle" size="small" variant="text" @tap="moreOpen = !moreOpen">{{ moreOpen ? '收起更多方式' : '更多绘图方式' }}</MzButton>
  <MzView v-if="moreOpen" class="canvas-context-panel__more">
    <MzButton class="canvas-context-panel__styles" size="small" variant="outline" :disabled="blocked" @tap="run(true, false, false, false, true)">半透明与虚线</MzButton>
    <MzButton class="canvas-context-panel__contours" size="small" variant="outline" :disabled="blocked" @tap="run(true, false, false, false, false, 'nonzero')">实心填充</MzButton>
    <MzButton class="canvas-context-panel__measure-text" size="small" variant="outline" :disabled="blocked" @tap="measure">文字大小</MzButton>
    <MzButton class="canvas-context-panel__pixels" size="small" variant="outline" :disabled="blocked" @tap="run(true, true)">读取像素</MzButton>
    <MzButton class="canvas-context-panel__write-pixels" size="small" variant="outline" :disabled="blocked" @tap="run(true, true, true)">修改像素</MzButton>
    <MzButton class="canvas-context-panel__details-toggle" size="small" variant="text" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起说明' : '绘图说明' }}</MzButton>
    <MzView v-if="detailsOpen" class="canvas-context-panel__details">
      <MzText class="canvas-context-panel__hint">真实192 × 128离屏 Canvas。文字来自系统字体；实心和镂空使用非零与奇偶填充。像素覆盖含透明清除，颜色转换可能有量化误差。</MzText>
      <MzText class="canvas-context-panel__hint">清除或离页只释放本面板临时图片；读取像素会自动释放临时 PNG。不支持的方式返回真实错误，不以页面图形代替。</MzText>
    </MzView>
  </MzView>
</MzCard></template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.canvas-context-panel { margin-top: 36rpx; }
.canvas-context-panel__title { color: theme.$color-text; font-size: 32rpx; font-weight: 600; line-height: 50rpx; }
.canvas-context-panel__hint { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; margin-top: 12rpx; }
.canvas-context-panel__preview { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 320rpx; margin-top: 24rpx; border-radius: 20rpx; background-color: theme.$color-surface-muted; }
.canvas-context-panel__image { width: 384rpx; height: 256rpx; max-width: 100%; }
.canvas-context-panel__placeholder { color: theme.$color-text-muted; font-size: 24rpx; line-height: 40rpx; }
.canvas-context-panel__modes,.canvas-context-panel__actions { display: flex; flex-direction: row; gap: 16rpx; width: 100%; margin-top: 20rpx; }
.canvas-context-panel__modes > .mz-button { flex: 1; width: 0; min-width: 0; padding-left: 16rpx; padding-right: 16rpx; }
.canvas-context-panel__actions > .mz-button { width: 176rpx; }
.canvas-context-panel__output { display: flex; flex-direction: row; align-items: center; justify-content: space-between; min-width: 0; margin-top: 8rpx; }
.canvas-context-panel__meta { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 40rpx; }
.canvas-context-panel__result-toggle.mz-button { width: 160rpx; }
.canvas-context-panel__result { margin-top: 16rpx; }
.canvas-context-panel__more-toggle.mz-button { width: 264rpx; margin-top: 12rpx; }
.canvas-context-panel__more { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 16rpx; }
.canvas-context-panel__more > .mz-button { width: auto; padding-left: 24rpx; padding-right: 24rpx; }
.canvas-context-panel__details { width: 100%; }
</style>
