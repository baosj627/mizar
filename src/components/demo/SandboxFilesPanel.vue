<script setup lang="ts">
import { createSandboxFilesDemo } from './sandbox-files-demo.ts';
import type { SandboxDemoSnapshot } from './sandbox-files-demo.ts';
import { describeDetailError } from '../../detail-result.ts';
import DemoResult from './DemoResult.vue';
const props = defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ result: [value: unknown]; focus: []; blur: [] }>();
const state = ref<SandboxDemoSnapshot>(); let retired = false;
const detailsOpen = ref(false);
const controller = createSandboxFilesDemo(mz, { change: value => { if (!retired) state.value = value; }, result: value => { if (!retired) emit('result', value); } });
state.value = controller.snapshot();
const blocked = computed(() => props.disabled || state.value!.busy || state.value!.hidden || state.value!.retired);
const content = computed({ get: () => state.value!.text, set: value => controller.setText(value) });
const savedFile = computed(() => state.value!.files.find(file => file.path === state.value!.path));
const resultValue = computed(() => state.value!.error ? describeDetailError(state.value!.error) : state.value!.result);
const savedTime = computed(() => savedFile.value ? new Date(savedFile.value.lastModified).toLocaleString() : '尚未保存');
const status = computed(() => {
  if (state.value!.phase === 'running') return state.value!.operation === 'restore' ? '正在读取上次保存的笔记…' : '正在处理…';
  if (state.value!.phase === 'error') return '操作未完成，展开开发详情查看原因。';
  if (state.value!.phase === 'cancelled') return '已停止等待。再次操作前，可先读取保存结果。';
  if (state.value!.retired) return '请重新进入本页继续体验。';
  if (state.value!.operation === 'removeFile' && state.value!.phase === 'success') return '本机笔记已删除，编辑区的文字仍可重新保存。';
  if (state.value!.operation === 'writeFile' && state.value!.phase === 'success') return '保存好了。返回再进入，也能找回这份笔记。';
  if (state.value!.operation === 'readFile' && state.value!.phase === 'success') return '已把本机保存的内容放回编辑区。';
  return savedFile.value ? '已找到上次保存的笔记，可继续编辑。' : '写一点内容，然后保存到本机。';
});
function dispose() { retired = true; controller.dispose(); }
onHide(controller.hide); onShow(controller.show); onUnload(dispose); onUnmounted(dispose);
void controller.restore();
</script>
<template>
  <MzView v-if="state" class="sandbox-files-panel" data-test="sandbox-files-panel">
    <MzText class="sandbox-files-panel__title">把一份笔记留在本机</MzText>
    <MzText class="sandbox-files-panel__note">编辑、保存，再读取。像草稿、离线说明这样的内容，可以用文件留在应用里。</MzText>
    <MzView class="sandbox-files-panel__paper">
      <MzView class="sandbox-files-panel__file-heading">
        <MzIcon class="sandbox-files-panel__file-icon" name="file-text" size="44rpx" />
        <MzView class="sandbox-files-panel__file-name">
          <MzText class="sandbox-files-panel__section">我的笔记.txt</MzText>
          <MzText class="sandbox-files-panel__file-state">{{ savedFile ? `已保存 · ${savedFile.size} 字节` : '尚未保存到本机' }}</MzText>
        </MzView>
      </MzView>
      <MzTextarea v-model="content" class="sandbox-files-panel__editor" :height="150" :maxlength="2000" :disabled="blocked" placeholder="写下想保留的文字…" accessibility-label="本地笔记内容" @focus="emit('focus')" @blur="emit('blur')" />
      <MzText class="sandbox-files-panel__counter">{{ content.length }} / 2000</MzText>
    </MzView>
    <MzView class="sandbox-files-panel__actions">
      <MzButton class="sandbox-files-panel__write" :disabled="blocked || state.capabilities.storage !== 'persistent' || !state.capabilities.operations.writeFile" @tap="controller.saveText">{{ savedFile ? '保存修改' : '保存到本机' }}</MzButton>
      <MzButton class="sandbox-files-panel__read" variant="text" :disabled="blocked || !savedFile || !state.capabilities.operations.readFile" @tap="controller.read">读取已保存内容</MzButton>
    </MzView>
    <MzText class="sandbox-files-panel__status" role="status" aria-live="polite">{{ status }}</MzText>
    <MzView v-if="savedFile" class="sandbox-files-panel__information">
      <MzView class="sandbox-files-panel__information-row"><MzText class="sandbox-files-panel__label">最近保存</MzText><MzText class="sandbox-files-panel__value">{{ savedTime }}</MzText></MzView>
      <MzView class="sandbox-files-panel__information-row"><MzText class="sandbox-files-panel__label">保存位置</MzText><MzText class="sandbox-files-panel__value">当前应用的本地文件空间</MzText></MzView>
      <MzView class="sandbox-files-panel__tools">
        <MzButton class="sandbox-files-panel__stat" size="small" variant="text" :disabled="blocked || !state.capabilities.operations.getFileInfo" @tap="controller.stat">刷新文件信息</MzButton>
        <MzButton class="sandbox-files-panel__remove" size="small" variant="text" :disabled="blocked || !state.capabilities.operations.removeFile" @tap="controller.remove">删除这份笔记</MzButton>
      </MzView>
    </MzView>
    <MzButton v-if="state.busy && state.operation !== 'restore'" class="sandbox-files-panel__cancel" size="small" variant="text" :disabled="state.phase === 'cancelled'" @tap="controller.cancel">停止等待</MzButton>
    <MzButton class="sandbox-files-panel__details-toggle" variant="text" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起开发详情' : '开发详情' }}</MzButton>
    <MzView v-if="detailsOpen" class="sandbox-files-panel__details">
      <MzText class="sandbox-files-panel__note">使用 mz.writeFile / readFile / getFileInfo / removeFile。保存只更新这份笔记，不读取其他文件；离开页面会停止结果回写，文件仍保留。</MzText>
      <MzText class="sandbox-files-panel__path" :selectable="true">{{ state.path || '首次保存时自动安排文件位置' }}</MzText>
      <MzText class="sandbox-files-panel__note">文字以 UTF-8 保存。停止等待不保证已开始的写入或删除被撤回；结果不确定时先读取确认。</MzText>
      <DemoResult v-if="resultValue" class="sandbox-files-panel__json" :value="resultValue" title="接口返回" />
      <MzText class="sandbox-files-panel__capabilities" :selectable="true">{{ JSON.stringify(state.capabilities, null, 2) }}</MzText>
    </MzView>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.sandbox-files-panel { display: flex; flex-direction: column; min-width: 0; margin-top: 36rpx; }
