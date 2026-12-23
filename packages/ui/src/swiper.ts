import { boundedInteger } from './controls.ts';
import type { MzSelectionValue } from './selection.ts';
export interface MzSwiperItem { value: MzSelectionValue; label?: string; src?: string }
export interface MzSwiperProps { modelValue?: number; items?: MzSwiperItem[]; height?: number; autoplay?: boolean; circular?: boolean; interval?: number; disabled?: boolean; indicator?: boolean; label?: string }
export interface SwiperControlProps { current: number; items: MzSwiperItem[]; height: number; autoplay: boolean; circular: boolean; interval: number; disabled: boolean }
export function swiperItems(items: readonly MzSwiperItem[]): MzSwiperItem[] { const valid = items.filter(item => item && (typeof item.value === 'string' || typeof item.value === 'number' && Number.isFinite(item.value))); const counts = new Map<MzSelectionValue, number>(); for (const item of valid) counts.set(item.value, (counts.get(item.value) ?? 0) + 1); return valid.filter(item => counts.get(item.value) === 1); }
export function swiperIndex(value: number, count: number): number { return boundedInteger(value, 0, 0, Math.max(0, count - 1)); }
export function swiperEventIndex(event: unknown): number | null { const current = event && typeof event === 'object' ? (event as { detail?: { current?: unknown } }).detail?.current : event; return typeof current === 'number' && Number.isInteger(current) && current >= 0 ? current : null; }
