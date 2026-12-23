import { boundedInteger } from './controls.ts';
import { selectionOptions } from './selection.ts';
import type { MzPickerOption } from './selection.ts';
export interface MzSwipeActionItem extends MzPickerOption { tone?: 'primary' | 'danger' | 'neutral' }
export interface MzSwipeActionProps {
  modelValue?: boolean;
  /** One to three unique actions. More actions need a menu, not a narrower touch target. */
  actions?: MzSwipeActionItem[];
  height?: number;
  actionWidth?: number;
  disabled?: boolean;
  closeOnAction?: boolean;
  showToggle?: boolean;
  label?: string;
}
export interface SwipeControlProps { open: boolean; width: number; height: number; disabled: boolean }
export function swipeActions(items: readonly MzSwipeActionItem[]): MzSwipeActionItem[] {
  const options = selectionOptions(items);
  return options.length <= 3 ? options : [];
}
export function swipeActionWidth(width?: number): number { return boundedInteger(width, 76, 44, 88); }
export function swipeOffset(value: number, width: number): number { return Math.min(0, Math.max(-width, Number.isFinite(value) ? value : 0)); }
export function nativeSwipeOffset(event: unknown, width: number): number | null {
  const detail = event && typeof event === 'object' ? (event as { detail?: { x?: unknown; source?: string } }).detail : undefined;
  return detail && (detail.source === 'touch' || detail.source === 'touch-out-of-bounds') && typeof detail.x === 'number' && Number.isFinite(detail.x) ? swipeOffset(detail.x, width) : null;
}
