// SVGA-Format MovieEntity encoder. Only admitted bounded scene objects enter here.
import { SVGA_LIMITS, EMPTY_FRAME } from './svga-render-limits.mjs';
const fail = (code,message) => { throw Object.assign(new Error(message),{code}); };
const concat = parts => { const size = parts.reduce((size, part) => size + part.length, 0); if (size > SVGA_LIMITS.inflatedBytes) fail('RESOURCE_EXHAUSTED','SVGA encoded scene exceeds 8 MiB'); const result = new Uint8Array(size); let offset = 0; for (const part of parts) { result.set(part, offset); offset += part.length; } return result; };
const integer = value => { if (!Number.isInteger(value) || value < 0 || value > 0x7fffffff) fail('MEDIA_ERROR','Invalid SVGA integer'); const result = []; do { const next = value & 127; value = Math.floor(value / 128); result.push(next | (value ? 128 : 0)); } while (value); return Uint8Array.from(result); };
const part = (field, bytes) => concat([integer(field * 8 + 2), integer(bytes.length), bytes]);
function text(field, value) {
  const bytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code > 127) fail('UNSUPPORTED', 'SVGA text must be normalized before encoding');
    bytes[i] = code;
  }
  return part(field, bytes);
}
const number = (field, value) => concat([integer(field * 8), integer(value)]);
const float = (field, value) => { if (!Number.isFinite(value)) fail('MEDIA_ERROR','Invalid SVGA float'); const bytes = new Uint8Array(4); new DataView(bytes.buffer).setFloat32(0, value, true); return concat([integer(field * 8 + 5), bytes]); };
const fields = (value, names, enums = []) => concat(names.flatMap((name, index) => value[name] === undefined ? [] : [enums.includes(index + 1) ? number(index + 1, value[name]) : float(index + 1, value[name])]));
const transform = value => fields(value, ['a','b','c','d','tx','ty']);
function styles(value) { return concat(['fill','stroke','strokeWidth','lineCap','lineJoin','miterLimit','lineDashI','lineDashII','lineDashIII'].flatMap((key, index) => value[key] === undefined ? [] : [index < 2 ? part(index + 1, fields(value[key], ['r','g','b','a'])) : [3,4].includes(index) ? number(index + 1, value[key]) : float(index + 1, value[key])])); }
function shape(value) { return concat([number(1, value.type), ...(value.shape ? [part(2, text(1, value.shape.d))] : []), ...(value.rect ? [part(3, fields(value.rect, ['x','y','width','height','cornerRadius']))] : []), ...(value.ellipse ? [part(4, fields(value.ellipse, ['x','y','radiusX','radiusY']))] : []), ...(value.styles ? [part(10, styles(value.styles))] : []), ...(value.transform ? [part(11, transform(value.transform))] : [])]); }
function frame(value) { return concat([float(1, value.alpha), part(2, fields(value.layout, ['x','y','width','height'])), part(3, transform(value.transform)), ...(value.clipPath ? [text(4, value.clipPath)] : []), ...value.shapes.map(value => part(5, shape(value)))]); }
const emptyFrameField = Uint8Array.of(0x12, 0); // SpriteEntity.frames = field 2, empty length-delimited frame
export function encodeSvgaMovie(movie) { return concat([text(1, movie.version ?? '2.0.0'), part(2, fields(movie.params, ['viewBoxWidth','viewBoxHeight','fps','frames'], [3,4])), ...Object.entries(movie.images).map(([key, data]) => part(3, concat([text(1, key), part(2, data)]))), ...movie.sprites.map(sprite => part(4, concat([text(1, sprite.imageKey), ...sprite.frames.map(value => value === EMPTY_FRAME ? emptyFrameField : part(2, frame(value))), ...(sprite.matteKey ? [text(3, sprite.matteKey)] : [])]))), ...(movie.audios ?? []).map(audio => part(5, concat([text(1, audio.audioKey), number(2, audio.startFrame), number(3, audio.endFrame), number(4, audio.startTime)])))]); }
