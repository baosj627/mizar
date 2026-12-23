<script setup lang="ts">
import { describeDetailError } from '../../detail-result.ts';
import DemoResult from './DemoResult.vue';

const colors = [
  { id: 'coral', name: '珊瑚', value: '#f75c54' },
  { id: 'violet', name: '紫', value: '#8566b1' },
  { id: 'green', name: '绿', value: '#28785d' },
  { id: 'gold', name: '金', value: '#be8420' },
] as const;
type ColorId = typeof colors[number]['id'];
const key = 'demo.storage.color.v1';
const page = usePageContext();
const tasks = mz.createTaskQueue({ concurrency: 1, maxPending: 2 });
const storage = mz.getCapabilities().storage;
const selected = ref<ColorId>('coral'), busy = ref(false), status = ref('');
const output = ref<unknown>(null), detailsOpen = ref(false);
const color = computed(() => colors.find(value => value.id === selected.value)!);
let retired = false, revision = 0;
const active = () => !retired && page.visible && !page.unloaded && !tasks.getStats().disposed;
const current = (stamp: number) => active() && stamp === revision;
function failure(error: unknown, operation: 'getStorage' | 'setStorage') {
  const value = describeDetailError(error);
  output.value = { operation, ...value };
  status.value = value.code === 'UNSUPPORTED' ? '当前环境不支持保存颜色' : operation === 'getStorage' ? '暂时无法恢复颜色' : '这次没有记住颜色';
}
async function restore() {
  if (!active()) return;
  const stamp = revision;
  try {
    const value = await tasks.submit(async task => {
      task.throwIfCancelled();
      if (!active()) throw new MizarError('CANCELLED', 'Color sample has left its page');
      const stored = await mz.getStorage<unknown>(key);
      task.throwIfCancelled();
      return stored;
    }, { owner: 'demo-storage-color' }).result;
    if (!current(stamp) || value === null) return;
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MizarError('STORAGE_ERROR', 'Invalid sample color record');
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Object.keys(descriptors).length !== 2 || !descriptors.version || !('value' in descriptors.version) || descriptors.version.value !== 1 || !descriptors.color || !('value' in descriptors.color) || !colors.some(color => color.id === descriptors.color!.value)) throw new MizarError('STORAGE_ERROR', 'Invalid sample color record');
    selected.value = descriptors.color.value as ColorId;
    status.value = '已恢复上次选择';
    output.value = { operation: 'getStorage', key, result: value };
  } catch (error) { if (current(stamp)) failure(error, 'getStorage'); }
}
async function pick(id: ColorId) {
  if (!active() || busy.value || !colors.some(color => color.id === id)) return;
  const stamp = ++revision;
  selected.value = id; busy.value = true; status.value = '正在记住…'; output.value = null; detailsOpen.value = false;
  try {
    const record = { version: 1, color: id };
    await tasks.submit(async task => {
      task.throwIfCancelled();
      if (!active()) throw new MizarError('CANCELLED', 'Color sample has left its page');
      await mz.setStorage(key, record);
      task.throwIfCancelled();
    }, { owner: 'demo-storage-color' }).result;
    if (current(stamp)) {
      status.value = storage === 'persistent' ? '已记住' : '已记住（本次运行）';
      output.value = { operation: 'setStorage', key, result: { acknowledged: true, storage, value: record } };
    }
  } catch (error) { if (current(stamp)) failure(error, 'setStorage'); }
  finally { if (current(stamp)) busy.value = false; }
}
function hide() { revision++; tasks.releaseOwner('demo-storage-color'); busy.value = false; status.value = ''; output.value = null; detailsOpen.value = false; }
function dispose() { if (retired) return; hide(); retired = true; tasks.dispose(); }
// A mini-program component can mount before its page becomes visible. The
// page hook also replays an earlier show and restores cached pages on return.
onShow(() => { void restore(); }); onHide(hide); onUnload(dispose); onUnmounted(dispose);
</script>
<template>
  <MzCard class="storage-color-panel">
    <MzText class="storage-color-panel__title">记住颜色</MzText>
    <MzView class="storage-color-panel__preview" :style="{ backgroundColor: color.value }" :aria-label="color.name + '颜色预览'" :accessibility-label="color.name + '颜色预览'" />
    <MzView class="storage-color-panel__colors">
      <MzView v-for="item in colors" :key="item.id" class="storage-color-panel__choice" :class="['storage-color-panel__choice--' + item.id, { 'storage-color-panel__choice--selected': selected === item.id }]" role="button" :aria-label="'选择' + item.name" :aria-pressed="selected === item.id ? 'true' : 'false'" :aria-disabled="busy ? 'true' : undefined" :accessibility-element="true" accessibility-trait="button" :accessibility-label="'选择' + item.name" @tap="pick(item.id)"><MzView class="storage-color-panel__dot" :style="{ backgroundColor: item.value }" /></MzView>
    </MzView>
    <MzView class="storage-color-panel__footer">
      <MzText class="storage-color-panel__status" role="status">{{ status }}</MzText>
      <MzButton v-if="output" class="storage-color-panel__details-toggle" size="small" variant="text" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起详情' : '查看详情' }}</MzButton>
    </MzView>
    <DemoResult v-if="output && detailsOpen" class="storage-color-panel__result" :value="output" />
  </MzCard>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.storage-color-panel { margin-top: 28rpx; }
.storage-color-panel__title { color: theme.$color-text; font-size: 28rpx; font-weight: 600; line-height: 44rpx; }
.storage-color-panel__preview { width: 100%; height: 224rpx; margin-top: 24rpx; border-radius: 20rpx; }
.storage-color-panel__colors { display: flex; flex-direction: row; gap: 24rpx; margin-top: 20rpx; }
.storage-color-panel__choice { display: flex; align-items: center; justify-content: center; width: 88rpx; height: 88rpx; border: 4rpx solid transparent; border-radius: 48rpx; box-sizing: border-box; }
.storage-color-panel__choice--selected { border-color: theme.$color-text-secondary; }
.storage-color-panel__dot { width: 56rpx; height: 56rpx; border-radius: 32rpx; }
.storage-color-panel__footer { display: flex; flex-direction: row; align-items: center; justify-content: space-between; min-height: 56rpx; }
.storage-color-panel__status { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 40rpx; }
.storage-color-panel__details-toggle.mz-button { width: 152rpx; }
</style>
