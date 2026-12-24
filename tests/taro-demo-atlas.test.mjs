import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { componentIcons } from '../src/component-icons.ts';
import { experienceIconMap } from '../src/experience-icons.ts';
import demoAtlas from '../toolchains/taro/demo-atlas-loader.mjs';

const rootContext = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(new URL('../src/' + file, import.meta.url));

test('WeChat splits the original demo atlas without altering any icon pixel or hiding a catalog icon', () => {
  const input = read('assets/icons/demo-atlas.png');
  const encode = resourceQuery => demoAtlas.call({ rootContext, resourceQuery, addDependency() {} }, input);
  const primary = encode(''), secondary = encode('?features');
  assert.ok(primary.length < input.length * 0.85);
  assert.ok(primary.length + secondary.length < input.length * 1.1);
  const [original, main, features] = [input, primary, secondary].map(bytes => PNG.sync.read(bytes));
  const shared = new Set(Object.values(componentIcons));
  const child = new Set(Object.values(experienceIconMap).map(icon => icon.name));
  const registry = read('icon-assets.ts').toString();
  const tiles = [...registry.matchAll(/'([\w-]+)': \[(\d+), (\d+)\]/g)];
  const names = new Set(tiles.map(tile => tile[1]));
  for (const name of [...shared, ...child]) assert.ok(names.has(name), name);

  const cut = (sheet, x, y) => {
    const cell = new PNG({ width: 96, height: 96 });
    PNG.bitblt(sheet, cell, x * 96, y * 96, 96, 96, 0, 0);
    return cell.data;
  };
  for (const [, name, x, y] of tiles) {
    const secondaryOnly = name.startsWith('demo-') && !shared.has(name);
    const [owner, other] = secondaryOnly ? [features, main] : [main, features];
    assert.ok(cut(owner, x, y).equals(cut(original, x, y)), name);
    assert.ok(cut(other, x, y).every((byte, i) => i % 4 !== 3 || byte === 0), name + ' duplicated');
  }
});
