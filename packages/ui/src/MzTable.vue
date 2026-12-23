<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { displayCell, sortedRows, tableColumns } from './content.ts';
import type { MzTableColumn, MzTableRow, MzTableSort } from './content.ts';
const props = withDefaults(defineProps<{ columns: MzTableColumn[]; rows: MzTableRow[]; sort?: MzTableSort | null; striped?: boolean; emptyText?: string }>(), { sort: null, striped: false, emptyText: '暂无数据' });
const emit = defineEmits<{ 'update:sort': [value: MzTableSort | null]; sortChange: [value: MzTableSort | null]; rowTap: [row: MzTableRow, index: number] }>();
const columns = computed(() => tableColumns(props.columns));
const rows = computed(() => sortedRows(props.rows, columns.value, props.sort));
function cellStyle(column: MzTableColumn) { return { flex: column.width && Number.isFinite(column.width) && column.width > 0 ? '0 1 auto' : '1', width: column.width && Number.isFinite(column.width) && column.width > 0 ? column.width + 'px' : '0px', textAlign: column.align ?? 'left' }; }
function toggleSort(column: MzTableColumn) {
  if (!column.sortable) return;
  const next: MzTableSort | null = props.sort?.key !== column.key ? { key: column.key, order: 'asc' } : props.sort.order === 'asc' ? { key: column.key, order: 'desc' } : null;
  emit('update:sort', next); emit('sortChange', next ? { ...next } : null);
}
</script>
<template><MzView class="mz-table" role="table"><MzView class="mz-table__header" role="row"><MzView v-for="column in columns" :key="column.key" class="mz-table__cell mz-table__heading" :style="cellStyle(column)" :role="column.sortable ? 'button' : 'columnheader'" :aria-sort="sort && sort.key === column.key ? (sort.order === 'asc' ? 'ascending' : 'descending') : undefined" :accessibility-label="column.title" :aria-label="column.title" @tap="toggleSort(column)"><MzText class="mz-table__title">{{ column.title }}{{ column.sortable ? (props.sort?.key === column.key ? props.sort.order === 'asc' ? ' ↑' : ' ↓' : ' ↕') : '' }}</MzText></MzView></MzView><MzView v-for="(entry, position) in rows" :key="entry.index" class="mz-table__row" :class="{ 'mz-table__row--striped': striped && position % 2 === 1 }" role="row" @tap="emit('rowTap', entry.row, entry.index)"><MzView v-for="column in columns" :key="column.key" class="mz-table__cell" :style="cellStyle(column)" role="cell"><slot name="cell" :row="entry.row" :column="column" :index="entry.index" :value="entry.row[column.key]"><MzText class="mz-table__text">{{ displayCell(entry.row[column.key]) }}</MzText></slot></MzView></MzView><MzText v-if="!rows.length" class="mz-table__empty">{{ emptyText }}</MzText></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-table { display: flex; flex-direction: column; border-top: 1px solid theme.$color-border; border-left: 1px solid theme.$color-border; }
.mz-table__header, .mz-table__row { display: flex; flex-direction: row; align-items: stretch; }
.mz-table__header { background-color: theme.$color-surface-muted; }
.mz-table__cell { min-width: 0; min-height: 88rpx; padding: 20rpx 16rpx; border-right: 1px solid theme.$color-border; border-bottom: 1px solid theme.$color-border; box-sizing: border-box; }
.mz-table__title { color: theme.$color-text; font-size: 26rpx; line-height: 44rpx; font-weight: 600; }
.mz-table__text { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; }
.mz-table__row--striped { background-color: theme.$color-surface-muted; }
.mz-table__empty { padding: 44rpx 24rpx; border-right: 1px solid theme.$color-border; border-bottom: 1px solid theme.$color-border; text-align: center; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; }
</style>