.sandbox-files-panel__title { color: theme.$color-text; font-size: 32rpx; line-height: 50rpx; font-weight: 600; }
.sandbox-files-panel__note, .sandbox-files-panel__status { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 42rpx; margin-top: 16rpx; }
.sandbox-files-panel__paper { display: flex; flex-direction: column; min-width: 0; padding: 28rpx; margin-top: 24rpx; border-radius: 28rpx; background-color: theme.$color-surface; }
.sandbox-files-panel__file-heading { display: flex; flex-direction: row; align-items: center; margin-bottom: 20rpx; }
.sandbox-files-panel__file-icon { color: theme.$color-primary; margin-right: 18rpx; flex-shrink: 0; }
.sandbox-files-panel__file-name { display: flex; flex-direction: column; min-width: 0; }
.sandbox-files-panel__section { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; font-weight: 600; }
.sandbox-files-panel__file-state, .sandbox-files-panel__counter { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 36rpx; }
.sandbox-files-panel__editor { background-color: theme.$color-surface-muted; border-radius: 20rpx; }
.sandbox-files-panel__counter { align-self: flex-end; margin-top: 12rpx; }
.sandbox-files-panel__actions { display: flex; flex-direction: row; margin-top: 24rpx; }
.sandbox-files-panel__actions > .mz-button { flex: 1; width: 0; min-width: 0; }
.sandbox-files-panel__actions > .mz-button + .mz-button { margin-left: 16rpx; }
.sandbox-files-panel__read { background-color: theme.$color-primary-soft; }
.sandbox-files-panel__information { display: flex; flex-direction: column; min-width: 0; padding: 24rpx; margin-top: 24rpx; border-radius: 24rpx; background-color: theme.$color-surface-muted; }
.sandbox-files-panel__information-row { display: flex; flex-direction: row; justify-content: space-between; margin-top: 8rpx; }
.sandbox-files-panel__label { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 38rpx; margin-right: 20rpx; flex-shrink: 0; }
.sandbox-files-panel__value { color: theme.$color-text; font-size: 22rpx; line-height: 38rpx; flex-shrink: 1; text-align: right; }
.sandbox-files-panel__tools { display: flex; flex-direction: row; justify-content: space-between; margin-top: 14rpx; }
.sandbox-files-panel__details-toggle { align-self: flex-start; margin-top: 18rpx; }
.sandbox-files-panel__details { display: flex; flex-direction: column; min-width: 0; padding: 8rpx 24rpx 24rpx; border-radius: 24rpx; background-color: theme.$color-surface-muted; }
.sandbox-files-panel__path, .sandbox-files-panel__capabilities { color: theme.$color-text-secondary; font-family: monospace; font-size: 22rpx; line-height: 38rpx; margin-top: 20rpx; white-space: pre-wrap; word-break: break-all; }
.sandbox-files-panel__json { margin-top: 16rpx; }
</style>
