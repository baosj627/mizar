<script setup lang="ts">
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown] }>();
const page = usePageContext(), busy = ref(false);
const detailsOpen = ref(false);
const key = 'mizar.demo.secure-storage';
let retired = false, revision = 0;
async function perform(action: 'read' | 'write' | 'remove') {
  if (busy.value || retired || !page.visible) return;
  const stamp = ++revision; busy.value = true;
  try {
    let value: unknown;
    if (action === 'write') { await mz.setSecureStorage(key, { message: 'Mizar 虚构凭据演示，不是真实密码', createdAt: Date.now() }); value = { stored: key }; }
    else if (action === 'read') value = await mz.getSecureStorage(key);
    else value = await mz.removeSecureStorage(key);
    if (!retired && page.visible && stamp === revision) emit('result', value);
  } catch (error) { if (!retired && page.visible && stamp === revision) emit('failure', error); }
  finally { if (stamp === revision) busy.value = false; }
}
function hide() { revision++; busy.value = false; }
function dispose() { retired = true; hide(); }
onHide(hide); onUnload(dispose); onUnmounted(dispose);
</script>
<template>
  <MzView class="secure-storage-panel">
    <MzText class="secure-storage-panel__title">系统安全存储</MzText>
    <MzText class="secure-storage-panel__note">使用系统保护保存一条虚构凭据，再读取它。不会保存您的真实密码。</MzText>
    <MzText class="secure-storage-panel__note">重复保存会覆盖同一示例项；删除只移除这一项，不清空其他数据。</MzText>
    <MzView class="secure-storage-panel__actions">
      <MzButton class="secure-storage-panel__write" :disabled="busy" @tap="perform('write')">保存示例</MzButton>
      <MzButton class="secure-storage-panel__read" variant="outline" :disabled="busy" @tap="perform('read')">读取凭据</MzButton>
      <MzButton class="secure-storage-panel__remove" variant="text" :disabled="busy" @tap="perform('remove')">删除示例</MzButton>
    </MzView>
    <MzText class="secure-storage-panel__note">系统保护不代表一定使用硬件安全区，也不保证内存完全清零。H5 和小程序不支持时会报错，不改用明文保存。</MzText>
    <MzButton variant="text" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起安全说明' : '查看安全说明' }}</MzButton>
    <MzText v-if="detailsOpen" class="secure-storage-panel__note">此存储与普通 MMKV 分开，示例只读写自己的凭据项。</MzText>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.secure-storage-panel { display: flex; flex-direction: column; gap: 20rpx; min-width: 0; margin-top: 24rpx; padding-top: 32rpx; border-top: 2rpx solid theme.$color-border; }
.secure-storage-panel__title { font-size: 32rpx; font-weight: 600; color: theme.$color-text; }
.secure-storage-panel__note { font-size: 24rpx; line-height: 38rpx; color: theme.$color-text-secondary; }
.secure-storage-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; min-width: 0; }
.secure-storage-panel .mz-button { width: auto; max-width: 100%; min-width: 0; min-height: 88rpx; padding: 20rpx 28rpx; align-self: flex-start; flex-shrink: 1; font-size: 28rpx; line-height: 44rpx; }
.secure-storage-panel .mz-button__label { font-size: 28rpx; line-height: 44rpx; }
</style>
