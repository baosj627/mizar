// Canonical bounded, whitelist snapshot. No platform APIs or file/path access.
import { snapshotCompositionStrokeStyle } from './composition-stroke-style.mjs';
const invalid = message => { throw Object.assign(new Error(message), { code: 'INVALID_ARGUMENT' }); };
const exhausted = message => { throw Object.assign(new Error(message), { code: 'RESOURCE_EXHAUSTED' }); };
const record = (value, keys) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Composition entries must be objects');
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) invalid('Composition entries must be plain objects');
  // Do not execute nested getters while taking a public-call snapshot.
  const snapshot = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) invalid('Composition accessors are not supported');
    if (typeof key !== 'string' || keys && !keys.includes(key)) invalid('Unknown composition field');
    snapshot[key] = descriptor.value;
  }
  return snapshot;
};
const finite = value => typeof value === 'number' && Number.isFinite(value);
const color = value => { if (typeof value !== 'string' || ![7, 9].includes(value.length) || !/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/.test(value)) invalid('Colors must be #RRGGBB or #RRGGBBAA'); return value.toUpperCase(); };
function array(value, maximum, message) {
  if (!Array.isArray(value) || value.length < 1 || value.length > maximum) invalid(message);
  return Array.from({ length: value.length }, (_, index) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) invalid('Composition arrays must contain data entries, not holes or accessors');
    return descriptor.value;
  });
}
function canvas(input) {
  input = record(input);
  const { width, height } = input;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 4096 || height > 4096) invalid('Composition canvas must be 1..4096 pixels per edge');
  if (width * height > 8000000) exhausted('Composition canvas exceeds 8000000 pixels');
  const timeout = input.timeout === undefined ? 30000 : input.timeout;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000) invalid('Invalid composition timeout');
  if (input.signal !== undefined && (!input.signal || typeof input.signal.aborted !== 'boolean' || typeof input.signal.addEventListener !== 'function' || typeof input.signal.removeEventListener !== 'function')) invalid('Invalid composition cancellation signal');
  return { width, height, background: color(input.background === undefined ? '#00000000' : input.background), timeout, ...(input.signal === undefined ? {} : { signal: input.signal }) };
}
function path(input, bounds, defaults, budget) {
  input = record(input, defaults ? ['points', 'color', 'lineWidth'] : ['type', 'points', 'color', 'lineWidth', 'transform', 'opacity', 'strokeStyle']);
  const entries = array(input.points, 1024, 'Paths require 1..1024 points');
  if ((budget.points += entries.length) > 4096) exhausted('At most 4096 total path points are allowed');
  const points = entries.map(value => {
    const { x, y } = record(value, ['x', 'y']);
    if (!finite(x) || !finite(y) || x < 0 || y < 0 || x > bounds.width || y > bounds.height) invalid('Path points must lie in the canvas');
    return Object.freeze({ x, y });
  });
  const lineWidth = input.lineWidth === undefined ? defaults?.lineWidth : input.lineWidth;
  if (!finite(lineWidth) || lineWidth < 0.5 || lineWidth > 64) invalid('Path lineWidth must be between 0.5 and 64');
  return Object.freeze({ type: 'path', points: Object.freeze(points), color: color(input.color === undefined ? defaults?.color : input.color), lineWidth, ...affine(input.transform), ...opacity(input.opacity), ...(input.strokeStyle === undefined ? {} : { strokeStyle: snapshotCompositionStrokeStyle(input.strokeStyle) }) });
}
function opacity(value) { if (value === undefined) return {}; if (!finite(value) || value < 0 || value > 1) invalid('Layer opacity must be 0..1'); return { opacity: value }; }
function affine(value) {
  if (value === undefined) return {};
  const values = array(value, 6, 'Transform requires exactly six coefficients');
  if (values.length !== 6 || values.some((item, index) => !finite(item) || Math.abs(item) > (index < 4 ? 16 : 8192))) invalid('Transform coefficients exceed the affine bounds');
  return { transform: Object.freeze(values) };
}
function commands(input, bounds, budget) {
  record(input, ['type', 'commands', 'color', 'lineWidth', 'transform', 'fillRule', 'opacity', 'strokeStyle']);
  if (input.fillRule !== undefined && !['nonzero', 'evenodd'].includes(input.fillRule)) invalid('Unsupported bounded path fill rule');
  const entries = array(input.commands, 256, 'A curve requires 1..256 commands');
  if ((budget.commands += entries.length) > 1024) exhausted('At most 1024 total curve commands are allowed');
  let contours = 0, closed = false;
  const copied = entries.map((value, index) => {
    const entry = record(value), op = entry.op;
    const keys = op === 'M' || op === 'L' ? ['op', 'x', 'y'] : op === 'Q' ? ['op', 'cpx', 'cpy', 'x', 'y'] : op === 'C' ? ['op', 'cp1x', 'cp1y', 'cp2x', 'cp2y', 'x', 'y'] : op === 'Z' ? ['op'] : undefined;
    if (!keys || index === 0 && op !== 'M' || closed && op !== 'M') invalid('A closed contour requires a new M before further commands');
    if (op === 'M') { if (++contours > 16) exhausted('At most 16 contours per path layer'); closed = false; }
    else if (op === 'Z') closed = true;
    record(entry, keys);
    const result = { op };
    for (const key of keys.slice(1)) {
      const coordinate = entry[key], maximum = key.endsWith('x') ? bounds.width : bounds.height;
      if (!finite(coordinate) || coordinate < 0 || coordinate > maximum) invalid('Curve anchors and controls must lie in the canvas');
      result[key] = coordinate;
    }
    budget.points += (keys.length - 1) / 2;
    if (budget.points > 4096) exhausted('At most 4096 total anchors and controls are allowed');
    return Object.freeze(result);
  });
  if (!finite(input.lineWidth) || input.lineWidth < 0.5 || input.lineWidth > 64) invalid('Path lineWidth must be between 0.5 and 64');
  return Object.freeze({ type: 'pathCommands', commands: Object.freeze(copied), color: color(input.color), lineWidth: input.lineWidth, ...(input.fillRule === undefined ? {} : { fillRule: input.fillRule }), ...affine(input.transform), ...opacity(input.opacity), ...(input.strokeStyle === undefined ? {} : { strokeStyle: snapshotCompositionStrokeStyle(input.strokeStyle) }) });
}
function text(value) {
  if (typeof value !== 'string' || !value.length || value.length > 1024 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(value)) invalid('Text must be a bounded single line');
  let bytes = 0;
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) { const low = value.charCodeAt(++index); if (!(low >= 0xdc00 && low <= 0xdfff)) invalid('Text contains an unpaired surrogate'); bytes += 4; }
    else if (unit >= 0xdc00 && unit <= 0xdfff) invalid('Text contains an unpaired surrogate');
    else bytes += unit < 0x80 ? 1 : unit < 0x800 ? 2 : 3;
  }
  if (bytes > 4096) invalid('Text exceeds 4096 UTF-8 bytes');
  return value;
}
export function snapshotComposition(input) {
  input = record(input, ['width', 'height', 'background', 'format', 'quality', 'layers', 'timeout', 'signal', 'requestId']);
  const bounds = canvas(input), format = input.format === undefined ? 'png' : input.format, quality = input.quality === undefined ? 80 : input.quality;
  if (!['png', 'jpeg'].includes(format) || !Number.isInteger(quality) || quality < 1 || quality > 100) invalid('Invalid composition encoding options');
  const entries = array(input.layers, 64, 'Composition requires 1..64 layers');
  const budget = { images: 0, points: 0, commands: 0 };
  const layers = entries.map(value => {
    const layer = record(value);
    if (layer.type === 'path') return path(layer, bounds, undefined, budget);
    if (layer.type === 'pathCommands') return commands(layer, bounds, budget);
    if (layer.type === 'qrMatrix') {
      record(layer, ['type', 'cells', 'modules', 'x', 'y', 'size']);
      const { cells, modules, x, y, size } = layer;
      if (++budget.images > 8) exhausted('At most 8 image layers are allowed');
      if (![modules, x, y, size].every(Number.isInteger) || modules < 1 || modules > 185 ||
          x < 0 || y < 0 || size < Math.max(16, modules) || size > 1024 || x + size > bounds.width || y + size > bounds.height ||
          typeof cells !== 'string' || cells.length !== modules * modules || /[^01]/.test(cells)) invalid('Invalid bounded QR matrix');
      return Object.freeze({ type: 'qrMatrix', cells, modules, x, y, size });
    }
    if (!['image', 'rect', 'text'].includes(layer.type)) invalid('Unsupported composition layer type');
    record(layer, layer.type === 'image' ? ['type', 'fileId', 'x', 'y', 'width', 'height', 'fit', 'transform', 'opacity'] : layer.type === 'text' ? ['type', 'text', 'x', 'y', 'width', 'height', 'fontSize', 'color', 'align', 'fontFamily', 'transform', 'opacity'] : ['type', 'x', 'y', 'width', 'height', 'color', 'transform', 'opacity']);
    const { x, y, width, height } = layer;
    const transformed = affine(layer.transform), matrix = transformed.transform;
    // Only a complete origin-based, stretched quarter-turn image may have an
    // untransformed rectangle outside the swapped target. Exact matrices map
    // its four corners onto that target; arbitrary affine/clipping rules stay
    // unchanged for rectangles that already satisfy the original bounds.
    const quarterTurn = layer.type === 'image' && layer.fit === 'stretch' && x === 0 && y === 0 && width > 0 && height > 0 && width <= 4096 && height <= 4096 && width === bounds.height && height === bounds.width && matrix &&
      ((matrix[0] === 0 && matrix[1] === 1 && matrix[2] === -1 && matrix[3] === 0 && matrix[4] === height && matrix[5] === 0) ||
       (matrix[0] === 0 && matrix[1] === -1 && matrix[2] === 1 && matrix[3] === 0 && matrix[4] === 0 && matrix[5] === width));
    if (![x, y, width, height].every(finite) || x < 0 || y < 0 || width <= 0 || height <= 0 || !quarterTurn && (x + width > bounds.width || y + height > bounds.height)) invalid('Layer rectangle must be fully inside the canvas');
    const rect = { type: layer.type, x, y, width, height, ...transformed, ...opacity(layer.opacity) };
    if (layer.type === 'rect') return Object.freeze({ ...rect, color: color(layer.color) });
    if (layer.type === 'text') {
      const align = layer.align === undefined ? 'left' : layer.align, fontFamily = layer.fontFamily === undefined ? 'system' : layer.fontFamily;
      if (!finite(layer.fontSize) || layer.fontSize < 1 || layer.fontSize > 256 || !['left', 'center', 'right'].includes(align) || fontFamily !== 'system') invalid('Only bounded system-font text is supported');
      return Object.freeze({ ...rect, text: text(layer.text), fontSize: layer.fontSize, color: color(layer.color), align, fontFamily });
    }
    if (++budget.images > 8) exhausted('At most 8 image layers are allowed');
    if (typeof layer.fileId !== 'string' || !layer.fileId || layer.fileId.length > 256) invalid('Image layer requires an owned fileId');
    const fit = layer.fit === undefined ? 'contain' : layer.fit;
    if (!['contain', 'cover', 'stretch'].includes(fit)) invalid('Invalid image fit');
    return Object.freeze({ ...rect, fileId: layer.fileId, fit });
  });
  return Object.freeze({ ...bounds, format, quality, layers: Object.freeze(layers) });
}
export function snapshotSignature(input) {
  input = record(input, ['width', 'height', 'background', 'strokes', 'timeout', 'signal']);
  const bounds = canvas(input);
  const strokes = array(input.strokes, 64, 'Signature requires 1..64 strokes');
  const budget = { points: 0 };
  const layers = strokes.map(value => path(value, bounds, { color: '#1E2330', lineWidth: 3 }, budget));
  return Object.freeze({ ...bounds, format: 'png', quality: 80, layers: Object.freeze(layers) });
}
export function compositionInputIds(options) { return [...new Set(options.layers.filter(layer => layer.type === 'image').map(layer => layer.fileId))]; }
