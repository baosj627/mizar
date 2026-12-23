import type { MzSelectionValue } from './selection.ts';
export interface MzGridItem { value: MzSelectionValue; label: string; icon?: string; description?: string; disabled?: boolean }
export interface MzTimelineItem { title: string; content?: string; time?: string; status?: 'normal' | 'active' | 'success' | 'error' }
export interface MzTableColumn { key: string; title: string; width?: number; align?: 'left' | 'center' | 'right'; sortable?: boolean }
export interface MzTableSort { key: string; order: 'asc' | 'desc' }
export type MzTableRow = Record<string, unknown>;
export function displayCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') { try { return JSON.stringify(value); } catch { return ''; } }
  return String(value);
}
export function tableColumns(columns: readonly MzTableColumn[]): MzTableColumn[] {
  const counts = new Map<string, number>();
  for (const column of columns) counts.set(column.key, (counts.get(column.key) ?? 0) + 1);
  return columns.filter(column => typeof column.key === 'string' && column.key.length > 0 && counts.get(column.key) === 1);
}
export function sortedRows(rows: readonly MzTableRow[], columns: readonly MzTableColumn[], sort: MzTableSort | null | undefined): { row: MzTableRow; index: number }[] {
  const entries = rows.map((row, index) => ({ row, index }));
  if (!sort || !columns.some(column => column.key === sort.key && column.sortable)) return entries;
  const direction = sort.order === 'desc' ? -1 : 1;
  return entries.sort((a, b) => {
    const left = a.row[sort.key]; const right = b.row[sort.key];
    const diff = typeof left === 'number' && Number.isFinite(left) && typeof right === 'number' && Number.isFinite(right) ? left - right : displayCell(left).localeCompare(displayCell(right));
    return diff * direction || a.index - b.index;
  });
}
