<script setup lang="ts">
import { createImageWorkbenchDemo } from './image-workbench-demo.ts';
import type { ImageWorkbenchSnapshot } from './image-workbench-demo.ts';
import DemoResult from './DemoResult.vue';
const technicalExpanded = ref<(string | number)[]>([]);
const moreOpen = ref(false);
const props = defineProps<{ disabled?: boolean }>();
const state = ref<ImageWorkbenchSnapshot>(); let retired = false;
const controller = createImageWorkbenchDemo(mz, value => { if (!retired) state.value = value; }); state.value = controller.snapshot();
const blocked = computed(() => !!props.disabled || !state.value || state.value.busy || state.value.hidden || state.value.retired);
function dispose() { retired = true; controller.dispose(); }
onShow(controller.show); onHide(controller.hide); onUnload(dispose); onUnmounted(dispose);
</script>
<template><MzCard v-if="state" class="image-workbench-panel">
  <MzText class="image-workbench-panel__title">图片编辑</MzText>
  <MzText class="image-workbench-panel__hint">仅处理示例图，不读相册、不上传或存入相册。</MzText>
  <MzImage v-if="state.image" class="image-workbench-panel__image" :src="state.image.path" mode="aspectFit" alt="本面板实际生成的自有图像" />
  <MzView class="image-workbench-panel__actions">
    <MzButton class="image-workbench-panel__roundtrip" :disabled="blocked" @tap="controller.roundTrip">生成示例</MzButton>
    <MzButton class="image-workbench-panel__editor" variant="outline" :disabled="blocked || !!state.editor" @tap="controller.createEditor">开始编辑</MzButton>
  </MzView>
  <MzView v-if="state.editor" class="image-workbench-panel__actions image-workbench-panel__tools">
    <MzButton class="image-workbench-panel__rotate" variant="text" :disabled="blocked || !state.editor" @tap="controller.rotate90">旋转 90°</MzButton>
    <MzButton class="image-workbench-panel__rotate45" variant="text" :disabled="blocked || !state.editor" @tap="controller.rotate45">旋转 45°</MzButton>
    <MzButton class="image-workbench-panel__crop" variant="text" :disabled="blocked || !state.editor || state.editor.width !== 32 || state.editor.height !== 24" @tap="controller.crop">裁剪 16×12</MzButton>
    <MzButton class="image-workbench-panel__filter" variant="text" :disabled="blocked || !state.editor" @tap="controller.grayscale">灰度效果</MzButton>
  </MzView>
  <MzText v-if="state.editor" class="image-workbench-panel__hint">当前图片：{{ state.editor.width }}×{{ state.editor.height }} 像素。裁剪需恢复到原始 32×24 尺寸，可先撤销。</MzText>
  <MzView v-if="state.editor" class="image-workbench-panel__history image-workbench-panel__actions image-workbench-panel__tools"><MzButton class="image-workbench-panel__undo" variant="text" :disabled="blocked || !state.editor?.canUndo" @tap="controller.undo">撤销</MzButton><MzButton class="image-workbench-panel__redo" variant="text" :disabled="blocked || !state.editor?.canRedo" @tap="controller.redo">重做</MzButton></MzView>
  <MzView v-if="state.editor || state.owned.length" class="image-workbench-panel__actions"><MzButton class="image-workbench-panel__export" variant="text" :disabled="blocked || !state.editor" @tap="controller.exportEditor">导出 PNG</MzButton><MzButton class="image-workbench-panel__clear" variant="text" :disabled="blocked || (!state.owned.length && !state.editor)" @tap="controller.clear">清理示例</MzButton></MzView>
  <MzButton class="image-workbench-panel__more-toggle" variant="text" :aria-expanded="moreOpen ? 'true' : 'false'" @tap="moreOpen = !moreOpen">{{ moreOpen ? '收起更多' : '更多工具' }}</MzButton>
  <MzView v-if="moreOpen" class="image-workbench-panel__more">
    <MzView class="image-workbench-panel__actions image-workbench-panel__tools"><MzButton class="image-workbench-panel__pixel-caps" variant="text" :disabled="blocked" @tap="controller.pixelCapabilities">读写支持</MzButton><MzButton class="image-workbench-panel__advanced" variant="text" :disabled="blocked" @tap="controller.drawAdvanced">文字与曲线</MzButton></MzView>
    <MzText class="image-workbench-panel__hint">先生成示例图并检查像素，再开启编辑。预览随实际返回的图片更新。不读取外部图片。</MzText>
    <MzText class="image-workbench-panel__hint">旋转与绘图会返回实际图片，但不代表无损画质或字体效果已验收；不支持的功能会明确提示。</MzText>
  </MzView>
  <MzText v-if="state.cleanupUnknown" class="image-workbench-panel__hint">任务或清理是否结束尚未确认；保留原记录，暂勿重复操作。</MzText>
  <DemoResult class="image-workbench-panel__state" :value="{ phase: state.phase, busy: state.busy, cleanupUnknown: state.cleanupUnknown, pixelCapabilities: state.pixelCapabilities, compositionCapabilities: state.compositionCapabilities, comparison: state.comparison, original: state.original, editor: state.editor, ownedIds: state.owned.map(image => image.id) }" title="图片处理状态" :summary="state.cleanupUnknown ? '处理结果尚未确认，原资源继续保留。' : state.busy ? '正在处理，请稍候。' : state.image ? '本面板已获得示例图片，尺寸和检查记录可查看详情。' : '尚未显示示例图片，可从生成示例开始。'" />
  <DemoResult v-if="state.output" class="image-workbench-panel__result" :value="state.output" title="本次操作" />
  <MzCollapse v-model="technicalExpanded" :items="[{ value: 'image', title: '像素检查与资源说明', content: '固定样本为 32×24 RGBA8，含透明点和半透明点，共 3072 原始字节；PNG 大小以实际回执为准。第一次 90° 旋转返回 24×32，45° 返回 40×40 的透明完整包围盒；非整角使用原合成器插值，不宣称旋转像素已核对或画质无损。灰度操作回读实际像素并核对 alpha 量化边界；高级绘图先查询文字、曲线与仿射细能力，字体效果仍需设备核对。原图、编辑历史和导出的 PNG 副本保留各自资源归属。退出会取消等待，但原任务及清理实际结束前仍保留忙碌；状态不明时保留记录，不盲目重试关闭、不清理其他面板。' }]" />
