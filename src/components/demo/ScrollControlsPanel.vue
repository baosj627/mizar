<script setup lang="ts">
import type { VirtualListSnapshot } from '@mizar/ui';
const page = usePageContext(), expanded = ref(false), variable = ref(false), natural = ref(false), result = ref(''), range = ref('等待原生可见范围'), listening = ref(false);
const list = shallowRef<{ getLayout(): VirtualListSnapshot | undefined; scrollToIndex(index: number, options?: { animated?: boolean }): boolean; scrollToTop(options?: { success?: (value: unknown) => void; fail?: (error: unknown) => void }): unknown }>();
const items = Array.from({ length: 1000 }, (_, id) => ({ id, label: '本地固定行 · ' + (id + 1) }));
const rowHeights = Array.from({ length: 1000 }, (_, index) => [44, 64, 84][index % 3]!);
const naturalCopy = ['一条简短的本地文字。', '正文根据当前列宽自然换行。屏外内容不会为了初始化而全部挂载。', 'App 由 Lynx 原生列表负责布局和回收，H5 与微信小程序只测量可见窗口并逐步修正估高。这里没有网络请求。'];
const naturalItems = Array.from({ length: 48 }, (_, id) => ({ id, title: '自然内容 · ' + (id + 1), label: naturalCopy[id % naturalCopy.length]!.repeat(id % 3 + 1) }));
const records = computed(() => expanded.value ? natural.value ? naturalItems : items : []);
const heights = computed(() => natural.value ? 'auto' : variable.value ? rowHeights.slice(0, records.value.length) : 56);
let alive = true;
onHide(() => { listening.value = false; });
onUnmounted(() => { alive = false; listening.value = false; });
function report(value: unknown) { if (alive && page.visible) result.value = JSON.stringify(value ?? { ready: false }); }
function read() { report(list.value?.getLayout()); }
function jump() { report({ dispatched: list.value?.scrollToIndex(500, { animated: true }) === true, index: 500 }); }
function reset() { list.value?.scrollToTop({ success: report, fail: report }); }
function onScroll(event: { detail?: unknown }) { if (listening.value) report(event.detail); }
async function showReceipt() {
  if (!result.value || !alive || !page.visible) return;
  try { await mz.showModal({ title: '滚动回执', content: result.value, showCancel: false }); }
  catch (error) { if ((error as { code?: string })?.code !== 'CANCELLED') report({ code: (error as { code?: string })?.code ?? 'SYSTEM_ERROR' }); }
}
function toggleNatural() { natural.value = !natural.value; expanded.value = true; range.value = '等待可见范围'; result.value = ''; }
function toggleHeights() { if (natural.value) { natural.value = false; variable.value = true; } else variable.value = !variable.value; }
</script>
<template>
  <MzVirtualList ref="list" class="scroll-controls" :items="records" :item-height="heights" :estimated-item-height="120" :overscan="3" @scroll="onScroll" @range-change="range = '当前范围 [' + $event.start + ', ' + $event.end + ') / ' + $event.total" @unavailable="report({ code: $event.code })">
    <template #header>
      <MzCard class="scroll-controls__card">
        <MzText class="scroll-controls__title">一个列表 · 五端窗口化</MzText>
        <MzText class="scroll-controls__hint">{{ natural ? '48 条自然文字：App 原生布局回收，H5 与小程序按可见窗口测高。无首屏全量扫描。' : '1000 条本地行，App 使用原生 list/list-item；H5 与小程序使用 scroll-view 可见窗口。头部与数据共享唯一滚动区域。' }}</MzText>
        <MzView class="scroll-controls__buttons">
          <MzButton class="scroll-controls__read" variant="outline" @tap="read">读取当前布局快照</MzButton>
          <MzButton class="scroll-controls__observe" variant="outline" @tap="listening = !listening">{{ listening ? '停止位置观察' : '观察真实滚动' }}</MzButton>
          <MzButton class="scroll-controls__expand" @tap="expanded = !expanded">{{ expanded ? '收起列表' : '展开本地行' }}</MzButton>
          <MzButton class="scroll-controls__heights" variant="outline" @tap="toggleHeights">{{ variable && !natural ? '恢复固定行高' : '切换明确的不同行高' }}</MzButton>
          <MzButton class="scroll-controls__natural" variant="outline" @tap="toggleNatural">{{ natural ? '恢复千行示例' : '切换自然文字' }}</MzButton>
          <MzButton v-if="expanded && !natural" class="scroll-controls__jump" variant="outline" @tap="jump">按索引滚到第 501 行</MzButton>
          <MzButton class="scroll-controls__reset" variant="text" @tap="reset">回到顶部</MzButton>
        </MzView>
        <MzText class="scroll-controls__result" :selectable="true" @tap="showReceipt">{{ result || '操作回执 · 点按展开' }}</MzText>
        <MzText class="scroll-controls__range">{{ range }}</MzText>
      </MzCard>
    </template>
    <template #default="{ item, index, height }">
      <MzView v-if="natural" class="scroll-controls__natural-row"><MzText class="scroll-controls__natural-title">{{ (item as { title: string }).title }}</MzText><MzText class="scroll-controls__natural-copy">{{ (item as { label: string }).label }}</MzText></MzView>
      <MzView v-else class="scroll-controls__row" :style="{ height: height + 'px' }"><MzText class="scroll-controls__number">{{ index + 1 }}</MzText><MzText>{{ variable ? '明确行高 ' + height + 'px' : (item as { label: string }).label }}</MzText></MzView>
    </template>
  </MzVirtualList>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.scroll-controls { flex: 1; min-height: 0; width: 100%; height: 100%; }
.scroll-controls__card { margin: 24rpx; }
.scroll-controls__title { font-size: 34rpx; font-weight: 600; line-height: 50rpx; color: theme.$color-text; }
.scroll-controls__hint { margin-top: 16rpx; font-size: 24rpx; line-height: 40rpx; color: theme.$color-text-secondary; }
.scroll-controls__buttons { display: flex; flex-direction: column; gap: 16rpx; margin-top: 24rpx; }
.scroll-controls__result,.scroll-controls__range { margin-top: 20rpx; font-size: 24rpx; line-height: 38rpx; color: theme.$color-text-secondary; }
.scroll-controls__result { height: 38rpx; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.scroll-controls__row { box-sizing: border-box; padding: 0 28rpx; display: flex; flex-direction: row; align-items: center; gap: 24rpx; border-bottom: 2rpx solid theme.$color-border; }
.scroll-controls__number { width: 84rpx; color: theme.$color-primary; font-weight: 600; }
.scroll-controls__natural-row { width: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 16rpx; padding: 24rpx 28rpx; border-bottom: 2rpx solid theme.$color-border; }
.scroll-controls__natural-title { width: 100%; font-size: 28rpx; line-height: 44rpx; font-weight: 600; color: theme.$color-primary; }
.scroll-controls__natural-copy { width: 100%; font-size: 26rpx; line-height: 44rpx; color: theme.$color-text; }
</style>
