import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { parsePng, pngChunk } from '../assets/lossless-png.mjs';

// Keep the exact palette, transparent gutters and coordinates. Empty tiles
// deflate to almost nothing. Only feature-list imports the secondary sheet.
export const raw = true;
export default function demoAtlas(input) {
  const registry = resolve(this.rootContext, 'src/icon-assets.ts');
  this.addDependency(registry);
  const source = readFileSync(registry, 'utf8');
  const cell = Number(source.match(/cellPixels: (\d+)/)?.[1]);
  const { chunks, layout, animated } = parsePng(input);
  const header = chunks[0].data;
  const width = header.readUInt32BE(0), height = header.readUInt32BE(4);
  const alpha = chunks.find(c => c.type === 'tRNS')?.data;
  if (!cell || width % cell || height % cell || animated || header[8] !== 8 ||
      header[9] !== 3 || header[12] !== 0 || !alpha?.includes(0)) {
    throw Error('Expected the generated indexed demo atlas');
  }
  const stride = width + 1;
  const encoded = Buffer.concat(chunks.filter(c => c.type === 'IDAT').map(c => c.data));
  const pixels = inflateSync(encoded, { maxOutputLength: layout.bytes });
  if (pixels.length !== layout.bytes || Array.from({ length: height }, (_, y) => pixels[y * stride]).some(Boolean)) {
    throw Error('Expected unfiltered demo atlas rows');
  }
  const featureSheet = this.resourceQuery === '?features';
  const empty = alpha.indexOf(0);
  const tiles = source.matchAll(/'([\w-]+)': \[(\d+), (\d+)\]/g);
  let count = 0;
  for (const [, name, column, row] of tiles) {
    count++;
    // Video also appears in the main component catalog.
    if ((name.startsWith('demo-') && name !== 'demo-video') === featureSheet) continue;
    for (let y = row * cell; y < (Number(row) + 1) * cell; y++) {
      const start = y * stride + 1 + column * cell;
      pixels.fill(empty, start, start + cell);
    }
  }
  if (!count) throw Error('Missing demo atlas tile positions');
  return Buffer.concat([input.subarray(0, 8), ...chunks.filter(c => !['IDAT', 'IEND'].includes(c.type)).map(c => c.raw),
    pngChunk('IDAT', deflateSync(pixels, { level: 9 })), chunks.at(-1).raw]);
}
