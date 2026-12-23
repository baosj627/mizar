import { inject, provide, computed } from '@mizar/vue';
import type { ComputedRef } from '@mizar/vue';
import { fontIconGlyphs } from './font-icons.ts';
import type { MzFontIconName } from './font-icons.ts';
export type MzAlign = 'start' | 'center' | 'end' | 'stretch';
export type MzJustify = 'start' | 'center' | 'end' | 'between' | 'around';
export const rowContextKey = 'mizar.ui.row';
export function provideRowGap(getter: () => number) { provide(rowContextKey, computed(getter)); }
export function useRowGap() { return inject<ComputedRef<number>>(rowContextKey, computed(() => 0)); }
export function justifyValue(value: MzJustify) { return value === 'between' ? 'space-between' : value === 'around' ? 'space-around' : value === 'start' ? 'flex-start' : value === 'end' ? 'flex-end' : value; }
export function alignValue(value: MzAlign) { return value === 'start' ? 'flex-start' : value === 'end' ? 'flex-end' : value; }
export const semanticIconGlyphs = { check: '✓', close: '×', add: '+', minus: '−', left: '‹', right: '›', up: '⌃', down: '⌄', info: 'i', warning: '!', star: '★', heart: '♥' } as const;
export const iconGlyphs = { ...fontIconGlyphs, ...semanticIconGlyphs } as const;
export type MzIconName = keyof typeof iconGlyphs | `font:${MzFontIconName}`;
export function iconPresentation(name: string): { glyph: string; font: boolean } {
  const own=(value:object,key:string)=>Object.prototype.hasOwnProperty.call(value,key);
  if(own(semanticIconGlyphs,name))return {glyph:semanticIconGlyphs[name as keyof typeof semanticIconGlyphs],font:false};
  const key=name.startsWith('font:')?name.slice(5):name;
  return own(fontIconGlyphs,key)?{glyph:fontIconGlyphs[key as MzFontIconName],font:true}:{glyph:'?',font:false};
}
