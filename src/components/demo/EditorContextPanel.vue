<script setup lang="ts">
import type { EditorContext, EditorContents } from '@mizar/core';
import DemoResult from './DemoResult.vue';
const technicalExpanded = ref<(string | number)[]>([]);
const busy = ref(false), contents = ref<EditorContents | null>(null), error = ref(''), supported = ref(false);
let revision = 0, retired = false, off: (() => void) | undefined;
let work: Promise<void> | undefined, retiring: Promise<void> | undefined;
const editors = new Set<EditorContext>(), ownedAssets = new Set<string>(), closes = new WeakMap<EditorContext, Promise<void>>();
const initial = '你好，Mizar 开阳。\n选中文字，试试加粗和珊瑚色。\n将这一段设置为标题、列表或居中。';
function refresh() { supported.value = mz.canIUse('createEditorContext'); }
function assetIds(value: EditorContents) { return value.ops.flatMap(run => typeof run.insert !== 'string' && 'assetId' in run.insert.image ? [run.insert.image.assetId] : []); }
function rememberInsertedAssets(before: EditorContents, after: EditorContents) {
  const previous = new Set(assetIds(before));
  // Only new ids from our explicit insertion belong to this demonstration.
  // Existing document atoms (including any foreign ids) are never adopted.
  for (const id of assetIds(after)) if (!previous.has(id)) ownedAssets.add(id);
}
function closeOwned(value: EditorContext) {
  let closing = closes.get(value);
  if (!closing) { closing = Promise.resolve().then(() => value.close()).then(() => { editors.delete(value); }); closes.set(value, closing); }
  return closing; // Unknown close is retained, not blindly retried or refunded.
}
async function closeEditors() { await Promise.all([...editors].map(closeOwned)); }
function open(withLink = false, image: 'none' | 'embedded' | 'asset' = 'none') {
  if (busy.value || retired) return; const own = ++revision; busy.value = true; error.value = '';
  const pending = performOpen(own, withLink, image); work = pending;
  void pending.then(() => { if (work === pending) work = undefined; });
  return pending;
}
async function performOpen(own: number, withLink: boolean, imageStorage: 'none' | 'embedded' | 'asset') {
  let imageId: string | undefined, pixels: Uint8Array<ArrayBuffer> | undefined;
  try {
    off?.(); off = undefined; await closeEditors();
    if (own !== revision) return;
    // Opening first keeps an unsupported H5/WeChat entry honest and avoids
    // creating a synthetic file when no real App editor window is available.
    const value = await mz.createEditorContext({ contents: contents.value ? { ops: contents.value.ops } : { text: initial }, timeout: 30000 });
    editors.add(value); if (own !== revision) { await closeOwned(value); return; }
    contents.value = await value.getContents();
    if (withLink) contents.value = await value.insertLink({ text: '\nMizar 链接示例', url: 'https://example.invalid/mizar' });
    if (imageStorage !== 'none') {
      // Only synthetic pixels: no album, camera, clipboard or user file access.
      const width = imageStorage === 'asset' ? 512 : 96, height = imageStorage === 'asset' ? 320 : 64;
      pixels = new Uint8Array(width * height * 4);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4, purple = x >= width * 2 / 3;
        pixels.set(purple ? [103, 90, 218, 255] : [255, 77 + Math.floor(y * 32 / height), 94, 255], at);
      }
      const image = await mz.writeImagePixels({ data: pixels.buffer, width, height, timeout: 30000 }); imageId = image.id;
      if (own !== revision) return;
      const before = await value.getContents();
      const next = await value.insertImage({ fileId: imageId, alt: imageStorage === 'asset' ? 'Mizar 512×320 珊瑚与紫焰资源图片' : 'Mizar 珊瑚与紫焰示例', ...(imageStorage === 'asset' ? { storage: 'asset' as const } : {}) });
      if (imageStorage === 'asset') rememberInsertedAssets(before, next);
      if (own !== revision) return; contents.value = next;
    }
    off = value.onChange(change => {
      if (own !== revision) return; contents.value = change.contents;
      if (change.finished) { off?.(); off = undefined; void closeOwned(value).catch(() => { if (own === revision) error.value = '编辑内容已回传，但窗口关闭未确认；图片继续保留。'; }); }
    });
  } catch (value) { if (own === revision) { error.value = (value as { code?: string }).code ?? 'SYSTEM_ERROR'; off?.(); off = undefined; } await closeEditors().catch(() => {}); }
  finally { pixels?.fill(0); if (imageId) { try { await mz.releaseFiles({ ids: [imageId] }); } catch { if (own === revision) error.value = '本次演示图片清理未确认。'; } } if (own === revision) { busy.value = false; refresh(); } }
}
function retire() {
  if (retiring) return; retired = true; revision++; off?.(); off = undefined; busy.value = false;
  const pending = work, closing = closeEditors();
  retiring = (async () => {
    // Start the original close immediately to cancel pending insertions, but
    // also await late creation/return paths before releasing our own ids.
    await Promise.all([pending, closing]); await closeEditors();
    if (ownedAssets.size) { await mz.releaseEditorImages({ assetIds: [...ownedAssets] }); ownedAssets.clear(); }
  })();
  void retiring.catch(() => { error.value = '编辑窗口或图片清理未确认；资源继续保留。'; });
}
onMounted(refresh); onShow(refresh); onUnload(retire); onUnmounted(retire);
// A native editor covers its opener without leaving the route; not self-cancel onHide.
</script>
<template>
  <MzView class="editor-panel">
    <MzText class="editor-panel__title">文字与图文编辑</MzText>
    <MzText class="editor-panel__note">打开编辑页，试试文字样式、插图和撤销。点“完成”返回，再次打开可继续编辑。本示例不读取相册，不提交、不上传，也不打开外链。</MzText>
    <MzButton class="editor-panel__button" :loading="busy" :disabled="busy" @tap="open(false)">开始编辑</MzButton>
    <MzButton class="editor-panel__button" variant="outline" :loading="busy" :disabled="busy" @tap="open(true)">试用链接</MzButton>
    <MzButton class="editor-panel__button" variant="outline" :loading="busy" :disabled="busy" @tap="open(false, 'embedded')">试用小图</MzButton>
    <MzButton class="editor-panel__button" variant="outline" :loading="busy" :disabled="busy" @tap="open(false, 'asset')">试用大图</MzButton>
    <MzText class="editor-panel__status">{{ supported ? '当前环境允许尝试打开；可用的编辑功能以实际编辑页为准。' : '当前环境未提供此编辑窗口。H5／微信不支持，旧版 App 可能需要重新构建。' }}</MzText>
    <MzText v-if="error" class="editor-panel__error">{{ error === 'UNSUPPORTED' ? '当前环境暂不支持打开此编辑器。' : error }}</MzText>
    <DemoResult v-if="contents" class="editor-panel__result" :value="contents" title="当前编辑内容" summary="这是当前文档的内容；完整文字、插图和格式保留在开发详情中。" />
    <MzCollapse v-model="technicalExpanded" :items="[{ value: 'editor', title: '编辑功能与图片边界', content: '支持选区、文字格式、8–72 像素字号、固定系统字体、高亮，以及段落标题／对齐／列表／0–4 级缩进；段落格式作用于整段，具体能力按编辑文档确认。不接受任意 HTML 导入。小图是 96×64 PNG 内嵌示例，受 16KiB／256×256 限制；大图是 512×320 合成像素的独立资源快照，不走文档 Base64 通道，单图上限 8MiB／4096，合计最多 4 张。内容仅留在本次演示内存；离开时等待编辑窗口实际关闭，再释放本面板的资源图片。关闭或清理未确认时仍保留资源，不当作完成。' }]" />
  </MzView>
</template>
<style lang="scss">.editor-panel{display:flex;flex-direction:column;width:100%;box-sizing:border-box;padding:24rpx;border:2rpx solid #f0e9e7;border-radius:24rpx;background:#fff;}.editor-panel__title{font-size:32rpx;font-weight:700;width:100%;}.editor-panel__note,.editor-panel__status{font-size:26rpx;color:#77727e;line-height:40rpx;word-break:break-all;width:100%;margin-top:16rpx;}.editor-panel__button{width:100%;margin-top:20rpx;}.editor-panel__error{color:#c53745;margin-top:16rpx;width:100%;}.editor-panel__result{width:100%;margin-top:16rpx;font-size:24rpx;line-height:38rpx;white-space:pre-wrap;word-break:break-all;overflow-wrap:anywhere;}</style>