</MzCard></template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.image-workbench-panel { margin-top: 36rpx; }
.image-workbench-panel__title { font-size: 32rpx; line-height: 50rpx; font-weight: 600; color: theme.$color-text; }
.image-workbench-panel__hint { margin-top: 16rpx; font-size: 24rpx; line-height: 42rpx; color: theme.$color-text-secondary; }
.image-workbench-panel__state, .image-workbench-panel__result { margin-top: 20rpx; font-size: 22rpx; line-height: 40rpx; white-space: pre-wrap; word-break: break-all; color: theme.$color-text-secondary; }
.image-workbench-panel__image { width: 384rpx; height: 288rpx; max-width: 100%; margin-top: 20rpx; align-self: center; }
.image-workbench-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 20rpx; }
.image-workbench-panel__actions > .mz-button { width: auto; min-width: 0; max-width: 100%; flex-grow: 1; flex-basis: 224rpx; min-height: 88rpx; padding: 20rpx 16rpx; font-size: 28rpx; }
.image-workbench-panel__tools > .mz-button { background-color: theme.$color-surface-muted; }
.image-workbench-panel__more-toggle.mz-button { width: auto; min-height: 88rpx; font-size: 28rpx; align-self: flex-start; margin-top: 8rpx; }
.image-workbench-panel__more { display: flex; flex-direction: column; min-width: 0; }
</style>
