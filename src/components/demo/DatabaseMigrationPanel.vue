<script setup lang="ts">
import type { TaskHandle } from '@mizar/core';
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown] }>();
const page = usePageContext();
const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 1 });
const busy = ref(false), version = ref<number | null>(null);
const detailsOpen = ref(false);
const available = ref(mz.canIUse('migrateDatabase') && mz.canIUse('getDatabaseVersion'));
let task: TaskHandle<unknown> | undefined, retired = false, revision = 0;
const database = 'mizar_demo_schema';
async function perform(action: 'read' | 'create' | 'migrate') {
  if (busy.value || retired || !page.visible) return;
  const stamp = ++revision; busy.value = true;
  try {
    task = queue.submit(async context => {
      context.throwIfCancelled();
      if (action === 'read') return mz.getDatabaseVersion({ database, signal: context.signal });
      if (action === 'create') return mz.migrateDatabase({ database, fromVersion: 0, toVersion: 1, signal: context.signal,
        statements: [{ kind: 'exec', sql: 'CREATE TABLE demo_schema_events(version INTEGER NOT NULL, note TEXT NOT NULL)' }] });
      const current = await mz.getDatabaseVersion({ database, signal: context.signal }); context.throwIfCancelled();
      return mz.migrateDatabase({ database, fromVersion: current.version, toVersion: current.version + 1, signal: context.signal,
        statements: [{ kind: 'exec', sql: 'INSERT INTO demo_schema_events(version,note) VALUES(?,?)', parameters: [current.version + 1, 'Mizar 本地版本迁移演示'] }] });
    }, { owner: page.key });
    const value = await task.result;
    if (!retired && page.visible && stamp === revision) {
      const receipt = value as { version?: number; toVersion?: number };
      version.value = receipt.version ?? receipt.toVersion ?? null; emit('result', value);
    }
  } catch (error) { if (!retired && page.visible && stamp === revision) emit('failure', error); }
  finally { if (stamp === revision) { busy.value = false; task = undefined; } }
}
function hide() { revision++; task?.cancel(); task = undefined; busy.value = false; }
function dispose() { if (retired) return; retired = true; hide(); queue.dispose(); }
onShow(() => { available.value = mz.canIUse('migrateDatabase') && mz.canIUse('getDatabaseVersion'); });
onHide(hide); onUnload(dispose); onUnmounted(dispose);
</script>
<template>
  <MzView class="database-migration-panel">
    <MzText class="database-migration-panel__title">升级本地数据库</MzText>
    <MzText class="database-migration-panel__note">第一次先创建示例库，之后可查看版本或升级。只操作独立的示例数据库，不访问账号数据。</MzText>
    <MzText class="database-migration-panel__status" role="status">{{ available ? version === null ? '可以体验，尚未读取版本' : `当前版本：${version}` : '当前平台暂不支持数据库升级' }}</MzText>
    <MzView class="database-migration-panel__actions">
      <MzButton class="database-migration-panel__create" :disabled="busy || !available" @tap="perform('create')">创建示例库</MzButton>
      <MzButton class="database-migration-panel__read" variant="outline" :disabled="busy || !available" @tap="perform('read')">查看版本</MzButton>
      <MzButton class="database-migration-panel__migrate" variant="outline" :disabled="busy || !available" @tap="perform('migrate')">升级一个版本</MzButton>
    </MzView>
    <MzText class="database-migration-panel__note">创建只需一次；已创建的库请直接查看或升级。升级会向示例库新增一条记录，失败后不会自动重试。</MzText>
    <MzButton variant="text" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起数据库说明' : '查看数据库说明' }}</MzButton>
    <MzText v-if="detailsOpen" class="database-migration-panel__note">使用原生 SQLite 的事务版本迁移，数据库名为 mizar_demo_schema。首次从 0 升到 1；后续每次加 1。查询不会创建不存在的库，不支持的平台也不会用普通键值存储替代。</MzText>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.database-migration-panel { display: flex; flex-direction: column; gap: 20rpx; margin-top: 24rpx; padding-top: 32rpx; border-top: 2rpx solid theme.$color-border; }
.database-migration-panel__title { font-size: 32rpx; font-weight: 600; color: theme.$color-text; }
.database-migration-panel__note, .database-migration-panel__status { font-size: 24rpx; line-height: 38rpx; color: theme.$color-text-secondary; }
.database-migration-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; }
</style>
