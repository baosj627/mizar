import { sandboxFields } from './sandbox-files.mjs';
const invalid = () => { throw Object.assign(new Error('Invalid bounded composition stroke style'), { code: 'INVALID_ARGUMENT' }); };
/** Exact optional style snapshot, shared with retained Canvas. Native dash
 * effects repeat odd patterns themselves; the original <=16 entries remain
 * immutable on the wire and do not silently increase a public quota. */
export function snapshotCompositionStrokeStyle(input) {
  let raw; try { raw = sandboxFields(input, ['lineCap', 'lineJoin', 'miterLimit', 'lineDash', 'dashOffset']); } catch { invalid(); }
  const lineCap = raw.lineCap === undefined ? 'round' : raw.lineCap, lineJoin = raw.lineJoin === undefined ? 'round' : raw.lineJoin, miterLimit = raw.miterLimit === undefined ? 10 : raw.miterLimit, dashOffset = raw.dashOffset === undefined ? 0 : raw.dashOffset;
  if (!['butt', 'round', 'square'].includes(lineCap) || !['miter', 'round', 'bevel'].includes(lineJoin) || typeof miterLimit !== 'number' || !Number.isFinite(miterLimit) || miterLimit < 1 || miterLimit > 64 || typeof dashOffset !== 'number' || !Number.isFinite(dashOffset) || Math.abs(dashOffset) > 8192) invalid();
  const values = raw.lineDash === undefined ? [] : raw.lineDash;
  if (!Array.isArray(values) || values.length > 16) invalid();
  const lineDash = [];
  for (let index = 0; index < values.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(values, String(index));
    if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'number' || !Number.isFinite(descriptor.value) || descriptor.value < 0 || descriptor.value > 1024) invalid();
    lineDash.push(descriptor.value);
  }
  if (lineDash.length && !lineDash.some(value => value > 0)) invalid();
  return Object.freeze({ lineCap, lineJoin, miterLimit, lineDash: Object.freeze(lineDash), dashOffset });
}
