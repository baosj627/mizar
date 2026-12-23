<script setup lang="ts">
import { createManagedDocumentsDemo } from './managed-documents-demo.ts';
import type { ManagedDocumentsSnapshot } from './managed-documents-demo.ts';
const props = defineProps<{ disabled?: boolean }>();
const state = ref<ManagedDocumentsSnapshot>();
const detailsOpen = ref(false), fontLoading = ref(false), fontChoice = ref<'default' | 'custom'>('default');
let retired = false;
const controller = createManagedDocumentsDemo(mz, { change(value) { if (!retired) state.value = value; } });
state.value = controller.snapshot();
const blocked = computed(() => !!props.disabled || !state.value || state.value.busy || state.value.hidden || state.value.retired);
const json = computed(() => JSON.stringify(state.value?.output, null, 2));
const documentSize = computed(() => { const bytes = state.value?.document?.size ?? 0; return bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`; });
const documentLabel = computed(() => state.value?.documentType === 'text' ? 'TXT' : state.value?.documentType?.toUpperCase() ?? '文件');
const previewFamily = computed(() => fontChoice.value === 'custom' ? state.value?.fontFamily ?? '' : '');
const fontText = computed(() => fontChoice.value === 'custom' && state.value?.ownFont.family ? '\uE000\uE001 M0' : 'M0 ★');
const fontFeedback = computed(() => /font/i.test((state.value?.output as { operation?: string } | null)?.operation ?? ''));
async function useCustomFont() {
  if (blocked.value) return;
  if (!state.value?.fontFamily) { fontLoading.value = true; try { await controller.ownFont(); } finally { fontLoading.value = false; } }
  if (!retired && state.value?.fontFamily) fontChoice.value = 'custom';
}
function dispose() { retired = true; controller.dispose(); }
onHide(controller.hide); onShow(controller.show); onUnload(dispose); onUnmounted(dispose);
</script>

<template>
  <MzView v-if="state" class="managed-documents-panel">
    <MzCard class="managed-documents-panel__card">
      <MzText class="managed-documents-panel__eyebrow">文档</MzText>
      <MzText class="managed-documents-panel__title">选一个文档，直接查看</MzText>
      <MzText class="managed-documents-panel__hint">选择本地 PDF、文本或 Office 文档，查看文件信息，再打开预览。</MzText>
      <MzView class="managed-documents-panel__file">
        <MzView class="managed-documents-panel__file-icon"><MzText class="managed-documents-panel__file-type">{{ state.document ? documentLabel : 'DOC' }}</MzText></MzView>
        <MzView class="managed-documents-panel__file-info">
          <MzText class="managed-documents-panel__file-name">{{ state.document?.name || (state.document ? '已选择文档' : '还没有选择文档') }}</MzText>
          <MzText class="managed-documents-panel__hint">{{ state.document ? `${documentLabel} · ${documentSize}` : '文件留在本机，不上传' }}</MzText>
        </MzView>
      </MzView>
      <MzButton class="managed-documents-panel__choose-document" :disabled="blocked || !state.capabilities.chooseFile" @tap="controller.chooseDocument">{{ state.document ? '换一个文档' : '选择文档' }}</MzButton>
      <MzView class="managed-documents-panel__actions">
        <MzButton class="managed-documents-panel__open-document" variant="outline" :disabled="blocked || !state.document || !state.documentType || !state.capabilities.openDocument" @tap="controller.openDocument">打开文档</MzButton>
        <MzButton class="managed-documents-panel__save-document" variant="outline" :disabled="blocked || !state.document || !state.capabilities.exportManagedFile" @tap="controller.exportDocument">保存副本</MzButton>
      </MzView>
      <MzText v-if="!state.capabilities.chooseFile" class="managed-documents-panel__hint">当前平台暂不支持选择文档。</MzText>
      <MzText v-else-if="!state.capabilities.openDocument" class="managed-documents-panel__hint">这里可以选择文件；文档预览请在 App 或小程序中体验。</MzText>
      <MzText v-if="state.message && !fontFeedback" class="managed-documents-panel__feedback" role="status" aria-live="polite">{{ state.message }}</MzText>
    </MzCard>

    <MzCard class="managed-documents-panel__card">
      <MzText class="managed-documents-panel__eyebrow">字体</MzText>
      <MzText class="managed-documents-panel__title">切换字体，看实际效果</MzText>
      <MzText class="managed-documents-panel__hint">点选下方字体。演示字体含 M 与星形字形，加载后立即显示。</MzText>
      <MzView class="managed-documents-panel__font-stage">
        <MzText class="managed-documents-panel__font-preview" :style="{ fontFamily: previewFamily }">{{ fontText }}</MzText>
        <MzText class="managed-documents-panel__font-caption">{{ fontChoice === 'custom' ? '演示字体 · M 与星形' : '系统默认字体' }}</MzText>
      </MzView>
      <MzView class="managed-documents-panel__actions">
        <MzButton class="managed-documents-panel__font-default" :variant="fontChoice === 'default' ? 'primary' : 'outline'" :disabled="blocked" @tap="fontChoice = 'default'">系统默认</MzButton>
        <MzButton class="managed-documents-panel__font-own" :variant="fontChoice === 'custom' ? 'primary' : 'outline'" :loading="fontLoading" :disabled="blocked || (!state.fontFamily && (!state.capabilities.loadFontFace || state.ownFont.phase !== 'idle' || state.ownFont.registrationAttempted))" @tap="useCustomFont">{{ state.fontFamily ? '演示字体' : '加载演示字体' }}</MzButton>
      </MzView>
      <MzText v-if="!state.capabilities.loadFontFace" class="managed-documents-panel__hint">动态字体请在 App 中体验。</MzText>
      <MzText v-if="state.message && fontFeedback" class="managed-documents-panel__feedback" role="status" aria-live="polite">{{ state.message }}</MzText>
    </MzCard>

    <MzCard class="managed-documents-panel__details-card">
      <MzButton class="managed-documents-panel__details-toggle" variant="text" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起开发详情' : '开发详情与进阶操作' }}</MzButton>
      <MzView v-if="detailsOpen" class="managed-documents-panel__details">
        <MzText class="managed-documents-panel__subheading">常用写法</MzText>
        <MzText class="managed-documents-panel__code" :selectable="true">const { files } = await mz.chooseFile({ count: 1, extensions: ['pdf'] });
const file = files[0];
await mz.openDocument({ fileId: file.id, fileType: 'pdf' });
// 使用结束后释放临时文件
await mz.releaseFiles({ ids: [file.id] });</MzText>
        <MzText class="managed-documents-panel__subheading">保存文档访问记录</MzText>
        <MzText class="managed-documents-panel__hint">需要下次继续访问同一个文件时，可保存授权记录，再按需导入。导入上限 2 MB。</MzText>
        <MzButton class="managed-documents-panel__choose" variant="outline" :disabled="blocked || !state.capabilities.chooseFileAccess" @tap="controller.choose">选择并记住文档</MzButton>
        <MzButton class="managed-documents-panel__list" variant="outline" :disabled="blocked || !state.capabilities.listFileAccess" @tap="controller.list">查看已记住的文档</MzButton>
        <MzView v-for="grant in state.grants" :key="grant.id" class="managed-documents-panel__grant">
          <MzText class="managed-documents-panel__hint">{{ grant.name || '文档' }}{{ grant.id === state.selectedGrant ? ' · 已选中' : '' }}</MzText>
          <MzButton size="small" variant="text" :disabled="blocked" @tap="controller.selectGrant(grant.id)">选择</MzButton>
        </MzView>
        <MzButton class="managed-documents-panel__import" variant="outline" :disabled="blocked || !state.selectedGrant" @tap="controller.import">导入选中文档</MzButton>
        <MzButton class="managed-documents-panel__release-grant" variant="text" :disabled="blocked || !state.selectedGrant" @tap="controller.releaseGrant">忘记这条访问记录</MzButton>
        <MzButton class="managed-documents-panel__release-files" variant="text" :disabled="blocked || !state.files.length" @tap="controller.releaseFiles">释放本页临时文件</MzButton>

        <MzText class="managed-documents-panel__subheading">加载自己的字体</MzText>
        <MzText class="managed-documents-panel__hint">通过上方访问记录选择并导入 TTF/OTF 字体，再点击加载。字体注册后在当前进程内缓存。</MzText>
        <MzButton class="managed-documents-panel__font-capabilities" variant="outline" :disabled="blocked" @tap="controller.fontCapabilities">查看字体支持情况</MzButton>
        <MzButton class="managed-documents-panel__font-load" variant="outline" :disabled="blocked || !state.selectedFile || !!state.fontFamily" @tap="controller.loadFont">加载选中的字体文件</MzButton>
        <MzText v-if="state.fontFamily && !state.ownFont.family" class="managed-documents-panel__imported-font-preview" :style="{ fontFamily: state.fontFamily }">Mizar 0123456789 · 字体预览</MzText>
        <MzButton class="managed-documents-panel__font-own-cleanup" variant="text" :disabled="blocked || state.ownFont.phase !== 'cleanup-pending'" @tap="controller.cleanupOwnFont">重试清理演示字体临时文件</MzButton>

        <MzText class="managed-documents-panel__subheading">文件读写与缓存</MzText>
        <MzText class="managed-documents-panel__hint">这些操作只使用本页创建的测试文件和选择的临时文件。</MzText>
        <MzButton class="managed-documents-panel__roundtrip" variant="outline" :disabled="blocked" @tap="controller.roundTrip">测试字节读写与自动清理</MzButton>
        <MzButton class="managed-documents-panel__fixed" variant="outline" :disabled="blocked" @tap="controller.createFixed">创建临时测试文件</MzButton>
        <MzButton class="managed-documents-panel__export" variant="outline" :disabled="blocked || !state.selectedFile" @tap="controller.export">导出选中的临时文件</MzButton>
        <MzButton class="managed-documents-panel__cleanup" variant="text" :disabled="blocked || !state.touchedPaths.length" @tap="controller.cleanup">清理测试文件</MzButton>
        <MzButton class="managed-documents-panel__directories" variant="outline" :disabled="blocked" @tap="controller.directories">查看应用目录</MzButton>
        <MzButton class="managed-documents-panel__resolve" variant="outline" :disabled="blocked" @tap="controller.resolve">查看文件路径信息</MzButton>
        <MzButton class="managed-documents-panel__cache-info" variant="outline" :disabled="blocked" @tap="controller.cacheInfo">查看临时文件缓存</MzButton>
        <MzButton class="managed-documents-panel__cache-clear" variant="text" :disabled="blocked || !state.selectedFile" @tap="controller.clearOwnCache">释放选中缓存文件</MzButton>
        <MzButton class="managed-documents-panel__capabilities" variant="text" :disabled="blocked" @tap="controller.refresh">刷新支持情况</MzButton>
        <MzText class="managed-documents-panel__code" :selectable="true">{{ JSON.stringify({ paths: state.paths, files: state.files, font: state.ownFont, capabilities: state.capabilities }, null, 2) }}</MzText>
        <MzText v-if="state.output" class="managed-documents-panel__result" :selectable="true">{{ json }}</MzText>
      </MzView>
    </MzCard>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
.managed-documents-panel { display: flex; flex-direction: column; gap: 28rpx; margin-top: 36rpx; }
.managed-documents-panel__eyebrow { color: theme.$color-primary; font-size: 22rpx; line-height: 36rpx; font-weight: 600; }
.managed-documents-panel__title { color: theme.$color-text; font-size: 32rpx; font-weight: 600; line-height: 48rpx; margin-top: 8rpx; }
.managed-documents-panel__hint { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; margin-top: 12rpx; }
.managed-documents-panel__file { display: flex; flex-direction: row; align-items: center; gap: 24rpx; padding: 28rpx; margin-top: 28rpx; background-color: theme.$color-surface-muted; border-radius: 28rpx; }
.managed-documents-panel__file-icon { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 88rpx; height: 104rpx; border-radius: 20rpx; background-color: theme.$color-primary-soft; }
.managed-documents-panel__file-type { color: theme.$color-primary; font-size: 22rpx; font-weight: 600; }
.managed-documents-panel__file-info { flex: 1; min-width: 0; }
.managed-documents-panel__file-name { color: theme.$color-text; font-size: 28rpx; line-height: 42rpx; font-weight: 600; word-break: break-all; }
.managed-documents-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 20rpx; margin-top: 20rpx; }
.managed-documents-panel__actions > .mz-button { flex: 1; min-width: 200rpx; }
.managed-documents-panel__choose-document { margin-top: 28rpx; }
.managed-documents-panel__font-stage { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 216rpx; margin-top: 28rpx; padding: 32rpx; background-color: theme.$color-primary-soft; border-radius: 32rpx; }
.managed-documents-panel__font-preview { color: theme.$color-text; font-size: 80rpx; line-height: 112rpx; }
.managed-documents-panel__font-caption { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 36rpx; margin-top: 12rpx; }
.managed-documents-panel__feedback { color: theme.$color-primary; font-size: 26rpx; line-height: 42rpx; margin-top: 24rpx; }
.managed-documents-panel__details-card { background-color: theme.$color-surface-muted; }
.managed-documents-panel__details-toggle { margin: 0; }
.managed-documents-panel__details { display: flex; flex-direction: column; }
.managed-documents-panel__details > .mz-button { margin-top: 16rpx; }
.managed-documents-panel__subheading { color: theme.$color-text; font-size: 28rpx; font-weight: 600; line-height: 44rpx; margin-top: 32rpx; }
.managed-documents-panel__code, .managed-documents-panel__result { color: theme.$color-text-secondary; font-family: monospace; font-size: 22rpx; line-height: 38rpx; white-space: pre-wrap; word-break: break-all; margin-top: 20rpx; }
.managed-documents-panel__grant { display: flex; flex-direction: row; align-items: center; justify-content: space-between; }
.managed-documents-panel__imported-font-preview { color: theme.$color-text; font-size: 36rpx; line-height: 60rpx; margin-top: 20rpx; }
</style>
