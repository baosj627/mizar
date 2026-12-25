<script setup lang="ts">
import type { VirtualListSnapshot } from '@mizar/ui';
const page = usePageContext(), expanded = ref(true), toolsOpen = ref(false), result = ref(''), range = ref('等待列表布局'), listening = ref(false);
const mode = ref<string | number>('fixed');
const modes = [{ value: 'fixed', label: '固定行高' }, { value: 'variable', label: '高度数组' }, { value: 'natural', label: '自然测高' }];
const natural = computed(() => mode.value === 'natural');
const variable = computed(() => mode.value === 'variable');
const list = shallowRef<{ getLayout(): VirtualListSnapshot | undefined; scrollToIndex(index: number, options?: { animated?: boolean }): boolean; scrollToTop(options?: { success?: (value: unknown) => void; fail?: (error: unknown) => void }): unknown }>();
const items = Array.from({ length: 1000 }, (_, id) => ({ id, label: '本地数据 · ' + (id + 1) }));
const rowHeights = Array.from({ length: 1000 }, (_, index) => [44, 64, 84][index % 3]!);
const naturalCopy = ['一条简短的本地文字。', '正文根据当前列宽自然换行。屏外内容不会为了初始化而全部挂载。', 'App 由 Lynx 原生列表负责布局和回收，H5 与微信小程序只测量可见窗口并逐步修正估高。这里没有网络请求。'];
const naturalItems = Array.from({ length: 48 }, (_, id) => ({ id, title: '自然内容 · ' + (id + 1), label: naturalCopy[id % naturalCopy.length]!.repeat(id % 3 + 1) }));
const records = computed(() => natural.value ? naturalItems : items);
const heights = computed(() => natural.value ? 'auto' : variable.value ? rowHeights : 56);
let alive = true;
let pendingJump: ReturnType<typeof setTimeout> | undefined;
function cancelJump() { clearTimeout(pendingJump); pendingJump = undefined; }
onHide(() => { cancelJump(); listening.value = false; });
onUnmounted(() => { cancelJump(); alive = false; listening.value = false; });
function report(value: unknown) { if (alive && page.visible) result.value = JSON.stringify(value ?? { ready: false }); }
function read() { report(list.value?.getLayout()); }
const middle = computed(() => Math.floor(records.value.length / 2));
function jump() {
  cancelJump();
  const index = middle.value;
  // 进场动画可能使初次布局短暂失效；只在滚动请求未被接受时等待重测。
  function dispatch(remaining: number) {
    if (!alive || !page.visible || !expanded.value) return;
    const dispatched = list.value?.scrollToIndex(index, { animated: false }) === true;
    if (!dispatched && remaining > 0) {
      pendingJump = setTimeout(() => dispatch(remaining - 1), 100);
      return;
    }
    report({ dispatched, index });
    if (!dispatched) range.value = '布局尚未就绪，请稍后重试';
  }
  dispatch(5);
}
function showRange({ start, end, total }: { start: number; end: number; total: number }) {
  if (end > start) range.value = '渲染窗口 ' + (start + 1) + '–' + end + ' / ' + total + ' 行';
}
function reset() { cancelJump(); list.value?.scrollToTop({ success: report, fail: report }); }
function onScroll(event: { detail?: unknown }) { if (listening.value) report(event.detail); }
async function showReceipt() {
  if (!result.value || !alive || !page.visible) return;
  try { await mz.showModal({ title: '滚动回执', content: result.value, showCancel: false }); }
  catch (error) { if ((error as { code?: string })?.code !== 'CANCELLED') report({ code: (error as { code?: string })?.code ?? 'SYSTEM_ERROR' }); }
}
function toggleTools() {
  toolsOpen.value = !toolsOpen.value;
  if (!toolsOpen.value) listening.value = false;
}
watch([mode, expanded], () => { cancelJump(); range.value = '等待列表布局'; result.value = ''; });
</script>
<template>
  <MzView class="scroll-controls">
    <MzView class="scroll-controls__toolbar">
      <MzSubsection v-model="mode" :items="modes" label="列表行高" />
      <MzText class="scroll-controls__range">{{ expanded ? range : '列表已收起' }}</MzText>
      <MzView class="scroll-controls__buttons">
        <MzButton v-if="expanded" class="scroll-controls__jump" size="small" @tap="jump">跳到第 {{ middle + 1 }} 行</MzButton>
        <MzButton v-else size="small" @tap="expanded = true">展开列表</MzButton>
        <MzButton class="scroll-controls__reset" size="small" variant="outline" :disabled="!expanded" @tap="reset">回到顶部</MzButton>
        <MzButton size="small" variant="text" @tap="toggleTools">{{ toolsOpen ? '关闭工具' : '更多工具' }}</MzButton>
      </MzView>
      <MzView v-if="toolsOpen" class="scroll-controls__tools">
        <MzView class="scroll-controls__buttons">
          <MzButton class="scroll-controls__read" size="small" variant="outline" :disabled="!expanded" @tap="read">布局快照</MzButton>
          <MzButton class="scroll-controls__observe" size="small" variant="outline" :disabled="!expanded" @tap="listening = !listening">{{ listening ? '停止观察' : '观察滚动' }}</MzButton>
          <MzButton v-if="expanded" class="scroll-controls__expand" size="small" variant="text" @tap="expanded = false; listening = false">收起列表</MzButton>
        </MzView>
        <MzText class="scroll-controls__result" :selectable="true" @tap="showReceipt">{{ result || '点按回执可查看完整数据' }}</MzText>
      </MzView>
      <MzText class="scroll-controls__hint">H5 按窗口渲染，App 由原生列表回收。此处仅演示交互，不代表原生性能。</MzText>
    </MzView>
    <MzVirtualList v-if="expanded" :key="mode" ref="list" class="scroll-controls__list" :items="records" item-key="id" :item-height="heights" :estimated-item-height="natural ? 120 : variable ? 64 : 56" :overscan="3" @scroll="onScroll" @range-change="showRange" @unavailable="report({ code: $event.code })">
      <template #default="{ item, index, height }">
        <MzView v-if="natural" class="scroll-controls__natural-row"><MzText class="scroll-controls__natural-title">{{ (item as { title: string }).title }}</MzText><MzText class="scroll-controls__natural-copy">{{ (item as { label: string }).label }}</MzText></MzView>
        <MzView v-else class="scroll-controls__row" :style="{ height: height + 'px' }"><MzText class="scroll-controls__number">{{ index + 1 }}</MzText><MzText>{{ variable ? '明确行高 ' + height + 'px' : (item as { label: string }).label }}</MzText></MzView>
      </template>
    </MzVirtualList>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.scroll-controls { display: flex; flex-direction: column; flex: 1; min-height: 0; width: 100%; }
