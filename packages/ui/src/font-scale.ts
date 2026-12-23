import { cssLength, designLength } from './length.ts';
import type { MzLength } from './length.ts';
/** Explicit application typography override. Not an OS preference observer. */
export function validateFontScale(value: number | undefined) { if (value !== undefined && (!Number.isFinite(value) || value < .5 || value > 3)) throw new TypeError('fontScale must be an explicit finite value from .5 to 3'); return value; }
const px = designLength;
// Match the real Sass control baselines; explicit scale remains an application
// typography choice, not a screen-density multiplier or OS preference lock.
const buttonMetrics = { small: [12, 18, 32, 6, 10], medium: [13, 20, 44, 9, 12], large: [15, 22, 48, 11, 14] } as const;
const inputMetrics = { fontSize: 14, lineHeight: 22, height: 44 } as const;
export function buttonFontStyle(scale: number | undefined, size: 'small' | 'medium' | 'large') { if (scale === undefined) return {}; validateFontScale(scale); const metrics = buttonMetrics[size]; return { 'font-size': px(metrics[0] * scale), 'line-height': px(metrics[1] * scale), 'min-height': px(metrics[2] * scale), 'padding-top': px(metrics[3] * scale), 'padding-bottom': px(metrics[3] * scale), 'padding-left': px(metrics[4] * scale), 'padding-right': px(metrics[4] * scale) }; }
export function buttonLabelStyle(scale: number | undefined, size: 'small' | 'medium' | 'large') { const style = buttonFontStyle(scale, size); return { ...(style['font-size'] ? { 'font-size': style['font-size'] } : {}), ...(style['line-height'] ? { 'line-height': style['line-height'] } : {}), ...(scale === undefined ? {} : { 'flex-shrink': '1', 'min-width': '0px' }) }; }
export function inputFontStyle(scale: number | undefined, multiline = false) { if (scale === undefined) return {}; validateFontScale(scale); return { 'font-size': px(inputMetrics.fontSize * scale), 'line-height': px(inputMetrics.lineHeight * scale), 'min-height': px(inputMetrics.height * scale), ...(multiline ? {} : { height: px(inputMetrics.height * scale) }) }; }
export function textFontStyle(fontSize: MzLength | undefined, lineHeight: MzLength | undefined, scale: number | undefined) {
  if (fontSize === undefined && lineHeight === undefined) return {};
  if (fontSize === undefined) throw new TypeError('fontSize is required with explicit lineHeight');
  const font = cssLength(fontSize, 14, 1, 256);
  const unit = font.endsWith('rpx') ? 'rpx' : 'px';
  const line = lineHeight === undefined ? `${Number.parseFloat(font) * 1.5}${unit}` : cssLength(lineHeight, 21, 1, 512);
  if ((line.endsWith('rpx') ? 'rpx' : 'px') === unit && Number.parseFloat(line) < Number.parseFloat(font)) throw new TypeError('lineHeight must fit the glyph size');
  validateFontScale(scale);
  const scaled = (value: string) => Math.round(Number.parseFloat(value) * (scale ?? 1) * 1000) / 1000 + (value.endsWith('rpx') ? 'rpx' : 'px');
  return { 'font-size': scaled(font), 'line-height': scaled(line) };
}
