// SVGA-Format MovieEntity encoder. Only admitted bounded scene objects enter here.
import { SVGA_LIMITS, EMPTY_FRAME } from './svga-render-limits.mjs';
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

// All MovieEntity field tags fit one byte. Write into one bounded buffer rather
// than allocating and concatenating a typed array per scalar, message and frame.
class Writer {
  constructor() {
    this.data = new Uint8Array(4096);
    this.view = new DataView(this.data.buffer);
    this.offset = 0;
  }
  reserve(count) {
    const needed = this.offset + count;
    if (needed <= this.data.length) return;
    if (needed > SVGA_LIMITS.inflatedBytes) fail('RESOURCE_EXHAUSTED', 'SVGA encoded scene exceeds 8 MiB');
    const next = new Uint8Array(Math.min(SVGA_LIMITS.inflatedBytes, Math.max(needed, this.data.length * 2)));
    next.set(this.data);
    this.data = next;
    this.view = new DataView(next.buffer);
  }
  integer(value) {
    if (!Number.isInteger(value) || value < 0 || value > 0x7fffffff) fail('MEDIA_ERROR', 'Invalid SVGA integer');
    do {
      this.reserve(1);
      this.data[this.offset++] = (value & 127) | (value >= 128 ? 128 : 0);
      value >>>= 7;
    } while (value);
  }
  number(field, value) {
    this.integer(field * 8);
    this.integer(value);
  }
  float(field, value) {
    if (!Number.isFinite(value)) fail('MEDIA_ERROR', 'Invalid SVGA float');
    this.reserve(5);
    this.data[this.offset++] = field * 8 + 5;
    this.view.setFloat32(this.offset, value, true);
    this.offset += 4;
  }
  text(field, value) {
    this.integer(field * 8 + 2);
    this.integer(value.length);
    this.reserve(value.length);
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code > 127) fail('UNSUPPORTED', 'SVGA text must be normalized before encoding');
      this.data[this.offset++] = code;
    }
  }
  // Most nested records are <128 bytes. Expand the reserved prefix only
  // when required, so the budget is always charged for the exact wire size.
  begin(field) {
    this.reserve(2);
    this.data[this.offset++] = field * 8 + 2;
    return this.offset++;
  }
  end(prefix) {
    const start = prefix + 1, size = this.offset - start;
    if (size < 128) { this.data[prefix] = size; return; }
    const extra = size < 16384 ? 1 : size < 2097152 ? 2 : 3;
    this.reserve(extra);
    this.data.copyWithin(start + extra, start, this.offset);
    this.offset = prefix;
    this.integer(size);
    this.offset += size;
  }
  fields(field, value, names, firstInt = Infinity) {
    const prefix = this.begin(field);
    for (let i = 0; i < names.length; i++) {
      const n = value[names[i]];
      if (n === undefined) continue;
      if (i >= firstInt) this.number(i + 1, n);
      else this.float(i + 1, n);
    }
    this.end(prefix);
  }
  styles(value) {
    const prefix = this.begin(10);
    if (value.fill !== undefined) this.fields(1, value.fill, color);
    if (value.stroke !== undefined) this.fields(2, value.stroke, color);
    for (let i = 0; i < styleKeys.length; i++) {
      const n = value[styleKeys[i]];
      if (n === undefined) continue;
      if (i === 1 || i === 2) this.number(i + 3, n);
      else this.float(i + 3, n);
    }
    this.end(prefix);
  }
  shape(value) {
    const prefix = this.begin(5);
    this.number(1, value.type);
    if (value.shape) {
      const args = this.begin(2);
      this.text(1, value.shape.d);
      this.end(args);
    }
    if (value.rect) this.fields(3, value.rect, rect);
    if (value.ellipse) this.fields(4, value.ellipse, ellipse);
    if (value.styles) this.styles(value.styles);
    if (value.transform) this.fields(11, value.transform, transform);
    this.end(prefix);
  }
  frame(value) {
    const prefix = this.begin(2);
    if (value !== EMPTY_FRAME) {
      this.float(1, value.alpha);
      this.fields(2, value.layout, layout);
      this.fields(3, value.transform, transform);
      if (value.clipPath) this.text(4, value.clipPath);
      for (const shape of value.shapes) this.shape(shape);
    }
    this.end(prefix);
  }
}

const color = ['r', 'g', 'b', 'a'];
const styleKeys = ['strokeWidth', 'lineCap', 'lineJoin', 'miterLimit', 'lineDashI', 'lineDashII', 'lineDashIII'];
const layout = ['x', 'y', 'width', 'height'];
const rect = [...layout, 'cornerRadius'];
const ellipse = ['x', 'y', 'radiusX', 'radiusY'];
const transform = ['a', 'b', 'c', 'd', 'tx', 'ty'];

export function encodeSvgaMovie(movie) {
  const out = new Writer();
  out.text(1, movie.version ?? '2.0.0');
  out.fields(2, movie.params, ['viewBoxWidth', 'viewBoxHeight', 'fps', 'frames'], 2);
  for (const [key, data] of Object.entries(movie.images)) {
    const prefix = out.begin(3);
    out.text(1, key);
    out.integer(18);
    out.integer(data.length);
    out.reserve(data.length);
    out.data.set(data, out.offset);
    out.offset += data.length;
    out.end(prefix);
  }
  for (const sprite of movie.sprites) {
    const prefix = out.begin(4);
    out.text(1, sprite.imageKey);
    for (const frame of sprite.frames) out.frame(frame);
    if (sprite.matteKey) out.text(3, sprite.matteKey);
    out.end(prefix);
  }
  for (const audio of movie.audios ?? []) {
    const prefix = out.begin(5);
    out.text(1, audio.audioKey);
    out.number(2, audio.startFrame);
    out.number(3, audio.endFrame);
    out.number(4, audio.startTime);
    out.end(prefix);
  }
  return out.data.subarray(0, out.offset);
}
