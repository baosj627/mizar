import { deflateSync } from 'node:zlib';

// Synthetic RGBA quadrants. No user files or application assets are read.
function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const head = Buffer.alloc(4), tail = Buffer.alloc(4);
  head.writeUInt32BE(data.length); tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
}
export function encodeRgbaPng(width, height, rgba) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 1024 || height > 1024 || rgba.length !== width * height * 4) throw new Error('Invalid synthetic fixture pixels');
  const stride = 1 + width * 4, pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) pixels.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}
export function createImageFixture() {
  const width = 256, height = 160, stride = 1 + width * 4;
  const pixels = Buffer.alloc(stride * height);
  const colors = [[255, 77, 91, 255], [255, 194, 89, 255], [103, 90, 218, 255], [40, 184, 162, 128]];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    pixels.set(colors[(y >= 80 ? 2 : 0) + (x >= 128 ? 1 : 0)], y * stride + 1 + x * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}
