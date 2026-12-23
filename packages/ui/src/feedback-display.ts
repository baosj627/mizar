/** Portable feedback/display contracts. Vant-compatible concepts, not DOM APIs. */
export interface MzBarrageItem { id: string | number; text: string | number }
export interface MzShareSheetOption { name: string; icon?: string; description?: string; disabled?: boolean }
export type MzShareSheetOptions = MzShareSheetOption[] | MzShareSheetOption[][];
export interface MzPopoverAction { text: string; icon?: string; disabled?: boolean; color?: string }
export interface MzFloatingBubbleOffset { x: number; y: number }
export type MzFloatingBubbleAxis = 'x' | 'y' | 'xy' | 'lock';
export type MzFloatingBubbleMagnetic = 'x' | 'y';
export interface HighlightPart { text: string; highlight: boolean }
export function highlightParts(text: string, keywords: string | string[], caseSensitive = false): HighlightPart[] {
  const source = String(text ?? '');
  const words = [...new Set((Array.isArray(keywords) ? keywords : [keywords]).filter(word => typeof word === 'string' && word.length > 0))];
  // Literal matching cannot execute a developer's text as a regular expression.
  // Mark the union so overlapping keywords remain entirely highlighted.
  const marked = new Uint8Array(source.length);
  for (const word of words) {
    const needle = caseSensitive ? word : word.toLocaleLowerCase();
    for (let offset = 0; offset <= source.length - word.length; offset++) {
      const part = source.slice(offset, offset + word.length);
      if ((caseSensitive ? part : part.toLocaleLowerCase()) === needle) marked.fill(1, offset, offset + word.length);
    }
  }
  const parts: HighlightPart[] = []; let start = 0;
  for (let offset = 1; offset <= source.length; offset++) {
    if (offset < source.length && marked[offset] === marked[start]) continue;
    parts.push({ text: source.slice(start, offset), highlight: marked[start] === 1 }); start = offset;
  }
  return parts;
}
export function displayNumber(value: number | undefined, fallback: number, min: number, max: number) { return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback; }
export function panelAnchors(values: number[], height: number): number[] {
  const maximum = Math.max(0, height); const valid = values.filter(value => Number.isFinite(value) && value > 0).map(value => Math.min(maximum, value));
  return [...new Set((valid.length ? valid : [Math.min(100, maximum), maximum * .6]).map(Math.round))].sort((a, b) => a - b);
}
export function nearestAnchor(value: number, anchors: number[]) { return anchors.reduce((closest, anchor) => Math.abs(anchor - value) < Math.abs(closest - value) ? anchor : closest, anchors[0] ?? value); }
export function bubblePosition(position: MzFloatingBubbleOffset, width: number, height: number, size: { width: number; height: number }, gap: number | MzFloatingBubbleOffset) {
  const x = displayNumber(typeof gap === 'number' ? gap : gap.x, 24, 0, Math.max(0, width / 2));
  const y = displayNumber(typeof gap === 'number' ? gap : gap.y, 24, 0, Math.max(0, height / 2));
  const right = Math.max(x, width - size.width - x), bottom = Math.max(y, height - size.height - y);
  return { x: displayNumber(position.x, right, x, right), y: displayNumber(position.y, bottom, y, bottom) };
}
export function shareRows(options: MzShareSheetOptions): MzShareSheetOption[][] {
  if (!Array.isArray(options)) return [];
  const rows = Array.isArray(options[0]) ? options as MzShareSheetOption[][] : [options as MzShareSheetOption[]];
  return rows.slice(0, 8).map(row => row.filter(item => item && typeof item.name === 'string').slice(0, 24));
}
export function barrageItems(items: MzBarrageItem[]) {
  const ids = new Set<string | number>();
  return (Array.isArray(items) ? items : []).filter(item => { if (!item || !['string', 'number'].includes(typeof item.id) || !['string', 'number'].includes(typeof item.text) || ids.has(item.id)) return false; ids.add(item.id); return true; }).slice(0, 100);
}
export function previewImages(images: string[]) { return (Array.isArray(images) ? images : []).filter(image => typeof image === 'string' && image.length > 0).slice(0, 200); }
export function rollingColumns(start: number, target: number, value: number) {
  const length = Math.max(String(Math.abs(Math.trunc(start))).length, String(Math.abs(Math.trunc(target))).length);
  return String(Math.abs(Math.trunc(value))).padStart(length, '0').split('');
}
