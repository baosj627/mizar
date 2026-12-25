// SVGA 2 schema follows svga/SVGA-Format (Apache-2.0). This bounded preflight
// replaces unsafe network/path/whole-buffer inflater entrypoints, not the renderer.
import * as pako from 'pako';
import { inspectImage } from './image-codec.mjs';
import { fitWideBitmap } from './svga-wide-bitmap.mjs';
import { readSvgaZip } from './svga-zip.mjs';
import { legacySvgaMovie, utf8 } from './svga-legacy.mjs';
import { encodeSvgaMovie } from './svga-protobuf.mjs';
import { normalizeSvgaPath } from './svga-path.mjs';
import { inspectSvgaAudio } from './svga-audio.mjs';
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
import { SVGA_LIMITS, EMPTY_FRAME } from './svga-render-limits.mjs';
export { SVGA_LIMITS };
const known = (field, allowed) => { if (!allowed.includes(field)) fail('UNSUPPORTED', 'SVGA contains an unsupported schema field'); };
function parse(bytes) {
  const budget = { messages: 0, layerFrames: 0, assets: 0, shapes: 0, paths: 0, pixels: 0 };
  // All nested readers are subarrays of this one validated protobuf.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  class Reader {
    constructor(bytes) { this.bytes = bytes; this.offset = 0; if (++budget.messages > SVGA_LIMITS.messages) fail('RESOURCE_EXHAUSTED', 'SVGA message budget exceeded'); }
    varint() { let value = 0, shift = 0; for (let index = 0; index < 5; index++) { if (this.offset >= this.bytes.length) fail('MEDIA_ERROR', 'Truncated SVGA protobuf'); const byte = this.bytes[this.offset++]; value += (byte & 127) * 2 ** shift; if (!(byte & 128)) { if (value > 0x7fffffff) fail('MEDIA_ERROR', 'Invalid SVGA protobuf integer'); return value; } shift += 7; } fail('MEDIA_ERROR', 'Oversized SVGA protobuf integer'); }
    part() { const size = this.varint(); if (size > this.bytes.length - this.offset) fail('MEDIA_ERROR', 'Truncated SVGA field'); const data = this.bytes.subarray(this.offset, this.offset + size); this.offset += size; return data; }
    float() { if (this.offset + 4 > this.bytes.length) fail('MEDIA_ERROR', 'Truncated SVGA float'); const value = view.getFloat32(this.bytes.byteOffset - bytes.byteOffset + this.offset, true); this.offset += 4; if (!Number.isFinite(value)) fail('MEDIA_ERROR', 'SVGA contains a nonfinite number'); return value; }
    string() { const bytes = this.part(); let text = ''; if (bytes.length > 16384) fail('RESOURCE_EXHAUSTED', 'SVGA string budget exceeded'); for (const byte of bytes) { if (byte < 32 || byte > 126) fail('UNSUPPORTED', 'SVGA structural strings must be printable ASCII'); text += String.fromCharCode(byte); } return text; }
    fields(callback) { this.mask = 0; while (this.offset < this.bytes.length) { const tag = this.varint(), field = tag >>> 3, wire = tag & 7; if (!field) fail('MEDIA_ERROR', 'Invalid SVGA protobuf tag'); callback(field, wire, this); } }
  }
  const scalar = (reader, wire, kind) => { if (wire !== (kind === 'float' ? 5 : kind === 'int' ? 0 : 2)) fail('MEDIA_ERROR', 'SVGA protobuf wire type mismatch'); return kind === 'float' ? reader.float() : kind === 'int' ? reader.varint() : kind === 'string' ? reader.string() : reader.part(); };
  // Only schema-checked fields (1..11) reach this mask.
  const once = (reader, field) => {
    const bit = 1 << field;
    if (reader.mask & bit) fail('MEDIA_ERROR', 'Duplicate singular SVGA protobuf field');
    reader.mask |= bit;
  };
  const bound = (value, maximum = 8192) => { if (Math.abs(value) > maximum) fail('RESOURCE_EXHAUSTED', 'SVGA numeric geometry budget exceeded'); return value; };
  function numbers(data, names, enums = [], defaults = {}) {
    const reader = new Reader(data), result = {};
    for (const name of names) result[name] = defaults[name] ?? 0;
    reader.fields((field, wire, seen) => {
      if (field > names.length) fail('UNSUPPORTED', 'SVGA contains an unsupported schema field');
      once(seen, field);
      result[names[field - 1]] = bound(scalar(reader, wire, enums.includes(field) ? 'int' : 'float'));
    });
    return result;
  }
  const transform = data => numbers(data, ['a', 'b', 'c', 'd', 'tx', 'ty'], [], { a: 1, d: 1 });
  // 导出器常把同一裁剪路径写进每帧。只复用不可变字符串，单独限制解析量和交给宿主的展开量。
  const paths = new Map();
  let timelineCharacters = 0;
  function path(value) {
    let normalized = paths.get(value);
    if (normalized === undefined) {
      normalized = normalizeSvgaPath(value);
      budget.paths += Math.max(value.length, normalized.length);
      if (normalized.length > 16384 || budget.paths > SVGA_LIMITS.pathCharacters) fail('RESOURCE_EXHAUSTED', 'SVGA vector path budget exceeded');
      paths.set(value, normalized);
    }
    timelineCharacters += Math.max(value.length, normalized.length);
    if (timelineCharacters > SVGA_LIMITS.timelinePathCharacters) fail('RESOURCE_EXHAUSTED', 'SVGA timeline path budget exceeded');
    return normalized;
  }
  function style(data) {
    const reader = new Reader(data), result = {};
    const names = ['fill', 'stroke', 'strokeWidth', 'lineCap', 'lineJoin', 'miterLimit', 'lineDashI', 'lineDashII', 'lineDashIII'];
    reader.fields((field, wire, seen) => { known(field, [1,2,3,4,5,6,7,8,9]); once(seen, field); let value;
      if (field <= 2) { value = numbers(scalar(reader, wire, 'bytes'), ['r','g','b','a']); if (Object.values(value).some(number => number < 0 || number > 1)) fail('MEDIA_ERROR', 'SVGA color channel outside 0..1'); }
      else { value = bound(scalar(reader, wire, [4,5].includes(field) ? 'int' : 'float'), 256); if (value < 0 || [4,5].includes(field) && value > 2) fail('MEDIA_ERROR', 'Invalid SVGA stroke style'); }
      result[names[field - 1]] = value;
    }); return result;
  }
  function shape(data) {
    if (++budget.shapes > SVGA_LIMITS.shapes) fail('RESOURCE_EXHAUSTED', 'SVGA vector shape budget exceeded');
    const reader = new Reader(data), result = { type: 0 }; let args;
    reader.fields((field, wire, seen) => { known(field, [1,2,3,4,10,11]); once(seen, field);
      if (field === 1) { result.type = scalar(reader, wire, 'int'); if (result.type > 3) fail('UNSUPPORTED', 'Unsupported SVGA shape type'); }
      else if (field >= 2 && field <= 4) {
        if (args) fail('MEDIA_ERROR', 'Conflicting SVGA shape arguments'); args = field;
        const bytes = scalar(reader, wire, 'bytes');
        if (field === 2) { const argsReader = new Reader(bytes); let d = ''; argsReader.fields((id, kind, fields) => { known(id, [1]); once(fields, id); d = path(scalar(argsReader, kind, 'string')); }); result.shape = { d }; }
        else if (field === 3) result.rect = numbers(bytes, ['x','y','width','height','cornerRadius']);
        else result.ellipse = numbers(bytes, ['x','y','radiusX','radiusY']);
      } else if (field === 10) result.styles = style(scalar(reader, wire, 'bytes'));
      else result.transform = transform(scalar(reader, wire, 'bytes'));
    });
    if (result.type !== 3 && args !== result.type + 2) fail('MEDIA_ERROR', 'SVGA shape arguments do not match type'); return result;
  }
  function frame(data) {
    if (++budget.layerFrames > SVGA_LIMITS.layerFrames) fail('RESOURCE_EXHAUSTED', 'SVGA total layer-frame budget exceeded');
    if (!data.length) return EMPTY_FRAME;
    const reader = new Reader(data), result = { alpha: 0, layout: { x:0, y:0, width:0, height:0 }, transform: { a:1,b:0,c:0,d:1,tx:0,ty:0 }, clipPath: '', shapes: [] };
    reader.fields((field, wire, seen) => { known(field, [1,2,3,4,5]); if (field !== 5) once(seen, field);
      if (field === 1) { result.alpha = scalar(reader, wire, 'float'); if (result.alpha < 0 || result.alpha > 1) fail('MEDIA_ERROR', 'SVGA alpha outside 0..1'); }
      else if (field === 2) result.layout = numbers(scalar(reader, wire, 'bytes'), ['x','y','width','height']);
      else if (field === 3) result.transform = transform(scalar(reader, wire, 'bytes'));
      else if (field === 4) result.clipPath = path(scalar(reader, wire, 'string'));
      else { if (result.shapes.length >= 64) fail('RESOURCE_EXHAUSTED', 'SVGA shapes per frame exceeded'); result.shapes.push(shape(scalar(reader, wire, 'bytes'))); }
    }); return result;
  }
  const keysInUse = new Set();
  function key(reader, wire) {
    const bytes = scalar(reader, wire, 'bytes');
    if (bytes.length > 512) fail('RESOURCE_EXHAUSTED', 'SVGA key is too long');
    const value = utf8(bytes);
    if (!/^[A-Za-z0-9_.\u3400-\u4dbf\u4e00-\u9fff-]{1,128}$/.test(value) || value === '.' || value.includes('..') || ['__proto__','constructor','prototype'].includes(value)) fail('UNSUPPORTED', 'SVGA keys may not contain paths or prototype names');
    keysInUse.add(value);
    return value;
  }
  function sprite(data) {
    const reader = new Reader(data), result = { imageKey: '', frames: [], matteKey: '' };
    reader.fields((field, wire, seen) => { known(field, [1,2,3]); if (field !== 2) once(seen, field); if (field === 1) result.imageKey = key(reader, wire); else if (field === 3) result.matteKey = key(reader, wire); else { if (result.frames.length >= SVGA_LIMITS.frames) fail('RESOURCE_EXHAUSTED', 'SVGA frame budget exceeded'); result.frames.push(frame(scalar(reader, wire, 'bytes'))); } });
    if (!result.imageKey || !result.frames.length) fail('MEDIA_ERROR', 'SVGA sprite is empty'); return result;
  }
  function audio(data) { const reader = new Reader(data), result = { audioKey:'',startFrame:0,endFrame:0,startTime:0 }; reader.fields((field, wire, seen) => { known(field,[1,2,3,4]); once(seen,field); result[['audioKey','startFrame','endFrame','startTime'][field - 1]] = field === 1 ? key(reader, wire) : scalar(reader,wire,'int'); }); return result; }
  const reader = new Reader(bytes), movie = { version: '', params: null, images: Object.create(null), sprites: [], audios: [] };
  reader.fields((field, wire, seen) => { known(field, [1,2,3,4,5]); if ([1,2].includes(field)) once(seen, field);
    if (field === 1) movie.version = scalar(reader, wire, 'string');
    else if (field === 2) movie.params = numbers(scalar(reader, wire, 'bytes'), ['viewBoxWidth','viewBoxHeight','fps','frames'], [3,4]);
    else if (field === 3) {
      const imageReader = new Reader(scalar(reader, wire, 'bytes')); let name, image;
      imageReader.fields((id, kind, fields) => { known(id, [1,2]); once(fields, id); if (id === 1) name = key(imageReader, kind); else image = scalar(imageReader, kind, 'bytes'); });
      if (!name || !image?.length || Object.prototype.hasOwnProperty.call(movie.images, name)) fail('MEDIA_ERROR', 'Invalid or duplicate SVGA image');
      if (++budget.assets > SVGA_LIMITS.images + 4) fail('RESOURCE_EXHAUSTED', 'SVGA asset count exceeded'); movie.images[name] = image;
    } else if (field === 4) { if (movie.sprites.length >= SVGA_LIMITS.sprites) fail('RESOURCE_EXHAUSTED', 'SVGA sprite count exceeded'); movie.sprites.push(sprite(scalar(reader, wire, 'bytes'))); }
    else { if (movie.audios.length >= 64) fail('RESOURCE_EXHAUSTED', 'SVGA audio cue budget exceeded'); movie.audios.push(audio(scalar(reader,wire,'bytes'))); }
  });
  remapLayerKeys(movie, keysInUse);
  const params = movie.params;
  if (!/^2(?:\.|$)/.test(movie.version) || !params || params.viewBoxWidth < 1 || params.viewBoxHeight < 1 || params.viewBoxWidth > SVGA_LIMITS.sourceEdge || params.viewBoxHeight > SVGA_LIMITS.sourceEdge || params.viewBoxWidth * params.viewBoxHeight > SVGA_LIMITS.pixels || !Number.isInteger(params.frames) || params.frames < 1 || params.frames > SVGA_LIMITS.frames || !Number.isInteger(params.fps) || params.fps < 1 || params.fps > 60) fail('MEDIA_ERROR', 'Invalid SVGA animation parameters');
  if (!movie.sprites.length) fail('MEDIA_ERROR', 'SVGA animation has no sprites');
  const audioKeys = new Set(movie.audios.map(audio => audio.audioKey)); if (audioKeys.size > 4) fail('RESOURCE_EXHAUSTED','SVGA supports at most four owned audio assets'); let audioBytes = 0, images = 0;
  for (const [name, bytes] of Object.entries(movie.images)) { if (audioKeys.has(name)) { audioBytes += bytes.length; if (audioBytes > 1024 * 1024) fail('RESOURCE_EXHAUSTED','SVGA total audio bytes exceed 1 MiB'); const metadata = inspectSvgaAudio(bytes); for (const cue of movie.audios.filter(cue => cue.audioKey === name)) if (!Number.isInteger(cue.startFrame) || !Number.isInteger(cue.endFrame) || cue.startFrame < 0 || cue.endFrame <= cue.startFrame || cue.endFrame > params.frames || cue.startTime >= metadata.durationMs) fail('MEDIA_ERROR','Invalid SVGA audio cue range or source offset'); }
    else {
      if (++images > SVGA_LIMITS.images) fail('RESOURCE_EXHAUSTED','SVGA image count exceeded');
      const info = inspectImage(bytes).info;
      if ((budget.pixels += info.encodedWidth * info.encodedHeight) > SVGA_LIMITS.imagePixels) fail('RESOURCE_EXHAUSTED', 'SVGA bitmap pixel budget exceeded');
      if (info.orientation !== 1) fail('UNSUPPORTED','SVGA images must be orientation-normalized');
      if (info.encodedWidth > SVGA_LIMITS.width || info.encodedHeight > SVGA_LIMITS.height) fitWideBitmap(movie, name, info);
    }
  }
  for (const name of audioKeys) { if (!Object.prototype.hasOwnProperty.call(movie.images,name)) fail('MEDIA_ERROR','SVGA cue references missing audio'); const cues = movie.audios.filter(cue => cue.audioKey === name).sort((a,b) => a.startFrame - b.startFrame); if (cues.some((cue,index) => index && cue.startFrame < cues[index - 1].endFrame)) fail('MEDIA_ERROR','Overlapping cues for one SVGA audio asset are ambiguous'); }
  for (const sprite of movie.sprites) {
    if (sprite.frames.length !== params.frames) fail('MEDIA_ERROR', 'SVGA sprite frame count differs from movie');
    const bitmap = sprite.imageKey.replace(/\.matte$/, ''); if (audioKeys.has(bitmap) || !Object.prototype.hasOwnProperty.call(movie.images, bitmap) && !sprite.imageKey.endsWith('.vector') && !sprite.frames.some(frame => frame.shapes.length)) fail('MEDIA_ERROR', 'SVGA sprite references a missing bitmap');
    if (sprite.matteKey && !movie.sprites.some(value => value.imageKey === sprite.matteKey)) fail('MEDIA_ERROR', 'SVGA sprite references a missing mask');
  }
  const maskKeys = new Set(movie.sprites.filter(sprite=>sprite.matteKey).map(sprite=>sprite.matteKey)), keys = new Map(); movie.sprites.forEach(sprite => { if (keys.has(sprite.imageKey) && maskKeys.has(sprite.imageKey)) fail('MEDIA_ERROR','Ambiguous SVGA matte sprite key'); keys.set(sprite.imageKey,sprite); });
  for (const sprite of movie.sprites) { const visited = new Set(); let current = sprite; while (current.matteKey) { if (visited.has(current.imageKey)) fail('MEDIA_ERROR','Cyclic SVGA matte graph'); visited.add(current.imageKey); current = keys.get(current.matteKey); } }
  // 长屏导出尺寸不等于实际渲染分辨率。按同一比例变换坐标系，不重采样图片或修改帧时序。
  const scale = Math.min(1, SVGA_LIMITS.width / params.viewBoxWidth, SVGA_LIMITS.height / params.viewBoxHeight);
  if (scale < 1) {
    params.viewBoxWidth = Math.fround(params.viewBoxWidth * scale);
    params.viewBoxHeight = Math.fround(params.viewBoxHeight * scale);
    if (params.viewBoxWidth < 1 || params.viewBoxHeight < 1) fail('MEDIA_ERROR', 'Invalid scaled SVGA canvas');
    for (const sprite of movie.sprites) for (const frame of sprite.frames) {
      if (frame === EMPTY_FRAME) continue;
      for (const key of ['a', 'b', 'c', 'd', 'tx', 'ty']) frame.transform[key] = Math.fround(frame.transform[key] * scale);
    }
  }
  return movie;
}
// 原生端和编码器只接受 ASCII 键。先收齐所有名字再分配别名，避免覆盖同名图片或破坏蒙版引用。
function remapLayerKeys(movie, keys) {
  const aliases = new Map();
  // 有的 SDK 查找位图前会剥去扩展名；保留整个同名空间。
  const occupied = new Set(Array.from(keys, key => key.split('.')[0]));
  let serial = 0;
  for (const key of keys) {
    if (!/[^\x00-\x7f]/.test(key)) continue;
    if (key.endsWith('.matte.matte')) fail('UNSUPPORTED', 'Ambiguous SVGA matte key');
    const base = key.replace(/\.matte$/, '');
    if (aliases.has(base)) continue;
    let name;
    do { name = 'mz_layer_' + ++serial; } while (occupied.has(name));
    if (base.endsWith('.vector')) name += '.vector';
    aliases.set(base, name);
    aliases.set(base + '.matte', name + '.matte');
  }
  if (!aliases.size) return;
  for (const key of Object.keys(movie.images)) {
    if (!aliases.has(key)) continue;
    movie.images[aliases.get(key)] = movie.images[key];
    delete movie.images[key];
  }
  for (const sprite of movie.sprites) {
    sprite.imageKey = aliases.get(sprite.imageKey) ?? sprite.imageKey;
    sprite.matteKey = aliases.get(sprite.matteKey) ?? sprite.matteKey;
  }
  for (const audio of movie.audios) audio.audioKey = aliases.get(audio.audioKey) ?? audio.audioKey;
}
export function preflightSvga(input, output = 'both') {
  if (!(input instanceof Uint8Array) || input.length < 6 || input.length > SVGA_LIMITS.compressedBytes) fail('RESOURCE_EXHAUSTED', 'SVGA compressed input must be 6 bytes..8 MiB');
  let data;
  if (input[0] === 80 && input[1] === 75) { const archive = readSvgaZip(input, SVGA_LIMITS.inflatedBytes); if (archive.has('movie.binary')) { if ([...archive.keys()].some(key => key !== 'movie.binary' && !key.endsWith('/'))) fail('UNSUPPORTED','ZIP binary movie may not carry unreferenced assets'); data = archive.get('movie.binary'); } else data = encodeSvgaMovie(legacySvgaMovie(archive)); }
  else {
  if ((input[0] & 15) !== 8 || ((input[0] << 8) + input[1]) % 31 || input[1] & 32) fail('UNSUPPORTED', 'SVGA needs self-contained ZIP 1.x or zlib 2.x data');
  const inflater = new pako.Inflate({ chunkSize: 16384 }), chunks = []; let size = 0;
  inflater.onData = chunk => { size += chunk.length; if (size > SVGA_LIMITS.inflatedBytes) fail('RESOURCE_EXHAUSTED', 'SVGA inflated input exceeds 8 MiB'); chunks.push(chunk); };
  try { inflater.push(input, true); } catch (error) { if (error.code) throw error; fail('MEDIA_ERROR', 'SVGA inflate failed'); }
  if (inflater.err || !inflater.ended || !size) fail('MEDIA_ERROR', 'Invalid or truncated SVGA zlib data');
  if (inflater.strm.avail_in !== 0) fail('MEDIA_ERROR', 'Trailing SVGA container bytes are not accepted');
  data = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
  }
  if (data.length > SVGA_LIMITS.inflatedBytes) fail('RESOURCE_EXHAUSTED','SVGA canonical scene exceeds 8 MiB');
  const movie = parse(data);
  const audioKeys = new Set(movie.audios.map(cue => cue.audioKey)), audio = { assets: [...audioKeys].map(key => ({ key, ...inspectSvgaAudio(movie.images[key]), bytes: movie.images[key] })), cues: movie.audios.map(cue => ({ key:cue.audioKey,startFrame:cue.startFrame,endFrame:cue.endFrame,startTimeMs:cue.startTime })) };
  for (const key of audioKeys) delete movie.images[key]; movie.audios = [];
  const inflated = output === 'movie' ? new Uint8Array(0) : encodeSvgaMovie(movie);
  if (inflated.length > SVGA_LIMITS.inflatedBytes) fail('RESOURCE_EXHAUSTED','SVGA normalized protobuf exceeds 8 MiB');
  const compressed = output === 'both' || output === 'compressed' ? pako.deflate(inflated, { level: 1 }) : new Uint8Array(0);
  if (compressed.length > SVGA_LIMITS.compressedBytes) fail('RESOURCE_EXHAUSTED','SVGA normalized compressed data exceeds 8 MiB');
  return { movie, compressed, inflated, audio, info: { width: movie.params.viewBoxWidth, height: movie.params.viewBoxHeight, frames: movie.params.frames, fps: movie.params.fps, sprites: movie.sprites.length, images: Object.keys(movie.images).length, ...(audio.assets.length ? { audios: audio.assets.length } : {}) } };
}
