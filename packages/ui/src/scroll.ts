export interface MzScrollProps {
  /** Opt into mz.createScrollContext using a unique logical ID in the page. */
  scrollId?: string;
  /** Logical pixels, applied once when this scroll owner is mounted. */
  initialScrollTop?: number;
}
export interface MzScrollToOptions { top: number; animated?: boolean }
/** True means the command was dispatched, not that native animation completed. */
export interface MzScrollHandle { scrollTo(options: MzScrollToOptions): boolean }
export function readScrollTop(event: unknown): number {
  const value = event && typeof event === 'object' ? (event as { detail?: { scrollTop?: number }; scrollTop?: number }) : {};
  return initialScrollOffset(value.detail?.scrollTop ?? value.scrollTop ?? 0) ?? 0;
}
export function initialScrollOffset(value: number | undefined): number | undefined {
  return value === undefined ? undefined : Number.isFinite(value) ? Math.max(0, value) : 0;
}
