import { convertRpxValue, parseStyleDeclarations } from './rpx-value.mjs';
import type { RpxValueOptions } from './rpx-value.mjs';
/** Real Lynx/Web PAPI accepts CSS names, not Vue camelCase style keys. */
const unitless = new Set(['opacity', 'z-index', 'font-weight', 'flex', 'flex-grow', 'flex-shrink', 'order', 'aspect-ratio', 'line-clamp']);
export function renderStyle(input: unknown, options?: RpxValueOptions): Record<string, string | number> {
  const normalized: Record<string, unknown> = {}, output: Record<string, string | number> = {};
  function collect(value: unknown) {
    if (Array.isArray(value)) { for (const item of value) collect(item); return; }
    const declarations = typeof value === 'string' ? parseStyleDeclarations(value) : value && typeof value === 'object' ? Object.entries(value) : [];
    for (const [name, item] of declarations) Object.defineProperty(normalized, name, { value: item, enumerable: true, configurable: true, writable: true });
  }
  collect(input);
  for (const [name, value] of Object.entries(normalized)) {
    if (value === undefined || value === null || value === '') continue;
    const css = name.startsWith('--') ? name : name.replace(/[A-Z]/g, character => '-' + character.toLowerCase());
    if (typeof value === 'number') { if (!Number.isFinite(value)) continue; output[css] = name.startsWith('--') || unitless.has(css) ? String(value) : value === 0 ? '0px' : value + 'px'; }
    else if (typeof value === 'string') output[css] = convertRpxValue(value, options);
  }
  return output;
}
/** v-bind objects keep their events/props; only their style is normalized. */
export function renderAttrs<T>(input: T, options?: RpxValueOptions): T {
  if (!input || typeof input !== 'object' || !Object.prototype.hasOwnProperty.call(input, 'style')) return input;
  return { ...input, style: renderStyle((input as Record<string, unknown>).style, options) };
}
