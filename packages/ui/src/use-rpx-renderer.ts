import { useResponsiveContextStyle } from './responsive.ts';
import { renderAttrs, renderStyle } from './render-style.ts';
import { resolveRpxInlineValue } from './rpx-value.mjs';

/** One shared page/pane ref drives inline geometry without per-SFC subscriptions. */
export function useRpxRenderer() {
  const native = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx';
  if (!native) return { style: renderStyle, attrs: renderAttrs, units: undefined };
  const context = useResponsiveContextStyle();
  // 每个组件最多保留 4 份小样式结果；不按输入身份缓存，深层修改仍逐次解析。
  // 省掉等值 SET_STYLE 的跨线程传输，而非跳过 rpx/旋转或可变样式的计算。
  const recent: Record<string, string | number>[] = [];
  function stableStyle(output: Record<string, string | number>, names: string[]) {
    if (names.length > 64) return output;
    for (let index = 0; index < recent.length; index++) {
      const previous = recent[index], keys = Object.keys(previous);
      // shorthand / longhand 的覆盖顺序也属于样式语义，不能只比较无序键值。
      if (keys.length !== names.length || names.some((name, offset) => name !== keys[offset] || output[name] !== previous[name])) continue;
      if (index > 0) { recent.splice(index, 1); recent.unshift(previous); }
      return previous;
    }
    recent.unshift(output);
    if (recent.length > 4) recent.pop();
    return output;
  }
  function units() {
    const current = context.value;
    const unit = Number.parseFloat(current['--mz-rpx-unit'] ?? current['--mz-r'] ?? '0.5px');
    const fullUnit = Number.parseFloat(current['--mz-rpx-full-unit'] ?? current['--mz-rf'] ?? '0.5px');
    return { unit, fullUnit };
  }
  function style(input: unknown): Record<string, string | number> {
    const options = units();
    const output = renderStyle(input, options);
    const names = Object.keys(output);
    for (const name of names) {
      const value = output[name];
      // Keep nested calc flattening and the lexer's string/URL handling intact;
      // concrete px, colors and ordinary transforms need no second value scan.
      if (typeof value === 'string' && /rpx|--mz-r|calc\s*\(/i.test(value)) output[name] = resolveRpxInlineValue(value, options);
    }
    return stableStyle(output, names);
  }
  function attrs<T>(input: T): T {
    if (!input || typeof input !== 'object' || !Object.prototype.hasOwnProperty.call(input, 'style')) return input;
    return { ...input, style: style((input as Record<string, unknown>).style) };
  }
  return { style, attrs, units };
}
