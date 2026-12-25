// Bounded metadata inspection before any pixel decoder. No network/path access.
export const IMAGE_BYTES = 50 * 1024 * 1024;
export function imageFailure(code, message) { return Object.assign(new Error(message), { code }); }
const bad = message => { throw imageFailure('MEDIA_ERROR', message); };
const bounded = (width, height) => { if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 8192 || height > 8192 || width > 24000000 / height) throw imageFailure('RESOURCE_EXHAUSTED', 'Image dimensions exceed 8192 pixels or 24 megapixels'); };
function orientation(bytes, start, end) {
  if (end - start < 8) bad('Truncated EXIF');
  const view = new DataView(bytes.buffer, bytes.byteOffset + start, end - start);
  const little = view.getUint16(0) === 0x4949;
  if (!little && view.getUint16(0) !== 0x4d4d || view.getUint16(2, little) !== 42) bad('Invalid EXIF byte order');
  const offset = view.getUint32(4, little);
  if (offset > view.byteLength - 2) bad('Invalid EXIF directory');
  const count = view.getUint16(offset, little);
  if (count > Math.floor((view.byteLength - offset - 2) / 12)) bad('Truncated EXIF directory');
  for (let i = 0; i < count; i++) {
    const at = offset + 2 + i * 12;
    if (view.getUint16(at, little) !== 0x112) continue;
    if (view.getUint16(at + 2, little) !== 3 || view.getUint32(at + 4, little) !== 1) bad('Invalid EXIF orientation');
    const value = view.getUint16(at + 8, little);
    // 部分相册写入 0 表示方向未指定，和 Android ORIENTATION_UNDEFINED 一样按原方向处理。
    if (value === 0) return 1;
    if (value > 8) bad('Invalid EXIF orientation');
    return value;
  }
  return 1;
}
export function inspectImage(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (!bytes.length || bytes.length > IMAGE_BYTES) throw imageFailure('RESOURCE_EXHAUSTED', 'Input image must be between 1 byte and 50 MiB');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0, height = 0, turn = 1, mimeType; const remove = [];
  if (bytes.length >= 24 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    mimeType = 'image/png'; let offset = 8; let ended = false; let header = false;
    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset); const end = offset + 12 + length;
      if (end > bytes.length) bad('Truncated PNG chunk');
      const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
      if (!header && (type !== 'IHDR' || length !== 13)) bad('PNG must start with IHDR');
      if (type === 'IHDR') { if (header) bad('Duplicate PNG header'); header = true; width = view.getUint32(offset + 8); height = view.getUint32(offset + 12); bounded(width, height); }
      if (type === 'acTL') throw imageFailure('UNSUPPORTED', 'Animated images are not supported');
      if (type === 'eXIf') { turn = orientation(bytes, offset + 8, offset + 8 + length); remove.push([offset, end]); }
      offset = end; if (type === 'IEND') { if (length !== 0) bad('Invalid PNG end chunk'); ended = true; break; }
    }
    if (!ended) bad('Incomplete PNG');
  } else if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    mimeType = 'image/jpeg'; let offset = 2; let scan = false;
    while (offset < bytes.length) {
      const begin = offset; if (bytes[offset++] !== 0xff) bad('Invalid JPEG marker');
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda) { scan = true; break; }
      if (marker === 0xd9) break;
      if (marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) continue;
      if (offset + 2 > bytes.length) bad('Truncated JPEG');
      const length = view.getUint16(offset); const end = offset + length;
      if (length < 2 || end > bytes.length) bad('Invalid JPEG segment');
      if ([0xc0, 0xc1, 0xc2].includes(marker)) { if (length < 8 || width) bad('Invalid JPEG frame'); height = view.getUint16(offset + 3); width = view.getUint16(offset + 5); bounded(width, height); }
      else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) throw imageFailure('UNSUPPORTED', 'Unsupported JPEG frame encoding');
      if (marker === 0xe1) {
        if (length >= 8 && String.fromCharCode(...bytes.subarray(offset + 2, offset + 8)) === 'Exif\0\0') turn = orientation(bytes, offset + 8, end);
        remove.push([begin, end]); // Strip APP1 before decode to avoid implicit EXIF transforms.
      }
      if (marker === 0xe2 && length >= 6 && String.fromCharCode(...bytes.subarray(offset + 2, offset + 6)) === 'MPF\0') throw imageFailure('UNSUPPORTED', 'Multi-picture JPEG is not supported');
      offset = end;
    }
    if (!width || !scan) bad('Incomplete JPEG');
  } else throw imageFailure('UNSUPPORTED', 'Only static JPEG and PNG images are supported');
  bounded(width, height);
  const info = { width: turn >= 5 ? height : width, height: turn >= 5 ? width : height, encodedWidth: width, encodedHeight: height, orientation: turn, mimeType, size: bytes.length };
  return { info, stripped() {
    if (!remove.length) return bytes;
    const result = new Uint8Array(bytes.length - remove.reduce((sum, [a,b]) => sum + b - a, 0)); let source = 0, dest = 0;
    for (const [a,b] of remove) { result.set(bytes.subarray(source, a), dest); dest += a - source; source = b; }
    result.set(bytes.subarray(source), dest); return result;
  } };
}
export function imageLayout(info, options) {
  const rect = options.rect ?? { x: 0, y: 0, width: info.width, height: info.height };
  if (![rect.x, rect.y, rect.width, rect.height].every(Number.isInteger) || rect.x < 0 || rect.y < 0 || rect.width < 1 || rect.height < 1 || rect.x + rect.width > info.width || rect.y + rect.height > info.height) throw imageFailure('INVALID_ARGUMENT', 'Crop rectangle must be fully inside the oriented image');
  const ratio = Math.min(1, (options.maxWidth ?? rect.width) / rect.width, (options.maxHeight ?? rect.height) / rect.height);
  const width = Math.max(1, Math.floor(rect.width * ratio)), height = Math.max(1, Math.floor(rect.height * ratio)); bounded(width, height);
  const w = info.encodedWidth, h = info.encodedHeight;
  const transforms = [[1,0,0,1,0,0], [-1,0,0,1,w,0], [-1,0,0,-1,w,h], [1,0,0,-1,0,h], [0,1,1,0,0,0], [0,1,-1,0,h,0], [0,-1,-1,0,h,w], [0,-1,1,0,0,w]];
  const [a,b,c,d,e,f] = transforms[info.orientation - 1]; const sx = width / rect.width, sy = height / rect.height;
  return { width, height, transform: [sx*a,sy*b,sx*c,sy*d,sx*(e-rect.x),sy*(f-rect.y)] };
}
export function paintImage(canvas, source, layout, format) {
  canvas.width = layout.width; canvas.height = layout.height;
  const context = canvas.getContext('2d'); if (!context) throw imageFailure('UNSUPPORTED', '2D canvas is unavailable');
  context.setTransform(1,0,0,1,0,0); context.clearRect(0,0,layout.width,layout.height);
  if (format === 'jpeg') { context.fillStyle = '#ffffff'; context.fillRect(0,0,layout.width,layout.height); }
  context.setTransform(...layout.transform); context.drawImage(source, 0, 0); context.setTransform(1,0,0,1,0,0);
}