.scroll-controls__list { flex: 1; min-height: 0; width: 100%; }
.scroll-controls__toolbar, .scroll-controls__tools { display: flex; flex-direction: column; gap: 16rpx; flex-shrink: 0; }
.scroll-controls__toolbar { padding-bottom: 20rpx; border-bottom: 2rpx solid theme.$color-border; }
.scroll-controls__buttons { display: flex; flex-direction: row; flex-wrap: wrap; gap: 12rpx; }
.scroll-controls__buttons .mz-button { width: auto; min-width: 0; }
.scroll-controls__range { font-size: 28rpx; line-height: 40rpx; font-weight: 600; color: theme.$color-text; }
.scroll-controls__hint, .scroll-controls__result { font-size: 24rpx; line-height: 38rpx; color: theme.$color-text-secondary; }
.scroll-controls__result { height: 38rpx; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.scroll-controls__row { box-sizing: border-box; padding: 0 28rpx; display: flex; flex-direction: row; align-items: center; gap: 24rpx; border-bottom: 2rpx solid theme.$color-border; }
.scroll-controls__number { width: 84rpx; color: theme.$color-primary; font-weight: 600; }
.scroll-controls__natural-row { width: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 16rpx; padding: 24rpx 28rpx; border-bottom: 2rpx solid theme.$color-border; }
.scroll-controls__natural-title { width: 100%; font-size: 28rpx; line-height: 44rpx; font-weight: 600; color: theme.$color-primary; }
.scroll-controls__natural-copy { width: 100%; font-size: 26rpx; line-height: 44rpx; color: theme.$color-text; }
</style>
