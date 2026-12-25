// 旧宿主限制单张图片边长。只在能证明画面等价时压缩透明占位或去掉所有帧都在画布外的列。
// 不依赖浏览器 Canvas、文件系统或 SDK；原始下载字节及缓存不变。
import * as pako from 'pako';
import { svgaCrc32 } from './svga-zip.mjs';
import { SVGA_LIMITS, EMPTY_FRAME } from './svga-render-limits.mjs';

const invalid = () => { throw Object.assign(new Error('Invalid SVGA indexed PNG'), { code: 'MEDIA_ERROR' }); };
const tooWide = () => { throw Object.assign(new Error('SVGA bitmap pixel budget exceeded'), { code: 'RESOURCE_EXHAUSTED' }); };

function chunk(type, data) {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) bytes[4 + i] = type.charCodeAt(i);
  bytes.set(data, 8);
  view.setUint32(bytes.length - 4, svgaCrc32(bytes.subarray(4, -4)));
  return bytes;
}

// inspectImage 已核对静态 PNG 和方向。仅处理非隔行索引图，保留调色板和色彩信息。
function indexedRows(bytes, width, height) {
  const depth = bytes[24];
  if (![1, 8].includes(depth) || bytes[25] !== 3 || bytes[26] || bytes[27] || bytes[28]) tooWide();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stride = 1 + Math.ceil(width * depth / 8);
  const raw = new Uint8Array(stride * height);
  const inflate = new pako.Inflate({ chunkSize: 16384, windowBits: 15 });
  let used = 0, colors = 0, transparent = false, started = false, ended = false;
  inflate.onData = part => {
    if (part.length > raw.length - used) invalid();
    raw.set(part, used);
    used += part.length;
  };
  const keep = [], seen = new Set();
  let count = 0;
  for (let at = 8; at < bytes.length;) {
    if (++count > 4096 || at + 12 > bytes.length) invalid();
    const size = view.getUint32(at), end = at + 12 + size;
    if (end > bytes.length) invalid();
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (at === 8 && (type !== 'IHDR' || size !== 13)) invalid();
    if (svgaCrc32(bytes.subarray(at + 4, end - 4)) !== view.getUint32(end - 4)) invalid();
    const data = bytes.subarray(at + 8, end - 4);
    if (type === 'IDAT') {
      if (!colors || ended || inflate.ended) invalid();
      started = true;
      inflate.push(data);
      if (inflate.err || inflate.strm.avail_in) invalid();
    } else {
      if (started) ended = true;
      if (type === 'PLTE') {
        if (colors || started || size % 3 || !size || size > 3 * (1 << depth)) invalid();
        colors = size / 3;
      } else if (type === 'tRNS') {
        if (!colors || started || !size || size > colors) invalid();
        transparent = colors === 1 && data[0] === 0;
      } else if (type === 'IEND') {
        if (size || end !== bytes.length) invalid();
        seen.add(type);
      } else if (at !== 8 && !(bytes[at + 4] & 32)) invalid();
      if (['PLTE', 'tRNS', 'sRGB', 'gAMA', 'cHRM', 'iCCP'].includes(type)) {
        if (seen.has(type) || started) invalid();
        seen.add(type);
        keep.push(bytes.subarray(at, end));
      }
    }
    at = end;
  }
  if (!seen.has('IEND') || !inflate.ended || used !== raw.length) invalid();
  // 只有 filter=None 的行能直接截取独立索引，不能把过滤后的差值误当作像素。
  for (let at = 0; at < used; at += stride) if (raw[at] !== 0) tooWide();
  if (transparent && raw.some(value => value !== 0)) invalid();
  if (!transparent && (depth !== 8 || colors !== 256)) tooWide();
  return { raw, stride, transparent, keep };
}

function visibleColumns(frames, width, height, viewport) {
  let left = width, right = 0;
  for (const frame of frames) {
    if (!frame.alpha) continue;
    const { a, b, c, d, tx } = frame.transform;
    const box = frame.layout;
    if (a !== 1 || d !== 1 || b || c || box.x || box.y || box.width !== width || box.height !== height) tooWide();
    // 两边额外留出采样边缘，包含小数平移时的双线性插值。
    left = Math.min(left, Math.floor(-tx) - 2);
    right = Math.max(right, Math.ceil(viewport - tx) + 2);
  }
  left = Math.max(0, left);
  const span = Math.min(width, right) - left;
  if (span <= 0 || span > SVGA_LIMITS.width) tooWide();
  return { left, span };
}

export function fitWideBitmap(movie, name, info) {
  const { encodedWidth: width, encodedHeight: height } = info;
  if (info.mimeType !== 'image/png' || width > SVGA_LIMITS.sourceEdge || height > SVGA_LIMITS.height) tooWide();
  const sprites = movie.sprites.filter(sprite => sprite.imageKey.replace(/\.matte$/, '') === name);
  if (!sprites.length || sprites.some(sprite => sprite.imageKey !== name || sprite.matteKey ||
    sprite.frames.some(frame => frame.clipPath || frame.shapes.length))) tooWide();
  const frames = sprites.flatMap(sprite => sprite.frames);
  const bytes = movie.images[name];
  const { raw, stride, transparent, keep } = indexedRows(bytes, width, height);
  const { left, span } = transparent ? { left: 0, span: 1 } : visibleColumns(frames, width, height, movie.params.viewBoxWidth);
  const rows = transparent ? 1 : height;
  const pixels = new Uint8Array(rows * (span + 1));
  if (!transparent) {
    for (let y = 0; y < rows; y++) {
      const start = y * stride + 1 + left;
      pixels.set(raw.subarray(start, start + span), y * (span + 1) + 1);
    }
  }
  const header = new Uint8Array(bytes.subarray(16, 29));
  const view = new DataView(header.buffer);
  view.setUint32(0, span);
  view.setUint32(4, rows);
  const parts = [bytes.subarray(0, 8), chunk('IHDR', header), ...keep,
    chunk('IDAT', pako.deflate(pixels, { level: 1 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  movie.images[name] = out;
  for (const frame of frames) {
    if (frame === EMPTY_FRAME) continue;
    frame.layout.width = span;
    frame.layout.height = rows;
    if (frame.alpha) frame.transform.tx += left;
  }
}
