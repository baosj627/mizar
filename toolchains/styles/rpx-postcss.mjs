import { convertRpxValue } from '../../packages/ui/src/rpx-value.mjs';
import { list } from 'postcss';

const sides = ['top', 'right', 'bottom', 'left'];
const length = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:rpx|px|ppx|%|em|rem|vw|vh|vmin|vmax|svh|lvh|dvh|svw|lvw|dvw|cm|mm|q|in|pt|pc|ex|ch|cap|ic|lh|rlh)$/i;
function spacingSides(property, value) {
  const parts = list.space(value);
  // A top-level var() may substitute several sides, so it cannot be expanded
  // before substitution. Math functions, dimensions and auto are single values.
  if (parts.length < 1 || parts.length > 4 || !parts.every(part => length.test(part) || /^[+-]?0(?:\.0*)?$/.test(part) || property === 'margin' && part === 'auto' || /^(?:calc|min|max|clamp)\([\s\S]*\)$/i.test(part))) return null;
  const [top, right = top, bottom = top, left = right] = parts;
  return [top, right, bottom, left];
}

/** Process values after Sass, keeping all explicit px/ppx/percent units unchanged. */
export function mizarRpxPostcss(options) {
  return {
    postcssPlugin: 'mizar-rpx',
    Declaration(declaration) {
      const original = declaration.value;
      const converted = convertRpxValue(original, options);
      // Native variable/shorthand encoding can lose mixed calc(...) + 0 sides.
      // Emit explicit sides for App CSS without changing the author's spacing,
      // cascade order or !important. Web/mini-program CSS stays compact.
      const property = declaration.prop.toLowerCase();
      const values = options?.nativeSpacing === true && converted !== original && /^(?:margin|padding)$/.test(property) ? spacingSides(property, original) : null;
      if (values) {
        for (const [index, value] of values.entries()) declaration.cloneBefore({ prop: `${property}-${sides[index]}`, value: convertRpxValue(value, options) });
        declaration.remove();
      } else declaration.value = converted;
    },
    AtRule(rule) {
      const converted = convertRpxValue(rule.params, options);
      if (converted === rule.params) return;
      if (/^(?:media|container)$/i.test(rule.name)) throw rule.error('[Mizar] rpx is not supported in media/container conditions. Use px for logical breakpoints; rpx remains available in declarations inside the query.');
      rule.params = converted;
    },
  };
}
mizarRpxPostcss.postcss = true;
export default mizarRpxPostcss;
